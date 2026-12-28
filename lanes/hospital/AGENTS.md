# Hospital: decisions

Departments, staff, equipment, beds, admissions and outcomes.

`make lane L=hospital` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- The database itself refuses two open stays in one bed, or for one patient.
- A return within 30 days is worked out, not typed in.
- Other modules point at `resources`, so a change there also runs the whole Rust workspace.
- A salary has its own shape, `ManagerStaffMember`, and its own list. A shape that depends on who asks can't be told apart in a contract, so the plain staff shape never has the field.
