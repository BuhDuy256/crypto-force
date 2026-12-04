# Task 19: Candle Snapshot Codec Execution Report

Read this file to review the candle snapshot codec, test evidence, and verification limits.

The codec implements the binary format and public interfaces in the task specification [[1]](#ref-1).

## Files changed

- Added `apps/worker/src/search/candle-snapshot-codec.ts`.
- Added `apps/worker/test/search/candle-snapshot-codec.test.ts` with thirty-three tests.
- Updated the task checklist, implementation index, reports index, and changelog.
- Added this report.

## Decisions

The user authorized required scope extensions without another permission request.
The executor rejected nonpositive, fractional, non-finite, and unsafe chunk sizes with `INVALID_CANDLES`.
This prevents an invalid chunk size from causing an unbounded loop or partial records.
The decoder rejects empty snapshots with `INVALID_CANDLES` because an encoded snapshot cannot be empty.
After all four required integrity checks, the decoder also checks candle values.
This prevents unsafe signed timestamps and non-finite prices from entering the engine through otherwise valid hashes.
No database or provider call enters the codec.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/candle-snapshot-codec.test.ts` before implementation | 1 | Collection failed because the codec module was absent. |
| `pnpm --filter @crypto-force/worker test -- test/search/candle-snapshot-codec.test.ts` after restoration | 0 | All thirty-three tests passed. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | TypeScript reported no errors. |
| Scoped ESLint on both changed TypeScript files | 0 | ESLint reported no errors after the executor changed three assertions from the plan. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No added line names the codec. |
| Scoped Prettier check on all changed files | 0 | All matched files use Prettier code style. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. |
| `graphify update .` | 0 | Updated the code graph to 8,685 nodes. |
| English STE lint on this report and Vietnamese STE lint on the changelog | 0 | No hard violations after the report used one verb for each action. |

The first failure line was `Error: Cannot find module '../../src/search/candle-snapshot-codec'`.
Tests run only in memory, without mocks, external services, databases, or real-time waits.
The default-chunk test uses 20,001 candles and expects payload lengths of 960,000 and 48 bytes.
Error precedence tests combine faults across different chunks.
The decoder checks all indexes before digests, all payload digests before lengths, and lengths before the full digest.

The literal golden fixture uses timestamp zero and values 1, 2, 0.5, 1.5, and zero.
Its literal hex bytes encode those values directly using the specified signed-int64 and IEEE-754 layout.
A separate Node crypto command hashed those literal bytes with the format prefix and NUL byte.
The resulting literal SHA-256 value is `b7beb2d39aae6bb7ebe65552c02958b0727dc82b5ac02abfa0b06de711a13752`.
The fixture does not call the encoder to construct its expected bytes or digest.

## Mutation evidence

Each mutation changed production code alone.
The executor restored the code after each mutation.
Each test command below exited with code 1.

| Mutation | Failed tests | Assertion evidence |
| --- | --- | --- |
| Remove the NUL byte from the format prefix | Six failed, twenty-seven passed | The exact-layout test expected digest `c2d33c4c78ef9eceee2ad97f66c9ba469683ab39adb4e3adf514968fad5c79df`, but received `1fe21e885492fe778120270985c93a97e940bf305d0baef4229ebdf2a4b541db`. |
| Write float64 values in little-endian order | Five failed, twenty-eight passed | `writes the exact record layout in whole-record chunks` failed its payload byte comparison. |
| Replace both public codec functions with functions that throw an ordinary error | All thirty-one tests then present failed | Success tests received `Codec behavior is absent.`. Rejection tests received `OTHER` instead of their required error code. |
| Remove decoder candle validation | Two failed, thirty-one passed | Both invalid decoded-value tests received `NONE` instead of `INVALID_CANDLES`. |

The absent-behavior mutation covers the initial thirty-one tests.
The decoder-validation mutation covers the two tests added afterward.
The final restored run passed all thirty-three tests.

## Execution events and limits

The first scoped ESLint run rejected three assertions copied from the task example.
The executor changed one indirect result assertion to a direct public call.
The executor replaced two expected values from the encoder with independent format expectations.
No rule or expected behavior changed.
The initial red run used direct Vitest execution to restrict collection to this file.
The task test command also selected only this file when run afterward.
No unresolved STOP event remains.

The codec does not prove that loaded provider candles are complete for the requested range.
These tests do not prove database persistence, snapshot publication, worker recovery, or end-to-end Search behavior.

## Independent review finding

The reviewer reported one low-severity finding about the test oracle.
The initial `referenceRecords` and `referenceDigest` helpers repeated the production encoding algorithm.
The executor removed both helpers and stored literal bytes and digests for the five-candle fixture.
A separate Python `struct` and `hashlib` command checked the fixture values outside the test runner.
The corruption tests retain SHA-256 calls only to construct integrity inputs.
The executor repeated both required mutations against the revised tests and restored the source.
The mutation table records those latest results.
The restored targeted run passed all thirty-three tests.
The existing review rule covers equivalent test algorithms, so this instance required no extra rule.
The focused review reported no remaining findings.
## References

1. <a id="ref-1"></a>[Task 19: Candle Snapshot Codec](../plan/task-19-candle-snapshot-codec.md)
