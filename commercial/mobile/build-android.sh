#!/bin/bash
# Builds signed Android release files: APK (install directly on a phone) and AAB (Google Play upload).
# Usage (Git Bash):  bash mobile/build-android.sh <https://server> <versionCode> [versionName] [outDir]
# Needs: JDK 21, ANDROID_HOME (Android SDK), signing key in local/secrets/android (see mobile/README.md).
set -euo pipefail
URL=${1:?server URL, e.g. https://dakka.co.il}; CODE=${2:?versionCode (integer, increase every upload)}; NAME=${3:-1.0.$CODE}
cd "$(dirname "$0")"; ROOT=$(pwd)
OUT=${4:-$ROOT/../../Dakka-Android}
case "$URL" in https://dakka.co.il|https://188-191-147-129.sslip.io) ;; *) echo "Unapproved server"; exit 1;; esac
[ -f ../local/secrets/android/keystore.properties ] || [ -n "${DAKKA_ANDROID_SIGNING:-}" ] || { echo "No signing key (local/secrets/android)"; exit 1; }
export ANDROID_HOME=${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}
cp "$ROOT/capacitor.config.json" "$ROOT/.cap.bak"
restore(){ cd "$ROOT"; [ -f .cap.bak ] && mv .cap.bak capacitor.config.json; npx cap sync android >/dev/null 2>&1 || true; }
trap restore EXIT
node -e 'const fs=require("fs"),c=JSON.parse(fs.readFileSync("capacitor.config.json"));c.server.url=new URL(process.argv[1]).origin;fs.writeFileSync("capacitor.config.json",JSON.stringify(c,null,2))' "$URL"
npx cap sync android
node -e 'if(require("./android/app/src/main/assets/capacitor.config.json").server.url!==process.argv[1])throw Error("Capacitor sync failed")' "$URL"
cd android
echo "sdk.dir=$(cygpath -m "$ANDROID_HOME" 2>/dev/null || echo "$ANDROID_HOME")" > local.properties
DAKKA_VERSION_CODE=$CODE DAKKA_VERSION_NAME=$NAME ./gradlew assembleRelease bundleRelease --no-daemon -q
mkdir -p "$OUT"
host=$(node -e 'console.log(new URL(process.argv[1]).hostname.split(".")[0])' "$URL")
cp app/build/outputs/apk/release/app-release.apk "$OUT/Dakka-$NAME-$host.apk"
cp app/build/outputs/bundle/release/app-release.aab "$OUT/Dakka-$NAME-$host.aab"
"$ANDROID_HOME/build-tools/35.0.0/apksigner.bat" verify --print-certs "$OUT/Dakka-$NAME-$host.apk" 2>/dev/null | grep -m1 "Signer #1 certificate DN" || "$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$OUT/Dakka-$NAME-$host.apk"
ls -la "$OUT"
