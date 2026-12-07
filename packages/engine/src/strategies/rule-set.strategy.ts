import {
  ruleSetStrategySchema,
  type EngineCandle,
  type EngineExitSignal,
  type EngineSignal,
  type RuleConditionLeaf,
  type RuleGroup,
  type RuleSetStrategyDefinition,
} from '@crypto-force/shared';
import { calculateBollingerBands } from '../indicators/bollinger-bands';
import type { BollingerBandPoint } from '../indicators/bollinger-bands';
import { calculateEma, calculateSma } from '../indicators/moving-average';
import { calculateRsi } from '../indicators/rsi';
import { calculateSupportResistance } from '../indicators/support-resistance';
import type { SupportResistancePoint } from '../indicators/support-resistance';
import { calculateNewsSentiment } from '../indicators/news-sentiment';
import type {
  StrategyExecutionContext,
  StrategyOverlayPoint,
  StrategyOverlaySeries,
  StrategyPlugin,
  StrategySignalExplanation,
} from './types';

type BarPredicate = (index: number) => boolean;

interface IndicatorCache {
  readonly ma: Map<string, (number | null)[]>;
  readonly rsi: Map<number, (number | null)[]>;
  readonly bollinger: Map<string, (BollingerBandPoint | null)[]>;
  readonly supportResistance: Map<number, (SupportResistancePoint | null)[]>;
}

function isCrossOperator(operator: string): boolean {
  return operator === 'cross_above' || operator === 'cross_below';
}

function isLeafNode(node: RuleGroup['conditions'][number]): node is RuleConditionLeaf {
  return 'kind' in node;
}

function getLeafWarmupBars(leaf: RuleConditionLeaf): number {
  switch (leaf.kind) {
    case 'news_sentiment':
      return 0;
    case 'ma_compare':
      return leaf.slowPeriod - 1 + (isCrossOperator(leaf.operator) ? 1 : 0);
    case 'price_ma':
      return leaf.period - 1 + (isCrossOperator(leaf.operator) ? 1 : 0);
    case 'rsi_threshold':
      return leaf.period + (isCrossOperator(leaf.operator) ? 1 : 0);
    case 'bollinger_band':
      return leaf.period - 1 + (isCrossOperator(leaf.operator) ? 1 : 0);
    case 'support_resistance':
      return leaf.lookback;
  }
}

function getGroupWarmupBars(group: RuleGroup | null): number {
  if (!group) {
    return 0;
  }
  let maxWarmup = 0;

  for (const child of group.conditions) {
    const childWarmup = isLeafNode(child)
      ? getLeafWarmupBars(child)
      : child.conditions.reduce((max, leaf) => Math.max(max, getLeafWarmupBars(leaf)), 0);

    if (childWarmup > maxWarmup) {
      maxWarmup = childWarmup;
    }
  }

  return maxWarmup;
}

function createIndicatorCache(): IndicatorCache {
  return {
    ma: new Map(),
    rsi: new Map(),
    bollinger: new Map(),
    supportResistance: new Map(),
  };
}

function getMaSeries(
  cache: IndicatorCache,
  closes: readonly number[],
  maType: 'sma' | 'ema',
  period: number,
): (number | null)[] {
  const key = `${maType}:${period}`;
  const cached = cache.ma.get(key);

  if (cached) {
    return cached;
  }
  const series = maType === 'ema' ? calculateEma(closes, period) : calculateSma(closes, period);

  cache.ma.set(key, series);

  return series;
}

function getRsiSeries(
  cache: IndicatorCache,
  closes: readonly number[],
  period: number,
): (number | null)[] {
  const cached = cache.rsi.get(period);

  if (cached) {
    return cached;
  }
  const series = calculateRsi(closes, period);

  cache.rsi.set(period, series);

  return series;
}

function getBollingerSeries(
  cache: IndicatorCache,
  closes: readonly number[],
  period: number,
  stdDevMultiplier: number,
): (BollingerBandPoint | null)[] {
  const key = `${period}:${stdDevMultiplier}`;
  const cached = cache.bollinger.get(key);

  if (cached) {
    return cached;
  }
  const series = calculateBollingerBands(closes, period, stdDevMultiplier);

  cache.bollinger.set(key, series);

  return series;
}

function getSupportResistanceSeries(
  cache: IndicatorCache,
  candles: readonly EngineCandle[],
  lookback: number,
): (SupportResistancePoint | null)[] {
  const cached = cache.supportResistance.get(lookback);

  if (cached) {
    return cached;
  }
  const series = calculateSupportResistance(candles, lookback);

  cache.supportResistance.set(lookback, series);

  return series;
}

