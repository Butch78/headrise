#!/usr/bin/env bash
# Keeps Headrise on this computer up to date with main on GitHub. Off until you run "./update.sh on".
#
#   ./update.sh on      looks for a new version every 10 minutes, and installs it
#   ./update.sh         looks once, now
#   ./update.sh status  says what is installed and what the last looks found
#   ./update.sh off     stops looking
#
# It takes a version only after its tests passed on GitHub and the app in the browser runs it. It never
# touches your own work: with unfinished changes or another branch in this folder it waits, and says so.
# It waits for a stretch to end too, and while Headrise is paused, because a new start turns the camera
# on. If the monitor does not keep running with a new version, the one before comes back.
set -euo pipefail
cd "$(dirname "$0")"
here=$PWD
app="$HOME/.local/share/headrise"
plugin="$HOME/.config/omarchy/plugins/aylwardm.headrise"
units="$HOME/.config/systemd/user"
state="${XDG_STATE_HOME:-$HOME/.local/state}/headrise"
# What the installed program is made of. Anything else needs no new start.
parts=(src core plugin glow stretch build.rs Cargo.toml Cargo.lock headrise.service install.sh setup.sh)
# Seconds the monitor has to keep running: longer than systemd waits before it starts it again.
settle=${HEADRISE_SETTLE:-20}

on() {
  [ -x "$app/bin/headrise" ] || { echo "Run ./install.sh first." >&2; exit 1; }
  for tool in git curl jq cargo; do
    command -v "$tool" >/dev/null || { echo "This needs $tool." >&2; exit 1; }
  done
  mkdir -p "$units"
  # The PATH of this terminal, because cargo is often missing from the one of the login services.
  cat > "$units/headrise-update.service" <<UNIT
[Unit]
Description=Bring Headrise up to date

[Service]
Type=oneshot
Environment="PATH=${PATH//%/%%}"
ExecStart=/bin/bash "${here//%/%%}/update.sh" look
TimeoutStartSec=30min
Nice=19
UNIT
  cat > "$units/headrise-update.timer" <<'UNIT'
[Unit]
Description=Look for a new version of Headrise every 10 minutes

[Timer]
OnActiveSec=1min
OnCalendar=*:4/10

[Install]
WantedBy=timers.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable headrise-update.timer
  systemctl --user restart headrise-update.timer
  echo "Done. New versions install themselves. See what it does with ./update.sh status"
}

off() {
  systemctl --user disable --now headrise-update.timer || true
  rm -f "$units"/headrise-update.{service,timer}
  systemctl --user daemon-reload
  echo "Headrise no longer updates itself. ./update.sh still does it once."
}

status() {
  echo "Installed: $(jq -r .version "$plugin/manifest.json" 2>/dev/null || echo nothing) ($(installed | cut -c1-7))"
  systemctl --user list-timers headrise-update.timer --no-pager || true
  journalctl --user -u headrise-update -n 10 --no-pager -o cat || true
}

installed() { cat "$app/commit" 2>/dev/null || true; }

# A notification, once for each version and problem. The log has it every time.
tell() { # version text
  echo "$2"
  if [ "$(cat "$state/update-told" 2>/dev/null)" != "$1 $2" ]; then
    printf '%s\n' "$1 $2" > "$state/update-told"
    omarchy notification send --app-name Headrise -t 15000 "Headrise update" "$2" || true
  fi
}

# Whether the tests of this version passed, and the app in the browser was brought up to date.
passed() { # repository version
  local runs="https://api.github.com/repos/$1/actions/workflows" desktop app_run
  desktop=$(curl -fsS --max-time 30 "$runs/desktop.yml/runs?branch=main&event=push&head_sha=$2&per_page=1") || return 1
  app_run=$(curl -fsS --max-time 30 "$runs/app.yml/runs?branch=main&event=push&per_page=1") || return 1
  jq -e '.workflow_runs[0].conclusion == "success"' <<<"$desktop" >/dev/null &&
    jq -e '.workflow_runs | length == 0 or .[0].conclusion == "success"' <<<"$app_run" >/dev/null
}

# Why now is a bad moment for a new start, or nothing.
busy() {
  local now main
  if ! systemctl --user is-active --quiet headrise.service; then
    # Stopped by you. After a crash a new version may be just what it needs.
    systemctl --user is-failed --quiet headrise.service || echo "Headrise is switched off"
    return
  fi
  main=$(systemctl --user show headrise.service -p MainPID --value)
  if grep -qvx "$main" <<<"$(pgrep -x headrise)"; then echo "Headrise is running in a terminal"; return; fi
  now=$(jq -r '.state // ""' "${XDG_RUNTIME_DIR:-$HOME/.cache}/headrise.json" 2>/dev/null || true)
  case "$now" in
    paused | learning | stretching | resting | walk | german) echo "Headrise is busy ($now)" ;;
  esac
}

keeps_running() {
  sleep "$settle"
  systemctl --user is-active --quiet headrise.service &&
    [ "$(systemctl --user show headrise.service -p NRestarts --value)" = 0 ]
}

