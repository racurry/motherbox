#!/bin/bash
# Run all imports even if one site needs a fresh login or stops responding.
set -u
case "${1:-}" in
    -h|--help)
        echo 'Usage: sync-web.sh'
        echo 'Import Claude.ai, ChatGPT, Gemini and Grok conversations through the connected Chrome profile.'
        echo 'Each result goes to the system log: log show --last 2h --predicate '\''eventMessage CONTAINS "motherbox: agentsview"'\'
        exit 0 ;;
    '') ;;
    *) echo 'Usage: sync-web.sh' >&2; exit 2 ;;
esac

export AGENTSVIEW_NO_DAEMON=1
result=0
for site in gemini-apps grok-web claude-ai chatgpt; do
    # A sync that never returns would block every later hourly run.
    output=$(/usr/bin/timeout -k 30 10m \
        "$HOME/.local/bin/agentsview" source import --type "$site" --sync 2>&1)
    status=$?
    output=${output//$'\r'/$'\n'}    # progress updates are separated by carriage returns
    [ "$status" -ne 124 ] || output='timed out after 10 minutes'
    if [ "$status" -eq 0 ]; then
        /usr/bin/logger -t motherbox -p user.notice "motherbox: agentsview $site sync: $(tail -n 1 <<< "$output")"
    else
        /usr/bin/logger -t motherbox -p user.error "motherbox: agentsview $site sync failed: $(tail -n 3 <<< "$output")"
        result=1
    fi
done
exit "$result"
