import type {
  EngineBacktestConfig,
  EngineCandle,
  EngineEquityPoint,
  EngineExitSignal,
  EngineSignal,
  EngineTrade,
  EngineTradeCloseReason,
} from '@crypto-force/shared';
import { BacktestEngineError } from './validate-candles';

interface OpenPosition {
  side: 'LONG' | 'SHORT';
  openedTimeMs: number;
  rawEntryPrice: number;
  entryPrice: number;
  entryNotional: number;
  quantity: number;
  entryFeeUsd: number;
  entrySlippageUsd: number;
  equityAtEntry: number;
  stopLoss: number | null;
  takeProfit: number | null;
}

interface SimulationState {
  cashEquity: number;
  peakEquity: number;
  bankrupt: boolean;
  openPosition: OpenPosition | null;
  pendingSignal: EngineSignal;
  pendingExitSignal: EngineExitSignal;
}

export interface SimulateTradesInput {
  candles: readonly EngineCandle[];
  signals: readonly EngineSignal[];
  exitSignals?: readonly EngineExitSignal[] | undefined;
  config: EngineBacktestConfig;
  tradingStartIndex: number;
  allowShort: boolean;
  stopLossPercent: number | null;
  takeProfitPercent: number | null;
  onProgress?: ((percent: number) => void) | undefined;
  shouldCancel?: (() => boolean) | undefined;
}

export interface SimulateTradesResult {
  trades: EngineTrade[];
  equityCurve: EngineEquityPoint[];
  finalEquityUsd: number;
  bankrupt: boolean;
}

const CANCEL_CHECK_INTERVAL = 256;

