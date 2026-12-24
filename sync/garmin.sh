#!/usr/bin/env bash
# Connects your own Garmin data. Off until you run this. "./garmin.sh remove" deletes the key here.
# "./garmin.sh look" shows which fields your watch fills in: their names, never what is in them.
set -euo pipefail
cd "$(dirname "$0")"
store="$HOME/.config/headrise/garmin.key"

if [ "${1:-}" = remove ]; then
  rm -f "$store"
  echo "The key is deleted here. Delete it in Garmin Connect too, under Personal API Key."
  exit 0
fi

node=$(systemctl --user show headrise-sync.service -p ExecStart | sed -n 's/.*path=\([^ ]*\) .*/\1/p')
[ -x "$node" ] || { echo "Run $PWD/setup.sh first." >&2; exit 1; }

if [ "${1:-}" = look ]; then
  [ -f "$store" ] || { echo "Run $PWD/garmin.sh first." >&2; exit 1; }
  exec "$node" src/look.ts "$store"
fi

cat <<'TEXT'
Create a key at https://connect.garmin.com/app/settings/personalApiToken and choose how long it
lasts. Garmin shows it only once. It can read your Garmin data, so it is stored in a file that only
you can read, and sent to nobody but Garmin.

TEXT
mkdir -p "$(dirname "$store")"
new=$(mktemp "$store.XXXXXX")
trap 'rm -f "$new"' EXIT
while true; do
  read -rsp "Copy the key and press Enter here, or paste it (it stays hidden): " key
  echo
  if [ -z "$key" ] && command -v wl-paste >/dev/null; then
    key=$(wl-paste --no-newline 2>/dev/null || true)
  fi
  # What terminals wrap around a paste, other invisible characters and spaces are not part of it.
  key=$(printf '%s' "$key" | sed -E $'s/\x1b\\[[0-9;]*[A-Za-z~]//g' | tr -d '[:cntrl:][:space:]')
  case "$key" in
    "") echo "There was no key." ;;
    http*) echo "That is an address, not a key." ;;
    *)
      printf '%s\n' "$key" > "$new"
      echo "Trying it (${#key} characters)..."
      if "$node" src/look.ts "$new" try; then break; fi
      ;;
  esac
  echo "Try again, or press Ctrl+C to stop."
  echo
done
mv "$new" "$store"
echo "Done. Garmin accepts the key."
