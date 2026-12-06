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
      queueAttributionValid: true,
    }).decision,
    'keep_pg_boss',
  );
  assert.deepEqual(
    metrics.evaluateQueueDecision({
      qa21Passed: false,
      zeroIntegrityViolations: false,
      queueAndDbOverheadRatio: 0.2,
    }).reasons,
    [
      'qa21_failed',
      'integrity_failed',
      'coordination_overhead_at_least_20_percent',
      'queue_attribution_missing',
    ],
  );
  assert.equal(
    metrics.evaluateQueueDecision({
      qa21Passed: false,
      zeroIntegrityViolations: true,
      queueAndDbOverheadRatio: 0.1,
      queueAttributionValid: false,
    }).decision,
    null,
  );
  assert.equal(
    metrics.evaluateQueueDecision({
      qa21Passed: true,
      zeroIntegrityViolations: true,
      queueAndDbOverheadRatio: 0.2,
      queueAttributionValid: true,
    }).decision,
    'migrate_redis_bullmq',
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

test('process checks reject exited children and retain exit details', () => {
  assert.doesNotThrow(() =>
    metrics.assertProcessRunning({ exitCode: null, signalCode: null }, 'Worker'),
  );
  assert.throws(
    () => metrics.assertProcessRunning({ exitCode: 1, signalCode: null }, 'Worker'),
    /Worker stopped with code 1 and signal none/,
  );
  assert.throws(
    () => metrics.assertProcessRunning({ exitCode: null, signalCode: 'SIGTERM' }, 'API'),
    /API stopped with code none and signal SIGTERM/,
  );
});

test('sign-in retries honor the response delay and the configured fallback window', () => {
  assert.equal(metrics.signInRetryDelayMs(200, null, 0), null);
  assert.equal(metrics.signInRetryDelayMs(429, '2', 0), 2000);
  assert.equal(metrics.signInRetryDelayMs(429, null, 0), 10000);
  assert.equal(metrics.signInRetryDelayMs(429, 'invalid', 0), 10000);
  assert.equal(metrics.signInRetryDelayMs(429, 'Thu, 01 Jan 1970 00:00:12 GMT', 2000), 10000);
});

test('leaderboard URLs include page size and the detail snapshot revision', () => {
  assert.equal(
    metrics.buildLeaderboardPath('session-id', '9007199254740993', 10),
    '/api/search/sessions/session-id/leaderboard?limit=10&atEventRevision=9007199254740993',
  );
});

test('queue attribution excludes admitted backlog and reports measured delivery and SQL', () => {
  const result = metrics.computeQueueAttribution([
    { admittedBacklogMs: 9000, queueDeliveryMs: 5, handlerSqlMs: 5, workerThreadMs: 90 },
    { admittedBacklogMs: 19000, queueDeliveryMs: 10, handlerSqlMs: 10, workerThreadMs: 180 },
  ]);
  assert.equal(result.queueAttributionValid, true);
  assert.equal(result.queueAndDbOverheadRatio, 0.1);
  assert.equal(result.admittedBacklogMs.p95, 19000);
  assert.equal(metrics.computeQueueAttribution([]).queueAttributionValid, false);
});
