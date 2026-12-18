#!/usr/bin/env bash
# Prints the next unused iOS build number for app.dakka.delivery: highest of the latest TestFlight and
# App Store build numbers + 1. Uses the App Store Connect integration credentials that Codemagic provides
# to its app-store-connect tool. Fails (no guess) when the app cannot be found or nothing can be read.
set -euo pipefail
bundle=${1:-app.dakka.delivery}
json=$(app-store-connect apps list --bundle-id-identifier "$bundle" --strict-match-identifier --json)
app=$(printf '%s' "$json" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const a=JSON.parse(s);if(!Array.isArray(a)||a.length!==1||a[0]?.attributes?.bundleId!==process.argv[1]||!/^\d+$/.test(a[0].id))process.exit(1);console.log(a[0].id)})" "$bundle") || { echo "No unique matching app record for $bundle in App Store Connect" >&2; exit 1; }
echo "Verified exact App Store Connect app record" >&2
latest() {
  local response value
  if ! response=$(app-store-connect "$1" "$app" 2>/dev/null); then
    echo "Cannot verify $1. Confirm the build number and set DAKKA_IOS_BUILD manually." >&2
    return 1
  fi
  value=$(printf '%s\n' "$response" | tail -1 | tr -d '\r')
  # A CLI error, dotted marketing version or date must never become a guessed build.
  if [[ -n "$value" && ! "$value" =~ ^(0|[1-9][0-9]{0,8})$ ]]; then
    echo "Unexpected build number. Set DAKKA_IOS_BUILD manually." >&2
    return 1
  fi
  printf '%s' "$value"
}
tf=$(latest get-latest-testflight-build-number) || exit 1
as=$(latest get-latest-app-store-build-number) || exit 1
[[ -n "$tf$as" ]] || { echo "Could not read existing build numbers; set DAKKA_IOS_BUILD manually" >&2; exit 1; }
next=$(( ${tf:-0} > ${as:-0} ? ${tf:-0} + 1 : ${as:-0} + 1 ))
(( next <= 999999999 )) || { echo "Build number exceeds the workflow limit" >&2; exit 1; }
echo "$next"
