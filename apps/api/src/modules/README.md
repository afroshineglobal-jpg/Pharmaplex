# Bounded-context modules

One folder per bounded context, added as each phase starts (CD-1 brings
`cd/`, IMP-1 brings `import/`, and so on). Every module has the same layout
(implementation architecture, section 4; ADR 0003):

```
modules/<context>/
├─ <context>.module.ts          API wiring: controllers, command and query handlers
├─ <context>.worker.module.ts   worker wiring: event and job handlers (step 6)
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
