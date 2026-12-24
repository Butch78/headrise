#!/usr/bin/env bash
# Opens your gym in the browser, already signed in, and shows a code to open it on your phone.
# "./app.sh out" signs out every browser.
set -euo pipefail
cd "$(dirname "$0")"
config="$HOME/.config/headrise/sync.env"
if [ ! -f "$config" ]; then
  echo "Run $PWD/setup.sh first. It puts the app in your own Cloudflare account."
  exit 1
fi
set -a
. "$config"
set +a
node=$(systemctl --user show headrise-sync.service -p ExecStart | sed -n 's/.*path=\([^ ]*\) .*/\1/p')
app() {
  "$node" src/main.ts "$1" || { echo "That did not work. If you have not run $PWD/setup.sh since the last update, do that first." >&2; exit 1; }
}

if [ "${1:-}" = out ]; then
  app out
  exit
fi

link=$(app code 2>/dev/null)
xdg-open "$link" >/dev/null 2>&1 || echo "Open this in your browser: $link"

phone=$(app code 2>/dev/null)
echo "Your gym is open in the browser. On your phone, scan this:"
echo
if command -v qrencode >/dev/null; then qrencode -t ANSIUTF8 -m 2 "$phone"; fi
echo "Or open ${phone%%/#*} and type ${phone##*#}"
echo "The code works once, within 10 minutes. Your phone then stays signed in."
