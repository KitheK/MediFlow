import re
from pathlib import Path

import pytest

from tools import check_size

CI = (Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml").read_text(encoding="utf-8")


def lines(count, word="x"):
    return "".join(f"{word} = {n}\n" for n in range(count))


@pytest.fixture
def work(repo):
    repo.write("app/old.py", lines(500, "old"))
    repo.commit("Start")
    repo.git("checkout", "-q", "-b", "change")
    return repo


def check(work):
    work.commit("Change")
    return check_size.main(["--repo", str(work.path), "--base", "main"])


@pytest.mark.parametrize("count, code", [(400, 0), (401, 1)])
def test_code_has_a_limit(work, count, code):
    work.write("app/new.py", lines(count))
    assert check(work) == code


@pytest.mark.parametrize("name", [
    "tests/tools/test_a.py", "crates/a/tests/stub.rs", "contracts/tools/test/a.mjs",
    "apps/web/src/a.test.tsx", "docs/a.md", "README.md"])
def test_tests_and_documents_have_more_room_but_not_endless_room(work, name):
    work.write(name, lines(800))
    assert check(work) == 0
    work.write(name, lines(801))
    assert check(work) == 1


def test_code_tests_and_documents_share_the_larger_limit(work):
    work.write("app/new.py", lines(300))
    work.write("tests/test_new.py", lines(501))
    assert check(work) == 1


def test_removed_lines_count_too(work):
    work.write("app/old.py", lines(99, "old"))
    assert check(work) == 1


@pytest.mark.parametrize("name", ["Cargo.lock", "pnpm-lock.yaml", "a/package-lock.json"])
def test_lock_files_are_not_counted(work, name):
    work.write(name, lines(5000))
    assert check(work) == 0


def test_a_moved_file_counts_only_the_lines_that_changed(work):
    work.git("mv", "app/old.py", "app/moved.py")
    work.write("app/moved.py", lines(500, "old") + lines(10))
    work.commit("Move")
    assert check_size.count(work.path, "main", "HEAD") == (10, 0)


def test_a_deleted_file_is_not_counted(work):
    work.git("rm", "-q", "app/old.py")
    assert check(work) == 0


def test_code_with_test_in_its_name_is_still_code(work):
    work.write("app/latest.py", lines(401))
    assert check(work) == 1


def test_the_message_says_what_to_do(work, capsys):
    work.write("app/new.py", lines(450))
    check(work)
    shown = capsys.readouterr().out
    assert "450 of 400" in shown and "split" in shown.lower()


def test_ci_needs_the_size_check():
    job = re.search(r"^  size:\n(.*?)(?=^  \w)", CI, re.S | re.M).group(1)
    assert 'python3 -m tools.check_size --base "$BASE"' in job
    assert "github.event_name == 'pull_request' && 'HEAD^1' || 'origin/main'" in job
    assert "if: github.ref != 'refs/heads/main'" in job and "fetch-depth: 0" in job
    assert "workflow_dispatch:" in CI
    assert "needs: [size, plan, lane, screenshots]" in CI and 'SIZE: ${{ needs.size.result }}' in CI
    assert '          test "$SIZE" = success || test "$SIZE" = skipped\n' in CI
