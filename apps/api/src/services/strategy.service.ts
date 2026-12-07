// Domain service for the Strategy Library and Composite Builder (ADR-016, ADR-021). It applies the
// preview and backtest rate limits, delegates strategy preview extraction to `StrategyAiExtractor`
// within a shared 60-second deadline, normalizes composite weights and names, and maps repository,
// fetch, and extractor errors to the HTTP contract in `docs/architecture/22-api-endpoints.md`. Data
// access stays in the repositories; this module returns plain shared-contract objects.
import {
  backtestRunSchema,
  executableStrategyDefinitionSchema,
  strategyLibraryItemSchema,
  strategyPreviewResponseSchema,
  toCompositeStrategyDefinition,
  type BacktestRun,
  type CompositeInput,
  type CreateStrategyInput,
  type DeleteStrategyResponse,
  type ExecutableStrategyDefinition,
  type RenameStrategyInput,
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
  'The input has no supported trading strategy. Check the link or revise the description.';
const PREVIEW_TIMEOUT_MESSAGE = 'The strategy preview timed out. Try again.';
const PREVIEW_INVALID_RESPONSE_MESSAGE = 'The analysis service returned invalid rules. Try again.';
const PREVIEW_PROVIDER_UNAVAILABLE_MESSAGE =
  'The strategy analysis service is unavailable. Try again later.';

/** SE-40: the whole preview, including the page read and AI extraction, answers within 60 seconds. */
const DEFAULT_PREVIEW_TIMEOUT_MS = 60_000;
const RECENT_RUN_LIMIT = 5;
// No requirement sets this bound. Three attempts cover concurrent saves that take the generated
// name; each retry adds the failed name to the local set, so the next attempt asks for a new suffix.
const COMPOSITE_NAME_ATTEMPTS = 3;

const COMPOSITE_SHORT_LABELS: Record<CompositeInput['blocks'][number], string> = {
  MA: 'MA',
  RSI: 'RSI',
  'Bollinger Bands': 'Bollinger',
  'Support / Resistance': 'S/R',
  'News Sentiment': 'News',
};

/**
 * The service owns this port instead of importing the provider module, because API services may
 * only import the market data provider. The SSRF adapter in `providers/strategy/` satisfies it.
 */
export interface StrategyPreviewFetcher {
  fetchText(url: string, signal?: AbortSignal): Promise<{ finalUrl: string; text: string }>;
}

interface StrategyAiExtractionResult {
  hasStrategy: true;
  definition: ExecutableStrategyDefinition | null;
  longRules: string[];
  shortRules: string[];
  exitRules: string[];
  riskSummary: string;
  timeframe: string;
  timeframeAssumed: boolean;
  pairs: string;
  pairsAssumed: boolean;
  assumptions: string[];
  notConverted: string[];
  suggestedName: string;
  suggestedTags: string[];
  missingEntry: boolean;
  missingExit: boolean;
}

interface StrategyAiExtractionOutput {
  result: StrategyAiExtractionResult;
  model: string;
  promptVersion: string;
  durationMs: number;
  tokenUsage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  };
  retried: boolean;
}

/**
 * The service owns this port instead of importing the provider module, because API services may
 * only import the market data provider. The River AI adapter in `providers/strategy/` satisfies it.
 */
export interface StrategyAiExtractor {
  extract(
    input: { inputMode: 'prompt' | 'url'; text: string },
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<StrategyAiExtractionOutput>;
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
  clearSignalSource(userId: string): Promise<void>;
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

function errorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const { code } = error as { code?: unknown };

  return typeof code === 'string' ? code : null;
}

function upstreamStatusOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('upstreamStatus' in error)) return null;
  const { upstreamStatus } = error as { upstreamStatus?: unknown };

  return typeof upstreamStatus === 'number' && Number.isInteger(upstreamStatus)
    ? upstreamStatus
    : null;
}

function providerReasonOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('providerReason' in error)) return null;
  const { providerReason } = error as { providerReason?: unknown };

  return typeof providerReason === 'string' ? providerReason : null;
}

