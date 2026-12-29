# Staff web: decisions

The shared look, every staff page, and the web app that runs today.

`make lane L=staff-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- **Before building a page,** read `docs/design/mockups/README.md` and the nearest mock-up there. Kithe approved that look. The issue, the contracts and this file win where they differ.
- Each page has its own check, which runs only the tests in its folder. Shared packages also run the whole web app, because every page uses them.
- A page with no tests yet passes in CI. `complete` still refuses to finish an issue whose test command ran none.
- `old-web` no longer runs, because `frontend/` is gone. `web-app` in the shared set tests the whole web app.
- The web client is made from the contracts at build time and never committed, so contract changes cause no conflicts.

## How the web app is laid out

- `src/app` holds what every page shares: the routes, the sign-in state, the role rules and the connection to the server. `src/old` holds today's pages, menu and styles, and goes away in E8-19.
- Each new page fills one folder, `src/staff/<page>` or `src/patient/<page>`, by replacing what its `index.tsx` exports. `app/pages.tsx` already gives it every address below `/staff/<page>` or `/patient/<page>`, so a page adds its own sub-pages without touching the routes. Until then it says that it isn't built.
- A new page that shows patients opens only for the roles that can open Patients today. `patient/join` is the only new page that opens signed out. `clinic-code` has no menu, because it fills a screen at the front desk.
- Staff pages open only for staff roles and patient pages only for the `patient` role. `Audience` sends a person who opens the other kind to their own home (`homeFor`: `/patient/home` or `/staff/dashboard`), so a patient never sees a staff page.
- `ui` has no single entry point, so a page loads only the folders it names.
- A shared package is used as TypeScript source, with no build step. If `api-client` has to generate files, a `prepare` script in its own `package.json` runs on every fresh install.
- `tokens/tokens.css` is loaded before the old styles, so filling it in needs no change to the app.
- `tokens` keeps each value in `src/index.ts` and again in `src/tokens.css`. A test fails if they differ, so a future phone app reads the same numbers the web app shows.
- The colours and text sizes come from the mock-ups Kithe approved. `reading` is the body size on patient pages and `body` the one on staff pages. The mock-ups show no error state, so `danger700` was chosen here.
- `border` marks a control's edge and `line` a divider. Neither is for text.
- `textPairs` lists every text and background pair a page may use. Add a pair there before using it, and the test checks it for WCAG AA (4.5 to 1).
- `ui/icons` is the one icon table, taken from the approved icons page. Icons come from `lucide-react` only, named by meaning, and a test fails if two meanings share a picture. An icon with a `label` is an image with a spoken name. Without one it is hidden, so use that only beside a word.
- `ui/data` sorts only in the table, on a column's `sortValue`, and shows the sort in `aria-sort` and in a polite status message. A status is an icon plus its word, and each kind has its own icon. Its colours must be pairs from `textPairs`, and a test checks the contrast.
- `apps/web/public` holds the app mark drawn as PNG and ICO files, because `index.html` and the manifest name them. A test fails if a named file is missing.
- The font comes from `@fontsource`, bundled by Vite. Never link a font from an outside address.
- `ui/forms` styles its parts with one `forms.css` that uses the token variables, because inline styles can't show a focus outline. A test reads that file to check the 44 pixel height and the outline, since the test browser applies no styles.
- A field's label is a real `label` tied to its control, and the hint and error are linked with `aria-describedby`, so the control gets its name from the label alone. A field takes no `aria-label` of its own.
- Radio buttons come in a `fieldset` whose `legend` names the group.

## Dependencies

- Everything the later web pages should need is installed, because their issues can't change the lockfile: `oidc-client-ts` for Keycloak, `qr` to draw and read QR codes, `idb` for the pass key, `openapi-typescript`, `openapi-fetch` and `msw` for the client and fake server, Radix for pop-up windows, `vite-plugin-pwa` for installing, and `vitest-axe` for accessibility checks.
- TypeScript stays on 5, because `openapi-typescript` needs it. Tailwind stays on 3, because the old styles are written for it. ESLint stays on 9, because `eslint-plugin-jsx-a11y` needs it. jsdom stays on 27, because later versions need a newer Node than some computers here have.
- The linter is lenient only in `src/old`.
- The tests wait longer than usual, because a busy computer runs them slowly.

## The web app that runs today

- Sign-in is Keycloak through `oidc-client-ts` (authority `VITE_OIDC_AUTHORITY`, client `VITE_OIDC_CLIENT_ID`, defaulting to the realm `mediflow` on the page's own address and `mediflow-web`). The signed-in person lives in an `InMemoryWebStorage`, and `session.ts` holds the access token for `http.ts`, so a token is never in `localStorage` or `sessionStorage`. Only the library's short-lived sign-in state (a code verifier) uses `sessionStorage`. The price is that a reload signs in again, which Keycloak's own session makes instant. The role comes from `/session`, or `/my/session` when the first answer is 403, never from the token's own claims.
- After Keycloak returns to `/auth/callback`, the page the person wanted comes back as the OIDC `state`. Only an address that starts with a single `/` is followed.
- The Python server doesn't accept Keycloak tokens, so the old pages in `src/old` can't load data until the gateway is in front of them. `login` still accepts the old form's two fields only because the old `Login` page, which goes in E8-19, calls it.
- **The menu** is `app/menu.ts`, drawn by `app/StaffFrame.tsx`. It has the groups Care, Hospital and Insight from the approved mock-up, and a page only appears if `allowed` lets the role open it. Care decisions is left out of the list until E8-16 works, so add it there then. Settings and Sign out sit at the bottom beside the person's name. There is one `nav`, and on a phone the menu button (`aria-expanded`) shows or hides it with `data-open`, because a second copy would double every link for screen readers. It closes on Escape and when a page is chosen. The current page has `aria-current` and a teal background, so it is not marked by colour alone. Staff pages use `src/old` styles only through `NotBuilt`.
- **Old addresses** (`/dashboard`, `/patients`, `/doctors`, `/resources` and the rest) are listed in `oldAddresses` and redirect to the new pages. Any other unknown address goes to `homeFor(role)`. The old pages in `src/old` are no longer routed and go in E8-19.
- `app/permissions.ts` only hides what a role can't open. The server enforces the same rules in `permissions.py`, and `fakeServer.ts` copies them for the tests.
- An empty `REACT_APP_API_URL` means the same address as the page, and `make web-start` forwards `/api` to the server. Set it when they are hosted apart. The name is from the old build tool and stays, so nobody's setup breaks. Newer settings start with `VITE_`.
- Signing out clears the loaded data and the token, then ends the Keycloak session, because the next person may not be allowed to see it.
- An expired session (a 401) signs the person out through `AuthContext`.
- Pages with no server side yet show `SampleDataNotice`.
- The utility classes come last in `index.css`, so that they win over the styles above them.
- `setupTests.ts` adds what the test browser lacks: the charts measure their own size, and the pop-up messages ask about reduced motion.
- `ui/overlays` uses Radix for the focus trap and Escape, and `react-hot-toast` for messages. Radix returns focus only to its own trigger, and these windows are opened by any button, so `useReturnFocus` remembers the element in focus at opening and refocuses it on close.
- A message is `status` and polite, an error is `alert` and assertive. `react-hot-toast` ignores the role set in `toastOptions`, so `notify.error` sets it on each call. Errors stay for 8 seconds.
- `ConfirmDialog` is an alert dialog, so a click outside doesn't close it, and Radix puts focus on the cancel button first. Overlay styles are in `overlays.css`, with token variables only.
- `api-client/scripts/generate.mjs` writes `src/generated` from `contracts/openapi`: one types file for each contract, a merged `paths` type and the JSON examples that `fakeHandlers` serves. The folder is ignored by git. `test` and `typecheck` generate first, so they work before any install runs `prepare`.
- `fakeHandlers` answers each operation with its first example whose status is 2xx. A test that needs an error example builds its own handler.
- The tests compile two small files in `src/fixtures`, one that uses a field the contract has and one that uses a missing field, and expect the second to fail. They have their own tsconfigs, because the package's one leaves them out so that `typecheck` stays clean.

## Scan page

- `staff/scan` calls `POST /scans` and `POST /scans/{scan_id}/confirm` through `createApiClient`, as Admissions does, never with `/api` paths. A confirm result counts only while its scan is still the current one, so a cancel or expiry during confirm can't open the view. Cancel is disabled while a confirm is sent, and the camera stops after its first decode. A hand scanner types the code and presses Enter, so one text field serves both. The camera is optional and reads frames with `qr/decode.js`.
- Until the name and date of birth are confirmed, the page shows nothing else. A refusal of any kind shows one message, as the contract does.
- The view closes 15 minutes after the confirmation on this computer's clock, not from `expires_at`, so a wrong clock can't keep it open longer.
- The care view has no contract yet (E6-6). The page lists the sections that always show (allergies, medicines, safety notes) and the ones that don't, and loads no record data.
- `app/pages.tsx` opens the page with `canOpenPatients` (nurses, doctors, admins). The contract lets only nurses and doctors scan, so the server refuses an admin.

## Admissions page

- The page takes its hospital from `hospital_id` in `/session` and says so when there is none. It calls the contract through `createApiClient`, with the token added in a request middleware, because the old axios instance has no typed calls.
- Only beds with status `available` are options, so a taken bed can't be chosen. The server still refuses a bed taken a moment earlier with 409, and the page shows its message and loads the beds again.
- Discharging always goes through `ConfirmDialog`, which names the bed and the length of stay in whole days, counted from `admitted_at`. The reason is chosen on the page before it, because the dialog holds only text.
- There is no move step, because the contract has no way to change an open stay's bed. It needs a contract change first.

- **Admissions reads every page:** beds, open stays and patient search follow `next` until it is null (`paging.ts`), because the contract's default page is 20 and a hidden bed or stay is unsafe. Each open stay's patient is loaded so the table and the discharge question name who is leaving. The reason for leaving resets to "Went home" after a discharge so one "Died" is never carried to the next.

## Sign-in card page

- The page is opened as `/staff/invite?patient=<id>`, because the card is made for one patient. Without that it says so.
- The code lives only in the screen's state. Closing the card clears it, and nothing is written to storage, the address or a log, so it cannot be reopened. Making a new card cancels the old one on the server.
- The QR code carries `<origin>/patient/join#<code>`. The code is after the `#` so the browser never sends it to a server. `qr` draws it as one SVG path with its own quiet border, so a printed card scans on white paper.
- Printing uses the browser's print dialog (`window.print`).

