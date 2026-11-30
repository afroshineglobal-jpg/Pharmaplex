import { describe, expect, it } from 'vitest';
import { eventJobId, RequestContext, SubscriberRegistry, toEnvelope, UUID_RE, uuidv7 } from './index';

describe('platform', () => {
  it('makes time-ordered UUIDv7s', () => {
    const a = uuidv7(1_700_000_000_000);
    expect(a).toMatch(UUID_RE);
    expect(a < uuidv7(1_700_000_000_001)).toBe(true);
  });

  it('keeps the request context across awaits', async () => {
    const seen = await RequestContext.run(
      { requestId: 'r', tenantId: null, userId: null, role: null, locationId: null },
      async () => {
        await new Promise((r) => setTimeout(r, 1));
        return RequestContext.current()?.requestId;
      },
    );
    expect(seen).toBe('r');
  });

  it('rebuilds an envelope from an outbox row', () => {
    const env = toEnvelope({
      id: 'e',
      tenant_id: 't',
      aggregate_type: 'x.Y',
      aggregate_id: 'a',
      aggregate_version: 2,
      event_type: 'x.Happened',
      payload: { data: { n: 1 }, meta: { version: 3, actor: 'u', correlationId: 'c' } },
      occurred_at: new Date('2026-01-01T00:00:00Z'),
    });
    expect(env).toMatchObject({
      eventId: 'e',
      version: 3,
      actor: 'u',
      correlationId: 'c',
      causationId: null,
      payload: { n: 1 },
    });
    expect(eventJobId('e', 'x.do-it')).toBe('e__x.do-it');
  });

  it('refuses two subscribers with the same name', () => {
    const s = { name: 'x.same', eventTypes: ['x.A'], handle: async () => undefined };
    expect(() => new SubscriberRegistry([s, s])).toThrow(/Two subscribers/);
  });
});
