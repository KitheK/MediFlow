# Patient web: decisions

Every patient page, and installing the web app.

`make lane L=patient-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- **Before building a page,** read `docs/design/mockups/README.md` and the nearest mock-up there. Kithe approved that look. The issue, the contracts and this file win where they differ.
- Each page has its own check, which runs only the tests in its folder.
- Pages are designed for a phone first.
- For a proposed treatment, no answer may look like the expected one.
- **Sign-in from a card (`patient/join`):** the code comes after the `#`, which a browser never sends to a server, and the page replaces the address as soon as it mounts. The code and date of birth are sent only in the body. Every refusal, including an impossible date typed locally, shows one message, so the page can't tell which half was wrong. The page keeps no code or date after redeeming. MediFlow saves the passkey itself (Kithe, 2026-12-29), so the page never opens Keycloak. It says the sign-in is ready only after `save_passkey` answers. The passkey is ES256 only, because the realm accepts nothing else. A passkey that was made but not sent is kept in memory and sent again, so a lost connection doesn't leave spare passkeys on the phone. A refused one is thrown away and made again.
