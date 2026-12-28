import re

import pytest
from conftest import make_issue as issue
from conftest import make_map as mapof

from tools import loop

ROUTER = {"wip_per_lane": 2, "lanes": {"polish": {}, "platform": {}, "visits": {}}}


def pull(iid, **fields):
    return {"number": 7, "issue": iid, "sha": "a" * 40, "bot": True, "denied": False,
            "conflict": False, "commits": 1, "parked": False} | fields


def data():
    return mapof(issue("E0-1", priority=1), issue("E0-2", priority=9), issue("E0-3", priority=5),
                 issue("E1-1", lane="platform", priority=7),
                 issue("E5-1", lane="visits", priority=8))


def choose(pulls=(), running=(), parked=(), lanes=3, left=9):
    return loop.choose(data(), ROUTER, list(pulls), set(running), set(parked), lanes, left)


def test_each_lane_gets_its_best_issue_and_the_best_go_first():
    assert choose() == ["E0-2", "E5-1", "E1-1"]


def test_the_limits_hold():
    assert choose(lanes=2) == ["E0-2", "E5-1"]
    assert choose(left=1) == ["E0-2"]
    assert choose(left=0) == [] and choose(left=-3) == []
    assert choose(running=["E5-1"], lanes=2) == ["E0-2"]


def test_a_lane_fixes_its_own_denied_pull_request_before_new_work():
    assert choose([pull("E0-1", denied=True)])[0] == "E0-1"
    assert "E0-2" not in choose([pull("E0-1", denied=True)])


def test_a_denial_comes_before_a_conflict_and_both_before_new_issues():
    pulls = [pull("E0-1", conflict=True), pull("E0-3", denied=True)]
    assert choose(pulls)[0] == "E0-3"
    assert choose([pull("E1-1", conflict=True)])[0] == "E1-1"


def test_a_lane_with_two_open_pull_requests_waits():
    assert choose([pull("E0-1"), pull("E0-3")]) == ["E5-1", "E1-1"]


def test_a_lane_moves_on_from_a_parked_pull_request_but_never_has_three_open():
    parked = [pull("E0-1", parked=True, denied=True)]
    assert choose(parked)[0] == "E0-2"
    assert "E0-2" not in choose([*parked, pull("E0-3", parked=True)])
    assert choose(parked=["E0-2"])[1:] == ["E1-1", "E0-3"]


def test_a_pull_request_that_a_person_opened_is_never_fixed_by_the_loop():
    assert "E0-1" not in choose([pull("E0-1", denied=True, bot=False)])


def test_one_lane_never_runs_twice_at_once():
    assert choose([pull("E0-1", denied=True)], running=["E0-3"]) == ["E5-1", "E1-1"]


def test_the_third_denial_stops_the_fixer():
    denied = [pull("E0-1", denied=True, commits=3), pull("E1-1", denied=True, commits=2)]
    assert [p["issue"] for p in loop.stuck(denied)] == ["E0-1"]
    assert "E0-1" not in choose(denied) and "E1-1" in choose(denied)


def branch(name, tip="c"):
    return {"name": name, "commit": {"sha": tip * 40}}


class FakeGitHub:
    repo = "o/r"

    def __init__(self, **answers):
        self.answers = {
            "pulls?state=open&base=main": [], "issues?state=open&labels=needs-you": [],
            "branches": [], "pulls?state=closed": [], "in_progress": [], "queued": [], "today": 0, "main": "success", "status": [],
            "ci": [], "pull": {"mergeable": True}, "commits": [{"parents": [1]}]} | answers
        self.sent = []

    def list(self, path):
        if path.endswith("/commits"):
            return self.answers["commits"]
        return self.answers[path]

    def run(self, method, path, payload=None):
        if method != "GET":
            self.sent.append((method, path, payload))
            return {}
        if "ci.yml/runs?branch" in path:
            return {"workflow_runs": [{"event": "pull_request", "conclusion": "failure"}] + [
                                      {"event": self.answers.get("event", "push"),
                                       "conclusion": c} for c in [
                                          *self.answers.get("newer", []), self.answers["main"]]]}
        if "created=" in path:
            if "&page=1" not in path:
                return {"workflow_runs": []}
            titles = ["Build E0-1"] * self.answers["today"] + ["Wake"] * 9
            return {"workflow_runs": [{"display_title": t} for t in titles]}
        if "build.yml/runs" in path:
            state = re.search(r"status=(\w+)", path).group(1)
            return {"workflow_runs": [{"display_title": t, "id": n} for n, t in enumerate(
                self.answers.get(state, []), 1)]}
        if "ci.yml/runs?head_sha" in path:
            return {"workflow_runs": self.answers["log runs"]}
        if path.endswith("/status"):
            return {"statuses": self.answers["status"]}
        if "check-runs" in path:
            return {"check_runs": [{"conclusion": c, "started_at": f"2026-12-26T10:0{n}:00Z"}
                                   for n, c in enumerate(self.answers["ci"])]}
        return self.answers["pull"]


