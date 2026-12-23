#!/usr/bin/env bash
# Publishes this page to your own Cloudflare account. It shows what it will change and asks first.
# "./publish.sh remove" takes the page down.
set -euo pipefail
cd "$(dirname "$0")"
export ALCHEMY_TELEMETRY_DISABLED=1

# Uses the npm on your PATH, or the one mise can provide.
with_node() {
  if npm --version >/dev/null 2>&1; then "$@"; else mise exec node@26 -- "$@"; fi
}

if [ "${1:-}" = remove ]; then
  with_node npx --no-install alchemy destroy --stage main
  exit
fi

with_node npm ci --no-audit --no-fund --loglevel=error
with_node npm run --silent check
with_node npm run --silent test
if ! with_node npx --no-install alchemy profile show 2>/dev/null | grep -qi cloudflare; then
  with_node npx --no-install alchemy profile edit --add Cloudflare
fi
with_node npx --no-install alchemy deploy --stage main
