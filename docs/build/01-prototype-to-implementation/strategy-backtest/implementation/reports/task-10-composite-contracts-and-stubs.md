# Task 10 Report: Composite contracts and stubs

Read this file to see what Task 10 changed, which checks ran, and what the checks do not cover.

## Files changed

- `packages/shared/src/schemas/composite.schema.ts`: new composite input contract.
- `packages/shared/src/schemas/composite.schema.test.ts`: new schema cases.
- `packages/shared/src/index.ts`: exports `compositeInputSchema` and `CompositeInput`.
- `apps/web/mocks/strategy.handlers.ts`: composite create and edit handlers on the shared library array.
- `apps/web/mocks/strategy-backtest.test.ts`: eight composite HTTP cases and their assertions.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`: Task 10 is Done and links this report.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-10-composite-contracts-and-stubs.md`: completed steps are checked.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`: new report index.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-10-composite-contracts-and-stubs.md`: this report.

## Contract

`compositeInputSchema` is a strict object with three fields: `blocks`, `voteMethod`, and `weights`. It accepts 2 to 4 distinct blocks from MA, RSI, Bollinger Bands, and Support / Resistance. It requires one weight per block. Each weight is from 0 to 1. Weighted vote needs a total above zero. Majority vote accepts a zero total. `CompositeInput` is the inferred type.

## Stub behavior

- `POST /api/composites` and `PATCH /api/composites/:id` write to the existing library array. No second store exists.
- Weighted weights are divided by their total on save. Majority weights keep their values.
- Names use the prototype `shortBlock` labels and the first free case-insensitive suffix from 2. The first version is `1.0.0`.
- Edit keeps ID, name, createdAt, and source. Edit bumps the patch version and clears `lastRunSummary`.
- Both rules use the prototype `compositeRules` shape. Weighted rules show two-decimal weights.
- Tags are `Composite` plus `Weighted vote` or `Majority vote`. Source is `Built in Discovery`. `inputMode`, `prompt`, and `url` are null.
- Invalid input returns `400` `INVALID_INPUT`. A missing item or a non-composite ID returns `404` `NOT_FOUND`. Create stops at 200 library items.

## Decisions the plan did not fix

- A full library returns `409` `LIBRARY_FULL` with the message from the full-library rule in `docs/UCs/strategy-engine.md` (SL-27). The task table gives no status or code for this case. The test asserts the message and the unchanged item count. It does not assert the status or the code, so no unsourced value becomes a contract.
- Saved normalized weights keep full floating-point precision. Only the rule text rounds to two decimals, as the prototype does.
- The repository had no `setupServer` lifecycle. The test adds one in `strategy-backtest.test.ts`: it sets `location` to `http://localhost:3000`, imports the handlers, and starts MSW with `onUnhandledFrame: 'error'`. MSW 3.0.7 declares this option in `apps/web/node_modules/msw/src/core/shared-options.ts`; it does not read `onUnhandledRequest`. Each test reloads the module graph, and a shuffled run passes (seed `1796023325523`), so library state does not cross tests.
- The reports folder had no index file. This task creates `reports/README.md` and lists all reports.

## Failure evidence

| Step                               | Command                                                                           | Result                                                                                                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema test before the schema file | `pnpm --filter @crypto-force/shared test -- src/schemas/composite.schema.test.ts` | Exit 1. `Cannot find module './composite.schema'`. 0 tests ran.                                                                                                                                       |
| HTTP tests before the handlers     | `pnpm --filter @crypto-force/web test -- mocks/strategy-backtest.test.ts`         | Exit 1. 8 composite tests failed, 3 fixture tests passed. Each failure was `[MSW] Cannot bypass a request when using the "error" strategy` for `POST /api/composites` or `PATCH /api/composites/:id`. |

The first HTTP red run returned `404` for the non-composite ID case and passed that test by accident. A development API on port 3000 answered the unhandled request. MSW 3.0.7 does not read `onUnhandledRequest`, so the request left the mock process. The test now starts MSW with `onUnhandledFrame: 'error'` and also checks the error code `NOT_FOUND`. The same case then failed before the handlers existed.

Each assertion added after the red run also failed once on a product mutant. The product was restored after each run.

