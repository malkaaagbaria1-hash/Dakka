#!/usr/bin/env bash
# Trusted Mac only. Use the Apple account configured locally in Xcode.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${1:-} =~ ^[1-9][0-9]*$ ]] || { echo 'Supply a positive build number'; exit 1; }
[[ "$(uname)" = Darwin ]] || { echo 'Requires macOS and Xcode'; exit 1; }
origin=$(node -p 'require("./capacitor.config.json").server.url')
case "$origin" in https://dakka.co.il|https://188-191-147-129.sslip.io) ;; *) exit 1;; esac
curl --max-time 15 -fsS "$origin/healthz" | node -e 'const r=JSON.parse(require("fs").readFileSync(0));if(!r.ok||!r.apns||r.mode!=="pilot")process.exit(1)'
npx --no-install cap sync ios
for f in ios/App/App/{Info.plist,PrivacyInfo.xcprivacy,App.entitlements} ios/ExportOptions.plist; do plutil -lint "$f"; done
out=$(mktemp -d "$HOME/Dakka-iOS-$1.XXXXXX")
archive="$out/Dakka.xcarchive"
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Release \
 -destination 'generic/platform=iOS' -archivePath "$archive" archive -allowProvisioningUpdates \
 DEVELOPMENT_TEAM=T7FDJT5J7H CODE_SIGN_STYLE=Automatic CURRENT_PROJECT_VERSION="$1"
app="$archive/Products/Applications/App.app"
codesign --verify --strict "$app"
codesign -d --entitlements :- "$app" > "$out/entitlements.plist"
plutil -extract aps-environment raw "$out/entitlements.plist"
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = app.dakka.delivery
test "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" = "$1"
test -f "$app/PrivacyInfo.xcprivacy"
echo "$archive"
if [[ ${2:-} == --upload-internal ]]; then
 test "$(plutil -extract testFlightInternalTestingOnly raw ios/ExportOptions.plist)" = true
 xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist ios/ExportOptions.plist \
  -exportPath "$out/export" -allowProvisioningUpdates
fi
