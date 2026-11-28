import { Controller, Get } from '@nestjs/common';
import type { DashboardSummary } from '@pharmaplex/contracts';
import type { AuthContext } from '../auth/auth.types';
import { Auth } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  summary(@Auth() auth: AuthContext): Promise<DashboardSummary> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const [tenant, locations, productCount, userCount] = await Promise.all([
        tx.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } }),
        tx.location.findMany({ orderBy: [{ kind: 'desc' }, { name: 'asc' }] }),
        tx.product.count({ where: { active: true } }),
        tx.user.count({ where: { active: true } }),
      ]);
      return {
        tenantName: tenant.name,
        locations: locations.map((l) => ({ id: l.id, name: l.name, kind: l.kind, city: l.city })),
        productCount,
        userCount,
      };
    });
  }
}
