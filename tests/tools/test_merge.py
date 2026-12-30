import re
from pathlib import Path

import pytest
from conftest import CO_AUTHOR

from tools import merge

ROOT = Path(__file__).resolve().parents[2]
MAIN = "f" * 40


def pull(number, **fields):
    row = {"number": number, "draft": False, "body": "", "labels": [], "user": {"type": "User"},
           "base": {"ref": "main"}, "state": "open", "merged_at": None, "mergeable": True,
           "head": {"ref": f"issue/E1-1-p{number}", "sha": f"{number:040d}",
                    "repo": {"full_name": "o/r"}}}
    return row | fields


def draft(number, parent, base=None, **fields):
    return pull(number, draft=True, body=f"Part 2.\n\nAfter #{parent}\n",
                base={"ref": base or f"issue/E1-1-p{parent}"}, **fields)


def merged(number, base="main"):
    return pull(number, state="closed", merged_at="2026-12-27T01:00:00Z", base={"ref": base})


class FakeGitHub:
    repo, pause = "o/r", 0

    def __init__(self, *pulls, main="success", ci="success", review="success", refuse=(), scope=(), stalled=False, judged=None,
                 files=(), issue=()):
        self.pulls = {p["number"]: p for p in pulls}
        self.main, self.ci, self.review, self.refuse = main, ci, review, refuse
        self.scope, self.stalled, self.judged = scope, stalled, judged
        self.files, self.issue, self.sent = files, issue, []

    def list(self, path):
        if path == "pulls?state=open":
            return [p for p in self.pulls.values() if p["state"] == "open"]
        if path.endswith("/files"):
            return [{"filename": name, "changes": changes} for name, changes in self.files]
        branch = re.fullmatch(r"pulls\?state=all&head=o:(.+)", path).group(1)
        return [p for p in self.pulls.values() if p["head"]["ref"] == branch]

    def ready(self, number):
        self.sent.append(("READY", number, None))
        self.pulls[number]["draft"] = False

    def run(self, method, path, payload=None):
        if method != "GET":
            if any(word in path for word in self.refuse):
                raise SystemExit("409 Merge conflict")
            self.sent.append((method, path, payload))
            if path.endswith(("/merge", "/merge-async")) and not self.stalled:
                self.pulls[int(path.split("/")[1])] |= {
                    "state": "closed", "merged": True, "merged_at": "2026-12-27T02:00:00Z"}
            return {}
        if path == "commits/main":
            return {"sha": MAIN}
        if "ci.yml/runs" in path:
            state = self.main if MAIN in path else self.ci
            rows = state if isinstance(state, list) else [state] if state else []
            return {"workflow_runs": [
                {"id": n, "run_number": n, "conclusion": None if s == "running" else s}
                for n, s in enumerate(rows)]}
        if "check_name=scope" in path:
            return {"check_runs": [{"conclusion": c, "started_at": f"2026-12-27T0{n}:00:00Z"}
                                   for n, c in enumerate(self.scope)]}
        if path.endswith("/jobs?per_page=100"):
            return {"jobs": [{"name": "Size", "conclusion": "success"},
                             {"name": "ci", "conclusion": self.judged}]}
        if path.endswith("/status"):
            return {"statuses": [{"context": "cursor-review", "state": self.review}]
                    if self.review else []}
        if path.startswith("issues/"):
            return {"labels": [{"name": name} for name in self.issue]}
        if int(path.split("/")[1]) not in self.pulls:
            raise SystemExit("404 Not Found")
        found = self.pulls[int(path.split("/")[1])]
        if isinstance(found["mergeable"], list):
            answers = found["mergeable"]
            return found | {"mergeable": answers.pop(0) if len(answers) > 1 else answers[0]}
        return found

    def paths(self):
        return [path for _, path, _ in self.sent]


def run(gh, **env):
    return merge.step(gh, env)


def dispatches(gh, workflow):
    return [payload for _, path, payload in gh.sent
            if path == f"actions/workflows/{workflow}/dispatches"]


def test_a_green_pull_request_is_merged_and_main_is_tested_again():
    gh = FakeGitHub(pull(5))
    assert run(gh) == 0
    method, path, sent = gh.sent[0]
    assert (method, path) == ("PUT", "pulls/5/merge")
    assert sent["sha"] == f"{5:040d}" and sent["merge_method"] == "merge"
    assert sent["commit_message"].endswith(CO_AUTHOR)
    assert dispatches(gh, "ci.yml") == [{"ref": "main"}]


@pytest.mark.parametrize("answers", [
    {"ci": "failure"}, {"ci": "running"}, {"ci": None}, {"ci": ["success", "failure"]},
    {"ci": ["success", "running"]}, {"review": "failure"}, {"review": "pending"},
    {"review": "error"}, {"review": None}, {"main": "failure"}, {"main": "running"}])
