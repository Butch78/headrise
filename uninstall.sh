#!/usr/bin/env bash
# Removes the program, the login service, the bar icon, the saved posture and the history.
# If you set up syncing, run sync/setup.sh remove first.
set -uo pipefail
[ -f "$HOME/.config/headrise/calendar.curl" ] && "$(dirname "$0")/calendar.sh" remove
[ -f "$HOME/.config/systemd/user/headrise-update.timer" ] && "$(dirname "$0")/update.sh" off
systemctl --user disable --now headrise.service
rm -f "$HOME/.config/systemd/user/headrise.service"
systemctl --user daemon-reload
omarchy plugin disable aylwardm.headrise
rm -rf "$HOME/.config/omarchy/plugins/aylwardm.headrise" "$HOME/.local/share/headrise" "$HOME/.local/state/headrise"
echo "Removed."
