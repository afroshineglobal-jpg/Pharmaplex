import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { loadWorkerConfig } from './config/config';
import { NestPinoLogger, createLogger } from '@pharmaplex/platform';
import { WorkerModule } from './worker.module';

/**
 * The PharmaPlex worker: a NestJS application context with no public HTTP.
 * It relays the outbox, runs BullMQ jobs and owns the repeatable schedules.
 */
async function main() {
  const config = loadWorkerConfig();
  const logger = createLogger({
    service: 'pharmaplex-worker',
    level: config.logLevel,
    version: config.serviceVersion,
    environment: config.environment,
    sync: true,
  });
  const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(config, logger), {
    logger: new NestPinoLogger(logger),
  });
  // SIGTERM from Docker: stop taking work, let running jobs finish, then exit.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  await app.init();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
