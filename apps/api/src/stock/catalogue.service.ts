import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  createProductSchema,
  type ProductCreatedDto, type ProductInfoDto, type StockImportRequest, type StockImportResultDto, type UpdateProductInfoRequest,
} from '@pharmaplex/contracts';
import { saltKey, saltsOf } from '@pharmaplex/domain';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, type TenantTx } from '../prisma/prisma.service';
import { lagosToday } from './lagos-date';
import { applyMovement, findOrCreateBatch } from './ledger';

type NewProduct = z.output<typeof createProductSchema>;

/** "4,500", "₦4500.50" -> kobo as a string; null if it isn't money. */
export function nairaText(text: string): string | null {
  const t = text.replace(/[₦,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ''] = t.split('.');
  return (BigInt(w!) * 100n + BigInt((f + '00').slice(0, 2))).toString();
}

/** YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY (the way dates are written in Nigeria) -> YYYY-MM-DD; null if not a real date. */
export function dateText(text: string): string | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const back = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null;
}

const YES = new Set(['yes', 'y', 'true', '1']);
const NO = new Set(['no', 'n', 'false', '0']);
function yesNoText(text: string | undefined, fallback: boolean): boolean | string {
  const t = (text ?? '').trim().toLowerCase();
  if (!t) return fallback;
  if (YES.has(t)) return true;
  if (NO.has(t)) return false;
  return `write yes or no, not "${text}"`;
}

/** Column names as people write them: "Generic name", "GENERIC_NAME" and "generic-name" are the same. */
const norm = (k: string) => k.trim().toLowerCase().replace(/[\s-]+/g, '_');

const ROLES_THAT_STOCK = ['OWNER', 'PHARMACIST', 'STOREKEEPER'];

@Injectable()
export class CatalogueService {
  constructor(private readonly prisma: PrismaService) {}

