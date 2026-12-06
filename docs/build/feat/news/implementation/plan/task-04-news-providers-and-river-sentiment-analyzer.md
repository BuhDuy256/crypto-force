# Task 4: News Providers and River AI Sentiment Analyzer

Read this file to learn the steps of Task 4, which adds default news source metadata, `RssNewsProvider`, `JsonApiNewsProvider`, and `RiverSentimentAnalyzer`.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/architecture/16-news-sentiment.md` (sections `Ba cổng adapter và ranh giới phụ thuộc` and `Phòng thủ prompt injection và kiểm tra đầu ra`)
- `packages/shared/src/schemas/news.schema.ts`
- `packages/shared/src/types/news-ports.ts`
- `apps/api/src/providers/strategy/river-strategy-extractor.ts` (function `createRiverStrategyExtractor`)

**Files:**

- Create: `packages/shared/src/constants/news.ts`
- Change: `packages/shared/src/index.ts` (re-export `DEFAULT_NEWS_SOURCES` and `DefaultNewsSourceSeed`)
- Change: `apps/worker/package.json` (add `fast-xml-parser` dependency)
- Create: `apps/worker/src/news/news-normalizer.ts`
- Create: `apps/worker/src/news/rss-news-provider.ts`
- Create: `apps/worker/src/news/json-api-news-provider.ts`
- Create: `apps/worker/src/news/river-sentiment-analyzer.ts`
- Test: `apps/worker/test/news-providers.test.ts`
- Test: `apps/worker/test/river-sentiment-analyzer.test.ts`

**Interfaces:**

- Uses from `@crypto-force/shared`: `NewsProvider`, `SentimentAnalyzer`, `RawNewsItem`, `NewsSentimentResult`, `NewsAsset`, `NewsSourceType`, `rawNewsItemSchema`, `newsSentimentResultSchema`
- Produces in `@crypto-force/shared`: `DEFAULT_NEWS_SOURCES: readonly DefaultNewsSourceSeed[]`
- Produces in `apps/worker/src/news/news-normalizer.ts`:
  - `canonicalizeNewsUrl(rawUrl: string): string`
  - `computeNewsContentHash(title: string, content: string): string`
  - `detectNewsAsset(title: string, summary: string, content: string): NewsAsset | null`
- Produces in `apps/worker/src/news/rss-news-provider.ts`:
  - `createRssNewsProvider(options: RssNewsProviderOptions): NewsProvider`
- Produces in `apps/worker/src/news/json-api-news-provider.ts`:
  - `createJsonApiNewsProvider(options: JsonApiNewsProviderOptions): NewsProvider`
- Produces in `apps/worker/src/news/river-sentiment-analyzer.ts`:
  - `NewsSentimentErrorCode`: `'SENTIMENT_PROVIDER_UNAVAILABLE' | 'SENTIMENT_TIMEOUT' | 'SENTIMENT_INVALID_RESPONSE'`
  - `NewsSentimentError extends Error` (with `readonly code: NewsSentimentErrorCode`)
  - `createRiverSentimentAnalyzer(options: RiverSentimentAnalyzerOptions): SentimentAnalyzer`

**STOP when:**

- A provider test sends a network request to an external host instead of a local `node:http` stub server.
- An error message from `NewsSentimentError` contains the API key or raw article text.

**Forbidden:**

- Call `SentimentAnalyzer` inside `RssNewsProvider` or `JsonApiNewsProvider`.
- Access PostgreSQL or Redis inside any provider or analyzer file.
- Import from `apps/api/src/**` inside `apps/worker`.

- [ ] **Step 1: Add `fast-xml-parser` to `apps/worker`**

Run: `pnpm --filter @crypto-force/worker add fast-xml-parser`
Expected: PASS. Exit code 0 and `fast-xml-parser` appears in `apps/worker/package.json`.

- [ ] **Step 2: Export `DEFAULT_NEWS_SOURCES` in `packages/shared`**

Create `packages/shared/src/constants/news.ts` with `DefaultNewsSourceSeed` and `DEFAULT_NEWS_SOURCES` containing these four MVP entries:

| `sourceKey` | `name` | `sourceType` | `feedUrl` | `assets` |
| --- | --- | --- | --- | --- |
| `coindesk-rss` | `CoinDesk` | `rss` | `https://www.coindesk.com/arc/outboundfeeds/rss/` | `['BTC', 'ETH', 'SOL']` |
| `cointelegraph-rss` | `Cointelegraph` | `rss` | `https://cointelegraph.com/rss` | `['BTC', 'ETH', 'SOL']` |
| `decrypt-rss` | `Decrypt` | `rss` | `https://decrypt.co/feed` | `['BTC', 'ETH', 'SOL']` |
| `cryptocurrency-cv-api` | `CryptoCurrency.cv` | `json_api` | `https://cryptocurrency.cv/api/news` | `['BTC', 'ETH', 'SOL']` |

Re-export `DEFAULT_NEWS_SOURCES` and `type DefaultNewsSourceSeed` from `packages/shared/src/index.ts`.

- [ ] **Step 3: Write failing tests for providers and normalizer**

Create `apps/worker/test/news-providers.test.ts` using a local `node:http` server. Include these concrete test cases:

- `canonicalizeNewsUrl`: strips `utm_source`, `utm_medium`, `ref`, `fbclid`, `gclid`, hash fragments, and trailing slashes, and lowercases hostname.
- `computeNewsContentHash`: returns identical 64-character lowercase SHA-256 hex for whitespace and case variations of the same title and content.
- `detectNewsAsset`: matches `BTC`/`Bitcoin`, `ETH`/`Ethereum`/`Ether`, and `SOL`/`Solana` with word boundaries. Checks `title` first, then `summary` and `content`. Returns `null` when no supported coin matches.
- `RssNewsProvider` parses valid RSS 2.0 XML: returns `RawNewsItem[]` matching `rawNewsItemSchema`, skips items with no supported asset.
- `RssNewsProvider` parses valid Atom XML (`feed.entry`): maps `link.@_href`, `title`, `summary`, `updated`, and `id`.
- `RssNewsProvider` rejects HTTP 500, malformed XML, and request timeout (`timeoutMs: 50`).
- `JsonApiNewsProvider` parses valid JSON array or `{ articles: [...] }` payload into `RawNewsItem[]` matching `rawNewsItemSchema`.
- `JsonApiNewsProvider` rejects HTTP 500, invalid JSON, and request timeout (`timeoutMs: 50`).

- [ ] **Step 4: Write failing tests for `RiverSentimentAnalyzer`**

Create `apps/worker/test/river-sentiment-analyzer.test.ts` using an injected `fetch` stub. Include these concrete test cases:

- Valid response: sends `POST <baseUrl>/chat/completions` with `temperature: 0`, `response_format: { type: 'json_object' }`, and `Authorization: Bearer <apiKey>`. Returns a valid `NewsSentimentResult` with `model`, `promptVersion`, and `tokenUsage`.
- Prompt injection defense: escapes `</untrusted_news_source>` inside article text to `&lt;/untrusted_news_source&gt;`, wraps article fields inside `<untrusted_news_source>...</untrusted_news_source>`, and truncates text to `maxInputChars` (`4000`).
- Repair retry succeeds: first response returns invalid JSON or out-of-range score (`score: 2`). Adapter sends one repair prompt with Zod error feedback and returns the valid second response.
- Repair retry fails: both responses fail schema validation. Adapter throws `NewsSentimentError` with code `'SENTIMENT_INVALID_RESPONSE'`.
- Provider errors: missing API key or HTTP 429/500 throws `NewsSentimentError` with code `'SENTIMENT_PROVIDER_UNAVAILABLE'`.
- Timeout error: slow `fetch` beyond `timeoutMs` throws `NewsSentimentError` with code `'SENTIMENT_TIMEOUT'`.
- Secret safety: thrown `NewsSentimentError.message` never contains the configured API key or raw article content.

- [ ] **Step 5: Run tests and check that they fail**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-providers.test.ts test/river-sentiment-analyzer.test.ts`
Expected: FAIL. Vitest reports missing modules for the new news files.

- [ ] **Step 6: Implement normalizer, `RssNewsProvider`, `JsonApiNewsProvider`, and `RiverSentimentAnalyzer`**

Implement all four files with these explicit rules:

1. `apps/worker/src/news/news-normalizer.ts`: use `node:crypto` `createHash('sha256')`, strip query keys starting with `utm_` or matching `ref`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, and match assets with `/\b(btc|bitcoin)\b/i`, `/\b(eth|ethereum|ether)\b/i`, `/\b(sol|solana)\b/i`.
2. `apps/worker/src/news/rss-news-provider.ts`: use `XMLParser` from `fast-xml-parser` with `ignoreAttributes: false` and `processEntities: false`. Default `timeoutMs` is `10_000`. Strip HTML tags from descriptions before setting `summary` and `content`.
3. `apps/worker/src/news/json-api-news-provider.ts`: accept either a top-level array or `{ articles | data | news: [...] }` parsed with Zod. Default `timeoutMs` is `10_000`.
4. `apps/worker/src/news/river-sentiment-analyzer.ts`: mirror `createRiverStrategyExtractor` in `apps/api/src/providers/strategy/river-strategy-extractor.ts`. Default `timeoutMs` is `30_000`, `maxInputChars` is `4_000`, and `max_tokens` is `512`. Parse model JSON with `newsSentimentResultSchema` (merging `model`, `promptVersion`, and `tokenUsage`).

- [ ] **Step 7: Run tests, lint, typecheck, and format checks**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-providers.test.ts test/river-sentiment-analyzer.test.ts`
Expected: PASS. All test cases pass with exit code 0.

Run: `pnpm --filter @crypto-force/shared typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/worker typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint packages/shared/src/constants/news.ts packages/shared/src/index.ts apps/worker/src/news/*.ts apps/worker/test/news-providers.test.ts apps/worker/test/river-sentiment-analyzer.test.ts`
Expected: PASS. Exit code 0 with zero warnings or errors.

Run: `pnpm exec prettier --check packages/shared/src/constants/news.ts packages/shared/src/index.ts apps/worker/src/news/*.ts apps/worker/test/news-providers.test.ts apps/worker/test/river-sentiment-analyzer.test.ts`
Expected: PASS. Exit code 0.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [ ] **Step 8: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
