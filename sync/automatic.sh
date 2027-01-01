#!/usr/bin/env bash
# Lets GitHub deploy the gym app whenever a change to it is pushed. Stores what that needs as encrypted
# secrets of your repository: the key and address of your app, and the name of its database.
# "./automatic.sh off" deletes them again.
set -euo pipefail
cd "$(dirname "$0")"
config="$HOME/.config/headrise/sync.env"
state=.alchemy/state/Headrise/main/History.json
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

if [ "${1:-}" = off ]; then
  for name in HEADRISE_TOKEN HEADRISE_URL HEADRISE_DATABASE HEADRISE_GARMIN; do gh secret delete "$name" --repo "$repo" || true; done
  echo "GitHub can no longer deploy the app. sync/setup.sh still does it from here."
  exit
fi

if ! grep -q '^HEADRISE_URL=' "$config" 2>/dev/null || [ ! -f "$state" ]; then
  echo "Run this on the computer that set up the app with sync/setup.sh."
  exit 1
fi
database=$(jq -er .attr.databaseName "$state")
echo "This stores the key and address of your app, and the name of its database, as secrets of $repo."
read -rp "Go on? [y/N] " answer
[ "$answer" = y ] || exit 1

# Through standard input, so none of them shows up here or in the list of running programs.
for name in HEADRISE_TOKEN HEADRISE_URL; do
  sed -n "s/^$name=//p" "$config" | tr -d '\n' | gh secret set "$name" --repo "$repo"
done
printf '%s' "$database" | gh secret set HEADRISE_DATABASE --repo "$repo"
garmin="$HOME/.config/headrise/garmin.key"
if [ -f "$garmin" ]; then
  echo "Also your Garmin key, so that the app reads your watch without this computer."
  tr -d '[:space:]' < "$garmin" | gh secret set HEADRISE_GARMIN --repo "$repo"
fi
echo "Done. From now on, pushing a change in sync/ deploys the app after its tests pass."
