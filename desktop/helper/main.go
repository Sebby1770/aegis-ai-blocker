package main

import (
	"bytes"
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

var hostname = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)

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
func readRequest(filename string) ([]string, error) {
	f, e := os.Open(filename)
	if e != nil {
		return nil, errors.New("The selected policy could not be read.")
	}
	defer f.Close()
	data, e := io.ReadAll(io.LimitReader(f, 256*1024+1))
	if e != nil || len(data) > 256*1024 {
		return nil, errors.New("The policy is too large or unreadable.")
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
	info, e := os.Lstat(target)
	if e != nil || !info.Mode().IsRegular() {
		return nil, nil, errors.New("The system hosts file is unavailable or is not a regular file.")
	}
	if info.Size() > maxHosts {
		return nil, nil, errors.New("The system hosts file is too large to update safely.")
	}
	data, e := os.ReadFile(target)
	if e != nil {
		return nil, nil, e
	}
	if len(data) > maxHosts {
		return nil, nil, errors.New("The system hosts file changed unexpectedly.")
	}
	return data, info, nil
}
func update(target string, names []string) (bool, error) {
	unlock, e := lockHosts(target)
	if e != nil {
		return false, errors.New("Another protection change is running. Try again shortly.")
	}
	defer unlock()
	data, info, e := readHosts(target)
	if e != nil {
		return false, e
	}
	next, e := transform(data, names)
	if e != nil {
		return false, e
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
	if e != nil || !os.SameFile(info, latest) || !bytes.Equal(current, data) {
		return false, errors.New("The system hosts file changed. Try again; no Aegis changes were applied.")
	}
	if e = replaceFile(name, target); e != nil {
		return false, e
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
	if args[0] == "status" && len(args) == 1 {
		data, _, e := readHosts(target)
		if e != nil {
			return e
		}
		s, e := inspect(data)
		if e != nil {
			return e
		}
		return json.NewEncoder(os.Stdout).Encode(map[string]any{"enabled": len(s.Domains) > 0, "domains": s.Domains})
	}
	var names []string
	if args[0] == "apply" && len(args) == 2 {
		names, e = readRequest(args[1])
		if e != nil {
			return e
		}
	} else if args[0] != "disable" || len(args) != 1 {
		return errors.New("Invalid protection request.")
	}
	changed, e := update(target, names)
	if e != nil {
		return e
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"ok": true, "changed": changed, "domainCount": len(names)})
}
func main() {
	if e := execute(os.Args[1:]); e != nil {
		fmt.Fprintln(os.Stderr, e.Error())
		os.Exit(1)
	}
}
