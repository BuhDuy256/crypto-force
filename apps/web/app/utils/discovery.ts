import {
  searchPreflightRequestSchema,
  createDefaultNewsSentimentSearchBlock,
  createDefaultSearchConfiguration,
  type SearchConfiguration,
} from '@crypto-force/shared';
import type { z } from 'zod';

export const searchFormSchema = searchPreflightRequestSchema;
export type SearchFormValues = z.infer<typeof searchFormSchema>;

export const SEARCH_METHOD_META = {
  random: {
    label: 'Random',
    description: 'Samples candidate combinations uniformly across the search space.',
  },
  domain_guided: {
    label: 'Domain-guided',
    description: 'Prioritizes promising regions of the search space using domain heuristics.',
  },
} as const satisfies Record<SearchConfiguration['method'], { label: string; description: string }>;

export const STOP_CONDITION_META = {
  candidates: {
    label: 'Candidates evaluated',
    unit: 'candidates',
    defaultValue: 500,
  },
  timeMinutes: {
    label: 'Search time',
    unit: 'minutes',
    defaultValue: 60,
  },
  stagnantRounds: {
    label: 'Rounds without improvement',
    unit: 'rounds',
    defaultValue: 50,
  },
} as const satisfies Record<
  keyof SearchConfiguration['stopConditions'],
  { label: string; unit: string; defaultValue: number }
>;

export type SearchBlockKind = SearchConfiguration['space']['blocks'][number]['kind'];

export const SEARCH_BLOCK_LABELS: Record<SearchBlockKind, string> = {
  ma_crossover: 'Moving Average (MA)',
  rsi: 'RSI',
  bollinger_bands: 'Bollinger Bands',
  support_resistance: 'Support / Resistance',
  news_sentiment: 'News Sentiment',
};

export type SearchBlockParamMeta =
  | {
      kind: 'number';
      label: string;
      placeholder: string;
    }
  | {
      kind: 'enum';
      label: string;
      options: readonly { value: string; label: string }[];
    };

export const SEARCH_BLOCK_PARAM_META: Record<
  SearchBlockKind,
  Record<string, SearchBlockParamMeta>
> = {
  ma_crossover: {
    fastPeriod: { kind: 'number', label: 'Fast period (bars)', placeholder: 'e.g. 10, 20, 50' },
    slowPeriod: { kind: 'number', label: 'Slow period (bars)', placeholder: 'e.g. 20, 50, 200' },
    maType: {
      kind: 'enum',
      label: 'MA type',
      options: [
        { value: 'sma', label: 'SMA' },
        { value: 'ema', label: 'EMA' },
      ],
    },
    signalMode: {
      kind: 'enum',
      label: 'Signal mode',
      options: [
        { value: 'trend', label: 'Trend' },
        { value: 'crossover', label: 'Crossover' },
      ],
    },
  },
  rsi: {
    period: { kind: 'number', label: 'Period (bars)', placeholder: 'e.g. 14, 21' },
    oversold: { kind: 'number', label: 'Oversold threshold', placeholder: 'e.g. 20, 25, 30' },
    overbought: { kind: 'number', label: 'Overbought threshold', placeholder: 'e.g. 70, 75, 80' },
  },
  bollinger_bands: {
    period: { kind: 'number', label: 'Period (bars)', placeholder: 'e.g. 20, 30' },
    stdDevMultiplier: {
      kind: 'number',
      label: 'Std dev multiplier',
      placeholder: 'e.g. 1.5, 2, 2.5',
    },
    mode: {
      kind: 'enum',
      label: 'Signal mode',
      options: [
        { value: 'reversion', label: 'Mean reversion' },
        { value: 'breakout', label: 'Breakout' },
      ],
    },
  },
  support_resistance: {
    lookback: { kind: 'number', label: 'Lookback (bars)', placeholder: 'e.g. 20, 50, 100' },
    tolerancePercent: { kind: 'number', label: 'Tolerance (%)', placeholder: 'e.g. 0.25, 0.5, 1' },
    mode: {
      kind: 'enum',
      label: 'Signal mode',
      options: [
        { value: 'reversion', label: 'Mean reversion' },
        { value: 'breakout', label: 'Breakout' },
      ],
    },
  },
  news_sentiment: {
    lookbackHours: { kind: 'number', label: 'Lookback (hours)', placeholder: 'e.g. 6, 24' },
    buyThreshold: { kind: 'number', label: 'Buy threshold', placeholder: 'e.g. 0.2, 0.5' },
    sellThreshold: { kind: 'number', label: 'Sell threshold', placeholder: 'e.g. -0.5, -0.2' },
    minConfidence: { kind: 'number', label: 'Min confidence', placeholder: 'e.g. 0.5, 0.7' },
    minArticles: { kind: 'number', label: 'Min articles', placeholder: 'e.g. 1, 2' },
  },
};

