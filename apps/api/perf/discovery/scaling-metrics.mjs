export function nearestRankPercentile(values, p) {
  if (
    !values.length ||
    values.some((value) => !Number.isFinite(value)) ||
    !Number.isFinite(p) ||
    p <= 0 ||
    p > 100
  ) {
    throw new RangeError(
      'Percentiles require finite samples and a percentile from zero exclusive through 100.',
    );
  }
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil((sorted.length * p) / 100) - 1];
}

export function assertProcessRunning(child, label) {
  if (child.exitCode !== null || child.signalCode !== null) {
    throw new Error(
      `The benchmark ${label} stopped with code ${child.exitCode ?? 'none'} and signal ${child.signalCode ?? 'none'}.`,
    );
  }
}

export function signInRetryDelayMs(status, retryAfter, observedAtMs) {
  if (status !== 429) return null;
  const seconds = retryAfter === null ? NaN : Number(retryAfter);
  const specified = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(retryAfter) - observedAtMs;
  // The fallback matches SIGN_IN_RATE_LIMIT.window in apps/api/src/configs/auth.ts.
  return Number.isFinite(specified) && specified > 0 ? specified : 10000;
}

export function buildLeaderboardPath(sessionId, eventRevision, limit) {
  const query = new URLSearchParams({ limit: String(limit), atEventRevision: eventRevision });
  return `/api/search/sessions/${encodeURIComponent(sessionId)}/leaderboard?${query}`;
}

export function computeQueueAttribution(samples) {
  const fields = ['admittedBacklogMs', 'queueDeliveryMs', 'handlerSqlMs', 'workerThreadMs'];
  const valid =
    samples.length > 0 &&
    samples.every((sample) =>
      fields.every((key) => Number.isFinite(sample[key]) && sample[key] >= 0),
    );
  if (!valid) return { queueAttributionValid: false, queueAndDbOverheadRatio: null };
  const coordination = samples.reduce(
    (sum, sample) => sum + sample.queueDeliveryMs + sample.handlerSqlMs,
    0,
  );
  const thread = samples.reduce((sum, sample) => sum + sample.workerThreadMs, 0);
  const result = {
    queueAttributionValid: coordination + thread > 0,
    queueAndDbOverheadRatio: coordination / (coordination + thread),
  };
  for (const key of fields)
    result[key] = {
      p50: nearestRankPercentile(
        samples.map((sample) => sample[key]),
        50,
      ),
      p95: nearestRankPercentile(
        samples.map((sample) => sample[key]),
        95,
      ),
    };
  return result;
}

export function computeScalingSummary(tiers) {
  const baseline = tiers.find((tier) => tier.concurrency === 1);
  if (!baseline || baseline.wallMs <= 0 || baseline.candidates <= 0)
    throw new RangeError('A positive one-worker baseline is required.');
  return tiers.map((tier) => {
    if (tier.wallMs <= 0 || tier.candidates !== baseline.candidates)
      throw new RangeError('Tiers require equal positive candidate batches.');
    const speedupVs1 = baseline.wallMs / tier.wallMs;
    const scalingFactorVsIdeal = tier.wallMs / (baseline.wallMs / tier.concurrency);
    return {
      ...tier,
      candidatesPerMinute: (tier.candidates * 60000) / tier.wallMs,
      speedupVs1,
      scalingFactorVsIdeal,
      qa03Within120Percent: scalingFactorVsIdeal <= 1.2,
      efficiencyPercent: (speedupVs1 / tier.concurrency) * 100,
    };
  });
}

export function computeStageBreakdown(samples) {
  if (!samples.length) throw new RangeError('Stage samples are required.');
  const result = {};
  for (const key of ['queueDispatchWaitMs', 'permitWaitMs', 'workerThreadMs', 'dbCommitMs']) {
    result[key] = {
      p50: nearestRankPercentile(
        samples.map((sample) => sample[key]),
        50,
      ),
      p95: nearestRankPercentile(
        samples.map((sample) => sample[key]),
        95,
      ),
    };
  }
  const turnaround = samples.reduce((sum, sample) => sum + sample.turnaroundMs, 0);
  if (turnaround <= 0) throw new RangeError('Turnaround must be positive.');
  result.queueAndDbOverheadRatio =
    samples.reduce((sum, sample) => sum + sample.turnaroundMs - sample.workerThreadMs, 0) /
    turnaround;
  return result;
}

export function evaluateQueueDecision(input) {
  const reasons = [];
  if (input.qa21Passed !== true) reasons.push('qa21_failed');
  if (input.zeroIntegrityViolations !== true) reasons.push('integrity_failed');
  if (!Number.isFinite(input.queueAndDbOverheadRatio) || input.queueAndDbOverheadRatio >= 0.2)
    reasons.push('coordination_overhead_at_least_20_percent');
  if (input.queueAttributionValid !== true) reasons.push('queue_attribution_missing');
  const valid =
    input.qa21Passed === true &&
    input.zeroIntegrityViolations === true &&
    input.queueAttributionValid === true &&
    Number.isFinite(input.queueAndDbOverheadRatio);
  return {
    decision: valid
      ? input.queueAndDbOverheadRatio < 0.2
        ? 'keep_pg_boss'
        : 'migrate_redis_bullmq'
      : null,
    reasons,
  };
}

export function checkQa08Fields(detail, observedAtMs = Date.now()) {
  const session = detail?.session;
  const progress = session?.progress;
  const missing = [];
  if (typeof session?.status !== 'string') missing.push('status');
  for (const [name, key] of [
    ['evaluatedCount', 'evaluated'],
    ['activeDurationMs', 'activeMs'],
    ['failedCount', 'failed'],
  ]) {
    if (!/^[0-9]+$/.test(String(progress?.[key] ?? ''))) missing.push(name);
  }
  if (Number(progress?.evaluated) > 0 && !session?.best) missing.push('top1');
  const ageMs = observedAtMs - Math.min(Date.parse(detail?.asOf), Date.parse(progress?.asOf));
  const fresh = Number.isFinite(ageMs) && ageMs >= -1000 && ageMs <= 10000;
  return { passed: missing.length === 0 && fresh, missing, fresh, ageMs };
}
