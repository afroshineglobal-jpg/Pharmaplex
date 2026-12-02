import { splitName } from '@pharmaplex/domain';
import { BadRequestException } from '@nestjs/common';
import type { CustomerDto, CustomerRef, LoyaltySettingsDto, PrescriptionDto, TillDiscountCodeDto } from '@pharmaplex/contracts';
import { DEFAULT_LOYALTY, normalisePhone, type DiscountCodeRule, type LoyaltyRules } from '@pharmaplex/domain';
import type { Prisma } from '@pharmaplex/db';
import type { TenantTx } from '../prisma/prisma.service';
import { toIsoDate } from '../stock/lagos-date';

/** People who serve customers at the counter. */
export const SERVES_CUSTOMERS = ['OWNER', 'PHARMACIST', 'CASHIER'] as const;
/** People who may see prescription images: everyone who serves customers. */
export const SEES_PRESCRIPTIONS = SERVES_CUSTOMERS;

export function phoneOrThrow(text: string): string {
  const phone = normalisePhone(text);
  if (!phone) throw new BadRequestException('That is not a phone number we can use. Write it like 0803 123 4567');
  return phone;
}

export async function loyaltyRules(tx: TenantTx): Promise<LoyaltyRules> {
  const s = await tx.loyaltySettings.findFirst();
  return s
    ? { earnEveryKobo: s.earnEveryKobo, pointValueKobo: s.pointValueKobo, minRedeemPoints: s.minRedeemPoints, prescriptionItemsEligible: s.prescriptionItemsEligible }
    : DEFAULT_LOYALTY;
}

export const rulesDto = (r: LoyaltyRules): LoyaltySettingsDto => ({
  earnEveryKobo: r.earnEveryKobo.toString(), pointValueKobo: r.pointValueKobo.toString(),
  minRedeemPoints: r.minRedeemPoints, prescriptionItemsEligible: r.prescriptionItemsEligible,
});

export async function pointsBalance(tx: TenantTx, customerId: string): Promise<number> {
  const [row] = await tx.$queryRaw<{ b: bigint | null }[]>`SELECT SUM(points)::bigint AS b FROM loyalty_entries WHERE customer_id = ${customerId}::uuid`;
  return Number(row?.b ?? 0);
}

/**
 * The customer with this phone number, made now if the number is new (then a
 * name is needed). An existing customer keeps the name already on file.
 */
