import { z } from 'zod';

/** Turns "", "true", "1" and so on into a boolean; anything unset uses the default. */
const flag = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === '' ? fallback : !['false', '0', 'no', 'off'].includes(v.toLowerCase()),
    );

/** Empty strings count as "not set", as they do in Docker env files. */
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));

/**
 * Every environment variable the API reads, validated once at start-up.
 * A bad value stops the process with a message naming the variable.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z
      .string({ required_error: 'DATABASE_URL is required' })
      .min(1, 'DATABASE_URL is required')
      .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgresql:// URL'),
    REDIS_URL: optionalText,
    JWT_SECRET: z.string().optional(),
    JWT_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .default(12 * 60 * 60),
    CORS_ORIGIN: optionalText,
    SEED_DEMO: flag(true),
    DEMO_PASSWORD: z.string().min(8).default('Demo@2026!'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
    SERVICE_VERSION: z.string().default('dev'),
    /** Optional key for gateway secrets (ADR 0014); otherwise derived from JWT_SECRET */
    INTEGRATIONS_KEY: optionalText,
  })
  .transform((env, ctx) => {
    const production = env.NODE_ENV === 'production';
    const jwtSecret = env.JWT_SECRET ?? (production ? '' : 'dev-only-secret-change-me-dev-only-secret');
    if (jwtSecret.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 characters',
      });
      return z.NEVER;
    }
    return { ...env, jwtSecret, production };
  });

export type ParsedEnv = z.output<typeof envSchema>;
