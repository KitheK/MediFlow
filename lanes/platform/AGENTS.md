# Platform: decisions

The Rust base, gateway, cache, containers, backups, releases, safety documents and the GitHub workflows.

`make lane L=platform` runs these checks on your computer. [checks.json](checks.json) lists them.

## How CI chooses what to run

- `tools/lanes.py` compares the changed files with the patterns in each lane's `checks.json`. The same change always gives the same jobs. No AI and no secret takes part.
- Every lane that a change touches gets its own job, and they all run at once. One failure doesn't stop the others, so a pull request shows everything that is wrong.
- `when` lists the files a check is responsible for. `also` lists other files that should start it. Only `when` counts as covering a file, so a wide test can't hide a missing focused one.
- `across` starts a check when a change touches those files in two or more lanes. `exists` holds a check back until its command has been built. `heavy` keeps slow drills out of the full run.
- A changed file that no check covers starts every check except the heavy ones. Slow is safer than untested.
- `python -m tools.lanes validate` fails if any path in `router.json` has no check.
- The web packages aren't cached. Installing them takes seconds, and the cache step fails in a job that has Node but no web packages.
- A push to `main` runs everything except the heavy drills. It catches two changes that pass alone and fail together.
- The merge rule needs only the job called `ci`. It always reports, and it fails if a lane failed, was cancelled or never started.

## The Cursor review

- The review is separate from CI. It starts with `pull_request_target`, so its workflow, rules and tools come from `main` and a pull request can't change how it is judged.
- The job that has the key can't write to GitHub, and the job that writes never has the key. Nothing from the pull request is run.
- Links and rule files are removed from the copy Cursor reads. A link could lead outside the copy, and Cursor would obey a rule file. Changes to them still show in the diff.
- A review that didn't finish is an error, never a pass. So is one whose first line isn't exactly the verdict.
- A review of an older commit never approves a newer one.
- **Blocking or not.** Cursor sorts its findings into the two groups, and only a blocking one stops a merge. `tools/review.py` checks that the verdict matches the groups. If it doesn't, the review counts as unfinished, so an approval can never hide a blocking problem. A possible risk to someone's data or access blocks even when Cursor isn't sure of it, because a needless second look costs less than a leak.
- `@` is broken up in the posted review, because it may repeat text that would notify strangers. The review is cut at 60,000 characters, since GitHub refuses more than 65,536.
- Pull requests from strangers' copies wait until Kithe starts the review, because each one costs money.
- GitHub blocks `pull_request_target` in public repositories by default. A policy allows it for `review.yml`, `label.yml` and `scope.yml` alone, because none of them runs a pull request's code. A new workflow with that trigger needs the same care before it is added.

## The scope check

- It runs with `pull_request_target`, so the tools and the issue map come from `main`. The pull request is only read as Git data and nothing in it runs.
- It also checks that every commit ends with the co-author line.

## Labels on pull requests

- `tools/labels.py` gives a pull request the label of every lane whose files it changes. It works again after each push and takes away lane labels that no longer fit. Labels that people add stay.
- The file list comes from `router.json`, and the closest match wins, so `make/rust.mk` is Platform although Polish owns `make/`. `issue_map.json` counts only when nothing else changed, because every finished issue edits it.
- GitHub never lets the author of a pull request be changed. `author:Kithe` and the assignee show whose work it is, even when the builder app opened it. A pull request from a stranger's copy gets neither.
- This is a workflow of its own because it needs to write. It runs from `main` and never runs the pull request's code, so the CI jobs can stay read-only.

## The building loop

