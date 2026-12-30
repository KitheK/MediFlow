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

## The guide

- `docs/guide/` describes the system as it is on `main`, one chapter for each part. A list of changes would be out of date with the next one, and Git already keeps that.
- `tools/check_guide.py` refuses code without a changed chapter. It can only see that something was written, so the reviewer checks that it is true.
- The front page says what each chapter covers, never how far a part is. Two pull requests that each updated their part's status there would conflict, because the rows are next to each other.
- Tests, documents and lock files alone need no chapter.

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
- A sign-in locks the user's row until it is saved, so tries sent at once are all counted. `login` first runs an update that changes nothing on that row, because SQLite ignores `FOR UPDATE` and routes now run on worker threads. The row must be let go before returning, or the next try could freeze the server.
- `ENVIRONMENT` set to anything but `local` means other people can reach the server, so a known or short secret key is refused.
- Logging database statements also prints personal data and password hashes. Keep it off.
- Run `app.upgrade_database` with the server stopped, after getting new code. It keeps every record and copies a SQLite file first. `FIRST_TABLES` lists the tables of version 0001, so leave it alone when tables are added.
- SQLite can change a column only by rebuilding its table, returns times without a zone (they are stored in UTC), and has no ID type.
- Enum columns store the lowercase value, because the API, `init.sql` and the reports all use it.
- The occupancy trend is an estimate from admissions and discharges, not a daily count.
- Tests point the app at a throwaway database before anything imports it. `TEST_DATABASE_URL` points them at PostgreSQL instead, and `make server-test` runs both. `checks.json` can't be changed here, so the one `make server-test` check covers both databases.
- On PostgreSQL the tests use a real secret key, because the startup check treats any database but SQLite as reachable by others.
- `TEST_DATABASE_URL` must name a local database ending in `_test`, because the tests drop every table in it.
- The `engine` fixture in `test_upgrade_database.py` uses `TEST_DATABASE_URL` when it is set, emptying the database before and after each test. Only the two tests about copying a SQLite file are skipped on PostgreSQL.
- On PostgreSQL the tests drop the foreign key from `admissions.bed_id`, because one test builds an older record that names a missing bed. PostgreSQL could never hold one, and SQLite doesn't enforce keys.
- Docstrings stay on the operations and on the migrations, because the API page and Alembic show them.

## Beds and admissions

The Rust version must match these rules.

- An open stay is an admission with no discharge. A patient has at most one, and so does a bed.
- Admitting marks the bed `occupied` in the same transaction. A bed is given only if it is marked `available` and no open stay is in it, so a bed changed by hand can't be given twice. Any other bed returns 409, and an unknown one 404.
- Admitting a patient who has an open stay returns 409, with or without a bed.
- A bed is optional. A stay without one changes no bed.
- Discharging marks the bed `available` in the same transaction, but only if it is still `occupied` and nobody else is in it. A bed under maintenance stays that way. Older records can hold two patients in one bed, and the last to leave frees it.
- A discharge before the admission, by date or by time on the same day, returns 400. So does a second discharge.
- An admission or discharge dated in the future returns 422, because the bed changes hands now. "Today" is the date in the time zone furthest ahead, UTC+14, so no hospital is refused its own date.
- Older records can hold an admission dated in the future. It can be discharged on its own admission date, or the patient would be stuck until then.
- Older records can also name a bed that doesn't exist. The discharge is saved and no bed changes.
- A patient with an open stay can't be deleted (409). Otherwise the bed would stay taken by a hidden patient.
- A bed in another department is allowed, because wards lend beds.
- Every change locks the patient first and then the bed. The lock is an update that changes nothing, because SQLite ignores `FOR UPDATE`. The second of two requests waits, then sees what the first one did.
- A refusal rolls back before it answers. Otherwise the lock could freeze the next request.
- The occupancy trend ends yesterday, so compare its last day with the bed figures only when nothing changed today. It also counts stays without a bed, which the bed figures can't.

## Patient identity

The Rust version must match these rules.

- Two patients with the same name and birth date (trimmed, ignoring case, not deleted) are refused with 409 until the form is sent again with `confirm_duplicate`. The refusal names no one, because the same name may belong to someone the caller may not see. It is a warning and not a ban, because two real people can share both.
- A birth date uses the same "today" as admissions (UTC+14).
- `version` starts at 1 and rises by one on each save. A save must send the version it read, and a different one returns 409 with nothing changed. The patient row is locked first, so two saves at once can't both win.
- Search is a `POST` with the name in the body. A name in a web address reaches the access log, so the `search` parameter was removed from the list.

## The builder app and merging

- E0-3 no longer says that the builder app can't merge at all. It needs write access to push its branches, and that access may let it merge. The rule for `main` is what protects it: both checks must pass, and nobody may bypass it.
- `hold`, `AUTO_MERGE` and merging one at a time live in `tools/merge.py`, so they wouldn't stop someone who had the app's key. The key works only in runs from `main`, and only the job that publishes asks for it. No AI runs in that job.

## Legacy and parity cases

- The Python app lives in `legacy/python-api/` and is the reference the Rust version must match. It gets no features.
- Cases are JSON files in `tests/parity/cases/`. The requests are written by hand and the answers recorded by `make parity-legacy-record`, so a changed answer shows up in review as a changed file.
- Ids, times, tokens, last-sign-in days and trend dates are masked, because they change on every run. Everything else is compared.
- Every operation needs a success and a refusal. `/` and `/health` answer everybody, so all they can refuse is a wrong method, and that 405 is their recorded refusal.
- Cases are read from the Rust side too, so a role is named in the case and a runner seeds `<role>-user` with the fixed password before the steps.

## Pictures of web pages

- `tools/screenshots.py` chooses the pages from the changed files, so the same change always gives the same pages. A shared part (`packages/ui`, `packages/tokens`, `app`, `old`) shows every built page. Tests alone show none.
- `tools/take_screenshots.mjs` serves the real build and answers it with the first good example of each contract operation. It pretends to be Keycloak too, so the real sign-in code runs. An address without an example gets a 404 and is listed in the log. The pretend token has no real signature and no nonce, and that is enough. The app uses the code flow, where `oidc-client-ts` 3.5.0 decodes the ID token without checking its signature and never fetches `/certs`. It sends and compares a nonce only when the app passes one to `signinRedirect`, and `AuthContext.tsx` passes only `state`. If that changes, the pretend Keycloak has to return the nonce. The clock stands at 28 December 2026, 09:00 UTC, because the examples are dated around then.
- Staff pages are opened as an admin, who may open all of them, and patient pages as a patient.
- A picture is as tall as the whole page, up to 6000 pixels. The patient frame scrolls inside itself, so the hidden part of the scrolling box is added to the height of the window. Without that, long patient pages were cut off at the menu.
- The job that opens the pages runs the pull request's code, so it can only read. A second workflow, from `main`, posts the pictures. It runs none of that code and accepts only real PNG files with plain names.
- Pictures are kept under `refs/screenshots/<pull request>/<commit>`, not on a branch. A normal clone or fetch doesn't download them, and they stay after a merge.
- `ci` needs the pictures, so a web change can't merge if a page doesn't open.
- A change to the camera, the API client or another shared part photographs every built page. That is the camera's own test: its pull request passes only if every staff and patient page opens after signing in, in CI. The first such run opened all 15 pages on both sizes.