put_back() { # folder with the copy
  systemctl --user stop headrise.service || true
  rm -rf "$app" "$plugin"
  cp -a "$1/app" "$app"
  cp -a "$1/plugin" "$plugin"
  cp -a "$1/headrise.service" "$units/"
  systemctl --user daemon-reload
  systemctl --user reset-failed headrise.service 2>/dev/null || true
  systemctl --user start headrise.service
}

# The parts that run from this folder, for sharing and the watch, need their packages.
# They are fetched on the side first, so a lost connection leaves the old ones in place.
packages() { # version
  [ -d sync/node_modules ] || return 0
  git show "$1:sync/package-lock.json" > "$work/package-lock.json"
  cmp -s "$work/package-lock.json" sync/node_modules/.headrise-lock && return 0
  rm -rf sync/node_modules.new
  mkdir sync/node_modules.new
  cp "$work/package-lock.json" sync/node_modules.new/
  git show "$1:sync/package.json" > sync/node_modules.new/package.json
  local npm=(npm)
  npm --version >/dev/null 2>&1 || npm=(mise exec node@26 -- npm)
  (cd sync/node_modules.new && "${npm[@]}" ci --no-audit --no-fund --loglevel=error)
  cp "$work/package-lock.json" sync/node_modules.new/node_modules/.headrise-lock
}

new_packages() {
  [ -d sync/node_modules.new/node_modules ] || return 0
  rm -rf sync/node_modules
  mv sync/node_modules.new/node_modules sync/node_modules
  rm -rf sync/node_modules.new
}

look() { # by: timer or hand
  mkdir -p "$state"
  exec 9> "$state/update.lock"
  flock -n 9 || { echo "Another update is running."; exit 0; }
  work=$(mktemp -d)
  trap 'rm -rf "$work" "$here/sync/node_modules.new"' EXIT

  local origin repo new reason
  origin=$(git remote get-url origin)
  repo=$(sed -E 's#^(https://([^@/]*@)?github\.com/|(ssh://)?git@github\.com[:/])##; s#\.git$##; s#/$##' <<<"$origin")
  # Without an account: the repository is public, and a service cannot answer questions.
  GIT_TERMINAL_PROMPT=0 git fetch --quiet "${HEADRISE_FROM:-https://github.com/$repo.git}" \
    +refs/heads/main:refs/remotes/origin/main || { echo "GitHub cannot be reached."; exit 0; }
  new=$(git rev-parse refs/remotes/origin/main)

  if [ "$(git rev-parse HEAD)" = "$new" ] && [ "$(installed)" = "$new" ]; then
    echo "Up to date."
    exit 0
  fi
  if [ "$1" = timer ] && [ "$(cat "$state/update-failed" 2>/dev/null)" = "$new" ]; then
    echo "Version ${new:0:7} did not work here. Waiting for the next one."
    exit 0
  fi
  if [ "$(git branch --show-current)" != main ]; then
    tell "$new" "A new version waits: $here is not on main."
    exit 0
  fi
  if ! git diff --quiet HEAD --; then
    tell "$new" "A new version waits: $here has changes that are not committed."
    exit 0
  fi
  if ! git merge-base --is-ancestor HEAD "$new"; then
    tell "$new" "A new version waits: $here has commits that are not on GitHub."
    exit 0
  fi
  passed "$repo" "$new" || { echo "Version ${new:0:7} has not passed its tests on GitHub yet."; exit 0; }

  packages "$new" || { tell "$new" "The packages of the new version could not be fetched. Trying again later."; exit 1; }
  git merge --quiet --ff-only "$new" ||
    { tell "$new" "A new version waits: a file in $here is in its way."; exit 1; }
  new_packages

  local before
  before=$(installed)
  if [ -n "$before" ] && git diff --quiet "$before" "$new" -- "${parts[@]}" 2>/dev/null; then
    echo "$new" > "$app/commit"
    echo "Up to date. Nothing in the program itself changed."
    exit 0
  fi
  if ! { ./setup.sh && cargo build --release; }; then
    echo "$new" > "$state/update-failed"
    tell "$new" "The new version could not be built. The old one keeps running."
    exit 1
  fi
  reason=$(busy)
  if [ -n "$reason" ]; then
    echo "Ready to install. $reason, so it waits."
    exit 0
  fi

  cp -a "$app" "$work/app"
  cp -a "$plugin" "$work/plugin"
  cp -a "$units/headrise.service" "$work/"
  if ./install.sh && keeps_running; then
    rm -f "$state/update-failed" "$state/update-told"
    echo "Headrise $(jq -r .version "$plugin/manifest.json") (${new:0:7}) is installed."
  else
    echo "$new" > "$state/update-failed"
    put_back "$work"
    tell "$new" "The new version did not keep running, so the one before is back."
    exit 1
  fi
}

# All in one line, read before an update replaces this file.
case "${1:-}" in
  on) on ;; off) off ;; status) status ;; look) look timer ;; "") look hand ;;
  *) sed -n '2,7s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac; exit
