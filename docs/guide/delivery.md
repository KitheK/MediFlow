# How a change reaches main

## What it does

It takes a pull request to `main` with tests, a review by a different AI, and usually no clicks. You read this guide
to follow what was built, and step in only when something carries the label `needs-you` or `design-review`.

## How it works

```mermaid
flowchart TD
  issue[Issue in the map] --> build[Claude builds it, tests first] --> pr[Pull request]
  pr --> ci{Tests pass?}
  ci -- no --> fix[Fix it] --> pr
  ci -- yes --> review{Cursor finds nothing blocking?}
  review -- no --> fix
  review -- yes --> look{Major design change, or one you asked for?}
  look -- no --> merge[Merged by itself]
  look -- yes --> you[You look at the pictures] -- design-ok --> merge
  merge --> main[main is tested again]
  main --> draft[The next part leaves draft] --> pr
```

| Step | What happens | Decided by |
| --- | --- | --- |
| Choose | [issue_map.json](../../issue_map.json) lists 102 issues, what each needs first and which files it may change | Code |
| Test | Only the lanes a change touches run, all at once. A changed page also has the whole web app type-checked, linted and built. A change over 400 lines of code is refused | Code |
| Picture | Each web page that changed is opened, or every page if a part they share changed, with made-up people, on a phone and on a computer. The pictures appear in one comment on the pull request, and stay there after it is merged. A page that doesn't open is refused. If posting the comment fails, the pull request can still merge without it | Code |
| Review | Cursor sorts what it finds into blocking and non-blocking | AI. It reads the change and can't alter anything |
| Merge | Both must pass. A failed check of which files changed stops it too. One goes in at a time, and `main` must pass before the next | Code |
| Design | Most web changes merge without you. Two kinds wait with the label `design-review`: a visual change you asked for, and a major change to the look all pages share. Major means any change to the colours and sizes in `tokens.css`, or 20 or more changed lines in the shared styles, the Tailwind settings and the two page frames | Code |
| Next part | A draft that names `After #12` gets the newest `main` and is marked ready once 12 is merged | Code |
| Guide | A change to code without a change to a chapter here is refused | Code |

**Branches are never deleted.** Once a pull request is closed, its branch counts as finished, and the next part of a
large issue goes on a new one, such as `issue/E1-1-part2`. A fresh start after a pull request that was closed without
merging is numbered the same way. A branch without a pull request, or with newer work than
its closed one, means someone is working on that issue, so the loop leaves it alone.

**An issue closes** when the pull request that finishes it is merged. If a fix is what finishes it, the pull request
changes from "Part of" to "Closes" by itself. The merge job then closes the issue named at the start of the pull
request's text.

**What keeps it safe**

- The rules that judge a pull request come from `main`, so a pull request can't change how it is judged.
- The job that merges runs no AI and none of the new code, and it has no keys.
- An approval counts for one exact commit. A newer commit needs a new one.
- Pull requests from strangers are never merged by themselves.

**Set on GitHub, not in the code.** These settings were read back from GitHub on 28 December 2026. No test watches them,
so check them there if it matters.

| Setting | What it is | Where to see it |
| --- | --- | --- |
| Rule for `main` | A pull request that passed `ci` and `cursor-review`, both set by GitHub Actions. Nobody may bypass it | [Rules](https://github.com/KitheK/MediFlow/rules), open to everyone |
| Keys | The environments `cursor-review` and `builder` can be used from `main` only | Settings > Environments, for Kithe |
| Builder app | It is on MediFlow only and may write contents, issues and pull requests, but not workflows or settings. Kithe confirmed this. That access may let it merge a pull request, but the rule for `main` allows only one that passed both checks. `hold` and `AUTO_MERGE` stop the merge job, not the app | Settings > Applications, for Kithe |
| Loop | `LOOP_ENABLED` is `true`, with 3 issues at once and 100 runs a day | Settings > Secrets and variables > Actions, for Kithe |

**"Size" on a waiting draft** counts every line that is on the draft but not on the branch it points at. That can
include work that isn't its own, such as an earlier part or newer `main`. #132 showed 947 lines that way, and was 380.
Once released, a draft is measured against `main`. If "Size" is still red then, the part itself is too large.

**When the builder repairs a pull request,** it adds one commit and never rewrites the earlier ones. That commit may
also bring in newer work from `main`, but it is refused if anything the pull request already held has gone missing.

**When it asks for you:** a conflict, a merge that GitHub refuses, or three failed attempts by the builder. If the
tests on `main` fail, everything waits until you merge a fix.

## Where the code is

| File | Holds |
| --- | --- |
| [tools/merge.py](../../tools/merge.py) | Merging, starting reviews and releasing drafts |
| [tools/review.py](../../tools/review.py), [review-prompt.md](../../.github/review-prompt.md) | The review, and what Cursor is told |
| [tools/lanes.py](../../tools/lanes.py), [lanes](../../lanes/) | Which tests a change needs |
| [tools/screenshots.py](../../tools/screenshots.py), [tools/take_screenshots.mjs](../../tools/take_screenshots.mjs) | Which pages to picture, and how |
| [tools/loop.py](../../tools/loop.py), [tools/publish.py](../../tools/publish.py) | Building issues without a person |
| [.github/workflows](../../.github/workflows/) | Where all of it runs |

Decisions: [lanes/platform](../../lanes/platform/AGENTS.md) and [lanes/polish](../../lanes/polish/AGENTS.md).

## Try it

- To hold a pull request back, give it the label `hold`. To stop all merging, set the variable `AUTO_MERGE` to
  `false`. [The setup guide](../github-setup.md) shows where.
- To let a waiting design merge, add the label `design-ok` to the pull request. It merges within about half an hour. The label also covers later commits, so remove it if you want to look again. If you want something different, write it on the pull request.
- To judge a design, open a web pull request and look for the comment "What this looks like". Click a picture to enlarge it.
- To watch it decide, open a run of **Build** under Actions and read the job `merge`.
- `python3 tools/issue_map.py ready` lists what can be built now.

## Not built yet

- Pictures show the whole page, as it first opens. They don't show what appears after a click, an error, or a long list, unless that
  view has its own address. Except for a waiting design, a pull request merges whether or not you have looked at them.
- The loop has been on since 28 December 2026 and starts issues by itself. The first pull request it built and repaired
  without a person was #164, a part of the patients contract. No new Rust code built this way has been merged yet.
- No web issue has been built this way yet either. The web packages are installed before Claude begins, and if the
  builder's shell can't use them, a run on a web issue stops at the shell check and shows why. An issue that adds a web
  package has to be built in a session.
- Each run checks its shell first and stops if it doesn't start. Rust and the test database are ready before Claude
  begins, so a failed download costs no model time.
