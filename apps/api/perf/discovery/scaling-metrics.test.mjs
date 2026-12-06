// Tests benchmark calculations with literal examples from Task 43.
// Run: node --test apps/api/perf/discovery/scaling-metrics.test.mjs.
// No service or clock double is used. Missing helpers caused the initial red run.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as metrics from './scaling-metrics.mjs';
const { nearestRankPercentile } = metrics;

test('nearest rank preserves samples and rejects invalid values', () => {
  assert.equal(nearestRankPercentile([30, 10, 20, 40], 50), 20);
  assert.equal(nearestRankPercentile([30, 10, 20, 40], 95), 40);
  assert.throws(() => nearestRankPercentile([], 95), RangeError);
  assert.throws(() => nearestRankPercentile([Infinity], 95), RangeError);
  assert.throws(() => nearestRankPercentile([1], 0), RangeError);
});

test('stage breakdown uses candidate turnaround as its overhead denominator', () => {
  const result = metrics.computeStageBreakdown([
    {
      queueDispatchWaitMs: 10,
      permitWaitMs: 5,
      workerThreadMs: 80,
      dbCommitMs: 5,
      turnaroundMs: 100,
    },
    {
      queueDispatchWaitMs: 20,
      permitWaitMs: 10,
      workerThreadMs: 160,
      dbCommitMs: 10,
      turnaroundMs: 200,
    },
  ]);
  assert.equal(result.workerThreadMs.p50, 80);
  assert.equal(result.dbCommitMs.p95, 10);
  assert.equal(result.queueAndDbOverheadRatio, 0.2);
  assert.throws(() => metrics.computeStageBreakdown([]), RangeError);
});

test('queue decision requires isolation, integrity, and overhead below twenty percent', () => {
  assert.equal(
    metrics.evaluateQueueDecision({
      qa21Passed: true,
      zeroIntegrityViolations: true,
      queueAndDbOverheadRatio: 0.19,
    }).decision,
    'keep_pg_boss',
  );
  assert.deepEqual(
    metrics.evaluateQueueDecision({
      qa21Passed: false,
      zeroIntegrityViolations: false,
      queueAndDbOverheadRatio: 0.2,
    }).reasons,
    ['qa21_failed', 'integrity_failed', 'coordination_overhead_at_least_20_percent'],
  );
});

test('observability requires all fields and a fresh server timestamp', () => {
  const detail = {
    asOf: '2026-12-06T00:00:00.000Z',
    session: {
      status: 'running',
      progress: { evaluated: '1', failed: '0', activeMs: '500', asOf: '2026-12-06T00:00:00.000Z' },
      best: { id: 'candidate' },
    },
  };
  assert.equal(
    metrics.checkQa08Fields(detail, Date.parse('2026-12-06T00:00:10.000Z')).passed,
    true,
  );
  assert.equal(
    metrics.checkQa08Fields(detail, Date.parse('2026-12-06T00:00:10.001Z')).passed,
    false,
  );
  assert.equal(
    metrics.checkQa08Fields(
      { ...detail, session: { ...detail.session, best: null } },
      Date.parse(detail.asOf),
    ).passed,
    false,
  );
});

test('scaling compares equal candidate batches with the one-worker tier', () => {
  const result = metrics.computeScalingSummary([
    { concurrency: 1, candidates: 64, wallMs: 64000 },
    { concurrency: 2, candidates: 64, wallMs: 36000 },
    { concurrency: 4, candidates: 64, wallMs: 20000 },
  ]);
  assert.equal(result[0].candidatesPerMinute, 60);
  assert.equal(result[1].scalingFactorVsIdeal, 1.125);
  assert.equal(result[1].qa03Within120Percent, true);
  assert.equal(result[2].scalingFactorVsIdeal, 1.25);
  assert.equal(result[2].qa03Within120Percent, false);
  assert.equal(result[2].efficiencyPercent, 80);
});
