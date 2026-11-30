# Task 10: Composite contracts and stubs

Read this file to execute composite contracts and stubs for Phase 1b.

**Read first:**

- [Global Constraints](../README.md#global-constraints).
- `docs/design/prototype/screens/Discovery.dc.html (lines 167-235 and 250-275 and 344-365 and 400-480)`.
- `docs/conventions/code.md`.
- `docs/conventions/project-structure.md`.
- `docs/conventions/testware.md`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `packages/shared/src/schemas/strategy.schema.ts`.
- `apps/web/mocks/strategy.handlers.ts`.
- `apps/web/mocks/strategy-backtest.test.ts`.
- `C:/Users/Duy/.agents/skills/codebase-design/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.
- `.agents/skills/asd-ste100/SKILL.md`.

**Files:**

- Create: `packages/shared/src/schemas/composite.schema.ts`.
- Create: `packages/shared/src/schemas/composite.schema.test.ts`.
- Change: `packages/shared/src/index.ts` (public schema exports).
- Change: `apps/web/mocks/strategy.handlers.ts` (shared library state and handlers).
- Change: `apps/web/mocks/strategy-backtest.test.ts` (composite HTTP cases).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-10-composite-contracts-and-stubs.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`.
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-10-composite-contracts-and-stubs.md`.

**Interfaces:**

- Export `compositeInputSchema` and inferred `CompositeInput` from shared.
- Input: `{ blocks: ('MA' | 'RSI' | 'Bollinger Bands' | 'Support / Resistance')[], voteMethod: 'majority' | 'weighted', weights: number[] }`.
- Require 2 to 4 distinct blocks. Require one finite weight per block, each from 0 to 1.
- Weighted requires positive total. Majority accepts zero total. Reject unknown fields.
- POST `/api/composites` and PATCH `/api/composites/:id` return `StrategyLibraryItem`.
- Use the existing library array. Do not create a separate composite store.

**STOP when:**

- A command differs from its Expected result. The document baseline exception below is an expected result.
- A source file differs from the task description.
- The task needs an unspecified decision.
- The same step fails twice.

**Forbidden:**

- Change files outside Files.
- Delete, skip, or weaken a test or check.
- Add comments, lint-disable directives, or `@ts-expect-error` to bypass checks.
- Write temporary implementations, probes, or throwaway tests to discover expected results.
- Change expected results to match implementation output.
- Implement the engine, API server, database, or Discovery Search.
- Commit or push before verification and independent review pass.

- [ ] **Write the fixed schema test before product edits**

```ts
import { expect, test } from 'vitest';
import { compositeInputSchema } from './composite.schema';

test('requires supported distinct blocks and positive weighted total', () => {
  const input = { blocks: ['MA', 'RSI'], voteMethod: 'weighted', weights: [0.4, 0.3] };
  expect(compositeInputSchema.safeParse(input).success).toBe(true);
  expect(compositeInputSchema.safeParse({ ...input, blocks: ['MA'] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, blocks: ['MA', 'MA'] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, blocks: ['MA', 'SMC'] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, weights: [0, 0] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, weights: [1] }).success).toBe(false);
});
```

Run the schema test before schema creation. Expected: exit 1 with an unresolved `./composite.schema` import.

- [ ] **Implement schema and HTTP stubs**

Normalize Weighted weights by their total on save. Keep Majority weights aligned without normalization.
Generate names with prototype `shortBlock`: `MA + RSI`, `RSI + Bollinger`, and `MA + RSI + S/R`.
Use first free case-insensitive suffix starting at 2. New version is `1.0.0`.
On edit retain ID, name, createdAt, and source. Increment patch version. Clear lastRunSummary after changed rules.
Use source `Built in Discovery` for compatibility. Set inputMode, prompt, and url to null.
Generate two rule strings with prototype `compositeRules`. Use normalized weights in saved Weighted rules.
Use tags `Composite` and `Weighted vote` or `Majority vote`.
Reject invalid input with 400 INVALID_INPUT. Reject missing or non-composite edit IDs with 404 NOT_FOUND.
Enforce the existing 200-item library limit on create, not update.

Before handler edits, add HTTP tests in the existing MSW test setup. Use this fixed case table.
Use the existing setupServer lifecycle and request origin. Do not export test-only store controls.

| Input or operation                                    | Expected result                                         |
| ----------------------------------------------------- | ------------------------------------------------------- |
| Create MA, RSI, Weighted, weights 1 and 1             | 201, kind composite, weights 0.5 and 0.5, version 1.0.0 |
| Create same selection twice                           | Distinct IDs, second name MA + RSI 2                    |
| GET library after create                              | Contains created ID                                     |
| PATCH created ID to Majority                          | 200, same ID/name, version 1.0.1, Majority vote tag     |
| PATCH strategy ID through composite endpoint          | 404, original item unchanged                            |
| Weighted zero total                                   | 400, no item created                                    |
| Create with 200 items                                 | Rejected, total remains 200                             |
| Existing duplicate, rename, delete, restore composite | Retain blocks, voteMethod, and aligned weights          |

Run each new HTTP test before handler edits. Expected: failure on missing endpoint or incorrect response.
Keep those tests after implementation.

- [ ] **Verification**

Run: `pnpm --filter @crypto-force/shared test -- src/schemas/composite.schema.test.ts`.
Expected: exit 0 with the schema test passed.

Run: `pnpm --filter @crypto-force/web test -- mocks/strategy-backtest.test.ts`.
Expected: exit 0 with all selected tests passed.

Run: `pnpm --filter @crypto-force/shared typecheck`.
Expected: exit 0.

Run: `pnpm --filter @crypto-force/web typecheck`.
Expected: exit 0.

Run: `pnpm check:exports`.
Expected: exit 0.

Run `pnpm exec prettier --ignore-path /dev/null --check` with the exact Files paths that exist after this task. Expected: exit 0.
Run `pnpm check:docs`. Expected: exit 0. Report existing unrelated failures separately. Do not suppress them.

- [ ] **Review, report, commit, and stop**

1. Invoke `$review-change`. Supply scoped check results and pre-implementation failure evidence.
2. Use a new reviewer with no inherited context. Do not edit files during review.
3. Fix findings within Files. Repeat affected checks. STOP for findings outside Files.
4. Write `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-10-composite-contracts-and-stubs.md`. Start with a purpose sentence after H1.
5. Record changed files, commands, exit codes, failure evidence, review findings, and verification limits.
6. Mark this task Done in the implementation README. Link the report. Update the report index.
7. Mark this task's completed checkboxes. Check report formatting and document links.
8. Invoke `$commit-push`. Include only this task's reviewed files. Never force push or stage unrelated work.
9. Report the commit ID and push result in the response. Do not start the next task without user approval.

A failed push leaves delivery incomplete. Report the failure. Never claim remote delivery from a local commit alone.

## Document baseline exception

For `pnpm check:docs`, accept exit 0 with no findings.
Also accept exit 1 with exactly 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
This exception applies to every check:docs step in this task.
STOP for another count, another path, or any finding in changed files.
Record baseline failures as unresolved existing errors. Do not call the full document check passed.
