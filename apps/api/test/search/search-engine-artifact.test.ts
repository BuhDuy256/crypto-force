// Tests the API artifact provider (file digest, ABI check) and artifact registration.
// It runs against <POSTGRES_DB>_test, which apps/api/test/global-setup.ts rebuilds.
// Run: pnpm db:up, pnpm --filter @crypto-force/engine build, then
// pnpm --filter @crypto-force/api test -- test/search/search-engine-artifact.test.ts
// Expected results: docs/architecture/21-database.md, Snapshot bất biến và Retry.
// Fault evidence: an absent module fails collection. A removed ABI check accepts an
// ABI 2 file. A missing ON CONFLICT fails the double registration.
// Results: docs/build/feat/discovery/implementation/reports/task-21-artifact-loader.md.
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import {
  defaultSearchEngineArtifactPath,
  loadSearchEngineArtifactFile,
} from '../../src/providers/search/search-engine-artifact';
import { createSearchArtifactRepository } from '../../src/repositories/search-artifact.repository';
import { getTestDatabaseUrl } from '../test-database';

const artifactPath = fileURLToPath(
  new URL('../../../../packages/engine/dist/search-engine-artifact.mjs', import.meta.url),
);
const manifestPath = fileURLToPath(
  new URL('../../../../packages/engine/dist/search-engine-artifact.json', import.meta.url),
);
const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
let registeredDigest: string | undefined;

async function storedArtifactCount(digest: string): Promise<number> {
  const result = await pool.query(
    'SELECT count(*)::int AS count FROM search_engine_artifacts WHERE digest = $1',
    [digest],
  );

  return (result.rows[0] as { count: number }).count;
}

afterAll(async () => {
  if (registeredDigest !== undefined) {
    await pool.query('DELETE FROM search_engine_artifacts WHERE digest = $1', [registeredDigest]);
  }
  await pool.end();
});

it('loads the built artifact file with its digest and engine version', async () => {
  expect(defaultSearchEngineArtifactPath()).toBe(artifactPath);
  const expectedDigest = createHash('sha256')
    .update(await readFile(artifactPath))
    .digest('hex');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { engineVersion: string };

  expect(await loadSearchEngineArtifactFile(artifactPath)).toMatchObject({
    digest: expectedDigest,
    abiVersion: 1,
    engineVersion: manifest.engineVersion,
  });
});

it('rejects a file with another ABI version', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'cf-api-artifact-'));

  try {
    const path = join(folder, 'artifact.mjs');

    await writeFile(path, 'export const SEARCH_ENGINE_ABI_VERSION = 2;');
    await expect(loadSearchEngineArtifactFile(path)).rejects.toThrow(/ARTIFACT_ABI_UNSUPPORTED/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it('registers the artifact one time', async () => {
  const loaded = await loadSearchEngineArtifactFile(artifactPath);

  registeredDigest = loaded.digest;
  const repository = createSearchArtifactRepository(db);

  await repository.register(loaded);
  await repository.register(loaded);
  expect(await storedArtifactCount(loaded.digest)).toBe(1);
});
