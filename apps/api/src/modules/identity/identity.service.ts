import { Injectable } from '@nestjs/common';
import {
  ALL_PERMISSIONS,
  type CreateUser,
  defaultPermissions,
  PAYMENT_METHOD_CODES,
  type RoleDto,
  type SaveRole,
  type Settings,
  type UpdateUser,
  type UserDto,
} from '@pharmaplex/contracts';
import type { Role } from '@pharmaplex/domain';
import { needsHomeLocation, ROLES } from '@pharmaplex/domain';
import { RequestContext } from '@pharmaplex/platform';
import * as argon2 from 'argon2';
import { AccessService, permissionsFor, roleLabel } from '../../auth/access';
import { TenantDb } from '../../platform/db/tenant-db';
import { AppError } from '../../platform/http/app-error';

const BUILTIN = 'builtin:';
/** Roles that work at one branch and need a home location (the rest see every branch). */
const NEEDS_LOCATION = (role: Role) => needsHomeLocation(role);

/**
 * Settings, users and roles (ADR 0010). Every change clears the access cache,
 * so the auth guard applies it to the next request.
 */
@Injectable()
export class IdentityService {
  constructor(
    private readonly db: TenantDb,
    private readonly access: AccessService,
  ) {}

  // Settings

  getSettings(): Promise<Settings> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.read(async (tx) => settingsOf(await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } })));
  }

  updateSettings(input: Settings): Promise<Settings> {
    const { tenantId } = RequestContext.requireTenant();
    return this.db.run(async (tx) => {
      const t = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          name: input.name,
          currency: input.currency,
          country: input.country,
          phone: input.phone,
          email: input.email,
          address: input.address,
          taxName: input.taxName,
          taxRateBps: input.taxRateBps,
          taxNumber: input.taxNumber,
          receiptHeader: input.receiptHeader,
          receiptFooter: input.receiptFooter,
          paymentMethods: input.paymentMethods,
        },
      });
      return settingsOf(t);
    });
  }

  // Roles

  listRoles(): Promise<RoleDto[]> {
    return this.db.read(async (tx) => {
      const [custom, counts] = await Promise.all([
        tx.customRole.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { users: true } } } }),
        tx.user.groupBy({ by: ['role'], where: { roleId: null }, _count: { _all: true } }),
      ]);
      const builtIn: RoleDto[] = ROLES.map((r) => ({
        id: `${BUILTIN}${r}`,
        name: roleLabel(r),
        description: r === 'OWNER' ? 'Everything, always' : 'Built-in role',
        baseRole: r,
        permissions: defaultPermissions(r),
        builtIn: true,
        userCount: counts.find((c) => c.role === r)?._count._all ?? 0,
      }));
      return [
        ...builtIn,
        ...custom.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          baseRole: c.baseRole,
          permissions: c.permissions,
          builtIn: false,
          userCount: c._count.users,
        })),
      ];
    });
  }

  async createRole(input: SaveRole): Promise<RoleDto> {
    const { tenantId } = RequestContext.requireTenant();
    const role = await this.db.run(async (tx) => {
      await this.assertRoleNameFree(input.name, null);
      return tx.customRole.create({
        data: {
          tenantId,
          name: input.name,
          description: input.description ?? null,
          baseRole: input.baseRole,
          permissions: clean(input.permissions),
        },
      });
    });
    this.access.clear();
    return roleDto(role, 0);
  }

  async updateRole(id: string, input: SaveRole): Promise<RoleDto> {
    const role = await this.db.run(async (tx) => {
      const existing = await tx.customRole.findUnique({ where: { id } });
      if (!existing) throw AppError.notFound('No such role');
      await this.assertRoleNameFree(input.name, id);
      const updated = await tx.customRole.update({
        where: { id },
        data: {
          name: input.name,
          description: input.description ?? null,
          baseRole: input.baseRole,
          permissions: clean(input.permissions),
        },
        include: { _count: { select: { users: true } } },
      });
      // Users keep the built-in role column in step with the role they work like.
      await tx.user.updateMany({ where: { roleId: id }, data: { role: input.baseRole } });
      return updated;
    });
    this.access.clear();
    return roleDto(role, role._count.users);
  }

  async deleteRole(id: string): Promise<void> {
    await this.db.run(async (tx) => {
      const role = await tx.customRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
      if (!role) throw AppError.notFound('No such role');
      if (role._count.users > 0) {
        throw AppError.conflict(
          'ROLE_IN_USE',
          `${role._count.users} user(s) have this role; give them another role first`,
        );
      }
      await tx.customRole.delete({ where: { id } });
    });
    this.access.clear();
  }

  private async assertRoleNameFree(name: string, exceptId: string | null) {
    const tx = this.db.tx();
    if (ROLES.some((r) => roleLabel(r).toLowerCase() === name.trim().toLowerCase())) {
      throw AppError.conflict('ROLE_NAME_TAKEN', `“${name}” is a built-in role; choose another name`);
    }
    const clash = await tx.customRole.findFirst({
      where: { name: { equals: name.trim(), mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    });
    if (clash) throw AppError.conflict('ROLE_NAME_TAKEN', `There is already a role called “${clash.name}”`);
  }

  // Users

  listUsers(): Promise<UserDto[]> {
    return this.db.read(async (tx) => {
      const users = await tx.user.findMany({
        orderBy: [{ active: 'desc' }, { fullName: 'asc' }],
        include: { customRole: true, location: true },
      });
      return users.map(toUserDto);
    });
  }

  async createUser(input: CreateUser): Promise<UserDto> {
    const { tenantId } = RequestContext.requireTenant();
    const user = await this.db.run(async (tx) => {
      if (await tx.user.findUnique({ where: { tenantId_email: { tenantId, email: input.email } } })) {
        throw AppError.conflict('EMAIL_TAKEN', `${input.email} already has an account`);
      }
      const ref = await this.resolveRole(input.role);
      await this.checkLocation(ref.role, input.locationId);
      return tx.user.create({
        data: {
          tenantId,
          email: input.email,
          fullName: input.fullName,
          passwordHash: await argon2.hash(input.password),
          role: ref.role,
          roleId: ref.roleId,
          locationId: input.locationId,
        },
        include: { customRole: true, location: true },
      });
    });
    this.access.clear();
    return toUserDto(user);
  }

  async updateUser(id: string, input: UpdateUser): Promise<UserDto> {
    const { userId } = RequestContext.requireTenant();
    const user = await this.db.run(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id }, include: { customRole: true } });
      if (!existing) throw AppError.notFound('No such user');
      const ref = input.role ? await this.resolveRole(input.role) : { role: existing.role, roleId: existing.roleId };
      const locationId = input.locationId !== undefined ? input.locationId : existing.locationId;
      const active = input.active ?? existing.active;
      if (input.role || input.locationId !== undefined) await this.checkLocation(ref.role, locationId);

      if (id === userId) {
        const custom = ref.roleId ? await tx.customRole.findUnique({ where: { id: ref.roleId } }) : null;
        if (!active || !permissionsFor(ref.role, custom).includes('users.manage')) {
          throw AppError.conflict(
            'CANNOT_LOCK_YOURSELF_OUT',
            'You cannot switch off your own access to users and roles',
          );
        }
      }
      const wasOwner = existing.role === 'OWNER' && existing.roleId === null && existing.active;
      const staysOwner = ref.role === 'OWNER' && ref.roleId === null && active;
      if (wasOwner && !staysOwner) {
        const others = await tx.user.count({ where: { role: 'OWNER', roleId: null, active: true, NOT: { id } } });
        if (others === 0) throw AppError.conflict('LAST_OWNER', 'The company needs at least one active owner');
      }
      return tx.user.update({
        where: { id },
        data: {
          ...(input.fullName ? { fullName: input.fullName } : {}),
          role: ref.role,
          roleId: ref.roleId,
          locationId,
          active,
          ...(input.password ? { passwordHash: await argon2.hash(input.password) } : {}),
        },
        include: { customRole: true, location: true },
      });
    });
    this.access.clear();
    return toUserDto(user);
  }

  /** "builtin:CASHIER" or a custom role's id → the built-in role it works like and the custom role id. */
  private async resolveRole(ref: string): Promise<{ role: Role; roleId: string | null }> {
    if (ref.startsWith(BUILTIN)) {
      const role = ref.slice(BUILTIN.length) as Role;
      if (!ROLES.includes(role)) throw AppError.badRequest('Unknown role');
      return { role, roleId: null };
    }
    const custom = await this.db.tx().customRole.findUnique({ where: { id: ref } });
    if (!custom) throw AppError.badRequest('Unknown role');
    return { role: custom.baseRole, roleId: custom.id };
  }

  private async checkLocation(role: Role, locationId: string | null) {
    if (!locationId) {
      if (NEEDS_LOCATION(role)) throw AppError.badRequest('Choose the branch or warehouse this person works at');
      return;
    }
    if (!(await this.db.tx().location.findUnique({ where: { id: locationId } })))
      throw AppError.badRequest('Unknown location');
  }
}