def row(iid, kind="Bot", repo="o/r", labels=()):
    return {"number": 7, "user": {"type": kind}, "labels": [{"name": n} for n in labels],
            "head": {"ref": f"issue/{iid}", "sha": "a" * 40, "repo": {"full_name": repo}}}


OPEN = "pulls?state=open&base=main"
DENIED = [{"context": "cursor-review", "state": "failure"}]


def test_the_open_pull_requests_are_read_from_github():
    gh = FakeGitHub(**{OPEN: [row("E0-1"), row("E0-2", repo="stranger/r")], "status": DENIED,
                       "pull": {"mergeable": False}, "commits": [{"parents": [1]}] * 2 + [
                           {"parents": [1, 2], "commit": {"message": "E0-1: Bring in the newest main"}}]})
    assert loop.read_pulls(gh, "o/r") == [
        pull("E0-1", denied=True, conflict=True, commits=2)]


@pytest.mark.parametrize("answers, denied", [
    ({"status": DENIED}, True), ({"ci": ["failure"]}, True), ({"ci": ["success"]}, False),
    ({"ci": ["timed_out"]}, True), ({"ci": ["cancelled"]}, False),
    ({"ci": ["failure", "success"]}, False), ({"ci": ["success", "failure"]}, True),
    ({"ci": ["failure", None]}, False),
    ({"status": [{"context": "cursor-review", "state": "error"}]}, False),
    ({"status": [{"context": "cursor-review", "state": "pending"}]}, False)])
def test_a_denial_is_a_refused_review_or_failing_tests(answers, denied):
    assert loop.read_pulls(FakeGitHub(**{OPEN: [row("E0-1")]}, **answers),
                           "o/r")[0]["denied"] is denied


def wake(gh, **env):
    return loop.wake(gh, "o/r", data(), ROUTER, {"LOOP_ENABLED": "true", "MAX_LANES": "3",
                                                "MAX_RUNS_PER_DAY": "20"} | env)


def started(gh):
    return [p["inputs"]["issue"] for m, path, p in gh.sent if path.endswith("/dispatches")]


def test_waking_starts_one_run_for_each_choice():
    gh = FakeGitHub()
    wake(gh)
    assert started(gh) == ["E0-2", "E5-1", "E1-1"]
    assert all(p["ref"] == "main" for _, _, p in gh.sent)


def test_waking_starts_a_fix_for_a_denied_pull_request():
    gh = FakeGitHub(**{OPEN: [row("E0-1")], "status": DENIED, "branches": [
        branch("issue/E0-1")]})
    wake(gh)
    assert started(gh)[0] == "E0-1" and "E0-2" not in started(gh)


def test_an_issue_that_someone_already_has_a_branch_for_is_left_alone():
    gh = FakeGitHub(branches=[branch("issue/E0-2"), branch("main")])
    wake(gh)
    assert started(gh) == ["E5-1", "E1-1", "E0-3"]


@pytest.mark.parametrize("closed, tip, free", [
    (row("E0-2"), "a", True), (row("E0-2"), "c", False), (row("E0-2", repo="stranger/r"), "a", False)])
def test_a_branch_that_stays_after_its_pull_request_closed_blocks_nothing(closed, tip, free):
    gh = FakeGitHub(**{"pulls?state=closed": [closed], "branches": [branch("issue/E0-2", tip)]})
    wake(gh)
    assert ("E0-2" in started(gh)) is free


def test_a_branch_someone_already_has_is_safe_when_asked_by_hand_too():
    gh = FakeGitHub(branches=[branch("issue/E1-1")])
    assert wake(gh, WANTED="[E1-1] Title of E1-1") == 1
    assert started(gh) == []


def test_a_run_that_starts_after_someone_made_a_branch_stops():
    gh = FakeGitHub(branches=[branch("issue/E1-1")])
    assert loop.start(gh, "o/r", data(), "E1-1", "b" * 40) == {"task": ""}


