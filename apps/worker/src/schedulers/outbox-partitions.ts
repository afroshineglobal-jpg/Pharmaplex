import type { Logger } from 'pino';
import type { Database } from '../db/database';

/** Days of partitions kept ready ahead of today. */
export const DAYS_AHEAD = 3;
/** A day's partition is dropped this many days after its end, once every row is published (database design). */
export const RETENTION_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const partitionName = (day: Date) => `outbox_p${day.toISOString().slice(0, 10).replaceAll('-', '')}`;
const NAME_RE = /^outbox_p(\d{4})(\d{2})(\d{2})$/;

export interface PartitionReport {
  created: string[];
  dropped: string[];
  movedFromDefault: number;
}

/**
 * Keeps integration.outbox partitioned by day, as the database design says:
 * creates today's and the next DAYS_AHEAD days' partitions (moving any rows
 * for those days out of the default partition first), and drops partitions
 * that ended more than RETENTION_DAYS ago once all their rows are published.
 * Runs as the owner role, because it changes tables. Safe to run repeatedly.
 */
export async function maintainOutboxPartitions(
  db: Database,
  logger: Logger,
  now = new Date(),
): Promise<PartitionReport> {
  const report: PartitionReport = { created: [], dropped: [], movedFromDefault: 0 };
  const today = startOfUtcDay(now);

  for (let i = 0; i <= DAYS_AHEAD; i++) {
    const from = new Date(today.getTime() + i * DAY_MS);
    const to = new Date(from.getTime() + DAY_MS);
    const name = partitionName(from);
    await db.asOwner(async (client) => {
      const exists = await client.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [`integration.${name}`]);
      if (exists.rows[0].exists) return;
      // Block inserts into the default partition for this short step, so no row for the day slips in.
      await client.query('LOCK TABLE integration.outbox_default IN SHARE ROW EXCLUSIVE MODE');
      await client.query(
        `CREATE TABLE integration.${name} (LIKE integration.outbox INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
      );
      const moved = await client.query(
        `WITH moved AS (
           DELETE FROM integration.outbox_default WHERE occurred_at >= $1 AND occurred_at < $2 RETURNING *
         )
         INSERT INTO integration.${name} SELECT * FROM moved`,
        [from, to],
      );
      await client.query(
        `ALTER TABLE integration.outbox ATTACH PARTITION integration.${name} FOR VALUES FROM ('${from.toISOString()}') TO ('${to.toISOString()}')`,
      );
      report.created.push(name);
      report.movedFromDefault += moved.rowCount ?? 0;
    });
  }

  const cutoff = new Date(today.getTime() - RETENTION_DAYS * DAY_MS);
  const { rows } = await db.pool.query<{ name: string }>(
    `SELECT c.relname AS name
       FROM pg_inherits i
       JOIN pg_class c ON c.oid = i.inhrelid
       JOIN pg_class p ON p.oid = i.inhparent
       JOIN pg_namespace n ON n.oid = p.relnamespace
      WHERE n.nspname = 'integration' AND p.relname = 'outbox'`,
  );
  for (const { name } of rows) {
    const m = NAME_RE.exec(name);
    if (!m) continue;
    const end = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + DAY_MS);
    if (end > cutoff) continue;
    await db.asOwner(async (client) => {
      const pending = await client.query(`SELECT 1 FROM integration.${name} WHERE published_at IS NULL LIMIT 1`);
      if (pending.rowCount) {
        logger.warn({ partition: name }, 'old outbox partition still has unpublished rows; kept');
        return;
      }
      await client.query(`DROP TABLE integration.${name}`);
      report.dropped.push(name);
    });
  }

  if (report.created.length || report.dropped.length) logger.info(report, 'outbox partitions maintained');
  return report;
}
