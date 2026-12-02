import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { roleCan } from '@pharmaplex/contracts';
import type { Logger } from 'pino';
import { RequestContext } from '@pharmaplex/platform';
import { TenantDb } from '../db/tenant-db';
import { AppError } from '../http/app-error';
import { ROOT_LOGGER } from '../logging/logger.token';
import { hashCommand, IdempotencyStore } from './idempotency';
import { type AppCommand, type AppQuery, policyOf, type ResultOf } from './messages';

export interface CommandOutcome<R> {
  result: R;
  /** True when the result was returned from an earlier request with the same Idempotency-Key. */
  replayed: boolean;
}

function authorize(message: object, kind: 'command' | 'query') {
  const policy = policyOf(message);
  const name = message.constructor.name;
  if (!policy) throw new Error(`${kind} ${name} has no @Policy(); every ${kind} must declare its permission`);
  if (policy.permission === null) return;
  const ctx = RequestContext.current();
  if (!ctx?.userId) throw AppError.unauthorized();
  const allowed = ctx.permissions ? ctx.permissions.includes(policy.permission) : roleCan(ctx.role, policy.permission);
  if (!allowed) {
    throw AppError.forbidden(`Your role cannot do this (${policy.permission})`);
  }
}

/** Plain data of a message for hashing and logs: its own fields, minus the key. */
function bodyOf(message: object): Record<string, unknown> {
  const { idempotencyKey: _key, ...rest } = message as Record<string, unknown>;
  return rest;
}

/**
 * Sends commands through the pipeline every command shares (implementation
 * architecture, section 6), in this order:
 *
 *   1. logging and timing      4. tenant transaction (RLS context)
 *   2. authorization (@Policy)  5. handler (writes state and outbox rows)
 *   3. idempotency             6. audit line, after commit
 *
 * Outbox rows are written by the handler through `Outbox.add()` in the same
 * transaction, so they commit or roll back with the change (ADR 0004).
 */
@Injectable()
export class Commands {
  constructor(
    private readonly bus: CommandBus,
    private readonly db: TenantDb,
    private readonly idempotency: IdempotencyStore,
    @Inject(ROOT_LOGGER) private readonly logger: Logger,
  ) {}

  async execute<C extends AppCommand>(command: C): Promise<ResultOf<C>> {
    return (await this.run(command)).result;
  }

  /** Like execute(), and also says whether the result was a replay. */
  async run<C extends AppCommand>(command: C): Promise<CommandOutcome<ResultOf<C>>> {
    const name = command.constructor.name;
    const started = performance.now();
    try {
      authorize(command, 'command');
      const key = command.idempotencyKey;
      if (key) IdempotencyStore.assertValidKey(key);

      const outcome = await this.db.run(async () => {
        if (key) {
          const hash = hashCommand(name, bodyOf(command));
          const seen = await this.idempotency.begin(key, name, hash);
          if (seen.status === 'replay') return { result: seen.result as ResultOf<C>, replayed: true };
          const result = (await this.bus.execute(command as never)) as ResultOf<C>;
          await this.idempotency.complete(key, name, hash, result);
          return { result, replayed: false };
        }
        return { result: (await this.bus.execute(command as never)) as ResultOf<C>, replayed: false };
      });

      this.logger.info(
        { command: name, ms: Math.round(performance.now() - started), replayed: outcome.replayed, outcome: 'ok' },
        'command',
      );
      return outcome;
    } catch (err) {
      const status = err instanceof AppError ? err.getStatus() : 500;
      this.logger[status >= 500 ? 'error' : 'warn'](
        // The full error and stack are logged once, by the exception filter.
        {
          command: name,
          ms: Math.round(performance.now() - started),
          outcome: 'failed',
          status,
          error: err instanceof Error ? err.message : String(err),
        },
        'command',
      );
      throw err;
    }
  }
}

/**
 * Sends queries through logging, authorization and a read-only tenant
 * transaction, then to their handler. Queries never write and never touch the outbox.
 */
@Injectable()
export class Queries {
  constructor(
    private readonly bus: QueryBus,
    private readonly db: TenantDb,
    @Inject(ROOT_LOGGER) private readonly logger: Logger,
  ) {}

  async execute<Q extends AppQuery>(query: Q): Promise<ResultOf<Q>> {
    const name = query.constructor.name;
    const started = performance.now();
    authorize(query, 'query');
    const result = (await this.db.read(() => this.bus.execute(query as never))) as ResultOf<Q>;
    this.logger.debug({ query: name, ms: Math.round(performance.now() - started) }, 'query');
    return result;
  }
}
