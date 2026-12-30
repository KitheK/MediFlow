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
- The clinical contract has one list, add and change operation for all eight kinds, with the kind in the address, and a read of one entry that gives the current `version`. Eight copies would drift apart, and every entry shares the same code, name, date, author and source.
- Entries are never deleted. A wrong one becomes `entered_in_error` and stays in lists, so nobody takes a removed allergy for one that was never written.
- Code, author and source can't change after an entry is made, and the server sets the author from the sign-in. To change them, enter a new entry.
- A medicine's dose is text the prescriber wrote. MediFlow keeps it and never works out, checks or suggests one.
- An empty list means nobody has asked yet. A patient with no known allergies has one active allergy entry named `No known allergies`, code value `NKA`. A stopped medicine is `resolved` and stays in the history.
- The kinds share one address with `{kind}`. The crates that serve them must mount it once and hand each kind to its owner: `medicines` for allergies, medicines and safety notes, `findings` for the rest.
- The change history names the fields that changed and who did it, never the values, so reading it cannot leak a name or a medical detail. Nurses, doctors and admins read it, because the plan shows recent changes on the patient's page.
- Archiving is its own operation and keeps the record. Nurses may do it too, as the plan's patients page says. An archived patient can't be changed, and a patient in a bed can't be archived, as in the Python app.
- A contact is removed with its `version` in the query, so a stale screen can't remove a contact that somebody just changed. The query holds no name.
- A patient's own addresses (`/my/patient`, `/my/contacts`) never take a patient number, so a screen can't ask for another record. They show insurance as read-only and leave out the medical record number. The patient changes only phone, email, address and existing contacts, and staff add or remove contacts. An account not linked to a patient gets 404. Name, birth date and sex are checked by staff.
- The patients table has no hospital column, because a patient can be seen by any hospital's staff, so `access::allow` is called with no hospital. The duplicate check ignores archived patients, so an archived patient does not block registering the same person again.
- Opening one patient is written to the history, because it opens a record.
- E3-3 is built in parts. Part 1 is registering and opening. Part 2 is search, with the name index and the 50 ms test on a million patients. Part 3 is change and archive, which checks the version before it checks whether the patient is archived, and saves nothing when nothing changed. Then come contacts, `/my/patient`, `/my/contacts`, the history address and `get_patient_matching_fields`. The refusal to archive a patient in a bed waits for the hospital module's public function.
- Registering reads the body as bytes and names refused fields only, because serde's own message repeats what was typed. An address that is not a patient id answers 404 for the same reason. Registers take a transaction lock on the lower-cased name and birth date before the twin check, so two at once cannot both skip the question.
- Search matches the start of a first or last name, ignoring case and spaces at the ends, because the indexes serve a start and a match in the middle would read every row. The record number must match exactly. A `%` or `_` typed is a letter, not a wildcard. Results are in id order, so the `next` value is the last id and holds no name. Archived patients are left out unless asked for. An empty search is refused, so nobody lists every patient. Every patient returned is written to the history as a view. The query is built from only the fields sent, so the database plans for what was asked.
- Change and archive lock the patient row first, so two saves of one version cannot both win. The version is checked before the archived flag and before the fields. A change is merged onto the stored record and checked as a whole, so a name cleared to nothing is refused, and `null` clears only the optional fields. What differs after trimming is the list written to the history; when nothing differs, nothing is saved, audited or announced and the version stays. Names and birth date changes do not ask about duplicates, because a person is already chosen.
- Part 4 is contacts. They are rows of their own with a `version` each, and a change checks the contact's version before the patient's archived flag, as for patients. The history records a contact by the patient's id with the part `contact_added`, `contact_changed` or `contact_removed`, because the audit actions have no delete, and it names only the fields changed. A removal is a real delete, since the contract has no archived contact. Still to come: the matching-fields call, the history address and the bed refusal. `/my` is E3-6.
