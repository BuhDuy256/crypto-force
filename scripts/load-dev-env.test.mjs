// Verifies `scripts/load-dev-env.mjs` preload behavior for local `pnpm dev` in API and Worker:
// overrides stale inherited environment variables with values from `.env`, logs only overridden
// variable names to stderr (never secret values), loads unset variables cleanly, stays silent when
// inherited values already match `.env`, handles missing `.env` files, and ensures `apps/api` and
// `apps/worker` dev scripts keep the preload and `.env` watch wiring without altering `start`.
//
// Environment: spawns isolated Node child processes using temporary `.env` files under `os.tmpdir()`
// passed via `CRYPTO_FORCE_DEV_ENV_FILE`; never reads or mutates the repository `.env`.
// Run: `node --test scripts/load-dev-env.test.mjs` (also included in `pnpm check:rules`).
// Expected results: local `pnpm dev` uses `.env` as the source of truth even when a parent shell or
// OS environment holds an outdated key, without leaking secret values to stderr.
// Fault verification: removing the override assignment in `load-dev-env.mjs` fails test 1 (child
// receives `stale-secret-value` instead of `fresh-secret-value`); removing `dev` script flags fails
// test 5.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '..');
const preloadUrl = pathToFileURL(join(import.meta.dirname, 'load-dev-env.mjs')).href;

/**
 * @param {{ envFilePath: string; extraEnv?: Record<string, string | undefined>; keys: string[] }} options
 */
function runPreloadedChild({ envFilePath, extraEnv = {}, keys }) {
  const unsetKeys = new Set(
    Object.entries(extraEnv)
      .filter(([, value]) => value === undefined)
      .map(([key]) => key),
  );
  const childEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !unsetKeys.has(key)),
  );

  childEnv.CRYPTO_FORCE_DEV_ENV_FILE = envFilePath;

  for (const [key, value] of Object.entries(extraEnv)) {
    if (value !== undefined) {
      childEnv[key] = value;
    }
  }

  const script = `console.log(JSON.stringify(${JSON.stringify(keys)}.map((k) => [k, process.env[k] ?? null])));`;
  const result = spawnSync(process.execPath, ['--import', preloadUrl, '-e', script], {
    env: childEnv,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, `Child exited with ${result.status}: ${result.stderr}`);

  return {
    values: Object.fromEntries(JSON.parse(result.stdout.trim())),
    stderr: result.stderr,
  };
}

test('overrides a stale inherited variable from .env and warns with key name only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cf-dev-env-'));

  try {
    const envFile = join(dir, '.env');

    writeFileSync(
      envFile,
      'RIVER_API_KEY=fresh-secret-value\nRIVER_MODEL=deepseek-ai/DeepSeek-V4.1-Flash-1017\n',
    );

    const { values, stderr } = runPreloadedChild({
      envFilePath: envFile,
      extraEnv: { RIVER_API_KEY: 'stale-secret-value', RIVER_MODEL: undefined },
      keys: ['RIVER_API_KEY', 'RIVER_MODEL'],
    });

    assert.equal(values.RIVER_API_KEY, 'fresh-secret-value');
    assert.equal(values.RIVER_MODEL, 'deepseek-ai/DeepSeek-V4.1-Flash-1017');
    assert.match(
      stderr,
      /\[dev-env\] Replaced inherited environment variables with values from \.env: RIVER_API_KEY\./,
    );
    assert.doesNotMatch(stderr, /stale-secret-value/);
    assert.doesNotMatch(stderr, /fresh-secret-value/);
    assert.doesNotMatch(stderr, /RIVER_MODEL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loads unset variables from .env without printing a warning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cf-dev-env-'));

  try {
    const envFile = join(dir, '.env');

    writeFileSync(envFile, 'CF_TEST_ONLY_VAR=loaded-from-file\n');

    const { values, stderr } = runPreloadedChild({
      envFilePath: envFile,
      extraEnv: { CF_TEST_ONLY_VAR: undefined },
      keys: ['CF_TEST_ONLY_VAR'],
    });

    assert.equal(values.CF_TEST_ONLY_VAR, 'loaded-from-file');
    assert.equal(stderr, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stays silent when an inherited variable already matches .env', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cf-dev-env-'));

  try {
    const envFile = join(dir, '.env');

    writeFileSync(envFile, 'RIVER_API_KEY=same-value\n');

    const { values, stderr } = runPreloadedChild({
      envFilePath: envFile,
      extraEnv: { RIVER_API_KEY: 'same-value' },
      keys: ['RIVER_API_KEY'],
    });

    assert.equal(values.RIVER_API_KEY, 'same-value');
    assert.equal(stderr, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('does not fail when the .env file does not exist', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cf-dev-env-'));

  try {
    const missingEnvFile = join(dir, 'missing.env');
    const { values, stderr } = runPreloadedChild({
      envFilePath: missingEnvFile,
      extraEnv: { RIVER_API_KEY: 'kept-when-missing' },
      keys: ['RIVER_API_KEY'],
    });

    assert.equal(values.RIVER_API_KEY, 'kept-when-missing');
    assert.equal(stderr, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('apps/api and apps/worker dev scripts preload load-dev-env.mjs and watch .env without changing start', () => {
  for (const app of ['apps/api', 'apps/worker']) {
    const manifest = JSON.parse(readFileSync(join(root, app, 'package.json'), 'utf8'));
    const devScript = String(manifest.scripts?.dev ?? '');
    const startScript = String(manifest.scripts?.start ?? '');

    assert.match(devScript, /--include \.\.\/\.\.\/\.env\b/, `${app} dev script must watch .env`);
    assert.match(
      devScript,
      /--import \.\.\/\.\.\/scripts\/load-dev-env\.mjs\b/,
      `${app} dev script must preload scripts/load-dev-env.mjs`,
    );
    assert.doesNotMatch(
      startScript,
      /load-dev-env\.mjs/,
      `${app} production start script must preserve process.env precedence`,
    );
  }
});
