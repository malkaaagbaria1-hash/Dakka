#!/usr/bin/env bash
# Local function shadows the CLI. No network or signing credentials are used.
set -euo pipefail
cd "$(dirname "$0")/.."
function app-store-connect {
  case "$1" in
    apps) printf '%s\n' "$fixture" ;;
    get-latest-testflight-build-number) printf '%s\n' "$beta" ;;
    get-latest-app-store-build-number) printf '%s\n' "$store"; return "$status" ;;
    *) return 9 ;;
  esac
}
fixture='[{"id":"100","attributes":{"bundleId":"app.dakka.delivery"}}]'
status=0
run_case() {
  local beta=$1 store=$2 expected=$3 actual
  if actual=$(set -e; source mobile/ios-build-number.sh app.dakka.delivery 2>/dev/null); then
    [[ "$expected" != reject && "$actual" == "$expected" ]]
  else
    [[ "$expected" == reject ]]
  fi || { echo "Unexpected result in test $4" >&2; exit 1; }
}
run_case 7 6 8 beta
run_case 8 23 24 store
run_case 8 '' 9 empty-store
run_case '' '' reject no-history
run_case 17 'HTTP 403' reject error
run_case 17 1.0.12 reject marketing
run_case 999999999 1 reject overflow
status=1
run_case 42 31 reject partial-failure
status=0
fixture='[{"id":"1"},{"id":"2"}]'
run_case 7 6 reject ambiguous
fixture='[{"id":"100","attributes":{"bundleId":"app.dakka.other"}}]'
run_case 7 6 reject wrong-bundle
fixture='[]'
run_case 7 6 reject missing-app
echo 'PASS 11 offline iOS build-number cases'
