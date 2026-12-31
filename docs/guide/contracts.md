# Contracts

## What it does

A contract describes the addresses of one area before anybody builds them: what you send, what comes back and who
may call it. A small fake server answers from the contract, so a screen can be built before its real server exists,
and the two still fit together.

## How it works

Each area gets one OpenAPI 3.1 file. `make contracts-check` reads them all and refuses one that is broken:

- an example that doesn't fit its own shape
- a name or an address used twice, in one contract or across several
- an address hidden behind a reference, where that check couldn't see it

### Who may call it

Every operation names its callers in `x-callers`, and one without them is refused. There are three kinds, and an
operation has exactly one:

| Kind | Meaning |
| --- | --- |
| `roles` | Signed-in people: patient, nurse, doctor, manager, analyst, viewer or admin |
| `services` | Only the MediFlow services it names, never a person |
| `public` | Nobody has to be signed in. It needs a reason in words, so a forgotten list can't pass as public |

The check only makes sure that the list is there and makes sense. The real servers will enforce it.

### The shared shapes

[common.yaml](../../contracts/common.yaml) holds the shapes that every contract shares:

| Shape | Rule |
| --- | --- |
| `Id` | A UUID version 7 |
| `Time` | UTC, ending in `Z` |
| `Version` | Goes up with each save. Saving an outdated one returns 409, so nobody overwrites a colleague's work |
| `Page` | A list with a marker for the next page. Page numbers would skip or repeat people when a record is added |
| `Error` | A code for programs and a message for people, never with what was typed |

The check also refuses a contract that goes its own way:

- an ID, a time, a list or an error that doesn't use the shared shape
- a save that doesn't send the `version`, or doesn't say what happens when it is outdated
- a name, birth date, phone number, email or free search in an address, because addresses end up in logs
- an operation whose name or address is about doses, alerts, advice or recommendations, because MediFlow must never
  offer them
- an answer without an example, or an example with a field its shape doesn't list

It recognises IDs, times and personal details by the name of the field, such as `patient_id` or `changed_at`. It
can't spot a time called `started`, so the reviewer looks for those.

### The fake server

`make contracts-fake` starts a server on this computer that sends back the examples written in the contracts. It
picks the first example of the first successful answer. A screen can ask for another one, such as an error, with a
`Prefer` header.

It remembers nothing, and it checks neither who is asking nor what they send. It is for building screens, not for
testing rules.

### The identity contract

[identity.yaml](../../contracts/openapi/identity.yaml) covers who is signed in,
hospitals, staff accounts, patient accounts, sign-in cards and staff setup codes. Staff accounts can hold nurse, doctor, manager, analyst, viewer or admin, and only an
admin may add or change one. The contract says that a manager sees only staff at their own hospital, and that changing a
person's role or hospital ends their sessions. No server enforces this yet. In the contract each hospital has a
`kind`, `hospital` or `clinic`. A clinic uses the same addresses and is also named by a `hospital_id`. A patient can list them at
`/my/hospitals`, to choose where to ask for a first visit. The list gives each one's name, kind and ID and nothing else, and
`/hospitals` itself stays closed to patients. Patients read their session at
`/my/session` and their account at `/my/account`. A nurse, doctor or admin makes a card for a patient, and an admin makes a setup code for
staff. The two operations that use a code are public, give one answer for every refusal, and are rate limited.
So is `save_passkey` (`POST /passkeys`), which comes after either one. The contract requires it to check the new
passkey and save it. The contract also requires that using a card ends the old passkeys, sessions and passes at once, so a stolen phone loses its access,
and that a person whose passkey isn't saved within ten minutes needs a new code. **None of this runs yet.** The accounts service (E2-5) has to build it.
[How each kind of sign-in works, and how it could be misused](../design/sign-in.md).

### The patients contract

[contracts/openapi/patients.yaml](../../contracts/openapi/patients.yaml) covers:

- registering a patient, with a 409 `possible_duplicate` when the same name and birth date exist, until the request
  sends `confirm_duplicate`
- search, which is a `POST` so that names and birth dates travel in the body and never in an address
- opening one patient
- changing a patient with `PATCH`, which needs the `version` and answers 409 `outdated_version` when somebody
  saved first. An archived patient answers 409 `patient_archived`
- archiving a patient. Nothing is deleted. A patient who is still in a bed will answer 409 `patient_admitted`, but this answer is not built yet. Nothing
  brings an archived patient back yet
