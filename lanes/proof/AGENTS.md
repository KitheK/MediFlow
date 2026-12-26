# Proof: decisions

Python and Rust parity, the made-up nation, speed, journeys, drills and the case study.

`make lane L=proof` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Load tests and failure drills are heavy. They run only when their own files change, because a shared GitHub machine gives unreliable timings.
- Parity and journeys touch several lanes, so they run in the shared set.
- Python and Rust are compared with the same data, machine and queries.
