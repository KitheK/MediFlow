# Polish: decisions

The Python app that runs today, the queue, the issue map and the tools behind CI and the reviews.

`make lane L=polish` runs these checks on your computer. [checks.json](checks.json) lists them.

## Tools

- `complete` is the only thing that sets `passes`. It refuses if a check fails, or if a test command ran no tests.
- Two issues that could be open at the same time may never be able to change the same file. `validate` fails if they could.
- The queue gives a lane nothing while it has two pull requests open. It skips Kithe's issues and those marked `session-only`.
- The scope check reads an issue's file list from `main`, so a branch can't widen its own limits. It compares with the point where the branch started, so later merges aren't held against it.
- Git is asked not to report renames. Otherwise a file moved out of its folder would show only its new name.
- `sync_github` finds an issue by its number, its `[ID]` title or the hidden mark in its text, so a second run makes no copies. It ignores issues opened by strangers, never reopens a closed one, keeps labels that people add, and waits a second between changes because GitHub asks for that.
- The commit hook is kept with Unix line ends. Git runs it with bash, which can't read Windows ones.

## Make

- The `Makefile` only includes `make/*.mk`. To add an area, add a file with its own target and a line `test: <area>-test`. Never edit the `Makefile`.
- `_base.mk` starts with an underscore so that it is read first.
- An area leaves itself out when its folder is missing.
- Python packages go in `.venv`, one folder for each area, and are installed again only when their list changes.
