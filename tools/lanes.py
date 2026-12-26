from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from tools.check_files_allowed import changed_files, git
from tools.issue_map import ROOT, covers, glob_to_regex, load

TOGETHER = "together"
RUNNER = "ubuntu-latest"
NEEDS = ("python", "node")
FIELDS = {"name", "when", "also", "run", "needs", "runner", "exists", "across", "heavy"}
NAME = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")


def load_all(root: Path) -> dict:
    names = {key: lane["name"] for key, lane in load(root / "router.json")["lanes"].items()}
    return {key: {"name": name, "checks": load(root / "lanes" / key / "checks.json")["checks"]}
            for key, name in {**names, TOGETHER: "Together"}.items()}


def tracked(root: Path) -> list[str]:
    return [name for name in git(root, "ls-files", "-z").split("\0") if name]


def changed_since(root: Path, base: str) -> list[str]:
    start = git(root, "merge-base", base, "HEAD").strip()
    return sorted(changed_files(root, start, "HEAD"))


def matching(patterns: list[str], files: list[str]) -> list[str]:
    found = [glob_to_regex(pattern) for pattern in patterns]
    return [name for name in files if any(p.fullmatch(name) for p in found)]


def owners(router: dict, files: list[str]) -> set[str]:
    return {part["lane"] for part in router["parts"].values() if matching(part["paths"], files)}


def can_run(check: dict, files: list[str]) -> bool:
    return bool(matching(check["when"], files)) and check.get("exists") in (None, *files)


def is_wanted(check: dict, router: dict, changed: list[str]) -> bool:
    if matching([*check["when"], *check.get("also", [])], changed):
        return True
    return len(owners(router, matching(check.get("across", []), changed))) > 1


def select(data: dict, router: dict, changed: list[str], files: list[str],
           everything: bool = False) -> list[dict]:
    known = [pattern for lane in data.values() for check in lane["checks"]
             for pattern in check["when"]]
    everything = everything or len(matching(known, changed)) < len(changed)
    jobs = []
    for key, lane in data.items():
        groups: dict[str, list[dict]] = {}
        for check in lane["checks"]:
            wanted = is_wanted(check, router, changed) or (
                everything and not check.get("heavy", False))
            if wanted and can_run(check, files):
                groups.setdefault(check.get("runner", RUNNER), []).append(check)
        for runner, checks in groups.items():
            jobs.append({"lane": key, "name": lane["name"], "runner": runner,
                         "checks": [check["name"] for check in checks]}
                        | {need: any(need in check.get("needs", []) for check in checks)
                           for need in NEEDS})
    return jobs


def run(data: dict, lane: str, names: list[str], root: Path) -> int:
    checks = {check["name"]: check for check in data[lane]["checks"]}
    unknown = [name for name in names if name not in checks]
    if unknown:
        raise SystemExit(f"{lane} has no check called {', '.join(unknown)}")
    results = {}
    for name in names:
        print(f"::group::{name}: {checks[name]['run']}", flush=True)
        results[name] = subprocess.run(checks[name]["run"], shell=True, cwd=root).returncode
        print("::endgroup::", flush=True)
    for name, code in results.items():
        print(f"{name}: {'failed' if code else 'passed'}")
    return 1 if any(results.values()) else 0


def problems(data: dict, router: dict) -> list[str]:
    found = []
    for key, lane in data.items():
        seen: set[str] = set()
        for check in lane["checks"]:
            name = str(check.get("name"))
            where = f"{key}/{name}"
            if not NAME.fullmatch(name):
                found.append(f"{where}: a name uses only small letters, numbers and dashes")
            if name in seen:
                found.append(f"{where}: this name is used twice")
            seen.add(name)
            if not check.get("when") or not check.get("run"):
                found.append(f"{where}: needs both 'when' and 'run'")
            if extra := sorted(set(check) - FIELDS):
                found.append(f"{where}: unknown field {', '.join(extra)}")
            if wrong := sorted(set(check.get("needs", [])) - set(NEEDS)):
                found.append(f"{where}: cannot set up {', '.join(wrong)}")
    known = [pattern for lane in data.values() for check in lane["checks"]
             for pattern in check.get("when", [])]
    for name, part in router["parts"].items():
        found += [f"no check covers {path}, in part {name}" for path in part["paths"]
                  if not any(covers(pattern, path) for pattern in known)]
    return found


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Choose and run the checks of each lane.")
    sub = p.add_subparsers(dest="cmd", required=True)
    plan = sub.add_parser("plan", help="list the jobs that a change needs")
    plan.add_argument("--base", default="origin/main")
    plan.add_argument("--everything", action="store_true")
    one = sub.add_parser("run", help="run a lane's checks, or only the ones named")
    one.add_argument("lane")
    one.add_argument("checks", nargs="*")
    sub.add_parser("validate", help="check that every part of the project has a check")
    args = p.parse_args(argv)

    data, router = load_all(ROOT), load(ROOT / "router.json")
    if args.cmd == "validate":
        found = problems(data, router)
        print(*(found or [f"lane checks ok: {sum(len(x['checks']) for x in data.values())}"]),
              sep="\n")
        return 1 if found else 0
    files = tracked(ROOT)
    if args.cmd == "run":
        if args.lane not in data:
            raise SystemExit(f"there is no lane called {args.lane}")
        names = args.checks or [check["name"] for check in data[args.lane]["checks"]
                                if can_run(check, files) and not check.get("heavy", False)]
        return run(data, args.lane, names, ROOT)
    changed = [] if args.everything else changed_since(ROOT, args.base)
    jobs = select(data, router, changed, files, args.everything)
    for job in jobs:
        print(f"{job['name']} on {job['runner']}: {', '.join(job['checks'])}", file=sys.stderr)
    text = json.dumps(jobs)
    print(text)
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a", encoding="utf-8") as file:
            file.write(f"jobs={text}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
