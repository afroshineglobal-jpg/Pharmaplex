import { Injectable } from '@nestjs/common';
import { defaultPermissions } from '@pharmaplex/contracts';
import type { Role } from '@pharmaplex/domain';
import { PrismaService } from '../prisma/prisma.service';

export interface Access {
  active: boolean;
  role: Role;
  roleId: string | null;
  roleName: string;
  locationId: string | null;
  permissions: string[];
}

const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner',
  PHARMACIST: 'Pharmacist',
  STOREKEEPER: 'Storekeeper',
  CASHIER: 'Cashier',
  INVESTOR: 'Investor',
};
export const roleLabel = (role: Role) => ROLE_LABEL[role];

/** The functions a user holds: their custom role's list, or their built-in role's defaults. The owner holds all. */
export function permissionsFor(role: Role, custom: { permissions: string[] } | null): string[] {
  if (role === 'OWNER' && !custom) return defaultPermissions('OWNER');
  return custom ? [...custom.permissions] : defaultPermissions(role);
}

const TTL_MS = 10_000;

/**
 * Looks up a user's current access (active, role, branch, functions) for the
 * auth guard, so changes in Settings apply within seconds without signing in
 * again. Cached briefly per user; Settings clears the cache when it changes
 * users or roles.
 */
@Injectable()
export class AccessService {
  private readonly cache = new Map<string, { at: number; access: Access | null }>();

  constructor(private readonly prisma: PrismaService) {}

  async forUser(tenantId: string, userId: string): Promise<Access | null> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.access;
    const user = await this.prisma.withTenant(tenantId, (tx) =>
      tx.user.findUnique({ where: { id: userId }, include: { customRole: true } }),
    );
    const access: Access | null = user
      ? {
          active: user.active,
          role: user.customRole?.baseRole ?? user.role,
          roleId: user.roleId,
          roleName: user.customRole?.name ?? ROLE_LABEL[user.role],
          locationId: user.locationId,
          permissions: permissionsFor(user.role, user.customRole),
        }
      : null;
    this.cache.set(userId, { at: Date.now(), access });
    return access;
  }

  /** Forget cached access, after a user or role changed. */
  clear() {
    this.cache.clear();
  }
}