| Mutant                                                               | Filtered command                                                                  | Observed failure                                |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------- |
| Weighted rule says "sets the signal" instead of "decides the signal" | `… test -- mocks/strategy-backtest.test.ts -t "creates a weighted composite"`     | Rule array deep-equality failed.                |
| Weighted tag is `Weighted` instead of `Weighted vote`                | `… -t "creates a weighted composite"`                                             | Tag array deep-equality failed.                 |
| Create response omits `source`                                       | `… -t "creates a weighted composite"`                                             | `ZodError` from the shared item schema.         |
| Full-library message omits "(200 items)"                             | `… -t "200 items"`                                                                | Message equality failed.                        |
| Zero-total code is `INVALID` instead of `INVALID_INPUT`              | `… -t "zero total"`                                                               | Code equality failed.                           |
| Composite edit guard drops the kind check                            | `… -t "missing or strategy ID"`                                                   | `200` returned instead of `404`.                |
| Composite edit keeps the old version                                 | `… -t "Majority vote"`                                                            | `1.0.0` returned instead of `1.0.1`.            |
| Majority also requires a positive total                              | `pnpm --filter @crypto-force/shared test -- src/schemas/composite.schema.test.ts` | Second schema test failed; first test passed.   |
| `strictObject` replaced by `object`                                  | Same schema command                                                               | Second schema test failed on the unknown field. |

## Verification

| Command                                                                           | Exit code | Result                                                                                                                                                                                 |
| --------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @crypto-force/shared test -- src/schemas/composite.schema.test.ts` | 0         | 2 tests passed.                                                                                                                                                                        |
| `pnpm --filter @crypto-force/web test -- mocks/strategy-backtest.test.ts`         | 0         | 11 tests passed.                                                                                                                                                                       |
| Same web command with `--sequence.shuffle`                                        | 0         | 11 tests passed with seed `1796023325523`.                                                                                                                                             |
| `pnpm --filter @crypto-force/shared typecheck`                                    | 0         | No error.                                                                                                                                                                              |
| `pnpm --filter @crypto-force/web typecheck`                                       | 0         | No error.                                                                                                                                                                              |
| `pnpm exec eslint` with the five changed TypeScript files                         | 0         | No finding.                                                                                                                                                                            |
| `pnpm check:exports`                                                              | 0         | No unused export.                                                                                                                                                                      |
| `pnpm exec prettier --ignore-path /dev/null --check` with the changed files       | 0         | All files formatted.                                                                                                                                                                   |
| `pnpm check:docs`                                                                 | 1         | 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. The document baseline exception accepts this count and path. No finding is in a file of this task. |

## Review

An independent reviewer read the diff with no inherited context. The table records each finding and its resolution.

| Finding                                                                       | Resolution                                                                                                                                                     |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The second schema test had no red evidence.                                   | Two mutants made it fail; see the mutant table. The schema is restored and the test passes.                                                                    |
| The test header did not describe the MSW environment or the false-pass fault. | The header now names `msw/node`, the in-memory library, the module reload, the `location` override, and the port-3000 false pass.                              |
| The `409` status had no requirement source.                                   | The test no longer asserts the status or code. It asserts the full-library message and the unchanged count. The report records `409` as a mock detail.         |
| The zero-total test did not check the `INVALID_INPUT` code.                   | The test checks the code, and the code mutant fails it.                                                                                                        |
| Rules, null fields, tags, and `lastRunSummary` were untested.                 | The create and edit tests now assert rules, source, null input fields, tags, version, and `lastRunSummary`. Mutants fail the rule, tag, and source assertions. |
| POST/PATCH responses were cast, not schema-validated.                         | `readItem` parses the shared item schema. Removing `source` makes the test fail with `ZodError`.                                                               |
| 197 requests could time out on a slow machine.                                | The test has a 20-second timeout instead of the 5-second default.                                                                                              |
| `globalThis.location` was not restored.                                       | `afterEach` restores the original property descriptor.                                                                                                         |
| The header said every case comes from the fixed table.                        | The `409` assertion is gone. The fill loop only creates the 200-item precondition of the table row.                                                            |
| The schema test comment cited a source without those rules.                   | The comment cites the task file Interfaces for the validation rules and the plan README only for the block list and normalization.                             |
| The report cited `SL-27` without its file.                                    | The report names `docs/UCs/strategy-engine.md`.                                                                                                                |
| Two report claims had no source.                                              | The report cites the MSW option file and the shuffled test run.                                                                                                |
| A missing composite ID was claimed but not tested.                            | The 404 test now sends one request with a missing ID and one with a strategy ID. Both check `NOT_FOUND`.                                                       |
| The report announced a review result that did not exist yet.                  | This section records the review and its resolutions.                                                                                                           |

## Limits

- The mocks cover HTTP behavior only. The engine, the API server, and the database are not implemented.
- The composite screens do not exist yet. Task 11 to Task 13 add the UI and the Backtest handoff.
- The library state lives in the MSW module. It ends when the page worker session ends.
- No HTTP path creates a composite with a non-null `lastRunSummary`. The test checks that the field is null after an edit. It cannot prove that a non-null value was cleared.
- The mock returns `409` `LIBRARY_FULL` for a full library, but no test locks that status or code. A later UI check of either value needs its own source.
- `pnpm check:docs` did not pass. The 28 findings are existing errors outside this task, and this report does not call the document check passed.
