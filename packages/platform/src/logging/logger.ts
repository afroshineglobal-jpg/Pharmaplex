import type { LoggerService } from '@nestjs/common';
import pino, { type Logger } from 'pino';
import { RequestContext } from '../context/request-context';

export interface LoggerOptions {
  /** pharmaplex-api, pharmaplex-worker, ... */
  service: string;
  level: string;
  version: string;
  environment: string;
  /**
   * Write each line before going on. The worker uses it so the last lines
   * before a shutdown are never lost; the API keeps the faster async default.
   */
  sync?: boolean;
}

/**
 * One JSON logger per process, the same format everywhere. Every line written
 * during a request, job or event carries its request id, tenant and user from
 * the RequestContext, so one piece of work can be followed through the logs.
 */
export function createLogger(opts: LoggerOptions): Logger {
  return pino(
    {
      level: opts.level,
      base: { service: opts.service, version: opts.version, env: opts.environment },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      mixin() {
        const ctx = RequestContext.current();
        return ctx
          ? { requestId: ctx.requestId, tenantId: ctx.tenantId ?? undefined, userId: ctx.userId ?? undefined }
          : {};
      },
      // Never write secrets to logs.
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'password',
          '*.password',
          'accessToken',
          '*.accessToken',
          'refreshToken',
          '*.refreshToken',
          'token',
          '*.token',
        ],
        censor: '[redacted]',
      },
    },
    opts.sync ? pino.destination({ dest: 1, sync: true }) : undefined,
  );
}

/** Lets NestJS write its own messages (start-up, errors) through the same JSON logger. */
export class NestPinoLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: unknown, ...rest: unknown[]) {
    this.write('info', message, rest);
  }
  error(message: unknown, ...rest: unknown[]) {
    this.write('error', message, rest);
  }
  warn(message: unknown, ...rest: unknown[]) {
    this.write('warn', message, rest);
  }
  debug(message: unknown, ...rest: unknown[]) {
    this.write('debug', message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]) {
    this.write('trace', message, rest);
  }
  fatal(message: unknown, ...rest: unknown[]) {
    this.write('fatal', message, rest);
  }

  private write(level: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace', message: unknown, rest: unknown[]) {
    // Nest passes the context (class name) last, and for errors a stack before it.
    const context = typeof rest.at(-1) === 'string' ? (rest.at(-1) as string) : undefined;
    const stack = level === 'error' && typeof rest[0] === 'string' && rest.length > 1 ? rest[0] : undefined;
    if (message instanceof Error) this.logger[level]({ context, err: message }, message.message);
    else if (typeof message === 'object' && message !== null) this.logger[level]({ context, ...message });
    else this.logger[level]({ context, stack }, String(message));
  }
}
