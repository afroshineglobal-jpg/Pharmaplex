import { Injectable } from '@nestjs/common';
import type {
  BulkVisibility,
  CatalogueRow,
  ChannelPrice,
  CommerceSettings,
  OnlineChannelCode,
  ProductVisibility,
  SavePrice,
} from '@pharmaplex/contracts';
import type { TenantTx } from '@pharmaplex/db';
import { isListed } from '@pharmaplex/domain';
import { RequestContext } from '@pharmaplex/platform';
import { TenantDb } from '../../platform/db/tenant-db';
import { imageIdsFor } from './product-images.service';
import { AppError } from '../../platform/http/app-error';

const BASE_LIST_NAME: Record<OnlineChannelCode, string> = {
  RETAIL: 'Online retail prices',
  WHOLESALE: 'Wholesale prices',
};

/**
 * The online catalogue (ACR-07, ADR 0013): which products each channel lists,
 * their drug class, and each channel's base price list. A product with no
 * entry on a channel's list sells at its pack price.
 */
@Injectable()
export class CatalogueAdminService {
  constructor(private readonly db: TenantDb) {}

  list(filter: { q?: string; listed?: OnlineChannelCode }): Promise<CatalogueRow[]> {
    return this.db.read(async (tx) => {
      const q = filter.q?.trim();
      const products = await tx.product.findMany({
        where: q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { genericName: { contains: q, mode: 'insensitive' } },
                { sku: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {},
        orderBy: { name: 'asc' },
        include: {
          priceEntries: { where: { priceList: { isBase: true, active: true } }, include: { priceList: true } },
        },
        take: 1000,
      });
      const images = await imageIdsFor(
        tx,
        products.map((p) => p.id),
      );
      const rows = products.map((p): CatalogueRow => {
        const entry = (c: OnlineChannelCode) => p.priceEntries.find((e) => e.priceList.channel === c);
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          active: p.active,
          salesChannel: p.salesChannel,
          visibleOnline: p.visibleOnline,
          visibleWholesale: p.visibleWholesale,
          drugClass: p.drugClass,
          packPriceKobo: p.packPriceKobo.toString(),
          retailPriceKobo: entry('RETAIL')?.packPriceKobo.toString() ?? null,
          wholesalePriceKobo: entry('WHOLESALE')?.packPriceKobo.toString() ?? null,
          wholesaleMinPacks: entry('WHOLESALE')?.minPacks ?? null,
          listedRetail: isListed(p, 'RETAIL'),
          listedWholesale: isListed(p, 'WHOLESALE'),
          imageId: images.get(p.id)?.[0] ?? null,
        };
      });
      if (filter.listed === 'RETAIL') return rows.filter((r) => r.listedRetail);
      if (filter.listed === 'WHOLESALE') return rows.filter((r) => r.listedWholesale);
      return rows;
    });
  }

  setVisibility(productId: string, change: ProductVisibility): Promise<void> {
    return this.bulkVisibility({ productIds: [productId], change });
  }

  bulkVisibility({ productIds, change }: BulkVisibility): Promise<void> {
    return this.db.run(async (tx) => {
      const found = await tx.product.count({ where: { id: { in: productIds } } });
      if (found !== productIds.length) throw AppError.notFound('Product not found');
      if (change.salesChannel === 'INTERNAL_ONLY' && (change.visibleOnline || change.visibleWholesale)) {
        throw AppError.badRequest('An internal-only product cannot be listed');
      }
      // The database trigger keeps prescription_only in step and unlists internal-only products.
      await tx.product.updateMany({ where: { id: { in: productIds } }, data: change });
    });
  }

  // Base price lists

  savePrice(channel: OnlineChannelCode, productId: string, input: SavePrice): Promise<void> {
    return this.db.run(async (tx) => {
      if (!(await tx.product.findUnique({ where: { id: productId } }))) throw AppError.notFound('Product not found');
      const list = await baseList(tx, channel);
      const minPacks = input.minPacks ?? 1;
      if (channel === 'RETAIL' && minPacks !== 1) throw AppError.badRequest('Online retail sells single packs');
      await tx.priceEntry.upsert({
        where: { priceListId_productId: { priceListId: list.id, productId } },
        create: {
          tenantId: list.tenantId,
          priceListId: list.id,
          productId,
          packPriceKobo: BigInt(input.packPriceKobo),
          minPacks,
        },
        update: { packPriceKobo: BigInt(input.packPriceKobo), minPacks },
      });
    });
  }

  /** Back to the pack price. */
  removePrice(channel: OnlineChannelCode, productId: string): Promise<void> {
    return this.db.run(async (tx) => {
      const list = await tx.priceList.findFirst({ where: { channel, isBase: true } });
      if (list) await tx.priceEntry.deleteMany({ where: { priceListId: list.id, productId } });
    });
  }

  prices(channel: OnlineChannelCode, productIds: string[]): Promise<ChannelPrice[]> {
    return this.db.read((tx) => channelPrices(tx, channel, productIds));
  }

  // Online selling settings

  getSettings(): Promise<CommerceSettings> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.read(async (tx) => settingsOf(await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } })));
  }

  updateSettings(input: CommerceSettings): Promise<CommerceSettings> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run(async (tx) =>
      settingsOf(
        await tx.tenant.update({
          where: { id: tenantId },
          data: {
            onlineRxMode: input.onlineRxMode,
            wholesaleRxMode: input.wholesaleRxMode,
            reservationHoldMinutes: input.reservationHoldMinutes,
          },
        }),
      ),
    );
  }
}

const settingsOf = (t: {
  onlineRxMode: CommerceSettings['onlineRxMode'];
  wholesaleRxMode: CommerceSettings['wholesaleRxMode'];
  reservationHoldMinutes: number;
}): CommerceSettings => ({
  onlineRxMode: t.onlineRxMode,
  wholesaleRxMode: t.wholesaleRxMode,
  reservationHoldMinutes: t.reservationHoldMinutes,
});

/** The channel's base list, created the first time a price is set. */
async function baseList(tx: TenantTx, channel: OnlineChannelCode) {
  const found = await tx.priceList.findFirst({ where: { channel, isBase: true } });
  if (found) return found;
  const { tenantId } = RequestContext.requireTenant();
  return tx.priceList.create({ data: { tenantId, channel, name: BASE_LIST_NAME[channel], isBase: true } });
}

/** What a channel charges for each product now: its base list's entry, or the pack price. */
export async function channelPrices(
  tx: TenantTx,
  channel: OnlineChannelCode,
  productIds: string[],
): Promise<ChannelPrice[]> {
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      packPriceKobo: true,
      priceEntries: { where: { priceList: { channel, isBase: true, active: true } } },
    },
  });
  return products.map((p) => {
    const e = p.priceEntries[0];
    return {
      productId: p.id,
      channel,
      packPriceKobo: (e?.packPriceKobo ?? p.packPriceKobo).toString(),
      minPacks: e?.minPacks ?? 1,
      source: e ? 'BASE_LIST' : 'PACK_PRICE',
    };
  });
}
