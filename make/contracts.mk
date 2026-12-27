CONTRACT_TOOLS := contracts/tools

ifneq ($(wildcard $(CONTRACT_TOOLS)/package.json),)
.PHONY: contracts-install contracts-check

CONTRACTS_READY := $(CONTRACT_TOOLS)/node_modules/.package-lock.json

$(CONTRACTS_READY): $(CONTRACT_TOOLS)/package.json $(CONTRACT_TOOLS)/package-lock.json
	cd $(CONTRACT_TOOLS) && npm ci
	touch $@

contracts-install: $(CONTRACTS_READY)

test: contracts-check
contracts-check: contracts-install
	cd $(CONTRACT_TOOLS) && npm test
	cd $(CONTRACT_TOOLS) && npm run --silent check
endif
