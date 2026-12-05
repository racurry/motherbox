#!/bin/bash

# Install/upgrade everything in the managed global Brewfile. Runnable by hand,
# by mother, or by the chezmoi onchange hook.
set -euo pipefail

# Settings live in $XDG_CONFIG_HOME/homebrew/brew.env. dot_zshenv sets that for
# every zsh (zsh reads .zshenv on all invocations), but this script is bash and
# bash never reads .zshenv — it only inherits. Any caller that isn't a zsh
# descendant therefore arrives without it, e.g. a LaunchAgent, whose
# ProgramArguments are exec'd directly with no shell in between.
# HOMEBREW_XDG_CONFIG_HOME is bin/brew's documented fallback; it is checked
# second, so an inherited XDG_CONFIG_HOME still wins and this stays inert.
export HOMEBREW_XDG_CONFIG_HOME="$HOME/.config"

# brew may not be on PATH when invoked outside an interactive shell.
if ! command -v brew >/dev/null 2>&1; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
fi

# Bundle by explicit path. Interactive `brew bundle --global` resolves to this
# same file via XDG_CONFIG_HOME from .zshrc, but unattended runs (chezmoi
# apply, mother) can't rely on that being set.
BREWFILE="${HOME}/.config/homebrew/Brewfile"

# The App Store owns App Store app updates. Keep its app IDs in the Brewfile
# for inventory, and exclude them from Motherbox's bundle runs.
mas_ids=$(sed -n 's/^mas *"[^"]*" *, *id: *\([0-9][0-9]*\).*/\1/p' "$BREWFILE" | paste -sd ' ' -)
export HOMEBREW_BUNDLE_MAS_SKIP="${HOMEBREW_BUNDLE_MAS_SKIP:-} ${mas_ids}"
#
# `brew bundle` installs everything it can and exits non-zero if any single
# entry fails; that exit code is passed through so callers decide whether a
# partial failure is fatal.
exec brew bundle --file="${BREWFILE}"
