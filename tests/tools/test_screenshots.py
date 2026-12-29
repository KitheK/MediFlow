import json
import re
from pathlib import Path

import pytest

from tools import screenshots

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = (ROOT / ".github/workflows/screenshots.yml").read_text(encoding="utf-8")
CI = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
SHA = "a" * 40
PNG = screenshots.PNG + b"rest"


@pytest.fixture
def web(tmp_path):
    for name, text in {"staff/beds": "real", "staff/patients": "real", "staff/matches": "<NotBuilt />",
                       "patient/home": "real", "patient/frame": "real"}.items():
        folder = tmp_path / screenshots.SRC / name
        folder.mkdir(parents=True)
        (folder / "index.tsx").write_text(text, encoding="utf-8")
    return tmp_path


def folders(root, *changed):
    return [page["folder"] for page in screenshots.pages(root, list(changed))]


def test_a_changed_page_is_pictured_and_nothing_else(web):
    assert folders(web, "apps/web/src/staff/beds/Beds.tsx", "docs/guide/web-app.md") == ["staff/beds"]


@pytest.mark.parametrize("name", [
    "apps/web/src/staff/beds/beds.test.tsx", "crates/access/src/lib.rs", "docs/guide/web-app.md"])
def test_a_change_that_nobody_can_see_makes_no_pictures(web, name):
    assert folders(web, name) == []


def test_a_shared_part_shows_every_built_page_that_uses_it(web):
    assert folders(web, "packages/ui/src/forms/Button.tsx") == ["patient/home", "staff/beds", "staff/patients"]
    for path in ("packages/api-client/src/index.ts", "tools/take_screenshots.mjs", "tools/screenshots.py"):
        assert folders(web, path) == ["patient/home", "staff/beds", "staff/patients"]
    assert folders(web, "apps/web/src/patient/frame/index.tsx") == ["patient/home"]


def test_a_changed_page_that_is_not_built_yet_is_still_shown(web):
    assert folders(web, "apps/web/src/staff/matches/index.tsx") == ["staff/matches"]


def test_a_removed_page_is_skipped(web):
    assert folders(web, "apps/web/src/staff/old/index.tsx") == []


def test_a_page_can_list_more_addresses(web):
    extra = web / screenshots.SRC / "staff/patients/screenshots.json"
    extra.write_text(json.dumps({"list": "", "one": "/p1?tab=stays"}), encoding="utf-8")
    assert screenshots.pages(web, ["apps/web/src/staff/patients/screenshots.json"]) == [
        {"folder": "staff/patients", "name": "staff-patients-list", "address": "/staff/patients"},
        {"folder": "staff/patients", "name": "staff-patients-one", "address": "/staff/patients/p1?tab=stays"}]


@pytest.mark.parametrize("extra", [{"Bad name": ""}, {"away": "//evil.test"}, {"away": "http://evil.test"}, []])
def test_an_address_outside_the_page_is_refused(web, extra):
    (web / screenshots.SRC / "staff/beds/screenshots.json").write_text(json.dumps(extra), encoding="utf-8")
    with pytest.raises(SystemExit):
        folders(web, "apps/web/src/staff/beds/Beds.tsx")


class FakeGitHub:
    def __init__(self, pulls, comments=()):
        self.pulls, self.comments, self.sent = pulls, list(comments), []

    def get(self, path):
        if path == f"commits/{SHA}/pulls":
            return self.pulls
        return self.comments if "/comments" in path else None

    def send(self, method, path, body):
        self.sent.append((method, path, body))
        return {"sha": f"{len(self.sent):040d}"}


def pull(**fields):
    return {"number": 7, "head": {"sha": SHA, "repo": {"full_name": "KitheK/MediFlow"}}} | fields


@pytest.fixture
def shots(tmp_path):
    for size in ("phone", "computer"):
        (tmp_path / f"staff-beds.{size}.png").write_bytes(PNG)
    return tmp_path


def publish(gh, folder):
    return screenshots.publish(gh, "KitheK/MediFlow", SHA, folder)


def test_the_pictures_go_beside_the_code_and_into_one_comment(shots):
    gh = FakeGitHub([pull()])
    assert publish(gh, shots) == 0
    paths = [path for _, path, _ in gh.sent]
    assert paths == ["git/blobs", "git/blobs", "git/trees", "git/commits", "git/refs", "issues/7/comments"]
    assert gh.sent[4][2]["ref"] == f"refs/screenshots/7/{SHA}"
    body = gh.sent[-1][2]["body"]
    assert screenshots.MARK in body and body.count("<img ") == 2 and "staff beds" in body
    assert f"raw.githubusercontent.com/KitheK/MediFlow/{4:040d}/staff-beds.phone.png" in body


def test_a_newer_commit_replaces_the_comment(shots):
    mine = {"id": 3, "body": screenshots.MARK, "user": {"login": "github-actions[bot]"}}
    copied = {"id": 2, "body": screenshots.MARK, "user": {"login": "someone"}}
    gh = FakeGitHub([pull()], [copied, mine])
    publish(gh, shots)
    assert gh.sent[-1][:2] == ("PATCH", "issues/comments/3")


@pytest.mark.parametrize("found", [
    [], [pull(head={"sha": "b" * 40, "repo": {"full_name": "KitheK/MediFlow"}})],
    [pull(head={"sha": SHA, "repo": {"full_name": "stranger/MediFlow"}})], [pull(head={"sha": SHA, "repo": None})]])
def test_pictures_of_an_older_commit_or_a_stranger_are_not_shown(shots, found):
    gh = FakeGitHub(found)
    assert publish(gh, shots) == 0
    assert gh.sent == []


def test_only_real_pictures_with_plain_names_are_shown(shots):
    (shots / "staff-beds).phone.png").write_bytes(PNG)
    (shots / "note.txt").write_text("hello", encoding="utf-8")
    (shots / "staff-fake.phone.png").write_bytes(b"<svg>")
    gh = FakeGitHub([pull()])
    publish(gh, shots)
    assert [path for _, path, _ in gh.sent].count("git/blobs") == 2


def test_nothing_is_said_without_pictures(tmp_path):
    gh = FakeGitHub([pull()])
    assert publish(gh, tmp_path) == 0
    assert gh.sent == []


def test_the_poster_runs_none_of_the_pull_request_s_code():
    assert "workflow_run:" in WORKFLOW and "\n  pull_request" not in WORKFLOW
    assert "ref:" not in WORKFLOW and "secrets." not in WORKFLOW and "pnpm" not in WORKFLOW
    assert "\npermissions: {}\n" in WORKFLOW
    assert all(re.search(r"@[0-9a-f]{40}$", u) for u in re.findall(r"\buses: (\S+)", WORKFLOW))
    assert not re.search(r"run: .*\$\{\{", WORKFLOW)


def test_ci_needs_the_pictures_before_a_merge():
    ci = CI.split("\n  ci:\n")[1]
    assert "needs: [size, plan, lane, screenshots]" in ci and 'test "$SHOTS" = success' in ci
