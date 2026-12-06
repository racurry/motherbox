#!/usr/bin/env python3

# @raycast.schemaVersion 1
# @raycast.title Celestial Caverns Ore
# @raycast.mode silent
# @raycast.icon ⛏️
# @raycast.packageName Celestial Caverns
# @raycast.argument1 { "type": "text", "placeholder": "Ore name" }

"""Fuzzy-find a Celestial Caverns ore by name and open its wiki page.

Usage:
  celestial-caverns-ore.py <ore name>   open the best match
  celestial-caverns-ore.py -n <query>   print the top matches, open nothing
  celestial-caverns-ore.py --refresh    re-fetch the ore list now

Ore names come from Category:Ores on celestialcaverns.miraheze.org via the
MediaWiki API, cached for a week. If the fetch fails, a stale cache is used.
If nothing matches well, the wiki's own search opens instead.
"""

import argparse
import difflib
import json
import subprocess
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

WIKI = "https://celestialcaverns.miraheze.org"
API = f"{WIKI}/w/api.php"
CACHE = Path.home() / "Library/Caches/motherbox/celestial-caverns-ores.json"
CACHE_TTL = 7 * 24 * 3600
USER_AGENT = "motherbox-raycast/1.0 (personal script)"
MIN_SCORE = 0.6


def fetch_ores() -> list[str]:
    titles: list[str] = []
    cont: dict[str, str] = {}
    while True:
        params = {
            "action": "query",
            "list": "categorymembers",
            "cmtitle": "Category:Ores",
            "cmnamespace": "0",
            "cmlimit": "500",
            "format": "json",
            "formatversion": "2",
            **cont,
        }
        req = urllib.request.Request(
            f"{API}?{urllib.parse.urlencode(params)}",
            headers={"User-Agent": USER_AGENT},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.load(resp)
        titles += [m["title"] for m in data["query"]["categorymembers"]]
        if "continue" not in data:
            return titles
        cont = data["continue"]


def load_ores(refresh: bool = False) -> list[str]:
    cached = None
    if CACHE.exists():
        cached = json.loads(CACHE.read_text())
        fresh = time.time() - CACHE.stat().st_mtime < CACHE_TTL
        if fresh and not refresh:
            return cached
    try:
        ores = fetch_ores()
    except (OSError, ValueError, KeyError) as exc:
        if cached:
            return cached
        sys.exit(f"Couldn't fetch the ore list: {exc}")
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(ores))
    return ores


def fold(text: str) -> str:
    """Lowercase and drop accents, so "jalabono" finds "Jalaboño"."""
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def score(query: str, name: str) -> float:
    q, n = fold(query).strip(), fold(name)
    if q == n:
        return 3.0
    if n.startswith(q):
        return 2.5 - len(n) / 1000  # shorter names first
    if any(word.startswith(q) for word in n.split()):
        return 2.2 - len(n) / 1000
    if q in n:
        return 2.0 - len(n) / 1000
    # In-order letters ("cstl" -> "Constellatium"), tighter spans score higher.
    pos, start = -1, None
    for ch in q.replace(" ", ""):
        pos = n.find(ch, pos + 1)
        if pos < 0:
            break
        start = pos if start is None else start
    else:
        if start is not None:
            span = pos - start + 1
            return 1.0 + 0.5 * len(q.replace(" ", "")) / span
    # Typos ("adamantit", "mithirl").
    return difflib.SequenceMatcher(None, q, n).ratio()


def rank(query: str, ores: list[str]) -> list[tuple[float, str]]:
    return sorted(((score(query, o), o) for o in ores), key=lambda x: (-x[0], x[1]))


def page_url(title: str) -> str:
    return f"{WIKI}/wiki/{urllib.parse.quote(title.replace(' ', '_'), safe='()')}"


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("query", nargs="*", help="ore name, fuzzy")
    parser.add_argument("-n", "--dry-run", action="store_true", help="print top matches only")
    parser.add_argument("--refresh", action="store_true", help="re-fetch the ore list")
    args = parser.parse_args()

    query = " ".join(args.query).strip()
    ores = load_ores(refresh=args.refresh)
    if not query:
        if args.refresh:
            print(f"Cached {len(ores)} ores")
            return
        parser.error("give an ore name")

    ranked = rank(query, ores)
    if args.dry_run:
        for s, name in ranked[:10]:
            print(f"{s:5.2f}  {name}")
        return

    best_score, best = ranked[0]
    if best_score >= MIN_SCORE:
        url, message = page_url(best), f"Opening {best}"
    else:
        url = f"{WIKI}/w/index.php?{urllib.parse.urlencode({'search': query})}"
        message = f"No ore like “{query}”, searching the wiki"
    subprocess.run(["open", url], check=True)
    print(message)


if __name__ == "__main__":
    main()
