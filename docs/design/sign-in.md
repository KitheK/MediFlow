# Sign-in: how each kind works and how it could be misused

Every patient in MediFlow is made up. The contract is [identity.yaml](../../contracts/openapi/identity.yaml). It holds the session, hospitals, staff,
patient accounts (`/my/account`), sign-in cards (`issue_sign_in_code`, `redeem_sign_in_code`) and staff setup codes
(`issue_setup_code`, `redeem_setup_code`), and saving the passkey made after either one (`save_passkey`).
Keycloak does the signing in. MediFlow decides what a signed-in person may do.

## Roles

| Role | Who | Has a hospital |
| --- | --- | --- |
| patient | A person looking at their own record, through `/my` addresses only | No |
| nurse | Ward staff | Yes |
| doctor | Treating staff | Yes |
| manager | Runs a hospital, and sees only staff at that hospital | Yes |
| analyst | Reads reports | Yes |
| viewer | Reads dashboards | Yes |
| admin | Looks after accounts and hospitals, across all hospitals | Yes, but not limited to it |

The seven names are `Role` in `contracts/common.yaml`, and the contract uses that shape. Staff accounts can hold the
six roles other than patient. A patient account is only made by linking a patient record.
A patient reads their own session at `/my/session`; staff use `/session`.

## Kinds of sign-in

### 1. Passkey on the same device

The person uses a fingerprint, face or screen lock. No password and no email.

- **Misuse:** a stolen, unlocked device signs in as its owner.
- **Answer:** sessions are short, and archiving a person, or changing their role or hospital, ends all their
  sessions at once. A demoted or moved person never keeps the old access until a session runs out.

### 2. Passkey by QR code on a computer

The computer's browser shows a QR code. The person's own phone scans it and approves.

- **Misuse:** an attacker sends the QR code to a victim, who approves a stranger's sign-in without thinking.
- **Answer:** this is the browser's own passkey feature, which checks that the phone is close by. MediFlow doesn't
  build its own version. The sign-in page tells the person to approve only a code they have just seen on their own screen.

### 3. Sign-in card

A nurse, doctor or admin prints a card for a patient with `issue_sign_in_code`. The patient scans it and gives their date of birth in
`redeem_sign_in_code`, then sets up a passkey. A new card gets a patient back in after losing a phone.

- **Misuse, guessing:** an attacker tries codes, or tries dates of birth for a code they found. Five wrong tries lock
  the code. A wrong code and a wrong date of birth give the same answer, so neither can be found alone.
- **Misuse, theft:** someone photographs or takes a card. The code works once, lasts seven days, and a new card
  cancels the old one. The date of birth is a second thing they must know.
- **Misuse, takeover:** an attacker with a card and a birth date uses the recovery path to replace the real patient's
  passkey. Redeeming a card ends the old passkeys, sessions and passes, so the patient notices at once. Staff should
  hand the card to the patient in person.
- **Misuse, leaks:** the code is shown once, only a scrambled copy is stored, and it never appears in a log, an
  address or an error.
- **Misuse, enumeration:** the redeem address is public, so it is rate limited and its answers never say whether a
  patient exists.

### 4. Staff setup code

A new staff account can't sign in until it has a passkey, and nobody can make that passkey by knowing only a name or
an account ID. An admin asks for a setup code and gives it to the person face to face. The person enters it and makes
their passkey there and then. An admin does the same for somebody who has lost their phone.

The code is long and random, works once and lasts 24 hours. It is shown once, and only a scrambled copy is stored.
Five wrong tries lock it, and a new code cancels the old one. The very first admin is made on the server itself, by
the Keycloak setup in E2-2, and never through the web.

- **Misuse, claiming an account early:** someone signs in to a new account before its owner does. Without the code
  there is no way in, and every refusal gives the same answer, so it doesn't show which accounts are waiting.
- **Misuse, interception:** someone reads the code over a shoulder or in a message. Hand it over in person and never
  by email. If it was used first by somebody else, the owner's code fails. An admin then issues a new one, which ends
  the passkeys and sessions made with the old one.
- **Misuse, by an admin:** an admin makes a code for a colleague's account and uses it. Issuing and using a code are
  both recorded with the admin's name, and the colleague's own passkeys stop working, so they notice.

### Saving the passkey

Kinds 3 and 4 end the same way. Kithe chose MediFlow's own step for this on 29 December 2026, over sending the person to
Keycloak's page. Using a code gives the browser a token and a challenge, a random value made for this passkey only. The
browser makes the passkey on MediFlow's page and sends it to `save_passkey`. MediFlow checks it and stores it in Keycloak,
which does every sign-in after that.

- **Misuse, replay:** someone sends a passkey made earlier or for another person. The challenge belongs to one token, and
  the token stops working once a passkey is saved or after ten minutes.
- **Misuse, a fake site:** a copy of MediFlow tricks a person into making a passkey there. The browser writes the real
  address into its answer, and the server refuses any address but MediFlow's.
- **Misuse, a stolen token:** whoever holds the token can save their own passkey. It lasts ten minutes, travels only in
  the body of a request, and is never logged or put in an address.
- **Misuse, no screen lock:** a passkey made without a fingerprint, face or screen lock is refused.
- **Misuse, a made-up passkey:** most phones send no signature when a passkey is made, and the WebAuthn standard allows
  that, so MediFlow accepts it. Where there is a signature, it must verify. Whoever holds the token could always make a
  real passkey of their own, so a signature wouldn't stop them. The code, the date of birth and the token's ten minutes do.
- **Failing halfway:** the old passkeys are already gone when the new one is made. If the ten minutes run out first, the
  person asks for a new code. Keeping the old ones would leave a stolen phone signed in.

### 5. Services

`pass`, `mpi`, `worker` and `core` call each other with their own identity, never a person's. An operation listing
services refuses people, and an operation listing roles refuses services.

- **Misuse:** a person's token is used to reach an internal address. Services and roles are separate lists in the
  contract, so the access rules refuse it.

### 6. Emergency access

A doctor or nurse may open a record at another hospital by giving a reason.

- **Misuse:** using it for curiosity. Without a reason it is refused, and every use is recorded and shows in the
  patient's history. The operation itself belongs to the access issue, not this contract.

## Rules that follow from this

- Patient addresses start with `/my` and never take a patient number, so a patient can't ask for another patient.
- Only three addresses are public: the two that take a code, a patient's or a staff member's, and the one that saves the passkey. Everything else needs a
  sign-in and a role.
- Every change to an account is recorded, and a save with an outdated `version` returns 409.
- Five wrong tries lock a code, and a locked code gets the same 403 as any other refusal. Too many requests get 429. The exact rate limits and session lengths are set in the Keycloak and gateway issues.
