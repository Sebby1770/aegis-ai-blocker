package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// Test the helper's actual serializer and readback against the shared expected
// outcomes, using only byte slices. Never open the machine's hosts file.
func TestFrozenCatalog(t *testing.T) {
	var baseline struct {
		Hosts   []string
		Presets map[string]struct{ Desktop string }
	}
	var pack struct {
		Services []struct {
			Category   string
			Domains    []string
			StrictOnly bool
		}
		Policies []struct {
			ID     string
			Block  []string
			Strict bool
		}
	}
	read := func(name string, destination any) {
		t.Helper()
		data, err := os.ReadFile(filepath.Join("..", "..", name))
		if err != nil {
			t.Fatal(err)
		}
		if err = json.Unmarshal(data, destination); err != nil {
			t.Fatal(err)
		}
	}
	read("rules/baseline-2026-06-11.json", &baseline)
	read("extension/rules/pack.json", &pack)
	pairs := 0
	for _, policy := range pack.Policies {
		expected := baseline.Presets[policy.ID].Desktop
		if len(expected) != len(baseline.Hosts) {
			t.Fatalf("missing baseline for %s", policy.ID)
		}
		list := []string{}
		for _, service := range pack.Services {
			if !slices.Contains(policy.Block, service.Category) || (service.StrictOnly && !policy.Strict) {
				continue
			}
			for _, host := range service.Domains {
				list = append(list, host, "www."+host)
			}
		}
		clean, err := domains(list)
		if err != nil {
			t.Fatal(err)
		}
		before := []byte("127.0.0.1 localhost\r\n# exact fixture")
		applied, err := transform(before, clean)
		if err != nil {
			t.Fatal(err)
		}
		installed, err := inspect(applied)
		if err != nil {
			t.Fatal(err)
		}
		for i, h := range baseline.Hosts {
			if slices.Contains(installed.Domains, h) != (expected[i] == '1') {
				t.Fatalf("unexpected desktop entry for %s in %s", h, policy.ID)
			}
			pairs++
		}
		restored, err := transform(applied, nil)
		if err != nil || !bytes.Equal(restored, before) {
			t.Fatalf("undo failed for %s: %v", policy.ID, err)
		}
	}
	if pairs != 882 {
		t.Fatalf("expected 882 comparisons, got %d", pairs)
	}
}
