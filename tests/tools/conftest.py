import json
import os
import subprocess

import pytest

CO_AUTHOR = "Co-authored-by: Kithe Kisia <63513739+KitheK@users.noreply.github.com>"


def make_issue(iid, deps=(), files=None, **fields):
    issue = {
        "id": iid, "title": f"Title of {iid}", "epic": "E0", "lane": "polish",
        "depends_on": list(deps), "owner": "claude-code", "labels": ["lane:polish", "size:S"],
        "files_allowed": files if files is not None else [f"app/{iid}/**"],
        "what": f"What {iid} does.", "acceptance": ["$ python -c 'pass'", "It works"],
        "replaces": None, "status": "todo", "passes": False, "notes": "",
        "router": ["app"], "priority": 1,
    }
    return issue | fields


def make_map(*issues):
    return {"version": 1, "repo": "KitheK/MediFlow", "issues": list(issues)}


def make_router(**parts):
    parts = parts or {"app": ["app/**"]}
    return {
        "version": 1, "wip_per_lane": 2,
        "lanes": {"polish": {"name": "Polish", "epic": "E0"},
                  "platform": {"name": "Platform", "epic": "E1"}},
        "parts": {name: {"lane": "polish", "paths": paths} for name, paths in parts.items()},
    }


class Repo:
    """A throwaway git repository, kept away from the person's own git settings."""

    def __init__(self, path):
        self.path = path
        self.env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.test")
        self.git("config", "core.autocrlf", "false")

    def git(self, *args, check=True):
        return subprocess.run(["git", *args], cwd=self.path, env=self.env, check=check,
                              capture_output=True, text=True, encoding="utf-8").stdout.strip()

    def write(self, name, text):
        target = self.path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8", newline="\n")

    def write_map(self, data):
        self.write("issue_map.json", json.dumps(data, indent=2) + "\n")

    def commit(self, message="A change", trailer=True):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m",
                 f"{message}\n\n{CO_AUTHOR}" if trailer else message)


@pytest.fixture
def repo(tmp_path):
    path = tmp_path / "repo"
    path.mkdir()
    return Repo(path)