- contacts, the people to reach for a patient: list, add, change and remove. Changing or removing one needs its
  `version`. An archived patient's contacts can be read but not changed
- the change history, which names the fields that changed and who did it, never the old or new values
- the operations above are open to nurses, doctors and admins. In the Python app, only an admin may delete a patient
- one internal operation, `get_patient_matching_fields`, that only the `mpi` service may call. It takes patient IDs and
  returns names, birth dates, sex, addresses, phones and emails for matching, with no medical detail

The patient's own addresses start with `/my` and never take a patient number. The signed-in account is linked to one
patient, and that is the record they reach:

- `/my/patient` shows their name, birth date, sex, phone, email and address, and their insurance provider and number
  as read-only. They may change only phone, email and address, with the `version`. Name, birth date, sex and insurance
  stay with staff
- `/my/contacts` lists their contacts, and they may change one, such as the emergency contact. A contact that belongs
  to somebody else answers 404
- an archived patient answers 409 `patient_archived` to any change

This finishes the patients contract. Only some operations are answered so far, by `core`: registering a patient, searching, opening, changing and archiving one, and the four contact operations. The history address and the matching-fields call are answered too. The rest (a patient's own `/my` addresses) has no server yet, and Kithe still has to approve it.

### The Care Pass contract

[contracts/openapi/pass.yaml](../../contracts/openapi/pass.yaml) covers the patient's passes (`/my/passes`), the scan and
its confirmation, opening a record without a scan, and the receipts a patient reads. Staff scan,
see only a name and date of birth, confirm, and receive a signed permission for that one appointment for 15 minutes. Every
refused scan gives the same answer. A record opened without a scan is only for a patient with an appointment today at the
staff member's own hospital, and the patient sees it in their receipts, marked as opened without their pass.
[The three codes, the rules and how each could be misused](../design/care-pass.md). The clinic code is shown at `/hospitals/{hospital_id}/clinic-code`, a patient checks in at `/my/check-ins`, and core saves a receipt at `/receipts`. No server answers it yet. The changing code is built in `crates/pass-code`, and the signed permission is still to come in a later issue.

### The visits contract

[contracts/openapi/visits.yaml](../../contracts/openapi/visits.yaml) covers how an appointment is asked for,
confirmed, moved, arrived, completed and cancelled, how a treatment is proposed and answered, and the staff lists:

- A patient asks for an appointment at `/my/appointments`, lists their own there and opens one. The patient is the one
  signed in, never a field of the request.
- Each appointment names a `procedure_type` (day surgery, MRI with contrast, blood test, vaccination or other). It
  decides which sections the Care Pass shows.
- Staff confirm a request and write `how_to_prepare`, one line the patient sees. Staff can then mark the patient
  arrived, and later mark the appointment completed.
- A patient can cancel their own appointment. Staff turn a request down with a reason, which the patient sees in
  `decline_reason`. The appointment is then `cancelled`.
- A patient asks to move an appointment by sending a new time. It waits in `proposed_starts_at`, the status becomes
  `moved` and `starts_at` keeps the original time. Staff confirm the move, and only then does `starts_at` change and
  the status return to `confirmed`.
- An appointment is requested, confirmed, moved, arrived, completed or cancelled. An outdated `version` and a step
  that isn't allowed both answer 409, with the codes `outdated_version` and `step_refused`.

- A doctor proposes a treatment to a patient at `/patients/{patient_id}/treatments`, and writes the reply to a patient's
  question. A doctor opens one at `/treatments/{treatment_id}` to see its current `version` and every answer. A patient lists their own treatments at `/my/treatments` and answers one: accepted, declined or a question.
- Every answer is a new entry in the treatment's `answers`, and none is overwritten. The patient can answer again until a
  doctor marks the treatment started, and not after. A doctor can start only an accepted treatment. A reply leaves the status unchanged. A patient sees and answers only their own treatments. A doctor proposes,
  opens, replies to and starts only treatments of their own hospital. A patient gets 404 for
  another patient's treatment, a doctor gets 404 for another hospital's, and a wrong role gets 403. An outdated `version` answers 409 with `outdated_version`, and a refused step with `step_refused`.

- Staff list their hospital's appointments at `/appointments`, newest start first, and can filter by `status`. The
  waiting list at `/hospitals/{hospital_id}/waiting-list` holds the requests nobody has confirmed yet, oldest first.
  Only nurses, doctors and admins may call them, never managers, because the answers name patients. A nurse or doctor
  sees only their own hospital and gets 403 for any other. An admin may name any hospital, and leaving it out on
  `/appointments` means the admin's own.
- The pass service reads one appointment at `/services/appointments/{appointment_id}` to learn its `procedure_type`,
  and so which sections a scan shows, and whether it is today.

This finishes the visits contract. No server enforces any of it yet, and the contract is checked by
`make contracts-check`.

### The national contract and the events

[contracts/openapi/national.yaml](../../contracts/openapi/national.yaml) covers the history, reports, patient matching and
FHIR:

- nurses, doctors and admins list the recent changes and views of one record, and patients list who looked at
  their own. Managers can't, because they are kept away from patient records. An entry names the fields that were touched, never what they held
- the worker can ask for a check that no old entry was changed or removed
- the worker delivers each event through `POST /internal/events`
- reports hold counts and rates only. `/reports/dashboard` and `/reports/departments` are open to nurses, doctors, managers,
  analysts, viewers and admins. A caller with a hospital reads only their own (naming another answers 403), and an
  admin may name any. Each dashboard figure says when it was worked out, because it may be up to 30 seconds old. Rates run from 0 to 1
- patient matching: `/matches` lists records that may belong to one person. A proposal holds two patient IDs and a
  score, never a name. A doctor or admin decides with `POST /matches/{match_id}/decision`: `join`, `reject`, or `undo`
  for a join that was wrong. An outdated `version` answers 409 `outdated_version`, and a decision that doesn't fit the
  status answers 409 `step_refused`. An unsure match is never joined without a person
- FHIR: `/fhir/Patient/{patient_id}` reads one patient as a FHIR R4 resource, and `/fhir/Encounter`, `/fhir/Appointment`,
  `/fhir/AllergyIntolerance` and `/fhir/MedicationStatement` read a stay, an appointment, an allergy and a medicine by
  their own ID. All are for nurses, doctors and admins, and each read is recorded in the history. The patient carries the
  name and birth date, because staff who may open the record may see them. The other four point to the patient by
  `Patient/<id>` and carry no name: an Encounter and a medicine use `subject`, an Appointment uses `participant[].actor`,
  and an allergy uses `patient`, as FHIR R4 says. An Encounter also carries its `class`. These shapes are open, so a
  server may add other R4 fields, but never a name outside the Patient. FHIR's own `versionId` is left out, because the check requires every field ending in `Id`
  to be a UUID and FHIR writes it as a number
- `/reports/trends` gives one point a day, oldest first, with the occupancy rate, admissions and discharges, for 1 to 90
  days. It follows the same hospital rule as the other reports

[contracts/events](../../contracts/events/README.md) lists every event that services send each other. Each kind
has an exact shape, and no key that isn't listed is accepted. The envelope holds the event's ID, its `kind`, the ID
it is about, the time and the region. `data` holds IDs and, for some kinds, a `version`. Neither ever holds a name, a
birth date or a medical detail. The `kind` in the national contract is limited to the
listed kinds, and a kind that isn't listed is refused.

### The clinical contract

[contracts/openapi/clinical.yaml](../../contracts/openapi/clinical.yaml) covers allergies, medicines, safety notes,
conditions, procedures, vaccinations, requested tests and test results. One set of four operations serves all eight
kinds, named in the address:

- list the entries of one kind for a patient, newest first
- read one entry, to get its current `version` before a change
- add an entry
- change an entry. Entries are never deleted. A wrong one is set to `entered_in_error` and still shows in the list

Every entry has a code, a plain name, the date it is about, the staff account that wrote it, and a source (staff,
patient, laboratory, import or other). The code, author and source can't be changed afterwards. The server sets the
author, so a caller can't claim to be someone else. A medicine may carry a dose written by the prescriber, which
MediFlow only keeps and never checks. A test result keeps its unit and normal range. The server refuses a field that does not suit the kind, and a caller can't send the author or the code of a change. Only nurses, doctors and admins may use these operations. `core` answers listing, adding, opening and changing for allergies, medicines and safety notes, and listing and adding for conditions, procedures, vaccinations, test requests and test results. Opening and changing one of those five is not served yet.

### The hospital contract

[contracts/openapi/hospital.yaml](../../contracts/openapi/hospital.yaml) covers the people and things of a hospital:

- departments: list and add. Adding one sends only a name and a type. The answer includes `total_beds` and
  `available_beds`, which can't be typed in; they are 0 for a new department. A server has to work
  them out from the beds, and none does yet
- staff: list, add and change. Anyone on staff may list them, and the list has no salaries
- `list_staff_members_with_salary`, open only to managers and admins, is the one list that shows a salary. Adding or
  changing a staff member answers with the same salary shape, so only managers and admins ever receive one

- equipment: list, add and change. A piece has a department, a name, a type and a status of available, in use,
  maintenance or retired. Anyone on staff may list it; only managers and admins add or change it
- beds: list, add and change. A bed has a department, a number and a status. A manager or admin can only mark a bed
  available or in maintenance. `occupied` appears only when an admission takes the bed, so no one can type it in

- admissions: list (`open=true` shows only stays without a discharge), admit and open one. Admitting sends only a
  `patient_id` and a `bed_id`; the server sets the time. The bed becomes occupied in the same step. A bed that is taken
  or in maintenance answers 409 `bed_unavailable`, and a patient who already has an open stay answers 409
  `patient_already_admitted`
- discharge: sends the `version`, the time and where the patient went (home, transfer, rehabilitation, deceased or left
  against advice). The bed is freed in the same step. A stay can be closed once, and a second try answers 409
  `already_discharged`. A discharge dated before the admission is refused with 422
- outcomes: a closed stay has an outcome with its length in days, whether it was a return and a satisfaction score from 1 to 5.
  `is_return` is worked out by the server and can't be sent. Staff record the score with `record_satisfaction`, which
  needs the outcome's `version`. Nurses, doctors and admins open that outcome with `get_outcome` first (an open stay has
  none and answers 404), and an outdated version answers 409. The outcome list carries no patient, so nurses, doctors,
  managers and analysts may read it. Admissions name the patient, so only nurses,
  doctors and admins may use them
