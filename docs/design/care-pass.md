# Care Pass: the three codes and how each could be misused

Every patient in MediFlow is made up. The contract is [pass.yaml](../../contracts/openapi/pass.yaml). The code
format and the signed permission are in the plan, and `services/pass` alone holds the keys. Kithe chose to
read this page and the contract after they are merged, so neither is approved yet.

## The three codes

| Code | Shown by | Scanned by | What happens |
| --- | --- | --- | --- |
| Sign-in | The computer's browser | The person's own phone | A passkey signs the computer in. This is the browser's own feature, written up in [sign-in.md](sign-in.md) |
| Care Pass | The patient's phone | Signed-in nurse or doctor | The care view of that one appointment opens for 15 minutes |
| Clinic code | A screen at the clinic | A signed-in patient | The patient checks in and sees how to prepare |

The Care Pass is `MFP1.<pass ID>.<step>.<proof>`. The pass ID in the code is 16 random bytes, 22 characters long.
`open_my_pass` returns it as `code_label`, next to the secret. It is not the UUID in `pass_id`. The code holds no name and no medical detail, changes every 30 seconds
and works without a signal. The clinic code works the other way and is refused after two minutes.

## The scan

1. `scan_pass` checks the code, that its pass and step were not used before, that the staff member works at the
   hospital of the appointment, and that the appointment is today at that hospital.
2. Staff see only a name and date of birth. They ask the patient, then call `confirm_scan`. A scan nobody confirms
   ends after two minutes and opens nothing.
3. `confirm_scan` returns a permission signed by `pass`: one appointment, one staff member, 15 minutes.
4. `core` checks the signature, the time, the staff member and that the appointment is still on, then shows the view.
   Before showing it, `core` saves the receipt and shows the view only once the save succeeded.
5. The patient reads the receipt in `list_my_receipts`: who looked, where, when, which sections, and how many were
   left out.

## The rules that stop misuse

| Rule | Says |
| --- | --- |
| R1 | A code is accepted only within one step of now, once for each pass and step. Used codes are kept in PostgreSQL, never Redis. A clinic code is accepted only for two minutes |
| R2 | The proof needs the secret, which is shown once to the phone and stored encrypted by `pass` |
| R3 | A permission is for one appointment, one staff member and 15 minutes. It is signed, and `core` checks it |
| R4 | A scan answers 403 with the same message for every reason, and records the real reason |
| R5 | Staff must confirm the name and date of birth before any medical detail is sent |
| R6 | The staff member must work at the hospital of the appointment, and "today" is the day at that hospital |
| R7 | A new pass for an appointment cancels the old one, and cancelling an appointment cancels its pass |
| R8 | Scans, check-ins and opens without a scan are rate limited per staff member or patient |
| R9 | Every scan, confirmation, refusal and open without a scan is in the history, and the patient's receipt shows each opening |
| R10 | Patient addresses start with `/my`, take no patient number, and show only that patient's data |
| R11 | Allergies, current medicines and safety notes always appear, and the view says how many sections were left out |
| R12 | A code, a secret or a permission never appears in a log, an address, an event or an error |

## Misuse of the Care Pass

- **Photograph of the code.** It changes every 30 seconds, so a photo is useless after about a minute (R1). A code
  used once is never accepted again, so a second scan of the same code fails (R1).
- **Two staff scan the same code at once.** Only one scan can claim a pass and step, so the record opens once (R1).
- **Copying the secret off the phone.** It lives in secure storage and is sent only once (R2). `pass` stores it
  encrypted and never logs it (R12). A lost phone is handled by `cancel_my_pass` (R7).
- **Forging a code.** Without the secret the proof can't be made, and changing any character is refused (R2).
- **Scanning a patient from another hospital.** The scan is refused (R6, R4). Staff can't learn whether a pass
  exists, because every refusal reads the same (R4).
- **Scanning on the wrong day.** Refused, with the hospital's own idea of today, so midnight and time zones don't
  let a pass through (R6).
