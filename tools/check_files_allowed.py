from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
from pathlib import Path

from tools.issue_map import by_id, glob_to_regex, passed

MAP = "issue_map.json"
OWN_FIELDS = ("status", "passes", "notes")
ID_IN_BRANCH = re.compile(r"(?<![A-Za-z0-9])E\d+-\d+(?!\d)")
BUILDER_BRANCH = re.compile(r"^(issue|claude|cursor)[/-]")


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, check=True,
                          text=True, encoding="utf-8").stdout


def map_at(repo: Path, ref: str) -> dict | None:
    try:
        data = json.loads(git(repo, "show", f"{ref}:{MAP}"))
        by_id(data)
        return data
    except (subprocess.CalledProcessError, ValueError, KeyError, TypeError):
        return None


def changed_files(repo: Path, start: str, head: str) -> list[str]:
    out = git(repo, "diff", "--name-only", "--no-renames", "-z", start, head)
    return [name for name in out.split("\0") if name]


def outside(changed: list[str], issue: dict) -> list[str]:
    allowed = [*issue["files_allowed"], f"docs/superpowers/plans/{issue['id']}.md",
               f"lanes/{issue['lane']}/AGENTS.md", "docs/guide/**"]
    patterns = [glob_to_regex(p) for p in allowed]
    return [f for f in changed if f != MAP and not any(p.fullmatch(f) for p in patterns)]


def only_own_progress(before: dict | None, after: dict | None, issue_id: str) -> bool:
    if before is None or after is None:
        return False

    def rest(data: dict) -> dict:
        return data | {"issues": [
            {k: v for k, v in i.items() if i["id"] != issue_id or k not in OWN_FIELDS}
            for i in data["issues"]]}

    return rest(before) == rest(after)


def problems(repo: Path, base: str, head: str, branch: str, author: str) -> list[str]:
    app = author.endswith("[bot]")
    found = ID_IN_BRANCH.search(branch)
    if not found:
        if app or BUILDER_BRANCH.match(branch):
            return [f"builder branch {branch!r} names no issue; call it issue/<ID>"]
        print(f"{branch!r} is not a builder branch and names no issue, so any file may change")
        return []
    data = map_at(repo, base)
    if data is None:
        return [f"{base} has no {MAP} that can be read"]
    issue = by_id(data).get(found.group())
    if issue is None:
        return [f"{found.group()} is not in the issue map on {base}"]
    iid = issue["id"]
    if app and (issue["owner"] == "human" or "session-only" in issue["labels"]):
        return [f"{iid} is not for the builder app"]
    if app and passed(issue):
        return [f"{iid} is already finished on {base}"]

    start = git(repo, "merge-base", base, head).strip()
    changed = changed_files(repo, start, head)
    out = [f"{iid} may not change {name}" for name in outside(changed, issue)]
    if MAP in changed and not only_own_progress(map_at(repo, start), map_at(repo, head), iid):
        out.append(f"in {MAP}, {iid} may change only its own {', '.join(OWN_FIELDS)}")
    if not out:
        print(f"{iid}: all {len(changed)} changed files are allowed")
    return out


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description="Check that a branch changes only the files its issue allows.")
    p.add_argument("--repo", type=Path, default=Path("."))
    p.add_argument("--base", default="origin/main")
    p.add_argument("--head", default="HEAD")
    p.add_argument("--branch", default=os.environ.get("GITHUB_HEAD_REF", ""))
    p.add_argument("--author", default="", help="GitHub login that opened the pull request")
    args = p.parse_args(argv)
    branch = args.branch or git(args.repo, "branch", "--show-current").strip()
    found = problems(args.repo, args.base, args.head, branch, args.author)
    if found:
        print("scope check failed:", *found, sep="\n  ")
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main())
