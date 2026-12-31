#!/usr/bin/env bash
# Reads your own Garmin data every hour: steps, walks, workouts, heart rate, stress and Body Battery.
# Off until you run this. "./garmin.sh key" replaces the key, "./garmin.sh remove" stops it.
# "./garmin.sh look" shows which fields your watch fills in: their names, never what is in them.
set -euo pipefail
cd "$(dirname "$0")"
store="$HOME/.config/headrise/garmin.key"
units="$HOME/.config/systemd/user"

if [ "${1:-}" = remove ]; then
  systemctl --user disable --now headrise-garmin.timer || true
  rm -f "$units"/headrise-garmin.{service,timer} "$store"
  systemctl --user daemon-reload
  echo "Your watch is no longer read, and the key is deleted here. Days it found stay. Delete the key in"
  echo "Garmin Connect too, under Personal API Key."
  exit 0
fi

node=$(systemctl --user show headrise-sync.service -p ExecStart | sed -n 's/.*path=\([^ ]*\) .*/\1/p')
[ -x "$node" ] || { echo "Run $PWD/setup.sh first." >&2; exit 1; }

if [ "${1:-}" = look ]; then
  [ -f "$store" ] || { echo "Run $PWD/garmin.sh first." >&2; exit 1; }
  exec "$node" src/look.ts "$store"
fi

ask() {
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
trap - EXIT
}

if [ "${1:-}" = key ] || [ ! -f "$store" ]; then ask; else echo "Using the key that is stored here."; fi

mkdir -p "$units"
cat > "$units/headrise-garmin.service" <<UNIT
[Unit]
Description=Read your days and workouts from Garmin

[Service]
Type=oneshot
EnvironmentFile=%h/.config/headrise/sync.env
ExecStart="$node" "$PWD/src/main.ts" garmin
UNIT
cat > "$units/headrise-garmin.timer" <<UNIT
[Unit]
Description=Read your days and workouts from Garmin every hour

# Not on the full hour, when Garmin is often too busy to answer.
# By the clock: a reload just when a first run is due would cancel all later ones too.
[Timer]
OnActiveSec=2min
OnCalendar=*:17

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable headrise-garmin.timer
systemctl --user restart headrise-garmin.timer
worked=yes
systemctl --user start headrise-garmin.service || worked=no
journalctl --user -u headrise-garmin -n 12 --no-pager -o cat | grep -v '^headrise-garmin\|^Starting\|^Finished' || true
if [ "$worked" = no ]; then
  echo "That did not work yet. It tries again every hour. If the app is not up to date, push or run setup.sh."
  exit 1
fi
echo "Done. Your watch is read every hour. See it in the app under Health."
