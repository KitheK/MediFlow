import copy

import pytest
from conftest import CO_AUTHOR
from conftest import make_issue as issue
from conftest import make_map as mapof

from tools import publish


class FakeGitHub:
    repo = "o/r"

    def __init__(self, closed=(), branch="issue/E0-1"):
        self.closed, self.branch, self.sent = closed, branch, []

    def list(self, path):
        assert path == "pulls?state=closed"
        return [{"head": {"sha": sha, "repo": {"full_name": "o/r"}}} for sha in self.closed]

    def run(self, method, path, payload=None):
        if method == "GET":
            assert path == "pulls/12"
            return {"head": {"ref": self.branch}, "body": "Part of #9\n\nIt works."}
        self.sent.append((method, path, payload))
        return {"number": 50, "html_url": "https://pr"}


@pytest.fixture
def work(repo, tmp_path):
    repo.data = mapof(issue("E0-1"), issue("E0-2"))
    repo.write_map(repo.data)
    repo.commit("Start")
    repo.git("init", "-q", "--bare", str(tmp_path / "origin.git"))
    repo.git("remote", "add", "origin", str(tmp_path / "origin.git"))
    repo.git("push", "-q", "origin", "main")
    repo.git("fetch", "-q", "origin")
    repo.parent = repo.git("rev-parse", "HEAD")
    repo.out = tmp_path / "out"
    repo.out.mkdir()
    return repo


def pack(work, summary="It works."):
    work.git("checkout", "-q", "-B", "packed")
    work.commit("whatever the agent wrote", trailer=False)
    work.git("bundle", "create", str(work.out / "work.bundle"), "packed", "--not", "main")
    work.git("checkout", "-q", "main")
    if summary:
        (work.out / "summary.md").write_text(summary, encoding="utf-8")


def send(work, task="build", parent=None, **answers):
    gh = FakeGitHub(**answers)
    code = publish.publish(gh, work.path, work.out, work.data["issues"][0], 12, task,
                           parent or work.parent)
    return gh, code


