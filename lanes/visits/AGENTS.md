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
