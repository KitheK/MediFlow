# The documents
.PHONY: docs-check

test: docs-check
docs-check:
	$(PY) -m tools.check_docs
