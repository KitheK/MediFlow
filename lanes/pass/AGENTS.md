# Care Pass: decisions

The Care Pass code, the scan, what each procedure shows, and receipts.

`make lane L=pass` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- `services/pass` alone holds the pass keys.
- A scan gives permission for 15 minutes and for one appointment only.
- Allergies, current medicines and safety notes always appear.
- Rust, web and mobile share the test values in `contracts/vectors`, so a change there runs the shared set.
- Read "Easy to miss" in the plan before changing the scan.
- A refused scan answers 403 with one message for every reason, so staff can't learn which passes exist. The real reason goes in the history.
- A record opens without a scan only for a patient with an appointment today at the staff member's own hospital, with a reason from a fixed list, and the patient's receipt always says so.
- [The three codes and their misuse](../../docs/design/care-pass.md) is the contract's reasoning. Each misuse there names a rule, R1 to R12.
- The code is checked in this order: its shape, then its proof, then its time. A refusal for time (`Expired`) therefore always means a real code that is too old, and any other change is `Forged` or `Malformed`. The proof is compared in constant time.
- The step in a code has no leading zeros and no sign, and each base64 part must be exactly 22 characters with no padding, so one code has one spelling.
- `contracts/vectors/pass-code.json` is the shared set for Rust, web and mobile. Add a case there before changing the format, and never change a value in it to make a test pass.
