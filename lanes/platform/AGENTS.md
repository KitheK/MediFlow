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
- A push to `main` runs everything except the heavy drills. It catches two changes that pass alone and fail together.
- The merge rule needs only the job called `ci`. It always reports, and it fails if a lane failed, was cancelled or never started.

## The Cursor review

- The review is separate from CI. It starts with `pull_request_target`, so its workflow, rules and tools come from `main` and a pull request can't change how it is judged.
- The job that has the key can't write to GitHub, and the job that writes never has the key. Nothing from the pull request is run.
- Links and rule files are removed from the copy Cursor reads. A link could lead outside the copy, and Cursor would obey a rule file. Changes to them still show in the diff.
- A review that didn't finish is an error, never a pass. So is one whose first line isn't exactly the verdict.
- A review of an older commit never approves a newer one.
- `@` is broken up in the posted review, because it may repeat text that would notify strangers. The review is cut at 60,000 characters, since GitHub refuses more than 65,536.
- Pull requests from strangers' copies wait until Kithe starts the review, because each one costs money.
- GitHub blocks `pull_request_target` in public repositories by default. A policy allows it for `review.yml`, `label.yml` and `scope.yml` alone, because none of them runs a pull request's code. A new workflow with that trigger needs the same care before it is added.

## The scope check

- It runs with `pull_request_target`, so the tools and the issue map come from `main`. The pull request is only read as Git data and nothing in it runs.
- It also checks that every commit ends with the co-author line.

- GitHub blocks `pull_request_target` in public repositories by default. A policy allows it for `review.yml`, `label.yml` and `scope.yml` alone, because none of them runs a pull request's code. A new workflow with that trigger needs the same care before it is added.

## Labels on pull requests

- `tools/labels.py` gives a pull request the label of every lane whose files it changes. It works again after each push and takes away lane labels that no longer fit. Labels that people add stay.
- The file list comes from `router.json`, and the closest match wins, so `make/rust.mk` is Platform although Polish owns `make/`. `issue_map.json` counts only when nothing else changed, because every finished issue edits it.
- GitHub never lets the author of a pull request be changed. `author:Kithe` and the assignee show whose work it is, even when the builder app opened it. A pull request from a stranger's copy gets neither.
- This is a workflow of its own because it needs to write. It runs from `main` and never runs the pull request's code, so the CI jobs can stay read-only.

## The scope check

- It runs with `pull_request_target`, so the tools and the issue map come from `main`. The pull request is only read as Git data and nothing in it runs.
- It also checks that every commit ends with the co-author line.

## The building loop

- `tools/loop.py` decides everything about when and what to build. No AI takes part in that, and a wake with nothing to do never calls a model.
- **Order.** Each lane first fixes its denied pull request, then repairs a conflict, then takes the best ready issue. Lanes compete for the `MAX_LANES` places in the same order.
- **A denial** is a `cursor-review` status of failure, or a failed `ci`. A review that broke or a run that someone cancelled isn't one, because more commits wouldn't mend it.
- **Counting denials.** Each attempt is exactly one commit, so a denied pull request with three commits has had three denials. Nothing else has to be stored. Merges don't count.
- **After three denials,** or two failed runs in a row, the issue or pull request gets `needs-you`. The lane then moves on. A parked pull request still counts as one of the lane's two, so two of them stop the lane until Kithe acts.
- **Waking.** The end of any review or CI run wakes the loop, which covers a denial and a merge. The timer every 30 minutes is a safety net, because GitHub may delay it.
- **Work by people is left alone.** The loop never pushes to a pull request that a person opened. A branch named `issue/<ID>` with no pull request means someone is on it, so that issue is skipped, also when it is started by hand.
- **`build-now`** starts one issue even when the loop is off. So does running the workflow by hand with an issue's ID. The issue must still be ready, and the daily limit still counts.
- **Three jobs, three sets of rights.** The job that runs Claude can only read GitHub. The job that pushes has the builder app's key and runs no AI and none of the new code. They pass a Git bundle between them.
- **What gets published** is a new commit made from the files alone, so the agent's own commits and messages never leave the run. It must pass the scope check first. If GitHub then refuses the pull request, the new branch is deleted, or the loop would take it for someone's work and skip the issue. A push or a delete goes through only if the branch is still exactly as the run left it, so nobody's work is overwritten.
- **A repaired conflict** may miss commits that reached `main` during the run. It is published anyway, because it is still correct, and the next wake repairs any new conflict.
- **Out of reach.** Even if an issue lists them, the loop can't publish changes to `.github/`, the tools, any `checks.json`, `router.json` or the root `AGENTS.md`.
- **What the builder reads.** The issue comes from the map on `main`, never from GitHub's text. Its rules are copied from `main` before the pull request is opened up, since a pull request may change its lane's `AGENTS.md`, and project settings are ignored. It sees Cursor's review and the failed test log as data. It has no web access tools.
- **Claude's token.** Commands need the network to install packages, so the token is kept from them instead. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` removes it from their environment and hides Claude's own process, so `/proc` doesn't show it either. Claude's reading tools may not open `/proc`. Work that contains the token is thrown away.
- **One run per lane.** A run stops if an older one is still working in its lane, because that one's pull request isn't open yet and wouldn't be counted. It also stops if `MAX_LANES` older runs are working. `build-now` doesn't share the queue of the other wakes, because GitHub keeps only the newest waiting run and could drop it.
- Claude runs as a program, not through its GitHub action. The action stops when a bot starts it, and the loop is always started by one.

## Pinned versions

- Actions are pinned by commit: checkout 7.0.1, setup-python 7.1.0, setup-node 7.2.0, upload-artifact 7.0.2, download-artifact 8.0.2 and create-github-app-token 3.5.0.
- The Cursor program is pinned to 2026.12.23-045d656 by its published checksum. Claude Code is pinned to 2.1.352.

## What the loop may publish

- **What gets published** is a new commit made from the files alone, so the agent's own commits and messages never leave the run. It must pass the scope check first. If GitHub then refuses the pull request, the new branch is deleted, or the loop would take it for someone's work and skip the issue. A push or a delete goes through only if the branch is still exactly as the run left it, so nobody's work is overwritten.
- **A repaired conflict** may miss commits that reached `main` during the run. It is published anyway, because it is still correct, and the next wake repairs any new conflict.
- **Out of reach.** Even if an issue lists them, the loop can't publish changes to `.github/`, the tools, any `checks.json`, `router.json` or the root `AGENTS.md`.

## Building

- Kithe had E0-5, E1-1, E1-2 and E8-1 built on 2026-12-26, before E0-3 passed. E0-3 is the loop's trial run and gives them no code.
- Nothing shared changes after E1-1. It creates every crate with its dependencies, so later issues leave the workspace files alone.
- Events go through PostgreSQL. Kafka stays out until the worker falls more than 5 seconds behind in the load test.
- Until the cache is built, its stub reads the database every time.
