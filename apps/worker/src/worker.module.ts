import { Inject, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { Logger } from 'pino';
import { WORKER_CONFIG, type WorkerConfig } from './config/config';
import { Database } from './db/database';
import { SUBSCRIBER_REGISTRY, SubscriberRegistry } from './events/subscribers';
import { HealthServer } from './health/health-server';
import { WORKER_LOGGER } from './logging/logger';
import { EventsProcessor } from './processors/events.processor';
import { Queues, redisConnection } from './queues/queues';
import { OutboxRelay } from './relay/outbox-relay';
import { Maintenance } from './schedulers/maintenance';
import { PingLoggerSubscriber } from './subscribers/diagnostics/ping-logger.subscriber';

/**
 * Starts and stops the worker's parts in order: health server, processors,
 * schedules, then the relay last (so jobs it adds have somewhere to go).
 * Shutdown runs the other way round and lets running jobs finish.
 */
class WorkerLifecycle implements OnApplicationBootstrap, OnApplicationShutdown {
  constructor(
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
    @Inject(WORKER_LOGGER) private readonly logger: Logger,
    private readonly db: Database,
    private readonly queues: Queues,
    private readonly health: HealthServer,
    private readonly events: EventsProcessor,
    private readonly maintenance: Maintenance,
    private readonly relay: OutboxRelay,
    @Inject(SUBSCRIBER_REGISTRY) private readonly registry: SubscriberRegistry,
  ) {}

  async onApplicationBootstrap() {
    const port = await this.health.start(this.config.port);
    this.events.start();
    await this.maintenance.start({ schedulers: this.config.schedulers });
    await this.relay.start();
    this.logger.info({ port, subscribers: this.registry.size, prefix: this.config.queuePrefix }, 'worker started');
  }

  async onApplicationShutdown(signal?: string) {
    this.logger.info({ signal }, 'worker stopping');
    const steps: [string, () => Promise<void>][] = [
      ['relay', () => this.relay.stop()],
      ['events', () => this.events.stop()],
      ['maintenance', () => this.maintenance.stop()],
      ['queues', () => this.queues.close()],
      ['health', () => this.health.stop()],
      ['database', () => this.db.close()],
    ];
    for (const [name, stop] of steps) {
      await stop().catch((err: unknown) => this.logger.error({ err, step: name }, 'shutdown step failed'));
    }
    this.logger.info('worker stopped');
  }
}

@Module({})
export class WorkerModule {
  static forRoot(config: WorkerConfig, logger: Logger) {
    return {
      module: WorkerModule,
      providers: [
        { provide: WORKER_CONFIG, useValue: config },
        { provide: WORKER_LOGGER, useValue: logger },
        { provide: Database, useFactory: () => new Database(config.databaseUrl) },
        { provide: Queues, useFactory: () => new Queues(redisConnection(config.redisUrl), config.queuePrefix) },
        {
          provide: SUBSCRIBER_REGISTRY,
          useFactory: () => new SubscriberRegistry([new PingLoggerSubscriber(logger)]),
        },
        {
          provide: OutboxRelay,
          inject: [Database, Queues, SUBSCRIBER_REGISTRY],
          useFactory: (db: Database, queues: Queues, registry: SubscriberRegistry) =>
            new OutboxRelay(db, queues, registry, logger, {
              databaseUrl: config.databaseUrl,
              batchSize: config.relayBatchSize,
              pollMs: config.relayPollMs,
            }),
        },
        {
          provide: EventsProcessor,
          inject: [Database, Queues, SUBSCRIBER_REGISTRY],
          useFactory: (db: Database, queues: Queues, registry: SubscriberRegistry) =>
            new EventsProcessor(db, queues, registry, logger, config.eventsConcurrency),
        },
        {
          provide: Maintenance,
          inject: [Database, Queues],
          useFactory: (db: Database, queues: Queues) => new Maintenance(db, queues, logger),
        },
        {
          provide: HealthServer,
          inject: [Database, Queues],
          useFactory: (db: Database, q: Queues) => new HealthServer(db, q),
        },
        WorkerLifecycle,
      ],
    };
  }
}