function compareLineOperator(
  operator: 'above' | 'below' | 'cross_above' | 'cross_below',
  currLeft: number,
  currRight: number,
  prevLeft: number | null | undefined,
  prevRight: number | null | undefined,
): boolean {
  switch (operator) {
    case 'above':
      return currLeft > currRight;
    case 'below':
      return currLeft < currRight;
    case 'cross_above':
      return (
        prevLeft !== null &&
        prevLeft !== undefined &&
        prevRight !== null &&
        prevRight !== undefined &&
        prevLeft <= prevRight &&
        currLeft > currRight
      );
    case 'cross_below':
      return (
        prevLeft !== null &&
        prevLeft !== undefined &&
        prevRight !== null &&
        prevRight !== undefined &&
        prevLeft >= prevRight &&
        currLeft < currRight
      );
  }
}

function compileLeaf(
  leaf: RuleConditionLeaf,
  candles: readonly EngineCandle[],
  closes: readonly number[],
  cache: IndicatorCache,
  context?: StrategyExecutionContext,
): BarPredicate {
  switch (leaf.kind) {
    case 'news_sentiment': {
      const scores = calculateNewsSentiment(candles, context?.newsItems ?? [], leaf);

      return (index) => {
        const score = scores[index];

        if (score === null || score === undefined) return false;

        return leaf.operator === 'gt' ? score > leaf.threshold : score < leaf.threshold;
      };
    }
    case 'ma_compare': {
      const fast = getMaSeries(cache, closes, leaf.maType, leaf.fastPeriod);
      const slow = getMaSeries(cache, closes, leaf.maType, leaf.slowPeriod);

      return (i) => {
        const currLeft = fast[i];
        const currRight = slow[i];

        if (
          currLeft === null ||
          currLeft === undefined ||
          currRight === null ||
          currRight === undefined
        ) {
          return false;
        }
        const prevLeft = i > 0 ? fast[i - 1] : null;
        const prevRight = i > 0 ? slow[i - 1] : null;

        return compareLineOperator(leaf.operator, currLeft, currRight, prevLeft, prevRight);
      };
    }

    case 'price_ma': {
      const ma = getMaSeries(cache, closes, leaf.maType, leaf.period);

      return (i) => {
        const currLeft = closes[i];
        const currRight = ma[i];

        if (currLeft === undefined || currRight === null || currRight === undefined) {
          return false;
        }
        const prevLeft = i > 0 ? closes[i - 1] : undefined;
        const prevRight = i > 0 ? ma[i - 1] : null;

        return compareLineOperator(leaf.operator, currLeft, currRight, prevLeft, prevRight);
      };
    }

    case 'rsi_threshold': {
      const rsi = getRsiSeries(cache, closes, leaf.period);
      const threshold = leaf.threshold;

      return (i) => {
        const curr = rsi[i];

        if (curr === null || curr === undefined) {
          return false;
        }

        switch (leaf.operator) {
          case 'lt':
            return curr < threshold;
          case 'lte':
            return curr <= threshold;
          case 'gt':
            return curr > threshold;
          case 'gte':
            return curr >= threshold;
          case 'cross_above': {
            const prev = i > 0 ? rsi[i - 1] : null;

            return prev !== null && prev !== undefined && prev <= threshold && curr > threshold;
          }
          case 'cross_below': {
            const prev = i > 0 ? rsi[i - 1] : null;

            return prev !== null && prev !== undefined && prev >= threshold && curr < threshold;
          }
        }
      };
    }

    case 'bollinger_band': {
      const bands = getBollingerSeries(cache, closes, leaf.period, leaf.stdDevMultiplier);

      return (i) => {
        const currBand = bands[i];
        const currClose = closes[i];

        if (!currBand || currClose === undefined) {
          return false;
        }

        // Flat candles collapse upper and lower bands to middle (BT-106).
        if (currBand.upper <= currBand.lower) {
          return false;
        }
        const currRight = currBand[leaf.band];

        switch (leaf.operator) {
          case 'below_or_equal':
            return currClose <= currRight;
          case 'above_or_equal':
            return currClose >= currRight;
          case 'cross_below': {
            const prevBand = i > 0 ? bands[i - 1] : null;
            const prevClose = i > 0 ? closes[i - 1] : undefined;

            if (!prevBand || prevClose === undefined) {
              return false;
            }

            return prevClose >= prevBand[leaf.band] && currClose < currRight;
          }
          case 'cross_above': {
            const prevBand = i > 0 ? bands[i - 1] : null;
            const prevClose = i > 0 ? closes[i - 1] : undefined;

            if (!prevBand || prevClose === undefined) {
              return false;
            }

            return prevClose <= prevBand[leaf.band] && currClose > currRight;
          }
        }
      };
    }

    case 'support_resistance': {
      const levels = getSupportResistanceSeries(cache, candles, leaf.lookback);
      const tol = leaf.tolerancePercent / 100;

      return (i) => {
        const level = levels[i];
        const close = closes[i];

        if (!level || close === undefined) {
          return false;
        }

        // Flat range has no meaningful support or resistance level (BT-106).
        if (level.resistance <= level.support) {
          return false;
        }

        switch (leaf.condition) {
          case 'near_support':
            return close <= level.support * (1 + tol);
          case 'break_below_support':
            return close < level.support * (1 - tol);
          case 'near_resistance':
            return close >= level.resistance * (1 - tol);
          case 'break_above_resistance':
            return close > level.resistance * (1 + tol);
        }
      };
    }
  }
}

