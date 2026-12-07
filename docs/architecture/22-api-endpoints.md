# API & Realtime Communication Contracts

Đọc file này để biết các contract đi qua ranh giới HTTP và realtime của hệ thống, bên gọi, điều kiện truy cập, input/output và cách biểu diễn lỗi.

## Drivers

| Driver                                                                                                                                                                                                                                                                  | Cơ chế đáp ứng                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in, Create account, Verify email, Continue with Google và Reset password                                                                                                                                                                                           | Endpoint của Better Auth dưới `/api/auth`; Web gọi qua typed wrapper [[1]](#ref-1)                                                                                                                                                                                                     |
| Không có phiên thì chặn workspace (SS-03), Sign out thu hồi phiên (SS-01)                                                                                                                                                                                               | `get-session` và `sign-out` dùng cookie session                                                                                                                                                                                                                                        |
| Chỉ nhận origin và đích chuyển tiếp hợp lệ (SEC-02, RD-06)                                                                                                                                                                                                              | Better Auth kiểm origin/callback; Web kiểm `next` trước khi điều hướng                                                                                                                                                                                                                 |
| Giới hạn request Auth và gửi email (SI-06, GO-08, SEC-07)                                                                                                                                                                                                               | Better Auth trả 429 cùng `X-Retry-After`; Web chuyển lỗi thành `AuthRequestError`                                                                                                                                                                                                      |
| Xem lịch sử nến, summary và backfill sau gián đoạn (MK-08, MK-25, MK-33, MK-105)                                                                                                                                                                                        | [Endpoint Market Data](#endpoint-market-data)                                                                                                                                                                                                                                          |
| Phiên hết hạn khi xem Realtime (MK-40)                                                                                                                                                                                                                                  | Endpoint REST Market Data trả 401 `UNAUTHENTICATED`; WebSocket trả 401 lúc upgrade hoặc đóng bằng mã `4401`                                                                                                                                                                            |
| Lỗi theo nhóm, không lộ chi tiết upstream (MK-12, MK-18, MK-39, MK-45, MK-130)                                                                                                                                                                                          | [Lỗi Market Data](#lỗi-market-data) và thông điệp `error`/`status` WebSocket                                                                                                                                                                                                           |
| Cập nhật trực tiếp nến và summary, đổi kênh độc lập, tín hiệu sống và trạng thái đồng bộ (MK-93 đến MK-99, MK-104 đến MK-106, MK-110, MK-111)                                                                                                                           | [Kênh WebSocket Market Data](#kênh-websocket-market-data)                                                                                                                                                                                                                              |
| Xác thực, kiểm `Origin`, `WSS` production, cưỡng chế phiên và giới hạn số tab đồng thời (MK-118 đến MK-121, MK-142)                                                                                                                                                     | Bắt tay HTTP upgrade tại `/api/market-data/ws` và mã đóng `4401`, `4429` ([Kênh WebSocket Market Data](#kênh-websocket-market-data), [Security](23-security.md))                                                                                                                       |
| Xem trước từ mô tả hoặc link, lưu/sửa/đổi tên/nhân bản/xóa có Undo, giới hạn số item, khóa lạc quan và chọn signal source (SE-01 đến SE-09, SE-19, SE-32, SE-37 đến SE-42, SE-45 đến SE-53, SE-57, SE-67 đến SE-71, SE-82 đến SE-94, SE-99 đến SE-101, SL-01 đến SL-28) | [Endpoint Strategy Library và Composite Builder](#endpoint-strategy-library-và-composite-builder-thiết-kế-phase-4) (ADR-015, ADR-016, ADR-021) [[11]](#ref-11) [[13]](#ref-13)                                                                                                         |
| Chạy backtest thủ công, chặn chạy song song, hủy hợp tác, xem danh sách/chi tiết/trades, đồng bộ tiến độ giữa các tab và lưu phiên bản engine (BT-01 đến BT-35, BT-47, BT-77 đến BT-92, BT-97, BT-101 đến BT-104, BT-112, QA-04, QA-07, QA-19)                          | [Endpoint Backtest](#endpoint-backtest-thiết-kế-phase-4), [Kênh WebSocket tiến độ Backtest](#kênh-websocket-tiến-độ-backtest-thiết-kế-phase-4) và [Cổng hàng đợi và bus tiến độ](#cổng-hàng-đợi-và-bus-tiến-độ-thiết-kế-phase-4) (ADR-017 đến ADR-019) [[12]](#ref-12) [[13]](#ref-13) |
| Seed, số miền, điều khiển bền, audit và owner (DI-62, DI-64, DI-81, DI-82, DI-90, DI-106, DI-116)                                                                                                                                                                       | [Search HTTP và WebSocket](#search-http-và-websocket-phase-5), preflight, revision và REST resync [[15]](#ref-15)                                                                                                                                                   |
| Latency đọc và control dưới tải Search (QA-21) [[20]](#ref-20)                                                                                                                                                                                                          | Trang có giới hạn và transaction control ngắn, engine chạy ngoài API. Benchmark throughput thuộc Phase 6; harness hội tụ Phase 5 đạt `passed: true` cho freshness và control [[21]](#ref-21)                                                                          |
| Freshness cùng revision và hội tụ control nhiều tab (QA-23, QA-25) [[20]](#ref-20)                                                                                                                                                                                      | WS invalidation, REST bundle nguyên tử và loại revision cũ. Harness Phase 5 đạt `passed: true` (`QA-23 p95 1.661,43 ms`, `QA-25 p95 1.048,95 ms`) trên một host Windows [[21]](#ref-21)                                                                             |
| Xem feed 24 giờ, tổng hợp sentiment theo coin, chi tiết bài viết, quản lý nguồn và điều khiển crawl News (NW-08 đến NW-21, NW-28 đến NW-36, NW-48) [[26]](#ref-26)                                                                                                      | [News HTTP endpoints](#news-http-endpoints) với phiên bắt buộc, `Cache-Control: no-store` và kiểm schema Zod từ `packages/shared` [[27]](#ref-27)                                                                                                                    |

## Thành phần

`createApp` mount Better Auth bằng `toNodeHandler` trước `express.json()`, vì Better Auth tự đọc body. Router `/api` của ứng dụng được mount sau đó; nó có health, cấu hình Auth công khai và hai endpoint Market Data [[2]](#ref-2). Server HTTP của API gắn thêm `WebSocketServer` (`ws@8.23.0` trong `apps/api/package.json` và khóa trong `pnpm-lock.yaml`) qua `attachMarketDataWs` xử lý sự kiện `upgrade` cho duy nhất đường dẫn `/api/market-data/ws` [[9]](#ref-9) [[10]](#ref-10).

## Ranh giới giao tiếp

| Bên gọi → bên nhận                   | Transport và contract                                                      | Hiện trạng                                                                                                                                      |
| ------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Trình duyệt → API                    | HTTP cùng origin, prefix `/api`                                            | Đã triển khai: Health, cấu hình công khai, Better Auth và Market Data REST                                                                      |
| Trình duyệt ↔ API realtime           | WebSocket cùng origin tại `/api/market-data/ws`                            | Đã triển khai server (`attachMarketDataWs`) và client WebSocket (`createMarketDataWsClient`); Vite proxy `/api` đã bật `ws: true` [[6]](#ref-6) |
| Google/hộp thư → API qua trình duyệt | Callback OAuth hoặc link kiểm token                                        | Đã triển khai dưới `/api/auth/*`, sau đó chuyển về route Web                                                                                    |
| API → PostgreSQL                     | Drizzle adapter và connection pool                                         | Đã triển khai cho Auth và truy vấn đọc phiên theo lô của WebSocket (`SessionRepository`)                                                        |
| API ↔ Binance                        | HTTPS REST và WSS combined stream                                          | Đã triển khai; chỉ qua `MarketDataProvider` và `MarketDataStreamProvider` [[9]](#ref-9)                                                         |
| API → River AI                       | HTTPS REST (`POST ${RIVER_BASE_URL}/chat/completions`, tương thích OpenAI) | Thiết kế Phase 5b (ADR-021); chỉ qua `RiverStrategyExtractor` sau port `StrategyAiExtractor`                                                    |
| Worker → PostgreSQL                  | pg-boss và `LISTEN/NOTIFY`                                                 | Đã triển khai `BacktestJobQueue` (`pg-boss@12.38.2`) và `BacktestProgressBus` (`LISTEN/NOTIFY`) ở Phase 5 (ADR-018)                             |
| Trình duyệt → API Search             | HTTP `/api/search/*` và WebSocket `/api/search/ws`                         | Đã triển khai route, controller và gateway Phase 5; quyền sở hữu lọc theo cookie session [[22]](#ref-22)                                          |

Web gọi API qua module `app/api/`; contract Auth hiện nằm trong `apps/web/app/api/auth.ts`. `AuthConfig` và các schema Market Data được kiểm bằng Zod từ `packages/shared`; kết quả Auth lấy type từ Better Auth client [[3]](#ref-3).

### Endpoint ứng dụng

| Method | Path               | Session       | Response thành công                                                                                  |
| ------ | ------------------ | ------------- | ---------------------------------------------------------------------------------------------------- |
| GET    | `/api/health`      | Không yêu cầu | `{ "status": "ok" }`; không kiểm kết nối DB hoặc Worker                                              |
| GET    | `/api/auth-config` | Không yêu cầu | `{ "google": boolean }`; true khi cả Google client ID và secret có cấu hình, không lộ giá trị secret |

Nguồn: `health.route.ts`, `auth-config.route.ts` và bootstrap API [[2]](#ref-2).

### Endpoint Market Data

Trạng thái: đã triển khai cho vòng REST tải lịch sử, REST polling, WebSocket và Realtime Strategy Signals. Ở vòng WebSocket, hai endpoint `candles` và `summary` **tiếp tục giữ vai trò tải lịch sử ban đầu, đổi pair/timeframe khi tạm dừng hoặc đang trực tiếp, và REST backfill sau mất kết nối hoặc bỏ lỡ dữ liệu (MK-105, MK-109, ADR-009)**; endpoint `signals` trả snapshot tín hiệu và overlay cho từng `(pair, timeframe, strategyId)`. Web gọi ba path này qua `app/api/market-data.ts` [[8]](#ref-8). Kiểu response là contract nến, summary và signal trong Market Data; bảng dưới không định nghĩa lại trường [[9, Contract nến và chuẩn hóa]](#ref-9).

| Method | Path                       | Query                         | Session | Response thành công                                                                                                 |
| ------ | -------------------------- | ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/market-data/candles` | `pair`, `timeframe`; bắt buộc | Yêu cầu | 200, lịch sử nến (`CandleHistory`)                                                                                  |
| GET    | `/api/market-data/summary` | `pair`; bắt buộc              | Yêu cầu | 200, summary (`MarketSummary`, bổ sung trường `dataTime` ở vòng WebSocket đã duyệt ngày 2026-11-23, phục vụ MK-111) |
| GET    | `/api/market-data/signals` | `pair`, `timeframe`, `strategyId` (UUID tùy chọn) | Yêu cầu | 200, snapshot tín hiệu và overlay (`RealtimeSignalSnapshot`); khi không truyền `strategyId` hoặc strategy đã bị xóa, trả kết quả `MA Crossover (built-in)` kèm `fallbackNotice` nếu có |

- `pair` và `timeframe` phải thuộc enum trong `packages/shared` (MK-30, MK-32). Query thiếu, sai giá trị hoặc thừa tham số trả 400.
- Client không gửi số nến. Server quyết định số nến: số nến tối đa trên một chart (MK-33) cộng nến khởi động MA (ADR-004), để client không tăng tải lên provider.
- Response có `Cache-Control: no-store`. API cache dữ liệu ngắn hạn phía server; `dataTime` cho biết thời điểm API nhận dữ liệu, nên response từ cache không đổi contract [[9, Cache và giới hạn request]](#ref-9).
- Middleware dùng chung của router ứng dụng kiểm phiên: gọi `auth.api.getSession` với header của request, đổi bằng `fromNodeHeaders` của `better-auth/node`. Endpoint này của Better Auth yêu cầu header và trả `null` khi không có phiên hợp lệ [[4]](#ref-4). Kiểm phiên chạy trước kiểm query. Request không có phiên hợp lệ nhận 401 `UNAUTHENTICATED` kể cả khi query cũng sai, để người chưa đăng nhập không thấy quy tắc validation.

#### Lỗi Market Data

Body theo envelope của router ứng dụng: `{ "error": { "code": string, "message": string } }`. `message` là thông điệp chung, không có status, URL hoặc payload của provider (MK-39); chi tiết nằm trong log [[9, Observability]](#ref-9).

| Nhóm                                                     | HTTP | `code`                    | Web xử lý                                                                                                |
| -------------------------------------------------------- | ---- | ------------------------- | -------------------------------------------------------------------------------------------------------- |
| Không có phiên hợp lệ                                    | 401  | `UNAUTHENTICATED`         | Chuyển sang màn chặn workspace (MK-40)                                                                   |
| Input không hợp lệ                                       | 400  | `INVALID_QUERY`           | Không xảy ra từ UI; lỗi chung của chart hoặc sidebar kèm thử lại                                         |
| Nguồn dữ liệu không khả dụng hoặc hết timeout            | 503  | `MARKET_DATA_UNAVAILABLE` | Lỗi của chart hoặc sidebar kèm thử lại (MK-12, MK-18), hoặc đồng bộ chưa xong khi đang backfill (MK-127) |
| Dữ liệu nguồn sai, gồm payload upstream không parse được | 502  | `MARKET_DATA_INVALID`     | Lỗi của chart kèm thử lại, không vẽ nến (MK-45)                                                          |
| Lỗi không lường trước                                    | 500  | `INTERNAL_ERROR`          | Lỗi kèm thử lại                                                                                          |

503 cho nguồn không khả dụng, vì đây là tình trạng tạm thời và thử lại có thể thành công. 502 cho dữ liệu nguồn sai, vì upstream đã trả lời nhưng response không dùng được. Web phân nhánh theo `code`, không theo status.

### Endpoint Strategy Library và Composite Builder (thiết kế Phase 4)

Trạng thái: đã triển khai 13 endpoint Strategy và Composite (ADR-016 và Realtime Strategy Signals) trong `apps/api/src/api/routes/strategy.route.ts` và nối với Web tại `apps/web/app/api/strategies.ts` [[14]](#ref-14). Riêng `POST /api/strategies/preview` ở Phase 5 mới chạy bộ trích từ khóa cố định; Phase 5b nâng cấp endpoint này sang River AI (`ADR-021`) hỗ trợ cả nhánh `rule_set` (`ADR-015`), thêm trường `notConverted`, `timeframeAssumed`, `pairsAssumed`, `canSave`, `exitSummary`, `longRules`, cho phép `shortRuleText` là chuỗi rỗng khi không có chiều SHORT, và bổ sung lỗi `502 PREVIEW_INVALID_RESPONSE` cùng `503 PREVIEW_PROVIDER_UNAVAILABLE`. Mọi endpoint dưới đây chạy sau middleware `requireSession` (trả `401 UNAUTHENTICATED` trước khi kiểm input) và cô lập dữ liệu theo `session.user.id` (trả `404 STRATEGY_NOT_FOUND` giống nhau cho item không tồn tại và item của tài khoản khác, SL-28).

| Method | Path                                | Input chính                                                                                                                                                                | Response thành công                                                                                                                                                                                                                                                                                | Lỗi nghiệp vụ chính                                                                                                                                                                                                                                                                      |
| ------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/strategies/preview`           | `StrategyPreviewRequest` (`prompt` theo độ dài mô tả SE-01 hoặc `url` công khai SE-02, SE-45)                                                                              | 200 `StrategyPreviewResponse` gồm rules, `longRules`/`shortRuleText`/`exitSummary`, giả định có nhãn cùng cờ `timeframeAssumed`/`pairsAssumed` (SE-05, SE-38), danh sách `notConverted` (SE-39), `canSave` và `checks` (SE-41 đến SE-43), `definitionJson` (SE-04) và gợi ý tên/tag (SE-10, SE-15) | `400 INVALID_BODY`, `400 URL_NOT_PUBLIC` (SE-53), `422 PREVIEW_UNREADABLE_PAGE` (SE-46), `422 PREVIEW_NO_STRATEGY` (SE-13), `429 RATE_LIMITED` (kèm `X-Retry-After`), `502 PREVIEW_INVALID_RESPONSE` (SE-100), `503 PREVIEW_PROVIDER_UNAVAILABLE` (SE-99), `504 PREVIEW_TIMEOUT` (SE-40) |
| GET    | `/api/strategies`                   | Query tùy chọn `kind` (`all \| strategy \| composite`), `q` (khớp tên hoặc tag không phân biệt hoa thường, SL-03)                                                          | 200 `StrategyListResponse` sắp xếp `updatedAt DESC` (SL-04) kèm tổng số theo loại (SL-02) và `isSignalSource` (SL-10)                                                                                                                                                                              | `400 INVALID_QUERY`                                                                                                                                                                                                                                                                      |
| GET    | `/api/strategies/:id`               | Path `id` (UUID)                                                                                                                                                           | 200 `StrategyLibraryItem` kèm danh sách các run gần nhất của item (SL-05) và `revision`                                                                                                                                                                                                            | `404 STRATEGY_NOT_FOUND` (SL-28, SE-84)                                                                                                                                                                                                                                                  |
| POST   | `/api/strategies`                   | `CreateStrategyInput` (tên SE-07/SE-35, tag SE-94, rules có entry và exit SE-41/SE-42, `executableDefinition`, tùy chọn header `Idempotency-Key` chống tạo trùng SE-32)    | 201 `StrategyLibraryItem` với version khởi tạo (SE-09)                                                                                                                                                                                                                                             | `400 INVALID_BODY`, `409 STRATEGY_NAME_TAKEN` (SE-08), `409 LIBRARY_LIMIT_REACHED` (SL-26, SL-27)                                                                                                                                                                                        |
| PATCH  | `/api/strategies/:id`               | `UpdateStrategyInput` kèm `expectedRevision` (hoặc `expectedVersion`) để khóa lạc quan (SE-49)                                                                             | 200 `StrategyLibraryItem` giữ `id`, tăng patch version (SE-19, SE-47)                                                                                                                                                                                                                              | `400 INVALID_BODY`, `404 STRATEGY_NOT_FOUND` (SE-50, SL-28), `409 STRATEGY_CONFLICT` (SE-49), `409 STRATEGY_NAME_TAKEN` (SE-08)                                                                                                                                                          |
| PATCH  | `/api/strategies/:id/rename`        | `RenameStrategyInput` (`name`, tùy chọn `expectedRevision`)                                                                                                                | 200 `StrategyLibraryItem` đổi tên, giữ nguyên version (SL-06)                                                                                                                                                                                                                                      | `400 INVALID_BODY`, `404 STRATEGY_NOT_FOUND`, `409 STRATEGY_NAME_TAKEN` (SE-08), `409 STRATEGY_CONFLICT`                                                                                                                                                                                 |
| POST   | `/api/strategies/:id/duplicate`     | Path `id`                                                                                                                                                                  | 201 `StrategyLibraryItem` bản sao với tên hậu tố copy (SL-07) và version khởi tạo (SL-20)                                                                                                                                                                                                          | `404 STRATEGY_NOT_FOUND`, `409 LIBRARY_LIMIT_REACHED` (SL-26, SL-27)                                                                                                                                                                                                                     |
| DELETE | `/api/strategies/:id`               | Path `id`                                                                                                                                                                  | 200 `{ "deletedId": string, "undoExpiresAt": string }` (xóa mềm vào cửa sổ Undo SL-19, gỡ `isSignalSource` SL-14, không ảnh hưởng run đang chạy SL-23)                                                                                                                                             | `404 STRATEGY_NOT_FOUND`                                                                                                                                                                                                                                                                 |
| POST   | `/api/strategies/:id/restore`       | Path `id`                                                                                                                                                                  | 200 `StrategyLibraryItem` khôi phục khi còn trong cửa sổ Undo phía server (ADR-016)                                                                                                                                                                                                                | `404 STRATEGY_NOT_FOUND`, `410 RESTORE_WINDOW_EXPIRED` (SL-25), `409 STRATEGY_NAME_TAKEN`, `409 LIBRARY_LIMIT_REACHED`                                                                                                                                                                   |
| POST   | `/api/strategies/:id/signal-source` | Path `id`                                                                                                                                                                  | 200 `StrategyLibraryItem` đặt item làm Realtime signal source duy nhất của tài khoản (SL-10, SL-22)                                                                                                                                                                                                | `404 STRATEGY_NOT_FOUND`                                                                                                                                                                                                                                                                 |
| DELETE | `/api/strategies/signal-source`     | Không có                                                                                                                                                                   | 204 No Content, xóa cờ `isSignalSource` của tài khoản để quay về `MA Crossover (built-in)`                                                                                                                                                                                                         | —                                                                                                                                                                                                                                                                                        |
| POST   | `/api/composites`                   | `CompositeInput` (tối thiểu số block yêu cầu SE-67, block thuộc tập hỗ trợ SE-57, không lặp block SE-92, weight hữu hạn SE-93, tổng weight dương cho Weighted SE-83/BT-66) | 201 `StrategyLibraryItem` loại `composite`, chuẩn hóa tổng weight bằng 1 (BT-66), đặt tên tự động không trùng (SE-69) và version khởi tạo (SE-70)                                                                                                                                                  | `400 INVALID_BODY`, `409 LIBRARY_LIMIT_REACHED` (SL-26, SL-27)                                                                                                                                                                                                                           |
| PATCH  | `/api/composites/:id`               | `CompositeInput` kèm `expectedRevision`                                                                                                                                    | 200 `StrategyLibraryItem` giữ `id` và tên (SE-71, SE-88), tăng patch version (SE-89)                                                                                                                                                                                                               | `400 INVALID_BODY`, `404 STRATEGY_NOT_FOUND` (SE-50), `409 STRATEGY_CONFLICT` (SE-49)                                                                                                                                                                                                    |

**Đồng bộ schema:** Phase 5 đã đồng bộ `expectedRevision`, `isSignalSource`, `executableDefinition` và quy tắc tag (SE-94) trong `packages/shared/src/schemas/strategy.schema.ts`. Phase 5b bổ sung `longRules`, `exitSummary`, `timeframeAssumed`, `pairsAssumed`, `notConverted`, `canSave` và cho phép `shortRuleText` rỗng khi không có chiều SHORT (ADR-021).

### Endpoint Backtest (thiết kế Phase 4)

Trạng thái: đã triển khai toàn bộ 6 endpoint Backtest trong `apps/api/src/api/routes/backtest.route.ts` ở Phase 5 (ADR-017, ADR-018) và nối với Web tại `apps/web/app/api/backtest.ts` [[14]](#ref-14), gồm cả `GET /api/backtests/:id/trades` cho phân trang bảng Trades phía server (BT-30). Mọi endpoint yêu cầu `requireSession`, cô lập theo `session.user.id` (trả `404 RUN_NOT_FOUND` cho run không tồn tại hoặc của người dùng khác, BT-90) và đặt `Cache-Control: no-store`. Không cung cấp endpoint xóa run (BT-87).

| Method | Path                        | Input chính                                                                                                                                                                                                                                       | Response thành công                                                                                                                                                                                                                    | Lỗi nghiệp vụ chính                                                                                                                                                                                   |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/backtests`            | Query tùy chọn `strategyId` (lọc run của một item cho drawer SL-05), `limit`                                                                                                                                                                      | 200 `BacktestRunListResponse` sắp xếp `startedAt DESC` (BT-25); không chứa mảng `trades` hay `equityCurve`                                                                                                                             | `400 INVALID_QUERY`                                                                                                                                                                                   |
| GET    | `/api/backtests/active`     | Không có                                                                                                                                                                                                                                          | 200 `ActiveBacktestResponse` (`{ "run": BacktestRun \| null }`), đọc trạng thái bền mới nhất để phục hồi sau reload (BT-89)                                                                                                            | —                                                                                                                                                                                                     |
| GET    | `/api/backtests/:id`        | Path `id` (UUID)                                                                                                                                                                                                                                  | 200 `BacktestRunDetail` gồm snapshot cấu hình/rules (BT-11, BT-27), `drift` so với Library (BT-28), `engineVersion`, `currentEngineVersion`, khoảng nến đã dùng (BT-91, BT-92), summary metrics và chuỗi chart (`backtest_run_series`) | `404 RUN_NOT_FOUND` (BT-90)                                                                                                                                                                           |
| GET    | `/api/backtests/:id/trades` | Path `id`, query `page` (mặc định 1), `pageSize` (tập kích thước trang BT-30)                                                                                                                                                                     | 200 `{ "items": BacktestTrade[], "page": number, "pageSize": number, "total": number }` đọc có phân trang từ `backtest_trades`                                                                                                         | `400 INVALID_QUERY`, `404 RUN_NOT_FOUND` (BT-90)                                                                                                                                                      |
| POST   | `/api/backtests`            | `CreateBacktestInput` (`pair` BT-01, `timeframe` BT-02, `from`/`to` UTC BT-03/BT-04, vốn BT-05, phí BT-06, slippage BT-07, `strategyId` hoặc cấu hình chưa lưu `unsavedDefinition`/`unsavedRules` BT-14/BT-102, tùy chọn `Idempotency-Key` BT-47) | 201 `BacktestRun` ở trạng thái `running`, đã lưu snapshot bất biến và enqueue job vào `BacktestJobQueue`                                                                                                                               | `400 INVALID_BODY`, `400 CANDLE_LIMIT_EXCEEDED` (BT-77), `404 STRATEGY_NOT_FOUND`, `409 BACKTEST_ALREADY_RUNNING` kèm `{ error, activeRun }` (BT-18, BT-19), `429 RATE_LIMITED` (kèm `X-Retry-After`) |
| POST   | `/api/backtests/:id/cancel` | Path `id`                                                                                                                                                                                                                                         | 200 `BacktestRun` (trạng thái thực tế sau khi chờ Worker dừng: `cancelled`, hoặc `completed`/`failed` nếu run kịp kết thúc trước khi hủy có hiệu lực BT-85)                                                                            | `404 RUN_NOT_FOUND` (BT-90), `504 CANCEL_TIMEOUT` khi quá thời hạn hủy (BT-86)                                                                                                                        |

**Đồng bộ schema:** Phase 5 đã bổ sung `'1d'` vào `backtestTimeframeSchema` (BT-02) cùng `engineVersion`, `currentEngineVersion`, `candleRange` (BT-91, BT-92), `score`, `profitFactor`, `sharpeRatio` (BT-64, ADR-014) trong `packages/shared/src/schemas/backtest.schema.ts`.

### Endpoint Auth đang dùng trong ứng dụng

Body là JSON; tham số trong cột Input là query khi method là GET. Các giới hạn và hành vi người dùng nằm trong Authentication [[1]](#ref-1); cấu hình backend và route của Better Auth quyết định contract HTTP [[4]](#ref-4).

| Method    | Path                                | Input chính                                             | Kết quả hoặc tác động                                                                                |
| --------- | ----------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| GET       | `/api/auth/get-session`             | Cookie nếu có                                           | Session và user, hoặc `null` khi không có phiên hợp lệ                                               |
| POST      | `/api/auth/sign-in/email`           | `email`, `password`, `rememberMe`, `callbackURL`        | Tạo session, trả user/token cùng thông tin redirect; đặt cookie                                      |
| POST      | `/api/auth/sign-up/email`           | `name`, `email`, `password`, `callbackURL`              | Response đăng ký không tiết lộ email đã tồn tại; tài khoản mới cần xác minh email trước khi có phiên |
| POST      | `/api/auth/send-verification-email` | `email`, `callbackURL`                                  | `{ "status": true }`; gửi link nếu phù hợp                                                           |
| GET       | `/api/auth/verify-email`            | `token`, `callbackURL`                                  | Kiểm link, cập nhật xác minh, redirect về callback của Web; giữ phiên tài khoản khác nếu có (SS-06)  |
| POST      | `/api/auth/request-password-reset`  | `email`, `redirectTo`                                   | `{ "status": true, "message": string }` giống nhau cho email có hoặc không có tài khoản (RP-03)      |
| GET       | `/api/auth/reset-password/:token`   | Path token, query `callbackURL`                         | Link trong email; redirect tới form Web kèm `token` hoặc `error=INVALID_TOKEN`, chưa đổi password    |
| POST      | `/api/auth/reset-password`          | `token`, `newPassword`                                  | `{ "status": true }`; đổi password, thu hồi session và các link reset còn lại                        |
| POST      | `/api/auth/sign-in/social`          | `provider: "google"`, `callbackURL`, `errorCallbackURL` | Trả URL và thông tin redirect để trình duyệt mở Google                                               |
| GET, POST | `/api/auth/callback/google`         | Tham số phản hồi OAuth, gồm `code`, `state` hoặc lỗi    | Better Auth hoàn tất OAuth, tạo session khi hợp lệ, redirect về Web                                  |
| POST      | `/api/auth/sign-out`                | Cookie session nếu có                                   | Kết thúc phiên hiện tại và xóa cookie; Web xóa cache sau response thành công                         |

Các endpoint bắt đầu đăng nhập, gửi email và kiểm link không yêu cầu phiên đăng nhập sẵn; token/state và origin vẫn phải hợp lệ. `get-session` cho phép kiểm cả trạng thái chưa đăng nhập. Sign out sử dụng cookie của phiên cần kết thúc. Cookie, các trường token trả bởi thư viện và token trong path của link reset password không được log [[5]](#ref-5).

### Surface HTTP kế thừa từ Better Auth

Mount toàn bộ handler Better Auth cũng đăng ký các route không có UI tương ứng. Cấu hình hiện không khai báo `disabledPaths`; vì vậy bảng endpoint mà Web đang dùng không phải allowlist của API. Các nhóm dưới đây là surface thư viện, không phải tuyên bố các flow Settings đã được xây [[4]](#ref-4).

| Method | Path sau `/api/auth`                                                     | Điều kiện và phạm vi                                                    |
| ------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| POST   | `/get-session`                                                           | Method bổ sung của thư viện; Web hiện dùng GET                          |
| GET    | `/list-sessions`                                                         | Session hợp lệ; liệt kê phiên                                           |
| POST   | `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`          | Session và kiểm tra tương ứng của thư viện; thu hồi phiên               |
| POST   | `/update-user`, `/update-session`                                        | Session; cập nhật trường mà schema thư viện chấp nhận                   |
| POST   | `/change-password`, `/verify-password`                                   | Session và kiểm password; chưa có UI Settings sử dụng                   |
| GET    | `/list-accounts`, `/account-info`                                        | Session; truy cập thông tin provider/account                            |
| POST   | `/link-social`, `/unlink-account`, `/get-access-token`, `/refresh-token` | Kiểm session/provider theo route thư viện; chưa có wrapper Web sử dụng  |
| POST   | `/change-email`, `/delete-user`                                          | Route có đăng ký nhưng chức năng bị chặn bởi cấu hình mặc định chưa bật |
| GET    | `/delete-user/callback`                                                  | Có kiểm cấu hình xóa tài khoản, hiện chưa bật                           |
| GET    | `/ok`, `/error`                                                          | Route tiện ích của thư viện                                             |

Đầu vào/đầu ra của surface kế thừa do schema route Better Auth sở hữu; nguồn route nằm trong `dist/api/index.mjs` và `dist/api/routes/`. `setPassword` là API server-only, không phải endpoint HTTP được đăng ký bằng path. Khi đưa một route kế thừa vào flow sản phẩm, cần xác định contract được ứng dụng sử dụng và kiểm lại cấu hình bảo mật của route đó [[4]](#ref-4).

### Lỗi và header

| Phạm vi                    | Contract                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Better Auth                | Lỗi thông thường có `code`, `message`; Web unwrap kết quả SDK thành `AuthRequestError` với `status`, `code`, `retryAfter`. Lỗi 429 có thể chỉ có `message`, nên `code` là optional                                        |
| Rate limit                 | Status 429; `X-Retry-After` cho thời gian chờ. Wrapper Sign in đọc header này để UI xử lý giới hạn số lần                                                                                                                 |
| Router ứng dụng            | Lỗi Market Data theo [bảng riêng](#lỗi-market-data). Lỗi `AppError` có `{ "error": { "code": string, "message": string } }`; route không tồn tại trả 404 với `NOT_FOUND`; lỗi không xác định trả 500 với `INTERNAL_ERROR` |
| Kiểm session của workspace | Request lỗi được Web chuyển thành trạng thái lỗi route 503; `null` được chuyển thành 401. Đây là status nội bộ của router Web, không phải khẳng định endpoint `get-session` luôn trả HTTP 401/503                         |

Header chung do middleware API đặt; các thuộc tính cookie, origin, cache và reverse proxy được mô tả trong Security [[5]](#ref-5). Error envelope của Express không được áp đặt lên response Better Auth vì handler Auth xử lý request riêng [[2]](#ref-2).

## Realtime và job contracts

API khởi động `WebSocketServer` cho Market Data qua `attachMarketDataWs` trong `apps/api/src/index.ts`; tùy chọn `ws: true` của Vite cho phép proxy chuyển tiếp WebSocket cùng origin trong development [[2]](#ref-2) [[6]](#ref-6). Mục [Kênh WebSocket Market Data](#kênh-websocket-market-data) dưới đây mô tả contract đã triển khai của vòng WebSocket (ADR-009 đến ADR-011).

HTTP response, event realtime và payload job là ba contract tách biệt; Phase 5 đã triển khai đầy đủ ba lớp contract cho Backtest (`BacktestJobQueue`, `BacktestProgressBus`, `/api/backtests/ws` và job consumer trong `apps/worker`, ADR-018, ADR-019) [[7]](#ref-7) [[13]](#ref-13).

### Kênh WebSocket tiến độ Backtest (thiết kế Phase 4)

Trạng thái: đã triển khai trong `apps/api/src/api/ws/backtest.ws.ts` ở Phase 5 (ADR-019). Kênh này tách biệt với `/api/market-data/ws` để mọi tab workspace (Strategy, Library, Backtest) nhận tiến độ và thông báo kết thúc run (BT-12, BT-16, BT-88) mà không mở kết nối Market Data.

- **Endpoint và bắt tay:** `GET /api/backtests/ws` (`Upgrade: websocket`), tái sử dụng toàn bộ kiểm tra lúc upgrade và cưỡng chế thu hồi phiên của ADR-010 (kiểm `Origin` khớp `BETTER_AUTH_URL`, bắt buộc `WSS` trên production, xác thực cookie phiên qua `auth.api.getSession`, thu hồi phiên qua hook + kiểm tra theo lô `4401`). Giới hạn kết nối mỗi tài khoản dùng bộ đếm riêng `WS_BACKTEST_MAX_CONNECTIONS_PER_USER` (cùng giá trị mặc định với `WS_MAX_CONNECTIONS_PER_USER`, tách độc lập khỏi `/api/market-data/ws` để người dùng mở nhiều tab Realtime vẫn mở được tab Backtest mà không cạn quota lẫn nhau; agent đề xuất theo ủy quyền của product owner; vượt ngưỡng trả `CONNECTION_LIMIT_EXCEEDED` và đóng `4429`).
- **Hướng truyền:** Chỉ server đẩy sự kiện thuộc chính `session.user.id` xuống client (client không cần gửi `subscribe`); mọi khung client gửi lên ngoài ping giao thức đều trả `error` `UNSUPPORTED_MESSAGE`.
- **Thông điệp Server → Client** (Zod strict trong `packages/shared`):

| `type`               | Payload chính                                                                                      | Ý nghĩa và driver                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `backtest_progress`  | `{ "type": "backtest_progress", "runId": string, "progressPercent": number, "updatedAt": string }` | Cập nhật phần trăm đơn điệu tối đa 1 lần mỗi giây tới mọi tab của người dùng (BT-83, BT-84, BT-88) |
| `backtest_completed` | `{ "type": "backtest_completed", "run": BacktestRun }`                                             | Báo run hoàn tất để cập nhật danh sách, chip và hiện toast kèm **View run** (BT-16, BT-112)        |
| `backtest_failed`    | `{ "type": "backtest_failed", "run": BacktestRun }`                                                | Báo run lỗi kèm `failureReason` để hiện toast (BT-16, BT-78, BT-79, BT-81, BT-97, BT-107)          |
| `backtest_cancelled` | `{ "type": "backtest_cancelled", "run": BacktestRun }`                                             | Báo run đã hủy sạch (BT-20, BT-22)                                                                 |
| `heartbeat`          | `{ "type": "heartbeat", "serverTime": number }`                                                    | Giữ kết nối sống qua reverse proxy                                                                 |

Mã đóng kết nối dùng cùng bộ quy ước với Market Data (`1000`, `1001`, `1006`, `4401`, `4429`, `4008`). Khi socket mở lại sau `1001` hoặc `1006`, Web gọi `GET /api/backtests/active` để đồng bộ lại trạng thái mới nhất (BT-89).

### Cổng hàng đợi và bus tiến độ (thiết kế Phase 4)

Để dịch vụ nghiệp vụ không phụ thuộc trực tiếp vào `pg-boss` hay PostgreSQL `LISTEN/NOTIFY` và sẵn sàng đổi sang Redis (`BullMQ` + Pub/Sub) khi Discovery mở rộng, Phase 4 định nghĩa hai interface trong `apps/api` và `apps/worker` (ADR-018) [[13]](#ref-13):

- **`BacktestJobQueue`:**
  - `enqueue(payload: BacktestJobPayload): Promise<{ jobId: string }>` (đã triển khai ở `apps/api` dùng `pg-boss`).
  - `consume(handler: (job: BacktestJobPayload) => Promise<void>, options: { concurrency: number }): Promise<void>` (chạy ở `apps/worker`).
  - `BacktestJobPayload` (Zod strict): `{ runId: string, userId: string, origin: 'manual', enqueuedAt: string }`. Payload chỉ mang `runId` gọn nhẹ; Worker đọc toàn bộ snapshot cấu hình và `executableDefinition` từ bảng `backtest_runs` để bảo đảm nguồn sự thật duy nhất và tránh giới hạn kích thước payload.
- **`BacktestProgressBus`:**
  - `publish(event: BacktestBusEvent): Promise<void>` (Worker phát `progress`, `completed`, `failed`, `cancelled`; API phát `cancel_requested`).
  - `subscribe(onEvent: (event: BacktestBusEvent) => void): Promise<() => Promise<void>>`.
  - Adapter Phase 5 (`PgNotifyBacktestProgressBus`) dùng kênh PostgreSQL `NOTIFY backtest_events` với payload JSON nhỏ hơn 1 KB (xa giới hạn 8.000 byte của PostgreSQL `NOTIFY`, chỉ mang metadata sự kiện thay vì danh sách trades hay equity curve).

### Trường log observability cho Backtest (thiết kế Phase 4)

Mọi log của API, `BacktestJobQueue`, Worker và `worker_threads` dùng `pino` dạng JSON có cấu trúc, không chứa cookie, token, mật khẩu hay nội dung trang web tải từ URL import:

| Trường                                                         | Bắt buộc tại                            | Ý nghĩa                                                                                                                                                                                                            |
| -------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `event`                                                        | Mọi điểm log                            | Tên sự kiện cố định (`backtest.enqueued`, `backtest.started`, `backtest.candles_loaded`, `backtest.completed`, `backtest.failed`, `backtest.cancelled`, `backtest.cancel_requested`, `backtest.worker_terminated`) |
| `runId`, `userId`, `jobId`                                     | API và Worker                           | Khóa tương quan xuyên tiến trình từ request HTTP tới `worker_threads`                                                                                                                                              |
| `pair`, `timeframe`, `strategyKind`, `engineVersion`           | `started`, `completed`, `failed`        | Ngữ cảnh tái lập và phân tích hiệu năng (BT-91)                                                                                                                                                                    |
| `candleCount`, `missingCandleCount`                            | `candles_loaded`, `completed`, `failed` | Theo dõi tải dữ liệu và chẩn đoán lỗi thiếu nến (BT-77, BT-79, BT-80)                                                                                                                                              |
| `queueWaitMs`, `candleFetchMs`, `workerThreadMs`, `durationMs` | `completed`, `failed`, `cancelled`      | Tách thời gian chờ hàng đợi, thời gian tải nến, thời gian tính thuần engine (QA-18) và tổng thời gian chạy                                                                                                         |
| `status`, `failureCode`                                        | `completed`, `failed`, `cancelled`      | Theo dõi tỷ lệ lỗi theo nhóm (QA-07)                                                                                                                                                                               |

Với lời gọi trích xuất AI của `POST /api/strategies/preview` (Phase 5b, ADR-021), log `pino` ghi `event` (`strategy.preview_ai`), `userId`, `inputMode`, `model`, `promptVersion`, `durationMs`, `tokenUsage`, `strategyKind`, `notConvertedCount` và `outcome`; không ghi `RIVER_API_KEY`, nguyên văn prompt hay văn bản trang web tải từ URL.

### Kênh WebSocket Market Data

Trạng thái: đã triển khai. Mọi schema thông điệp được định nghĩa bằng Zod strict trong `packages/shared` để API và Web dùng chung một nguồn contract.

#### Kết nối và bắt tay (HTTP Upgrade)

- **Endpoint:** `GET /api/market-data/ws` (nâng cấp `Upgrade: websocket`), cùng origin với Web (`wss://` bắt buộc trên môi trường production theo yêu cầu kết nối mã hóa MK-120; `ws://` trên development/test).
- **Xác thực và kiểm tra lúc upgrade:** chạy trước khi hoàn tất nâng cấp giao thức, theo thứ tự:
  1. Kiểm `Origin` khớp chính xác với origin của `BETTER_AUTH_URL` (MK-119). Thiếu hoặc sai `Origin` trả `HTTP/1.1 403 Forbidden` và đóng socket (0 khung WebSocket).
  2. Trên môi trường production, từ chối yêu cầu không đi qua TLS (MK-120) bằng `HTTP/1.1 403 Forbidden`.
  3. Kiểm phiên từ cookie qua `auth.api.getSession({ headers: fromNodeHeaders(req.headers) })` (ADR-010). Không có phiên hợp lệ trả `HTTP/1.1 401 Unauthorized` và đóng socket (0 khung dữ liệu, MK-118).
- **Giới hạn kết nối mỗi tài khoản (MK-142):** Sau khi xác thực hợp lệ, nếu số kết nối WebSocket đang mở của tài khoản đạt ngưỡng cấu hình trong [Security](23-security.md#quyết-định), server gửi ngay một khung `error` với mã `CONNECTION_LIMIT_EXCEEDED` và đóng socket bằng mã `4429` (không chấp nhận subscribe và không gửi dữ liệu thị trường). Cách này cho phép trình duyệt phân biệt giới hạn tab với lỗi mạng (mã `1006`) để hiển thị cảnh báo và dừng tự kết nối lại.

#### Thông điệp Client → Server

Mọi khung vượt kích thước tối đa quy định trong [Security](23-security.md#quyết-định) hoặc không phải JSON hợp lệ theo schema strict đều bị từ chối.

| `type`        | Payload chính                                            | Ý nghĩa và kiểm tra                                                                                                                                                                                                                                                                          |
| ------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subscribe`   | `{ "type": "subscribe", "channels": MarketChannel[] }`   | Đăng ký bổ sung một hoặc nhiều kênh. Mỗi `MarketChannel` là `{ "kind": "kline", "pair": MarketPair, "timeframe": MarketTimeframe }`, `{ "kind": "summary", "pair": MarketPair }` hoặc `{ "kind": "signal", "pair": MarketPair, "timeframe": MarketTimeframe, "strategyId": string \| null }`. Tổng kênh hoạt động trên một kết nối chịu giới hạn số kênh trong [Security](23-security.md#quyết-định) |
| `unsubscribe` | `{ "type": "unsubscribe", "channels": MarketChannel[] }` | Hủy đăng ký các kênh không còn dùng (đổi timeframe một chart, ẩn chart hoặc đổi pair; MK-96, MK-97)                                                                                                                                                                                          |

Tốc độ thông điệp đến từ mỗi kết nối chịu giới hạn tốc độ quy định trong [Security](23-security.md#quyết-định) [[5]](#ref-5).

#### Thông điệp Server → Client

| `type`         | Payload chính                                                                                                                         | Ý nghĩa và driver                                                                                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `subscribed`   | `{ "type": "subscribed", "channels": MarketChannel[] }`                                                                               | Xác nhận danh sách kênh hiện đang hoạt động của kết nối sau `subscribe`                                                                                                                                                                                                                                                                    |
| `unsubscribed` | `{ "type": "unsubscribed", "channels": MarketChannel[] }`                                                                             | Xác nhận danh sách kênh còn lại sau `unsubscribe`                                                                                                                                                                                                                                                                                          |
| `candle`       | `{ "type": "candle", "pair": MarketPair, "timeframe": MarketTimeframe, "candle": Candle, "dataTime": number, "sourceTime"?: number }` | Cập nhật nến đang mở hoặc chốt nến đã đóng; tái sử dụng `candleSchema` của REST [[9, Nến]](#ref-9). `dataTime` là mốc nhận tại API (MK-27, MK-111, QA-05); `sourceTime` là mốc sự kiện của nguồn nếu có, chỉ dùng đo độ trễ và log (QA-14, MK-140)                                                                                         |
| `summary`      | `{ "type": "summary", "summary": MarketSummary, "sourceTime"?: number }`                                                              | Cập nhật giá gần nhất và thay đổi 24 giờ cho sidebar; tái sử dụng `marketSummarySchema` có `dataTime` (MK-94, MK-111)                                                                                                                                                                                                                      |
| `signal`       | `{ "type": "signal", "signal": RealtimeSignalSnapshot }`                                                                              | Cập nhật tín hiệu `BUY`/`SELL`/`HOLD` mới nhất, marker trên nến đã đóng (kèm `explanation` và `indicators` tùy chọn), `latestExplanation`/`latestIndicators` tùy chọn và chuỗi overlay do `RealtimeSignalService` gọi từ `StrategyPlugin` khi nhận nến trực tiếp |
| `heartbeat`    | `{ "type": "heartbeat", "serverTime": number }`                                                                                       | Tín hiệu sống ứng dụng gửi định kỳ khi luồng upstream khỏe (nhịp gửi quy định trong [Chuyển giao lịch sử sang trực tiếp, reconnect và REST backfill](10-market-data.md#chuyển-giao-lịch-sử-sang-trực-tiếp-reconnect-và-rest-backfill)); Web dùng để đặt lại bộ đếm dữ liệu cũ (MK-98, MK-99), không thay đổi `dataTime` hiển thị của chart |
| `status`       | `{ "type": "status", "upstream": "available" \| "unavailable", "resyncRequired": boolean, "serverTime": number }`                     | Báo trạng thái nguồn dữ liệu phía sau API. `unavailable` chuyển UI sang cảnh báo nguồn tạm thời không khả dụng (MK-130, MK-39); `available` kèm `resyncRequired: true` kích hoạt Web vào trạng thái đang đồng bộ và chạy REST backfill (MK-104 đến MK-106, QA-06)                                                                          |
| `error`        | `{ "type": "error", "code": WsErrorCode, "message": string }`                                                                         | Lỗi giao thức hoặc giới hạn tài nguyên, dùng thông điệp chung không lộ chi tiết kỹ thuật (MK-39). `WsErrorCode` gồm: `INVALID_MESSAGE`, `SUBSCRIPTION_LIMIT_EXCEEDED`, `RATE_LIMITED`, `CONNECTION_LIMIT_EXCEEDED`                                                                                                                         |

#### Mã đóng kết nối (Close Codes)

| Close Code | Ý nghĩa                                                                                                                                   | Hành vi phía Web                                                                                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1000`     | Đóng chủ động (tạm dừng cập nhật trực tiếp hoặc rời trang Realtime)                                                                       | Giữ trạng thái tạm dừng (MK-108) hoặc giải phóng tài nguyên; không tự kết nối lại                                                                                                                           |
| `1001`     | Server đang shutdown                                                                                                                      | Giữ dữ liệu gần nhất, báo mất kết nối và tự kết nối lại theo backoff (MK-100, MK-101, MK-122)                                                                                                               |
| `1006`     | Rớt mạng đột ngột hoặc bị từ chối ở bước HTTP upgrade                                                                                     | Nếu xảy ra khi đang mở kết nối, kiểm lại phiên qua `get-session`/revalidation để phát hiện từ chối `401` (MK-118, MK-40); nếu phiên còn hiệu lực thì tự kết nối lại theo backoff có jitter (MK-101, MK-122) |
| `4401`     | Phiên hết hạn hoặc bị thu hồi trong lúc kết nối đang mở                                                                                   | Dừng cập nhật và dừng tự kết nối lại trong thời hạn cưỡng chế (MK-121); gọi `revalidate()` mở màn chặn đăng nhập (MK-40, MK-129)                                                                            |
| `4429`     | Vượt giới hạn số tab đồng thời (MK-142) hoặc vượt giới hạn tốc độ thông điệp                                                              | Dừng tự kết nối lại; hiển thị cảnh báo vượt giới hạn tab đồng thời khi nhận `CONNECTION_LIMIT_EXCEEDED` hoặc cảnh báo vượt giới hạn tốc độ thao tác khi nhận `RATE_LIMITED`, giữ dữ liệu đã tải             |
| `4008`     | `SLOW_CONSUMER` — bộ đệm gửi phía server vượt ngưỡng (quyết định chuyển giao ADR-011, ngưỡng trong [Security](23-security.md#quyết-định)) | Tự kết nối lại và chạy đồng bộ bù nến qua REST (MK-104, MK-105)                                                                                                                                             |

## Search HTTP và WebSocket (Phase 5)

Trạng thái: đã triển khai ở Phase 5 trong `search.route.ts`, `search.controller.ts` và `search.ws.ts` [[22]](#ref-22).
Agent chốt contract theo ủy quyền của product owner, với trade-off trong ADR-026 [[13]](#ref-13).
Lifecycle và persistence sở hữu chuyển trạng thái, snapshot và retention [[16]](#ref-16) [[17]](#ref-17).
Wire schemas là Zod strict trong `packages/shared`, không phải kiểu TypeScript thuần [[18]](#ref-18).
Report hội tụ Phase 5 đạt `passed: true` trên một host Windows với candle stub cục bộ (`QA-23 p95 1.661,43 ms`, `QA-25 p95 1.048,95 ms`) [[21]](#ref-21).

### Kiểu dữ liệu và snapshot đọc

`configuration` dùng nguyên SearchConfiguration, gồm seed cụ thể và method `domain_guided` [[18]](#ref-18).
`EvaluationContext` gồm `pair`, `timeframe`, `from`, `to`, `capitalUsd`, `feePercent`, `slippageBps`.
Các trường và validation UTC dùng cấu hình Backtest, bỏ trường chọn strategy [[14]](#ref-14).
Server không nhận owner, kết quả, version thực thi hoặc đường dẫn candle tùy ý từ client.

| Kiểu wire          | Trường và ý nghĩa                                                                                                                                                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scalar             | ID là UUID. Thời điểm là ISO-8601 UTC. Revision, counter và domain count là decimal string không âm                                                                                                                                                                                                                                                      |
| Ngoại lệ scalar    | Seed, sequence, topK, page limit, warm-up và metrics là JSON number hữu hạn. Sequence là số nguyên an toàn                                                                                                                                                                                                                                               |
| SearchSession      | `id`, `retryOfSessionId: UUID\|null`, `status`, `activity`, `commandRevision`, `eventRevision`, `configuration`, `evaluation`, `input`, `progress`, `best: CandidateSummary\|null`, `stopReasons`, `failure: Failure\|null`, `retryInputMode`, `createdAt`, `endedAt: timestamp\|null`, `expiresAt: timestamp\|null`, `pausedExpiresAt: timestamp\|null` |
| Status và activity | Status: `running\|pausing\|paused\|completed\|stopped\|failed`. Activity: `loading_input\|waiting_for_capacity\|recovering\|null`. Activity khác null chỉ có khi running hoặc pausing                                                                                                                                                                    |
| Progress           | `emitted`, `acceptedSequence`, `evaluated`, `failed`, `reserved`, `rounds`, `roundAdmitted`, `roundApplied`, `stagnantRounds`, `activeMs`, `avgJobDurationMs: number\|null`, `runningCandidates: {id, sequence, name}[]`, `asOf`. `avgJobDurationMs` tính trung bình thời gian các attempt `completed` (DI-131); `runningCandidates` lấy các candidate có attempt đang `running` theo thứ tự sinh khi phiên `running` hoặc `pausing` (DI-132) |
| Input              | `state: loading\|ready\|failed`, `mode: initial\|retained_snapshot\|reload_input`, `snapshotId`, `domainSize`, `excludedCount`, `requiredWarmupBars`, `versions`, `candle`                                                                                                                                                                               |
| Versions           | `generatorId`, `generatorVersion`, `strategyVersions`, `engineVersion`, `scoreVersion`, `buildDigest`. Mọi giá trị cố định khi Reserve Start được chấp nhận, kể cả lúc loading. Không tạo version giả                                                                                                                                                    |
| Candle             | Null trước publish. Khi ready: `digest`, `format`, `count`, `warmupCount`, `firstOpenTimeMs`, `lastOpenTimeMs`. Units và format thuộc persistence                                                                                                                                                                                                        |
| CandidateSummary   | `id`, `sessionId`, `sequence`, `name`, `score`, `netReturnPercent`, `maxDrawdownPercent`, `winRatePercent`, `profitFactor: number\|null`, `sharpeRatio: number\|null`, `totalTrades`, `fewTrades`. Tên là nhãn snapshot; `profitFactor` và `sharpeRatio` trích từ `metrics_json` (DI-133), trả `null` khi không xác định |
| CandidateDetail    | `id`, `sessionId`, `sequence`, `identity`, `definition`, `state`, `metrics: CandidateSummary\|null`, `failure: Failure\|null`, `acceptedAt: timestamp\|null`, `inTopK`, `eventRevision`, `expiresAt`                                                                                                                                                     |
| Failure            | `{code: string, message: string}` theo danh sách mã miền của shared schema, không chứa lỗi hạ tầng thô                                                                                                                                                                                                                                                   |
| Page<T>            | `{items: T[], nextCursor: string\|null, asOf: timestamp}`. Trang thuộc một phiên thêm `sessionId`, `eventRevision`                                                                                                                                                                                                                                       |

Counter lấy từ ledger đã commit, không suy ra từ timer UI.
`domainSize` và `excludedCount` là decimal string không âm. Các trường này đã cố định khi Reserve Start thành công, kể cả lúc loading.
`input.mode` lấy từ input_mode bền của phiên. Tên candidate lấy từ name_snapshot bền.
`asOf` là thời điểm DB tính clock. Nội suy ở Web chỉ phục vụ hiển thị.
`stopReasons` nhận `candidates|time|stagnant_rounds|domain_exhausted|safety_cap`, theo thứ tự banner trong UC.
`retryInputMode` là `retained_snapshot|reload_input|null`, null khi Retry không hợp lệ.
Metrics success dùng kết quả Backtest. Candidate lỗi không có metrics giả.
Kiểu và trạng thái ledger tương ứng thuộc persistence [[17]](#ref-17).

Mỗi response đọc session, Best, membership và dữ liệu trang trong cùng snapshot DB.
Response trả eventRevision của snapshot đó.
Leaderboard, candidate và audit nhận `atEventRevision` bắt buộc khi ghép với detail đã tải.
Khác revision hiện tại trả `409 SNAPSHOT_CHANGED` cùng currentSession, không trả trang dữ liệu.
Server không giữ snapshot lịch sử theo revision.
Web đọc lại detail và trang, rồi chỉ ghép dữ liệu cùng revision.
Web bỏ response có revision thấp hơn revision đã áp dụng cho cùng session ID.
History và notification có snapshot trang riêng, không dùng revision chung giữa nhiều phiên.

### Preflight, Start, Retry và control

Preflight đáp ứng số candidate sau loại trùng và seed hiển thị trước Start (DI-62, DI-64) [[15]](#ref-15).
Preflight chỉ tính miền hữu hạn, không tải candle hoặc tạo session.
Web hiển thị seed, số hợp lệ, số loại và warm-up trước khi cho Start.
Seed optional chỉ ở preflight. Server sinh seed nếu thiếu rồi trả configuration đã chuẩn hóa.
Web giữ seed đó khi sửa cấu hình, trừ khi người dùng yêu cầu seed mới.

| Method và path                                | Input                                                                                                  | Response thành công                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/search/preflight`                  | `{configuration: SearchConfiguration với seed optional, evaluation: EvaluationContext}`                | `200 {configuration, evaluation, domainSize, excludedCount, requiredWarmupBars, versions, preflightDigest}`                 |
| `POST /api/search/sessions`                   | Header `Idempotency-Key`, body `{configuration, evaluation, preflightDigest}`                          | `201 {session: SearchSession, operationKey, replayed: false}` sau reservation bền                                           |
| `GET /api/search/sessions/active`             | Không body                                                                                             | `200 {session: SearchSession\|null, asOf}`. Null nghĩa là không có phiên hoạt động                                          |
| `GET /api/search/sessions`                    | `limit`, `cursor?`                                                                                     | `200 Page<SearchSession>`, lịch sử chưa hết hạn của owner                                                                   |
| `GET /api/search/sessions/:sessionId`         | `sort?`, `limit?`, `candidateId?`                                                                      | `200 {session: SearchSession, leaderboard: Page<CandidateSummary>, candidate: CandidateDetail\|null, asOf}` từ một snapshot |
| `POST /api/search/sessions/:sessionId/pause`  | `{expectedCommandRevision}`                                                                            | `200 {session}` sau commit Pausing, không xác nhận Paused trước drain                                                       |
| `POST /api/search/sessions/:sessionId/resume` | `{expectedCommandRevision}`                                                                            | `200 {session}` sau commit Running                                                                                          |
| `POST /api/search/sessions/:sessionId/stop`   | `{expectedCommandRevision}`                                                                            | `200 {session}` sau commit Stopped. Phiên terminal trả trạng thái hiện tại                                                  |
| `POST /api/search/sessions/:sessionId/retry`  | Header `Idempotency-Key`, body `{expectedCommandRevision, inputMode: retained_snapshot\|reload_input}` | `201 {session, operationKey, replayed: false}`, ID mới, counters zero, liên kết nguồn                                       |

preflightDigest là SHA-256 của configuration/evaluation chuẩn hóa, kích thước miền và phiên bản cụ thể.
Server tính lại trước reservation. Khác digest trả `409 PREFLIGHT_CHANGED` với preflight mới.
Web hiển thị lại trước khi Start, không âm thầm đổi seed hoặc version.
Đây là quyết định kỹ thuật theo ủy quyền để cấu hình được giữ khớp preview.
Start kiểm validation và giới hạn UC, không tin số miền client gửi.
Reserve Start lưu version manifest cụ thể đã kiểm từ preflight, gồm build và artifact digests.
Deploy thay đổi trước reservation làm preflight mismatch, không đổi version ngầm.
Start trả sau reservation, không chờ tải candle. Lỗi loading tạo Failed có settings cố định [[17]](#ref-17).

Retry chỉ nhận nguồn Failed còn quyền truy cập.
`retained_snapshot` chỉ hợp lệ khi nguồn có input ready, giữ cùng snapshot, seed và phiên bản.
`reload_input` chỉ hợp lệ khi nguồn lỗi trước publish input, nên chưa có bộ nến hợp lệ để giữ.
Reload giữ settings, seed và version manifest nguồn, chỉ tải lại candle rồi publish candle digest mới.
Reload không được chọn manifest của deploy hiện tại. Artifact nguồn không còn trả REPLAY_UNAVAILABLE.
Detail trả retryInputMode để Web chọn đúng đường.
Web phải báo rõ reload không bảo đảm cùng bộ nến, không mô tả như replay input cũ.
Mode sai trả `409 RETRY_INPUT_MODE_MISMATCH` cùng mode hợp lệ.
Input đã ready nhưng hết hạn hoặc artifact cũ không còn thì không tự chuyển sang reload.
Hết hạn trả unavailable. Artifact không thể chạy trả `409 REPLAY_UNAVAILABLE`, yêu cầu cấu hình phiên mới.
Hai đường input giữ quyết định snapshot của ADR-025 [[13]](#ref-13).

Start/Retry dùng key UUID do Web sinh một lần cho mỗi thao tác người dùng.
Owner và key xác định operation. Request digest gồm method, route và body chuẩn hóa.
Server kiểm operation đã giữ trước preflight, trạng thái nguồn hoặc giới hạn phiên hoạt động.
Cùng key/digest trả `200` cùng ID phiên, trạng thái hiện tại và `replayed: true`.
Khác digest trả `409 OPERATION_KEY_REUSED`, không ghi đè operation.
Key expired trả `404 SEARCH_UNAVAILABLE`, không tạo phiên mới kể cả sau cleanup.
Chỉ reservation thành công giữ operation. Lỗi validation không tiêu thụ key.
Timeout sau commit phải gửi lại đúng key và body, không sinh key mới để thử mạng.

Control không dùng operation key. expectedCommandRevision lấy từ response đã xác nhận.
Revision lệnh chỉ tăng khi control hoặc trạng thái thay đổi, không tăng vì progress.
Revision sai hoặc cạnh không hợp lệ trả `409 STALE_COMMAND` với currentSession.
Ngoại lệ Stop trên phiên terminal luôn trả `200`, không tăng revision hoặc tạo notification.
Sau timeout control, Web khóa control và đọc detail trước thao tác tiếp.
Pause/Resume gửi lại có thể nhận conflict dù lần đầu đã commit.
Server kiểm deadline dưới khóa trước control, gồm chuyển Paused hết hạn sang Failed [[16]](#ref-16).

### Leaderboard, candidate và hành động

Leaderboard chọn Top-K theo Score trước rồi display sort, giữ tie-break và zero-trade exclusion (DI-91–DI-97) [[15]](#ref-15).
Sort nhận `score|netReturnPercent|winRatePercent|maxDrawdownPercent`, mặc định score.
Chiều sort theo UC. Client không tự đảo chiều để thay nghĩa ranking.
Candidate giữ ID khi rời Top-K, cho tới expiry.

| Method và path                                                        | Input                                          | Response thành công                                                                                                                                              |
| --------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/search/sessions/:sessionId/leaderboard`                     | `sort?`, `limit`, `cursor?`, `atEventRevision` | `200 Page<CandidateSummary>`, thêm `topK`, `sort`                                                                                                                |
| `GET /api/search/sessions/:sessionId/candidates/:candidateId`         | `atEventRevision`                              | `200 {candidate: CandidateDetail, eventRevision, asOf}`                                                                                                          |
| `POST /api/search/sessions/:sessionId/candidates/:candidateId/retest` | `{}`                                           | `200 {sourceSessionId, sourceCandidateId, strategyName, rules, libraryMatch, definition, evaluation, versions, candleDigest, warningCode: SEARCH_RANGE_OVERLAP}` |
| `POST /api/search/sessions/:sessionId/candidates/:candidateId/save`   | `{name}` theo schema Library                   | `201 {strategy}` theo response tạo Library hiện có                                                                                                               |
| `GET /api/search/notifications`                                       | `limit`, `cursor?`, `unreadOnly?: boolean`     | `200 Page<SearchNotification>`                                                                                                                                   |
| `POST /api/search/notifications/:eventId/read`                        | `{}`                                           | `200 {notification}` với readAt bền. Gửi lại giữ readAt                                                                                                          |
| `GET /api/search/sessions/:sessionId/audit`                           | `limit`, `cursor?`, `atEventRevision`          | `200 {manifest, candidates: Page<AuditCandidate>}`                                                                                                               |
| `GET /api/search/sessions/:sessionId/candles`                         | Không body                                     | `200 application/octet-stream`, attachment chứa nguyên byte format snapshot, header `X-Candle-Digest`                                                            |

Detail bundle luôn chứa trang đầu Leaderboard, không cần atEventRevision.
candidateId optional cho phép đọc candidate đang mở trong cùng bundle.
Web dùng bundle để đồng bộ hữu hạn sau SNAPSHOT_CHANGED, không lặp hai request có thể lệch revision mãi.
Mọi ID trong bundle vẫn kiểm owner/expiry. CandidateId không hợp lệ làm cả request trả unavailable.
Trang tiếp theo vẫn dùng revision và có thể phải bắt đầu lại nếu phiên đổi.

Re-test không tạo run. Web điền Backtest draft rồi chờ người dùng xác nhận Run.
Draft giữ definition, pair, timeframe, ngày, vốn, phí và slippage của nguồn.
Web giữ source IDs và cảnh báo overlap khi người dùng sửa ngày kiểm chứng.
Response Re-test thêm `strategyName`, `rules: string[]` và `libraryMatch: {strategyId, version}|null`.
Rules hợp lệ sinh từ definition nguồn, không chứa nhãn placeholder.
`libraryMatch.version` là semver của version Library đã lưu, lấy từ `strategyLibraryItemSchema.shape.version`; không phải nhãn candidate và không phải số đo engine.
Library match chỉ có khi tên và canonical executable definition cùng khớp một item còn hiệu lực của owner.
Nếu nhiều item khớp, chọn ID tăng dần để kết quả ổn định.
Không match thì draft dùng strategyId null, unsavedDefinition và unsavedRules, giữ nguyên tên nguồn (DI-40, DI-41).
Save đọc definition bất biến dưới quyền owner rồi sao chép sang Library trong transaction.
Save không nhận definition trong body và không tạo FK Library vào Search.
Lỗi tên, quota và lưu trùng dùng lỗi Library hiện có, không tạo quy tắc Library mới.
Save/Re-test yêu cầu accepted success. Chưa accepted hoặc lỗi trả `409 CANDIDATE_NOT_READY`.
Hai action không yêu cầu revision membership, vì ranking mới không thay candidate đã chọn.
Action kiểm lại owner/expiry trước đọc hoặc commit, không tin detail đã tải.

SearchNotification gồm `eventId`, `sessionId`, `terminalStatus`, `eventRevision`, `createdAt`, `readAt`, `href`.
href là route nội bộ Discovery do server tạo từ sessionId, không nhận redirect URL từ client.
Notification là hàng bền duy nhất của terminal session, không phải một hàng cho mỗi lần WS giao.
Web dùng eventId khử toast trùng. Sau offline vẫn đọc được notification chưa đọc.
Notification hết quyền đọc cùng session, không trả link tới dữ liệu hết hạn.

Manifest gồm configuration, evaluation, seed, versions, candle identity, domain counts và session snapshot.
Manifest ghi input.state, input.mode, giới hạn replay và snapshot revision.
AuditCandidate gồm `id`, `sequence`, `identity`, `definition`, `state`, `metrics`, `failure`.
AuditCandidate thêm `attempts: Page<Attempt>`, chỉ chứa trang đầu các lần thử đã giữ của candidate.
Trang đầu dùng limit của request audit. Trang tiếp theo đọc endpoint attempt theo candidate ID.
Mỗi attempt gồm `attemptNo`, `state`, `retryKind`, `retryAt`, `startedAt`, `completedAt`, `outcome`, `failure`.
Attempt dùng keyset attemptNo tăng, cursor có chữ ký và atEventRevision như trang candidate.
Recovery có thể đặt lại bộ đếm liên tiếp sau acceptance khác, nên không giả định mọi attempts vừa một trang.
Audit exporter phải đọc hết trang attempts của mỗi candidate trước khi hoàn tất export.
Audit gồm ledger đã thử trong snapshot, không chỉ Top-K, không chứa trades đầy đủ.
Export lúc running có thể gặp SNAPSHOT_CHANGED. Web bắt đầu lại hoặc chờ terminal để tải ổn định.
Candles chỉ có khi input ready và còn quyền. Chưa ready trả `409 INPUT_NOT_READY`.
Download không gọi provider để thay nến cũ. Digest/format phải khớp manifest [[17]](#ref-17).

`GET /api/search/sessions/:sessionId/candidates/:candidateId/attempts` nhận limit, cursor optional và atEventRevision.
Response là `200 Page<Attempt>` với sessionId và eventRevision.
Owner, expiry và quan hệ candidate/session được kiểm trước cursor hoặc dữ liệu.
Trang attempt có cùng giới hạn page, lỗi revision và retention như audit.

### Pagination, lỗi và quyền truy cập

Tất cả route Search yêu cầu cookie session hợp lệ, kể cả download và notification.
Query lấy owner từ session đăng nhập, không nhận userId trong body hoặc query.
ID không tồn tại, khác owner và hết hạn đều trả `404 SEARCH_UNAVAILABLE` cùng envelope/message.
Candidate phải thuộc owner và session trong path.
Không trả currentSession, mode, digest hoặc revision trước kiểm quyền và expiry.
Search trả `Cache-Control: private, no-store`.

Pagination dùng keyset, không nhận offset hoặc SQL sort tùy ý.
Cursor là base64url của payload và chữ ký HMAC-SHA256. Khóa ký là HKDF-SHA256 từ `BETTER_AUTH_SECRET` với info `crypto-force/search-cursor/v1`.
Payload ràng buộc owner, route, filter và revision; đổi một trường làm decode trả `null` và route trả `400 INVALID_CURSOR`.
Xoay `BETTER_AUTH_SECRET` làm cursor cũ không hợp lệ; client tải lại trang đầu. Cursor dài quá 2048 byte bị từ chối trước decode [[25]](#ref-25).
Agent đề xuất theo ủy quyền: limit mặc định 25, tối đa 100 để chặn response lớn và phục vụ UI từng trang.
Giá trị ngoài miền trả `400 INVALID_REQUEST`, không cắt ngầm.
Cursor opaque có chữ ký, ràng buộc owner, route, filter, sort và revision nếu thuộc một phiên.
Sai chữ ký hoặc đổi filter trả `400 INVALID_CURSOR`.
History sắp `createdAt DESC,id DESC`. Notification sắp `createdAt DESC,eventId DESC`.
Audit sắp sequence tăng. Leaderboard dùng sort và tie-break của persistence.
History/notification giữ watermark trang đầu, không thêm hàng mới giữa các trang.
Cleanup có thể làm trang sau ngắn hơn, nhưng không trả hàng hết hạn.

Lỗi Search giữ envelope router `{error: {code, message}}`.
Schema thêm optional `currentSession`, `preflight`, `retryInputMode`, `fieldErrors`, `retryAfterSeconds` cho mã lỗi tương ứng.
fieldErrors chứa `{path: string[], code: string, message: string}`.
Trường optional không có thì bỏ khỏi JSON, không điền object rỗng thay SearchSession.

| HTTP | Mã lỗi Search                                                                                                       | Phản ứng client                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 400  | `INVALID_REQUEST`, `INVALID_CURSOR`                                                                                 | Giữ input, hiển thị lỗi trường hoặc tải trang đầu                                             |
| 401  | `UNAUTHENTICATED`                                                                                                   | Khóa control, đăng nhập lại. Search vẫn chạy                                                  |
| 404  | `SEARCH_UNAVAILABLE`                                                                                                | Báo không còn khả dụng, không phân biệt owner/expiry                                          |
| 409  | `ACTIVE_SESSION_EXISTS`                                                                                             | Trả currentSession thuộc owner để mở lại                                                      |
| 409  | `STALE_COMMAND`, `SNAPSHOT_CHANGED`                                                                                 | Trả currentSession. Đồng bộ trước thao tác hoặc ghép dữ liệu                                  |
| 409  | `PREFLIGHT_CHANGED`                                                                                                 | Trả preflight mới, hiển thị lại trước Start                                                   |
| 409  | `OPERATION_KEY_REUSED`, `RETRY_INPUT_MODE_MISMATCH`, `REPLAY_UNAVAILABLE`, `CANDIDATE_NOT_READY`, `INPUT_NOT_READY` | Không tự đổi key, nguồn, candidate hoặc input mode                                            |
| 429  | `RATE_LIMITED`                                                                                                      | Header Retry-After và retryAfterSeconds. Chờ rồi dùng lại đúng key của thao tác chưa xác nhận |
| 503  | `SEARCH_TEMPORARILY_UNAVAILABLE`                                                                                    | Giữ dữ liệu cuối, khóa control, đọc lại khi phục hồi                                          |
| 500  | `INTERNAL_ERROR`                                                                                                    | Không lộ SQL, stack, provider payload hoặc token                                              |

Giới hạn JSON body thuộc Security. Vượt giới hạn trả `413 REQUEST_TOO_LARGE` trước parse body.
Cursor quá dài trả `400 INVALID_CURSOR`. Các giới hạn còn lại dùng `429 RATE_LIMITED`.

### Search WebSocket và khôi phục đồng bộ

`GET /api/search/ws` đã triển khai trong `apps/api/src/api/ws/search.ws.ts`; server chỉ gửi sự kiện của owner [[22]](#ref-22).
Upgrade kiểm Origin, TLS production và cookie session như kênh Backtest.
Quota Search riêng để không chiếm quota Market Data/Backtest. Registry hiện nằm trong bộ nhớ một process, nên quota nhiều instance API chưa được bảo vệ.
Thu hồi session đóng 4401, vượt quota đóng 4429.
Client gửi frame ngoài ping nhận UNSUPPORTED_MESSAGE.
Heartbeat là `{type: heartbeat, serverTime: timestamp}`, không mang revision nghiệp vụ.

| Event server gửi | Envelope strict                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------- |
| search_changed   | `{type, sessionId, eventRevision, commandRevision, occurredAt}`                          |
| search_terminal  | `{type, eventId, sessionId, eventRevision, commandRevision, terminalStatus, occurredAt}` |
| resync_required  | `{type, occurredAt}`                                                                     |
| error            | `{type, code, message}` với mã giao thức và message an toàn                              |

Event là invalidation hint, không phải delta cộng counters hoặc xác nhận control.
Terminal event dùng eventId của notification bền.
API kiểm owner/expiry trước gửi, kể cả event tới sau account deletion.
Event revision tăng theo từng phiên, không có thứ tự toàn tài khoản.
Web bỏ event trùng/cũ. Event mới làm Web đọc REST, không dựng state từ thứ tự WS.
Web mở socket trước, giữ revision hint rồi đọc active/detail, Leaderboard và notifications.
Hint mới hơn REST trong lúc đồng bộ làm Web đọc lại.
Control chỉ mở sau REST đồng bộ thành công.
Reconnect, mất event và resync_required chạy lại đường đọc REST, không replay event log.
API mất bus phát resync_required khi bus phục hồi.
Web revalidate REST lúc focus và theo chu kỳ fallback cấu hình, kể cả socket còn sống.
Nhịp fallback, quota và request bounds thuộc [Search security](23-security.md#search-security-phase-5). Heartbeat không xác định các giá trị này.
Chậm tiêu thụ đóng 4008, Web reconnect và đọc REST.
Close 1001/1006 dùng backoff. Close 4401/4429 dừng tự reconnect.
WS không thay notification store bền [[15]](#ref-15) [[17]](#ref-17).

### Freshness và hội tụ Search

WS bình thường phát invalidation sau commit acceptance hoặc control, không chờ nhịp fallback.
Gateway gom các hint đang chờ bằng revision lớn nhất của từng session.
Web đọc bundle ngay khi nhận hint mới và chỉ áp dụng revision không thấp hơn revision đã có.
Một lượt đọc đang chạy giữ hint mới để đọc tiếp, không bỏ hint khi hoàn tất request cũ.
Response control cũng đưa session đã commit vào đường đồng bộ bundle.
Terminal fencing bảo vệ kết quả dù tab nhận event trễ hoặc gửi control đồng thời.
Các cơ chế này phục vụ freshness và hội tụ lệnh (QA-23, QA-25) [[20]](#ref-20).
Report hội tụ Phase 5 đạt `passed: true` (`QA-23 p95 1.661,43 ms`, `QA-25 p95 1.048,95 ms`, 0 rollback) trên một host Windows với candle stub cục bộ [[21]](#ref-21).
Không lấy latency riêng của endpoint làm bằng chứng toàn bộ đường UI [[21]](#ref-21).

### Queue, dispatcher và bus Search

`SearchJobQueue` là port trong `packages/shared`, gồm `start`, `enqueue(payload)` và `stop`; port không có `consume`.
Worker gọi `boss.work` trực tiếp trong bootstrap cho `search.coordinate` và `search.evaluate`. Vì vậy việc tiêu thụ job nằm ở ranh giới bootstrap, không phải trong adapter queue [[23]](#ref-23).
`createPgBossSearchJobQueue` tạo hai queue với `retryLimit: 0`; `search.evaluate` thêm `expireInSeconds: 900`.
Queue ack sau khi handler xử lý xong. Retry state nằm trong DB, không dựa vào retry của pg-boss.

| Payload job strict | Nội dung                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Điều phối          | `{kind: coordinate, dispatchId, sessionId, userId, coordinatorEpoch, enqueuedAt}`                                     |
| Đánh giá           | `{kind: evaluate, dispatchId, sessionId, userId, candidateId, attemptNo, attemptToken, coordinatorEpoch, enqueuedAt}` |

Dispatcher riêng claim `search_dispatch` theo lô 50 với nhịp 250 mili giây.
Dòng `coordinate`/`evaluate` đi vào `SearchJobQueue`; dòng `notify` đi vào `SearchEventBus`.
Dispatcher đánh dấu `sent` sau khi gửi và tăng `send_count`/lùi `available_at` khi gửi lỗi.
Evaluate handler riêng nhận job, xin permit, kiểm fence, nạp artifact và snapshot, chạy thread, ghi completion rồi trả permit.

Worker không tin quyền từ `userId` trong queue. Worker đọc owner, dispatch, snapshot và fencing token trong DB.
Job không chứa candles/definition. Duplicate, epoch cũ và attempt token cũ không được nhận lại [[16]](#ref-16).

`SearchEventBus.publish(event)` và `subscribe(onEvent)` là port hint.
Bus event gồm `kind: changed|terminal`, `userId`, `sessionId`, `eventRevision`, `commandRevision`, `eventId: UUID|null`.
Adapter PostgreSQL dùng channel `search_events`, chỉ phát sau commit.
Agent đề xuất payload dưới 1 KiB để giữ metadata nhỏ, không đưa snapshot/Top-K vào NOTIFY.
Đây là giới hạn kỹ thuật, không thay giới hạn sản phẩm.
API chọn socket bằng `userId` rồi kiểm quyền hiện tại trước gửi.
Publisher lỗi không rollback kết quả. Durable dispatch/reconciliation và REST phục hồi từ DB.
Notification có thể phát lại nhưng giữ `eventId` đã ghi.
Queue/bus không giữ lifecycle hoặc counters [[17]](#ref-17).

### Bản đồ thay MSW

Phase 5 đã thay client/mock cũ bằng shared wire schemas. Không còn handler MSW `discovery` làm hành vi backend [[19]](#ref-19).

| MSW/client cũ                                      | Contract thay thế Phase 5                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| GET /api/discovery/session                         | GET /api/search/sessions/active, detail khi mở lịch sử                                     |
| POST /api/discovery/session                        | Preflight, hiển thị seed/count, POST /api/search/sessions với key                          |
| POST /api/discovery/session/pause                  | POST /api/search/sessions/:sessionId/pause với revision                                    |
| POST /api/discovery/session/resume                 | POST /api/search/sessions/:sessionId/resume với revision                                   |
| POST /api/discovery/session/stop                   | POST /api/search/sessions/:sessionId/stop với revision                                     |
| GET /api/discovery/leaderboard                     | GET /api/search/sessions/:sessionId/leaderboard với revision, sort, pagination             |
| domain, genetic, minutes, stagnant trong schema UI | domain_guided, Genetic disabled, stopConditions.timeMinutes, stopConditions.stagnantRounds |
| idle, timer và array leaderboard                   | Null active session, counters/clock bền và Page<CandidateSummary>                          |
| Chưa có handler tương ứng                          | History, detail, Retry, candidate, Re-test, Save, notification, audit, candles, Search WS  |

Không triển khai alias âm thầm từ /api/discovery sang /api/search.
Playwright đã kiểm luồng Re-test, Save và owner/expiry trên contract mới [[24]](#ref-24).

## News HTTP endpoints

Router `/api/news` đặt `Cache-Control: no-store` và yêu cầu phiên hợp lệ (`requireSession` + `sessionUser`) cho toàn bộ endpoint [[27]](#ref-27). Mọi query và body được kiểm qua schema Zod trong `packages/shared/src/schemas/news.schema.ts`. Kiến trúc hàng đợi `BullMQ` và pipeline `Collect -> Store -> Analyze` nằm ở [News Collection & Sentiment Analysis](16-news-sentiment.md).

| Method và đường dẫn | Input (query / params / body) | Output | Điều kiện và lỗi chính |
| --- | --- | --- | --- |
| `GET /api/news/feed` | Query tùy chọn: `asset` (`BTC`, `ETH`, `SOL`), `sentiment` (`all`, `positive`, `neutral`, `negative`), `limit`, `cursor` | Danh sách bài viết 24 giờ của nguồn đang bật (kèm `relatedCoins`), bộ đếm theo nhãn sentiment và số bài bị ẩn do nguồn tắt (NW-18 đến NW-21) | Yêu cầu phiên; `400` khi query sai schema |
| `GET /api/news/sentiment-summary` | Query tùy chọn: `asset` (`BTC`, `ETH`, `SOL`) qua `newsSentimentSummaryQuerySchema` | Tỷ lệ `Positive`/`Neutral`/`Negative`, chênh lệch 24 giờ so với 24 giờ liền trước, `Top event types`, `Average confidence`, `Articles analysed (24h)` và `Source coverage` (NW-28 đến NW-31, NW-48, NW-58) | Yêu cầu phiên; khi truyền `asset`, tổng hợp theo coin đó; `400` khi `asset` không thuộc danh sách hỗ trợ |
| `GET /api/news/articles/:id` | Path `id` (UUID) | Đối tượng bài viết khớp `newsArticleSchema` gồm `relatedCoins`, điểm/nhãn sentiment, `summary`, `publishedAt`, `fetchedAt`, `canonicalUrl` (NW-32) | Yêu cầu phiên; `404` khi không tồn tại bài viết |
| `GET /api/news/sources` | — | Danh sách nguồn tin đã cấu hình kèm loại nguồn, coin theo dõi, trạng thái bật/tắt và trạng thái sức khỏe (NW-34, NW-36) | Yêu cầu phiên |
| `PATCH /api/news/sources/:id` | Path `id` (UUID); body `{ enabled: boolean }` | Nguồn tin sau khi cập nhật (NW-35, NW-61) | Yêu cầu phiên; `400` khi body sai kiểu; `404` khi không tìm thấy nguồn |
| `GET /api/news/crawl-config` | — | Cấu hình crawl hiện tại của tài khoản khớp `newsCrawlConfigSchema` (`sourceType`, `assets`, `refreshIntervalMinutes`, `isCrawling`, `lastCrawlAt`) | Yêu cầu phiên |
| `PUT /api/news/crawl-config` | Body `sourceType` (`rss`, `json_api`, `website`, `html`), `assets`, `refreshIntervalMinutes` (`1`–`5`) | Cấu hình crawl sau khi lưu (NW-09 đến NW-11) | Yêu cầu phiên; `400` khi tham số ngoài miền |
| `POST /api/news/crawl/start` | — | `{ config, enqueuedJobIds }` khớp `startCrawlResponseSchema` xác nhận bật crawl và danh sách job đã xếp hàng (NW-12) | Yêu cầu phiên; khi Redis/hàng đợi không khả dụng trả mã lỗi ứng dụng chung không lộ chi tiết kỹ thuật (NW-08, NW-17) |
| `POST /api/news/crawl/stop` | — | Trạng thái cấu hình đã dừng crawl, gỡ lịch lặp và giữ nguyên bài viết đã lưu (NW-13) | Yêu cầu phiên; trả lỗi ứng dụng chung nếu hàng đợi gián đoạn (NW-17) |

## Quyết định

| Hạng mục                                    | Quyết định                                                                                                                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quyền sở hữu route                          | Better Auth sở hữu `/api/auth/*`; router Express của ứng dụng sở hữu `/api/health`, `/api/auth-config`, `/api/market-data/*`, `/api/news/*`, `/api/search/*`; mỗi WebSocket Gateway sở hữu upgrade `/api/market-data/ws`, `/api/backtests/ws` hoặc `/api/search/ws` |
| Callback                                    | URL callback backend thuộc `/api/auth/*`; route form `/reset-password` và route `/sign-up/verify` là Web UI, không thay thế endpoint kiểm token                                                |
| Cấu hình Google                             | API trả capability công khai; Auth layout dùng false nếu không đọc được cấu hình, không suy ra secret từ phía client                                                                           |
| Truy cập Market Data                        | Cả REST và WebSocket đều yêu cầu phiên hợp lệ. Endpoint công khai sẽ biến API thành proxy miễn phí tới Binance                                                                                 |
| Số nến REST                                 | Server quyết định, không nhận từ query                                                                                                                                                         |
| Vai trò song song REST và WebSocket         | REST phục vụ lịch sử đầu, đổi lựa chọn khi tạm dừng và backfill; WebSocket phục vụ cập nhật trực tiếp và tín hiệu đồng bộ; cả hai dùng chung `candleSchema` và `marketSummarySchema` (ADR-009) |
| Kênh tiến độ Backtest tách riêng (Phase 4)  | Tách `/api/backtests/ws` khỏi `/api/market-data/ws` để tránh mở kênh dữ liệu thị trường trên các tab Strategy/Library/Backtest, tái sử dụng xác thực và thu hồi phiên (ADR-010, ADR-019)       |
| Tách cổng hàng đợi và bus tiến độ (Phase 4) | Ẩn `pg-boss` và PostgreSQL `LISTEN/NOTIFY` sau `BacktestJobQueue` và `BacktestProgressBus`, payload job chỉ mang `runId` (ADR-018)                                                             |
| Queue và bus Search (Phase 5)                | `SearchJobQueue` có `start`/`enqueue`/`stop`; Worker gọi `boss.work` cho hai queue và tách dispatcher khỏi evaluate handler. Bus hint dùng channel `search_events` (ADR-026)                  |

## Rủi ro

- Khi nâng Better Auth, cần đối chiếu lại route, error shape và wrapper Web; bảng endpoint không thay thế schema/runtime validation của thư viện.
- Các endpoint Strategy Library, Composite Builder, Backtest và kênh `/api/backtests/ws` đã triển khai ở Phase 5; riêng phần trích xuất AI qua River AI cùng các trường preview mới (`notConverted`, `timeframeAssumed`, `pairsAssumed`, `canSave`, `exitSummary`, `longRules`) và mã lỗi `502`/`503` thuộc thiết kế Phase 5b (ADR-021), chưa có trong code cho tới khi hoàn tất Phase 5b.
- Surface mặc định của thư viện rộng hơn các route mà Web đang dùng; khi đổi cấu hình hoặc nâng version cần kiểm cả route kế thừa, không chỉ wrapper frontend.
- Trình duyệt ẩn mã HTTP khi HTTP upgrade WebSocket bị từ chối (chỉ báo mã đóng `1006` trong JavaScript); vì vậy từ chối `401` lúc mở kết nối cần Web kiểm lại phiên để chuyển màn chặn đăng nhập thay vì lặp reconnect vô ích.

## References

1. <a id="ref-1"></a>[Authentication](../UCs/authentication.md)
2. <a id="ref-2"></a>[Express app](../../apps/api/src/app.ts), [API router](../../apps/api/src/api/routes/index.ts), [Health route](../../apps/api/src/api/routes/health.route.ts), [Auth config route](../../apps/api/src/api/routes/auth-config.route.ts), [Error handler](../../apps/api/src/api/middlewares/error-handler.middleware.ts) và [API bootstrap](../../apps/api/src/index.ts)
3. <a id="ref-3"></a>[Web Auth API](../../apps/web/app/api/auth.ts), [Shared Auth schemas](../../packages/shared/src/schemas/auth.schema.ts) và [Auth layout](../../apps/web/app/routes/auth-layout.tsx)
4. <a id="ref-4"></a>[Auth config](../../apps/api/src/configs/auth.ts); route và rate limiter của Better Auth cài trong workspace tại `apps/api/node_modules/better-auth/dist/api/`.
5. <a id="ref-5"></a>[Security](23-security.md)
6. <a id="ref-6"></a>[Vite config](../../apps/web/vite.config.ts)
7. <a id="ref-7"></a>[Worker bootstrap](../../apps/worker/src/index.ts) và [Worker package manifest](../../apps/worker/package.json)
8. <a id="ref-8"></a>[Web Market Data API](../../apps/web/app/api/market-data.ts)
9. <a id="ref-9"></a>[Market Data & Realtime Updates](10-market-data.md)
10. <a id="ref-10"></a>[API package manifest](../../apps/api/package.json) và [Lockfile](../../pnpm-lock.yaml) tại commit `0dd67c9`
11. <a id="ref-11"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
12. <a id="ref-12"></a>[Backtest](../UCs/backtest.md)
13. <a id="ref-13"></a>[Architectural Decisions](30-decisions.md)
14. <a id="ref-14"></a>[Web Strategy API](../../apps/web/app/api/strategies.ts), [Web Backtest API](../../apps/web/app/api/backtest.ts), [Shared Strategy schemas](../../packages/shared/src/schemas/strategy.schema.ts) và [Shared Backtest schemas](../../packages/shared/src/schemas/backtest.schema.ts)
15. <a id="ref-15"></a>[Discovery](../UCs/discovery.md)
16. <a id="ref-16"></a>[System States & Lifecycle](20-state-machine.md)
17. <a id="ref-17"></a>[Data Model & Persistence](21-database.md)
18. <a id="ref-18"></a>[Shared Search schemas](../../packages/shared/src/schemas/search.schema.ts) và [Search engine types](../../packages/engine/src/search/types.ts)
19. <a id="ref-19"></a>[Web Discovery API](../../apps/web/app/api/discovery.ts), [Discovery MSW handlers](../../apps/web/mocks/discovery.handlers.ts) và [UI Discovery schemas](../../apps/web/app/utils/discovery.ts)
20. <a id="ref-20"></a>[Quality Attributes](../UCs/quality-attributes.md)
21. <a id="ref-21"></a>[Phase 5 convergence summary](../testing/evidence/discovery/phase-5-convergence/summary.json)
22. <a id="ref-22"></a>[Search API routes](../../apps/api/src/api/routes/search.route.ts), [Search controller](../../apps/api/src/api/controllers/search.controller.ts) và [Search WebSocket gateway](../../apps/api/src/api/ws/search.ws.ts)
23. <a id="ref-23"></a>[Worker bootstrap](../../apps/worker/src/index.ts) và [pg-boss Search queue adapter](../../apps/worker/src/search/pg-boss-search-queue.ts)
24. <a id="ref-24"></a>[Discovery flow spec](../../apps/web/e2e/discovery/search-flow.spec.ts) và [access spec](../../apps/web/e2e/discovery/search-access.spec.ts)
25. <a id="ref-25"></a>[Search cursor codec](../../apps/api/src/services/search-cursor.ts)
26. <a id="ref-26"></a>[News](../UCs/news.md)
27. <a id="ref-27"></a>[News API routes](../../apps/api/src/api/routes/news.route.ts), [News controller](../../apps/api/src/api/controllers/news.controller.ts) và [Shared News schemas](../../packages/shared/src/schemas/news.schema.ts)
