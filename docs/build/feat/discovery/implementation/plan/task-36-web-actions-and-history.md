# Task 36: Web Actions, History, and Notifications

Read this file to learn the steps of Task 36, which connects Re-test, Save, Retry, history, and durable notifications to the Web UI.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/discovery.md` (Re-test, Save, history, Retry, and notification rules)
- `docs/architecture/22-api-endpoints.md` (the headings `Leaderboard, candidate và hành động` and `Pagination, lỗi và quyền truy cập`)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `apps/web/app/pages/Backtest/BacktestPage.tsx` (route state, default values, and `BacktestWorkspace`)
- `apps/web/app/pages/Backtest/components/BacktestSetupForm.tsx` (form values and `toCreateBacktestInput`)
- `apps/web/app/pages/Discovery/DiscoveryPage.tsx`, `apps/web/app/hooks/useDiscovery.ts`, `apps/web/app/api/discovery.ts`
- `apps/web/test/support/search-fixtures.ts`, `packages/shared/src/schemas/search-wire.schema.ts` (action schemas)
- `.agents/skills/react-best-practices/SKILL.md` (client data fetching), `.agents/skills/shadcn/SKILL.md` (project context)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `.agents/skills/playwright-cli/SKILL.md`

**Files:**

- Change: `apps/web/app/api/discovery.ts`, `apps/web/app/hooks/useDiscovery.ts`, `apps/web/app/utils/discovery.ts`
- Change: `apps/web/app/pages/Discovery/DiscoveryPage.tsx`, `apps/web/app/pages/Discovery/components/LeaderboardCard.tsx`
- Create: `apps/web/app/pages/Discovery/components/SearchHistory.tsx`, `apps/web/app/pages/Discovery/components/SearchNotifications.tsx`, `apps/web/app/pages/Discovery/components/SearchCandidateDialog.tsx`
- Create: `apps/web/app/utils/search-retest.ts`
- Change: `apps/web/app/pages/Backtest/BacktestPage.tsx`, `apps/web/app/pages/Backtest/components/BacktestSetupForm.tsx`, `apps/web/mocks/discovery.handlers.ts`
- Test: `apps/web/test/utils/search-retest.test.ts`, `apps/web/test/pages/DiscoveryActions.test.tsx`

**Interfaces:**

Add these functions to `app/api/discovery.ts`, each with optional final AbortSignal. Use the shared success/error schemas, same-origin credentials, and `/api/search`.

```ts
export function getSearchHistory(query: SearchPageQuery, signal?: AbortSignal): Promise<SearchSessionHistoryPage>;
export function getSearchNotifications(query: SearchPageQuery & { unreadOnly: boolean }, signal?: AbortSignal): Promise<SearchNotificationPage>;
export function getSearchAudit(sessionId: string, query: SearchPageQuery & { atEventRevision: string }, signal?: AbortSignal): Promise<SearchAuditResponse>;
export function getSearchAttempts(sessionId: string, candidateId: string, query: SearchPageQuery & { atEventRevision: string }, signal?: AbortSignal): Promise<SearchAttemptPage>;
export function markSearchNotificationRead(eventId: string, signal?: AbortSignal): Promise<{ notification: SearchNotification }>;
export function retestSearchCandidate(sessionId: string, candidateId: string, signal?: AbortSignal): Promise<SearchRetestResponse>;
export function saveSearchCandidate(sessionId: string, candidateId: string, name: string, signal?: AbortSignal): Promise<{ strategy: StrategyLibraryItem }>;
// utils/search-retest.ts; Backtest route state uses this type
export interface SearchRetestDraft {
  sourceSessionId: string; sourceCandidateId: string; warningCode: 'SEARCH_RANGE_OVERLAP';
  strategyName: string; strategyId: string | null; strategyVersion: string | null;
  unsavedDefinition: ExecutableStrategyDefinition; unsavedRules: string[];
  evaluation: SearchEvaluationContext; versions: SearchVersions; candleDigest: string;
}
export function toSearchRetestDraft(response: SearchRetestResponse): SearchRetestDraft;
export function readSearchRetestDraft(value: unknown): SearchRetestDraft | null;
```

**Rules:**

- Re-test calls the server action for the selected immutable candidate ID. It does not match by client-side name or JSON text. Navigate to `/backtest` with route state `{ searchRetest: draft }`. include `?strategy=<id>` only for a returned Library match. Keep unsaved definition/rules in both cases as the pinned fallback.
- Check route state with a strict schema before reading it. Copy all source settings into the Backtest form: definition, name, rules, pair, timeframe, from, to, capitalUsd, feePercent, slippageBps. The source definition stays pinned even if the matched Library item changes after handoff. Display a mismatch notice and keep the source draft rather than silently using the newer definition. Do not change the Library selection behavior of manual Backtest users.
- Display the overlap warning and source session/candidate link above the Backtest form. Keep source IDs and the warning while the user edits validation dates. No request creates a manual run until the user clicks Run. Manual Backtest still uses its own validation and concurrency limits.
- Candidate dialog loads detail with its ID in the atomic bundle. It stays open when the candidate leaves Top-K. Save asks for a Library-valid name and submits only `{name}`. On success invalidate Library queries. do not mutate the retained Search definition. Display the existing name/quota errors. Disable Save/Re-test for non-success candidates.
- History uses signed cursor paging and `?session=<UUID>` deep links. Initial load prefers an explicit valid session ID over the active session. New sessions do not enter the middle of a history page. Invalid cursors reset that page. Expired/foreign links display unavailable. Selecting history does not stop an active session. Provide a visible `Return to active search` action.
- Retry is visible only for Failed with non-null retryInputMode. Retained mode explains it reuses input and versions. Reload mode warns that candles can differ and requires an explicit check click. Send source commandRevision and mode. Reuse the operation key/body after a network failure. Select the new returned session, not the source. A mode conflict refreshes detail without changing mode or starting again.
- Notifications read the server store on initial sync, focus, reconnect, and visible fallback. Use `eventId` to deduplicate terminal toasts, including WS and REST copies. A terminal WS hint alone does not mark a notification read. Opening the notification calls the read endpoint and follows its server-built href. Keep unread state across reload from server readAt. Do not create a local substitute notification ledger.
- `401` locks actions and follows the existing sign-in flow. A sign-out closes transport but does not send Stop. Audit and candle download links use authenticated server endpoints. Offer audit paging and per-candidate attempts in the candidate dialog. parse shared envelopes and restart from a bundle on revision conflict.

**STOP when:** Backtest cannot represent the source evaluation without changing the manual run contract.

**Forbidden:** Start a Backtest during navigation. Match Library items by name alone. Reconstruct the source definition from current form defaults.

- [ ] **Step 1: Write the failing draft tests**

Use a Testware header and this complete code:

```ts
import type { SearchRetestResponse } from '@crypto-force/shared';
import { expect, it } from 'vitest';
import { toSearchRetestDraft, readSearchRetestDraft } from '../../app/utils/search-retest';
import { searchBundle } from '../support/search-fixtures';
const source: SearchRetestResponse = {
  sourceSessionId: '00000000-0000-4000-8000-000000000001', sourceCandidateId: '00000000-0000-4000-8000-000000000004',
  strategyName: 'RSI 14', rules: ['BUY when RSI(14) is at or below 30.', 'SELL when RSI(14) is at or above 70.'], libraryMatch: null,
  definition: { kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null },
  evaluation: searchBundle('1').session.evaluation, versions: searchBundle('1').session.input.versions, candleDigest: 'a'.repeat(64), warningCode: 'SEARCH_RANGE_OVERLAP',
};
it('copies every source setting and keeps an unsaved draft', () => {
  const d = toSearchRetestDraft(source);
  expect(d).toEqual({ sourceSessionId: source.sourceSessionId, sourceCandidateId: source.sourceCandidateId, warningCode: 'SEARCH_RANGE_OVERLAP', strategyName: 'RSI 14', strategyId: null, strategyVersion: null, unsavedDefinition: source.definition, unsavedRules: source.rules, evaluation: source.evaluation, versions: source.versions, candleDigest: source.candleDigest });
  expect(readSearchRetestDraft(d)).toEqual(d);
});
it('keeps the semver match and detaches the definition and rules', () => {
  const input = structuredClone(source); input.libraryMatch = { strategyId: '00000000-0000-4000-8000-000000000005', version: '1.0.2' };
  const d = toSearchRetestDraft(input); expect(d.strategyVersion).toBe('1.0.2'); expect(d.strategyId).toBe(input.libraryMatch.strategyId);
  input.rules.push('Changed.'); expect(d.unsavedRules).toEqual(source.rules); expect(d.unsavedDefinition).not.toBe(input.definition);
});
it('rejects an incomplete or forged route state', () => {
  expect(readSearchRetestDraft({ strategyName: 'RSI 14' })).toBeNull();
  expect(readSearchRetestDraft({ ...toSearchRetestDraft(source), evaluation: { pair: 'FOREIGN' } })).toBeNull();
});
```

In the page test, use the existing MemoryRouter and MSW setup. Serve the source above at the real Re-test path. Spy on `POST /api/backtests`. Click Re-test. Assert BTCUSDT, 1h, both dates, capital 10000, fee 0.1, and slippage 5 in the form. Assert the source RSI definition and overlap warning. assert zero Backtest requests. Edit `to` and assert the warning/source link remain. Click Run and assert exactly one request with the source definition and edited evaluation. Add reload-mode confirmation and notification read/dedup tests with the shared fixtures.

- [ ] **Step 2: Record the red result**

Run `pnpm --filter @crypto-force/web test -- test/utils/search-retest.test.ts`.
Expected: failure on the missing draft module.

- [ ] **Step 3: Implement and check**

Use the interfaces and rules. Run `pnpm --filter @crypto-force/web test -- test/utils/search-retest.test.ts test/pages/DiscoveryActions.test.tsx`, then `pnpm --filter @crypto-force/web typecheck`.
Expected: exit code 0. Run ESLint and Prettier on Files. Expected: exit code 0.
Use `playwright-cli` with real services to open history, retry a Failed source, Save a candidate, open Re-test, and reload unread notifications. Record what was exercised and what was not.
Run `graphify update .`. Expected: exit code 0.

- [ ] **Step 4: Prove the handoff**

Replace the source evaluation with manual defaults. drop the overlap warning on date edits. create a run during Re-test, one mutation at a time. Run the affected page test and record a failure. Restore each change. Run the Step 3 tests again. Expected: exit code 0.

- [ ] **Step 5: Write the report file and stop**

Use `reports/task-36-web-actions-and-history.md`.
