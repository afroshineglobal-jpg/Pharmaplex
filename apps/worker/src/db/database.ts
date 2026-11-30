import { Pool, type PoolClient } from 'pg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The worker's PostgreSQL access. Every transaction says which role it runs
 * as, so row-level security applies exactly as in the API:
 *
 * - asTenant(): pharmaplex_app with app.tenant_id set (event handlers, jobs for one tenant)
 * - asRelay():  pharmaplex_relay, which may read every tenant's outbox rows
 * - asOwner():  the connecting role, for maintenance DDL (outbox partitions) only
 */
export class Database {
  readonly pool: Pool;

  constructor(url: string, max = 10) {
    this.pool = new Pool({ connectionString: url, max, application_name: 'pharmaplex-worker' });
  }

  asTenant<T>(tenantId: string, work: (client: PoolClient) => Promise<T>, actor = 'system'): Promise<T> {
    if (!UUID_RE.test(tenantId)) throw new Error('Invalid tenant id');
    return this.transaction(async (client) => {
      await client.query('SET LOCAL ROLE pharmaplex_app');
      await client.query(
        `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), set_config('app.location_id', '', true)`,
        [tenantId, actor],
      );
      return work(client);
    });
  }

  asRelay<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.transaction(async (client) => {
      await client.query('SET LOCAL ROLE pharmaplex_relay');
      return work(client);
    });
  }

  asOwner<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.transaction(work);
  }

  async ping(): Promise<boolean> {
    return this.pool
      .query('SELECT 1')
      .then(() => true)
      .catch(() => false);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
