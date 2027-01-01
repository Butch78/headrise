#!/usr/bin/env bash
# Makes the key that signs the Android app, once, and gives it to GitHub Actions as two secrets. The backup stays in
# ~/.config/headrise/android-signing. Without it, a lost key means installing the app anew. Needs gh, signed in.
set -euo pipefail
umask 077
repository=${1:-Butch78/headrise}
folder=$HOME/.config/headrise/android-signing
gh auth status -h github.com > /dev/null 2>&1 || { echo "Sign in first, with: gh auth login -h github.com" >&2; exit 1; }
there=$(gh secret list -R "$repository")
if [ ! -f "$folder/headrise.p12" ]; then
  if grep -qw ANDROID_KEYSTORE <<< "$there"; then
    echo "GitHub already has a key, and this computer does not. Nothing was changed." >&2
    exit 1
  fi
  mkdir -p "$folder"
  cd "$folder"
  trap 'rm -f "$folder"/{key.pem,cert.pem,new.p12}' EXIT
  openssl rand -hex 24 | tr -d '\n' > password
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -sha256 -days 36500 -subj /CN=Headrise \
    -keyout key.pem -out cert.pem 2> /dev/null
  openssl pkcs12 -export -inkey key.pem -in cert.pem -name headrise -passout file:password -out new.p12
  mv new.p12 headrise.p12
fi
cd "$folder"
base64 -w0 headrise.p12 | gh secret set ANDROID_KEYSTORE -R "$repository"
gh secret set ANDROID_KEYSTORE_PASSWORD -R "$repository" < password
echo "Done. The backup is in $folder"
openssl pkcs12 -in headrise.p12 -passin file:password -nokeys 2> /dev/null | openssl x509 -noout -fingerprint -sha256
