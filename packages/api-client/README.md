# @pharmaplex/api-client

Typed HTTP client built on the Zod schemas in `@pharmaplex/contracts`, plus
TanStack Query hooks. Used by the admin app and the portal.

May depend on `contracts` only.

## Using it (P0 step 7)

```ts
const client = new ApiClient({ getToken, onUnauthorized });
const { data } = await diagnosticsApi(client).outbox();
```

- Unwraps `{ data, meta }`, validates `data` with the contract schema, and
  reports `requestId`, `nextCursor` and whether the result was an idempotent replay.
- Throws `ApiError` with the error `code`, `requestId` and field `issues`, or
  `NetworkError` when the server cannot be reached.
- `queryKeys` holds the TanStack Query keys per resource.
- `newIdempotencyKey()` makes one key per user action.
