from __future__ import annotations

import os
import subprocess
from itertools import count as numbers
from pathlib import Path

from tools.check_commits import CO_AUTHOR
from tools.check_files_allowed import changed_files, git, map_at, problems
from tools.check_size import count, fits
from tools.issue_map import DEFAULT_MAP, by_id, glob_to_regex, load, passed
from tools.loop import closed_tips
from tools.sync_github import GitHub

BOT = "mediflow-builder[bot]"
PROTECTED = [glob_to_regex(p) for p in (
    ".github/**", "tools/**", "tests/tools/**", "lanes/*/checks.json", "AGENTS.md", "CLAUDE.md",
    "router.json")]
MARKERS = ("+<<<<<<< ", "+>>>>>>> ")
SUBJECTS = {"build": "{id}: {title}", "fix": "{id}: Fix what the checks found",
            "merge": "{id}: Bring in the newest main"}
LONGEST = 60000


def words(path: Path) -> str:
    text = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
    return text.strip()[:LONGEST].replace("@", "@\u200b")


def commit(repo: Path, tree: str, parents: list[str], message: str) -> str:
    email = f"{BOT}@users.noreply.github.com"
    env = {**os.environ, "GIT_AUTHOR_NAME": BOT, "GIT_AUTHOR_EMAIL": email,
           "GIT_COMMITTER_NAME": BOT, "GIT_COMMITTER_EMAIL": email}
    links = [word for parent in parents for word in ("-p", parent)]
    return subprocess.run(["git", "-C", str(repo), "commit-tree", tree, *links, "-F", "-"],
                          input=message, env=env, capture_output=True, check=True, text=True,
                          encoding="utf-8").stdout.strip()


def refusals(repo: Path, issue: dict, task: str, parent: str, main: str, new: str) -> list[str]:
    if task != "merge" and not changed_files(repo, parent, new):
        return ["the agent changed nothing"]
    branch = f"issue/{issue['id']}"
    out = problems(repo, main, new, branch, BOT)
    start = git(repo, "merge-base", main, new).strip()
    out += [f"the loop may never change {name}" for name in changed_files(repo, start, new)
            if any(p.fullmatch(name) for p in PROTECTED)]
    added = git(repo, "diff", "--no-ext-diff", "--no-textconv", "-U0", start, new)
    if any(line.startswith(MARKERS) for line in added.splitlines()):
        out.append("a conflict was left in a file")
    if not fits(*count(repo, main, new)):
        out.append("the change is too large to review; build it in parts")
    return out


def branch_for(gh, repo: Path, iid: str, number: int, task: str) -> str:
    if task != "build":
        return gh.run("GET", f"pulls/{number}")["head"]["ref"]
    rows = [line.split("\t") for line in git(repo, "ls-remote", "--heads", "origin").splitlines()]
    tips = {ref.removeprefix("refs/heads/"): sha for sha, ref in rows}
    done = closed_tips(gh)
    names = (f"issue/{iid}" + (f"-part{n}" if n > 1 else "") for n in numbers(1))
    return next(name for name in names if tips.get(name) not in done)


def publish(gh, repo: Path, folder: Path, issue: dict, number: int, task: str,
            parent: str) -> int:
    question = words(folder / "question.md")
    if question:
        gh.run("POST", f"issues/{number}/comments", {
            "body": f"The builder stopped with a question for Kithe:\n\n{question}"})
        gh.run("POST", f"issues/{number}/labels", {"labels": ["needs-you"]})
        return 0

    bundle = str((folder / "work.bundle").resolve())
    git(repo, "fetch", "--quiet", "--no-tags", bundle, "+packed:refs/loop/work")
    main = "origin/main"
    base = git(repo, "merge-base", main, "refs/loop/work").strip()
    took_main = task != "build" and base != git(repo, "merge-base", main, parent).strip()
    kept = git(repo, "merge-base", parent, "refs/loop/work").strip() == parent
    if took_main and not kept:
        merges = git(repo, "rev-list", "--min-parents=2", f"{main}..{parent}")
        lost = git(repo, "cherry", "refs/loop/work", parent)
        kept = not merges and not any(line.startswith("+") for line in lost.splitlines())
    if not kept:
        print("::error::not published: the work was not built on the commit it was given")
        return 1
    if task == "merge" and not took_main:
        print("::error::not published: main was not brought in")
        return 1
    parents = [parent, base] if took_main else [parent]
    message = (f"{SUBJECTS[task].format(**issue)}\n\n"
               f"Co-Authored-By: Claude <noreply@anthropic.com>\nCo-authored-by: {CO_AUTHOR}\n")
    tree = git(repo, "rev-parse", "refs/loop/work^{tree}").strip()
    new = commit(repo, tree, parents, message)
    found = refusals(repo, issue, task, parent, main, new)
    if found:
        print("::error::not published:", *found, sep="\n  ")
        return 1

    branch = branch_for(gh, repo, issue["id"], number, task)
    ref = f"refs/heads/{branch}"
    expected = "" if task == "build" else parent
    pushed = subprocess.run(["git", "-C", str(repo), "push", "--quiet",
                             f"--force-with-lease={ref}:{expected}", "origin", f"{new}:{ref}"],
                            capture_output=True, text=True)
    if pushed.returncode:
        print(f"::error::could not push {branch}: {pushed.stderr}")
        return 1
    summary = words(folder / "summary.md") or "The agent left no summary."
    finished = passed(by_id(map_at(repo, new))[issue["id"]])
    if task == "build":
        try:
            gh.run("POST", "pulls", {
                "title": f"{issue['id']}: {issue['title']}", "head": branch, "base": "main",
                "draft": False,
                "body": f"{'Closes' if finished else 'Part of'} #{number}\n\n{summary}\n\n---\n"
                        "🤖 Generated with [Claude Code](https://claude.com/claude-code)"})
        except SystemExit:
            print(f"::error::{branch} is pushed, but GitHub refused its pull request")
            gh.run("POST", f"issues/{number}/comments", {
                "body": f"The work is on the branch `{branch}`, but GitHub refused its pull "
                        "request. Open one from that branch."})
            gh.run("POST", f"issues/{number}/labels", {"labels": ["needs-you"]})
            raise
    else:
        gh.run("POST", f"issues/{number}/comments", {"body": summary})
        body = gh.run("GET", f"pulls/{number}")["body"] or ""
        if finished and body.startswith("Part of #"):
            gh.run("PATCH", f"pulls/{number}", {"body": body.replace("Part of", "Closes", 1)})
    return 0


def main() -> int:
    env = os.environ
    issue = by_id(load(DEFAULT_MAP))[env["ISSUE"]]
    return publish(GitHub(env["GITHUB_REPOSITORY"]), Path("."), Path(env["FOLDER"]), issue,
                   int(env["NUMBER"]), env["TASK"], env["PARENT"])


if __name__ == "__main__":
    raise SystemExit(main())
