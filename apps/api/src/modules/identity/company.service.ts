import { Injectable } from '@nestjs/common';
import type { CategoryDto, LocationAdmin, RenameCategory, SaveLocation } from '@pharmaplex/contracts';
import type { TenantTx } from '@pharmaplex/db';
import { RequestContext } from '@pharmaplex/platform';
import { TenantDb } from '../../platform/db/tenant-db';
import { AppError } from '../../platform/http/app-error';

/** Outlets, warehouses and product categories, set up in Settings (ADR 0012). */
@Injectable()
export class CompanyService {
  constructor(private readonly db: TenantDb) {}

  // Outlets and warehouses

  locations(): Promise<LocationAdmin[]> {
    return this.db.read((tx) => this.loadLocations(tx));
  }

  private async loadLocations(tx: TenantTx): Promise<LocationAdmin[]> {
    const [rows, users, stock] = await Promise.all([
      tx.location.findMany({
        include: { suppliedBy: true },
        orderBy: [{ active: 'desc' }, { kind: 'desc' }, { name: 'asc' }],
      }),
      tx.user.groupBy({ by: ['locationId'], where: { active: true }, _count: { _all: true } }),
      tx.stockLevel.groupBy({ by: ['locationId'], _sum: { quantity: true } }),
    ]);
    return rows.map((l) => ({
      id: l.id,
      name: l.name,
      kind: l.kind,
      city: l.city,
      address: l.address,
      phone: l.phone,
      openingHours: l.openingHours,
      geoLat: l.geoLat?.toNumber() ?? null,
      geoLng: l.geoLng?.toNumber() ?? null,
      suppliedById: l.suppliedById,
      suppliedByName: l.suppliedBy?.name ?? null,
      active: l.active,
      userCount: users.find((u) => u.locationId === l.id)?._count._all ?? 0,
      stockUnits: Number(stock.find((s) => s.locationId === l.id)?._sum.quantity ?? 0),
    }));
  }

  async createLocation(input: SaveLocation): Promise<LocationAdmin> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      await this.checkLocation(tx, input, null);
      const l = await tx.location.create({ data: { tenantId, ...this.locationData(input) } });
      return (await this.loadLocations(tx)).find((x) => x.id === l.id)!;
    });
  }

  async updateLocation(id: string, input: SaveLocation): Promise<LocationAdmin> {
    return this.db.run(async (tx) => {
      const existing = await tx.location.findUnique({ where: { id } });
      if (!existing) throw AppError.notFound('No such location');
      await this.checkLocation(tx, input, id);
      const data = this.locationData(input);
      if (existing.active && !data.active) await this.checkCanClose(tx, id);
      if (
        existing.kind !== data.kind &&
        (await tx.stockLevel.count({ where: { locationId: id, quantity: { gt: 0 } } }))
      ) {
        throw AppError.conflict(
          'LOCATION_HAS_STOCK',
          'Move its stock out before changing an outlet to a warehouse, or back',
        );
      }
      await tx.location.update({ where: { id }, data });
      return (await this.loadLocations(tx)).find((x) => x.id === id)!;
    });
  }

  private locationData(input: SaveLocation) {
    return {
      name: input.name.trim(),
      kind: input.kind,
      city: input.city.trim(),
      address: input.address ?? null,
      phone: input.phone ?? null,
      openingHours: input.openingHours ?? null,
      geoLat: input.geoLat ?? null,
      geoLng: input.geoLng ?? null,
      // Only outlets are supplied by a warehouse.
      suppliedById: input.kind === 'BRANCH' ? (input.suppliedById ?? null) : null,
      active: input.active ?? true,
    };
  }

  private async checkLocation(tx: TenantTx, input: SaveLocation, id: string | null) {
    const clash = await tx.location.findFirst({
      where: { name: { equals: input.name.trim(), mode: 'insensitive' }, ...(id ? { NOT: { id } } : {}) },
    });
    if (clash) throw AppError.conflict('LOCATION_NAME_TAKEN', `There is already a location called ${clash.name}`);
    if (input.kind === 'BRANCH' && input.suppliedById) {
      const wh = await tx.location.findUnique({ where: { id: input.suppliedById } });
      if (!wh || wh.kind !== 'WAREHOUSE' || !wh.active)
        throw AppError.badRequest('An outlet is supplied by an open warehouse');
    }
  }

  /** A location can close once it holds no stock, has no open shift and nobody works there. */
  private async checkCanClose(tx: TenantTx, id: string) {
    const [stock, shifts, users] = await Promise.all([
      tx.stockLevel.aggregate({ where: { locationId: id }, _sum: { quantity: true } }),
      tx.shift.count({ where: { locationId: id, closedAt: null } }),
      tx.user.count({ where: { locationId: id, active: true } }),
    ]);
    const problems = [
      (stock._sum.quantity ?? 0) > 0 && 'move or write off its stock',
      shifts > 0 && 'close its open till shifts',
      users > 0 && `move its ${users} user(s) to another location`,
    ].filter(Boolean);
    if (problems.length) throw AppError.conflict('LOCATION_IN_USE', `Before closing it, ${problems.join(', ')}.`);
  }

  // Categories

  categories(): Promise<CategoryDto[]> {
    return this.db.read((tx) => this.loadCategories(tx));
  }

  private async loadCategories(tx: TenantTx): Promise<CategoryDto[]> {
    const [listed, used] = await Promise.all([
      tx.productCategory.findMany({ orderBy: { name: 'asc' } }),
      tx.product.groupBy({ by: ['category'], where: { active: true }, _count: { _all: true } }),
    ]);
    const names = [...new Set([...listed.map((c) => c.name), ...used.map((u) => u.category)])].sort((a, b) =>
      a.localeCompare(b),
    );
    return names.map((name) => ({ name, productCount: used.find((u) => u.category === name)?._count._all ?? 0 }));
  }

  async createCategory(name: string): Promise<CategoryDto[]> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      const all = await this.loadCategories(tx);
      const clash = all.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
      if (clash) throw AppError.conflict('CATEGORY_EXISTS', `${clash.name} is already a category`);
      await tx.productCategory.create({ data: { tenantId, name: name.trim() } });
      return this.loadCategories(tx);
    });
  }

  /** Renames a category on every product; if the new name is already a category, the two are merged. */
  async renameCategory({ from, to }: RenameCategory): Promise<CategoryDto[]> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      const all = await this.loadCategories(tx);
      const source = all.find((c) => c.name === from);
      if (!source) throw AppError.notFound(`No category called ${from}`);
      const target =
        all.find((c) => c.name.toLowerCase() === to.trim().toLowerCase() && c.name !== from)?.name ?? to.trim();
      await tx.product.updateMany({ where: { category: from }, data: { category: target } });
      await tx.productCategory.deleteMany({ where: { name: from } });
      await tx.productCategory.upsert({
        where: { tenantId_name: { tenantId, name: target } },
        create: { tenantId, name: target },
        update: {},
      });
      return this.loadCategories(tx);
    });
  }

  async deleteCategory(name: string): Promise<CategoryDto[]> {
    return this.db.run(async (tx) => {
      const used = await tx.product.count({ where: { category: name } });
      if (used)
        throw AppError.conflict(
          'CATEGORY_IN_USE',
          `${used} product(s) are in ${name}: merge it into another category instead`,
        );
      await tx.productCategory.deleteMany({ where: { name } });
      return this.loadCategories(tx);
    });
  }
}
