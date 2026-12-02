import { envSchema } from './platform/config/env.schema';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string | null;
  jwtSecret: string;
  jwtTtlSeconds: number;
  corsOrigin: string | null;
  production: boolean;
  /** development, test or production */
  environment: 'development' | 'test' | 'production';
  /** Demo company loaded and resettable (SEED_DEMO is not "false") */
  demoEnabled: boolean;
  demoPassword: string;
  /** pino level; defaults to info, and warn under tests */
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  /** Shown by GET /api/v1/meta; set to the image tag in deployments */
  serviceVersion: string;
  /** Key for gateway secrets; null means derived from jwtSecret (ADR 0014) */
  integrationsKey: string | null;
}

/**
 * Reads and validates the environment once. Throws one error listing every
 * bad variable, so a misconfigured container stops at start-up.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    jwtSecret: e.jwtSecret,
    jwtTtlSeconds: e.JWT_TTL_SECONDS,
    corsOrigin: e.CORS_ORIGIN,
    production: e.production,
    environment: e.NODE_ENV,
    demoEnabled: e.SEED_DEMO,
    demoPassword: e.DEMO_PASSWORD,
    logLevel: e.LOG_LEVEL ?? (e.NODE_ENV === 'test' ? 'warn' : 'info'),
    serviceVersion: e.SERVICE_VERSION,
    integrationsKey: e.INTEGRATIONS_KEY ?? null,
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
