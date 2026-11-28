import type { PrismaService } from '../prisma/prisma.service';
import { DEMO_TENANT_SLUG } from './seed-demo';

/** How many products sit on one shelf, and shelves on one rack. */
const PER_SHELF = { WAREHOUSE: 10, BRANCH: 6 } as const;
const SHELVES_PER_RACK = 4;
const COLD = (form: string) => form === 'Injection';

/**
 * Racks and shelves for the demo: products grouped by category, shelf after
 * shelf (A-1, A-2 … B-1), with injections in the fridge. Runs once; demos
 * made before shelves existed get them on the next start.
 */
export async function seedDemoShelves(prisma: PrismaService): Promise<'created' | 'exists'> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
  if (!tenant) return 'exists';
  return prisma.withTenant(tenant.id, async (tx) => {
    if (await tx.shelf.count()) return 'exists';
    const t = { tenantId: tenant.id };
    const locations = await tx.location.findMany({ orderBy: { name: 'asc' } });
    const products = await tx.product.findMany({ where: { active: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    const byCategory = new Map<string, typeof products>();
    for (const p of products.filter((x) => !COLD(x.dosageForm))) byCategory.set(p.category, [...(byCategory.get(p.category) ?? []), p]);
    const cold = products.filter((x) => COLD(x.dosageForm));

    for (const loc of locations) {
      const perShelf = PER_SHELF[loc.kind];
      let index = 0;
      const placements: { productId: string; shelfId: string }[] = [];
      for (const [category, list] of byCategory) {
        for (let i = 0; i < list.length; i += perShelf) {
          const rack = String.fromCharCode(65 + Math.floor(index / SHELVES_PER_RACK));
          const shelf = await tx.shelf.create({
            data: { ...t, locationId: loc.id, code: `${rack}-${(index % SHELVES_PER_RACK) + 1}`, rack: `Rack ${rack}`, label: category },
          });
          for (const p of list.slice(i, i + perShelf)) placements.push({ productId: p.id, shelfId: shelf.id });
          index++;
        }
      }
      if (cold.length) {
        const fridge = await tx.shelf.create({ data: { ...t, locationId: loc.id, code: 'FR-1', rack: 'Fridge', label: 'Cold chain, 2 to 8 °C' } });
        for (const p of cold) placements.push({ productId: p.id, shelfId: fridge.id });
      }
      await tx.productPlacement.createMany({ data: placements.map((p) => ({ ...t, ...p, locationId: loc.id })) });
    }
    return 'created';
  });
}
