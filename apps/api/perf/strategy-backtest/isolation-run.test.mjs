/**
 * Behavior under test: deterministic Binance kline stub (range slicing, limit cap, pair fault
 * injection), API event-loop window summarization, concurrent job reconciliation, and multi-run
 * QA-19 aggregation.
 * Environment: pure Node.js test runner (`node:test`) with an ephemeral localhost HTTP server for
 * the kline stub test; no database, no external network.
 * Run: `node --test apps/api/perf/strategy-backtest/isolation-run.test.mjs`
 * Expected results: derived from `docs/UCs/quality-attributes.md` (rows QA-04, QA-07, QA-19) and
 * `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-43-api-isolation-benchmark-harness.md`.
 * Fault tested against double: disabling `endTime` filtering in `kline-stub.mjs` (`hi = rows.length`)
 * and returning HTTP 200 when `failPair` is armed caused the `startKlineStub` test to fail.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { startKlineStub } from './kline-stub.mjs';
import {
  aggregateIsolationRuns,
  reconcileConcurrentJobs,
  summarizeEventLoopWindow,
} from './isolation-run.mjs';

test('startKlineStub slices deterministic sorted klines within [startTime, endTime] capped at limit and faults only failPair', async () => {
  const startTimeMs = Date.UTC(2024, 11, 31, 22, 0, 0);
  const stub = await startKlineStub({ port: 0, candleCount: 500, startTimeMs });

  try {
    const windowStart = startTimeMs + 10 * 60_000;
    const windowEnd = startTimeMs + 49 * 60_000;

    const firstResponse = await fetch(
      `${stub.origin}/api/v3/klines?symbol=BTCUSDT&interval=1m&startTime=${windowStart}&endTime=${windowEnd}&limit=15`,
    );
    assert.equal(firstResponse.status, 200);
    const firstRows = await firstResponse.json();
    assert.equal(firstRows.length, 15);
    assert.equal(firstRows[0][0], windowStart);
    assert.equal(firstRows[14][0], windowStart + 14 * 60_000);

    for (let i = 1; i < firstRows.length; i += 1) {
      assert.ok(firstRows[i][0] > firstRows[i - 1][0], 'kline openTime must be strictly ascending');
    }

    const secondResponse = await fetch(
      `${stub.origin}/api/v3/klines?symbol=BTCUSDT&interval=1m&startTime=${windowStart}&endTime=${windowEnd}&limit=15`,
    );
    assert.equal(secondResponse.status, 200);
    const secondRows = await secondResponse.json();
    assert.deepStrictEqual(secondRows, firstRows);

    // Request with limit larger than [windowStart, windowEnd] (40 candles) must stop at endTime.
    const boundedResponse = await fetch(
      `${stub.origin}/api/v3/klines?symbol=BTCUSDT&interval=1m&startTime=${windowStart}&endTime=${windowEnd}&limit=100`,
    );
    assert.equal(boundedResponse.status, 200);
    const boundedRows = await boundedResponse.json();
    assert.equal(boundedRows.length, 40);
    assert.equal(boundedRows[0][0], windowStart);
    assert.equal(boundedRows[39][0], windowEnd);

    // Arm fault for SOLUSDT only.
    const armResponse = await fetch(`${stub.origin}/__perf/fault`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ failPair: 'SOLUSDT' }),
    });
    assert.equal(armResponse.status, 200);

    const solFaultResponse = await fetch(
      `${stub.origin}/api/v3/klines?symbol=SOLUSDT&interval=1m&startTime=${windowStart}&endTime=${windowEnd}&limit=10`,
    );
    assert.equal(solFaultResponse.status, 500);

    const ethOkResponse = await fetch(
      `${stub.origin}/api/v3/klines?symbol=ETHUSDT&interval=1m&startTime=${windowStart}&endTime=${windowEnd}&limit=10`,
    );
    assert.equal(ethOkResponse.status, 200);
    const ethRows = await ethOkResponse.json();
    assert.equal(ethRows.length, 10);

    // Disarm fault and verify SOLUSDT recovers.
    const disarmResponse = await fetch(`${stub.origin}/__perf/fault`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ failPair: null }),
    });
    assert.equal(disarmResponse.status, 200);

    const solRecoveredResponse = await fetch(
      `${stub.origin}/api/v3/klines?symbol=SOLUSDT&interval=1m&startTime=${windowStart}&endTime=${windowEnd}&limit=10`,
    );
    assert.equal(solRecoveredResponse.status, 200);
    const solRows = await solRecoveredResponse.json();
    assert.equal(solRows.length, 10);
  } finally {
    await stub.close();
  }
});

test('summarizeEventLoopWindow filters samples to [startMs, endMs] and computes exact p50Ms, p95Ms, p99Ms, and maxMs', () => {
  const samples = [
    // Outside before window (excluded)
    { tsMs: 999, p50Ms: 90, p95Ms: 95, p99Ms: 99, maxMs: 120, heapUsedMb: 500, rssMb: 700 },
    // Inside [1000, 2000]: 5 samples
    { tsMs: 1000, p50Ms: 4, p95Ms: 12, p99Ms: 18, maxMs: 25, heapUsedMb: 100, rssMb: 180 },
    { tsMs: 1250, p50Ms: 1, p95Ms: 6, p99Ms: 10, maxMs: 14, heapUsedMb: 110, rssMb: 190 },
    { tsMs: 1500, p50Ms: 3, p95Ms: 10, p99Ms: 15, maxMs: 20, heapUsedMb: 120, rssMb: 200 },
    { tsMs: 1750, p50Ms: 5, p95Ms: 16, p99Ms: 22, maxMs: 31, heapUsedMb: 130, rssMb: 210 },
    { tsMs: 2000, p50Ms: 2, p95Ms: 8, p99Ms: 12, maxMs: 19, heapUsedMb: 115, rssMb: 195 },
    // Outside after window (excluded)
    { tsMs: 2001, p50Ms: 80, p95Ms: 85, p99Ms: 90, maxMs: 110, heapUsedMb: 600, rssMb: 800 },
  ];

  // Sorted inside values (n = 5):
  // p50Ms: [1, 2, 3, 4, 5] -> ceil(0.5 * 5) - 1 = index 2 -> 3
  // p95Ms: [6, 8, 10, 12, 16] -> ceil(0.95 * 5) - 1 = index 4 -> 16
  // p99Ms: [10, 12, 15, 18, 22] -> ceil(0.99 * 5) - 1 = index 4 -> 22
  // maxMs: max(25, 14, 20, 31, 19) = 31
  const summary = summarizeEventLoopWindow(samples, 1000, 2000);

  assert.equal(summary.sampleCount, 5);
  assert.equal(summary.p50Ms, 3);
  assert.equal(summary.p95Ms, 16);
  assert.equal(summary.p99Ms, 22);
  assert.equal(summary.maxMs, 31);
  assert.equal(summary.heapUsedMaxMb, 130);
  assert.equal(summary.rssMaxMb, 210);
});

test('reconcileConcurrentJobs passes on 8 matching completed jobs and fails on failed job, wrong candleCount, or cross-user mismatch', () => {
  const submitted = Array.from({ length: 8 }, (_, index) => ({
    runId: `run-${index + 1}`,
    userId: `bt-perf-job-0${index + 1}`,
    strategyName: `Perf Job 0${index + 1}`,
  }));
  const completed = submitted.map((job) => ({
    runId: job.runId,
    userId: job.userId,
    status: 'completed',
    strategyName: job.strategyName,
    candleCount: 100_800,
  }));

  const clean = reconcileConcurrentJobs({
    submitted,
    completed,
    expectedCandleCount: 100_800,
  });
  assert.equal(clean.passed, true);
  assert.equal(clean.completedJobs, 8);
  assert.equal(clean.failedJobs, 0);
  assert.equal(clean.mismatchedJobs, 0);

  const withFailed = reconcileConcurrentJobs({
    submitted,
    completed: completed.map((job, idx) => (idx === 2 ? { ...job, status: 'failed' } : job)),
    expectedCandleCount: 100_800,
  });
  assert.equal(withFailed.passed, false);
  assert.equal(withFailed.failedJobs, 1);
  assert.equal(withFailed.mismatchedJobs, 0);

  const withWrongCandles = reconcileConcurrentJobs({
    submitted,
    completed: completed.map((job, idx) => (idx === 4 ? { ...job, candleCount: 99_500 } : job)),
    expectedCandleCount: 100_800,
  });
  assert.equal(withWrongCandles.passed, false);
  assert.equal(withWrongCandles.failedJobs, 0);
  assert.equal(withWrongCandles.mismatchedJobs, 1);

  const withCrossUserStrategyMismatch = reconcileConcurrentJobs({
    submitted,
    completed: completed.map((job, idx) =>
      idx === 0 ? { ...job, strategyName: 'Perf Job 02' } : job,
    ),
    expectedCandleCount: 100_800,
  });
  assert.equal(withCrossUserStrategyMismatch.passed, false);
  assert.equal(withCrossUserStrategyMismatch.failedJobs, 0);
  assert.equal(withCrossUserStrategyMismatch.mismatchedJobs, 1);

  const withCrossUserOwnerMismatch = reconcileConcurrentJobs({
    submitted,
    completed: completed.map((job, idx) =>
      idx === 1 ? { ...job, userId: 'bt-perf-job-03' } : job,
    ),
    expectedCandleCount: 100_800,
  });
  assert.equal(withCrossUserOwnerMismatch.passed, false);
  assert.equal(withCrossUserOwnerMismatch.failedJobs, 0);
  assert.equal(withCrossUserOwnerMismatch.mismatchedJobs, 1);
});

test('aggregateIsolationRuns computes median/min/max across 3 runs and flags qa19Passed false when any single criterion fails', () => {
  const passingRuns = [
    {
      runId: 'r1',
      apiHttpP95Ms: 85,
      apiEventLoopLagP95Ms: 12,
      wallTimeMs: 9_200,
      failedJobs: 0,
      mismatchedJobs: 0,
      qa07Passed: true,
    },
    {
      runId: 'r2',
      apiHttpP95Ms: 70,
      apiEventLoopLagP95Ms: 10,
      wallTimeMs: 8_800,
      failedJobs: 0,
      mismatchedJobs: 0,
      qa07Passed: true,
    },
    {
      runId: 'r3',
      apiHttpP95Ms: 110,
      apiEventLoopLagP95Ms: 18,
      wallTimeMs: 10_400,
      failedJobs: 0,
      mismatchedJobs: 0,
      qa07Passed: true,
    },
  ];

  const passing = aggregateIsolationRuns(passingRuns);
  assert.equal(passing.runCount, 3);
  assert.equal(passing.qa19Passed, true);
  assert.equal(passing.qa07Passed, true);
  assert.deepStrictEqual(passing.metrics.apiHttpP95Ms, { median: 85, min: 70, max: 110 });
  assert.deepStrictEqual(passing.metrics.apiEventLoopLagP95Ms, { median: 12, min: 10, max: 18 });
  assert.deepStrictEqual(passing.metrics.wallTimeMs, { median: 9_200, min: 8_800, max: 10_400 });

  const failCases = [
    { name: 'apiHttpP95Ms >= 500', patch: { apiHttpP95Ms: 500 } },
    { name: 'apiEventLoopLagP95Ms >= 50', patch: { apiEventLoopLagP95Ms: 50 } },
    { name: 'wallTimeMs > 15_000', patch: { wallTimeMs: 15_001 } },
    { name: 'failedJobs > 0', patch: { failedJobs: 1 } },
    { name: 'mismatchedJobs > 0', patch: { mismatchedJobs: 1 } },
    { name: 'apiHttpError5xxCount > 0', patch: { apiHttpError5xxCount: 1 } },
  ];

  for (const failCase of failCases) {
    const mutated = passingRuns.map((run, idx) =>
      idx === 1 ? { ...run, ...failCase.patch } : run,
    );
    const result = aggregateIsolationRuns(mutated);
    assert.equal(result.qa19Passed, false, `qa19Passed must be false for ${failCase.name}`);
  }
});
