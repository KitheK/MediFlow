# Service images

## What it does

It packages the five Rust services and the web app as six container images that are meant to be started anywhere. Nothing
starts them yet: Docker Compose comes in E1-4 and Kubernetes in E1-8.

Every image runs as a normal user, never as an administrator, and holds a list of what is inside it.

## How it works

| Image | Made from | Holds |
| --- | --- | --- |
| `mediflow-gateway`, `mediflow-core`, `mediflow-worker`, `mediflow-pass`, `mediflow-mpi` | One recipe, built once for each service | The service and nothing else: no shell, no tools |
| `mediflow-web` | A second recipe | The built web app, served on port 8080 |

```mermaid
flowchart LR
  code[Code] --> build[Build stage, thrown away] --> small[Small image] --> user[Runs as a normal user]
  build --> list[List of contents] --> small
```

- **Small.** Each Rust image must be under 50 MB. It starts from a base with only the libraries a Rust program needs.
- **Normal user.** The image names a user that isn't an administrator, and the test refuses one that does not.
- **Read-only disk.** The web image and the gateway are started with a read-only disk and no extra powers, and must keep running.
- **List of contents.** A Rust image has `/contents.txt`, the crates it was built from. The web image has `contents.txt`
  beside the pages, listing every file.

## Where the code is

| File | Holds |
| --- | --- |
| [Dockerfile.rust](../../infra/images/Dockerfile.rust) | The recipe for the five services |
| [Dockerfile.web](../../infra/images/Dockerfile.web), [web.conf](../../infra/images/web.conf) | The recipe and server settings for the web app |
| [test.sh](../../infra/images/test.sh) | Builds every image and checks size, user, contents and read-only start |
| [make/images.mk](../../make/images.mk) | `make images` and `make images-test` |

Decisions: [lanes/platform](../../lanes/platform/AGENTS.md).

## Try it

- `make images` builds all six, tagged `mediflow-<name>:test`.
- `make images-test` builds them and runs the checks. It needs Docker running.

## Not built yet

- Nothing starts the images together, and nothing pushes them anywhere.
- Only the gateway and the web image are started on a read-only disk by the test. The other four Rust services are not
  started yet, because they need a database to stay up and E1-4 tests that.
- The backup image comes with E1-9.
