import type { EventEnvelope, PingRecordedEvent } from '@pharmaplex/contracts';
import type { Logger } from 'pino';
import type { EventSubscriber } from '../../events/subscribers';

/**
 * Receives diagnostics.PingRecorded and logs it. Together with
 * POST /api/v1/diagnostics/pings it proves the whole event path:
 * command → outbox → relay → events queue → subscriber → inbox.
 */
export class PingLoggerSubscriber implements EventSubscriber {
  readonly name = 'diagnostics.ping-logger';
  readonly eventTypes = ['diagnostics.PingRecorded'] as const;

  constructor(private readonly logger: Logger) {}

  async handle(event: EventEnvelope): Promise<void> {
    const payload = event.payload as unknown as PingRecordedEvent;
    this.logger.info(
      { eventId: event.eventId, tenantId: event.tenantId, correlationId: event.correlationId, note: payload.note },
      'diagnostics ping received',
    );
  }
}
