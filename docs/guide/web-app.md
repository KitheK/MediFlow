# The web app

## What it does

Hospital staff sign in in a browser and see a menu of the pages their role can open. Most pages are placeholders
for now. The table says what each finished staff page does, and the sections further down do the same for the patient pages. Three things wait for servers that aren't built: finishing a scan at `/staff/scan`, making a sign-in card, and using one at `/patient/join`.

| Page | Shows | Who can open it |
| --- | --- | --- |
| Dashboard (`/staff/dashboard`) | The hospital's figures from the reports server: patients registered, patients in a bed now, beds in use, average stay and readmissions, with the time they were worked out. Under them is a 7 day chart of beds in use with the same numbers in a table, and a Waiting list box that says the waiting list is not built yet. Loading, no data and a failed load each say so in words, and a failed load has a Try again button | All staff |
| Analytics (`/staff/analytics`) | A choice of 7, 30 or 90 days, two trend charts (beds in use, and admissions and discharges), and each department's beds in use, average stay and readmissions as a sortable table and a bar chart. Every chart has the same numbers in a table, lines differ by dash and marker shape as well as place, and bars carry their values, so nothing depends on colour. Rates are shown as the server sent them, as percentages. The figures are counts and rates only, with no money, and the department names come from the hospital's department list. Until a reports server answers `/reports/*` (E7-6), both Dashboard and Analytics show the failed-load text | All staff |
| Settings (`/staff/settings`) | The signed-in person's name, username, email and role as plain text. Nothing there can be edited, so there is no Save button. Below it is a Change password form: current password, new password (at least 8 characters) and a confirmation. A slip in the form sends nothing. If the server refuses, its reason is shown and what was typed stays. After success the fields are cleared and the page says so. The form calls the old Python server's password change, which works only where the gateway lets that server accept the sign-in. The old notification switches and system figures are gone, because nothing behind them worked | All staff |
| Patients (`/staff/patients`) | A search by first name, last name, date of birth or record number, with a box to include archived patients. Nothing is listed until something is typed, because the server only searches for what it is given. Each match links to the patient's own page. Starting a search clears the list, so a failed search never shows the patients of the one before. If the server can't be reached, the page says so and what was typed stays on the form. Add patient opens a form: a missing or refused field is explained under the field, and if the server finds a patient with the same name and birth date, it says so and offers Register anyway. The patient's page (`/staff/patients/<id>`) shows the details, the stays in this hospital, allergies, medicines (an entry marked as entered in error says so, and a stopped medicine says stopped) and the ten most recent changes to the record with what kind of change and when, but never the old or new values. Edit details sends only what changed. Archive patient asks first and says the record is kept, is hidden from search and can no longer be changed; if the patient is still in a bed or someone else changed the record first, the server's message is shown. An archived patient has no edit or archive button | Nurses, doctors and admins. Managers and analysts can't open it |
| Appointments (`/staff/appointments`) | A Waiting list of the hospital's requested appointments, longest wait first, with the patient's name, the procedure and the time asked for, and below it the other appointments with their status. Staff answer a request straight from the list: Confirm asks for one line on how to prepare and sends it, and Turn down asks for a reason, then asks "Turn down this request?" showing the reason the patient will see, and sends nothing until that is confirmed. Other appointments have one next step each: Mark arrived, Confirm move (shows the time the patient asked for) or Mark completed. While an answer is being sent, the answer buttons are disabled. If somebody changed an appointment first, the server's refusal is shown. It needs a hospital on the session: without one it shows the "Your account is not linked to a hospital" alert, and a linked account sees the failed-load text until the visits server answers. A failed load of the waiting list or the appointments shows the failed-load text | Nurses, doctors and admins |
| Scan a Care Pass (`/staff/scan`) | A box for a Care Pass code, then the patient's name and date of birth to confirm, then the care view. Not in the menu yet | Nurses, doctors and admins. Managers and analysts can't open it |
| Staff and departments (`/staff/people`) | The hospital's staff in a table with name, job, specialization, department and whether they are working, and its departments with their free beds. The staff can be filtered by job, doctors included. Managers and admins also see buttons to add a staff member, edit one (job, department, specialization, working or not) and add a department; nobody else sees them. If somebody else changed a person first, the server's refusal is shown. Departments can't be edited or removed, because the server has no way to do that. The sample Doctors page is no longer reached. Both lists load again when the hospital changes | All staff |
| Beds and equipment (`/staff/beds`) | Every bed of the hospital with its department and status, a line that counts them (free, taken and in maintenance, worked out from the same beds Admissions shows), and the equipment with its type, department and status. Every page of each list is read. Managers and admins also see buttons to add a bed, take a bed out of service or make it free again, add equipment, and change a piece of equipment's status or department; nobody else sees them. A bed with a patient in it has no button, because only an admission fills a bed and only a discharge frees it. If somebody changed a record first, the server's refusal is shown. Beds and equipment can't be deleted, so retired equipment stays in the list | All staff |
| Admissions | The beds with their status, the patients now in a bed (by name and record number) and how long each has stayed. Every page of beds, stays and search results is read, so nothing past the first 20 is hidden. Staff can admit a patient to a free bed and discharge one. Only free beds can be chosen, a taken bed or one in maintenance is not offered, and if somebody takes a bed first the server's refusal is shown. Discharging asks first, naming the patient, the bed, the length of stay and the reason, and nothing is sent until it is confirmed. The reason for leaving goes back to "Went home" after each discharge | Nurses, doctors and admins |
| Clinic code (`/staff/clinic-code`) | A full-screen QR code for the signed-in staff member's hospital that is replaced when it expires, about every 30 seconds. No patient name and no written code. See The clinic code screen below. Not in the menu | All staff |
| Sign-in card (`/staff/invite?patient=<id>`) | Makes a sign-in card for one patient: a QR code and the written code, shown once, with Print card and Close card. It has no menu entry. Staff open that address with the patient's id, because the Patients page does not link to it yet. The server address that issues the code is not built yet either, so Make card cannot succeed against a running server for now | Nurses, doctors and admins |