function mapFetchError(error: unknown): unknown {
  switch (errorCodeOf(error)) {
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

function mapExtractorError(error: unknown): unknown {
  switch (errorCodeOf(error)) {
    case 'PREVIEW_NO_STRATEGY':
      return new AppError(422, 'PREVIEW_NO_STRATEGY', NO_STRATEGY_MESSAGE, { cause: error });
    case 'PREVIEW_INVALID_RESPONSE':
      return new AppError(502, 'PREVIEW_INVALID_RESPONSE', PREVIEW_INVALID_RESPONSE_MESSAGE, {
        cause: error,
      });
    case 'PREVIEW_PROVIDER_UNAVAILABLE':
      return new AppError(
        503,
        'PREVIEW_PROVIDER_UNAVAILABLE',
        PREVIEW_PROVIDER_UNAVAILABLE_MESSAGE,
        { cause: error },
      );
    case 'PREVIEW_TIMEOUT':
      return new AppError(504, 'PREVIEW_TIMEOUT', PREVIEW_TIMEOUT_MESSAGE, { cause: error });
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

function normalizeSuggestedTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of tags) {
    const trimmed = raw.trim().slice(0, 24).trim();

    if (trimmed === '') continue;
    const key = trimmed.toLowerCase();

    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(trimmed);

    if (normalized.length === 5) break;
  }

  return normalized;
}

function buildPreviewResponse(
  inputMode: 'prompt' | 'url',
  result: StrategyAiExtractionResult,
): StrategyPreviewResponse {
  const canSave = !result.missingEntry && !result.missingExit && result.definition !== null;
  const source: StrategySource = inputMode === 'url' ? 'Imported from a link' : 'Written by you';
  const hasShortExample = result.shortRules.length > 0;
  const shortRuleText = result.shortRules.join(' · ');
  const exitSummary = result.exitRules.length > 0 ? result.exitRules.join(' · ') : null;
  const rules = [...result.longRules, ...result.shortRules, ...result.exitRules];
  const definitionJson =
    canSave && result.definition !== null ? JSON.stringify(result.definition, null, 2) : '{}';
  const checks = [
    {
      title: 'Entry rule',
      detail: result.missingEntry ? 'Add an entry rule before saving.' : 'Entry rule found.',
      passed: !result.missingEntry,
    },
    {
      title: 'Exit rule',
      detail: result.missingExit
        ? 'Add an exit rule, stop loss, or take profit before saving.'
        : 'Exit rule, stop loss, or take profit found.',
      passed: !result.missingExit,
    },
    {
      title: 'Indicators',
      detail:
        result.notConverted.length > 0
          ? `Rules use only supported indicators. ${result.notConverted.length} unsupported item(s) moved to Not converted.`
          : 'Rules use only supported indicators.',
      passed: true,
    },
  ];

  return strategyPreviewResponseSchema.parse({
    inputMode,
    source,
    rules,
    longRules: result.longRules,
    hasShortExample,
    shortRuleText,
    exitSummary,
    riskSummary: result.riskSummary,
    assumedTimeframe: result.timeframe,
    timeframeAssumed: result.timeframeAssumed,
    assumedPairs: result.pairs,
    pairsAssumed: result.pairsAssumed,
    assumptions: result.assumptions,
    notConverted: result.notConverted,
    canSave,
    definitionJson,
    checks,
    suggestedName: result.suggestedName.trim().slice(0, 60),
    suggestedTags: normalizeSuggestedTags(result.suggestedTags),
  });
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
  const base = strategyLibraryItemSchema.parse({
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
    executableDefinition: null,
  });

  return {
    ...base,
    executableDefinition: parsedDefinition.success ? parsedDefinition.data : null,
  };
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
  strategyAiExtractor,
  rateLimitService,
  logger,
  previewTimeoutMs = DEFAULT_PREVIEW_TIMEOUT_MS,
  now = Date.now,
}: {
  strategyRepository: StrategyRepository;
  backtestRepository: BacktestRepository;
  safeUrlFetcher: StrategyPreviewFetcher;
  strategyAiExtractor: StrategyAiExtractor;
  rateLimitService: RateLimitService;
  logger: Logger;
  previewTimeoutMs?: number;
  now?: () => number;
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

      const startedAtMs = now();
      const text = await readPreviewText(request, signal);
      const elapsedBeforeExtractMs = Math.max(0, now() - startedAtMs);
      const remainingMs = previewTimeoutMs - elapsedBeforeExtractMs;

      if (remainingMs <= 0) {
        logger.info(
          {
            event: 'strategy.preview_ai',
            userId,
            inputMode: request.inputMode,
            model: null,
            promptVersion: null,
            durationMs: elapsedBeforeExtractMs,
            tokenUsage: null,
            strategyKind: null,
            notConvertedCount: 0,
            outcome: 'PREVIEW_TIMEOUT',
          },
          'The preview budget expired before AI extraction.',
        );
        throw new AppError(504, 'PREVIEW_TIMEOUT', PREVIEW_TIMEOUT_MESSAGE);
      }

      let extraction: StrategyAiExtractionOutput;

      try {
        extraction = await strategyAiExtractor.extract(
          { inputMode: request.inputMode, text },
          {
            ...(signal === undefined ? {} : { signal }),
            timeoutMs: remainingMs,
          },
        );
      } catch (error) {
        const mapped = mapExtractorError(error);
        const outcome = errorCodeOf(mapped) ?? errorCodeOf(error) ?? 'INTERNAL_ERROR';
        const upstreamStatus = upstreamStatusOf(error);
        const providerReason = providerReasonOf(error);

        logger.info(
          {
            event: 'strategy.preview_ai',
            userId,
            inputMode: request.inputMode,
            model: null,
            promptVersion: null,
            durationMs: Math.max(0, now() - startedAtMs),
            tokenUsage: null,
            strategyKind: null,
            notConvertedCount: 0,
            outcome,
            upstreamStatus,
            providerReason,
          },
          'AI strategy preview failed.',
        );
        throw mapped;
      }

      const preview = buildPreviewResponse(request.inputMode, extraction.result);

      logger.info(
        {
          event: 'strategy.preview_ai',
          userId,
          inputMode: request.inputMode,
          model: extraction.model,
          promptVersion: extraction.promptVersion,
          durationMs: extraction.durationMs,
          tokenUsage: extraction.tokenUsage,
          strategyKind: extraction.result.definition?.kind ?? null,
          notConvertedCount: extraction.result.notConverted.length,
          outcome: preview.canSave === true ? 'ok' : 'blocked',
        },
        'AI strategy preview completed.',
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

      return {
        items: result.items.map((record) => {
          const latest = latestByStrategy.get(record.id);

          return toStrategyItem(record, latest === undefined ? null : resultLabelOf(latest));
        }),
        totalCount: result.totalCount,
      };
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

    async clearSignalSource(userId) {
      try {
        await strategyRepository.clearSignalSource(userId);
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
