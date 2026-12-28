SERVER := legacy/python-api

ifneq ($(wildcard $(SERVER)/requirements.txt),)
.PHONY: server-install server-admin server-upgrade server-start server-test server-test-sqlite server-test-postgres parity-legacy parity-legacy-record

SERVER_TEST_DB ?= postgresql+psycopg://postgres@127.0.0.1:55432/mediflow_server_test

SERVER_VENV := $(VENVS)/server
SERVER_PY := "$(SERVER_VENV)/$(VENV_BIN)/python"
SERVER_READY := .venv/server.ready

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
server-test: server-test-sqlite server-test-postgres

server-test-sqlite: server-install
	cd $(SERVER) && env -u TEST_DATABASE_URL $(SERVER_PY) -m pytest -q

server-test-postgres: server-install
	$(MAKE) db
	cd $(SERVER) && TEST_DATABASE_URL="$(SERVER_TEST_DB)" $(SERVER_PY) -m pytest -q
parity-legacy: server-install
	cd $(SERVER) && env -u TEST_DATABASE_URL $(SERVER_PY) -m pytest -q tests/test_parity_cases.py

parity-legacy-record: server-install
	cd $(SERVER) && env -u TEST_DATABASE_URL PARITY_RECORD=1 $(SERVER_PY) -m pytest -q tests/test_parity_cases.py
endif
