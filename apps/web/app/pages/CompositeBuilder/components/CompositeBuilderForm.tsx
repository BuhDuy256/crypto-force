import { useState, type JSX, type ReactNode } from 'react';
import type { CompositeInput } from '@crypto-force/shared';
import { ChevronDown } from 'lucide-react';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { cn } from '~/utils/cn';

type Block = CompositeInput['blocks'][number];

type VoteMethod = CompositeInput['voteMethod'];

interface BlockOption {
  name: string;
  description: string;
  block: Block | null;
}

interface QuickPick {
  label: string;
  blocks: Block[];
}

interface SignalRow {
  indicator: string;
  signal: string;
  tone: 'success' | 'muted';
}

const DEFAULT_WEIGHT = 0.3;

const BLOCK_OPTIONS: readonly BlockOption[] = [
  {
    name: 'MA',
    description: 'Follows the trend with moving averages.',
    block: 'MA',
  },
  {
    name: 'RSI',
    description: 'Measures momentum and overbought / oversold zones.',
    block: 'RSI',
  },
  {
    name: 'Bollinger Bands',
    description: 'Measures volatility and band breakouts.',
    block: 'Bollinger Bands',
  },
  {
    name: 'Support / Resistance',
    description: 'Finds key support and resistance zones.',
    block: 'Support / Resistance',
  },
  {
    name: 'News Sentiment',
    description: 'Scores recent coin news sentiment without look-ahead bias.',
    block: 'News Sentiment',
  },
  {
    name: 'SMC',
    description: 'Reads market structure with Smart Money Concepts.',
    block: null,
  },
  {
    name: 'Wyckoff',
    description: 'Spots accumulation and distribution phases.',
    block: null,
  },
];

const QUICK_PICKS: readonly QuickPick[] = [
  { label: 'MA + RSI', blocks: ['MA', 'RSI'] },
  { label: 'RSI + Bollinger', blocks: ['RSI', 'Bollinger Bands'] },
  { label: 'MA + RSI + S/R', blocks: ['MA', 'RSI', 'Support / Resistance'] },
  { label: 'MA + RSI + News', blocks: ['MA', 'RSI', 'News Sentiment'] },
];

const VOTE_METHODS: ReadonlyArray<{ value: VoteMethod; label: string }> = [
  { value: 'majority', label: 'Majority vote' },
  { value: 'weighted', label: 'Weighted' },
];

const SIGNAL_ROWS: Record<Block, SignalRow> = {
  MA: { indicator: 'MA (20, 50)', signal: 'Up', tone: 'success' },
  RSI: { indicator: 'RSI (14)', signal: 'Up', tone: 'success' },
  'Bollinger Bands': {
    indicator: 'Bollinger Bands (20, 2)',
    signal: 'Neutral',
    tone: 'muted',
  },
  'Support / Resistance': {
    indicator: 'Support / Resistance',
    signal: 'Neutral',
    tone: 'muted',
  },
  'News Sentiment': {
    indicator: 'News Sentiment (24h)',
    signal: 'Up',
    tone: 'success',
  },
};

interface CompositeBuilderFormProps {
  value: CompositeInput;
  onChange: (value: CompositeInput) => void;
  actions?: ReactNode;
}

