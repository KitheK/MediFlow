# The Rust base

## What it does

This is the ground the new national system is built on. It gives every later service the same settings, logs,
database connection, way to announce that something happened and way to know who is asking. It also gives each
area of the hospital, such as patients, an empty module to fill. **No service runs yet,** so there is nothing to
open in a browser.

## How it works

The code is split into crates, which are Rust's packages.

| Crate | Purpose | State |
| --- | --- | --- |
| `platform` | Settings, logs, database, events, starting and stopping | Works |
| `cache` | Short-lived answers and request limits in Redis | A stand-in that doesn't use Redis yet. It reads the database every time and refuses every request it is asked to allow |
| `access` | Who is asking, and what they may do | Passes on who is asking. The rules are a stand-in that refuses everyone |
| `pass-code` | The codes behind a patient's QR pass | A stand-in. It refuses every code and can't make one |
| `matching` | Finding records of the same person | Empty |

**What isn't built refuses.** A stand-in never says yes, so an unfinished part can't let anyone in.

**Modules** are crates that each own one area: its addresses, its tables and what it does when something happens
elsewhere. Each keeps its tables in a part of the database of its own, called a schema. All of them are empty so
far. Their address, such as `/patients`, answers 501, which means "not built", they have no tables, and they refuse
every event.

| Module | What it will hold | Built in |
| --- | --- | --- |
| `audit` | The history of who saw and changed what | E7-2 |
| `patients` | Patients and their own details | E3-3, E3-6 |
| `resources` | Departments, staff and equipment | E4-2 |
| `accounts` | Patient accounts and printed sign-in cards | E2-4, E2-5 |
| `medicines` | Allergies, medicines and safety notes | E3-4 |
| `findings` | Conditions, procedures, vaccinations and tests | E3-5 |
| `flow` | Admissions, moves and discharges | E4-3 |
| `outcomes` | Outcomes, returns and satisfaction | E4-4 |
| `scheduling` | Appointments | E5-2 |
| `decisions` | Proposed treatments and the patient's answers | E5-3 |
| `worklist` | What is waiting for staff | E5-4 |
| `careview` | What staff see after scanning a Care Pass, and the patient's receipt | E6-5, E6-6 |
| `reports` | Reports, kept away from the live tables | E7-6 |
| `exchange` | Sharing records with other systems in the FHIR format | E7-7 |

Every change must be written to the history in the same transaction. Until `audit` is built, writing to the history
fails, so no module can save a change without it.

**Who is asking** is either a person, called an `Actor`, or another service. `access` finds out once for each
request, and code that needs to know simply asks for one. If there is none, the answer is 401, "not signed in".
Sign-in isn't built, so for now nobody is known.

**Settings** come from the environment. A missing or wrong one stops the program. The error names the setting but
never repeats its value, because it could be a password. With a wrong `DATABASE_URL`, it says only that the database
didn't answer.

| Setting | Meaning |
| --- | --- |
| `REGION` | `north`, `south` or `national` |
| `DATABASE_URL` | The region's PostgreSQL database |
| `PASS_PUBLIC_KEY` | Checks that a permission to open a record after a scan really came from the `pass` service |
| `REDIS_URL` | Optional, and not used yet |
| `LISTEN` | Address and port. Without it, port 8080 |

**Events** tell other parts that something changed. `publish` writes the event in the same transaction as the
change:

```mermaid
sequenceDiagram
  participant M as A module
  participant D as PostgreSQL
  M->>D: begin
  M->>D: save the change
  M->>D: publish the event
  M->>D: commit
  Note over D: Both are saved, or neither is
```

The rule is that an event carries IDs, never a name or a medical detail. Each keeps its position and its
transaction number, so the worker that will send them can't skip one that finished late.

## Where the code is

| Folder | Holds |
| --- | --- |
| [crates/platform](../../crates/platform/) | The shared base. Its event table is in `migrations` |
| [crates/cache](../../crates/cache/), [crates/pass-code](../../crates/pass-code/), [crates/matching](../../crates/matching/) | The other shared crates |
| [crates/access](../../crates/access/) | Who is asking, and the rules |
| [crates/audit](../../crates/audit/), [crates/patients](../../crates/patients/), [crates/resources](../../crates/resources/) | The first three modules |
| The other folders in [crates](../../crates/) | One module each, under the name in the table above |
| [Cargo.toml](../../Cargo.toml) | Every dependency and its version |

Built in [#129](https://github.com/KitheK/MediFlow/pull/129), [#130](https://github.com/KitheK/MediFlow/pull/130),
[#131](https://github.com/KitheK/MediFlow/pull/131), [#132](https://github.com/KitheK/MediFlow/pull/132) and
[#133](https://github.com/KitheK/MediFlow/pull/133).
Decisions: [lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

You need Rust and Docker. `make rust-test` starts a test database on port 55432 and runs every Rust test. `make db-stop`
removes the database again.

## Not built yet

- What the modules do. The issue that builds each one is in the table above.
- The five services: `gateway`, `core`, `worker`, `pass` and `mpi`. They arrive empty first, in the last part of
  E1-1.
- Sign-in and the rules for who may do what (E2-2, E2-3).
- The real cache (E1-12), and everything about passes.
