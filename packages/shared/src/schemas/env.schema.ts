import { z } from 'zod';

const nodeEnvSchema = z.enum(['development', 'test', 'production']).default('development');

const logLevelSchema = z
  .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  .default('info');

/** Environment variables shared by every backend process (API and Worker). */
export const backendEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const redisUrlSchema = z.url({ protocol: /^rediss?$/ }).default('redis://localhost:6379');

const riverEnvFields = {
  /** River AI API key for strategy extraction (ADR-021) and news sentiment (ADR-032). */
  RIVER_API_KEY: optionalString,
  RIVER_BASE_URL: z.url({ protocol: /^https?$/ }).default('https://api.river.ai/v1'),
  RIVER_MODEL: z.string().trim().min(1).default('deepseek-ai/DeepSeek-V4.1-Flash-1017'),
};

export const apiEnvSchema = backendEnvSchema
  .extend({
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    /** Signs session cookies and verification tokens. Generate with `openssl rand -base64 32`. */
    BETTER_AUTH_SECRET: z.string().min(32),
    /** Public origin of the web app; auth links in emails and trusted origins derive from it. */
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
    RESEND_API_KEY: optionalString,
    /** Sender address on a domain verified in Resend, e.g. `Crypto Force <auth@example.com>`. */
    EMAIL_FROM: optionalString,
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(20),
    WS_MAX_CONNECTIONS_PER_USER: z.coerce.number().int().min(1).default(4),
    /** Separate quota for `/api/backtests/ws` (ADR-019). */
    WS_SEARCH_MAX_CONNECTIONS_PER_USER: z.coerce.number().int().min(1).default(5),
    WS_BACKTEST_MAX_CONNECTIONS_PER_USER: z.coerce.number().int().min(1).default(4),
    BINANCE_WS_URL: z.url({ protocol: /^wss?$/ }).default('wss://stream.binance.com:9443/stream'),
    REDIS_URL: redisUrlSchema,
    ...riverEnvFields,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY and EMAIL_FROM are required in production.',
      });
    }

    if (env.NODE_ENV === 'production' && !env.RIVER_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['RIVER_API_KEY'],
        message: 'Set RIVER_API_KEY in production.',
      });
    }

    if (Boolean(env.RESEND_API_KEY) !== Boolean(env.EMAIL_FROM)) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_FROM'],
        message: 'Set RESEND_API_KEY and EMAIL_FROM together.',
      });
    }

    if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_SECRET'],
        message: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together.',
      });
    }
  });

const workerRoleSchema = z.enum(['backtest', 'search', 'news-collect', 'news-analyze']);
const ALL_WORKER_ROLES: readonly z.infer<typeof workerRoleSchema>[] = [
  'backtest',
  'search',
  'news-collect',
  'news-analyze',
];

const workerRolesEnvSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => {
    if (!value) return [...ALL_WORKER_ROLES];

    return [
      ...new Set(
        value
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      ),
    ];
  })
  .pipe(z.array(workerRoleSchema).min(1));

export const workerEnvSchema = backendEnvSchema.extend({
  WORKER_ROLES: workerRolesEnvSchema,
  SEARCH_WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(8),
  BACKTEST_WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(2),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(10),
  REDIS_URL: redisUrlSchema,
  ...riverEnvFields,
  NEWS_SENTIMENT_PROMPT_VERSION: z.string().trim().min(1).default('v1'),
  NEWS_CRAWL_CONCURRENCY: z.coerce.number().int().min(1).default(2),
  NEWS_SENTIMENT_CONCURRENCY: z.coerce.number().int().min(1).default(2),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;