- `tools/loop.py` decides everything about when and what to build. No AI takes part in that, and a wake with nothing to do never calls a model.
- **Order.** Each lane first fixes its denied pull request, then repairs a conflict, then takes the best ready issue. Lanes compete for the `MAX_LANES` places in the same order.
- **A denial** is a `cursor-review` status of failure, or a failed `ci`. A review that broke or a run that someone cancelled isn't one, because more commits wouldn't mend it. Only the newest `ci` result counts: GitHub sometimes starts two runs for one push and cancels one, and the cancelled one reports a failure.
- **Counting denials.** Each attempt is exactly one commit, so a denied pull request with three commits has had three denials. Nothing else has to be stored. A merge counts only if it is a fix that also brought in `main`, which its subject shows.
- **After three denials,** or two failed runs in a row, the issue or pull request gets `needs-you`. The lane then moves on. A parked pull request still counts as one of the lane's two, so two of them stop the lane until Kithe acts.
- **Work by people is left alone.** The loop never pushes to a pull request that a person opened. A branch with the issue's ID and no pull request means someone is on it, so that issue is skipped, also when it is started by hand.
- **The merge job closes the finished issue itself,** because GitHub left issues open after the job's merges (#142, #144 and #149). Only "Closes" at the very start of the text counts, so a number further down can't close another issue.
- **Branches are never deleted,** because Kithe wants to keep them. A branch counts as finished when its newest commit is the last one of a closed pull request in this repository, merged or not. If it got new work since, someone is on it.
- **`build-now`** starts one issue even when the loop is off. So does running the workflow by hand with an issue's ID. The issue must still be ready, the tests on `main` must have passed, and the daily limit still counts.
- **One run per lane.** A run stops if an older one is still working in its lane, because that one's pull request isn't open yet and wouldn't be counted. It also stops if `MAX_LANES` older runs are working. `build-now` doesn't share the queue of the other wakes, because GitHub keeps only the newest waiting run and could drop it.
- **Waking.** The end of any review or CI run wakes the loop, which covers a denial and a merge. The timer every 30 minutes is a safety net, because GitHub may delay it.
- **Three jobs, three sets of rights.** The job that runs Claude can only read GitHub. The job that pushes has the builder app's key and runs no AI and none of the new code. They pass a Git bundle between them.
- **What the builder reads.** The issue comes from the map on `main`, never from GitHub's text. Its rules are copied from `main` before the pull request is opened up, since a pull request may change its lane's `AGENTS.md`, and project settings are ignored. It sees Cursor's review and the failed test log as data. It has no web access tools.
- **Claude's token.** Commands need the network to install packages, so the token is kept from them instead. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` removes it from their environment and hides Claude's own process, so `/proc` doesn't show it either. Claude's reading tools may not open `/proc`. Work that contains the token is thrown away.
- **The builder's shell.** On Linux that setting runs commands through `bubblewrap` and `socat`, and Ubuntu has to allow it. Without them the shell doesn't start, but Claude carries on and changes files it can't test. That happened in the first run (#146). So the run installs both, then has Claude run one small script and stops if the script left no result or could see the token. What the script wrote decides, not what Claude says.
- **The builder's test database** is started before Claude, because the builder's shell can't reach Docker. The code from `main` starts it, before the pull request's branch is opened, so no new code runs outside the shell. `DB_READY` then tells `make db` that there is nothing left to start.
- **The builder's web packages** are installed before Claude too, by `main`'s code. In the builder's shell `node_modules/.bin` is read-only, so the first run on E8-1 couldn't install them. The shell also mounts the project separately, so `pnpm` can't link files from its usual store. Left alone, it picks another store and tries to rebuild `node_modules`, which fails. So the run names the store, and a repeated install then changes nothing. The shell check shows any error, and it stops an issue in `apps/` or `packages/` before the work starts. An issue that adds a package has to be built in a session.
- **Recording a finished issue** changes only `issue_map.json`, so the guide check doesn't count that file. The guide describes what is built, and nothing new is.
- Rust and the test database are fetched before Claude starts, so a failed download costs no model time. The Python and web packages are installed by `make` when they are needed.
- Claude runs as a program, not through its GitHub action. The action stops when a bot starts it, and the loop is always started by one.
- **Large issues.** The publisher refuses work over the size limit. The builder then builds the first part and leaves `passes` false, so its pull request says `Part of` and the issue stays open. Once that part is merged, the loop takes the issue again and builds the next one. It goes on a new branch, such as `issue/E1-1-part2`.

## Automatic merging

