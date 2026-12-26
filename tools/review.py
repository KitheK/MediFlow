#!/usr/bin/env python3
"""Turn Cursor's review of a pull request into an approval or a denial.

.github/workflows/review.yml runs these three steps, always from main's copy of this file:
  start    decide whether to review, and set the `cursor-review` status to pending
  context  print the issue that the pull request is for, from main's issue map
  decide   post the review, then set the status

The reviewer's first line must be "Verdict: APPROVE" or "Verdict: CHANGES". Anything else counts as
a review that did not run, and never as a pass.
"""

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
LONGEST = 60000  # GitHub refuses a review of more than 65,536 characters


def set_status(gh, sha: str, state: str, description: str, run_url: str) -> None:
    done = gh.post(f"statuses/{sha}", {"state": state, "context": STATUS,
                                       "description": description, "target_url": run_url})
    if not done:
        raise SystemExit(f"could not set the {STATUS} status")


def start(gh, repo: str, number: int, asked: bool, run_url: str) -> dict[str, str]:
    """Say whether to review now. `asked` is true when someone started the workflow by hand."""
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


def read_verdict(text: str | None) -> str | None:
    lines = (text or "").strip().splitlines()
    marks = [line for line in lines if line.strip().startswith("Verdict:")]
    first = VERDICT.match(lines[0].strip()) if lines else None
    if first is None or len(marks) != 1 or not "".join(lines[1:]).strip():
        return None
    return first.group(1)


def decide(gh, number: int, sha: str, text: str | None, result: str, run_url: str) -> int:
    verdict = read_verdict(text) if result == "success" else None
    if verdict is None:
        set_status(gh, sha, "error", "The review did not finish. Run it again from the log.",
                   run_url)
        print(f"::error::no usable review (the review job ended in {result})")
        return 1
    if gh.get(f"pulls/{number}")["head"]["sha"] != sha:
        set_status(gh, sha, "error", "Newer commits arrived, so this review was dropped", run_url)
        print("newer commits arrived; their own review decides")
        return 0

    # The reviewer's words may repeat text from the pull request, so they must not notify anyone.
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
        set_status(gh, sha, "success", "Cursor approved", run_url)
    else:
        set_status(gh, sha, "failure", "Cursor asked for changes", run_url)
    return 0


class GitHub:
    """The GitHub API, through the `gh` program."""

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


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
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
