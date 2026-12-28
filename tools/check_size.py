from __future__ import annotations

import argparse
import re
from pathlib import Path

from tools.check_files_allowed import git

CODE_LIMIT = 400
TOTAL_LIMIT = 800
LOCKS = re.compile(r"(.*/)?([^/]+\.lock|package-lock\.json|pnpm-lock\.yaml)")
CHECKS_AND_DOCUMENTS = re.compile(
    r"(.*/)?(tests?/.*|test_[^/]+\.py|conftest\.py|[^/]+\.(test|spec)\.[^/]+|[^/]+\.md)")


def count(repo: Path, base: str, head: str, skip: tuple[str, ...] = ()) -> tuple[int, int]:
    start = git(repo, "merge-base", base, head).strip()
    fields = iter(git(repo, "diff", "--numstat", "--find-renames", "-l0", "--diff-filter=d", "-z",
                      start, head).split("\0"))
    code = other = 0
    for field in fields:
        if not field:
            continue
        added, removed, name = field.split("\t")
        if not name:
            next(fields)
            name = next(fields)
        if added == "-" or LOCKS.fullmatch(name) or name in skip:
            continue
        lines = int(added) + int(removed)
        if CHECKS_AND_DOCUMENTS.fullmatch(name):
            other += lines
        else:
            code += lines
    return code, other


def fits(code: int, other: int) -> bool:
    return code <= CODE_LIMIT and code + other <= TOTAL_LIMIT


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description="Check that a branch is small enough to review in one sitting.")
    p.add_argument("--repo", type=Path, default=Path("."))
    p.add_argument("--base", default="origin/main")
    p.add_argument("--head", default="HEAD")
    args = p.parse_args(argv)
    code, other = count(args.repo, args.base, args.head)
    print(f"code: {code} of {CODE_LIMIT} lines")
    print(f"with tests and documents: {code + other} of {TOTAL_LIMIT} lines")
    if fits(code, other):
        return 0
    print("::error::This pull request is too large. Split it into parts that each work alone, "
          "as AGENTS.md describes.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
