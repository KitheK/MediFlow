# Stage 1: Safe Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Get the repaired app onto `main`, then close every door that must be shut before patients can sign in.

**Architecture:** Alembic owns the database tables, run through one command that also adopts databases made before it existed. One permissions file holds the role table. Each API router carries its area's rule, so new operations start closed. Sign-in rules live in one function, and the server refuses to start in an unsafe state.

**Tech Stack:** Python 3.13, FastAPI 0.168.4, SQLAlchemy 2.1.10, Alembic 1.20.1, pytest 9.2.0, React 18, TypeScript 4.9.5, Jest through react-scripts 5.

**Spec:** GitHub issues [#1](https://github.com/KitheK/MediFlow/issues/1), [#2](https://github.com/KitheK/MediFlow/issues/2), [#3](https://github.com/KitheK/MediFlow/issues/3) and [#4](https://github.com/KitheK/MediFlow/issues/4). They carry the approved design's rules for this stage.

## In plain words

| Task | Issue | What you will notice |
| --- | --- | --- |
| 1 | #1 | The app on GitHub starts by following the README |
| 2, 3 | #2 | One command prepares or upgrades the database, and your account survives it |
| 4, 5 | #3 | Nurses and doctors can manage patients. Salaries and finances disappear for roles that shouldn't see them |
| 6 | #3 | Pages hide what your role can't open, instead of showing a blank table or a false 0% |
| 7 | #4 | Five wrong passwords lock an account for 15 minutes |
| 8 | #4 | The server won't start for other people while it uses the public example key |

## Global Constraints

- Run server commands from `backend/` with `venv\Scripts\python`. Run web commands from `frontend/`.
- Write the failing test first and watch it fail for the stated reason.
- Never touch `backend/mediflow.db` in a test. It holds a real account.
- Never commit `mediflow-review.html`, any `*.db` file or any `.env` file.
- Text people read uses short, plain sentences.
- Roles: `admin`, `doctor`, `nurse`, `analyst`, `manager`, `viewer`. Issue #13 adds `patient`, so no list may mean "every role there is".
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Task 1 uses the branch `fix/get-running`. Tasks 2 to 8 share the branch `stage-1-safe-foundation`, cut from `main` after Task 1 merges, with one pull request.
- PostgreSQL is not available here. Keep the code portable, and report it as untested.

## Review Focus

1. A database that isn't MediFlow's, or is half made: the upgrade refuses and changes nothing (Task 2).
2. The server starts before the database is upgraded: it stops and names the command to run (Task 2).
3. A finance figure is hidden: the page leaves it out and never shows 0% (Task 6).
4. The 15 minutes are over and the person makes one more typo: they are not locked out again (Task 7).
5. An older account has an empty wrong-password count: it is treated as zero (Task 7).

## Files

| File | Responsibility |
| --- | --- |
| `backend/app/migrations/env.py`, `script.py.mako`, `versions/` | Alembic setup and one file per database change |
| `backend/app/upgrade_database.py` | Create, adopt or upgrade a database, and say whether one is current |
| `backend/app/core/permissions.py` | The role table, the guards built from it, and hiding fields |
| `backend/app/core/sign_in.py` | Who may sign in, including the lock |
| `backend/app/core/startup_checks.py` | Whether the secret key is safe to use |
| `frontend/src/permissions.ts` | Which pages and figures a role can use |
| `frontend/src/components/RoleOnly.tsx` | Shows a page, or says the role can't open it |

---

### Task 1: Land the repair (#1)

**Files:** everything already changed on `fix/get-running`, except `mediflow-review.html`.

**Interfaces:**
- Produces: a `main` branch that starts, with 20 server tests and 18 web tests passing.

- [ ] **Step 1: Run both suites and the web build**

Run in `backend/`: `venv\Scripts\python -m pytest -q`. Expected: `20 passed`.
Run in `frontend/`: `npm test -- --watchAll=false`, expected 18 passed. Then `npm run build`, expected `Compiled successfully`.

- [ ] **Step 2: Commit the repair without the review file**

```bash
git add -A -- . ":!mediflow-review.html" ":!docs"
git status --short
git commit -m "Repair the app so a fresh copy starts"
```

Expected: `git status` lists no `.db`, `.env` or `.pyc` file being added, and `mediflow-review.html` stays untracked.

- [ ] **Step 3: Prove a fresh copy works**

Clone the branch into an empty scratch folder. Follow README steps 1 to 4 exactly, with a throwaway database and port 3100. Expected: sign-in works and the dashboard opens.

- [ ] **Step 4: Push and open the pull request**

Title: `Repair the app so a fresh copy starts`. The body says what was broken and how it was checked, and contains `Closes #1`. Merge only when the repository owner says so.

---

### Task 2: One command that prepares the database (#2)

**Files:**
- Create: `backend/app/migrations/env.py`, `backend/app/migrations/script.py.mako`, `backend/app/migrations/versions/0001_first_tables.py`, `backend/app/upgrade_database.py`
- Modify: `backend/requirements.txt`, `backend/app/main.py`, `backend/app/create_admin.py`, `backend/tests/conftest.py`, `backend/tests/test_create_admin.py`, `README.md`
- Test: `backend/tests/test_upgrade_database.py`

**Interfaces:**
- Produces, in `app/upgrade_database.py`:
  - `upgrade_database(engine: Engine) -> str`, returning `"created"`, `"upgraded"` or `"already up to date"`
  - `needs_upgrade(engine: Engine) -> bool`
  - `same_type(context, inspected_column, metadata_column, inspected_type, metadata_type) -> bool | None`
  - `main() -> None`, run as `python -m app.upgrade_database`
- Produces, in `tests/conftest.py`: `empty_database() -> None`, which drops every table including `alembic_version`

- [ ] **Step 1: Add `alembic==1.20.1` to `requirements.txt` and install it**

- [ ] **Step 2: Write the failing tests**

Each test uses its own engine on a file in `tmp_path`. `old_database` is a fixture that builds one the old way, with `Base.metadata.create_all`, and adds one admin named `kim`.

```python
def test_empty_database_gets_every_table(engine):
    assert upgrade_database(engine) == "created"
    with engine.connect() as connection:
        context = MigrationContext.configure(connection, opts={"compare_type": same_type})
        assert compare_metadata(context, Base.metadata) == []


def test_database_made_before_upgrades_existed_keeps_its_account(old_database):
    assert upgrade_database(old_database) in ("upgraded", "already up to date")
    with Session(old_database) as db:
        assert [user.username for user in db.query(User)] == ["kim"]
    assert not needs_upgrade(old_database)


def test_running_it_twice_changes_nothing(engine):
    upgrade_database(engine)
    assert upgrade_database(engine) == "already up to date"


def test_someone_elses_database_is_refused_and_left_alone(engine):
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE users (id INTEGER)"))
    with pytest.raises(SystemExit) as stopped:
        upgrade_database(engine)
    assert "Nothing was changed" in str(stopped.value)
    assert inspect(engine).get_table_names() == ["users"]


def test_server_will_not_start_on_a_database_that_needs_upgrading():
    from app.main import app
    empty_database()
    with pytest.raises(RuntimeError, match="python -m app.upgrade_database"):
        with TestClient(app):
            pass
```

- [ ] **Step 3: Run them and see them fail**

Run: `venv\Scripts\python -m pytest tests/test_upgrade_database.py -q`. Expected: FAIL, `No module named 'app.upgrade_database'`.

- [ ] **Step 4: Set up Alembic without an ini file**

`env.py` reads its connection from `context.config.attributes["connection"]`. It configures `target_metadata=Base.metadata`, `render_as_batch=True` (SQLite needs this to change a column) and `compare_type=same_type`.

`same_type` returns `False` when the dialect is SQLite and the model's type is `sa.Uuid`, otherwise `None`. Without it, SQLite reports every ID column as changed.

- [ ] **Step 5: Generate `0001_first_tables.py` from today's models**

Use `command.revision(config, message="first tables", autogenerate=True, rev_id="0001")` against an empty database. Do this before Task 3 changes a model. Check that the file creates 13 tables.

- [ ] **Step 6: Implement `upgrade_database` and `needs_upgrade`**

| What it finds | What it does |
| --- | --- |
| No tables | Upgrade to the newest version. Return `"created"` |
| All 13 tables of `0001`, no `alembic_version` | Mark as `0001`, then upgrade |
| `alembic_version` present | Upgrade if behind |
| Anything else | Raise `SystemExit`: `This doesn't look like a MediFlow database. Nothing was changed.` |

Keep the 13 names in a constant, `FIRST_TABLES`, so later models don't change what counts as an old database. Before changing a SQLite file that already has tables, copy it beside itself as `<name>.before-<version>.db`. Git already ignores that name.

`main()` upgrades the app's own engine and prints the result, and the name of the copy if it made one.

- [ ] **Step 7: Use it everywhere tables were created**

- `main.py`: replace `create_all` with a check. If `needs_upgrade(engine)`, raise `RuntimeError("The database needs upgrading. Stop the server and run: python -m app.upgrade_database")`.
- `create_admin.py`: call `upgrade_database(engine)` in place of `create_all`.
- `conftest.py`: the `client` fixture calls `empty_database()` and then `upgrade_database(engine)`.
- `test_create_admin.py`: use `empty_database()` in place of `drop_all`.

- [ ] **Step 8: Run the whole suite**

Run: `venv\Scripts\python -m pytest -q`. Expected: `25 passed`.

- [ ] **Step 9: Try it on a copy of the real database**

Copy `backend/mediflow.db` to the scratch folder and set `DATABASE_URL` to the copy. Run the command, and check that the number of users is unchanged. Leave the original alone.

- [ ] **Step 10: Explain it in the README**

After getting new code: stop the server, run `venv\Scripts\python -m app.upgrade_database`, start the server. Say that it keeps a copy first.

- [ ] **Step 11: Commit**: `Add a command that creates and upgrades the database`. Include this plan file in the commit

---

### Task 3: Store the lock time as a time (#2)

**Files:**
- Create: `backend/app/migrations/versions/0002_lock_time.py`
- Modify: `backend/app/models/user.py`
- Test: `backend/tests/test_upgrade_database.py`

**Interfaces:**
- Consumes: `upgrade_database` from Task 2
- Produces: `User.locked_until` as `DateTime(timezone=True)`

- [ ] **Step 1: Write the failing test**

```python
def test_lock_time_keeps_its_hour(old_database):
    upgrade_database(old_database)
    ten_past_nine = datetime(2026, 1, 5, 9, 10, tzinfo=timezone.utc)
    with Session(old_database) as db:
        db.query(User).update({"locked_until": ten_past_nine})
        db.commit()
        assert db.query(User).one().locked_until.replace(tzinfo=None) == datetime(2026, 1, 5, 9, 10)
```

- [ ] **Step 2: Run it and see it fail**, because the column holds only a date

- [ ] **Step 3: Change the model and write `0002`**

Change the column inside `op.batch_alter_table("users")` from `sa.Date()` to `sa.DateTime(timezone=True)`, with `postgresql_using="locked_until::timestamptz"`. The downgrade reverses it. In `old_database`, build the tables by running `0001` and dropping `alembic_version`, because `create_all` now makes the new column.

- [ ] **Step 4: Run the suite**. Expected: `26 passed`, including the test that models and migrations agree

- [ ] **Step 5: Commit**: `Store the account lock as a date and time`

---

### Task 4: Give every staff area a rule (#3)

**Files:**
- Create: `backend/app/core/permissions.py`
- Modify: `backend/app/api/patients.py`, `resources.py`, `analytics.py`, `auth.py`, `backend/app/core/security.py`
- Test: `backend/tests/test_permissions.py`

**Interfaces:**
- Consumes: `get_current_active_user` from `app/core/security.py`
- Produces, in `app/core/permissions.py`:
  - `CARE` = nurse, doctor, admin
  - `ALL_STAFF` = the six roles, written out one by one
  - `FINANCES` = manager, analyst, admin
  - `RUNS_HOSPITAL` = manager, admin
  - `ADMIN_ONLY` = admin (all five are `frozenset[UserRole]`)
  - `only(roles: frozenset[UserRole])`, a dependency that returns the `User` or answers 403
  - `area(read: frozenset[UserRole], change: frozenset[UserRole])`, a dependency for a whole router. `GET` needs `read`, anything else needs `change`

- [ ] **Step 1: Write the failing tests**

List operations from `app.openapi()["paths"]`. In this FastAPI version `app.routes` leaves out operations that come from routers, so a test built on it would check almost nothing.

```python
ROLES = ("admin", "doctor", "nurse", "analyst", "manager", "viewer")
PUBLIC = {("get", "/"), ("get", "/health"), ("post", "/api/auth/login")}
ANYONE_SIGNED_IN = {("get", "/api/auth/me"), ("put", "/api/auth/change-password")}


def who_may(method, path):
    if path.startswith("/api/patients"):
        return {"nurse", "doctor", "admin"}
    if path == "/api/analytics/cost-analysis":
        return {"manager", "analyst", "admin"}
    if path.startswith("/api/analytics"):
        return set(ROLES)
    if path.startswith("/api/resources"):
        return set(ROLES) if method == "get" else {"manager", "admin"}
    if path in ("/api/auth/register", "/api/auth/users"):
        return {"admin"}
    raise AssertionError(f"Decide who may use {method} {path}, then add it here")


def operations():
    from app.main import app
    found = [(m, p) for p, item in app.openapi()["paths"].items() for m in item]
    assert len(found) >= 43
    return [o for o in found if o not in PUBLIC | ANYONE_SIGNED_IN]


@pytest.mark.parametrize("role", ROLES)
def test_each_role_can_use_only_its_own_areas(client, login, role):
    headers = login(role)
    wrong = []
    for method, path in operations():
        address = re.sub(r"{\w+}", str(uuid4()), path)
        refused = client.request(method, address, headers=headers).status_code == 403
        if refused == (role in who_may(method, path)):
            wrong.append((method, path))
    assert wrong == []


def test_nothing_is_open_without_signing_in(client):
    for method, path in operations():
        address = re.sub(r"{\w+}", str(uuid4()), path)
        assert client.request(method, address).status_code == 401, (method, path)


def test_a_nurse_can_register_a_patient(client, login):
    response = client.post("/api/patients/", headers=login("nurse"), json={
        "patient_id": "PAT000009", "first_name": "Ben", "last_name": "Carter",
        "date_of_birth": "1985-05-05", "gender": "male",
    })
    assert response.status_code == 201
```

- [ ] **Step 2: Run them and see them fail**. Expected: every role except admin fails, and the nurse gets 403

- [ ] **Step 3: Write `permissions.py` and put a rule on each router**

| Router | Rule |
| --- | --- |
| `patients` | `area(read=CARE, change=CARE)` |
| `resources` | `area(read=ALL_STAFF, change=RUNS_HOSPITAL)` |
| `analytics` | `area(read=ALL_STAFF, change=ADMIN_ONLY)`, and `only(FINANCES)` on `/cost-analysis` |
| `auth` | No router rule, because sign-in is public. `only(ADMIN_ONLY)` on `/register` and `/users` |

Rules go in `APIRouter(dependencies=[Depends(...)])`. Replace each `require_role("admin")` in `patients.py` and `resources.py` with `get_current_active_user`. Then delete `require_role`, since it lets admins through without saying so.

- [ ] **Step 4: Run the suite**. Expected: `34 passed`

- [ ] **Step 5: Commit**: `Close each staff area to roles that don't need it`

---

### Task 5: Hide salaries and money figures (#3)

**Files:**
- Modify: `backend/app/core/permissions.py`, `backend/app/api/resources.py`, `backend/app/api/analytics.py`, `backend/app/schemas/analytics.py`
- Test: `backend/tests/test_permissions.py`

**Interfaces:**
- Consumes: `FINANCES`, `RUNS_HOSPITAL` from Task 4
- Produces: `hide(item: BaseModel, *fields: str) -> BaseModel`, a copy with those fields set to `None`. Hidden figures reach the web app as `null`

- [ ] **Step 1: Write the failing tests**

| Test | Hidden fields | Roles that still see them |
| --- | --- | --- |
| `test_salaries_are_for_managers_and_admins` | `salary` in the staff list and on one staff member | manager, admin |
| `test_money_figures_are_for_finance_roles` | `total_revenue`, `total_costs`, `profit_margin` on the dashboard; `cost_efficiency` in department performance; `cost_per_day` on departments; `maintenance_cost` on equipment | manager, analyst, admin |

Run each for all six roles. Create the records as an admin, with salary `52000`, cost per day `900` and maintenance cost `120`. Check that a role either sees the value or gets `None`, and that the rest of the record is still there. The `admin` fixture already creates the admin account, so don't call `login("admin")` again.

- [ ] **Step 2: Run them and see them fail**, because every role sees every figure

- [ ] **Step 3: Implement `hide` and use it in the read operations**

Make `total_revenue`, `total_costs`, `profit_margin` and `cost_efficiency` optional in the response models. Convert database rows with `model_validate` before hiding, so a stored value is never changed.

- [ ] **Step 4: Run the suite**. Expected: `46 passed`

- [ ] **Step 5: Commit**: `Hide salaries and money figures from other roles`

---

### Task 6: Make the pages match the rules (#3)

**Files:**
- Create: `frontend/src/permissions.ts`, `frontend/src/components/RoleOnly.tsx`
- Modify: `frontend/src/App.tsx`, `src/components/Layout.tsx`, `src/pages/Dashboard.tsx`, `src/pages/Analytics.tsx`, `src/fakeServer.ts`
- Test: `frontend/src/App.test.tsx`

**Interfaces:**
- Consumes: hidden figures as `null` (Task 5), and 403 from `/api/patients/` and `/api/analytics/cost-analysis` (Task 4)
- Produces: `canOpenPatients(role: string): boolean`, `canSeeFinances(role: string): boolean`, `<RoleOnly allowed={(role: string) => boolean}>`, and `startFakeServer({ role, failing })`

- [ ] **Step 1: Let the fake server play any role**

`role` defaults to `'admin'`. It sets the user's role, answers 403 where the real server does, and sends `null` for the hidden figures.

- [ ] **Step 2: Write the failing tests**

| Test | What it checks |
| --- | --- |
| `a manager is not offered the patients page` | No Patients link. Opening `/patients` directly shows `Your role can't open this page` |
| `a nurse sees the dashboard without a profit margin` | `62.5%` is shown. The words `Profit Margin` are not |
| `a nurse sees analytics without finances` | The Analytics heading is shown. `Profit Margin` and `Cost Analysis` are not |
| `an analyst still sees finances` | `Cost Analysis` is shown |

- [ ] **Step 3: Run them and see them fail**

Run: `npm test -- --watchAll=false`

- [ ] **Step 4: Implement**

Filter the Patients item out of the menu, and wrap its route in `RoleOnly`. Leave out the profit cards when `canSeeFinances` is false, and don't ask the server for the cost analysis (`enabled` on that query). The rest of the menu waits for issue #8.

- [ ] **Step 5: Run the tests and the build**. Expected: 22 passed, `Compiled successfully`

- [ ] **Step 6: Commit**: `Show each role only what it can use`

---

### Task 7: Lock an account after five wrong passwords (#4)

**Files:**
- Create: `backend/app/core/sign_in.py`
- Modify: `backend/app/api/auth.py`, `frontend/src/fakeServer.ts`, `frontend/src/App.test.tsx`
- Test: `backend/tests/test_auth.py`

**Interfaces:**
- Consumes: `User.locked_until` as a date and time (Task 3)
- Produces, in `app/core/sign_in.py`: `check_sign_in(db: Session, username: str, password: str) -> User | None`, `MAX_TRIES = 5`, `LOCK_FOR = timedelta(minutes=15)`, and

```python
REFUSED = (
    "Incorrect username or password. "
    "After 5 wrong tries, an account is locked for 15 minutes."
)
```

- [ ] **Step 1: Write the failing tests**

`attempt(password, username="nurse-user")` posts to the login address. `end_lock()` moves `locked_until` one second into the past.

```python
def test_sixth_try_is_refused_even_with_the_right_password(login, attempt):
    login("nurse")
    for _ in range(5):
        attempt("wrong-password")
    assert attempt(PASSWORD).status_code == 401


def test_lock_ends_and_one_typo_does_not_bring_it_back(login, attempt, end_lock):
    login("nurse")
    for _ in range(5):
        attempt("wrong-password")
    end_lock()
    attempt("wrong-password")
    assert attempt(PASSWORD).status_code == 200


def test_signing_in_clears_earlier_wrong_tries(login, attempt):
    login("nurse")
    for _ in range(2):
        for _ in range(4):
            attempt("wrong-password")
        assert attempt(PASSWORD).status_code == 200


def test_reply_does_not_reveal_whether_an_account_exists(login, attempt):
    login("nurse")
    unknown = attempt("wrong-password", username="nobody")
    wrong = attempt("wrong-password")
    for _ in range(4):
        attempt("wrong-password")
    locked = attempt(PASSWORD)
    assert unknown.json() == wrong.json() == locked.json() == {"detail": REFUSED}


def test_unknown_username_still_takes_the_time_of_a_password_check(client, attempt, monkeypatch):
    checked = []
    monkeypatch.setattr("app.core.sign_in.verify_password", lambda *a: checked.append(a) or False)
    attempt("wrong-password", username="nobody")
    assert len(checked) == 1


def test_empty_count_is_treated_as_zero(login, attempt):
    login("nurse")
    with SessionLocal() as db:
        db.query(User).update({"failed_login_attempts": None})
        db.commit()
    assert attempt("wrong-password").status_code == 401
    assert attempt(PASSWORD).status_code == 200
```

- [ ] **Step 2: Run them and see them fail**

- [ ] **Step 3: Implement `check_sign_in` and use it in `login`**

1. For an unknown username, check the password against a fixed throwaway hash and return `None`.
2. While locked, return `None` without counting the try.
3. When a lock has ended, set the count back to zero first.
4. On the fifth wrong try, set `locked_until` to now plus `LOCK_FOR`.
5. On a correct password, clear both fields.

SQLite returns times without a time zone and PostgreSQL returns them with one. Treat a time without a zone as UTC before comparing. An account that has been switched off keeps its own message, shown only after a correct password.

- [ ] **Step 4: Use the new text in the web app's fake server and its wrong-password test**

- [ ] **Step 5: Run both suites**. Expected: 52 server tests and 22 web tests passed

- [ ] **Step 6: Commit**: `Lock an account for 15 minutes after five wrong passwords`

---

### Task 8: Refuse the public example key (#4)

**Files:**
- Create: `backend/app/core/startup_checks.py`
- Modify: `backend/app/core/config.py`, `backend/app/main.py`, `README.md`
- Test: `backend/tests/test_startup.py`

**Interfaces:**
- Produces: `Settings.ENVIRONMENT: str = "local"`, and `secret_key_problem(settings: Settings) -> str | None`

- [ ] **Step 1: Write the failing tests**

```python
REAL_KEY = "k" * 48


@pytest.mark.parametrize("changes, refused", [
    ({}, False),
    ({"ENVIRONMENT": "production"}, True),
    ({"DATABASE_URL": "postgresql://db/mediflow"}, True),
    ({"ALLOWED_ORIGINS": ["https://mediflow.example.com"]}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "your-secret-key-change-in-production"}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "a-long-random-value"}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": REAL_KEY}, False),
])
def test_example_key_is_only_for_this_computer(changes, refused):
    values = {
        "ENVIRONMENT": "local", "DATABASE_URL": "sqlite:///./mediflow.db",
        "ALLOWED_ORIGINS": ["http://localhost:3000"], "SECRET_KEY": "your-secret-key-here",
    }
    problem = secret_key_problem(Settings(_env_file=None, **{**values, **changes}))
    assert (problem is not None) == refused


def test_server_stops_when_the_key_is_unsafe(monkeypatch):
    from app.main import app
    monkeypatch.setattr("app.main.settings.ENVIRONMENT", "production")
    monkeypatch.setattr("app.main.settings.SECRET_KEY", "your-secret-key-here")
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        with TestClient(app):
            pass
```

- [ ] **Step 2: Run them and see them fail**

- [ ] **Step 3: Implement `secret_key_problem` and call it first at startup**

The three published keys are the built-in default, the one in `docker-compose.yml` and the README's example. A published key is refused unless all three signs say local: `ENVIRONMENT` is `local`, the database is SQLite, and every allowed origin is `localhost` or `127.0.0.1`. The message:

```text
SECRET_KEY is still an example from the public repository. Set your own in backend/.env before anyone else can reach this server. To make one, run: python -c "import secrets; print(secrets.token_urlsafe(48))"
```

- [ ] **Step 4: Update the README's configuration section** with `ENVIRONMENT` and the command that makes a key

- [ ] **Step 5: Run the whole suite**. Expected: `60 passed`

- [ ] **Step 6: Commit**: `Refuse to start for others with the public example key`

---

### Finish the stage

- [ ] Run both suites and the web build once more
- [ ] In a real browser, with a throwaway database: sign in as a nurse and as a manager. Check the menu, the dashboard, the refused page and the lock message
- [ ] Get one independent review of the whole branch
- [ ] Open a pull request with `Closes #2`, `Closes #3` and `Closes #4`. Merge only when the repository owner says so
- [ ] Upgrade the real `backend/mediflow.db` with the new command, only with the owner's go-ahead

## Left for later

- Counting wrong passwords on the change-password form. It needs a signed-in session, so the risk is small.
- Asking managers for finances only in their own department. The design has no such rule.
- PostgreSQL. The upgrade is written for it but can't be tested until issue #22.
