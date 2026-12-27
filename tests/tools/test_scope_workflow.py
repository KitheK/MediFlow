import re
from pathlib import Path

SCOPE = (Path(__file__).resolve().parents[2] / ".github/workflows/scope.yml").read_text(
    encoding="utf-8")


def test_the_scope_check_runs_main_s_copy_and_none_of_the_pull_request_s_code():
    assert "pull_request_target:" in SCOPE and "\n  pull_request:" not in SCOPE
    assert ": write" not in SCOPE and "secrets." not in SCOPE and "ref:" not in SCOPE
    assert "python3 -m tools.check_files_allowed" in SCOPE
    assert "python3 -m tools.check_commits" in SCOPE


def test_actions_are_pinned_and_no_outside_text_reaches_a_command():
    assert all(re.search(r"@[0-9a-f]{40}$", u) for u in re.findall(r"\buses: (\S+)", SCOPE))
    for block in re.findall(r"run: \|\n((?: {10,}.*\n|\n)+)", SCOPE):
        assert "${{" not in block
    assert not re.search(r"run: .*\$\{\{", SCOPE)
