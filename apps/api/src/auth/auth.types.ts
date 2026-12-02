import type { Role } from '@pharmaplex/domain';

/** What a signed-in request carries: the verified token, checked against the user's current record. */
export interface AuthContext {
  userId: string;
  tenantId: string;
  /** Built-in role; for a custom role, the role it works like (branch scope, read-only seat). */
  role: Role;
  locationId: string | null;
  /** The custom role, if any (ADR 0010). */
  roleId?: string | null;
  /** Functions this user may perform. */
  permissions: readonly string[];
}

export interface JwtClaims {
  sub: string;
  tid: string;
  role: Role;
  loc: string | null;
}
