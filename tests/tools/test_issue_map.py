import json

import pytest
from conftest import make_issue as issue
from conftest import make_map as mapof
from conftest import make_router as router

from tools import issue_map as im


def write(tmp_path, data, routes=None):
    path = tmp_path / "issue_map.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    (tmp_path / "router.json").write_text(json.dumps(routes or router()), encoding="utf-8")
    return path


def problems(*issues, routes=None):
    return im.validate(mapof(*issues), routes or router())


# --- what is ready ------------------------------------------------------------

def test_an_issue_is_ready_when_everything_it_needs_has_passed():
    data = mapof(issue("E0-1", status="done", passes=True), issue("E0-2", ["E0-1"]),
                 issue("E0-3", ["E0-2"]))
    assert [i["id"] for i in im.ready(data)] == ["E0-2"]


def test_done_without_passing_does_not_count():
    data = mapof(issue("E0-1", status="done"), issue("E0-2", ["E0-1"]))
    assert im.ready(data) == []


# --- validation ---------------------------------------------------------------

def test_a_good_map_has_no_problems():
    assert problems(issue("E0-1"), issue("E0-2", ["E0-1"])) == []


@pytest.mark.parametrize("bad, words", [
    ([issue("E0-1"), issue("E0-1")], "duplicate id"),
    ([issue("E0-1", ["E0-2"]), issue("E0-2", ["E0-1"])], "cycle"),
    ([issue("E0-1", ["E0-1"])], "depends on itself"),
    ([issue("E0-1", ["E9-9"])], "unknown issue E9-9"),
    ([issue("E0-1", passes=True)], "status is not done"),
    ([issue("E0-1", files=[])], "needs files_allowed"),
    ([issue("E0-1", status="paused")], "bad status"),
    ([issue("E0-1", owner="nobody")], "bad owner"),
    ([issue("nope")], "must look like"),
    ([issue("E0-1", lane="kitchen")], "unknown lane"),
    ([issue("E0-1", lane="platform")], "epic"),
    ([issue("E0-1", router=["roof"])], "unknown router part"),
    ([issue("E0-1", replaces=5), issue("E0-2", replaces=5)], "both replace #5"),
    ([issue("E0-1", priority="high")], "priority"),
])
def test_validation_names_the_problem(bad, words):
    assert any(words in p for p in problems(*bad)), problems(*bad)


def test_a_missing_field_is_named():
    bad = issue("E0-1")
    del bad["notes"]
    assert any("missing field 'notes'" in p for p in problems(bad))


@pytest.mark.parametrize("one, other", [
    ("app/x.py", "app/x.py"),
    ("app/**", "app/deep/x.py"),
    ("app/**", "app/deep/**"),
    ("app/*.py", "app/x*"),
    ("**/x.py", "app/**"),
])
def test_two_ready_issues_that_could_touch_the_same_file_fail(one, other):
    found = problems(issue("E0-1", files=[one]), issue("E0-2", files=[other]),
                     routes=router(app=["app/**", "**/x.py"]))
    assert any("E0-1 and E0-2 could both change" in p for p in found)


@pytest.mark.parametrize("one, other", [
    ("app/a/**", "app/ab/**"), ("app/*.py", "app/deep/x.py"), ("app/a.py", "app/b.py"),
])
def test_issues_with_separate_files_are_fine(one, other):
    assert problems(issue("E0-1", files=[one]), issue("E0-2", files=[other])) == []


def test_issues_that_wait_for_each_other_may_share_files():
    same = {"files": ["app/x.py"]}
    assert problems(issue("E0-1", **same), issue("E0-2", ["E0-1"]),
                    issue("E0-3", ["E0-2"], **same)) == []


def test_a_finished_issue_cannot_clash():
    same = {"files": ["app/x.py"]}
    assert problems(issue("E0-1", status="done", passes=True, **same),
                    issue("E0-2", **same)) == []


def test_a_file_outside_the_named_parts_fails():
    routes = router(app=["app/**"], docs=["docs/**"])
    assert any("docs/x.md is in none of its router parts" in p
               for p in problems(issue("E0-1", files=["docs/x.md"]), routes=routes))
    assert problems(issue("E0-1", files=["docs/x.md"], router=["docs"]), routes=routes) == []


def test_only_a_whole_area_issue_may_name_a_folder_that_holds_several_parts():
    routes = router(one=["app/one/**"], two=["app/two/**"])
    wide = {"files": ["app/**"], "router": ["one", "two"]}
    assert any("app/**" in p for p in problems(issue("E0-1", **wide), routes=routes))
    assert problems(issue("E0-1", labels=["whole-area"], **wide), routes=routes) == []


