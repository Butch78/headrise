#!/usr/bin/env bash
# Removes the program, the login service, the bar icon and the saved posture.
set -uo pipefail
systemctl --user disable --now headrise.service
rm -f "$HOME/.config/systemd/user/headrise.service"
systemctl --user daemon-reload
omarchy plugin disable aylwardm.headrise
rm -rf "$HOME/.config/omarchy/plugins/aylwardm.headrise" "$HOME/.local/share/headrise" "$HOME/.local/state/headrise"
echo "Removed."
