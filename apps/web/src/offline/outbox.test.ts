import type { CreateSaleRequest, SaleDto } from '@pharmaplex/contracts';
import { describe, expect, it } from 'vitest';
import { Outbox, pendingUnits, type SendOutcome } from './outbox';
import { memoryStore } from './store';

const req = (id: string, quantity = 1, locationId = 'L1'): CreateSaleRequest => ({
  id, locationId, lines: [{ productId: 'P1', quantity }], payments: [{ method: 'CASH', amountKobo: '100' }],
});
class Offline extends Error {}
class Refused extends Error {}
const classify = (e: unknown): SendOutcome => (e instanceof Offline ? 'retry-later' : 'refused');
const stored = (r: CreateSaleRequest) => ({ id: r.id }) as SaleDto;

describe('outbox', () => {
  it('keeps sales in order and sends each once when the connection returns', async () => {
    const box = new Outbox(memoryStore(), 'k');
    await box.add(req('a'), '100');
    await box.add(req('b'), '100');
    await box.add(req('a'), '100'); // the same sale queued twice is kept once
    expect((await box.list()).map((e) => e.request.id)).toEqual(['a', 'b']);

    // Still offline: nothing is lost, and the order is kept.
    const down = await box.sync(async () => { throw new Offline('no network'); }, classify);
    expect(down).toMatchObject({ sent: [], stopped: true });
    expect((await box.list()).map((e) => [e.request.id, e.attempts])).toEqual([['a', 1], ['b', 0]]);

    const seen: string[] = [];
    const up = await box.sync(async (r) => { seen.push(r.id); return stored(r); }, classify);
    expect(seen).toEqual(['a', 'b']);
    expect(up.sent).toHaveLength(2);
    expect(await box.list()).toEqual([]);
  });

  it('runs one sync at a time, so two triggers never send a sale twice', async () => {
    const box = new Outbox(memoryStore(), 'k');
    await box.add(req('a'), '100');
    let calls = 0;
    const send = async (r: CreateSaleRequest) => { calls++; await new Promise((ok) => setTimeout(ok, 10)); return stored(r); };
    const [x, y] = await Promise.all([box.sync(send, classify), box.sync(send, classify)]);
    expect(calls).toBe(1);
    expect(x).toBe(y);
  });

  it('keeps a refused sale for a person to look at, and carries on with the rest', async () => {
    const box = new Outbox(memoryStore(), 'k');
    await box.add(req('a'), '100');
    await box.add(req('b'), '100');
    const r = await box.sync(async (s) => { if (s.id === 'a') throw new Refused('Only 2 tablets in stock'); return stored(s); }, classify);
    expect(r).toMatchObject({ refused: 1, stopped: false });
    const left = await box.list();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: 'failed', error: 'Only 2 tablets in stock' });
    // A failed sale is not sent again until someone retries it.
    let calls = 0;
    await box.sync(async (s) => { calls++; return stored(s); }, classify);
    expect(calls).toBe(0);
    await box.retry('a');
    await box.sync(async (s) => { calls++; return stored(s); }, classify);
    expect(calls).toBe(1);
    expect(await box.list()).toEqual([]);
  });

  it('counts units waiting to be sent, per location', async () => {
    const box = new Outbox(memoryStore(), 'k');
    await box.add(req('a', 6), '100');
    await box.add(req('b', 4), '100');
    await box.add(req('c', 9, 'L2'), '100');
    expect(pendingUnits(await box.list(), 'L1').get('P1')).toBe(10);
  });
});
