from __future__ import annotations

import argparse
import base64
import json
import os
import re
from pathlib import Path

from tools.issue_map import ROOT, glob_to_regex
from tools.lanes import changed_since
from tools.review import GitHub

SRC = "apps/web/src"
MARK = "<!-- screenshots -->"
BOT = "github-actions[bot]"
PNG = b"\x89PNG\r\n\x1a\n"
SIZES = {"phone": 220, "computer": 560}
SHOT = re.compile(r"([a-z0-9]+(?:-[a-z0-9]+)*)\.(phone|computer)\.png")
NAME = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
ADDRESS = re.compile(r"(/[\w-]+)*(\?[\w=&-]+)?(#[\w-]+)?")
PAGE = re.compile(rf"{SRC}/((staff|patient)/[a-z-]+)/.+")
SHARED = [glob_to_regex(pattern) for pattern in (
    f"{SRC}/app/**", f"{SRC}/old/**", "apps/web/index.html", "apps/web/tailwind.config.js",
    "packages/ui/src/**", "packages/tokens/**",
    "packages/api-client/**", "tools/*screenshots.*")]
MOST = 100
LARGEST = 5_000_000


def built(root: Path) -> list[str]:
    found = sorted((root / SRC).glob("*/*/index.tsx"))
    return [f"{path.parts[-3]}/{path.parts[-2]}" for path in found
            if path.parts[-3] in ("staff", "patient") and path.parts[-2] != "frame"
            and "NotBuilt" not in path.read_text(encoding="utf-8")]


def addresses(root: Path, folder: str) -> list[dict]:
    path, name = root / SRC / folder / "screenshots.json", folder.replace("/", "-")
    if not path.is_file():
        return [{"folder": folder, "name": name, "address": f"/{folder}"}]
    extra = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(extra, dict) or not extra:
        raise SystemExit(f"{folder}/screenshots.json needs a name and an address for each picture")
    for key, address in extra.items():
        if not NAME.fullmatch(key) or not ADDRESS.fullmatch(address):
            raise SystemExit(f"{folder}/screenshots.json: {key!r} is not a plain name with an address in the page")
    return [{"folder": folder, "name": f"{name}-{key}", "address": f"/{folder}{address}"}
            for key, address in extra.items()]


def pages(root: Path, changed: list[str]) -> list[dict]:
    every, wanted = built(root), set()
    for name in changed:
        if ".test." in name:
            continue
        if any(pattern.fullmatch(name) for pattern in SHARED):
            wanted |= set(every)
        elif found := PAGE.fullmatch(name):
            folder, side = found.groups()
            if folder == "patient/frame":
                wanted |= {page for page in every if page.startswith("patient/")}
            elif (root / SRC / folder / "index.tsx").is_file():
                wanted.add(folder)
    return [shot for folder in sorted(wanted) for shot in addresses(root, folder)]


class Poster(GitHub):
    def send(self, method: str, path: str, payload: dict) -> dict | None:
        done = self._run("-X", method, f"repos/{self.repo}/{path}", "--input", "-",
                         text=json.dumps(payload))
        if done.returncode:
            print(f"GitHub refused {path}: {done.stderr or done.stdout}")
            return None
        return json.loads(done.stdout)


def pictures(folder: Path) -> dict[str, bytes]:
    found = {}
    for path in sorted(folder.iterdir()):
        if SHOT.fullmatch(path.name) and path.is_file() and not path.is_symlink():
            if path.stat().st_size <= LARGEST and (data := path.read_bytes()).startswith(PNG):
                found[path.name] = data
    return dict(list(found.items())[:MOST])


def comment(repo: str, commit: str, sha: str, names: list[str]) -> str:
    base = f"https://raw.githubusercontent.com/{repo}/{commit}"
    rows = []
    for page in sorted({SHOT.fullmatch(name).group(1) for name in names}):
        cells = [f'<a href="{base}/{page}.{size}.png"><img src="{base}/{page}.{size}.png" width="{width}"></a>'
                 if f"{page}.{size}.png" in names else "" for size, width in SIZES.items()]
        rows.append(f"### {page.replace('-', ' ')}\n\n| Phone | Computer |\n| --- | --- |\n| {' | '.join(cells)} |")
    return "\n\n".join([
        MARK, "## What this looks like", *rows,
        f"CI took these at {sha[:7]}, with the made-up answers from the contracts. Click one to enlarge it."])


def publish(gh, repo: str, sha: str, folder: Path) -> int:
    shots = pictures(folder)
    numbers = [pr["number"] for pr in gh.get(f"commits/{sha}/pulls")
               if pr["head"]["sha"] == sha and (pr["head"]["repo"] or {}).get("full_name") == repo]
    if not shots or not numbers:
        print("no pictures to show, or no pull request has this as its newest commit")
        return 0
    number, tree = numbers[0], []
    for name, data in shots.items():
        blob = gh.send("POST", "git/blobs", {"content": base64.b64encode(data).decode(), "encoding": "base64"})
        if blob is None:
            return 1
        tree.append({"path": name, "mode": "100644", "type": "blob", "sha": blob["sha"]})
    made = gh.send("POST", "git/trees", {"tree": tree})
    commit = made and gh.send("POST", "git/commits", {
        "message": f"Screenshots for pull request {number}", "tree": made["sha"], "parents": []})
    if not commit:
        return 1
    ref = f"screenshots/{number}/{sha}"
    if not (gh.send("POST", "git/refs", {"ref": f"refs/{ref}", "sha": commit["sha"]})
            or gh.send("PATCH", f"git/refs/{ref}", {"sha": commit["sha"], "force": True})):
        return 1
    body = {"body": comment(repo, commit["sha"], sha, list(shots))}
    mine = [row["id"] for row in gh.get(f"issues/{number}/comments?per_page=100")
            if row["user"]["login"] == BOT and row["body"].startswith(MARK)]
    done = (gh.send("PATCH", f"issues/comments/{mine[0]}", body) if mine
            else gh.send("POST", f"issues/{number}/comments", body))
    return 0 if done else 1


def main() -> int:
    p = argparse.ArgumentParser(description="Picture the web pages a pull request changes.")
    sub = p.add_subparsers(dest="cmd", required=True)
    plan = sub.add_parser("plan", help="list the pages to picture")
    plan.add_argument("--base", default="origin/main")
    show = sub.add_parser("publish", help="put the pictures on the pull request")
    show.add_argument("folder", type=Path)
    args = p.parse_args()
    if args.cmd == "publish":
        repo = os.environ["GITHUB_REPOSITORY"]
        return publish(Poster(repo), repo, os.environ["SHA"], args.folder)
    text = json.dumps(pages(ROOT, changed_since(ROOT, args.base)))
    print(text)
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a", encoding="utf-8") as file:
            file.write(f"pages={text}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
