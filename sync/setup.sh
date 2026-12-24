#!/usr/bin/env bash
# Sends your posture history and gym sessions to a private database in your own Cloudflare account, so
# several devices can share them, and puts the gym app for your browser there. Run it again after an
# update. Off until you run this. "./setup.sh remove" stops it and deletes that
# database; the history on this device stays.
#
# On another device: copy ~/.config/headrise/sync.env there first, then run this.
set -euo pipefail
cd "$(dirname "$0")"
here=$PWD
config="$HOME/.config/headrise/sync.env"
units="$HOME/.config/systemd/user"
export ALCHEMY_TELEMETRY_DISABLED=1

# Uses the npm on your PATH, or the one mise can provide.
with_node() {
  if npm --version >/dev/null 2>&1; then "$@"; else mise exec node@26 -- "$@"; fi
}
alchemy() { with_node npx --no-install alchemy "$@"; }

if [ "${1:-}" = remove ]; then
  systemctl --user disable --now headrise-sync.timer || true
  rm -f "$units"/headrise-sync.{service,timer}
  systemctl --user daemon-reload
  if [ -d .alchemy ]; then
    # The database is protected from being deleted by accident. This is on purpose.
    [ -d dist ] || with_node npm run --silent build
    HEADRISE_REMOVE=yes alchemy deploy --stage main --env-file "$config"
    HEADRISE_REMOVE=yes alchemy destroy --stage main --env-file "$config"
  fi
  echo "Syncing is off. $config is still there if you want to delete it."
  exit 0
fi

with_node npm ci --no-audit --no-fund --loglevel=error

if [ ! -f "$config" ]; then
  mkdir -p "$(dirname "$config")"
  (umask 077 && echo "HEADRISE_TOKEN=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" > "$config")
fi

# The device that set it up also brings it up to date.
if ! grep -q '^HEADRISE_URL=' "$config" || [ -d .alchemy/state/Headrise/main ]; then
  with_node npm run --silent build
  if ! alchemy profile show 2>/dev/null | grep -qi cloudflare; then
    alchemy profile edit --add Cloudflare
  fi
  alchemy deploy --stage main --env-file "$config"
fi
if ! grep -q '^HEADRISE_URL=' "$config"; then
  url=$(alchemy state read Headrise/main/output --backend local | jq -er '.. | .url? // empty' | head -1)
  echo "HEADRISE_URL=${url%/}" >> "$config"
fi

node=$(with_node node -p process.execPath)
mkdir -p "$units"
cat > "$units/headrise-sync.service" <<UNIT
[Unit]
Description=Share posture checks and gym sessions through your Cloudflare database

[Service]
Type=oneshot
EnvironmentFile=%h/.config/headrise/sync.env
ExecStart="$node" "$here/src/main.ts" push
UNIT
cat > "$units/headrise-sync.timer" <<UNIT
[Unit]
Description=Share posture checks and gym sessions every 15 minutes

[Timer]
OnActiveSec=1min
OnUnitActiveSec=15min

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable headrise-sync.timer
systemctl --user restart headrise-sync.timer
systemctl --user start headrise-sync.service
journalctl --user -u headrise-sync -n 3 --no-pager -o cat
echo "Syncing every 15 minutes. See all devices with: $here/days.sh"
echo "Open your gym in the browser or on your phone with: $here/app.sh"
