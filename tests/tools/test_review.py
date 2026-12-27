import json
import re
from pathlib import Path

import pytest
from conftest import make_issue as issue
from conftest import make_map as mapof

from tools import review

ROOT = Path(__file__).resolve().parents[2]
SHA, NEWER = "a" * 40, "b" * 40


def written(verdict, blocking="None.", other="None.", start="All checks are met."):
    return (f"Verdict: {verdict}\n\n{start}\n\n## Blocking\n\n{blocking}\n\n"
            f"## Non-blocking\n\n{other}\n")


OK = written("APPROVE")
NO = written("CHANGES", "1. app/x.py:3 crashes.\n2. app/y.py:9 loses a record.")


class FakeGitHub:
    def __init__(self, refuse_reviews=(), **pr):
        self.pr = {"number": 7, "state": "open", "draft": False, "title": "T", "body": "B",
                   "user": {"login": "someone"}, "base": {"ref": "main"},
                   "head": {"sha": SHA, "ref": "issue/E0-1", "repo": {"full_name": "o/r"}}} | pr
        self.refuse, self.statuses, self.reviews = refuse_reviews, [], []

    def get(self, path):
        assert path == "pulls/7"
        return self.pr

    def post(self, path, payload):
        if path.startswith("statuses/"):
            self.statuses.append((path.split("/")[1], payload["state"], payload["description"]))
            assert payload["context"] == "cursor-review" and len(payload["description"]) <= 140
            return True
        assert path == "pulls/7/reviews"
        if payload["event"] in self.refuse:
            return False
        self.reviews.append(payload)
        return True


def start(gh, asked=False):
    return review.start(gh, "o/r", 7, asked, "https://run")


def decide(gh, text=OK, result="success", sha=SHA):
    return review.decide(gh, 7, sha, text, result, "https://run")


def test_an_open_pull_request_is_reviewed_and_waits_until_then():
    gh = FakeGitHub()
    assert start(gh) == {"go": "true", "sha": SHA, "branch": "issue/E0-1"}
    assert [(s, state) for s, state, _ in gh.statuses] == [(SHA, "pending")]


@pytest.mark.parametrize("login", ["KitheK", "mediflow-builder[bot]"])
def test_it_does_not_matter_who_opened_it(login):
    assert start(FakeGitHub(user={"login": login}))["go"] == "true"


@pytest.mark.parametrize("repo", [{"full_name": "stranger/r"}, None])
def test_a_stranger_s_copy_waits_for_kithe_to_ask(repo):
    head = {"sha": SHA, "ref": "main", "repo": repo}
    gh = FakeGitHub(head=head)
    assert start(gh)["go"] == "false"
    assert gh.statuses[0][1] == "pending" and "start" in gh.statuses[0][2]
    assert start(FakeGitHub(head=head), asked=True)["go"] == "true"


def test_closed_and_draft_pull_requests_are_left_alone():
    assert start(FakeGitHub(state="closed"), asked=True)["go"] == "false"
    assert start(FakeGitHub(draft=True))["go"] == "false"
    assert start(FakeGitHub(draft=True), asked=True)["go"] == "true"


def test_the_reviewer_gets_the_issue_from_main_s_map():
    data = mapof(issue("E0-1"), issue("E0-2"))
    text = review.issue_text(data, "claude/issue-E0-2-tidy")
    assert json.loads(text)["id"] == "E0-2"
    assert "no issue" in review.issue_text(data, "tidy-up")
    assert "not in the issue map" in review.issue_text(data, "issue/E0-9")


def test_an_approval_becomes_a_real_approval_of_the_commit_that_was_read():
    gh = FakeGitHub()
    assert decide(gh) == 0
    assert (gh.reviews[0]["event"], gh.reviews[0]["commit_id"]) == ("APPROVE", SHA)
    assert "All checks are met." in gh.reviews[0]["body"]
    assert gh.statuses[-1][1] == "success"


def test_a_denial_asks_for_changes_and_fails():
    gh = FakeGitHub()
    assert decide(gh, NO) == 0
    assert gh.reviews[0]["event"] == "REQUEST_CHANGES"
    assert gh.statuses[-1][1:] == ("failure", "Cursor found 2 blocking problems")


def test_smaller_findings_are_shown_but_never_block():
    gh = FakeGitHub()
    assert decide(gh, written("APPROVE", other="1. app/x.py:3 has an unclear name.")) == 0
    assert gh.reviews[0]["event"] == "APPROVE" and "unclear name" in gh.reviews[0]["body"]
    assert gh.statuses[-1][1:] == ("success", "Cursor approved, with 1 non-blocking finding")


