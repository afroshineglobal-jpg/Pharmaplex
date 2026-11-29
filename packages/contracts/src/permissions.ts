// Permission codes and the role-to-permission map (implementation
// architecture, section 10). Codes are "context.resource.action". The API
// checks them on every command and query; the web apps use the same map to
// hide what a user cannot do.
//
// P0 holds only the platform's own permissions. Each bounded context adds its
// codes here as it is built; P1 adds the frozen roles (SUPERINTENDENT,
// ACCOUNTANT, COURIER, IMPORT_OFFICER) and the full map.

import type { z } from 'zod';
import type { roleSchema } from './index.js';

export type RoleCode = z.infer<typeof roleSchema>;

export const PERMISSIONS = {
  /** Record a diagnostic ping event (checks the command pipeline and outbox end to end). */
  'diagnostics.ping.create': ['OWNER'],
  /** See outbox counts and recent pings. */
  'diagnostics.outbox.read': ['OWNER'],
} as const satisfies Record<string, readonly RoleCode[]>;

export type Permission = keyof typeof PERMISSIONS;

/** Bump when the map changes, so issued tokens are refreshed (P1). */
export const PERMISSION_MAP_VERSION = 1;

/** True when `role` holds `permission`. Unknown permissions are denied. */
export function roleCan(role: string | null | undefined, permission: string): boolean {
  if (!role) return false;
  const allowed = (PERMISSIONS as Record<string, readonly string[]>)[permission];
  return !!allowed && allowed.includes(role);
}
