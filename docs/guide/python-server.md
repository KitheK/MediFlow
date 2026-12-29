# The Python server

## What it does

It keeps the records of one hospital and answers the web app: accounts, patients, admissions, outcomes,
departments, beds, staff, equipment and reports.

## How it works

It is a FastAPI program with SQLAlchemy. It uses a SQLite file by default. Set `DATABASE_URL` to a `postgresql+psycopg://` address to use PostgreSQL, whose driver and `gunicorn` are installed with the other packages. With PostgreSQL the server refuses the default key even on your own computer, so set your own `SECRET_KEY` too.

| Area | Address | Read | Change |
| --- | --- | --- | --- |
| Patients and admissions | `/api/patients` | Nurse, doctor, admin | The same. Only an admin deletes |
| Resources | `/api/resources` | All staff | Manager, admin |
| Reports | `/api/analytics` | All staff. Costs only for manager, analyst, admin | Nobody |

**Roles are refused by default.** [permissions.py](../../legacy/python-api/app/core/permissions.py) lists every role by name, so
a role added later can open nothing until someone adds it.

**Signing in.** Five wrong tries lock an account for 15 minutes. Every refusal gives the same answer and takes
as long, so it never shows whether an account exists.

**Beds and stays move together.** Admitting a patient takes the bed, and discharging frees it, in one step that
either happens fully or not at all:

```mermaid
stateDiagram-v2
  available --> occupied: admit
  occupied --> available: discharge
  available --> maintenance: set by hand
  maintenance --> available: set by hand
```

- A patient has one open stay at most, and so does a bed. A second one is refused with 409.
- If two people ask for the same bed at once, the second waits, then sees that it is taken.
- A discharge before the admission is refused with 400, and a date in the future with 422.

**Reports stay fast.** The occupancy trend and the department report each ask the database one grouped question,
instead of several for each day or department. The report, resource and sign-in addresses run on worker threads, so a
slow report doesn't hold up other requests. The patient addresses don't yet, so a slow one still can.

**Patient identity.**

- Registering a patient with the same name and birth date as one on file (ignoring case and leading and trailing spaces) returns 409
  without saying who. Send the form again with `confirm_duplicate` set to true to register anyway.
- A birth date after today is refused with 422.
- Every patient has a `version`. A save (`PUT`) must send the version it read. An outdated one returns 409 and
  changes nothing; a good one raises the version by one.
- `POST /api/patients/search` finds patients by name or patient number, sent in the body. `GET /api/patients/` refuses
  a `search` address parameter with 400, because web addresses end up in the server log. The patients page in
  the web app searches the new way.

**Starting safely.** The server won't start with a known or short secret key once others can reach it, or with a
database that needs upgrading. The upgrade copies a SQLite file first.

## Where the code is

| Folder | Holds |
| --- | --- |
| [legacy/python-api/app/api](../../legacy/python-api/app/api/) | What each address does |
| [legacy/python-api/app/core](../../legacy/python-api/app/core/) | Sign-in, roles, settings and the checks at start |
| [legacy/python-api/app/models](../../legacy/python-api/app/models/) | The database tables |
| [legacy/python-api/app/migrations](../../legacy/python-api/app/migrations/) | The steps that upgrade a database |

The server is older than the plan. [#117](https://github.com/KitheK/MediFlow/pull/117) made beds and stays move
together. Decisions: [lanes/polish](../../lanes/polish/AGENTS.md).

## Frozen as the reference

The server now lives in `legacy/python-api/` and gets no new features. The Rust version will be tested against it. Today only
the Python server is checked this way:
[tests/parity/cases](../../tests/parity/cases/) holds recorded requests and the answers the server gave, one file
for each area. Each step holds the request, and the status and body that came back. It names a role only when
somebody is signed in. Ids,
times, sign-in tokens, last-sign-in days and trend dates in answers are masked, for example as `<id>` or `<time>`, and a step can save an id from its answer for later steps.
`make parity-legacy` replays every case and fails if an answer changed, or if an operation lacks a recorded
success or a recorded refusal. `make parity-legacy-record` writes the answers again after a deliberate change.

## Try it

Run `make server-start` and open <http://localhost:8000/docs>, which lists every address and lets you call it.
`make server-test` runs the tests on SQLite and then on PostgreSQL. The PostgreSQL run needs Docker, because it starts the test database with `make db`. The two tests in `test_upgrade_database.py` that check the copy of a SQLite file run only on SQLite. `make server-test-sqlite` and `make server-test-postgres` run one each.

## Not built yet

- Appointments, doctors' schedules, and a history of who saw or changed a record.
- Docker. The old Dockerfile and compose file were broken and were removed.
