import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { ShopCustomer, ShopInfo, ShopProduct, ShopProfile, ShopSession, ShopVerify } from '@pharmaplex/contracts';
import { PRESCRIPTION_MAX_BYTES, PRESCRIPTION_MIME, shopProfileSchema, shopVerifySchema } from '@pharmaplex/contracts';
import { isListed, joinName, needsPrescription } from '@pharmaplex/domain';
import { uuidv7 } from '@pharmaplex/platform';
import { AppError } from '../../platform/http/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { channelPrices } from '../commerce/catalogue.service';
import { sniffMime } from '../../customers/prescriptions.controller';
import { PartyService } from '../commerce/party.service';
import { imageIdsFor } from '../commerce/product-images.service';

const SESSION_DAYS = 30;

export interface ShopCaller {
  tenantId: string;
  customerId: string;
}

/**
 * The online shop's public side (P6, ADR 0015): the catalogue as listed for
 * retail, signing in with a one-time code, the shopper's profile, and
 * prescription uploads. Shopper tokens carry aud "shop" and never open staff
 * routes.
 */
@Injectable()
export class ShopService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly party: PartyService,
  ) {}

  async tenant(slug: string) {
    const t = await this.prisma.tenant.findUnique({ where: { slug } });
    if (!t) throw AppError.notFound('Shop not found');
    return t;
  }

  /** The signed-in shopper, from the Authorization header; the token must be for this shop. */
  async caller(slug: string, authorization: string | undefined): Promise<ShopCaller> {
    const [scheme, token] = (authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw AppError.unauthorized('Sign in to continue');
    let claims: { sub: string; tid: string };
    try {
      claims = await this.jwt.verifyAsync(token, { audience: 'shop' });
    } catch {
      throw AppError.unauthorized('Your session has ended. Sign in again');
    }
    const t = await this.tenant(slug);
    if (claims.tid !== t.id) throw AppError.unauthorized('Sign in to continue');
    return { tenantId: t.id, customerId: claims.sub };
  }

  async info(slug: string): Promise<ShopInfo> {
    const t = await this.tenant(slug);
    return this.prisma.withTenant(t.id, async (tx) => {
      const [branches, categories, accounts] = await Promise.all([
        tx.location.findMany({ where: { kind: 'BRANCH', active: true }, orderBy: { name: 'asc' } }),
        tx.product.findMany({
          where: { active: true, visibleOnline: true, salesChannel: { in: ['RETAIL', 'BOTH'] } },
          distinct: ['category'],
          select: { category: true },
          orderBy: { category: 'asc' },
        }),
        tx.paymentProviderAccount.findMany({
          where: { active: true },
          orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
        }),
      ]);
      return {
        tenant: t.slug,
        name: t.name,
        currency: t.currency,
        taxName: t.taxName,
        taxRateBps: t.taxRateBps,
        rxMode: t.onlineRxMode,
        phone: t.phone,
        categories: categories.map((c) => c.category),
        branches: branches.map((b) => ({
          id: b.id,
          name: b.name,
          city: b.city,
          address: b.address,
          phone: b.phone,
          openingHours: b.openingHours,
          geoLat: b.geoLat?.toNumber() ?? null,
          geoLng: b.geoLng?.toNumber() ?? null,
        })),
        payment: accounts.map((a) => ({
          accountId: a.id,
          label: a.displayName,
          provider: a.provider,
          instructions: a.provider === 'MANUAL' ? ((a.settings as Record<string, string>).instructions ?? null) : null,
        })),
      };
    });
  }

  async catalogue(slug: string, filter: { q?: string; category?: string; ids?: string[] }): Promise<ShopProduct[]> {
    const t = await this.tenant(slug);
    return this.prisma.withTenant(t.id, async (tx) => {
      const q = filter.q?.trim();
      const rows = await tx.product.findMany({
        where: {
          active: true,
          visibleOnline: true,
          salesChannel: { in: ['RETAIL', 'BOTH'] },
          ...(filter.ids ? { id: { in: filter.ids } } : {}),
          ...(filter.category ? { category: filter.category } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { genericName: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { name: 'asc' },
        take: filter.ids ? 100 : 60,
      });
      const listed = rows.filter((p) => isListed(p, 'RETAIL'));
      const ids = listed.map((p) => p.id);
      const [prices, stock] = await Promise.all([
        channelPrices(tx, 'RETAIL', ids),
        // A pack can be sold somewhere: on hand in unexpired batches at a branch, less what is held.
        tx.$queryRaw<{ product_id: string; pack_size: number; best: bigint }[]>`
          SELECT p.id::text AS product_id, p.pack_size, COALESCE(MAX(per.avail), 0)::bigint AS best
          FROM products p
          LEFT JOIN LATERAL (
            SELECT l.location_id,
              SUM(l.quantity) - COALESCE((
                SELECT SUM(rl.quantity) FROM inventory.reservation_lines rl
                JOIN inventory.stock_reservations r ON r.id = rl.reservation_id
                WHERE rl.product_id = p.id AND r.location_id = l.location_id
                  AND (r.state = 'FIRM' OR (r.state = 'HELD' AND r.expires_at > now()))), 0) AS avail
            FROM stock_levels l
            JOIN batches b ON b.id = l.batch_id
            JOIN locations loc ON loc.id = l.location_id AND loc.kind = 'BRANCH' AND loc.active
            WHERE l.product_id = p.id AND b.expiry_date > current_date
            GROUP BY l.location_id) per ON true
          WHERE p.id = ANY(${ids}::uuid[])
          GROUP BY p.id, p.pack_size`,
      ]);
      const price = new Map(prices.map((p) => [p.productId, p.packPriceKobo]));
      const images = await imageIdsFor(tx, ids);
      const inStock = new Map(stock.map((s) => [s.product_id, Number(s.best) >= Math.max(s.pack_size, 1)]));
      return listed.map((p) => ({
        id: p.id,
        name: p.name,
        genericName: p.genericName,
        strength: p.strength,
        dosageForm: p.dosageForm,
        category: p.category,
        manufacturer: p.manufacturer,
        unitName: p.unitName,
        packSize: p.packSize,
        packPriceKobo: price.get(p.id) ?? p.packPriceKobo.toString(),
        drugClass: p.drugClass,
        needsPrescription: needsPrescription(p.drugClass),
        inStock: inStock.get(p.id) ?? false,
        description: p.description,
        uses: p.uses,
        imageIds: images.get(p.id) ?? [],
      }));
    });
  }

  async product(slug: string, id: string): Promise<ShopProduct> {
    const [p] = await this.catalogue(slug, { ids: [id] });
    if (!p) throw AppError.notFound('This product is not sold online');
    return p;
  }

  // Signing in

  requestCode(slug: string, phone: string, ip: string | null) {
    return this.party.requestOtp({ tenant: slug, phone, purpose: 'SIGN_IN' }, ip);
  }

  /** A correct code signs the shopper in; a phone number seen for the first time needs a first name. */
  async verify(slug: string, raw: ShopVerify): Promise<ShopSession | { needsName: true }> {
    const input = shopVerifySchema.parse(raw);
    const t = await this.tenant(slug);
    // Check first whether this phone is new, without using up the code.
    const ch = await this.prisma.withTenant(t.id, (tx) =>
      tx.otpChallenge.findUnique({ where: { id: input.challengeId } }),
    );
    const existing = ch
      ? await this.prisma.withTenant(t.id, (tx) =>
          tx.customer.findUnique({ where: { tenantId_phone: { tenantId: t.id, phone: ch.phone } } }),
        )
      : null;
    if (ch && !existing && !input.firstName) return { needsName: true };

    const ok = await this.party.verifyOtp({ tenant: slug, challengeId: input.challengeId, code: input.code });
    const customer = await this.prisma.withTenant(t.id, async (tx) => {
      if (ok.customerId) return tx.customer.findUniqueOrThrow({ where: { id: ok.customerId } });
      const created = await tx.customer.create({
        data: {
          tenantId: t.id,
          phone: ok.phone,
          fullName: joinName(input.firstName!, input.lastName ?? ''),
          firstName: input.firstName!,
          lastName: input.lastName ?? '',
          email: input.email ?? null,
        },
      });
      const now = new Date();
      await tx.channelIdentity.create({
        data: {
          tenantId: t.id,
          customerId: created.id,
          kind: 'PHONE_OTP',
          login: ok.phone,
          verifiedAt: now,
          lastSignInAt: now,
        },
      });
      return created;
    });
    const token = await this.jwt.signAsync(
      { sub: customer.id, tid: t.id, kind: 'customer' },
      { audience: 'shop', expiresIn: `${SESSION_DAYS}d` },
    );
    return {
      token,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
      customer: customerDto(customer),
    };
  }

  me(c: ShopCaller): Promise<ShopCustomer> {
    return this.prisma.withTenant(c.tenantId, async (tx) =>
      customerDto(await tx.customer.findUniqueOrThrow({ where: { id: c.customerId } })),
    );
  }

  updateProfile(c: ShopCaller, raw: ShopProfile): Promise<ShopCustomer> {
    const p = shopProfileSchema.parse(raw);
    return this.prisma.withTenant(c.tenantId, async (tx) =>
      customerDto(
        await tx.customer.update({
          where: { id: c.customerId },
          data: { firstName: p.firstName, lastName: p.lastName ?? '', email: p.email ?? null },
        }),
      ),
    );
  }

  async upload(c: ShopCaller, mime: string | undefined, body: Buffer | undefined): Promise<{ id: string }> {
    if (!mime || !(PRESCRIPTION_MIME as readonly string[]).includes(mime)) {
      throw AppError.badRequest('Send a photo (JPEG, PNG, WebP) or a PDF of the prescription');
    }
    if (!body?.length) throw AppError.badRequest('The file is empty');
    // The bytes must really be the kind of file they claim to be.
    if (sniffMime(body) !== mime) throw AppError.badRequest('That file is not a readable photo or PDF');
    if (body.length > PRESCRIPTION_MAX_BYTES)
      throw new AppError('PAYLOAD_TOO_LARGE', 413, 'The file is larger than 10 MB');
    const id = uuidv7();
    await this.prisma.withTenant(c.tenantId, (tx) =>
      tx.prescriptionUpload.create({
        data: {
          id,
          tenantId: c.tenantId,
          customerId: c.customerId,
          mime,
          sizeBytes: body.length,
          data: new Uint8Array(body),
        },
      }),
    );
    return { id };
  }
}

const customerDto = (c: {
  id: string;
  phone: string;
  firstName: string;
  lastName: string;
  email: string | null;
}): ShopCustomer => ({
  id: c.id,
  phone: c.phone,
  firstName: c.firstName,
  lastName: c.lastName,
  email: c.email,
});
