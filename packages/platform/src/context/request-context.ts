import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who and what a piece of work is for. Set once per HTTP request (and, from
 * step 6, per job and per event), then readable anywhere below without passing
 * it through every call: logs, the command pipeline, withTenant().
 */
export interface RequestContextData {
  requestId: string;
  /** Empty for public routes (login, health, meta) */
  tenantId: string | null;
  userId: string | null;
  role: string | null;
  /** Functions the user may perform (ADR 0010); the command pipeline checks @Policy against these. */
  permissions?: readonly string[];
  locationId: string | null;
}

const storage = new AsyncLocalStorage<RequestContextData>();

export const RequestContext = {
  /** Runs `work` with `data` as the current context. */
  run<T>(data: RequestContextData, work: () => T): T {
    return storage.run(data, work);
  },

  /** The current context, or undefined outside a request, job or event. */
  current(): RequestContextData | undefined {
    return storage.getStore();
  },

  /** The current context; throws if there is none (a programming error). */
  require(): RequestContextData {
    const ctx = storage.getStore();
    if (!ctx) throw new Error('No request context: this code must run inside a request, job or event handler');
    return ctx;
  },

  /** The current tenant; throws for public routes, where there is none. */
  requireTenant(): RequestContextData & { tenantId: string; userId: string } {
    const ctx = RequestContext.require();
    if (!ctx.tenantId || !ctx.userId) throw new Error('This code needs a signed-in tenant user');
    return ctx as RequestContextData & { tenantId: string; userId: string };
  },
};
