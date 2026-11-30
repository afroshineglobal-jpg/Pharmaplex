# @pharmaplex/platform

Backend infrastructure shared by the API and the worker (implementation
architecture, section 2). May depend on `contracts`, `domain` and `db`; never
on an app or on React.

| Path                             | Holds                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/context/request-context.ts` | `RequestContext` (AsyncLocalStorage): request id, tenant, user, role, location                  |
| `src/ids.ts`                     | `uuidv7()`, `UUID_RE`                                                                           |
| `src/logging/logger.ts`          | `createLogger()` (one JSON format for every process) and `NestPinoLogger`                       |
| `src/queues/queues.ts`           | Every queue with its retry policy, `jobDefaults()`, `redisConnection()`, the `Queues` producers |
| `src/events/outbox.ts`           | `OUTBOX_CHANNEL`, the outbox payload and row types, `toEnvelope()`, `eventJobId()`              |
| `src/events/subscribers.ts`      | The `EventSubscriber` interface and `SubscriberRegistry`                                        |

What stays in the apps: HTTP concerns (envelope, filters, guards, controllers)
and the command and query pipeline live in `apps/api/src/platform`, because
only the API runs commands; the relay, processors and schedules live in
`apps/worker`. Planned additions: storage (MinIO), cache and the port
interfaces, as the phases that need them arrive.
