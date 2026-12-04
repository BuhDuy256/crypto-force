import { createHash } from 'node:crypto';
import { SEARCH_CANDLE_FORMAT, type EngineCandle } from '@crypto-force/shared';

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
  constructor(readonly code: CandleSnapshotErrorCode) {
    super(`Candle snapshot validation failed: ${code}.`);
    this.name = 'CandleSnapshotError';
  }
}

function snapshotHash() {
  return createHash('sha256')
    .update(SEARCH_CANDLE_FORMAT, 'utf8')
    .update(Buffer.from([0]));
}

function payloadDigest(payload: Buffer): string {
  return createHash('sha256').update(payload).digest('hex');
}

function validateCandles(candles: readonly EngineCandle[]): void {
  if (candles.length === 0) throw new CandleSnapshotError('INVALID_CANDLES');
  let previousTime = Number.NEGATIVE_INFINITY;
  for (const candle of candles) {
    const { openTime, open, high, low, close, volume } = candle;
    if (
      candle.isClosed !== true ||
      !Number.isSafeInteger(openTime) ||
      openTime <= previousTime ||
      ![open, high, low, close, volume].every(Number.isFinite) ||
      Math.min(open, high, low, close) <= 0 ||
      volume < 0 ||
      high < Math.max(open, close, low) ||
      low > Math.min(open, close)
    ) {
      throw new CandleSnapshotError('INVALID_CANDLES');
    }
    previousTime = openTime;
  }
}

export function encodeCandleSnapshot(
  candles: readonly EngineCandle[],
  chunkRecords = SEARCH_CANDLE_CHUNK_RECORDS,
): EncodedCandleSnapshot {
  validateCandles(candles);
  if (!Number.isSafeInteger(chunkRecords) || chunkRecords <= 0) {
    throw new CandleSnapshotError('INVALID_CANDLES');
  }
  const hash = snapshotHash();
  const chunks: CandleSnapshotChunk[] = [];
  for (let start = 0; start < candles.length; start += chunkRecords) {
    const batch = candles.slice(start, start + chunkRecords);
    const payload = Buffer.alloc(batch.length * SEARCH_CANDLE_RECORD_BYTES);
    batch.forEach((candle, index) => {
      const offset = index * SEARCH_CANDLE_RECORD_BYTES;
      payload.writeBigInt64BE(BigInt(candle.openTime), offset);
      [candle.open, candle.high, candle.low, candle.close, candle.volume].forEach(
        (value, field) => {
          payload.writeDoubleBE(Object.is(value, -0) ? 0 : value, offset + 8 + field * 8);
        },
      );
    });
    hash.update(payload);
    chunks.push({
      chunkIndex: chunks.length,
      payload,
      candleCount: batch.length,
      payloadDigest: payloadDigest(payload),
    });
  }
  const first = candles[0];
  const last = candles[candles.length - 1];
  if (!first || !last) throw new CandleSnapshotError('INVALID_CANDLES');
  return {
    format: SEARCH_CANDLE_FORMAT,
    digest: hash.digest('hex'),
    count: candles.length,
    firstOpenTimeMs: first.openTime,
    lastOpenTimeMs: last.openTime,
    chunks,
  };
}

export function decodeCandleSnapshot(
  chunks: readonly Pick<CandleSnapshotChunk, 'chunkIndex' | 'payload' | 'payloadDigest'>[],
  expectedDigest: string,
): EngineCandle[] {
  for (const [index, chunk] of chunks.entries()) {
    if (chunk.chunkIndex !== index) throw new CandleSnapshotError('CHUNK_ORDER');
  }
  for (const chunk of chunks) {
    if (payloadDigest(chunk.payload) !== chunk.payloadDigest) {
      throw new CandleSnapshotError('DIGEST_MISMATCH');
    }
  }
  if (
    chunks.length === 0 ||
    chunks.some(
      ({ payload }) => payload.length === 0 || payload.length % SEARCH_CANDLE_RECORD_BYTES !== 0,
    )
  ) {
    throw new CandleSnapshotError('INVALID_CANDLES');
  }
  const hash = snapshotHash();
  for (const chunk of chunks) hash.update(chunk.payload);
  if (hash.digest('hex') !== expectedDigest) throw new CandleSnapshotError('DIGEST_MISMATCH');
  const candles: EngineCandle[] = [];
  for (const { payload } of chunks) {
    for (let offset = 0; offset < payload.length; offset += SEARCH_CANDLE_RECORD_BYTES) {
      candles.push({
        openTime: Number(payload.readBigInt64BE(offset)),
        open: payload.readDoubleBE(offset + 8),
        high: payload.readDoubleBE(offset + 16),
        low: payload.readDoubleBE(offset + 24),
        close: payload.readDoubleBE(offset + 32),
        volume: payload.readDoubleBE(offset + 40),
        isClosed: true,
      });
    }
  }
  validateCandles(candles);
  return candles;
}
