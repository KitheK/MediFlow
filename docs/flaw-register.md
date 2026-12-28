# Flaw register

Flaws found in the plan review of 26 December 2026, and how each stands. The review found 18 groups of faults. The review text itself is not kept in this repository, so this page lists the flaws that the plan names or that can be read from it, with the three worst first. If the review's own list turns up, compare it with this one.

Status is **fixed** (done and merged), **planned** (an issue will fix it) or **accepted** (known, and we chose to live with it).

| ID | Flaw | Status | Where |
| --- | --- | --- | --- |
| F1 | Merge rules would have blocked the first pull request | fixed | E0-3, [platform lane](../lanes/platform/AGENTS.md) |
| F2 | Access checks refused everything, so nothing could work | fixed in design: unbuilt parts refuse by choice, and E2-3 fills in `identify` | [platform lane](../lanes/platform/AGENTS.md), E2-3 |
| F3 | A Care Pass permission could be forged | planned | `pass` signs it with Ed25519 and core checks it, E6-6 |
| F4 | An out-of-date allergy list could be shown from Redis | fixed in design | [decision 1](decisions/0001-redis-holds-no-patient-data.md), E1-12 |
| F5 | Used Care Pass codes in Redis could be lost on restart and scanned twice | fixed in design | Used codes stay in PostgreSQL, E6-4 |
| F6 | Two people could scan one code at once | planned | E6-4 |
| F7 | A wrong phone clock could reject or accept a code | planned | E9-6, E10-3 |
| F8 | Midnight and time zones could pick the wrong day | planned | E6-4 |
| F9 | Two appointments on one day could show the wrong pass | planned | E6-3 |
| F10 | Joined records while a pass is open could show the wrong person | planned | E6-6 |
| F11 | Hiding sections could hide something that matters | planned | E6-5: always-shown sections, a count of hidden ones, reason to open |
| F12 | The scan lists were never reviewed by a clinician | accepted | They are marked as not reviewed |
| F13 | The plan's speed figures came from a small test on two endpoints | planned | E11-3 repeats it and publishes the method |
| F14 | Slow reports are a database problem, not a Rust one | planned | E7-6 |
| F15 | The Redis and container sections had no second review | accepted | Checked by script only |
| F16 | The builder and review workflows, passkeys, the phone app, running containers and Kubernetes were never tested | planned | E0-3, E2-2, E1-4, E1-8, E9 lane |
| F17 | Keycloak may not turn a printed card into a passkey easily | planned | E2-2 must prove it before E2-5 |
| F18 | Cursor's approval might not satisfy the merge rule | fixed | Settled by the trial in E0-3 |
| F19 | The monitoring image is made for demos | accepted | A real hospital would replace it |
| F20 | `chrono` is marked unmaintained (RUSTSEC-2026-0543) | accepted | `deny.toml` allows that one notice. See the [platform lane](../lanes/platform/AGENTS.md) |
| F21 | Nothing deletes data automatically yet | planned | See [what is kept](safety/data-lifecycle.md) |
| F22 | Merging and Cursor and Claude could miss the same bug | accepted | The role, parity and journey tests don't depend on either |
