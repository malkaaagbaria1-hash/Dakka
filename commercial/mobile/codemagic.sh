#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mode=${1:-}
source_dir="$PWD"
case "$mode" in
  simulator)
    simulator_dir=$(mktemp -d)
    node ios-simulator.cjs "$simulator_dir"
    cd "$simulator_dir"
    ;;
  signing-check)
    # Local artifact only. This number is never submitted to App Store Connect.
    DAKKA_IOS_BUILD=1
    ;;
  private-export)
    # No publishing step. Recheck the number before any later upload.
    DAKKA_IOS_BUILD=$(bash ./ios-build-number.sh)
    [[ "$DAKKA_IOS_BUILD" =~ ^[1-9][0-9]{0,8}$ ]] || exit 1
    echo "Private archive build number $DAKKA_IOS_BUILD"
    ;;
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
expected_origin=https://dakka.co.il
if [[ "$mode" == simulator ]]; then expected_origin=https://staging-188-191-147-129.sslip.io; fi
node -e "require('assert').strictEqual(require('./capacitor.config.json').server.url,process.argv[1])" "$expected_origin"
./node_modules/.bin/cap sync ios
if [[ "$mode" == simulator ]]; then node preflight.cjs --ios --simulator
else node preflight.cjs --ios
fi
cd ios/App
cmp <(node -p "require('../../capacitor.config.json').server.url") <(node -p "require('./App/capacitor.config.json').server.url")
for file in App/Info.plist App/PrivacyInfo.xcprivacy App/App.entitlements; do plutil -lint "$file"; done
if [[ "$mode" == simulator ]]; then
  xcodebuild -workspace App.xcworkspace -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$CM_BUILD_DIR/Derived" CODE_SIGNING_ALLOWED=NO build
  app="$CM_BUILD_DIR/Derived/Build/Products/Debug-iphonesimulator/App.app"
  test -s "$app/App"
  node -e "require('assert').strictEqual(require(process.argv[1]).server.url,process.argv[2])" "$app/capacitor.config.json" "$expected_origin"
  ditto -c -k --keepParent "$app" "$out/Dakka-simulator.zip"
  if [[ "${DAKKA_SIMULATOR_SMOKE:-0}" == 1 ]]; then
    checker="$source_dir/../tests/ios-capture"
    npm ci --prefix "$checker" --ignore-scripts --no-audit --no-fund
    node --test "$checker/check.test.cjs"
    locale="${DAKKA_SIMULATOR_LOCALE:-he}"
    [[ "$locale" == he || "$locale" == en ]] || exit 1
    route_failures=0
    for group in medium large; do
      # Use a fresh simulator only. No real accounts or customer data.
      device=$(node "$source_dir/ios-simulator.cjs" --create-phone "$group")
      [[ "$device" =~ ^[0-9A-Fa-f-]{36}$ ]]
      trap 'xcrun simctl shutdown "$device" >/dev/null 2>&1 || true' EXIT
      xcrun simctl bootstatus "$device" -b
      xcrun simctl install "$device" "$app"
      SIMCTL_CHILD_DAKKA_SMOKE=1 SIMCTL_CHILD_DAKKA_SMOKE_LOCALE="$locale" xcrun simctl launch "$device" app.dakka.delivery
      data=$(xcrun simctl get_app_container "$device" app.dakka.delivery data)
      for n in {1..55}; do
        [[ -s "$data/tmp/dakka-ready" ]] && break
        sleep 1
      done
      node "$source_dir/ios-simulator.cjs" --capture "$device" "$out/Dakka-$group-staging-launch.png"
      test -s "$out/Dakka-$group-staging-launch.png"
      node "$source_dir/ios-simulator.cjs" --check-size "$group" "$out/Dakka-$group-staging-launch.png"
      test -s "$data/tmp/dakka-ready" || { echo "Foreground staging login not confirmed"; exit 1; }
      [[ "$(cat "$data/tmp/dakka-ready")" == "$locale" ]] || exit 1
      echo "PASS foreground staging login visible in $locale"
      printf '%s' "$locale" > "$data/tmp/dakka-login-captured"
      for n in {1..75}; do
        [[ -s "$data/tmp/dakka-map-ready" ]] && break
        sleep 1
      done
      test -s "$data/tmp/dakka-route-click" || { echo "Staging route button not confirmed"; exit 1; }
      echo "PASS staging native route button click"
      checked="$out/Dakka-$group-native-route.png"
      test ! -e "$checked"
      rendered=0
      for attempt in 1 2 3 4; do
        sleep 8
        raw="$out/Dakka-$group-$attempt-raw.png"
        node "$source_dir/ios-simulator.cjs" --capture "$device" "$raw"
        test -s "$data/tmp/dakka-map-ready" || break
        if node "$checker/check.cjs" "$group" "$raw" "$checked"; then rendered=1; break; fi
      done
      if [[ "$rendered" == 1 && -s "$data/tmp/dakka-map-ready" && -s "$checked" ]]; then
        [[ "$(cat "$data/tmp/dakka-map-ready")" == "$locale" ]] || exit 1
        echo "PASS native MapKit road directions and both annotations on $group in $locale"
      else
        echo "Native MapKit route or rendered background not confirmed on $group"
        route_failures=$((route_failures + 1))
      fi
      xcrun simctl shutdown "$device"
      trap - EXIT
    done
    test "$route_failures" -eq 0 || exit 1
  fi
  exit 0
fi
# Only use previously provisioned signing files. No certificate creation or revocation.
/usr/bin/sed -i '' -E "s/CURRENT_PROJECT_VERSION = [0-9]+;/CURRENT_PROJECT_VERSION = $DAKKA_IOS_BUILD;/g" App.xcodeproj/project.pbxproj
if [[ "$mode" == testflight ]]; then
  xcode-project use-profiles --project App.xcodeproj --custom-export-options '{"testFlightInternalTestingOnly":true}'
  [[ "$(plutil -extract testFlightInternalTestingOnly raw "$HOME/export_options.plist")" == true ]]
  echo "Verified internal testing only export"
else
  xcode-project use-profiles --project App.xcodeproj
fi
xcode-project build-ipa --workspace App.xcworkspace --scheme App --archive-directory "$CM_BUILD_DIR/archives" --ipa-directory "$out"
shopt -s nullglob
ipas=("$out"/*.ipa)
[[ ${#ipas[@]} == 1 ]]
check=$(mktemp -d)
unzip -q "${ipas[0]}" -d "$check"
app="$check/Payload/App.app"
codesign --verify --deep --strict "$app"
node -e "require('assert').strictEqual(require(process.argv[1]).server.url,process.argv[2])" "$app/capacitor.config.json" "$expected_origin"
[[ "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" == app.dakka.delivery ]]
[[ "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" == "$DAKKA_IOS_BUILD" ]]
codesign -d --entitlements :- "$app" > "$check/entitlements.plist" 2>/dev/null
[[ "$(plutil -extract aps-environment raw "$check/entitlements.plist")" == production ]]
security cms -D -i "$app/embedded.mobileprovision" > "$check/profile.plist"
node ../../verify-profile.cjs "$check/profile.plist" "$check/entitlements.plist"
test -s "$app/PrivacyInfo.xcprivacy"
for dsym in "$CM_BUILD_DIR"/archives/*.xcarchive/dSYMs/*.dSYM; do
  ditto -c -k --keepParent "$dsym" "$out/$(basename "$dsym").zip"
done
