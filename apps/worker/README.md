# @pharmaplex/worker

NestJS standalone application for background work. It has no public HTTP
routes (only `/health` for Docker).

| Folder (created in P0 step 6) | Holds                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `src/relay/`                  | Outbox relay: reads committed outbox rows and adds one BullMQ job per subscriber |
| `src/schedulers/`             | Repeatable jobs registry (daily counts, reconciliation, expiry sweeps)           |
| `src/processors/`             | One processor per queue; each delegates to a module's job handler                |

The worker imports the same context modules as the API, in worker mode
(`XWorkerModule`), so a heavy job never slows the till.
See _PharmaPlex implementation architecture_, sections 2, 7 and 8.