def test_nothing_merges_until_everything_is_green(answers):
    gh = FakeGitHub(pull(5), **answers)
    run(gh)
    assert "pulls/5/merge" not in gh.paths()


@pytest.mark.parametrize("odd", ["cancelled", "action_required"])
def test_a_run_that_never_judged_the_code_is_ignored(odd):
    gh = FakeGitHub(pull(5), ci=["success", odd])
    run(gh)
    assert "pulls/5/merge" in gh.paths()


@pytest.mark.parametrize("fields", [
    {"draft": True}, {"labels": [{"name": "hold"}]}, {"labels": [{"name": "needs-you"}]},
    {"base": {"ref": "other"}}, {"mergeable": None},
    {"head": {"ref": "issue/E1-1", "sha": "1" * 40, "repo": {"full_name": "stranger/r"}}},
    {"head": {"ref": "issue/E1-1", "sha": "1" * 40, "repo": None}}])
def test_some_pull_requests_are_never_merged(fields):
    gh = FakeGitHub(pull(5, **fields))
    run(gh)
    assert gh.sent == []


def test_the_run_that_wakes_the_job_counts_before_it_has_ended():
    gh = FakeGitHub(pull(5), main="running", judged="success")
    run(gh)
    assert "pulls/5/merge" in gh.paths()


def test_only_one_merges_at_a_time_so_main_is_tested_after_each():
    gh = FakeGitHub(pull(6), pull(5))
    run(gh)
    assert [p for p in gh.paths() if p.endswith("/merge")] == ["pulls/5/merge"]


def test_main_is_tested_if_its_newest_commit_never_was():
    gh = FakeGitHub(pull(5), main=None)
    run(gh)
    assert gh.sent == [("POST", "actions/workflows/ci.yml/dispatches", {"ref": "main"})]


def test_the_off_switch_stops_everything():
    gh = FakeGitHub(pull(5), draft(6, 4), merged(4))
    assert run(gh, AUTO_MERGE="false") == 0 and gh.sent == []


def test_a_refused_merge_goes_to_kithe_and_the_next_one_still_merges():
    gh = FakeGitHub(pull(5), pull(6), refuse=["pulls/5/merge"])
    run(gh)
    assert ("POST", "issues/5/labels", {"labels": ["needs-you"]}) in gh.sent
    assert "409" in next(p for _, path, p in gh.sent if path == "issues/5/comments")["body"]
    assert "pulls/6/merge" in gh.paths()


def test_a_conflict_goes_to_kithe_unless_the_loop_repairs_it():
    gh = FakeGitHub(pull(5, mergeable=False), pull(6, mergeable=False, user={"type": "Bot"}))
    run(gh)
    assert "issues/5/labels" in gh.paths() and "issues/6/labels" not in gh.paths()


def test_it_waits_while_github_works_out_whether_a_merge_fits():
    gh = FakeGitHub(pull(5, mergeable=[None, None, True]))
    run(gh)
    assert "pulls/5/merge" in gh.paths()


def test_it_says_why_a_pull_request_has_to_wait(capsys):
    run(FakeGitHub(pull(5, mergeable=None)))
    assert "#5" in capsys.readouterr().out
    run(FakeGitHub(pull(5), review="failure"))
    assert "#5" in capsys.readouterr().out


STACK = {"stack": {"number": 135, "position": 2, "size": 2}}


def test_one_that_github_counts_as_a_stack_is_merged_the_way_stacks_need():
    gh = FakeGitHub(pull(5, **STACK))
    run(gh)
    method, path, sent = gh.sent[0]
    assert (method, path) == ("PUT", "pulls/5/merge-async")
    assert sent["sha"] == f"{5:040d}" and sent["merge_method"] == "merge"
    assert "pulls/5/merge" not in gh.paths() and dispatches(gh, "ci.yml") == [{"ref": "main"}]


def test_a_stack_that_never_merges_goes_to_kithe():
    gh = FakeGitHub(pull(5, merged=False, **STACK), stalled=True)
    run(gh)
    assert "issues/5/labels" in gh.paths() and dispatches(gh, "ci.yml") == []


def test_a_review_is_started_once_the_tests_pass():
    gh = FakeGitHub(pull(5), review=None)
    run(gh)
    assert dispatches(gh, "review.yml") == [{"ref": "main", "inputs": {"pr": "5"}}]
    for answers in ({"review": "pending"}, {"review": "error"}, {"review": None, "ci": "failure"}):
        waiting = FakeGitHub(pull(5), **answers)
        run(waiting)
        assert dispatches(waiting, "review.yml") == []


