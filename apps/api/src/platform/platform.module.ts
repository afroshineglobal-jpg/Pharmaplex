import { Global, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { APP_FILTER, APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core';
import type { Logger } from 'pino';
import { RequestContextInterceptor } from './context/request-context.interceptor';
import { Commands, Queries } from './cqrs/buses';
import { IdempotencyStore } from './cqrs/idempotency';
import { TenantDb } from './db/tenant-db';
import { Outbox } from './events/outbox';
import { ProbesController } from './health/probes.controller';
import { EnvelopeInterceptor } from './http/envelope.interceptor';
import { MetaController } from './http/meta.controller';
import { V1ExceptionFilter } from './http/v1-exception.filter';
import { ROOT_LOGGER } from './logging/logger.token';

/**
 * Cross-cutting behaviour for the API: request context, the v1 envelope and
 * error format, container probes, the meta resource, and the command and
 * query pipeline with the tenant transaction and the outbox.
 *
 * Interceptors run in the order listed: the context first, so the envelope
 * and the handler both see it.
 */
@Global()
@Module({
  imports: [CqrsModule.forRoot()],
  controllers: [ProbesController, MetaController],
  providers: [
    TenantDb,
    Outbox,
    IdempotencyStore,
    Commands,
    Queries,
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    {
      provide: APP_FILTER,
      inject: [HttpAdapterHost, ROOT_LOGGER],
      useFactory: (host: HttpAdapterHost, logger: Logger) => new V1ExceptionFilter(host, logger),
    },
  ],
  exports: [TenantDb, Outbox, Commands, Queries],
})
export class PlatformModule {}
