package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

const begin = "# BEGIN AEGIS AI BLOCKER"
const end = "# END AEGIS AI BLOCKER"
const separator = "# Aegis added separator"
const maxHosts = 4 * 1024 * 1024

var hostname = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{0,58}[a-z0-9])$`)

type Request struct {
	Domains []string `json:"domains"`
}
type Section struct {
	Start, End int
	Domains    []string
	Found      bool
}

func domains(input []string) ([]string, error) {
	if len(input) > 2000 {
		return nil, errors.New("The policy exceeds 2,000 hostnames.")
	}
	set := map[string]bool{}
	for _, v := range input {
		v = strings.ToLower(v)
		if len(v) > 253 || !hostname.MatchString(v) {
			return nil, errors.New("The policy contains an invalid hostname.")
		}
		set[v] = true
	}
	out := make([]string, 0, len(set))
	for v := range set {
		out = append(out, v)
	}
	sort.Strings(out)
	return out, nil
}

// An elevated helper must consume exactly the bytes the app previewed.
func digest(data []byte) string {
	return fmt.Sprintf("%x", sha256.Sum256(data))
}
func readRegular(filename string, limit int64) ([]byte, os.FileInfo, error) {
	before, err := os.Lstat(filename)
	if err != nil || !before.Mode().IsRegular() || before.Size() > limit {
		return nil, nil, errors.New("File unavailable, oversized or not a regular file.")
	}
	f, err := os.Open(filename)
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || !os.SameFile(before, info) {
		return nil, nil, errors.New("The file changed while opening.")
	}
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(data)) != info.Size() || int64(len(data)) > limit {
		return nil, nil, errors.New("The file changed while reading.")
	}
	return data, info, nil
}
func readRequest(filename, expected string) ([]string, error) {
	data, _, e := readRegular(filename, 512*1024)
	if e != nil || digest(data) != expected {
		return nil, errors.New("The policy is unreadable or changed after approval.")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	var r Request
	if e = decoder.Decode(&r); e != nil {
		return nil, errors.New("The policy file is invalid.")
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return nil, errors.New("The policy contains extra data.")
	}
	if len(r.Domains) == 0 {
		return nil, errors.New("Select at least one hostname, or turn protection off.")
	}
	return domains(r.Domains)
}
func inspect(data []byte) (Section, error) {
	s := Section{}
	position := 0
	inside := false
	added := false
	entries := []string{}
	seen := map[string]uint8{}
	for _, raw := range bytes.SplitAfter(data, []byte("\n")) {
		line := strings.TrimSuffix(strings.TrimSuffix(string(raw), "\n"), "\r")
		if strings.Contains(line, begin) || strings.Contains(line, end) {
			switch line {
			case begin:
				if inside || s.Found {
					return s, errors.New("Aegis rules contain duplicate markers. No changes were made.")
				}
				s.Start = position
				s.Found = true
				inside = true
			case end:
				if !inside {
					return s, errors.New("Aegis rules are incomplete. No changes were made.")
				}
				s.End = position + len(raw)
				inside = false
			default:
				return s, errors.New("Aegis rule markers were modified. No changes were made.")
			}
		} else if inside {
			if line == separator {
				if added || len(entries) > 0 {
					return s, errors.New("Unexpected Aegis separator.")
				}
				added = true
			} else {
				fields := strings.Fields(line)
				if len(fields) != 2 || (fields[0] != "0.0.0.0" && fields[0] != "::") {
					return s, errors.New("Aegis rules were modified. No changes were made.")
				}
				if _, e := domains([]string{fields[1]}); e != nil {
					return s, e
				}
				flag := uint8(1)
				if fields[0] == "::" {
					flag = 2
				}
				if seen[fields[1]]&flag != 0 {
					return s, errors.New("Aegis rules contain duplicate entries.")
				}
				if seen[fields[1]] == 0 {
					entries = append(entries, fields[1])
				}
				seen[fields[1]] |= flag
			}
		}
		position += len(raw)
	}
	if inside {
		return s, errors.New("Aegis rules are incomplete. No changes were made.")
	}
	if added {
		if s.Start == 0 || data[s.Start-1] != '\n' {
			return s, errors.New("The Aegis separator is invalid.")
		}
		// If another tool appended content after our section, retain the
		// separator so removing Aegis cannot concatenate unrelated lines.
		if s.End == len(data) {
			s.Start--
			if s.Start > 0 && data[s.Start-1] == '\r' {
				s.Start--
			}
		}
	}
	for _, v := range seen {
		if v != 3 {
			return s, errors.New("Aegis rules are incomplete. No changes were made.")
		}
	}
	validated, err := domains(entries)
	if err != nil {
		return s, err
	}
	s.Domains = validated
	return s, nil
}
func transform(data []byte, names []string) ([]byte, error) {
	section, e := inspect(data)
	if e != nil {
		return nil, e
	}
	unmanaged := append([]byte{}, data...)
	if section.Found {
		unmanaged = append(append([]byte{}, data[:section.Start]...), data[section.End:]...)
	}
	if len(names) == 0 {
		return unmanaged, nil
	}
	names, e = domains(names)
	if e != nil {
		return nil, e
	}
	newline := "\n"
	if bytes.Contains(unmanaged, []byte("\r\n")) {
		newline = "\r\n"
	}
	added := len(unmanaged) > 0 && unmanaged[len(unmanaged)-1] != '\n'
	var block strings.Builder
	if added {
		block.WriteString(newline)
	}
	block.WriteString(begin + newline)
	if added {
		block.WriteString(separator + newline)
	}
	for _, name := range names {
		block.WriteString("0.0.0.0 " + name + newline + ":: " + name + newline)
	}
	block.WriteString(end + newline)
	return append(unmanaged, []byte(block.String())...), nil
}
func readHosts(target string) ([]byte, os.FileInfo, error) {
	return readRegular(target, maxHosts)
}
func update(target string, names []string) (bool, error) {
	return updateReviewed(target, names, "")
}
func updateReviewed(target string, names []string, expected string) (bool, error) {
	unlock, e := lockHosts(target)
	if e != nil {
		return false, errors.New("Another protection change is running. Try again shortly.")
	}
	defer unlock()
	data, info, e := readHosts(target)
	if e != nil {
		return false, e
	}
	if expected != "" && digest(data) != expected {
		return false, errors.New("The system hosts file changed since review. Check status and try again.")
	}
	next, e := transform(data, names)
	if e != nil {
		return false, e
	}
	if len(next) > maxHosts {
		return false, errors.New("The change would exceed the safe file size.")
	}
	if bytes.Equal(data, next) {
		return false, nil
	}
	temp, e := os.CreateTemp(filepath.Dir(target), ".aegis-hosts-")
	if e != nil {
		return false, e
	}
	name := temp.Name()
	defer os.Remove(name)
	defer temp.Close()
	if e = preserve(temp, info); e != nil {
		return false, e
	}
	if _, e = temp.Write(next); e != nil {
		return false, e
	}
	if e = temp.Sync(); e != nil {
		return false, e
	}
	if e = temp.Close(); e != nil {
		return false, e
	}
	current, latest, e := readHosts(target)
	if e != nil || !os.SameFile(info, latest) || info.Mode() != latest.Mode() || !bytes.Equal(current, data) {
		return false, errors.New("The system hosts file changed. Try again; no Aegis changes were applied.")
	}
	if e = replaceFile(name, target); e != nil {
		return false, e
	}
	written, _, err := readHosts(target)
	if err != nil || !bytes.Equal(written, next) {
		return true, errors.New("The updated file could not be confirmed. Check status before retrying.")
	}
	return true, nil
}
func execute(args []string) error {
	if len(args) < 1 {
		return errors.New("Use Aegis to manage your protection.")
	}
	target, e := hostsPath()
	if e != nil {
		return e
	}
	if args[0] == "check-sites" && len(args) == 1 {
		names, err := siteQuery(os.Stdin)
		if err != nil {
			return err
		}
		data, _, err := readHosts(target)
		if err != nil {
			return err
		}
		report, err := siteMappings(data, names)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(report)
	}
	if args[0] == "status" && len(args) == 1 {
		data, _, e := readHosts(target)
		if e != nil {
			return e
		}
		s, e := inspect(data)
		if e != nil {
			return e
		}
		return json.NewEncoder(os.Stdout).Encode(map[string]any{"enabled": len(s.Domains) > 0, "domains": s.Domains, "revision": digest(data)})
	}
	var names []string
	var expected string
	if args[0] == "apply" && len(args) == 4 {
		expected = args[3]
		if len(expected) != 64 {
			return errors.New("Missing previous file revision.")
		}
		names, e = readRequest(args[1], args[2])
		if e != nil {
			return e
		}
	} else if args[0] == "disable" && len(args) == 2 && len(args[1]) == 64 {
		expected = args[1]
	} else if args[0] != "disable" || len(args) != 1 {
		return errors.New("Invalid protection request.")
	}
	changed, e := updateReviewed(target, names, expected)
	if e != nil {
		return e
	}
	if recoveryMode == "enabled" {
		return nil
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"ok": true, "changed": changed, "domainCount": len(names)})
}
func main() {
	if recoveryMode == "enabled" {
		if len(os.Args) == 1 {
			recoverFromDesktop()
			return
		}
		if len(os.Args) != 3 || os.Args[1] != "disable" || len(os.Args[2]) != 64 {
			os.Exit(2)
		}
	}
	if e := execute(os.Args[1:]); e != nil {
		fmt.Fprintln(os.Stderr, e.Error())
		os.Exit(1)
	}
}
