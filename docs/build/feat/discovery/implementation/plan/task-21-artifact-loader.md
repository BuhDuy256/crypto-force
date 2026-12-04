# Task 21: Artifact Loader and Registration

Read this file to register the Search artifact and load it after a digest check.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions` and `Worker test fixtures`)
- `plan/phase-5-design.md` (the rows `Engine artifact`, `Artifact ABI`, `Artifact store`, `Loader`, `Node version`)
- `packages/engine/src/artifact/entry.ts`, `packages/engine/package.json`, `packages/shared/src/types/search-ports.ts`
- `apps/api/src/database/schema/search.ts` (the table `searchEngineArtifacts`)
- `docs/conventions/project-structure.md` (the heading `API: layer-based`)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `.agents/skills/codebase-design/SKILL.md`

**Files:**

- Change: `packages/engine/package.json` (`exports`), `packages/shared/src/types/search-ports.ts`, `packages/shared/src/index.ts`
- Create: `apps/worker/src/search/artifact-loader.ts`
- Create: `apps/api/src/providers/search/search-engine-artifact.ts`, `apps/api/src/repositories/search-artifact.repository.ts`
- Test: `apps/worker/test/search/artifact-loader.test.ts`, `apps/api/test/search/search-engine-artifact.test.ts`

**Interfaces:**

- Uses: `createSearchTestDatabase` from `apps/worker/test/support/search-database.ts`. `createDefaultSearchConfiguration` from `@crypto-force/shared`. `Database` from `apps/api/src/database/client.ts`.
- Produces:

```ts
// packages/shared/src/types/search-ports.ts (type export from the shared index)
export interface SearchEngineArtifactModule {
  SEARCH_ENGINE_ABI_VERSION: number;
  describeArtifact(): { abiVersion: 1; engineVersion: string; generatorVersions: { random: string; domain_guided: string } };
  openSearchStream(input: { configuration: unknown }): {
    generatorId: string; generatorVersion: string; domainSize: string; excludedCount: string; requiredWarmupBars: number;
    next(): { sequence: number; identity: string; definition: unknown } | null;
  };
  evaluateSearchCandidate(input: { definition: unknown; config: unknown; candles: Float64Array; cancelFlag?: Int32Array }):
    | { kind: 'success'; metrics: { score: number; netReturnPercent: number; maxDrawdownPercent: number; winRatePercent: number; totalTrades: number; profitFactor: number | null; sharpeRatio: number | null } }
    | { kind: 'failure'; code: string; message: string };
}
// apps/worker/src/search/artifact-loader.ts
export type SearchArtifactErrorCode = 'ARTIFACT_MISSING' | 'ARTIFACT_DIGEST_MISMATCH' | 'ARTIFACT_ABI_UNSUPPORTED' | 'NODE_MAJOR_MISMATCH';
export class SearchArtifactError extends Error { constructor(readonly code: SearchArtifactErrorCode); }
export function currentNodeMajor(): number;
export function assertSameNodeMajor(manifestNodeMajor: number, current?: number): void;
export function defaultSearchEngineArtifactPath(): string;
export async function registerWorkerSearchArtifact(pool: Pool, path: string): Promise<{ digest: string; engineVersion: string }>;
export interface SearchArtifactLoader { load(digest: string): Promise<{ path: string; module: SearchEngineArtifactModule }>; }
export function createSearchArtifactLoader(options: { pool: Pool; cacheDirectory?: string }): SearchArtifactLoader;
// apps/api/src/providers/search/search-engine-artifact.ts
export interface LoadedSearchEngineArtifact { digest: string; bytes: Buffer; abiVersion: 1; engineVersion: string; module: SearchEngineArtifactModule; }
export async function loadSearchEngineArtifactFile(path: string): Promise<LoadedSearchEngineArtifact>;
export function defaultSearchEngineArtifactPath(): string;
// apps/api/src/repositories/search-artifact.repository.ts
export function createSearchArtifactRepository(db: Database): { register(artifact: Pick<LoadedSearchEngineArtifact, 'digest' | 'abiVersion' | 'engineVersion' | 'bytes'>): Promise<void> };
```

**Rules:**

- `packages/engine/package.json` adds the export `"./search-engine-artifact.mjs": "./dist/search-engine-artifact.mjs"`. `defaultSearchEngineArtifactPath()` returns `fileURLToPath(import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs'))`.
- `load(digest)` does these steps in order: (1) select `bytes` and `abi_version` by digest, else `ARTIFACT_MISSING`. (2) SHA-256 hex of the bytes must equal the digest, else `ARTIFACT_DIGEST_MISMATCH`. No file is written before this check. (3) `abi_version` must be 1, else `ARTIFACT_ABI_UNSUPPORTED`. (4) The path is `<cacheDirectory>/<digest>.mjs`. The default directory is `join(os.tmpdir(), 'crypto-force-search-artifacts')`. When the file exists and its SHA-256 equals the digest, keep it. Else write `<digest>.<randomUUID()>.tmp` and rename it to the path. (5) `import(pathToFileURL(path).href)`. The module must export `SEARCH_ENGINE_ABI_VERSION === 1`, else `ARTIFACT_ABI_UNSUPPORTED`.
- The loader keeps one promise for each digest. A rejected promise leaves the map, so a later call tries again.
- `registerWorkerSearchArtifact` and the API `register` insert `(digest, abi_version, engine_version, byte_size, bytes)` with `ON CONFLICT (digest) DO NOTHING`. `engine_version` comes from `describeArtifact()` of the imported file.
- `assertSameNodeMajor` throws `NODE_MAJOR_MISMATCH` when the two majors differ. `currentNodeMajor()` reads `process.versions.node`.
- The API provider does not import `database/` or Drizzle (lint rule `provider-layers`). It reads the file, computes the digest, imports the file, and checks the ABI.

**STOP when:** `import.meta.resolve` of the engine export fails in the worker or API test.

**Forbidden:** Import engine source (`@crypto-force/engine` index) in the loader or the provider. Load an artifact without the digest check.

- [ ] **Step 1: Write the failing tests**

Run `pnpm --filter @crypto-force/engine build` first. Create the worker test with a Testware header and this code:

```ts
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { assertSameNodeMajor, createSearchArtifactLoader, currentNodeMajor, defaultSearchEngineArtifactPath, registerWorkerSearchArtifact, SearchArtifactError } from '../../src/search/artifact-loader';
import { createSearchTestDatabase } from '../support/search-database';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
let pool: pg.Pool; let cache: string; let builtDigest: string; let bytes: Buffer;
beforeAll(async () => {
  pool = await createSearchTestDatabase();
  cache = await mkdtemp(join(tmpdir(), 'cf-artifact-test-'));
  bytes = await readFile(defaultSearchEngineArtifactPath());
  builtDigest = (await registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath())).digest;
}, 60_000);
afterAll(async () => { await pool.end(); });
const code = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: unknown) => (error instanceof SearchArtifactError ? error.code : 'other'));

it('registers the built artifact one time with its file digest', async () => {
  await registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath());
  expect(builtDigest).toBe(sha(bytes));
  expect((await pool.query('SELECT 1 FROM search_engine_artifacts WHERE digest = $1', [builtDigest])).rowCount).toBe(1);
});
it('loads an older artifact by digest after a newer artifact is registered', async () => {
  const variantPath = join(cache, 'variant.mjs');
  await writeFile(variantPath, Buffer.concat([bytes, Buffer.from('\n// variant\n')]));
  const variant = await registerWorkerSearchArtifact(pool, variantPath);
  const loader = createSearchArtifactLoader({ pool, cacheDirectory: cache });
  const older = await loader.load(builtDigest);
  expect(older.path).toBe(join(cache, `${builtDigest}.mjs`));
  expect(older.module.openSearchStream({ configuration: createDefaultSearchConfiguration(7) }).domainSize).toMatch(/^[1-9][0-9]*$/);
  expect((await loader.load(variant.digest)).path).not.toBe(older.path);
});
it('rejects bytes that do not match the digest before it writes a file', async () => {
  const wrong = 'c'.repeat(64);
  await pool.query('INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, $2, $3, $4)', [wrong, 'x', bytes.length, bytes]);
  expect(await code(createSearchArtifactLoader({ pool, cacheDirectory: cache }).load(wrong))).toBe('ARTIFACT_DIGEST_MISMATCH');
  expect(existsSync(join(cache, `${wrong}.mjs`))).toBe(false);
});
it('rejects a digest that has no row', async () => {
  expect(await code(createSearchArtifactLoader({ pool, cacheDirectory: cache }).load('d'.repeat(64)))).toBe('ARTIFACT_MISSING');
});
it('writes the file again when the cached file changed', async () => {
  await writeFile(join(cache, `${builtDigest}.mjs`), 'export const SEARCH_ENGINE_ABI_VERSION = 2;');
  await createSearchArtifactLoader({ pool, cacheDirectory: cache }).load(builtDigest);
  expect(sha(await readFile(join(cache, `${builtDigest}.mjs`)))).toBe(builtDigest);
});
it('rejects a replay on another Node major version', () => {
  expect(() => assertSameNodeMajor(currentNodeMajor())).not.toThrow();
  expect(() => assertSameNodeMajor(currentNodeMajor() + 1)).toThrow(SearchArtifactError);
});
```

Create the API test with a Testware header. It uses `createDatabase(getTestDatabaseUrl().testUrl)`. Write these tests:

1. `loads the built artifact file with its digest and engine version`: `loadSearchEngineArtifactFile(defaultSearchEngineArtifactPath())` gives `digest` equal to the SHA-256 hex of the file, `abiVersion` 1, and `engineVersion` equal to `engineVersion` in `packages/engine/dist/search-engine-artifact.json`.
2. `rejects a file with another ABI version`: a temporary file with `export const SEARCH_ENGINE_ABI_VERSION = 2;` rejects. The error message contains `ARTIFACT_ABI_UNSUPPORTED`.
3. `registers the artifact one time`: call `register` two times. A count query by digest gives 1.

- [ ] **Step 2: Run the tests and make sure that they fail**

Run `pnpm db:up`. Run `pnpm --filter @crypto-force/worker exec vitest run test/search/artifact-loader.test.ts` and `pnpm --filter @crypto-force/api test -- test/search/search-engine-artifact.test.ts`.
Expected: FAIL on the missing modules.

- [ ] **Step 3: Implement the modules**

Use the `Rules`. Add `SearchEngineArtifactModule` to the existing `export type { ... } from './types/search-ports'` line in the shared index.

- [ ] **Step 4: Run the checks**

Run the two Step 2 commands. Expected: exit code 0.
Run `typecheck` for `shared`, `worker`, and `api` with `pnpm --filter @crypto-force/<name> typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the changed files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only exports of the two new worker and API modules that Tasks 25, 27, 28, and 31 import. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [ ] **Step 5: Display that the tests can fail**

Mutate one item at a time. Run the worker test, record the failure, then restore. Mutations: (1) move the SHA-256 check after the file write. (2) skip the hash check of an existing cache file. Run the test after the last restore. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-21-artifact-loader.md`. Record the artifact digest. State that the test ran on one Node major version.