def test_new_work_becomes_one_commit_and_a_ready_pull_request(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    gh, code = send(work)
    assert code == 0
    commit = work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[0]
    assert work.git("rev-parse", f"{commit}^") == work.parent
    message = work.git("log", "-1", "--format=%an%n%B", commit)
    assert message.startswith("mediflow-builder[bot]\nE0-1: Title of E0-1")
    assert message.endswith(CO_AUTHOR) and "whatever" not in message
    method, path, payload = gh.sent[0]
    assert (method, path) == ("POST", "pulls")
    assert payload["body"].startswith("Part of #12") and "It works." in payload["body"]
    assert payload["base"] == "main" and payload["draft"] is False


def test_work_without_a_pull_request_keeps_its_branch_and_goes_to_kithe(work):
    class Refuses(FakeGitHub):
        def run(self, method, path, payload=None):
            if path == "pulls":
                raise SystemExit("GitHub is down")
            return super().run(method, path, payload)

    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    gh = Refuses()
    with pytest.raises(SystemExit):
        publish.publish(gh, work.path, work.out, work.data["issues"][0], 12, "build", work.parent)
    assert remote(work) not in ([], [work.parent])
    assert ("POST", "issues/12/labels", {"labels": ["needs-you"]}) in gh.sent
    assert "issue/E0-1" in gh.sent[0][2]["body"]


def remote(work):
    return work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[:1]


def test_a_branch_someone_made_during_the_run_is_not_taken_over(work):
    work.git("push", "-q", "origin", "main:refs/heads/issue/E0-1")
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    gh, code = send(work)
    assert code == 1 and gh.sent == [] and remote(work) == [work.parent]


def test_a_fix_stops_if_the_pull_request_moved_during_the_run(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.git("push", "-q", "--force", "origin", "main:refs/heads/issue/E0-1")
    work.git("checkout", "-q", first)
    work.write("app/E0-1/new.py", "x = 2\n")
    pack(work)
    assert send(work, "fix", first)[1] == 1 and remote(work) == [work.parent]


def test_the_next_part_gets_a_new_branch_when_the_last_one_stays(work):
    work.git("push", "-q", "origin", "main:refs/heads/issue/E0-1", "main:refs/heads/issue/E0-1-part2")
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    gh, code = send(work, closed=[work.parent])
    assert code == 0 and remote(work) == [work.parent]
    assert gh.sent[0][2]["head"] == "issue/E0-1-part3"
    assert work.git("ls-remote", "origin", "refs/heads/issue/E0-1-part3")


def test_a_fix_goes_to_the_branch_of_its_own_pull_request(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.git("push", "-q", "origin", f"{first}:refs/heads/issue/E0-1-part2")
    work.git("checkout", "-q", first)
    work.write("app/E0-1/new.py", "x = 2\n")
    pack(work)
    assert send(work, "fix", first, branch="issue/E0-1-part2")[1] == 0
    assert remote(work) == [first]
    second = work.git("ls-remote", "origin", "refs/heads/issue/E0-1-part2").split()[0]
    assert work.git("rev-parse", f"{second}^") == first


def test_only_finished_work_closes_its_issue(work):
    done = copy.deepcopy(work.data)
    done["issues"][0] |= {"status": "done", "passes": True}
    work.write_map(done)
    pack(work)
    gh, code = send(work)
    assert code == 0 and gh.sent[0][2]["body"].startswith("Closes #12")


def test_work_that_is_too_large_to_review_is_never_pushed(work):
    work.write("app/E0-1/new.py", "x = 1\n" * 401)
    pack(work)
    gh, code = send(work)
    assert code == 1 and gh.sent == [] and remote(work) == []


def test_work_outside_the_issue_is_never_pushed(work):
    work.write("app/E0-2/other.py", "x = 1\n")
    pack(work)
    gh, code = send(work)
    assert code == 1 and gh.sent == []
    assert work.git("ls-remote", "origin", "refs/heads/issue/E0-1") == ""


def test_an_issue_may_mark_itself_as_finished_but_no_other(work):
    data = copy.deepcopy(work.data)
    data["issues"][1] |= {"status": "done", "passes": True}
    work.write_map(data)
    pack(work)
    assert send(work)[1] == 1 and remote(work) == []


@pytest.mark.parametrize("name", [
    ".github/workflows/x.yml", "tools/x.py", "lanes/polish/checks.json", "AGENTS.md"])
def test_the_loop_s_own_rules_are_out_of_reach_even_if_the_issue_lists_them(work, name):
    work.data["issues"][0]["files_allowed"].append(name)
    work.write_map(work.data)
    work.commit("Allow it")
    work.git("push", "-q", "origin", "main")
    work.git("fetch", "-q", "origin")
    work.write(name, "x\n")
    pack(work)
    assert send(work, parent=work.git("rev-parse", "main"))[1] == 1


def test_no_change_is_a_failure(work):
    pack(work)
    assert send(work)[1] == 1 and remote(work) == []


def test_a_leftover_conflict_marker_is_refused(work):
    work.write("app/E0-1/new.py", "<<<<<<< HEAD\nx = 1\n=======\nx = 2\n>>>>>>> main\n")
    pack(work)
    assert send(work)[1] == 1 and remote(work) == []


def test_a_fix_goes_on_top_of_the_pull_request_and_opens_no_second_one(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[0]
    work.git("checkout", "-q", first)
    work.write("app/E0-1/new.py", "x = 2\n")
    pack(work)
    gh, code = send(work, "fix", first)
    second = work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[0]
    assert code == 0 and work.git("rev-parse", f"{second}^") == first
    assert not [x for x in gh.sent if x[1] == "pulls"]


@pytest.mark.parametrize("finished", [True, False])
def test_a_fix_that_finishes_the_issue_makes_its_pull_request_close_it(work, finished):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.git("checkout", "-q", first)
    work.write("app/E0-1/new.py", "x = 2\n")
    if finished:
        done = copy.deepcopy(work.data)
        done["issues"][0] |= {"passes": True, "status": "done"}
        work.write_map(done)
    pack(work)
    gh, code = send(work, "fix", first)
    changed = [payload for method, path, payload in gh.sent if method == "PATCH"]
    assert code == 0
    assert changed == ([{"body": "Closes #9\n\nIt works."}] if finished else [])


def test_a_repaired_conflict_keeps_both_parents(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[0]
    work.write("README.md", "newer\n")
    work.commit("Newer main")
    work.git("push", "-q", "origin", "main")
    work.git("fetch", "-q", "origin")
    work.git("checkout", "-q", first)
    work.git("merge", "-q", "main")
    pack(work)
    assert send(work, "merge", first)[1] == 0
    merged = work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[0]
    assert work.git("log", "-1", "--format=%P", merged).split() == [
        first, work.git("rev-parse", "main")]


@pytest.mark.parametrize("how", ["merge", "rebase"])
def test_a_fix_may_bring_in_main_and_still_adds_to_the_pull_request(work, how):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.write("app/E0-2/other.py", "y = 1\n")
    work.commit("Something else")
    work.git("push", "-q", "origin", "main")
    work.git("fetch", "-q", "origin")
    work.git("checkout", "-q", "--detach", first)
    work.git(how, "-q", "main")
    work.write("app/E0-1/new.py", "x = 2\n")
    pack(work)
    assert send(work, "fix", first)[1] == 0
    fixed = remote(work)[0]
    assert work.git("log", "-1", "--format=%P", fixed).split() == [
        first, work.git("rev-parse", "main")]
    assert work.git("show", f"{fixed}:app/E0-1/new.py") == "x = 2"
    assert work.git("show", f"{fixed}:app/E0-2/other.py") == "y = 1"


def test_a_fix_that_took_main_but_dropped_the_pull_request_is_refused(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.write("app/E0-2/other.py", "y = 1\n")
    work.commit("Something else")
    work.git("push", "-q", "origin", "main")
    work.git("fetch", "-q", "origin")
    work.write("app/E0-1/another.py", "z = 1\n")
    pack(work)
    for task in ("fix", "merge"):
        assert send(work, task, first)[1] == 1 and remote(work) == [first]


def test_a_rebase_that_dropped_an_earlier_fix_with_main_in_it_is_refused(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    for number in (1, 2):
        work.write(f"app/E0-2/other{number}.py", "y = 1\n")
        work.commit("Something else")
        work.git("push", "-q", "origin", "main")
        work.git("fetch", "-q", "origin")
        work.git("checkout", "-q", "--detach", first)
        work.git(("merge", "rebase")[number - 1], "-q", "main")
        work.write(f"app/E0-1/fix{number}.py", "z = 1\n")
        pack(work)
        assert send(work, "fix", first)[1] == number - 1
        assert (remote(work) == [first]) == (number == 2)
        first = remote(work)[0]


def test_a_fix_moved_onto_an_older_main_is_refused(work):
    older = work.parent
    work.write("app/E0-1/earlier.py", "y = 1\n")
    work.commit("Something else")
    work.git("push", "-q", "origin", "main")
    work.git("fetch", "-q", "origin")
    work.parent = work.git("rev-parse", "main")
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.git("checkout", "-q", "--detach", first)
    work.git("rebase", "-q", "--onto", older, "main")
    work.write("app/E0-1/new.py", "x = 2\n")
    pack(work)
    assert send(work, "fix", first)[1] == 1 and remote(work) == [first]


def test_a_fix_that_left_the_pull_request_s_branch_is_refused(work):
    work.write("app/E0-1/old.py", "x = 1\n")
    pack(work)
    send(work)
    first = remote(work)[0]
    work.write("app/E0-1/new.py", "x = 2\n")
    pack(work)
    assert send(work, "fix", first)[1] == 1 and remote(work) == [first]


def test_a_repair_that_never_took_in_main_is_refused(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    send(work)
    first = work.git("ls-remote", "origin", "refs/heads/issue/E0-1").split()[0]
    assert send(work, "merge", first)[1] == 1 and remote(work) == [first]


def test_a_question_goes_to_kithe_and_nothing_is_pushed(work):
    work.write("app/E0-1/new.py", "x = 1\n")
    pack(work)
    (work.out / "question.md").write_text("Which one, @KitheK?", encoding="utf-8")
    gh, code = send(work)
    assert code == 0
    assert [path for _, path, _ in gh.sent] == ["issues/12/comments", "issues/12/labels"]
    assert "@KitheK" not in gh.sent[0][2]["body"]
