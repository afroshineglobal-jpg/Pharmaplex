// Building blocks for aggregates in every bounded context. Pure TypeScript:
// no framework, no database. Repositories in each module save the aggregate's
// state and hand its recorded events to the outbox in the same transaction.

/**
 * Something that happened to one aggregate, named in the past tense.
 * `type` is "<context>.<EventName>", for example "cd.DispenseAuthorised".
 */
export interface DomainEvent<TPayload extends object = Record<string, unknown>> {
  readonly type: string;
  /** Payload schema version, starting at 1; a breaking change adds a version. */
  readonly version: number;
  readonly aggregateType: string;
  readonly aggregateId: string;
  /** The aggregate's version after this event. */
  readonly aggregateVersion: number;
  readonly payload: TPayload;
}

const EVENT_TYPE = /^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]+$/;

/** Thrown when an aggregate refuses a change because a business rule forbids it. */
export class DomainRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'DomainRuleError';
  }
}

/**
 * Base class for aggregate roots. Each change bumps `version` (used for
 * optimistic concurrency) and records an event; the repository pulls the
 * events after saving.
 */
export abstract class AggregateRoot {
  private readonly recorded: DomainEvent[] = [];

  protected constructor(
    readonly id: string,
    private currentVersion: number,
  ) {}

  /** The version as loaded or last changed; saved with an optimistic check. */
  get version(): number {
    return this.currentVersion;
  }

  /** "<context>.<Aggregate>", for example "cd.RegisterPage". */
  protected abstract readonly aggregateType: string;

  /** Records a change: the version goes up by one and the event is queued. */
  protected record<TPayload extends object>(type: string, payload: TPayload, version = 1): DomainEvent<TPayload> {
    if (!EVENT_TYPE.test(type)) throw new Error(`Event type "${type}" must look like "context.EventName"`);
    this.currentVersion += 1;
    const event: DomainEvent<TPayload> = {
      type,
      version,
      aggregateType: this.aggregateType,
      aggregateId: this.id,
      aggregateVersion: this.currentVersion,
      payload,
    };
    this.recorded.push(event as DomainEvent);
    return event;
  }

  /** Hands over the recorded events once, for the outbox. */
  pullEvents(): DomainEvent[] {
    return this.recorded.splice(0, this.recorded.length);
  }
}
