package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/netip"
	"strings"
)

// The renderer only needs a classification for each submitted name. Never
// return IPs, comments, unrelated hosts or even the submitted names themselves.
type siteReport struct {
	Revision string   `json:"revision"`
	Mappings []string `json:"mappings"`
}

func siteQuery(input io.Reader) ([]string, error) {
	const max = 32 * 1024
	data, err := io.ReadAll(io.LimitReader(input, max+1))
	var query []string
	invalid := errors.New("Submit up to 100 valid hostnames.")
	if err != nil || len(data) > max || json.Unmarshal(data, &query) != nil || len(query) == 0 || len(query) > 100 {
		return nil, invalid
	}
	for _, name := range query {
		if len(name) > 253 || !hostname.MatchString(name) {
			return nil, invalid
		}
	}
	return query, nil
}

func siteMappings(data []byte, names []string) (siteReport, error) {
	section, err := inspect(data)
	if err != nil {
		return siteReport{}, err
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return siteReport{}, errors.New("Unsupported hosts file encoding.")
	}
	hits := map[string]uint8{}
	for _, host := range names {
		hits[host] = 0
	}
	scan := func(part []byte) {
		for len(part) > 0 {
			line, rest, _ := bytes.Cut(part, []byte("\n"))
			part = rest
			line, _, _ = bytes.Cut(line, []byte("#"))
			fields := strings.Fields(strings.TrimPrefix(string(line), "\ufeff"))
			if len(fields) < 2 {
				continue
			}
			ip, e := netip.ParseAddr(fields[0])
			if e != nil {
				continue
			}
			kind := uint8(2)
			if ip.Unmap().IsLoopback() || ip.Unmap().IsUnspecified() {
				kind = 1
			}
			for _, field := range fields[1:] {
				name := strings.ToLower(strings.TrimSuffix(field, "."))
				if _, ok := hits[name]; ok {
					hits[name] |= kind
				}
			}
		}
	}
	// With no managed section, Start and End are both zero.
	scan(data[:section.Start])
	scan(data[section.End:])
	report := siteReport{Revision: digest(data), Mappings: make([]string, len(names))}
	labels := [4]string{"none", "local", "custom", "mixed"}
	for i, name := range names {
		report.Mappings[i] = labels[hits[name]]
	}
	return report, nil
}
