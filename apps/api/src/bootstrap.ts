import { VersioningType, VERSION_NEUTRAL } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { LogController } from 'fastify';
import type { IncomingMessage } from 'node:http';
import { AppModule } from './app.module';
import type { AppConfig } from './config';
import { PRESCRIPTION_MAX_BYTES, PRESCRIPTION_MIME } from '@pharmaplex/contracts';
import { createLogger, NestPinoLogger, uuidv7 } from '@pharmaplex/platform';

// Money is bigint (kobo); send it as a string in JSON.
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function (this: bigint) {
  return this.toString();
};

/** A caller's X-Request-Id is kept when it looks safe; otherwise a new UUIDv7 is made. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;
export const requestIdFor = (req: IncomingMessage) => {
  const incoming = req.headers['x-request-id'];
  return typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : uuidv7();
};

export async function createApp(config: AppConfig): Promise<NestFastifyApplication> {
  const logger = createLogger({
    level: config.logLevel,
    service: 'pharmaplex-api',
    version: config.serviceVersion,
    environment: config.environment,
  });

  const adapter = new FastifyAdapter({
    trustProxy: true,
    bodyLimit: 1_048_576,
    loggerInstance: logger,
    // One log line per request (below) instead of Fastify's two.
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: requestIdFor,
  });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule.forRoot(config, logger), adapter, {
    logger: new NestPinoLogger(logger),
    // Payment gateways sign the exact bytes they send (ADR 0014): keep them as req.rawBody.
    rawBody: true,
  });

  const fastify = app.getHttpAdapter().getInstance();

  // Every response carries its request id, so a user can quote it and we can find it in the logs.
  fastify.addHook('onSend', async (req, reply) => {
    void reply.header('x-request-id', req.id);
  });
  fastify.addHook('onResponse', async (req, reply) => {
    const auth = (req as { auth?: { tenantId?: string; userId?: string } }).auth;
    const line = {
      requestId: req.id,
      method: req.method,
      url: req.url,
      status: reply.statusCode,
      ms: Math.round(reply.elapsedTime),
      tenantId: auth?.tenantId,
      userId: auth?.userId,
    };
    if (reply.statusCode >= 500) logger.error(line, 'request');
    else if (!req.url.startsWith('/health/')) logger.info(line, 'request');
  });

  // Prescription images and PDFs arrive as the raw request body, up to 10 MB; everything else is JSON up to 1 MB.
  fastify.addContentTypeParser(
    [...PRESCRIPTION_MIME],
    { parseAs: 'buffer', bodyLimit: PRESCRIPTION_MAX_BYTES },
    (_req: unknown, body: Buffer, done: (err: Error | null, body?: Buffer) => void) => done(null, body),
  );

  // Existing routes stay at /api/...; new v1 routes are /api/v1/...; probes are /health/live and /health/ready.
  app.setGlobalPrefix('api', { exclude: ['health/live', 'health/ready'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: VERSION_NEUTRAL });
  if (config.corsOrigin) app.enableCors({ origin: config.corsOrigin.split(','), exposedHeaders: ['x-request-id'] });
  app.enableShutdownHooks();
  return app;
}