export const VOTE_METHOD_LABELS: Record<
  SearchConfiguration['space']['voteMethods'][number],
  string
> = {
  majority: 'Majority vote',
  weighted: 'Weighted vote',
};

export function getSearchBlockParamMeta(kind: SearchBlockKind, key: string): SearchBlockParamMeta {
  return (
    SEARCH_BLOCK_PARAM_META[kind][key] ?? {
      kind: 'number',
      label: key,
      placeholder: '',
    }
  );
}

export function getSearchBlockParamLabel(kind: SearchBlockKind, key: string): string {
  return getSearchBlockParamMeta(kind, key).label;
}

export function formatSearchValidationMessage(
  message: string | undefined,
  kind?: 'number' | 'enum',
): string | undefined {
  if (!message) return undefined;

  if (message.includes('fastPeriod below slowPeriod')) {
    return 'Add at least one fast period shorter than a slow period.';
  }

  if (message.includes('oversold below overbought')) {
    return 'Add at least one oversold threshold lower than an overbought threshold.';
  }

  if (/^Too small: expected array to have >=1 items/i.test(message)) {
    return kind === 'enum' ? 'Select at least one option.' : 'Add at least one value.';
  }

  const maxItemsMatch = /^Too big: expected array to have <=(\d+) items/i.exec(message);

  if (maxItemsMatch) {
    return `Use at most ${maxItemsMatch[1]} values.`;
  }

  if (/^Invalid input: expected number/i.test(message)) {
    return 'Enter a valid number.';
  }

  return message
    .replace(/\bfastPeriod\b/g, 'fast period')
    .replace(/\bslowPeriod\b/g, 'slow period')
    .replace(/\bstdDevMultiplier\b/g, 'std dev multiplier')
    .replace(/\btolerancePercent\b/g, 'tolerance (%)')
    .replace(/\bsignalMode\b/g, 'signal mode')
    .replace(/\bmaType\b/g, 'MA type');
}

export function createSearchFormDefaults() {
  return {
    configuration: createDefaultSearchConfiguration(7),
    evaluation: {
      pair: 'BTCUSDT' as const,
      timeframe: '5m' as const,
      from: '2025-05-01',
      to: '2025-05-15',
      capitalUsd: 100,
      feePercent: 0.08,
      slippageBps: 5,
    },
  };
}

export function replaceSearchBlock(
  configuration: SearchConfiguration,
  kind: SearchBlockKind,
  enabled: boolean,
): SearchConfiguration {
  const blocks = configuration.space.blocks.filter((block) => block.kind !== kind);
  const block =
    kind === 'news_sentiment'
      ? createDefaultNewsSentimentSearchBlock()
      : createDefaultSearchConfiguration(configuration.seed).space.blocks.find(
          (item) => item.kind === kind,
        );

  return {
    ...configuration,
    space: { ...configuration.space, blocks: enabled && block ? [...blocks, block] : blocks },
  };
}

export function formatSearchRatio(value: number | null): string {
  return value === null ? '—' : value.toFixed(2);
}
