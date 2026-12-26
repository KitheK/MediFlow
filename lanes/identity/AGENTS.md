# Identity: decisions

Sign-in, passkeys, roles, patient accounts and sign-in cards.

`make lane L=identity` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Access rules are built from the role lists in the contracts. An operation with no rule is refused.
- Patient addresses start with `/my` and never accept a patient number.
- Emergency access needs a reason and is always recorded.
- The test that tries every address as every role runs in the shared set, because it needs every lane's operations.
