#!/usr/bin/env bash
# For the run on GitHub. "before" makes sure that a deployment will reach the app and the database that
# are there, with the right key, and stops it otherwise. "after" makes sure that the new version is live.
set -euo pipefail
cd "$(dirname "$0")"

stop() {
  echo "Stopped: $1" >&2
  exit 1
}
for name in HEADRISE_URL HEADRISE_TOKEN HEADRISE_DATABASE HEADRISE_WORKER CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID; do
  [ -n "${!name:-}" ] || stop "$name is not set. Run sync/automatic.sh on the computer that set up the app."
done

# Prints only the status of the answer. The key is not among the words of the command.
devices() {
  curl -sS -o /dev/null -w '%{http_code}' --max-time 30 -K - <<CURL
url = "$HEADRISE_URL/days?since=9999999999999&offset=0"
header = "Authorization: Bearer $HEADRISE_TOKEN"
CURL
}
cloudflare() {
  curl -sS --max-time 30 -K - <<CURL
url = "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/$1"
header = "Authorization: Bearer $CLOUDFLARE_API_TOKEN"
CURL
}

case "${1:-}" in
  before)
    answer=$(cloudflare "d1/database?name=$HEADRISE_DATABASE&per_page=100")
    [ "$(jq -r .success <<<"$answer")" = true ] ||
      stop "the Cloudflare token may not open D1 databases. Give it the permission Account, D1, Edit."
    [ "$(jq --arg n "$HEADRISE_DATABASE" '[.result[] | select(.name == $n)] | length' <<<"$answer")" = 1 ] ||
      stop "the database was not found, and a deployment would begin an empty one."
    # A Worker that is broken may be mended by a deployment. One that refuses the key may not.
    status=$(devices)
    case "$status" in
      401 | 403) stop "HEADRISE_TOKEN is not the key of the live app. Your devices would be locked out." ;;
      404) stop "there is no app at HEADRISE_URL." ;;
    esac
    echo "The database and the app are there."
    ;;
  after)
    script=$(grep -oE 'assets/index-[^"]+\.js' dist/index.html | head -1)
    [ -n "$script" ] || stop "there is no build to compare with."
    for _ in $(seq 12); do
      if curl -fsS --max-time 30 "$HEADRISE_URL/" | grep -qF "$script" && [ "$(devices)" = 200 ]; then
        echo "The new version is live, and your devices can still reach it."
        exit 0
      fi
      sleep "${PAUSE:-5}"
    done
    stop "the live app is still an older version, or refuses your devices."
    ;;
  *) stop "say before or after." ;;
esac
