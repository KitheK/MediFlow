# Records: decisions

Patients, allergies, medicines, conditions and tests.

`make lane L=records` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Patients migrate before other modules, which point at them. A change to `crates/patients` therefore also runs the whole Rust workspace.
- Medicines and allergies are lists only, with no dose advice.
- Codes come from a small sample list, because full SNOMED CT files are licensed.
