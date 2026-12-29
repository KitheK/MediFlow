import json
import re
import sys
from pathlib import Path

import pytest

from tools import lanes

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")


def check(name, *when, **fields):
    return {"name": name, "when": list(when), "run": f"run {name}"} | fields


def router():
    return {
        "lanes": {"visits": {"name": "Visits"}, "records": {"name": "Records"}},
        "parts": {
            "worklist": {"lane": "visits", "paths": ["crates/worklist/**"]},
            "patients": {"lane": "records", "paths": ["crates/patients/**"]},
        },
    }


def sets():
    return {
        "visits": {"name": "Visits", "checks": [check("worklist", "crates/worklist/**")]},
        "records": {"name": "Records", "checks": [check("patients", "crates/patients/**")]},
        "together": {"name": "Together", "checks": [
            check("documents", "**/*.md"),
            check("workspace", "Cargo.toml", across=["crates/**"]),
            check("journeys", "tests/journeys/**", also=["crates/**"], exists="make/journeys.mk"),
            check("drill", "infra/**", heavy=True)]},
    }


FILES = ["tests/journeys/j.ts", "crates/worklist/a.rs", "crates/patients/b.rs", "Cargo.toml", "README.md", "infra/x.yml"]


def chosen(changed, files=FILES, everything=False):
    jobs = lanes.select(sets(), router(), changed, files, everything)
    return {job["lane"]: job["checks"] for job in jobs}


def test_a_change_in_one_lane_runs_only_that_lane():
    assert chosen(["crates/worklist/a.rs"]) == {"visits": ["worklist"]}


def test_two_lanes_run_side_by_side_and_their_meeting_point_is_tested_too():
    assert chosen(["crates/worklist/a.rs", "crates/patients/b.rs"]) == {
        "visits": ["worklist"], "records": ["patients"], "together": ["workspace"]}


def test_a_shared_file_runs_the_tests_that_cross_lanes():
    assert chosen(["Cargo.toml"]) == {"together": ["workspace"]}


def test_a_removed_file_still_counts_as_a_change():
    assert chosen(["crates/worklist/gone.rs"]) == {"visits": ["worklist"]}


def test_a_check_waits_until_what_it_needs_exists():
    changed = ["crates/worklist/a.rs"]
    assert "together" not in chosen(changed)
    assert chosen(changed, [*FILES, "make/journeys.mk"])["together"] == ["journeys"]
    assert chosen(["crates/worklist/a.rs"], ["README.md"]) == {}


def test_a_file_no_check_knows_runs_everything_but_the_heavy_drills():
    assert chosen(["surprise.txt"]) == {
        "visits": ["worklist"], "records": ["patients"], "together": ["documents", "workspace"]}


def test_main_runs_everything_but_the_heavy_drills():
    assert chosen([], everything=True) == chosen(["surprise.txt"])


def test_a_heavy_drill_runs_when_its_own_files_change():
    assert chosen(["infra/x.yml"]) == {"together": ["drill"]}


def test_the_same_change_always_gives_the_same_jobs():
    changed = ["crates/worklist/a.rs", "crates/patients/b.rs", "README.md"]
    first = lanes.select(sets(), router(), changed, FILES)
    again = lanes.select(sets(), router(), changed[::-1], FILES[::-1])
    assert json.dumps(first) == json.dumps(again)


def test_a_check_for_another_machine_gets_its_own_job():
    data = sets()
    data["visits"]["checks"].append(
        check("phone", "crates/worklist/**", runner="macos-latest", needs=["node"]))
    jobs = lanes.select(data, router(), ["crates/worklist/a.rs"], FILES)
    assert [(j["runner"], j["checks"], j["node"]) for j in jobs] == [
        ("ubuntu-latest", ["worklist"], False), ("macos-latest", ["phone"], True)]


def test_a_lane_runs_every_check_and_fails_if_one_fails(tmp_path, capfd):
    py = f'"{sys.executable}" -c'
    data = {"visits": {"name": "Visits", "checks": [
        check("bad", "**") | {"run": f'{py} "raise SystemExit(3)"'},
        check("good", "**") | {"run": f'{py} "print(4321)"'}]}}
    assert lanes.run(data, "visits", ["bad", "good"], tmp_path) == 1
    out = capfd.readouterr().out
    assert "4321" in out and "bad: failed" in out and "good: passed" in out
    assert lanes.run(data, "visits", ["good"], tmp_path) == 0