function compileGroup(
  group: RuleGroup | null,
  candles: readonly EngineCandle[],
  closes: readonly number[],
  cache: IndicatorCache,
  context?: StrategyExecutionContext,
): BarPredicate | null {
  if (!group) {
    return null;
  }
  const childPredicates: BarPredicate[] = group.conditions.map((child) => {
    if (isLeafNode(child)) {
      return compileLeaf(child, candles, closes, cache, context);
    }
    const innerPredicates = child.conditions.map((leaf) =>
      compileLeaf(leaf, candles, closes, cache, context),
    );

    return child.op === 'and'
      ? (index: number) => innerPredicates.every((predicate) => predicate(index))
      : (index: number) => innerPredicates.some((predicate) => predicate(index));
  });

  return group.op === 'and'
    ? (index: number) => childPredicates.every((predicate) => predicate(index))
    : (index: number) => childPredicates.some((predicate) => predicate(index));
}

function collectLeaves(definition: RuleSetStrategyDefinition): RuleConditionLeaf[] {
  return [definition.entryLong, definition.entryShort, definition.exitLong, definition.exitShort]
    .flatMap((group) => group?.conditions ?? [])
    .flatMap((node) => (isLeafNode(node) ? [node] : node.conditions));
}

function buildLineOverlay(
  candles: readonly EngineCandle[],
  values: readonly (number | null)[],
  id: string,
  label: string,
  tone: StrategyOverlaySeries['tone'],
): StrategyOverlaySeries {
  const points: StrategyOverlayPoint[] = [];

  for (let i = 0; i < candles.length; i += 1) {
    const value = values[i];
    const candle = candles[i];

    if (value !== null && value !== undefined && candle) {
      points.push({ openTime: candle.openTime, value });
    }
  }

  return { id, label, tone, points };
}

