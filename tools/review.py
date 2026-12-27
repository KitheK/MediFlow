from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
from pathlib import Path

from tools.check_files_allowed import ID_IN_BRANCH
from tools.issue_map import DEFAULT_MAP, by_id, load

STATUS = "cursor-review"
VERDICT = re.compile(r"^Verdict: (APPROVE|CHANGES)$")
FINDINGS = re.compile(r"\n## Blocking\n(.*?)\n## Non-blocking\n(.*)", re.S)
HEADING = re.compile(r"^## (Blocking|Non-blocking)$", re.M)
FINDING = re.compile(r"^\d+\. ", re.M)
NOTHING = re.compile(r"None\.?")
LONGEST = 60000


def set_status(gh, sha: str, state: str, description: str, run_url: str) -> None:
    done = gh.post(f"statuses/{sha}", {"state": state, "context": STATUS,
                                       "description": description, "target_url": run_url})
    if not done:
        raise SystemExit(f"could not set the {STATUS} status")


def start(gh, repo: str, number: int, asked: bool, run_url: str) -> dict[str, str]:
    pr = gh.get(f"pulls/{number}")
    head = pr["head"]
    out = {"go": "false", "sha": head["sha"], "branch": head["ref"]}
    if pr["state"] != "open" or (pr["draft"] and not asked):
        print("closed or a draft, so there is nothing to review")
        return out
    ours = (head["repo"] or {}).get("full_name") == repo
    if not ours and not asked:
        set_status(gh, head["sha"], "pending",
                   "From outside this repository. Kithe can start the review by hand.", run_url)
        return out
    set_status(gh, head["sha"], "pending", "Cursor is reviewing", run_url)
    return out | {"go": "true"}


def issue_text(data: dict, branch: str) -> str:
    found = ID_IN_BRANCH.search(branch)
    if not found:
        return "The branch names no issue. Judge the change by its own description and AGENTS.md."
    issue = by_id(data).get(found.group())
    if issue is None:
        return f"{found.group()} is not in the issue map on main. Say so in the review."
    return json.dumps(issue, indent=2, ensure_ascii=False)


def count_findings(text: str) -> tuple[int, int] | None:
    found = FINDINGS.search(text)
    if found is None or len(HEADING.findall(text)) != 2:
        return None
    blocking, other = (len(FINDING.findall(section)) for section in found.groups())
    if not blocking and not NOTHING.fullmatch(found.group(1).strip()):
        return None
    return blocking, other


def number_of(count: int, words: str) -> str:
    return f"{count} {words}" + ("" if count == 1 else "s")


def read_verdict(text: str | None) -> tuple[str, int, int] | None:
    lines = [line.rstrip() for line in (text or "").strip().splitlines()]
    marks = [line for line in lines if line.strip().startswith("Verdict:")]
    first = VERDICT.match(lines[0]) if lines else None
    findings = count_findings("\n".join(lines))
    if first is None or len(marks) != 1 or findings is None:
        return None
    if (first.group(1) == "CHANGES") != (findings[0] > 0):
        return None
    return first.group(1), *findings


def decide(gh, number: int, sha: str, text: str | None, result: str, run_url: str) -> int:
    answer = read_verdict(text) if result == "success" else None
    if answer is None:
        set_status(gh, sha, "error", "The review did not finish properly. Run it again from the log.",
                   run_url)
        print(f"::error::no usable review (the review job ended in {result})")
        return 1
    if gh.get(f"pulls/{number}")["head"]["sha"] != sha:
        set_status(gh, sha, "error", "Newer commits arrived, so this review was dropped", run_url)
        print("newer commits arrived; their own review decides")
        return 0

    verdict, blocking, other = answer
    words = text.strip()[:LONGEST].replace("@", "@\u200b")
    body = f"{words}\n\n---\n_Reviewed by Cursor at {sha[:7]}. [Run log]({run_url})_"

    def post(event: str) -> bool:
        return gh.post(f"pulls/{number}/reviews",
                       {"event": event, "commit_id": sha, "body": body})

    if not post("APPROVE" if verdict == "APPROVE" else "REQUEST_CHANGES"):
        post("COMMENT")
        set_status(gh, sha, "error", "GitHub refused the review. Let Actions approve pull "
                                     "requests: docs/github-setup.md", run_url)
        return 1
    if verdict == "APPROVE":
        more = f", with {number_of(other, 'non-blocking finding')}" if other else ""
        set_status(gh, sha, "success", f"Cursor approved{more}", run_url)
    else:
        set_status(gh, sha, "failure", f"Cursor found {number_of(blocking, 'blocking problem')}", run_url)
    return 0


class GitHub:
    def __init__(self, repo: str):
        self.repo = repo

    def _run(self, *args: str, text: str | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(["gh", "api", *args], input=text, capture_output=True, text=True,
                              encoding="utf-8")

    def get(self, path: str) -> dict:
        done = self._run(f"repos/{self.repo}/{path}")
        if done.returncode:
            raise SystemExit(f"could not read {path}: {done.stderr}")
        return json.loads(done.stdout)

    def post(self, path: str, payload: dict) -> bool:
        done = self._run("-X", "POST", f"repos/{self.repo}/{path}", "--input", "-",
                         text=json.dumps(payload))
        if done.returncode:
            print(f"GitHub refused {path}: {done.stderr or done.stdout}")
        return done.returncode == 0

    def delete(self, path: str) -> bool:
        done = self._run("-X", "DELETE", f"repos/{self.repo}/{path}")
        if done.returncode:
            print(f"GitHub refused {path}: {done.stderr or done.stdout}")
        return done.returncode == 0


def main() -> int:
    p = argparse.ArgumentParser(description="Run one step of the Cursor review.")
    p.add_argument("step", choices=["start", "context", "decide"])
    step = p.parse_args().step
    env = os.environ
    if step == "context":
        print(issue_text(load(DEFAULT_MAP), env["BRANCH"]))
        return 0
    repo, number, run_url = env["GITHUB_REPOSITORY"], int(env["PR"]), env["RUN_URL"]
    gh = GitHub(repo)
    if step == "start":
        out = start(gh, repo, number, env["GITHUB_EVENT_NAME"] == "workflow_dispatch", run_url)
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
            file.writelines(f"{key}={value}\n" for key, value in out.items())
        return 0
    path = Path(env["REVIEW_FILE"])
    text = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else None
    return decide(gh, number, env["SHA"], text, env["RESULT"], run_url)


if __name__ == "__main__":
    raise SystemExit(main())
