import subprocess
from pathlib import Path

from conftest import CO_AUTHOR

from tools import check_commits

HOOKS = Path(__file__).resolve().parents[2] / "tools" / "hooks"


def check(repo):
    return check_commits.main(["--repo", str(repo.path), "--base", "main", "--head", "work"])


def branch(repo):
    repo.commit("Before the rule", trailer=False)
    repo.git("switch", "-q", "-c", "work")


def test_a_commit_without_the_co_author_line_fails(repo, capsys):
    branch(repo)
    repo.commit("Good one")
    assert check(repo) == 0
    repo.commit("Forgot the line", trailer=False)
    repo.commit("Good again")
    assert check(repo) == 1
    assert "Forgot the line" in capsys.readouterr().out


def test_the_line_must_end_the_message_and_name_kithe(repo):
    branch(repo)
    repo.commit(f"Mentions it early\n\n{CO_AUTHOR}\n\nThen says more", trailer=False)
    assert check(repo) == 1


def test_another_co_author_is_not_enough(repo):
    branch(repo)
    repo.commit("Someone else\n\nCo-authored-by: A <a@example.test>", trailer=False)
    assert check(repo) == 1


def test_github_s_own_merge_commits_are_left_out(repo):
    branch(repo)
    repo.commit("Good one")
    repo.git("switch", "-q", "main")
    repo.commit("More on main", trailer=False)
    repo.git("switch", "-q", "work")
    repo.git("merge", "-q", "--no-ff", "-m", "Merge main", "main")
    assert check(repo) == 0


def test_the_hook_adds_the_line_once(repo):
    repo.git("config", "core.hooksPath", HOOKS.as_posix())
    for message in ("Plain", f"Has it\n\n{CO_AUTHOR}"):
        repo.commit(message, trailer=False)
        assert repo.git("log", "-1", "--format=%B").count(CO_AUTHOR) == 1


def test_the_hook_keeps_unix_line_ends_everywhere():
    """Windows would otherwise check it out in a form that git can't run."""
    found = subprocess.run(["git", "check-attr", "eol", "--", "tools/hooks/commit-msg"],
                           cwd=HOOKS.parents[1], capture_output=True, text=True).stdout
    assert found.strip().endswith("eol: lf")