The old pages (Dashboard figures, Resources, sample Appointments and Doctors) are no longer
reached. Their old addresses lead to the new pages, and the code stays in `old` until the new pages replace it.

## How it works

It is a React app in TypeScript, built with Vite. In development, Vite serves the page on port 3000 and passes
every request under `/api` to the Python server on port 8000. So the browser talks to one address only.

- **Signing in:** the sign-in page says that every patient is made up, and its button goes to Keycloak, which asks for
  a passkey. On a computer the browser may show a QR code, and the page tells the person to scan it only if they have
  just seen it on their own screen. Keycloak returns to `/auth/callback` and the person lands on the page they first
  asked for. The token is kept in the page's memory only and never in browser storage, so a reload signs in again,
  which Keycloak makes quick. When the token expires, the app signs the person out and clears the data it had loaded.
  The Keycloak settings now live in `infra/keycloak/`, but the web app does not use them yet, so signing in works only where Keycloak is set up.
- **Roles:** the app asks the server who is signed in. A patient who opens a staff address is sent to their own home
  page, and staff who open a patient address are sent to the dashboard. The app only hides what a role can't open.
  The server checks every request itself.
- **Places for the new pages:** 21 new addresses exist already, 13 for staff under `/staff` and 8 for patients under
  `/patient`. Each opens its own page, so each page can be built alone without touching the
  others. The table under What it does and the sections on the patient pages say which are built. The others say they aren't built yet. The menu links to the staff ones listed under The menu, except Care decisions.
- **Shared look:** the `tokens` package sets the colours (teal and marigold), the lettering (Atkinson Hyperlegible)
  and the spacing once, as CSS variables that the web app loads and as values a future phone app can read. The colours
  and text sizes are the ones in the approved mock-ups, except the red for errors, which they don't show. The menu and page frame use them. The old
  pages, which no address reaches now, don't. The lettering files come from the installed package, so
  no page calls an outside service. A test checks that every text and background pair passes WCAG AA contrast.
- **The approved look:** six [mock-ups](../design/mockups/README.md) show how the new pages should look. They are
  drawings, not working pages. The builder is told to read them before it builds a page.
