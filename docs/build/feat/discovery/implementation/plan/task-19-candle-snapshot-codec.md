# Task 19: Candle Snapshot Codec

Read this file to learn the steps of Task 19, which encodes and decodes the immutable Search candle snapshot in the `cf-search-candles-v1` format.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/architecture/21-database.md` (the heading `Snapshot bất biến và Retry`, the paragraphs about `cf-search-candles-v1`)
- `packages/shared/src/schemas/engine.schema.ts` (the type `EngineCandle`), `packages/shared/src/index.ts` (the constant `SEARCH_CANDLE_FORMAT`)
- `apps/worker/test/services/candle-loader.test.ts` (the Testware header style)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/search/candle-snapshot-codec.ts`
- Test: `apps/worker/test/search/candle-snapshot-codec.test.ts`

**Interfaces:**

- Uses: `SEARCH_CANDLE_FORMAT` (`'cf-search-candles-v1'`) and the type `EngineCandle` from `@crypto-force/shared`.
- Produces:

```ts
export const SEARCH_CANDLE_RECORD_BYTES = 48;
export const SEARCH_CANDLE_CHUNK_RECORDS = 20_000;
export interface CandleSnapshotChunk {
  readonly chunkIndex: number;
  readonly payload: Buffer;
  readonly candleCount: number;
  readonly payloadDigest: string;
}
export interface EncodedCandleSnapshot {
  readonly format: typeof SEARCH_CANDLE_FORMAT;
  readonly digest: string;
  readonly count: number;
  readonly firstOpenTimeMs: number;
  readonly lastOpenTimeMs: number;
  readonly chunks: readonly CandleSnapshotChunk[];
}
export type CandleSnapshotErrorCode = 'INVALID_CANDLES' | 'CHUNK_ORDER' | 'DIGEST_MISMATCH';
export class CandleSnapshotError extends Error {
  readonly code: CandleSnapshotErrorCode;
}
export function encodeCandleSnapshot(
  candles: readonly EngineCandle[],
  chunkRecords?: number,
): EncodedCandleSnapshot;
export function decodeCandleSnapshot(
  chunks: readonly Pick<CandleSnapshotChunk, 'chunkIndex' | 'payload' | 'payloadDigest'>[],
  expectedDigest: string,
): EngineCandle[];
```

**Format rules:**

- One record is 48 bytes: `openTime` as signed int64 big-endian, then `open`, `high`, `low`, `close`, `volume` as float64 big-endian.
- Write `0` for a value that is negative zero.
- `digest` is the SHA-256 hex of: UTF-8 bytes of `SEARCH_CANDLE_FORMAT`, one `0x00` byte, then all records in order. The chunk size does not change it.
- Each chunk holds whole records, at most `chunkRecords` (default `SEARCH_CANDLE_CHUNK_RECORDS`). `chunkIndex` starts at 0. `payloadDigest` is the SHA-256 hex of the chunk payload.
- `encodeCandleSnapshot` throws `INVALID_CANDLES` for each of these inputs:
  - An empty list
  - `isClosed` false
  - A value that is not finite
  - An `openTime` that is not a safe integer
  - An `openTime` not strictly above the previous one
  - A price at or below 0
  - A negative volume
  - `high` below `max(open, close, low)`
  - `low` above `min(open, close)`
- `decodeCandleSnapshot` checks in this order. (1) Chunk indexes are `0, 1, 2, ...` in the given order, else `CHUNK_ORDER`. (2) Each payload digest, else `DIGEST_MISMATCH`. (3) Each payload length is a positive multiple of 48, else `INVALID_CANDLES`. (4) The full digest, else `DIGEST_MISMATCH`. It returns candles with `isClosed: true`.

**STOP when:** Task protocol only.

**Forbidden:** Use JSON in the record bytes. Read the database or a provider in this module.

- [ ] **Step 1: Write the failing test**

Create `apps/worker/test/search/candle-snapshot-codec.test.ts`. Add a Testware header with the behavior (exact byte layout, digest, and chunk checks of `cf-search-candles-v1`). Name the run command of Step 2 and the source `21-database.md` (Snapshot bất biến và Retry). Then add this code:

