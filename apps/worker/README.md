# @pharmaplex/worker

NestJS application context for background work (implementation architecture,
sections 2, 7 and 8). It has no public HTTP; `/health/live` and
`/health/ready` on `WORKER_PORT` are for Docker only.

| Folder             | Holds                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/relay/`       | Outbox relay: woken by `NOTIFY ppx_outbox` (with a poll as fallback), claims rows with `FOR UPDATE SKIP LOCKED`, adds one job per subscriber, marks the rows published |
| `src/processors/`  | The `events` queue worker: runs each subscriber in a tenant transaction together with its `integration.inbox` row; jobs that use every retry go to `events-dead`       |
| `src/events/`      | Subscriber interface and the registry (which subscriber gets which event type)                                                                                         |
| `src/subscribers/` | Subscribers, grouped by context. P0 has `diagnostics.ping-logger`                                                                                                      |
| `src/schedulers/`  | Repeatable jobs on the `maintenance` queue. P0 has `outbox-partitions` (hourly): daily outbox partitions ahead, old published ones dropped after 14 days               |
| `src/queues/`      | Every queue name and its retry policy, the Redis connection                                                                                                            |
| `src/db/`          | PostgreSQL access as `pharmaplex_app` (per tenant), `pharmaplex_relay` or the owner (maintenance only)                                                                 |
| `src/health/`      | The health server                                                                                                                                                      |

## Running it

```sh
# from the repo root, with Postgres and Redis running and migrations applied
DATABASE_URL=postgresql://pharmaplex:pharmaplex@localhost:5432/pharmaplex \
REDIS_URL=redis://localhost:6379 \
pnpm dev:worker
```

Check the whole event path: sign in as the owner, `POST /api/v1/diagnostics/pings`,
and the worker logs `diagnostics ping received` within a second.

| Variable             | Default  | Meaning                                                                |
| -------------------- | -------- | ---------------------------------------------------------------------- |
| `DATABASE_URL`       | required | Same database as the API                                               |
| `REDIS_URL`          | required | The worker cannot run without Redis                                    |
| `WORKER_PORT`        | 3001     | Health endpoints                                                       |
| `QUEUE_PREFIX`       | `ppx`    | Prefix of every BullMQ key (staging and production use different ones) |
| `RELAY_BATCH_SIZE`   | 100      | Outbox rows per relay round                                            |
| `RELAY_POLL_MS`      | 1000     | Fallback poll interval                                                 |
| `EVENTS_CONCURRENCY` | 20       | Parallel event jobs                                                    |
| `SCHEDULERS`         | on       | `false` turns off repeatable jobs                                      |
| `LOG_LEVEL`          | info     | pino level                                                             |

## Notes

- Job ids are `<eventId>__<subscriber>`: BullMQ does not allow `:` in custom ids.
- Open-source BullMQ has no per-group ordering, so events for one aggregate
  may run in parallel. Subscribers that care about order check
  `aggregateVersion`; the inbox makes every subscriber safe to repeat.
- From P0 step 9, shared code moves to `packages/platform` and each bounded
  context registers its subscribers through its `<context>.worker.module.ts`.
