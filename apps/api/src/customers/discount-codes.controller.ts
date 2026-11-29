import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  bulkDiscountCodesSchema, discountCodeSchema, updateDiscountCodeSchema,
  type DiscountCheckDto, type DiscountCodeDto, type UpdateDiscountCodeRequest,
} from '@pharmaplex/contracts';
import { codeProblem } from '@pharmaplex/domain';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { lagosToday } from '../stock/lagos-date';
import { codeRule, codeUses, limitProblem, phoneOrThrow, SERVES_CUSTOMERS, tillCodeDto } from './customers.lib';

type NewCode = z.output<typeof discountCodeSchema>;

const toDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null);

/** Discount codes the owner makes, one at a time or from a CSV file. */
@Controller()
export class DiscountCodesController {
  constructor(private readonly prisma: PrismaService) {}

  private data(auth: AuthContext, c: NewCode) {
    return {
      tenantId: auth.tenantId, code: c.code, description: c.description ?? null, kind: c.kind,
      percentBps: c.kind === 'PERCENT' ? c.percentBps! : null,
      amountKobo: c.kind === 'FIXED' ? BigInt(c.amountKobo!) : null,
      maxDiscountKobo: c.kind === 'PERCENT' && c.maxDiscountKobo ? BigInt(c.maxDiscountKobo) : null,
      minSpendKobo: BigInt(c.minSpendKobo), startsOn: toDate(c.startsOn), endsOn: toDate(c.endsOn),
      maxUses: c.maxUses ?? null, maxUsesPerCustomer: c.maxUsesPerCustomer ?? null,
      locationIds: [...new Set(c.locationIds)], productIds: [...new Set(c.productIds)], createdById: auth.userId,
    };
  }

  private async assertKnown(tx: TenantTx, codes: NewCode[]) {
    const locs = [...new Set(codes.flatMap((c) => c.locationIds))];
    if (locs.length && (await tx.location.count({ where: { id: { in: locs } } })) !== locs.length) throw new BadRequestException('One of the branches was not found');
    const prods = [...new Set(codes.flatMap((c) => c.productIds))];
    if (prods.length && (await tx.product.count({ where: { id: { in: prods } } })) !== prods.length) throw new BadRequestException('One of the products was not found');
  }

  private async list(tx: TenantTx, where: { id?: { in: string[] } } = {}): Promise<DiscountCodeDto[]> {
    const rows = await tx.discountCode.findMany({ where, include: { createdBy: true }, orderBy: { createdAt: 'desc' }, take: 2000 });
    const ids = rows.map((r) => r.id);
    const uses = ids.length ? await tx.$queryRaw<{ code_id: string; n: bigint; v: bigint }[]>`
      SELECT code_id, COUNT(*) AS n, SUM(discount_kobo)::bigint AS v FROM discount_redemptions WHERE code_id = ANY(${ids}::uuid[]) GROUP BY 1` : [];
    const byCode = new Map(uses.map((u) => [u.code_id, u]));
    return rows.map((r) => ({
      ...tillCodeDto(r), active: r.active, maxUses: r.maxUses, uses: Number(byCode.get(r.id)?.n ?? 0),
      discountGivenKobo: (byCode.get(r.id)?.v ?? 0n).toString(), createdAt: r.createdAt.toISOString(), createdByName: r.createdBy.fullName,
    }));
  }

  @Get('discount-codes')
  @Roles('OWNER', 'PHARMACIST')
  all(@Auth() auth: AuthContext): Promise<DiscountCodeDto[]> {
    return this.prisma.withTenant(auth.tenantId, (tx) => this.list(tx));
  }

  @Post('discount-codes')
  @Roles('OWNER')
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(discountCodeSchema)) body: NewCode): Promise<DiscountCodeDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await this.assertKnown(tx, [body]);
      if (await tx.discountCode.findUnique({ where: { tenantId_code: { tenantId: auth.tenantId, code: body.code } } })) {
        throw new ConflictException(`${body.code} already exists`);
      }
      const c = await tx.discountCode.create({ data: this.data(auth, body) });
      return (await this.list(tx, { id: { in: [c.id] } }))[0]!;
    });
  }

  /** Many codes at once, from a CSV file the web page has read. All are added, or none. */
  @Post('discount-codes/bulk')
  @Roles('OWNER')
  bulk(@Auth() auth: AuthContext, @Body(new ZodPipe(bulkDiscountCodesSchema)) body: { codes: NewCode[] }): Promise<{ created: number }> {
    const seen = new Set<string>();
    const repeated = body.codes.filter((c) => (seen.has(c.code) ? true : (seen.add(c.code), false))).map((c) => c.code);
    if (repeated.length) throw new BadRequestException(`These codes are in the file more than once: ${[...new Set(repeated)].join(', ')}`);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await this.assertKnown(tx, body.codes);
      const taken = await tx.discountCode.findMany({ where: { code: { in: body.codes.map((c) => c.code) } }, select: { code: true } });
      if (taken.length) throw new ConflictException(`These codes already exist: ${taken.map((t) => t.code).join(', ')}`);
      await tx.discountCode.createMany({ data: body.codes.map((c) => this.data(auth, c)) });
      return { created: body.codes.length };
    });
  }

  @Patch('discount-codes/:id')
  @Roles('OWNER')
  update(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateDiscountCodeSchema)) body: UpdateDiscountCodeRequest): Promise<DiscountCodeDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const c = await tx.discountCode.findUnique({ where: { id } });
      if (!c) throw new NotFoundException('Code not found');
      const endsOn = body.endsOn === undefined ? undefined : toDate(body.endsOn);
      if (endsOn && c.startsOn && endsOn < c.startsOn) throw new BadRequestException('The end date is before the start date');
      await tx.discountCode.update({ where: { id }, data: { ...(body.active !== undefined ? { active: body.active } : {}), ...(endsOn !== undefined ? { endsOn } : {}) } });
      return (await this.list(tx, { id: { in: [id] } }))[0]!;
    });
  }

  /** Can this code be used now, at this branch, by this customer? The till asks before applying a code with limits. */
  @Get('discount-codes/check')
  @Roles(...SERVES_CUSTOMERS)
  check(
    @Auth() auth: AuthContext,
    @Query('code', new ZodPipe(z.string().trim().min(1).max(40))) text: string,
    @Query('locationId', ParseUUIDPipe) locationId: string,
    @Query('phone', new ZodPipe(z.string().max(30).optional())) phone?: string,
  ): Promise<DiscountCheckDto> {
    const code = text.toUpperCase();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const c = await tx.discountCode.findUnique({ where: { tenantId_code: { tenantId: auth.tenantId, code } } });
      if (!c || !c.active) return { ok: false, problem: `${code} is not a code we know`, code: null, usesLeft: null };
      const customer = phone ? await tx.customer.findUnique({ where: { tenantId_phone: { tenantId: auth.tenantId, phone: phoneOrThrow(phone) } } }) : null;
      const uses = await codeUses(tx, c.id, customer?.id ?? null);
      const problem = codeProblem(codeRule(c), { date: lagosToday(), locationId })
        ?? (c.maxUsesPerCustomer !== null && !phone ? `${c.code} needs the customer’s phone number` : limitProblem(c, uses, customer?.id ?? (phone ? 'new' : null)));
      return { ok: !problem, problem, code: tillCodeDto(c), usesLeft: c.maxUses !== null ? Math.max(0, c.maxUses - uses.all) : null };
    });
  }
}
