# @pharmaplex/platform

Shared NestJS infrastructure used by the API and the worker:

| Folder     | Holds                                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| `cqrs/`    | command and query buses, pipeline behaviours (auth, idempotency, tenant transaction, outbox flush, audit) |
| `events/`  | domain event base, outbox writer, event registry                                                          |
| `queues/`  | BullMQ connection, queue registry, job base class, retry policies                                         |
| `storage/` | MinIO client, `StoragePort`, signed URLs                                                                  |
| `cache/`   | Redis helpers, idempotency store, rate limiter                                                            |
| `ports/`   | port interfaces (payment, courier, maps, SMS, email, regulator, tracking, exchange rate)                  |
| `testing/` | fakes for every port, tenant fixtures                                                                     |

May depend on `db`, `contracts`, `domain`. Must not depend on any app.
