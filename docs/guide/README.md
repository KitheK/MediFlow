# MediFlow: what has been built

This is the technical guide to MediFlow as it is on `main` today. It explains each part, how it works and
how to see it running. Every pull request that changes code also updates its chapter, so what you read here
has been merged. What is only planned is in
[the plan](../superpowers/plans/2026-12-26-national-platform.md).

**MediFlow is not ready for real patients.** Every patient in it is made up.

## The two systems

The first one works today. The second will replace it, one issue at a time.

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

| Chapter | What it explains |
| --- | --- |
| [The web app](web-app.md) | The pages hospital staff use today, and the places kept for the new ones |
| [The Python server](python-server.md) | Records, roles, sign-in, beds and stays in today's system |
| [The Rust base](rust-base.md) | The services and modules of the new system |
| [Service images](images.md) | The six container images and what the test checks in them |
| [Sign-in with Keycloak](sign-in.md) | How staff and patients sign in with a passkey, and how an account gets its first one |
| [Contracts](contracts.md) | How screens and servers agree on what they send each other |
| [Safety documents](safety.md) | What could harm a patient, what stops it, what is kept and what to do when something fails |
| [How a change reaches main](delivery.md) | Building, testing, reviewing and merging |

How far each part is stands in its chapter: "What it does" says what works, and "Not built yet" what is missing.

## How to read a chapter

Each has the same five sections: what it does, how it works, where the code is, how to try it, and what isn't
built yet. The reasons behind smaller decisions are in each lane's `AGENTS.md`, under [lanes](../../lanes/).

To see everything that was merged, newest first, open the
[merged pull requests](https://github.com/KitheK/MediFlow/pulls?q=is%3Apr+is%3Amerged).
