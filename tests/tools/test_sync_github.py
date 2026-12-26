import copy
import json

import pytest
from conftest import make_issue as issue
from conftest import make_map as mapof

from tools import issue_map as im
from tools import sync_github as sg


class FakeGitHub:
    """Holds issues and labels in memory, and answers like GitHub does."""

    def __init__(self, issues=(), labels=()):
        self.issues = [self.shape(**i) for i in issues]
        self.labels = list(labels)
        self.writes = []
        self.fail_after = None

    @staticmethod
    def shape(number, title="Old title", body="", labels=(), state="open", pull_request=False,
              author_association="OWNER", user="KitheK", kind="User"):
        out = {"number": number, "title": title, "body": body, "state": state,
               "labels": [{"name": n} for n in labels],
               "author_association": author_association, "user": {"login": user, "type": kind}}
        return out | ({"pull_request": {}} if pull_request else {})

    def list(self, path):
        return copy.deepcopy(self.labels if path.startswith("labels") else self.issues)

    def call(self, method, path, payload):
        if self.fail_after is not None and len(self.writes) >= self.fail_after:
            raise SystemExit("GitHub stopped answering")
        self.writes.append((method, path, payload))
        if path == "labels":
            self.labels.append(payload)
            return payload
        if path.startswith("labels/"):
            return payload
        if method == "POST":
            new = self.shape(max([i["number"] for i in self.issues], default=0) + 1,
                             payload["title"], payload["body"], payload["labels"])
            self.issues.append(new)
            return new
        found = next(i for i in self.issues if i["number"] == int(path.split("/")[1]))
        found |= {k: v for k, v in payload.items() if k != "labels"}
        if "labels" in payload:
            found["labels"] = [{"name": n} for n in payload["labels"]]
        return found

    def titles(self):
        return {i["number"]: i["title"] for i in self.issues}


def like_mediflow():
    """GitHub as it stands: 24 issues, 4 of them closed, and 5 pull requests."""
    return FakeGitHub(
        [{"number": n, "title": f"Old {n}", "state": "closed" if n < 5 else "open"}
         for n in range(1, 25)]
        + [{"number": n, "title": f"PR {n}", "pull_request": True} for n in range(25, 30)])


def test_the_real_map_renames_20_and_creates_82():
    gh, data = like_mediflow(), im.load(im.DEFAULT_MAP)
    result = sg.sync(gh, data)
    assert (len(result.renamed), len(result.created)) == (20, 82)
    assert sorted(result.renamed) == list(range(5, 25))
    titles = gh.titles()
    for i in data["issues"]:
        wanted = f"[{i['id']}] {i['title']}"
        assert list(titles.values()).count(wanted) == 1
        if i["replaces"]:
            assert titles[i["replaces"]] == wanted
    assert all(titles[n] == f"Old {n}" for n in range(1, 5))
    assert all(titles[n] == f"PR {n}" for n in range(25, 30))


def test_a_second_run_changes_nothing():
    gh, data = like_mediflow(), im.load(im.DEFAULT_MAP)
    sg.sync(gh, data)
    gh.writes.clear()
    result = sg.sync(gh, data)
    assert gh.writes == []
    assert (result.renamed, result.created) == ([], [])


@pytest.mark.parametrize("stopped_after", [1, 40, 60, 110])
def test_a_run_that_was_cut_short_can_be_repeated_without_copies(stopped_after):
    gh, data = like_mediflow(), im.load(im.DEFAULT_MAP)
    gh.fail_after = stopped_after
    with pytest.raises(SystemExit):
        sg.sync(gh, data)
    gh.fail_after = None
    sg.sync(gh, data)
    assert len(gh.issues) == 29 + 82
    assert len(set(gh.titles().values())) == 29 + 82


def test_a_dry_run_writes_nothing_and_reports_the_same_counts(capsys):
    gh = like_mediflow()
    result = sg.sync(gh, im.load(im.DEFAULT_MAP), dry=True)
    assert gh.writes == []
    assert (len(result.renamed), len(result.created)) == (20, 82)
    out = capsys.readouterr().out
    assert "rename #5: Old 5 -> [E8-2] Set the colours, lettering and spacing once" in out
    assert "20 to rename, 82 to create" in out


