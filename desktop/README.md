# Aegis for Mac and Windows

Aegis Desktop is a local app: choose a policy, click **Turn protection on**, and
approve your computer's administrator prompt. No terminal commands are needed
for installation or everyday use.

## Install a preview

- **Mac:** open the `.dmg`, drag Aegis AI Blocker to Applications, and open it.
- **Windows:** open the `-setup.exe` installer, then open Aegis from Start.
- **Browser:** unzip `Aegis-Browser-Extension.zip`, open your browser's Extensions
  page, enable Developer mode, choose Load unpacked, and select the extracted
  folder containing `manifest.json`. No terminal or build tools are needed.

These are **unsigned preview builds**, not store releases. Public distribution
still needs Apple Developer signing/notarization, Windows signing, and browser
store review. Do not instruct users to disable platform security protections.
The website's installer/store buttons accept published HTTPS URLs through
`.env.example`; unset URLs display preview availability honestly.

## Everyday use

1. Choose a preset such as Focus or Strict no-AI.
2. Use Exceptions to keep a site available or add your own hostname.
3. Click Turn protection on (or Apply changes), then approve the OS prompt.
4. Check the installed-rule status inside the app. Reopen an already-loaded site.
5. Turn protection off in the app **before uninstalling**. System rules remain
   installed when the app closes, and deleting the app does not remove them.

The desktop app blocks **exact listed hostnames**, plus explicit `www` aliases,
using the system hosts file. It cannot express wildcard subdomains. VPNs,
proxies, independent DNS resolvers and existing connections can bypass these
rules. The browser extension covers subdomains within the installed browser.
Neither is a tamper-proof parental-control or exam-enforcement system.

Settings stay on the device. Desktop and extension settings are independent
from the web dashboard. The desktop preview bundles its rule pack; install a
new build for updated rules. There is no background service or automatic updater.
Desktop previews, like the extension, do not implement the web export license
check; resolve distribution/licensing before a commercial desktop launch.

## Architecture and safeguards

- React renderer with a dedicated offline entry point and no cloud credentials.
- Sandboxed Electron window, context isolation, no Node access in the renderer,
  local-only protocol, restricted navigation, CSP, denied web permissions.
- Three narrow IPC calls: read status, apply validated domains, disable.
  Only the app's top-level frame can invoke them; there is no arbitrary command,
  file path, URL, or shell interface exposed to the page.
- A small Go helper implements `status`, `apply <request.json>`, and `disable`.
  Its target is fixed to the system hosts file. The helper validates a bounded
  request and writes only its marked section; surrounding content is preserved.
- The helper refuses malformed/duplicate rule sections, symlink targets, and
  concurrent edits. It prepares a replacement in the same directory and checks
  the original before replacing it. Unix ownership/mode and Windows replacement
  security semantics are preserved. Advisory locking coordinates Aegis writers;
  unrelated editors can still race after the final check.
- Administrator elevation uses macOS's native AppleScript permission dialog or
  Windows UAC. No password is stored. Cancellation returns a fresh status check.
- The app reads installed rules after applying them; selected preferences alone
  never imply that protection is active.

## Developer builds

Requires Node 22.12+ (24 recommended), Go 1.23+, and macOS or Windows.

```sh
npm ci
npm run test:desktop
npm run desktop:build
npm run desktop:dev
npm run desktop:package
npm run package:extension
```

`desktop:dev` starts the real application; changing protection prompts for admin
permission. For UI-only tests, set `AEGIS_DESKTOP_DEMO=1` when launching Electron.
The app prominently labels this simulation, and packaged apps ignore that flag.
Never exercise real elevation during automated tests.

GitHub Actions builds Mac Apple silicon, Mac Intel, and Windows x64 preview
artifacts. `release/`, `dist-desktop/`, `desktop/app/`, and `desktop/bin/` are
ignored generated outputs. The staged app contains no npm runtime dependencies.
Packaging fails if the native helper for the requested platform and architecture
is missing. Build each target's helper before packaging; architecture flags apply
to every platform in an electron-builder invocation.

Packaging uses a patched `tar` 8 override for electron-builder's file-based
create/extract calls, covered by a compatibility test. Native npm rebuilding is
disabled (`npmRebuild: false`): the application has no native npm modules. If
adding one, re-evaluate node-gyp's streaming tar API compatibility first. Remaining
moderate packaging-only glob/minimatch advisories are not included in the app;
keep tracking their upstream fixes. The normal high-severity audit gate remains.

Before a public release, perform elevated on/off testing on disposable Mac and
Windows machines, inspect the installed hostname behavior in target browsers,
and complete signing/notarization. Automated helper tests modify temporary files
only; they do not prove a successful OS permission prompt on every target system.
