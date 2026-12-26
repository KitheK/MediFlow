import json
import re
from pathlib import Path

import pytest

from tools import labels

ROOT = Path(__file__).resolve().parents[2]
ROUTER = json.loads((ROOT / "router.json").read_text(encoding="utf-8"))
WORKFLOW = (ROOT / ".github/workflows/label.yml").read_text(encoding="utf-8")


class FakeGitHub:
    def __init__(self, files, current=(), repo="o/r", refuse=False):
        self.files = [f if isinstance(f, dict) else {"filename": f} for f in files]
        self.names, self.assignees = set(current), set()
        self.repo, self.refuse = repo, refuse

    def get(self, path):
        if path == "pulls/7":
            return {"head": {"repo": self.repo and {"full_name": self.repo}},
                    "labels": [{"name": name} for name in sorted(self.names)]}
        page = int(re.fullmatch(r"pulls/7/files\?per_page=100&page=(\d+)", path).group(1))
        return self.files[(page - 1) * 100:page * 100]

    def post(self, path, payload):
        if self.refuse:
            return False
        if path == "issues/7/labels":
            self.names |= set(payload["labels"])
        else:
            assert path == "issues/7/assignees"
            self.assignees |= set(payload["assignees"])
        return True

    def delete(self, path):
        self.names.remove(path.removeprefix("issues/7/labels/").replace("%3A", ":"))
        return True


def apply(gh):
    return labels.apply(gh, "o/r", 7, ROUTER)


@pytest.mark.parametrize("path, lane", [
    ("backend/app/main.py", "polish"), ("frontend/src/App.tsx", "staff-web"),
    ("crates/worklist/src/lib.rs", "visits"), (".github/workflows/ci.yml", "platform"),
    ("make/rust.mk", "platform"), ("make/tools.mk", "polish"),
    ("lanes/visits/AGENTS.md", "visits"), ("lanes/together/checks.json", "platform"),
])
def test_a_file_gives_the_label_of_its_lane(path, lane):
    assert labels.lanes_of(ROUTER, [path]) == {lane}


def test_finishing_an_issue_does_not_add_the_lane_that_keeps_the_map():
    assert labels.lanes_of(ROUTER, ["crates/worklist/a.rs", "issue_map.json"]) == {"visits"}
    assert labels.lanes_of(ROUTER, ["issue_map.json"]) == {"polish"}


def test_kithe_gets_the_author_label_and_is_assigned():
    gh = FakeGitHub(["crates/worklist/a.rs", "frontend/a.ts"])
    assert apply(gh) == 0
    assert gh.names == {"author:Kithe", "lane:visits", "lane:staff-web"}
    assert gh.assignees == {"KitheK"}


@pytest.mark.parametrize("repo", ["stranger/r", None])
def test_a_stranger_s_work_is_not_credited_to_kithe(repo):
    gh = FakeGitHub(["frontend/a.ts"], repo=repo)
    assert apply(gh) == 0
    assert gh.names == {"lane:staff-web"} and gh.assignees == set()


def test_old_lane_labels_go_and_labels_added_by_people_stay():
    gh = FakeGitHub(["frontend/a.ts"], ["lane:visits", "needs-you", "lane:staff-web"])
    apply(gh)
    assert gh.names == {"lane:staff-web", "needs-you", "author:Kithe"}


def test_every_file_of_a_large_change_counts_and_so_does_a_file_s_old_place():
    many = [f"frontend/{n}.ts" for n in range(100)]
    gh = FakeGitHub([*many, {"filename": "backend/a.py", "previous_filename": "crates/flow/a.rs"}])
    apply(gh)
    assert {"lane:staff-web", "lane:polish", "lane:hospital"} <= gh.names


def test_a_refusal_by_github_fails_the_job():
    assert apply(FakeGitHub(["frontend/a.ts"], refuse=True)) == 1


def test_every_label_it_uses_is_described():
    known = {x["name"] for x in json.loads((ROOT / ".github/labels.json").read_text("utf-8"))}
    assert {labels.AUTHOR, *(f"lane:{lane}" for lane in ROUTER["lanes"])} <= known


def test_the_workflow_runs_main_s_copy_and_never_the_pull_request_s_code():
    assert "pull_request_target:" in WORKFLOW and "\n  pull_request:" not in WORKFLOW
    assert "ref:" not in WORKFLOW and "secrets." not in WORKFLOW
    assert re.findall(r"(\S+): write", WORKFLOW) == ["pull-requests"]
    assert all(re.search(r"@[0-9a-f]{40}$", u) for u in re.findall(r"\buses: (\S+)", WORKFLOW))
