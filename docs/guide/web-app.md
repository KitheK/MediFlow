# The web app

## What it does

Hospital staff sign in in a browser and see a menu of the pages their role can open. Every page is a placeholder
for now, except the scan page at `/staff/scan`, so staff can find their way around but no records are shown yet. The scan
page shows a patient's name and date of birth, but it can't finish a scan until the pass server exists.

| Page | Shows | Who can open it |
| --- | --- | --- |
| Dashboard, Analytics, Staff, Beds and equipment, Settings | A page that says it is not built yet. They hold no records | All staff |
| Patients, Appointments | A page that says it is not built yet | Nurses, doctors and admins. Managers and analysts can't open them |

The old pages (Dashboard figures, the Patients list, Resources, sample Appointments and Doctors) are no longer
reached. Their old addresses lead to the new pages, and the code stays in `old` until the new pages replace it.

## How it works

It is a React app in TypeScript, built with Vite. In development, Vite serves the page on port 3000 and passes
every request under `/api` to the Python server on port 8000. So the browser talks to one address only.

- **Signing in:** the sign-in page says that every patient is made up, and its button goes to Keycloak, which asks for
  a passkey. On a computer the browser may show a QR code, and the page tells the person to scan it only if they have
  just seen it on their own screen. Keycloak returns to `/auth/callback` and the person lands on the page they first
  asked for. The token is kept in the page's memory only and never in browser storage, so a reload signs in again,
  which Keycloak makes quick. When the token expires, the app signs the person out and clears the data it had loaded.
  Keycloak isn't set up in this repository yet, so signing in works only where it is.
- **Roles:** the app asks the server who is signed in. A patient who opens a staff address is sent to their own home
  page, and staff who open a patient address are sent to the dashboard. The app only hides what a role can't open.
  The server checks every request itself.
- **Places for the new pages:** 21 new addresses exist already, 13 for staff under `/staff` and 8 for patients under
  `/patient`. Each opens a page that says it isn't built yet, except `/staff/scan`, which is built, so each page can be built alone without touching the
  others. The menu links to the staff ones listed under The menu, except Care decisions. They hold no records.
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
  alone and shows a thick outline on the part in focus. Buttons and fields are at least 44 pixels tall. Only the scan page uses
  them so far. Their tests include an automatic accessibility check.
- **Pop-up windows and messages:** `ui/overlays` offers `Dialog`, a pop-up window with a title, a description and a
  Close button, `ConfirmDialog`, which asks yes or no and starts on the safe answer, and `Toaster` with `notify` for
  short messages. While a window is open the keyboard stays inside it, Escape closes it, and focus goes back to the
  button that opened it. A success message is read out politely and an error message at once. No page uses them yet.
  Their tests include an automatic accessibility check.
- **Icons:** `ui/icons` holds one table that names each icon by what it means, such as `patients`, `equipment` or
  `settings`, so no two meanings share a picture. `Icon` hides the picture from screen readers when a word sits
  beside it, and gives it a spoken name when a `label` is passed. The old pages don't use it yet.
- **Tables, status labels, headings and empty states:** `ui/data` holds `DataTable`, `StatusLabel`, `Heading` and
  `EmptyState`. A table has a caption, column headers, and one column that heads each row, so a screen reader reads
  each cell with its names. A column that can be sorted has a real button in its header, so the keyboard reaches it
  with Tab and works it with Enter or Space. The header says which way it is sorted, and a hidden message announces
  the change. A table with no rows shows an empty state instead. A status always has an icon and a word, never colour
  alone, and its colours pass the contrast test. Only the scan page uses `Heading` so far.
- **The app mark:** a heartbeat that draws an M. `apps/web/public` holds it as the browser tab icon, the phone
  home-screen icons and the install manifest, so the tab no longer asks for missing files.
- **The contract client:** `api-client` turns every file in `contracts/openapi` into TypeScript types each time it is
  installed or tested, and never commits them. `createApiClient` makes typed calls, so a page that uses a field the
  contract doesn't have fails to compile. `fakeHandlers` answers every address with the example from its contract,
  for tests. No page uses them yet.

## Where the code is

| Folder | Holds |
| --- | --- |
| [apps/web/src/app](../../apps/web/src/app/) | Routes, the sign-in state and the role rules |
| [apps/web/src/staff](../../apps/web/src/staff/), [apps/web/src/patient](../../apps/web/src/patient/) | One folder for each new page. All are placeholders except `staff/scan` |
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

## Scanning a Care Pass

Staff open `/staff/scan`. A hand scanner types the code into the box and presses Enter, or staff press "Use the camera" and hold the patient's QR code up. The page then shows only the patient's name and date of birth and asks whether this is the person in front of them. Nothing else shows until they answer yes. If the answer is no, or the code is refused for any reason, the page shows nothing about the patient, and a refusal always gives the same message.

After yes, the care view opens. It lists what is shown (allergies, current medicines and safety notes) and what is not shown, and it closes by itself after 15 minutes. The sections themselves are not filled in yet, because core has no care view until E6-6. The contract lets only nurses and doctors scan. The page opens for nurses, doctors and admins (the roles that can open Patients), and a manager is refused. It is not in the menu yet, so staff must know the address. The sections are marked on the page as not filled in. A confirm step closes when its scan expires after two minutes.

The page is ready, but a scan can't succeed yet. Nothing answers the Care Pass addresses: the pass server answers 501 and the Python server behind `make web-start` has no `/scans`.

## Try it

1. Run `make web-start`.
2. Open <http://localhost:3000>. Signing in needs a Keycloak, set with `VITE_OIDC_AUTHORITY` and `VITE_OIDC_CLIENT_ID`.

`make web-test` runs the tests and checks that the app builds.

## Not built yet

- What goes in the 20 other new pages, and the phone app.
