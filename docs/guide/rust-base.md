# The Rust base

## What it does

This is the ground the new national system is built on. It gives every later service the same settings, logs,
database connection, way to announce that something happened and way to know who is asking. It also gives each
area of the hospital, such as patients, an empty module to fill.

**The five services start, but most of them do little yet.** Only `audit`, `patients`, `medicines`, `findings` and the start of `mpi` do real work so far. `GET /history/records/{record_id}` answers nurses, doctors and admins who are signed in. `patients` lets them register, search for, open, change and archive a patient, and keep a patient's contacts, read its history and, for `mpi`, its matching fields (below). Every other address except `/health/live`, the history, the `patients` addresses, the clinical addresses below and `mpi`'s event and match addresses below answers "not built" or "not found".

## How it works

The code is split into crates, which are Rust's packages.

| Crate | Purpose | State |
| --- | --- | --- |
| `platform` | Settings, logs, database, errors, health checks, limits, events, starting and stopping | Works |
| `cache` | Short-lived answers and request limits in Redis | Works. Keeps department lists for 10 minutes and dashboard figures for 30 seconds, and counts requests for every copy of the gateway. It has no key for a patient, only for a hospital's department list or dashboard. It can't check what is put under those, so the code that fills them must leave patient details out. A change clears the list at once, or soon after Redis comes back. In one rare case an old list can last up to 10 minutes: Redis is away during the change, and the program that made it stops before Redis comes back. If Redis is stopped or frozen, answers are loaded from the database at most 150 ms later and each copy counts alone |
| `access` | Who is asking, and what they may do | Works. It reads the sign-in token, and takes the rules from `x-callers` in the contracts when the program is built |
| `pass-code` | The codes behind a patient's QR pass | Makes and checks the changing code, with test values in `contracts/vectors/pass-code.json` for web and mobile to share. The signed permission is still a stand-in that refuses everything |
| `matching` | Finding records of the same person | Works. Scores two records as Match, Unsure or NoMatch |

**How matching decides.** `matching` compares two records (given name, family name, birth date, address), after removing case, accents and
extra spaces, and tries the two names in both orders. The answer is `Match` (join them), `Unsure` (a person must decide) or `NoMatch`.
- Two records join by themselves only if the given names are exactly the same. A family name may hold one typing mistake.
- If the given and family names were entered the wrong way round, both must be exactly the same once swapped back.
- Possible twins always go to a person: people with the same birth date and family name whose given names differ, even by one letter. So
  does a real person whose given name was mistyped once, because the two look the same.
- Two newborns with one family name and no given name yet also go to a person.
- A birth date with one field wrong never joins. It goes to a person only when the names and address agree closely. A day and
  month swapped can still join.
- A new address costs little, because people move.
- Two different people whose names, birth date and address are all the same would be joined. Nothing in those four fields can tell them apart.

**What isn't built refuses.** A stand-in never says yes, so an unfinished part can't let anyone in.

**Services** are the programs that run.

| Service | What it will do | What it does now |
| --- | --- | --- |
| `gateway` | The front door: every request from outside comes through it | Answers 501 to everything except `/health/live`, which answers 200 |
| `core` | Runs all 14 modules for one region | Prepares the database and answers for each module |
| `worker` | Sends each event to every module and the national service | Can do so in a loop, in order, but only when `DELIVER_EVENTS=1`. By default it starts, and warns that events are saved but not sent |
| `pass` | Issues and checks Care Passes | Answers 501 to everything except `/health/live`, which answers 200 |
| `mpi` | Finds records of the same person across regions | Takes in patient events from the `worker`, gives each person one national number and saves unsure matches as proposals (below). Its list address `GET /matches` and decision address `POST /matches/{match_id}/decision` are described below; any other address answers 404 |

Each starts in the same order, and any step that fails stops it. `gateway` skips the two database steps.

