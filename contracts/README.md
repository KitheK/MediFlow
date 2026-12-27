# Contracts

A contract describes one area's addresses before anybody builds them.

| Path | What it holds |
| --- | --- |
| `openapi/<area>.yaml` | One contract for each area, in OpenAPI 3.1 |
| [common.yaml](common.yaml) | The shapes every contract shares |
| [tools](tools/) | The check |

## Commands

| Task | Command |
| --- | --- |
| Check every contract, and test the tools | `make contracts-check` |

Without `make`, run `npm ci`, `npm test` and `npm run check` inside `contracts/tools`.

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

### The rules

The check refuses a contract that breaks one of these:

- **Files:** each one uses OpenAPI 3.1 and ends in `.yaml`.
- **Addresses:** each path is written out under `paths`, not behind a `$ref`.
- **Examples:** an example under `examples` must fit its shape. Use made-up people only.
- **Names:** each `operationId`, and each method and address, appears once across all contracts.
