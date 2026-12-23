#!/usr/bin/env bash
# Removes the program, the login service, the bar icon and the saved posture.
set -uo pipefail
systemctl --user disable --now desk-stretch.service
rm -f "$HOME/.config/systemd/user/desk-stretch.service"
systemctl --user daemon-reload
omarchy plugin disable aylwardm.posture
rm -rf "$HOME/.config/omarchy/plugins/aylwardm.posture" "$HOME/.local/share/desk-stretch" "$HOME/.local/state/desk-stretch"
echo "Removed."
