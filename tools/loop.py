from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
from datetime import UTC, datetime
from itertools import count
from pathlib import Path

from tools.check_files_allowed import ID_IN_BRANCH
from tools.issue_map import DEFAULT_MAP, DEFAULT_ROUTER, by_id, load
from tools.queue import pick
from tools.sync_github import TITLE_RE, GitHub, match

RUNS = "actions/workflows/build.yml/runs"
MAIN_CI = "actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=50"
ON_MAIN = {"push", "workflow_dispatch"}
MOST_DENIALS = 3
FIXED = ": Fix what the checks found"
FAILED = {"failure", "timed_out"}
NEEDS_YOU = {"labels": ["needs-you"]}
LOG_LENGTH = 40000


def is_attempt(commit: dict) -> bool:
    if len(commit["parents"]) < 2:
        return True
    subject = commit["commit"]["message"].partition("\n")[0]
    return subject.endswith(FIXED)


def is_stuck(pull: dict) -> bool:
    return pull["bot"] and pull["denied"] and pull["commits"] >= MOST_DENIALS


def stuck(pulls: list[dict]) -> list[dict]:
    return [p for p in pulls if is_stuck(p) and not p["parked"]]


def repair(pull: dict) -> str | None:
    if not pull["bot"] or pull["parked"] or is_stuck(pull):
        return None
    if pull["denied"]:
        return "fix"
    return "merge" if pull["conflict"] else None


def choose(data: dict, router: dict, pulls: list[dict], running: set[str], parked: set[str],
           lanes: int, left: int) -> list[str]:
    index = by_id(data)
    working = {index[i]["lane"] for i in running if i in index}
    busy = {p["issue"] for p in pulls}
    found = []
    for lane in router["lanes"]:
        if lane in working:
            continue
        mine = [p for p in pulls if p["issue"] in index and index[p["issue"]]["lane"] == lane]
        repairs = [(("fix", "merge").index(task), -index[p["issue"]]["priority"], p["issue"])
                   for p in mine if (task := repair(p))]
        if repairs:
            found.append(min(repairs))
        elif iid := pick(data, lane, busy, router["wip_per_lane"],
                         skip=parked | running):
            found.append((2, -index[iid]["priority"], iid))
    room = max(0, min(lanes - len(working), left))
    return [iid for _, _, iid in sorted(found)][:room]


def task_for(data: dict, iid: str, pulls: list[dict],
             taken: set[str] | None = None) -> str | None:
    mine = [p for p in pulls if p["issue"] == iid]
    if mine:
        return repair(mine[0])
    issue = by_id(data).get(iid)
    busy = {p["issue"] for p in pulls}
    return "build" if issue and pick(
        data, issue["lane"], busy, force=iid, skip=taken) else None


def should_give_up(runs: list[dict], iid: str) -> bool:
    ends = [r["conclusion"] for r in runs if r["display_title"] == f"Build {iid}"][:2]
    return len(ends) == 2 and "success" not in ends


def read_pulls(gh, repo: str) -> list[dict]:
    out = []
    for row in gh.list("pulls?state=open&base=main"):
        found = ID_IN_BRANCH.search(row["head"]["ref"])
        if not found or (row["head"]["repo"] or {}).get("full_name") != repo:
            continue
        number, sha = row["number"], row["head"]["sha"]
        statuses = gh.run("GET", f"commits/{sha}/status")["statuses"]
        checks = gh.run("GET", f"commits/{sha}/check-runs?check_name=ci")["check_runs"]
        newest = max(checks, key=lambda c: c["started_at"] or "", default={"conclusion": None})
        out.append({
            "number": number, "issue": found.group(), "sha": sha,
            "bot": row["user"]["type"] == "Bot",
            "denied": any(s["context"] == "cursor-review" and s["state"] == "failure"
                          for s in statuses) or newest["conclusion"] in FAILED,
            "conflict": gh.run("GET", f"pulls/{number}")["mergeable"] is False,
            "commits": sum(is_attempt(c) for c in gh.list(f"pulls/{number}/commits")),
            "parked": any(label["name"] == "needs-you" for label in row["labels"])})
    return out