- **Buttons, fields and choices:** the `ui` package offers the first shared parts, loaded with `ui/forms`: a button,
  a text field, a drop-down list, a checkbox and a group of radio buttons. Each field has a visible label that a
  screen reader reads out, plus an optional hint and error that it reads too. Everything works with the keyboard
  alone and shows a thick outline on the part in focus. Buttons and fields are at least 44 pixels tall. Admissions, Beds and equipment and the scan page use
  them. Their tests include an automatic accessibility check.
- **Pop-up windows and messages:** `ui/overlays` offers `Dialog`, a pop-up window with a title, a description and a
  Close button, `ConfirmDialog`, which asks yes or no and starts on the safe answer, and `Toaster` with `notify` for
  short messages. While a window is open the keyboard stays inside it, Escape closes it, and focus goes back to the
  button that opened it. A success message is read out politely and an error message at once. Admissions and Beds and equipment use them.
  Their tests include an automatic accessibility check.
- **Icons:** `ui/icons` holds one table that names each icon by what it means, such as `patients`, `equipment` or
  `settings`, so no two meanings share a picture. `Icon` hides the picture from screen readers when a word sits
  beside it, and gives it a spoken name when a `label` is passed. The old pages don't use it yet.
- **Tables, status labels, headings and empty states:** `ui/data` holds `DataTable`, `StatusLabel`, `Heading` and
  `EmptyState`. A table has a caption, column headers, and one column that heads each row, so a screen reader reads
  each cell with its names. A column that can be sorted has a real button in its header, so the keyboard reaches it
  with Tab and works it with Enter or Space. The header says which way it is sorted, and a hidden message announces
  the change. A table with no rows shows an empty state instead. A status always has an icon and a word, never colour
  alone, and its colours pass the contrast test. Admissions and Beds and equipment use the table, status label and heading, and the scan page uses the heading.
- **Installing:** on Android and iPhone the app can be added to the home screen. It opens full screen with the teal MediFlow colour and the heartbeat mark. A small background file keeps only the app's own files, meaning the start page and its code, styles and icons, so the start page opens when the phone is offline. It never keeps an answer about a patient, a hospital or a sign-in, because it stores only files on that short list. It also tells the browser not to save those answers on disk. When the person signs out, it deletes anything that isn't on the list and keeps the app's files, so the start page still opens offline. This works only in the built app, not in `make web-start`.
- **The app mark:** a heartbeat that draws an M. `apps/web/public` holds it as the browser tab icon, the phone
  home-screen icons and the install manifest, so the tab no longer asks for missing files.
- **The contract client:** `api-client` turns every file in `contracts/openapi` into TypeScript types each time it is
  installed or tested, and never commits them. `createApiClient` makes typed calls, so a page that uses a field the
  contract doesn't have fails to compile. `fakeHandlers` answers every address with the example from its contract,
  for tests. Admissions, Beds and equipment and setting up a sign-in use the client.
- **Setting up a sign-in from a card:** `/patient/join` is open to a signed-out person. A patient scans the QR code on
  their printed card, which opens the page with the code after the `#` in the address. A browser never sends that part
  to a server, so no server logs it, and the page removes it from the address bar as soon as it opens. The patient
  enters their date of birth as day, month and year, in three boxes that fit side by side on a phone, and the page sends the two together in the body of
  `redeem_sign_in_code`, never in an address. A wrong code, a wrong date of birth, an impossible date, and an expired or
  locked code all show the same message, so nobody can learn which one was wrong. Too many tries shows a different
  message that asks the person to wait. On success the
  server sends a challenge, a random value for this passkey only. The browser makes a passkey that needs the screen lock,
  and the page sends it to `save_passkey`. It says the sign-in is ready only after the server has answered that it saved
  it. If the browser refuses, Try again makes the passkey again. If the connection drops, Try again sends the same passkey,
  so the phone doesn't collect spare ones. **This can't succeed yet:** the accounts server that checks the code and saves the passkey is E2-5.

## Where the code is

