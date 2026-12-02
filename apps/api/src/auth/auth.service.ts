import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { LoginRequest, LoginResponse, SessionUser } from '@pharmaplex/contracts';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { permissionsFor, roleLabel } from './access';
import type { AuthContext, JwtClaims } from './auth.types';

// Verified against when the tenant or user does not exist, so a wrong tenant
// or email takes as long as a wrong password.
const DUMMY_HASH = argon2.hash('not-a-real-password-pharmaplex');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(input: LoginRequest): Promise<LoginResponse> {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug: input.tenant } });
    const user = tenant
      ? await this.prisma.withTenant(tenant.id, (tx) =>
          tx.user.findUnique({
            where: { tenantId_email: { tenantId: tenant.id, email: input.email.toLowerCase() } },
            include: { customRole: true },
          }),
        )
      : null;

    const ok = await argon2.verify(user?.passwordHash ?? (await DUMMY_HASH), input.password);
    if (!tenant || !user || !user.active || !ok) throw new UnauthorizedException('Wrong organisation, email or password');

    const role = user.customRole?.baseRole ?? user.role;
    const claims: JwtClaims = { sub: user.id, tid: tenant.id, role, loc: user.locationId };
    const accessToken = await this.jwt.signAsync(claims);
    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role,
        locationId: user.locationId,
        roleId: user.roleId,
        roleName: user.customRole?.name ?? roleLabel(user.role),
        permissions: permissionsFor(user.role, user.customRole),
        tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name, currency: tenant.currency },
      },
    };
  }

  async me(auth: AuthContext): Promise<SessionUser> {
    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const user = await tx.user.findUnique({ where: { id: auth.userId }, include: { tenant: true, customRole: true } });
      if (!user || !user.active) throw new UnauthorizedException();
      return {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.customRole?.baseRole ?? user.role,
        locationId: user.locationId,
        roleId: user.roleId,
        roleName: user.customRole?.name ?? roleLabel(user.role),
        permissions: permissionsFor(user.role, user.customRole),
        tenant: { id: user.tenant.id, slug: user.tenant.slug, name: user.tenant.name, currency: user.tenant.currency },
      };
    });
  }
}
