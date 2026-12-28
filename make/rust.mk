ifneq ($(wildcard Cargo.toml),)
.PHONY: db db-stop rust-test

DB_NAME ?= mediflow-test-db
DB_PORT := 55432

ifdef DB_READY
db:
	@echo "PostgreSQL is already running on port $(DB_PORT)"
else
db:
	@docker start $(DB_NAME) >/dev/null 2>&1 || docker run --detach --name $(DB_NAME) \
		--publish 127.0.0.1:$(DB_PORT):5432 --env POSTGRES_HOST_AUTH_METHOD=trust \
		postgres:18 -c fsync=off -c max_connections=500 >/dev/null
	@tries=0; until docker exec $(DB_NAME) pg_isready --quiet --host 127.0.0.1 --username postgres; do \
		tries=$$((tries + 1)); \
		if [ $$tries -ge 60 ]; then docker logs $(DB_NAME); exit 1; fi; \
		sleep 1; \
	done
	@echo "PostgreSQL is ready on port $(DB_PORT)"
endif

db-stop:
	docker rm --force --volumes $(DB_NAME)

test: rust-test
rust-test: db
	cargo test --workspace
endif
