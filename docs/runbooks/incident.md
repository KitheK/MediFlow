# Incident runbook

For when something fails. Every patient is made up, so this is practice for what a real system would need.

## First five minutes

1. **Say what you see**, in words, with the time in UTC. Do not paste names, birth dates or medical details anywhere, including the incident note.
2. **Find the hazard** in the [hazard log](../safety/hazard-log.md) that this could trigger.
3. **Stop the harm before the cause.** Pick the smallest step:
   - A scan or permission looks wrong: cancel the appointment. That cancels its Care Pass, and the record then refuses
     the permission (H7). Cancelling only the pass stops new scans, but a permission already given works until it
     expires, up to 15 minutes later. To stop every permission at once, change the pass signing key.
   - A cached answer looks wrong: stop Redis. Reports slow down but stay right.
   - A bad release: roll back to the last version (E1-11).
   - Data may have leaked: sign every session out and rotate the pass signing key.
4. **Keep the history.** Never edit or delete history, sealed days, logs or backups to tidy up.

## Which failure

| Failure | What to do |
| --- | --- |
| Database lost | Restore from the newest encrypted backup with `make restore-drill`'s steps, then replay erasures recorded since |
| One region down | Leave the other running. Tell staff which region's patients cannot be opened |
| National layer down | Signed-in staff keep working for 8 hours. Fix it before the window ends |
| Suspected leak | Rotate keys, sign everyone out, list the views in the history for the patients concerned |
| `main` fails | Everything waits for Kithe. Do not merge anything |

## Afterwards

Write what happened, which control failed or was missing, and the test that would have caught it. Add the test to the hazard log, and add any flaw to the [flaw register](../flaw-register.md).

**Not built yet.** The restore drill, rollback and the key rotation steps come from E1-9, E1-11 and later issues. Until then this page is the plan, not a tested procedure.
