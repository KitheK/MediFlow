# Shared by the other files here. The name starts with _ so that it is read first.
#
# To add an area, create make/<area>.mk with a line "test: <area>-test" and that target.
# `make test` then runs it, in CI as well. Wrap an area in "ifneq ($(wildcard <file>),)" so that
# it is left out when its folder is not there.
.DEFAULT_GOAL := help
.PHONY: help test

ifeq ($(OS),Windows_NT)
PY ?= python
VENV_BIN := Scripts
else
PY ?= python3
VENV_BIN := bin
endif

# Python packages are installed here, one folder for each area. Git ignores it.
VENVS := $(CURDIR)/.venv

help:
	@echo "make test           run the tests of every area"
	@echo "make server-admin   create the first admin account"
	@echo "make server-start   start the server on port 8000"
	@echo "make server-upgrade bring the database up to date after getting new code"
	@echo "make server-test    test the server"
	@echo "make web-start      start the web app on port 3000"
	@echo "make web-build      build the web app"
	@echo "make web-test       test the web app, and check that it builds"
	@echo "make tools-test     test the issue map, queue and checks"
	@echo "make docs-check     check the links in the documents"
	@echo "make scope          check this branch against its issue"
	@echo "make hooks          add the co-author line to every commit"
