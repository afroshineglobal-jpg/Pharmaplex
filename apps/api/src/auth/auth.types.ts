import type { Role } from '@pharmaplex/domain';

/** What a signed-in request carries, taken from the verified access token. */
export interface AuthContext {
  userId: string;
  tenantId: string;
  role: Role;
  locationId: string | null;
}

export interface JwtClaims {
  sub: string;
  tid: string;
  role: Role;
  loc: string | null;
}