| Folder | Holds |
| --- | --- |
| [apps/web/src/app](../../apps/web/src/app/) | Routes, the sign-in state and the role rules |
| [apps/web/src/staff](../../apps/web/src/staff/), [apps/web/src/patient](../../apps/web/src/patient/) | One folder for each new page. A page that isn't built yet holds only a placeholder |
| [apps/web/src/old](../../apps/web/src/old/) | The old pages and styles. Staff no longer reach them, and they stay unused until E8-19 removes them |
| [packages](../../packages/) | The shared packages |
| [packages/ui/src/forms](../../packages/ui/src/forms/) | The button, fields and choices |
| [packages/ui/src/overlays](../../packages/ui/src/overlays/) | Pop-up windows and messages |
| [packages/ui/src/data](../../packages/ui/src/data/) | Tables, status labels, headings and the empty state |

The pages are older than the plan. [#127](https://github.com/KitheK/MediFlow/pull/127) and
[#128](https://github.com/KitheK/MediFlow/pull/128) added the shared packages and moved the app to Vite, and
[#118](https://github.com/KitheK/MediFlow/pull/118) added the places for the new pages. Decisions: [lanes/staff-web](../../lanes/staff-web/AGENTS.md).

## The menu

Staff see a menu in three groups: Care (Dashboard, Patients, Appointments), Hospital (Staff, Beds and equipment; the approved mock-up also lists Departments, Beds and Equipment as separate pages, which don't exist yet) and Insight (Analytics). Settings and Sign out sit at the bottom, beside the person's name and role. A role sees only the pages it can open, so a manager has no Patients or Appointments. Care decisions is not in the menu until that page works.

The page you are on is highlighted and announced as the current page. On a phone the menu hides behind a button at the top. It closes when you pick a page or press Escape.

The old addresses (`/dashboard`, `/patients`, `/doctors`, `/resources` and so on) lead to the new pages under `/staff`. A patient who opens a staff address is sent to their own home page. The sign-in page says that every patient is made up.

## The patient pages

A patient who signs in lands on `/patient/home`, inside a phone-first frame: a top bar with the MediFlow name and a Sign out button, the page, and a menu along the bottom with Home, Visits, Decisions, Record and Details. The current place is highlighted and announced as the current page. All five are built. The frame fills the screen height: the top bar and the menu stay in place and only the page between them scrolls, so the menu is always in view.

Home greets the patient by first name. Anything waiting for their answer comes first, in a marigold box titled "Waiting for your answer", with the doctor's suggestion and a Read and answer button that goes to Decisions. A treatment counts as waiting while it is proposed, and again when the patient asked a question and the doctor has replied. While the doctor still has to reply, or once the patient has accepted or declined, it is not shown. When nothing is waiting, the box is not shown. Below it, Next appointment shows the soonest visit that is still ahead, with its day, time and kind, and a note when the hospital has not confirmed it yet or when the patient has asked to move it and the hospital has not answered. Without one it says "No appointment is booked." Request an appointment goes to Visits. Every page of the patient's treatments and appointments is read, until the server says there are no more. Their data cannot load yet, because the scheduling and decisions servers do not answer; until they do, Home shows that it can't load. If the page can't load, it says so instead of showing an empty home.

Visits (`/patient/appointments`) lists every page of the patient's appointments in three groups. "Requests waiting for an answer" holds new requests; each has a dashed marigold border, a clock icon and the words "Request, not confirmed", so it can't be mistaken for a booking. "Confirmed times" holds confirmed and arrived appointments with a solid teal border, a tick, the word "Confirmed" and how to prepare. A visit the patient asked to move stays there at its original time, with a line naming the time asked for and saying to come at the original one unless the new one is confirmed. It can't be cancelled or moved again on this page while it waits. "Earlier and cancelled" shows the rest, with the reason given when a request was turned down. A form at the top asks for a hospital or clinic, a kind of visit and a time. One list holds both, and writes the kind after a name that doesn't already say it, such as "Lakeside (clinic)". A confirmed appointment has Ask to move, which sends a new time and keeps the old one until it is confirmed, and Cancel, which first asks "Cancel this appointment?" and sends nothing until the patient answers "Yes, cancel it". A new request can be cancelled too. The server's refusal, for example when somebody changed the appointment first, is shown, and then the newest version is loaded. The patient picks the place by name, and one is already chosen: the place of their latest visit that wasn't cancelled, or of the latest visit if all were cancelled. A patient with no visits chooses, unless there is only one place. Each visit says which place it is at. If the list can't load, the visits still show, with a line saying a new request can't be sent right now. The server behind it does not answer yet, so the page shows that it can't load.

My record (`/patient/record`) lists, newest first, every time the patient's record was looked at or changed, in plain words such as "A change was made to your details (phone)". It names what was touched, never the old or new values and never which member of staff. It shows the first page and a Show older entries button reads the next. A failed load says so instead of showing an empty list.

My details (`/patient/details`) shows name, date of birth, insurance provider and insurance number as read-only text, with a line saying to show papers at the hospital's reception desk to correct them. Phone, email and address can be edited, and Save my details sends at once, only the fields that changed, with the version. If somebody else saved first, the server's message is shown and what was typed stays. Below it, Your contacts lists the contacts on file, each with its phone, email and an Emergency contact box; Save for one contact sends at once, only what changed, with that contact's version. A refusal shows the server's message and keeps what was typed. After a save, the list of recent changes and views below reloads, so the change appears in it. If the connection drops during a save, the page says MediFlow couldn't be reached and the button works again. Show older entries is disabled while it loads. These pages need the patients and history servers, which do not answer yet, so for now they show that they can't load.

Care decisions (`/patient/decisions`) lists every treatment the hospital has suggested, every page of them, with the ones waiting for an answer first. Each shows the suggestion, the patient's latest answer in words, and the doctor's reply when there is one. Accept, Ask a question and Decline are on the screen together and look alike, so none is the expected choice. Ask a question opens a box and Send question stays disabled until something is written. Each answer is sent at once with the version, and the card shows the server's reply. The patient can answer again and change their mind until the treatment has started; after that the card says the answer can no longer be changed and shows no buttons. A refusal is shown and the buttons work again, and a failed load says so. The page says an answer here is not a signed consent form. It needs the visits server, which does not answer yet, so for now it shows that it can't load.

Care Pass (`/patient/pass`) shows a QR code that changes every 30 seconds and keeps changing with no connection, because the phone makes each code itself from a secret it saved. The page gets that secret once, when the pass is opened by `/patient/pass?appointment=<id>` (the page asks the server to create it, and the server refuses an appointment that is not the patient's) or by tapping a listed pass. Opening twice at once, as the development Strict Mode does, makes only one request, and keeps only a key the page cannot read back, in the browser's own storage. It is deleted when the pass is cancelled, when a different person signs in and whenever the access token goes away while the pass code is loaded (it checks ten times a second and again when the page is left), and at the start of any page load that has no token, so a sign-out that leaves the page is cleaned up on the next load of the pass code. A pass already on the phone is shown even when the server can't be reached. The codes use the phone's clock plus the difference to the server's time, which the page learns from each answer and saves, so a phone with the wrong time still makes codes staff can scan. Under the code, Who opened your record lists receipts, newest first: who looked, when, which sections were shown and how many were left out, and for a record opened without the pass, the reason. Show older receipts reads the next page, and the list refreshes when the code changes. The Visits page has no link to the Care Pass yet. The server that issues passes (E6-3) is not built yet, so the page shows that it can't load until then.

Check in (`/patient/checkin`) is where a patient checks in at the clinic. The page has a box for a typed clinic code, for a hand scanner, and a Check in button, which waits for a code. The clinic screen does not write the code out, so a patient scans it: on any phone whose browser allows the camera, a Scan the code button opens the camera, reads the code on the clinic screen (with the browser's own reader where it has one, and with MediFlow's QR reader otherwise) and checks in at once, and the camera stops when it has. When the server accepts it, the page says "You are checked in" and shows the patient's own appointment (day and time), the place by its name, and How to prepare as a list, or says nothing needs to be prepared. If the hospital's name can't be loaded, the place says "This clinic". Every refusal, whether the code is old, unknown or there is no appointment here today, shows one message, because the server answers them all the same, and asks the patient to scan again since the code changes every 30 seconds. Too many tries, a lost connection, and a server problem or expired sign-in have their own messages. A signed-out person who opens the page is sent to sign in. Nothing answers `POST /my/check-ins` yet, so for now a check-in is refused. The page is not in the menu.

The frame and Home are laid out to work at 320 pixels wide and with text enlarged to 200%: no text box has a fixed height, long words wrap, and the page scrolls between the bar and the menu. The 44 pixel Sign out button is the only fixed size. Move and Cancel live on the Visits page.

## Scanning a Care Pass

Staff open `/staff/scan`. A hand scanner types the code into the box and presses Enter, or staff press "Use the camera" and hold the patient's QR code up. The page then shows only the patient's name and date of birth and asks whether this is the person in front of them. Nothing else shows until they answer yes. If the answer is no, or the code is refused for any reason, the page shows nothing about the patient, and a refusal always gives the same message.

After yes, the care view opens. It lists what is shown (allergies, current medicines and safety notes) and what is not shown, and it closes by itself after 15 minutes. The sections themselves are not filled in yet, because core has no care view until E6-6. The contract lets only nurses and doctors scan. The page opens for nurses, doctors and admins (the roles that can open Patients), and a manager is refused. It is not in the menu yet, so staff must know the address. The sections are marked on the page as not filled in. A confirm step closes when its scan expires after two minutes. Once staff press yes, the answer is used only if the scan is still open, and "No, cancel" waits until the answer comes. The camera stops after it reads one code.

The page is ready, but a scan can't succeed yet. Nothing answers the Care Pass addresses: the pass server answers 501 and the Python server behind `make web-start` has no `/scans`.

## Unsure patient matches

Doctors and admins open `/staff/matches`. It lists records the system thinks may belong to the same person, with a score, and a Compare button on each. Compare loads both records and shows them side by side in a table: field, first record, second record and a Difference column. A field that differs says "Differs" and has a coloured row, and one that matches says "Same", so the difference is clear without colour. A missing value reads "Not recorded". Above the table, the page counts how many fields differ.

Under the table the person chooses. Join records asks for confirmation first. Keep apart refuses the match. Decide later closes the comparison and sends nothing, so the match stays waiting. After a join, the match stays in the list as Joined with an Undo join button on the same page. If somebody else decided first, the page shows the server's message and loads the list again.

The matching server answers both addresses: `GET /matches` for the list and `POST /matches/{match_id}/decision` for join, keep apart and undo. Only doctors and admins may use them. A nurse can open the page, but the server refuses the list.

## Try it

1. Run `make web-start`.
2. Open <http://localhost:3000>. Signing in needs a Keycloak, set with `VITE_OIDC_AUTHORITY` and `VITE_OIDC_CLIENT_ID`.

`make web-test` runs the tests and checks that the app builds.

## The patient sign-in card

The page is ready, but making a card can't succeed yet, because the accounts server doesn't issue codes. Once it does (E2-5), this is how it works.

Open `/staff/invite?patient=<id>` and choose Make card. The page shows a QR code and the written code. The QR code holds the full address `<origin>/patient/join#<code>` (for example `https://clinic.example/patient/join#<code>`), so a phone can open it; the part after the `#` is the code, which the browser never sends to a server. Print card opens the browser's print dialog, and the menu and frame are hidden in print so the sheet is the card.

The code is shown once. Close card removes it from the screen for good, and the page offers only a new card, which cancels the old one. Only a nurse, doctor or admin may make a card, and each lasts seven days.


## The clinic code screen

Open `/staff/clinic-code` on a tablet or monitor at the front desk. It fills the screen with a QR code and one line telling patients to scan it with MediFlow. The page asks the server for the code of the signed-in staff member's hospital and asks again when the code expires, about every 30 seconds, so a photo of the screen stops working. The screen shows no patient name and does not write the code out. If the server can't be reached, the old code is removed and the page says it is trying again.

The page cannot show a code yet: nothing answers `GET /hospitals/{hospital_id}/clinic-code` until E6-7 passes, and the Python server has no `/api/session`, so the hospital is not known. Until then the page shows a failed load or says the account is not linked.

The page needs the signed-in account to be linked to a hospital, and only a nurse, doctor, manager or admin may load the code.

## Not built yet

- The phone app.
- Moving a patient from one bed to another: the hospital contract has no such step, so Admissions only admits and discharges. The Admissions page needs the signed-in account to be linked to a hospital.
