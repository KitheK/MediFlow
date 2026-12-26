# Visits: decisions

Appointments, proposed treatments and the waiting list.

`make lane L=visits` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- An appointment is requested, confirmed, moved, arrived, completed or cancelled. Any other step is refused.
- The original time stands until a move is confirmed.
- The waiting list shows the oldest first.
