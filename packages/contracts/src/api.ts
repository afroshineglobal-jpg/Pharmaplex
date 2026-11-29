// API standards (implementation architecture, section 5) for routes under
// /api/v1. Existing MVP routes under /api keep their current shapes until they
// move into the module layout.

import { z } from 'zod';

/** Error codes shared by every module. Module codes use their own prefix (CD_, IMPORT_, ...). */
export const CORE_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VERSION_CONFLICT',
  'PRECONDITION_FAILED',
  'LOCKED',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
] as const;
export type CoreErrorCode = (typeof CORE_ERROR_CODES)[number];

/** Any error code: a core code or a module code such as CD_SIGNATURE_REAUTH_REQUIRED. */
export const errorCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/, 'Error codes are UPPER_SNAKE_CASE');
export type ErrorCode = CoreErrorCode | (string & {});

export const apiMetaSchema = z.object({
  requestId: z.string(),
  nextCursor: z.string().nullable().optional(),
});
export type ApiMeta = z.infer<typeof apiMetaSchema>;

/** One field problem in a VALIDATION_FAILED error. */
export const fieldIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
  code: z.string(),
});
export type FieldIssue = z.infer<typeof fieldIssueSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Success envelope: `{ data, meta }`. */
export const apiSuccessSchema = <T extends z.ZodTypeAny>(data: T) => z.object({ data, meta: apiMetaSchema });
export type ApiSuccess<T> = { data: T; meta: ApiMeta };

/** Cursor paging query: `?cursor=&limit=` (limit 1 to 200, default 50). */
export const cursorQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type CursorQuery = z.infer<typeof cursorQuerySchema>;

/** What a list handler returns; the envelope moves `nextCursor` into `meta`. */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

/** GET /api/v1/meta */
export const serviceInfoSchema = z.object({
  service: z.string(),
  version: z.string(),
  environment: z.string(),
  time: z.string(),
});
export type ServiceInfo = z.infer<typeof serviceInfoSchema>;

/** GET /api/v1/meta/context: who the server thinks the caller is. */
export const requestContextInfoSchema = z.object({
  requestId: z.string(),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  role: z.string(),
  locationId: z.string().uuid().nullable(),
});
export type RequestContextInfo = z.infer<typeof requestContextInfoSchema>;

/** GET /health/ready */
export const readinessSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.record(z.enum(['up', 'down', 'not_configured'])),
});
export type Readiness = z.infer<typeof readinessSchema>;

/** POST /api/v1/diagnostics/pings */
export const recordPingSchema = z.object({
  note: z.string().trim().min(1).max(200).optional(),
});
export type RecordPing = z.infer<typeof recordPingSchema>;

export const pingRecordedSchema = z.object({
  pingId: z.string().uuid(),
  eventId: z.string().uuid(),
});
export type PingRecorded = z.infer<typeof pingRecordedSchema>;

/** GET /api/v1/diagnostics/outbox */
export const outboxStatsSchema = z.object({
  unpublished: z.number().int(),
  oldestUnpublishedAt: z.string().nullable(),
  recentPings: z.array(z.object({ eventId: z.string().uuid(), note: z.string().nullable(), occurredAt: z.string() })),
});
export type OutboxStats = z.infer<typeof outboxStatsSchema>;
