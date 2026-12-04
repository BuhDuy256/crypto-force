# Task 15: Search Engine Artifact Execution Report

Read this file to review the Search engine artifact, verification results, and execution limits for Task 15.

The build creates one ESM artifact with ABI version 1 and its SHA-256 manifest [[1]](#ref-1).
The artifact exposes metadata, seeded candidate streams, and candidate evaluation through four exports.
The entry reuses the existing generators, schemas, and backtester.
The build rejects external imports through the esbuild output metadata.

## Files changed

- Added `packages/engine/src/artifact/entry.ts`.
- Added `packages/engine/scripts/build-search-artifact.mjs`.
- Added `packages/engine/test/search-artifact.test.ts` with six tests.
- Updated `packages/engine/package.json` and `pnpm-lock.yaml` for exact `esbuild@0.28.2` and the build script.
- Updated root `package.json` to build the artifact before development servers start.
- Updated `knip.jsonc` with the artifact and build entry points.
- Updated `packages/engine/tsconfig.json`, `eslint.config.js`, and `scripts/app-boundaries.test.mjs` for build verification.
- Updated the Task 15 checklist, implementation index, and reports index.
- Added this report.

The artifact symbols have no exports through `packages/engine/src/index.ts`.
Build outputs remain ignored under `packages/engine/dist/`.

## Decisions and execution events

The task sample needed Node imports, but the existing engine test configuration excluded Node types and forbade Node imports.
The new build script also lacked an ESLint project configuration.
The orchestrator approved the required scope additions under the product owner's delegated authority.
The engine source retains its rules against Node imports, infrastructure dependencies, and process access.
Tests and build scripts can use Node facilities.
The new configuration test checks both the permitted and forbidden cases.

The sample used source outputs as expected values and forced types with `as never`.
The final tests check the source and artifact against literal fixtures instead [[2]](#ref-2).
The random candidate vector follows the existing finite RSI fixture: seed 42 produces periods 2, 4, and 3.
The domain-guided fixture contains one permitted MA, RSI, and Bollinger composite.
The metric literals record the fixed 600-candle RSI regression baseline.
They check source and bundle agreement within a decimal tolerance of ten places.
They do not provide an independent financial calculation oracle.
Metadata reads generator versions from generator instances, so the artifact does not own duplicate version labels.

Local retries resolved the following causes:

- `python -I` was unavailable. The executor used `uv run python -I`.
- The first tool failure caused one test invocation to find no test file.
- The first typecheck lacked Node types.
- The next typecheck found missing schema defaults in the supplied fixture. Explicit defaults and literal types resolved the fixture.
- ESLint rejected the original test import scope, build script scope, source-derived expected values, and inline type imports.
- A test header contained encoding damage. The executor restored the UTF-8 heading text.
- One mutation runner could not print Unicode through its default console encoding. It restored the source before stopping.
- The resolved mutation runner used UTF-8 output and completed the remaining cases.

STOP events: the executor reported the configuration contradictions and the second typecheck failure.
The orchestrator approved the known resolutions and continuation.
No unresolved contradiction remains.

## Verification

All commands ran on Node.js `v22.23.5` and pnpm `12.25.1`.

| Command | Exit code | Result |
| --- | --- | --- |
| `graphify query` for artifact source and ESLint configuration | 0 | Located the source and configuration before reading them. |
| `pnpm --filter @crypto-force/engine test -- test/search-artifact.test.ts` before implementation | 1 | The absent build script failed the suite setup. |
| `pnpm --filter @crypto-force/engine add -D --save-exact esbuild@0.28.2` | 0 | Installed the exact build dependency and updated the lockfile. |
| Targeted artifact tests after implementation and final restoration | 0 | Six tests passed. |
| `pnpm --filter @crypto-force/engine build` | 0 | Wrote the artifact and manifest. Printed the digest last. |
| `git status --short packages/engine` | 0 | No output path named `packages/engine/dist`. |
| `pnpm --filter @crypto-force/engine typecheck` after resolutions | 0 | TypeScript reported no errors. |
| Scoped ESLint on the entry, build script, artifact test, ESLint configuration, and configuration test | 0 | ESLint reported no errors. |
| `node --test scripts/app-boundaries.test.mjs` after restoration | 0 | Four tests passed. |
| Scoped Prettier check | 0 | All changed files matched the formatter. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No engine file appears. |
| `graphify update .` | 0 | Updated the code graph after the changes. |
| English STE lint on changed text | 0 | Zero hard violations in new text. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight errors in unchanged knowledge documents. |

The first red error was `Cannot find module ...packages\\engine\\scripts\\build-search-artifact.mjs`.
Its error code was `MODULE_NOT_FOUND`. The command returned exit code 1.

The executor applied each mutation separately and restored the source after each command.
The Windows mutation runner also ran the existing engine tests: ten files and sixty-three tests in total.
The artifact scope contains six tests. The other fifty-seven tests remained outside the new artifact scope.

| Mutation | Exit code | Failed artifact tests |
| --- | --- | --- |
| Timestamp build banner | 1 | `builds the same bytes and digest two times` |
| Seven-number candle stride | 1 | `gives the metrics of the engine source for one candidate`, `returns failure codes and does not throw` |
| Metadata ABI version 2 | 1 | `builds the same bytes and digest two times`, `runs from a folder without node_modules and describes ABI version 1` |
| Empty candidate streams | 1 | `replays the complete random candidate stream as the engine source`, `replays the finite domain-guided candidate through the engine source and artifact` |
| Purity rule applied to tests again | 1 | The new engine configuration test failed on the forbidden test import. |

The timestamp assertion found different byte buffers.
The stride mutation returned failure instead of success for the metrics fixture.
The ABI mutation returned version 2 instead of 1.
The stream mutation returned null instead of each expected candidate.
These mutations cover all six new artifact tests and the new configuration test.

An additional build probe exported `readFileSync` from `node:fs` through the entry.
The build returned exit code 1 with `The artifact contains an external import.`
A preceding unused side-effect import disappeared during bundling and therefore did not violate the output constraint.
The executor restored both probes before the final passing tests and build.

An independent reviewer checked the diff, new files, conventions, active lessons, and supplied verification evidence.
The reviewer reported no findings across the review checklist and task behavior.
The orchestrator also ran the artifact tests, engine typecheck, and configuration tests again.
All six artifact tests and all four configuration tests passed. TypeScript reported no errors.

## Artifact

- Digest: `bce1a03f36844dc18b0fa65e72b1d9d2adf54e5b662452eec7255b2da559ddc5`.
- Byte size: `808705`.
- ABI version: `1`.
- Engine version: `1.1.0`.
- Generator versions: random `1.0.0`, domain-guided `1.0.0`.

## Limits

One Node version ran these tests.
The tests do not prove equal results on another Node major version.
They do not check artifact database registration, retention, historical loading, or worker orchestration.
The executor did not start a database, server, or browser.
The executor did not commit or push.

## References

1. <a id="ref-1"></a>[Task 15: Search Engine Artifact](../plan/task-15-search-engine-artifact.md)
2. <a id="ref-2"></a>[Testware](../../../../../conventions/testware.md)
