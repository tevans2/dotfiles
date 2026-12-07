#!/bin/sh
# Ctrl+J / Ctrl+K in herdr: next / previous workspace, except in Neovim, which gets the key itself
# (window moves, Telescope, completion). herdr has no per-app passthrough, so it binds the keys
# to this script (config.toml), which hands them back when the focused pane is running (n)vim.
# Usage: ctrl-jk.sh next|prev
set -eu
PATH="/opt/homebrew/bin:$HOME/.nix-profile/bin:/run/current-system/sw/bin:$HOME/.local/bin:$PATH"
dir=$1

workspaces=$(herdr workspace list)
current=$(printf '%s' "$workspaces" | jq -r '.result.workspaces[] | select(.focused) | .workspace_id')
pane=${HERDR_ACTIVE_PANE_ID:-$(herdr pane list --workspace "$current" | jq -r '.result.panes[] | select(.focused) | .pane_id')}

if herdr pane process-info --pane "$pane" |
  jq -e '.result.process_info.foreground_processes[] | select([.name, (.argv0 | split("/") | last)] | any(test("^n?vim$")))' >/dev/null; then
  [ "$dir" = next ] && key=ctrl+j || key=ctrl+k
  exec herdr pane send-keys "$pane" "$key"
fi

target=$(printf '%s' "$workspaces" | jq -r --arg dir "$dir" '
  .result.workspaces | sort_by(.number) as $w
  | ($w | map(.focused) | index(true)) as $i
  | $w[(($i + (if $dir == "next" then 1 else -1 end)) % ($w | length) + ($w | length)) % ($w | length)].workspace_id')
exec herdr workspace focus "$target"
