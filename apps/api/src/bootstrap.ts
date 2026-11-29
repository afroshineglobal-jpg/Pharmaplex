import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import type { AppConfig } from './config';
import { PRESCRIPTION_MAX_BYTES, PRESCRIPTION_MIME } from '@pharmaplex/contracts';

// Money is bigint (kobo); send it as a string in JSON.
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function (this: bigint) {
  return this.toString();
};

export async function createApp(config: AppConfig): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(config),
    new FastifyAdapter({ trustProxy: true, bodyLimit: 1_048_576 }),
    { logger: config.production ? ['log', 'warn', 'error'] : ['log', 'warn', 'error', 'debug'] },
  );
  // Prescription images and PDFs arrive as the raw request body, up to 10 MB; everything else is JSON up to 1 MB.
  app.getHttpAdapter().getInstance().addContentTypeParser(
    [...PRESCRIPTION_MIME],
    { parseAs: 'buffer', bodyLimit: PRESCRIPTION_MAX_BYTES },
    (_req: unknown, body: Buffer, done: (err: Error | null, body?: Buffer) => void) => done(null, body),
  );
  app.setGlobalPrefix('api');
  if (config.corsOrigin) app.enableCors({ origin: config.corsOrigin.split(',') });
  app.enableShutdownHooks();
  return app;
}