  private async nextSku(tx: TenantTx): Promise<() => string> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('products:sku'))`;
    const [row] = await tx.$queryRaw<{ n: number | null }[]>`
      SELECT MAX(substring(sku from 4)::int) AS n FROM products WHERE sku ~ '^PX-[0-9]+$'`;
    let n = row?.n ?? 0;
    return () => `PX-${String(++n).padStart(4, '0')}`;
  }

  private productData(auth: AuthContext, p: NewProduct, sku: string) {
    return {
      tenantId: auth.tenantId, sku, name: p.name, genericName: p.genericName, strength: p.strength ?? null, dosageForm: p.dosageForm,
      category: p.category, manufacturer: p.manufacturer ?? null, nafdacNumber: p.nafdacNumber ?? null, barcode: p.barcode ?? null,
      unitName: p.unitName.toLowerCase(), packSize: p.packSize, packPriceKobo: BigInt(p.packPriceKobo), packCostKobo: BigInt(p.packCostKobo),
      sellLooseUnits: p.packSize > 1 && p.sellLooseUnits, vatExempt: p.vatExempt, prescriptionOnly: p.prescriptionOnly, reorderLevel: p.reorderLevel,
      description: p.description ?? null, uses: p.uses ?? null,
    };
  }

  /**
   * A product's description for the hover card, with the other products that
   * have the same active ingredients and are in stock (at the location, if
   * one is given), whoever makes them. Best match first: same form, then most on hand.
   */
  info(auth: AuthContext, productId: string, locationId?: string): Promise<ProductInfoDto> {
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const p = await tx.product.findUnique({ where: { id: productId } });
      if (!p) throw new NotFoundException('Product not found');
      const key = saltKey(p.genericName);
      const first = saltsOf(p.genericName)[0] ?? p.genericName;
      const candidates = await tx.product.findMany({
        where: { active: true, id: { not: p.id }, genericName: { contains: first, mode: 'insensitive' } },
      });
      const same = candidates.filter((c) => saltKey(c.genericName) === key);
      const onHand = same.length ? await tx.$queryRaw<{ product_id: string; n: bigint }[]>`
        SELECT l.product_id, SUM(l.quantity)::bigint AS n FROM stock_levels l JOIN batches b ON b.id = l.batch_id
        WHERE l.product_id = ANY(${same.map((c) => c.id)}::uuid[]) AND b.expiry_date > ${today}::date
          ${locationId ? Prisma.sql`AND l.location_id = ${locationId}::uuid` : Prisma.empty}
        GROUP BY 1` : [];
      const qty = new Map(onHand.map((r) => [r.product_id, Number(r.n)]));
      return {
        productId: p.id, name: p.name, genericName: p.genericName, salts: saltsOf(p.genericName), strength: p.strength, dosageForm: p.dosageForm,
        category: p.category, manufacturer: p.manufacturer, description: p.description, uses: p.uses, prescriptionOnly: p.prescriptionOnly,
        packSize: p.packSize, unitName: p.unitName, packPriceKobo: p.packPriceKobo.toString(),
        similar: same
          .map((c) => ({
            productId: c.id, name: c.name, manufacturer: c.manufacturer, strength: c.strength, dosageForm: c.dosageForm,
            packSize: c.packSize, unitName: c.unitName, packPriceKobo: c.packPriceKobo.toString(), onHand: qty.get(c.id) ?? 0,
          }))
          .filter((c) => c.onHand > 0)
          .sort((a, b) => Number(b.dosageForm === p.dosageForm) - Number(a.dosageForm === p.dosageForm) || b.onHand - a.onHand)
          .slice(0, 12),
      };
    });
  }

  updateInfo(auth: AuthContext, productId: string, input: UpdateProductInfoRequest): Promise<ProductInfoDto> {
    if (!ROLES_THAT_STOCK.includes(auth.role)) throw new ForbiddenException();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (!(await tx.product.findUnique({ where: { id: productId } }))) throw new NotFoundException('Product not found');
      await tx.product.update({
        where: { id: productId },
        data: {
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.uses !== undefined ? { uses: input.uses } : {}),
          ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer } : {}),
        },
      });
    }).then(() => this.info(auth, productId));
  }

  createProduct(auth: AuthContext, input: NewProduct): Promise<ProductCreatedDto> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const next = await this.nextSku(tx);
      const sku = input.sku?.toUpperCase() || next();
      const clash = await tx.product.findFirst({
        where: { OR: [{ sku }, { name: { equals: input.name, mode: 'insensitive' } }, ...(input.barcode ? [{ barcode: input.barcode }] : [])] },
      });
      if (clash) {
        throw new ConflictException(clash.sku === sku ? `SKU ${sku} is already used by ${clash.name}`
          : clash.name.toLowerCase() === input.name.toLowerCase() ? `${clash.name} is already in the catalogue (${clash.sku}). Add stock to it instead.`
            : `Barcode ${input.barcode} is already used by ${clash.name}`);
      }
      const p = await tx.product.create({ data: this.productData(auth, input, sku) });
      return { productId: p.id, sku: p.sku, name: p.name };
    });
  }

  /**
   * Products and opening stock from a spreadsheet. Every row is checked
   * first; if any row has a problem nothing is changed and every problem is
   * listed with its row number. Otherwise new products are added and each
   * stock line is received into its batch, all in one transaction.
   */
  importStock(auth: AuthContext, input: StockImportRequest): Promise<StockImportResultDto> {
    if (!ROLES_THAT_STOCK.includes(auth.role)) throw new ForbiddenException();
    const today = lagosToday();
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const products = await tx.product.findMany({ select: { id: true, sku: true, barcode: true, name: true, packSize: true, packCostKobo: true } });
      const locations = await tx.location.findMany();
      const bySku = new Map(products.map((p) => [p.sku.toUpperCase(), p]));
      const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [p.barcode!, p]));
      const byName = new Map(products.map((p) => [p.name.toLowerCase(), p]));
      const locByName = new Map(locations.map((l) => [l.name.toLowerCase(), l]));

      const errors: StockImportResultDto['errors'] = [];
      type Ref = { existing: (typeof products)[number] } | { fresh: NewProduct & { key: string; sku?: string } };
      const fresh = new Map<string, NewProduct & { key: string; sku?: string }>();
      const lines: { row: number; ref: Ref; locationId: string; locationName: string; batch: string; expiry: string; units: number }[] = [];
      const batchExpiry = new Map<string, string>();

      input.rows.forEach((raw, i) => {
        const row = i + 2;
        const r = Object.fromEntries(Object.entries(raw).map(([k, v]) => [norm(k), (v ?? '').trim()]));
        if (Object.values(r).every((v) => !v)) return;
        const fail = (message: string) => errors.push({ row, message });

        // Which product: an existing one by SKU, barcode or name; else one made earlier in this file; else a new one.
        const sku = r.sku?.toUpperCase();
        let ref: Ref | null = null;
        const hit = (sku && bySku.get(sku)) || (r.barcode && byBarcode.get(r.barcode)) || (!sku && !r.barcode && r.name && byName.get(r.name.toLowerCase()));
        if (hit) ref = { existing: hit };
        else {
          const key = sku ? `sku:${sku}` : r.barcode ? `bc:${r.barcode}` : r.name ? `name:${r.name.toLowerCase()}` : '';
          if (!key) return fail('Give a SKU, barcode or name so the product can be found or added');
          const made = fresh.get(key) ?? (r.barcode ? fresh.get(`bc:${r.barcode}`) : undefined) ?? (r.name ? fresh.get(`name:${r.name.toLowerCase()}`) : undefined);
          if (made) ref = { fresh: made };
          else {
            const flags = { prescriptionOnly: yesNoText(r.prescription_only, false), sellLooseUnits: yesNoText(r.sell_loose, false), vatExempt: yesNoText(r.vat_exempt, true) };
            const badFlag = Object.entries(flags).find(([, v]) => typeof v === 'string');
            if (badFlag) return fail(`${badFlag[0] === 'prescriptionOnly' ? 'prescription_only' : badFlag[0] === 'sellLooseUnits' ? 'sell_loose' : 'vat_exempt'}: ${badFlag[1]}`);
            const packSize = Number(r.pack_size);
            const price = nairaText(r.pack_price ?? ''), cost = nairaText(r.pack_cost ?? '');
            const missing = [
              !r.name && 'name', !r.generic_name && 'generic_name', !r.dosage_form && 'dosage_form', !r.category && 'category', !r.unit && 'unit',
              !(Number.isInteger(packSize) && packSize > 0) && 'pack_size', !price && 'pack_price', !cost && 'pack_cost',
            ].filter(Boolean);
            if (missing.length) return fail(`New product ${r.name || r.sku || r.barcode}: fill in ${missing.join(', ')}`);
            const reorderPacks = r.reorder_level_packs ? Number(r.reorder_level_packs) : 0;
            if (!(Number.isInteger(reorderPacks) && reorderPacks >= 0)) return fail('reorder_level_packs must be a whole number');
            const parsed = createProductSchema.safeParse({
              sku: r.sku, name: r.name, genericName: r.generic_name, strength: r.strength, dosageForm: r.dosage_form, category: r.category,
              manufacturer: r.manufacturer, nafdacNumber: r.nafdac_number, barcode: r.barcode, unitName: r.unit, packSize,
              packPriceKobo: price, packCostKobo: cost, ...flags, reorderLevel: reorderPacks * packSize,
              description: r.description, uses: r.uses,
            });
            if (!parsed.success) return fail(`${parsed.error.issues[0]!.path.join('.')}: ${parsed.error.issues[0]!.message}`);
            const p = { ...parsed.data, key };
            // Later rows may name the same new product by its SKU, barcode or name.
            for (const k of [sku && `sku:${sku}`, r.barcode && `bc:${r.barcode}`, `name:${r.name!.toLowerCase()}`]) if (k && !fresh.has(k)) fresh.set(k, p);
            ref = { fresh: p };
          }
        }

        // The stock on this row, if any.
        if (!r.location && !r.batch && !r.packs && !r.loose_units) return;
        const loc = locByName.get((r.location ?? '').toLowerCase());
        if (!loc) return fail(r.location ? `No location called "${r.location}". Use one of: ${locations.map((l) => l.name).join(', ')}` : 'Say which location the stock is at');
        if (auth.role !== 'OWNER' && auth.locationId !== loc.id) return fail(`You can only add stock at your own location, not ${loc.name}`);
        if (!r.batch) return fail('Give the batch number');
        const expiry = dateText(r.expiry ?? '');
        if (!expiry) return fail(`Write the expiry date as YYYY-MM-DD or DD/MM/YYYY, not "${r.expiry ?? ''}"`);
        if (expiry <= today) return fail(`Batch ${r.batch} has already expired (${expiry})`);
        const packs = r.packs ? Number(r.packs) : 0, loose = r.loose_units ? Number(r.loose_units) : 0;
        if (!Number.isInteger(packs) || packs < 0 || !Number.isInteger(loose) || loose < 0) return fail('packs and loose_units must be whole numbers');
        const packSize = 'existing' in ref ? ref.existing.packSize : ref.fresh.packSize;
        const units = packs * packSize + loose;
        if (units <= 0) return fail('Give the number of packs (or loose units) on hand');
        const productKey = 'existing' in ref ? ref.existing.id : ref.fresh.key;
        const batchKey = `${productKey}|${r.batch.toUpperCase()}`;
        const seen = batchExpiry.get(batchKey);
        if (seen && seen !== expiry) return fail(`Batch ${r.batch} appears with two expiry dates (${seen} and ${expiry})`);
        batchExpiry.set(batchKey, expiry);
        lines.push({ row, ref, locationId: loc.id, locationName: loc.name, batch: r.batch, expiry, units });
      });

      // New products must not clash with each other or with what is already there.
      const newOnes = [...new Set(fresh.values())];
      const seenSku = new Map<string, string>(), seenBc = new Map<string, string>();
      for (const p of newOnes) {
        if (p.sku) { if (seenSku.has(p.sku.toUpperCase())) errors.push({ row: 0, message: `SKU ${p.sku} is given to two new products` }); seenSku.set(p.sku.toUpperCase(), p.name); }
        if (p.barcode) {
          if (byBarcode.has(p.barcode)) errors.push({ row: 0, message: `Barcode ${p.barcode} already belongs to ${byBarcode.get(p.barcode)!.name}` });
          if (seenBc.has(p.barcode)) errors.push({ row: 0, message: `Barcode ${p.barcode} is given to two new products` });
          seenBc.set(p.barcode, p.name);
        }
      }
      // Batches already on file must keep their expiry date.
      const existingIds = [...new Set(lines.flatMap((l) => ('existing' in l.ref ? [l.ref.existing.id] : [])))];
      if (existingIds.length) {
        const batches = await tx.batch.findMany({ where: { productId: { in: existingIds } }, select: { productId: true, batchNumber: true, expiryDate: true } });
        const known = new Map(batches.map((b) => [`${b.productId}|${b.batchNumber}`, b.expiryDate.toISOString().slice(0, 10)]));
        for (const l of lines) {
          if (!('existing' in l.ref)) continue;
          const on = known.get(`${l.ref.existing.id}|${l.batch.toUpperCase()}`);
          if (on && on !== l.expiry) errors.push({ row: l.row, message: `Batch ${l.batch.toUpperCase()} of ${l.ref.existing.name} is already recorded with expiry ${on}` });
        }
      }

      const costOf = (l: (typeof lines)[number]) => {
        const [cost, size] = 'existing' in l.ref ? [l.ref.existing.packCostKobo, l.ref.existing.packSize] : [BigInt(l.ref.fresh.packCostKobo), l.ref.fresh.packSize];
        return (cost * BigInt(l.units)) / BigInt(size);
      };
      const byLoc = new Map<string, { lines: number; value: bigint }>();
      for (const l of lines) {
        const s = byLoc.get(l.locationName) ?? { lines: 0, value: 0n };
        s.lines++; s.value += costOf(l);
        byLoc.set(l.locationName, s);
      }
      errors.sort((a, b) => a.row - b.row);
      const result: StockImportResultDto = {
        ok: errors.length === 0, dryRun: input.dryRun, errors: errors.slice(0, 200),
        newProducts: newOnes.length,
        existingProducts: new Set(lines.flatMap((l) => ('existing' in l.ref ? [l.ref.existing.id] : []))).size,
        stockLines: lines.length,
        units: [...byLoc].map(([locationName, s]) => ({ locationName, lines: s.lines, valueKobo: s.value.toString() })),
      };
      if (!result.ok || input.dryRun) return result;

      const next = await this.nextSku(tx);
      const madeId = new Map<NewProduct, string>();
      for (const p of newOnes) {
        const sku = p.sku?.toUpperCase() || next();
        if (bySku.has(sku)) throw new ConflictException(`SKU ${sku} is already used by ${bySku.get(sku)!.name}`);
        madeId.set(p, (await tx.product.create({ data: this.productData(auth, p, sku) })).id);
      }
      for (const l of lines) {
        const productId = 'existing' in l.ref ? l.ref.existing.id : madeId.get(l.ref.fresh)!;
        const batch = await findOrCreateBatch(tx, { tenantId: auth.tenantId, productId, batchNumber: l.batch, expiryDate: l.expiry });
        await applyMovement(tx, {
          tenantId: auth.tenantId, productId, batchId: batch.id, locationId: l.locationId,
          kind: 'RECEIPT', quantity: l.units, userId: auth.userId, note: 'Spreadsheet import',
        });
      }
      return result;
    }, { timeout: 120_000 });
  }
}

