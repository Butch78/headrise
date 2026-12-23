#!/usr/bin/env bash
# The last two weeks, from all your devices.
set -euo pipefail
set -a
. "$HOME/.config/headrise/sync.env"
exec "$(systemctl --user show headrise-sync.service -p ExecStart | sed -n 's/.*path=\([^ ]*\) .*/\1/p')" "$(dirname "$0")/src/main.ts" days
