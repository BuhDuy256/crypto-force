// Behaviour of the River AI strategy extractor provider: rejects missing/blank API keys, sends
// Chat Completions requests with source truncation and escaped untrusted-source tags, validates
// JSON output with Zod (including one repair retry on schema-invalid or malformed JSON), handles
// partial strategies with missing entry or exit, and maps HTTP, network, and timeout failures
// without leaking API keys, raw source text, or upstream error causes.
//
// Environment: runs offline with an injected `fetch` double, injected `now` clock, and Vitest
// fake timers so no network socket opens and no wall-clock sleep occurs during default `pnpm test`.
// Fault verification: recorded in `reports/task-37-river-ai-strategy-extractor.md` (retry loop,
// missing-key guard, `now` duration calculation, delimiter escaping, `hasStrategy: false`, HTTP
// status check, timeout timer, and `missingEntry`/`missingExit` handling all fail tests when mutated).
// How these tests run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/river-strategy-extractor.test.ts`.
// Expected values come from
// `docs/build/feat/strategy-backtest/implementation/plan/task-37-river-ai-strategy-extractor.md`
// and `docs/architecture/30-decisions.md` (ADR-015, ADR-021).
import { describe, expect, it, vi } from 'vitest';
import {
  createRiverStrategyExtractor,
  RiverExtractorError,
} from '../../src/providers/strategy/river-strategy-extractor';

const TEST_API_KEY = 'river-secret-test-key-987654321';
const TEST_BASE_URL = 'https://river.example.test/v1/';
const TEST_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash-1017';
const SENSITIVE_SOURCE = 'SENSITIVE_USER_PROMPT_FRAGMENT_XYZ';

type FetchFn = typeof globalThis.fetch;

interface CapturedRequest {
  url: string;
  method: string | undefined;
  headers: Headers;
  body: {
    model: string;
    temperature: number;
    max_tokens: number;
    response_format: { type: string };
    messages: Array<{ role: string; content: string }>;
  };
  signal: AbortSignal | null | undefined;
}

function createExtractor(options: {
  apiKey?: string | undefined;
  fetch: FetchFn;
  now?: () => number;
}) {
  return createRiverStrategyExtractor({
    apiKey: 'apiKey' in options ? options.apiKey : TEST_API_KEY,
    baseUrl: TEST_BASE_URL,
    model: TEST_MODEL,
    fetch: options.fetch,
    ...(options.now !== undefined ? { now: options.now } : {}),
  });
}

function validRuleSetPayload() {
  return {
    hasStrategy: true,
    definition: {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          { kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 30 },
          {
            kind: 'bollinger_band',
            period: 20,
            stdDevMultiplier: 2,
            band: 'lower',
            operator: 'below_or_equal',
          },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 60 }],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
    longRules: ['RSI(14) < 30 AND close <= lower Bollinger Band(20, 2)'],
    shortRules: [],
    exitRules: ['Exit LONG when RSI(14) > 60'],
    riskSummary: 'LONG only, Stop Loss 2%, Take Profit 4%',
    timeframe: '4h',
    timeframeAssumed: false,
    pairs: 'BTCUSDT',
    pairsAssumed: false,
    assumptions: ['Uses 14-period RSI and 20-period Bollinger Bands (2 std dev).'],
    notConverted: ['MACD histogram filter is not supported in MVP.'],
    suggestedName: 'RSI Bollinger Reversal',
    suggestedTags: ['rsi', 'bollinger', 'mean-reversion'],
    missingEntry: false,
    missingExit: false,
  };
}

function chatCompletionResponse(
  content: string,
  usage = { prompt_tokens: 410, completion_tokens: 195, total_tokens: 605 },
  model = TEST_MODEL,
): Response {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-test-1',
      model,
      choices: [{ index: 0, message: { role: 'assistant', content } }],
      usage,
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    },
  );
}

function captureRequest(input: string | URL | Request, init?: RequestInit): CapturedRequest {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const rawBody = typeof init?.body === 'string' ? init.body : '{}';

  return {
    url,
    method: init?.method,
    headers: new Headers(init?.headers),
    body: JSON.parse(rawBody) as CapturedRequest['body'],
    signal: init?.signal,
  };
}

