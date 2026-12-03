#!/usr/bin/env python3
"""Archive @auto - archive conversations in monthly folders. With no arguments, catch up every other day."""

import argparse
import calendar
import ctypes
import fcntl
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
from datetime import date, datetime, timedelta
from html import escape, unescape
from pathlib import Path
from urllib.parse import quote, unquote
from zoneinfo import ZoneInfo

LIST_NAME = "@auto - archive"
PILOT_NAMES = "Jim Mochal,Sue Curry,Hanorah Curry,Aileen Curry,Brenda Martzke,Michelle Curry"
MESSAGES = Path.home() / "Library/Messages"
CONTACTS = """
const groups = Application("Contacts").groups.whose({name: "@auto - archive"})();
if (groups.length !== 1) throw Error("Expected exactly one @auto - archive list");
JSON.stringify(groups[0].people().map(p => ({
    name: p.name(), addresses: p.phones.value().concat(p.emails.value())
})));
"""


def normalized(address):
    address = address.strip().lower()
    if "@" in address:
        return address
    digits = re.sub(r"\D", "", address)
    if len(digits) == 10:
        digits = "1" + digits
    return digits


def export(db_path, folder, filters, start, end, zone):
    subprocess.run(["imessage-exporter", "-p", str(db_path), "-a", "macOS",
                    "-f", "html", "-c", "clone", "-s", str(start), "-e", str(end),
                    "-t", filters, "-o", str(folder)], check=True,
                   env={**os.environ, "TZ": zone.key})


def archived_media(folder):
    """Index copied media by the owning message GUID and attachment row ID."""
    files = {}
    events = re.compile(r'href="sms://open\?message-guid=([A-Fa-f0-9-]{36})"|(?:src|href)="(attachments/[^"]+)"')
    for page in folder.glob("*.html"):
        guid = None
        try:
            text = page.read_text()
        except OSError as error:
            print(f"Skipping unavailable recovery source {page.name}: {error}", flush=True)
            continue
        for message, ref in events.findall(text):
            if message:
                guid = message
            elif guid:
                file = folder / unquote(unescape(ref))
                if (file.resolve().is_relative_to((folder / "attachments").resolve())
                        and file.stem.isdecimal() and file.is_file() and file.stat().st_size):
                    # iCloud Drive placeholders have a size even while offline.
                    try:
                        with file.open("rb") as source:
                            if source.read(1):
                                files[(guid, int(file.stem))] = file
                    except OSError:
                        continue
    return files


def refresh_snapshot(db, start, end, zone, previous):
    """Prepare a private snapshot with a half-open date range and verified package paths."""
    live = sqlite3.connect((MESSAGES / "chat.db").as_uri() + "?mode=ro", uri=True)
    try:
        live.backup(db)
    finally:
        live.close()
    def midnight(day):
        return (int(datetime.combine(day, datetime.min.time(), zone).timestamp()) - 978307200) * 10**9

    lower, upper = midnight(start), midnight(end)
    with db:
        db.execute("UPDATE message SET date=date+1 WHERE date=?", (upper,))
        # Messages sometimes stores the still image inside a Live Photo package.
        rows = db.execute("""
            SELECT DISTINCT a.rowid, a.filename, a.total_bytes, m.guid FROM attachment a
            JOIN message_attachment_join j ON j.attachment_id=a.rowid
            JOIN message m ON m.rowid=j.message_id
            WHERE m.date>=? AND m.date<? AND a.filename IS NOT NULL
        """, (lower, upper)).fetchall()
        for rowid, filename, size, guid in rows:
            path = Path(filename).expanduser()
            if path.exists() or not path.is_relative_to(MESSAGES / "Attachments"):
                continue
            matches = [photo for pkg in path.parent.glob("*.pvt")
                       if (photo := pkg / path.name).is_file() and photo.stat().st_size == size]
            source = matches[0] if len(matches) == 1 else previous.get((guid, rowid))
            if source and source.suffix.lower() == path.suffix.lower():
                db.execute("UPDATE attachment SET filename=? WHERE rowid=?", (str(source), rowid))


def attachment_errors(folder):
    errors = []
    for page in folder.glob("*.html"):
        text = page.read_text()
        errors.extend(unescape(msg) for msg in re.findall(r'class="attachment_error">([^<]*)', text))
        for ref in re.findall(r'(?:src|href)="(attachments/[^"]+)"', text):
            path = folder / unquote(unescape(ref))
            if not path.is_file() or not path.stat().st_size:
                errors.append(str(path.relative_to(folder)))
    return errors


