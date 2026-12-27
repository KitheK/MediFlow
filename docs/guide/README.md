# MediFlow: what has been built

This is the technical guide to MediFlow as it is on `main` today. It explains each part, how it works and
how to see it running. Every pull request that changes code also updates its chapter, so what you read here
has been merged. What is only planned is in
[the plan](../superpowers/plans/2026-12-26-national-platform.md).

**MediFlow is not ready for real patients.** Every patient in it is made up.

## Where things stand

There are two systems. The first one works today. The second will replace it, one issue at a time.

```mermaid
flowchart LR
  subgraph today[Works today]
    web[Web app, React] --> api[Server, Python] --> db[(SQLite or PostgreSQL)]
  end
  subgraph next[Being built]
    contracts[Contracts, OpenAPI] -. describe .-> rust[Services, Rust] --> pg[(PostgreSQL 18)]
  end
  web -. will move to .-> rust
```

| Chapter | State |
| --- | --- |
| [The web app](web-app.md) | Works. The screens for the new system come later |
| [The Python server](python-server.md) | Works. It is replaced once the Rust services can do the same |
| [The Rust base](rust-base.md) | The shared base is there, and the first three modules are there but empty. No service runs yet |
| [Contracts](contracts.md) | The check, the shared shapes and the fake server work. No real contract is written yet |
| [How a change reaches main](delivery.md) | Works. The part that builds issues by itself is off until its keys are set |

## How to read a chapter

Each has the same five sections: what it does, how it works, where the code is, how to try it, and what isn't
built yet. The reasons behind smaller decisions are in each lane's `AGENTS.md`, under [lanes](../../lanes/).

To see everything that was merged, newest first, open the
[merged pull requests](https://github.com/KitheK/MediFlow/pulls?q=is%3Apr+is%3Amerged).
