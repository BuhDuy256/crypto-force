// Official Phase 5 convergence measurement. Not a test file.
// It starts the isolated Discovery system, runs 100 acceptance samples and 40 control-race
// samples, then kills and restarts the Worker. Raw evidence is written before the targets are
// asserted, so a failed run still publishes its samples. Exit 1 on an invalid run or a failed
// target; Phase 5 stays Active.
// Run: pnpm --filter @crypto-force/engine build, then
// pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { p95 } from './measurement';
import {
  createSearchSystemHarness,
  type RecoveryResult,
  type SearchSystemHarness,
} from './system-harness';

const EVIDENCE_DIR = fileURLToPath(
  new URL('../../../../docs/testing/evidence/discovery/phase-5-convergence/', import.meta.url),
);
const ACCEPTANCE_TARGET = 100;
const CONTROL_TARGET = 40;
const FRESHNESS_P95_MS = 2_000;
const CONVERGENCE_P95_MS = 2_000;
const RECOVERY_MS = 60_000;

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function git(args: readonly string[]): string {
  const result = spawnSync('git', args, { encoding: 'utf8' });

  return result.status === 0 ? result.stdout.trim() : '';
}

function toolVersion(): string {
  const result = spawnSync('pnpm', ['--version'], { encoding: 'utf8', shell: true });

  return result.status === 0 ? result.stdout.trim() : 'unknown';
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function runCheck(name: string, check: () => void): CheckResult {
  try {
    check();

    return { name, passed: true, detail: 'ok' };
  } catch (error) {
    return {
      name,
      passed: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function passCount(samples: ReadonlyArray<{ upperBoundMs: number }>): number | null {
  return samples.length === 0 ? null : p95(samples.map((sample) => sample.upperBoundMs));
}

async function main(): Promise<void> {
  await mkdir(EVIDENCE_DIR, { recursive: true });
  let harness: SearchSystemHarness | null = null;
  let description: Record<string, unknown> = {};
  let acceptance: Awaited<ReturnType<SearchSystemHarness['sampleAcceptance']>> = [];
  let controls: Awaited<ReturnType<SearchSystemHarness['sampleControlRaces']>> = [];
  let recovery: RecoveryResult | null = null;
  let failure: string | null = null;
  const startedAt = new Date();

  try {
    harness = await createSearchSystemHarness();
    await harness.startWorkload();
    acceptance = await harness.sampleAcceptance(ACCEPTANCE_TARGET);
    controls = await harness.sampleControlRaces(CONTROL_TARGET);
    recovery = await harness.crashAndRecover();
  } catch (error) {
    failure = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }

  if (harness !== null) {
    description = harness.describe();
    await harness.close().catch((closeError: unknown) => {
      failure = `${failure === null ? '' : `${failure}; `}close: ${
        closeError instanceof Error ? closeError.message : String(closeError)
      }`;
    });
  }

  const rawAcceptance = arrayOf(description.rawAcceptance);
  const rawControls = arrayOf(description.rawControls);
  const sampleLines = [
    ...rawAcceptance.map((sample) => JSON.stringify({ family: 'acceptance', sample })),
    ...rawControls.map((sample) => JSON.stringify({ family: 'control', sample })),
    ...(recovery === null ? [] : [JSON.stringify({ family: 'recovery', recovery })]),
  ];
  const clocks = recordOf(description.clocks);
  const calibration = arrayOf(clocks.calibration);
  const workload = recordOf(description.workload);
  const replay = recordOf(description.replay);
  const invalidSamples = arrayOf(description.invalidSamples);
  const recoveryRecord = recovery;
  const acceptanceP95 = passCount(acceptance);
  const controlP95 = passCount(controls);

  const checks: CheckResult[] = [
    runCheck('acceptance sample count is 100', () => {
      assert.equal(acceptance.length, ACCEPTANCE_TARGET);
    }),
    runCheck('control sample count is 40', () => {
      assert.equal(controls.length, CONTROL_TARGET);
    }),
    runCheck('acceptance freshness p95 is below 2,000 ms', () => {
      assert.ok(acceptanceP95 !== null && acceptanceP95 < FRESHNESS_P95_MS);
    }),
    runCheck('control convergence p95 is below 2,000 ms', () => {
      assert.ok(controlP95 !== null && controlP95 < CONVERGENCE_P95_MS);
    }),
    runCheck('no acceptance revision rolled back', () => {
      assert.ok(acceptance.every((sample) => !sample.rollback));
    }),
    runCheck('no control committed a terminal ledger change', () => {
      assert.ok(controls.every((sample) => !sample.terminalChanged));
    }),
    runCheck('the terminal Stop race kept the ledger and both tabs', () => {
      const terminal = recordOf(workload.terminalCheck);

      assert.equal(terminal.performed, true);
      assert.equal(terminal.changed, false);
      assert.equal(terminal.postTerminalAdded, 0);
      assert.equal(terminal.lateCompletions, 0);
      assert.equal(terminal.bothTabsDisplayed, true);
    }),
    runCheck('recovery used a new process', () => {
      assert.ok(recoveryRecord !== null);
      assert.notEqual(recoveryRecord.killedPid, recoveryRecord.replacementPid);
    }),
    runCheck('recovery finished within 60,000 ms', () => {
      assert.ok(recoveryRecord !== null && recoveryRecord.recoveryMs <= RECOVERY_MS);
    }),
    runCheck('recovery kept every accepted sequence', () => {
      assert.ok(recoveryRecord !== null);
      assert.deepEqual(
        recoveryRecord.afterAccepted.filter((value) =>
          recoveryRecord.beforeAccepted.includes(value),
        ),
        recoveryRecord.beforeAccepted,
      );
    }),
    runCheck('recovery accepted no duplicate result', () => {
      assert.ok(recoveryRecord !== null);
      assert.equal(recoveryRecord.duplicateCount, 0);
    }),
    runCheck('recovery kept the snapshot', () => {
      assert.ok(recoveryRecord !== null);
      assert.equal(recoveryRecord.snapshotBefore, recoveryRecord.snapshotAfter);
    }),
    runCheck('no invalid sample was recorded', () => {
      assert.equal(invalidSamples.length, 0);
    }),
    runCheck('the replayed old WebSocket frames caused no rollback', () => {
      assert.equal(replay.rollback, false);
    }),
    runCheck('the clock intervals are finite', () => {
      for (const entry of calibration) {
        const record = recordOf(entry);
        const db = recordOf(record.db);
        const browser = recordOf(record.browser);

        assert.ok(Number.isFinite(Number(db.low)) && Number.isFinite(Number(db.high)));
        assert.ok(Number.isFinite(Number(browser.low)) && Number.isFinite(Number(browser.high)));
      }
    }),
    runCheck('the published candle count is 100,000', () => {
      assert.equal(workload.candleCount, '100000');
    }),
  ];
  const passed = failure === null && checks.every((check) => check.passed) && recovery !== null;

  const manifest = {
    benchmark: 'discovery-phase-5-convergence',
    qualityAttributes: ['QA-21', 'QA-23', 'QA-24', 'QA-25'],
    recordedAtUtc: startedAt.toISOString(),
    finishedAtUtc: new Date().toISOString(),
    git: {
      head: git(['rev-parse', 'HEAD']),
      branch: git(['rev-parse', '--abbrev-ref', 'HEAD']),
      dirtyPaths: git(['status', '--porcelain'])
        .split(/\r?\n/)
        .filter((line) => line !== ''),
    },
    runtime: {
      node: process.version,
      pnpm: toolVersion(),
      platform: os.platform(),
      os: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      logicalCores: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
    },
    artifactDigest: workload.buildDigest ?? null,
    database: description.database ?? null,
    workload: description.workload ?? null,
    ports: description.ports ?? null,
    processes: description.processes ?? null,
    clocks,
    replay,
    invalidSamples,
  };
  const summary = {
    benchmark: 'discovery-phase-5-convergence',
    qualityAttributes: ['QA-23', 'QA-24', 'QA-25'],
    targets: {
      acceptanceCount: ACCEPTANCE_TARGET,
      controlCount: CONTROL_TARGET,
      freshnessP95Ms: FRESHNESS_P95_MS,
      convergenceP95Ms: CONVERGENCE_P95_MS,
      recoveryMs: RECOVERY_MS,
    },
    sampleCounts: { acceptance: acceptance.length, control: controls.length },
    p95UpperBoundMs: { acceptance: acceptanceP95, control: controlP95 },
    rollbacks: acceptance.filter((sample) => sample.rollback).length,
    terminalLedgerChanges: controls.filter((sample) => sample.terminalChanged).length,
    recovery: recoveryRecord,
    invalidReason: failure,
    passed,
    checks,
  };

  await writeFile(`${EVIDENCE_DIR}manifest.json`, JSON.stringify(manifest, null, 2));
  await writeFile(`${EVIDENCE_DIR}samples.jsonl`, `${sampleLines.join('\n')}\n`);
  await writeFile(`${EVIDENCE_DIR}summary.json`, JSON.stringify(summary, null, 2));

  for (const check of checks) {
    console.log(
      `${check.passed ? 'PASS' : 'FAIL'} ${check.name}${check.passed ? '' : `: ${check.detail}`}`,
    );
  }
  console.log(
    `acceptance=${String(acceptance.length)} p95=${String(acceptanceP95)} control=${String(controls.length)} p95=${String(controlP95)} recoveryMs=${String(recoveryRecord?.recoveryMs ?? null)} passed=${String(passed)}`,
  );

  if (!passed) {
    if (failure !== null) console.error(`Invalid run: ${failure}`);
    process.exitCode = 1;
  }
}

await main();