def closed_tips(gh) -> set[str]:
    return {p["head"]["sha"] for p in gh.list("pulls?state=closed")
            if (p["head"]["repo"] or {}).get("full_name") == gh.repo}


def unfinished(gh) -> list[dict]:
    done = closed_tips(gh)
    return [b for b in gh.list("branches") if b["commit"]["sha"] not in done]


def taken_by_people(gh, pulls: list[dict]) -> set[str]:
    named = {m.group() for b in unfinished(gh) if (m := ID_IN_BRANCH.search(b["name"]))}
    return named - {p["issue"] for p in pulls}


def active(gh) -> dict[int, str]:
    rows = [r for state in ("in_progress", "queued")
            for r in gh.run("GET", f"{RUNS}?status={state}&per_page=100")["workflow_runs"]]
    return {r["id"]: r["display_title"].removeprefix("Build ") for r in rows
            if r["display_title"].startswith("Build ")}


def has_room(gh, data: dict, iid: str, run_id: int, most: int) -> bool:
    index = by_id(data)
    older = [index[name]["lane"] for other, name in active(gh).items()
             if other < run_id and name in index]
    return iid in index and index[iid]["lane"] not in older and len(older) < most


def runs_left(gh, env) -> int:
    today = datetime.now(UTC).date().isoformat()
    path = f"{RUNS}?event=workflow_dispatch&created=%3E%3D{today}&per_page=100"
    builds = 0
    for page in count(1):
        rows = gh.run("GET", f"{path}&page={page}")["workflow_runs"]
        builds += sum(r["display_title"].startswith("Build ") for r in rows)
        if len(rows) < 100:
            return int(env["MAX_RUNS_PER_DAY"]) - builds


def within_limit(gh, env) -> bool:
    return env.get("MAX_RUNS_PER_DAY", "").isdecimal() and runs_left(gh, env) >= 0


def wake(gh, repo: str, data: dict, router: dict, env) -> int:
    wanted = env.get("WANTED", "")
    limits = [env.get("MAX_LANES", ""), env.get("MAX_RUNS_PER_DAY", "")]
    if not wanted and env.get("LOOP_ENABLED") != "true":
        print("the loop is off: LOOP_ENABLED is not true")
        return 0
    if not all(x.isdecimal() for x in limits):
        print("::error::set MAX_LANES and MAX_RUNS_PER_DAY to whole numbers")
        return 1
    left = runs_left(gh, env)
    if left <= 0:
        print("today's run limit is reached")
        return 1 if wanted else 0

    last = [r for r in gh.run("GET", MAIN_CI)["workflow_runs"] if r["event"] in ON_MAIN
            and r["conclusion"] != "cancelled"]
    if not last or last[0]["conclusion"] != "success":
        print("the tests on main have not passed, so nothing starts")
        return 1 if wanted else 0

    pulls = read_pulls(gh, repo)
    taken = taken_by_people(gh, pulls)
    running = set(active(gh).values())
    if wanted:
        named = TITLE_RE.match(wanted)
        iid = named.group(1) if named else None
        index = by_id(data)
        working = {index[i]["lane"] for i in running if i in index}
        if (iid not in index or index[iid]["lane"] in working
                or task_for(data, iid, pulls, taken) is None):
            print(f"::error::{iid or 'that'} is not an issue the builder can work on now")
            return 1
        chosen = [iid]
    else:
        for pull in stuck(pulls):
            print(f"{pull['issue']} was denied {MOST_DENIALS} times; it is Kithe's now")
            gh.run("POST", f"issues/{pull['number']}/labels", NEEDS_YOU)
            pull["parked"] = True
        waiting = gh.list("issues?state=open&labels=needs-you")
        parked = {m.group(1) for i in waiting if (m := TITLE_RE.match(i["title"]))}
        chosen = choose(data, router, pulls, running, parked | taken,
                        int(env["MAX_LANES"]), left)
    print("starting:", ", ".join(chosen) or "nothing")
    for iid in chosen:
        gh.run("POST", "actions/workflows/build.yml/dispatches",
               {"ref": "main", "inputs": {"issue": iid}})
    if wanted and env.get("NUMBER"):
        gh.run("DELETE", f"issues/{env['NUMBER']}/labels/build-now")
    return 0


