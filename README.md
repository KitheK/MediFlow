# MediFlow

MediFlow is a hospital management app: a Python server and a web app for staff. It is also the starting point of a
larger plan to rebuild it in Rust as a national health platform.

> **Not ready for real patient data.** Every patient in this repository is made up. The app has not been reviewed
> for privacy or security, and it keeps no history of who saw or changed a record. It makes no claim to meet HIPAA,
> GDPR or any other law. Do not put real people's records in it.

## What works today

- **Accounts and roles.** Staff sign in with a password and get a token that expires. Five wrong tries lock an
  account for 15 minutes. Roles decide what each person may open.
- **Patients (server).** Create, list, edit and delete patient records. Admit and discharge them, and record
  outcomes, readmissions and satisfaction scores.
- **Beds and stays.** Admitting a patient takes a bed and discharging frees it, together or not at all.
- **Resources (server).** Departments, beds, staff and equipment.
- **Reports.** A dashboard, occupancy and readmission trends, department performance, patient outcomes and resource
  use. Costs are shown only to managers, analysts and admins.
- **Web app.** React and TypeScript pages that list, search and delete patients, show resources and the reports
  (costs only for the finance roles), and let you change your password. Appointments and Doctors show sample data,
  marked as such. Creating, editing, admitting and discharging patients, and recording outcomes, readmissions and
  satisfaction scores, exist only on the server: use http://localhost:8000/docs.

For how each part works, read the [guide](docs/guide/README.md).

## What does not work

- Appointments, doctors' schedules and a history of who saw or changed a record: the server has none.
- Docker: `a Docker setup for the Python server no longer exists; the Dockerfile and compose file were broken and are gone.
- Redis, background jobs, real-time updates, offline use, insurance checks, document uploads, billing and
  exports: none exist.
- Refreshing a token or signing out on the server: only signing in exists.

## Plans

These are plans, not features. The Rust platform is described in
[the national platform plan](docs/superpowers/plans/2026-12-26-national-platform.md), and its issues are built one at
a time. A phone app, a patient app, a duplicate-patient check and everything else in that plan are
not built yet. [docs/guide](docs/guide/README.md) says what exists after each change.

## Run it

You need Python 3.13+, Node.js 22 or 24, and `make`. On Windows, `winget install ezwinports.make` adds it, and
you run the `make` commands in Git Bash.

| Task | Command |
| --- | --- |
| List all commands | `make` |
| Create your admin account (once) | `make server-admin` |
| Start the server (http://localhost:8000/docs lists its addresses) | `make server-start` |
| Start the web app, in a second terminal | `make web-start` |
| Bring the database up to date after getting new code, with the server stopped | `make server-upgrade` |
| Build the web app | `make web-build` |
| Test the server | `make server-test` |
| Test the web app | `make web-test` |
| Run every test and check (the Rust tests need Docker, which `make test` uses to start PostgreSQL) | `make test` |
| Check the links in the documents | `make docs-check` |

Sign in at the address the web app prints, normally http://localhost:3000.

The database is a SQLite file created for you. The upgrade keeps your accounts and records, and copies a SQLite file
first. The Python server does not support PostgreSQL yet. The Rust services and their tests use it, and `make db` starts a local copy with Docker.

## Settings

All are optional for local use. Put them in `legacy/python-api/.env`:

```env
ENVIRONMENT=local
DATABASE_URL=sqlite:///./mediflow.db
SECRET_KEY=<paste your own key here>
ACCESS_TOKEN_EXPIRE_MINUTES=30
ALLOWED_ORIGINS=["http://localhost:3000"]
```

`SECRET_KEY` signs the login tokens, and its default is public in this repository. The server won't start with a
known or short key (under 32 characters) if `ENVIRONMENT` isn't `local`, the database isn't SQLite, or
`ALLOWED_ORIGINS` lists an address other than this computer. It can't tell when you share a local setup some other
way, such as `--host 0.0.0.0`, so set your own key first:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

If the web app and server are at different addresses, build the web app with `REACT_APP_API_URL` set to the
server's address, and add the web app's address to `ALLOWED_ORIGINS`.

## Where things are

| Folder | Holds |
| --- | --- |
| `legacy/python-api/` | The Python server (FastAPI, SQLAlchemy), frozen as the reference for the Rust version |
| `tests/parity/cases/` | Recorded requests and answers of every Python operation; `make parity-legacy` replays them |
| `apps/web/` | The web app (React, Vite) |
| `packages/` | Parts the web and future apps will share |
| `crates/`, `services/`, `contracts/` | The start of the planned Rust platform: settings, database, events and five services that start but answer "not built"; no feature of the app runs on it yet |
| `lanes/` | The decisions and checks of each part of the project |
| `docs/` | The guide and the plans |
| `make/`, `tools/` | The commands and the tools behind the checks |

## Contributing

Work is done one issue at a time, and each pull request runs the checks of the parts it touches. Read
[AGENTS.md](AGENTS.md) for the rules and [Setting up the Cursor review](docs/github-setup.md) for the review.