def test_a_draft_comes_out_when_the_part_before_it_is_merged():
    gh = FakeGitHub(merged(4), draft(5, 4))
    run(gh)
    method, path, sent = gh.sent[0]
    assert (method, path) == ("POST", "merges")
    assert sent["base"] == "issue/E1-1-p5" and sent["head"] == "main"
    assert sent["commit_message"].endswith(CO_AUTHOR)
    assert gh.sent[1:] == [
        ("POST", "actions/workflows/ci.yml/dispatches", {"ref": "issue/E1-1-p5"}),
        ("READY", 5, None), ("PATCH", "pulls/5", {"base": "main"})]


def test_a_merge_releases_the_next_part_in_the_same_run():
    gh = FakeGitHub(pull(4), draft(5, 4))
    run(gh)
    assert gh.paths().index("pulls/4/merge") < gh.sent.index(("READY", 5, None))


def test_a_draft_that_github_already_pointed_at_main_still_comes_out():
    gh = FakeGitHub(merged(4), draft(5, 4, base="main"))
    run(gh)
    assert ("READY", 5, None) in gh.sent and "pulls/5" not in gh.paths()


def test_the_base_alone_says_what_a_draft_waits_for():
    gh = FakeGitHub(merged(4), draft(5, 4) | {"body": None})
    run(gh)
    assert ("READY", 5, None) in gh.sent


@pytest.mark.parametrize("others, waiting", [
    ([pull(4, draft=True)], draft(5, 4)),
    ([merged(4, base="issue/E1-1-p3")], draft(5, 4)),
    ([pull(4, state="closed")], draft(5, 4)),
    ([merged(4), pull(3, draft=True)], draft(5, 4) | {"body": "After #4\nAfter #3"}),
    ([], pull(5, draft=True)),
    ([], pull(5, draft=True, base={"ref": "elsewhere"})),
    ([merged(4)], draft(5, 4, labels=[{"name": "hold"}])),
    ([merged(4)], draft(5, 4) | {"head": {"ref": "x", "sha": "1", "repo": None}})])
def test_other_drafts_stay_drafts(others, waiting):
    gh = FakeGitHub(*others, waiting)
    run(gh)
    assert ("READY", 5, None) not in gh.sent and "merges" not in gh.paths()


def test_a_draft_that_conflicts_with_main_goes_to_kithe():
    gh = FakeGitHub(merged(4), draft(5, 4), refuse=["merges"])
    run(gh)
    assert "issues/5/labels" in gh.paths() and ("READY", 5, None) not in gh.sent


def test_a_draft_that_waits_for_something_unknown_does_not_stop_the_others():
    gh = FakeGitHub(merged(4), draft(5, 99, base="main"), draft(6, 4))
    run(gh)
    assert "issues/5/labels" in gh.paths() and ("READY", 5, None) not in gh.sent
    assert ("READY", 6, None) in gh.sent


@pytest.mark.parametrize("scope, merges", [
    ([], True), (["success"], True), (["failure"], False), (["failure", "success"], True),
    (["success", None], False)])
def test_a_change_outside_its_issue_is_not_merged(scope, merges):
    gh = FakeGitHub(pull(5), scope=scope)
    run(gh)
    assert ("pulls/5/merge" in gh.paths()) is merges


CLOSED = {"state": "closed", "state_reason": "completed"}


def test_a_merge_closes_the_issue_it_finishes():
    gh = FakeGitHub(pull(5, body="Closes #23\n\nMore about it. Closes #99"))
    run(gh)
    assert [row for row in gh.sent if "issues/" in row[1]] == [("PATCH", "issues/23", CLOSED)]


@pytest.mark.parametrize("body", [None, "", "Part of #23", "Part of #23\n\nCloses #99", "See: Closes #23"])
def test_a_merge_that_finishes_nothing_closes_nothing(body):
    gh = FakeGitHub(pull(5, body=body))
    run(gh)
    assert "pulls/5/merge" in gh.paths()
    assert not any("issues/" in path for path in gh.paths())


def test_a_refused_merge_closes_nothing():
    gh = FakeGitHub(pull(5, body="Closes #23"), refuse=["merge"])
    run(gh)
    assert "issues/23" not in gh.paths()


def test_an_issue_that_will_not_close_does_not_stop_the_run(capsys):
    gh = FakeGitHub(pull(5, body="Closes #23"), merged(1), draft(6, 5), refuse=["issues/23"])
    assert run(gh) == 0
    assert dispatches(gh, "ci.yml")[0] == {"ref": "main"}
    assert ("READY", 6, None) in gh.sent
    assert "::warning::#5 is merged, but issue 23 is still open" in capsys.readouterr().out


def test_no_branch_is_ever_deleted():
    gh = FakeGitHub(pull(5), draft(6, 5))
    run(gh)
    assert "pulls/5/merge" in gh.paths() and ("READY", 6, None) in gh.sent
    assert not [path for method, path, _ in gh.sent if method == "DELETE"]


