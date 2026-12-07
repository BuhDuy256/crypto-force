/**
 * Checks percentile math, generated profile coverage, and artifact throughput gates.
 * Runs pure helpers in Node without a database or fake worker.
 * Run: node --test apps/api/perf/discovery/artifact-benchmark.test.mjs
 * Expected values: engine throughput and four-block reporting (docs/UCs/quality-attributes.md, QA-18, QA-22).
 * Fault evidence: the first run failed because artifact-benchmark.mjs did not exist.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  percentile,
  buildDiscoveryBenchmarkCandidates,
  evaluateArtifactThroughputGate,
} from './artifact-benchmark.mjs';

test('nearest-rank percentiles select observed values without interpolation', () => {
  assert.equal(percentile([40, 10, 30, 20], 50), 20);
  assert.equal(percentile([40, 10, 30, 20], 95), 40);
  assert.equal(percentile([7], 95), 7);
  assert.throws(() => percentile([], 95), RangeError);
  assert.throws(() => percentile([NaN], 95), RangeError);
  assert.throws(() => percentile([1], 0), RangeError);
});

test('the gate separates the three-block latency limit from four-block reporting', () => {
  assert.equal(
    evaluateArtifactThroughputGate([
      { blockCount: 1, p95Ms: 999, deterministic: true, failures: 0 },
      { blockCount: 3, p95Ms: 999, deterministic: true, failures: 0 },
      { blockCount: 4, p95Ms: 1500, deterministic: true, failures: 0 },
    ]).passed,
    true,
  );
  for (const defect of [
    { p95Ms: 1000 },
    { deterministic: false },
    { failures: 1 },
    { p95Ms: NaN },
  ]) {
    assert.equal(
      evaluateArtifactThroughputGate([
        { blockCount: 3, p95Ms: 999, deterministic: true, failures: 0, ...defect },
      ]).passed,
      false,
    );
  }
  assert.equal(evaluateArtifactThroughputGate([]).passed, false);
  assert.equal(
    evaluateArtifactThroughputGate([
      { blockCount: 4, p95Ms: 500, deterministic: false, failures: 0 },
    ]).passed,
    false,
  );
});

test('seeded compiled generators cover singles and both composite vote methods', () => {
  const profiles = buildDiscoveryBenchmarkCandidates(20261206);
  const replay = buildDiscoveryBenchmarkCandidates(20261206);

  assert.equal(JSON.stringify(profiles), JSON.stringify(replay));
  assert.equal(profiles.length, 14);
  assert.deepEqual(
    profiles
      .filter((profile) => profile.blockCount === 1)
      .map((profile) => profile.definition.kind),
    ['ma_crossover', 'rsi', 'bollinger_bands', 'support_resistance'],
  );
  assert.deepEqual([...new Set(profiles.map((profile) => profile.blockCount))], [1, 2, 3, 4]);
  assert.deepEqual(
    [...new Set(profiles.map((profile) => profile.generatorId))],
    ['random', 'domain_guided'],
  );
  for (const blockCount of [2, 3, 4]) {
    assert.deepEqual(
      [
        ...new Set(
          profiles
            .filter((profile) => profile.blockCount === blockCount)
            .map((profile) => profile.definition.voteMethod),
        ),
      ],
      ['majority', 'weighted'],
    );
  }
});
