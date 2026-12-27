# How a change reaches main

## What it does

It takes a pull request to `main` with tests, a review by a different AI, and no clicks. You read this guide
to follow what was built, and step in only when something carries the label `needs-you`.

## How it works

```mermaid
flowchart TD
  issue[Issue in the map] --> build[Claude builds it, tests first] --> pr[Pull request]
  pr --> ci{Tests pass?}
  ci -- no --> fix[Fix it] --> pr
  ci -- yes --> review{Cursor finds nothing blocking?}
  review -- no --> fix
  review -- yes --> merge[Merged by itself]
  merge --> main[main is tested again]
  main --> draft[The next part leaves draft] --> pr
```

| Step | What happens | Decided by |
| --- | --- | --- |
| Choose | [issue_map.json](../../issue_map.json) lists 102 issues, what each needs first and which files it may change | Code |
| Test | Only the lanes a change touches run, all at once. A change over 400 lines of code is refused | Code |
| Review | Cursor sorts what it finds into blocking and non-blocking | AI. It reads the change and can't alter anything |
| Merge | Both must pass. A failed check of which files changed stops it too. One goes in at a time, and `main` must pass before the next | Code |
| Next part | A draft that names `After #12` gets the newest `main` and is marked ready once 12 is merged | Code |
| Guide | A change to code without a change to a chapter here is refused | Code |

**What keeps it safe**

- The rules that judge a pull request come from `main`, so a pull request can't change how it is judged.
- The job that merges runs no AI and none of the new code, and it has no keys.
- An approval counts for one exact commit. A newer commit needs a new one.
- Pull requests from strangers are never merged by themselves.

**A red "Size" on a waiting draft** has two possible causes. Either the part itself is too large, or the draft has
brought in newer `main` and the branch it points at hasn't. The draft is measured against that branch, so the work from
`main` is then counted as its own. #132 showed 947 lines that way, and was 380. Once released, a draft is measured
against `main`, and only a part that is itself too large stays red.

**When it asks for you:** a conflict, a merge that GitHub refuses, or three failed attempts by the builder. If the
tests on `main` fail, everything waits until you merge a fix.

## Where the code is

| File | Holds |
| --- | --- |
| [tools/merge.py](../../tools/merge.py) | Merging, starting reviews and releasing drafts |
| [tools/review.py](../../tools/review.py), [review-prompt.md](../../.github/review-prompt.md) | The review, and what Cursor is told |
| [tools/lanes.py](../../tools/lanes.py), [lanes](../../lanes/) | Which tests a change needs |
| [tools/loop.py](../../tools/loop.py), [tools/publish.py](../../tools/publish.py) | Building issues without a person |
| [.github/workflows](../../.github/workflows/) | Where all of it runs |

Decisions: [lanes/platform](../../lanes/platform/AGENTS.md) and [lanes/polish](../../lanes/polish/AGENTS.md).

## Try it

- To hold a pull request back, give it the label `hold`. To stop all merging, set the variable `AUTO_MERGE` to
  `false`. [The setup guide](../github-setup.md) shows where.
- To watch it decide, open a run of **Build** under Actions and read the job `merge`.
- `python3 tools/issue_map.py ready` lists what can be built now.

## Not built yet

- Building issues without a person is written but off. It would get Rust and the test database before Claude starts,
  so a failed download costs no model time. It needs the builder app, its keys and three limits, which
  only Kithe can set.
- GitHub doesn't enforce any of this yet, because `main` has no protection rule. The setup guide shows how to add it.
