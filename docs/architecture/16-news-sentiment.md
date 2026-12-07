# News Collection & Sentiment Analysis

Đọc file này để biết ranh giới kiến trúc, ba cổng adapter, pipeline tách giai đoạn `Collect -> Store -> Analyze`, cơ chế cache sentiment, phòng thủ prompt injection, cô lập lỗi và biên tính toán của `NewsSentimentStrategy`.

## Drivers

| Driver | Cơ chế đáp ứng |
| --- | --- |
| Thu thập đa nguồn không gắn cứng crawler và cô lập thay đổi khi thêm nguồn mới (NW-01, NW-09, NW-14, NW-34, NW-40) [[1]](#ref-1) | Cổng `NewsProvider` chuẩn hóa đầu ra về `RawNewsItem` chung cho `RssNewsProvider` và `JsonApiNewsProvider`; adapter chỉ đăng ký ở composition root ([Ba cổng adapter và ranh giới phụ thuộc](#ba-cổng-adapter-và-ranh-giới-phụ-thuộc), [ADR-033](30-decisions.md#adr-033-dùng-hai-adapter-newsprovider-không-cần-api-key-cho-mvp-với-pipeline-tách-ba-giai-đoạn)) |
| Điều khiển thu thập, không gửi lặp khi đang khởi tạo và giữ dữ liệu đã lưu khi dừng hoặc lỗi nguồn (NW-10 đến NW-16, NW-59, NW-61) [[1]](#ref-1) | Trạng thái cấu hình theo tài khoản trong PostgreSQL, khóa thao tác trên Web tới khi API xác nhận và hàng đợi `news.collect` xử lý độc lập từng nguồn có retry giới hạn |
| Chống trùng bài viết và không mất tin đã thu thập khi bước phân tích lỗi (NW-22, NW-23, NW-26) [[1]](#ref-1) | Khóa duy nhất theo `canonical_url` và `content_hash` trên `news_articles`, lưu bền ở bước `Store` trước khi đẩy job sang `news.analyze` ([Pipeline tách giai đoạn và hợp đồng lưu trữ](#pipeline-tách-giai-đoạn-và-hợp-đồng-lưu-trữ)) |
| Phân tích sentiment kèm độ tin cậy, loại sự kiện, truy vết model/prompt và tiết kiệm chi phí LLM (NW-02 đến NW-04, NW-47, NW-58) [[1]](#ref-1) | Cổng `SentimentAnalyzer` (`RiverSentimentAnalyzer`), khóa duy nhất `(newsId, model, promptVersion)` trên `news_sentiments`, bọc dữ liệu ngoài bằng thẻ phân tách, kiểm chặt Zod và tối đa một lần thử sửa lỗi ([ADR-032](30-decisions.md#adr-032-dùng-river-ai-sau-cổng-sentimentanalyzer-kèm-cache-postgresql-và-kiểm-chặt-zod)) |
| Cô lập lỗi Redis, nguồn tin và dịch vụ LLM khỏi Chart, Market Data và Backtest (NW-07, NW-08, NW-17, NW-27) [[1]](#ref-1) | Pipeline News dùng `BullMQ` trên Redis sau cổng `NewsQueue`, tách hẳn khỏi `pg-boss` của Backtest và Search; lỗi kết nối hoặc phân tích chỉ trả mã lỗi ứng dụng cho luồng News ([Cô lập lỗi và chính sách retry](#cô-lập-lỗi-và-chính-sách-retry), [ADR-031](30-decisions.md#adr-031-dùng-bullmq-và-redis-sau-cổng-newsqueue-cho-news-tách-biệt-khỏi-pg-boss)) |
| Xem feed 24 giờ, tổng hợp `Sentiment, last 24h`, drawer chi tiết, accessibility và chuyển sang Strategy Engine (NW-18 đến NW-21, NW-28 đến NW-33, NW-39, NW-41 đến NW-43, NW-48, NW-49, NW-60, NW-62) [[1]](#ref-1) | Endpoint đọc feed và tổng hợp trên `apps/api` loại trừ bài chưa phân tích khỏi mẫu số trung bình và giữ nguyên liên kết tới Strategy Engine |
| Tín hiệu `NewsSentimentStrategy` tất định và không có look-ahead bias (NW-05, NW-06, NW-44, NW-45) [[1]](#ref-1) | Thực thi thuần túy không I/O trong `packages/engine` qua `StrategyPlugin`, lọc cứng mốc xuất bản không vượt mốc nến; giữ `Self-healing` ngoài phạm vi ([Biên engine cho NewsSentimentStrategy](#biên-engine-cho-newssentimentstrategy)) |

## Ranh giới hệ thống và C4 Container

Mọi kết nối tới nguồn tin và River AI đều đi qua backend và giữ khóa truy cập trong cấu hình môi trường; `apps/web` chỉ giao tiếp cùng origin với `apps/api` [[2]](#ref-2).

```mermaid
flowchart LR
    Web["Web: News page (apps/web)"] -- "HTTP /api/news/*" --> Api["API Express (apps/api)"]
    Api --> Pg[("PostgreSQL: news_*")]
    Api -- "NewsQueue" --> Redis[("Redis: BullMQ")]
    Worker["News Worker (apps/worker)"] -- "poll & ack" --> Redis
    Worker --> Pg
    Worker -- "NewsProvider" --> Sources["Nguồn tin ngoài (RSS, JSON API)"]
    Worker -- "SentimentAnalyzer" --> River["River AI (/v1/chat/completions)"]
    Api -. "Đọc sentiment cho backtest" .-> Engine["packages/engine (không I/O)"]
```

Hiện trạng đối chiếu trực tiếp tại source:

| Nguồn kiểm chứng | Hiện trạng thực tế |
| --- | --- |
| [`package.json`](../../apps/api/package.json), [`worker/package.json`](../../apps/worker/package.json) | `apps/api` dùng `pg-boss`, `pg` và `bullmq` (producer cho `NewsQueue`). `apps/worker` chạy `bullmq` cho pipeline News và `pg-boss` cho Backtest/Search |
| [`docker-compose.yml`](../../docker-compose.yml) | Local có service `postgres` và `redis` |
| [`env.schema.ts`](../../packages/shared/src/schemas/env.schema.ts) | API và Worker có cấu hình Redis và River AI. Worker có concurrency News, phiên bản prompt và `WORKER_ROLES` (`backtest`, `search`, `news-collect`, `news-analyze`; mặc định bật cả 4) để scale độc lập từng vai trò |
| [`news-provider-registry.ts`](../../apps/worker/src/news/news-provider-registry.ts) | `createNewsProviderRegistry(sources, factories?)` tạo map `NewsProvider` theo `sourceType` (`rss`, `json_api`) và nhận diện đa coin (`BTC`, `ETH`, `SOL`) qua `detectNewsAssets` trong [`news-normalizer.ts`](../../apps/worker/src/news/news-normalizer.ts) |
| [`river-strategy-extractor.ts`](../../apps/api/src/providers/strategy/river-strategy-extractor.ts) | Pattern gọi River AI (`POST /v1/chat/completions`), bọc thẻ phân tách, kiểm Zod và tối đa một lần retry sửa lỗi được dùng chung giữa trích xuất strategy và `RiverSentimentAnalyzer` [[3, ADR-021]](#ref-3) |
| [`types.ts`](../../packages/engine/src/strategies/types.ts) | `StrategyPlugin.generateSignals(candles, definition, context?)` hỗ trợ `StrategyExecutionContext` (`newsItems`, `registry`) và hook `getRequiredNewsLookbackHours` [[6]](#ref-6) |
| [`news.ts`](../../apps/api/src/database/schema/news.ts) | Bốn bảng `news_sources`, `news_articles` (gồm mảng `related_coins` có chỉ mục GIN), `news_sentiments` và `news_crawl_settings` đã có schema Drizzle và migration `0009`–`0011` ([Data Model & Persistence](21-database.md#schema-news-và-sentiment)) |

## Ba cổng adapter và ranh giới phụ thuộc

Kiến trúc tách logic nghiệp vụ khỏi thư viện hàng đợi và nhà cung cấp bên ngoài qua ba interface công bố ở `packages/shared`:

| Cổng interface | Adapter MVP | Trách nhiệm | Ranh giới cấm |
| --- | --- | --- | --- |
| `NewsProvider` | `RssNewsProvider` (CoinDesk, Cointelegraph, Decrypt), `JsonApiNewsProvider` (`cryptocurrency.cv`) | Tải feed thô từ nguồn ngoài, chuẩn hóa về `RawNewsItem` (`sourceKey`, `canonicalUrl`, `rawPayloadHash`, `asset`, `relatedCoins`, `publishedAt`; `rawPayloadHash` được Worker lưu vào cột `content_hash`) | Không gọi `SentimentAnalyzer`, không ghi PostgreSQL trực tiếp, không import Express |
| `SentimentAnalyzer` | `RiverSentimentAnalyzer` | Phân tích tiêu đề, tóm tắt và nội dung thành `NewsSentimentResult` (`sentiment`, `score`, `confidence`, `eventType`, `summary`) | Không lưu DB trực tiếp, không đọc queue, không ghi log khóa API hay nội dung thô |
| `NewsQueue` | `BullMqNewsQueue` | Đóng gói `news.collect`, `news.analyze` và lịch thu thập lặp theo `sourceKey` | Không chứa nghiệp vụ lọc tin hay gọi provider ngoài |

Mọi adapter cụ thể chỉ được khởi tạo và gắn kết tại composition root của `apps/api` và `apps/worker` (`apps/api/src/index.ts`, `apps/worker/src/index.ts`) [[2, API: layer-based]](#ref-2). Trong `apps/worker`, `createNewsProviderRegistry(sources, factories?)` đăng ký factory theo loại nguồn (`rss`, `json_api`) để cắm thêm nguồn mới mà không sửa nhánh điều phối. Service trong `apps/api` và job handler trong `apps/worker` chỉ import các interface cổng từ `@crypto-force/shared`, không phụ thuộc chi tiết của `bullmq`, parser RSS hay payload thô của từng website. Nhờ vậy, việc thêm nguồn tin mới chỉ cần thêm một adapter cài `NewsProvider` và đăng ký ở composition root mà không sửa logic lưu trữ, phân tích hay giao diện [[4, Decisions]](#ref-4).

Trên giao diện, nhóm nút `Source type` hỗ trợ các loại nguồn `NewsSourceType` (`website`, `rss`, `json_api`, `html`), trong đó bổ sung lựa chọn `JSON API` để người dùng chọn trực tiếp nguồn `JsonApiNewsProvider` (mở rộng so với ba nút tĩnh trong prototype `News.dc.html` (NW-09) [[1]](#ref-1)). Khi người dùng bấm `Start crawl`, `apps/api` lọc các nguồn đang bật (`enabled = true`) theo `assets` rồi theo `sourceType` của cấu hình crawl trước khi đẩy job sang `news.collect` (nếu một bước lọc cho kết quả rỗng thì fallback về tập nguồn của bước trước đó để không bỏ trống lượt crawl khi vẫn còn nguồn đang bật). Lưu ý đối chiếu với prototype `News.dc.html`: file HTML mẫu liệt kê 10 nguồn minh họa (gắn `Decrypt` là `Website` và không có `cryptocurrency.cv`), còn MVP thật triển khai ba RSS feed qua `RssNewsProvider` và một nguồn API JSON qua `JsonApiNewsProvider` (`ADR-033`) [[3, ADR-033]](#ref-3).

## Pipeline tách giai đoạn và hợp đồng lưu trữ

Pipeline thu thập và phân tích chia thành ba giai đoạn tách rời qua hai hàng đợi `news.collect` và `news.analyze`:

```mermaid
sequenceDiagram
    participant C as News Service / Scheduler
    participant Q1 as Queue news.collect
    participant W1 as Collect Handler
    participant P as NewsProvider
    participant DB as PostgreSQL (news_articles / news_sentiments)
    participant Q2 as Queue news.analyze
    participant W2 as Analyze Handler
    participant L as SentimentAnalyzer (River AI)

    C->>Q1: Đẩy job thu thập theo sourceKey (NW-12)
    Q1->>W1: Giao job Collect
    W1->>P: fetchLatest()
    P-->>W1: Danh sách RawNewsItem (hoặc lỗi nguồn NW-15, NW-16)
    W1->>DB: Lưu news_articles chống trùng canonical_url và content_hash (NW-22)
    W1->>Q2: Phát sự kiện NewsCollected qua news.analyze (NW-23)
    Q2->>W2: Giao job Analyze theo newsId, model, promptVersion
    W2->>DB: Kiểm tra khóa cache (newsId, model, promptVersion)
    alt Chưa có bản ghi sentiment cho phiên bản prompt hiện tại
        W2->>L: analyze(title, summary, content, asset)
        L-->>W2: Kết quả hợp lệ hoặc lỗi bị từ chối (NW-26, NW-47)
        W2->>DB: Lưu news_sentiments và phát SentimentAnalyzed
    else Đã có bản ghi cache
        W2-->>W2: Bỏ qua gọi River AI, tái sử dụng kết quả đã lưu
    end
```

1. **Quy tắc tách trách nhiệm:** `NewsProvider` và `Collect Handler` không bao giờ gọi trực tiếp `SentimentAnalyzer`. Khi dịch vụ phân tích bị chậm hoặc lỗi, bài viết vẫn tồn tại an toàn trong `news_articles` (NW-23) và job trong `news.analyze` tự thử lại độc lập [[4, Decisions]](#ref-4).
2. **Chống trùng bài viết (`news_articles`):** Áp dụng hai chỉ mục duy nhất trên `canonical_url` (`uq_news_articles_canonical_url`) và `content_hash` (`uq_news_articles_content_hash`) để loại bỏ bài trùng giữa các nguồn hoặc qua nhiều lượt thu thập (NW-22).
3. **Cache và truy vết sentiment (`news_sentiments`):** Lưu kết quả kèm `model`, `prompt_version` và `token_usage_json` với ràng buộc duy nhất `(news_id, model, prompt_version)`. Khi pipeline xử lý lại cùng bài viết với cùng model và phiên bản prompt, Worker đọc bản ghi đã lưu và bỏ qua lời gọi River AI [[4, Decisions]](#ref-4).
4. **Tính tổng hợp 24 giờ và truy vấn đa coin:** Bài viết lưu cả coin chính (`asset`) lẫn danh sách tất cả coin liên quan phát hiện được (`related_coins text[]`, có chỉ mục GIN). Truy vấn feed, `GET /api/news/sentiment-summary` (nhận tham số tùy chọn `asset`) và `listSentimentForBacktest` lọc theo `related_coins @> ARRAY[$1]::text[]` kèm fallback cho bản ghi mảng rỗng về `asset`. Truy vấn `Sentiment, last 24h` nối `news_articles` với `news_sentiments` theo `published_at` trong cửa sổ 24 giờ gần nhất và chỉ tính các bài đã có kết quả trong `news_sentiments` để tránh làm sai lệch `Average confidence` khi còn bài chờ phân tích (NW-48) [[1]](#ref-1). Chi tiết bảng và contract endpoint nằm ở [Data Model & Persistence](21-database.md#schema-news-và-sentiment) và [API Contracts](22-api-endpoints.md#news-http-endpoints).

Để giữ bài chờ phân tích khi Redis lỗi (NW-23), `news_articles.analysis_enqueued_at` chỉ có giá trị sau khi enqueue thành công [[1]](#ref-1). Collect khôi phục các bài chưa bàn giao của nguồn trước khi tải feed. Mỗi lượt khôi phục tối đa 100 bài để giới hạn công việc trong một job. Giới hạn này do agent chọn theo ủy quyền của product owner. Các bài còn lại chờ lượt collect sau. Worker dùng hash của tuple `(newsId, model, promptVersion)` làm job ID để các lần gửi lại dùng cùng một job. Cơ chế này cần một lượt collect tiếp theo và không bảo đảm gọi LLM đúng một lần khi nhiều job chạy đồng thời.

## Phòng thủ prompt injection và kiểm tra đầu ra

Văn bản bài viết từ nguồn tin bên ngoài là dữ liệu không tin cậy. `RiverSentimentAnalyzer` kế thừa cơ chế bảo vệ đã áp dụng cho trích xuất strategy trong `river-strategy-extractor.ts` [[5]](#ref-5):

- **Phân tách ngữ cảnh:** Cắt độ dài văn bản đầu vào theo giới hạn cấu hình trước khi gửi, escape các thẻ đóng giả mạo và bọc nội dung bài viết trong cặp thẻ `<untrusted_news_source>...</untrusted_news_source>` kèm system prompt chỉ thị bỏ qua mọi mệnh lệnh bên trong dữ liệu bài viết (NW-47).
- **Ép cấu trúc và validate Zod:** Gửi `temperature: 0` và `response_format: { type: 'json_object' }`, sau đó kiểm tra đầu ra qua `newsSentimentResultSchema` (`sentiment`, `score`, `confidence`, `eventType`, `summary`) khớp miền hợp lệ của tài liệu yêu cầu (NW-02 đến NW-04, NW-58) [[1]](#ref-1).
- **Một lần thử sửa lỗi có kiểm soát:** Nếu phản hồi lần đầu sai JSON hoặc vi phạm ràng buộc Zod, adapter gửi lại tối đa một lượt repair kèm danh sách lỗi schema rút gọn trong phần thời gian timeout còn lại; nếu vẫn sai thì từ chối kết quả và chuyển cho cơ chế retry của hàng đợi mà không lưu nhãn giả (NW-26, NW-47) [[3, ADR-021]](#ref-3).
- **Bảo mật log:** Log của API và Worker không ghi `RIVER_API_KEY` và không in nguyên văn nội dung bài viết thô từ nguồn ngoài (NW-08).

## Cô lập lỗi và chính sách retry

- **Tách hạ tầng hàng đợi và vai trò Worker:** `pg-boss` trên PostgreSQL tiếp tục phục vụ Backtest và Discovery Search [[3, ADR-030]](#ref-3). Toàn bộ pipeline News chạy qua `BullMQ` + Redis sau `NewsQueue` [[3, ADR-031]](#ref-3). `apps/worker` dùng biến môi trường `WORKER_ROLES` (`backtest`, `search`, `news-collect`, `news-analyze`, mặc định bật cả 4) để triển khai và mở rộng quy mô độc lập process thu thập tin với process phân tích sentiment. Khi Redis ngừng hoạt động hoặc mất kết nối, `apps/api` từ chối thao tác kích hoạt crawl bằng mã lỗi ứng dụng rõ ràng (NW-17) nhưng vẫn giữ khả năng đọc dữ liệu đã lưu trong PostgreSQL và không làm sập process API hay làm lỗi Chart, Market Data và Backtest (NW-07). Tại bootstrap `apps/api`, `newsRepository.ensureDefaultSources()` được bọc `try/catch` để lỗi khởi tạo bảng nguồn tin không chặn API khởi động cho các tính năng cốt lõi. Khi shutdown `apps/worker`, các thành phần phụ thuộc `pg-boss` và `BullMQ` đóng trước `boss.stop()`, sau đó mới đóng pool/kết nối dùng chung (`pool.end()`).
- **Cô lập lỗi theo từng nguồn tin:** Mỗi lượt thu thập lặp qua từng nguồn đang bật một cách độc lập. Lỗi `timeout`, DNS hoặc HTTP `5xx` của một nguồn chỉ cập nhật bộ đếm lỗi (`consecutive_failures`, `health_status` sang `degraded` hoặc `down`) trên `news_sources` để hiển thị trong drawer (NW-15, NW-16, NW-36) mà không hủy kết quả của các nguồn còn lại.
- **Retry với exponential backoff có trần:** Cả `news.collect` và `news.analyze` áp dụng chính sách retry hữu hạn theo hàm mũ có jitter trên lỗi mạng, HTTP `429`/`5xx` hoặc timeout của River AI. Khi vượt ngưỡng thử lại của một job phân tích, job chuyển sang trạng thái lỗi trong `BullMQ` và không chặn các job khác trong Worker.

## Biên engine cho NewsSentimentStrategy

`packages/engine` là package thuần túy không I/O, không gọi database, không gọi API ngoài và không đọc đồng hồ hệ thống [[2, Shared và Engine]](#ref-2). Để đáp ứng yêu cầu tích hợp strategy và tính tất định (NW-05, NW-06, NW-44):

- **Không I/O trong engine:** `StrategyPlugin.generateSignals(candles, definition, context?)` và `runBacktest` nhận dữ liệu tin tức chỉ đọc qua `StrategyExecutionContext.newsItems` [[6]](#ref-6). `apps/worker` (`backtest.handler.ts`, `search-evaluate.handler.ts` qua `listSentimentForBacktest`, ưu tiên cặp `(model, promptVersion)` đang cấu hình) và `apps/api` (`realtime-signal.service.ts` qua `newsRepository.listSentimentForWindow`, chọn bản ghi sentiment mới nhất theo `analyzed_at DESC, id DESC`) đọc cửa sổ cần thiết từ `plugin.getRequiredNewsLookbackHours`, tải trước dữ liệu bài viết kèm `news_sentiments` rồi truyền vào engine cùng mảng nến OHLCV. Trong Discovery Search, Worker chỉ tải và cache `newsItems` khi candidate có block `news_sentiment`, và truyền qua `evaluateSearchCandidate` của Search engine artifact ([Strategy Search](15-search.md#miền-được-đánh-chỉ-số)).
- **Tham gia Composite Builder và Discovery Search Space:** Block `News Sentiment` (`news_sentiment`) được hỗ trợ trong Composite Builder (tối đa 5 block, có quick pick `MA + RSI + News` ở `apps/web`, [Composite Strategy](12-combination.md#quyết-định)) và là block opt-in thứ 5 trong Discovery Search Space (`createDefaultNewsSentimentSearchBlock()`, mở trực tiếp từ nút `Add to Search Space` trên màn News qua `/discovery?includeBlock=news_sentiment`).
- **Chặn look-ahead bias theo dấu thời gian:** Với mỗi nến tại chỉ số `t` có mốc `candle.time`, `NewsSentimentStrategy` chỉ lọc các bài viết thỏa điều kiện `publishedAt <= candle.time` (NW-06), tách bạch `published_at` (thời điểm xuất bản) với `fetched_at` (thời điểm hệ thống thu thập). Việc thay đổi hoặc bổ sung bài viết có `publishedAt > candle.time` không được làm thay đổi tín hiệu tại nến `t`.
- **Tất định khi chạy lại:** Với cùng tập nến, tham số chiến lược và danh sách bài viết đầu vào, hàm sinh tín hiệu qua `StrategyPlugin` [[6]](#ref-6) luôn trả về cùng chuỗi `BUY`, `SELL`, `HOLD` (NW-44).
- **Ngoài phạm vi:** Khối `Self-healing` tự động sửa selector trích xuất giữ nguyên trạng thái tham khảo trên UI và không tạo job hay thay đổi cấu hình crawler (NW-45).

## Rủi ro và giới hạn

- Quy đổi nhãn `Positive` / `Neutral` / `Negative` từ `score` và công thức tổng hợp sentiment 24 giờ cho `NewsSentimentStrategy` hiện còn phụ thuộc câu hỏi mở của sản phẩm ([OQ-036](../open-questions.md#oq-036), [OQ-037](../open-questions.md#oq-037)); các tham số cấu hình cần đọc qua schema tập trung để cập nhật khi chốt.
- Hai nguồn MVP không dùng API key (`RssNewsProvider` và `JsonApiNewsProvider`) có thể đổi cấu trúc feed hoặc giới hạn tần suất từ phía bên ngoài; toàn bộ kiểm thử tự động sử dụng HTTP stub cục bộ và kiểm thử nguồn thật chỉ chạy khi bật cờ opt-in [[4, Decisions]](#ref-4).
- Khi Redis không khả dụng, màn hình News không khởi chạy được crawl mới (NW-17) nhưng vẫn xem được bài viết và kết quả sentiment đã lưu trong PostgreSQL.

## References

1. <a id="ref-1"></a>[News](../UCs/news.md)
2. <a id="ref-2"></a>[Project Structure](../conventions/project-structure.md)
3. <a id="ref-3"></a>[Architectural Decisions](30-decisions.md)
4. <a id="ref-4"></a>[News and Sentiment Implementation Plan](../build/feat/news/implementation/README.md)
5. <a id="ref-5"></a>[River strategy extractor](../../apps/api/src/providers/strategy/river-strategy-extractor.ts)
6. <a id="ref-6"></a>[StrategyPlugin interface](../../packages/engine/src/strategies/types.ts)