```mermaid
flowchart LR
  settings[Read settings] --> connect[Connect to the database] --> tables[Bring its schemas up to date] --> listen[Listen for requests]
```

`core` has the only list of modules, and `worker` uses the same one, so a module can't be in one and missing from
the other. A test fails if a module with tables isn't on the list. Two copies of `core` can start at the same time
without upsetting the database.

**Modules** are crates that each own one area: its addresses, its tables and what it does when something happens
elsewhere. Each keeps its tables in a part of the database of its own, called a schema. Only `audit`, parts 1 to 5 of `patients`, `medicines` and `findings` are built. The others are empty so
far: their address, such as `/resources`, answers 501, which means "not built", they have no tables, and they refuse
every event. Any other address in `core`, except `/health/live`, the history of a record, the `patients` addresses and the clinical addresses below, answers 404, "not found".

| Module | What it will hold | Built in |
| --- | --- | --- |
| `audit` | The history of who saw and changed what | E7-2 |
| `patients` | Patients and their own details. E3-3 parts 1 to 5 have registering, opening, search, change, archive, contacts, history and matching fields | E3-3, E3-6 |
| `resources` | Departments, staff and equipment | E4-2 |
| `accounts` | Patient accounts and printed sign-in cards | E2-4, E2-5 |
| `medicines` | Allergies, medicines and safety notes. Adding, listing, opening and correcting are built, and `core` serves them | E3-4 |
| `findings` | Conditions, procedures, vaccinations and tests. E3-5 adds, lists, opens and changes entries | E3-5 |
| `flow` | Admissions, moves and discharges | E4-3 |
| `outcomes` | Outcomes, returns and satisfaction | E4-4 |
| `scheduling` | Appointments | E5-2 |
| `decisions` | Proposed treatments and the patient's answers | E5-3 |
| `worklist` | What is waiting for staff | E5-4 |
| `careview` | What staff see after scanning a Care Pass, and the patient's receipt | E6-5, E6-6 |
| `reports` | Reports, kept away from the live tables | E7-6 |
| `exchange` | Sharing records with other systems in the FHIR format | E7-7 |

Every change must be written to the history in the same transaction, and so must every view of a record. `audit`
keeps that history in its own table. A module calls `audit::record` inside the transaction that makes the change, so
if the entry cannot be saved the change is not saved either. An entry names who did it, their role, what they did
(viewed, created, changed, archived or refused), which part and record, and the names of the fields touched. It never
holds the values, and a field name or reason that contains `password`, `passcode`, `secret`, `token` or `code` is refused.
In a typed reason, any word that mixes letters and digits, or has six or more digits, is saved as `[removed]`. An emergency reason
is never refused, so it can't hold up care: if it mentions a password, passcode, secret or token, the whole text is saved as
`[removed]`. A password made only of letters, with nothing to say it is one, can't be recognised.
The database refuses to update, delete or truncate an entry. `GET /history/records/{record_id}` lists the newest entries for one
record to nurses, doctors and admins, one page at a time, after `access::allow` has agreed (a wrong role or a blank emergency reason gets 403), and opening that list is itself recorded. Anyone else is
refused, and so is anyone who is not signed in or has no hospital. Staff see only what their own hospital's staff did. If
another hospital's staff opened the record, for example with a Care Pass, that isn't in the list yet.

**Who is asking** is either a person, called an `Actor`, or another service. `access` finds out once for each
request, and code that needs to know simply asks for one. If there is none, the answer is 401, "not signed in".

It reads the sign-in token that Keycloak signed. The token counts only if one of Keycloak's current keys signed it, it came from
the address in `SIGN_IN_URL`, it is meant for MediFlow, and it hasn't expired. The clocks may differ by 30 seconds. A person must
have exactly one of the seven roles. A service is recognised by its own client name, which no person can sign in through.

