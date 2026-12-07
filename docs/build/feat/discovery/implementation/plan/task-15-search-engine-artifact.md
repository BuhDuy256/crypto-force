# Task 15: Search Engine Artifact

Read this file to learn the steps of Task 15. The task builds the self-contained Search engine artifact, its stable entry interface (ABI version 1), and its digest.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- [Phase 5 Execution Design](phase-5-design.md) (the rows `Engine artifact`, `Artifact ABI`, and `Artifact build` of Phase 5 decisions)
- `docs/architecture/21-database.md` (the heading `Snapshot bất biến và Retry`)
- `packages/engine/src/index.ts`, `packages/engine/src/backtesting/run-backtest.ts` (the function `runBacktest`), `packages/engine/src/backtesting/validate-candles.ts` (the class `BacktestEngineError`), `packages/engine/package.json`
- `packages/shared/src/schemas/engine.schema.ts` (the schemas `engineBacktestConfigSchema` and `executableStrategyDefinitionSchema`)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `C:/Users/Duy/.agents/skills/codebase-design/SKILL.md`

**Files:**

- Create: `packages/engine/src/artifact/entry.ts`
- Create: `packages/engine/scripts/build-search-artifact.mjs`
- Change: `packages/engine/package.json` (add `esbuild` `0.28.2` as an exact devDependency. Add the script `"build": "node scripts/build-search-artifact.mjs dist"`)
- Change: root `package.json` (the script `dev` becomes `pnpm --filter @crypto-force/engine build && pnpm --parallel --filter "./apps/*" dev`)
- Change: `pnpm-lock.yaml` (by `pnpm install` only)
- Change: `knip.jsonc` (add `"workspaces": { "packages/engine": { "entry": ["src/index.ts", "src/artifact/entry.ts", "scripts/*.mjs"] } }`)
- Test: `packages/engine/test/search-artifact.test.ts`
- Change: `packages/engine/tsconfig.json` (add Node types for artifact tests).
- Change: `eslint.config.js` (apply the pure engine rules to source. Add the build script to the existing Node script lists).
- Change: `scripts/app-boundaries.test.mjs` (check the engine source, test, and build script scopes).

The orchestrator approved these scope additions under the product owner's delegated authority.
The supplied test needs Node types and Node imports for build verification.
The final tests use literal candidate vectors and fixed metric values to satisfy Testware.
They also cover domain-guided generation, finite streams, exact exports, malformed records, and unexpected failures.
The test sample below describes the original seam. The test file contains the checked implementation.

**Interfaces:**

The bundled module `search-engine-artifact.mjs` exports exactly these names. Each input and output value can go through `structuredClone`.

```ts
export const SEARCH_ENGINE_ABI_VERSION = 1;
export function describeArtifact(): { abiVersion: 1; engineVersion: string; generatorVersions: { random: string; domain_guided: string } };
export function openSearchStream(input: { configuration: unknown }): {
  generatorId: string; generatorVersion: string; domainSize: string; excludedCount: string; requiredWarmupBars: number;
  next(): { sequence: number; identity: string; definition: unknown } | null;
};
export function evaluateSearchCandidate(input: { definition: unknown; config: unknown; candles: Float64Array; cancelFlag?: Int32Array }):
  | { kind: 'success'; metrics: { score: number; netReturnPercent: number; maxDrawdownPercent: number; winRatePercent: number; totalTrades: number; profitFactor: number | null; sharpeRatio: number | null } }
  | { kind: 'failure'; code: string; message: string };
```

**Rules:**

