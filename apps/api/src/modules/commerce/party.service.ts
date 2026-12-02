import { Inject, Injectable } from '@nestjs/common';
import type { AddressDto, OtpRequested, OtpVerified, RequestOtp, SaveAddress, VerifyOtp } from '@pharmaplex/contracts';
import { saveAddressSchema } from '@pharmaplex/contracts';
import type { TenantTx } from '@pharmaplex/db';
import { normalisePhone } from '@pharmaplex/domain';
import { RequestContext } from '@pharmaplex/platform';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../config';
import { TenantDb } from '../../platform/db/tenant-db';
import { NotifyService } from '../integrations/notify.service';
import { AppError } from '../../platform/http/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { DEMO_TENANT_SLUG } from '../../seed/seed-demo';

const OTP_TTL_MS = 5 * 60_000;
/** Codes one phone may ask for in OTP_WINDOW_MS */
const OTP_MAX_REQUESTS = 3;
const OTP_WINDOW_MS = 10 * 60_000;
const OTP_ATTEMPTS = 5;

/**
 * Parties (ACR-07, party schema): customers' delivery addresses, and
 * one-time codes sent by SMS for sign-up, sign-in, checkout and pickup.
 * Codes go out through the SMS gateways in Settings → Integrations (ADR 0014).
 * Shop sessions built on these come with the retail portal (P6).
 */
@Injectable()
export class PartyService {
  constructor(
    private readonly db: TenantDb,
    private readonly prisma: PrismaService,
    private readonly notify: NotifyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // Addresses

  listAddresses(customerId: string): Promise<AddressDto[]> {
    return this.db.read((tx) => listAddressesIn(tx, customerId));
  }

  addAddress(customerId: string, raw: SaveAddress): Promise<AddressDto> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run((tx) => addAddressIn(tx, tenantId, customerId, raw));
  }

  updateAddress(customerId: string, id: string, raw: SaveAddress): Promise<AddressDto> {
    const a = saveAddressSchema.parse(raw);
    return this.db.run(async (tx) => {
      const found = await tx.address.findFirst({
        where: { id, ownerType: 'CUSTOMER', ownerId: customerId, active: true },
      });
      if (!found) throw AppError.notFound('Address not found');
      if (a.isDefault) await clearDefault(tx, customerId, a.purpose, id);
      const row = await tx.address.update({
        where: { id },
        data: { ...fields(a), isDefault: a.isDefault || (found.isDefault && found.purpose === a.purpose) },
      });
      return addressDto(row);
    });
  }

  /** Addresses are kept for the orders that used them; this hides one. */
  removeAddress(customerId: string, id: string): Promise<void> {
    return this.db.run((tx) => removeAddressIn(tx, customerId, id));
  }

  // One-time codes (public: the shopper is not signed in yet)

  async requestOtp(input: RequestOtp, ip: string | null): Promise<OtpRequested> {
    const tenant = await this.tenantOrThrow(input.tenant);
    const phone = normalisePhone(input.phone);
    if (!phone) throw AppError.badRequest('That is not a phone number we can use');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const challenge = await this.prisma.withTenant(tenant.id, async (tx) => {
      const recent = await tx.otpChallenge.count({
        where: { phone, createdAt: { gt: new Date(Date.now() - OTP_WINDOW_MS) } },
      });
      if (recent >= OTP_MAX_REQUESTS) {
        throw new AppError('RATE_LIMITED', 429, 'Too many codes asked for. Try again in a few minutes');
      }
      const row = await tx.otpChallenge.create({
        data: {
          tenantId: tenant.id,
          phone,
          purpose: input.purpose,
          codeHash: 'pending',
          expiresAt: new Date(Date.now() + OTP_TTL_MS),
          attemptsLeft: OTP_ATTEMPTS,
          requestedIp: ip,
        },
      });
      return tx.otpChallenge.update({ where: { id: row.id }, data: { codeHash: this.hash(row.id, code) } });
    });
    // Sent through the company's SMS gateways (Settings → Integrations). The
    // code itself is never logged: the message log keeps a masked copy.
    const sent = await this.notify.sendSms(
      tenant.id,
      phone,
      `${code} is your ${tenant.name} code. It expires in 5 minutes. Do not share it.`,
      { templateKey: 'otp.code', masked: `****** is your ${tenant.name} code.` },
    );
    // Outside production, and for the demo company while it has no real
    // gateway, the code is also returned so the flow can be tried end to end.
    const echo =
      !this.config.production ||
      (this.config.demoEnabled && tenant.slug === DEMO_TENANT_SLUG && !(await this.notify.canSendSms(tenant.id)));
    if (!sent.sent && !echo) {
      throw new AppError('SMS_UNAVAILABLE', 503, 'We could not send the code just now. Try again in a minute');
    }
    return {
      challengeId: challenge.id,
      expiresAt: challenge.expiresAt.toISOString(),
      ...(echo ? { devCode: code } : {}),
    };
  }

