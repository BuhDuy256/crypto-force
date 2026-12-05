/**
 * Verifies shared environment Zod contracts for API and River AI settings.
 * Environment: pure Vitest unit test with no external dependencies, network, or real process.env reads.
 * Run: `pnpm --filter @crypto-force/shared test`
 * Expected results: derived from ADR-021 (RIVER_API_KEY required in production, optional in
 * development/test; defaults for RIVER_BASE_URL and RIVER_MODEL).
 */
import { describe, expect, it } from 'vitest';
import { apiEnvSchema } from '../src/schemas/env.schema';

const baseApiEnv = {
  DATABASE_URL: 'postgres://crypto_force:crypto_force@localhost:5432/crypto_force',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:5173',
};

describe('apiEnvSchema River AI configuration', () => {
  it('accepts development without RIVER_API_KEY and sets River AI defaults', () => {
    expect(
      apiEnvSchema.parse({
        ...baseApiEnv,
        NODE_ENV: 'development',
      }),
    ).toMatchObject({
      RIVER_BASE_URL: 'https://api.river.ai/v1',
      RIVER_MODEL: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
    });
    expect(
      apiEnvSchema.parse({
        ...baseApiEnv,
        NODE_ENV: 'development',
        RIVER_API_KEY: '   ',
      }).RIVER_API_KEY,
    ).toBeUndefined();
  });

  it('rejects production without RIVER_API_KEY', () => {
    expect(
      apiEnvSchema.safeParse({
        ...baseApiEnv,
        NODE_ENV: 'production',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'Crypto Force <auth@example.com>',
      }).success,
    ).toBe(false);

    expect(
      apiEnvSchema.safeParse({
        ...baseApiEnv,
        NODE_ENV: 'production',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'Crypto Force <auth@example.com>',
        RIVER_API_KEY: '   ',
      }).success,
    ).toBe(false);
  });

  it('accepts production when RIVER_API_KEY, RESEND_API_KEY, and EMAIL_FROM are set', () => {
    expect(
      apiEnvSchema.parse({
        ...baseApiEnv,
        NODE_ENV: 'production',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'Crypto Force <auth@example.com>',
        RIVER_API_KEY: 'river_prod_key',
      }),
    ).toMatchObject({
      RIVER_API_KEY: 'river_prod_key',
    });
  });
});

it('defaults Search socket capacity to five and rejects zero', () => {
  const input = {
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    BETTER_AUTH_URL: 'http://localhost:5173',
  };

  expect(apiEnvSchema.parse(input).WS_SEARCH_MAX_CONNECTIONS_PER_USER).toBe(5);
  expect(apiEnvSchema.safeParse({ ...input, WS_SEARCH_MAX_CONNECTIONS_PER_USER: 0 }).success).toBe(
    false,
  );
});
