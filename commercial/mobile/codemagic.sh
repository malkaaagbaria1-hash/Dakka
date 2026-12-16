#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mode=${1:-}
case "$mode" in
  simulator) ;;
  testflight|app-store)
    [[ "${DAKKA_APPROVED_CHANNEL:-}" == "$mode" ]] || { echo "Set the approved channel for this manual run"; exit 1; }
    # Next unused build number from App Store Connect unless set explicitly for this run.
    if [[ -z "${DAKKA_IOS_BUILD:-}" ]]; then DAKKA_IOS_BUILD=$(bash ./ios-build-number.sh); echo "Build number $DAKKA_IOS_BUILD"; fi
    [[ "${DAKKA_IOS_BUILD:-}" =~ ^[1-9][0-9]{0,8}$ ]] || { echo "Set an unused positive App Store build number"; exit 1; }
    ;;
  *) exit 2 ;;
esac
out="${CM_BUILD_DIR:?}/build/ios"
mkdir -p "$out"
npm ci --no-audit --no-fund
node -e "require('assert').strictEqual(require('./capacitor.config.json').server.url,'https://dakka.co.il')"
./node_modules/.bin/cap sync ios
node preflight.cjs --ios
cd ios/App
cmp <(node -p "require('../../capacitor.config.json').server.url") <(node -p "require('./App/capacitor.config.json').server.url")
for file in App/Info.plist App/PrivacyInfo.xcprivacy App/App.entitlements; do plutil -lint "$file"; done
if [[ "$mode" == simulator ]]; then
  xcodebuild -workspace App.xcworkspace -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$CM_BUILD_DIR/Derived" CODE_SIGNING_ALLOWED=NO build
  app="$CM_BUILD_DIR/Derived/Build/Products/Debug-iphonesimulator/App.app"
  test -s "$app/App"
  ditto -c -k --keepParent "$app" "$out/Dakka-simulator.zip"
  exit 0
fi
# Only use previously provisioned signing files. No certificate creation or revocation.
/usr/bin/sed -i '' -E "s/CURRENT_PROJECT_VERSION = [0-9]+;/CURRENT_PROJECT_VERSION = $DAKKA_IOS_BUILD;/g" App.xcodeproj/project.pbxproj
xcode-project use-profiles --project App.xcodeproj
xcode-project build-ipa --workspace App.xcworkspace --scheme App --archive-directory "$CM_BUILD_DIR/archives" --ipa-directory "$out"
shopt -s nullglob
ipas=("$out"/*.ipa)
[[ ${#ipas[@]} == 1 ]]
check=$(mktemp -d)
unzip -q "${ipas[0]}" -d "$check"
app="$check/Payload/App.app"
codesign --verify --deep --strict "$app"
[[ "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" == app.dakka.delivery ]]
[[ "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" == "$DAKKA_IOS_BUILD" ]]
codesign -d --entitlements :- "$app" > "$check/entitlements.plist" 2>/dev/null
[[ "$(plutil -extract aps-environment raw "$check/entitlements.plist")" == production ]]
test -s "$app/PrivacyInfo.xcprivacy"
for dsym in "$CM_BUILD_DIR"/archives/*.xcarchive/dSYMs/*.dSYM; do
  ditto -c -k --keepParent "$dsym" "$out/$(basename "$dsym").zip"
done
