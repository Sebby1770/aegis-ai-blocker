package main

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRoundtrip(t *testing.T) {
	for _, original := range []string{"", "127.0.0.1 localhost\n# user rule\n10.0.0.2 internal.test\n", "127.0.0.1 localhost", "127.0.0.1 localhost\r\n# comment\r\n", "127.0.0.1 localhost\r\n10.0.0.2 internal.test"} {
		t.Run(fmt.Sprintf("length%d", len(original)), func(t *testing.T) {
			on, e := transform([]byte(original), []string{"chatgpt.com", "api.openai.com"})
			if e != nil {
				t.Fatal(e)
			}
			s, e := inspect(on)
			if e != nil || len(s.Domains) != 2 {
				t.Fatalf("status: %+v %v", s, e)
			}
			again, e := transform(on, []string{"api.openai.com", "chatgpt.com"})
			if e != nil || !bytes.Equal(on, again) {
				t.Fatal("repeat apply not idempotent")
			}
			off, e := transform(on, nil)
			if e != nil || string(off) != original {
				t.Fatalf("unrelated content changed: %q %v", off, e)
			}
		})
	}
}
func TestMalformedSections(t *testing.T) {
	for _, data := range []string{begin + "\n", end + "\n", begin + "\n" + begin + "\n" + end + "\n", begin + "\n# unexpected custom comment\n" + end + "\n", begin + "\n0.0.0.0 example.com\n" + end + "\n", begin + "\n" + end + "\n" + begin + "\n" + end + "\n", "  " + begin + "\n"} {
		if _, e := transform([]byte(data), nil); e == nil {
			t.Errorf("accepted malformed %q", data)
		}
	}
}
func TestValidation(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "request.json")
	for _, raw := range []string{`{"domains":["x.com"],"path":"/tmp/hosts"}`, `{"domains":["x.com"]} {}`, `{"domains":[]}`, `{"domains":["x.com\n127.0.0.1 evil.com"]}`, `{"domains":["*.example.com"]}`, `{"domains":["localhost"]}`, strings.Repeat("x", 256*1024+1)} {
		os.WriteFile(file, []byte(raw), 0600)
		if _, e := readRequest(file, digest([]byte(raw))); e == nil {
			t.Errorf("accepted invalid request")
		}
	}
	os.WriteFile(file, []byte(`{"domains":["Example.COM","example.com"]}`), 0600)
	data, _ := os.ReadFile(file)
	values, e := readRequest(file, digest(data))
	if e != nil || len(values) != 1 || values[0] != "example.com" {
		t.Fatal(values, e)
	}
}
func TestMaximumPolicyStatus(t *testing.T) {
	list := []string{}
	for i := 0; i < 2000; i++ {
		list = append(list, fmt.Sprintf("host%d.example.com", i))
	}
	data, e := transform([]byte("# local\n"), list)
	if e != nil {
		t.Fatal(e)
	}
	section, e := inspect(data)
	if e != nil || len(section.Domains) != 2000 {
		t.Fatalf("lost rules at maximum size: %d %v", len(section.Domains), e)
	}
}
func TestFileUpdate(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "hosts")
	original := []byte("127.0.0.1 localhost\n# user settings\n")
	os.WriteFile(target, original, 0644)
	changed, e := update(target, []string{"chatgpt.com"})
	if e != nil || !changed {
		t.Fatal(changed, e)
	}
	changed, e = update(target, []string{"chatgpt.com"})
	if e != nil || changed {
		t.Fatal("no-op changed file", e)
	}
	changed, e = update(target, nil)
	if e != nil || !changed {
		t.Fatal(e)
	}
	result, _ := os.ReadFile(target)
	if !bytes.Equal(result, original) {
		t.Fatal("did not preserve file")
	}
	os.WriteFile(target, []byte(begin+"\n"), 0644)
	if _, e = update(target, nil); e == nil {
		t.Fatal("rewrote malformed file")
	}
	result, _ = os.ReadFile(target)
	if string(result) != begin+"\n" {
		t.Fatal("changed malformed file")
	}
}
func TestSymlink(t *testing.T) {
	dir := t.TempDir()
	real := filepath.Join(dir, "real")
	target := filepath.Join(dir, "hosts")
	os.WriteFile(real, []byte("private"), 0600)
	if e := os.Symlink(real, target); e != nil {
		t.Skip("symlinks unavailable")
	}
	if _, e := update(target, []string{"example.com"}); e == nil {
		t.Fatal("followed symlink")
	}
	content, _ := os.ReadFile(real)
	if string(content) != "private" {
		t.Fatal("changed symlink target")
	}
}

