# Setting up GitHub

Two things need your keys: the Cursor review and the building loop.

# The Cursor review

Cursor reviews every pull request into `main`, whoever opens it. It either approves or asks for
changes, and it sets a status called `cursor-review`. If Cursor approves and the tests pass, no
other review is needed and GitHub merges it, unless its design waits for Kithe's label `design-ok`. See [Automatic merging](#automatic-merging).

Only Kithe can do the steps below. Never paste the key into a chat, an issue or a file.

## 1. Get a Cursor key

Cursor's dashboard now belongs to Grok Build, so some pages carry that name. The key still works
with the Cursor program that the review uses.

1. Open <https://grok.com/dashboard/api-keys> and sign in with your Cursor account. The older
   address is <https://cursor.com/dashboard/api>.
2. Pick the **User** tab, then **New API Key**. A Team key does not work here.
3. Name it `mediflow-review` and choose when it expires. 180 days is what Cursor suggests.
4. Under **Permissions**, choose **Sign in to the Grok Build CLI and SDK**. It needs nothing else.
5. Copy the key from the window that appears. It is shown only once, and the shortened version in
   the list does not work.

Each review uses some of your Cursor plan's allowance, or credit if the plan has run out. If the
account allows paying for extra use, set a limit on it in the dashboard's billing pages.

## 2. Give the key to GitHub

1. In the repository, open **Settings > Environments > New environment** and name it
   `cursor-review`.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add `main`.
   This is what stops a workflow on another branch from reading the key.
3. Leave **Required reviewers** off, or every review will wait for a click.
4. Under **Environment secrets**, add `CURSOR_API_KEY` and paste the key there.

Don't also add it under **Secrets and variables > Actions**, where every branch could use it.

To choose a model, add an environment variable called `CURSOR_MODEL`. Without it, Cursor uses the
account's default.

## 3. Let the review approve

Open **Settings > Actions > General > Workflow permissions**, tick **Allow GitHub Actions to create
and approve pull requests** and save. Leave the choice above it on read-only.

Without this, GitHub refuses the approval. The review then appears as a comment and `cursor-review`
fails.

## 4. Let the review start by itself

GitHub blocks the trigger `pull_request_target` in public repositories unless the owner allows it. It
is risky when a workflow runs a pull request's own code. These three workflows run only the code on
`main`, so allow it for them and for nothing else.

1. Open **Settings > Actions > Policies** and create a policy called `Checks that run from main`. Set
   its enforcement to **Active**.
2. Target these workflow files only: `.github/workflows/review.yml`, `.github/workflows/label.yml` and
   `.github/workflows/scope.yml`.
3. Restrict the events to `pull_request_target` and `workflow_dispatch`, and save.

Without this, all three end in "Startup failure". The review can still be started by hand.

## 5. Try it

The workflow runs from `main`, so it starts with the first pull request opened or updated after it
is merged. For one that is already open, go to **Actions > Cursor review > Run workflow** and enter
its number.

Try one clean pull request and one with a deliberate bug. The first should be approved and the
second should get a request for changes.

## 6. Make it required

Do this only after step 5 has worked, because it blocks every pull request that has no review.

1. Open **Settings > Rules > Rulesets > New branch ruleset**, set it to **Active** and target the
   default branch.
2. Tick **Require a pull request before merging** and leave the required approvals at 0. The status
   does the job, and GitHub may not count an approval from a workflow.
3. Tick **Require status checks to pass** and add `ci` and `cursor-review`. For
   both, choose **GitHub Actions** as the source, so no other program can set them.

Don't add the rule **Restrict updates**, which an earlier version of the plan asked for. It would stop
the automatic merge too.

A new commit has no status until Cursor has reviewed it, so an old approval never carries over.

## What the status means

| `cursor-review` | Meaning | What to do |
| --- | --- | --- |
| Pending | Cursor is reading, or the pull request comes from a stranger's copy | Wait, or read the change and then run the workflow by hand |
| Success | Approved | Nothing. It is merged once `ci` passes too |
| Failure | Changes requested | Fix and push. The review runs again |
| Error | The review did not finish, or GitHub refused it | Open the run log, then run the workflow by hand |

Draft pull requests are reviewed once they are marked ready.

## Replacing the key

Make a new key as in step 1, save it over `CURSOR_API_KEY`, then delete the old one in the
dashboard. Do this before it expires, and at once if it may have leaked.

