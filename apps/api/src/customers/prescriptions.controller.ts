import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, NotFoundException, Param, ParseUUIDPipe,
  Post, Put, Res, UnauthorizedException,
} from '@nestjs/common';
import {
  createPrescriptionSchema, PRESCRIPTION_MAX_BYTES, PRESCRIPTION_MIME,
  type CreatePrescriptionRequest, type PharmacistDto, type PrescriptionDto,
} from '@pharmaplex/contracts';
import * as argon2 from 'argon2';
import type { AuthContext } from '../auth/auth.types';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, lagosToday } from '../stock/lagos-date';
import { findOrCreateCustomer, prescriptionDtos, prescriptionInclude, SEES_PRESCRIPTIONS, SERVES_CUSTOMERS } from './customers.lib';

type Mime = (typeof PRESCRIPTION_MIME)[number];

/** What the first bytes say the file is, so a renamed file can't pass as an image. */
export function sniffMime(data: Buffer): Mime | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (data.length >= 5 && data.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

/** Longest a prescription can be used for repeat sales. */
const MAX_VALID_DAYS = 366;

interface Reply { header(name: string, value: string): unknown }

/**
 * Prescriptions on file, uploaded at the till by whoever serves the customer.
 * A pharmacist can confirm one with their password; otherwise the uploader is on record.
 */
@Controller()
export class PrescriptionsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Who can check a prescription: pharmacists at this branch first. */
  @Get('till/pharmacists')
  @Roles(...SERVES_CUSTOMERS)
  pharmacists(@Auth() auth: AuthContext): Promise<PharmacistDto[]> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const rows = await tx.user.findMany({ where: { role: 'PHARMACIST', active: true }, include: { location: true }, orderBy: { fullName: 'asc' } });
      return rows
        .map((u) => ({ id: u.id, fullName: u.fullName, locationId: u.locationId, locationName: u.location?.name ?? null }))
        .sort((a, b) => Number(b.locationId === auth.locationId) - Number(a.locationId === auth.locationId));
    });
  }

  @Post('prescriptions')
  @Roles(...SERVES_CUSTOMERS)
  async create(@Auth() auth: AuthContext, @Body(new ZodPipe(createPrescriptionSchema)) body: CreatePrescriptionRequest): Promise<PrescriptionDto> {
    if (auth.role !== 'OWNER' && auth.locationId !== body.locationId) throw new ForbiddenException('You can only record prescriptions at your own location');
    const today = lagosToday();
    if (body.validUntil < today) throw new BadRequestException('The prescription has already run out');
    if (body.validUntil > addDays(today, MAX_VALID_DAYS)) throw new BadRequestException('A prescription can be kept for repeat sales for a year at most');
    if (body.issuedOn && body.issuedOn > today) throw new BadRequestException('The prescription date is in the future');
    if (body.kind === 'OVERRIDE' && body.validUntil !== today) throw new BadRequestException('A sale without a prescription covers today only');

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const existing = await tx.prescription.findUnique({ where: { id: body.id }, include: prescriptionInclude });
      if (existing) return (await prescriptionDtos(tx, [existing]))[0]!;

      // Who checked it: a pharmacist who confirmed with their password, or else the person who uploaded it.
      // A sale without a prescription (OVERRIDE) still needs a pharmacist; a cashier bypasses at the till instead.
      let approvedById = auth.userId;
      if (body.approval) {
        const p = await tx.user.findUnique({ where: { id: body.approval.pharmacistId } });
        const ok = p && p.active && p.role === 'PHARMACIST' && (await argon2.verify(p.passwordHash, body.approval.password));
        if (!ok) throw new UnauthorizedException('That pharmacist’s password is not right');
        approvedById = p.id;
      } else if (body.kind === 'OVERRIDE' && auth.role !== 'PHARMACIST') {
        throw new ForbiddenException('Only a pharmacist can record a sale without a prescription here');
      }

      const location = await tx.location.findUnique({ where: { id: body.locationId } });
      if (!location) throw new NotFoundException('Location not found');
      const products = await tx.product.findMany({ where: { id: { in: body.productIds } } });
      if (products.length !== new Set(body.productIds).size) throw new BadRequestException('One of the products was not found');
      const notRx = products.find((p) => !p.prescriptionOnly);
      if (notRx) throw new BadRequestException(`${notRx.name} does not need a prescription`);

      const customer = await findOrCreateCustomer(tx, auth.tenantId, body.customer, location.id);
      const rx = await tx.prescription.create({
        data: {
          id: body.id, tenantId: auth.tenantId, customerId: customer.id, locationId: location.id, kind: body.kind,
          prescriber: body.prescriber || null, facility: body.facility || null,
          issuedOn: body.issuedOn ? new Date(`${body.issuedOn}T00:00:00Z`) : null,
          validUntil: new Date(`${body.validUntil}T00:00:00Z`), productIds: [...new Set(body.productIds)],
          overrideReason: body.kind === 'OVERRIDE' ? body.overrideReason! : null,
          approvedById, recordedById: auth.userId,
        },
        include: prescriptionInclude,
      });
      return (await prescriptionDtos(tx, [rx]))[0]!;
    });
  }

  /** The image or PDF, sent as the raw request body. Stored once; sending the same file again is fine. */
  @Put('prescriptions/:id/file')
  @Roles(...SERVES_CUSTOMERS)
  upload(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Headers('content-type') contentType: string | undefined, @Body() body: unknown) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw new BadRequestException(`Send a JPG, PNG or PDF file of up to ${PRESCRIPTION_MAX_BYTES / 1024 / 1024} MB`);
    const mime = sniffMime(body);
    if (!mime || !contentType?.startsWith(mime)) throw new BadRequestException('The file must be a JPG, PNG, WebP image or a PDF');
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM prescriptions WHERE id = ${id}::uuid FOR UPDATE`;
      const rx = await tx.prescription.findUnique({ where: { id }, include: { file: { select: { prescriptionId: true } } } });
      if (!rx) throw new NotFoundException('Prescription not found');
      if (rx.kind !== 'UPLOAD') throw new BadRequestException('This was a sale without a prescription: there is no file to add');
      if (rx.recordedById !== auth.userId && auth.role !== 'OWNER' && auth.role !== 'PHARMACIST') throw new ForbiddenException();
      if (rx.file) {
        if (rx.fileSize === body.length && rx.fileMime === mime) return { ok: true as const };
        throw new ConflictException('This prescription already has its file');
      }
      await tx.prescriptionFile.create({ data: { prescriptionId: id, tenantId: auth.tenantId, mime, data: new Uint8Array(body) } });
      await tx.prescription.update({ where: { id }, data: { fileMime: mime, fileSize: body.length } });
      return { ok: true as const };
    }, { timeout: 30_000 });
  }

  /** The people who serve customers (owner, pharmacists, cashiers) may look at a prescription. */
  @Get('prescriptions/:id/file')
  @Roles(...SEES_PRESCRIPTIONS)
  async file(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) reply: Reply) {
    const f = await this.prisma.withTenant(auth.tenantId, (tx) => tx.prescriptionFile.findUnique({ where: { prescriptionId: id } }));
    if (!f) throw new NotFoundException('No file for this prescription');
    reply.header('content-type', f.mime);
    reply.header('content-disposition', `inline; filename="prescription-${id.slice(0, 8)}.${f.mime === 'application/pdf' ? 'pdf' : f.mime.split('/')[1]}"`);
    reply.header('cache-control', 'private, no-store');
    reply.header('x-content-type-options', 'nosniff');
    return Buffer.from(f.data);
  }
}