- **Scanning a stranger's code to see their name.** A name and date of birth appear only after the code, the hospital
  and the day all pass (R4, R6), and the scan is recorded (R9). Guessing is stopped by the proof (R2) and by limits (R8).
- **Opening without looking at the patient.** The care view needs the second step, `confirm_scan` (R5). Staff who
  confirm the wrong person are in the history, and the patient sees the receipt (R9).
- **Keeping a permission and using it later or elsewhere.** It ends after 15 minutes, names one appointment and one
  staff member, and `core` checks all three (R3). A permission for an appointment cancelled after the scan is
  refused (R3, R7).
- **Handing a permission to a colleague.** `core` checks that the signed staff member is the one asking (R3).
- **Two appointments on one day.** The patient picks which pass to show, and a pass works for one appointment only (R3).
- **A patient with a wrong clock on their phone.** The phone's code is checked against the server's time, so a wrong
  clock gives a refusal and the patient is told to fix the time, not a wider window (R1). E9-6 and E10-3 later make a wrong clock still give a
  valid code, from the time learned from the server, without widening the server's window. Nothing here blocks them.
- **Hiding something that matters.** Allergies, medicines and safety notes always appear and the view counts the
  sections it left out (R11).
- **Another patient reading receipts.** Receipts are read only at `/my/receipts` for the signed-in patient (R10).

## Misuse of the clinic code

- **Photographing the screen to check in from home.** The code lasts two minutes, so an old photo is refused (R1).
  The patient must be signed in and have an appointment at that place today (R10).
- **Learning who has appointments by trying codes.** An old code and a place without an appointment today give the
  same 404, so an answer shows nothing (the clinic code's version of R4), and tries are rate limited (R8).
- **Reading another patient's appointment.** Check-in shows only the signed-in patient's own (R10).

## Misuse of the receipt

- **Core saves a receipt that hides who looked.** `save_receipt` takes only the signed permission, the sections and
  the count. Pass fills in who, where, how and the reason from the permission (R3, R9).
- **Core never saves a receipt.** Core shows the view only after `pass` returns a saved receipt, and a retry returns the first receipt, so a view
  without a receipt does not happen (R9).
- **One opening saved twice, or a receipt invented.** Saving a permission twice returns the first receipt, and a
  permission pass did not sign is refused (R3).
- **A receipt that leaks.** It holds no code, secret or permission (R12), and only the patient reads it (R10).

## When staff may open a record without a scan

Only when the patient has an appointment today at the staff member's own hospital and cannot show a pass: no phone,
a phone that doesn't work, or a patient unable to use it. The nurse or doctor calls `open_without_scan` with a reason
from the list, and `core` receives the same signed 15-minute permission for that appointment only (R3).

- **Not allowed:** a record at another hospital, or a patient with no appointment today. That is emergency access
  in the access rules, with its own reason, and it appears in the patient's history too.
- **What the patient sees:** a receipt in their app and on the web, marked "Opened without your pass". It says who
  looked, at which hospital, when, which sections, how many were left out, and the reason from the list.
  A scan receipt looks the same without the mark and the reason.
- **Misuse, curiosity:** a staff member opens a record they have no business with. They need a real appointment at
  their hospital today (R6), a reason (R9), the patient sees it (R9), and counts are rate limited (R8).
- **Misuse, skipping the scan out of habit:** the patient's receipt marks every such opening, so a staff member
  who often skips the scan stands out in the history (R9).
- **Misuse, a staff member opening a patient who is present but didn't agree:** the receipt names the staff member,
  and the reason is a fixed list rather than free text, so nothing medical goes in it, and no code or permission is in it (R9, R12).

## Not decided here

- The contract covers the passes, the scan, opening without a scan, the receipts, the clinic code (`show_clinic_code`),
  check-in (`check_in_with_clinic_code`) and the address core uses to save a receipt (`save_receipt`).
- Sign-in by QR code is not misuse of the Care Pass and is covered in [sign-in.md](sign-in.md).
- Which sections each procedure shows is E6-5, and the profiles are marked as not reviewed by a clinician.
- How core checks the permission and holds the care view is E6-6.
- How long a scan or a permission stays recorded is up to the history issue.
