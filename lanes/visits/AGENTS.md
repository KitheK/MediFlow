# Visits: decisions

Appointments, proposed treatments and the waiting list.

`make lane L=visits` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- An appointment is requested, confirmed, moved, arrived, completed or cancelled. Any other step is refused.
- The original time stands until a move is confirmed.
- The waiting list shows the oldest first.
- A procedure type is one of day surgery, MRI with contrast, blood test, vaccination or other. The Care Pass reads it to choose its sections, and `other` shows the full general view.
- A patient's move request waits in `proposed_starts_at`, so `starts_at` stays true until staff confirm the move.
- A step that isn't allowed and an outdated `version` both answer 409, with different codes, so a screen can tell them apart.
- A treatment's status follows its newest answer. Each answer is a new entry, so what a patient said first is never lost, and a doctor's reply is an entry too.
- Once a doctor marks a treatment started, an answer is refused with `step_refused`.
- Staff lists and the waiting list are for the staff member's own hospital only. The waiting list holds only `requested` appointments, because those are the ones waiting for a decision.
- The pass service reads an appointment through its own operation under `/services`, so it never needs a patient's sign-in.