## Staff and departments page

- `staff/people` reads every page of departments and staff through `createApiClient` (`allPages` from Admissions) and takes the hospital from `hospital_id` in `/session`. It uses the list without salaries, because nothing on the page shows pay.
- `canEditPeople` (manager and admin) decides who sees the add and edit buttons, the same roles the contract allows. The server still refuses anyone else.
- Departments can only be listed and added, because the contract has no change or delete for them. A staff member is never deleted, only marked as not working. Editing sends the loaded `version`, so a 409 shows the server's message and reloads.
- The job filter works in the browser on the loaded list, so doctors and every other job use one rule.
- The sample Doctors page is no longer routed. Its files in `src/old` go in E8-19, because this issue may not touch them.

## Dashboard and analytics pages

- Both read `/reports/dashboard`, `/reports/trends` and `/reports/departments` through `createApiClient`. Leaving `hospital_id` out means the caller's own hospital, so the pages pass the one from `/session` only when there is one, and an admin without a hospital still gets the server's default. Department names come from the hospital's department list, and a missing name shows "Unnamed department".
- Rates run from 0 to 1 and are shown as percentages with at most one decimal (`percent`), so a figure is never rounded away from what the server sent.
- A chart is hidden from screen readers and always has the same numbers in a `DataTable` beside it. Lines differ by dash and marker shape, and bars carry their value as text, so colour is never the only difference. The charts use one teal because of that.
- The old pages showed satisfaction, profit margin, costs and outcome rates. The contract has none of them, so they are gone until a contract adds them. Analytics therefore has no cost section and no role check for finances.
- The Waiting list box on the dashboard is a placeholder until the waiting list exists (E5-4).
- The page's files share `dashboard/Report.tsx` (loading, failed and retry) and `TrendChart`. `useLoad` takes a string key, not a dependency list, so the lint rule can check it.

