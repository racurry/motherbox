#!/bin/bash
# Subscribe to the mini-apps ntfy topic and hand each message to mini-apps.sh.
#
# Run by the net.aaroncurry.motherbox.mini-apps LaunchAgent on the Mac mini.
# The topic (and optional token) live in a machine-local file that is never
# committed: ~/.config/mini-apps/secret.env.
set -euo pipefail

SECRET_FILE="$HOME/.config/mini-apps/secret.env"
HANDLER="$(cd "$(dirname "$0")" && pwd)/mini-apps.sh"

show_help() {
    cat <<EOF2
Usage: listen.sh [--help]

Run \`ntfy subscribe\` on the topic in $SECRET_FILE and run mini-apps.sh for
every message. Stays in the foreground forever; launchd keeps it running.

$SECRET_FILE (chmod 600) holds:
  MINI_APPS_TOPIC=<long random topic name>     required
  MINI_APPS_SERVER=https://ntfy.sh             optional, default ntfy.sh
  NTFY_TOKEN=tk_...                            optional ntfy access token

Exits 0 without subscribing if the file or topic is missing, so launchd
leaves it stopped until it is configured.
EOF2
}

case "${1:-}" in
-h | --help | help)
    show_help
    exit 0
    ;;
"") ;;
*)
    printf 'Unknown option: %s\n\n' "$1" >&2
    show_help >&2
    exit 1
    ;;
esac

if [[ ! -r "$SECRET_FILE" ]]; then
    printf 'mini-apps: %s not found; not subscribing. See scripts/apps/mini-apps/README.md\n' "$SECRET_FILE" >&2
    exit 0
fi

# shellcheck source=/dev/null
source "$SECRET_FILE"

if [[ -z "${MINI_APPS_TOPIC:-}" ]]; then
    printf 'mini-apps: MINI_APPS_TOPIC is empty in %s; not subscribing\n' "$SECRET_FILE" >&2
    exit 0
fi

# ntfy reads NTFY_TOKEN from the environment for --token. Only export it when set.
if [[ -n "${NTFY_TOKEN:-}" ]]; then
    export NTFY_TOKEN
else
    unset NTFY_TOKEN
fi

server="${MINI_APPS_SERVER:-https://ntfy.sh}"
printf '%s mini-apps: subscribing to %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$server" >&2
exec ntfy subscribe "${server%/}/${MINI_APPS_TOPIC}" "$HANDLER"
