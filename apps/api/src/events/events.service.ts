import { Injectable } from '@nestjs/common';
import type { LiveEvent } from '@pharmaplex/contracts';
import { EventEmitter } from 'node:events';

/**
 * Pushes small "something changed" notices to the dashboards open for a
 * tenant. In-process for the single API container of the demo; a Redis
 * channel replaces it when the API runs as several copies.
 */
@Injectable()
export class EventsService {
  private readonly bus = new EventEmitter().setMaxListeners(0);

  publish(tenantId: string, event: Omit<LiveEvent, 'at'>): void {
    // Delay to the next tick so listeners read data the caller's transaction has committed.
    setImmediate(() => this.bus.emit(tenantId, { ...event, at: new Date().toISOString() }));
  }

  subscribe(tenantId: string, listener: (e: LiveEvent) => void): () => void {
    this.bus.on(tenantId, listener);
    return () => this.bus.off(tenantId, listener);
  }
}
