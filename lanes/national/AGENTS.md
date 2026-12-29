# National: decisions

History, events, patient matching, reports and FHIR.

`make lane L=national` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Events carry IDs only. Only `mpi` may ask a region for names and birth dates.
- A change and its history entry are saved together, or neither is.
- Matching is pure computing with no database, so its tests are quick.
- Every module calls `crates/audit`, so a change there also runs the whole Rust workspace.
- Matching gives three answers. Match means the given names are identical, the family names agree and the score is at least 0.93. Unsure goes to a person and is never joined. A birth date with one field wrong never matches, and is Unsure only when the names and address agree closely, because it can't be told from two relatives with one name.
- **Kithe decided on 2026-12-29 that possible twins always go to a person.** So any difference in the given name, even one letter, stops a Match. No kind of typing mistake is let through: Maria and Marta differ by one letter, Marc and Marco by an added one, Christian and Christina by two swapped ones. The price is that a mistyped given name also waits for a person.
- An empty name agrees with nothing. Two people with one birth date and family name are at least Unsure, whatever their given names and addresses, so unnamed newborns and twins with no address reach a person too. In the answer key, twins never share a given name. Every other chance match between two made-up people stays in it and counts as wrong.
- A move costs only the address weight (0.10). A birth date with no field alike, or a year more than 10 apart, scores 0 without looking at names, which keeps a father and son with one name apart.
- The answer key is made from a seed in `crates/matching/tests/key`, so it is not a file to keep in step. Two seeds are tested.
- A match proposal holds two patient IDs and a score. Staff open the records to compare them, so names never travel with the proposal.
- A decision on a match is one operation with `join`, `reject` or `undo`, so a join can be undone and the same version check covers all three.
- A history entry names fields but never holds values, so a password or code cannot leak through it. `record` also refuses a field whose name contains `password`, `passcode`, `secret`, `token` or `code`; a caller that really holds a medical code under that name must pick another field name. In typed text (`reason` and the emergency reason), a word that mixes letters and digits or has six or more digits is saved as `[removed]`, which covers Care Pass and card codes. An emergency reason is never refused, because that would hold up urgent care: if it names a password, passcode, secret or token, the whole text becomes `[removed]`. The word `code` doesn't count there, because of "code blue". This also removes harmless words such as `B12`, which is the safer mistake. A password of letters only can't be recognised, so a caller must still never put one there.
- Entries cannot be changed through the app because a database trigger refuses update, delete and truncate. This stops mistakes in the app, not someone who owns the database; sealing the history is E7-3.
- Listing a record's history is itself a view, so it writes an entry in the same transaction. It is served at `GET /history/records/{record_id}` as the contract says. It checks the role itself (nurse, doctor or admin) because `access::allow` has no rule yet (E2-3); swap that check for `allow` when the rules exist. The page cursor is the entry's row position, which holds no personal data.
- `recent` always needs a hospital and returns only entries made by that hospital's staff, so knowing a record's ID never opens another hospital's history. An entry holds the hospital of the person who acted, not of the record, so a view by another hospital's staff is kept but not listed. Showing those needs a decision on who may see them.
- The history list calls `access::allow` before it reads, and `audit::page` holds the reading so tests can reach it while `allow` still refuses everyone. A reason, like a field name, is refused if it names a secret.