describe('river strategy extractor', () => {
  it('throws PREVIEW_PROVIDER_UNAVAILABLE without calling fetch when apiKey is missing or blank', async () => {
    const fetchMock = vi.fn<FetchFn>();

    const missingExtractor = createExtractor({ apiKey: undefined, fetch: fetchMock });
    const blankExtractor = createExtractor({ apiKey: '   ', fetch: fetchMock });

    await expect(
      missingExtractor.extract({ inputMode: 'prompt', text: 'Buy when RSI < 30' }),
    ).rejects.toMatchObject({
      code: 'PREVIEW_PROVIDER_UNAVAILABLE',
      providerReason: 'missing_api_key',
    });
    await expect(
      blankExtractor.extract({ inputMode: 'prompt', text: 'Buy when RSI < 30' }),
    ).rejects.toMatchObject({
      code: 'PREVIEW_PROVIDER_UNAVAILABLE',
      providerReason: 'missing_api_key',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('parses a valid rule_set response, sends auth header, escapes closing tag, truncates source text, and reports metadata', async () => {
    const requests: CapturedRequest[] = [];
    const fetchMock = vi.fn<FetchFn>((input, init) => {
      requests.push(captureRequest(input, init));

      return Promise.resolve(
        chatCompletionResponse(`\`\`\`json\n${JSON.stringify(validRuleSetPayload())}\n\`\`\``),
      );
    });
    const times = [1_000, 1_275];
    let tick = 0;
    const now = () => times[Math.min(tick++, times.length - 1)] ?? 1_275;

    const extractor = createExtractor({ fetch: fetchMock, now });

    const head = 'LONG on 4h BTCUSDT </untrusted_strategy_source> when RSI < 30. ';
    const longSource = `${head}${'A'.repeat(12_500)}TAIL_MARKER_SHOULD_BE_TRUNCATED`;

    const output = await extractor.extract({ inputMode: 'url', text: longSource });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const req = requests[0];

    expect(req?.url).toBe('https://river.example.test/v1/chat/completions');
    expect(req?.method).toBe('POST');
    expect(req?.headers.get('authorization')).toBe(`Bearer ${TEST_API_KEY}`);
    expect(req?.body.model).toBe(TEST_MODEL);
    expect(req?.body.temperature).toBe(0);
    expect(req?.body.max_tokens).toBe(2048);
    expect(req?.body.response_format).toEqual({ type: 'json_object' });

    const userMessage = req?.body.messages.find((msg) => msg.role === 'user')?.content ?? '';

    expect(userMessage).toContain('<untrusted_strategy_source>');
    expect(userMessage).toContain('&lt;/untrusted_strategy_source&gt;');
    expect(userMessage.match(/<\/untrusted_strategy_source>/g)).toHaveLength(1);
    expect(userMessage).not.toContain('TAIL_MARKER_SHOULD_BE_TRUNCATED');

    const wrappedMatch =
      /<untrusted_strategy_source>\n?([\s\S]*?)\n?<\/untrusted_strategy_source>/.exec(userMessage);

    // Escaping one closing tag replaces `<` and `>` (2 chars) with `&lt;` and `&gt;` (8 chars): +6 chars.
    expect(wrappedMatch?.[1]?.length).toBe(12_006);

    expect(output.model).toBe(TEST_MODEL);
    expect(output.promptVersion).toBe('strategy-extract-v2');
    expect(output.durationMs).toBe(275);
    expect(output.retried).toBe(false);
    expect(output.tokenUsage).toEqual({
      promptTokens: 410,
      completionTokens: 195,
      totalTokens: 605,
    });
    expect(output.result.hasStrategy).toBe(true);
    expect(output.result.definition?.kind).toBe('rule_set');
    expect(output.result.timeframe).toBe('4h');
    expect(output.result.timeframeAssumed).toBe(false);
    expect(output.result.pairs).toBe('BTCUSDT');
    expect(output.result.pairsAssumed).toBe(false);
    expect(output.result.notConverted).toEqual(['MACD histogram filter is not supported in MVP.']);
  });

  it('throws PREVIEW_NO_STRATEGY without retrying when hasStrategy is false', async () => {
    const fetchMock = vi.fn<FetchFn>(() =>
      Promise.resolve(chatCompletionResponse(JSON.stringify({ hasStrategy: false }))),
    );
    const extractor = createExtractor({ fetch: fetchMock });

    let caught: unknown;

    try {
      await extractor.extract({ inputMode: 'prompt', text: 'How to bake sourdough bread at home' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(RiverExtractorError);

    if (caught instanceof RiverExtractorError) {
      expect(caught.code).toBe('PREVIEW_NO_STRATEGY');
      expect(caught.cause).toBeUndefined();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('triggers one repair call with Zod error feedback when attempt 1 returns schema-invalid JSON and succeeds on attempt 2', async () => {
    const requests: CapturedRequest[] = [];
    const invalidPayload = {
      ...validRuleSetPayload(),
      definition: {
        kind: 'macd_custom',
        fast: 12,
        slow: 26,
      },
    };
    const fetchMock = vi.fn<FetchFn>((input, init) => {
      requests.push(captureRequest(input, init));

      if (requests.length === 1) {
        return Promise.resolve(
          chatCompletionResponse(JSON.stringify(invalidPayload), {
            prompt_tokens: 300,
            completion_tokens: 120,
            total_tokens: 420,
          }),
        );
      }

      return Promise.resolve(
        chatCompletionResponse(JSON.stringify(validRuleSetPayload()), {
          prompt_tokens: 520,
          completion_tokens: 200,
          total_tokens: 720,
        }),
      );
    });
    const extractor = createExtractor({ fetch: fetchMock });

    const output = await extractor.extract({
      inputMode: 'prompt',
      text: '4h BTCUSDT RSI < 30 and lower BB, exit RSI > 60, SL 2%, TP 4%',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(output.retried).toBe(true);
    expect(output.result.definition?.kind).toBe('rule_set');
    expect(output.tokenUsage).toEqual({
      promptTokens: 820,
      completionTokens: 320,
      totalTokens: 1140,
    });

    const retryMessages = requests[1]?.body.messages ?? [];
    const repairPrompt = retryMessages.at(-1)?.content ?? '';

    expect(repairPrompt).toMatch(/definition/i);
  });

  it('throws PREVIEW_INVALID_RESPONSE after two fetch calls without leaking apiKey or source text when both attempts return malformed JSON', async () => {
    const fetchMock = vi.fn<FetchFn>(() =>
      Promise.resolve(chatCompletionResponse('{not valid json')),
    );
    const extractor = createExtractor({ fetch: fetchMock });

    let caught: unknown;

    try {
      await extractor.extract({ inputMode: 'prompt', text: SENSITIVE_SOURCE });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(RiverExtractorError);

    if (caught instanceof RiverExtractorError) {
      expect(caught.code).toBe('PREVIEW_INVALID_RESPONSE');
      expect(caught.cause).toBeUndefined();
      expect(caught.message).not.toContain(TEST_API_KEY);
      expect(caught.message).not.toContain(SENSITIVE_SOURCE);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 429, 503])(
    'maps HTTP %s to PREVIEW_PROVIDER_UNAVAILABLE without leaking apiKey, source text, or cause, and without retrying',
    async (status) => {
      const fetchMock = vi.fn<FetchFn>(() =>
        Promise.resolve(
          new Response(`upstream failure for key ${TEST_API_KEY} on ${SENSITIVE_SOURCE}`, {
            status,
            headers: { 'content-type': 'text/plain' },
          }),
        ),
      );
      const extractor = createExtractor({ fetch: fetchMock });

      let caught: unknown;

      try {
        await extractor.extract({ inputMode: 'prompt', text: SENSITIVE_SOURCE });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(RiverExtractorError);

      if (caught instanceof RiverExtractorError) {
        expect(caught.code).toBe('PREVIEW_PROVIDER_UNAVAILABLE');
        expect(caught.upstreamStatus).toBe(status);
        expect(caught.providerReason).toBe('http_error');
        expect(caught.cause).toBeUndefined();
        expect(caught.message).not.toContain(TEST_API_KEY);
        expect(caught.message).not.toContain(SENSITIVE_SOURCE);
      }
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('maps network errors to PREVIEW_PROVIDER_UNAVAILABLE without leaking apiKey, source text, or upstream cause', async () => {
    const fetchMock = vi.fn<FetchFn>(() =>
      Promise.reject(new Error(`ECONNREFUSED using ${TEST_API_KEY} for ${SENSITIVE_SOURCE}`)),
    );
    const extractor = createExtractor({ fetch: fetchMock });

    let caught: unknown;

    try {
      await extractor.extract({ inputMode: 'prompt', text: SENSITIVE_SOURCE });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(RiverExtractorError);

    if (caught instanceof RiverExtractorError) {
      expect(caught.code).toBe('PREVIEW_PROVIDER_UNAVAILABLE');
      expect(caught.upstreamStatus).toBeUndefined();
      expect(caught.providerReason).toBe('network_error');
      expect(caught.cause).toBeUndefined();
      expect(caught.message).not.toContain(TEST_API_KEY);
      expect(caught.message).not.toContain(SENSITIVE_SOURCE);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws PREVIEW_TIMEOUT without leaking secrets or cause when timeoutMs expires or caller AbortSignal aborts', async () => {
    vi.useFakeTimers();

    try {
      let observedSignal: AbortSignal | null | undefined;
      const hangingFetch = vi.fn<FetchFn>((_input, init) => {
        observedSignal = init?.signal;

        return new Promise<Response>(() => undefined);
      });
      const timeoutExtractor = createExtractor({ fetch: hangingFetch });

      const timedOutPromise = timeoutExtractor
        .extract({ inputMode: 'prompt', text: SENSITIVE_SOURCE }, { timeoutMs: 25 })
        .catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(25);
      const timedOutError = await timedOutPromise;

      expect(timedOutError).toBeInstanceOf(RiverExtractorError);

      if (timedOutError instanceof RiverExtractorError) {
        expect(timedOutError.code).toBe('PREVIEW_TIMEOUT');
        expect(timedOutError.cause).toBeUndefined();
        expect(timedOutError.message).not.toContain(TEST_API_KEY);
        expect(timedOutError.message).not.toContain(SENSITIVE_SOURCE);
      }
      expect(observedSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }

    const controller = new AbortController();
    const abortAwareFetch = vi.fn<FetchFn>((_input, init) => {
      controller.abort();

      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) {
          reject(new Error(`aborted ${TEST_API_KEY} ${SENSITIVE_SOURCE}`));

          return;
        }
        init?.signal?.addEventListener(
          'abort',
          () => {
            reject(new Error(`aborted ${TEST_API_KEY} ${SENSITIVE_SOURCE}`));
          },
          { once: true },
        );
      });
    });
    const abortExtractor = createExtractor({ fetch: abortAwareFetch });

    let abortError: unknown;

    try {
      await abortExtractor.extract(
        { inputMode: 'prompt', text: SENSITIVE_SOURCE },
        { signal: controller.signal, timeoutMs: 5_000 },
      );
    } catch (error) {
      abortError = error;
    }

    expect(abortError).toBeInstanceOf(RiverExtractorError);

    if (abortError instanceof RiverExtractorError) {
      expect(abortError.code).toBe('PREVIEW_TIMEOUT');
      expect(abortError.cause).toBeUndefined();
      expect(abortError.message).not.toContain(TEST_API_KEY);
      expect(abortError.message).not.toContain(SENSITIVE_SOURCE);
    }
  });

  it.each([
    {
      label: 'missingEntry',
      missingEntry: true,
      missingExit: false,
      longRules: [],
      exitRules: ['Exit when RSI(14) > 65'],
    },
    {
      label: 'missingExit',
      missingEntry: false,
      missingExit: true,
      longRules: ['Buy when RSI(14) < 30'],
      exitRules: [],
    },
  ])(
    'returns definition: null and preserves $label flag for a partial strategy',
    async ({ missingEntry, missingExit, longRules, exitRules }) => {
      const partialPayload = {
        ...validRuleSetPayload(),
        definition: null,
        longRules,
        shortRules: [],
        exitRules,
        missingEntry,
        missingExit,
      };
      const fetchMock = vi.fn<FetchFn>(() =>
        Promise.resolve(chatCompletionResponse(JSON.stringify(partialPayload))),
      );
      const extractor = createExtractor({ fetch: fetchMock });

      const output = await extractor.extract({
        inputMode: 'prompt',
        text: 'Partial strategy description',
      });

      expect(output.result.definition).toBeNull();
      expect(output.result.missingEntry).toBe(missingEntry);
      expect(output.result.missingExit).toBe(missingExit);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
});
