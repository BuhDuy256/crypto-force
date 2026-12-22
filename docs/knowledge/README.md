# Knowledge

Đọc file này để tìm bộ tài liệu nghiên cứu Crypto Force phục vụ phỏng vấn được gom theo thư mục phạm vi chức năng, cùng các ghi nhận rà soát kỹ thuật và anti-pattern kiểm thử.

## Phạm vi và quy ước đặt tên

Folder này là tầng Knowledge: kiến thức có nguồn rút trực tiếp từ mã nguồn, tài liệu kiến trúc và số đo benchmark của Crypto Force [[1, Các tầng]](#ref-1). Quy tắc viết file kiến thức nằm trong Knowledge Documentation [[2]](#ref-2).

- Mỗi file câu hỏi nghiên cứu nằm trong thư mục của **flow chính** (`docs/knowledge/<flow-chính>/YYMMDD-<chủ-đề>.<feature-flows>.md`). Trong đó H1 là chính câu hỏi đó, tiền tố `YYMMDD-` là ngày tạo (ví dụ `261222-...` cho ngày `2026-12-22`), và hậu tố `<feature-flows>` gồm một hoặc nhiều token phạm vi nối bằng `-` (flow chính đứng đầu).
- Cấu trúc mỗi file câu hỏi đi theo mạch kể chuyện kỹ thuật: **Tóm tắt 30–60 giây → Điều gì sẽ hỏng nếu làm cách ngây thơ → Cơ chế trong code thật kèm Mermaid diagram → Cái giá phải trả và vấn đề xác minh được trong implementation hiện tại → Câu hỏi follow-up thường gặp → References**.

| Thư mục / Token | Phạm vi / Feature flow | Tài liệu use case tương ứng |
| --- | --- | --- |
| `market/` | Market Data, Realtime chart, Order Book, latency, REST/WS, scale | [market-data.md](../UCs/market-data.md) |
| `auth/` | Authentication, Cookie session, WS auth và thu hồi phiên | [authentication.md](../UCs/authentication.md) |
| `strategy/` | Strategy Engine, Composite Builder, AI Extractor, SSRF/prompt defense, Realtime Signals | [strategy-engine.md](../UCs/strategy-engine.md) |
| `backtest/` | Manual Backtest, simulation engine, backtest jobs và tách queue | [backtest.md](../UCs/backtest.md) |
| `discovery/` | Continuous Search, Leaderboard, crash recovery, pinned artifact | [discovery.md](../UCs/discovery.md) |
| `news/` | News pipeline, RSS/API providers, LLM sentiment và cache | [news.md](../UCs/news.md) |
| `system/` | Cross-cutting: architecture, workspace boundaries, quality attributes | [quality-attributes.md](../UCs/quality-attributes.md) |

## Lộ trình ôn phỏng vấn đề xuất

```mermaid
flowchart LR
    F["1. Nền tảng<br/>market/: Order Book, OSI/WS, Kline"] --> M["2. Realtime &amp; Auth<br/>market/, auth/"]
    M --> C["3. Lõi nghiệp vụ<br/>strategy/, backtest/, discovery/, news/"]
    C --> S["4. Kiến trúc &amp; Scale<br/>system/, proxy, limits, review"]
```

## `market/` — Market Data, Latency và Scale

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [market/261222-how-order-book-matching-creates-market-data.market.md](market/261222-how-order-book-matching-creates-market-data.market.md) | Người mua và người bán khớp lệnh trên Order Book như thế nào, và Binance tổng hợp Trade thành dữ liệu Market Data ra sao? |
| [market/261222-how-osi-tcpip-http-and-websocket-connect.market-system.md](market/261222-how-osi-tcpip-http-and-websocket-connect.market-system.md) | OSI, TCP/IP, HTTP/1.1 và WebSocket liên quan thế nào trên đường truyền Browser ↔ Backend ↔ Binance? |
| [market/261222-why-hybrid-rest-and-websocket-market-data.market.md](market/261222-why-hybrid-rest-and-websocket-market-data.market.md) | Vì sao Crypto Force kết hợp REST Polling/Snapshot và WebSocket thay vì chỉ dùng một giao thức? |
| [market/261222-how-kline-ticker-and-candle-close-work.market.md](market/261222-how-kline-ticker-and-candle-close-work.market.md) | Kline và Ticker khác nhau gì, nến đang mở và nến đã đóng hoạt động thế nào trong Crypto Force? |
| [market/261222-how-rest-cache-protects-binance-and-bottlenecks.market.md](market/261222-how-rest-cache-protects-binance-and-bottlenecks.market.md) | Cache REST bảo vệ Binance như thế nào và vì sao 50 client vẫn nghẽn PostgreSQL trong baseline `polling-v2`? |
| [market/261222-how-websocket-fanout-and-lifecycle-work.market.md](market/261222-how-websocket-fanout-and-lifecycle-work.market.md) | `MarketDataStreamHub` quản lý hai tầng WebSocket, `refCount`, trễ hủy 5 giây và ngắt client chậm như thế nào? |
| [market/261222-how-market-data-flows-end-to-end-to-chart.market.md](market/261222-how-market-data-flows-end-to-end-to-chart.market.md) | Dữ liệu nến đi qua những thành phần nào từ Binance đến chart và `mergeCandleEvent` xử lý đồng bộ/lệch ranh giới ra sao? |
| [market/261222-how-client-query-lifecycle-and-signals-work.market-strategy.md](market/261222-how-client-query-lifecycle-and-signals-work.market-strategy.md) | TanStack Query v5 xử lý retry/hủy request ra sao khi đổi pair và Realtime Strategy Signals cập nhật trên chart thế nào? |
| [market/261222-how-p50-p95-p99-measure-realtime-latency.market-system.md](market/261222-how-p50-p95-p99-measure-realtime-latency.market-system.md) | p50, p95, p99 khác gì Average latency và đọc các số đo benchmark của Crypto Force thế nào cho đúng? |
| [market/261222-is-backend-proxy-needed-for-binance-public-data.market-strategy-news.md](market/261222-is-backend-proxy-needed-for-binance-public-data.market-strategy-news.md) | Có thực sự cần Backend Proxy cho Binance Public Market Data không, và `RealtimeSignalService` làm thay đổi lập luận này ra sao? |
| [market/261222-how-performance-limits-and-multi-instance-scale-work.market-discovery-system.md](market/261222-how-performance-limits-and-multi-instance-scale-work.market-discovery-system.md) | Giới hạn tải thực đo của Crypto Force đang ở đâu, benchmark nào còn `Inconclusive` và cần đổi gì để scale nhiều instance? |

## `strategy/` — Strategy Engine, AI Extraction và Input Defense

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [strategy/261222-how-pure-deterministic-engine-works.strategy-backtest-discovery.md](strategy/261222-how-pure-deterministic-engine-works.strategy-backtest-discovery.md) | Vì sao `packages/engine` phải thuần, không I/O, tất định và xử lý `float64` so với `NUMERIC` như thế nào? |
| [strategy/261222-how-strategy-plugins-and-ai-extraction-work.strategy-news.md](strategy/261222-how-strategy-plugins-and-ai-extraction-work.strategy-news.md) | Kiến trúc plugin strategy (`rule_set`, `composite`, `macd`, `news_sentiment`) và luồng trích xuất AI qua River AI hoạt động ra sao? |
| [strategy/261222-how-ssrf-and-llm-input-are-defended.strategy-news-system.md](strategy/261222-how-ssrf-and-llm-input-are-defended.strategy-news-system.md) | Crypto Force phòng thủ SSRF (`safe-url-fetcher.ts`), header bảo mật và prompt injection ở đầu vào LLM ra sao? |

## `backtest/` — Backtest Engine, Jobs và Queues

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [backtest/261222-how-backtest-prevents-lookahead-and-models-fills.backtest.md](backtest/261222-how-backtest-prevents-lookahead-and-models-fills.backtest.md) | `simulateTrades` ngăn look-ahead bias, cố định thứ tự khớp lệnh trong nến và xử lý tỷ số có mẫu bằng 0 như thế nào? |
| [backtest/261222-how-backtest-jobs-isolate-cpu-and-sync-progress.backtest.md](backtest/261222-how-backtest-jobs-isolate-cpu-and-sync-progress.backtest.md) | Backtest dùng partial unique index, `pg-boss`, `worker_threads`, `LISTEN/NOTIFY` và orphan sweeper ra sao? |
| [backtest/261222-why-separate-pg-boss-and-bullmq-queues.backtest-discovery-news.md](backtest/261222-why-separate-pg-boss-and-bullmq-queues.backtest-discovery-news.md) | Vì sao hệ thống tách `pg-boss` (PostgreSQL) cho Backtest/Search và `BullMQ` (Redis) cho News? |

## `discovery/` — Continuous Search và Reliability

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [discovery/261222-how-search-space-indexing-and-determinism-work.discovery.md](discovery/261222-how-search-space-indexing-and-determinism-work.discovery.md) | Discovery đánh chỉ số miền tìm kiếm mixed-radix, sinh candidate có seed tất định và tạo canonical identity thế nào? |
| [discovery/261222-how-search-recovers-crashes-and-prevents-split-brain.discovery.md](discovery/261222-how-search-recovers-crashes-and-prevents-split-brain.discovery.md) | Search loop phục hồi sau crash, giữ lease bằng heartbeat/self-fencing và đồng bộ lệnh nhiều tab (revision + cursor + WS hint) ra sao? |
| [discovery/261222-how-pinned-engine-artifact-enables-replay.discovery-backtest.md](discovery/261222-how-pinned-engine-artifact-enables-replay.discovery-backtest.md) | Vì sao Search chạy qua artifact ESM pin theo digest, ABI và Node major để đảm bảo replay? |

## `news/` — News Pipeline và LLM Sentiment

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [news/261222-how-news-pipeline-dedups-and-isolates-failures.news-strategy.md](news/261222-how-news-pipeline-dedups-and-isolates-failures.news-strategy.md) | Pipeline `Collect → Store → Analyze` chuẩn hóa/chống trùng tin tức, cô lập lỗi nguồn/Redis và giữ tính nhân quả cho `news_sentiment` thế nào? |
| [news/261222-how-llm-sentiment-cache-and-traceability-work.news-backtest-discovery.md](news/261222-how-llm-sentiment-cache-and-traceability-work.news-backtest-discovery.md) | Cache kết quả sentiment theo `(newsId, model, promptVersion)` giải quyết bài toán chi phí, tái lập và truy vết ra sao? |

## `auth/` — Authentication và Session

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [auth/261222-how-session-auth-works-across-web-api-ws.auth-system.md](auth/261222-how-session-auth-works-across-web-api-ws.auth-system.md) | Cookie session với Better Auth, `clientMiddleware` ở Web và thu hồi phiên trên WebSocket phối hợp như thế nào? |

## `system/` — Architecture và Boundaries

| File | Câu hỏi nghiên cứu |
| --- | --- |
| [system/261222-why-modular-monolith-and-workspace-boundaries.system.md](system/261222-why-modular-monolith-and-workspace-boundaries.system.md) | Vì sao Crypto Force chọn modular monolith 5 workspace và cưỡng chế ranh giới dependency bằng công cụ nào? |

## Tài liệu ở gốc `docs/knowledge/`

| File | Chủ đề |
| --- | --- |
| [261222-ai-security-and-deploy-review.strategy-news-system.md](261222-ai-security-and-deploy-review.strategy-news-system.md) | Rà soát ưu tiên `P0`/`P1`/`P2` cho bảo mật LLM/SSRF, pipeline tin tức, khoảng trống sẵn sàng triển khai Google Cloud và kiến trúc deploy đề xuất *(giữ ở gốc để không sửa nội dung/link gốc)* |
| [test-gaming-anti-patterns.md](test-gaming-anti-patterns.md) | Anti-pattern khi code dựa trên test có sẵn: viết code chỉ để pass test, sửa test để hết lỗi, sửa bộ đo *(giữ tên và vị trí mẫu)* |

## References

1. <a id="ref-1"></a>[Conventions](../conventions/README.md)
2. <a id="ref-2"></a>[Knowledge Documentation](../conventions/knowledge.md)
