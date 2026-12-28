import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
needs_make = pytest.mark.skipif(not shutil.which("make"), reason="make is not installed")


def plan(target, cwd=ROOT):
    run = subprocess.run(["make", "-n", target], cwd=cwd, capture_output=True, text=True)
    assert run.returncode == 0, run.stderr
    return run.stdout


def test_the_makefile_only_includes_the_area_files():
    lines = (ROOT / "Makefile").read_text(encoding="utf-8").splitlines()
    assert [x for x in lines if x.strip() and not x.startswith("#")] == [
        "include $(sort $(wildcard make/*.mk))"]


def server_folder():
    text = (ROOT / "make/server.mk").read_text(encoding="utf-8")
    return re.escape(re.search(r"^SERVER := (\S+)$", text, re.M)[1])


@needs_make
def test_make_test_runs_every_area():
    commands = plan("test")
    for words in ("pytest tests/tools", "tools.check_docs", "--recursive test", "cargo test"):
        assert words in commands
    assert re.search(rf"cd {server_folder()} && .*-m pytest", commands)


@needs_make
def test_a_database_that_already_runs_needs_no_docker(monkeypatch):
    monkeypatch.delenv("DB_READY", raising=False)
    assert "docker" in plan("db")
    monkeypatch.setenv("DB_READY", "1")
    assert "docker" not in plan("db")


@needs_make
def test_a_new_area_joins_by_adding_one_file(tmp_path):
    shutil.copy(ROOT / "Makefile", tmp_path)
    shutil.copytree(ROOT / "make", tmp_path / "make")
    (tmp_path / "tools").mkdir()
    shutil.copy(ROOT / "tools/requirements-dev.txt", tmp_path / "tools")
    (tmp_path / "make/rust.mk").write_text("test: rust-test\nrust-test:\n\tcargo test\n")
    commands = plan("test", tmp_path)
    assert "cargo test" in commands
    assert not re.search(rf"--recursive test|cd {server_folder()}", commands)


@needs_make
@pytest.mark.parametrize("target", [
    "server-start", "server-admin", "server-upgrade", "web-start", "web-build", "hooks", "size",
    "help"])
def test_everyday_commands_exist(target):
    plan(target)


def test_help_names_the_checks_of_every_area():
    text = (ROOT / "make/_base.mk").read_text(encoding="utf-8")
    for target in ("server-test", "web-test", "tools-test", "contracts-check",
                   "contracts-fake", "rust-test", "db"):
        assert f'"make {target} ' in text
