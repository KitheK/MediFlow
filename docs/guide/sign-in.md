# Sign-in with Keycloak

## What it does

It holds the Keycloak settings as files and proves them with a test. Staff and patients sign in with a passkey only: no
password and no email. On a computer the browser offers the phone-approves-by-QR-code choice, because the settings don't
force the passkey to live on the same device. Nothing in the services uses it yet: the gateway and the accounts service come later (E2-3, E2-5).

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
  participant S as Accounts service
  participant K as Keycloak
  participant B as Patient's browser
  S->>K: Make the account with a password nobody sees
  S->>K: Log in with it, stop at the passkey page
  S->>B: Hand over that half-finished login
  B->>K: Make the passkey
  S->>K: Delete the password
  B->>K: Later: sign in with the passkey
```

- **One realm, `mediflow`,** with the seven roles from the contract.
- **Passkey-only sign-in.** The normal login page has only "Sign in with Passkey". It needs the fingerprint, face or screen lock.
- **Locking.** Five wrong tries lock the account for 15 minutes, never for good. The "two quick failures" rule is switched
  off, so five means five.
- **Password change.** The change page always ends the person's other sessions. The usual tick box is hidden and fixed to on.
- **Making the first passkey** uses a second client, `mediflow-enrol`, which is the only one that accepts a password. The
  accounts service (E2-5) uses it after it has checked a card or a setup code, then deletes the password. This client is private (its code can't be swapped for a token without a secret), has no
  roles, and asks for the passkey as well if the account already has one. The test does those steps itself,
  because that service does not exist yet.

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
