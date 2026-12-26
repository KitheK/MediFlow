#!/usr/bin/env python3
"""Check that every link from one Markdown file to another file in the repository works.

Usage: python -m tools.check_docs [--repo DIR]
Web addresses are not visited, and links inside code are ignored.
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path
from urllib.parse import unquote

from tools.check_files_allowed import git

FENCE = re.compile(r"^\s*(```|~~~)")
CODE = re.compile(r"`[^`]*`")
LINK = re.compile(r"\]\((?:<([^>]+)>|([^)\s]+))[^)]*\)")
ELSEWHERE = re.compile(r"^([a-z][a-z0-9+.-]*:|//|#)", re.IGNORECASE)


def broken_links(repo: Path, page: str) -> list[str]:
    out, in_code = [], False
    for number, line in enumerate((repo / page).read_text(encoding="utf-8").splitlines(), 1):
        if FENCE.match(line):
            in_code = not in_code
        if in_code:
            continue
        for angled, plain in LINK.findall(CODE.sub("", line)):
            link = angled or plain
            if ELSEWHERE.match(link):
                continue
            path = unquote(link.split("#")[0])
            target = repo / path.lstrip("/") if path.startswith("/") else (
                repo / page).parent / path
            if not target.exists():
                out.append(f"{page}:{number} links to {link}, which does not exist")
    return out


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--repo", type=Path, default=Path("."))
    repo = p.parse_args(argv).repo
    listed = git(repo, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md")
    pages = sorted({name for name in listed.split("\0") if name and (repo / name).is_file()})
    if not pages:
        print("found no Markdown files to check")
        return 1
    found = [problem for page in pages for problem in broken_links(repo, page)]
    if found:
        print("broken links:", *found, sep="\n  ")
        return 1
    print(f"links ok in {len(pages)} Markdown files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
