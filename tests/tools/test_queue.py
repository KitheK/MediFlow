from conftest import make_issue as issue
from conftest import make_map as mapof

from tools import issue_map as im
from tools import queue as q


def test_the_highest_priority_goes_first_and_ties_keep_map_order():
    data = mapof(issue("E0-1", priority=1), issue("E0-2", priority=9), issue("E0-3", priority=9))
    assert q.pick(data, "polish") == "E0-2"


def test_a_lane_takes_only_its_own_issues():
    data = mapof(issue("E1-1", lane="platform"), issue("E0-1"))
    assert q.pick(data, "polish") == "E0-1"
    assert q.pick(data, "identity") is None


def test_an_issue_with_an_open_pull_request_is_skipped():
    assert q.pick(mapof(issue("E0-1"), issue("E0-2")), "polish", busy={"E0-1"}) == "E0-2"


def test_a_lane_stops_at_two_open_pull_requests():
    data = mapof(issue("E0-1"), issue("E0-2"), issue("E0-3"))
    assert q.pick(data, "polish", busy={"E0-1", "E0-2"}) is None


def test_another_lane_s_pull_requests_do_not_count():
    data = mapof(issue("E1-1", lane="platform"), issue("E1-2", lane="platform"), issue("E0-1"))
    assert q.pick(data, "polish", busy={"E1-1", "E1-2"}) == "E0-1"


def test_waiting_human_and_session_only_issues_are_never_picked():
    data = mapof(issue("E0-1", ["E0-2"], priority=9), issue("E0-2", owner="human"),
                 issue("E0-3", labels=["session-only"]))
    assert q.pick(data, "polish") is None
    assert q.pick(data, "polish", force="E0-3") is None


def test_a_named_issue_must_still_be_ready():
    data = mapof(issue("E0-1", priority=9), issue("E0-2"), issue("E0-3", ["E0-1"]))
    assert q.pick(data, "polish", force="E0-2") == "E0-2"
    assert q.pick(data, "polish", force="E0-3") is None


def test_the_command_prints_the_choice_and_reads_the_limit_from_the_router(capsys):
    assert im.load(im.DEFAULT_ROUTER)["wip_per_lane"] == 2
    # Two open pull requests fill the lane, whatever state the real map is in.
    assert q.main(["pick", "--lane", "polish", "--busy", "E0-4,E0-5"]) == 1
    assert capsys.readouterr().out == ""
