# National: decisions

History, events, patient matching, reports and FHIR.

`make lane L=national` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Events carry IDs only. Only `mpi` may ask a region for names and birth dates.
- A change and its history entry are saved together, or neither is.
- Matching is pure computing with no database, so its tests are quick.
- Every module calls `crates/audit`, so a change there also runs the whole Rust workspace.
- A match proposal holds two patient IDs and a score. Staff open the records to compare them, so names never travel with the proposal.
- A decision on a match is one operation with `join`, `reject` or `undo`, so a join can be undone and the same version check covers all three.
- A history entry names fields but never holds values, so a password or code cannot leak through it. `record` also refuses a field whose name contains `password`, `passcode`, `secret`, `token` or `code`; a caller that really holds a medical code under that name must pick another field name. The free-text `reason` is the caller's duty: never put a secret in it.
- Entries cannot be changed through the app because a database trigger refuses update, delete and truncate. This stops mistakes in the app, not someone who owns the database; sealing the history is E7-3.
- Listing a record's history is itself a view, so it writes an entry in the same transaction. It is served at `GET /history/records/{record_id}` as the contract says. It checks the role itself (nurse, doctor or admin) because `access::allow` has no rule yet (E2-3); swap that check for `allow` when the rules exist. The page cursor is the entry's row position, which holds no personal data.
- `recent` always needs a hospital and returns only entries made by that hospital's staff, so knowing a record's ID never opens another hospital's history. An entry holds the hospital of the person who acted, not of the record, so a view by another hospital's staff is kept but not listed. Showing those needs a decision on who may see them.
- The history list calls `access::allow` before it reads, and `audit::page` holds the reading so tests can reach it while `allow` still refuses everyone. A reason, like a field name, is refused if it names a secret.
