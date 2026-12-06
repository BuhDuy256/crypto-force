// Preload for local `pnpm dev` in apps/api and apps/worker.
// Loads the repository root `.env` so local edits take precedence over stale shell or OS
// environment variables, and warns on stderr with key names only when an inherited variable differs.
// Production (`start`) and E2E or unit tests do not preload this file, preserving standard
// process.env precedence outside local development.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const envFilePath =
  process.env.CRYPTO_FORCE_DEV_ENV_FILE || join(import.meta.dirname, '..', '.env');

if (existsSync(envFilePath)) {
  const parsed = parseEnv(readFileSync(envFilePath, 'utf8'));
  const overriddenKeys = [];

  for (const [key, value] of Object.entries(parsed)) {
    const inherited = process.env[key];

    if (inherited !== undefined && inherited !== value) {
      overriddenKeys.push(key);
    }

    process.env[key] = value;
  }

  if (overriddenKeys.length > 0) {
    process.stderr.write(
      `[dev-env] Replaced inherited environment variables with values from .env: ${overriddenKeys.join(', ')}.\n`,
    );
  }
}