- `openSearchStream` parses `configuration` with `searchConfigurationSchema`. It calls `createSearchSpace` and `RandomGenerator` or `DomainGuidedGenerator` by `configuration.method`, with `configuration.seed`. `domainSize` and `excludedCount` are decimal strings of the bigint values. An invalid configuration throws an `Error` with the message prefix `INVALID_CONFIGURATION:`.
- `evaluateSearchCandidate` reads `candles` as packed records of 6 numbers: `openTime, open, high, low, close, volume`. Each candle has `isClosed: true`. It calls `runBacktest` with `shouldCancel` from `Atomics.load(cancelFlag, 0) === 1`. Metrics come from `output.summary`.
- Failure codes: definition schema failure gives `INVALID_DEFINITION`. Config schema failure gives `INVALID_CONFIG`. A `BacktestEngineError` gives its `code`. Another error gives `ENGINE_ERROR`. The function does not throw.
- The build script takes one argument: the output folder, as an absolute path or a path relative to the current folder. It creates the folder. It bundles `src/artifact/entry.ts` with esbuild: `bundle: true`, `format: 'esm'`, `platform: 'node'`, `target: 'node22'`, `minify: false`, `sourcemap: false`, `legalComments: 'none'`, `charset: 'utf8'`. It writes `search-engine-artifact.mjs` and `search-engine-artifact.json` (`{ digest, abiVersion, engineVersion, byteSize }`). `digest` is the SHA-256 hex of the `.mjs` bytes. It prints the digest as the last output line.
- The bundle has no import of a package or a `node:` module.

**STOP when:** The bundle needs a `node:` import or an external package to run.

**Forbidden:** I/O, `Date.now()`, or `Math.random()` in `packages/engine/src/artifact/entry.ts`. Export `entry.ts` symbols from `packages/engine/src/index.ts`.

- [x] **Step 1: Write the failing test**

Create `packages/engine/test/search-artifact.test.ts`. Add a Testware header with the behavior and the run command of Step 2. The behavior: a deterministic, self-contained artifact with ABI version 1 gives the same results as the engine source. Name the source `docs/architecture/21-database.md` (Snapshot bất biến và Retry). Then add this code:

```ts
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSearchSpace, ENGINE_VERSION, RandomGenerator, runBacktest } from '../src/index';

const engineRoot = fileURLToPath(new URL('..', import.meta.url));
const outA = mkdtempSync(join(tmpdir(), 'search-artifact-a-'));
const outB = mkdtempSync(join(tmpdir(), 'search-artifact-b-'));
function build(outDir: string) {
  execFileSync(process.execPath, ['scripts/build-search-artifact.mjs', outDir], { cwd: engineRoot });
  return readFileSync(join(outDir, 'search-engine-artifact.mjs'));
}
type Artifact = typeof import('../src/artifact/entry');
let artifact: Artifact;
let bytes: Buffer;
beforeAll(async () => {
  bytes = build(outA);
  const isolated = mkdtempSync(join(tmpdir(), 'search-artifact-'));
  copyFileSync(join(outA, 'search-engine-artifact.mjs'), join(isolated, 'artifact.mjs'));
  artifact = (await import(pathToFileURL(join(isolated, 'artifact.mjs')).href)) as Artifact;
}, 60_000);

const candles = Array.from({ length: 600 }, (_, index) => {
  const close = 100 + 10 * Math.sin(index / 12);
  return { openTime: 1767225600000 + index * 3_600_000, open: close - 0.5, high: close + 1, low: close - 1.5, close, volume: 10 + index, isClosed: true };
});
const packed = Float64Array.from(candles.flatMap((item) => [item.openTime, item.open, item.high, item.low, item.close, item.volume]));
const definition = { kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null };
const config = { pair: 'BTCUSDT', timeframe: '1h', capitalUsd: 1000, feePercent: 0.1, slippageBps: 5, warmupCount: 50 };

describe('Search engine artifact', () => {
  it('builds the same bytes and digest two times', () => {
    expect(build(outB)).toEqual(bytes);
    const manifest = JSON.parse(readFileSync(join(outB, 'search-engine-artifact.json'), 'utf8')) as { digest: string; abiVersion: number; byteSize: number };
    expect(manifest).toMatchObject({ digest: createHash('sha256').update(bytes).digest('hex'), abiVersion: 1, byteSize: bytes.length });
  }, 60_000);
  it('runs from a folder without node_modules and describes ABI version 1', () => {
    expect(artifact.describeArtifact()).toEqual({ abiVersion: 1, engineVersion: ENGINE_VERSION, generatorVersions: { random: '1.0.0', domain_guided: '1.0.0' } });
  });
  it('replays the same candidate stream as the engine source', () => {
    const configuration = createDefaultSearchConfiguration(7);
    const direct = new RandomGenerator(createSearchSpace(configuration.space, 'random'), 7);
    const stream = artifact.openSearchStream({ configuration });
    expect([stream.generatorId, stream.generatorVersion, stream.domainSize, stream.requiredWarmupBars]).toEqual(['random', '1.0.0', direct.space.size.toString(), direct.space.requiredWarmupBars]);
    for (let index = 0; index < 5; index += 1) expect(stream.next()).toEqual(direct.next());
  });
  it('gives the metrics of the engine source for one candidate', () => {
    const summary = runBacktest({ candles, strategy: definition as never, config: config as never }).summary;
    expect(artifact.evaluateSearchCandidate({ definition, config, candles: packed })).toEqual({ kind: 'success', metrics: { score: summary.score, netReturnPercent: summary.netReturnPercent, maxDrawdownPercent: summary.maxDrawdownPercent, winRatePercent: summary.winRatePercent, totalTrades: summary.totalTrades, profitFactor: summary.profitFactor, sharpeRatio: summary.sharpeRatio } });
  });
  it('returns failure codes and does not throw', () => {
    expect(artifact.evaluateSearchCandidate({ definition: { kind: 'unknown' }, config, candles: packed })).toMatchObject({ kind: 'failure', code: 'INVALID_DEFINITION' });
    expect(artifact.evaluateSearchCandidate({ definition, config: { ...config, capitalUsd: 0 }, candles: packed })).toMatchObject({ kind: 'failure', code: 'INVALID_CONFIG' });
    const cancelFlag = new Int32Array(new SharedArrayBuffer(4));
    Atomics.store(cancelFlag, 0, 1);
    expect(artifact.evaluateSearchCandidate({ definition, config, candles: packed, cancelFlag })).toMatchObject({ kind: 'failure', code: 'CANCELLED' });
    expect(() => artifact.openSearchStream({ configuration: { method: 'genetic' } })).toThrow(/^INVALID_CONFIGURATION:/);
  });
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/engine test -- test/search-artifact.test.ts`
Expected: FAIL. Exit code 1. The failure names the absent build script or entry module. Record the first failure line.

