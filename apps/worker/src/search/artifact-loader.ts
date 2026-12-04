// Registers the Search engine artifact and loads it only after a digest check.
// The loader keeps a verified copy in a cache directory and imports it by file URL.
// See docs/architecture/21-database.md (Snapshot bất biến và Retry) and ADR-025.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { SearchEngineArtifactModule } from '@crypto-force/shared';
import type pg from 'pg';

export type SearchArtifactErrorCode =
  | 'ARTIFACT_MISSING'
  | 'ARTIFACT_DIGEST_MISMATCH'
  | 'ARTIFACT_ABI_UNSUPPORTED'
  | 'NODE_MAJOR_MISMATCH';

const ERROR_MESSAGES: Record<SearchArtifactErrorCode, string> = {
  ARTIFACT_MISSING: 'The artifact digest has no stored bytes.',
  ARTIFACT_DIGEST_MISMATCH: 'The stored bytes do not match the artifact digest.',
  ARTIFACT_ABI_UNSUPPORTED: 'The artifact uses an unsupported ABI version.',
  NODE_MAJOR_MISMATCH: 'The replay runs on another Node major version.',
};

export class SearchArtifactError extends Error {
  readonly code: SearchArtifactErrorCode;

  constructor(code: SearchArtifactErrorCode, options?: ErrorOptions) {
    super(`${code}: ${ERROR_MESSAGES[code]}`, options);
    this.name = 'SearchArtifactError';
    this.code = code;
  }
}

/** Major version of the running Node.js process. */
export function currentNodeMajor(): number {
  return Number.parseInt(process.versions.node, 10);
}

/** Throws NODE_MAJOR_MISMATCH when the manifest major differs from the current one. */
export function assertSameNodeMajor(manifestNodeMajor: number, current = currentNodeMajor()): void {
  if (manifestNodeMajor !== current) throw new SearchArtifactError('NODE_MAJOR_MISMATCH');
}

/** Absolute path of the built engine artifact inside the engine package. */
export function defaultSearchEngineArtifactPath(): string {
  return fileURLToPath(import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs'));
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function importArtifactModule(path: string): Promise<SearchEngineArtifactModule> {
  const module = (await import(pathToFileURL(path).href)) as Partial<SearchEngineArtifactModule>;
  if (module.SEARCH_ENGINE_ABI_VERSION !== 1) {
    throw new SearchArtifactError('ARTIFACT_ABI_UNSUPPORTED');
  }
  return module as SearchEngineArtifactModule;
}

/** Stores the artifact bytes of one file and returns its digest and engine version. */
export async function registerWorkerSearchArtifact(
  pool: pg.Pool,
  path: string,
): Promise<{ digest: string; engineVersion: string }> {
  const bytes = await readFile(path);
  const digest = sha256(bytes);
  const module = await importArtifactModule(path);
  const { engineVersion } = module.describeArtifact();
  await pool.query(
    `INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes)
     VALUES ($1, 1, $2, $3, $4) ON CONFLICT (digest) DO NOTHING`,
    [digest, engineVersion, bytes.length, bytes],
  );
  return { digest, engineVersion };
}

export interface SearchArtifactLoader {
  load(digest: string): Promise<{ path: string; module: SearchEngineArtifactModule }>;
}

export interface SearchArtifactLoaderOptions {
  pool: pg.Pool;
  cacheDirectory?: string;
}

/** Creates a loader that verifies stored bytes and caches one promise per digest. */
export function createSearchArtifactLoader({
  pool,
  cacheDirectory = join(tmpdir(), 'crypto-force-search-artifacts'),
}: SearchArtifactLoaderOptions): SearchArtifactLoader {
  const pending = new Map<string, Promise<{ path: string; module: SearchEngineArtifactModule }>>();

  async function loadVerified(
    digest: string,
  ): Promise<{ path: string; module: SearchEngineArtifactModule }> {
    const stored = await pool.query(
      'SELECT bytes, abi_version FROM search_engine_artifacts WHERE digest = $1',
      [digest],
    );
    const row = stored.rows[0] as { bytes: Buffer; abi_version: number } | undefined;
    if (row === undefined) throw new SearchArtifactError('ARTIFACT_MISSING');

    const bytes = row.bytes;
    if (sha256(bytes) !== digest) throw new SearchArtifactError('ARTIFACT_DIGEST_MISMATCH');
    if (row.abi_version !== 1) throw new SearchArtifactError('ARTIFACT_ABI_UNSUPPORTED');

    await mkdir(cacheDirectory, { recursive: true });
    const path = join(cacheDirectory, `${digest}.mjs`);
    const cached = existsSync(path) ? await readFile(path) : null;
    if (cached === null || sha256(cached) !== digest) {
      const temporaryPath = join(cacheDirectory, `${digest}.${randomUUID()}.tmp`);
      await writeFile(temporaryPath, bytes);
      await rename(temporaryPath, path);
    }

    return { path, module: await importArtifactModule(path) };
  }

  return {
    load(digest) {
      const existing = pending.get(digest);
      if (existing !== undefined) return existing;
      const promise = loadVerified(digest);
      pending.set(digest, promise);
      promise.catch(() => {
        if (pending.get(digest) === promise) pending.delete(digest);
      });
      return promise;
    },
  };
}