def test_the_real_map_is_valid():
    data = im.load(im.DEFAULT_MAP)
    assert im.validate(data, im.load(im.DEFAULT_ROUTER)) == []
    assert len(data["issues"]) == 102
    assert sorted(i["replaces"] for i in data["issues"] if i["replaces"]) == list(range(5, 25))
    for i in data["issues"]:
        assert i["owner"] == "human" or im.command_checks(i), i["id"]


def test_saving_the_real_map_changes_only_what_was_changed(tmp_path):
    before = im.DEFAULT_MAP.read_text(encoding="utf-8")
    im.save(tmp_path / "copy.json", json.loads(before))
    assert (tmp_path / "copy.json").read_bytes().decode() == before.rstrip("\n") + "\n"


# --- complete -----------------------------------------------------------------

def finish(tmp_path, *acceptance, **fields):
    path = write(tmp_path, mapof(issue("E0-1", acceptance=list(acceptance), **fields)))
    before = path.read_text(encoding="utf-8")
    code = im.complete(path, "E0-1")
    after = path.read_text(encoding="utf-8")
    if code:
        assert after == before
    return code, im.by_id(json.loads(after))["E0-1"]


def test_complete_marks_an_issue_whose_checks_pass(tmp_path):
    code, done = finish(tmp_path, "$ python -c 'pass'")
    assert (code, done["status"], done["passes"]) == (0, "done", True)


def test_complete_refuses_when_a_check_fails(tmp_path):
    assert finish(tmp_path, "$ python -c 'raise SystemExit(1)'")[0] == 1


TESTS_THAT_RAN = [
    "test result: ok. 3 passed; 0 failed; 0 ignored",
    "===== 81 passed in 4.20s =====",
    "\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[32m7 passed\x1b[39m (7)",
    "Tests:       12 passed, 12 total",
    "# pass 4",
]


@pytest.mark.parametrize("output", TESTS_THAT_RAN)
def test_complete_accepts_a_test_command_that_ran_tests(tmp_path, output):
    (tmp_path / "test.py").write_text(f"print({output!r})", encoding="utf-8")
    assert finish(tmp_path, "$ python test.py")[0] == 0


@pytest.mark.parametrize("output", [
    "running 0 tests\ntest result: ok. 0 passed; 0 failed; 9 filtered out",
    "nothing to see",
])
def test_complete_refuses_a_test_command_that_ran_no_tests(tmp_path, capsys, output):
    (tmp_path / "test.py").write_text(f"print({output!r})", encoding="utf-8")
    assert finish(tmp_path, "$ python test.py")[0] == 1
    assert "ran no tests" in capsys.readouterr().out


def test_a_real_pytest_run_that_selects_nothing_is_refused(tmp_path):
    (tmp_path / "test_x.py").write_text("def test_a(): pass", encoding="utf-8")
    assert finish(tmp_path, "$ python3 -m pytest -q test_x.py")[0] == 0
    assert finish(tmp_path, "$ python3 -m pytest -q test_x.py -k nothing")[0] == 1


@pytest.mark.parametrize("command, expected", [
    ("cargo test -p patients my", True),
    ("pnpm --filter web test app", True),
    ("make server-test", True),
    ("make mobile-test T=auth", True),
    ("python3 -m pytest tests/tools -q", True),
    ("make docs-check", False),
    ("make up", False),
    ("python3 tools/issue_map.py validate", False),
])
def test_which_commands_must_show_that_tests_ran(command, expected):
    assert im.is_test_command(command.split()) is expected


def test_complete_refuses_an_issue_with_nothing_to_run(tmp_path):
    assert finish(tmp_path, "Looks fine")[0] == 2


def test_complete_refuses_a_person_s_issue_and_an_unknown_one(tmp_path):
    assert finish(tmp_path, "$ python -c 'pass'", owner="human", files=[])[0] == 2
    assert im.complete(tmp_path / "issue_map.json", "E9-9") == 2


def test_complete_refuses_when_something_it_needs_has_not_passed(tmp_path):
    path = write(tmp_path, mapof(issue("E0-1"), issue("E0-2", ["E0-1"])))
    assert im.complete(path, "E0-2") == 2


def test_complete_refuses_an_invalid_map(tmp_path):
    assert im.complete(write(tmp_path, mapof(issue("E0-1"), issue("E0-1"))), "E0-1") == 2


def test_a_program_that_is_not_installed_is_named(tmp_path, capsys):
    assert finish(tmp_path, "$ no-such-program test")[0] == 1
    assert "no-such-program is not installed" in capsys.readouterr().out
