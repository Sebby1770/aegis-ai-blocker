package main

import (
	"bytes"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestSiteQuery(t *testing.T) {
	for _, raw := range []string{"", "[]", "null", "{}", "[1]", "[\"https://a.test/p\"]", "[\"a.test\"]{}", "[\"LOCALHOST\"]", "[\"a.test\"]" + strings.Repeat(" ", 32768), "[" + strings.Repeat("\"a.test\",", 100) + "\"a.test\"]"} {
		if _, err := siteQuery(strings.NewReader(raw)); err == nil {
			t.Errorf("Invalid request accepted: %d bytes", len(raw))
		}
	}
	names, err := siteQuery(strings.NewReader("[\"z.test\",\"a.test\",\"www.b.test\"]"))
	if err != nil || !reflect.DeepEqual(names, []string{"z.test", "a.test", "www.b.test"}) {
		t.Fatal("Unexpected query order")
	}
}

func TestSiteMappings(t *testing.T) {
	content := []byte("\xef\xbb\xbf127.0.0.1 a.test. b.test # z.test\r\n::1 B.test c.test\r\n192.0.2.1 c.test redirect.test unrelated.test\r\n0.0.0.0 d.test\r\n::ffff:127.0.0.2 e.test\r\ninvalid z.test")
	data, err := transform(content, []string{"a.test", "managed.test"})
	if err != nil {
		t.Fatal(err)
	}
	data = append(data, []byte("2001:db8::2 f.test\n:: sink.test\n")...)
	original := bytes.Clone(data)
	result, err := siteMappings(data, []string{"z.test", "a.test", "b.test", "c.test", "redirect.test", "d.test", "e.test", "managed.test", "www.a.test", "f.test", "sink.test"})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"none", "local", "local", "mixed", "custom", "local", "local", "none", "none", "custom", "local"}
	if result.Revision != digest(original) || !reflect.DeepEqual(result.Mappings, want) || !bytes.Equal(original, data) {
		t.Fatalf("Mismatch: %v", result)
	}
	encoded, _ := json.Marshal(result)
	for _, token := range []string{".test", "192.0.2.", "2001:db8", "127.0.0."} {
		if strings.Contains(string(encoded), token) {
			t.Fatal("Exposed raw address")
		}
	}
}

func TestExternalWithoutSection(t *testing.T) {
	got, err := siteMappings([]byte("127.0.0.1 a.test\n"), []string{"a.test"})
	if err != nil || got.Mappings[0] != "local" {
		t.Fatalf("Missing external entry: %v", err)
	}
	for _, bad := range []string{begin + "\n", begin + "\n0.0.0.0 a.test\n" + end + "\n", "\x00\x00"} {
		if _, err = siteMappings([]byte(bad), []string{"a.test"}); err == nil {
			t.Error("Unreliable result accepted")
		}
	}
}
