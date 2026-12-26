#!/usr/bin/env python3
"""Check that every commit on a branch ends with the co-author line. Merge commits are left out.

Usage: python -m tools.check_commits [--repo DIR] [--base origin/main] [--head HEAD]
`make hooks` installs a hook that adds the line for you.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from tools.check_files_allowed import git

CO_AUTHOR = "Kithe Kisia <63513739+KitheK@users.noreply.github.com>"


def missing(repo: Path, base: str, head: str) -> list[str]:
    log = git(repo, "log", "--no-merges", "-z", f"{base}..{head}",
              "--format=%h %s%n%(trailers:key=Co-authored-by,valueonly)")
    commits = [entry.splitlines() for entry in log.split("\0") if entry.strip()]
    return [lines[0] for lines in commits if CO_AUTHOR not in lines[1:]]


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--repo", type=Path, default=Path("."))
    p.add_argument("--base", default="origin/main")
    p.add_argument("--head", default="HEAD")
    args = p.parse_args(argv)
    found = missing(args.repo, args.base, args.head)
    if found:
        print(f"these commits don't end with 'Co-authored-by: {CO_AUTHOR}':", *found, sep="\n  ")
        return 1
    print("every commit has the co-author line")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
