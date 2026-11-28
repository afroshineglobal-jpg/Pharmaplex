import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import type { AppConfig } from './config';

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
  app.setGlobalPrefix('api');
  if (config.corsOrigin) app.enableCors({ origin: config.corsOrigin.split(',') });
  app.enableShutdownHooks();
  return app;
}