def test_running_a_check_that_does_not_exist_is_refused(tmp_path):
    with pytest.raises(SystemExit):
        lanes.run(sets(), "visits", ["typo"], tmp_path)


def test_a_part_without_a_check_is_reported():
    data = sets()
    data["visits"]["checks"] = []
    assert any("crates/worklist/**" in p for p in lanes.problems(data, router()))
    assert lanes.problems(sets(), router()) == []


@pytest.mark.parametrize("bad", [
    {"name": "worklist", "when": ["x"], "run": "x"}, {"name": "a", "when": [], "run": "x"},
    {"name": "a", "when": ["x"], "run": ""}, {"name": "a", "when": ["x"], "run": "x", "wen": 1},
    {"name": "a", "when": ["x"], "run": "x", "needs": ["cobol"]}])
def test_a_check_written_wrongly_is_reported(bad):
    data = sets()
    data["visits"]["checks"].append(bad)
    assert lanes.problems(data, router())


def test_every_lane_has_its_checks_and_its_decisions():
    data = lanes.load_all(ROOT)
    real = json.loads((ROOT / "router.json").read_text(encoding="utf-8"))
    assert lanes.problems(data, real) == []
    assert set(data) == {*real["lanes"], "together"}
    for lane in data:
        assert (ROOT / "lanes" / lane / "AGENTS.md").is_file()


@pytest.mark.parametrize("path, lane, names", [
    ("backend/app/main.py", "polish", ["server"]),
    ("tools/queue.py", "polish", ["tools"]),
    ("apps/web/src/app/App.tsx", "together", ["web-app"]),
])
def test_todays_code_reaches_the_right_lane(path, lane, names):
    data = lanes.load_all(ROOT)
    real = json.loads((ROOT / "router.json").read_text(encoding="utf-8"))
    jobs = lanes.select(data, real, [path], lanes.tracked(ROOT))
    assert [(j["lane"], j["checks"]) for j in jobs] == [(lane, names)]


@pytest.mark.parametrize("path, lane, name", [
    ("apps/web/src/staff/people/PeopleScreen.tsx", "staff-web", "people"),
    ("apps/web/src/patient/join/JoinPage.tsx", "patient-web", "join"),
])
def test_a_page_is_also_linted_and_built_before_it_merges(path, lane, name):
    data = lanes.load_all(ROOT)
    real = json.loads((ROOT / "router.json").read_text(encoding="utf-8"))
    jobs = lanes.select(data, real, [path], lanes.tracked(ROOT))
    assert {j["lane"]: j["checks"] for j in jobs} == {lane: [name], "together": ["web-code"]}


def test_the_plan_reads_the_change_from_git(repo):
    repo.write("a.txt", "1")
    repo.commit()
    repo.write("b c.txt", "2")
    repo.git("mv", "a.txt", "d.txt")
    repo.commit()
    assert lanes.changed_since(repo.path, "HEAD^1") == ["a.txt", "b c.txt", "d.txt"]


def job(name):
    return re.search(rf"^  {name}:\n(.*?)(?=^  \w+:\n|\Z)", WORKFLOW, re.S | re.M).group(1)


def test_no_ai_and_no_secret_takes_part():
    assert not re.search(r"secrets\.|claude|cursor|openai|API_KEY", WORKFLOW, re.I)
    assert "\npermissions:\n  contents: read\n" in WORKFLOW and ": write" not in (
        WORKFLOW.split("\n  wake:\n")[0])


def test_the_lanes_run_at_once_and_one_failure_does_not_hide_another():
    assert "fail-fast: false" in job("lane") and "max-parallel" not in job("lane")
    assert "needs: plan" in job("lane")


def test_the_final_result_always_reports():
    assert "if: always()" in job("ci")
    assert "needs: [size, plan, lane, screenshots]" in job("ci")


def test_every_action_is_pinned():
    used = re.findall(r"\buses: (\S+)", WORKFLOW)
    assert used and all(re.search(r"@[0-9a-f]{40}$", u) for u in used)
