.DEFAULT_GOAL := help
.PHONY: help test

ifeq ($(OS),Windows_NT)
PY ?= python
VENV_BIN := Scripts
else
PY ?= python3
VENV_BIN := bin
endif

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
	@echo "make rust-test      test the Rust crates and services"
	@echo "make db             start the test database"
	@echo "make contracts-check check the contracts"
	@echo "make contracts-fake  start a fake server that answers from the contracts"
	@echo "make tools-test     test the issue map, queue and checks"
	@echo "make map-check      check the issue map and the checks of each lane"
	@echo "make lane L=visits  run the checks of one lane"
	@echo "make docs-check     check the links in the documents"
	@echo "make scope          check this branch against its issue"
	@echo "make size           check that this branch is small enough to review"
	@echo "make guide          check that the technical guide covers this branch"
	@echo "make hooks          add the co-author line to every commit"
