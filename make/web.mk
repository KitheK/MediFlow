# The web app
WEB := frontend

ifneq ($(wildcard $(WEB)/package.json),)
.PHONY: web-install web-start web-build web-test

WEB_READY := $(WEB)/node_modules/.package-lock.json

# Runs again only when the list of packages changes
$(WEB_READY): $(WEB)/package-lock.json
	cd $(WEB) && npm ci
	touch $@

web-install: $(WEB_READY)

web-start: web-install
	cd $(WEB) && npm start

web-build: web-install
	cd $(WEB) && npm run build

test: web-test
web-test: web-install
	cd $(WEB) && CI=true npm test -- --watchAll=false
	cd $(WEB) && npm run build
endif
