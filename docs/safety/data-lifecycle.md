# What is kept, for how long, and how data is removed

Every patient is made up, so none of this protects a real person today. It is the design a real system would need to meet, not what MediFlow does now. The periods are proposals, and Kithe has not confirmed them yet.

| What | Where | Kept for | Removed by |
| --- | --- | --- | --- |
| Patient record and its versions | Region PostgreSQL | While the patient exists. Corrections add a version and keep the old one | Erasure, below |
| History of changes and views | `audit` tables, then sealed daily in file storage | 10 years in this design | Never edited. Sealed days cannot be changed or deleted |
| Events | PostgreSQL, IDs only | Until the worker has delivered them | Cleared after delivery |
| Care Pass secret | Encrypted in `pass`, and in the phone's secure storage | Until the pass is cancelled, replaced or the appointment is past | Cancelling deletes it. Signing out deletes the copy in a browser |
| Used Care Pass codes | PostgreSQL | 7 days, longer than any code stays valid | Deleted after 7 days |
| Cached answers | Redis | Department lists 10 minutes, dashboard figures 30 seconds | Expiry, or cleared when the source changes. Redis holds nothing about a patient |
| Backups | Encrypted, in file storage | 35 days | Deleted when they expire |
| Logs | Monitoring | 30 days. They never hold names, birth dates or medical details | Expiry |

## Removing a person's data

1. A request names the patient by ID and is approved by an admin. The request is recorded.
2. The patient's record, accounts, pass secrets and matching entries are deleted from the region and from `mpi`.
3. The history is not changed. It must hold only IDs and the names of fields, never what was in them, so nothing in it names the patient or describes their health. The one exception is the reason staff type when they open a record in an emergency. How to remove a detail typed there is not decided yet. One new entry says that an erasure happened, when, and who approved it. E7-2 has to keep to this when it builds the history.
4. Backups holding the patient expire within 35 days. A restore from one of them must run the erasures recorded since it was taken before the system opens.
5. The patient is told when it is done.

**Not built yet.** Erasure and the expiry jobs belong to later issues. Until they exist, nothing is deleted automatically, and the numbers above are the intended limits, not something a test proves.
