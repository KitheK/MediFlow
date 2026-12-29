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
