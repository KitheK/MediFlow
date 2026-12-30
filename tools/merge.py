from __future__ import annotations

import os
import re
import subprocess
import time

from tools.check_commits import CO_AUTHOR
from tools.issue_map import glob_to_regex
from tools.review import STATUS
from tools.sync_github import GitHub

CREDIT = f"Co-authored-by: {CO_AUTHOR}"
AFTER = re.compile(r"^After #(\d+)\b", re.M)
CLOSES = re.compile(r"Closes #(\d+)\b")
OF_ISSUE = re.compile(r"(?:Closes|Part of) #(\d+)\b")
HELD = {"hold", "needs-you"}
SHOW, SEEN = "design-review", "design-ok"
TOKENS = "packages/tokens/src/tokens.css"
LOOK = [glob_to_regex(pattern) for pattern in (
    TOKENS, "packages/ui/src/**/*.css", "apps/web/tailwind.config.js", "apps/web/src/old/*.css",
    "apps/web/src/app/*.css", "apps/web/src/app/StaffFrame.tsx",
    "apps/web/src/patient/frame/*.css", "apps/web/src/patient/frame/PatientFrame.tsx")]
MAJOR = 20
NOT_A_RESULT = {"cancelled", "action_required"}
LOOKS = 20


class Merger(GitHub):
    def ready(self, number: int) -> None:
        done = subprocess.run(["gh", "pr", "ready", str(number), "--repo", self.repo],
                              capture_output=True, text=True, encoding="utf-8")
        if done.returncode:
            raise SystemExit(f"could not mark {number} ready: {done.stderr or done.stdout}")


def tests(gh, sha: str) -> str:
    rows = gh.run("GET", f"actions/workflows/ci.yml/runs?head_sha={sha}&per_page=100")
    judged = [r for r in rows["workflow_runs"] if r["conclusion"] not in NOT_A_RESULT]
    if not judged:
        return "none"
    newest = max(judged, key=lambda r: r["run_number"])
    if newest["conclusion"]:
        return newest["conclusion"]
    jobs = gh.run("GET", f"actions/runs/{newest['id']}/jobs?per_page=100")["jobs"]
    return next((j["conclusion"] for j in jobs if j["name"] == "ci"), None) or "running"


def in_scope(gh, sha: str) -> bool:
    runs = gh.run("GET", f"commits/{sha}/check-runs?check_name=scope")["check_runs"]
    return not runs or max(runs, key=lambda c: c["started_at"] or "")["conclusion"] == "success"


def review(gh, sha: str) -> str:
    statuses = gh.run("GET", f"commits/{sha}/status")["statuses"]
    return next((s["state"] for s in statuses if s["context"] == STATUS), "none")


def start_tests(gh, branch: str) -> None:
    gh.run("POST", "actions/workflows/ci.yml/dispatches", {"ref": branch})


def ask_kithe(gh, number: int, what: str, error: object = "") -> None:
    print(f"#{number}: {what} {error}")
    gh.run("POST", f"issues/{number}/labels", {"labels": ["needs-you"]})
    gh.run("POST", f"issues/{number}/comments", {
        "body": f"{what} Remove the label `needs-you` when it is sorted out.\n\n"
                f"{str(error)[:1000]}".strip()})


def ours(gh, pull: dict) -> bool:
    return ((pull["head"]["repo"] or {}).get("full_name") == gh.repo
            and not HELD & names(pull))


def names(row: dict) -> set[str]:
    return {label["name"] for label in row["labels"]}


def reason_to_show(gh, pull: dict) -> str | None:
    issue = OF_ISSUE.match(pull["body"] or "")
    if issue and SHOW in names(gh.run("GET", f"issues/{issue[1]}")):
        return "You asked to see this visual change."
    look = [(paths, row["changes"]) for row in gh.list(f"pulls/{pull['number']}/files")
            if (paths := [path for path in (row["filename"], row.get("previous_filename"))
                          if path and any(p.fullmatch(path) for p in LOOK)])]
    if sum(changes for _, changes in look) >= MAJOR or any(TOKENS in paths for paths, _ in look):
        return "This changes the look that every page shares."
    return None


def waits_for_kithe(gh, pull: dict) -> bool:
    if SEEN in names(pull):
        return False
    if SHOW in names(pull):
        return True
    number = pull["number"]
    try:
        reason = reason_to_show(gh, pull)
    except SystemExit as error:
        ask_kithe(gh, number, "This is approved, but its issue or its files could not be read.", error)
        return True
    if not reason:
        return False
    gh.run("POST", f"issues/{number}/labels", {"labels": [SHOW]})
    gh.run("POST", f"issues/{number}/comments", {
        "body": f"{reason} It passed its tests and its review, and it waits for Kithe. The pictures "
                f"are in the comment \"What this looks like\". Add the label `{SEEN}` to let it "
                "merge, or write here what should be different."})
    return True


