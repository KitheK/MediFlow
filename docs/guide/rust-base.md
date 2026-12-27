# The Rust base

## What it does

This is the ground the new national system is built on. It gives every later service the same settings, logs,
database connection and way to announce that something happened. **No service runs yet,** so there is nothing to
open in a browser.

## How it works

The code is split into crates, which are Rust's packages.

| Crate | Purpose | State |
| --- | --- | --- |
| `platform` | Settings, logs, database, events, starting and stopping | Works |
| `cache` | Short-lived answers and request limits in Redis | A stand-in. It reads the database every time and refuses every request it is asked to allow |
| `pass-code` | The codes behind a patient's QR pass | A stand-in. It refuses every code |
| `matching` | Finding records of the same person | Empty |

**What isn't built refuses.** A stand-in never says yes, so an unfinished part can't let anyone in.

**Settings** come from the environment. A missing or wrong one stops the program and names the setting, but never
repeats its value, because it could be a password.

| Setting | Meaning |
| --- | --- |
| `REGION` | `north`, `south` or `national` |
| `DATABASE_URL` | The region's PostgreSQL database |
| `PASS_PUBLIC_KEY` | The key that proves a pass is real |
| `REDIS_URL` | Optional |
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

An event carries IDs, never a name or a medical detail. Each keeps its position and its transaction number, so the
worker that will send them can't skip one that finished late.

## Where the code is

| Folder | Holds |
| --- | --- |
| [crates/platform](../../crates/platform/) | The shared base. Its event table is in `migrations` |
| [crates/cache](../../crates/cache/), [crates/pass-code](../../crates/pass-code/), [crates/matching](../../crates/matching/) | The other three |
| [Cargo.toml](../../Cargo.toml) | Every dependency and its version |

Built in [#129](https://github.com/KitheK/MediFlow/pull/129) and
[#130](https://github.com/KitheK/MediFlow/pull/130). Decisions: [lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

You need Rust and Docker. `make rust-test` starts a test database on port 55432 and runs every test. `make db-stop`
removes the database again.

## Not built yet

- The hospital modules, such as patients and visits, and the five services: `gateway`, `core`, `worker`, `pass`
  and `mpi`. They arrive empty first, in the later parts of E1-1.
- The real cache (E1-12), and everything about passes.