## Beds and equipment page

- `staff/beds` reads every page of departments, beds and equipment through `createApiClient` (`allPages` from Admissions) and takes the hospital from `hospital_id` in `/session`. The bed counts are worked out from the loaded beds, the same list Admissions uses, so the two pages can't disagree.
- `canEditBeds` (manager and admin) decides who sees the add and edit buttons, the same roles the contract allows. The server still refuses anyone else.
- A bed can only be switched between free and maintenance, because the contract says an admission alone fills a bed and a discharge alone frees it. A taken bed shows no button. Beds have no delete.
- Equipment can be added, and its status and department changed, sending the loaded `version`, so a 409 shows the server's message and reloads. Equipment has no delete either, so "retired" is the way to take it out of use.
- The old Resources page and the Beds and Equipment menu entries are one page here, with two sections, because the contract has no separate bed or equipment pages.

## Appointments page

- `staff/appointments` reads every page of the waiting list (`/hospitals/{id}/waiting-list`) and of `/appointments` through `createApiClient` (`allPages` from Admissions), and takes the hospital from `hospital_id` in `/session`. Patient names come from `/patients/{id}`, and a patient that can't be loaded shows "Unknown patient".
- The contract lets staff cancel only by declining a request that is not yet confirmed, so "Turn down" is the cancel. It needs a reason, then `ConfirmDialog` shows that reason, and nothing is sent until it is confirmed.
- Confirm needs the one line on how to prepare. Every step sends the loaded `version`, and a 409 shows the server's message and reloads both lists.
- Other appointments show only the one next step the contract allows: confirmed to arrived, moved to confirm-move, arrived to complete.
- The test file is named `staff-appointments.test.tsx`, because the issue's check filters by that text and the folder is only `appointments`.
- The sample Appointments page is no longer routed. Its files in `src/old` go in E8-19, because this issue may not touch them.

