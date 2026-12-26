# Patient web: decisions

Every patient page, and installing the web app.

`make lane L=patient-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Each page has its own check, which runs only the tests in its folder.
- Pages are designed for a phone first.
- For a proposed treatment, no answer may look like the expected one.
