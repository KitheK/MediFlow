# Identity: decisions

Sign-in, passkeys, roles, patient accounts and sign-in cards.

`make lane L=identity` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Access rules are built from the role lists in the contracts. An operation with no rule is refused.
- Patient addresses start with `/my` and never accept a patient number.
- Emergency access needs a reason and is always recorded.
- The test that tries every address as every role runs in the shared set, because it needs every lane's operations.
- Sign-in is passkey only. The `mediflow` realm's browser flow has one step, the passwordless WebAuthn authenticator, with passkeys on and no restriction on where the passkey lives, so a phone can approve a computer by QR code.
- **Kithe chose MediFlow's own step for saving a passkey (2026-12-29)** over letting Keycloak's page do it. E2-5 makes the account with no password. The passkey's user handle must be the Keycloak user ID as text, because Keycloak finds the person by it. E2-5 checks the challenge, the origin, the site and that the screen lock was used, then sends the passkey in `credentials` on `PUT /users/{id}`, as `credentialFrom` in `signin.test.mjs` shows. The page and Keycloak must use the same site name (`rp.id`), so in production both need one shared parent domain, set in `webAuthnPolicyPasswordlessRpId`.
- The older way below still has tests, but its client `mediflow-enrol` is shipped switched off. Don't build on it.
- A password exists only for a moment. A new account is made with a random password that only the accounts service knows. The service logs in with it through `mediflow-enrol`, the one client whose browser flow takes a password, and hands that half-finished login to the person's browser, which makes the passkey. The service then deletes the password. This is used because the other ways failed: a session made by Keycloak's impersonation cannot finish a required action (Keycloak answers "Session not active" and rolls the passkey back), and `execute-actions-email` needs an email address.
- Keycloak 26.8 admin calls need the `kc-admin-api` scope, so the accounts client lists it as optional and asks for it.
- Brute-force protection: five failures lock for 900 seconds, with no permanent lock. `quickLoginCheckMilliSeconds` is 0, otherwise two failures within a second would lock for the full wait and "five tries" would be untrue.
- Keycloak's change-password page has a "sign out other sessions" tick box that is off by default. The `mediflow` login theme replaces it with a hidden field set to on, so the person can't forget.
- The user-profile check is switched off (`VERIFY_PROFILE`), because patients have no name or email in Keycloak.
- Keycloak adds `admin-cli` to every realm, and it takes a password. The realm file names it, switched off, so Keycloak doesn't make its own. A test lists every client and tries a password on each public one.
- On `mediflow-enrol`, an account that already has a passkey is asked for it after the password, so the password alone never opens it. Keycloak's `deny-access` step can't refuse it outright: next to a passkey step it is either never reached or makes Keycloak skip the whole check.
- The test browser looks for an element only once the page has fully loaded. Keycloak's passkey button is on the page before the script that handles it, so an earlier click does nothing and the test times out.
- The test downloads Keycloak 26.8.4 once, checks its SHA-256 and keeps it in `~/.cache/mediflow-keycloak`. It starts it with an in-memory database and a random admin password, so no secret is stored. Chromium is driven over the DevTools protocol with Node's own WebSocket, so no package is added. The browser's pretend passkey device is `internal`, because a `hybrid` one makes headless Chromium wait for a QR code for ever.
- Sessions: 30 minutes idle, 8 hours at most, access tokens 5 minutes. A first guess, to be tuned with the gateway.
- `access` reads every `contracts/openapi/*.yaml` at build time (`build.rs` lists the files), so a new contract or operation needs no edit there. Rules are keyed by `operationId`.
- Hospital check: when an operation names a hospital, the person's hospital must be the same one, and a person with no hospital is refused. Only `admin` is exempt. Emergency access does not skip this check: other-hospital emergency access is refused until its use can be recorded. A blank reason is refused.
- `access` can't call `audit` (audit depends on access, and `record` needs the handler's transaction), so `allow` logs nothing. The handler writes any emergency reason with `audit::record`.
- Access tokens carry `sub` (the person), `realm_access.roles`, `hospital_id` and the audience `mediflow`. The hospital is a user attribute that the user profile lets only an administrator see or change, so a person can't move themselves through Keycloak's account page. The mappers sit on each client, because naming `clientScopes` in the realm file would replace the ones Keycloak makes itself.
- A service is recognised by `azp`, one of `mediflow-core`, `mediflow-mpi`, `mediflow-pass` or `mediflow-worker`. Those clients allow only the service's own sign-in, so no person's token can carry that `azp`.
- The realm file names no secrets. Keycloak makes one for each service client at the first import, and whoever sets up the servers reads it from there.
- The test browser waits up to 30 seconds for each command. Five was too short on a busy CI machine and turned `main` red.
- `access::protect` reads `SIGN_IN_URL` itself through `platform::sign_in_from_env`, as `serve` does with its limits, because `App` is a shared shape that other lanes build. `Settings` checks the same value, so a service with a wrong one doesn't start. Without it nobody is known, never everybody. `protect_with` takes the address directly and is for tests.
- Only RS256 and EdDSA are accepted, so a token signed with a public key as a shared secret is refused. Keys not marked `sig` are ignored, and so is a kind of key the library doesn't know.
- A token with two of the seven roles is refused, because no rule says which one counts.
- A bad token doesn't stop the request: the handler that asks for an `Actor` answers 401. The three public addresses must work even if a browser sends an old token, and even when Keycloak is down. Then `identify` leaves a `NoKeys` on the request, and only a handler that asks who is there answers 503.
- The lock around the keys is held during a fetch, at most two seconds, so a hundred requests at once make one fetch.
- **Patients see hospital names.** Kithe agreed on 2026-12-30 ("Yes, names only"), because a patient's first appointment request has to name a hospital and their session has none. `/my/hospitals` gives `id`, `title` and, since clinics were added, `kind`. The region and version stay on `/hospitals`, which is for staff. No server answers either list yet.
- **Nothing stays in the browser.** `serve_until` in `platform` puts `Cache-Control: no-store` on every answer, refusals included. It is there and not in each handler, so a new address can't forget it. Signing out can't clear a browser's own disk cache, so nothing may reach it.
- **Clinics are hospitals with another `kind`.** Kithe agreed on 2026-12-31 that patients can pick clinics and see which places are clinics. `kind` is `hospital` or `clinic` and has no default, so an admin has to choose. A clinic keeps the name `hospital_id` everywhere, because booking, check-in and staff access work the same for both. A clinic inside a hospital is not covered: an appointment would also have to name a department.