def contact_names(pages, handles, people_by_handle):
    addresses = {}
    for hid, addr in handles:
        names = people_by_handle.get(hid, set())
        if names:
            addresses[normalized(addr)] = " & ".join(sorted(names))
    # Also resolve people outside the archive list in unnamed group chats.
    unknown = {part for p in pages for part in p.stem.split(", ")
               if ("@" in part or re.fullmatch(r"[+0-9 ()-]+", part))
               and normalized(part) not in addresses}
    unresolved = {normalized(h): set() for h in unknown}
    if unresolved:
        book = Path.home() / "Library/Application Support/AddressBook"
        for source in book.rglob("AddressBook-v22.abcddb"):
            contacts = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
            try:
                rows = contacts.execute("""
                    SELECT r.ZFIRSTNAME, r.ZMIDDLENAME, r.ZLASTNAME, a.address
                    FROM ZABCDRECORD r JOIN (
                        SELECT ZOWNER, ZFULLNUMBER AS address FROM ZABCDPHONENUMBER
                        UNION ALL SELECT ZOWNER, ZADDRESS FROM ZABCDEMAILADDRESS
                    ) a ON a.ZOWNER=r.Z_PK WHERE a.address IS NOT NULL
                """)
                for first, middle, last, address in rows:
                    key = normalized(address)
                    if key in unresolved:
                        name = " ".join(x for x in (first, middle, last) if x)
                        if name:
                            unresolved[key].add(name)
            finally:
                contacts.close()
        addresses.update({key: next(iter(names)) for key, names in unresolved.items()
                          if len(names) == 1})
    return addresses


def name_transcripts(pages, addresses):
    # Unnamed conversations use comma-separated raw handles as their filename.
    # Named group chats already have an exporter-generated title and identifier.
    reserved = {p.name.casefold() for p in pages} | {"index.html"}
    result = []
    for page in pages:
        parts = page.stem.split(", ")
        labels = [addresses.get(normalized(part), part) if "@" in part or
                  re.fullmatch(r"[+0-9 ()-]+", part) else part for part in parts]
        if labels != parts:
            title = ", ".join(dict.fromkeys(labels)).replace("/", "-").replace(":", "-")
            while len(title.encode()) > 230:
                title = title[:-1]
            name = title + ".html"
            if name.casefold() in reserved:
                suffix = hashlib.sha256(page.name.encode()).hexdigest()[:10]
                name = f"{title} - {suffix}.html"
            target = page.with_name(name)
            if target.exists():
                raise SystemExit(f"Conflicting transcript name: {target.name}")
            page.rename(target)
            reserved.add(name.casefold())
            page = target
        result.append(page)
    return sorted(result)


def publish(output, dest):
    if not dest.exists():
        output.rename(dest)
        return
    # Both directories are on the same macOS volume. After the exchange,
    # the staging directory owns the previous export and cleans it up.
    rename = ctypes.CDLL(None, use_errno=True).renamex_np
    rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    if rename(os.fsencode(output), os.fsencode(dest), 2):  # RENAME_SWAP
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), dest)


def next_month(start):
    return start + timedelta(days=calendar.monthrange(start.year, start.month)[1])


