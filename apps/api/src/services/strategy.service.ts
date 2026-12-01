// Domain service for the Strategy Library and Composite Builder (ADR-016). It applies the preview
// and backtest rate limits, turns free text or a public page into deterministic rules for the four
// supported indicators, normalizes composite weights and names, and maps repository and fetch
// errors to the HTTP contract in `docs/architecture/22-api-endpoints.md`. Data access stays in the
// repositories; this module returns plain shared-contract objects.
import {
  backtestRunSchema,
  executableStrategyDefinitionSchema,
  strategyLibraryItemSchema,
  strategyListResponseSchema,
  toCompositeStrategyDefinition,
  type BacktestRun,
  type CompositeInput,
  type CreateStrategyInput,
  type DeleteStrategyResponse,
  type ExecutableStrategyDefinition,
  type RenameStrategyInput,
  type SingleStrategyDefinition,
  type StrategyDetailResponse,
  type StrategyKind,
  type StrategyLibraryItem,
  type StrategyListResponse,
  type StrategyPreviewRequest,
  type StrategyPreviewResponse,
  type StrategySource,
  type UpdateStrategyInput,
} from '@crypto-force/shared';
import type { Logger } from 'pino';
import { AppError } from '../errors/app-error';
import type { BacktestRepository, BacktestRunRow } from '../repositories/backtest.repository';
import {
  StrategyRepositoryError,
  type StrategyListFilters,
  type StrategyRecord,
  type StrategyRepository,
  type UpdateStrategyRowInput,
} from '../repositories/strategy.repository';
import type { RateLimitService } from './rate-limit.service';

const STRATEGY_NOT_FOUND_MESSAGE = 'That strategy is not in your library.';
const STRATEGY_NAME_TAKEN_MESSAGE = 'That name is already used in your library.';
const STRATEGY_CONFLICT_MESSAGE = 'This strategy changed in another tab. Reload it and try again.';
const LIBRARY_LIMIT_MESSAGE = 'Your library is full (200 items). Delete an item to save a new one.';
const RESTORE_EXPIRED_MESSAGE = 'The undo window for this strategy has passed.';
const UNREADABLE_PAGE_MESSAGE = 'The page cannot be read.';
const NO_STRATEGY_MESSAGE =
  'We could not find a supported strategy on that page. Check the link points to the write-up itself, or paste the text into Describe it.';

const RECENT_RUN_LIMIT = 5;
// No requirement sets this bound. Three attempts cover concurrent saves that take the generated
// name; each retry adds the failed name to the local set, so the next attempt asks for a new suffix.
const COMPOSITE_NAME_ATTEMPTS = 3;

const COMPOSITE_SHORT_LABELS: Record<CompositeInput['blocks'][number], string> = {
  MA: 'MA',
  RSI: 'RSI',
  'Bollinger Bands': 'Bollinger',
  'Support / Resistance': 'S/R',
};

const COMPOSITE_TAGS: Record<CompositeInput['blocks'][number], string> = {
  MA: 'MA',
  RSI: 'RSI',
  'Bollinger Bands': 'Bollinger',
  'Support / Resistance': 'Support / Resistance',
};

interface RiskSettings {
  stopLossPercent: number | null;
  takeProfitPercent: number | null;
}

/**
 * The service owns this port instead of importing the provider module, because API services may
 * only import the market data provider. The SSRF adapter in `providers/strategy/` satisfies it.
 */
export interface StrategyPreviewFetcher {
  fetchText(url: string, signal?: AbortSignal): Promise<{ finalUrl: string; text: string }>;
}

interface ExtractedBlock {
  block: CompositeInput['blocks'][number];
  definition: SingleStrategyDefinition;
  longRule: string;
  shortRule: string;
}

