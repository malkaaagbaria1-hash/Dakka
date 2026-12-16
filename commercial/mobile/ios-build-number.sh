#!/usr/bin/env bash
# Prints the next unused iOS build number for app.dakka.delivery: highest of the latest TestFlight and
# App Store build numbers + 1. Uses the App Store Connect integration credentials that Codemagic provides
# to its app-store-connect tool. Fails (no guess) when the app cannot be found or nothing can be read.
set -euo pipefail
bundle=${1:-app.dakka.delivery}
json=$(app-store-connect apps list --bundle-id-identifier "$bundle" --strict-match-identifier --json)
app=$(printf '%s' "$json" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const a=JSON.parse(s);if(!Array.isArray(a)||a.length!==1||!/^\d+$/.test(a[0].id))process.exit(1);console.log(a[0].id)})") || { echo "App $bundle not found in App Store Connect" >&2; exit 1; }
latest() { app-store-connect "$1" "$app" 2>/dev/null | tail -1 | tr -dc '0-9' || true; }
tf=$(latest get-latest-testflight-build-number); as=$(latest get-latest-app-store-build-number)
[[ -n "$tf$as" ]] || { echo "Could not read existing build numbers; set DAKKA_IOS_BUILD manually" >&2; exit 1; }
echo $(( ${tf:-0} > ${as:-0} ? ${tf:-0} + 1 : ${as:-0} + 1 ))
