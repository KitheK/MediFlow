# 1. Redis holds no patient data

Status: accepted, 26 December 2026.

## Decision

Redis holds two things only: shared request limits, and short-lived answers that are not about one patient. These are department lists (10 minutes, cleared when one changes) and dashboard figures (30 seconds). The `Key` type in `crates/cache` has no patient variant, so nothing can be stored under a patient. That limits the key and not the value, so patient data under one of the allowed keys would still compile. The tests in E1-12 and the review guard against that.

Used Care Pass codes stay in PostgreSQL too.

## Why

- **An old answer can hurt.** An allergy list that is a few seconds out of date could lead to the wrong medicine. PostgreSQL is always right, so every clinical view reads it.
- **Every view must be recorded.** A view served from Redis would skip `audit::record`.
- **Redis can lose data.** If it restarted and forgot used Care Pass codes, a code could be scanned twice.
- **Privacy.** Nothing about a patient may sit in a store with weaker rules for access and expiry.
- **It still pays.** A department report took 539 ms from PostgreSQL and 0.06 ms from Redis, so the safe jobs keep most of the gain.

## What it costs

Patient pages are never as fast as a cache hit. The load test in E11-3 has to meet its targets without one.

## How it is kept true

- The hazard is H1 in the [hazard log](../safety/hazard-log.md).
- With Redis stopped or frozen, every answer must still be right and at most 150 ms slower (E1-12, E11-5).
- A pull request that adds a patient key, or puts patient data under an allowed key, is refused in review.