  async verifyOtp(input: VerifyOtp): Promise<OtpVerified> {
    const tenant = await this.tenantOrThrow(input.tenant);
    // The attempt count must survive a wrong code, so the outcome is decided
    // inside the transaction and thrown after it commits.
    const outcome = await this.prisma.withTenant(tenant.id, async (tx) => {
      const [c] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM party.otp_challenges WHERE id = ${input.challengeId}::uuid FOR UPDATE`;
      const ch = c ? await tx.otpChallenge.findUnique({ where: { id: input.challengeId } }) : null;
      if (!ch || ch.consumedAt || ch.expiresAt <= new Date()) return { error: 'EXPIRED' as const };
      if (ch.attemptsLeft <= 0) return { error: 'LOCKED' as const };
      if (!safeEqual(ch.codeHash, this.hash(ch.id, input.code))) {
        const left = ch.attemptsLeft - 1;
        await tx.otpChallenge.update({ where: { id: ch.id }, data: { attemptsLeft: left } });
        return { error: 'WRONG' as const, left };
      }
      await tx.otpChallenge.update({ where: { id: ch.id }, data: { consumedAt: new Date() } });
      const customer = await tx.customer.findUnique({
        where: { tenantId_phone: { tenantId: tenant.id, phone: ch.phone } },
      });
      if (customer && (ch.purpose === 'SIGN_IN' || ch.purpose === 'SIGN_UP')) {
        const now = new Date();
        await tx.channelIdentity.upsert({
          where: { tenantId_kind_login: { tenantId: tenant.id, kind: 'PHONE_OTP', login: ch.phone } },
          create: {
            tenantId: tenant.id,
            customerId: customer.id,
            kind: 'PHONE_OTP',
            login: ch.phone,
            verifiedAt: now,
            lastSignInAt: now,
          },
          update: { verifiedAt: now, lastSignInAt: now, failedAttempts: 0 },
        });
      }
      return { ok: { phone: ch.phone, purpose: ch.purpose, customerId: customer?.id ?? null } };
    });
    if ('ok' in outcome && outcome.ok) return outcome.ok;
    if (outcome.error === 'WRONG' && outcome.left > 0) {
      throw AppError.badRequest(`That code is not right. ${outcome.left} ${outcome.left === 1 ? 'try' : 'tries'} left`);
    }
    if (outcome.error === 'EXPIRED') throw AppError.badRequest('This code has expired. Ask for a new one');
    throw AppError.locked('OTP_LOCKED', 'Too many wrong codes. Ask for a new one');
  }

  private async tenantOrThrow(slug: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug } });
    if (!tenant) throw AppError.notFound('Shop not found');
    return tenant;
  }

  private hash(challengeId: string, code: string) {
    return createHmac('sha256', this.config.jwtSecret).update(`otp:${challengeId}:${code}`).digest('hex');
  }
}

export async function listAddressesIn(tx: TenantTx, customerId: string): Promise<AddressDto[]> {
  await customerOrThrow(tx, customerId);
  const rows = await tx.address.findMany({
    where: { ownerType: 'CUSTOMER', ownerId: customerId, active: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  return rows.map(addressDto);
}

export async function addAddressIn(tx: TenantTx, tenantId: string, customerId: string, raw: SaveAddress) {
  const a = saveAddressSchema.parse(raw);
  await customerOrThrow(tx, customerId);
  const others = await tx.address.count({
    where: { ownerType: 'CUSTOMER', ownerId: customerId, purpose: a.purpose, active: true },
  });
  // The first address of a kind is the default.
  const isDefault = a.isDefault || others === 0;
  if (isDefault) await clearDefault(tx, customerId, a.purpose);
  const row = await tx.address.create({
    data: { tenantId, ownerType: 'CUSTOMER', ownerId: customerId, ...fields(a), isDefault },
  });
  return addressDto(row);
}

export async function removeAddressIn(tx: TenantTx, customerId: string, id: string) {
  const n = await tx.address.updateMany({
    where: { id, ownerType: 'CUSTOMER', ownerId: customerId, active: true },
    data: { active: false, isDefault: false },
  });
  if (!n.count) throw AppError.notFound('Address not found');
}

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function customerOrThrow(tx: TenantTx, id: string) {
  if (!(await tx.customer.findUnique({ where: { id } }))) throw AppError.notFound('Customer not found');
}

async function clearDefault(tx: TenantTx, customerId: string, purpose: SaveAddressParsed['purpose'], except?: string) {
  await tx.address.updateMany({
    where: {
      ownerType: 'CUSTOMER',
      ownerId: customerId,
      purpose,
      isDefault: true,
      ...(except ? { id: { not: except } } : {}),
    },
    data: { isDefault: false },
  });
}

type SaveAddressParsed = ReturnType<typeof saveAddressSchema.parse>;

const fields = (a: SaveAddressParsed) => ({
  purpose: a.purpose,
  label: a.label,
  line1: a.line1,
  line2: a.line2,
  area: a.area,
  lga: a.lga,
  state: a.state,
  landmark: a.landmark,
  geoLat: a.geoLat ?? null,
  geoLng: a.geoLng ?? null,
  contactName: a.contactName,
  contactPhone: a.contactPhone,
  validUntil: a.validUntil ? new Date(`${a.validUntil}T00:00:00Z`) : null,
});

export const addressDto = (r: {
  id: string;
  purpose: AddressDto['purpose'];
  label: string | null;
  line1: string;
  line2: string | null;
  area: string | null;
  lga: string | null;
  state: string;
  landmark: string | null;
  geoLat: { toNumber(): number } | null;
  geoLng: { toNumber(): number } | null;
  contactName: string | null;
  contactPhone: string | null;
  isDefault: boolean;
  validUntil: Date | null;
}): AddressDto => ({
  id: r.id,
  purpose: r.purpose,
  label: r.label,
  line1: r.line1,
  line2: r.line2,
  area: r.area,
  lga: r.lga,
  state: r.state,
  landmark: r.landmark,
  geoLat: r.geoLat?.toNumber() ?? null,
  geoLng: r.geoLng?.toNumber() ?? null,
  contactName: r.contactName,
  contactPhone: r.contactPhone,
  isDefault: r.isDefault,
  validUntil: r.validUntil?.toISOString().slice(0, 10) ?? null,
});
