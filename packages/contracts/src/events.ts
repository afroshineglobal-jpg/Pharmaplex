// The event envelope (implementation architecture, section 7). The outbox
// relay builds it from an integration.outbox row; every subscriber receives it.

import { z } from 'zod';

export const eventEnvelopeSchema = z.object({
  /** UUIDv7; also the dedupe key in integration.inbox */
  eventId: z.string().uuid(),
  /** "<context>.<EventName>", for example "cd.DispenseAuthorised" */
  type: z.string().regex(/^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]+$/),
  /** Payload schema version */
  version: z.number().int().min(1),
  tenantId: z.string().uuid(),
  locationId: z.string().uuid().nullable(),
  aggregateType: z.string(),
  aggregateId: z.string().uuid(),
  aggregateVersion: z.number().int().min(1),
  occurredAt: z.string(),
  /** User id, or "system" */
  actor: z.string(),
  correlationId: z.string(),
  causationId: z.string().nullable(),
  payload: z.record(z.unknown()),
});
export type EventEnvelope<TPayload = Record<string, unknown>> = Omit<z.infer<typeof eventEnvelopeSchema>, 'payload'> & {
  payload: TPayload;
};

/** Payload of diagnostics.PingRecorded */
export interface PingRecordedEvent {
  note: string | null;
}
