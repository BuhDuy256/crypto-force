import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const SAMPLE_INTERVAL_MS = 250;
const RESOLUTION_MS = 10;

function round2(value) {
  return Math.round(value * 100) / 100;
}

function nsToMs(nanoseconds) {
  if (!Number.isFinite(nanoseconds) || nanoseconds <= 0) return 0;
  return round2(nanoseconds / 1e6);
}

function bytesToMb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return round2(bytes / (1024 * 1024));
}

const logPath = process.env.PERF_EVENT_LOOP_LOG_PATH?.trim();

if (logPath) {
  mkdirSync(dirname(logPath), { recursive: true });
  const histogram = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
  histogram.enable();

  const timer = setInterval(() => {
    const tsMs = Date.now();
    const memory = process.memoryUsage();
    const sample = {
      utc: new Date(tsMs).toISOString(),
      tsMs,
      p50Ms: nsToMs(histogram.percentile(50)),
      p95Ms: nsToMs(histogram.percentile(95)),
      p99Ms: nsToMs(histogram.percentile(99)),
      maxMs: nsToMs(histogram.max),
      heapUsedMb: bytesToMb(memory.heapUsed),
      rssMb: bytesToMb(memory.rss),
    };
    try {
      appendFileSync(logPath, `${JSON.stringify(sample)}\n`);
    } catch {
      // Ignore write failures during process shutdown.
    }
    histogram.reset();
  }, SAMPLE_INTERVAL_MS);

  timer.unref();
}
