#!/bin/bash
set -euo pipefail

contacts='Jim Mochal,Sue Curry,Hanorah Curry,Aileen Curry,Brenda Martzke,Michelle Bacon'

usage() {
  cat <<HELP
Usage: backup-jim.sh [-h|--help]

Back up the last 30 calendar days of conversations involving any of these contacts:
$contacts

Includes group chats and available attachments. Each run creates a separate
HTML export under ~/Documents/100. Topics/Messages backups.
HELP
}

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
esac
if (( $# )); then
  usage >&2
  exit 2
fi

# Include Homebrew when invoked by a scheduler with a minimal PATH.
export PATH="${PATH}:/opt/homebrew/bin"
today=$(date +%F)
start=$(date -j -v-29d -f %F "$today" +%F)
end=$(date -j -v+1d -f %F "$today" +%F)
root="$HOME/Documents/100. Topics/Messages backups"
mkdir -p "$root"
stage=$(mktemp -d "$root/.messages.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT

imessage-exporter --format html --copy-method clone \
  --conversation-filter "$contacts" --start-date "$start" --end-date "$end" \
  --export-path "$stage"

shopt -s nullglob
transcripts=("$stage"/*.html)
if (( ${#transcripts[@]} == 0 )); then
  echo "No HTML transcripts found for the selected contacts between $start and $today." >&2
  exit 1
fi

destination="$root/Messages - $start to $today - ${stage##*.}"
mv "$stage" "$destination"
trap - EXIT
printf 'Saved %d transcript(s) to %s\n' "${#transcripts[@]}" "$destination"
