// Tests the byte layout, SHA-256 digests, chunk checks, and closed-candle replay.
// Runs in memory without mocks, databases, providers, or clocks.
// Run: pnpm --filter @crypto-force/worker test -- test/search/candle-snapshot-codec.test.ts
// Expected results: docs/architecture/21-database.md, Snapshot bất biến và Retry.
// Fault evidence: the absent module fails collection. Digest delimiter and byte-order
// mutations fail the exact-layout test. See the Task 19 report for results.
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
const expectedRecords = Buffer.from(
  '0000019b76daa800405900000000000040594000000000004058c0000000000040592000000000004024000000000000' +
    '0000019b7711968040594000000000004059800000000000405900000000000040596000000000004026000000000000' +
    '0000019b7748850040598000000000004059c0000000000040594000000000004059a000000000004028000000000000' +
    '0000019b777f73804059c00000000000405a00000000000040598000000000004059e00000000000402a000000000000' +
    '0000019b77b66200405a000000000000405a4000000000004059c00000000000405a200000000000402c000000000000',
  'hex',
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
    expect(Buffer.concat(encoded.chunks.map((chunk) => chunk.payload))).toEqual(expectedRecords);
    expect(encoded.chunks.every((chunk) => chunk.payloadDigest === sha256(chunk.payload))).toBe(
      true,
    );
    expect(encodeCandleSnapshot(candles, 2)).toMatchObject({
      format: 'cf-search-candles-v1',
      digest: 'c2d33c4c78ef9eceee2ad97f66c9ba469683ab39adb4e3adf514968fad5c79df',
      count: 5,
      firstOpenTimeMs: 1767225600000,
      lastOpenTimeMs: 1767240000000,
    });
  });
  it('keeps the digest when the chunk size changes', () => {
    expect(encodeCandleSnapshot(candles, 2).digest).toBe(
      'c2d33c4c78ef9eceee2ad97f66c9ba469683ab39adb4e3adf514968fad5c79df',
    );
    expect(encodeCandleSnapshot(candles).digest).toBe(
      'c2d33c4c78ef9eceee2ad97f66c9ba469683ab39adb4e3adf514968fad5c79df',
    );
    expect(encodeCandleSnapshot(candles).chunks).toHaveLength(1);
  });
  it('writes negative zero as zero', () => {
    expect(encodeCandleSnapshot([candle(0, { volume: -0 })]).digest).toBe(
      '91649c13a8aa6bb86468d83b7fd9ca4b115133e09d7717ab8017979431081bda',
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
      codeOf(() =>
        decodeCandleSnapshot(
          encoded.chunks,
          '35a2d8213cc99e172d9640b7a6f5ad25e4b247be1cd1d6d671a650925ab97f46',
        ),
      ),
    ).toBe('DIGEST_MISMATCH');
  });
});

// The golden record uses the IEEE-754 encodings of 1, 2, 0.5, 1.5, and zero.
const goldenPayload = Buffer.from(
  '00000000000000003ff000000000000040000000000000003fe00000000000003ff80000000000000000000000000000',
  'hex',
);
const goldenDigest = 'b7beb2d39aae6bb7ebe65552c02958b0727dc82b5ac02abfa0b06de711a13752';
const goldenCandle: EngineCandle = {
  openTime: 0,
  open: 1,
  high: 2,
  low: 0.5,
  close: 1.5,
  volume: 0,
  isClosed: true,
};

describe('Candle snapshot boundaries', () => {
  it('matches a literal big-endian record and format-prefixed digest', () => {
    expect(encodeCandleSnapshot([goldenCandle]).chunks[0]?.payload).toEqual(goldenPayload);
    expect(encodeCandleSnapshot([goldenCandle]).digest).toBe(goldenDigest);
    expect(
      decodeCandleSnapshot(
        [{ chunkIndex: 0, payload: goldenPayload, payloadDigest: sha256(goldenPayload) }],
        goldenDigest,
      ),
    ).toEqual([goldenCandle]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid chunk size %s',
    (chunkRecords) => {
      expect(codeOf(() => encodeCandleSnapshot([goldenCandle], chunkRecords))).toBe(
        'INVALID_CANDLES',
      );
    },
  );

  it.each([
    { openTime: 0.5 },
    { openTime: Number.MAX_SAFE_INTEGER + 1 },
    { openTime: Number.POSITIVE_INFINITY },
    { open: 0 },
    { high: -1 },
    { low: 0 },
    { close: 0 },
    { open: Number.NEGATIVE_INFINITY },
    { high: Number.NaN },
    { low: Number.POSITIVE_INFINITY },
    { close: Number.NaN },
    { volume: Number.POSITIVE_INFINITY },
    { low: 100.25 },
    { isClosed: undefined },
  ])('rejects invalid candle fields %j', (overrides) => {
    expect(codeOf(() => encodeCandleSnapshot([candle(0, overrides)]))).toBe('INVALID_CANDLES');
  });

  it('checks all indexes before any payload digest', () => {
    expect(
      codeOf(() =>
        decodeCandleSnapshot(
          [
            { chunkIndex: 0, payload: goldenPayload, payloadDigest: 'wrong' },
            { chunkIndex: 2, payload: goldenPayload, payloadDigest: 'wrong' },
          ],
          goldenDigest,
        ),
      ),
    ).toBe('CHUNK_ORDER');
  });

  it('checks all payload digests before any record length', () => {
    expect(
      codeOf(() =>
        decodeCandleSnapshot(
          [
            { chunkIndex: 0, payload: Buffer.alloc(0), payloadDigest: sha256(Buffer.alloc(0)) },
            { chunkIndex: 1, payload: goldenPayload, payloadDigest: 'wrong' },
          ],
          goldenDigest,
        ),
      ),
    ).toBe('DIGEST_MISMATCH');
  });

  it('rejects empty snapshots and empty chunks before the full digest', () => {
    expect(codeOf(() => decodeCandleSnapshot([], goldenDigest))).toBe('INVALID_CANDLES');
    expect(
      codeOf(() =>
        decodeCandleSnapshot(
          [{ chunkIndex: 0, payload: Buffer.alloc(0), payloadDigest: sha256(Buffer.alloc(0)) }],
          'wrong',
        ),
      ),
    ).toBe('INVALID_CANDLES');
  });

  it('uses the default chunk limit of twenty thousand whole records', () => {
    expect(
      encodeCandleSnapshot(Array.from({ length: 20_001 }, (_, index) => candle(index))).chunks.map(
        (chunk) => [chunk.chunkIndex, chunk.candleCount, chunk.payload.length],
      ),
    ).toEqual([
      [0, 20_000, 960_000],
      [1, 1, 48],
    ]);
  });
});

describe('Candle snapshot decoded values', () => {
  it.each(['unsafe timestamp', 'non-finite price'])('rejects a signed record with %s', (fault) => {
    const payload = Buffer.from(goldenPayload);
    if (fault === 'unsafe timestamp') payload.writeBigInt64BE(9_007_199_254_740_993n);
    else payload.writeDoubleBE(Number.NaN, 8);
    const digest = sha256(Buffer.concat([Buffer.from('cf-search-candles-v1\0', 'utf8'), payload]));
    expect(
      codeOf(() =>
        decodeCandleSnapshot([{ chunkIndex: 0, payload, payloadDigest: sha256(payload) }], digest),
      ),
    ).toBe('INVALID_CANDLES');
    expect(
      codeOf(() =>
        decodeCandleSnapshot([{ chunkIndex: 0, payload, payloadDigest: sha256(payload) }], 'wrong'),
      ),
    ).toBe('DIGEST_MISMATCH');
  });
});
