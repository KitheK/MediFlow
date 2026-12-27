import copy

import pytest
from conftest import make_issue as issue
from conftest import make_map as mapof

from tools import check_files_allowed as scope

APP = "mediflow-builder[bot]"


@pytest.fixture
def work(repo):
    repo.data = mapof(issue("E0-1"), issue("E0-2"), issue("E0-3", labels=["session-only"]))
    repo.write_map(repo.data)
    repo.write("other.txt", "\n".join(f"line {n}" for n in range(30)))
    repo.commit("Start")
    repo.git("switch", "-q", "-c", "work")
    return repo


def check(repo, branch="issue/E0-1", author=""):
    return scope.main(["--repo", str(repo.path), "--base", "main", "--head", "work",
                       "--branch", branch, "--author", author])


def test_changing_the_issue_s_own_files_passes(work):
    work.write("app/E0-1/new.py", "x")
    work.commit()
    assert check(work) == 0


def test_changing_any_other_file_fails_and_names_it(work, capsys):
    work.write("app/E0-1/new.py", "x")
    work.write("app/E0-2/a file.py", "x")
    work.commit()
    assert check(work) == 1
    assert "app/E0-2/a file.py" in capsys.readouterr().out


def test_deleting_or_moving_a_file_from_outside_fails(work, capsys):
    (work.path / "app/E0-1").mkdir(parents=True)
    work.git("mv", "other.txt", "app/E0-1/other.txt")
    work.commit()
    assert check(work) == 1
    assert "other.txt" in capsys.readouterr().out


def test_the_issue_s_own_plan_is_always_allowed(work):
    work.write("docs/superpowers/plans/E0-1.md", "plan")
    work.commit()
    assert check(work) == 0
    assert check(work, branch="issue/E0-2") == 1


def test_the_guide_is_always_allowed(work):
    work.write("docs/guide/platform.md", "What was built")
    work.commit()
    assert check(work) == 0


def test_a_branch_may_update_its_own_progress_in_the_map(work):
    data = copy.deepcopy(work.data)
    data["issues"][0] |= {"status": "done", "passes": True, "notes": "Built"}
    work.write_map(data)
    work.commit()
    assert check(work) == 0


@pytest.mark.parametrize("which, change", [
    (0, {"files_allowed": ["**"]}), (0, {"acceptance": []}), (0, {"depends_on": ["E0-2"]}),
    (1, {"status": "done"}), (1, {"passes": True}), (1, {"notes": "hello"}),
])
def test_any_other_change_to_the_map_fails(work, which, change):
    data = copy.deepcopy(work.data)
    data["issues"][which] |= change
    work.write_map(data)
    work.commit()
    assert check(work) == 1


def test_adding_removing_or_breaking_the_map_fails(work):
    for text in (mapof(*work.data["issues"], issue("E0-9")), mapof(work.data["issues"][0])):
        work.write_map(text)
        work.commit()
        assert check(work) == 1
    work.write("issue_map.json", "{ not json")
    work.commit()
    assert check(work) == 1
    (work.path / "issue_map.json").unlink()
    work.commit()
    assert check(work) == 1


def test_a_branch_cannot_widen_its_own_limits(work):
    data = copy.deepcopy(work.data)
    data["issues"][0]["files_allowed"] = ["**"]
    work.write_map(data)
    work.write("other.txt", "changed")
    work.commit()
    assert check(work) == 1


def test_progress_merged_by_others_since_does_not_count_against_a_branch(work):
    work.write("app/E0-1/new.py", "x")
    work.commit()
    work.git("switch", "-q", "main")
    data = copy.deepcopy(work.data)
    data["issues"][1] |= {"status": "done", "passes": True}
    work.write_map(data)
    work.commit()
    assert check(work) == 0


@pytest.mark.parametrize("branch, author", [
    ("tidy-up", APP), ("issue/tidy-up", ""), ("claude/tidy-up", ""), ("cursor/x", "KitheK"),
])
def test_a_builder_branch_with_no_issue_id_fails(work, branch, author):
    assert check(work, branch=branch, author=author) == 1


def test_a_branch_of_kithe_s_own_needs_no_issue(work):
    work.write("other.txt", "changed")
    work.commit()
    assert check(work, branch="tidy-up", author="KitheK") == 0


def test_an_unknown_issue_fails_and_ids_are_read_whole(work):
    assert check(work, branch="issue/E9-9") == 1
    assert check(work, branch="issue/E0-11") == 1
    assert check(work, branch="claude/issue-E0-1-tidy") == 0


def test_the_builder_app_cannot_take_a_session_only_or_finished_issue(work):
    assert check(work, branch="issue/E0-3", author="KitheK") == 0
    assert check(work, branch="issue/E0-3", author=APP) == 1
    work.git("switch", "-q", "main")
    work.data["issues"][0] |= {"status": "done", "passes": True}
    work.write_map(work.data)
    work.commit()
    assert check(work, branch="issue/E0-1", author=APP) == 1


def test_a_main_without_a_map_fails(repo, capsys):
    repo.commit("Empty")
    repo.git("branch", "work")
    assert check(repo) == 1
    assert "no issue_map.json" in capsys.readouterr().out


def test_an_issue_may_update_the_decisions_of_its_own_lane_only():
    one = issue("E0-1", lane="visits")
    changed = ["lanes/visits/AGENTS.md", "lanes/records/AGENTS.md", "lanes/visits/checks.json"]
    assert scope.outside(changed, one) == changed[1:]