Keycloak's public keys are fetched when first needed and again after five minutes. If Keycloak can't be reached, the keys already
held keep working, so people who are signed in can carry on. With no keys at all, a request with a readable token gets 503 instead of 401
wherever sign-in is needed, because the person did nothing wrong. Addresses open to everyone still answer. A key nobody knows causes at most one new fetch every ten seconds.

**What a person may do** comes from `access::allow`. An operation with no rule is refused. A role not in the contract's list is refused. Staff can open only records of their own hospital, and only an admin is exempt. A reason sent with the request must not be blank, or the request is refused. A reason does not skip the hospital check, so emergency access at another hospital is refused, and `allow` logs nothing. Recording an emergency use stays with the handler, through `audit::record`. A service passes `access::allow_service` only for an operation whose contract names it.

**Settings** come from the environment. A missing or wrong one stops the program. The error names the setting but
never repeats its value, because it could be a password. With a wrong `DATABASE_URL`, it says only that the database
didn't answer.

| Setting | Meaning |
| --- | --- |
| `REGION` | `north`, `south` or `national` |
| `DATABASE_URL` | The region's PostgreSQL database |
| `PASS_PUBLIC_KEY` | Checks that a permission to open a record after a scan really came from the `pass` service |
| `SIGN_IN_URL` | Address of Keycloak's `mediflow` realm, as it appears in the tokens. It must be `https`, except on your own computer |
| `SIGN_IN_KEYS_URL` | Optional. Where to fetch Keycloak's public keys, if the services reach it at another address |
| `REDIS_URL` | Optional. Without it, the cache keeps nothing and each copy counts requests alone |
| `LISTEN` | Address and port. Without it, port 8080. `gateway` reads only this and the two limit settings below |
| `DB_CONNECTIONS` | Most database connections a service keeps open. Without it, 10 |
| `MAX_BODY_BYTES` | Largest request body accepted. Without it, 1 MiB |
| `REQUEST_TIMEOUT_SECONDS` | Longest a request may take. Without it, 30 |
| `DELIVER_EVENTS` | Worker only. Set to `1` to send events. Without it, the worker sends nothing |
| `NATIONAL_URL` | Worker only, optional. Address of the national service. Without it, events go to the modules only |
| `SEAL_BUCKET` | Worker only, optional. Bucket for the daily seals, created with object lock on. Needs `SEAL_ACCESS_KEY` and `SEAL_SECRET_KEY`; `SEAL_ENDPOINT` and `SEAL_REGION` are optional. Without it, nothing is sealed |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional. Where to send traces. Without it, nothing is exported |

**Limits, stopping and checks.** Every service wraps its addresses in the same rules:

- `serve` reads `MAX_BODY_BYTES` and `REQUEST_TIMEOUT_SECONDS` itself, so changing them changes the limits of every service.
- A request with a body over the size limit is refused with 413, and one that takes longer than the time limit with 408. Neither reaches the handler's answer, and both are refused cleanly.
- When a service is told to stop (Ctrl+C or the stop signal of a restart), it stops taking new requests, finishes every request already in progress and only then exits. No answer is cut off.
- Every answer says `Cache-Control: no-store`, so a browser doesn't save a patient's details on a computer that others use.
- `/health/live` answers 200 while the program runs. `platform::ready` gives a `/health/ready` address that answers 200 while the database answers and 503 when it doesn't. A service adds it to its router when it wants it.
- Errors use `ApiError`: 400, 404, 409 or 500 with the shared shape from `contracts/common.yaml`, such as `{"code":"outdated_version","message":"Somebody else changed this. Open it again, then make your change."}`. The 409 code is `outdated_version`, except that registering a patient who may already exist answers 409 `possible_duplicate`. A database or other internal error always answers 500 `internal`, and its text is never sent or logged, because it could hold a value.
- Logs are JSON, one INFO line per request with its method, address, status and time, for successful requests too. The address is written as the program defines it, such as `/patients/{patient_id}`, and never as it was typed. An unknown one is written as `no such address`. So a name typed into an address, a body, a header or a query never appears. Tests send made-up names through each of these and check that none was written.
- Traces are sent with OpenTelemetry only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Each request is one span holding its method and route pattern, the same two things the log holds, and nothing else: no log lines, no headers, no body. A test sends made-up names through an address, a header, a query and a body and checks that no exported span has any of them.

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
transaction number, so the worker can't skip one that finished late.

