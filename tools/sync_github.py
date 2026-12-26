from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field

from tools.issue_map import DEFAULT_MAP, DEFAULT_ROUTER, ROOT, by_id, load, passed, validate

LABELS = ROOT / ".github/labels.json"
MARK = "<!-- mediflow-issue-id: {} -->"
MARK_RE = re.compile(r"<!-- mediflow-issue-id: (E\d+-\d+) -->")
TITLE_RE = re.compile(r"^\[(E\d+-\d+)\] ")
OURS = ("lane:", "size:", "status:", "owner:")
TRUSTED = {"OWNER", "MEMBER", "COLLABORATOR"}


def title_of(issue: dict) -> str:
    return f"[{issue['id']}] {issue['title']}"


def labels_of(issue: dict) -> list[str]:
    owner = ["owner:Kithe"] if issue["owner"] == "human" else []
    return sorted({f"status:{issue['status']}", *owner, *issue["labels"]})


def render_body(issue: dict, index: dict[str, dict], numbers: dict[str, int]) -> str:
    def needed(iid: str) -> str:
        link = f"#{numbers[iid]} " if iid in numbers else ""
        return f"- {link}`{iid}` {index[iid]['title']}"

    checks = [f"- [ ] `{line[2:]}`" if line.startswith("$ ") else f"- [ ] {line}"
              for line in issue["acceptance"]]
    files = [f"- `{p}`" for p in issue["files_allowed"]] or ["- none; this one is for Kithe"]
    return "\n".join([
        "## What", "", issue["what"], "",
        "## Needs first", "", *([needed(d) for d in issue["depends_on"]] or ["- nothing"]), "",
        "## Files", "", *files, "",
        "## Done when", "", *checks, "",
        "---",
        "Written from `issue_map.json`, which decides. Edits made here are overwritten.", "",
        MARK.format(issue["id"]),
    ])


@dataclass
class Result:
    renamed: list[int] = field(default_factory=list)
    created: list[str] = field(default_factory=list)
    updated: list[int] = field(default_factory=list)


def match(data: dict, on_github: list[dict]) -> dict[str, dict]:
    trusted = {i["number"]: i for i in on_github if "pull_request" not in i
               and (i["author_association"] in TRUSTED or i["user"]["type"] == "Bot")}
    claims: dict[str, set[int]] = {i["id"]: set() for i in data["issues"]}
    problems = []
    for i in data["issues"]:
        if i["replaces"] is not None:
            claims[i["id"]].add(i["replaces"])
            if i["replaces"] not in trusted:
                problems.append(f"{i['id']} replaces #{i['replaces']}, which is not an issue here")
    for number, issue in trusted.items():
        ids = {*TITLE_RE.findall(issue["title"]), *MARK_RE.findall(issue["body"] or "")}
        for iid in ids & claims.keys():
            claims[iid].add(number)
    for iid, numbers in claims.items():
        if len(numbers) > 1:
            listed = ", ".join(f"#{n}" for n in sorted(numbers))
            problems.append(f"{iid} is claimed by {listed}")
    owners: dict[int, str] = {}
    for iid, numbers in claims.items():
        for n in numbers:
            if owners.setdefault(n, iid) != iid:
                problems.append(f"#{n} is claimed by {owners[n]} and {iid}")
    if problems:
        raise SystemExit("stopped before changing anything: " + "; ".join(problems))
    return {iid: trusted[n] for iid, numbers in claims.items() for n in numbers}


def sync(gh, data: dict, dry: bool = False) -> Result:
    result, index = Result(), by_id(data)
    found = match(data, gh.list("issues?state=all"))

    def write(method: str, path: str, payload: dict):
        return None if dry else gh.call(method, path, payload)

    have = {label["name"]: label for label in gh.list("labels")}
    for want in json.loads(LABELS.read_text(encoding="utf-8")):
        now = have.get(want["name"])
        if now is None:
            print(f"add label {want['name']}")
            write("POST", "labels", want)
        elif (now["color"], now["description"] or "") != (want["color"], want["description"]):
            print(f"change label {want['name']}")
            write("PATCH", f"labels/{want['name']}", want)

    numbers = {iid: issue["number"] for iid, issue in found.items()}
    for issue in data["issues"]:
        if issue["id"] in found:
            continue
        print(f"create {title_of(issue)}")
        result.created.append(issue["id"])
        made = write("POST", "issues", {
            "title": title_of(issue), "labels": labels_of(issue),
            "body": render_body(issue, index, numbers)})
        if made:
            found[issue["id"]] = made
            numbers[issue["id"]] = made["number"]

    for issue in data["issues"]:
        now = found.get(issue["id"])
        if now is None:
            continue
        number, names = now["number"], {label["name"] for label in now["labels"]}
        kept = {n for n in names if not n.startswith(OURS)}
        want = {"title": title_of(issue), "body": render_body(issue, index, numbers)}
        change = {k: v for k, v in want.items() if (now[k] or "").replace("\r\n", "\n") != v}
        if kept | set(labels_of(issue)) != names:
            change["labels"] = sorted(kept | set(labels_of(issue)))
        if passed(issue) and now["state"] == "open":
            change |= {"state": "closed", "state_reason": "completed"}
        if not change:
            continue
        if "title" in change:
            print(f"rename #{number}: {now['title']} -> {want['title']}")
            result.renamed.append(number)
        elif issue["id"] not in result.created:
            print(f"update #{number}: {', '.join(change)}")
            result.updated.append(number)
        write("PATCH", f"issues/{number}", change)

    print(f"{len(result.renamed)} to rename, {len(result.created)} to create, "
          f"{len(result.updated)} to update" + (" (dry run: nothing was changed)" if dry else
                                                " (all done)"))
    return result


class GitHub:
    def __init__(self, repo: str, pause: float = 1.0):
        self.repo, self.pause = repo, pause

    def run(self, method: str, path: str, payload: dict | None = None):
        cmd = ["gh", "api", "-X", method, f"repos/{self.repo}/{path}"]
        text = None
        if payload is not None:
            cmd += ["--input", "-"]
            text = json.dumps(payload)
        done = subprocess.run(cmd, input=text, capture_output=True, text=True, encoding="utf-8")
        if done.returncode:
            raise SystemExit(f"{method} {path} failed: {done.stderr or done.stdout}\n"
                             "It is safe to run this again.")
        return json.loads(done.stdout) if done.stdout.strip() else {}

    def call(self, method: str, path: str, payload: dict):
        time.sleep(self.pause)
        return self.run(method, path, payload)

    def list(self, path: str) -> list[dict]:
        out, page = [], 1
        while True:
            join = "&" if "?" in path else "?"
            chunk = self.run("GET", f"{path}{join}per_page=100&page={page}")
            out += chunk
            if len(chunk) < 100:
                return out
            page += 1


def main(argv: list[str] | None = None) -> int:
    data = load(DEFAULT_MAP)
    p = argparse.ArgumentParser(description="Make the GitHub issues match issue_map.json.")
    p.add_argument("--repo", default=data["repo"])
    p.add_argument("--dry-run", action="store_true", help="say what would change, and stop")
    args = p.parse_args(argv)
    sys.stdout.reconfigure(errors="replace", line_buffering=True)
    problems = validate(data, load(DEFAULT_ROUTER))
    if problems:
        print("the issue map is not valid:", *problems, sep="\n  ")
        return 1
    sync(GitHub(args.repo), data, args.dry_run)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