export async function findOrCreateCustomer(tx: TenantTx, tenantId: string, ref: CustomerRef, locationId: string) {
  const phone = phoneOrThrow(ref.phone);
  const existing = await tx.customer.findUnique({ where: { tenantId_phone: { tenantId, phone } } });
  if (existing) return existing;
  if (!ref.fullName) throw new BadRequestException('This phone number is new: add the customer’s name to sign them up');
  // Two tills signing up the same number at once: the second one finds the first one's row.
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO customers (id, tenant_id, phone, full_name, first_location_id)
    VALUES (gen_random_uuid(), ${tenantId}::uuid, ${phone}, ${ref.fullName}, ${locationId}::uuid)
    ON CONFLICT (tenant_id, phone) DO UPDATE SET phone = EXCLUDED.phone
    RETURNING id`;
  return tx.customer.findUniqueOrThrow({ where: { id: row!.id } });
}

/** Visits, spend, last visit and points for a set of customers. */
export async function customerStats(tx: TenantTx, ids: string[]) {
  if (!ids.length) return new Map<string, { visits: number; spent: bigint; last: Date | null; points: number }>();
  const sales = await tx.$queryRaw<{ customer_id: string; n: bigint; v: bigint; last: Date }[]>`
    SELECT customer_id, COUNT(*) AS n, SUM(total_kobo)::bigint AS v, MAX(sold_at) AS last
    FROM sales WHERE customer_id = ANY(${ids}::uuid[]) GROUP BY 1`;
  const points = await tx.$queryRaw<{ customer_id: string; b: bigint }[]>`
    SELECT customer_id, SUM(points)::bigint AS b FROM loyalty_entries WHERE customer_id = ANY(${ids}::uuid[]) GROUP BY 1`;
  const out = new Map(ids.map((id) => [id, { visits: 0, spent: 0n, last: null as Date | null, points: 0 }]));
  for (const s of sales) Object.assign(out.get(s.customer_id)!, { visits: Number(s.n), spent: s.v, last: s.last });
  for (const p of points) out.get(p.customer_id)!.points = Number(p.b);
  return out;
}

type CustomerRow = {
  id: string;
  phone: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  email: string | null;
  createdAt: Date;
};
export function customerDto(c: CustomerRow, stats?: { visits: number; spent: bigint; last: Date | null; points: number }): CustomerDto {
  return {
    id: c.id, phone: c.phone, fullName: c.fullName,
    ...(c.firstName !== undefined ? { firstName: c.firstName, lastName: c.lastName ?? '' } : splitName(c.fullName)),
    email: c.email, createdAt: c.createdAt.toISOString(),
    pointsBalance: stats?.points ?? 0, visits: stats?.visits ?? 0, spentKobo: (stats?.spent ?? 0n).toString(),
    lastVisit: stats?.last?.toISOString() ?? null,
  };
}

export const prescriptionInclude = {
  approvedBy: true, recordedBy: true, location: true,
} satisfies Prisma.PrescriptionInclude;
type RxRow = Prisma.PrescriptionGetPayload<{ include: typeof prescriptionInclude }>;

export async function prescriptionDtos(tx: TenantTx, rows: RxRow[]): Promise<PrescriptionDto[]> {
  const productIds = [...new Set(rows.flatMap((r) => r.productIds))];
  const products = productIds.length ? await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } }) : [];
  const name = new Map(products.map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    id: r.id, kind: r.kind, prescriber: r.prescriber, facility: r.facility,
    issuedOn: r.issuedOn ? toIsoDate(r.issuedOn) : null, validUntil: toIsoDate(r.validUntil),
    productIds: r.productIds, productNames: r.productIds.map((id) => name.get(id) ?? 'Product'),
    overrideReason: r.overrideReason, approvedByName: r.approvedBy.fullName, recordedByName: r.recordedBy.fullName,
    locationName: r.location.name, hasFile: r.fileMime !== null, fileMime: r.fileMime, createdAt: r.createdAt.toISOString(),
  }));
}

type CodeRow = {
  id: string; code: string; description: string | null; kind: 'PERCENT' | 'FIXED'; percentBps: number | null; amountKobo: bigint | null;
  maxDiscountKobo: bigint | null; minSpendKobo: bigint; startsOn: Date | null; endsOn: Date | null; locationIds: string[]; productIds: string[];
  maxUses: number | null; maxUsesPerCustomer: number | null;
};

export function codeRule(c: CodeRow): DiscountCodeRule {
  return {
    code: c.code, kind: c.kind, percentBps: c.percentBps, amountKobo: c.amountKobo, maxDiscountKobo: c.maxDiscountKobo,
    minSpendKobo: c.minSpendKobo, startsOn: c.startsOn ? toIsoDate(c.startsOn) : null, endsOn: c.endsOn ? toIsoDate(c.endsOn) : null,
    locationIds: c.locationIds, productIds: c.productIds,
  };
}

export function tillCodeDto(c: CodeRow): TillDiscountCodeDto {
  const r = codeRule(c);
  return {
    id: c.id, code: c.code, description: c.description, kind: c.kind, percentBps: c.percentBps,
    amountKobo: c.amountKobo?.toString() ?? null, maxDiscountKobo: c.maxDiscountKobo?.toString() ?? null,
    minSpendKobo: c.minSpendKobo.toString(), startsOn: r.startsOn, endsOn: r.endsOn, locationIds: c.locationIds, productIds: c.productIds,
    limited: c.maxUses !== null || c.maxUsesPerCustomer !== null, maxUsesPerCustomer: c.maxUsesPerCustomer,
  };
}

/** Uses so far of a code, in all and by one customer. */
export async function codeUses(tx: TenantTx, codeId: string, customerId: string | null) {
  const [row] = await tx.$queryRaw<{ total: bigint; mine: bigint }[]>`
    SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE customer_id = ${customerId}::uuid) AS mine
    FROM discount_redemptions WHERE code_id = ${codeId}::uuid`;
  return { all: Number(row?.total ?? 0), mine: Number(row?.mine ?? 0) };
}

/** Why the limits stop this code being used, or null. */
export function limitProblem(c: CodeRow, uses: { all: number; mine: number }, customerId: string | null): string | null {
  if (c.maxUses !== null && uses.all >= c.maxUses) return `${c.code} has been used up`;
  if (c.maxUsesPerCustomer !== null) {
    if (!customerId) return `${c.code} needs the customer’s phone number`;
    if (uses.mine >= c.maxUsesPerCustomer) return `This customer has already used ${c.code}${c.maxUsesPerCustomer > 1 ? ` ${c.maxUsesPerCustomer} times` : ''}`;
  }
  return null;
}
