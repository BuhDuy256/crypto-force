// Builds the throwaway Search test database used by worker integration tests.
// The database is <POSTGRES_DB>_worker_search_test. It is recreated from apps/api/drizzle/*.sql
// for each test file, so a stale schema cannot hide a broken migration.
// Run one worker test file at a time; the advisory lock serializes database creation.
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import pg from 'pg';
import { encodeCandleSnapshot } from '../../src/search/candle-snapshot-codec';

export const SEARCH_TEST_ARTIFACT_DIGEST = 'b'.repeat(64);

const envFile = new URL('../../../../.env', import.meta.url);
const migrationsFolder = fileURLToPath(new URL('../../../api/drizzle', import.meta.url));
const searchDatabaseLockId = 76_202_001;

function databaseUrls() {
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.');
  const adminUrl = new URL(databaseUrl);
  const testUrl = new URL(databaseUrl);

  testUrl.pathname = `${adminUrl.pathname}_worker_search_test`;

  return {
    adminUrl: adminUrl.toString(),
    testUrl: testUrl.toString(),
    name: testUrl.pathname.slice(1),
  };
}

/** Recreates the worker Search test database from the API migrations. */
export async function createSearchTestDatabase(): Promise<pg.Pool> {
  const { adminUrl, testUrl, name } = databaseUrls();
  const quotedName = `"${name.replaceAll('"', '""')}"`;
  const admin = new pg.Client({ connectionString: adminUrl });

  await admin.connect();

  try {
    await admin.query(`SELECT pg_advisory_lock(${searchDatabaseLockId})`);
    await admin.query(`DROP DATABASE IF EXISTS ${quotedName} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${quotedName}`);
  } finally {
    try {
      await admin.query(`SELECT pg_advisory_unlock(${searchDatabaseLockId})`);
    } finally {
      await admin.end();
    }
  }

  const pool = new pg.Pool({ connectionString: testUrl });
  const files = readdirSync(migrationsFolder)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of files) {
    await pool.query(readFileSync(join(migrationsFolder, file), 'utf8'));
  }

  return pool;
}

/** Inserts one account for a Search test. */
export async function insertSearchUser(pool: pg.Pool): Promise<string> {
  const id = randomUUID();

  await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    id,
    'Search Test',
    `${id}@example.test`,
  ]);

  return id;
}

export interface InsertSearchSessionOptions {
  userId?: string;
  inputState?: 'loading' | 'ready';
  stopConditions?: {
    candidates: number | null;
    timeMinutes: number | null;
    stagnantRounds: number | null;
  };
  domainSize?: string;
  buildDigest?: string;
}

const testCandles = [0, 1, 2, 3, 4].map((index) => ({
  openTime: 1_767_225_600_000 + index * 3_600_000,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed: true,
}));

const testEvaluation = {
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2026-01-01',
  to: '2026-01-02',
  capitalUsd: 10_000,
  feePercent: 0.1,
  slippageBps: 5,
};

/** Inserts one running session with its own account, artifact, snapshot, and optional candles. */
export async function insertSearchSession(
  pool: pg.Pool,
  options: InsertSearchSessionOptions = {},
): Promise<{ userId: string; sessionId: string; snapshotId: string }> {
  const userId = options.userId ?? (await insertSearchUser(pool));
  const buildDigest = options.buildDigest ?? SEARCH_TEST_ARTIFACT_DIGEST;
  const inputState = options.inputState ?? 'ready';
  const stopConditions = options.stopConditions ?? {
    candidates: 100,
    timeMinutes: null,
    stagnantRounds: null,
  };
  const configuration = {
    ...createDefaultSearchConfiguration(7),
    stopConditions,
  };

  await pool.query(
    `INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes)
     VALUES ($1, 1, 'test', 3, $2) ON CONFLICT (digest) DO NOTHING`,
    [buildDigest, Buffer.from('abc')],
  );

  const snapshotId = randomUUID();
  const encoded = inputState === 'ready' ? encodeCandleSnapshot(testCandles) : null;

  await pool.query(
    `INSERT INTO search_snapshots
      (id, user_id, input_state, input_started_at, ready_at, configuration_json, evaluation_json,
       generator_id, generator_version, engine_version, score_version, strategy_versions_json,
       build_digest, build_manifest_json, domain_size, excluded_count, candle_digest, candle_format,
       candle_count, warmup_count, first_open_time_ms, last_open_time_ms)
     VALUES ($1, $2, $3, statement_timestamp(), $4, $5::jsonb, $6::jsonb,
       'random', '1.0.0', 'test', 'test', '{}'::jsonb, $7, $8::jsonb, $9, '0',
       $10, $11, $12, $13, $14, $15)`,
    [
      snapshotId,
      userId,
      inputState,
      encoded === null ? null : new Date(),
      JSON.stringify(configuration),
      JSON.stringify(testEvaluation),
      buildDigest,
      JSON.stringify({
        abiVersion: 1,
        artifactDigest: buildDigest,
        nodeMajor: Number.parseInt(process.versions.node, 10),
      }),
      options.domainSize ?? '1000',
      encoded?.digest ?? null,
      encoded?.format ?? null,
      encoded?.count ?? null,
      encoded === null ? null : 1,
      encoded?.firstOpenTimeMs ?? null,
      encoded?.lastOpenTimeMs ?? null,
    ],
  );

  for (const chunk of encoded?.chunks ?? []) {
    await pool.query(
      `INSERT INTO search_candle_chunks (snapshot_id, chunk_index, payload, candle_count, payload_digest)
       VALUES ($1, $2, $3, $4, $5)`,
      [snapshotId, chunk.chunkIndex, chunk.payload, chunk.candleCount, chunk.payloadDigest],
    );
  }

  const sessionId = randomUUID();

  await pool.query(
    `INSERT INTO search_sessions
      (id, user_id, snapshot_id, input_mode, status, activity, active_since)
     VALUES ($1, $2, $3, 'initial', 'running', $4, statement_timestamp())`,
    [sessionId, userId, snapshotId, inputState === 'loading' ? 'loading_input' : null],
  );

  return { userId, sessionId, snapshotId };
}
