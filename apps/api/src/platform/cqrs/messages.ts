import 'reflect-metadata';
import type { Permission } from '@pharmaplex/contracts';

/**
 * A command changes state. Name it in the imperative (RecordPing,
 * ConfirmOrder). `TResult` is what the handler returns: an id and version,
 * not a full read model (implementation architecture, section 6).
 */
export abstract class AppCommand<TResult = unknown> {
  /** Type marker only; never set. */
  declare readonly __result?: TResult;
  /** From the Idempotency-Key header; the first result is returned on a retry. */
  idempotencyKey?: string;
}

/** A query reads state and changes nothing. Name it Get… or List…. */
export abstract class AppQuery<TResult = unknown> {
  declare readonly __result?: TResult;
}

export type ResultOf<T> = T extends AppCommand<infer R> ? R : T extends AppQuery<infer R> ? R : never;

export interface MessagePolicy {
  /** Permission the caller needs; `null` for a public message (rare: sign-in, health). */
  permission: Permission | null;
}

const POLICY = Symbol('ppx:message-policy');

/**
 * Declares who may send a command or query. Every command and query class
 * must carry it; the pipeline refuses one that does not.
 *
 *   @Policy({ permission: 'diagnostics.ping.create' })
 *   export class RecordPing extends AppCommand<PingRecorded> { … }
 */
export const Policy =
  (policy: MessagePolicy): ClassDecorator =>
  (target) => {
    Reflect.defineMetadata(POLICY, policy, target);
  };

export function policyOf(message: object): MessagePolicy | undefined {
  return Reflect.getMetadata(POLICY, message.constructor) as MessagePolicy | undefined;
}
