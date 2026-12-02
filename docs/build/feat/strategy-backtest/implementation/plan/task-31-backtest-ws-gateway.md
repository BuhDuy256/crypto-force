# Task 31: Backtest WebSocket gateway (`/api/backtests/ws`)

Read this file to implement the dedicated `/api/backtests/ws` WebSocket gateway with session revocation, per-user connection limits, and `BacktestProgressBus` fan-out.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (section `Kênh WebSocket tiến độ Backtest`).
- `docs/architecture/23-security.md` (sections `Quyết định` for WebSocket).
- `docs/architecture/30-decisions.md` (`ADR-010` and `ADR-019`).
- `apps/api/src/api/ws/market-data.ws.ts`.
- `apps/api/src/services/ws-session.service.ts`.
- `apps/api/src/index.ts`.
- `packages/shared/src/schemas/backtest-realtime.schema.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/api/ws/backtest.ws.ts`.
- Change: `apps/api/src/index.ts` (attach `backtestWsGateway`, forward `onSessionRevoked` to both gateways, close both on shutdown).
- Create: `apps/api/test/strategy-backtest/backtest-ws.test.ts`.

**Interfaces:**

- `apps/api/src/api/ws/backtest.ws.ts`:
  - Export `BacktestWsGateway`: `{ revokeSession(sessionId: string): void; close(): Promise<void> }`.
  - Export `attachBacktestWs({ server, auth, wsSessionService, progressBus, allowedOrigin, requireTls, maxConnectionsPerUser, logger, now }): BacktestWsGateway`.
  - Upgrade path: exact `/api/backtests/ws`. Reject invalid `Origin` with HTTP `403`, non-TLS in production with HTTP `403`, missing or expired session with HTTP `401`.
  - Enforce `maxConnectionsPerUser` (`WS_BACKTEST_MAX_CONNECTIONS_PER_USER`, separate from Market Data quota): send `{ type: 'error', code: 'CONNECTION_LIMIT_EXCEEDED', message }` and close `4429`.
  - Subscribe to `progressBus`: forward `progress` (`backtest_progress`), `completed` (`backtest_completed`), `failed` (`backtest_failed`), and `cancelled` (`backtest_cancelled`) only to sockets matching `event.userId`. Do not forward internal `cancel_requested` events to browsers.
  - Reply `{ type: 'error', code: 'UNSUPPORTED_MESSAGE', message }` to any client data frame.
  - Send periodic `heartbeat` frames and run memory (1 s) + batch DB (3 s) session revalidation closing revoked or expired sockets with `4401`.

**STOP when:**

- Two `server.on('upgrade')` listeners interfere with each other (each must ignore non-matching pathnames cleanly without destroying the socket).
- The same step fails twice.

**Forbidden:**

- Share connection counters between `/api/market-data/ws` and `/api/backtests/ws`.
- Change `apps/api/src/api/ws/market-data.ws.ts`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing WebSocket integration tests**

Create `apps/api/test/strategy-backtest/backtest-ws.test.ts` testing:
1. Invalid `Origin` gets HTTP `403`. Missing session cookie gets HTTP `401`.
2. Open two tabs for User A and one tab for User B. Publishing progress and completed events for User A delivers both to User A tabs and zero to User B.
3. Opening connection `maxConnectionsPerUser + 1` receives `CONNECTION_LIMIT_EXCEEDED` and close code `4429`.
4. Sending any JSON message from client receives `error` with `code: 'UNSUPPORTED_MESSAGE'`.
5. Revoking User A's session closes both User A sockets with close code `4401`.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-ws.test.ts`.
Expected: FAIL with exit 1 on missing `backtest.ws.ts`.

- [x] **Step 2: Implement `attachBacktestWs` and wire `apps/api/src/index.ts`**

Create `apps/api/src/api/ws/backtest.ws.ts` and attach it in `apps/api/src/index.ts` alongside `attachMarketDataWs`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-ws.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api test -- test/market-data/ws-gateway.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/api/ws/backtest.ws.ts apps/api/src/index.ts apps/api/test/strategy-backtest/backtest-ws.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
