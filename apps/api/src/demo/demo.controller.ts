import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, Inject, Post } from '@nestjs/common';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Can } from '../auth/decorators';
import { APP_CONFIG, type AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_TENANT_SLUG } from '../seed/seed-demo';
import { resetDemo } from '../seed/reset-demo';

@Controller('demo')
export class DemoController {
  constructor(private readonly prisma: PrismaService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** Start the demo again from fresh data. Only the demo company's owner can, and only for the demo company. */
  @Post('reset')
  @HttpCode(200)
  @Can('demo.reset')
  async reset(@Auth() auth: AuthContext, @Body() body: { confirm?: string }) {
    if (!this.config.demoEnabled) throw new ForbiddenException('The demo is turned off on this server');
    const tenant = await this.prisma.tenant.findUnique({ where: { id: auth.tenantId } });
    if (tenant?.slug !== DEMO_TENANT_SLUG) throw new ForbiddenException('Only the demo company can be reset');
    if (body?.confirm !== 'RESET') throw new BadRequestException('Type RESET to confirm');
    await resetDemo(this.prisma, this.config.demoPassword);
    return { ok: true };
  }
}
