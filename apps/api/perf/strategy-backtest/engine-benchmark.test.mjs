/**
 * Behavior under test: deterministic seeded OHLCV candle fixture generation and
 * pure-engine CPU throughput sample summarization (QA-18 pass/fail gates).
 * Environment: pure Node.js test runner (`node:test`), no database, no network, no doubles.
 * Run: `node --test apps/api/perf/strategy-backtest/engine-benchmark.test.mjs`
 * Expected results: derived from
 * `docs/UCs/quality-attributes.md` (row QA-18: p95 < 1000 ms, >= 100,000 candles/s)
 * and `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-42-engine-cpu-throughput-benchmark.md`
 * (deterministic summary hashes and accountingMaxDelta <= 1e-6).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSeededCandles } from './candles-fixture.mjs';
import { summarizeSamples } from './engine-benchmark.mjs';

test('generateSeededCandles({ count: 500 }) is deterministic and produces valid strictly ordered OHLCV candles', () => {
  const first = generateSeededCandles({ count: 500 });
  const second = generateSeededCandles({ count: 500 });

  assert.equal(first.length, 500);
  assert.deepStrictEqual(first, second);

  for (let i = 0; i < first.length; i++) {
    const candle = first[i];
    assert.ok(
      candle.high >= Math.max(candle.open, candle.close),
      `candle ${i} high (${candle.high}) must be >= max(open, close)`,
    );
    assert.ok(
      candle.low <= Math.min(candle.open, candle.close),
      `candle ${i} low (${candle.low}) must be <= min(open, close)`,
    );
    assert.ok(candle.low > 0, `candle ${i} low (${candle.low}) must be > 0`);
    assert.ok(candle.volume >= 0, `candle ${i} volume (${candle.volume}) must be >= 0`);
    if (i > 0) {
      assert.ok(
        candle.openTime > first[i - 1].openTime,
        `candle ${i} openTime must be strictly greater than previous candle`,
      );
    }
  }
});

test('summarizeSamples computes exact p50Ms, p95Ms, candlesPerSecP95, and passes QA-18 when all gates pass', () => {
  // 20 durations in unsorted order:
  // sorted min = 100, p50 (index 9) = 200, p95 (index 18) = 250, p99/max (index 19) = 300.
  const durationsMs = [
    240, 100, 210, 150, 300, 120, 225, 180, 200, 140, 250, 160, 215, 110, 230, 170, 205, 130, 235,
    220,
  ];
  const summaryHashes = Array.from({ length: 20 }, () => 'hash-deterministic');
  const accountingDeltas = Array.from({ length: 20 }, (_, idx) => (idx === 5 ? 1e-6 : 0));

  const result = summarizeSamples({
    durationsMs,
    candleCount: 100_000,
    summaryHashes,
    accountingDeltas,
  });

  assert.equal(result.p50Ms, 200);
  assert.equal(result.p95Ms, 250);
  assert.equal(result.p99Ms, 300);
  assert.equal(result.minMs, 100);
  assert.equal(result.maxMs, 300);
  assert.equal(result.candlesPerSecP50, 500_000);
  assert.equal(result.candlesPerSecP95, 400_000);
  assert.equal(result.deterministic, true);
  assert.equal(result.accountingMaxDelta, 1e-6);
  assert.equal(result.accountingPassed, true);
  assert.equal(result.qa18Passed, true);
});

test('summarizeSamples sets qa18Passed to false when p95Ms >= 1000, hashes differ, or accountingMaxDelta > 1e-6', () => {
  const slowResult = summarizeSamples({
    durationsMs: [200, 400, 600, 800, 1000],
    candleCount: 100_000,
    summaryHashes: ['h1', 'h1', 'h1', 'h1', 'h1'],
    accountingDeltas: [0, 0, 0, 0, 0],
  });
  assert.equal(slowResult.p95Ms, 1000);
  assert.equal(slowResult.deterministic, true);
  assert.equal(slowResult.accountingPassed, true);
  assert.equal(slowResult.qa18Passed, false);

  const nonDeterministicResult = summarizeSamples({
    durationsMs: [100, 120, 140, 160, 180],
    candleCount: 100_000,
    summaryHashes: ['h1', 'h1', 'h2', 'h1', 'h1'],
    accountingDeltas: [0, 0, 0, 0, 0],
  });
  assert.equal(nonDeterministicResult.deterministic, false);
  assert.equal(nonDeterministicResult.accountingPassed, true);
  assert.equal(nonDeterministicResult.qa18Passed, false);

  const accountingFailResult = summarizeSamples({
    durationsMs: [100, 120, 140, 160, 180],
    candleCount: 100_000,
    summaryHashes: ['h1', 'h1', 'h1', 'h1', 'h1'],
    accountingDeltas: [0, 0, 1.1e-6, 0, 0],
  });
  assert.equal(accountingFailResult.deterministic, true);
  assert.equal(accountingFailResult.accountingMaxDelta, 1.1e-6);
  assert.equal(accountingFailResult.accountingPassed, false);
  assert.equal(accountingFailResult.qa18Passed, false);
});