export interface StrategyService {
  preview(
    userId: string,
    request: StrategyPreviewRequest,
    signal?: AbortSignal,
  ): Promise<StrategyPreviewResponse>;
  list(userId: string, filters?: StrategyListFilters): Promise<StrategyListResponse>;
  getDetail(userId: string, id: string): Promise<StrategyDetailResponse>;
  create(
    userId: string,
    input: CreateStrategyInput,
    idempotencyKey?: string,
  ): Promise<StrategyLibraryItem>;
  update(userId: string, id: string, input: UpdateStrategyInput): Promise<StrategyLibraryItem>;
  rename(userId: string, id: string, input: RenameStrategyInput): Promise<StrategyLibraryItem>;
  duplicate(userId: string, id: string): Promise<StrategyLibraryItem>;
  delete(userId: string, id: string): Promise<DeleteStrategyResponse>;
  restore(userId: string, id: string): Promise<StrategyLibraryItem>;
  setSignalSource(userId: string, id: string): Promise<StrategyLibraryItem>;
  createComposite(userId: string, input: CompositeInput): Promise<StrategyLibraryItem>;
  updateComposite(userId: string, id: string, input: CompositeInput): Promise<StrategyLibraryItem>;
}

function mapRepositoryError(error: unknown): unknown {
  if (!(error instanceof StrategyRepositoryError)) return error;
  switch (error.code) {
    case 'STRATEGY_NOT_FOUND':
      return new AppError(404, 'STRATEGY_NOT_FOUND', STRATEGY_NOT_FOUND_MESSAGE, { cause: error });
    case 'STRATEGY_NAME_TAKEN':
      return new AppError(409, 'STRATEGY_NAME_TAKEN', STRATEGY_NAME_TAKEN_MESSAGE, {
        cause: error,
      });
    case 'STRATEGY_CONFLICT':
      return new AppError(409, 'STRATEGY_CONFLICT', STRATEGY_CONFLICT_MESSAGE, { cause: error });
    case 'LIBRARY_LIMIT_REACHED':
      return new AppError(409, 'LIBRARY_LIMIT_REACHED', LIBRARY_LIMIT_MESSAGE, { cause: error });
    case 'RESTORE_WINDOW_EXPIRED':
      return new AppError(410, 'RESTORE_WINDOW_EXPIRED', RESTORE_EXPIRED_MESSAGE, {
        cause: error,
      });
    default:
      return error;
  }
}

function fetchErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : null;
}

function mapFetchError(error: unknown): unknown {
  switch (fetchErrorCode(error)) {
    case 'URL_NOT_PUBLIC':
      return new AppError(400, 'URL_NOT_PUBLIC', 'Enter a public link.', { cause: error });
    case 'PREVIEW_UNREADABLE_PAGE':
      return new AppError(422, 'PREVIEW_UNREADABLE_PAGE', UNREADABLE_PAGE_MESSAGE, {
        cause: error,
      });
    case 'PREVIEW_TIMEOUT':
      return new AppError(504, 'PREVIEW_TIMEOUT', 'The page took too long to answer.', {
        cause: error,
      });
    default:
      return error;
  }
}

function notFound(): AppError {
  return new AppError(404, 'STRATEGY_NOT_FOUND', STRATEGY_NOT_FOUND_MESSAGE);
}

function readableText(value: string): string {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function percentFrom(text: string, pattern: RegExp): number | null {
  const match = pattern.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0 || value >= 100) return null;
  return value;
}

