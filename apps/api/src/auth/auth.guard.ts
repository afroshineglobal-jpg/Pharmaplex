import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { FUNCTION_INFO, type Permission } from '@pharmaplex/contracts';
import type { Role } from '@pharmaplex/domain';
import { AccessService } from './access';
import type { AuthContext, JwtClaims } from './auth.types';
import { CAN_KEY, IS_PUBLIC, ROLES_KEY } from './decorators';

/**
 * Global guard: every route needs a valid bearer token unless marked @Public().
 * The token says who the user is; their current record says what they may do
 * (role, branch, functions), so a change in Settings applies at once.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; auth?: AuthContext }>();
    const header = req.headers.authorization ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();

    let claims: JwtClaims & { aud?: string };
    try {
      claims = await this.jwt.verifyAsync<JwtClaims & { aud?: string }>(token);
    } catch {
      throw new UnauthorizedException();
    }
    // A shopper's token (aud "shop") never opens staff routes.
    if (claims.aud) throw new UnauthorizedException();
    const access = await this.access.forUser(claims.tid, claims.sub);
    if (!access || !access.active) throw new UnauthorizedException();
    req.auth = {
      userId: claims.sub,
      tenantId: claims.tid,
      role: access.role,
      locationId: access.locationId,
      roleId: access.roleId,
      permissions: access.permissions,
    };

    // The investor seat is read-only everywhere, whatever a route allows.
    const method = (req as { method?: string }).method ?? 'GET';
    if (access.role === 'INVESTOR' && method !== 'GET' && method !== 'HEAD') throw new ForbiddenException('The investor view is read-only');

    const needed = this.reflector.getAllAndOverride<Permission | undefined>(CAN_KEY, targets);
    if (needed && !access.permissions.includes(needed)) {
      throw new ForbiddenException(`Your role cannot do this (${FUNCTION_INFO[needed]?.label ?? needed})`);
    }
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (roles && !roles.includes(access.role)) throw new ForbiddenException();
    return true;
  }
}
