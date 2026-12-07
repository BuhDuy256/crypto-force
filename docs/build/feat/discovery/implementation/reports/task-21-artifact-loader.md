# Task 21: Artifact Loader and Registration Execution Report

Read this file to review the artifact registration, the verified loader, the API artifact provider and repository, and the verification limits.

The modules implement the interfaces and rules in the task file and the Wave 2 design [[1]](#ref-1) [[2]](#ref-2).
The built artifact digest was `bce1a03f36844dc18b0fa65e72b1d9d2adf54e5b662452eec7255b2da559ddc5`.

## Files changed

- Updated `packages/engine/package.json` with the export `./search-engine-artifact.mjs`.
- Added `SearchEngineArtifactModule` to `packages/shared/src/types/search-ports.ts` and exported it from `packages/shared/src/index.ts`.
- Added `apps/worker/src/search/artifact-loader.ts`.
- Added `apps/worker/test/search/artifact-loader.test.ts` with six tests.
- Added `apps/api/src/providers/search/search-engine-artifact.ts`.
- Added `apps/api/src/repositories/search-artifact.repository.ts`.
- Added `apps/api/test/search/search-engine-artifact.test.ts` with three tests.
- Updated the task checklist, the implementation index, and the reports index.
- Added this report.

## Decisions

The loader keeps one promise for each digest in a map.
The rejection handler removes the entry only when the map still holds that promise.
A later call after a failure starts a new attempt.

The loader writes the artifact to `<digest>.<uuid>.tmp` and renames it.
A reader never sees a partial file.

The digest check of the stored bytes runs before any file write.
The hash check of an existing cache file runs before the import.
A changed cache file is overwritten from the stored bytes.

The API repository declares its own `SearchArtifactRegistration` shape.
The layer rule `provider-layers` rejects a repository import of a provider module.
TypeScript structural typing still accepts `LoadedSearchEngineArtifact` as the argument.

The API provider returns `abiVersion: 1` as a literal.
TypeScript narrows `describeArtifact().abiVersion` to `1`, so a runtime comparison with `1` is always false.
The lint rule `no-unnecessary-condition` reported that comparison, and it was removed.
The ABI gate is `SEARCH_ENGINE_ABI_VERSION !== 1` before the module describes itself.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/engine build` | 0 | Wrote the artifact and its manifest. Digest `bce1a03f36844dc18b0fa65e72b1d9d2adf54e5b662452eec7255b2da559ddc5`. |
| `pnpm db:up` | 0 | PostgreSQL container already running. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/artifact-loader.test.ts` before the modules existed | 1 | `Cannot find module '../../src/search/artifact-loader'`. Zero tests collected. |
| `pnpm --filter @crypto-force/api test -- test/search/search-engine-artifact.test.ts` before the modules existed | 1 | `Cannot find module '../../src/providers/search/search-engine-artifact'`. Zero tests collected. |
| Same worker command after the implementation | 0 | Six tests passed. |
| Same API command after the implementation | 0 | Three tests passed. |
| `pnpm --filter @crypto-force/shared typecheck` | 0 | TypeScript reported no errors. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | TypeScript reported no errors. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | TypeScript reported no errors. |
| Scoped `pnpm exec eslint` on the seven changed TypeScript files | 1 then 0 | The first run reported ten errors. The second run reported no errors. |
| Scoped `pnpm exec prettier --check` on the eight changed files | 1 then 0 | Three files failed. After one `prettier --write` run all files pass. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No line names a module from this task. |
| `graphify update .` | 0 | The graph has 8,794 nodes and 428 communities. One warning lists 41 code files without extracted symbols. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. |
| Final worker run after the restores | 0 | Six tests passed after the timeout fix. Two runs passed with durations of 11.93 s and 10.28 s. |
| Final API run after the restores | 0 | Three tests passed. |

The first ESLint run reported one `no-unnecessary-condition`, seven `no-implementation-oracle`, and two `no-confusing-void-expression` errors.
The provider lost its always-false comparison.
The tests now call the module inside `expect` and compare with values built in the test.
The arrow callbacks that call `assertSameNodeMajor` use block bodies.
One worker run after the second restore reported one failed test, and the failure detail was not captured.
The independent review then found the cause: the test that imports three artifact URLs runs for about five seconds under Vite, which is the default Vitest timeout.
That test now has a 60,000 ms timeout. Two runs after the change passed six of six.

## Mutation evidence

Each mutation changed one unit and kept the tests unchanged.
The executor restored the code after each mutation.
Each failing run below exited with code 1.

| Mutation | Failed tests | Assertion evidence |
| --- | --- | --- |
| Moved the stored-byte digest check after the cache write | One failed, five passed | `rejects bytes that do not match the digest before it writes a file`: expected `false`, received `true` at the `existsSync` assertion. |
| Skipped the hash check of an existing cache file | One failed, five passed | `writes the file again when the cached file changed`: expected `bce1a03f…ddc5`, received `05ee5c87…08` from the cache file. |

## Independent review finding

The independent reviewer confirmed the product code against the seven task rules and found one defect in the test.
`loads an older artifact by digest after a newer artifact is registered` had no timeout.
It imports three artifact URLs, and Vite transforms each one, so the test needs about five seconds and sometimes more.
The default Vitest timeout is 5,000 ms, so the file exited with code 1 in two reviewer runs: 5,037 ms and 5,545 ms.
The executor added a 60,000 ms timeout to that test.
Two runs after the change passed six of six, with durations of 11.93 s and 10.28 s.
The reviewer reported no other finding.

## Execution events and limits

No STOP event occurred.
`import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs')` resolved in both workspaces on the first attempt.
The tests ran on Node.js 22.23.5, one Node major version.
The worker test recreated `<POSTGRES_DB>_worker_search_test` from the API migrations.
The API test used the migrated `<POSTGRES_DB>_test`.

The checks do not prove these behaviors:

- `NODE_MAJOR_MISMATCH` is tested only through `assertSameNodeMajor`. No run used a second Node major version.
- The loader is not tested under concurrent calls or a second process sharing the cache directory.
- Cache files are never removed, so the retention rule of Task 34 has no test here.
- The API provider import path works from `apps/api/src`. Boot registration in a packaged build belongs to Task 28.
- The worker and API resolve the artifact from the workspace package. A deployment that copies only built files has no test.
- Artifact byte reproducibility across builds belongs to Task 15.

## References

1. <a id="ref-1"></a>[Task 21: Artifact Loader and Registration](../plan/task-21-artifact-loader.md)
2. <a id="ref-2"></a>[Phase 5 Wave 2 Design](../plan/phase-5-wave-2-design.md)
