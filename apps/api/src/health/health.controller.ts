import { Controller, Get, Inject, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { Public } from '../auth/decorators';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController implements OnModuleDestroy {
  private readonly redis: Redis | null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.redis = config.redisUrl ? new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 }) : null;
  }

  @Public()
  @Get()
  async check() {
    const database = await this.prisma.$queryRaw`SELECT 1`.then(() => 'up' as const).catch(() => 'down' as const);
    let redis: 'up' | 'down' | 'not configured' = 'not configured';
    if (this.redis) {
      redis = await this.redis.ping().then(() => 'up' as const).catch(() => 'down' as const);
    }
    return { status: database === 'up' && redis !== 'down' ? 'ok' : 'degraded', database, redis };
  }

  async onModuleDestroy() {
    this.redis?.disconnect();
  }
}
