import { createServer, type Server } from 'node:http';
import type { Database } from '../db/database';
import type { Queues } from '@pharmaplex/platform';

/**
 * The worker's only HTTP surface, for Docker health checks:
 * GET /health/live (process up) and GET /health/ready (database and Redis reachable).
 * It is never routed publicly.
 */
export class HealthServer {
  private server: Server | null = null;
  /** The port actually bound (useful when started on port 0). */
  port = 0;

  constructor(
    private readonly db: Database,
    private readonly queues: Queues,
  ) {}

  async start(port: number): Promise<number> {
    this.server = createServer((req, res) => {
      void this.respond(req.url ?? '').then(({ status, body }) => {
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
    const address = this.server.address();
    this.port = typeof address === 'object' && address ? address.port : port;
    return this.port;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }

  private async respond(url: string): Promise<{ status: number; body: object }> {
    if (url === '/health/live') return { status: 200, body: { status: 'live' } };
    if (url === '/health/ready') {
      const database = (await this.db.ping()) ? 'up' : 'down';
      const redis = await this.queues.events.client
        .then((c) => (c as unknown as { ping(): Promise<string> }).ping())
        .then(() => 'up')
        .catch(() => 'down');
      const ok = database === 'up' && redis === 'up';
      return { status: ok ? 200 : 503, body: { status: ok ? 'ready' : 'not_ready', checks: { database, redis } } };
    }
    return { status: 404, body: { error: 'not found' } };
  }
}
