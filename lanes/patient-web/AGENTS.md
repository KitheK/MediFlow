# Patient web: decisions

Every patient page, and installing the web app.

`make lane L=patient-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- **Before building a page,** read `docs/design/mockups/README.md` and the nearest mock-up there. Kithe approved that look. The issue, the contracts and this file win where they differ.
- Each page has its own check, which runs only the tests in its folder.
- Pages are designed for a phone first.
- For a proposed treatment, no answer may look like the expected one.
- **The patient frame** is a top bar with the sign-out button, the page, and a menu along the bottom with five places: Home, Visits, Decisions, Record and Details. The menu stays at the bottom, wraps its labels and uses no fixed heights, so it works at 320 pixels wide and with text enlarged to 200%. Care Pass and check-in are reached from their own pages, not from the menu.
- **Home** reads `/my/treatments` and `/my/appointments`, every page of each, so a waiting question is never missed on a later page. A treatment is waiting when it is `proposed`, or when it is a `question` whose newest entry is the doctor's reply, because the contract leaves the status unchanged after a reply. Waiting questions come before everything else, and the section is absent when none is waiting. Marigold is used only for that section. The greeting uses the first name from the sign-in, so Home needs no call for the patient's details.
- **The next appointment** is the soonest one that is not cancelled or completed and has not started yet. A failed load shows an error, never an empty home that could hide a question.
- **Sign-in from a card (`patient/join`):** the code comes after the `#`, which a browser never sends to a server, and the page replaces the address as soon as it mounts. The code and date of birth are sent only in the body. Every refusal, including an impossible date typed locally, shows one message, so the page can't tell which half was wrong. The page keeps no code or date after redeeming. MediFlow saves the passkey itself (Kithe, 2026-12-29), so the page never opens Keycloak. It says the sign-in is ready only after `save_passkey` answers. The passkey is ES256 only, because the realm accepts nothing else. A passkey that was made but not sent is kept in memory and sent again, so a lost connection doesn't leave spare passkeys on the phone. A refused one is thrown away and made again.
- **Visits (`patient/appointments`):** a request (`requested` or `moved`) and a confirmed time (`confirmed` or `arrived`) are told apart by section, border style, icon and words together, never by colour alone. Cancelling always goes through a confirmation dialog first, and only a request or a confirmed time can be cancelled. Only a confirmed time can be moved. The contract has no way for a patient to read the hospitals, so a request goes to the session's hospital, else the hospital of the newest appointment, else the page explains and sends nothing. The time typed is local and is sent as UTC.
