# Mobile: decisions

The Android and iPhone app.

`make lane L=mobile` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- One check runs every phone test. They share one app and one install, so splitting them would save little.
- Journeys against the real services run in the shared set, on a Mac.
- The phone's clock may be wrong, so never trust it to decide whether a code is valid.