def test_an_issue_renamed_by_hand_is_still_found_by_its_mark():
    gh, data = FakeGitHub(), mapof(issue("E0-1"))
    sg.sync(gh, data)
    gh.issues[0]["title"] = "Something else"
    sg.sync(gh, data)
    assert gh.titles() == {1: "[E0-1] Title of E0-1"}


def test_an_issue_whose_text_was_cleared_is_still_found_by_its_title():
    gh, data = FakeGitHub(), mapof(issue("E0-1"))
    sg.sync(gh, data)
    gh.issues[0]["body"] = None
    sg.sync(gh, data)
    assert len(gh.issues) == 1 and "mediflow-issue-id: E0-1" in gh.issues[0]["body"]


def test_two_issues_claiming_one_id_stop_the_sync_before_any_change():
    gh = FakeGitHub([{"number": 1, "title": "[E0-1] a"}, {"number": 2, "title": "[E0-1] b"}])
    with pytest.raises(SystemExit, match="#1.*#2"):
        sg.sync(gh, mapof(issue("E0-1")))
    assert gh.writes == []


def test_an_id_claimed_by_an_issue_other_than_the_one_it_replaces_stops_the_sync():
    gh = FakeGitHub([{"number": 5}, {"number": 6, "title": "[E0-1] a"}])
    with pytest.raises(SystemExit, match="#5.*#6"):
        sg.sync(gh, mapof(issue("E0-1", replaces=5)))
    assert gh.writes == []


def test_a_replaced_issue_that_is_missing_or_a_pull_request_stops_the_sync():
    for gh in (FakeGitHub(), FakeGitHub([{"number": 5, "pull_request": True}])):
        with pytest.raises(SystemExit, match="#5"):
            sg.sync(gh, mapof(issue("E0-1", replaces=5)))
        assert gh.writes == []


def test_a_stranger_cannot_plant_an_issue_for_the_sync_to_adopt():
    """The repository is public, so anyone can open an issue with any title."""
    gh = FakeGitHub([{"number": 1, "title": "[E0-1] mine", "user": "stranger",
                      "body": "<!-- mediflow-issue-id: E0-1 -->", "author_association": "NONE"}])
    sg.sync(gh, mapof(issue("E0-1")))
    assert gh.titles() == {1: "[E0-1] mine", 2: "[E0-1] Title of E0-1"}


def test_issues_the_workflow_made_are_recognised():
    gh = FakeGitHub([{"number": 1, "title": "[E0-1] x", "user": "github-actions[bot]",
                      "kind": "Bot", "author_association": "NONE"}])
    sg.sync(gh, mapof(issue("E0-1")))
    assert len(gh.issues) == 1


def test_labels_people_added_are_kept_and_old_status_labels_go():
    gh = FakeGitHub([{"number": 1, "title": "[E0-1] x",
                      "labels": ["security", "needs-you", "status:todo", "size:L"]}])
    sg.sync(gh, mapof(issue("E0-1", status="review")))
    names = {label["name"] for label in gh.issues[0]["labels"]}
    assert names == {"security", "needs-you", "status:review", "size:S", "lane:polish"}


def test_a_finished_issue_is_closed_and_a_closed_one_is_never_reopened():
    gh = FakeGitHub([{"number": 1, "title": "[E0-1] x"},
                     {"number": 2, "title": "[E0-2] x", "state": "closed"}])
    sg.sync(gh, mapof(issue("E0-1", status="done", passes=True), issue("E0-2")))
    assert [i["state"] for i in gh.issues] == ["closed", "closed"]


def test_the_text_links_what_is_needed_first_and_lists_every_check():
    index = im.by_id(mapof(issue("E0-1"), issue("E0-2", ["E0-1"])))
    body = sg.render_body(index["E0-2"], index, {"E0-1": 41})
    for words in ("What E0-2 does.", "#41", "`app/E0-2/**`", "- [ ] `python -c 'pass'`",
                  "- [ ] It works", "<!-- mediflow-issue-id: E0-2 -->"):
        assert words in body


def test_every_label_an_issue_uses_is_defined():
    wanted = json.loads(sg.LABELS.read_text(encoding="utf-8"))
    names = {label["name"] for label in wanted}
    assert len(names) == len(wanted)
    assert all(len(label["description"]) <= 100 for label in wanted)
    for i in im.load(im.DEFAULT_MAP)["issues"]:
        for status in im.STATUSES:
            assert set(sg.labels_of(i | {"status": status})) <= names
