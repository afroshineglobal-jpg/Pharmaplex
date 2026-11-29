import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core';
import type { Logger } from 'pino';
import { RequestContextInterceptor } from './context/request-context.interceptor';
import { ProbesController } from './health/probes.controller';
import { EnvelopeInterceptor } from './http/envelope.interceptor';
import { MetaController } from './http/meta.controller';
import { V1ExceptionFilter } from './http/v1-exception.filter';
import { ROOT_LOGGER } from './logging/logger.token';

/**
 * Cross-cutting HTTP behaviour for the API: request context, the v1 envelope
 * and error format, container probes and the meta resource.
 *
 * Interceptors run in the order listed: the context first, so the envelope
 * and the handler both see it.
 */
@Global()
@Module({
  controllers: [ProbesController, MetaController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    {
      provide: APP_FILTER,
      inject: [HttpAdapterHost, ROOT_LOGGER],
      useFactory: (host: HttpAdapterHost, logger: Logger) => new V1ExceptionFilter(host, logger),
    },
  ],
})
export class PlatformModule {}
