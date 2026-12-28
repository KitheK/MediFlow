# Safety documents

## What it does

It records what could harm a patient, which control stops each harm, and which flaws are known. It also says what MediFlow must never be used for, what data is kept and for how long, and what to do when something fails. Every patient in MediFlow is made up.

## How it works

Each hazard in the log names a control and the test that guards it. A guard that is not built yet says which issue builds it. The flaw register gives each flaw from the plan review a status: fixed, planned or accepted. Decision records explain the big choices.

```mermaid
flowchart LR
  hazard[Hazard log] --> control[Controls] --> test[Guarding test]
  hazard --> incident[Incident runbook]
  flaws[Flaw register] --> hazard
  decisions[Decision records] --> control
```

## Where the code is

There is no code. The pages are:

- [Hazard log](../safety/hazard-log.md)
- [What MediFlow is not for](../safety/not-for.md)
- [What is kept, and how data is removed](../safety/data-lifecycle.md)
- [Controls](../controls.md)
- [Incident runbook](../runbooks/incident.md)
- [Flaw register](../flaw-register.md)
- [Decision records](../decisions/README.md)

## Try it

Run `make docs-check` to see that every link works. Then pick a hazard and open the test it names.

## Not built yet

Most guarding tests belong to later issues, and each hazard says which. Erasure and automatic expiry of data are not built, so the retention limits are intended, not proven. The restore drill and rollback are not built, so the incident runbook is a plan.
