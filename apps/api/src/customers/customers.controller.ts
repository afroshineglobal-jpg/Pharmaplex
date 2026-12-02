import { joinName } from '@pharmaplex/domain';
import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  adjustPointsSchema, createCustomerSchema, loyaltySettingsSchema, updateCustomerSchema,
  type AdjustPointsRequest, type CreateCustomerRequest, type CustomerDetailDto, type CustomerDto, type CustomerLookupDto,
  type LoyaltySettingsDto, type TillLoyaltyDto, type UpdateCustomerRequest,
} from '@pharmaplex/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Can } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { lagosToday } from '../stock/lagos-date';
import {
  customerDto, customerStats, phoneOrThrow, prescriptionDtos, prescriptionInclude, loyaltyRules, pointsBalance, rulesDto,
  tillCodeDto,
} from './customers.lib';

const searchPipe = new ZodPipe(z.string().trim().max(60).optional());

/** Customers known by phone number, their history and their loyalty points. */
@Controller()
export class CustomersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('customers')
  @Can('customers.serve')
  list(@Auth() auth: AuthContext, @Query('search', searchPipe) search?: string): Promise<CustomerDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const q = (search ?? '').trim();
      const digits = q.replace(/\D/g, '');
      const where = !q ? {} : digits.length >= 4
        // 0803… and +234803… both match, so search on the last digits typed after any leading 0.
        ? { phone: { contains: digits.replace(/^0/, '').replace(/^234/, '') } }
        : { fullName: { contains: q, mode: 'insensitive' as const } };
      const rows = await tx.customer.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
      const stats = await customerStats(tx, rows.map((r) => r.id));
      return rows.map((r) => customerDto(r, stats.get(r.id)));
    });
  }

  /** For the till: who has this phone number, with their points and prescriptions still valid today. Null if nobody. */
  @Get('customers/lookup')
  @Can('customers.serve')
  lookup(@Auth() auth: AuthContext, @Query('phone', new ZodPipe(z.string().max(30))) phoneText: string): Promise<CustomerLookupDto | null> {
    const phone = phoneOrThrow(phoneText);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const c = await tx.customer.findUnique({ where: { tenantId_phone: { tenantId: auth.tenantId, phone } } });
      if (!c) return null;
      const stats = await customerStats(tx, [c.id]);
      const rx = await tx.prescription.findMany({
        where: { customerId: c.id, validUntil: { gte: new Date(`${lagosToday()}T00:00:00Z`) } },
        include: prescriptionInclude, orderBy: { createdAt: 'desc' },
      });
      return { ...customerDto(c, stats.get(c.id)), prescriptions: await prescriptionDtos(tx, rx) };
    });
  }

  @Post('customers')
  @Can('customers.serve')
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(createCustomerSchema)) body: CreateCustomerRequest): Promise<CustomerDto> {
    const phone = phoneOrThrow(body.phone);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const existing = await tx.customer.findUnique({ where: { tenantId_phone: { tenantId: auth.tenantId, phone } } });
      if (existing) throw new ConflictException(`${existing.fullName} already has this phone number`);
      const c = await tx.customer.create({
        data: {
          tenantId: auth.tenantId,
          phone,
          // First and last name win; the database keeps full_name in step either way.
          fullName: body.firstName ? joinName(body.firstName, body.lastName ?? '') : body.fullName!,
          ...(body.firstName ? { firstName: body.firstName, lastName: body.lastName ?? '' } : {}),
          email: body.email || null,
          firstLocationId: auth.locationId,
        },
      });
      return customerDto(c);
    });
  }

  @Patch('customers/:id')
  @Can('customers.edit')
  update(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateCustomerSchema)) body: UpdateCustomerRequest): Promise<CustomerDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (!(await tx.customer.findUnique({ where: { id } }))) throw new NotFoundException('Customer not found');
      const c = await tx.customer.update({
        where: { id },
        data: {
          ...(body.fullName && !body.firstName ? { fullName: body.fullName } : {}),
          ...(body.firstName ? { firstName: body.firstName, lastName: body.lastName ?? '' } : {}),
          ...(body.email !== undefined ? { email: body.email || null } : {}),
        },
      });
      return customerDto(c, (await customerStats(tx, [id])).get(id));
    });
  }

  @Get('customers/:id')
  @Can('customers.serve')
  detail(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<CustomerDetailDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const c = await tx.customer.findUnique({ where: { id }, include: { firstLocation: true } });
      if (!c) throw new NotFoundException('Customer not found');
      const stats = await customerStats(tx, [id]);
      const sales = await tx.sale.findMany({
        where: { customerId: id }, orderBy: { soldAt: 'desc' }, take: 100,
        include: { location: true, cashier: true, payments: true, discount: { include: { code: true } }, lines: { include: { product: true, batch: true } } },
      });
      const rx = await tx.prescription.findMany({ where: { customerId: id }, include: prescriptionInclude, orderBy: { createdAt: 'desc' } });
      const points = await tx.loyaltyEntry.findMany({ where: { customerId: id }, include: { sale: true, createdBy: true }, orderBy: { createdAt: 'desc' }, take: 200 });
      return {
        ...customerDto(c, stats.get(id)),
        firstLocationName: c.firstLocation?.name ?? null,
        sales: sales.map((s) => ({
          id: s.id, number: s.number, shiftId: s.shiftId, madeOffline: s.madeOffline, source: s.source, locationId: s.locationId,
          locationName: s.location.name, cashierName: s.cashier.fullName, soldAt: s.soldAt.toISOString(), itemCount: s.lines.length,
          totalKobo: s.totalKobo.toString(), methods: [...new Set(s.payments.map((p) => p.method))],
          customer: { id: c.id, phone: c.phone, fullName: c.fullName },
          lines: s.lines.map((l) => ({
            productId: l.productId, productName: l.product.name, quantity: l.quantity, unitName: l.product.unitName, packSize: l.product.packSize,
            batchNumber: l.batch?.batchNumber ?? null, prescriptionOnly: l.product.prescriptionOnly,
            prescriptionBypassed: l.prescriptionBypassed, bypassReason: l.bypassReason,
          })),
          discountKobo: s.discountKobo.toString(), pointsKobo: s.pointsKobo.toString(), pointsEarned: s.pointsEarned, pointsRedeemed: s.pointsRedeemed,
          discountCode: s.discount?.code.code ?? null,
        })),
        prescriptions: await prescriptionDtos(tx, rx),
        points: points.map((p) => ({
          id: p.id, kind: p.kind, points: p.points, note: p.note, saleId: p.saleId, saleNumber: p.sale?.number ?? null,
          byName: p.createdBy.fullName, at: p.createdAt.toISOString(),
        })),
      };
    });
  }

  /** The owner gives or takes back points by hand, with a reason. */
  @Post('customers/:id/points')
  @Can('loyalty.manage')
  adjust(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(adjustPointsSchema)) body: AdjustPointsRequest) {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${id}::uuid FOR UPDATE`;
      if (!(await tx.customer.findUnique({ where: { id } }))) throw new NotFoundException('Customer not found');
      const balance = await pointsBalance(tx, id);
      if (balance + body.points < 0) throw new ConflictException(`The customer has only ${balance} points`);
      await tx.loyaltyEntry.create({ data: { tenantId: auth.tenantId, customerId: id, kind: 'ADJUST', points: body.points, note: body.note, createdById: auth.userId } });
      return { pointsBalance: balance + body.points };
    });
  }

  @Get('loyalty/settings')
  settings(@Auth() auth: AuthContext): Promise<LoyaltySettingsDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => rulesDto(await loyaltyRules(tx)));
  }

  @Put('loyalty/settings')
  @Can('loyalty.manage')
  saveSettings(@Auth() auth: AuthContext, @Body(new ZodPipe(loyaltySettingsSchema)) body: LoyaltySettingsDto): Promise<LoyaltySettingsDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const data = {
        earnEveryKobo: BigInt(body.earnEveryKobo), pointValueKobo: BigInt(body.pointValueKobo),
        minRedeemPoints: body.minRedeemPoints, prescriptionItemsEligible: body.prescriptionItemsEligible,
      };
      await tx.loyaltySettings.upsert({ where: { tenantId: auth.tenantId }, create: { tenantId: auth.tenantId, ...data }, update: data });
      return rulesDto(await loyaltyRules(tx));
    });
  }

  /** Loyalty rules and the codes usable at a branch, for the till to keep for when it is offline. */
  @Get('till/loyalty')
  @Can('customers.serve')
  tillLoyalty(@Auth() auth: AuthContext, @Query('locationId', ParseUUIDPipe) locationId: string): Promise<TillLoyaltyDto> {
    const today = new Date(`${lagosToday()}T00:00:00Z`);
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const codes = await tx.discountCode.findMany({
        where: {
          active: true,
          OR: [{ endsOn: null }, { endsOn: { gte: today } }],
          AND: [{ OR: [{ locationIds: { isEmpty: true } }, { locationIds: { has: locationId } }] }],
        },
        orderBy: { code: 'asc' }, take: 2000,
      });
      return { ...rulesDto(await loyaltyRules(tx)), codes: codes.map(tillCodeDto) };
    });
  }
}
