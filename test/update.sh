#!/usr/bin/env bash
# Tries update.sh against a small pretend Headrise, in a home folder of its own. systemctl, curl, cargo,
# omarchy and pgrep are stand-ins, so nothing outside the temporary folder is touched.
set -euo pipefail
source=$(cd "$(dirname "$0")/.." && pwd)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export HOME="$root/home" XDG_STATE_HOME="$root/home/state" XDG_RUNTIME_DIR="$root/run" FAKE="$root/fake"
export HEADRISE_FROM="$root/github" HEADRISE_SETTLE=0 GIT_CONFIG_GLOBAL="$root/gitconfig" GIT_CONFIG_NOSYSTEM=1
mkdir -p "$HOME" "$XDG_RUNTIME_DIR" "$FAKE" "$root/bin"
git config --global user.name Test
git config --global user.email test@example.com
git config --global init.defaultBranch main

stand_in() { cat > "$root/bin/$1"; chmod +x "$root/bin/$1"; }
# The monitor runs while $FAKE/running is there. A program that says "broken" never stays up.
stand_in systemctl <<'SH'
#!/usr/bin/env bash
case "$*" in
  *is-active*headrise.service) [ -f "$FAKE/running" ] ;;
  *is-failed*) exit 1 ;;
  *"stop headrise.service") rm -f "$FAKE/running" ;;
  *"start headrise.service")
    echo start >> "$FAKE/starts"
    if ! grep -q broken "$HOME/.local/share/headrise/bin/headrise"; then touch "$FAKE/running"; fi ;;
  *MainPID*) echo 1 ;;
  *NRestarts*) echo 0 ;;
esac
SH
stand_in curl <<'SH'
#!/usr/bin/env bash
echo "{\"workflow_runs\":[{\"conclusion\":\"$(cat "$FAKE/checks")\"}]}"
SH
stand_in cargo <<'SH'
#!/usr/bin/env bash
if grep -q unbuildable src/main.rs; then exit 1; fi
mkdir -p target/release && cp src/main.rs target/release/headrise
SH
stand_in omarchy <<'SH'
#!/usr/bin/env bash
if [ "$1" = notification ]; then echo "${*: -1}" >> "$FAKE/told"; fi
SH
stand_in pgrep <<'SH'
#!/usr/bin/env bash
[ -f "$FAKE/running" ] && echo 1
SH
stand_in npm <<'SH'
#!/usr/bin/env bash
if [ "$1" = ci ]; then [ ! -f "$FAKE/offline" ] && mkdir -p node_modules && cp package-lock.json node_modules/fetched; fi
SH
export PATH="$root/bin:$PATH"

# GitHub, with what update.sh and install.sh need.
git init -q "$root/github"
cd "$root/github"
mkdir -p src core glow stretch plugin/i18n sync
cp "$source"/{update.sh,install.sh,headrise.service} .
cp "$source/plugin/manifest.json" plugin/
touch glow/a.qml stretch/a.qml plugin/a.qml plugin/i18n/en.json core/a sync/package.json
echo one > src/main.rs
echo one > sync/package-lock.json
printf '#!/bin/sh\nmkdir -p vendor/onnxruntime/lib; touch vendor/movenet.onnx vendor/onnxruntime/lib/libonnxruntime.so vendor/onnxruntime/lib/libonnxruntime.so.1\n' > setup.sh
chmod +x setup.sh
printf '/target\n/vendor\n/sync/node_modules\n/sync/node_modules.new\n' > .gitignore
git add -A && git commit -qm one
git clone -q "$root/github" "$HOME/headrise"
cd "$HOME/headrise"
mkdir sync/node_modules
echo success > "$FAKE/checks"

program="$HOME/.local/share/headrise/bin/headrise"
publish() { # file text
  echo "$2" > "$root/github/$1"
  git -C "$root/github" commit -qam "$2"
}
say() { echo "{\"state\":\"$1\"}" > "$XDG_RUNTIME_DIR/headrise.json"; }
update() { ./update.sh look > "$root/log" 2>&1 || true; }
is() { # what expected found
  if [ "$2" != "$3" ]; then
    echo "FAILED: $1: expected '$2', found '$3'" >&2
    cat "$root/log" >&2
    exit 1
  fi
  echo "ok: $1"
}
starts() { wc -l < "$FAKE/starts" | tr -d ' '; }
told() { wc -l < "$FAKE/told" | tr -d ' '; }
touch "$FAKE/told"

./install.sh > "$root/log" 2>&1
say good
is "install.sh notes the version" "$(git rev-parse HEAD)" "$(cat "$HOME/.local/share/headrise/commit")"

publish src/main.rs two
echo failure > "$FAKE/checks"; update
is "waits for the tests on GitHub" one "$(cat "$program")"
echo success > "$FAKE/checks"; update
is "installs a new version" two "$(cat "$program")"
before=$(starts); update
is "does nothing when up to date" "$before" "$(starts)"

publish sync/package-lock.json three; touch "$FAKE/offline"; update
is "keeps its packages without a connection" two "$(git log -1 --format=%s)"
rm "$FAKE/offline"; update
is "fetches new packages" three "$(cat sync/node_modules/fetched)"
is "leaves the monitor alone for a change to the app" "$before" "$(starts)"

publish src/main.rs four; say stretching; update
is "waits for a stretch" two "$(cat "$program")"
say paused; update
is "waits while paused" two "$(cat "$program")"
say good; update
is "installs afterwards" four "$(cat "$program")"

publish src/main.rs five; rm "$FAKE/running"; update
is "leaves it switched off" four "$(cat "$program")"
touch "$FAKE/running"; update
is "installs once it is on again" five "$(cat "$program")"

publish src/main.rs six; echo mine > src/main.rs; before=$(told); update; update
is "keeps unfinished work" mine "$(cat src/main.rs)"
is "says so once" $((before + 1)) "$(told)"
git checkout -q src/main.rs; git checkout -qb other; update
is "leaves another branch alone" five "$(cat "$program")"
git checkout -q main; update
is "goes on from main" six "$(cat "$program")"

publish src/main.rs unbuildable; update
is "keeps the old one if it cannot be built" six "$(cat "$program")"
publish src/main.rs broken; update
is "puts the old one back if it does not run" six "$(cat "$program")"
is "and runs it" yes "$([ -f "$FAKE/running" ] && echo yes)"
before=$(starts); update
is "does not try the same one again" "$before" "$(starts)"
publish src/main.rs seven; update
is "takes the next one" seven "$(cat "$program")"

./update.sh on > "$root/log" 2>&1
is "turns on" yes "$([ -f "$HOME/.config/systemd/user/headrise-update.timer" ] && echo yes)"
if command -v systemd-analyze >/dev/null; then
  systemd-analyze verify --user "$HOME/.config/systemd/user/headrise-update.timer" > "$root/log" 2>&1 || true
  is "writes units that systemd reads" 0 "$(grep -c headrise-update "$root/log" || true)"
  systemd-analyze calendar '*:4/10' >/dev/null
fi
./update.sh off > "$root/log" 2>&1
is "turns off" no "$([ -f "$HOME/.config/systemd/user/headrise-update.timer" ] && echo yes || echo no)"
echo "All good."
