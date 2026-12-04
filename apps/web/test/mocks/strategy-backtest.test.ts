// Checks the Strategy and Backtest development fixtures and the MSW HTTP handlers in
// `strategy.handlers.ts` and `backtest.handlers.ts`. Runs in Vitest on the MSW Node server
// (`msw/node`), not in a browser. The handlers keep in-memory `library` and `runs` arrays; each
// test reloads the module graph (`vi.resetModules`) and installs a fresh server so no state
// crosses tests. The handlers use relative paths, so the test sets `location` to
// http://localhost:3000 before loading them.
// Run with `pnpm --filter @crypto-force/web test`. The composite HTTP cases follow the fixed case
// table in
// docs/build/feat/strategy-backtest/implementation/plan/task-10-composite-contracts-and-stubs.md.
// Strategy detail, delete `undoExpiresAt`, single signal-source toggle, `executableDefinition`,
// paginated trades, and active-run conflict contracts follow `docs/architecture/22-api-endpoints.md`,
// `docs/UCs/strategy-engine.md` (`SL-10`, `SL-22`), `docs/UCs/backtest.md` (`BT-18`), and the
// shared Zod schemas in `packages/shared/src/schemas/{strategy,backtest}.schema.ts`.
// Composite rule text, tags, and versions come from the prototype Discovery screen
// (docs/design/prototype/screens/Discovery.dc.html, `compositeRules` and `actionsCfg`).
// Expected values for the 0.08% fee and 5 bps run come from the prototype Backtest screen
// (docs/design/prototype/screens/Backtest.dc.html): 178 trades, gross +22.66, fees 8.90
// (178 × 0.05), slippage 5.34 (178 × 0.03), net +8.42 USD, account value 100 → 108.42.
// The 0.10% fee and 12 bps case scales the prototype costs by hand: 8.90 × 0.10 / 0.08 = 11.13,
// 5.34 × 12 / 5 = 12.82, and 22.66 − 11.13 − 12.82 = −1.29 USD.
// Faults run before this test passed: a fixture with 30 trade rows under a 178-trade summary,
// trade rows that keep the base fee when the run fee changes (the 0.10% case), and composite
// requests that left MSW and reached a development API on port 3000. MSW 3.0.7 reads
// `onUnhandledFrame`, not `onUnhandledRequest` (apps/web/node_modules/msw/src/core/shared-options.ts).
// The API answered 404 `NOT_FOUND`, so the non-composite case passed by accident. The server now
// uses `onUnhandledFrame: 'error'`, and that case failed until the handlers existed.
// Handler failures observed before fixes or via temporary handler mutants:
// 1) `GET /api/strategies/st-rsi-bb` and the seeded completed run trades endpoint failed as
//    unhandled MSW requests;
// 2) reading the seeded completed run advanced an unrelated active run (conflict got 201 vs 409);
// 3) omitting `undoExpiresAt` on DELETE failed schema parsing (`deleteStrategyResponseSchema`);
// 4) leaving previous `isSignalSource: true` failed the second toggle assertion;
// 5) dropping `executableDefinition` on create/update failed the persisted-definition assertions.
import type {
  BacktestResultSummary,
  BacktestRun,
  StrategyLibraryItem,
  StrategyPreviewResponse,
} from '@crypto-force/shared';
import {
  backtestRunDetailSchema,
  backtestRunListResponseSchema,
  backtestTradesPageSchema,
  deleteStrategyResponseSchema,
  strategyDetailResponseSchema,
  strategyLibraryItemSchema,
  strategyListResponseSchema,
  strategyPreviewResponseSchema,
} from '@crypto-force/shared';
import type { SetupServer } from 'msw/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildStrategyPreview,
  createMockRunResult,
  seedBacktestRuns,
  seedStrategyLibrary,
} from '../../mocks/fixtures/strategy-backtest';

