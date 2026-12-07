import type { EngineEquityPoint, EngineEvaluationSummary, EngineTrade } from '@crypto-force/shared';

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }

  if (value > max) {
    return max;
  }

  return value;
}

export function calculateBacktestScore(
  netReturnPercent: number,
  maxDrawdownPercent: number,
  winRatePercent: number,
  hasTrades: boolean,
): number {
  const returnScore = clamp(50 + netReturnPercent, 0, 100);
  const drawdownScore = clamp(100 - 2 * Math.abs(maxDrawdownPercent), 0, 100);
  const winRateScore = hasTrades ? clamp(winRatePercent, 0, 100) : 0;
  const rawScore = 0.4 * returnScore + 0.4 * drawdownScore + 0.2 * winRateScore;

  return Math.round(rawScore * 10) / 10;
}

export interface EvaluateBacktestInput {
  initialCapitalUsd: number;
  finalEquityUsd: number;
  firstTradingClose: number;
  lastTradingClose: number;
  bankrupt: boolean;
  trades: readonly EngineTrade[];
  equityCurve: readonly EngineEquityPoint[];
}

export function evaluateBacktest(input: EvaluateBacktestInput): EngineEvaluationSummary {
  const {
    initialCapitalUsd,
    finalEquityUsd,
    firstTradingClose,
    lastTradingClose,
    bankrupt,
    trades,
    equityCurve,
  } = input;

  const netReturnUsd = finalEquityUsd - initialCapitalUsd;
  const netReturnPercent = initialCapitalUsd > 0 ? (netReturnUsd / initialCapitalUsd) * 100 : 0;

  let maxDrawdownUsd = 0;
  let maxDrawdownPercent = 0;

  for (const point of equityCurve) {
    if (point.drawdownUsd < maxDrawdownUsd) {
      maxDrawdownUsd = point.drawdownUsd;
    }

    if (point.drawdownPercent < maxDrawdownPercent) {
      maxDrawdownPercent = point.drawdownPercent;
    }
  }

  if (bankrupt) {
    maxDrawdownPercent = -100;
  }

  const totalTrades = trades.length;
  const hasTrades = totalTrades > 0;
  let winningTrades = 0;
  let grossPnlUsd = 0;
  let totalFeeUsd = 0;
  let totalSlippageUsd = 0;
  let netPnlUsd = 0;
  let grossProfit = 0;
  let grossLoss = 0;

  for (const trade of trades) {
    if (trade.netPnlUsd > 0) {
      winningTrades += 1;
      grossProfit += trade.netPnlUsd;
    } else if (trade.netPnlUsd < 0) {
      grossLoss += Math.abs(trade.netPnlUsd);
    }
    grossPnlUsd += trade.grossPnlUsd;
    totalFeeUsd += trade.feeUsd;
    totalSlippageUsd += trade.slippageUsd;
    netPnlUsd += trade.netPnlUsd;
  }

  const winRatePercent = hasTrades ? (winningTrades / totalTrades) * 100 : 0;
  const avgNetPerTradeUsd = hasTrades ? netPnlUsd / totalTrades : 0;
  const avgCostPerTradeUsd = hasTrades ? (totalFeeUsd + totalSlippageUsd) / totalTrades : 0;

  const buyAndHoldPercent =
    firstTradingClose > 0 ? ((lastTradingClose - firstTradingClose) / firstTradingClose) * 100 : 0;
  const vsBuyAndHoldPts = netReturnPercent - buyAndHoldPercent;

  const totalCostUsd = totalFeeUsd + totalSlippageUsd;
  const costShareOfGrossPercent = grossPnlUsd > 0 ? (totalCostUsd / grossPnlUsd) * 100 : 0;

  // Ratio metrics return null when denominator is zero or sample size is insufficient (BT-110).
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : null;

  let sharpeRatio: number | null = null;

  if (totalTrades >= 2) {
    const returns = trades.map((trade) => trade.pnlPercent);
    const mean = returns.reduce((sum, value) => sum + value, 0) / totalTrades;
    let varianceSum = 0;

    for (const value of returns) {
      const diff = value - mean;

      varianceSum += diff * diff;
    }
    const stdDev = Math.sqrt(varianceSum / (totalTrades - 1));

    if (stdDev > 0 && Number.isFinite(stdDev)) {
      sharpeRatio = mean / stdDev;
    }
  }

  const score = calculateBacktestScore(
    netReturnPercent,
    maxDrawdownPercent,
    winRatePercent,
    hasTrades,
  );

  return {
    netReturnUsd,
    netReturnPercent,
    maxDrawdownUsd,
    maxDrawdownPercent,
    totalTrades,
    winningTrades,
    winRatePercent,
    hasTrades,
    avgNetPerTradeUsd,
    avgCostPerTradeUsd,
    buyAndHoldPercent,
    vsBuyAndHoldPts,
    grossPnlUsd,
    totalFeeUsd,
    totalSlippageUsd,
    netPnlUsd,
    costShareOfGrossPercent,
    profitFactor,
    sharpeRatio,
    score,
  };
}
