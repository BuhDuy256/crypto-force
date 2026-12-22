# Vì sao hệ thống tách pg-boss (PostgreSQL) cho Backtest/Search và BullMQ (Redis) cho News?

Đọc file này để biết vì sao Crypto Force dùng `pg-boss` trên PostgreSQL cho Backtest và Search nhưng tách News sang `BullMQ` trên Redis, và những rủi ro vận hành còn lại trong implementation hiện tại.

## Tóm tắt

- Backtest và Search dùng chung `pg-boss` trên PostgreSQL vì run, ledger và khóa chạy đều nằm trong PostgreSQL; bằng chứng đo trong quyết định giữ `pg-boss` (ADR-030) chưa chứng minh `pg-boss` là bottleneck nên hệ thống giữ nguyên và hoãn chuyển Redis [[1]](#ref-1) [[2]](#ref-2).
- News tách sang `BullMQ` + Redis sau cổng `NewsQueue` để dùng lịch chạy lặp và retry backoff của thư viện, đồng thời cô lập tải crawl/LLM khỏi PostgreSQL chính; Redis lỗi chỉ làm thao tác crawl thất bại còn đọc feed vẫn chạy từ PostgreSQL [[1]](#ref-1) [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5).
- Hai hệ thống queue làm tăng chi phí vận hành: thêm container Redis, hai kiểu connection/retry khác nhau, hai bản cài `NewsQueue` ở API và Worker đã lệch hành vi, và cấu hình môi trường chưa thống nhất giữa API với Worker [[6]](#ref-6) [[4]](#ref-4) [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9).
- Các khoảng trống đã kiểm trong code: `REDIS_URL` mặc định `redis://localhost:6379` và cho phép `redis://` không TLS cả khi `production`; `workerEnvSchema` không bắt buộc `RIVER_API_KEY` khi `production`; `BACKTEST_WORKER_CONCURRENCY` mặc định 2 khác mức cấu hình trong quyết định cô lập Backtest (ADR-018); bằng chứng scaling của Search vẫn Open vì tier 8 vượt ngân sách đọc [[1]](#ref-1) [[6]](#ref-6) [[8]](#ref-8).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Cách ngây thơ thứ nhất là dùng chung một queue PostgreSQL cho cả News. (Ví dụ giả định) Mỗi lần người dùng bấm crawl, hàng chục job `news.collect` và `news.analyze` được thêm vào cùng database đang phục vụ Backtest và Search. Khi River AI chậm hoặc lỗi, các job phân tích tin nhả retry và polling liên tục; `pg-boss` dùng chung connection pool, bảng job và chu kỳ maintenance với hàng đợi backtest/search. Kết quả là một outage của nguồn tin kéo theo độ trễ của Backtest/Search, trong khi mục tiêu cô lập lỗi của News là không được lan sang các tính năng khác [[1]](#ref-1).

Cách ngây thơ thứ hai là dùng một hệ queue Redis cho mọi thứ, kể cả Backtest và Search. Khi Redis down, toàn bộ Backtest lẫn Search dừng, dù PostgreSQL vẫn còn nguyên dữ liệu và run state. Ngược lại, nếu dùng Redis cho News nhưng không có cổng adapter, service API sẽ import trực tiếp `bullmq`/`ioredis`, rải lỗi kết nối Redis vào mọi luồng đọc feed và khó thay thế queue sau này [[1]](#ref-1).

Cách ngây thơ thứ ba là tin rằng queue tự đủ để lưu trạng thái nghiệp vụ. Với Search, retry hay sequence mà để trong queue thì mất queue là mất state; hệ thống đã đặt state bền trong ledger PostgreSQL và chỉ dùng queue để đánh thức consumer [[2]](#ref-2). Với News, lịch chạy lặp của `BullMQ` nằm ở Redis; quyết định dùng `BullMQ` và Redis cho News (ADR-031) ghi rõ đây là rủi ro chấp nhận vì state lịch không nằm trong transaction PostgreSQL của `news_articles` [[1]](#ref-1).

## 2. Cơ chế xử lý trong Crypto Force

Cả hai đường đi đều đi qua port trong `packages/shared`: `BacktestJobQueue`/`BacktestProgressBus` cho Backtest với tên queue `backtest.manual` và kênh `backtest_events`, còn `NewsQueue` cho News với hai tên cố định `news.collect` và `news.analyze` [[10]](#ref-10) [[3]](#ref-3). Service API chỉ gọi port, adapter nằm ở nơi ghép nối (Composition root) [[1]](#ref-1); schema `pg-boss` nằm ngoài ERD bảng ứng dụng còn dữ liệu nghiệp vụ của run/Search nằm trong PostgreSQL [[11]](#ref-11).

```mermaid
flowchart TB
    API["Service API"] --> BQ["Cổng BacktestJobQueue"]
    API --> NQ["Cổng NewsQueue"]
    BQ --> PB["pg-boss trên PostgreSQL"]
    NQ --> BM["BullMQ trên Redis"]
    PB --> WK["Worker Backtest và Search"]
    BM --> WN["Worker News"]
    WK --> PG["PostgreSQL nghiệp vụ"]
    WN --> WA["River AI"]
    API --> RD["Repository News đọc PostgreSQL"]
    RD --> PG
```

**Backtest và Search ở lại `pg-boss`.** `apps/api/src/providers/backtest/pg-boss-queue.ts` tạo một `PgBoss` lazy-start, `createQueue('backtest.manual', { retryLimit: 0 })`, parse payload bằng Zod rồi `boss.send(...)`; method `hasActiveJob(runId)` gọi `boss.findJobs(BACKTEST_QUEUE_NAME, { data: { runId } })` và coi job ở trạng thái `created`, `retry`, `active` là còn sống [[12]](#ref-12). Test `queue-and-bus.test.ts` chạy với `pg-boss` thật để xác nhận queue adapter thấy job còn active cho tới khi worker hoàn tất [[13]](#ref-13).

`apps/worker/src/index.ts` chỉ tạo một `PgBoss` khi role `backtest` hoặc `search` được bật; với Backtest, worker khởi động orphan sweeper, tạo queue `backtest.manual`, rồi `boss.work` với `localConcurrency = BACKTEST_WORKER_CONCURRENCY` và `pollingIntervalSeconds: 0.5` [[14]](#ref-14). Search dùng `pg-boss-search-queue.ts` với hai queue `search.coordinate` và `search.evaluate`; evaluate có `retryLimit: 0` và `expireInSeconds: 900` [[15]](#ref-15). Worker gọi `boss.work` cho hai queue này với concurrency lần lượt 1 và `SEARCH_WORKER_CONCURRENCY` [[14]](#ref-14). Điểm quan trọng là retry state của Search nằm trong DB, còn queue chỉ đánh thức coordinator/evaluate handler; queue ack chỉ sau khi handler ghi xong completion và trả permit [[2]](#ref-2).

**News tách sang `BullMQ` + Redis.** Cả `apps/api/src/providers/news/bullmq-news-queue.ts` và `apps/worker/src/news/bullmq-news-queue.ts` đều tạo hai `Queue` cho `news.collect` và `news.analyze`, cấu hình mặc định `attempts: 3`, exponential backoff 2000/3000 ms, giữ 1000 job complete/fail, và tạo `jobId` analyze tất định bằng SHA-256 của `[newsId, model, promptVersion]` để chống trùng [[4]](#ref-4) [[7]](#ref-7). Lịch chạy lặp dùng `queue.upsertJobScheduler('news-collect-' + sourceKey, { every: intervalMinutes * 60_000 })`; gỡ lịch dùng `removeJobScheduler` [[4]](#ref-4) [[7]](#ref-7). Worker đọc Redis connection theo URL (`redis:`/`rediss:`, database path, username/password, `tls` khi `rediss:`) trong `bullmq-connection.ts`; chế độ worker dùng `maxRetriesPerRequest: null` để blocking command của BullMQ không bị ngắt, còn producer dùng `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, `connectTimeout: 3000` [[8]](#ref-8).

**Cô lập lỗi Redis.** `news.service.ts` bọc `enqueueCollect` + `scheduleRecurringCollect` và `removeRecurringCollect` trong `try/catch`, đổi lỗi queue thành `AppError` 503 `NEWS_QUEUE_UNAVAILABLE`; các thao tác đọc feed, article, sentiment hay source vẫn gọi `NewsRepository` trên PostgreSQL trước/sau đó [[5]](#ref-5). Test `news-fault-isolation.test.ts` dựng worker với Redis port không tới được và kiểm các lỗi News không chặn một Backtest run [[16]](#ref-16).

```mermaid
sequenceDiagram
    participant U as Người dùng
    participant A as API News
    participant Q as BullMQ Redis
    participant D as PostgreSQL
    U->>A: Bắt đầu crawl
    A->>Q: Thêm job collect và lịch lặp
    alt Redis khả dụng
        Q-->>A: jobId
        A->>D: Cập nhật trạng thái crawl
        A-->>U: Trả jobId
    else Redis lỗi
        Q-->>A: Lỗi kết nối
        A-->>U: 503 NEWS_QUEUE_UNAVAILABLE
        U->>A: Đọc feed tin
        A->>D: Truy vấn bài viết đã lưu
        A-->>U: Feed vẫn hiển thị
    end
```

Quyết định giữ `pg-boss` cho Search (ADR-030) ghi lại lần đo ngày 2026-12-07 tại HEAD `eef8e9d` cho bốn tier 1, 2, 4, 8, mỗi tier 64 candidate, seed `20261206`, 100.000 nến tổng hợp: tier 8 có API read p95 `1365.05 ms` vượt ngân sách `500 ms`, control ack p95 `755.55 ms` dưới ngân sách `1 s`, scaling factor `9.57` vượt ngưỡng `1.2`, queue delivery p95 `11207 ms` ngang bậc worker thread p95 `10844 ms`, và `queueDecision: null` [[1]](#ref-1). Vì chưa quy được chi phí cho riêng `pg-boss`, quyết định này giữ `pg-boss` cho Search và chỉ xét chuyển Redis nếu một lần đo bốn tier đạt ngân sách đọc/điều khiển API dưới tải Search (QA-21) kèm queue chiếm từ 20% wall time [[1]](#ref-1). Quyết định tách hàng đợi News (ADR-031) chọn `BullMQ` + Redis vì nhu cầu lịch lặp, backoff và cô lập tải crawl/LLM khỏi database Backtest/Search, đồng thời bổ sung container `redis:7-alpine` vào `docker-compose.yml` [[1]](#ref-1) [[9]](#ref-9).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Cái giá đầu tiên là vận hành hai hệ queue: thêm Redis container/volume, thêm một kiểu kết nối và failure mode, thêm hai bộ log/metric. Cái giá thứ hai là trạng thái nghiệp vụ bị chia đôi: run và Search ledger nằm ở PostgreSQL, lịch chạy News và job ack nằm ở Redis; backup, dọn dữ liệu và debug phải nhìn cả hai nơi. Cái giá thứ ba là API và Worker đều phải khởi động `PgBoss` hoặc `Queue` riêng, nên chi phí connection và hành vi reconnect nhân theo số process.

Các vấn đề đã kiểm trực tiếp trong code:

1. **Redis chưa được ép TLS và có thể âm thầm trỏ localhost.** `packages/shared/src/schemas/env.schema.ts` định nghĩa `redisUrlSchema = z.url({ protocol: /^rediss?$/ }).default('redis://localhost:6379')` và dùng chung cho `apiEnvSchema` lẫn `workerEnvSchema` [[6]](#ref-6). Không có `superRefine` nào yêu cầu `rediss://` hoặc host khác localhost khi `NODE_ENV=production`; thiếu `REDIS_URL` trong production vẫn parse thành công với giá trị mặc định. Cả hai adapter (`bullmq-news-queue` phía API và `parseRedisConnectionOptions` phía Worker) đều chấp nhận `redis:` và chỉ bật `tls` khi scheme là `rediss:`, nên cấu hình thiếu sẽ chạy plaintext mà không báo lỗi cấu hình [[4]](#ref-4) [[8]](#ref-8).

2. **`workerEnvSchema` thiếu kiểm tra production mà `apiEnvSchema` có.** `apiEnvSchema.superRefine` báo lỗi nếu `NODE_ENV=production` mà thiếu `RIVER_API_KEY`; `workerEnvSchema` chỉ kế thừa `backendEnvSchema` rồi thêm các field worker, không có `superRefine` tương ứng [[6]](#ref-6). Trong Worker, `river-sentiment-analyzer.ts` ném `SENTIMENT_PROVIDER_UNAVAILABLE` khi `apiKey` trống [[17]](#ref-17), nên Worker vẫn khởi động bình thường rồi lỗi dần ở các job `news.analyze`. API và Worker có thể chạy với cùng `.env` nhưng chỉ API từ chối khởi động.

3. **Mặc định concurrency lệch tài liệu và không có trần cấu hình.** `workerEnvSchema` đặt `BACKTEST_WORKER_CONCURRENCY` mặc định `2` và chỉ ràng buộc `min(1)`, không có `max(8)` [[6]](#ref-6); trong khi quyết định cô lập Backtest (ADR-018) mô tả mặc định `min(4, max(1, cpus - 1))`, tối đa `8` [[1]](#ref-1). Tương tự `SEARCH_WORKER_CONCURRENCY` mặc định `8` không có trần trong schema dù code Worker dùng trực tiếp giá trị này để tạo pool thread [[14]](#ref-14). Một biến môi trường đặt quá cao có thể tạo nhiều thread/connection hơn thiết kế mà không bị schema chặn.

4. **Hai bản cài `NewsQueue` đã lệch hành vi.** Worker `enqueueAnalyze` kiểm tra job hiện có: nếu trạng thái là `failed`, nó gọi `job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true })`; bản API không có nhánh retry này [[7]](#ref-7) [[4]](#ref-4). Vì `jobId` analyze là hash tất định của `(newsId, model, promptVersion)`, việc gọi lại từ hai caller khác nhau có thể cho kết quả khác khi job cũ đang `failed`. Ngoài ra API provider dùng `retryStrategy: () => null` trong connection còn Worker parser không đặt `retryStrategy` (chỉ khác `maxRetriesPerRequest`/offline queue) [[4]](#ref-4) [[8]](#ref-8); hai nơi tự build connection options thay vì dùng chung một hàm.

5. **Worker không fail-fast khi Redis không sẵn sàng lúc khởi động.** Trong `apps/worker/src/index.ts`, khối khởi động News nằm trong `try/catch` ghi log "The News workers could not start"; sau đó mỗi worker được gọi `void worker.run().catch(...)` nên lỗi kết nối Redis lúc chạy chỉ được log, không làm process thoát [[14]](#ref-14). Với role News, process vẫn sống nhưng không tiêu thụ job cho tới khi Redis hồi phục; đây là hành vi cô lập lỗi có chủ đích nhưng cũng làm health check dễ báo "worker đang chạy" trong khi News đứng.

6. **Lịch lặp News không nằm trong transaction PostgreSQL.** `startCrawl` xoay vòng từng source, vừa `enqueueCollect` vừa `scheduleRecurringCollect`, chỉ sau vòng lặp mới gọi `repository.setCrawlState(userId, true, requestedAt)`; nếu một source ở giữa vòng lặp lỗi Redis, các source trước đã có job/scheduler nhưng DB chưa đánh dấu crawl và API trả 503 [[5]](#ref-5). `stopCrawl` gỡ scheduler cho mọi source trong hệ thống bất kể source có được bật hay thuộc cấu hình người dùng nào; quyết định dùng `BullMQ` cho News (ADR-031) đã ghi rủi ro state lịch ở Redis không chia sẻ transaction với `news_articles` [[1]](#ref-1) [[5]](#ref-5).

7. **Bằng chứng scaling của Search vẫn Open.** Quyết định giữ `pg-boss` cho Search (ADR-030) dựa trên một lần đo chưa đạt yêu cầu cô lập độ trễ đọc API dưới tải Search (QA-21, đọc API p95 `1365.05 ms` so với ngân sách `500 ms`) và `queueDecision: null`; chưa có lần chạy hợp lệ bốn tier để chứng minh hoặc bác bỏ bottleneck [[1]](#ref-1). Lần đo chạy trên laptop Windows có việc khác trong lúc đo, dùng candle stub cục bộ, không phải traffic production và mỗi prefix chỉ 64 candidate thay vì 10.000 candidate của workload QA. Vì vậy cả hai phía đều chưa có bằng chứng production: giữ `pg-boss` là quyết định hoãn migration chứ không phải kết luận `pg-boss` luôn đủ nhanh.

8. **`pg-boss` producer chạy ngay trong process API.** `createPgBossBacktestJobQueue` gọi `boss.start()` lazy khi enqueue/`hasActiveJob` và giữ instance `PgBoss` trong API cho tới khi shutdown [[12]](#ref-12) [[14]](#ref-14); Worker cũng có instance `PgBoss` riêng. Ở mức hiện tại đây là chi phí kết nối nhỏ, nhưng khi API scale nhiều instance, mỗi instance sẽ có thêm một cụm connection/maintenance tới cùng database (`Inferred`: chưa có số đo số instance/connection trong repo).

## 4. Câu hỏi follow-up thường gặp

**Vì sao không chuyển Search sang BullMQ luôn cho đồng bộ?**
Quyết định hoãn chuyển queue (ADR-030) kết luận chưa đủ bằng chứng: lần đo bốn tier tại HEAD `eef8e9d` không đạt ngân sách đọc API p95 ở tier 8 và chưa quy được chi phí cho riêng `pg-boss`; queue delivery p95 `11207 ms` ngang bậc worker thread p95 `10844 ms` [[1]](#ref-1). Vì vậy hệ thống giữ `pg-boss` và chỉ xét migration khi có lần đo đạt ngân sách đọc/điều khiển API (QA-21) cùng attribution queue từ 20% wall time [[1]](#ref-1).

**Redis chết thì Backtest, Search và màn hình News có bị ảnh hưởng không?**
Thao tác kích hoạt/dừng crawl trả 503 `NEWS_QUEUE_UNAVAILABLE` qua `news.service.ts`, còn đọc feed/bài viết/sentiment đi qua `NewsRepository` trên PostgreSQL nên vẫn hoạt động [[5]](#ref-5). Backtest và Search dùng `pg-boss`/PostgreSQL riêng, và test `news-fault-isolation.test.ts` kiểm lỗi News không làm dừng Backtest run [[16]](#ref-16).

**Lịch crawl định kỳ có mất khi Redis restart không?**
Lịch nằm trong `BullMQ` scheduler ở Redis, không nằm trong PostgreSQL; `docker-compose.yml` có volume `redis-data` để giữ dữ liệu local, còn khi Redis mất dữ liệu thì `upsertJobScheduler` phải được gọi lại từ luồng crawl để tạo lại lịch [[4]](#ref-4) [[7]](#ref-7) [[9]](#ref-9). Quyết định tách queue News sang Redis (ADR-031) ghi đây là rủi ro chấp nhận của việc tách queue [[1]](#ref-1).

## References

1. <a id="ref-1"></a>[Architectural Decisions](../../architecture/30-decisions.md)
2. <a id="ref-2"></a>[System States & Lifecycle](../../architecture/20-state-machine.md)
3. <a id="ref-3"></a>[news-ports.ts](../../../packages/shared/src/types/news-ports.ts)
4. <a id="ref-4"></a>[bullmq-news-queue.ts của API](../../../apps/api/src/providers/news/bullmq-news-queue.ts)
5. <a id="ref-5"></a>[news.service.ts](../../../apps/api/src/services/news.service.ts)
6. <a id="ref-6"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
7. <a id="ref-7"></a>[bullmq-news-queue.ts của Worker](../../../apps/worker/src/news/bullmq-news-queue.ts)
8. <a id="ref-8"></a>[bullmq-connection.ts](../../../apps/worker/src/news/bullmq-connection.ts)
9. <a id="ref-9"></a>[docker-compose.yml](../../../docker-compose.yml)
10. <a id="ref-10"></a>[backtest-ports.ts](../../../packages/shared/src/types/backtest-ports.ts)
11. <a id="ref-11"></a>[Data Model & Persistence](../../architecture/21-database.md)
12. <a id="ref-12"></a>[pg-boss-queue.ts](../../../apps/api/src/providers/backtest/pg-boss-queue.ts)
13. <a id="ref-13"></a>[queue-and-bus.test.ts](../../../apps/api/test/strategy-backtest/queue-and-bus.test.ts)
14. <a id="ref-14"></a>[apps/worker/src/index.ts](../../../apps/worker/src/index.ts)
15. <a id="ref-15"></a>[pg-boss-search-queue.ts](../../../apps/worker/src/search/pg-boss-search-queue.ts)
16. <a id="ref-16"></a>[news-fault-isolation.test.ts](../../../apps/worker/test/news-fault-isolation.test.ts)
17. <a id="ref-17"></a>[river-sentiment-analyzer.ts](../../../apps/worker/src/news/river-sentiment-analyzer.ts)