TOKENS = "packages/tokens/src/tokens.css"
FORMS = "packages/ui/src/forms/forms.css"
FRAME = "apps/web/src/app/StaffFrame.tsx"


def labelled(*names):
    return [{"name": name} for name in names]


@pytest.mark.parametrize("files", [
    [(TOKENS, 1)], [(FORMS, 20)], [(FORMS, 12), (FRAME, 8)], [("apps/web/src/patient/frame/PatientFrame.tsx", 40)]])
def test_a_major_design_change_waits_for_kithe(files):
    gh = FakeGitHub(pull(5), pull(6), files=files)
    run(gh)
    assert not [path for path in gh.paths() if path.endswith("/merge")]
    assert ("POST", "issues/5/labels", {"labels": ["design-review"]}) in gh.sent
    note = next(sent for _, path, sent in gh.sent if path == "issues/5/comments")["body"]
    assert "`design-ok`" in note and "What this looks like" in note


@pytest.mark.parametrize("files", [
    [], [(FORMS, 19)], [("apps/web/src/staff/beds/Beds.tsx", 300)], [("apps/web/src/app/menu.ts", 90)],
    [("packages/ui/src/forms/Button.tsx", 90)], [("packages/tokens/src/tokens.test.ts", 90)]])
def test_other_web_changes_merge_by_themselves(files):
    gh = FakeGitHub(pull(5), files=files)
    run(gh)
    assert "pulls/5/merge" in gh.paths() and "issues/5/labels" not in gh.paths()


def test_a_change_kithe_asked_to_see_waits_without_a_second_comment():
    gh = FakeGitHub(pull(5, labels=labelled("design-review")))
    run(gh)
    assert "pulls/5/merge" not in gh.paths() and "issues/5/comments" not in gh.paths()


@pytest.mark.parametrize("body", ["Closes #23\n", "Part of #23\n"])
def test_an_issue_kithe_asked_to_see_makes_its_pull_request_wait(body):
    gh = FakeGitHub(pull(5, body=body), issue=["design-review"])
    run(gh)
    assert "pulls/5/merge" not in gh.paths() and "issues/5/comments" in gh.paths()


def test_a_waiting_design_is_announced_once():
    gh = FakeGitHub(pull(5), files=[(TOKENS, 9)])
    run(gh)
    gh.pulls[5]["labels"] = labelled("design-review")
    run(gh)
    assert gh.paths().count("issues/5/comments") == 1


def test_moving_a_shared_look_file_away_waits_too():
    gh = FakeGitHub(pull(5))
    row = {"filename": "packages/tokens/src/old.css", "previous_filename": TOKENS, "changes": 0}
    listed = gh.list
    gh.list = lambda path: [row] if path.endswith("/files") else listed(path)
    run(gh)
    assert "pulls/5/merge" not in gh.paths() and "issues/5/comments" in gh.paths()


def test_an_issue_that_cannot_be_read_stops_only_its_own_pull_request():
    gh = FakeGitHub(pull(5, body="Closes #23"), pull(6))
    answer = gh.run

    def broken(method, path, payload=None):
        if (method, path) == ("GET", "issues/23"):
            raise SystemExit("404 Not Found")
        return answer(method, path, payload)

    gh.run = broken
    run(gh)
    assert "pulls/6/merge" in gh.paths() and "pulls/5/merge" not in gh.paths()
    assert ("POST", "issues/5/labels", {"labels": ["needs-you"]}) in gh.sent


def test_kithes_ok_lets_a_design_change_merge():
    gh = FakeGitHub(pull(5, labels=labelled("design-review", "design-ok")), files=[(TOKENS, 9)])
    run(gh)
    assert "pulls/5/merge" in gh.paths()


def test_a_waiting_design_does_not_hold_up_the_next_pull_request():
    gh = FakeGitHub(pull(5, labels=labelled("design-review")), pull(6))
    run(gh)
    assert "pulls/6/merge" in gh.paths()


def test_a_design_is_not_shown_to_kithe_before_its_review_passes():
    gh = FakeGitHub(pull(5), review="failure", files=[(TOKENS, 9)])
    run(gh)
    assert "issues/5/labels" not in gh.paths()


def test_every_shared_look_file_exists():
    names = [str(p.relative_to(ROOT)).replace("\\", "/") for folder in ("packages", "apps/web")
             for p in (ROOT / folder).rglob("*") if "node_modules" not in p.parts]
    for pattern in merge.LOOK:
        assert any(pattern.fullmatch(name) for name in names), pattern.pattern


def test_the_labels_the_merge_job_reads_exist():
    text = (ROOT / ".github/labels.json").read_text(encoding="utf-8")
    for name in (*merge.HELD, merge.SHOW, merge.SEEN):
        assert f'"name": "{name}"' in text
