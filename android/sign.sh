#!/usr/bin/env bash
# Signs the app: ./sign.sh unsigned.apk signed.apk, with ANDROID_KEYSTORE (the .p12 in base64) and
# ANDROID_KEYSTORE_PASSWORD. Stops if it is another key than the one that the site and the phone know.
set -euo pipefail
: "${ANDROID_KEYSTORE:?The secret ANDROID_KEYSTORE is missing}" "${ANDROID_KEYSTORE_PASSWORD:?The secret ANDROID_KEYSTORE_PASSWORD is missing}"
tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)
store=$(mktemp)
trap 'rm -f "$store"' EXIT
base64 -d <<< "$ANDROID_KEYSTORE" > "$store"
"$tools/zipalign" -P 16 -f 4 "$1" "$2"
"$tools/apksigner" sign --ks "$store" --ks-type PKCS12 --ks-key-alias headrise --ks-pass env:ANDROID_KEYSTORE_PASSWORD "$2"
known=$(grep -oE '([0-9A-F]{2}:){31}[0-9A-F]{2}' ../sync/src/phone.ts | tr -d : | tr '[:upper:]' '[:lower:]')
"$tools/apksigner" verify --print-certs "$2" | grep -q "SHA-256 digest: $known" || { echo "This is not the key in sync/src/phone.ts." >&2; exit 1; }
