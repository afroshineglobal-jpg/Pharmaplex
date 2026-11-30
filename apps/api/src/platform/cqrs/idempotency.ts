import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { RequestContext } from '../context/request-context';
import { TenantDb } from '../db/tenant-db';
import { AppError } from '../http/app-error';

/** How long a stored result is returned again for the same key. */
export const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

const KEY = /^[A-Za-z0-9._:-]{8,200}$/;

/** Stable JSON: object keys sorted, so the same command always hashes the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (typeof v === 'bigint') return v.toString();
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    }
    return v;
  });
}

export const hashCommand = (name: string, body: object) =>
  createHash('sha256')
    .update(`${name}\n${canonical(body)}`)
    .digest('hex');

export type IdempotencyLookup = { status: 'new' } | { status: 'replay'; result: unknown };

/**
 * Stores the first result of a command sent with an Idempotency-Key in
 * integration.idempotency_keys, inside the command's own transaction, so a
 * retry after a lost response returns the same result instead of acting twice.
 */
@Injectable()
export class IdempotencyStore {
  constructor(private readonly db: TenantDb) {}

  static assertValidKey(key: string) {
    if (!KEY.test(key)) {
      throw AppError.badRequest('Idempotency-Key must be 8 to 200 letters, digits or . _ : -');
    }
  }

  /** Locks the key for this transaction and says whether it was already used. */
  async begin(key: string, route: string, requestHash: string): Promise<IdempotencyLookup> {
    IdempotencyStore.assertValidKey(key);
    const tx = this.db.tx();
    const { tenantId } = RequestContext.requireTenant();
    // Serialise concurrent requests with the same key.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${tenantId}:${key}`}, 0))`;

    const existing = await tx.idempotencyKey.findUnique({ where: { tenantId_key: { tenantId, key } } });
    if (existing && existing.expiresAt > new Date()) {
      if (existing.route !== route || existing.requestHash !== requestHash) {
        throw AppError.conflict(
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was already used for a different request',
        );
      }
      return { status: 'replay', result: existing.response };
    }
    if (existing) await tx.idempotencyKey.delete({ where: { tenantId_key: { tenantId, key } } });
    return { status: 'new' };
  }

  /** Saves the result; called in the same transaction, after the handler succeeds. */
  async complete(key: string, route: string, requestHash: string, result: unknown): Promise<void> {
    const tx = this.db.tx();
    const { tenantId } = RequestContext.requireTenant();
    await tx.idempotencyKey.create({
      data: {
        tenantId,
        key,
        route,
        requestHash,
        response: result == null ? Prisma.JsonNull : (JSON.parse(canonical(result)) as Prisma.InputJsonValue),
        statusCode: 200,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      },
    });
  }
}