export function simulateTrades(input: SimulateTradesInput): SimulateTradesResult {
  const {
    candles,
    signals,
    exitSignals,
    config,
    tradingStartIndex,
    allowShort,
    stopLossPercent,
    takeProfitPercent,
    onProgress,
    shouldCancel,
  } = input;

  const feeRate = config.feePercent / 100;
  const slippageRate = config.slippageBps / 10_000;

  const state: SimulationState = {
    cashEquity: config.capitalUsd,
    peakEquity: config.capitalUsd,
    bankrupt: false,
    openPosition: null,
    pendingSignal: 'HOLD',
    pendingExitSignal: 'NONE',
  };

  const trades: EngineTrade[] = [];
  const equityCurve: EngineEquityPoint[] = [];

  const firstTradingBar = candles[tradingStartIndex];
  const buyAndHoldBaseClose = firstTradingBar ? firstTradingBar.close : 1;
  const totalTradingBars = Math.max(1, candles.length - config.warmupCount);
  let lastReportedPercent = -1;

  const reportProgress = (barIndex: number): void => {
    if (!onProgress) {
      return;
    }
    const processed = Math.max(0, barIndex - config.warmupCount + 1);
    const percent = Math.min(100, Math.floor((processed / totalTradingBars) * 100));

    if (percent > lastReportedPercent) {
      lastReportedPercent = percent;
      onProgress(percent);
    }
  };

  const openNewPosition = (side: 'LONG' | 'SHORT', bar: EngineCandle): void => {
    if (state.bankrupt || state.cashEquity <= 0) {
      return;
    }
    const rawEntryPrice = bar.open;
    const entryPrice =
      side === 'LONG' ? rawEntryPrice * (1 + slippageRate) : rawEntryPrice * (1 - slippageRate);

    if (entryPrice <= 0) {
      return;
    }
    const entryFeeUsd = state.cashEquity * feeRate;
    const entryNotional = state.cashEquity - entryFeeUsd;

    if (entryNotional <= 0) {
      return;
    }
    const quantity = entryNotional / entryPrice;
    const entrySlippageUsd = quantity * Math.abs(entryPrice - rawEntryPrice);

    const stopLoss =
      stopLossPercent !== null
        ? side === 'LONG'
          ? entryPrice * (1 - stopLossPercent / 100)
          : entryPrice * (1 + stopLossPercent / 100)
        : null;
    const takeProfit =
      takeProfitPercent !== null
        ? side === 'LONG'
          ? entryPrice * (1 + takeProfitPercent / 100)
          : entryPrice * (1 - takeProfitPercent / 100)
        : null;

    state.openPosition = {
      side,
      openedTimeMs: bar.openTime,
      rawEntryPrice,
      entryPrice,
      entryNotional,
      quantity,
      entryFeeUsd,
      entrySlippageUsd,
      equityAtEntry: state.cashEquity,
      stopLoss,
      takeProfit,
    };
  };

  const closeCurrentPosition = (
    rawExitPrice: number,
    closedTimeMs: number,
    closeReason: EngineTradeCloseReason,
  ): void => {
    const pos = state.openPosition;

    if (!pos) {
      return;
    }
    const exitPrice =
      pos.side === 'LONG' ? rawExitPrice * (1 - slippageRate) : rawExitPrice * (1 + slippageRate);
    const exitFeeUsd = Math.max(0, pos.quantity * exitPrice) * feeRate;
    const exitSlippageUsd = pos.quantity * Math.abs(exitPrice - rawExitPrice);

    const feeUsd = pos.entryFeeUsd + exitFeeUsd;
    const slippageUsd = pos.entrySlippageUsd + exitSlippageUsd;
    const directionSign = pos.side === 'LONG' ? 1 : -1;
    let grossPnlUsd = pos.quantity * directionSign * (rawExitPrice - pos.rawEntryPrice);
    let netPnlUsd = grossPnlUsd - feeUsd - slippageUsd;

    let nextEquity = pos.equityAtEntry + netPnlUsd;

    if (nextEquity <= 0) {
      // Floor equity at 0 USD and stop opening new trades (BT-108), preserving BT-109 and BT-31.
      nextEquity = 0;
      netPnlUsd = -pos.equityAtEntry;
      grossPnlUsd = netPnlUsd + feeUsd + slippageUsd;
      state.bankrupt = true;
    }

    const pnlPercent = pos.equityAtEntry > 0 ? (netPnlUsd / pos.equityAtEntry) * 100 : 0;

    trades.push({
      index: trades.length + 1,
      side: pos.side,
      openedTimeMs: pos.openedTimeMs,
      closedTimeMs,
      rawEntryPrice: pos.rawEntryPrice,
      entryPrice: pos.entryPrice,
      rawExitPrice,
      exitPrice,
      quantity: pos.quantity,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      grossPnlUsd,
      feeUsd,
      slippageUsd,
      netPnlUsd,
      pnlPercent,
      closeReason,
    });

    state.cashEquity = nextEquity;
    state.openPosition = null;
  };

  const computeMarkToMarketEquity = (closePrice: number): number => {
    const pos = state.openPosition;

    if (!pos) {
      return state.cashEquity;
    }
    const directionSign = pos.side === 'LONG' ? 1 : -1;
    const unrealized = pos.quantity * directionSign * (closePrice - pos.entryPrice);
    const value = pos.entryNotional + unrealized;

    return value > 0 ? value : 0;
  };

  for (let i = tradingStartIndex; i < candles.length; i += 1) {
    if (shouldCancel && (i - tradingStartIndex) % CANCEL_CHECK_INTERVAL === 0 && shouldCancel()) {
      throw new BacktestEngineError('CANCELLED', 'Backtest cancelled.');
    }

    const bar = candles[i];

    if (!bar) {
      continue;
    }

    // 1. Check open-gap SL/TP on an already open position before processing bar open signals (BT-74).
    const preOpenPos = state.openPosition;

    if (preOpenPos) {
      if (preOpenPos.side === 'LONG') {
        if (preOpenPos.stopLoss !== null && bar.open <= preOpenPos.stopLoss) {
          closeCurrentPosition(bar.open, bar.openTime, 'OPEN_GAP_STOP_LOSS');
        } else if (preOpenPos.takeProfit !== null && bar.open >= preOpenPos.takeProfit) {
          closeCurrentPosition(bar.open, bar.openTime, 'OPEN_GAP_TAKE_PROFIT');
        }
      } else {
        if (preOpenPos.stopLoss !== null && bar.open >= preOpenPos.stopLoss) {
          closeCurrentPosition(bar.open, bar.openTime, 'OPEN_GAP_STOP_LOSS');
        } else if (preOpenPos.takeProfit !== null && bar.open <= preOpenPos.takeProfit) {
          closeCurrentPosition(bar.open, bar.openTime, 'OPEN_GAP_TAKE_PROFIT');
        }
      }
    }

    // 2. Execute pending dedicated exit signal from bar i-1 at bar i's open (ADR-020, BT-93).
    let closedSideThisBar: 'LONG' | 'SHORT' | null = null;

    if (
      state.openPosition?.side === 'LONG' &&
      (state.pendingExitSignal === 'EXIT_LONG' || state.pendingExitSignal === 'EXIT_BOTH')
    ) {
      closeCurrentPosition(bar.open, bar.openTime, 'SIGNAL');
      closedSideThisBar = 'LONG';
    } else if (
      state.openPosition?.side === 'SHORT' &&
      (state.pendingExitSignal === 'EXIT_SHORT' || state.pendingExitSignal === 'EXIT_BOTH')
    ) {
      closeCurrentPosition(bar.open, bar.openTime, 'SIGNAL');
      closedSideThisBar = 'SHORT';
    }
    state.pendingExitSignal = 'NONE';

    // 3. Execute pending signal from bar i-1 at bar i's open (BT-93).
    if (state.pendingSignal === 'BUY') {
      if (state.openPosition?.side === 'SHORT') {
        closeCurrentPosition(bar.open, bar.openTime, 'SIGNAL');
      }

      if (!state.openPosition && !state.bankrupt && closedSideThisBar !== 'LONG') {
        openNewPosition('LONG', bar);
      }
    } else if (state.pendingSignal === 'SELL') {
      if (state.openPosition?.side === 'LONG') {
        closeCurrentPosition(bar.open, bar.openTime, 'SIGNAL');
      }

      if (!state.openPosition && !state.bankrupt && allowShort && closedSideThisBar !== 'SHORT') {
        openNewPosition('SHORT', bar);
      }
    }
    state.pendingSignal = 'HOLD';

    // 4. Check intrabar SL/TP (BT-73: stop loss takes priority if both hit in the same candle).
    const activePos = state.openPosition;

    if (activePos) {
      if (activePos.side === 'LONG') {
        const hitSl = activePos.stopLoss !== null && bar.low <= activePos.stopLoss;
        const hitTp = activePos.takeProfit !== null && bar.high >= activePos.takeProfit;

        if (hitSl && activePos.stopLoss !== null) {
          closeCurrentPosition(activePos.stopLoss, bar.openTime, 'STOP_LOSS');
        } else if (hitTp && activePos.takeProfit !== null) {
          closeCurrentPosition(activePos.takeProfit, bar.openTime, 'TAKE_PROFIT');
        }
      } else {
        const hitSl = activePos.stopLoss !== null && bar.high >= activePos.stopLoss;
        const hitTp = activePos.takeProfit !== null && bar.low <= activePos.takeProfit;

        if (hitSl && activePos.stopLoss !== null) {
          closeCurrentPosition(activePos.stopLoss, bar.openTime, 'STOP_LOSS');
        } else if (hitTp && activePos.takeProfit !== null) {
          closeCurrentPosition(activePos.takeProfit, bar.openTime, 'TAKE_PROFIT');
        }
      }
    }

    // 5. Close any remaining position at the close of the final candle (BT-75).
    const isLastBar = i === candles.length - 1;

    if (isLastBar && state.openPosition) {
      closeCurrentPosition(bar.close, bar.openTime, 'END_OF_PERIOD');
    }

    // 6. Record equity curve point and drawdown.
    const accountValueUsd = isLastBar ? state.cashEquity : computeMarkToMarketEquity(bar.close);

    if (accountValueUsd > state.peakEquity) {
      state.peakEquity = accountValueUsd;
    }
    const drawdownUsd = accountValueUsd - state.peakEquity;
    const drawdownPercent = state.peakEquity > 0 ? (drawdownUsd / state.peakEquity) * 100 : 0;
    const buyAndHoldUsd =
      buyAndHoldBaseClose > 0
        ? config.capitalUsd * (bar.close / buyAndHoldBaseClose)
        : config.capitalUsd;

    equityCurve.push({
      timeMs: bar.openTime,
      accountValueUsd,
      buyAndHoldUsd,
      drawdownUsd,
      drawdownPercent,
    });

    // 7. Queue causal signals from bar i for execution on bar i+1 (BT-48).
    if (!isLastBar) {
      state.pendingSignal = signals[i] ?? 'HOLD';
      state.pendingExitSignal = exitSignals?.[i] ?? 'NONE';
    }

    reportProgress(i);
  }

  return {
    trades,
    equityCurve,
    finalEquityUsd: state.cashEquity,
    bankrupt: state.bankrupt,
  };
}
