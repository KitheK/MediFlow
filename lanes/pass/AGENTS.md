# Care Pass: decisions

The Care Pass code, the scan, what each procedure shows, and receipts.

`make lane L=pass` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- `services/pass` alone holds the pass keys.
- A scan gives permission for 15 minutes and for one appointment only.
- Allergies, current medicines and safety notes always appear.
- Rust, web and mobile share the test values in `contracts/vectors`, so a change there runs the shared set.
- Read "Easy to miss" in the plan before changing the scan.