- Kithe asked on 2026-12-27 for every pull request that passes to merge by itself, and reads the guide in `docs/guide/` instead of each change. That replaces "Kithe merges" in the plan.
- **Designs that wait.** On 2026-12-30 Kithe said web changes merge by themselves unless they are "major changes to the overall design of the website" or something Kithe "explicitly asked for as a visual change". `reason_to_show` counts changed lines in the files every page shares, so no AI judges what is major. Of the merges up to that day, only those that first built the tokens, forms, dialogs, frames and old styles reach the limit. New menu entries, single pages and component code don't count. The hold comes after the review, so Kithe only sees finished work, and the next pull request goes ahead. A waiting one still counts as one of its lane's two.
- `tools/merge.py` decides, and no AI takes part. It needs both `ci` and `cursor-review`, because tests alone don't show that a change does what its issue asks.
- **It is a job in `build.yml`,** because it needs the same wake-ups as the loop. Its token can write, so it runs only the code on `main` and has no secrets.
- **The scope check counts when it has run.** Until its policy is set it never starts, and waiting for it would stop every merge. The reviewer checks the files as well.
- **One at a time.** The next merge waits for the tests on `main`, so two changes that fail together are caught before a third lands on them. If `main` fails, everything waits for Kithe.
- **Waiting for an answer.** After each merge GitHub needs a few seconds to work out whether the others still fit, and says nothing until someone asks. So the tool asks again for up to a minute.
- **Stacks.** GitHub may treat pull requests that built on each other as a stack and then needs `merge-async`, which also merges every open one below. Only a pull request that points at `main` is ever merged, and nothing open can be below that.
- **It starts tests itself.** GitHub starts nothing after a push or merge made with a workflow's own token, except a run that is asked for by hand. The run that GitHub then lists as waiting for approval is ignored, and so is a cancelled one.
- **Runs it started must wake it again.** GitHub doesn't report the end of a run that a workflow started. So CI and the review have a last job, `wake`, for that case only. It checks out no code. The merge job reads the result of the job `ci`, because the run itself is still ending at that moment. The timer can't be relied on: in its first two hours it never ran.
- **It starts missing reviews,** but only after the tests pass, because each review costs money. A review that broke is not repeated.
- **Drafts.** GitHub may point a draft at `main` when a branch is deleted, and then its base no longer shows what it waited for. That is why the description says `After #<number>`.
- **Leaving draft** first merges `main` into the draft's branch, so what is tested is what will land. This is the one case where a program pushes to a person's branch. Pull before working on it again.

## Pinned versions

- Actions are pinned by commit: checkout 7.0.1, setup-python 7.1.0, setup-node 7.2.0, upload-artifact 7.0.2, download-artifact 8.0.2 and create-github-app-token 3.5.0.
- The Cursor program is pinned to 2026.12.23-045d656 by its published checksum. Claude Code is pinned to 2.1.352.

## What the loop may publish

- **What gets published** is a new commit made from the files alone, so the agent's own commits and messages never leave the run. It must pass the scope check first. If GitHub then refuses the pull request, the branch stays and the issue gets `needs-you`, because the loop would take that branch for someone's work and skip the issue. A push goes through only if the branch is still exactly as the run left it, so nobody's work is overwritten.
- **A fix may bring in `main`,** by a merge or a rebase, because the reviewer sometimes asks for it. The publisher adds one commit on top of the pull request with `main` as its second parent, so nothing published is rewritten. Every earlier commit must still be there, either itself or as the same change after a rebase. A rebase leaves out merges, so once the pull request holds one, only another merge is accepted. Otherwise a fix that started again from `main` would quietly undo the pull request, so it is refused.
- **A repaired conflict** may miss commits that reached `main` during the run. It is published anyway, because it is still correct, and the next wake repairs any new conflict.
- **Out of reach.** Even if an issue lists them, the loop can't publish changes to `.github/`, the tools and their tests, any `checks.json`, `router.json`, `CLAUDE.md` or the root `AGENTS.md`.

## Building

- Kithe had E0-5, E1-1, E1-2 and E8-1 built on 2026-12-26, before E0-3 passed. E0-3 is the loop's trial run and gives them no code.
- Nothing shared changes after E1-1. It creates every crate with its dependencies, so later issues leave the workspace files alone.
- Events go through PostgreSQL. Kafka stays out until the worker falls more than 5 seconds behind in the load test.
- Kithe had E0-2 built early too, before E0-10 passed, because the loop has to exist before its settings can be tried.

## Contracts

