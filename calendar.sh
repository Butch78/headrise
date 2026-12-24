#!/usr/bin/env bash
# Counts gym sessions from your calendar. Off until you run this. "./calendar.sh remove" stops it.
#
# A small timer fetches the calendar every 3 hours, apart from the monitor, which has no internet
# access. Events with "gym" or "nsuns" in the title count once they are over. Only when they took
# place is kept, no titles and no other events.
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
read -rsp "Paste the address (it stays hidden): " address
echo
case "$address" in
  https://*) ;;
  *) echo "That is not an https address." >&2; exit 1 ;;
esac
if [[ "$address" == *[[:space:]\"\\]* ]]; then
  echo "That address has characters that do not belong there." >&2
  exit 1
fi

mkdir -p "$(dirname "$config")" "$units"
new=$(mktemp "$config.XXXXXX")
trap 'rm -f "$new"' EXIT
# In a file, because anyone on this computer can see the words of a running command.
cat > "$new" <<CURL
url = "$address"
proto = "=https"
fail
silent
show-error
max-time = 60
CURL
echo "Trying it..."
curl --config "$new" | "$program" gym calendar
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
Description=Read your calendar every 3 hours

[Timer]
OnActiveSec=5min
OnUnitActiveSec=3h

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable headrise-calendar.timer
systemctl --user restart headrise-calendar.timer
echo "Done. Your calendar is read every 3 hours."
