import { AggregateRoot, DomainRuleError } from '@pharmaplex/domain';

/** Payload of diagnostics.PingRecorded. */
export interface PingRecordedPayload {
  note: string | null;
}

/**
 * A diagnostic ping: the smallest aggregate there is. Recording one proves
 * the full write path (pipeline, tenant transaction, outbox, and from step 6
 * the relay and a subscriber) without touching business data.
 */
export class Ping extends AggregateRoot {
  protected readonly aggregateType = 'diagnostics.Ping';

  private constructor(
    id: string,
    readonly note: string | null,
  ) {
    super(id, 0);
  }

  static create(id: string, note: string | null): Ping {
    if (note !== null && note.length > 200)
      throw new DomainRuleError('DIAGNOSTICS_NOTE_TOO_LONG', 'A note is at most 200 characters');
    const ping = new Ping(id, note);
    ping.record<PingRecordedPayload>('diagnostics.PingRecorded', { note });
    return ping;
  }
}