function expectValidPreview(preview: StrategyPreviewResponse, hasShortExample: boolean): void {
  expect(strategyPreviewResponseSchema.safeParse(preview).success).toBe(true);
  expect(preview.hasShortExample).toBe(hasShortExample);
}

function expectValidLibrary(items: StrategyLibraryItem[]): void {
  expect(strategyListResponseSchema.safeParse({ items, totalCount: items.length }).success).toBe(
    true,
  );
  expect(items.length).toBe(3);
}

function expectValidRuns(runs: BacktestRun[]): void {
  expect(backtestRunListResponseSchema.safeParse({ runs }).success).toBe(true);
  expect(runs.map((run) => run.status)).toEqual(['completed', 'failed', 'cancelled']);
}

function expectAccountingInvariant(result: BacktestResultSummary): void {
  expect(result.grossPnlUsd - result.totalFeeUsd - result.totalSlippageUsd).toBeCloseTo(
    result.netPnlUsd,
    6,
  );
}

function sumOf(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

interface ExpectedTotals {
  trades: number;
  grossUsd: number;
  feeUsd: number;
  slippageUsd: number;
  netUsd: number;
}

function expectTradeRowTotals(result: BacktestResultSummary, expected: ExpectedTotals): void {
  const { trades } = result;

  expect(trades.length).toBe(expected.trades);
  expect(result.totalTrades).toBe(expected.trades);
  expect(result.grossPnlUsd).toBeCloseTo(expected.grossUsd, 6);
  expect(sumOf(trades.map((trade) => trade.feeUsd))).toBeCloseTo(expected.feeUsd, 6);
  expect(sumOf(trades.map((trade) => trade.slippageUsd))).toBeCloseTo(expected.slippageUsd, 6);
  expect(sumOf(trades.map((trade) => trade.pnlUsd))).toBeCloseTo(expected.netUsd, 6);
  expect(result.totalFeeUsd).toBeCloseTo(expected.feeUsd, 6);
  expect(result.totalSlippageUsd).toBeCloseTo(expected.slippageUsd, 6);
  expect(result.netPnlUsd).toBeCloseTo(expected.netUsd, 6);
  const lastPoint = result.equityCurve[result.equityCurve.length - 1];

  expect(lastPoint?.accountValueUsd).toBeCloseTo(100 + expected.netUsd, 6);
}

function expectEveryTradeCost(
  result: BacktestResultSummary,
  feeUsd: number,
  slippageUsd: number,
): void {
  expect(result.trades.every((trade) => trade.feeUsd === feeUsd)).toBe(true);
  expect(result.trades.every((trade) => trade.slippageUsd === slippageUsd)).toBe(true);
}

function expectValidDetail(runs: BacktestRun[], result: BacktestResultSummary): void {
  const completedRun = runs[0];

  expect(completedRun).toBeDefined();
  const detail = {
    ...completedRun,
    drift: { deletedFromLibrary: false, currentName: null, currentVersion: null },
    result,
  };

  expect(backtestRunDetailSchema.safeParse(detail).success).toBe(true);
}

describe('strategy and backtest development fixtures', () => {
  it('produces schema-valid strategy previews and library items', () => {
    expectValidPreview(buildStrategyPreview('prompt', true), true);
    expectValidPreview(buildStrategyPreview('url', false), false);
    expectValidLibrary(seedStrategyLibrary());
  });

  it('produces schema-valid backtest runs and preserves P/L accounting invariance', () => {
    const runs = seedBacktestRuns();
    const result = createMockRunResult(0.08, 5);

    expectValidRuns(runs);
    expectAccountingInvariant(result);
    expectValidDetail(runs, result);
  });

  it('returns 178 trade rows whose fee, slippage, and net P/L add up to the summary totals', () => {
    const prototypeRun = createMockRunResult(0.08, 5);

    expectEveryTradeCost(prototypeRun, 0.05, 0.03);
    expectTradeRowTotals(prototypeRun, {
      trades: 178,
      grossUsd: 22.66,
      feeUsd: 8.9,
      slippageUsd: 5.34,
      netUsd: 8.42,
    });
    expectTradeRowTotals(createMockRunResult(0.1, 12), {
      trades: 178,
      grossUsd: 22.66,
      feeUsd: 11.13,
      slippageUsd: 12.82,
      netUsd: -1.29,
    });
  });
});

const REQUEST_ORIGIN = 'http://localhost:3000';
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');

let server: SetupServer | undefined;

async function readLibrary(): Promise<StrategyLibraryItem[]> {
  const response = await fetch(`${REQUEST_ORIGIN}/api/strategies`);

  return strategyListResponseSchema.parse(await response.json()).items;
}

async function readItem(response: Response): Promise<StrategyLibraryItem> {
  return strategyLibraryItemSchema.parse(await response.json());
}

async function readDetail(response: Response) {
  return strategyDetailResponseSchema.parse(await response.json());
}

async function readDeleted(response: Response) {
  return deleteStrategyResponseSchema.parse(await response.json());
}

async function readTradesPage(response: Response) {
  return backtestTradesPageSchema.parse(await response.json());
}

async function readError(
  response: Response,
): Promise<{ error: { code: string; message: string } }> {
  return (await response.json()) as { error: { code: string; message: string } };
}

async function createComposite(body: unknown): Promise<Response> {
  return fetch(`${REQUEST_ORIGIN}/api/composites`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function createMaRsiComposite(): Promise<StrategyLibraryItem> {
  const response = await createComposite({
    blocks: ['MA', 'RSI'],
    voteMethod: 'weighted',
    weights: [1, 1],
  });

  expect(response.status).toBe(201);

  return readItem(response);
}

describe('composite HTTP stubs', () => {
  beforeEach(async () => {
    vi.resetModules();
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: new URL(REQUEST_ORIGIN),
    });
    const [{ setupServer }, { strategyHandlers }] = await Promise.all([
      import('msw/node'),
      import('../../mocks/strategy.handlers'),
    ]);

    server = setupServer(...strategyHandlers);
    server.listen({ onUnhandledFrame: 'error' });
  });

  afterEach(() => {
    server?.close();
    server = undefined;

    if (originalLocation) {
      Object.defineProperty(globalThis, 'location', originalLocation);
    } else {
      Reflect.deleteProperty(globalThis, 'location');
    }
  });

  it('creates a weighted composite with normalized weights at version 1.0.0', async () => {
    const item = await createMaRsiComposite();

    expect(item.kind).toBe('composite');
    expect(item.name).toBe('MA + RSI');
    expect(item.source).toBe('Built in Discovery');
    expect(item.inputMode).toBeNull();
    expect(item.prompt).toBeNull();
    expect(item.url).toBeNull();
    expect(item.weights).toEqual([0.5, 0.5]);
    expect(item.tags).toEqual(['Composite', 'Weighted vote']);
    expect(item.version).toBe('1.0.0');
    expect(item.lastRunSummary).toBeNull();
    expect(item.rules).toEqual([
      'MA and RSI each vote BUY, SELL or HOLD on every candle',
      'Weighted vote (0.50 / 0.50) decides the signal',
    ]);
  });

  it('gives the second identical selection a new ID and a numbered name', async () => {
    const first = await createMaRsiComposite();
    const second = await createMaRsiComposite();

    expect(second.id).not.toBe(first.id);
    expect(second.name).toBe('MA + RSI 2');
  });

  it('lists a created composite in the library', async () => {
    const created = await createMaRsiComposite();
    const library = await readLibrary();

    expect(library.some((item) => item.id === created.id)).toBe(true);
  });

  it('switches a composite to Majority vote with a patch version bump', async () => {
    const created = await createMaRsiComposite();
    const response = await fetch(`${REQUEST_ORIGIN}/api/composites/${created.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ blocks: ['MA', 'RSI'], voteMethod: 'majority', weights: [0.5, 0.5] }),
    });

    expect(response.status).toBe(200);
    const updated = await readItem(response);

    expect(updated.id).toBe(created.id);
    expect(updated.name).toBe(created.name);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.source).toBe('Built in Discovery');
    expect(updated.version).toBe('1.0.1');
    expect(updated.voteMethod).toBe('majority');
    expect(updated.tags).toEqual(['Composite', 'Majority vote']);
    expect(updated.lastRunSummary).toBeNull();
    expect(updated.rules).toEqual([
      'MA and RSI each vote BUY, SELL or HOLD on every candle',
      'Majority vote decides the signal; ties hold',
    ]);
  });

  it('rejects a missing or strategy ID through the composite endpoint and keeps the item unchanged', async () => {
    const body = JSON.stringify({ blocks: ['MA', 'RSI'], voteMethod: 'weighted', weights: [1, 1] });
    const missingResponse = await fetch(`${REQUEST_ORIGIN}/api/composites/cp-missing`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body,
    });

    expect(missingResponse.status).toBe(404);
    expect((await readError(missingResponse)).error.code).toBe('NOT_FOUND');

    const before = (await readLibrary()).find((item) => item.id === 'st-macd');

    expect(before).toBeDefined();
    const response = await fetch(`${REQUEST_ORIGIN}/api/composites/st-macd`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body,
    });

    expect(response.status).toBe(404);
    expect((await readError(response)).error.code).toBe('NOT_FOUND');
    const after = (await readLibrary()).find((item) => item.id === 'st-macd');

    expect(after).toEqual(before);
  });

  it('rejects a Weighted composite with a zero total and creates no item', async () => {
    const before = await readLibrary();
    const response = await createComposite({
      blocks: ['MA', 'RSI'],
      voteMethod: 'weighted',
      weights: [0, 0],
    });

    expect(response.status).toBe(400);
    expect((await readError(response)).error.code).toBe('INVALID_INPUT');
    expect(await readLibrary()).toHaveLength(before.length);
  });

  it('rejects a new composite when the library already holds 200 items', async () => {
    for (let index = 0; index < 197; index += 1) {
      const response = await createComposite({
        blocks: ['MA', 'RSI'],
        voteMethod: 'weighted',
        weights: [1, 1],
      });

      expect(response.status).toBe(201);
    }
    expect(await readLibrary()).toHaveLength(200);
    const response = await createComposite({
      blocks: ['MA', 'RSI'],
      voteMethod: 'weighted',
      weights: [1, 1],
    });
    const error = await readError(response);

    expect(error.error.message).toBe(
      'Your library is full (200 items). Delete an item to save a new one.',
    );
    expect(await readLibrary()).toHaveLength(200);
  }, 20000);

  it('keeps blocks, vote method, and aligned weights through duplicate, rename, delete, and restore', async () => {
    const created = await createMaRsiComposite();

    const duplicateResponse = await fetch(
      `${REQUEST_ORIGIN}/api/strategies/${created.id}/duplicate`,
      { method: 'POST' },
    );

    expect(duplicateResponse.status).toBe(201);
    const duplicate = await readItem(duplicateResponse);

    expect(duplicate.blocks).toEqual(['MA', 'RSI']);
    expect(duplicate.voteMethod).toBe('weighted');
    expect(duplicate.weights).toEqual([0.5, 0.5]);

    const renameResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/${duplicate.id}/rename`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Momentum blend' }),
    });

    expect(renameResponse.status).toBe(200);
    const renamed = await readItem(renameResponse);

    expect(renamed.name).toBe('Momentum blend');
    expect(renamed.blocks).toEqual(['MA', 'RSI']);
    expect(renamed.voteMethod).toBe('weighted');
    expect(renamed.weights).toEqual([0.5, 0.5]);

    const deleteResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/${created.id}`, {
      method: 'DELETE',
    });

    expect(deleteResponse.status).toBe(200);
    const restoreResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/${created.id}/restore`, {
      method: 'POST',
    });

    expect(restoreResponse.status).toBe(200);
    const restored = await readItem(restoreResponse);

    expect(restored.blocks).toEqual(['MA', 'RSI']);
    expect(restored.voteMethod).toBe('weighted');
    expect(restored.weights).toEqual([0.5, 0.5]);
  });
});

