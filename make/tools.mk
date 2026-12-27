.PHONY: map-check tools-test lane scope size guide hooks

TOOLS_VENV := $(VENVS)/tools
TOOLS_PY := "$(TOOLS_VENV)/$(VENV_BIN)/python"
TOOLS_READY := .venv/tools.ready
BASE ?= origin/main

$(TOOLS_READY): tools/requirements-dev.txt
	$(PY) -m venv "$(TOOLS_VENV)"
	$(TOOLS_PY) -m pip install --quiet -r tools/requirements-dev.txt
	touch $@

test: map-check tools-test
map-check:
	$(PY) tools/issue_map.py validate
	$(PY) -m tools.lanes validate

tools-test: $(TOOLS_READY)
	$(TOOLS_PY) -m pytest tests/tools -q

lane:
	$(PY) -m tools.lanes run $(L)

size:
	$(PY) -m tools.check_size --base $(BASE)

guide:
	$(PY) -m tools.check_guide --base $(BASE)

scope:
	$(PY) -m tools.check_files_allowed --base $(BASE)
	$(PY) -m tools.check_commits --base $(BASE)

hooks:
	git config core.hooksPath tools/hooks
	@echo "every commit now gets the co-author line"