def export_month(root, start, end, people, zone, compare_names=False):
    dest = root / start.strftime("%Y-%m")
    previous = archived_media(dest)
    if not previous and root == ARCHIVE:
        previous = archived_media(root / "Pilot" / dest.name)
    with tempfile.TemporaryDirectory() as scratch, tempfile.TemporaryDirectory(dir=root) as stage:
        db_path = Path(scratch) / "chat.db"
        db = sqlite3.connect(db_path)
        refresh_snapshot(db, start, end, zone, previous)
        handles = list(db.execute("SELECT rowid, id FROM handle WHERE id IS NOT NULL"))
        filters = set()
        people_by_handle = {}
        for person in people:
            addresses = {normalized(a) for a in person["addresses"] if a}
            matches = [(hid, addr) for hid, addr in handles if normalized(addr) in addresses]
            print(f"{person['name']}: {len(matches)} matching handle rows", flush=True)
            if not matches:
                raise SystemExit(f"No Messages handle matches {person['name']}")
            for hid, addr in matches:
                if not addr.strip() or "," in addr:
                    raise SystemExit("Cannot represent handle in a comma-separated filter")
                filters.add(addr)
                people_by_handle.setdefault(hid, set()).add(person["name"])
        if not filters:
            raise SystemExit("Empty Contacts selection")

        if compare_names:
            baseline = Path(scratch) / "six-names"
            export(db_path, baseline, PILOT_NAMES, start, end, zone)
            baseline_pages = {p.name for p in baseline.glob("*.html")}
        output = Path(stage) / "export"
        export(db_path, output, ",".join(sorted(filters)), start, end, zone)
        if attachment_errors(output):
            subprocess.run([str(Path(__file__).with_name("download-missing.py")), str(output)],
                           check=False)
            refresh_snapshot(db, start, end, zone, previous)
            shutil.rmtree(output)
            export(db_path, output, ",".join(sorted(filters)), start, end, zone)
        errors = attachment_errors(output)
        if errors:
            raise SystemExit("Incomplete attachment export: " + ", ".join(errors))
        links = {p["name"]: [] for p in people}
        pages = sorted(output.glob("*.html"))
        if compare_names:
            names = {p.name for p in pages}
            print(f"Six names: {len(baseline_pages)} transcripts; Contacts: {len(names)}; "
                  f"shared filenames: {len(names & baseline_pages)}")
        addresses = contact_names(pages, handles, people_by_handle)
        pages = name_transcripts(pages, addresses)
        for page in pages:
            guids = set(re.findall(r'sms://open\?message-guid=([A-Fa-f0-9-]{36})', page.read_text()))
            db.execute("CREATE TEMP TABLE IF NOT EXISTS page_guids (guid TEXT PRIMARY KEY)")
            db.execute("DELETE FROM page_guids")
            db.executemany("INSERT INTO page_guids VALUES (?)", [(g,) for g in guids])
            participants = db.execute("""
                SELECT DISTINCT ch.handle_id FROM page_guids g JOIN message m ON m.guid=g.guid
                JOIN chat_message_join cm ON cm.message_id=m.rowid
                JOIN chat_handle_join ch ON ch.chat_id=cm.chat_id
                UNION SELECT DISTINCT m.handle_id FROM page_guids g JOIN message m ON m.guid=g.guid
            """)
            members = {name for (hid,) in participants for name in people_by_handle.get(hid, ())}
            for name in members:
                links[name].append(page)
        def page_link(p):
            return f'<li><a href="{quote(p.name)}">{escape(p.stem)}</a></li>'
        sections = []
        for name, files in sorted(links.items()):
            sections.append(f"<h2>{escape(name)}</h2>" + ("<ul>" + "".join(map(page_link, files)) +
                            "</ul>" if files else "<p>No linked chats this month.</p>"))
        (output / "index.html").write_text(f'<!doctype html><meta charset="utf-8"><title>Messages {start:%B %Y}</title>'
            f'<h1>{start:%B %Y}</h1>' + "".join(sections) +
            "<h2>All transcripts</h2><ul>" + "".join(map(page_link, pages)) + "</ul>")
        (output / ".through").write_text(end.isoformat() + "\n")
        publish(output, dest)
        db.close()
    print(dest)


ARCHIVE = Path.home() / "Documents/100. Topics/Messages backups"
FIRST_MONTH = date(2026, 11, 1)
ZONE = ZoneInfo("America/Chicago")


def read_date(path):
    return date.fromisoformat(path.read_text().strip()) if path.exists() else None


def main(*, pilot=False):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("month", nargs="?", help="Rebuild YYYY-MM through yesterday")
    if pilot:
        parser.add_argument("--compare-names", action="store_true", help="Also export the six-name pilot baseline")
    args = parser.parse_args()
    today = datetime.now(ZONE).date()
    root = ARCHIVE / "Pilot" if pilot else ARCHIVE
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".export.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Another archive export is running")
        last_success = root / ".last-success"
        explicit = args.month or pilot
        if explicit:
            start = date.fromisoformat(args.month + "-01") if args.month else (today - timedelta(days=1)).replace(day=1)
            if start >= today:
                parser.error("Choose a month with at least one completed day")
        else:
            last = read_date(last_success)
            if last and today < last + timedelta(days=2):
                print(f"Next archive run due {last + timedelta(days=2)}")
                return
            start = FIRST_MONTH
        people = json.loads(subprocess.check_output(["osascript", "-l", "JavaScript", "-e", CONTACTS]))
        while start < today:
            end = min(next_month(start), today)
            dest = root / start.strftime("%Y-%m")
            if explicit or read_date(dest / ".through") != end:
                export_month(root, start, end, people, ZONE, getattr(args, "compare_names", False))
            if explicit:
                break
            start = end
        if not explicit:
            pending = root / ".last-success.tmp"
            pending.write_text(today.isoformat() + "\n")
            pending.replace(last_success)


if __name__ == "__main__":
    main()
