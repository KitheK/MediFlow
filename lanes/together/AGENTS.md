# Together: decisions

Tests that cross lanes: contracts, the whole Rust workspace, the whole web app, access rules, parity and end-to-end journeys.

`make lane L=together` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- This set belongs to the Platform lane. A check goes here only if it needs more than one lane's code. Anything else belongs in its own lane.
- It runs at the same time as the lanes and doesn't wait for them.
- Some checks start when two lanes change in one pull request, because that is where they can disagree.
- `web-code` type-checks, lints and builds the whole web app when a page changes, because a page's own check runs only its tests. Without it, a lint error reached `main` and stopped every merge.
- The access test runs on every Rust change. One operation without a rule could open a patient's record.
