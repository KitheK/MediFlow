# Staff web: decisions

The shared look, every staff page, and the web app that runs today.

`make lane L=staff-web` runs these checks on your computer. [checks.json](checks.json) lists them.

## Decisions

- Each page has its own check, which runs only the tests in its folder. Shared packages also run the whole web app, because every page uses them.
- A page with no tests yet passes in CI. `complete` still refuses to finish an issue whose test command ran none.
- `old-web` stops when `frontend/` is gone, and `web-app` in the shared set takes over once `apps/web` exists.
- The web client is made from the contracts at build time and never committed, so contract changes cause no conflicts.

## Shared packages

- `ui` has no single entry point, so a page loads only the folders it names.
- A shared package is used as TypeScript source, with no build step. If `api-client` has to generate files, a `prepare` script in its own `package.json` runs on every fresh install.

## The web app that runs today

- `permissions.ts` only hides what a role can't open. The server enforces the same rules in `permissions.py`, and `fakeServer.ts` copies them for the tests.
- An empty `REACT_APP_API_URL` means the same address as the page, and `npm start` forwards `/api` to the server. Set it when they are hosted apart.
- Signing out clears the loaded data, because the next person may not be allowed to see it.
- An expired session signs the person out through `AuthContext`, which also shows sign-in errors.
- Pages with no server side yet show `SampleDataNotice`.
- The utility classes come last in `index.css`, so that they win over the styles above them.
- `setupTests.ts` adds what the test browser lacks: the charts measure their own size, and the pop-up messages ask about reduced motion.
- The edit button on the Patients page does nothing yet.
