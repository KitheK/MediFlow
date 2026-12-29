# Sign-in with Keycloak

## What it does

It holds the Keycloak settings as files and proves them with a test. Staff and patients sign in with a passkey only: no
password and no email. On a computer the browser offers the phone-approves-by-QR-code choice, because the settings don't
force the passkey to live on the same device. `core`, `pass` and `mpi` check the token it gives out. The gateway and the accounts service come later (E1-6, E2-5).

The test starts a real Keycloak and a real browser with a pretend passkey device. It shows that:

- a new patient can make a passkey with no password and no email, and sign in with it afterwards. A stand-in for the accounts service first checks a card code and a date of birth, so only a checked card starts the passkey. The real check is E2-5;
- a staff member can sign in with a passkey;
- five wrong passwords lock an account. The test does not wait 15 minutes. It reads back the settings that make the lock last 900 seconds;
- changing a password ends every other session of that person;
- none of the programs known to Keycloak (its clients), including the ones it adds itself, swaps a password for a sign-in;
- on the password page, an account that already has a passkey must show that too. The password alone doesn't open it.

## How it works

```mermaid
sequenceDiagram
  participant B as Patient's browser
  participant S as Accounts service
  participant K as Keycloak
  B->>S: Send the card's code and the date of birth
  S->>K: Make the account, with no password
  S->>B: Send a challenge, a random value used for this passkey only
  B->>B: Make the passkey on MediFlow's own page
  B->>S: Send the new passkey
  S->>S: Check the challenge, the address and the screen lock
  S->>K: Save the passkey
  B->>K: Later: sign in with the passkey
```

- **One realm, `mediflow`,** with the seven roles from the contract.
- **What a sign-in token says.** Keycloak signs who the person is, their role and their hospital, and that the token is for
  MediFlow. The hospital is a field on the person's account that only an administrator can change. `core`, `pass` and `mpi` read and check it, as [the Rust base](rust-base.md) explains. The `worker` has no address that asks who is calling, so it doesn't.
- **Services have their own sign-in.** `core`, `pass`, `mpi` and `worker` each have a client that nobody can sign in through as a
  person. Keycloak makes their secrets when it first starts, so none is in the code.
- **Passkey-only sign-in.** The normal login page has only "Sign in with Passkey". It needs the fingerprint, face or screen lock.
- **Locking.** Five wrong tries lock the account for 15 minutes, never for good. The "two quick failures" rule is switched
  off, so five means five.
- **Password change.** The change page always ends the person's other sessions. The usual tick box is hidden and fixed to on.
- **Making the first passkey** is MediFlow's own step. The patient never leaves MediFlow's page. The accounts service (E2-5)
  will check the new passkey and save it in Keycloak. A test shows that Keycloak accepts a passkey saved this way and signs the person in.
  The checking itself is not built yet, and the test doesn't do it.
- **A client that takes a password, `mediflow-enrol`,** is left from an earlier way of making the first passkey. It is switched off.
  The tests switch it on for themselves, because the password change test needs it.

## Where the code is

| File | Holds |
| --- | --- |
| [mediflow-realm.json](../../infra/keycloak/realm/mediflow-realm.json) | The realm: roles, clients, sign-in steps, locking, passkey rules |
| [theme](../../infra/keycloak/theme/mediflow/login/password-commons.ftl) | The one change to Keycloak's pages: the password change always ends other sessions |
| [signin.test.mjs](../../infra/keycloak/test/signin.test.mjs), [browser.mjs](../../infra/keycloak/test/browser.mjs) | The tests and a small remote control for the browser |
| [browser.test.mjs](../../infra/keycloak/test/browser.test.mjs) | Checks that the browser waits for a page's scripts before it clicks |
| [run.sh](../../infra/keycloak/test/run.sh) | Downloads Keycloak 26.8.4 once, checks its hash, starts it, runs the tests, stops it |
| [make/keycloak.mk](../../make/keycloak.mk) | `make keycloak-test` |

Decisions: [lanes/identity](../../lanes/identity/AGENTS.md).

## Try it

`make keycloak-test`. It needs Java, Node 22, Chromium (or `CHROME_BIN`) and a network the first time, to download
Keycloak into `~/.cache/mediflow-keycloak`. It takes about a minute.

## Not built yet

- **The QR code itself is the browser's.** The test's pretend device is built in, so it can't show the QR code or a real
  phone approving. Only the settings that allow it are checked.
- The accounts service that checks cards and setup codes and does the enrolment steps above is E2-5. The very first admin is not made yet.
- Real host names, secrets, HTTPS and a database: those come with the containers (E1-4). The test uses a throw-away setup.
- Session lengths are a first guess (30 minutes idle, 8 hours at most) and the rate limits are not set.
