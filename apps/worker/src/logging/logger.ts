import type { LoggerService } from '@nestjs/common';
import pino, { type Logger } from 'pino';

/** The worker's JSON logger, in the same format as the API's. */
export function createWorkerLogger(opts: { level: string; version: string; environment: string }): Logger {
  return pino(
    {
      level: opts.level,
      base: { service: 'pharmaplex-worker', version: opts.version, env: opts.environment },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: ['password', '*.password', 'token', '*.token'], censor: '[redacted]' },
    },
    // Synchronous writes, so the last lines before a shutdown are never lost.
    pino.destination({ dest: 1, sync: true }),
  );
}

/** Routes NestJS's own messages through the same logger. */
export class NestPinoLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}
  log(message: unknown, context?: string) {
    this.logger.info({ context }, String(message));
  }
  error(message: unknown, stack?: string, context?: string) {
    this.logger.error({ context, stack }, message instanceof Error ? message.message : String(message));
  }
  warn(message: unknown, context?: string) {
    this.logger.warn({ context }, String(message));
  }
  debug(message: unknown, context?: string) {
    this.logger.debug({ context }, String(message));
  }
  verbose(message: unknown, context?: string) {
    this.logger.trace({ context }, String(message));
  }
}

export const WORKER_LOGGER = Symbol('WORKER_LOGGER');