def parts_before(gh, pull: dict) -> list[dict]:
    named = {int(n) for n in AFTER.findall(pull["body"] or "")}
    found = [gh.run("GET", f"pulls/{n}") for n in sorted(named)]
    base = pull["base"]["ref"]
    if base != "main":
        owner = gh.repo.split("/")[0]
        found += gh.list(f"pulls?state=all&head={owner}:{base}")[:1]
    return found


def may_leave_draft(gh, pull: dict) -> bool:
    try:
        before = parts_before(gh, pull)
    except SystemExit as error:
        ask_kithe(gh, pull["number"], "This draft names something that isn't a pull request.", error)
        return False
    return bool(before) and all(p["merged_at"] and p["base"]["ref"] == "main" for p in before)


def release(gh, pull: dict) -> None:
    number, branch = pull["number"], pull["head"]["ref"]
    try:
        gh.run("POST", "merges", {"base": branch, "head": "main",
                                  "commit_message": f"Bring in main\n\n{CREDIT}"})
        start_tests(gh, branch)
        gh.ready(number)
        if pull["base"]["ref"] != "main":
            gh.run("PATCH", f"pulls/{number}", {"base": "main"})
    except SystemExit as error:
        ask_kithe(gh, number, "The part before this one is merged, but this draft could not be "
                              "brought up to date with `main`.", error)
        return
    print(f"#{number} is out of draft")


def main_is_green(gh) -> bool:
    state = tests(gh, gh.run("GET", "commits/main")["sha"])
    if state == "none":
        start_tests(gh, "main")
    if state not in ("success", "none", "running"):
        print("::error::the tests on main fail, so nothing merges until Kithe merges a fix")
    return state == "success"


def look(gh, number: int, field: str) -> bool | None:
    for _ in range(LOOKS):
        answer = gh.run("GET", f"pulls/{number}")[field]
        if answer is not None and (answer or field == "mergeable"):
            return answer
        time.sleep(3 * gh.pause)
    return None


def merge(gh, pull: dict) -> None:
    number = pull["number"]
    request = {"sha": pull["head"]["sha"], "merge_method": "merge", "commit_message": CREDIT}
    if not pull.get("stack"):
        gh.run("PUT", f"pulls/{number}/merge", request)
        return
    gh.run("PUT", f"pulls/{number}/merge-async", request)
    if not look(gh, number, "merged"):
        raise SystemExit("GitHub accepted the merge of this stack but did not finish it in time.")


def close_issue(gh, pull: dict) -> None:
    finished = CLOSES.match(pull["body"] or "")
    if not finished:
        return
    try:
        gh.run("PATCH", f"issues/{finished[1]}", {"state": "closed", "state_reason": "completed"})
    except SystemExit as error:
        print(f"::warning::#{pull['number']} is merged, but issue {finished[1]} is still open: {error}")


def merge_one(gh, green: list[dict]) -> int | None:
    for pull in green:
        number, sha = pull["number"], pull["head"]["sha"]
        verdict = review(gh, sha)
        if verdict != "success" or not in_scope(gh, sha):
            print(f"#{number} waits: its review says {verdict}"
                  f"{'' if in_scope(gh, sha) else ', and its scope check has not passed'}")
            continue
        if waits_for_kithe(gh, pull):
            print(f"#{number} waits: Kithe looks at its design first")
            continue
        fits = look(gh, number, "mergeable")
        if fits is False and pull["user"]["type"] != "Bot":
            ask_kithe(gh, number, "This is approved, but it conflicts with `main`.")
        if not fits:
            print(f"#{number} waits: it conflicts, or GitHub has not said whether it fits")
            continue
        try:
            merge(gh, pull)
        except SystemExit as error:
            ask_kithe(gh, number, "This is approved, but GitHub refused the automatic merge.",
                      error)
            continue
        print(f"#{number} is merged")
        start_tests(gh, "main")
        close_issue(gh, pull)
        return number
    return None


def step(gh, env) -> int:
    if env.get("AUTO_MERGE") == "false":
        print("automatic merging is off: AUTO_MERGE is false")
        return 0
    pulls = sorted((p for p in gh.list("pulls?state=open") if ours(gh, p)),
                   key=lambda p: p["number"])
    drafts = [p for p in pulls if p["draft"]]
    green = [p for p in pulls if not p["draft"] and p["base"]["ref"] == "main"
             and tests(gh, p["head"]["sha"]) == "success"]
    if green and main_is_green(gh):
        merge_one(gh, green)
    for pull in green:
        if review(gh, pull["head"]["sha"]) == "none":
            print(f"#{pull['number']} passed its tests, so its review starts")
            gh.run("POST", "actions/workflows/review.yml/dispatches",
                   {"ref": "main", "inputs": {"pr": str(pull["number"])}})
    for pull in drafts:
        if may_leave_draft(gh, pull):
            release(gh, pull)
    return 0


if __name__ == "__main__":
    raise SystemExit(step(Merger(os.environ["GITHUB_REPOSITORY"]), os.environ))
