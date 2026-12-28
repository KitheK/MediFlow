# Records: decisions

Patients, allergies, medicines, conditions and tests.

`make lane L=records` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Patients migrate before other modules, which point at them. A change to `crates/patients` therefore also runs the whole Rust workspace.
- Medicines and allergies are lists only, with no dose advice.
- Codes come from a small sample list, because full SNOMED CT files are licensed.
- Registering the same name and birth date answers 409 `possible_duplicate` until the request sends `confirm_duplicate`. It is a 409 with its own code, so a screen can tell it from `outdated_version`.
- `get_patient_matching_fields` takes patient IDs, because events carry only IDs. It leaves out unknown IDs instead of answering 404 for the whole batch, and it holds no insurance or medical detail.
- Search is a `POST`, so no name or birth date reaches an address or a log.
- Only nurse, doctor and admin may register, search or open a patient, as in the Python app. Managers, analysts and viewers are kept away from patient records.
- The change history names the fields that changed and who did it, never the values, so reading it cannot leak a name or a medical detail. Nurses, doctors and admins read it, because the plan shows recent changes on the patient's page.
- Archiving is its own operation and keeps the record. Nurses may do it too, as the plan's patients page says. An archived patient can't be changed, and a patient in a bed can't be archived, as in the Python app.
- A contact is removed with its `version` in the query, so a stale screen can't remove a contact that somebody just changed. The query holds no name.
