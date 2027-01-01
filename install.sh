#!/usr/bin/env bash
# Builds headrise and installs it for this user: the program, the login service and the bar
# icon. Run it again to update, or let ./update.sh do that. ./uninstall.sh takes it all out.
set -euo pipefail
cd "$(dirname "$0")"

app="$HOME/.local/share/headrise"
plugin="$HOME/.config/omarchy/plugins/aylwardm.headrise"

[ -f vendor/movenet.onnx ] && [ -e vendor/onnxruntime/lib/libonnxruntime.so ] || ./setup.sh
cargo build --release

# Before version 1.1 this was called desk-stretch.
# One at a time: asked for both, systemctl stops neither if one does not exist.
for old in headrise desk-stretch; do
  systemctl --user stop "$old.service" 2>/dev/null || true
done
# The calendar starts the program for a moment too.
for _ in 1 2 3 4 5; do
  pgrep -x 'headrise|desk-stretch' >/dev/null || break
  sleep 1
done
if pgrep -x 'headrise|desk-stretch' >/dev/null; then
  echo "A monitor is still running, probably in a terminal. Stop it with Ctrl+C, then run this again." >&2
  exit 1
fi

mkdir -p "$app/bin" "$app/lib" "$app/glow" "$app/stretch" "$plugin/i18n" "$HOME/.config/systemd/user"
install -m 755 target/release/headrise "$app/bin/"
install -m 644 vendor/movenet.onnx "$app/"
install -m 755 vendor/onnxruntime/lib/libonnxruntime.so.1 "$app/lib/"
install -m 644 glow/*.qml "$app/glow/"
install -m 644 stretch/* "$app/stretch/"
install -m 644 plugin/manifest.json plugin/*.qml "$plugin/"
install -m 644 plugin/i18n/*.json "$plugin/i18n/"
install -m 644 headrise.service "$HOME/.config/systemd/user/"
# For update.sh: which version this is, if it is exactly one.
if git diff --quiet HEAD -- 2>/dev/null; then git rev-parse HEAD > "$app/commit"; else rm -f "$app/commit"; fi

old_state="$HOME/.local/state/desk-stretch"
new_state="$HOME/.local/state/headrise"
if [ -f "$old_state/posture" ] && [ ! -e "$new_state/posture" ]; then
  mkdir -p "$new_state"
  cp -p "$old_state/posture" "$new_state/"
fi
if [ -f "$HOME/.config/systemd/user/desk-stretch.service" ]; then
  systemctl --user disable desk-stretch.service || true
  omarchy plugin disable aylwardm.posture || true
  rm -f "$HOME/.config/systemd/user/desk-stretch.service"
  rm -rf "$HOME/.config/omarchy/plugins/aylwardm.posture" "$HOME/.local/share/desk-stretch" "$old_state"
fi

# Before version 1.16 the calendar was read every 3 hours, too seldom for the background.
calendar="$HOME/.config/systemd/user/headrise-calendar.timer"
if grep -qs "OnUnitActiveSec=3h" "$calendar"; then
  sed -i "s/every 3 hours/every 30 minutes/; s/^OnActiveSec=.*/OnActiveSec=1min/; s/OnUnitActiveSec=3h/OnUnitActiveSec=30min/" "$calendar"
  systemctl --user daemon-reload
  systemctl --user restart headrise-calendar.timer
fi

systemctl --user daemon-reload
systemctl --user enable headrise.service
systemctl --user restart headrise.service
omarchy plugin enable aylwardm.headrise

sleep 2
if systemctl --user is-active --quiet headrise.service; then
  echo "Installed. It is running now and starts at login. Look for the seat icon in the bar."
else
  echo "Installed, but the monitor did not start. See: journalctl --user -u headrise -n 20" >&2
  exit 1
fi