**The worker** can send events in order. It stays off unless `DELIVER_EVENTS` is `1`, because every module's `on_event` still refuses, so the first event would stop the queue for good. Once on, it calls every module's `on_event`, and `POST /internal/events` of the national
service when `NATIONAL_URL` is set, with the event and the worker's `region` as the contract's envelope. It notes each target that took an event and only then moves on, so stopping it at
any moment loses no event and repeats none, except that a call that finished just before a crash is made once more, which
the receivers must accept. A target that fails holds back every later event until it works.

The worker also guards the national history. From the moment it starts, it adds each entry to a chain in which every
hash covers the one before, so changing or removing one old entry breaks the chain from there on. It waits until an entry is
older than a minute and every transaction that began before it has finished, so an entry that commits late is not skipped.
`worker check` chains whatever is still waiting, recomputes the chain and names the first entry that was changed or removed;
it fails if an old entry could not be chained. When `SEAL_BUCKET` is set, the worker also writes a seal once a day (day, last
position, hash) to a bucket with object lock, once and with a lock that cannot be shortened, and only after every entry of
that day is chained. The storage then refuses to
remove what was written. A newer version or a delete mark can still be put on top of it, so `worker check` looks at every version
of every seal, and fails if one was written over, deleted, not locked, or doesn't match the chain. That catches a chain that was
rewritten whole. It also fails if a day after the first seal has none, or if nothing is sealed yet although the history is two days
old. The two newest days may still be waiting. If the worker was stopped, it seals the days it missed when it starts again.

## Where the code is

| Folder | Holds |
| --- | --- |
| [crates/platform](../../crates/platform/) | The shared base. Its event table is in `migrations` |
| [crates/cache](../../crates/cache/), [crates/pass-code](../../crates/pass-code/), [crates/matching](../../crates/matching/) | The other shared crates |
| [crates/access](../../crates/access/) | Who is asking, and the rules |
| [crates/audit](../../crates/audit/), [crates/patients](../../crates/patients/), [crates/resources](../../crates/resources/) | The first three modules |
| The other folders in [crates](../../crates/) | One module each, under the name in the table above |
| [services](../../services/) | The five services. The list of modules is in `core/src/lib.rs` |
| [Cargo.toml](../../Cargo.toml) | Every dependency and its version |

