import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().default('pglite://infrastructure/storage/pgdata'),
  CORS_ORIGIN: z.string().default('http://127.0.0.1:5173,http://localhost:5173'),
  SESSION_COOKIE_NAME: z.string().default('obscura_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(200),
  STORAGE_ROOT: z.string().default('infrastructure/storage/uploads'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(524_288_000).default(52_428_800),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(overrides: Partial<Record<keyof AppConfig, unknown>> = {}): AppConfig {
  return envSchema.parse({
    ...process.env,
    ...overrides,
  });
}