- `contracts/tools` has one dependency, `@redocly/openapi-core`. It reads, joins and lints OpenAPI files. A new package needs a Platform issue, and E1-2 is the one for this package: it is a Platform issue and asks for a linter. Our own rules are in `rules.mjs`.
- The fake server is our own, about 80 lines. Prism is the usual choice, but its current version needs Node 24.18 and MediFlow uses Node 22.
- The tools keep their own `package.json` and lock file, so the check doesn't wait for the web app's packages.
- Our rules run on the joined contract, and only after Redocly's own rules pass. A broken reference would otherwise cause a pile of misleading messages.
- `x-callers` holds exactly one of `roles`, `services` or `public`. A handler takes either a person or a service, never both.
- `public` needs a reason in words, because a patient with a sign-in card has nobody signed in yet. It is the only way to have no list, so a forgotten list can't pass as public.
- An address can't sit behind a `$ref`. The Rust access rules and the access test can then read `x-callers` straight from the file.
- The names of roles and services come from `common.yaml`, so the check and the contracts can't disagree.
- Lists use a marker for the next page, not a page number. Page numbers get slow with a million patients, and they skip or repeat people when a record is added.
- The check refuses names, birth dates and free search in an address. Addresses end up in logs and browser history.
- The check knows moments and dates by the ends of their names, `_at` and `_date`. FHIR calls some moments a date, such as `recordedDate`, so `_date` also accepts the shared `Time`. No program can spot a moment called `started`, so the README asks the reviewer to.
- The check refuses operations named after doses, alerts, advice or recommendations. It is the guard for the hazard that MediFlow is used to decide care. It reads names only, so the reviewer still looks for one under another name.
- An example can't have a field its shape doesn't list, or a screen could be built on a field that never comes. Redocly checks this for simple shapes but misses `allOf` ones, such as pages, so our own rule covers those.
- When an answer has a shape for each role, every shape must follow the rules.
- A `GET` that sits beside a save must return the `version`. A screen can't save without it.
- The fake server listens only on this computer and doesn't check requests. It says so in the README, so nobody tests a rule against it.
- `contracts/events` isn't checked. Its shapes are decided in E7-1.

## The Rust workspace

- `services/core` holds the only list of modules, `MODULES`. Core takes addresses and migrations from it, and the worker takes `on_event`. A test fails if a crate with migrations is missing from it.
- There are 14 modules, one more than the plan counts, because the history (`audit`) has addresses of its own. `platform`, `cache`, `access`, `pass-code` and `matching` are libraries.
- Until a module is built, `/<module>` answers 501. A stub claims only that one address, so a module can add an address under another module's name without stopping core from starting. Two modules that claim the same address and method do stop it.
- Tests in `services/core` and `services/worker` never expect a module to be unbuilt, because the issue that builds it may not edit them. Each module's own `tests/stub.rs` expects 501, and the issue that builds the module replaces it.
- `services/core/tests/interfaces.rs` uses every shared signature in the plan, so a changed signature doesn't compile.

### The cache

- Only `Key::Departments` (10 minutes) and `Key::Dashboard` (30 seconds) exist, so nothing can be stored under a patient. A hospital's id is the only thing in a key. The value can be anything, so the caller keeps patient details out of it.
- Connecting and asking Redis together wait at most 100 ms, so requests queued behind a connection attempt are cut off by the same limit and re-check the skip once they get the lock. After a failure Redis is skipped for 2 seconds, so a frozen Redis slows one request, not every one, and stays under the 150 ms the plan allows. The first connection is retried the same way. A `forget` is always tried, even during a skip. If it fails, the key is remembered and deleted before the cache trusts that key again; until then the answer is loaded without being stored. The copy that failed also tries again every half second in the background, so other copies stop serving the old list soon after Redis comes back. Each `forget` also writes a new mark beside the list, and a loaded list is stored only if the mark is still the one seen before loading. So a list read just before a change is never stored after it. One gap remains, for up to 10 minutes: the copy that made the change stops while Redis is still away.
- Without Redis a request is loaded from the database and each gateway copy counts alone, so the limit is only looser, never wrong. A load that fails is passed on and never stored.
- The count is one Lua script: add one, and give the key a 60 second life on the first request. Two copies can't both read the same number, which is how exactly 100 of 400 get through.
- The limit tests for Redis start containers with `testcontainers`. The frozen and stopped tests that need no container use a socket that never answers and a closed port.

### What isn't built refuses

- `audit::record` returns an error, so a change that needs history isn't saved without it. `allow` and `allow_service` refuse everyone. Every pass code and permission is refused, and making one stops the program.
- `on_event` returns an error until its module is built. A module that needs no events must then return `Ok(())`, or the worker can't finish delivering.
- The worker starts and warns that events are saved but not delivered. Remembering what was delivered is E7-3's job.

### Who is asking

- `access::protect` runs `access::identify` once for each request. It leaves an `Actor` or a `Service` on the request, and a handler that takes one gets it, or answers 401. E2-3 fills in `identify`, and nothing else has to change.
- A module's test can put an `Actor` on a request with `.extension(actor)`, so it needs no token.

### The database