export function CompositeBuilderForm({
  value,
  onChange,
  actions,
}: CompositeBuilderFormProps): JSX.Element {
  const [weightsOpen, setWeightsOpen] = useState(false);

  function weightFor(block: Block): number {
    const index = value.blocks.indexOf(block);

    return index === -1 ? DEFAULT_WEIGHT : (value.weights[index] ?? DEFAULT_WEIGHT);
  }

  function toggleBlock(block: Block, checked: boolean): void {
    if (checked === value.blocks.includes(block)) return;
    const blocks = checked
      ? [...value.blocks, block]
      : value.blocks.filter((current) => current !== block);
    const weights = blocks.map((current) =>
      current === block ? DEFAULT_WEIGHT : weightFor(current),
    );

    onChange({ blocks, voteMethod: value.voteMethod, weights });
  }

  function applyQuickPick(pick: QuickPick): void {
    onChange({
      blocks: [...pick.blocks],
      voteMethod: value.voteMethod,
      weights: pick.blocks.map((block) => weightFor(block)),
    });
  }

  function changeVoteMethod(voteMethod: VoteMethod): void {
    if (voteMethod === value.voteMethod) return;
    onChange({
      blocks: [...value.blocks],
      voteMethod,
      weights: [...value.weights],
    });
  }

  function changeWeight(block: Block, weight: number): void {
    const index = value.blocks.indexOf(block);

    if (index === -1) return;
    onChange({
      blocks: [...value.blocks],
      voteMethod: value.voteMethod,
      weights: value.weights.map((current, currentIndex) =>
        currentIndex === index ? weight : current,
      ),
    });
  }

  return (
    <div className="flex flex-col gap-6 @4xl:grid @4xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)] @4xl:items-start @4xl:gap-8">
      <fieldset className="m-0 flex flex-col border-0 p-0">
        <legend className="mb-2 p-0 text-sm font-bold">Building blocks</legend>
        <div className="flex flex-col border-t">
          {BLOCK_OPTIONS.map((option) => {
            const block = option.block;

            if (block === null) {
              return (
                <label
                  key={option.name}
                  className="flex cursor-not-allowed items-start gap-3 border-b py-2"
                >
                  <input type="checkbox" disabled className="mt-0.5 size-5 shrink-0" />
                  <span className="flex flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-bold">{option.name}</strong>
                      <Badge variant="secondary">Unsupported</Badge>
                    </span>
                    <span className="text-sm leading-snug text-muted-foreground">
                      {option.description}
                    </span>
                  </span>
                </label>
              );
            }

            return (
              <label
                key={option.name}
                className="flex cursor-pointer items-start gap-3 border-b py-2"
              >
                <input
                  type="checkbox"
                  checked={value.blocks.includes(block)}
                  onChange={(event) => {
                    toggleBlock(block, event.target.checked);
                  }}
                  className="mt-0.5 size-5 shrink-0"
                />
                <span className="flex flex-col gap-0.5">
                  <strong className="text-sm font-bold">{option.name}</strong>
                  <span className="text-sm leading-snug text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">Quick picks</span>
          {QUICK_PICKS.map((pick) => (
            <Button
              key={pick.label}
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                applyQuickPick(pick);
              }}
            >
              {pick.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <span id="composite-vote-label" className="text-sm font-bold">
            Combine signals by
          </span>
          <div
            role="group"
            aria-labelledby="composite-vote-label"
            className="flex self-start overflow-hidden rounded-md border"
          >
            {VOTE_METHODS.map((method) => {
              const active = value.voteMethod === method.value;

              return (
                <Button
                  key={method.value}
                  type="button"
                  variant={active ? 'default' : 'ghost'}
                  aria-pressed={active}
                  className="rounded-none"
                  onClick={() => {
                    changeVoteMethod(method.value);
                  }}
                >
                  {method.label}
                </Button>
              );
            })}
          </div>
        </div>

        {value.voteMethod === 'weighted' ? (
          <div className="flex flex-col gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              aria-expanded={weightsOpen}
              aria-controls="composite-weights"
              onClick={() => {
                setWeightsOpen((current) => !current);
              }}
            >
              {weightsOpen
                ? 'Hide weights'
                : `Adjust weights (${value.weights.map((weight) => weight.toFixed(2)).join(' / ')})`}
              <ChevronDown
                data-icon="inline-end"
                aria-hidden="true"
                className={cn(weightsOpen && 'rotate-180')}
              />
            </Button>

            {weightsOpen ? (
              <div id="composite-weights" className="flex flex-col border-t text-sm">
                <div
                  aria-hidden="true"
                  className="hidden border-b py-2 text-xs font-semibold text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_4.5rem] sm:items-center sm:gap-3"
                >
                  <span>Indicator</span>
                  <span>Weight</span>
                  <span className="text-right">Signal</span>
                </div>
                <ul className="m-0 flex list-none flex-col p-0">
                  {value.blocks.map((block) => {
                    const signal = SIGNAL_ROWS[block];

                    return (
                      <li
                        key={block}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b py-2.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_4.5rem] sm:gap-y-0 sm:py-2"
                      >
                        <span className="font-semibold">{signal.indicator}</span>
                        <span
                          className={cn(
                            'text-right font-bold sm:order-3',
                            signal.tone === 'success' ? 'text-success' : 'text-muted-foreground',
                          )}
                        >
                          {signal.signal}
                        </span>
                        <span className="col-span-2 flex items-center gap-3 sm:order-2 sm:col-span-1">
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={weightFor(block)}
                            aria-label={`Weight for ${block}`}
                            className="min-w-0 flex-1"
                            onChange={(event) => {
                              changeWeight(block, Number(event.target.value));
                            }}
                          />
                          <output className="w-9 shrink-0 text-right font-bold tabular-nums">
                            {weightFor(block).toFixed(2)}
                          </output>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-2.5 rounded-lg border bg-secondary p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold">Illustrative signal snapshot</h3>
            <Badge variant="outline">Example</Badge>
            <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
              BTCUSDT 15m
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-3xl font-bold">+0.62</span>
            <Badge variant="success">
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <path d="M5 1l4.5 7h-9z" fill="currentColor" />
              </svg>
              LONG
            </Badge>
            <span className="text-sm leading-snug text-muted-foreground">
              In this example, the rule would enter long.
            </span>
          </div>
          <div
            role="img"
            aria-label="Score +0.62 on a scale from −1 to +1. Short below −0.30, hold between −0.30 and +0.30, long above +0.30."
            className="relative h-7"
          >
            <div className="absolute inset-x-0 top-2 flex h-2 overflow-hidden rounded">
              <span className="flex-[35] bg-destructive/20" />
              <span className="flex-[30] bg-muted" />
              <span className="flex-[35] bg-success/20" />
            </div>
            <span className="absolute top-0.5 left-[81%] h-5 border-l-2 border-foreground" />
            <div className="absolute inset-x-0 top-[18px] flex justify-between text-xs text-muted-foreground">
              <span>−1 Short</span>
              <span className="pl-[4%]">Hold</span>
              <span>Long +1</span>
            </div>
          </div>
          <span className="text-xs text-muted-foreground">
            Illustrative score only. Changing selections in this HTML demo does not recalculate this
            signal.
          </span>
        </div>

        {actions}
      </div>
    </div>
  );
}
