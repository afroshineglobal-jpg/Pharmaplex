export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string | null;
  jwtSecret: string;
  jwtTtlSeconds: number;
  corsOrigin: string | null;
  production: boolean;
  /** Demo company loaded and resettable (SEED_DEMO is not "false") */
  demoEnabled: boolean;
  demoPassword: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const production = env.NODE_ENV === 'production';
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const jwtSecret = env.JWT_SECRET ?? (production ? '' : 'dev-only-secret-change-me-dev-only-secret');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl,
    redisUrl: env.REDIS_URL || null,
    jwtSecret,
    jwtTtlSeconds: Number(env.JWT_TTL_SECONDS ?? 12 * 60 * 60),
    corsOrigin: env.CORS_ORIGIN || null,
    production,
    demoEnabled: env.SEED_DEMO !== 'false',
    demoPassword: env.DEMO_PASSWORD ?? 'Demo@2026!',
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
