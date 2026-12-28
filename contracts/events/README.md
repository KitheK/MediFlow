# Events

[events.yaml](events.yaml) describes every event that services send each other, in JSON Schema 2020-12.
Each kind has an exact shape for `data`. It lists IDs and, for some kinds, a `version`, allows nothing else, and so cannot
hold a name, a birth date or a medical detail. A new kind needs a new entry here first.

The envelope matches `Event` in `crates/platform`: `id`, `kind`, `subject`, `at` and `data`, plus the
`region` that sent it. `POST /internal/events` in [national.yaml](../openapi/national.yaml) takes them.