const roleDto = (
  r: { id: string; name: string; description: string | null; baseRole: Role; permissions: string[] },
  userCount: number,
): RoleDto => ({
  id: r.id,
  name: r.name,
  description: r.description,
  baseRole: r.baseRole,
  permissions: r.permissions,
  builtIn: false,
  userCount,
});

const clean = (permissions: string[]) =>
  [...new Set(permissions)].filter((p) => (ALL_PERMISSIONS as string[]).includes(p));

function toUserDto(u: {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  roleId: string | null;
  locationId: string | null;
  active: boolean;
  createdAt: Date;
  customRole: { name: string } | null;
  location: { name: string } | null;
}): UserDto {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    roleId: u.roleId,
    roleName: u.customRole?.name ?? roleLabel(u.role),
    locationId: u.locationId,
    locationName: u.location?.name ?? null,
    active: u.active,
    createdAt: u.createdAt.toISOString(),
  };
}

function settingsOf(t: {
  name: string;
  currency: string;
  country: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxName: string;
  taxRateBps: number;
  taxNumber: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  paymentMethods: unknown;
}): Settings {
  const saved = (t.paymentMethods as Settings['paymentMethods']) ?? [];
  // Every method appears once, in the standard order, even if a newer one is missing from older rows.
  const paymentMethods = PAYMENT_METHOD_CODES.map(
    (m) => saved.find((x) => x.method === m) ?? { method: m, label: DEFAULT_METHOD_LABEL[m], enabled: false },
  );
  return {
    name: t.name,
    currency: t.currency as Settings['currency'],
    country: t.country,
    phone: t.phone,
    email: t.email,
    address: t.address,
    taxName: t.taxName,
    taxRateBps: t.taxRateBps,
    taxNumber: t.taxNumber,
    receiptHeader: t.receiptHeader,
    receiptFooter: t.receiptFooter,
    paymentMethods,
  };
}

const DEFAULT_METHOD_LABEL: Record<(typeof PAYMENT_METHOD_CODES)[number], string> = {
  CASH: 'Cash',
  TRANSFER: 'Bank transfer',
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  INSURANCE: 'Insurance',
};