- [x] **Step 3: Implement the entry, the build script, and the scripts**

Run: `pnpm --filter @crypto-force/engine add -D --save-exact esbuild@0.28.2`. Expected: exit code 0.
Write `entry.ts` and `build-search-artifact.mjs` with the `Interfaces` and `Rules`. Change the two `package.json` scripts.

- [x] **Step 4: Run the checks**

Run: `pnpm --filter @crypto-force/engine test -- test/search-artifact.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/engine build`
Expected: exit code 0. The last line is 64 hex characters.

Run: `git status --short packages/engine`
Expected: no line names `packages/engine/dist`.

Run: `pnpm --filter @crypto-force/engine typecheck`
Expected: exit code 0.

Run: `pnpm exec eslint packages/engine/src/artifact/entry.ts packages/engine/scripts/build-search-artifact.mjs packages/engine/test/search-artifact.test.ts`
Expected: exit code 0.

Run: `pnpm exec prettier --check packages/engine/src/artifact/entry.ts packages/engine/scripts/build-search-artifact.mjs packages/engine/test/search-artifact.test.ts packages/engine/package.json package.json knip.jsonc`
Expected: exit code 0.

Run: `pnpm check:exports`
Expected: the accepted baseline in Global Constraints. No line names a file in `packages/engine/`.

Run: `graphify update .`
Expected: exit code 0.

- [x] **Step 5: Show that the test can fail**

Make two changes, one at a time. Run the Step 4 test command after each change, record the failed test name, and restore the code:

1. Add `banner: { js: '// ' + new Date().toISOString() }` to the esbuild options. Expected failure: `builds the same bytes and digest two times`.
2. Read 7 numbers for each packed candle. Expected failure: `gives the metrics of the engine source for one candidate`.

Run the Step 4 test command after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-15-search-engine-artifact.md`. Record the artifact digest and byte size. State that one Node version ran the test. The test does not prove the same results on another Node major version.