function formatPercent(value: number): string {
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(2)}%`;
}

function extractRisk(text: string): RiskSettings {
  const stopLossPercent = percentFrom(text, /stop[\s-]*loss[^0-9%]{0,16}(\d+(?:\.\d+)?)\s*%/i);
  const takeProfitPercent = percentFrom(
    text,
    /(?:take[\s-]*profit|profit[\s-]*target)[^0-9%]{0,16}(\d+(?:\.\d+)?)\s*%/i,
  );
  return { stopLossPercent, takeProfitPercent };
}

function extractBlocks(text: string, risk: RiskSettings): ExtractedBlock[] {
  const blocks: ExtractedBlock[] = [];
  const lower = text.toLowerCase();

  if (/\b(?:sma|ema|ma|moving average)\b/i.test(lower)) {
    blocks.push({
      block: 'MA',
      definition: {
        kind: 'ma_crossover',
        maType: 'sma',
        fastPeriod: 20,
        slowPeriod: 50,
        signalMode: 'crossover',
        allowShort: true,
        stopLossPercent: risk.stopLossPercent,
        takeProfitPercent: risk.takeProfitPercent,
      },
      longRule: 'LONG when MA(20) crosses above MA(50)',
      shortRule: 'SHORT when MA(20) crosses below MA(50)',
    });
  }

  if (/\brsi\b|relative strength index/i.test(lower)) {
    blocks.push({
      block: 'RSI',
      definition: {
        kind: 'rsi',
        period: 14,
        oversold: 30,
        overbought: 70,
        allowShort: true,
        stopLossPercent: risk.stopLossPercent,
        takeProfitPercent: risk.takeProfitPercent,
      },
      longRule: 'LONG when RSI(14) is below 30',
      shortRule: 'SHORT when RSI(14) is above 70',
    });
  }

  if (/bollinger/i.test(lower)) {
    blocks.push({
      block: 'Bollinger Bands',
      definition: {
        kind: 'bollinger_bands',
        period: 20,
        stdDevMultiplier: 2,
        mode: 'reversion',
        allowShort: true,
        stopLossPercent: risk.stopLossPercent,
        takeProfitPercent: risk.takeProfitPercent,
      },
      longRule: 'LONG when the close is under the lower Bollinger Band (20, 2)',
      shortRule: 'SHORT when the close is over the upper Bollinger Band (20, 2)',
    });
  }

  if (/\bsupport\b|\bresistance\b/i.test(lower)) {
    blocks.push({
      block: 'Support / Resistance',
      definition: {
        kind: 'support_resistance',
        lookback: 20,
        tolerancePercent: 0.5,
        mode: 'reversion',
        allowShort: true,
        stopLossPercent: risk.stopLossPercent,
        takeProfitPercent: risk.takeProfitPercent,
      },
      longRule: 'LONG when the close turns up at support',
      shortRule: 'SHORT when the close turns down at resistance',
    });
  }

  return blocks;
}

function buildDefinition(
  blocks: ExtractedBlock[],
  risk: RiskSettings,
): ExecutableStrategyDefinition {
  const [only] = blocks;
  if (blocks.length === 1 && only !== undefined) return only.definition;

  const weight = 1 / blocks.length;
  return {
    kind: 'composite',
    voteMethod: 'majority',
    blocks: blocks.map((entry) => entry.definition),
    weights: blocks.map(() => weight),
    stopLossPercent: risk.stopLossPercent,
    takeProfitPercent: risk.takeProfitPercent,
  };
}

function buildPreview(inputMode: 'prompt' | 'url', text: string): StrategyPreviewResponse | null {
  const risk = extractRisk(text);
  const blocks = extractBlocks(text, risk);
  if (blocks.length === 0) return null;

  const longRules = blocks.map((entry) => entry.longRule);
  const shortRules = blocks.map((entry) => entry.shortRule);
  const riskRules: string[] = [];
  if (risk.stopLossPercent !== null) {
    riskRules.push(`Stop loss ${formatPercent(risk.stopLossPercent)} below entry`);
  }
  if (risk.takeProfitPercent !== null) {
    riskRules.push(`Take profit ${formatPercent(risk.takeProfitPercent)} above entry`);
  }

  const definition = buildDefinition(blocks, risk);
  const source: StrategySource = inputMode === 'url' ? 'Imported from a link' : 'Written by you';
  const riskSummary =
    risk.stopLossPercent !== null && risk.takeProfitPercent !== null
      ? `Stop loss ${formatPercent(risk.stopLossPercent)} · take profit ${formatPercent(risk.takeProfitPercent)}`
      : risk.stopLossPercent !== null
        ? `Stop loss ${formatPercent(risk.stopLossPercent)}`
        : risk.takeProfitPercent !== null
          ? `Take profit ${formatPercent(risk.takeProfitPercent)}`
          : 'No stop loss or take profit in the text.';

  const assumptions = [
    'No timeframe given, so we used 1h.',
    'No pairs specified. This demo assumes all USDT spot pairs; confirm the intended markets before testing.',
    'Indicator settings not in the text use standard defaults: MA 20/50, RSI 14 with 30/70, Bollinger 20 and 2, Support / Resistance lookback 20.',
  ];
  if (risk.stopLossPercent === null && risk.takeProfitPercent === null) {
    assumptions.push('No stop loss or take profit found; positions exit on the opposite signal.');
  }

  const tags = [
    ...new Set([...blocks.map((entry) => COMPOSITE_TAGS[entry.block]), 'Long', 'Short']),
  ]
    .slice(0, 5)
    .map((tag) => tag.slice(0, 24));

  const checks = [
    {
      title: 'Required fields',
      detail:
        risk.stopLossPercent === null && risk.takeProfitPercent === null
          ? 'Entry and exit rules found. No stop loss or take profit in the text.'
          : 'Entry and exit rules found',
      passed: true,
    },
    { title: 'Logic', detail: 'Rules use only supported indicators', passed: true },
    {
      title: 'Indicators',
      detail: `Supported: ${blocks.map((entry) => entry.block).join(', ')}`,
      passed: true,
    },
  ];

  return {
    inputMode,
    source,
    rules: [...longRules, ...shortRules, ...riskRules],
    hasShortExample: true,
    shortRuleText: shortRules.join(' '),
    riskSummary,
    assumedTimeframe: '1h',
    assumedPairs: 'All USDT spot pairs',
    assumptions,
    definitionJson: JSON.stringify(definition, null, 2),
    checks,
    suggestedName: `${blocks.map((entry) => COMPOSITE_SHORT_LABELS[entry.block]).join('_')}_LONG`,
    suggestedTags: tags,
  };
}

function sourceOf(value: string): StrategySource {
  if (value === 'Imported from a link' || value === 'Built in Discovery') return value;
  return 'Written by you';
}

function kindOf(value: string): StrategyKind {
  return value === 'composite' ? 'composite' : 'strategy';
}

function toStrategyItem(
  record: StrategyRecord,
  lastRunSummary: string | null = null,
): StrategyLibraryItem {
  const parsedDefinition = executableStrategyDefinitionSchema.safeParse(
    record.executableDefinition,
  );
  return strategyLibraryItemSchema.parse({
    id: record.id,
    kind: kindOf(record.kind),
    name: record.name,
    source: sourceOf(record.source),
    inputMode:
      record.inputMode === 'prompt' || record.inputMode === 'url' ? record.inputMode : null,
    prompt: record.prompt,
    url: record.url,
    tags: record.tags,
    version: record.currentVersion,
    revision: record.revision,
    isSignalSource: record.isSignalSource,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    rules: record.rules,
    blocks: record.blocks,
    voteMethod:
      record.voteMethod === 'majority' || record.voteMethod === 'weighted'
        ? record.voteMethod
        : null,
    weights: record.weights,
    lastRunSummary,
    executableDefinition: parsedDefinition.success ? parsedDefinition.data : null,
  });
}

function signedPercent(value: string | null): string | null {
  if (value === null) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const body = `${Math.abs(numeric).toFixed(2)}%`;
  if (numeric > 0) return `+${body}`;
  if (numeric < 0) return `−${body}`;
  return body;
}

function resultLabelOf(row: BacktestRunRow): string {
  if (row.status === 'running') return 'Running';
  if (row.status === 'cancelled') return 'Cancelled';
  if (row.status === 'failed') return 'Failed';
  const net = signedPercent(row.netReturnPercent);
  const drawdown = signedPercent(row.maxDrawdownPercent);
  if (net === null || drawdown === null) return 'Completed';
  return `${net} · max DD ${drawdown}`;
}

function toBacktestRun(row: BacktestRunRow): BacktestRun {
  return backtestRunSchema.parse({
    id: row.id,
    status: row.status,
    progressPercent: row.progressPercent,
    strategyId: row.strategyId,
    strategyName: row.strategyNameSnapshot,
    strategyVersion: row.strategyVersionSnapshot,
    strategyKind:
      row.strategyKindSnapshot === 'strategy' || row.strategyKindSnapshot === 'composite'
        ? row.strategyKindSnapshot
        : 'builtin',
    rules: row.rulesSnapshot,
    pair: row.pair,
    timeframe: row.timeframe,
    from: row.fromDate,
    to: row.toDate,
    capitalUsd: Number(row.capitalUsd),
    feePercent: Number(row.feePercent),
    slippageBps: row.slippageBps,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt === null ? null : row.endedAt.toISOString(),
    resultLabel: resultLabelOf(row),
    failureReason: row.failureReason,
  });
}

function compositeName(blocks: CompositeInput['blocks']): string {
  return blocks.map((block) => COMPOSITE_SHORT_LABELS[block]).join(' + ');
}

function firstFreeName(base: string, taken: Set<string>): string {
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base} ${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function compositeRules(input: CompositeInput, weights: number[]): string[] {
  const names = input.blocks.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const decision =
    input.voteMethod === 'weighted'
      ? `Weighted vote (${weights.map((weight) => weight.toFixed(2)).join(' / ')}) decides the signal`
      : 'Majority vote decides the signal; ties hold';
  return [`${names} each vote BUY, SELL or HOLD on every candle`, decision];
}

function normalizedWeights(input: CompositeInput): number[] {
  if (input.voteMethod !== 'weighted') return [...input.weights];
  const total = input.weights.reduce((sum, weight) => sum + weight, 0);
  return input.weights.map((weight) => weight / total);
}

export function createStrategyService({
  strategyRepository,
  backtestRepository,
  safeUrlFetcher,
  rateLimitService,
  logger,
}: {
  strategyRepository: StrategyRepository;
  backtestRepository: BacktestRepository;
  safeUrlFetcher: StrategyPreviewFetcher;
  rateLimitService: RateLimitService;
  logger: Logger;
}): StrategyService {
  async function readPreviewText(
    request: StrategyPreviewRequest,
    signal?: AbortSignal,
  ): Promise<string> {
    if (request.inputMode === 'prompt') return request.prompt;
    try {
      const page = await safeUrlFetcher.fetchText(request.url, signal);
      return readableText(page.text);
    } catch (error) {
      throw mapFetchError(error);
    }
  }

  return {
    async preview(userId, request, signal) {
      await rateLimitService.assertWithinLimit('preview', userId);

      const text = await readPreviewText(request, signal);
      const preview = buildPreview(request.inputMode, text);
      if (preview === null) {
        logger.info(
          { event: 'strategy.preview_no_strategy', userId, inputMode: request.inputMode },
          'The preview found no supported indicator.',
        );
        throw new AppError(422, 'PREVIEW_NO_STRATEGY', NO_STRATEGY_MESSAGE);
      }

      logger.info(
        {
          event: 'strategy.preview',
          userId,
          inputMode: request.inputMode,
          ruleCount: preview.rules.length,
        },
        'The preview extracted supported indicator rules.',
      );
      return preview;
    },

    async list(userId, filters) {
      const result = await strategyRepository.listByUser(userId, filters);
      const runs = result.items.length === 0 ? [] : await backtestRepository.listByUser(userId);
      const latestByStrategy = new Map<string, BacktestRunRow>();
      for (const run of runs) {
        if (run.strategyId !== null && !latestByStrategy.has(run.strategyId)) {
          latestByStrategy.set(run.strategyId, run);
        }
      }

      return strategyListResponseSchema.parse({
        items: result.items.map((record) => {
          const latest = latestByStrategy.get(record.id);
          return toStrategyItem(record, latest === undefined ? null : resultLabelOf(latest));
        }),
        totalCount: result.totalCount,
      });
    },

    async getDetail(userId, id) {
      const record = await strategyRepository.findByIdForUser(userId, id);
      if (record === null) throw notFound();

      const runs = await backtestRepository.listByUser(userId, {
        strategyId: id,
        limit: RECENT_RUN_LIMIT,
      });
      const recentRuns = runs.map((run) => toBacktestRun(run));
      return {
        ...toStrategyItem(record, recentRuns[0]?.resultLabel ?? null),
        recentRuns,
      };
    },

    async create(userId, input, _idempotencyKey) {
      try {
        const record = await strategyRepository.createWithLimitLock(userId, {
          kind: 'strategy',
          name: input.name,
          source: input.inputMode === 'url' ? 'Imported from a link' : 'Written by you',
          tags: input.tags,
          inputMode: input.inputMode,
          prompt: input.prompt,
          url: input.url,
          rules: input.rules,
          executableDefinition: input.executableDefinition ?? null,
          blocks: null,
          voteMethod: null,
          weights: null,
        });
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async update(userId, id, input) {
      const existing = await strategyRepository.findByIdForUser(userId, id);
      if (existing === null || existing.kind !== 'strategy') throw notFound();

      const update: UpdateStrategyRowInput = {
        name: input.name,
        tags: input.tags,
        inputMode: input.inputMode,
        prompt: input.prompt,
        url: input.url,
        rules: input.rules,
        executableDefinition: input.executableDefinition ?? null,
        blocks: null,
        voteMethod: null,
        weights: null,
        ...(input.expectedRevision === undefined
          ? {}
          : { expectedRevision: input.expectedRevision }),
      };
      try {
        const record = await strategyRepository.updateVersionWithOptimisticLock(userId, id, update);
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async rename(userId, id, input) {
      try {
        const record = await strategyRepository.renameWithOptimisticLock(
          userId,
          id,
          input.name,
          input.expectedRevision,
        );
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async duplicate(userId, id) {
      try {
        const record = await strategyRepository.duplicateWithLimitLock(userId, id);
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async delete(userId, id) {
      try {
        return await strategyRepository.softDelete(userId, id);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async restore(userId, id) {
      try {
        const record = await strategyRepository.restoreWithinWindow(userId, id);
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async setSignalSource(userId, id) {
      try {
        const record = await strategyRepository.setSignalSource(userId, id);
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },

    async createComposite(userId, input) {
      const weights = normalizedWeights(input);
      const existing = await strategyRepository.listByUser(userId);
      const taken = new Set(existing.items.map((item) => item.name.toLowerCase()));
      const baseName = compositeName(input.blocks);
      const definition = toCompositeStrategyDefinition({ ...input, weights });
      let lastError: unknown;

      for (let attempt = 0; attempt < COMPOSITE_NAME_ATTEMPTS; attempt += 1) {
        const name = firstFreeName(baseName, taken);
        try {
          const record = await strategyRepository.createWithLimitLock(userId, {
            kind: 'composite',
            name,
            source: 'Built in Discovery',
            tags: [
              'Composite',
              input.voteMethod === 'weighted' ? 'Weighted vote' : 'Majority vote',
            ],
            inputMode: null,
            prompt: null,
            url: null,
            rules: compositeRules(input, weights),
            executableDefinition: definition,
            blocks: [...input.blocks],
            voteMethod: input.voteMethod,
            weights,
          });
          return toStrategyItem(record);
        } catch (error) {
          if (error instanceof StrategyRepositoryError && error.code === 'STRATEGY_NAME_TAKEN') {
            // Another tab took the generated name. Add it to the local set and try the next suffix.
            taken.add(name.toLowerCase());
            lastError = error;
            continue;
          }
          throw mapRepositoryError(error);
        }
      }

      throw new AppError(409, 'STRATEGY_NAME_TAKEN', STRATEGY_NAME_TAKEN_MESSAGE, {
        cause: lastError,
      });
    },

    async updateComposite(userId, id, input) {
      const existing = await strategyRepository.findByIdForUser(userId, id);
      if (existing === null || existing.kind !== 'composite') throw notFound();

      const weights = normalizedWeights(input);
      const definition = toCompositeStrategyDefinition({ ...input, weights });
      const update: UpdateStrategyRowInput = {
        name: existing.name,
        tags: ['Composite', input.voteMethod === 'weighted' ? 'Weighted vote' : 'Majority vote'],
        inputMode: null,
        prompt: null,
        url: null,
        rules: compositeRules(input, weights),
        executableDefinition: definition,
        blocks: [...input.blocks],
        voteMethod: input.voteMethod,
        weights,
        ...(input.expectedRevision === undefined
          ? {}
          : { expectedRevision: input.expectedRevision }),
      };

      try {
        const record = await strategyRepository.updateVersionWithOptimisticLock(userId, id, update);
        return toStrategyItem(record);
      } catch (error) {
        throw mapRepositoryError(error);
      }
    },
  };
}