## Patients page

- `staff/patients` has a list at `/staff/patients` and a page per patient at `/staff/patients/<id>`, as nested routes under the `/*` that `app/pages.tsx` already gives it. It reads the hospital from `hospital_id` in `/session` only to find this patient's stays, and shows the other sections without it.
- The list shows nothing until a search is made, because the contract's search needs at least one field and has no "list everyone". It sends only the filled fields and reads every page. A search never goes in the address, so a name or birth date cannot reach a log or the browser history.
- A new patient sends only filled fields. An edit sends the loaded `version` and only the fields that changed, and a cleared optional field is sent as null. A 422 names fields, and `fieldMessages` turns each code into a sentence shown beside its field. A 409 `possible_duplicate` is shown beside the first name with a Register anyway button that sends `confirm_duplicate`.
- Stays come from the hospital's admissions, filtered to this patient in the browser, because the contract has no list of one patient's stays. Allergies and medicines use the clinical list, which includes entries marked `entered_in_error`, and the page says so beside them so a removed entry is not mistaken for a current one. Allergies and medicines can only be read here, because adding them is not part of this issue.
- Recent changes are the first 10 of the patient history. The contract names the fields but never their values, and the page shows the staff member's action but not their id.
- Archiving always goes through `ConfirmDialog`, which says the record is kept, hidden from search and no longer changeable. Cancelling sends nothing. The server's refusal (still admitted, already archived, outdated) is shown and the record is loaded again.

## Clinic code page

- `staff/clinic-code` fills the whole screen with no menu and takes the hospital from `hospital_id` in `/session`. It asks `GET /hospitals/{hospital_id}/clinic-code` and fetches the next code when `expires_at` arrives, never less than one second later, so a wrong clock cannot make it call in a tight loop. The contract changes the code every 30 seconds and the server accepts an old one for only two minutes, so a photo stops working.
- The screen draws only the QR code (`qrPath` from the sign-in card page). The code is not also written out, and the page shows no name or patient detail, because anyone in the waiting room can read it.
- A failed request removes the old code and shows that it is trying again every 5 seconds, so a stale code is never left on the screen.
- QR colours are black on white and not from the tokens, so any scanner reads them.

## Settings page

- Only what works is on the page: the signed-in person's name, username, email and role as read-only text (from `useAuth`, which reads them from the Keycloak profile), and Change password. The old Profile save, Notifications switches and System figures had no server behind them and are gone, so nothing is invented. Add a section only when a contract makes it work.
- Change password calls `authApi.changePassword` as before. The browser checks only what the server would refuse anyway (an empty current password, fewer than 8 characters, a mismatch) so a typing slip sends nothing. The server's own `detail` is shown when it refuses, and what was typed stays. The passwords are cleared only after success and are never stored or logged. Problems show as an `alert` under the fields and success as a `status`, not as toasts, so the form is testable without the Toaster. The old Python server doesn't accept Keycloak tokens yet, so the call works only behind the gateway (see E8-19).

## Unsure matches page

- `staff/matches` reads the proposals with status `proposed` and `joined` (every page, through `allPages`) and opens one at a time. A proposal holds only record IDs and a score, so the page loads both patients with `GET /patients/{id}` and shows nothing to decide on until both have loaded.
- The comparison is `compare.ts`. A field differs when its shown text is not identical, and an empty value reads "Not recorded", so a missing value against a filled one is a difference. A differing row has a marigold background and the word "Differs" in its own column, and a matching row says "Same", so colour is never the only mark. The count of differing fields is shown above the table and in the join question.
- Join always goes through `ConfirmDialog`. Keep apart sends `reject` at once, because it changes no record. Decide later sends nothing and only closes the comparison, so the proposal stays waiting.
- A joined proposal stays in the list with an Undo join button on the same page. Every decision sends the loaded `version`, and a refusal (409) shows the server's message and loads the proposals again.
- The contract lets only doctors and admins use matches. `app/pages.tsx` opens the page for the roles that can open Patients, so a nurse sees the server's refusal as "could not be loaded".
