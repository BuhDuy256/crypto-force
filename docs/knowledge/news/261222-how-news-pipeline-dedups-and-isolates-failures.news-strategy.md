# Pipeline Collect → Store → Analyze chuẩn hóa/chống trùng tin tức, cô lập lỗi nguồn/Redis và giữ tính nhân quả cho news_sentiment thế nào?

Đọc file này để biết Crypto Force tách pipeline News thành ba giai đoạn Collect → Store → Analyze, chuẩn hóa và chống trùng bài viết, cô lập lỗi nguồn tin và Redis, căn chỉnh `news_sentiment` không nhìn trước dữ liệu tương lai, cùng các gap đã kiểm chứng trong code hiện tại.

## Tóm tắt

- Tin tức đi qua hai hàng đợi BullMQ trên Redis (`news.collect`, `news.analyze`): Collect gọi `NewsProvider`, lưu bài vào `news_articles` trước, rồi mới đẩy job Analyze theo bộ ba `(newsId, model, promptVersion)`. Pipeline chạy sau cổng `NewsQueue` và tách khỏi pg-boss của Backtest/Search [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5).
- Chống trùng dựa trên `canonicalizeNewsUrl` (bỏ hash, tracking query, trailing slash), `computeNewsContentHash` (SHA-256 của title + content đã chuẩn hóa), và hai unique index trên `canonical_url` và `content_hash`. Insert dùng `ON CONFLICT DO NOTHING RETURNING id` để phân biệt bài mới với bài trùng [[6]](#ref-6) [[7]](#ref-7) [[8]](#ref-8).
- Lỗi Redis được API trả `503 NEWS_QUEUE_UNAVAILABLE` nhưng đường đọc PostgreSQL vẫn chạy; lỗi một nguồn tin chỉ ghi health của nguồn đó rồi để job retry theo exponential backoff; bài đã lưu nhưng chưa enqueue phân tích được đánh dấu bằng `analysis_enqueued_at IS NULL` để lượt Collect sau khôi phục tối đa 100 bài [[1]](#ref-1) [[9]](#ref-9) [[7]](#ref-7) [[8]](#ref-8).
- Engine không I/O; Worker tải bài viết kèm sentiment vào `EngineNewsSentimentItem[]`, còn `calculateNewsSentiment` chỉ lấy bài có `publishedAtMs <= candle.openTime` trong cửa sổ lookback theo `openTime`, lọc confidence rồi tính điểm weighted để sinh tín hiệu `news_sentiment`. Cách này tránh look-ahead nhưng phụ thuộc timestamp xuất bản do nguồn cung cấp [[10]](#ref-10) [[11]](#ref-11) [[7]](#ref-7) [[4]](#ref-4).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

**(Ví dụ giả định)** Nếu Collect vừa tải feed vừa gọi LLM phân tích ngay trong cùng handler, một lần Redis nghẽn hoặc River AI timeout sẽ làm job Collect thất bại và mất luôn các bài vừa tải nếu chưa ghi DB. Ngược lại, nếu ghi bài xong mới enqueue thì cần cơ chế nhớ bài nào chưa bàn giao, nếu không bài sẽ nằm mãi chờ phân tích.

**(Ví dụ giả định)** Nếu chống trùng bằng raw URL, cùng một bài từ coinDesk hay từ feed khác với `?utm_source=...`, `#section`, dấu `/` cuối hoặc cùng nội dung đổi tiêu đề nhẹ sẽ thành nhiều dòng, làm phồng feed và nhân chi phí phân tích. Nếu lưu URL có `user:pass@host`, credential trong feed còn bị ghi vào DB.

**(Ví dụ giả định)** Nếu `NewsSentimentStrategy` lấy mọi bài đã có trong DB tại thời điểm chạy backtest thay vì lọc theo thời điểm xuất bản so với từng nến, một bài xuất bản hôm nay có thể làm đổi tín hiệu của nến tuần trước; backtest trở thành nhìn trước tương lai và kết quả đổi mỗi lần cào thêm tin. Tương tự, nếu một nguồn tin lỗi kéo theo exception làm dừng cả lượt crawl, các nguồn còn lại mất cơ hội cập nhật.

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
sequenceDiagram
    participant S as API hoặc Scheduler
    participant R1 as Redis news.collect
    participant C as Collect handler
    participant P as NewsProvider
    participant DB as PostgreSQL
    participant R2 as Redis news.analyze
    participant A as Analyze handler
    participant L as SentimentAnalyzer
    S->>R1: Đẩy job theo sourceKey
    R1->>C: Giao job Collect
    C->>DB: Khôi phục bài có analysis_enqueued_at null
    C->>P: fetchLatest(signal)
    P-->>C: Danh sách RawNewsItem hoặc lỗi nguồn
    C->>DB: Insert bài mới, bỏ qua trùng canonical_url, content_hash
    C->>R2: enqueue analyze theo bài mới
    C->>DB: Đánh dấu analysis_enqueued_at sau khi enqueue thành công
    R2->>A: Giao job Analyze
    A->>DB: Kiểm cache (newsId, model, promptVersion)
    A->>L: analyze(title, summary, content, asset)
    L-->>A: Kết quả đã kiểm Zod
    A->>DB: Lưu news_sentiments và token usage
```

**Ba giai đoạn và hai hàng đợi.** `createNewsCollectHandler` trong [`news-collect.handler.ts`](../../../apps/worker/src/jobs/news-collect.handler.ts) parse payload strict, tìm source theo `sourceKey`, bỏ qua nếu source bị tắt, rồi lấy provider từ registry. Trước khi tải feed, handler duyệt `findPendingAnalysis(source.id)` (tối đa 100 bài theo `created_at, id`) và enqueue phân tích cho các bài có `analysis_enqueued_at IS NULL`, cập nhật `analysis_enqueued_at = now()` sau khi enqueue thành công. Sau đó handler gọi `provider.fetchLatest({ signal })`; nếu provider ném lỗi, handler ghi `recordSourceFailure(sourceKey, 'NEWS_SOURCE_UNAVAILABLE')` rồi ném lại lỗi cho BullMQ retry. Với từng bài trả về, handler kiểm `sourceKey` khớp job, gọi `insertArticleIfNew`, tăng `duplicateCount` nếu không có id mới hoặc tăng `insertedCount` rồi enqueue Analyze; cuối cùng gọi `recordSourceSuccess` để reset `consecutive_failures` và đưa `health_status` về `ok` [[1]](#ref-1) [[7]](#ref-7).

`createNewsAnalyzeHandler` trong [`news-analyze.handler.ts`](../../../apps/worker/src/jobs/news-analyze.handler.ts) parse payload rồi kiểm cache bằng `findCachedSentiment(newsId, model, promptVersion)`. Nếu đã có bản ghi cho đúng bộ ba thì trả `cache_hit` và không gọi LLM. Nếu chưa có, handler đọc bài từ `news_articles`; bài không tồn tại trả `missing_article`. Payload phải khớp `model` và `promptVersion` của analyzer hiện tại; nếu không thì ném lỗi cấu hình. Kết quả analyzer được parse lại bằng `newsSentimentResultSchema`, kiểm tiếp model/promptVersion, rồi lưu bằng `saveSentiment` (`ON CONFLICT (news_id, model, prompt_version) DO NOTHING`). Nếu bất kỳ bước nào lỗi, handler gọi `markAnalysisPending` để đặt `analysis_enqueued_at = NULL` rồi ném lại lỗi cho queue retry, nhờ vậy lượt Collect sau có thể enqueue lại [[2]](#ref-2) [[7]](#ref-7).

**Provider và chuẩn hóa.** [`news-provider-registry.ts`](../../../apps/worker/src/news/news-provider-registry.ts) tạo `Map<sourceKey, NewsProvider>` theo `sourceType` từ factory map, mặc định có `rss` và `json_api`; nguồn không có factory bị bỏ qua. [`rss-news-provider.ts`](../../../apps/worker/src/news/rss-news-provider.ts) đọc RSS/Atom bằng `fast-xml-parser` với `ignoreAttributes: false`, `processEntities: false`, kiểm cú pháp bằng `fast-xml-validator`, tách `title`, `summary`, `content`, phát hiện coin bằng `detectNewsAssets`, rồi tạo `RawNewsItem` qua schema strict [[12]](#ref-12). [`json-api-news-provider.ts`](../../../apps/worker/src/news/json-api-news-provider.ts) nhận các dạng mảng hoặc object `articles`/`data`/`news`. Cả hai dùng `canonicalizeNewsUrl`, `computeNewsContentHash` từ [`news-normalizer.ts`](../../../apps/worker/src/news/news-normalizer.ts) và đặt timeout 10 giây mặc định bằng `AbortController` nối với signal của job [[6]](#ref-6) [[3]](#ref-3) [[13]](#ref-13) [[14]](#ref-14).

Chuẩn hóa URL kiểm scheme `http:`/`https:`, xóa `hash`, xóa các query key `utm_*`, `ref`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, bỏ trailing slash và rút gọn pathname `/` có query về dạng không có slash trước `?`. Content hash là SHA-256 của JSON `[normalize(title), normalize(content)]` với `normalize` trim, lower-case và gộp khoảng trắng; schema phía DB đặt unique index trên `canonical_url` (`uq_news_articles_canonical_url`) và `content_hash` (`uq_news_articles_content_hash`). `insertArticleIfNew` dùng `INSERT ... ON CONFLICT DO NOTHING RETURNING id`, nên cả trùng URL và trùng nội dung đều trả `null` và không tạo dòng mới [[6]](#ref-6) [[7]](#ref-7) [[8]](#ref-8).

**Cô lập lỗi Redis, nguồn và tiến trình.** API tạo queue qua `createBullMqNewsQueue` trong [`bullmq-news-queue.ts`](../../../apps/api/src/providers/news/bullmq-news-queue.ts): cấu hình Redis dùng `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, `connectTimeout: 3000`, `retryStrategy` trả `null`; mỗi thao tác tạo queue lazy, `waitUntilReady`, và khi lỗi thì đóng cả hai queue rồi ném lại. `news.service.ts` bắt lỗi enqueue/schedule của `startCrawl` và `stopCrawl` để trả `AppError(503, 'NEWS_QUEUE_UNAVAILABLE')`, còn các hàm đọc feed, chi tiết, tổng hợp, source và crawl config chỉ dùng PostgreSQL nên vẫn phục vụ khi Redis chết. `startCrawl` lọc source đang bật theo `config.assets`, fallback nếu rỗng, rồi lọc theo `config.sourceType` và fallback nếu rỗng; `stopCrawl` gỡ scheduler định kỳ của mọi source [[9]](#ref-9) [[4]](#ref-4) [[5]](#ref-5). Ở Worker, `WORKER_ROLES` cho phép tách `news-collect` và `news-analyze` khỏi `backtest`/`search`; BullMQ đặt `attempts: 3` với backoff exponential (2 giây cho collect, 3 giây cho analyze) và worker log lỗi theo `errorType`, `errorCode`, `httpStatus` thay vì payload thô [[15]](#ref-15) [[4]](#ref-4).

**Tính nhân quả của `news_sentiment`.** Engine trong [`news-sentiment.ts`](../../../packages/engine/src/indicators/news-sentiment.ts) lọc các item có `confidence >= minConfidence`, sắp theo `publishedAtMs`, `score`, `confidence`, rồi dùng hai con trỏ `windowStart`/`windowEnd` tăng dần theo từng nến. Với nến ở `candle.openTime`, `windowEnd` chỉ nhận item có `publishedAtMs <= candle.openTime`; `windowStart` loại item cũ hơn `candle.openTime - lookbackHours * 3_600_000`. Nếu số bài trong cửa sổ nhỏ hơn `minArticles`, điểm là `null` và strategy trả `HOLD`; ngược lại điểm là trung bình có trọng số `score * confidence / tổng confidence` (fallback trung bình cộng nếu tổng confidence bằng 0). [`news-sentiment.strategy.ts`](../../../packages/engine/src/strategies/news-sentiment.strategy.ts) đổi điểm thành `BUY` nếu `score >= buyThreshold`, `SELL` nếu `score <= sellThreshold`, còn lại `HOLD`, và khai báo `getRequiredNewsLookbackHours` để Worker biết cửa sổ cần tải [[10]](#ref-10) [[11]](#ref-11).

```mermaid
flowchart LR
    DB[("news_articles và news_sentiments")] --> Query["listSentimentForBacktest theo published_at"]
    Query --> Items["EngineNewsSentimentItem[]"]
    Items --> Filter["Lọc confidence và sắp theo publishedAtMs"]
    Filter --> Window["Cửa sổ openTime trừ lookback tới openTime"]
    Window --> Score["Điểm weighted theo confidence"]
    Score --> Signal["Ngưỡng buy hoặc sell ra tín hiệu"]
```

Worker lấy dữ liệu qua `listSentimentForBacktest` trong [`worker-news.repository.ts`](../../../apps/worker/src/repositories/worker-news.repository.ts): chọn bài trong khoảng `published_at` theo `related_coins` (hoặc fallback `asset` nếu mảng rỗng), join `news_sentiments`, lấy một sentiment mới nhất cho mỗi bài rồi truyền vào `StrategyExecutionContext.newsItems`; engine không đọc DB, không đọc đồng hồ và không gọi mạng. Nhờ vậy cùng tập nến, tham số strategy và danh sách item đầu vào luôn cho cùng chuỗi tín hiệu [[10]](#ref-10) [[11]](#ref-11) [[7]](#ref-7) [[4]](#ref-4).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Đánh đổi cơ bản:

- Chống trùng toàn cục theo `content_hash` nghĩa là hai bài khác nguồn nhưng cùng tiêu đề và nội dung (sau lower-case/gộp whitespace) bị coi là một; bài đầu tiên thắng và mất metadata của nguồn thứ hai. Schema hiện tại chỉ hash title/content, không hash summary, asset hay thời điểm xuất bản [[6]](#ref-6) [[7]](#ref-7) [[8]](#ref-8).
- Dùng BullMQ + Redis cho News tách tải crawl/LLM khỏi PostgreSQL của Search/Backtest nhưng thêm container Redis, thêm trạng thái scheduler ngoài transaction PostgreSQL và phải xử lý mất kết nối Redis ở cả API lẫn Worker [[5]](#ref-5) [[4]](#ref-4).
- Engine căn chỉnh theo `candle.openTime` nên tin xuất bản trong khoảng giữa `openTime` và `closeTime` của một nến không tác động nến đó mà chỉ tác động nến kế tiếp; đây là bất đối xứng thận trọng chống look-ahead, đổi lại tín hiệu chậm tối đa một nến [[10]](#ref-10) [[11]](#ref-11).
- Pipeline ba giai đoạn không bảo đảm LLM đúng một lần khi nhiều job chạy đồng thời; cơ chế khôi phục pending phụ thuộc lượt Collect sau và trạng thái `analysis_enqueued_at` [[1]](#ref-1) [[2]](#ref-2) [[4]](#ref-4).

Các vấn đề đã đối chiếu trực tiếp từ code hiện tại:

1. **Route điều khiển News thiếu phân quyền admin và rate limit.** [`news.route.ts`](../../../apps/api/src/api/routes/news.route.ts) chỉ gắn `Cache-Control: no-store`, `requireSession`, `sessionUser` và `express.json()`; không có middleware RBAC hay rate limit cho `PATCH /sources/:id`, `PUT /crawl-config`, `POST /crawl/start`, `POST /crawl/stop`; contract các endpoint này nằm ở API & Realtime Contracts [[16]](#ref-16). Trong [`news.service.ts`](../../../apps/api/src/services/news.service.ts), `toggleSource` không nhận `userId` (nguồn tin là dữ liệu chung), `stopCrawl` gỡ scheduler của toàn bộ source, còn `startCrawl` không kiểm `config.isCrawling` cũng không gắn `jobId` cố định cho `enqueueCollect`, nên một tài khoản đăng nhập bất kỳ có thể tắt nguồn của mọi người hoặc gọi lặp `startCrawl` để nhân job fetch/LLM. `startCrawl` còn là chuỗi enqueue/schedule không nguyên tử: lỗi sau khi đã enqueue một phần vẫn trả `503` nhưng các source trước đã có job/scheduler trong Redis [[17]](#ref-17) [[9]](#ref-9) [[4]](#ref-4).
2. **Cấu hình crawl theo user nhưng lịch chạy và nguồn là toàn cục.** `news_crawl_settings` có unique theo `userId` (`uq_news_crawl_settings_user_id`), trong khi scheduler BullMQ dùng ID `news-collect-${sourceKey}` và `news_sources` là chung. `Inferred` từ code: hai người dùng cấu hình `refreshIntervalMinutes` khác nhau sẽ ghi đè cùng một job scheduler; `startCrawl`/`stopCrawl` của một người ảnh hưởng trực tiếp tới lịch crawl của người khác [[9]](#ref-9) [[18]](#ref-18) [[8]](#ref-8).
3. **Ba provider gọi `fetch()` trực tiếp, không giới hạn byte, không kiểm `Content-Type`, không dùng `safeUrlFetcher`.** `rss-news-provider.ts`, `json-api-news-provider.ts` và `reddit-json-news-provider.ts` đều gọi `fetch(options.feedUrl, { signal: controller.signal })`, sau đó đọc nguyên body bằng `response.text()` hoặc `response.json()`; không có trần `maxBytes`, không kiểm header `Content-Type`, không đi qua fetcher chống SSRF/giới hạn body của API. `DEFAULT_NEWS_SOURCES` hiện cố định nhưng `feed_url` nằm trong bảng `news_sources`, nên nếu nguồn bị chiếm quyền hoặc sau này có đường nhập URL động thì Worker sẽ tải payload không giới hạn hoặc nội bộ mạng; `Inferred` từ code và cấu hình hiện tại [[13]](#ref-13) [[14]](#ref-14) [[19]](#ref-19) [[8]](#ref-8) [[4]](#ref-4).
4. **`reddit-json-news-provider.ts` chưa được đăng ký.** Registry chỉ import và đưa `rss` và `json_api` vào `DEFAULT_FACTORIES`; file Reddit có mặt trên đĩa với `sourceType: 'json_api'` nhưng không được nối vào `createNewsProviderRegistry`. Nếu tạo source Reddit với `sourceKey` không nằm trong danh sách default, provider map không có entry và Collect ném lỗi "provider is not registered" [[3]](#ref-3) [[19]](#ref-19) [[1]](#ref-1).
5. **`canonicalizeNewsUrl` chưa bỏ credential và chưa giới hạn độ dài; query không được chuẩn hóa thứ tự.** Hàm chỉ xóa hash, một số key tracking, trailing slash và giữ nguyên `url.toString()`; `https://user:pass@example.com/a` vẫn giữ `user:pass`, và URL rất dài vẫn được nhận vào cột `text`. Các query không phải tracking giữ nguyên thứ tự, nên `?a=1&b=2` và `?b=2&a=1` vẫn thành hai `canonical_url` khác nhau. `Inferred`: có thể lách dedupe bằng cách đổi thứ tự query hoặc biến thể URL, và credential trong feed bị lưu vào DB [[6]](#ref-6) [[8]](#ref-8).
6. **Một item lỗi trong feed làm mất cả lượt fetch của nguồn đó.** Cả ba provider parse từng item trong vòng lặp không có `try/catch` riêng: `canonicalizeNewsUrl` ném lỗi nếu link thiếu/sai, `new Date(...).toISOString()` ném `RangeError` nếu ngày thiếu hoặc không hợp lệ, `rawNewsItemSchema.parse` ném nếu title/summary/content rỗng. Chỉ cần một item hỏng, toàn bộ hàm `fetchLatest` reject và mọi item hợp lệ khác trong cùng response bị bỏ; BullMQ retry lại từ đầu vẫn gặp cùng item hỏng cho tới khi nguồn sửa feed [[13]](#ref-13) [[14]](#ref-14) [[19]](#ref-19).
7. **Strip HTML bằng regex đơn giản và không đồng nhất.** Cả ba provider dùng `.replace(/<[^>]*>/g, '')` để làm sạch summary/content. Cách này để lại nội dung inside `<script>`, `<style>`, comment hoặc entity mã hóa, cắt sai text có dấu `<`/`>` và không loại bỏ text ẩn; `Inferred` là làm giảm chất lượng dữ liệu và mở thêm bề mặt indirect prompt injection khi nội dung đi vào LLM [[13]](#ref-13) [[14]](#ref-14) [[19]](#ref-19).
8. **Vòng khôi phục pending nằm ngoài `try/catch` của lỗi nguồn.** Trong `news-collect.handler.ts`, vòng `for (const newsId of await findPendingAnalysis(source.id)) await enqueue(newsId)` chạy trước `provider.fetchLatest` và không được bọc như lỗi nguồn; nếu Redis lỗi tại đây, job Collect fail ngay, `recordSourceFailure` không được gọi nên health của source không phản ánh sự cố queue, và lượt fetch feed mới không chạy. `Inferred`: lỗi Redis tạm thời làm cả việc thu thập mới bị hoãn dù nguồn vẫn bình thường [[1]](#ref-1).
9. **API producer không hồi sinh job Analyze đã failed như Worker producer.** `enqueueAnalyze` ở cả hai phía dùng `jobId` hash của `(newsId, model, promptVersion)`, nhưng bản trong [`apps/worker/src/news/bullmq-news-queue.ts`](../../../apps/worker/src/news/bullmq-news-queue.ts) có nhánh kiểm `job.getState() === 'failed'` rồi gọi `job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true })`, còn bản trong [`apps/api/src/providers/news/bullmq-news-queue.ts`](../../../apps/api/src/providers/news/bullmq-news-queue.ts) không có nhánh đó. Do hai bản cài đặt `NewsQueue` bị phân nhánh, bất kỳ luồng nào gọi `enqueueAnalyze` từ phía API khi job cũ vẫn nằm trong tập `removeOnFail: 1000` sẽ nhận lại job `failed` thay vì kích hoạt chạy lại (`Inferred` từ sự khác biệt giữa hai implementation và ngữ nghĩa trùng `jobId` của BullMQ) [[18]](#ref-18) [[20]](#ref-20).
10. **Timestamp nhân quả vẫn phụ thuộc `published_at` của nguồn.** `calculateNewsSentiment` lọc đúng theo `publishedAtMs <= candle.openTime` và không dùng `fetched_at`, nên tất định với cùng input; nhưng repository lấy `published_at` do feed công bố. Một bài được thu thập muộn nhưng mang `published_at` trong quá khứ sẽ xuất hiện trong cửa sổ của nến lịch sử ở lần backtest sau, làm đổi tín hiệu lịch sử dù engine không đổi và không có look-ahead tại thời điểm đánh giá. `Inferred` từ query `listSentimentForBacktest` và trường `published_at` [[7]](#ref-7) [[10]](#ref-10) [[8]](#ref-8).
11. **Sentiment pin theo model/promptVersion có fallback sang bản ghi khác.** Với nhánh có `model` và `promptVersion`, SQL sắp `CASE WHEN s.model = $4 AND s.prompt_version = $5 THEN 0 ELSE 1 END` rồi mới `analyzed_at DESC, id DESC`, nghĩa là nếu bài chưa có sentiment đúng cặp đang cấu hình thì câu query vẫn trả sentiment của model/prompt khác. Backtest được cấu hình cho một phiên bản prompt vẫn có thể trộn kết quả phiên bản cũ; đây cũng là gap truy vết/replay đã xác minh trong SQL hiện tại [[7]](#ref-7) [[4]](#ref-4).

## 4. Câu hỏi follow-up thường gặp

**Redis chết thì News còn dùng được không?**
API trả `503 NEWS_QUEUE_UNAVAILABLE` khi bấm start/stop crawl vì không enqueue/schedule được, nhưng feed, chi tiết bài, sentiment summary, sources và crawl config chỉ đọc PostgreSQL nên vẫn phục vụ; các tính năng Chart, Market Data và Backtest dùng pg-boss/PostgreSQL riêng nên không bị kéo theo [[9]](#ref-9) [[4]](#ref-4) [[5]](#ref-5).

**Bài đã lưu nhưng chưa kịp đẩy sang Analyze thì sao?**
`analysis_enqueued_at` chỉ được đặt sau khi `enqueueAnalyze` thành công; nếu Redis lỗi hoặc job Analyze lỗi, handler đặt lại `NULL`. Lượt Collect sau gọi `findPendingAnalysis` (giới hạn 100 bài mỗi lượt) để đẩy lại; các bài còn lại chờ lượt kế tiếp [[1]](#ref-1) [[2]](#ref-2) [[7]](#ref-7) [[4]](#ref-4).

**Vì sao `news_sentiment` không bị look-ahead bias dù backtest đọc DB hiện tại?**
Engine chỉ nhận `EngineNewsSentimentItem[]` do Worker tải sẵn và tự lọc `publishedAtMs <= candle.openTime` cùng cửa sổ `[openTime - lookbackHours, openTime]`; bài xuất bản sau `openTime` không vào điểm của nến đó. Cùng tập nến, tham số và danh sách item cho cùng tín hiệu; giới hạn còn lại là `published_at` do nguồn cung cấp và các bài thu thập muộn có timestamp quá khứ [[10]](#ref-10) [[11]](#ref-11) [[7]](#ref-7) [[4]](#ref-4).

## References

1. <a id="ref-1"></a>[news-collect.handler.ts](../../../apps/worker/src/jobs/news-collect.handler.ts)
2. <a id="ref-2"></a>[news-analyze.handler.ts](../../../apps/worker/src/jobs/news-analyze.handler.ts)
3. <a id="ref-3"></a>[news-provider-registry.ts](../../../apps/worker/src/news/news-provider-registry.ts)
4. <a id="ref-4"></a>[News Collection & Sentiment Analysis](../../architecture/16-news-sentiment.md)
5. <a id="ref-5"></a>[Architectural Decisions](../../architecture/30-decisions.md)
6. <a id="ref-6"></a>[news-normalizer.ts](../../../apps/worker/src/news/news-normalizer.ts)
7. <a id="ref-7"></a>[worker-news.repository.ts](../../../apps/worker/src/repositories/worker-news.repository.ts)
8. <a id="ref-8"></a>[News database schema](../../../apps/api/src/database/schema/news.ts)
9. <a id="ref-9"></a>[news.service.ts](../../../apps/api/src/services/news.service.ts)
10. <a id="ref-10"></a>[news-sentiment.ts](../../../packages/engine/src/indicators/news-sentiment.ts)
11. <a id="ref-11"></a>[news-sentiment.strategy.ts](../../../packages/engine/src/strategies/news-sentiment.strategy.ts)
12. <a id="ref-12"></a>[news.schema.ts](../../../packages/shared/src/schemas/news.schema.ts)
13. <a id="ref-13"></a>[rss-news-provider.ts](../../../apps/worker/src/news/rss-news-provider.ts)
14. <a id="ref-14"></a>[json-api-news-provider.ts](../../../apps/worker/src/news/json-api-news-provider.ts)
15. <a id="ref-15"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
16. <a id="ref-16"></a>[API & Realtime Communication Contracts](../../architecture/22-api-endpoints.md)
17. <a id="ref-17"></a>[news.route.ts](../../../apps/api/src/api/routes/news.route.ts)
18. <a id="ref-18"></a>[API BullMQ news queue](../../../apps/api/src/providers/news/bullmq-news-queue.ts)
19. <a id="ref-19"></a>[reddit-json-news-provider.ts](../../../apps/worker/src/news/reddit-json-news-provider.ts)
20. <a id="ref-20"></a>[Worker BullMQ news queue](../../../apps/worker/src/news/bullmq-news-queue.ts)
