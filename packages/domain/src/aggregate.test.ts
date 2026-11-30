import { describe, expect, it } from 'vitest';
import { AggregateRoot } from './aggregate.js';

class Counter extends AggregateRoot {
  protected readonly aggregateType = 'test.Counter';
  count = 0;
  static create(id: string) {
    return new Counter(id, 0);
  }
  bump() {
    this.count += 1;
    this.record('test.CounterBumped', { count: this.count });
  }
}

describe('AggregateRoot', () => {
  it('bumps the version and records an event per change', () => {
    const c = Counter.create('c-1');
    c.bump();
    c.bump();
    expect(c.version).toBe(2);
    const events = c.pullEvents();
    expect(events.map((e) => [e.type, e.aggregateVersion, e.payload])).toEqual([
      ['test.CounterBumped', 1, { count: 1 }],
      ['test.CounterBumped', 2, { count: 2 }],
    ]);
    expect(events[0]).toMatchObject({ aggregateType: 'test.Counter', aggregateId: 'c-1', version: 1 });
  });

  it('hands events over only once', () => {
    const c = Counter.create('c-2');
    c.bump();
    expect(c.pullEvents()).toHaveLength(1);
    expect(c.pullEvents()).toHaveLength(0);
  });

  it('refuses a badly named event', () => {
    class Bad extends Counter {
      bad() {
        this.record('Bumped', {});
      }
    }
    expect(() => new (Bad as unknown as new (id: string, v: number) => Bad)('x', 0).bad()).toThrow(/context.EventName/);
  });
});