def test_a_denied_pull_request_is_fixed_although_its_branch_exists():
    gh = FakeGitHub(**{OPEN: [row("E0-1")], "status": DENIED, "branches": [
        branch("issue/E0-1")]})
    assert loop.start(gh, "o/r", data(), "E0-1", "b" * 40)["task"] == "fix"


@pytest.mark.parametrize("today, limit, allowed", [
    (20, "20", True), (21, "20", False), (1, "", False)])
def test_a_run_named_by_hand_cannot_pass_the_daily_limit(today, limit, allowed):
    gh = FakeGitHub(today=today)
    assert loop.within_limit(gh, {"MAX_RUNS_PER_DAY": limit}) is allowed


def test_a_lane_that_is_already_working_takes_nothing_by_hand():
    gh = FakeGitHub(in_progress=["Build E0-1"])
    assert wake(gh, WANTED="[E0-3] Title of E0-3") == 1
    assert started(gh) == []
    assert wake(gh, WANTED="[E1-1] Title of E1-1") == 0


def test_of_two_runs_in_one_lane_only_the_first_goes_on():
    gh = FakeGitHub(in_progress=["Build E0-1", "Build E0-3", "Build E1-1"])
    assert loop.has_room(gh, data(), "E0-1", 1, 3)
    assert not loop.has_room(gh, data(), "E0-3", 2, 3)
    assert loop.has_room(gh, data(), "E1-1", 3, 3)


def test_two_wakes_at_once_cannot_start_more_runs_than_allowed():
    gh = FakeGitHub(in_progress=["Build E0-1", "Build E1-1", "Build E5-1"])
    assert loop.has_room(gh, data(), "E1-1", 2, 2)
    assert not loop.has_room(gh, data(), "E5-1", 3, 2)


@pytest.mark.parametrize("conclusion", ["failure", "timed_out"])
def test_the_fixer_gets_the_log_of_tests_that_failed_or_ran_out_of_time(
        tmp_path, monkeypatch, conclusion):
    gh = FakeGitHub(**{"pulls/7/reviews": [], "log runs": [
        {"id": 6, "conclusion": conclusion}, {"id": 5, "conclusion": "failure"}]})
    monkeypatch.setattr(loop, "failed_log", lambda repo, run: f"log of {run}")
    gh.repo = "o/r"
    loop.context(gh, data(), "E0-1", "fix", "7", "a" * 40, tmp_path)
    assert (tmp_path / "tests.log").read_text(encoding="utf-8") == "log of 6"


@pytest.mark.parametrize("ended, words", [
    (["success", "failure"], "The tests passed."), ([None, "success"], "not finished"),
    (["cancelled"], "not finished"), ([], "not finished")])
def test_the_fixer_is_told_the_tests_passed_only_if_the_newest_run_did(tmp_path, ended, words):
    gh = FakeGitHub(**{"pulls/7/reviews": [], "log runs": [
        {"id": n, "conclusion": end} for n, end in enumerate(ended)]})
    loop.context(gh, data(), "E0-1", "fix", "7", "a" * 40, tmp_path)
    assert words in (tmp_path / "tests.log").read_text(encoding="utf-8")


def test_an_issue_waiting_for_kithe_is_left_alone():
    waiting = "issues?state=open&labels=needs-you"
    gh = FakeGitHub(**{waiting: [{"title": "[E5-1] Title of E5-1"}]})
    wake(gh)
    assert started(gh) == ["E0-2", "E1-1"]


@pytest.mark.parametrize("env, answers", [
    ({"LOOP_ENABLED": "false"}, {}), ({"LOOP_ENABLED": ""}, {}), ({}, {"main": "failure"}),
    ({}, {"today": 20}), ({"MAX_RUNS_PER_DAY": ""}, {}), ({"MAX_LANES": "many"}, {})])
def test_the_loop_stays_still_when_it_should(env, answers):
    gh = FakeGitHub(**answers)
    wake(gh, **env)
    assert gh.sent == []


def test_kithe_can_ask_for_one_issue_while_the_loop_is_off():
    gh = FakeGitHub()
    wake(gh, LOOP_ENABLED="false", WANTED="[E1-1] Title of E1-1", NUMBER="7")
    assert started(gh) == ["E1-1"]
    assert gh.sent[-1][:2] == ("DELETE", "issues/7/labels/build-now")


