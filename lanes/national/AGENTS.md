# National: decisions

History, events, patient matching, reports and FHIR.

`make lane L=national` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Events carry IDs only. Only `mpi` may ask a region for names and birth dates.
- A change and its history entry are saved together, or neither is.
- Matching is pure computing with no database, so its tests are quick.
- Every module calls `crates/audit`, so a change there also runs the whole Rust workspace.
- Matching gives three answers. Match means both names agree and the score is at least 0.93. Unsure goes to a person and is never joined. A birth date with one field wrong, such as a day off by one, is always Unsure, because it can't be told from two relatives with one name.
- A move costs only the address weight (0.10). A birth date with no field alike, or a year more than 10 apart, scores 0 without looking at names, which keeps a father and son with one name apart.
- Twins whose given names are one edit apart, such as Maria and Marta, with the same address and birth date, look like a typing mistake and are matched. The answer key leaves them out. E7-5 must treat such a match as Unsure when two regions both hold them at the same address.
- The answer key is made from a seed in `crates/matching/tests/key`, so it is not a file to keep in step. Two seeds are tested.
