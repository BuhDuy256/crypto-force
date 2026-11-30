# Task 24: SSRF-safe URL fetcher and historical candle loader

Read this file to build the SSRF-safe URL fetcher for Strategy preview and the batched historical candle loader for Backtest worker runs.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/23-security.md` (section `Quyết định`, row `Chống SSRF cho Import from a link`).
- `docs/architecture/30-decisions.md` (`ADR-018` and `ADR-019`).
- `apps/api/src/providers/market-data/market-data-provider.ts`.
- `apps/api/src/providers/market-data/binance.provider.ts`.
- `packages/engine/src/backtesting/validate-candles.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/providers/strategy/safe-url-fetcher.ts`.
- Create: `apps/api/test/strategy-backtest/safe-url-fetcher.test.ts`.
- Create: `apps/worker/src/services/candle-loader.ts`.
- Create: `apps/worker/src/services/candle-loader.test.ts`.
- Change: `apps/worker/package.json` (add `vitest` devDependency and `"test": "vitest run"` script if absent).

**Interfaces:**

- `apps/api/src/providers/strategy/safe-url-fetcher.ts`:
  - Export `SafeUrlFetchError` with `code: 'URL_NOT_PUBLIC' | 'PREVIEW_UNREADABLE_PAGE' | 'PREVIEW_TIMEOUT'`.
  - Export `isPublicIpAddress(ip: string): boolean` blocking IPv4 `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, `0.0.0.0/8`, multicast/reserved, and IPv6 `::1`, `::`, `fc00::/7`, `fe80::/10`, `ff00::/8`, and IPv4-mapped IPv6 private addresses.
  - Export `createSafeUrlFetcher({ lookup, timeoutMs, maxRedirects, maxBytes })` with `fetchText(url: string, signal?: AbortSignal): Promise<{ finalUrl: string; text: string }>`.
  - Rules: allow only `http:` and `https:`. Pre-resolve DNS and connect using the resolved IP with `Host` and TLS `servername`. Follow at most 5 redirects manually and re-check DNS and IP at each hop. Accept only `text/*` or `application/xhtml+xml`. Abort above 2 MB (`2 * 1024 * 1024` bytes) and enforce timeout (`SE-40`).
- `apps/worker/src/services/candle-loader.ts`:
  - Export `CandleBatchSource` interface: `fetchKlineBatch(params: { pair: MarketPair; timeframe: BacktestTimeframe; startTimeMs: number; endTimeMs: number; limit: number; signal?: AbortSignal }): Promise<EngineCandle[]>`.
  - Export `createBinanceKlineBatchSource({ fetch, timeoutMs, logger }): CandleBatchSource`.
  - Export `loadHistoricalCandles({ source, pair, timeframe, fromDate, toDate, warmupCount, maxCandles, signal }): Promise<{ candles: EngineCandle[]; tradingStartTimeMs: number }>` fetching in batches of up to 1,000 candles, deduplicating by `openTime`, rejecting >500,000 requested candles (`CANDLE_LIMIT_EXCEEDED`), and keeping chronological order.

**STOP when:**

- A test attempts a live outbound internet call instead of using an injected `lookup`/`fetch` or local test HTTP server.
- The same step fails twice.

**Forbidden:**

- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.
- Log raw fetched web page bodies.

- [ ] **Step 1: Write failing unit tests**

Create `apps/api/test/strategy-backtest/safe-url-fetcher.test.ts` testing:
1. Direct `http://127.0.0.1/test` rejects with `URL_NOT_PUBLIC` without opening a socket.
2. Public host returning `302` to `http://169.254.169.254/latest/meta-data/` rejects with `URL_NOT_PUBLIC`.
3. Redirect chain with 6 hops rejects with `PREVIEW_UNREADABLE_PAGE`.
4. Response with `content-type: application/octet-stream` or body >2 MB rejects with `PREVIEW_UNREADABLE_PAGE`.
5. Slow response exceeding `timeoutMs` rejects with `PREVIEW_TIMEOUT`.

Create `apps/worker/src/services/candle-loader.test.ts` testing:
1. Batches across multiple 1,000-candle pages include `warmupCount` candles before `fromDate` UTC.
2. Date range exceeding 500,000 candles rejects with `CANDLE_LIMIT_EXCEEDED` before calling the batch source.
3. The loader deduplicates duplicate boundary `openTime` entries across pages cleanly.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/safe-url-fetcher.test.ts`.
Expected: FAIL with exit 1 on missing module.

- [ ] **Step 2: Implement adapters**

Create `apps/api/src/providers/strategy/safe-url-fetcher.ts` and `apps/worker/src/services/candle-loader.ts`.
Ensure `apps/worker/package.json` has `"test": "vitest run"` and `vitest` in `devDependencies`.

- [ ] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/safe-url-fetcher.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/worker test -- src/services/candle-loader.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck` and `pnpm --filter @crypto-force/worker typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/providers/strategy/safe-url-fetcher.ts apps/api/test/strategy-backtest/safe-url-fetcher.test.ts apps/worker/src/services/candle-loader.ts apps/worker/src/services/candle-loader.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [ ] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