func TestContentAppendedAfterAegis(t *testing.T) {
	original := []byte("127.0.0.1 localhost")
	on, err := transform(original, []string{"chatgpt.com"})
	if err != nil {
		t.Fatal(err)
	}
	on = append(on, []byte("10.0.0.2 other.test\n")...)
	off, err := transform(on, nil)
	if err != nil {
		t.Fatal(err)
	}
	if string(off) != "127.0.0.1 localhost\n10.0.0.2 other.test\n" {
		t.Fatalf("merged unrelated entries: %q", off)
	}
}

func TestIntegrityChecks(t *testing.T) {
	dir := t.TempDir()
	request := filepath.Join(dir, "policy.json")
	original := []byte(`{"domains":["work.test"]}`)
	if err := os.WriteFile(request, original, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := readRequest(request, digest([]byte("another policy"))); err == nil {
		t.Fatal("accepted replaced request")
	}
	if _, err := readRequest(dir, digest(nil)); err == nil {
		t.Fatal("accepted non-file input")
	}
	link := filepath.Join(dir, "link")
	if os.Symlink(request, link) == nil {
		if _, err := readRequest(link, digest(original)); err == nil {
			t.Fatal("accepted symlink request")
		}
	}
	target := filepath.Join(dir, "hosts")
	before := []byte("# unrelated\n")
	if err := os.WriteFile(target, before, 0600); err != nil {
		t.Fatal(err)
	}
	ok, err := updateReviewed(target, []string{"work.test"}, digest(before))
	if !ok || err != nil {
		t.Fatal(err)
	}
	installed, info, _ := readHosts(target)
	if info.Mode().Perm()&0077 != 0 && os.PathSeparator == '/' {
		t.Fatal("permissions widened")
	}
	if _, err = updateReviewed(target, nil, digest(before)); err == nil {
		t.Fatal("stale undo accepted")
	}
	after, _, _ := readHosts(target)
	if !bytes.Equal(installed, after) {
		t.Fatal("stale undo changed file")
	}
	if _, err = updateReviewed(target, nil, digest(installed)); err != nil {
		t.Fatal(err)
	}
}

func TestPolicyCannotStrandOversizeFile(t *testing.T) {
	target := filepath.Join(t.TempDir(), "hosts")
	before := bytes.Repeat([]byte("a"), maxHosts-1)
	if err := os.WriteFile(target, before, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := update(target, []string{"a.test"}); err == nil {
		t.Fatal("allowed oversized output")
	}
	after, _, err := readHosts(target)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatal("lost original file")
	}
}

func TestCompetingWriter(t *testing.T) {
	target := filepath.Join(t.TempDir(), "hosts")
	if err := os.WriteFile(target, []byte("# local\n"), 0600); err != nil {
		t.Fatal(err)
	}
	unlock, err := lockHosts(target)
	if err != nil {
		t.Fatal(err)
	}
	defer unlock()
	if _, err := update(target, []string{"a.test"}); err == nil {
		t.Fatal("ignored concurrent writer")
	}
}

func TestRecoveryRechecksAndCanCancel(t *testing.T) {
	target := filepath.Join(t.TempDir(), "hosts")
	original := []byte("# local\n")
	on, err := transform(original, []string{"example.com"})
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(target, on, 0600); err != nil {
		t.Fatal(err)
	}
	notCalled := func(string) error { t.Fatal("unexpected elevation"); return nil }
	cancel := func(string) bool { return false }
	approve := func(string) bool { return true }
	if msg, err := recoverRules(target, cancel, notCalled); err != nil || msg != "" {
		t.Fatal("cancel failed")
	}
	if _, err := recoverRules(target, approve, func(string) error { return nil }); err == nil {
		t.Fatal("claimed removal without readback")
	}
	_, err = recoverRules(target, approve, func(expected string) error { _, err := updateReviewed(target, nil, expected); return err })
	if err != nil {
		t.Fatal(err)
	}
	final, _, _ := readHosts(target)
	if !bytes.Equal(final, original) {
		t.Fatal("recovery changed unrelated entries")
	}
	if _, err := recoverRules(target, approve, notCalled); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(target, []byte(begin+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := recoverRules(target, approve, notCalled); err == nil {
		t.Fatal("accepted damaged section")
	}
}