- Each crate's `sqlx.toml` gives it its own schema and its own list of finished migrations. `build.rs` makes Cargo notice a new migration file.
- `platform::publish` is real, because it is one insert in the caller's transaction. Each event keeps its position and its transaction number. Transactions can finish out of order, so the worker needs both to avoid skipping one.
- `make db` starts PostgreSQL 18 on port 55432 of this computer only, with no password, and gives up a little safety for speed. It holds test data and nothing else. `.cargo/config.toml` points tests at it unless `DATABASE_URL` is already set.
- Tests for Redis and the file storage start their own containers with `testcontainers`, because they have to stop and freeze them.

### Dependencies

- Every crate already names what its later issues need. Rust 1.100 warns about unused dependencies, so that warning is off.
- `Cargo.lock` doesn't separate kinds of dependency. A crate may move one it already has between normal, test and build use without changing the lock file.
- Encryption for connections comes from `aws-lc-rs` alone. With two such libraries built in, some programs stop when they start.
- `chrono` was marked unmaintained in RUSTSEC-2026-0543. It has no known flaw, and the shared interfaces use its `DateTime`, so `deny.toml` allows that one notice. Moving to another library would change every signature that holds a time.
- Time zones use `jiff`, not `chrono-tz`, which is also unmaintained. Old zone rules would give the wrong day at a hospital.
- `aws-sdk-s3` is large, but only it can create storage that refuses changes, which E7-3 must test.
- `matching` is optimised even in tests, because its issue has a time limit.
- Build output goes in `build/cargo`, which Git already ignores.

### The server base

- `serve` wraps every router the same way: request body limit (413), request timeout (408), a request log, and `/health/live`. Defaults are 1 MiB and 30 seconds, and `MAX_BODY_BYTES` and `REQUEST_TIMEOUT_SECONDS` change them: `serve` reads them with the same parser as `Settings` (`limits_from_env`), because it can't take `Settings` without changing every service. `ApiError` answers with the contract's `code` and `message` (409 is `outdated_version`). The request log is at INFO so a successful request is written too. Tests that read logs share one global subscriber, because a per-test one loses events when tests run in parallel. `serve` keeps its signature so no service has to change.
- The body limit is `RequestBodyLimitLayer`, with Axum's own limit turned off, so a streamed body with no length is cut off at the same size as one with a length.
- `/health/ready` is `platform::ready(db)` and is not added by `serve`, because `serve` has no database. A service merges it into its router.
- Graceful shutdown waits for requests in progress. The time limit bounds how long that can take, so a stuck request can't hold a restart for ever.
- `serve_until` takes the stop signal as an argument so a test can stop the server without sending a signal to the test program.
- The request log holds the method and the route's own pattern, such as `/patients/{patient_id}`. What was typed is never logged, because anybody can type a name into an address. An address with no route is logged as `no such address`. `ApiError` never carries text: a database or other failure is logged by its class only and answers 500 `internal`.
- Logs go through `platform::subscriber(writer)` so a test can read what would be written.
- The database pool has a limit of connections (`DB_CONNECTIONS`, 10) and waits 5 seconds for one before failing.
- Traces are exported only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set (`start_logs` reads it, over HTTP). The OpenTelemetry layer sees only the `request` span made in `serve_until`, picked by its target, so log events never become span events and no other crate's spans leave. Its location, thread, level and target attributes are off. The span's fields are the method and the route pattern, as in the log. `subscriber_with_traces` takes a provider so a test can read the spans from an in-memory exporter, which needs `opentelemetry_sdk`'s `testing` feature as a dev-dependency. The OTLP client is the async one from the workspace, so spans must be emitted inside Tokio, as requests are. Sending to a real collector isn't tested.

## Service images

- One recipe builds all five Rust services (`PACKAGE` picks the crate), so they cannot drift apart. The web app has its own.
- The Rust base is distroless `cc` with the `nonroot` user: no shell and no package manager, which keeps each image far under 50 MB and leaves nothing to log in with. The binaries are glibc, so `static` is too small.
- The web image uses the unprivileged nginx on port 8080 and an unknown address falls back to `index.html`, because the app routes in the browser.
- The list of contents is built from the lock file (`cargo tree --locked`) or the built files, and copied into the image, so no extra tool is needed to read it.
- Each recipe has its own `.dockerignore` next to it, so the build context stays the whole repository without the other side's files.
- The test starts the web image and the gateway on a read-only disk. The gateway needs no database. The other Rust services need one to stay up, so E1-4 tests them.
- Cargo writes to `build/cargo` (see `.cargo/config.toml`), so the recipe copies from there. Both stages use Debian bookworm, so the C code built in the first stage finds the glibc of the second.
- The test fails, not skips, when Docker isn't running: a green result must mean images were built.
