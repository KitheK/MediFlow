#!/usr/bin/env python3
"""Issue map: check it, list what is ready, and mark an issue as passing.

Taken from Medici, with lanes and the project router added. Rules kept here (see AGENTS.md):
  * Agents may set `status`. Only `complete` may set `passes`.
  * `complete` runs the acceptance lines that start with "$ " and refuses if one fails, or if a
    test command ran no tests.
  * An issue is ready only when everything it depends on is done and has passed.
  * Two issues that could run at the same time may never be able to change the same file.
"""

from __future__ import annotations

import argparse
import json
import re
import shlex
import shutil
import subprocess
import sys
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MAP = ROOT / "issue_map.json"
DEFAULT_ROUTER = ROOT / "router.json"

STATUSES = {"todo", "in_progress", "blocked", "review", "done"}
OWNERS = {"claude-code", "human"}
REQUIRED = [
    "id", "title", "epic", "lane", "depends_on", "owner", "labels", "files_allowed", "what",
    "acceptance", "replaces", "status", "passes", "notes", "router", "priority",
]
ID_RE = re.compile(r"^E\d+-\d+$")
COMMAND_PREFIX = "$ "  # acceptance lines starting with this are run; the rest are for a reviewer


def load(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def save(path: Path, data: dict) -> None:
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    Path(path).write_text(text, encoding="utf-8", newline="\n")


def by_id(data: dict) -> dict[str, dict]:
    return {i["id"]: i for i in data["issues"]}


# --- file patterns: `**` is any number of folders, `*` is any part of one name ---------------

def glob_to_regex(pattern: str) -> re.Pattern:
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out += "(?:.*/)?"
            i += 3
        elif pattern.startswith("**", i):
            out += ".*"
            i += 2
        elif pattern[i] == "*":
            out += "[^/]*"
            i += 1
        else:
            out += re.escape(pattern[i])
            i += 1
    return re.compile(out, re.DOTALL)


def covers(wide: str, narrow: str) -> bool:
    """True when every file that matches `narrow` also matches `wide`."""
    sample = narrow.replace("**", "\0/\0").replace("*", "\0")
    return wide == narrow or bool(glob_to_regex(wide).fullmatch(sample))


def overlap(one: str, other: str) -> bool:
    """True when some file name could match both patterns."""
    return _meet(one.split("/"), other.split("/"), "**", _names_meet)


def _names_meet(one: str, other: str) -> bool:
    return _meet(list(one), list(other), "*", lambda a, b: a == b)


def _meet(one: list[str], other: list[str], any_run: str, same) -> bool:
    if not one or not other:
        return all(x == any_run for x in one or other)
    if one[0] == any_run:
        return _meet(one[1:], other, any_run, same) or _meet(one, other[1:], any_run, same)
    if other[0] == any_run:
        return _meet(other, one, any_run, same)
    return same(one[0], other[0]) and _meet(one[1:], other[1:], any_run, same)


# --- validation -------------------------------------------------------------------------------

def validate(data: dict, router: dict) -> list[str]:
    """Return a list of problems; empty means the map is valid."""
    issues = data.get("issues", [])
    problems = [f"{i.get('id', '<missing id>')}: missing field '{key}'"
                for i in issues for key in REQUIRED if key not in i]
    if problems:
        return problems  # nothing below can be trusted until every field is there

    seen: set[str] = set()
    replaced: dict[int, str] = {}
    for i in issues:
        iid = i["id"]
        if iid in seen:
            problems.append(f"{iid}: duplicate id")
        seen.add(iid)
        if not ID_RE.match(str(iid)):
            problems.append(f"{iid}: id must look like E2-3")
        if i["status"] not in STATUSES:
            problems.append(f"{iid}: bad status {i['status']!r}")
        if i["owner"] not in OWNERS:
            problems.append(f"{iid}: bad owner {i['owner']!r}")
        if i["passes"] is True and i["status"] != "done":
            problems.append(f"{iid}: passes is true but status is not done")
        if type(i["priority"]) is not int:
            problems.append(f"{iid}: priority must be a whole number")
        if i["replaces"] is not None:
            if i["replaces"] in replaced:
                problems.append(f"{replaced[i['replaces']]} and {iid} both replace "
                                f"#{i['replaces']}")
            replaced[i["replaces"]] = iid
        problems += [f"{iid}: {p}" for p in router_problems(i, router)]
    for i in issues:
        for dep in i["depends_on"]:
            if dep not in seen:
                problems.append(f"{i['id']}: depends on unknown issue {dep}")
            if dep == i["id"]:
                problems.append(f"{i['id']}: depends on itself")
    cycle = find_cycle(issues)
    if cycle:
        problems.append("dependency cycle: " + " -> ".join(cycle))
    if not problems:
        problems = clashes(data)
    return problems


def router_problems(issue: dict, router: dict) -> list[str]:
    problems = []
    lane = router["lanes"].get(issue["lane"])
    if lane is None:
        problems.append(f"unknown lane {issue['lane']!r}")
    elif lane["epic"] != issue["epic"]:
        problems.append(f"lane {issue['lane']} is epic {lane['epic']}, not {issue['epic']}")
    unknown = [p for p in issue["router"] if p not in router["parts"]]
    problems += [f"unknown router part {p!r}" for p in unknown]
    if issue["owner"] != "human" and not issue["files_allowed"]:
        problems.append("an agent's issue needs files_allowed")
    paths = [path for part in issue["router"] if part not in unknown
             for path in router["parts"][part]["paths"]]
    whole = "whole-area" in issue["labels"]
    for pattern in issue["files_allowed"]:
        if any(covers(path, pattern) for path in paths):
            continue
        if whole and any(covers(pattern, path) for path in paths):
            continue
        problems.append(f"{pattern} is in none of its router parts")
    return problems


def find_cycle(issues: list[dict]) -> list[str] | None:
    graph = {i["id"]: [d for d in i["depends_on"] if d != i["id"]] for i in issues}
    finished: set[str] = set()
    trail: list[str] = []

    def visit(node: str) -> list[str] | None:
        if node in trail:
            return [*trail[trail.index(node):], node]
        if node in finished or node not in graph:
            return None
        trail.append(node)
        for dep in graph[node]:
            if found := visit(dep):
                return found
        trail.pop()
        finished.add(node)
        return None

    for node in graph:
        if found := visit(node):
            return found
    return None


def clashes(data: dict) -> list[str]:
    """Pairs that could be worked on at the same time and could change the same file."""
    index = by_id(data)
    needs: dict[str, set[str]] = {}

    def all_needs(iid: str) -> set[str]:
        if iid not in needs:
            deps = index[iid]["depends_on"]
            needs[iid] = set(deps).union(*(all_needs(d) for d in deps))
        return needs[iid]

    problems = []
    waiting = [i for i in data["issues"] if not passed(i)]
    for a, b in combinations(waiting, 2):
        if a["id"] in all_needs(b["id"]) or b["id"] in all_needs(a["id"]):
            continue
        shared = [f"{x} and {y}" if x != y else x for x in a["files_allowed"]
                  for y in b["files_allowed"] if overlap(x, y)]
        if shared:
            problems.append(f"{a['id']} and {b['id']} could both change {', '.join(shared)}; "
                            "make one depend on the other")
    return problems


# --- what is ready ----------------------------------------------------------------------------

def passed(issue: dict) -> bool:
    return issue["status"] == "done" and issue["passes"] is True


def ready(data: dict) -> list[dict]:
    """Issues still to do whose dependencies have all passed, highest priority first."""
    index = by_id(data)
    found = [i for i in data["issues"]
             if i["status"] == "todo" and all(passed(index[d]) for d in i["depends_on"])]
    return sorted(found, key=lambda i: -i["priority"])


# --- complete ---------------------------------------------------------------------------------

def command_checks(issue: dict) -> list[list[str]]:
    return [shlex.split(line[len(COMMAND_PREFIX):]) for line in issue["acceptance"]
            if line.startswith(COMMAND_PREFIX)]


def runnable(argv: list[str]) -> list[str] | None:
    """The command as this computer runs it, or None when the program is not installed."""
    if argv[0] in {"python", "python3"}:
        return [sys.executable, *argv[1:]]
    # On Windows pnpm is pnpm.cmd, which subprocess does not find by its bare name.
    program = shutil.which(argv[0])
    return [program, *argv[1:]] if program else None


def is_test_command(argv: list[str]) -> bool:
    return any(word in {"test", "test.py", "pytest"} or word.endswith("-test") for word in argv)


COLOUR = re.compile(r"\x1b\[[0-9;]*m")
# cargo, pytest, vitest, jest and Playwright say "12 passed"; Node's own runner says "# pass 12".
COUNT = re.compile(r"\b(\d+) pass(?:ed|ing)\b|(?:#|ℹ) pass (\d+)")


def tests_that_ran(output: str) -> int:
    return sum(int(a or b) for a, b in COUNT.findall(COLOUR.sub("", output)))


def run(argv: list[str], cwd: Path) -> tuple[int, str]:
    """Run a command, showing its output as it comes, and return its exit code and output."""
    lines = []
    with subprocess.Popen(argv, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding="utf-8", errors="replace") as process:
        for line in process.stdout:
            print(line, end="", flush=True)
            lines.append(line)
    return process.returncode, "".join(lines)


def complete(path: Path, issue_id: str) -> int:
    path = Path(path)
    data = load(path)
    problems = validate(data, load(path.parent / "router.json"))
    if problems:
        print("refused: the issue map is not valid", *problems, sep="\n  ")
        return 2
    index = by_id(data)
    issue = index.get(issue_id)
    if issue is None:
        print(f"refused: unknown issue {issue_id}")
        return 2
    if issue["owner"] == "human":
        print(f"refused: {issue_id} is Kithe's to finish; see AGENTS.md")
        return 2
    waiting = [d for d in issue["depends_on"] if not passed(index[d])]
    if waiting:
        print(f"refused: {issue_id} still needs {', '.join(waiting)}")
        return 2
    checks = command_checks(issue)
    if not checks:
        print(f"refused: {issue_id} has no command to run as a check")
        return 2
    for check in checks:
        argv = runnable(check)
        if argv is None:
            print(f"refused: {check[0]} is not installed or not on PATH; passes stays false")
            return 1
        print("running:", " ".join(check), flush=True)
        code, output = run(argv, path.resolve().parent)
        if code != 0:
            print(f"refused: a check failed for {issue_id}; passes stays false")
            return 1
        if is_test_command(check) and tests_that_ran(output) == 0:
            print(f"refused: '{' '.join(check)}' ran no tests; passes stays false")
            return 1
    issue["status"] = "done"
    issue["passes"] = True
    save(path, data)
    print(f"{issue_id}: passes")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("validate", help="check the map against itself and router.json")
    sub.add_parser("ready", help="list every issue that can start now")
    c = sub.add_parser("complete", help="run an issue's checks and mark it as passing")
    c.add_argument("issue_id")
    args = p.parse_args(argv)
    # A Windows terminal may not have every character that a test runner prints.
    sys.stdout.reconfigure(errors="replace")

    if args.cmd == "complete":
        return complete(DEFAULT_MAP, args.issue_id)
    data = load(DEFAULT_MAP)
    if args.cmd == "validate":
        problems = validate(data, load(DEFAULT_ROUTER))
        if problems:
            print("the issue map is not valid:", *problems, sep="\n  ")
            return 1
        print(f"issue map ok: {len(data['issues'])} issues")
        return 0
    for i in ready(data):
        print(f"{i['id']}\t{i['lane']}\t{i['owner']}\t{i['title']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