export const ruleSetStrategy: StrategyPlugin<RuleSetStrategyDefinition> = {
  kind: 'rule_set',
  definitionSchema: ruleSetStrategySchema,

  getWarmupBars(definition) {
    return Math.max(
      getGroupWarmupBars(definition.entryLong),
      getGroupWarmupBars(definition.entryShort),
      getGroupWarmupBars(definition.exitLong),
      getGroupWarmupBars(definition.exitShort),
    );
  },

  getRequiredNewsLookbackHours(definition) {
    const lookbacks = collectLeaves(definition)
      .filter((leaf) => leaf.kind === 'news_sentiment')
      .map((leaf) => leaf.lookbackHours);

    return lookbacks.length > 0 ? Math.max(...lookbacks) : null;
  },

  generateSignals(candles, definition, context) {
    const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');

    if (candles.length === 0) {
      return signals;
    }

    const closes = candles.map((candle) => candle.close);
    const cache = createIndicatorCache();
    const evalEntryLong = compileGroup(definition.entryLong, candles, closes, cache, context);
    const evalEntryShort = compileGroup(definition.entryShort, candles, closes, cache, context);

    for (let i = 0; i < candles.length; i += 1) {
      const longHit = evalEntryLong ? evalEntryLong(i) : false;
      const shortHit = evalEntryShort ? evalEntryShort(i) : false;

      if (longHit && !shortHit) {
        signals[i] = 'BUY';
      } else if (shortHit && !longHit) {
        signals[i] = 'SELL';
      }
    }

    return signals;
  },

  generateExitSignals(candles, definition, context) {
    const exitSignals: EngineExitSignal[] = new Array<EngineExitSignal>(candles.length).fill(
      'NONE',
    );

    if (candles.length === 0) {
      return exitSignals;
    }

    const closes = candles.map((candle) => candle.close);
    const cache = createIndicatorCache();
    const evalExitLong = compileGroup(definition.exitLong, candles, closes, cache, context);
    const evalExitShort = compileGroup(definition.exitShort, candles, closes, cache, context);

    for (let i = 0; i < candles.length; i += 1) {
      const longExit = evalExitLong ? evalExitLong(i) : false;
      const shortExit = evalExitShort ? evalExitShort(i) : false;

      if (longExit && shortExit) {
        exitSignals[i] = 'EXIT_BOTH';
      } else if (longExit) {
        exitSignals[i] = 'EXIT_LONG';
      } else if (shortExit) {
        exitSignals[i] = 'EXIT_SHORT';
      }
    }

    return exitSignals;
  },

  getOverlays(candles, definition) {
    if (candles.length === 0) return [];

    const closes = candles.map((candle) => candle.close);
    const cache = createIndicatorCache();
    const byId = new Map<string, StrategyOverlaySeries>();

    const addOverlay = (series: StrategyOverlaySeries) => {
      if (!byId.has(series.id)) byId.set(series.id, series);
    };

    for (const leaf of collectLeaves(definition)) {
      if (leaf.kind === 'ma_compare') {
        const prefix = leaf.maType === 'ema' ? 'ema' : 'ma';
        const label = leaf.maType === 'ema' ? 'EMA' : 'MA';

        addOverlay(
          buildLineOverlay(
            candles,
            getMaSeries(cache, closes, leaf.maType, leaf.fastPeriod),
            `${prefix}-${leaf.fastPeriod}`,
            `${label}(${leaf.fastPeriod})`,
            'primary',
          ),
        );
        addOverlay(
          buildLineOverlay(
            candles,
            getMaSeries(cache, closes, leaf.maType, leaf.slowPeriod),
            `${prefix}-${leaf.slowPeriod}`,
            `${label}(${leaf.slowPeriod})`,
            'secondary',
          ),
        );
      } else if (leaf.kind === 'price_ma') {
        const prefix = leaf.maType === 'ema' ? 'ema' : 'ma';
        const label = leaf.maType === 'ema' ? 'EMA' : 'MA';

        addOverlay(
          buildLineOverlay(
            candles,
            getMaSeries(cache, closes, leaf.maType, leaf.period),
            `${prefix}-${leaf.period}`,
            `${label}(${leaf.period})`,
            'primary',
          ),
        );
      } else if (leaf.kind === 'bollinger_band') {
        const bands = getBollingerSeries(cache, closes, leaf.period, leaf.stdDevMultiplier);
        const upper: StrategyOverlayPoint[] = [];
        const middle: StrategyOverlayPoint[] = [];
        const lower: StrategyOverlayPoint[] = [];

        for (let i = 0; i < candles.length; i += 1) {
          const band = bands[i];
          const candle = candles[i];

          if (band && candle) {
            upper.push({ openTime: candle.openTime, value: band.upper });
            middle.push({ openTime: candle.openTime, value: band.middle });
            lower.push({ openTime: candle.openTime, value: band.lower });
          }
        }
        addOverlay({
          id: 'bb-upper',
          label: `BB Upper(${leaf.period})`,
          tone: 'upper',
          points: upper,
        });
        addOverlay({
          id: 'bb-middle',
          label: `BB Mid(${leaf.period})`,
          tone: 'primary',
          points: middle,
        });
        addOverlay({
          id: 'bb-lower',
          label: `BB Lower(${leaf.period})`,
          tone: 'lower',
          points: lower,
        });
      } else if (leaf.kind === 'support_resistance') {
        const levels = getSupportResistanceSeries(cache, candles, leaf.lookback);
        const resistance: StrategyOverlayPoint[] = [];
        const support: StrategyOverlayPoint[] = [];

        for (let i = 0; i < candles.length; i += 1) {
          const level = levels[i];
          const candle = candles[i];

          if (level && candle) {
            resistance.push({ openTime: candle.openTime, value: level.resistance });
            support.push({ openTime: candle.openTime, value: level.support });
          }
        }
        addOverlay({
          id: 'sr-resistance',
          label: `Resistance(${leaf.lookback})`,
          tone: 'resistance',
          points: resistance,
        });
        addOverlay({
          id: 'sr-support',
          label: `Support(${leaf.lookback})`,
          tone: 'support',
          points: support,
        });
      }
    }

    return [...byId.values()];
  },

  explainSignals(candles, definition, context) {
    const signals = this.generateSignals(candles, definition, context);

    return signals.map((signal): StrategySignalExplanation | null => {
      if (signal === 'HOLD') return null;

      return {
        signal,
        reason: signal === 'BUY' ? 'Rule set entryLong matched' : 'Rule set entryShort matched',
      };
    });
  },
};
