# Giới hạn tải thực đo của Crypto Force đang ở đâu, benchmark nào còn `Inconclusive` và cần đổi gì để scale nhiều instance?

Đọc file này để biết toàn cảnh số đo hiệu năng đã kiểm chứng qua các module của Crypto Force, những benchmark chưa đạt hoặc còn `Inconclusive`, và các điểm nghẽn cụ thể trong mã nguồn hiện tại chặn việc mở rộng sang nhiều instance API.

## Tóm tắt

- **Những phần đã đo đạt trên môi trường local:** Engine thuần đạt dưới ngưỡng 1 giây cho 100.000 nến (`p95 415–861 ms` ở worker thường trực); Backtest cô lập tốt API với 8 job 100.800 nến song song (`API HTTP p95` trung vị `260,08 ms`, 0 lỗi 5xx); WebSocket Shared Subscriptions (`B2`) giữ 1 upstream tới Binance cho 400 protocol client (`API CPU 33,01%`, `backendToChartMs p95 135 ms`); và Discovery đạt `16/16` tiêu chí hội tụ cùng phục hồi crash `24.511 ms` [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4).
- **Những phần chưa đạt hoặc còn `Inconclusive`:** Benchmark đa máy `180s × 3` của Market Data WebSocket vẫn `Inconclusive`; baseline REST `polling-v2` 50 client dừng ở giây `192,9` vì tắc pool DB trên cùng máy Windows; và benchmark Discovery `scaling-and-isolation-v3` **fail** ở tier 8 (`API read p95 1.365,05 ms > 500 ms`, hệ số mở rộng `9,57 > 1,2`) khiến quyết định chuyển queue `pg-boss` sang Redis vẫn để mở (`queueDecision: null`) [[5]](#ref-5) [[6]](#ref-6).
- **Chặn lớn nhất để chạy nhiều instance API nằm ngay trong code hiện tại:** trạng thái WebSocket, bộ đếm kết nối mỗi user, cache REST Market Data, `candleCache` của tín hiệu realtime và callback thu hồi phiên `revokeRef` đều đang giữ **in-memory trong từng process API**, đồng thời API thiếu `trust proxy` và `/api/health` mới chỉ trả JSON tĩnh [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9) [[10]](#ref-10).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Một câu trả lời phỏng vấn phổ biến nhưng rất dễ bị vặn ngược là: *“Node.js chậm nên cứ dựng Load Balancer rồi bật 3 instance API đứng trước PostgreSQL là chịu được 10.000 người dùng.”*

Nếu triển khai 3 instance `apps/api` lên sau Load Balancer với mã nguồn Crypto Force hiện tại mà không chỉnh gì, bốn lỗi thật sẽ xảy ra ngay:

1. **Tải lên Binance nhân 3:** Mỗi instance API chạy một `MarketDataStreamHub` và một `CachedMarketDataProvider` trong RAM riêng [[7]](#ref-7), nên cả 3 cùng mở upstream WebSocket và tự gọi REST lên Binance thay vì chia sẻ.
2. **Hạn mức kết nối mỗi tài khoản bị nới gấp 3:** `userConnections` trong `market-data.ws.ts` và `SearchConnectionRegistry` trong `search-connection-registry.ts` đều dùng `Map` in-memory [[8]](#ref-8) [[9]](#ref-9). Giới hạn `WS_MAX_CONNECTIONS_PER_USER = 4` bị đếm rời trên từng instance.
3. **Thu hồi phiên WebSocket bị trễ giữa các instance:** Callback `onSessionRevoked` của Better Auth gọi `revokeRef.current(sessionId)` chỉ đóng được socket nằm trên *đúng instance xử lý request `sign-out`* [[7]](#ref-7). Các socket mở ở instance khác chỉ bị ngắt ở vòng quét DB định kỳ tiếp theo (`DB_SESSION_CHECK_MS = 3.000 ms`) [[8]](#ref-8).
4. **Rate limit đăng nhập có thể khóa nhầm mọi người dùng:** `apps/api/src/app.ts` chưa đặt `trust proxy` [[10]](#ref-10), còn Better Auth yêu cầu header `X-Forwarded-For` chỉ chứa một IP duy nhất; đứng sau proxy nối thêm IP, bộ đếm theo IP sẽ gom sai bucket.

## 2. Cơ chế xử lý trong Crypto Force

Hiện tại hệ thống được đo và thiết kế theo kiến trúc **1 instance API + tách riêng Worker theo vai trò (`WORKER_ROLES`)** [[11]](#ref-11).

```mermaid
flowchart LR
    C["Trình duyệt"] --> API["1 Instance API<br/>(RAM: Hub, Cache, 3 WS Gateways)"]
    API --> PG[("PostgreSQL<br/>App DB + pg-boss + NOTIFY")]
    API --> RD[("Redis<br/>BullMQ News")]
    PG --> WB["Worker Backtest<br/>(worker_threads)"]
    PG --> WS["Worker Search<br/>(Thread pool + Artifact)"]
    RD --> WN["Worker News<br/>(Collect và Analyze)"]
```

### Bản đồ số đo thực tế đã kiểm chứng trong repository

| Nhóm workload | Ngữ cảnh đo thực tế | Số đo chính | Trạng thái đánh giá |
| --- | --- | --- | --- |
| **Engine thuần** (`engine-throughput-v1`) | Windows i7-1355U (12 core logic), 100.000 nến, worker thường trực [[1]](#ref-1) | `p95 415–861 ms` qua 7 loại chiến lược; khởi tạo cold worker tốn thêm `990–1.290 ms` | **Đạt** mục tiêu thông lượng engine (QA-18); toàn bộ đều tất định |
| **Cô lập API khi chạy Backtest** (`api-isolation-v1`) | 3 lượt, 8 job × 100.800 nến song song + 10 API client cùng host Windows [[2]](#ref-2) | `API HTTP p95` trung vị `260,08 ms`, event loop `p95 34,77 ms`, `0` lỗi 5xx; RAM Worker đỉnh `1.195–1.277 MB` | **Đạt** cô lập API và cô lập lỗi job (QA-19, QA-07) |
| **Market Data WebSocket** (`ws-v1`) | Rút gọn cùng host Windows: 10 client so REST vs WS; 400 protocol client + 1 Chromium probe (`B1` vs `B2`) [[3]](#ref-3) | `sourceToChartDelayMs p95`: `4.642 ms → 40 ms`; `B2` ở 400 client giữ `1` upstream WS, `API CPU 33,01%`, `backendToChartMs p95 135 ms` (`B1` lỗi ở mốc 300 kết nối) | **Đạt bản rút gọn**; bài đo đa máy `180s × 3` vẫn **`Inconclusive`** [[5]](#ref-5) |
| **Discovery hội tụ & artifact** (`phase-5-convergence`, `artifact-throughput-v2`) | 1 host Windows với candle stub 100.000 nến [[4]](#ref-4) [[12]](#ref-12) | Acceptance `p95 1.661,43 ms`, control `p95 1.048,95 ms`, phục hồi crash `24.511 ms`, `0` rollback/trùng; artifact `p95 214–328 ms` (MA/RSI/BB) | **Đạt** trên host local (QA-23, QA-24, QA-25) |
| **Discovery đa tài khoản** (`scaling-and-isolation-v3`) | 4 tier (`1/2/4/8` concurrency), 64 candidate/tier, laptop Windows có tải nhiễu ngoài kiểm soát [[6]](#ref-6) [[13]](#ref-13) | Tier 8: `API read p95 1.365,05 ms` (> `500 ms`), control ack `755,55 ms` (< `1 s`), hệ số mở rộng `9,57` (> `1,2`), permit wait `p95 106.213 ms` | **Không đạt** cô lập đọc API (QA-21) và mở rộng tuyến tính (QA-03); `queueDecision: null` |

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Cái giá phải trả

- **Ưu tiên độ đơn giản cho 1 host / 1 API instance:** Đặt `MarketDataStreamHub`, cache REST và đếm kết nối ngay trong RAM của API giúp loại bỏ một hop mạng tới broker phân tán ở quy mô hiện tại, nhưng trói chặt việc mở rộng ngang của `apps/api`.
- **Tập trung dữ liệu + queue Backtest/Search + `LISTEN/NOTIFY` vào PostgreSQL:** Giảm hạ tầng cần quản lý ở giai đoạn đầu, nhưng khi Search mở rộng tới 4–8 luồng song song, chính PostgreSQL vừa phục vụ đọc Leaderboard, vừa xử lý permit/heartbeat/commit của Search, vừa chạy `pg-boss` [[6]](#ref-6).

### Vấn đề đã xác minh trong implementation hiện tại

1. **Đường đọc Discovery và phép đo scaling vẫn chưa vượt qua gate:** Ở `scaling-and-isolation-v3`, `API read p95` chạm `1.365,05 ms` (vượt ngưỡng `500 ms`) dù `controlAck p95` đạt `755,55 ms`; hơn nữa load driver chạm `110,4%` một core ở tier 4 (`driverNotSaturated: false`) và có phiên sửa mã chạy song song trên máy đo nên bằng chứng chưa đủ sạch để chốt giữ hay bỏ `pg-boss` theo quyết định hoãn chuyển queue (ADR-030) [[6]](#ref-6) [[13]](#ref-13).
2. **Sáu cấu phần stateful/in-memory trong `apps/api` chặn chạy đa instance:**
   - `MarketDataStreamHub` và `CachedMarketDataProvider` giữ trạng thái trong RAM từng process [[7]](#ref-7).
   - `RealtimeSignalService.candleCache` giữ cửa sổ nến riêng trong RAM từng process [[7]](#ref-7).
   - `MarketDataWsGateway` (`userConnections`, `sessionConnections`), `SearchConnectionRegistry` (`counts` Map) và `revokeRef` đều cục bộ theo process [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9).
   - Pool PostgreSQL có cấu hình mặc định `DATABASE_POOL_MAX = 20` cho API và `10` cho Worker [[11]](#ref-11); nếu tăng nhiều instance mà không đặt PgBouncer hoặc tính lại tổng kết nối, tổng kết nối dễ chạm `max_connections` của PostgreSQL (`Inferred` từ cấu hình `pg.Pool` trên từng process).
3. **Thiếu điều kiện sẵn sàng hạ tầng cho cụm nhiều instance:** `apps/api/src/app.ts` không bật `trust proxy` [[10]](#ref-10), `apps/api/src/api/routes/health.route.ts` trả `{ status: 'ok' }` tĩnh thay vì kiểm tra kết nối PostgreSQL/Redis thực tế [[14]](#ref-14), và `workerEnvSchema` chưa ép buộc `RIVER_API_KEY` khi `NODE_ENV=production` [[11]](#ref-11).
4. **Mọi benchmark hiện tại đều đo trên một laptop Windows (12 core logic, 16 GB RAM):** Không có benchmark nào đo ở mức 1.000–10.000 người dùng thật qua mạng thực tế; ngay cả mốc 400 client của `ws-v1` là mức tải đã thử nghiệm, không phải trần capacity của hệ thống [[3]](#ref-3) [[5]](#ref-5).

### Lộ trình chuyển sang nhiều instance và mục tiêu 10.000 người dùng (`Agent đề xuất`)

```mermaid
flowchart TB
    LB["Load Balancer / Reverse Proxy<br/>(trust proxy + WS upgrade)"]
    LB --> A1["API Instance 1..N"]
    ING["Market Data Ingestor (1 cụm nhỏ)<br/>1 kết nối Binance WS"] --> BUS["Redis Pub/Sub hoặc Streams"]
    BUS --> A1
    A1 --> PGB["PgBouncer + PostgreSQL"]
    A1 --> R2["Redis: Quota WS + Session Revoke + Cache"]
    PGB --> W["Worker tách vai trò theo WORKER_ROLES"]
```

Để mở rộng nhiều instance API an toàn mà không phá kiến trúc hiện có: (1) tách ingestor Binance WS riêng đẩy sự kiện vào Redis Pub/Sub để N API instance chỉ fan-out từ broker; (2) đưa cache REST Market Data, đếm kết nối WS mỗi user (`SearchConnectionRegistry`, `userConnections`) và sự kiện thu hồi phiên (`revokeSession`) sang Redis; (3) đặt PgBouncer trước PostgreSQL và tối ưu truy vấn đọc Leaderboard cùng permit của Discovery; (4) hoàn thiện `trust proxy`, `/api/ready` kiểm DB/Redis và đo lại `scaling-and-isolation` trên máy tách biệt để quyết định có tách Search queue khỏi `pg-boss` hay không.

## 4. Câu hỏi follow-up thường gặp

**Trong buổi phỏng vấn, nếu bị hỏi “hệ thống chịu được bao nhiêu user đồng thời?”, nên trả lời con số nào để không bị bắt bẻ?**
Không nói “chịu được 400 user production”. Hãy trả lời chính xác theo phạm vi đo: hệ thống đã đo tới `400` protocol WS client + `1` Chromium probe trên một máy Windows local ở chế độ Shared Subscriptions với `API CPU 33,01%` và `backendToChartMs p95 135 ms`, nhưng bài đo đa máy `180s × 3` vẫn `Inconclusive` [[3]](#ref-3) [[5]](#ref-5). Cách nói tách bạch giữa mức tải đã thử và trần capacity cho thấy tư duy đo đạc nghiêm túc.

**Tại sao Discovery `scaling-and-isolation-v3` fail `API read p95` ở tier 8 nhưng chưa chuyển ngay sang Redis/BullMQ?**
Vì phân rã thời gian ở tier 8 cho thấy `permitWait p95` lên tới `106.213 ms`, `workerThread p95` `10.844 ms`, `handlerSql p95` `12.087 ms`, ngang bậc với `queueDelivery p95` `11.207 ms`, đồng thời máy đo bị tải nhiễu và load driver tự bão hòa [[6]](#ref-6) [[13]](#ref-13). Chuyển queue khi chưa chứng minh `pg-boss` chiếm ít nhất `20%` wall time sẽ chỉ tăng phức tạp hạ tầng mà không trị đúng nút thắt đường đọc Leaderboard và permit.

**Backtest `api-isolation-v1` tốn `1,2 GB` RAM trên Worker cho 8 job 100.800 nến — nếu tăng concurrency có nguy cơ OOM không?**
Có. Mức RAM đỉnh `1.195–1.277 MB` cho 8 `worker_threads` tương đương khoảng `150 MB` mỗi luồng đang giữ bản sao mảng 100.800 nến và chuỗi kết quả (`Inferred` từ `workerRamMaxMb` trong `api-isolation-v1/summary.json` [[2]](#ref-2)). Vì vậy `BACKTEST_WORKER_CONCURRENCY` mặc định chỉ đặt là `2` trong `workerEnvSchema` [[11]](#ref-11), và cần tách container Worker theo `WORKER_ROLES` trước khi tăng song song.

## References

1. <a id="ref-1"></a>[Engine Throughput Benchmark Summary](../../testing/evidence/strategy-backtest/engine-throughput-v1/summary.json)
2. <a id="ref-2"></a>[Backtest API Isolation Benchmark Summary](../../testing/evidence/strategy-backtest/api-isolation-v1/summary.json)
3. <a id="ref-3"></a>[WebSocket Benchmark Summary](../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
4. <a id="ref-4"></a>[Discovery Phase 5 Convergence Summary](../../testing/evidence/discovery/phase-5-convergence/summary.json)
5. <a id="ref-5"></a>[Kiểm chứng WebSocket cập nhật trực tiếp](../../testing/test-scopes/TS-002-market-data/websocket-verification.md)
6. <a id="ref-6"></a>[Architectural Decisions](../../architecture/30-decisions.md)
7. <a id="ref-7"></a>[API index.ts](../../../apps/api/src/index.ts)
8. <a id="ref-8"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
9. <a id="ref-9"></a>[search-connection-registry.ts](../../../apps/api/src/services/search-connection-registry.ts)
10. <a id="ref-10"></a>[API app.ts](../../../apps/api/src/app.ts)
11. <a id="ref-11"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
12. <a id="ref-12"></a>[Search Artifact Throughput Summary v2](../../testing/evidence/discovery/artifact-throughput-v2/summary.json)
13. <a id="ref-13"></a>[Discovery Scaling and Isolation Summary v3](../../testing/evidence/discovery/scaling-and-isolation-v3/summary.json)
14. <a id="ref-14"></a>[health.route.ts](../../../apps/api/src/api/routes/health.route.ts)