def start(gh, repo: str, data: dict, iid: str, base: str) -> dict[str, str]:
    pulls = read_pulls(gh, repo)
    task = task_for(data, iid, pulls, taken_by_people(gh, pulls))
    if task is None:
        print(f"nothing to do for {iid}")
        return {"task": ""}
    pull = next((p for p in pulls if p["issue"] == iid), None)
    if pull:
        return {"task": task, "number": str(pull["number"]), "parent": pull["sha"], "base": base}
    known = match(data, gh.list("issues?state=all"))
    if iid not in known:
        raise SystemExit(f"{iid} has no GitHub issue; run tools.sync_github first")
    return {"task": task, "number": str(known[iid]["number"]), "parent": base, "base": base}


def failed_log(repo: str, run: int) -> str:
    done = subprocess.run(["gh", "run", "view", str(run), "--repo", repo, "--log-failed"],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    return done.stdout[-LOG_LENGTH:] or "The tests failed or ran out of time, but left no log."


def context(gh, data: dict, iid: str, task: str, number: str, sha: str, folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    issue = json.dumps(by_id(data)[iid], indent=2, ensure_ascii=False)
    (folder / "issue.json").write_text(issue, encoding="utf-8")
    if task != "fix":
        return
    reviews = [r["body"] for r in gh.list(f"pulls/{number}/reviews")
               if r["user"]["login"] == "github-actions[bot]" and r["commit_id"] == sha]
    (folder / "review.md").write_text(reviews[-1] if reviews else "No review.", encoding="utf-8")
    runs = gh.run("GET", f"actions/workflows/ci.yml/runs?head_sha={sha}")["workflow_runs"]
    newest = runs[0] if runs else {"conclusion": None}
    if newest["conclusion"] in FAILED:
        log = failed_log(gh.repo, newest["id"])
    elif newest["conclusion"] == "success":
        log = "The tests passed."
    else:
        log = "The tests have not finished on GitHub. Run them yourself."
    (folder / "tests.log").write_text(log, encoding="utf-8")


def last_run(gh, iid: str) -> list[dict]:
    path = f"{RUNS}?event=workflow_dispatch&status=completed&per_page=100"
    for page in count(1):
        rows = gh.run("GET", f"{path}&page={page}")["workflow_runs"]
        mine = [r for r in rows if r["display_title"] == f"Build {iid}"]
        if mine or len(rows) < 100:
            return mine[:1]


def failed(gh, iid: str, number: str) -> None:
    now = {"display_title": f"Build {iid}", "conclusion": "failure"}
    if should_give_up([now, *last_run(gh, iid)], iid):
        gh.run("POST", f"issues/{number}/labels", NEEDS_YOU)
        print(f"{iid} failed twice in a row; it is Kithe's now")


def main() -> int:
    p = argparse.ArgumentParser(description="Run one step of the building loop.")
    p.add_argument("step", choices=["wake", "start", "context", "failed"])
    step = p.parse_args().step
    env = os.environ
    repo, data = env["GITHUB_REPOSITORY"], load(DEFAULT_MAP)
    gh = GitHub(repo)
    if step == "wake":
        return wake(gh, repo, data, load(DEFAULT_ROUTER), env)
    iid = env["ISSUE"]
    if not re.fullmatch(r"E\d+-\d+", iid):
        raise SystemExit("ISSUE must look like E2-3")
    if step == "start":
        if not within_limit(gh, env):
            raise SystemExit("today's run limit is passed, or MAX_RUNS_PER_DAY is not set")
        if not has_room(gh, data, iid, int(env["GITHUB_RUN_ID"]), int(env["MAX_LANES"] or 0)):
            raise SystemExit(f"{iid}'s lane is busy, or MAX_LANES runs are already working")
        base = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, check=True,
                              text=True).stdout.strip()
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
            file.writelines(f"{k}={v}\n" for k, v in start(gh, repo, data, iid, base).items())
    elif step == "context":
        context(gh, data, iid, env["TASK"], env["NUMBER"], env["PARENT"], Path(env["FOLDER"]))
    else:
        failed(gh, iid, env["NUMBER"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
