#!/bin/bash
# Open or quit an allow-listed app on the Mac mini, one command at a time.
#
# `ntfy subscribe` (see listen.sh) runs this once per message and passes the
# message body in $NTFY_MESSAGE. The text never reaches a shell or eval: it is
# lower-cased, split into two words, and the second word must match a line in
# app_for() below. Written for macOS's stock /bin/bash 3.2.
set -euo pipefail

# Allow list: the word you send => the app name `open -a` knows.
# Add a line here to allow another app, and add the word to ALLOWED.
app_for() {
    case "$1" in
    claude) echo "Claude" ;;
    codex) echo "Codex" ;;
    cursor) echo "Cursor" ;;
    ollama) echo "Ollama" ;;
    lmstudio) echo "LM Studio" ;;
    *) return 1 ;;
    esac
}
ALLOWED="claude codex cursor ollama lmstudio"

# Messages older than this are ignored, so a stale or replayed message can't
# fire after a reconnect.
MAX_AGE_SECONDS=300

show_help() {
    cat <<'EOF2'
Usage: mini-apps.sh open|quit NAME
       mini-apps.sh list
       NTFY_MESSAGE="open claude" mini-apps.sh

Open or gracefully quit an allow-listed app. With no arguments the command is
read from $NTFY_MESSAGE, which is how `ntfy subscribe` calls it.

Commands:
  open NAME   open -a the app
  quit NAME   ask the app to quit (no-op if it isn't running)
  list        print the allow list

Anything else is rejected and logged. Edit app_for() at the top of this
script to change the allow list.
EOF2
}

log() {
    printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

reject() {
    log "REJECTED: $1: $(printf '%q' "$2")"
    exit 1
}

case "${1:-}" in
-h | --help | help)
    show_help
    exit 0
    ;;
list)
    for key in $ALLOWED; do printf '%s\t%s\n' "$key" "$(app_for "$key")"; done
    exit 0
    ;;
esac

if [[ $# -gt 0 ]]; then
    message="$*"
else
    message="${NTFY_MESSAGE:-}"
    if [[ "${NTFY_TIME:-}" =~ ^[0-9]+$ ]]; then
        age=$(($(date +%s) - NTFY_TIME))
        if ((age > MAX_AGE_SECONDS)); then
            reject "stale message (${age}s old)" "$message"
        fi
    fi
fi

# Normalize: lower-case, collapse whitespace. Anything but two words fails.
normalized=$(printf '%s' "$message" | tr '[:upper:]' '[:lower:]' | tr -s '[:space:]' ' ')
action="" name="" extra=""
read -r action name extra <<<"$normalized" || true

if [[ -z "$action" || -z "$name" || -n "$extra" ]]; then
    reject "malformed" "$message"
fi
if ! app=$(app_for "$name"); then
    reject "app not allowed" "$message"
fi

case "$action" in
open)
    log "open $app"
    open -a "$app"
    ;;
quit)
    log "quit $app"
    # Checking `is running` first stops osascript from launching the app just
    # to tell it to quit.
    osascript - "$app" <<'APPLESCRIPT'
on run argv
    set appName to item 1 of argv
    if application appName is running then
        tell application appName to quit
    end if
end run
APPLESCRIPT
    ;;
*)
    reject "unknown action" "$message"
    ;;
esac
