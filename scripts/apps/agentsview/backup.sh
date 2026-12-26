#!/bin/bash
# Copy the AgentsView archive to the Backups drive.
set -euo pipefail

case "${1:-}" in
    -h|--help)
        echo 'Usage: backup.sh'
        echo 'Copy the AgentsView database, images, settings and installation ID to /Volumes/Backups/AgentsView.'
        echo 'Safe to run while the server is writing. Each run replaces the previous copy.'
        echo 'The result goes to the system log: log show --last 1d --predicate '\''eventMessage CONTAINS "motherbox: agentsview"'\'
        exit 0 ;;
    '') ;;
    *) echo 'Usage: backup.sh' >&2; exit 2 ;;
esac

src="$HOME/.agentsview"
dest=/Volumes/Backups/AgentsView

fail() {
    /usr/bin/logger -t motherbox -p user.error "motherbox: agentsview backup failed: $1"
    echo "$1" >&2
    exit 1
}
trap 'fail "line $LINENO exited with status $?"' ERR

# Without the drive, /Volumes/Backups would be a folder on the internal disk.
grep -qF ' on /Volumes/Backups (' < <(/sbin/mount) || fail 'the Backups drive is not mounted'

umask 077
mkdir -p "$dest"

# .backup takes a consistent copy of a database that is in use; cp and rsync cannot.
new="$dest/sessions.db.new"
rm -f "$new"
/usr/bin/sqlite3 -readonly "$src/sessions.db" ".backup '$new'"
/usr/bin/sqlite3 "$new" 'PRAGMA journal_mode=DELETE' > /dev/null
[ "$(/usr/bin/sqlite3 "$new" 'PRAGMA quick_check')" = ok ] || fail 'the copied database failed its integrity check'
rm -f "$new-shm" "$new-wal"
mv "$new" "$dest/sessions.db"

# Image files are named by content hash and never change, so the copy only grows.
[ ! -d "$src/assets" ] || /usr/bin/rsync -a "$src/assets/" "$dest/assets/"
for file in config.toml telemetry-install-id; do
    [ ! -f "$src/$file" ] || cp "$src/$file" "$dest/"
done

/usr/bin/logger -t motherbox -p user.notice "motherbox: agentsview backup complete"
echo "Backed up to $dest"
