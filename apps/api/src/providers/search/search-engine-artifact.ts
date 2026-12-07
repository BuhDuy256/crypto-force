// Reads, hashes, and imports the built Search engine artifact for the API process.
// The provider does not touch the database or Drizzle; see
// docs/conventions/project-structure.md (API: layer-based) and ADR-025.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { SearchEngineArtifactModule } from '@crypto-force/shared';

export interface LoadedSearchEngineArtifact {
  digest: string;
  bytes: Buffer;
  abiVersion: 1;
  engineVersion: string;
  module: SearchEngineArtifactModule;
}

const unsupportedAbi = () =>
  new Error('ARTIFACT_ABI_UNSUPPORTED: The search engine artifact uses an unsupported ABI.');

/** Absolute path of the built engine artifact inside the engine package. */
export function defaultSearchEngineArtifactPath(): string {
  return fileURLToPath(import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs'));
}

/** Reads one artifact file and returns its digest and version after the ABI check. */
export async function loadSearchEngineArtifactFile(
  path: string,
): Promise<LoadedSearchEngineArtifact> {
  const bytes = await readFile(path);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const module = (await import(pathToFileURL(path).href)) as Partial<SearchEngineArtifactModule>;

  if (module.SEARCH_ENGINE_ABI_VERSION !== 1 || module.describeArtifact === undefined) {
    throw unsupportedAbi();
  }
  const described = module.describeArtifact();

  return {
    digest,
    bytes,
    abiVersion: 1,
    engineVersion: described.engineVersion,
    module: module as SearchEngineArtifactModule,
  };
}