Built in [#129](https://github.com/KitheK/MediFlow/pull/129), [#130](https://github.com/KitheK/MediFlow/pull/130),
[#131](https://github.com/KitheK/MediFlow/pull/131), [#132](https://github.com/KitheK/MediFlow/pull/132),
[#133](https://github.com/KitheK/MediFlow/pull/133) and [#119](https://github.com/KitheK/MediFlow/pull/119).
Decisions: [lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

You need Rust and Docker. `make rust-test` starts a test database on port 55432 and runs every Rust test. `make db-stop`
removes the database again.

To see `core` answer, start it in one Bash terminal. The key is a public example, only for trying
things out.

```bash
make db
export REGION=north
export PASS_PUBLIC_KEY=11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=
export SIGN_IN_URL=http://localhost:18080/realms/mediflow
cargo run -p core-service
```

Then ask it for something in another. The first answers 501 and the second 404. Ctrl+C stops `core`.

```bash
curl -i http://localhost:8080/resources
curl -i http://localhost:8080/nowhere
```

## The national patient index

`mpi` gives each person one national number across regions. It keeps only a patient's ID, region, name, birth date and
address for matching, never anything medical.

- **How a record arrives.** The `worker` sends each `patient.created` event to `POST /internal/events`, which only the `worker` may call. The event holds IDs only, so `mpi` asks the event's region for that patient's matching fields. The addresses of the regions are the setting `REGION_URLS`, such as `north=http://north:8080,south=http://south:8080`. A region it has no address for, or that does not answer, makes `mpi` answer 502, so the `worker` tries again. The same event twice changes nothing. A `patient.changed` event is taken in but not used yet: a corrected name or address does not reach `mpi` until the last part, which must also write a history entry that names only the fields that differ.
- **Same person in two regions.** The new record is scored against records with the same birth year or the same family name. A `Match` with a record from a different region joins them under one number at once, but only when every record under one number is a `Match` with every record under the other, all from different regions, and no pair between them is waiting for a person or was rejected or undone. Otherwise the pair stays a proposal, so a third record never joins people who wait for a person. When the new record is Match or Unsure with more than one record of the same region, every pair stays a proposal, also its pairs with other regions, so it is never joined to one of them by chance. Two records of one region are never joined by themselves, because that region already treats them as two people.
- **Unsure goes to a person.** An `Unsure` score is saved as a proposal and joins nothing. A proposal holds two patient IDs and a score, never a name. Each new record, each proposal and each patient a join moves is written to the history. 
- **A person decides.** `GET /matches` lists proposals newest first (optional `status`, `limit`, `after`) for doctors and admins, and each listing is written to the history as a view. `POST /matches/{match_id}/decision` takes `join`, `reject` or `undo` and the proposal's `version`. `join` and `reject` need a proposed match and `undo` a joined one, otherwise the answer is 409 `step_refused`; an old version is 409 `outdated_version`. A joined match remembers the records it moved and their old number, so `undo` gives them that number back, also after an automatic join. `undo` is refused when the moved records no longer share one number. Each decision writes the history. `match.proposed` is published when a proposal is opened, `match.joined` when a join happens and `match.undone` on an undo; a reject publishes nothing. The events hold the record ID only. A person's `join` is also refused with 409 `step_refused` when any other proposed, rejected or undone match sits between the two groups of records, so a join never brings together a pair that still waits or was rejected.

## Not built yet

- Corrections in `mpi` (E7-5, last part): a `patient.changed` event is ignored, so a corrected name, birth date or address is not scored again.
- Services sending their own tokens: the `worker` sends only `x-service-name: worker` and `mpi` only `x-service-name: mpi`, but `access::protect` reads a bearer token. So `mpi` refuses the `worker` with 401, and every region refuses `mpi`, until services send their own tokens. No patient reaches the index yet. A pair is also compared only when the birth years are the same or the family names are exactly alike, so a record with a mistyped year and a mistyped family name is never proposed.
- What the modules do, except `audit`, `medicines`, part of `patients` and `findings`. `patients` still lacks a patient's own `/my` addresses (E3-6) and the refusal to archive a patient in a bed. E3-3 is finished without that refusal: archiving does not check for a bed yet, and it waits for the admissions module (`flow`, E4-3).
- What the other modules do. The issue that builds each one is in the table above.
- Traces, which follow one request through several services. They are the rest of E1-3. Only logs work so far.
- What the services do: `gateway` (E1-6) and `pass` (E6-3, E6-4, E6-7).
- One command that starts the whole system (E1-4).
- Services asking for their own token before they call each other. Reading such a token works.
- Emergency access at another hospital is refused until its use can be saved in the patient's history.
- Everything about passes except the changing code itself: issuing, scanning and the signed permission.

## Patients

`patients` keeps two tables, `patients.patients` and `patients.contacts`. A new patient or contact starts at `version` 1; every save raises it by one.

| Address | What it does |
| --- | --- |
| `POST /patients` | Registers a patient. The same first name, last name and birth date as an active patient answers 409 `possible_duplicate` until the request sends `confirm_duplicate`. A medical record number already in use answers 422 |
| `POST /patients/search` | Finds patients by the start of a first or last name, an exact birth date or an exact medical record number, in any mix. The body says what to look for, so no name reaches an address. An empty search answers 422. Archived patients are left out unless `include_archived` is true. Pages follow `limit` (1 to 100, 20 if left out) and `after`, and the answer's `next` is `null` on the last page. Each patient returned is written to the history as a view |
| `GET /patients/{patient_id}` | Opens one patient and records the view. An unknown one answers 404 |
| `PATCH /patients/{patient_id}` | Changes only the fields sent, with the `version` that was read. A field sent as `null` is cleared, except names, birth date and sex. An old `version` answers 409 `outdated_version`, and an archived patient answers 409 `patient_archived`. A change that alters nothing saves nothing and keeps the version. The history names the fields that changed, never their values |
| `POST /patients/{patient_id}/archive` | Archives a patient with the `version` that was read. The record is kept and left out of search. Archiving twice answers 409 `patient_archived` |
| `GET /patients/{patient_id}/contacts` | Lists the patient's contacts in pages, and records the view |
| `POST /patients/{patient_id}/contacts` | Adds a contact with a name and relationship, and optionally a phone, an email and `emergency`. An archived patient answers 409 `patient_archived` |
| `PATCH /patients/{patient_id}/contacts/{contact_id}` | Changes only the fields sent, with the contact's `version`. An old one answers 409 `outdated_version`. A change that alters nothing saves nothing |
| `DELETE /patients/{patient_id}/contacts/{contact_id}?version=` | Removes a contact. The `version` is required, so a stale screen can't remove a contact somebody just changed |
| `GET /patients/{patient_id}/history` | Lists who registered, opened, changed or archived the patient and who changed contacts, newest first, in pages. Each entry names the fields that changed, never their values. It shows what the caller's own hospital did. Reading it is recorded. An unknown patient answers 404 |
| `POST /internal/patients/matching-fields` | Only the `mpi` service may call it. Takes 1 to 100 patient ids and returns each existing patient's name, birth date, sex, address, phone and email, with no insurance or medical detail. Unknown ids are left out. Without a service sign-in it answers 401, any other caller 403, and a bad list 422 |

Only nurses, doctors and admins may use them, except the matching-fields call, which answers only to `mpi`. `mpi` reading a patient is written to the history as a view of the part `matching_fields`, under one fixed ID that stands for `mpi`. Registering writes to the history in the same transaction and announces
`patient.created`. Errors name the fields that were refused, never what was typed: a body of the wrong type, or an address that is not a patient id, is refused without repeating it. Two registers of the same name and birth date at the same moment are made to take turns, so the second one is asked to confirm. Finding one patient among a million takes under 50 ms in a test that fills the table first. Changing and archiving announce `patient.changed` and `patient.archived`.

## Allergies, medicines and safety notes

`medicines` keeps these three lists for a patient in `medicines.entries`, under the clinical contract's address `/patients/{patient_id}/clinical/{kind}`, where `kind` is `allergy`, `medicine` or `safety_note`. The other five kinds belong to `findings` (below). `core` mounts this address, so signed-in staff can reach it. Only nurses, doctors and admins may use it. It holds lists only: a medicine's dose is text the prescriber wrote, and MediFlow never works out or checks one.

| Address | What it does |
| --- | --- |
| `GET .../{kind}` | Lists entries, newest first, in pages, and records the view. An empty list means nobody has asked yet |
| `POST .../{kind}` | Adds an entry with a code, name, date and source. The server sets the author. An allergy may have a severity, a medicine a dose, and a field that does not suit the kind answers 422. An archived patient answers 409 |
| `GET .../{kind}/{entry_id}` | Opens one entry with its current `version`, and records the view. An entry of another kind or patient answers 404 |
| `PATCH .../{kind}/{entry_id}` | Corrects, stops (`resolved`) or withdraws (`entered_in_error`) an entry. It needs the `version` read last; an outdated one answers 409 `outdated_version` and changes nothing. Only name, date, status, severity, dose and notes may be sent, and `null` clears severity, dose or notes. Sending what is already saved changes nothing, but the answer shows the entry, so it is recorded as a view. A withdrawn entry answers 409 `entry_withdrawn`, and an archived patient answers 409 |

**"No known allergies" is an answer, "not asked yet" is an empty list.** The first is one active allergy named `No known allergies` with the code value `NKA`. It cannot be added beside another active allergy, and an active allergy cannot be added beside it: both answer 409. An entry whose status is not `active`, such as a resolved childhood allergy, is never refused for this reason. The name `No known allergies` is accepted only with the code `NKA`, and `NKA` only with that name, and it carries no severity. An entry cannot be added as `entered_in_error`, and a sent `author_id` is refused, because the author is always the signed-in person. Entries are never deleted, and the code, author and source never change. The history names who added or viewed an entry, never what it says.

**Corrections keep the old version.** Every save, including the first, writes the entry as it was saved into `medicines.entry_versions`, one row per version, so a correction never overwrites what was written before. A stopped medicine is only marked `resolved`, so it stays in the list and the history. Making a resolved allergy active again follows the same `No known allergies` rule as adding one. The history of a change names the fields that changed, never their values.

## Findings

`findings` keeps `findings.entries`. It serves five of the eight kinds in the clinical contract: `condition`, `procedure`, `vaccination`, `test_request` and `test_result`. Each has a fixed address of its own, such as `/patients/{patient_id}/clinical/condition`, which the server matches before the `{kind}` address of `medicines`. So `core` serves all eight kinds. Four operations work.

| Address | What it does |
| --- | --- |
| `GET .../condition` and the other four | Lists entries newest first in pages, including withdrawn ones, and records each view. An unknown patient answers 404 |
| `POST .../condition` and the other four | Adds an entry with a code, name, date and source, at `version` 1. The author is the signed-in account. The code must be in the small sample list (`mediflow-sample`), because full SNOMED CT files are licensed. A field that does not suit the kind, such as a dose or a unit on a condition, answers 422, but `null` is accepted anywhere. A `severity` (`mild`, `moderate` or `severe`) is for conditions only. A `request_id` is for a result only and must be a test request of the same patient that was not withdrawn, or it answers 422 |
| `GET .../condition/{entry_id}` and the other four | Opens one entry with its current `version`, and records the view. An entry of another patient or kind answers 404 |
| `PATCH .../condition/{entry_id}` and the other four | Changes `name`, `on_date`, `status`, `notes`, `severity` and, for results, `value`, `unit`, `normal_range` and `request_id`. It needs the `version` read before: an old one answers 409. `null` clears an optional field. The code, author and source can't change |

- A result must have a `value`, and keeps its `unit` and `normal_range` as sent.
- A new test request is always `active`. A change can withdraw a request (`entered_in_error`) or correct its other fields, but never sets it `resolved` or back to `active` by hand: only a result closes it, and a resolved request stays resolved unless withdrawn.
- Adding is in the history and sends the listed event `record.changed`, with only the patient, the entry, the author and the version.

**Corrections keep the old version.** Every save, including the first, writes the entry as it was into `findings.entry_versions`, one row per version, so a corrected result still shows the value first written. Setting `status` to `entered_in_error` withdraws an entry. It stays in lists, and a withdrawn entry can't be changed again (409 `entry_withdrawn`). A change that alters nothing saves nothing and keeps the version. The history of a change names the fields that changed, never their values.

**A requested test stays open until its result arrives.** A new test request is `active`. Adding a result that names it in `request_id` makes the request `resolved`, with a new version, in the same save. Naming a request of another patient, or one that does not exist, answers 422 and changes nothing.
