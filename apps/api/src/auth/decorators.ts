import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission } from '@pharmaplex/contracts';
import type { Role } from '@pharmaplex/domain';
import type { AuthContext } from './auth.types';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Older role check; new routes use @Can(). */
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** The function a route needs (@pharmaplex/contracts PERMISSIONS). The auth guard checks it. */
export const CAN_KEY = 'can';
export const Can = (permission: Permission) => SetMetadata(CAN_KEY, permission);

export const Auth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  return ctx.switchToHttp().getRequest<{ auth: AuthContext }>().auth;
});
