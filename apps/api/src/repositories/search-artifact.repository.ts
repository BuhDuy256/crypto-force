import { searchEngineArtifacts } from '../database/schema/search';
import type { Database } from '../database/client';

export interface SearchArtifactRegistration {
  digest: string;
  abiVersion: number;
  engineVersion: string;
  bytes: Buffer;
}

export interface SearchArtifactRepository {
  register(artifact: SearchArtifactRegistration): Promise<void>;
}

/** Registers one artifact once; a known digest keeps its stored engine version. */
export function createSearchArtifactRepository(db: Database): SearchArtifactRepository {
  return {
    async register(artifact) {
      await db
        .insert(searchEngineArtifacts)
        .values({
          digest: artifact.digest,
          abiVersion: artifact.abiVersion,
          engineVersion: artifact.engineVersion,
          byteSize: artifact.bytes.length,
          bytes: artifact.bytes,
        })
        .onConflictDoNothing({ target: searchEngineArtifacts.digest });
    },
  };
}
