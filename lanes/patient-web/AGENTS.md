# Patient web: decisions

Every patient page, and installing the web app.

`make lane L=patient-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- **Before building a page,** read `docs/design/mockups/README.md` and the nearest mock-up there. Kithe approved that look. The issue, the contracts and this file win where they differ.
- Each page has its own check, which runs only the tests in its folder.
- Pages are designed for a phone first.
- For a proposed treatment, no answer may look like the expected one.
- **The patient frame** is a top bar with the sign-out button, the page, and a menu along the bottom with five places: Home, Visits, Decisions, Record and Details. The menu stays at the bottom, wraps its labels and uses no fixed heights, so it works at 320 pixels wide and with text enlarged to 200%. Care Pass and check-in are reached from their own pages, not from the menu.
- **Home** reads `/my/treatments` and `/my/appointments`, every page of each, so a waiting question is never missed on a later page. Only a `proposed` treatment is waiting for an answer: after the patient answers, the doctor has to act, so it is not shown as waiting. Waiting questions come before everything else, and the section is absent when none is waiting. Marigold is used only for that section. The greeting uses the first name from the sign-in, so Home needs no call for the patient's details.
- **The next appointment** is the soonest one that is not cancelled or completed and has not started yet. A failed load shows an error, never an empty home that could hide a question.
