import { Controller, Get, HttpCode, Inject, OnModuleDestroy, Res, VERSION_NEUTRAL } from '@nestjs/common';
import type { Readiness } from '@pharmaplex/contracts';
import type { FastifyReply } from 'fastify';
import Redis from 'ioredis';
import { Public } from '../../auth/decorators';
import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';

const CHECK_TIMEOUT_MS = 2_000;

const withTimeout = <T>(work: Promise<T>) =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS)),
  ]);

/**
 * Container probes, served outside the /api prefix:
 * - GET /health/live: the process is running (Docker restarts it if not).
 * - GET /health/ready: it can serve traffic (database and Redis reachable); 503 if not.
 * MinIO joins the readiness checks when storage arrives in P0.
 * The existing GET /api/health stays as it is for the current deploy.
 */
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class ProbesController implements OnModuleDestroy {
  private readonly redis: Redis | null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.redis = config.redisUrl
      ? new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false })
      : null;
  }

  @Public()
  @Get('live')
  @HttpCode(200)
  live() {
    return { status: 'live' };
  }

  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) reply: FastifyReply): Promise<Readiness> {
    const database = await withTimeout(this.prisma.$queryRaw`SELECT 1`)
      .then(() => 'up' as const)
      .catch(() => 'down' as const);
    let redis: 'up' | 'down' | 'not_configured' = 'not_configured';
    if (this.redis) {
      if (this.redis.status === 'wait' || this.redis.status === 'end')
        await this.redis.connect().catch(() => undefined);
      redis = await withTimeout(this.redis.ping())
        .then(() => 'up' as const)
        .catch(() => 'down' as const);
    }
    const ok = database === 'up' && redis !== 'down';
    void reply.status(ok ? 200 : 503);
    return { status: ok ? 'ready' : 'not_ready', checks: { database, redis } };
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }
}
