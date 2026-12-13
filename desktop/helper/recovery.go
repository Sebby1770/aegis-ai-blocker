package main

import (
	"errors"
	"fmt"
)

// Only the separate Recovery build supplies this linker variable. It has no
// apply entry point and cannot receive a file location from its caller.
var recoveryMode string

func recoverRules(target string, confirm func(string) bool, remove func(string) error) (string, error) {
	data, _, err := readHosts(target)
	if err != nil {
		return "", err
	}
	section, err := inspect(data)
	if err != nil {
		return "", err
	}
	if !section.Found {
		return "No Aegis rules are installed.", nil
	}
	if !confirm(fmt.Sprintf("Remove %d Aegis hostname rules from this computer? Other entries will be preserved. Administrator approval is required.", len(section.Domains))) {
		return "", nil
	}
	if err = remove(digest(data)); err != nil {
		return "", err
	}
	after, _, err := readHosts(target)
	if err != nil {
		return "", err
	}
	current, err := inspect(after)
	if err != nil || current.Found {
		return "", errors.New("Removal could not be confirmed.")
	}
	return "Aegis rules were removed. Reopen any sites already in use.", nil
}
