import re
from pathlib import Path

import pytest

from tools import check_guide

ROOT = Path(__file__).resolve().parents[2]
CHAPTER = "# Beds\n\n" + "".join(f"## {name}\n\nText.\n\n" for name in check_guide.SECTIONS)


@pytest.fixture
def work(repo):
    repo.write("docs/guide/README.md", "[Beds](beds.md)\n")
    repo.write("docs/guide/beds.md", CHAPTER)
    repo.commit("Start")
    repo.git("switch", "-q", "-c", "work")
    return repo


def check(repo):
    return check_guide.main(["--repo", str(repo.path), "--base", "main"])


def test_code_without_a_word_in_the_guide_is_refused(work, capsys):
    work.write("app.py", "x = 1\n")
    work.commit()
    assert check(work) == 1
    assert "docs/guide" in capsys.readouterr().out


def test_code_described_in_a_chapter_passes(work):
    work.write("app.py", "x = 1\n")
    work.write("docs/guide/beds.md", CHAPTER + "More.\n")
    work.commit()
    assert check(work) == 0


@pytest.mark.parametrize("name", ["tests/test_app.py", "notes.md", "Cargo.lock"])
def test_tests_documents_and_lock_files_need_no_chapter(work, name):
    work.write(name, "x\n")
    work.commit()
    assert check(work) == 0


def test_recording_a_finished_issue_needs_no_chapter_but_its_code_does(work):
    work.write("issue_map.json", "{}\n")
    work.commit()
    assert check(work) == 0
    work.write("app.py", "x = 1\n")
    work.commit()
    assert check(work) == 1


def test_changing_only_the_list_of_chapters_does_not_count(work):
    work.write("app.py", "x = 1\n")
    work.write("docs/guide/README.md", "[Beds](beds.md)\n\nHello.\n")
    work.commit()
    assert check(work) == 1


@pytest.mark.parametrize("text, words", [
    (CHAPTER.replace("## Try it\n", ""), "Try it"),
    (CHAPTER.replace("## What it does\n\nText.\n", "## What it does\n"), "What it does")])
def test_a_chapter_with_a_missing_or_empty_section_is_refused(work, capsys, text, words):
    work.write("docs/guide/beds.md", text)
    work.commit()
    assert check(work) == 1
    assert f"beds.md needs a section '{words}'" in capsys.readouterr().out


def test_a_chapter_that_is_not_listed_is_refused(work, capsys):
    work.write("docs/guide/wards.md", CHAPTER)
    work.commit()
    assert check(work) == 1
    assert "wards.md is not listed" in capsys.readouterr().out


def test_the_real_guide_is_complete():
    assert check_guide.problems(ROOT) == []


def test_ci_runs_the_check_and_the_reviewer_and_builder_know_the_rule():
    ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    size = re.search(r"^  size:\n(.*?)(?=^  \w)", ci, re.S | re.M).group(1)
    assert 'python3 -m tools.check_guide --base "$BASE"' in size
    for name in (".github/review-prompt.md", "tools/build-prompt.md", "AGENTS.md"):
        assert "docs/guide/" in (ROOT / name).read_text(encoding="utf-8")
