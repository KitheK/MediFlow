# The issue map, the queue and the checks on pull requests
.PHONY: tools-test scope hooks

TOOLS_VENV := $(VENVS)/tools
TOOLS_PY := "$(TOOLS_VENV)/$(VENV_BIN)/python"
TOOLS_READY := .venv/tools.ready
BASE ?= origin/main

$(TOOLS_READY): tools/requirements-dev.txt
	$(PY) -m venv "$(TOOLS_VENV)"
	$(TOOLS_PY) -m pip install --quiet -r tools/requirements-dev.txt
	touch $@

test: tools-test
tools-test: $(TOOLS_READY)
	$(PY) tools/issue_map.py validate
	$(TOOLS_PY) -m pytest tests/tools -q

scope:
	$(PY) -m tools.check_files_allowed --base $(BASE)
	$(PY) -m tools.check_commits --base $(BASE)

hooks:
	git config core.hooksPath tools/hooks
	@echo "every commit now gets the co-author line"