```ts
import { createHash } from 'node:crypto';
import type { EngineCandle } from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  CandleSnapshotError,
  decodeCandleSnapshot,
  encodeCandleSnapshot,
} from '../../src/search/candle-snapshot-codec';

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const candle = (index: number, overrides: Partial<EngineCandle> = {}): EngineCandle => ({
  openTime: 1767225600000 + index * 3_600_000,
  open: 100 + index,
  high: 101 + index,
  low: 99 + index,
  close: 100.5 + index,
  volume: 10 + index,
  isClosed: true,
  ...overrides,
});
const candles = [0, 1, 2, 3, 4].map((index) => candle(index));
function referenceRecords(list: readonly EngineCandle[]) {
  const bytes = Buffer.alloc(list.length * 48);
  list.forEach((item, index) => {
    bytes.writeBigInt64BE(BigInt(item.openTime), index * 48);
    [item.open, item.high, item.low, item.close, item.volume].forEach((value, field) =>
      bytes.writeDoubleBE(Object.is(value, -0) ? 0 : value, index * 48 + 8 + field * 8),
    );
  });
  return bytes;
}
const referenceDigest = (list: readonly EngineCandle[]) =>
  sha256(
    Buffer.concat([
      Buffer.from('cf-search-candles-v1', 'utf8'),
      Buffer.from([0]),
      referenceRecords(list),
    ]),
  );
function codeOf(action: () => unknown) {
  try {
    action();
  } catch (error) {
    return error instanceof CandleSnapshotError ? error.code : 'OTHER';
  }
  return 'NONE';
}

describe('Candle snapshot codec', () => {
  it('writes the exact record layout in whole-record chunks', () => {
    const encoded = encodeCandleSnapshot(candles, 2);
    expect(encoded.chunks.map((chunk) => [chunk.chunkIndex, chunk.candleCount])).toEqual([
      [0, 2],
      [1, 2],
      [2, 1],
    ]);
    expect(Buffer.concat(encoded.chunks.map((chunk) => chunk.payload))).toEqual(
      referenceRecords(candles),
    );
    expect(encoded.chunks.every((chunk) => chunk.payloadDigest === sha256(chunk.payload))).toBe(
      true,
    );
    expect(encoded).toMatchObject({
      format: 'cf-search-candles-v1',
      digest: referenceDigest(candles),
      count: 5,
      firstOpenTimeMs: 1767225600000,
      lastOpenTimeMs: 1767240000000,
    });
  });
  it('keeps the digest when the chunk size changes', () => {
    expect(encodeCandleSnapshot(candles, 2).digest).toBe(encodeCandleSnapshot(candles).digest);
    expect(encodeCandleSnapshot(candles).chunks).toHaveLength(1);
  });
  it('writes negative zero as zero', () => {
    expect(encodeCandleSnapshot([candle(0, { volume: -0 })]).digest).toBe(
      encodeCandleSnapshot([candle(0, { volume: 0 })]).digest,
    );
  });
  it('rejects open, non-finite, unordered, inconsistent, and empty input', () => {
    expect(codeOf(() => encodeCandleSnapshot([]))).toBe('INVALID_CANDLES');
    expect(codeOf(() => encodeCandleSnapshot([candle(0, { isClosed: false })]))).toBe(
      'INVALID_CANDLES',
    );
    expect(codeOf(() => encodeCandleSnapshot([candle(0, { close: Number.NaN })]))).toBe(
      'INVALID_CANDLES',
    );
    expect(codeOf(() => encodeCandleSnapshot([candle(1), candle(0)]))).toBe('INVALID_CANDLES');
    expect(codeOf(() => encodeCandleSnapshot([candle(0), candle(0)]))).toBe('INVALID_CANDLES');
    expect(codeOf(() => encodeCandleSnapshot([candle(0, { high: 100 })]))).toBe('INVALID_CANDLES');
    expect(codeOf(() => encodeCandleSnapshot([candle(0, { volume: -1 })]))).toBe('INVALID_CANDLES');
  });
  it('decodes the encoded chunks to the same closed candles', () => {
    const encoded = encodeCandleSnapshot(candles, 2);
    expect(decodeCandleSnapshot(encoded.chunks, encoded.digest)).toEqual(candles);
  });
  it('rejects changed bytes, wrong order, a missing chunk, a partial record, and a wrong digest', () => {
    const encoded = encodeCandleSnapshot(candles, 2);
    const [first, second, third] = encoded.chunks;
    if (!first || !second || !third) throw new Error('The test needs three chunks.');
    const changed = Buffer.from(first.payload);
    changed.writeUInt8(changed.readUInt8(47) ^ 1, 47);
    expect(
      codeOf(() =>
        decodeCandleSnapshot([{ ...first, payload: changed }, second, third], encoded.digest),
      ),
    ).toBe('DIGEST_MISMATCH');
    expect(codeOf(() => decodeCandleSnapshot([second, first, third], encoded.digest))).toBe(
      'CHUNK_ORDER',
    );
    expect(codeOf(() => decodeCandleSnapshot([first, third], encoded.digest))).toBe('CHUNK_ORDER');
    const partial = first.payload.subarray(0, 40);
    expect(
      codeOf(() =>
        decodeCandleSnapshot(
          [{ chunkIndex: 0, payload: partial, payloadDigest: sha256(partial) }],
          encoded.digest,
        ),
      ),
    ).toBe('INVALID_CANDLES');
    expect(
      codeOf(() => decodeCandleSnapshot(encoded.chunks, referenceDigest(candles.slice(1)))),
    ).toBe('DIGEST_MISMATCH');
  });
});
```

- [ ] **Step 2: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/worker test -- test/search/candle-snapshot-codec.test.ts`
Expected: FAIL. Exit code 1. The failure names the absent module `candle-snapshot-codec`. Record the first failure line.

- [ ] **Step 3: Implement `candle-snapshot-codec.ts`**

Implement the `Interfaces` with the `Format rules`. Use `node:crypto` `createHash('sha256')` and `Buffer` read and write methods.

- [ ] **Step 4: Run the checks**

Run: `pnpm --filter @crypto-force/worker test -- test/search/candle-snapshot-codec.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/worker typecheck`
Expected: exit code 0.

Run: `pnpm exec eslint apps/worker/src/search/candle-snapshot-codec.ts apps/worker/test/search/candle-snapshot-codec.test.ts`
Expected: exit code 0.

Run: `pnpm exec prettier --check apps/worker/src/search/candle-snapshot-codec.ts apps/worker/test/search/candle-snapshot-codec.test.ts`
Expected: exit code 0.

Run: `pnpm check:exports`
Expected: the accepted baseline in Global Constraints, plus only lines that name `apps/worker/src/search/candle-snapshot-codec.ts`. Record each added line in the report. Task 20 imports these exports.

Run: `graphify update .`
Expected: exit code 0.

- [ ] **Step 5: Show that the test can fail**

Make two changes, one at a time. Run the Step 4 test command after each change, record the failed test name, and restore the code:

1. Remove the `0x00` byte from the digest input. Expected failure: `writes the exact record layout in whole-record chunks`.
2. Write float64 values in little-endian order. Expected failure: `writes the exact record layout in whole-record chunks`.

Run the Step 4 test command after the last restore. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-19-candle-snapshot-codec.md`. State that the codec does not prove that loaded provider candles are complete for the requested range.