def test_nothing_is_built_on_a_broken_main_even_when_asked_by_hand():
    gh = FakeGitHub(main="failure")
    assert wake(gh, WANTED="[E1-1] Title of E1-1") == 1
    assert gh.sent == []


def test_asking_by_hand_still_respects_the_daily_limit():
    gh = FakeGitHub(today=20)
    assert wake(gh, WANTED="[E1-1] Title of E1-1") == 1
    assert gh.sent == []


def test_a_label_on_anything_else_starts_nothing():
    gh = FakeGitHub()
    assert wake(gh, WANTED="Please run E1-1") == 1
    assert gh.sent == []


def test_a_stuck_pull_request_is_handed_to_kithe():
    gh = FakeGitHub(**{OPEN: [row("E0-1")], "status": DENIED, "commits": [{"parents": [1]}] * 3})
    wake(gh)
    assert ("POST", "issues/7/labels", {"labels": ["needs-you"]}) in gh.sent
    assert started(gh)[0] == "E0-2"


@pytest.mark.parametrize("pulls, task", [
    ([], "build"), ([pull("E0-1", denied=True)], "fix"), ([pull("E0-1", conflict=True)], "merge"),
    ([pull("E0-1")], None), ([pull("E0-1", denied=True, bot=False)], None),
    ([pull("E0-1", denied=True, parked=True)], None)])
def test_a_run_looks_again_at_what_is_needed_before_it_starts(pulls, task):
    assert loop.task_for(data(), "E0-1", pulls) == task


def test_a_full_lane_takes_no_new_issue_even_when_asked_by_hand():
    full = [pull("E0-1"), pull("E0-2")]
    assert loop.task_for(data(), "E0-3", full) is None
    assert loop.task_for(data(), "E1-1", full) == "build"
    assert loop.task_for(data(), "E0-3", [pull("E0-1"), pull("E0-2", parked=True)]) is None
    assert loop.task_for(data(), "E0-3", [pull("E0-2", parked=True)]) == "build"


@pytest.mark.parametrize("fields", [
    {"owner": "human"}, {"labels": ["session-only"]}, {"status": "done", "passes": True},
    {"depends_on": ["E0-2"]}])
def test_an_issue_that_is_not_the_loop_s_is_refused(fields):
    one = mapof(issue("E0-1", **fields), issue("E0-2"))
    assert loop.task_for(one, "E0-1", []) is None
    assert loop.task_for(one, "E9-9", []) is None


def test_a_second_failure_hands_the_issue_to_kithe():
    failed = [{"display_title": "Build E0-1", "conclusion": "failure"}]
    assert not loop.should_give_up(failed, "E0-1")
    assert loop.should_give_up(failed * 2, "E0-1")
    assert not loop.should_give_up(failed + [
        {"display_title": "Build E0-1", "conclusion": "success"}] + failed, "E0-1")


@pytest.mark.parametrize("before, parked", [("failure", True), ("success", False), (None, False)])
def test_an_earlier_failure_is_found_however_many_runs_came_after_it(before, parked):
    class Busy(FakeGitHub):
        def run(self, method, path, payload=None):
            if "status=completed" not in path:
                return super().run(method, path, payload)
            page = int(re.search(r"&page=(\d+)", path).group(1))
            old = [{"display_title": "Build E0-1", "conclusion": before}] if before else []
            other = {"display_title": "Build E5-1", "conclusion": "success"}
            return {"workflow_runs": {1: [other] * 100, 2: old}.get(page, [])}

    gh = Busy()
    loop.failed(gh, "E0-1", "7")
    assert gh.sent == ([("POST", "issues/7/labels", {"labels": ["needs-you"]})] if parked else [])


def test_main_counts_as_tested_after_an_automatic_merge_too():
    gh = FakeGitHub(event="workflow_dispatch")
    wake(gh)
    assert started(gh)


def test_a_cancelled_run_on_main_says_nothing_about_main():
    gh = FakeGitHub(newer=["cancelled"])
    wake(gh)
    assert started(gh)


def test_a_fix_that_brought_in_main_still_counts_as_an_attempt():
    fix = {"parents": [1, 2], "commit": {"message": "E0-1: Fix what the checks found\n\nmore"}}
    merge = {"parents": [1, 2], "commit": {"message": "Merge remote-tracking branch 'origin/main'"}}
    gh = FakeGitHub(**{OPEN: [row("E0-1")], "status": DENIED,
                       "commits": [{"parents": [1]}, fix, merge, fix]})
    assert loop.read_pulls(gh, "o/r")[0]["commits"] == 3
