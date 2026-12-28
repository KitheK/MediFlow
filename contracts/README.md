# Contracts

A contract describes one area's addresses before anybody builds them. Screens are built against a fake
server made from it, and the access rules are made from its lists of callers.

| Path | What it holds |
| --- | --- |
| `openapi/<area>.yaml` | One contract for each area, in OpenAPI 3.1 |
| [common.yaml](common.yaml) | The shapes every contract shares |
| [tools](tools/) | The check and the fake server |

## Commands

| Task | Command |
| --- | --- |
| Check every contract, and test the tools | `make contracts-check` |
| Start the fake server on port 4010 | `make contracts-fake` |

Without `make`, run `npm ci`, `npm test`, `npm run check` and `npm run fake` inside `contracts/tools`.
Set `PORT` to use another port.

## Write a contract

Create `openapi/<area>.yaml`. This one is complete and passes the check:

```yaml
openapi: 3.1.0
info:
  title: Wards
  version: 1.0.0
paths:
  /wards/{ward_id}:
    get:
      operationId: get_ward
      summary: Open one ward
      x-callers:
        roles: [nurse, doctor, manager]
      parameters:
        - name: ward_id
          in: path
          required: true
          schema:
            $ref: ../common.yaml#/components/schemas/Id
      responses:
        '200':
          description: The ward
          content:
            application/json:
              schema:
                type: object
                required: [id, version, title]
                properties:
                  id:
                    $ref: ../common.yaml#/components/schemas/Id
                  version:
                    $ref: ../common.yaml#/components/schemas/Version
                  title:
                    type: string
              examples:
                ward:
                  value:
                    id: 019b5a00-0000-7000-8000-000000000001
                    version: 1
                    title: Ward 3
        '401':
          $ref: ../common.yaml#/components/responses/NotSignedIn
        '403':
          $ref: ../common.yaml#/components/responses/NotAllowed
        '404':
          $ref: ../common.yaml#/components/responses/NotFound
```

[The sample contract](tools/test/sample.yaml) also shows a list, a save, a deletion, a public operation
and an internal one. It is only for the tests.

### Who may call it

Every operation has `x-callers` with exactly one of these:

| Write | When |
| --- | --- |
| `roles: [nurse, doctor]` | Signed-in people with one of these roles |
| `services: [mpi]` | Only these MediFlow services, never a person |
| `public: <the reason>` | Nobody is signed in yet, such as when a patient first uses a sign-in card |

Roles are patient, nurse, doctor, manager, analyst, viewer and admin. Services are pass, mpi, worker and
core. If people and a service both need something, write two operations.

### The rules

The check refuses a contract that breaks one of these:

- **Files:** each one uses OpenAPI 3.1 and ends in `.yaml`.
- **Addresses:** each path is written out under `paths`, not behind a `$ref`.
- **IDs:** a field or address part called `id`, or ending in `_id` or `_ids`, uses the shared `Id`.
  For one that may be empty, use `oneOf` with `Id` and `type: 'null'`.
- **Times:** a field or address part ending in `_at`, or with `format: date-time`, uses the shared
  `Time`, which is always UTC.
- **Dates:** one ending in `_date` uses `format: date`, or the shared `Time` if it is a moment.
  `birth_date`, `date_of_birth` and `dob` always use `format: date`.
- **Saves:** `PUT` and `PATCH` require the shared `Version` in the body. They answer 409 with the code
  `outdated_version` when somebody saved first. So does any other operation that takes a `version`. The
  record's `GET`, and the answer to the save, return the `version` for the next save.
- **Lists:** a list takes the shared `Limit` and `After`, and answers with the shared `Page`. Give `items`
  its own shape with `allOf`. Keep the name `items` for lists.
- **Errors:** every 4xx and 5xx answer uses the shared `Error`. Every operation that isn't public has 401
  and 403. FHIR addresses may answer in `application/fhir+json` instead.
- **Privacy:** no name, birth date, phone number, email or free search in the address. Send them in the
  body of a `POST`.
- **Purpose:** no operation name or address about doses, alerts, advice or recommendations. MediFlow
  offers none of them. A medicine's dose may still be a field in a record.
- **Examples:** every answer with a body has at least one example under `examples`, and it must fit its
  shape, with no field the shape doesn't list. The fake server has nothing else to send. Use made-up
  people only.
- **Names:** each `operationId`, and each method and address, appears once across all contracts. A
  contract can't redefine a name from `common.yaml`.

If a 409 can mean more than one thing, write your own answer with the shared `Error` and one example for
each code. Include `outdated_version` if the operation saves a record.

The check knows an ID, a moment or a date by its name or format, so use the endings above. Names in
FHIR style, such as `patientId`, count too.

The check can't see everything. A reviewer still has to look for a moment or a date under another name,
and for personal details in descriptions, error messages and the `next` value of a page.

## Use the fake server

It sends the first example of the first success. To get another answer, name it in the `Prefer` header:

```sh
curl http://127.0.0.1:4010/wards/019b5a00-0000-7000-8000-000000000001
curl -H 'Prefer: code=404' http://127.0.0.1:4010/wards/019b5a00-0000-7000-8000-000000000001
curl -H 'Prefer: code=404, example=not_found' http://127.0.0.1:4010/wards/019b5a00-0000-7000-8000-000000000001
```

It remembers nothing, and it checks neither the sign-in nor what you send. Use it to build screens, not
to test rules.

From JavaScript, `loadContracts` in `tools/contracts.mjs` reads the contracts. `createFake` in
`tools/fake.mjs` answers without a network, and `startFakeServer` starts a server on a free port.
