package main

import (
	"os"
	"os/exec"
	"strings"
)

func showDialog(message string, confirm bool) bool {
	buttons := `buttons {"OK"} default button "OK"`
	if confirm {
		buttons = `buttons {"Cancel", "Remove rules"} default button "Cancel" cancel button "Cancel"`
	}
	code := "on run argv\ndisplay dialog (item 1 of argv) with title \"Aegis Recovery\" " + buttons + "\nend run"
	return exec.Command("/usr/bin/osascript", "-e", code, message).Run() == nil
}
func launchRemoval(revision string) error {
	me, err := os.Executable()
	if err != nil {
		return err
	}
	body, err := os.ReadFile(me)
	if err != nil {
		return err
	}
	// The only shell interpolation is an escaped filesystem path. Copy and
	// re-check the binary after the OS prompt before running it as root.
	quoted := "'" + strings.ReplaceAll(me, "'", "'\\''") + "'"
	command := `set -eu; umask 077; tmp=$(/usr/bin/mktemp -d /private/tmp/aegis.XXXXXXXX); trap '/bin/rm -rf "$tmp"' EXIT; /bin/cp ` + quoted + ` "$tmp/recovery"; /bin/chmod 700 "$tmp/recovery"; actual=$(/usr/bin/shasum -a 256 < "$tmp/recovery"); [ "${actual%% *}" = ` + digest(body) + ` ]; "$tmp/recovery" disable ` + revision
	return exec.Command("/usr/bin/osascript", "-e", "on run argv\ndo shell script (item 1 of argv) with administrator privileges\nend run", command).Run()
}
