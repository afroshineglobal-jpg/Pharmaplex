import { ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter, type HttpAdapterHost } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';
import { isV1Url } from './api-version';
import { toApiError } from './to-api-error';

/**
 * Global exception filter.
 * - v1 routes: every error becomes `{ error: { code, message, details, requestId } }`.
 * - Existing /api routes: unchanged Nest behaviour, so the current web app keeps working.
 */
@Catch()
export class V1ExceptionFilter extends BaseExceptionFilter {
  constructor(
    adapterHost: HttpAdapterHost,
    private readonly logger: Logger,
  ) {
    // The adapter is passed explicitly because this filter is built by a factory, not by Nest's injector.
    super(adapterHost.httpAdapter);
  }

  override catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') return super.catch(exception, host);
    const http = host.switchToHttp();
    const req = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    if (!isV1Url(req.url)) {
      if (!(exception instanceof HttpException)) this.logger.error({ err: exception }, 'Unhandled error');
      return super.catch(exception, host);
    }

    const mapped = toApiError(exception, String(req.id));
    if (mapped.unexpected) this.logger.error({ err: exception }, 'Unhandled error');
    void reply.status(mapped.status).send(mapped.body);
  }
}
