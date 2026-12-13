//go:build darwin || windows

package main

import (
	"os"
)

func recoverFromDesktop() {
	target, err := hostsPath()
	var message string
	if err == nil {
		message, err = recoverRules(target, func(prompt string) bool { return showDialog(prompt, true) }, launchRemoval)
	}
	if err != nil {
		showDialog("Removal was cancelled or could not be confirmed. Reopen Aegis Recovery to check again. If the rules are damaged, ask your administrator for help.", false)
		os.Exit(1)
	}
	if message != "" {
		showDialog(message, false)
	}
}
