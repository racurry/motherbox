#!/usr/bin/env python3
"""Ask Messages to download attachments marked missing in an HTML export."""

import argparse
import re
import sqlite3
import subprocess
import time
from html import unescape
from pathlib import Path
from uuid import UUID


def missing_entries(folder):
    events = re.compile(
        r'href="sms://open\?message-guid=([\da-fA-F-]{36})"|'
        r'<span class="attachment_error">Unable to locate attachment: ([^<]+)</span>'
    )
    for transcript in folder.glob("*.html"):
        guid = None
        for link, name in events.findall(transcript.read_text()):
            if link:
                guid = str(UUID(link)).upper()
            elif guid:
                yield guid, unescape(name)


def available(db, guid, name):
    rows = db.execute(
        """SELECT a.filename, a.total_bytes, a.transfer_state FROM message m
           JOIN message_attachment_join j ON j.message_id = m.ROWID
           JOIN attachment a ON a.ROWID = j.attachment_id
           WHERE m.guid = ? AND a.transfer_name = ?""", (guid, name)
    )
    for filename, size, state in rows:
        if filename:
            path = Path(filename).expanduser()
            # A completed iCloud transfer may have a different local encoding.
            if path.is_file() and (actual := path.stat().st_size) > 0 and (state == 5 or actual == size):
                return True
    return False


# Use the attachment tile's accessibility press action, as a click in Messages
# starts the iCloud transfer. Re-read the UI each time: tiles change on download.
PRESS = """
on run argv
    set needle to ", " & (item 1 of argv) & ", "
    tell application "System Events" to tell application process "Messages"
        if (count of windows) is 0 then return "no window"
        set itemsOnScreen to entire contents of front window
        repeat with tile in itemsOnScreen
            try
                if role of tile is "AXButton" and description of tile contains needle then
                    perform action "AXPress" of tile
                    return "pressed"
                end if
            end try
        end repeat
    end tell
    return "unavailable"
end run
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path, help="imessage-exporter HTML folder")
    args = parser.parse_args()
    if not any(args.export.glob("*.html")):
        parser.error("Expected a folder containing HTML transcripts")
    db = sqlite3.connect((Path.home() / "Library/Messages/chat.db").as_uri() + "?mode=ro", uri=True)
    pending = [(g, n) for g, n in dict.fromkeys(missing_entries(args.export))
               if not available(db, g, n)]
    for guid in dict.fromkeys(g for g, _ in pending):
        subprocess.run(["open", "sms://open?message-guid=" + guid], check=True)
        time.sleep(1)
        for _, name in (entry for entry in pending if entry[0] == guid):
            if available(db, guid, name):
                continue
            for attempt in range(3):
                result = subprocess.run(["osascript", "-l", "AppleScript", "-", name],
                                        input=PRESS, text=True, capture_output=True)
                if result.returncode:
                    raise SystemExit(result.stderr.strip())
                if result.stdout.strip() == "pressed":
                    break
                if result.stdout.strip() == "no window":
                    subprocess.run(["open", "sms://open?message-guid=" + guid], check=True)
                time.sleep(2)
    deadline = time.monotonic() + 45
    remaining = pending
    while remaining:
        remaining = [(g, n) for g, n in remaining if not available(db, g, n)]
        if not remaining or time.monotonic() >= deadline:
            break
        time.sleep(1)
    print(f"{len(pending) - len(remaining)} of {len(pending)} missing entries available on disk.")
    for guid, name in remaining:
        print(f"Still missing: {name} (message {guid})")
    return int(bool(remaining))


if __name__ == "__main__":
    raise SystemExit(main())