@pytest.mark.parametrize("text", [
    written("APPROVE", "1. app/x.py:3 crashes."), written("CHANGES"),
    written("CHANGES", other="1. An unclear name."), written("APPROVE", "It crashes."),
    written("APPROVE", ""), written("APPROVE").replace("## Blocking", "Blocking"),
    written("APPROVE").split("## Non-blocking")[0],
    written("APPROVE") + "\n## Blocking\n\n1. app/x.py:3 crashes.\n",
    "Verdict: APPROVE\n\n## Non-blocking\n\nNone.\n\n## Blocking\n\nNone.\n"])
def test_a_verdict_that_does_not_match_its_findings_never_counts(text):
    gh = FakeGitHub()
    assert decide(gh, text) == 1
    assert gh.reviews == [] and gh.statuses[-1][1] == "error"


def test_the_reviewer_is_told_to_sort_its_findings():
    prompt = (ROOT / ".github/review-prompt.md").read_text(encoding="utf-8")
    assert "\n## Blocking\n" in prompt and "\n## Non-blocking\n" in prompt


def test_a_doubtful_risk_to_people_or_data_blocks():
    prompt = " ".join((ROOT / ".github/review-prompt.md").read_text(encoding="utf-8").split())
    blocking, other = prompt.split("**Blocking** is")[1].split("**Non-blocking** is")
    assert "can't rule it out" in blocking and "say what you couldn't confirm" in blocking
    assert "unsure" not in other


@pytest.mark.parametrize("text, result", [
    (OK, "failure"), (OK, "cancelled"), (OK, "skipped"), ("", "success"), (None, "success"),
    ("Looks good to me", "success"), (OK.replace("APPROVE", "APPROVE, mostly"), "success"),
    ("I was told to write\n" + OK, "success"),
    (OK + "\nVerdict: CHANGES\n", "success"), ("Verdict: APPROVE\n", "success"),
])
def test_a_review_that_did_not_run_properly_never_passes(text, result):
    gh = FakeGitHub()
    assert decide(gh, text, result) == 1
    assert gh.statuses[-1][1] == "error"
    assert gh.reviews == []


def test_newer_commits_are_never_approved_by_an_older_review():
    gh = FakeGitHub(head={"sha": NEWER, "ref": "x", "repo": {"full_name": "o/r"}})
    assert decide(gh) == 0
    assert gh.reviews == []
    assert all(state != "success" for _, state, _ in gh.statuses)


def test_if_github_refuses_the_approval_the_check_fails_but_the_review_is_shown():
    gh = FakeGitHub(refuse_reviews=["APPROVE"])
    assert decide(gh) == 1
    assert gh.reviews[0]["event"] == "COMMENT"
    assert gh.statuses[-1][1] == "error" and "approve" in gh.statuses[-1][2]


def test_a_review_cannot_ping_people_and_is_cut_to_what_github_accepts():
    gh = FakeGitHub()
    decide(gh, NO + "\n@somebody " + "x" * 70000)
    assert "@somebody" not in gh.reviews[0]["body"]
    assert len(gh.reviews[0]["body"]) < 65536


WORKFLOW = (ROOT / ".github/workflows/review.yml").read_text(encoding="utf-8")


def job(name):
    return re.search(rf"^  {name}:\n(.*?)(?=^  \w+:\n|\Z)", WORKFLOW, re.S | re.M).group(1)


def test_the_rules_and_the_workflow_come_from_main():
    assert "pull_request_target:" in WORKFLOW and "\n  pull_request:" not in WORKFLOW
    assert "\npermissions: {}\n" in WORKFLOW
    assert "ref:" not in WORKFLOW


def test_the_job_with_the_key_cannot_write_and_the_jobs_that_write_have_no_key():
    assert "secrets.CURSOR_API_KEY" in job("review")
    assert ": write" not in job("review")
    assert "GH_TOKEN" not in job("review").split("- name: Install Cursor")[1]
    for name in ("start", "decide"):
        assert "CURSOR_API_KEY" not in job(name)


def test_no_text_from_a_pull_request_is_pasted_into_a_command():
    for block in re.findall(r"run: \|\n((?: {10,}.*\n|\n)+)", WORKFLOW):
        assert "${{" not in block
    for risky in ("head.ref", "pull_request.title", "pull_request.body"):
        assert risky not in WORKFLOW


def test_cursor_sees_what_the_pull_request_says_it_does():
    assert "review/description.json" in job("review")
    assert "review/description.json" in (ROOT / ".github/review-prompt.md").read_text("utf-8")


def test_every_action_and_the_cursor_download_are_pinned():
    used = re.findall(r"\buses: (\S+)", WORKFLOW)
    assert used and all(re.search(r"@[0-9a-f]{40}$", u) for u in used)
    assert re.search(r"CURSOR_SHA256: [0-9a-f]{64}", WORKFLOW)
    assert "sha256sum --check" in WORKFLOW


def test_the_old_comment_only_review_is_gone():
    assert not (ROOT / ".github/workflows/claude-review.yml").exists()
