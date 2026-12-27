# Contracts

## What it does

A contract describes the addresses of one area before anybody builds them: what you send, what comes back and who
may call it. Screens and servers can then be built at the same time and still fit together.

## How it works

Each area gets one OpenAPI 3.1 file. `make contracts-check` reads them all and refuses one that is broken:

- an example that doesn't fit its own shape
- a name or an address used twice, in one contract or across several
- an address hidden behind a reference, where that check couldn't see it

[common.yaml](../../contracts/common.yaml) holds the shapes that every contract shares:

| Shape | Rule |
| --- | --- |
| `Id` | A UUID version 7 |
| `Time` | UTC, ending in `Z` |
| `Version` | Goes up with each save. Saving an outdated one returns 409, so nobody overwrites a colleague's work |
| `Page` | A list with a marker for the next page. Page numbers would skip or repeat people when a record is added |
| `Error` | A code for programs and a message for people, never with what was typed |

## Where the code is

| Path | Holds |
| --- | --- |
| [contracts/README.md](../../contracts/README.md) | How to write a contract, with a full example |
| [contracts/tools](../../contracts/tools/) | The check and its tests |

Built in [#124](https://github.com/KitheK/MediFlow/pull/124). Decisions:
[lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

Run `make contracts-check`. To see it refuse something, copy the example from the README into
`contracts/openapi/wards.yaml`, change `version: 1` to `version: one`, and run it again. Delete the file afterwards.

## Not built yet

- The rule that every operation says who may call it, and the fake server for building screens. They are the last
  two parts of E1-2.
- The contracts themselves. Each area writes its own first.
