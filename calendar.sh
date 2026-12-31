#!/usr/bin/env bash
# Counts gym sessions from your calendar. Off until you run this. "./calendar.sh remove" stops it.
#
# A small timer fetches the calendar every 30 minutes, apart from the monitor, which has no internet
# access. Events with "gym" or "nsuns" in the title count once they are over. Only when they took
# place is kept. While the background shows your week ("headrise background on"), the titles and times of
# the coming days are kept on this computer too.
set -euo pipefail
config="$HOME/.config/headrise/calendar.curl"
units="$HOME/.config/systemd/user"
program="$HOME/.local/share/headrise/bin/headrise"

if [ "${1:-}" = remove ]; then
  systemctl --user disable --now headrise-calendar.timer || true
  rm -f "$units"/headrise-calendar.{service,timer} "$config"
  systemctl --user daemon-reload
  echo "The calendar is no longer read, and its address is deleted here. Sessions it found stay."
  exit 0
fi

[ -x "$program" ] || { echo "Run ./install.sh first." >&2; exit 1; }

cat <<'TEXT'
In Google Calendar on the web: Settings, then your calendar on the left, then "Integrate calendar",
then copy the "Secret address in iCal format". Anyone with that address can read your calendar, so
it is stored in a file that only you can read. Other calendars with an iCal address work too.

TEXT
# What terminals wrap around a paste, other invisible characters and spaces are not part of it.
clean() {
  sed -E $'s/\x1b\\[[0-9;]*[A-Za-z~]//g' | tr -d '[:cntrl:][:space:]' | sed -E 's#^webcal://#https://#'
}

# Says what is wrong with an address, or nothing. Never shows the address.
wrong_with() {
  case "$1" in
    "") echo "There was no address." ;;
    *https://*https://*) echo "That is more than one address. Paste it only once." ;;
    https://calendar.google.com/*/public/*) echo "That is the public address. The secret one is further down the same page." ;;
    https://*[\"\\]*) echo "That address has characters that do not belong there." ;;
    https://*) ;;
    *) echo "That does not begin with https://." ;;
  esac
}

mkdir -p "$(dirname "$config")" "$units"
new=$(mktemp "$config.XXXXXX")
trap 'rm -f "$new"' EXIT
while true; do
  read -rsp "Copy the address and press Enter here, or paste it (it stays hidden): " address
  echo
  if [ -z "$address" ] && command -v wl-paste >/dev/null; then
    address=$(wl-paste --no-newline 2>/dev/null || true)
  fi
  address=$(printf '%s' "$address" | clean)
  problem=$(wrong_with "$address")
  if [ -z "$problem" ]; then
    # In a file, because anyone on this computer can see the words of a running command.
    cat > "$new" <<CURL
url = "$address"
proto = "=https"
globoff
fail
silent
show-error
max-time = 60
CURL
    echo "Trying it (${#address} characters)..."
    if calendar=$(curl --config "$new"); then
      printf '%s\n' "$calendar" | "$program" gym calendar && break
      problem="That address works, but it is not a calendar."
    else
      problem="The calendar could not be fetched. After a 404, check that it is the secret address."
    fi
  fi
  echo "$problem Try again, or press Ctrl+C to stop."
  echo
done
mv "$new" "$config"

cat > "$units/headrise-calendar.service" <<'UNIT'
[Unit]
Description=Count gym sessions from your calendar

[Service]
Type=oneshot
ExecStart=/bin/bash -o pipefail -c 'curl --config %h/.config/headrise/calendar.curl | %h/.local/share/headrise/bin/headrise gym calendar'
UNIT
cat > "$units/headrise-calendar.timer" <<'UNIT'
[Unit]
Description=Read your calendar every 30 minutes

[Timer]
OnActiveSec=1min
OnUnitActiveSec=30min

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable headrise-calendar.timer
systemctl --user restart headrise-calendar.timer
echo "Done. Your calendar is read every 30 minutes."
