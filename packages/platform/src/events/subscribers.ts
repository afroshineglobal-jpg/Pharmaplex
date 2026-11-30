import type { EventEnvelope } from '@pharmaplex/contracts';
import type { PoolClient } from 'pg';

/**
 * Something that reacts to events. It runs inside a transaction for the
 * event's tenant (row-level security applies) in which its inbox row is also
 * written, so a repeated delivery is skipped and a failure rolls back both.
 */
export interface EventSubscriber {
  /** "<context>.<what-it-does>", unique; also the inbox consumer name. */
  readonly name: string;
  /** Event types it receives. */
  readonly eventTypes: readonly string[];
  handle(event: EventEnvelope, db: PoolClient): Promise<void>;
}

const NAME = /^[a-z][a-z0-9]*\.[a-z0-9-]+$/;

/** The event registry: which subscribers receive which event types. */
export class SubscriberRegistry {
  private readonly byName = new Map<string, EventSubscriber>();
  private readonly byType = new Map<string, EventSubscriber[]>();

  constructor(subscribers: readonly EventSubscriber[]) {
    for (const s of subscribers) {
      if (!NAME.test(s.name)) throw new Error(`Subscriber name "${s.name}" must look like "context.what-it-does"`);
      if (this.byName.has(s.name)) throw new Error(`Two subscribers are named "${s.name}"`);
      this.byName.set(s.name, s);
      for (const type of s.eventTypes) this.byType.set(type, [...(this.byType.get(type) ?? []), s]);
    }
  }

  for(eventType: string): readonly EventSubscriber[] {
    return this.byType.get(eventType) ?? [];
  }

  get(name: string): EventSubscriber | undefined {
    return this.byName.get(name);
  }

  get size(): number {
    return this.byName.size;
  }
}

export const SUBSCRIBER_REGISTRY = Symbol('SUBSCRIBER_REGISTRY');
