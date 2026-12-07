// Tests artifact registration and verified loading after a digest check.
// It runs against the throwaway worker Search database that
// apps/worker/test/support/search-database.ts rebuilds from apps/api/drizzle/*.sql.
// Run: pnpm db:up, pnpm --filter @crypto-force/engine build, then
// pnpm --filter @crypto-force/worker exec vitest run test/search/artifact-loader.test.ts
// Expected results: docs/architecture/21-database.md, Snapshot bất biến và Retry.
// Fault evidence: an absent module fails collection. A digest check after the file write
// fails the mismatch test. A skipped cache hash check fails the rewrite test.
// Results: docs/build/feat/discovery/implementation/reports/task-21-artifact-loader.md.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  assertSameNodeMajor,
  createSearchArtifactLoader,
  defaultSearchEngineArtifactPath,
  registerWorkerSearchArtifact,
} from '../../src/search/artifact-loader';
import { createSearchTestDatabase } from '../support/search-database';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
let pool: pg.Pool;
let cache: string;
let builtDigest: string;
let bytes: Buffer;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
  cache = await mkdtemp(join(tmpdir(), 'cf-artifact-test-'));
  bytes = await readFile(defaultSearchEngineArtifactPath());
  builtDigest = (await registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath()))
    .digest;
}, 60_000);
afterAll(async () => {
  await pool.end();
});
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (error: unknown) => (error instanceof Error && 'code' in error ? error.code : 'other'),
  );

it('registers the built artifact one time with its file digest', async () => {
  await registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath());
  expect(builtDigest).toBe(sha(bytes));
  expect(
    (await pool.query('SELECT 1 FROM search_engine_artifacts WHERE digest = $1', [builtDigest]))
      .rowCount,
  ).toBe(1);
});
it('loads an older artifact by digest after a newer artifact is registered', async () => {
  const variantPath = join(cache, 'variant.mjs');
  const variantBytes = Buffer.concat([bytes, Buffer.from('\n// variant\n')]);
  const variantDigest = sha(variantBytes);

  await writeFile(variantPath, variantBytes);
  expect((await registerWorkerSearchArtifact(pool, variantPath)).digest).toBe(variantDigest);
  const loader = createSearchArtifactLoader({ pool, cacheDirectory: cache });

  expect((await loader.load(builtDigest)).path).toBe(join(cache, `${builtDigest}.mjs`));
  expect(
    (await loader.load(builtDigest)).module.openSearchStream({
      configuration: createDefaultSearchConfiguration(7),
    }).domainSize,
  ).toMatch(/^[1-9][0-9]*$/);
  expect((await loader.load(variantDigest)).path).toBe(join(cache, `${variantDigest}.mjs`));
}, 60_000);
it('rejects bytes that do not match the digest before it writes a file', async () => {
  const wrong = 'c'.repeat(64);

  await pool.query(
    'INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, $2, $3, $4)',
    [wrong, 'x', bytes.length, bytes],
  );
  expect(await code(createSearchArtifactLoader({ pool, cacheDirectory: cache }).load(wrong))).toBe(
    'ARTIFACT_DIGEST_MISMATCH',
  );
  expect(existsSync(join(cache, `${wrong}.mjs`))).toBe(false);
});
it('rejects a digest that has no row', async () => {
  expect(
    await code(createSearchArtifactLoader({ pool, cacheDirectory: cache }).load('d'.repeat(64))),
  ).toBe('ARTIFACT_MISSING');
});
it('writes the file again when the cached file changed', async () => {
  await writeFile(join(cache, `${builtDigest}.mjs`), 'export const SEARCH_ENGINE_ABI_VERSION = 2;');
  await createSearchArtifactLoader({ pool, cacheDirectory: cache }).load(builtDigest);
  expect(sha(await readFile(join(cache, `${builtDigest}.mjs`)))).toBe(builtDigest);
});
it('rejects a replay on another Node major version', () => {
  expect(() => {
    assertSameNodeMajor(Number.parseInt(process.versions.node, 10));
  }).not.toThrow();
  expect(() => {
    assertSameNodeMajor(Number.parseInt(process.versions.node, 10) + 1);
  }).toThrow(/NODE_MAJOR_MISMATCH/);
});