# Automatic merging

The job `merge` in the workflow **Build** runs after every test run and review, and every 30 minutes. It
needs no key and no setting.

1. **Review.** A pull request into `main` whose tests pass gets its Cursor review started, if it has none.
2. **Merge.** If `ci` and `cursor-review` both pass, it is merged. A design with the label `design-review` also needs
   `design-ok`. One goes in at a time, and the next
   waits until the tests on `main` have passed.
3. **Drafts.** A draft with the line `After #12` in its description waits for pull request 12. So does
   one that points at another pull request's branch. When everything it waits for is merged, it gets the
   newest `main`, points at `main` and is marked ready. A draft that names nothing stays a draft.

| To do this | Do that |
| --- | --- |
| Keep one pull request from merging | Give it the label `hold`, or make it a draft |
| Stop all automatic merging | Under **Settings > Secrets and variables > Actions > Variables**, set `AUTO_MERGE` to `false` |
| Let a stopped one go on | Read the comment on it, sort it out, then remove the label `needs-you` |

It asks for you with `needs-you` when there is a conflict or GitHub refuses. GitHub may refuse a change to
a file in `.github/workflows`, because the job's token isn't allowed to change those. Merge that one
yourself. If the tests on `main` fail, nothing merges until you merge the fix yourself.

Pull requests from strangers' copies are never merged automatically.

# The building loop

Claude builds the ready issues and fixes pull requests that were denied. A GitHub App opens the pull
requests, so they aren't yours to approve. They are merged like any other.

## 1. Create the builder app

1. Open <https://github.com/settings/apps/new>. Name it `mediflow-builder`. If the name is taken, any
   other name works. Use the repository's address as the homepage.
2. Under **Webhook**, untick **Active**.
3. Under **Repository permissions**, set **Contents**, **Issues** and **Pull requests** to **Read and
   write**. Leave everything else alone, above all **Workflows** and **Administration**.
4. Choose **Only on this account** and create it. Copy the **Client ID** from the page that opens.
5. Under **Private keys**, choose **Generate a private key**. A file downloads.
6. Open **Install App**, choose your account, then **Only select repositories** and pick MediFlow.

## 2. Get a Claude token

Run `claude setup-token` in a terminal and follow the page it opens. The token uses your Claude
subscription, so the loop shares its limits with your own work. The terminal may wrap the token over two lines. Save
it as one line, without the break.

## 3. Give both to GitHub

1. Open **Settings > Environments > New environment** and name it `builder`.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add `main`.
3. Leave **Required reviewers** off.
4. Under **Environment secrets**, add `CLAUDE_CODE_OAUTH_TOKEN`, and `BUILDER_APP_PRIVATE_KEY` with the
   whole text of the downloaded file. Then delete the file.
5. Under **Environment variables**, add `BUILDER_APP_CLIENT_ID`. `CLAUDE_MODEL` is optional.

## 4. Set the limits

Open **Settings > Secrets and variables > Actions > Variables** and add these for the repository:

| Variable | Start with | Meaning |
| --- | --- | --- |
| `LOOP_ENABLED` | `false` | Only `true` lets the loop start work on its own |
| `MAX_LANES` | `3` | How many issues are worked on at once |
| `MAX_RUNS_PER_DAY` | `20` | Runs a day, counted in UTC. Every build and every fix is one |

Under **Settings > General**, leave **Automatically delete head branches** off to keep every branch. The loop
recognises finished ones and gives each new part of a large issue its own branch.

## 5. Try one issue

Put the label `build-now` on the issue. It works while the loop is off, and the label is removed once
the work has started. To have a denied pull request fixed while the loop is off, put the label on the
issue again.

When that issue has been merged, set `LOOP_ENABLED` to `true`.

## When the loop asks for you

`needs-you` means three denials, two failed runs in a row, or a question. Read the comment or the run
log. If the answer changes the issue, change it in `issue_map.json`, because the builder doesn't read
comments. Then remove the label and the loop picks it up again. After three denials, finish the pull
request yourself or close it, which starts the issue afresh on a new branch. To stop an issue, give it
`needs-you` as well. It then waits until you remove that label or start it by hand with `build-now`.

To stop everything, set `LOOP_ENABLED` to `false`. Runs that have started will finish. Cancel them
under **Actions** if they shouldn't.
