# Patient web: decisions

Every patient page, and installing the web app.

`make lane L=patient-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- **Before building a page,** read `docs/design/mockups/README.md` and the nearest mock-up there. Kithe approved that look. The issue, the contracts and this file win where they differ.
- Each page has its own check, which runs only the tests in its folder.
- Pages are designed for a phone first.
- For a proposed treatment, no answer may look like the expected one.
- **Sign-in from a card (`patient/join`):** the code comes after the `#`, which a browser never sends to a server, and the page replaces the address as soon as it mounts. The code and date of birth are sent only in the body. Every refusal, including an impossible date typed locally, shows one message, so the page can't tell which half was wrong. The page keeps no code or date after redeeming. The passkey's challenge is the opaque token because the contract has no passkey-finish operation yet; when E2 adds one, replace `makePasskey`.
