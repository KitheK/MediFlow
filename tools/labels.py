from __future__ import annotations

import os
from urllib.parse import quote

from tools.issue_map import DEFAULT_ROUTER, glob_to_regex, load
from tools.review import GitHub

AUTHOR = "author:Kithe"
LOGIN = "KitheK"
LANE = "lane:"
MAP = "issue_map.json"
PAGE = 100


def lane_of(router: dict, name: str) -> str | None:
    folder = name.split("/")
    if folder[0] == "lanes" and len(folder) > 2:
        return folder[1] if folder[1] in router["lanes"] else "platform"
    found = [(len(path), part["lane"]) for part in router["parts"].values()
             for path in part["paths"] if glob_to_regex(path).fullmatch(name)]
    return max(found)[1] if found else None


def lanes_of(router: dict, files: list[str]) -> set[str]:
    counted = [name for name in files if name != MAP] or files
    return {lane for name in counted if (lane := lane_of(router, name))}


def files_in(gh, number: int) -> list[str]:
    names, page = [], 1
    while True:
        rows = gh.get(f"pulls/{number}/files?per_page={PAGE}&page={page}")
        for row in rows:
            names += [row["filename"], *filter(None, [row.get("previous_filename")])]
        if len(rows) < PAGE:
            return names
        page += 1


def apply(gh, repo: str, number: int, router: dict) -> int:
    pr = gh.get(f"pulls/{number}")
    current = {label["name"] for label in pr["labels"]}
    wanted = {LANE + lane for lane in lanes_of(router, files_in(gh, number))}
    done = []
    if (pr["head"]["repo"] or {}).get("full_name") == repo:
        wanted.add(AUTHOR)
        done.append(gh.post(f"issues/{number}/assignees", {"assignees": [LOGIN]}))
    if missing := sorted(wanted - current):
        done.append(gh.post(f"issues/{number}/labels", {"labels": missing}))
    for name in sorted(current - wanted):
        if name.startswith(LANE):
            done.append(gh.delete(f"issues/{number}/labels/{quote(name, safe='')}"))
    print("labels:", ", ".join(sorted(wanted)))
    return 0 if all(done) else 1


def main() -> int:
    repo = os.environ["GITHUB_REPOSITORY"]
    return apply(GitHub(repo), repo, int(os.environ["PR"]), load(DEFAULT_ROUTER))


if __name__ == "__main__":
    raise SystemExit(main())
