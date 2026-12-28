# Hazard log

Every patient in MediFlow is made up. This log lists what could harm a patient if MediFlow were ever used for real, the control that stops it, and the test that guards the control. The guard is a test that fails when the control is removed. A guard marked "planned" is built by the issue named, and that issue is not done until the test passes.

Controls are described in [controls](../controls.md). What MediFlow must never be used for is in [what MediFlow is not for](not-for.md).

| ID | Hazard | Harm | Control | Guarded by |
| --- | --- | --- | --- | --- |
| H1 | A stale allergy, medicine or safety note is shown | A patient is given something that harms them | Redis never holds a patient record, so every view reads PostgreSQL ([decision 1](../decisions/0001-redis-holds-no-patient-data.md)) | `crates/cache` test that `Key` has no patient variant, and the Redis-stopped drill in E1-12 and E11-5 (planned) |
| H2 | "No known allergies" is read when nobody asked | Staff assume the patient is safe | "No known allergies" and "not asked yet" are separate answers | Allergy test in E3-4 (planned) |
| H3 | A scan hides a section that mattered | Staff miss a risk | Allergies, current medicines and safety notes always show. Every view says how many sections it left out, and staff can open them with a recorded reason | Scan-view tests in E6-5 and E6-6 (planned) |
| H4 | The other region's allergies are missing from a scan | Staff miss a risk | The view shows them, or says they could not be fetched | Cross-region test in E6-6 (planned) |
| H5 | A Care Pass code is copied or replayed | Someone else opens a record | The code changes every 30 seconds and works once. Used codes stay in PostgreSQL | `crates/pass-code` tests and the double-scan test in E6-4 (planned) |
| H6 | A permission is forged, altered, expired or given to another staff member | A record is opened without right | `pass` signs the permission with Ed25519, and core checks signature, time and staff member | Altered-copy test in E6-6 (planned) |
| H7 | The appointment was cancelled after the scan | A record is opened without a visit | core refuses a permission for a cancelled appointment | Cancelled-appointment test in E6-6 (planned) |
| H8 | Two records are joined while a Care Pass is open | The view shows the wrong person | The permission names one patient, and core checks it on every read | Merge-while-open test in E6-6 (planned) |
| H9 | A patient has two appointments on one day, or an appointment is near midnight or in another time zone | The wrong pass is shown or accepted | The patient picks the pass. Times are UTC and the hospital's zone decides the day | Tests in E6-3 and E6-4 (planned) |
| H10 | A user sees or changes what their role forbids | A leak or a wrong change | Every operation calls `access::allow` first, and an operation with no rule is refused | Role test in E2-6 (planned) and the contract check in E1-2 |
| H11 | Two people save the same record from an old copy | One change silently overwrites another | A record carries a `version`, and an outdated save returns 409 | Version tests in E3-3 and E0-6 |
| H12 | A change or a view is not recorded | Nobody can tell who did what | `audit::record` runs in the same transaction as the change, and every view is recorded | `cargo test -p audit` in E7-2 (planned) |
| H13 | A name, birth date or medical detail leaks into a log, address, event or error | Privacy harm | These are never put in them. Addresses refuse names and birth dates | Log test in E1-3 and the address rule in E1-2 |
| H14 | Sealed history is changed afterwards | The record of what happened is rewritten | The file storage refuses to change or delete a sealed day | Sealed-day test in E7-3 (planned) |
| H15 | A database is lost | Records are gone | Encrypted backups, at most 5 minutes of data lost, restored in under 30 minutes | `make restore-drill` in E1-9 (planned) |
| H16 | The national layer is down | Staff cannot work | Staff who were already signed in work for 8 more hours, and each request is marked in the history | Gateway test in E1-6 (planned) |
| H17 | One region goes down | Patients in it have no care view | The other region keeps working | Drill in E11-5 (planned) |
| H18 | MediFlow is mistaken for a real health service | A real person relies on it | Every page and the README say every patient is made up. Profiles are marked as not reviewed by a clinician | README check in E0-8 and profile test in E6-5 |
| H19 | MediFlow is used to decide a dose or raise an urgent alert | Wrong care | It has no such feature, and [the scope page](not-for.md) forbids it | Review rule: a pull request that adds one is refused |
