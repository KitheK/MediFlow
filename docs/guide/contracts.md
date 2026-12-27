# Contracts

## What it does

A contract describes the addresses of one area before anybody builds them: what you send, what comes back and who
may call it. Screens and servers can then be built at the same time and still fit together.

## How it works

Each area gets one OpenAPI 3.1 file. `make contracts-check` reads them all and refuses one that is broken:

- an example that doesn't fit its own shape
- a name or an address used twice, in one contract or across several
- an address hidden behind a reference, where that check couldn't see it

### Who may call it

Every operation names its callers in `x-callers`, and one without them is refused. There are three kinds, and an
operation has exactly one:

| Kind | Meaning |
| --- | --- |
| `roles` | Signed-in people: patient, nurse, doctor, manager, analyst, viewer or admin |
| `services` | Only the MediFlow services it names, never a person |
| `public` | Nobody has to be signed in. It needs a reason in words, so a forgotten list can't pass as public |

The check only makes sure that the list is there and makes sense. The real servers will enforce it.

### The shared shapes

[common.yaml](../../contracts/common.yaml) holds the shapes that every contract shares:

| Shape | Rule |
| --- | --- |
| `Id` | A UUID version 7 |
| `Time` | UTC, ending in `Z` |
| `Version` | Goes up with each save. Saving an outdated one returns 409, so nobody overwrites a colleague's work |
| `Page` | A list with a marker for the next page. Page numbers would skip or repeat people when a record is added |
| `Error` | A code for programs and a message for people, never with what was typed |

The check also refuses a contract that goes its own way:

- an ID, a time, a list or an error that doesn't use the shared shape
- a save that doesn't send the `version`, or doesn't say what happens when it is outdated
- a name, birth date, phone number, email or free search in an address, because addresses end up in logs
- an answer without an example, or an example with a field its shape doesn't list

It recognises IDs, times and personal details by the name of the field, such as `patient_id` or `changed_at`. It
can't spot a time called `started`, so the reviewer looks for those.

## Where the code is

| Path | Holds |
| --- | --- |
| [contracts/README.md](../../contracts/README.md) | How to write a contract, with a full example |
| [contracts/tools](../../contracts/tools/) | The check and its tests |

Built in [#124](https://github.com/KitheK/MediFlow/pull/124) and
[#125](https://github.com/KitheK/MediFlow/pull/125).
Decisions: [lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

1. Copy the example from the README into a new file, `contracts/openapi/wards.yaml`.
2. Run `make contracts-check`. It passes.
3. Delete the two lines that start with `x-callers` and `roles`, and run the check again. It refuses
   the contract, because nothing says who may call the operation.
4. Delete the file.

## Not built yet

- The fake server, which will answer from a contract so that screens can be built first. It is the last part of E1-2.
- The contracts themselves. Each area writes its own first.
- The access rules that the servers will make from `x-callers`.
- A check for the events that services send each other.
