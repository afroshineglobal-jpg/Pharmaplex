import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@pharmaplex/domain';
import type { AuthContext, JwtClaims } from './auth.types';
import { IS_PUBLIC, ROLES_KEY } from './decorators';

/** Global guard: every route needs a valid bearer token unless marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; auth?: AuthContext }>();
    const header = req.headers.authorization ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();

    let claims: JwtClaims;
    try {
      claims = await this.jwt.verifyAsync<JwtClaims>(token);
    } catch {
      throw new UnauthorizedException();
    }
    req.auth = { userId: claims.sub, tenantId: claims.tid, role: claims.role, locationId: claims.loc };

    // The investor seat is read-only everywhere, whatever a route allows.
    const method = (req as { method?: string }).method ?? 'GET';
    if (claims.role === 'INVESTOR' && method !== 'GET' && method !== 'HEAD') throw new ForbiddenException('The investor view is read-only');

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (roles && !roles.includes(claims.role)) throw new ForbiddenException();
    return true;
  }
}
