# Flaw register

Every flaw found in the plan review of 26 December 2026, and how each stands. The review read and tested the Python app
that MediFlow started from. Kithe keeps it outside this repository, and the [plan](superpowers/plans/2026-12-26-national-platform.md) links to it. [What is known about the plan itself](#flaws-in-the-plan) has its own table.

- **Fixed:** the change is merged. The last column names the issue that made it.
- **Planned:** the named issue fixes it, and isn't done until its test passes.
- **Accepted:** known, and left as it is for the reason given.

Nothing is deployed, and every patient is made up. Before anything is deployed, move unfixed security flaws to GitHub's
private security advisories, because this repository is public.

## Flaws in the app

| ID | Flaw | Status | Where |
| --- | --- | --- | --- |
| F1 | Two patients could be given the same bed | Fixed | E0-5 |
| F2 | One patient could be admitted twice at once | Fixed | E0-5 |
| F3 | The same person can be registered twice with no warning | Planned | E0-6, and E3-3 in Rust |
| F4 | A discharge before the admission was accepted, as a stay of -9 days | Fixed | E0-5 |
| F5 | A birth date in the future is accepted | Planned | E0-6 |
| F6 | The last save wins, and silently replaces somebody else's | Planned | E0-6, and E3-3 in Rust |
| F7 | A patient's name typed into search is written to the server log | Planned | E0-6, and E1-3 in Rust |
| F8 | Nothing records who saw or changed a record | Planned | E7-2 |
| F9 | An old sign-in still works after a password change | Planned | E2-2 |
| F10 | The sign-in token is kept in browser storage, where any script on the page can read it | Planned | E8-7 |
| F11 | Nothing is encrypted on disk | Planned | E1-8 for databases, E1-9 for backups |
| F12 | There is no scheduled backup, and no restore has been tried | Planned | E1-9 |
| F13 | A fresh install doesn't start on PostgreSQL | Planned | E0-4 |
| F14 | One slow report makes everyone else wait | Planned | E0-7, and E7-6 in Rust |
| F15 | The README claimed HIPAA compliance, encryption and audit logging that didn't exist | Fixed | E0-8 |
| F16 | No check looks for packages with known security flaws | Planned | E1-5 |

## Gaps in running it

The review also compared the app with what a live system needs.

| ID | Gap | Status | Where |
| --- | --- | --- | --- |
| F17 | Nothing tests that a restart lets running requests finish | Planned | E1-3 |
| F18 | There is no limit on the size, time or number of requests | Planned | E1-3, and E1-12 for the number |
| F19 | There are no app logs, measurements or traces | Planned | E1-3 for logs, E1-4 for the rest |
| F20 | Nothing says what to do when something fails | Fixed | [Incident runbook](runbooks/incident.md), E1-10. Its drills are planned in E1-9 and E1-11 |
| F21 | The old Docker file holds a database password and opens the database port | Planned | E0-9 removes it, and E1-4 replaces it |
| F22 | Nobody owns patient safety, and no clinician has approved the hazard log | Accepted | There is now a [hazard log](safety/hazard-log.md). A clinician must approve it before any real use |

## Flaws in the plan

After the review, a second agent checked the new plan and reported 18 groups of faults. The plan says this version fixes
them. It names only the three worst, and the full list wasn't kept, so the other 15 can't be listed here.

| ID | Flaw | Status | Where |
| --- | --- | --- | --- |
| P1 | The merge rules would have blocked the first pull request | Fixed | E0-3 |
| P2 | The access checks refused everything, so nothing could work | Planned | Corrected in the plan. E2-3 builds the checks |
| P3 | A Care Pass permission could be forged | Planned | Corrected in the plan. E6-4 signs it and E6-6 checks it |

These limits are known too:

| ID | Limit | Status | Where |
| --- | --- | --- | --- |
| P4 | The fixes to the plan, and its Redis and container sections, had no second review | Accepted | Each issue is tested and reviewed when it is built |
| P5 | The lists of what a scan shows were never reviewed by a clinician | Accepted | E6-5 marks every list as not reviewed |
| P6 | The speed figures come from two operations on a small machine | Planned | E11-3 measures again and publishes the method |
| P7 | Nobody has shown that a printed card can lead to a passkey in Keycloak | Planned | E2-2 must show it before E2-5 starts |
| P8 | `chrono` is marked unmaintained (RUSTSEC-2026-0543) | Accepted | It has no known flaw. `deny.toml` allows this one notice |
| P9 | Claude and Cursor could both miss the same fault | Accepted | Tests have to pass too, and E2-6, E11-1 and E11-4 check the whole system |
| P10 | Nothing deletes old data by itself | Accepted | No issue builds it yet. See [what is kept](safety/data-lifecycle.md) |
