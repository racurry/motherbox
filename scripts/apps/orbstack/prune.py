#!/usr/bin/python3
"""Nightly Docker cleanup for the local OrbStack engine."""

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys

SOCKET = Path.home() / ".orbstack/run/docker.sock"
STOPPED_DAYS = 45
UNUSED_DAYS = 30


def docker(*args):
    # Never follow the current context to another engine.
    env = {k: v for k, v in os.environ.items() if not k.startswith("DOCKER_")}
    return subprocess.run(
        ["docker", "--host", "unix://" + str(SOCKET), *args],
        env=env, check=True, text=True, stdout=subprocess.PIPE, timeout=300,
    ).stdout.strip()


def expired(state, cutoff):
    if state.get("Status") != "exited" or state.get("Running") is not False:
        return False
    # Docker uses RFC3339Nano in UTC. Round up fractional seconds conservatively.
    match = re.fullmatch(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?Z",
                         state.get("FinishedAt") or "")
    if not match:
        return False
    try:
        end = datetime.fromisoformat(match[1]).replace(tzinfo=timezone.utc)
    except ValueError:
        return False
    return end.year > 1 and end + timedelta(seconds=bool(match[2])) <= cutoff


def prune(apply):
    if not SOCKET.is_socket():
        return "skipped (OrbStack socket absent)"
    cutoff = datetime.now(timezone.utc) - timedelta(days=STOPPED_DAYS)
    ids = docker("container", "ls", "--all", "--quiet", "--no-trunc",
                 "--filter", "status=exited").splitlines()
    removed = 0
    for cid in ids:
        state = json.loads(docker("container", "inspect", "--format", "{{json .State}}", cid))
        if expired(state, cutoff):
            print("Expired container", cid)
            if apply:
                docker("container", "rm", cid)  # No force, no volume removal.
            removed += 1

    until = f"until={24 * UNUSED_DAYS}h"
    for args in [
        ("image", "prune", "--force"),
        ("image", "prune", "--all", "--force", "--filter", until),
        ("network", "prune", "--force", "--filter", until),
    ]:
        print(docker(*args) if apply else "Would run docker " + " ".join(args))
    return f"{'removed' if apply else 'would remove'} {removed} stopped container(s)"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="delete eligible resources (default previews containers and prune commands)")
    args = parser.parse_args()
    try:
        result = prune(args.apply)
        failed = False
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        result = f"failed: {exc}"
        failed = True
    message = f"motherbox: orbstack {result}"
    print(message, file=sys.stderr if failed else sys.stdout)
    if args.apply:
        subprocess.run(["/usr/bin/logger", "-t", "motherbox", "-p",
                        "user.error" if failed else "user.notice", message], check=True)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
