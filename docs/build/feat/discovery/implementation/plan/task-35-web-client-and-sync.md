# Task 35: Web Client and Revision Sync

Read this file to learn the steps of Task 35, which replaces Discovery stubs with the Search API and revision-safe synchronization.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/architecture/22-api-endpoints.md` (the headings `Preflight, Start, Retry và control` and `Search WebSocket và khôi phục đồng bộ`)
- `docs/architecture/23-security.md` (Search fallback and rate limits)
- `docs/UCs/discovery.md` (configuration, lifecycle, and Leaderboard rules)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `apps/web/app/api/discovery.ts`, `apps/web/app/hooks/useDiscovery.ts`, `apps/web/app/utils/discovery.ts`
- `apps/web/app/pages/Discovery/DiscoveryPage.tsx` (the components `DiscoveryPage` and `DiscoveryWorkspace`)
- `apps/web/app/pages/Discovery/components/SearchConfigCard.tsx`, `apps/web/app/pages/Discovery/components/SearchActivityCard.tsx`, `apps/web/app/pages/Discovery/components/LeaderboardCard.tsx`
- `apps/web/mocks/discovery.handlers.ts`, `packages/shared/src/schemas/search-wire.schema.ts`
- `.agents/skills/react-best-practices/SKILL.md` (client data fetching), `.agents/skills/shadcn/SKILL.md` (project context)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `.agents/skills/playwright-cli/SKILL.md`

**Files:**

- Change: the three Discovery API/hook/utils files and the four Discovery page/component files in Read first
- Change: `apps/web/mocks/discovery.handlers.ts`, `apps/web/mocks/fixtures/discovery.ts`, `apps/web/test/mocks/discovery.test.ts`
- Create: `apps/web/app/lib/search-sync.ts`, `apps/web/app/lib/search-ws.ts`
- Create: `apps/web/test/support/search-fixtures.ts`
- Test: `apps/web/test/lib/search-sync.test.ts`, `apps/web/test/api/discovery.test.ts`, `apps/web/test/pages/Discovery/DiscoveryPage.test.tsx`

**Interfaces:**

Export these functions from `app/api/discovery.ts`. Each takes an optional final `AbortSignal`, includes same-origin credentials, and parses the shared schema. Use `/api/search` only.

```ts
export class SearchRequestError extends Error { constructor(readonly status: number, readonly body: SearchErrorResponse); }
export function preflightSearch(input: unknown, signal?: AbortSignal): Promise<SearchPreflightResponse>;
export function startSearch(input: SearchStartRequest, operationKey: string, signal?: AbortSignal): Promise<SearchStartResponse>;
export function retrySearch(sessionId: string, input: SearchRetryRequest, operationKey: string, signal?: AbortSignal): Promise<SearchStartResponse>;
export function controlSearch(sessionId: string, action: 'pause' | 'resume' | 'stop', input: SearchControlRequest, signal?: AbortSignal): Promise<{ session: SearchSession }>;
export function getActiveSearch(signal?: AbortSignal): Promise<SearchActiveResponse>;
export function getSearchDetail(sessionId: string, query: { sort: SearchLeaderboardSort; limit: number; candidateId: string | null }, signal?: AbortSignal): Promise<SearchDetailResponse>;
export interface SearchSync {
  hint(sessionId: string, eventRevision: string): void;
  refresh(): Promise<void>;
  select(sessionId: string | null): void;
  dispose(): void;
}
export function createSearchSync(options: {
  read: (sessionId: string | null, signal: AbortSignal) => Promise<SearchDetailResponse | null>;
  apply: (bundle: SearchDetailResponse | null) => void;
  onState: (state: 'syncing' | 'ready' | 'stale') => void;
}): SearchSync;
export function createSearchWs(options: { onEvent: (event: SearchWsServerEvent) => void; onState: (state: 'open' | 'closed' | 'unauthenticated' | 'limited') => void }): { close(): void };
```

**Rules:**

- Replace local wire schemas with shared types. Keep a form adapter in `utils/discovery.ts`. its configuration fields are exactly SearchConfiguration. Display `domain_guided` as Domain-guided. Genetic stays disabled and outside the executable enum. Delete `domain` and `genetic` as accepted submission values.
- Add seed, selected blocks and finite parameter grids, votes, fixed risk, Top-K, and evaluation fields to Search settings. Use the approved defaults in shared and the evaluation defaults from the Backtest form. Do not silently submit fields that the UI cannot inspect. Use collapsible sections within the existing Search settings card and existing shadcn fields. Defaults are independent copies.
- Preflight is explicit through `Preview search`. disable Start until a successful preview matches current values. Display seed, valid domain, excluded domain, and warm-up before Start. An edit invalidates preview while preserving seed. `New seed` omits seed for the next preflight. `PREFLIGHT_CHANGED` displays the new preview and requires another Start click.
- Keep one operation key and exact normalized Start/Retry body for a pending user action. Network retry reuses them. A checked result ends that operation. A new action creates a new UUID. Do not retry a conflict automatically. After a control timeout, disable controls and fetch detail before another command. Send only the checked commandRevision.
- Open WS before the initial REST read. Store hints as bigint per session. never compare decimal strings lexicographically. One read at a time. hints received during it force another read until the applied bundle reaches the greatest hint. A fresh hint starts a read on the next microtask, with no debounce delay. Coalesce duplicate reads, not revision comparisons.
- Select increments a local generation and aborts the old read. Discard every response from an old generation. For the same session, discard lower revisions. apply session, Best, candidate, and Leaderboard together. Never merge pages of different revisions. An `SNAPSHOT_CHANGED` or `INVALID_CURSOR` discards affected pages and fetches a new detail bundle.
- On REST failure keep the last bundle, mark stale, and disable controls. A successful resync re-enables controls. `401` closes the socket and requires sign-in. A missing/expired session displays unavailable without selecting another user's data. Pause displays Pausing until the API returns Paused. All counters are server values. only elapsed display can interpolate.
- Fallback reads active/detail and notifications every 5,000 ms while visible, even with a live socket. Focus, reconnect, and `resync_required` request a resync immediately. Hidden tabs stop polling. `1001` and abnormal `1006` reconnect with the existing Backtest client's bounded backoff. `4401` and `4429` stop automatic reconnect. Close the socket and abort reads on unmount.
- Use TanStack Query as the cache. `createSearchSync` owns ordering only. the hook applies whole bundles to query keys. No duplicated React state for server counters. Keep the embedded Composite Builder functional. Update MSW to real paths/envelopes and same revision rules. No `/api/discovery` alias or canned success in production.
- Add semantic output attributes `data-search-session`, `data-search-revision`, and `data-search-status` to the rendered activity region. Set them in the same render as the metrics and Leaderboard. They identify the displayed bundle for convergence tests. they contain no internal debug state.

**Fixture:**

Create `searchBundle(revision: string, evaluated = '0'): SearchDetailResponse` in `test/support/search-fixtures.ts`. Use UUID `00000000-0000-4000-8000-000000000001`, default configuration seed 7, BTCUSDT/1h evaluation, 2026-01-01 to 2026-01-02, capital 10000, fee 0.1, slippage 5. Use running/loading_input, commandRevision `1`, the given eventRevision/evaluated, every other progress counter `0`, input loading/initial, snapshot UUID ending `2`, domainSize `1000`, excludedCount `0`, warm-up 30. Versions use generator `random`, version `1.0.0`, engine `1.1.0`, build digest `b` repeated 64, and Score/RSI `sha256:<digest>`. All times are `2026-01-01T00:00:00.000Z`. terminal times, failure, candle, Best, retry mode, candidate, and cursors are null. Leaderboard is empty, topK is configuration.topK, sort score, and eventRevision matches. Parse with `searchDetailResponseSchema` before return.

**STOP when:** A settings default conflicts with the shared schema or accepted UC.

**Forbidden:** Optimistically increment counters or command revisions. Reconstruct a candidate definition from summary metrics.

- [ ] **Step 1: Write the failing sync tests**

Use a Testware header and this complete code:

```ts
import { expect, it, vi } from 'vitest';
import { createSearchSync } from '../../app/lib/search-sync';
import { searchBundle } from '../support/search-fixtures';
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
it('reads again when a newer hint arrives during a read', async () => {
  const first = deferred<ReturnType<typeof searchBundle>>(); const second = deferred<ReturnType<typeof searchBundle>>();
  const read = vi.fn<(id: string | null, signal: AbortSignal) => Promise<ReturnType<typeof searchBundle>>>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise); const apply = vi.fn();
  const sync = createSearchSync({ read, apply, onState: vi.fn() }); const id = searchBundle('1').session.id;
  sync.select(id); const done = sync.refresh(); sync.hint(id, '10');
  first.resolve(searchBundle('9', '8')); await Promise.resolve(); await Promise.resolve();
  second.resolve(searchBundle('10', '9')); await done;
  expect(read).toHaveBeenCalledTimes(2); expect(apply).toHaveBeenLastCalledWith(searchBundle('10', '9')); sync.dispose();
});
it('keeps revision 10 after a revision 9 response', async () => {
  const apply = vi.fn(); const read = vi.fn<(id: string | null, signal: AbortSignal) => Promise<ReturnType<typeof searchBundle>>>().mockResolvedValueOnce(searchBundle('10')).mockResolvedValueOnce(searchBundle('9'));
  const sync = createSearchSync({ read, apply, onState: vi.fn() }); sync.select(searchBundle('1').session.id);
  await sync.refresh(); await sync.refresh(); expect(apply).toHaveBeenCalledTimes(1); sync.dispose();
});
it('keeps the last bundle and marks a failed refresh stale', async () => {
  const apply = vi.fn(); const onState = vi.fn(); const read = vi.fn().mockResolvedValueOnce(searchBundle('2')).mockRejectedValueOnce(new Error('Offline.'));
  const sync = createSearchSync({ read, apply, onState }); sync.select(searchBundle('1').session.id);
  await sync.refresh(); await sync.refresh(); expect(apply).toHaveBeenCalledTimes(1); expect(onState).toHaveBeenLastCalledWith('stale'); sync.dispose();
});
it('discards a response after selecting another session', async () => {
  const old = deferred<ReturnType<typeof searchBundle>>(); const apply = vi.fn();
  const sync = createSearchSync({ read: vi.fn().mockReturnValue(old.promise), apply, onState: vi.fn() });
  sync.select(searchBundle('1').session.id); const done = sync.refresh(); sync.select('00000000-0000-4000-8000-000000000003');
  old.resolve(searchBundle('5')); await done; expect(apply).not.toHaveBeenCalledWith(searchBundle('5')); sync.dispose();
});
```

- [ ] **Step 2: Record the red result**

Run `pnpm --filter @crypto-force/web test -- test/lib/search-sync.test.ts`.
Expected: failure on the missing sync module.

- [ ] **Step 3: Implement the API, sync, hook, and settings**

Use the rules. Preserve existing test coverage while replacing stub envelopes. Add API tests for exact paths, shared parse rejection, same-key retry, and Search error fields. Add page tests for invalidated preview, Pausing, stale controls, visible-only fallback, and seed preservation.

- [ ] **Step 4: Check the Web flow**

Run `pnpm --filter @crypto-force/web test -- test/lib/search-sync.test.ts test/api/discovery.test.ts test/pages/Discovery/DiscoveryPage.test.tsx`, then `pnpm --filter @crypto-force/web typecheck`.
Expected: exit code 0. Run ESLint and Prettier on Files. Expected: exit code 0.
Use `playwright-cli` to open `/discovery`, preview, Start, Pause, wait for Paused, Resume, and Stop. Use the real API/Worker and local database. Record the displayed IDs and revisions and screenshots in the task report. Do not claim browser verification from MSW tests.
Run `graphify update .`. Expected: exit code 0.

- [ ] **Step 5: Prove revision safety**

Compare revisions as strings. drop hints received during reads. delete the generation check, one mutation at a time. Run the sync test for each mutation. Record failure and restore. Run the Step 4 tests again. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Use `reports/task-35-web-client-and-sync.md`.
