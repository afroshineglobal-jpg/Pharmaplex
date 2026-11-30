# Bounded-context modules

One folder per bounded context, added as each phase starts (CD-1 brings
`cd/`, IMP-1 brings `import/`, and so on). Every module has the same layout
(implementation architecture, section 4; ADR 0003):

```
modules/<context>/
├─ <context>.module.ts          API wiring: controllers, command and query handlers
├─ public/                      the ONLY folder other modules may import
├─ domain/                      pure rules: aggregates, value objects, policies, events, errors
├─ application/                 commands/, queries/, event-handlers/, jobs/
├─ infrastructure/              repositories/, read-models/, adapters/, mappers/
├─ http/                        controllers/ (thin, @ApiController) and gateways/
└─ test/
```

Rules:

- Controllers use `@ApiController('<context>/<resource>')` from
  `platform/http/api-version.ts`, so they live under `/api/v1` and get the
  envelope and error codes.
- Validate input with `ZodValidationPipe` and the schema from
  `@pharmaplex/contracts`; throw `AppError` with a code.
- A module touches only its own Postgres schema; other contexts are reached
  through their `public/` service.

The existing MVP features (`auth`, `sales`, `stock`, `customers`, ...) stay in
`src/` until they are next changed, then move here (ADR 0006).

## Writing a command (see `diagnostics/` for a working example)

1. Add the request and response schemas to `@pharmaplex/contracts` and the
   permission code to `packages/contracts/src/permissions.ts`.
2. `application/commands/<name>/<name>.command.ts`: a class extending
   `AppCommand<Result>` with `@Policy({ permission: '<context>.<resource>.<action>' })`.
3. `<name>.handler.ts`: `@CommandHandler(TheCommand)`. It runs inside the
   tenant transaction the pipeline opened: read with `TenantDb.tx()`, change the
   aggregate, save it, then `await outbox.add(aggregate.pullEvents())`.
4. The controller sends it with `commands.run(command)` (or `execute`), setting
   `command.idempotencyKey` from the `Idempotency-Key` header for anything that
   creates or moves money or stock.

The pipeline (`platform/cqrs/buses.ts`) does the rest, in order: logging,
permission check, idempotency (`integration.idempotency_keys`), the tenant
transaction with row-level security, the handler, then an audit log line after
commit. Queries extend `AppQuery`, carry `@Policy` too, and run in a read-only
transaction.

The worker side of a context (event subscribers, repeatable jobs) lives in
`apps/worker/src/contexts/<context>/` (ADR 0008).
