#!/usr/bin/env bash
# Run only on an ephemeral Mac signing runner with a Developer ID identity.
set -euo pipefail
: "${CSC_NAME:?Set the Developer ID Application certificate name without its prefix}"
: "${APPLE_TEAM_ID:?Missing Apple team}"
: "${APPLE_ID:?Missing Apple account}"
: "${APPLE_APP_SPECIFIC_PASSWORD:?Missing notarization credential}"
arch="${AEGIS_BUILD_ARCH:?Missing architecture}"
case "$arch" in
  arm64) appDir=mac-arm64 ;;
  x64) appDir=mac ;;
  *) exit 2 ;;
esac
version=$(node -p "require('./package.json').version")
identity="Developer ID Application: $CSC_NAME"
recovery="desktop/bin/mac-$arch/Aegis Recovery.app"
recovery_zip="release/Aegis-Recovery-$version-mac-$arch.zip"
dmg="release/Aegis-$version-mac-$arch.dmg"
app="release/$appDir/Aegis AI Blocker.app"
notarize() {
  xcrun notarytool submit "$1" --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --wait
  xcrun stapler staple "$2"
  xcrun stapler validate "$2"
}
codesign --force --timestamp --options runtime --sign "$identity" "$recovery"
ditto -c -k --keepParent "$recovery" "$recovery_zip"
notarize "$recovery_zip" "$recovery"
ditto -c -k --keepParent "$recovery" "$recovery_zip"
npx --no-install electron-builder --config electron-builder.yml --mac "--$arch" --publish never -c.forceCodeSigning=true
codesign --force --timestamp --sign "$identity" "$dmg"
notarize "$dmg" "$dmg"
for binary in "$app" "$app/Contents/Resources/helper/aegis-helper" "$recovery"; do
  codesign --verify --strict --verbose=2 -R="anchor apple generic and certificate leaf[subject.OU] = \"$APPLE_TEAM_ID\"" "$binary"
done
for bundle in "$app" "$recovery"; do
  xcrun stapler validate "$bundle"
  spctl --assess --type execute --verbose "$bundle"
done
