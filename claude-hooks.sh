#!/usr/bin/env bash
# Tells the monitor when Claude Code is working, so stretch breaks land while you wait.
# Adds two hooks to ~/.claude/settings.json, after showing the change and asking.
# "./claude-hooks.sh remove" takes them out again.
set -euo pipefail
settings="$HOME/.claude/settings.json"
program="$HOME/.local/share/headrise/bin/headrise"
[ -f "$settings" ] || { echo "No $settings: is Claude Code set up here?" >&2; exit 1; }

new=$(mktemp)
trap 'rm -f "$new"' EXIT
# Takes out our own hooks first, so running this twice never adds them twice.
jq --arg program "$program" --arg mode "${1:-add}" '
  def ours: (.command // "") | contains("/headrise claude-");
  def without: map(.hooks |= map(select(ours | not))) | map(select(.hooks | length > 0));
  def add($event; $word): .hooks[$event] += [{hooks: [{type: "command", command: "\($program) \($word)", timeout: 5}]}];
  .hooks = ((.hooks // {}) | with_entries(.value |= without) | with_entries(select(.value | length > 0)))
  | if $mode == "remove" then .
    else add("UserPromptSubmit"; "claude-start") | add("Stop"; "claude-stop") | add("SessionEnd"; "claude-stop") end
  | if .hooks == {} then del(.hooks) else . end
' "$settings" > "$new"

if diff -u --label before --label after <(jq . "$settings") "$new"; then
  echo "Nothing to change."
  exit 0
fi
read -rp "Make this change to $settings? [y/N] " answer
[[ $answer == [yY]* ]] || { echo "Left as it was."; exit 0; }
cp -p "$settings" "$settings.bak-$(date +%s)"
cat "$new" > "$settings"
echo "Done. The old file is saved beside it. Claude Code sessions already open may need a restart."
