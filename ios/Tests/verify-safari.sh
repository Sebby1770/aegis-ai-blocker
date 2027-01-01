#!/bin/bash
# Run from the repository root on a Mac. No device, provisioning or Safari
# preferences are required. The WebKit compiler uses a disposable rule store.
set -euo pipefail
build_root=$1
mkdir -p "$build_root"
swiftc -swift-version 6 \
  ios/AegisAIBlocker/RuleStore.swift \
  ios/AegisAIBlocker/RulePackData.generated.swift \
  ios/AegisAIBlocker/PolicyWorkspace.swift \
  ios/AegisAIBlocker/SiteList.swift ios/Tests/SiteListChecks.swift \
  -o "$build_root/check-sites"
"$build_root/check-sites"

swiftc -swift-version 6 \
  ios/AegisAIBlocker/RuleStore.swift \
  ios/AegisAIBlocker/RulePackData.generated.swift \
  ios/AegisAIBlocker/PolicyWorkspace.swift \
  ios/AegisAIBlocker/Space.swift ios/Tests/SpaceChecks.swift \
  -o "$build_root/check-spaces"
"$build_root/check-spaces"

swiftc -swift-version 6 \
  ios/AegisAIBlocker/RuleStore.swift \
  ios/AegisAIBlocker/RulePackData.generated.swift \
  ios/AegisAIBlocker/PolicyWorkspace.swift \
  ios/AegisAIBlocker/Space.swift ios/AegisAIBlocker/TimeFinder.swift \
  ios/Tests/TimeFinderChecks.swift \
  -o "$build_root/check-time-finder"
"$build_root/check-time-finder"

swiftc -swift-version 6 \
  ios/AegisAIBlocker/RuleStore.swift \
  ios/AegisAIBlocker/RulePackData.generated.swift \
  ios/AegisAIBlocker/PolicyWorkspace.swift \
  ios/AegisAIBlocker/SafariController.swift \
  ios/Shared/SafariRules.swift ios/Tests/SafariChecks.swift \
  -o "$build_root/check-safari"
"$build_root/check-safari"

xcodebuild -project ios/AegisAIBlocker.xcodeproj -scheme AegisAIBlocker \
  -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath "$build_root/xcode" CODE_SIGNING_ALLOWED=NO build

app="$build_root/xcode/Build/Products/Release-iphoneos/AegisAIBlocker.app"
extension="$app/PlugIns/SafariBlocker.appex"
test -x "$extension/SafariBlocker"
app_id=$(plutil -extract CFBundleIdentifier raw -o - "$app/Info.plist")
test "$(plutil -extract CFBundleIdentifier raw -o - "$extension/Info.plist")" = "$app_id.Safari"
test "$(plutil -extract NSExtension.NSExtensionPointIdentifier raw -o - "$extension/Info.plist")" = com.apple.Safari.content-blocker
test "$(plutil -extract NSExtension.NSExtensionPrincipalClass raw -o - "$extension/Info.plist")" = SafariBlocker.ContentBlockerRequestHandler
for bundle in "$app" "$extension"; do
  test "$(plutil -extract AegisAppGroup raw -o - "$bundle/Info.plist")" = "group.$app_id"
done
echo "Embedded Safari content blocker, identifiers and shared group verified in unsigned iOS preview."
