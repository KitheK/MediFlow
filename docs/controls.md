# Controls

Each control stops one or more hazards in the [hazard log](safety/hazard-log.md). A control that has no test is not counted as working.

| Control | Stops | Where it lives | Decided in |
| --- | --- | --- | --- |
| `access::allow` before every operation, and a refusal when there is no rule | H10 | `crates/access`, `x-callers` in each contract | E1-2, E2-3 |
| `audit::record` in the same transaction as the change, and for every view | H12 | `crates/audit` | E7-2 |
| `version` on every record, with 409 on an outdated save | H11 | each module | E3-3 |
| Redis holds only department lists and dashboard figures | H1 | `crates/cache` | [decision 1](decisions/0001-redis-holds-no-patient-data.md) |
| Changing Care Pass code, used once, signed permission | H5, H6, H7, H8 | `crates/pass-code`, `pass` | E6-2 to E6-6 |
| Always-shown allergies, medicines and safety notes | H2, H3, H4 | scan view | E3-4, E6-5, E6-6 |
| No names or medical details in logs, addresses, events or errors | H13 | `platform`, contract check | E1-2, E1-3 |
| Sealed history | H14 | worker, file storage | E7-3 |
| Backups and restore drill | H15 | backup container | E1-9 |
| Offline sign-in window of 8 hours, marked in the history | H16 | gateway | E1-6 |
| Two regions | H17 | Kubernetes, core | E1-8, E11-5 |
| Made-up patients and the not-for page | H18 | README, [scope](safety/not-for.md) | E0-8 |
| No operation for doses, alerts or advice | H19 | contract check, [scope](safety/not-for.md) | E1-2 |
| Reviews by a different AI, and the checks `ci` and `cursor-review` | all | GitHub | E0-3 |

When something fails, follow the [incident runbook](runbooks/incident.md).
