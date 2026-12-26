# The Python server
SERVER := backend

ifneq ($(wildcard $(SERVER)/requirements.txt),)
.PHONY: server-install server-admin server-upgrade server-start server-test

SERVER_VENV := $(VENVS)/server
SERVER_PY := "$(SERVER_VENV)/$(VENV_BIN)/python"
SERVER_READY := .venv/server.ready

# Runs again only when the list of packages changes
$(SERVER_READY): $(SERVER)/requirements.txt $(SERVER)/requirements-dev.txt
	$(PY) -m venv "$(SERVER_VENV)"
	$(SERVER_PY) -m pip install --quiet -r $(SERVER)/requirements-dev.txt
	touch $@

server-install: $(SERVER_READY)

server-admin: server-install
	cd $(SERVER) && $(SERVER_PY) -m app.create_admin

server-upgrade: server-install
	cd $(SERVER) && $(SERVER_PY) -m app.upgrade_database

server-start: server-install
	cd $(SERVER) && $(SERVER_PY) -m uvicorn app.main:app --reload --port 8000

test: server-test
server-test: server-install
	cd $(SERVER) && $(SERVER_PY) -m pytest -q
endif
