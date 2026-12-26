# Polish: decisions

The Python app that runs today, the queue, the issue map and the tools behind CI and the reviews.

`make lane L=polish` runs these checks on your computer. [checks.json](checks.json) lists them.

## Tools

- `complete` is the only thing that sets `passes`. It refuses if a check fails, or if a test command ran no tests.
- Two issues that could be open at the same time may never be able to change the same file. `validate` fails if they could.
- The queue gives a lane nothing while two of its issues have open pull requests. The parts of one issue count once. It skips Kithe's issues and those marked `session-only`.
- The scope check reads an issue's file list from `main`, so a branch can't widen its own limits. It compares with the point where the branch started, so later merges aren't held against it.
- Git is asked not to report renames. Otherwise a file moved out of its folder would show only its new name.
- `sync_github` finds an issue by its number, its `[ID]` title or the hidden mark in its text, so a second run makes no copies. It ignores issues opened by strangers, never reopens a closed one, keeps labels that people add, and waits a second between changes because GitHub asks for that.
- **Size limits.** 400 lines of code is about what a person can review well in one sitting. Tests and documents get their own room, up to 800 lines together, because one limit for both would reward leaving tests out. Removed lines count, since they need reading too.
- There is no way to switch the size check off for one pull request. Kithe can still merge past a red check. A change that only moves files stays small, because moved lines aren't counted.
- The commit hook is kept with Unix line ends. Git runs it with bash, which can't read Windows ones.

## Make

- The `Makefile` only includes `make/*.mk`. To add an area, add a file with its own target and a line `test: <area>-test`. Never edit the `Makefile`.
- `_base.mk` starts with an underscore so that it is read first.
- An area leaves itself out when its folder is missing.
- Python packages go in `.venv`, one folder for each area, and are installed again only when their list changes.

## The Python app

- Roles are listed one by one in `permissions.py`, so a role added later gets nothing until someone adds it. A new operation in a staff area starts closed.
- A new read that is open to all staff fails a test until someone decides on it.
- Money figures are left empty for roles that may not see finances.
- Every refused sign-in gets the same reply and takes as long, so it never shows whether an account exists.
- A sign-in locks the user's row until it is saved, so tries sent at once are all counted. The row must be let go before returning, or the next try could freeze the server.
- `ENVIRONMENT` set to anything but `local` means other people can reach the server, so a known or short secret key is refused.
- Logging database statements also prints personal data and password hashes. Keep it off.
- Run `app.upgrade_database` with the server stopped, after getting new code. It keeps every record and copies a SQLite file first. `FIRST_TABLES` lists the tables of version 0001, so leave it alone when tables are added.
- SQLite can change a column only by rebuilding its table, returns times without a zone (they are stored in UTC), and has no ID type.
- Enum columns store the lowercase value, because the API, `init.sql` and the reports all use it.
- The occupancy trend is an estimate from admissions and discharges, not a daily count.
- Tests point the app at a throwaway database before anything imports it.
- Docstrings stay on the operations and on the migrations, because the API page and Alembic show them.
