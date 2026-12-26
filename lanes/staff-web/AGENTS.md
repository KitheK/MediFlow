# Staff web: decisions

The shared look, every staff page, and the web app that runs today.

`make lane L=staff-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Each page has its own check, which runs only the tests in its folder. Shared packages also run the whole web app, because every page uses them.
- A page with no tests yet passes in CI. `complete` still refuses to finish an issue whose test command ran none.
- `old-web` stops when `frontend/` is gone, and `web-app` in the shared set takes over once `apps/web` exists.
- The web client is made from the contracts at build time and never committed, so contract changes cause no conflicts.
