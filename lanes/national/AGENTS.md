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
- A history entry names fields but never holds values, so a password or code cannot leak through it. `record` also refuses a field whose name contains `password`, `passcode`, `secret`, `token` or `code`; a caller that really holds a medical code under that name must pick another field name. In typed text (`reason` and the emergency reason), a word that mixes letters and digits or has six or more digits is saved as `[removed]`, which covers Care Pass and card codes. An emergency reason is never refused, because that would hold up urgent care: if it names a password, passcode, secret or token, the whole text becomes `[removed]`. The word `code` doesn't count there, because of "code blue". This also removes harmless words such as `B12`, which is the safer mistake. A password of letters only can't be recognised, so a caller must still never put one there.
- Entries cannot be changed through the app because a database trigger refuses update, delete and truncate. This stops mistakes in the app, not someone who owns the database; sealing the history is E7-3.
- Listing a record's history is itself a view, so it writes an entry in the same transaction. It is served at `GET /history/records/{record_id}` as the contract says. It checks the role itself (nurse, doctor or admin) because `access::allow` has no rule yet (E2-3); swap that check for `allow` when the rules exist. The page cursor is the entry's row position, which holds no personal data.
- `recent` always needs a hospital and returns only entries made by that hospital's staff, so knowing a record's ID never opens another hospital's history. An entry holds the hospital of the person who acted, not of the record, so a view by another hospital's staff is kept but not listed. Showing those needs a decision on who may see them.
- The history list calls `access::allow` before it reads, and `audit::page` holds the reading so tests can reach it while `allow` still refuses everyone. A reason, like a field name, is refused if it names a secret.
