import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
BUILD = (ROOT / ".github/workflows/build.yml").read_text(encoding="utf-8")


def job(name, text=BUILD):
    return re.search(rf"^  {name}:\n(.*?)(?=^  \w+:\n|\Z)", text, re.S | re.M).group(1)


def test_the_builder_that_runs_ai_can_only_read():
    agent = job("agent")
    assert "CLAUDE_CODE_OAUTH_TOKEN" in agent and ": write" not in agent
    assert "BUILDER_APP_PRIVATE_KEY" not in agent


def test_the_run_checks_the_limit_and_fetches_the_exact_commit_it_works_on():
    assert "MAX_RUNS_PER_DAY" in job("start") and "MAX_LANES" in job("start")
    agent = job("agent")
    assert agent.index('git fetch --quiet origin "$PARENT"') < agent.index("git switch")


def test_the_builder_s_rules_are_copied_from_main_before_the_pull_request_is_opened():
    agent = job("agent")
    assert agent.index("cp --parents") < agent.index("git switch")
    assert "--setting-sources user" in agent
    prompt = (ROOT / "tools/build-prompt.md").read_text(encoding="utf-8")
    assert ".loop/rules/AGENTS.md" in prompt
    assert "check_size" in prompt


def test_the_builder_is_told_every_path_it_may_not_publish():
    prompt = (ROOT / "tools/build-prompt.md").read_text(encoding="utf-8")
    for path in (".github/", "tools/", "tests/tools/", "checks.json", "router.json",
                 "`AGENTS.md`", "`CLAUDE.md`"):
        assert path in prompt.split("Never edit")[1].split("Never set")[0]


def test_what_the_builder_needs_is_installed_before_claude_starts():
    agent = job("agent")
    assert agent.index("git switch") < agent.index("rustup toolchain install") < agent.index("claude -p")


def test_the_test_database_is_started_by_main_s_code_because_the_shell_has_no_docker():
    agent = job("agent")
    assert agent.index("run: make db\n") < agent.index("git switch")
    assert agent.count('DB_READY: "1"') == agent.count("claude -p")
    assert "DB_READY" not in agent[:agent.index("git switch")]


def test_web_packages_are_installed_by_main_s_code_because_the_shell_may_not_write_them():
    agent = job("agent")
    install = agent.split("- name: Install the web packages")[1].split("- name:")[0]
    assert agent.index(install) < agent.index("git switch")
    store = 'echo "pnpm_config_store_dir=$HOME/.local/share/pnpm/store" >> "$GITHUB_ENV"'
    assert install.index(store) < install.index("export pnpm_config_store_dir=") < install.index("make web-install")
    probe = agent.split("cat > .loop/check-shell.sh")[1].split("claude -p")[0]
    assert "if make web-install > .loop/web.log 2>&1; then echo web; fi" in probe
    assert "for need in database home network; do" in agent


def test_a_web_issue_stops_before_the_work_if_the_packages_do_not_install():
    step = job("agent").split("claude -p")[1]
    check = step.split("if ! grep -qx web .loop/shell.txt; then")[1].split("- name: Work")[0]
    assert "tail -n 30 .loop/web.log" in check
    pattern = re.search(r"grep -qE '([^']+)' .loop/issue.json", check)[1]
    issues = {i["id"]: i for i in json.loads((ROOT / "issue_map.json").read_text(encoding="utf-8"))["issues"]}
    assert re.search(pattern, json.dumps(issues["E8-2"], indent=1))
    assert not re.search(pattern, json.dumps(issues["E1-3"], indent=1))
    assert check.index("grep -qE") < check.index("exit 1") < check.index("::warning::")


def test_a_fix_finishes_the_issue_too():
    prompt = (ROOT / "tools/build-prompt.md").read_text(encoding="utf-8")
    fix = prompt.split("- **fix:**")[1].split("- **merge:**")[0]
    assert "python3 tools/issue_map.py complete <ID>" in fix


def test_the_builder_stops_before_the_work_if_its_shell_does_not_start():
    agent = job("agent")
    packages = agent.index("apt-get install --yes --no-install-recommends bubblewrap socat")
    allowed = agent.index("sysctl --write kernel.apparmor_restrict_unprivileged_userns=0")
    check = agent.index("- name: Check the builder's shell")
    assert max(packages, allowed) < check < agent.index("- name: Work")
    step = agent[check:agent.index("- name: Work")]
    assert 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: "1"' in step
    assert '--allowedTools "Bash(bash .loop/check-shell.sh)"' in step
    assert step.index("rm -f .loop/shell.txt") < step.index("claude -p")
    assert "grep -qx shell .loop/shell.txt" in step and "grep -qx token .loop/shell.txt" in step


def test_nothing_claude_runs_or_reads_can_see_its_token():
    agent = job("agent")
    assert agent.count('CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: "1"') == agent.count("claude -p")
    hidden = re.findall(r'--disallowedTools "[^"]*Read\(//proc/\*\*\)', agent)
    assert len(hidden) == agent.count("claude -p") == 2


def test_a_missing_or_broken_token_is_named_before_claude_starts():
    agent = job("agent")
    for message in ("CLAUDE_CODE_OAUTH_TOKEN is not set", "CLAUDE_CODE_OAUTH_TOKEN has a space or line break"):
        assert agent.index(message) < agent.index("claude -p")


def test_the_job_that_pushes_runs_no_ai():
    publish = job("publish")
    assert "BUILDER_APP_PRIVATE_KEY" in publish and "CLAUDE" not in publish
    assert "claude-code-action" not in publish and "tools.publish" in publish


def test_only_the_merge_job_can_merge_and_it_runs_no_ai_and_no_new_code():
    merging = job("merge")
    assert "python3 -m tools.merge" in merging and "contents: write" in merging
    assert "CLAUDE" not in merging and "secrets." not in merging and "ref: main" in merging
    assert "github.ref == 'refs/heads/main'" in merging and "checks: read" in merging
    assert "!inputs.issue" in merging and "vars.AUTO_MERGE" in merging
    assert BUILD.count("tools.merge") == 1 and BUILD.count("contents: write") == 2
    assert "permission-contents: write" in job("publish")


def test_a_denial_and_a_merge_both_wake_the_loop():
    assert 'workflows: ["Cursor review", CI]' in BUILD and "schedule:" in BUILD


@pytest.mark.parametrize("name, last", [("ci", "ci"), ("review", "decide")])
def test_a_run_that_a_workflow_started_wakes_the_loop_itself(name, last):
    text = (ROOT / f".github/workflows/{name}.yml").read_text(encoding="utf-8")
    waking = job("wake", text)
    assert f"needs: {last}\n" in waking and "gh workflow run build.yml" in waking
    assert "always() && github.event_name == 'workflow_dispatch'" in waking
    assert "actions: write" in waking and waking.count(": write") == 1
    assert "checkout" not in waking and "secrets." not in waking


def test_actions_are_pinned_and_no_outside_text_reaches_a_command():
    assert all(re.search(r"@[0-9a-f]{40}$", u) for u in re.findall(r"\buses: (\S+)", BUILD))
    for block in re.findall(r"run: \|\n((?: {10,}.*\n|\n)+)", BUILD):
        assert "${{" not in block
    assert not re.search(r"run: .*\$\{\{", BUILD)
