import re
from pathlib import Path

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
    for command in ("rustup toolchain install", "docker pull --quiet postgres:18"):
        assert agent.index("git switch") < agent.index(command) < agent.index("claude -p")


def test_nothing_claude_runs_or_reads_can_see_its_token():
    agent = job("agent")
    assert 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: "1"' in agent
    assert re.search(r'--disallowedTools "[^"]*Read\(//proc/\*\*\)', agent)


def test_the_job_that_pushes_runs_no_ai():
    publish = job("publish")
    assert "BUILDER_APP_PRIVATE_KEY" in publish and "CLAUDE" not in publish
    assert "claude-code-action" not in publish and "tools.publish" in publish


def test_nothing_ever_merges():
    assert not re.search(r"pr merge|auto-merge|/merge\b|enablePullRequestAutoMerge", BUILD)


def test_a_denial_and_a_merge_both_wake_the_loop():
    assert 'workflows: ["Cursor review", CI]' in BUILD and "schedule:" in BUILD


def test_actions_are_pinned_and_no_outside_text_reaches_a_command():
    assert all(re.search(r"@[0-9a-f]{40}$", u) for u in re.findall(r"\buses: (\S+)", BUILD))
    for block in re.findall(r"run: \|\n((?: {10,}.*\n|\n)+)", BUILD):
        assert "${{" not in block
    assert not re.search(r"run: .*\$\{\{", BUILD)
