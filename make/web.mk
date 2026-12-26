ifneq ($(wildcard apps/web/package.json),)
.PHONY: web-install web-start web-build web-test

PNPM ?= corepack pnpm

web-install:
	$(PNPM) install --frozen-lockfile

web-start: web-install
	$(PNPM) --filter web start

web-build: web-install
	$(PNPM) --recursive typecheck
	$(PNPM) lint
	$(PNPM) --filter web build

test: web-test
web-test: web-install
	$(PNPM) --recursive test
	$(MAKE) web-build
endif
