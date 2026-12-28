from __future__ import annotations

import argparse
import re
from pathlib import Path

from tools.check_files_allowed import MAP, changed_files, git
from tools.check_size import count

GUIDE = "docs/guide"
SECTIONS = ("What it does", "How it works", "Where the code is", "Try it", "Not built yet")


def problems(repo: Path) -> list[str]:
    listed = (repo / GUIDE / "README.md").read_text(encoding="utf-8")
    out = []
    for page in sorted((repo / GUIDE).glob("*.md")):
        if page.name == "README.md":
            continue
        if f"]({page.name})" not in listed:
            out.append(f"{page.name} is not listed in {GUIDE}/README.md")
        text = page.read_text(encoding="utf-8")
        out += [f"{page.name} needs a section '{name}' with something in it" for name in SECTIONS
                if not re.search(rf"^## {name}\n+(?!## )\S", text, re.M)]
    return out


def is_chapter(name: str) -> bool:
    return bool(re.fullmatch(rf"{GUIDE}/(?!README\.md$)[^/]+\.md", name))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Check that the technical guide keeps up with the code.")
    p.add_argument("--repo", type=Path, default=Path("."))
    p.add_argument("--base", default="origin/main")
    args = p.parse_args(argv)
    start = git(args.repo, "merge-base", args.base, "HEAD").strip()
    found = problems(args.repo)
    code, _ = count(args.repo, args.base, "HEAD", skip=(MAP,))
    if code and not any(map(is_chapter, changed_files(args.repo, start, "HEAD"))):
        found.append(f"this changes code, so say what is new in a chapter of {GUIDE}")
    if found:
        print("::error::The guide needs work", *found, sep="\n  ")
        return 1
    print("the guide covers this change")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