- the hospitals themselves are in the identity contract

No server answers any of this yet, and Kithe still has to approve the contract. The 30-day return rule and the
refusal of a discharge before its admission are for the servers to enforce; the contract only names the answers.

## Where the code is

| Path | Holds |
| --- | --- |
| [contracts/README.md](../../contracts/README.md) | How to write a contract, with a full example |
| [contracts/tools](../../contracts/tools/) | The check, the fake server and their tests |
| [contracts/openapi/patients.yaml](../../contracts/openapi/patients.yaml) | The patients contract |
| [contracts/openapi/clinical.yaml](../../contracts/openapi/clinical.yaml) | The clinical contract |
| [contracts/openapi/hospital.yaml](../../contracts/openapi/hospital.yaml) | The hospital contract |
| [contracts/openapi/pass.yaml](../../contracts/openapi/pass.yaml) | The Care Pass contract |
| [contracts/openapi/national.yaml](../../contracts/openapi/national.yaml) | The national contract |
| [contracts/events](../../contracts/events/) | The shape of each event |
| [contracts/openapi/visits.yaml](../../contracts/openapi/visits.yaml) | The visits contract |

Built in [#124](https://github.com/KitheK/MediFlow/pull/124),
[#125](https://github.com/KitheK/MediFlow/pull/125) and [#116](https://github.com/KitheK/MediFlow/pull/116).
Decisions: [lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

1. Create the folder `contracts/openapi` if it isn't there, and copy the example from the README into a new file in
   it called `wards.yaml`.
2. Run `make contracts-check`. It passes.
3. Run `make contracts-fake`, then open <http://127.0.0.1:4010/wards/019b5a00-0000-7000-8000-000000000001> in a
   browser. The example ward comes back. Stop the server with Ctrl+C.
4. Delete the two lines that start with `x-callers` and `roles`, and run the check again. It refuses
   the contract, because nothing says who may call the operation.
5. Delete `wards.yaml`.

## Not built yet

- A server for the Care Pass contract. Nothing answers its addresses yet.
- The rest of the other contracts. Each area writes its own first; the visits contract is written.
- Who may add which kind of entry. Today any nurse, doctor or admin may add any kind, and the contract has no way to say more.
- A server for the identity contract. Nothing yet limits a manager to their own hospital or ends a person's sessions when their role or hospital changes. Nothing makes a sign-in card, checks a new passkey, saves it or ends old access either (E2-5).
- A check for the events that services send each other. Until it exists, `events.yaml` is only read by people.
- Proof that the FHIR shapes pass the official HL7 validator. E7-7 runs it, and it cannot change the national contract, so any gap it finds comes back to this contract.
