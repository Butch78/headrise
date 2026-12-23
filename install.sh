#!/usr/bin/env bash
# Builds desk-stretch and installs it for this user: the program, the login service and the bar
# icon. Run it again to update. ./uninstall.sh takes it all out.
set -euo pipefail
cd "$(dirname "$0")"

app="$HOME/.local/share/desk-stretch"
plugin="$HOME/.config/omarchy/plugins/aylwardm.posture"

[ -f vendor/movenet.onnx ] && [ -e vendor/onnxruntime/lib/libonnxruntime.so ] || ./setup.sh
cargo build --release

systemctl --user stop desk-stretch.service 2>/dev/null || true
if pgrep -x desk-stretch >/dev/null; then
  echo "A monitor is still running in a terminal. Stop it there with Ctrl+C, then run this again." >&2
  exit 1
fi

mkdir -p "$app/bin" "$app/lib" "$app/glow" "$plugin/i18n" "$HOME/.config/systemd/user"
install -m 755 target/release/desk-stretch "$app/bin/"
install -m 644 vendor/movenet.onnx "$app/"
install -m 755 vendor/onnxruntime/lib/libonnxruntime.so.1 "$app/lib/"
install -m 644 glow/*.qml "$app/glow/"
install -m 644 plugin/manifest.json plugin/BarWidget.qml "$plugin/"
install -m 644 plugin/i18n/*.json "$plugin/i18n/"
install -m 644 desk-stretch.service "$HOME/.config/systemd/user/"

systemctl --user daemon-reload
systemctl --user enable desk-stretch.service
systemctl --user restart desk-stretch.service
omarchy plugin enable aylwardm.posture

sleep 2
if systemctl --user is-active --quiet desk-stretch.service; then
  echo "Installed. It is running now and starts at login. Look for the seat icon in the bar."
else
  echo "Installed, but the monitor did not start. See: journalctl --user -u desk-stretch -n 20" >&2
  exit 1
fi