describe('strategy HTTP stubs', () => {
  beforeEach(async () => {
    vi.resetModules();
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: new URL(REQUEST_ORIGIN),
    });
    const [{ setupServer }, { strategyHandlers }] = await Promise.all([
      import('msw/node'),
      import('../../mocks/strategy.handlers'),
    ]);

    server = setupServer(...strategyHandlers);
    server.listen({ onUnhandledFrame: 'error' });
  });

  afterEach(() => {
    server?.close();
    server = undefined;

    if (originalLocation) {
      Object.defineProperty(globalThis, 'location', originalLocation);
    } else {
      Reflect.deleteProperty(globalThis, 'location');
    }
  });

  it('returns strategy detail with matching seeded runs and 404 for an unknown ID', async () => {
    const detailResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/st-rsi-bb`);

    expect(detailResponse.status).toBe(200);
    const detail = await readDetail(detailResponse);

    expect(detail.id).toBe('st-rsi-bb');
    expect(detail.recentRuns).toHaveLength(1);
    expect(detail.recentRuns[0]?.strategyId).toBe('st-rsi-bb');

    const missingDetail = await fetch(`${REQUEST_ORIGIN}/api/strategies/st-missing`);

    expect(missingDetail.status).toBe(404);
  });

  it('sets one signal source at a time and clears the previous signal source', async () => {
    const firstResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/st-rsi-bb/signal-source`, {
      method: 'POST',
    });

    expect(firstResponse.status).toBe(200);
    const first = await readItem(firstResponse);

    expect(first.isSignalSource).toBe(true);

    const afterFirst = await readLibrary();

    expect(afterFirst.find((item) => item.id === 'st-rsi-bb')?.isSignalSource).toBe(true);
    expect(afterFirst.find((item) => item.id === 'st-macd')?.isSignalSource).toBe(false);

    const secondResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/st-macd/signal-source`, {
      method: 'POST',
    });

    expect(secondResponse.status).toBe(200);
    const second = await readItem(secondResponse);

    expect(second.isSignalSource).toBe(true);

    const afterSecond = await readLibrary();

    expect(afterSecond.find((item) => item.id === 'st-macd')?.isSignalSource).toBe(true);
    expect(afterSecond.find((item) => item.id === 'st-rsi-bb')?.isSignalSource).toBe(false);
  });

  it('returns deletedId and undoExpiresAt when deleting a strategy', async () => {
    const deleteResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/st-macd`, {
      method: 'DELETE',
    });

    expect(deleteResponse.status).toBe(200);
    const deleted = await readDeleted(deleteResponse);

    expect(deleted.deletedId).toBe('st-macd');
    expect(Number.isNaN(Date.parse(deleted.undoExpiresAt))).toBe(false);
  });

  it('persists executableDefinition through strategy create and update', async () => {
    const initialDefinition = {
      kind: 'rsi' as const,
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    };
    const createResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'RSI_Mock_Def',
        inputMode: 'prompt',
        prompt: 'Buy when RSI(14) is below 30.',
        url: null,
        tags: ['RSI'],
        includeShortExample: false,
        rules: ['LONG when RSI(14) is below 30'],
        executableDefinition: initialDefinition,
      }),
    });

    expect(createResponse.status).toBe(201);
    const created = await readItem(createResponse);

    expect(created.executableDefinition).toEqual(initialDefinition);

    const updatedDefinition = { ...initialDefinition, stopLossPercent: 3, takeProfitPercent: 6 };
    const updateResponse = await fetch(`${REQUEST_ORIGIN}/api/strategies/${created.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'RSI_Mock_Def',
        inputMode: 'prompt',
        prompt: 'Buy when RSI(14) is below 30. Stop loss 3%, take profit 6%.',
        url: null,
        tags: ['RSI'],
        includeShortExample: false,
        rules: ['LONG when RSI(14) is below 30'],
        executableDefinition: updatedDefinition,
      }),
    });

    expect(updateResponse.status).toBe(200);
    const updated = await readItem(updateResponse);

    expect(updated.executableDefinition).toEqual(updatedDefinition);
  });
});

describe('backtest HTTP stubs', () => {
  beforeEach(async () => {
    vi.resetModules();
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: new URL(REQUEST_ORIGIN),
    });
    const [{ setupServer }, { strategyHandlers }, { backtestHandlers }] = await Promise.all([
      import('msw/node'),
      import('../../mocks/strategy.handlers'),
      import('../../mocks/backtest.handlers'),
    ]);

    server = setupServer(...strategyHandlers, ...backtestHandlers);
    server.listen({ onUnhandledFrame: 'error' });
  });

  afterEach(() => {
    server?.close();
    server = undefined;

    if (originalLocation) {
      Object.defineProperty(globalThis, 'location', originalLocation);
    } else {
      Reflect.deleteProperty(globalThis, 'location');
    }
  });

  it('serves paginated trades for completed runs and 404 for unknown run IDs', async () => {
    const page2Response = await fetch(
      `${REQUEST_ORIGIN}/api/backtests/R-1042/trades?page=2&pageSize=25`,
    );

    expect(page2Response.status).toBe(200);
    const page2 = await readTradesPage(page2Response);

    expect(page2.page).toBe(2);
    expect(page2.pageSize).toBe(25);
    expect(page2.total).toBe(178);
    expect(page2.items).toHaveLength(25);
    expect(page2.items[0]?.index).toBe(26);
    expect(page2.items[24]?.index).toBe(50);

    const lastPageResponse = await fetch(
      `${REQUEST_ORIGIN}/api/backtests/R-1042/trades?page=8&pageSize=25`,
    );

    expect(lastPageResponse.status).toBe(200);
    const lastPage = await readTradesPage(lastPageResponse);

    expect(lastPage.items).toHaveLength(3);
    expect(lastPage.items[0]?.index).toBe(176);

    const missingResponse = await fetch(
      `${REQUEST_ORIGIN}/api/backtests/R-9999/trades?page=1&pageSize=10`,
    );

    expect(missingResponse.status).toBe(404);
  });

  it('does not advance an active run when reading a different completed run detail', async () => {
    const createResponse = await fetch(`${REQUEST_ORIGIN}/api/backtests`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pair: 'BTCUSDT',
        timeframe: '5m',
        from: '2025-05-01',
        to: '2025-05-15',
        capitalUsd: 100,
        strategyName: 'MA Crossover',
        strategyId: null,
        feePercent: 0.08,
        slippageBps: 5,
      }),
    });

    expect(createResponse.status).toBe(201);

    for (let read = 0; read < 4; read += 1) {
      const completedDetail = await fetch(`${REQUEST_ORIGIN}/api/backtests/R-1042`);

      expect(completedDetail.status).toBe(200);
    }

    const conflictResponse = await fetch(`${REQUEST_ORIGIN}/api/backtests`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pair: 'BTCUSDT',
        timeframe: '5m',
        from: '2025-05-01',
        to: '2025-05-15',
        capitalUsd: 100,
        strategyName: 'MA Crossover',
        strategyId: null,
        feePercent: 0.08,
        slippageBps: 5,
      }),
    });

    expect(conflictResponse.status).toBe(409);
  });
});
