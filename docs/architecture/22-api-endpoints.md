# API & Realtime Communication Contracts

Đọc file này để biết các contract đi qua ranh giới HTTP và realtime của hệ thống, bên gọi, điều kiện truy cập, input/output và cách biểu diễn lỗi.

## Drivers

| Driver | Cơ chế đáp ứng |
| --- | --- |
| Sign in, Create account, Verify email, Continue with Google và Reset password | Endpoint của Better Auth dưới `/api/auth`; Web gọi qua typed wrapper [[1]](#ref-1) |
| Không có phiên thì chặn workspace (SS-03), Sign out thu hồi phiên (SS-01) | `get-session` và `sign-out` dùng cookie session |
| Chỉ nhận origin và đích chuyển tiếp hợp lệ (SEC-02, RD-06) | Better Auth kiểm origin/callback; Web kiểm `next` trước khi điều hướng |
| Giới hạn request Auth và gửi email (SI-06, GO-08, SEC-07) | Better Auth trả 429 cùng `X-Retry-After`; Web chuyển lỗi thành `AuthRequestError` |
| Xem lịch sử nến, summary và backfill sau gián đoạn (MK-08, MK-25, MK-33, MK-105) | [Endpoint Market Data](#endpoint-market-data) |
| Phiên hết hạn khi xem Realtime (MK-40) | Endpoint REST Market Data trả 401 `UNAUTHENTICATED`; WebSocket trả 401 lúc upgrade hoặc đóng bằng mã `4401` |
| Lỗi theo nhóm, không lộ chi tiết upstream (MK-12, MK-18, MK-39, MK-45, MK-130) | [Lỗi Market Data](#lỗi-market-data) và thông điệp `error`/`status` WebSocket |
| Cập nhật trực tiếp nến và summary, đổi kênh độc lập, tín hiệu sống và trạng thái đồng bộ (MK-93 đến MK-99, MK-104 đến MK-106, MK-110, MK-111) | [Kênh WebSocket Market Data](#kênh-websocket-market-data) |
| Xác thực, kiểm `Origin`, `WSS` production, cưỡng chế phiên và giới hạn số tab đồng thời (MK-118 đến MK-121, MK-142) | Bắt tay HTTP upgrade tại `/api/market-data/ws` và mã đóng `4401`, `4429` ([Kênh WebSocket Market Data](#kênh-websocket-market-data), [Security](23-security.md)) |
| Xem trước từ mô tả hoặc link, lưu/sửa/đổi tên/nhân bản/xóa có Undo, giới hạn số item, khóa lạc quan và chọn signal source (SE-01 đến SE-09, SE-19, SE-32, SE-37 đến SE-42, SE-45 đến SE-53, SE-57, SE-67 đến SE-71, SE-82 đến SE-94, SE-99 đến SE-101, SL-01 đến SL-28) | [Endpoint Strategy Library và Composite Builder](#endpoint-strategy-library-và-composite-builder-thiết-kế-phase-4) (ADR-015, ADR-016, ADR-021) [[11]](#ref-11) [[13]](#ref-13) |
| Chạy backtest thủ công, chặn chạy song song, hủy hợp tác, xem danh sách/chi tiết/trades, đồng bộ tiến độ giữa các tab và lưu phiên bản engine (BT-01 đến BT-35, BT-47, BT-77 đến BT-92, BT-97, BT-101 đến BT-104, BT-112, QA-04, QA-07, QA-19) | [Endpoint Backtest](#endpoint-backtest-thiết-kế-phase-4), [Kênh WebSocket tiến độ Backtest](#kênh-websocket-tiến-độ-backtest-thiết-kế-phase-4) và [Cổng hàng đợi và bus tiến độ](#cổng-hàng-đợi-và-bus-tiến-độ-thiết-kế-phase-4) (ADR-017 đến ADR-019) [[12]](#ref-12) [[13]](#ref-13) |

## Thành phần

`createApp` mount Better Auth bằng `toNodeHandler` trước `express.json()`, vì Better Auth tự đọc body. Router `/api` của ứng dụng được mount sau đó; nó có health, cấu hình Auth công khai và hai endpoint Market Data [[2]](#ref-2). Server HTTP của API gắn thêm `WebSocketServer` (`ws@8.23.0` trong `apps/api/package.json` và khóa trong `pnpm-lock.yaml`) qua `attachMarketDataWs` xử lý sự kiện `upgrade` cho duy nhất đường dẫn `/api/market-data/ws` [[9]](#ref-9) [[10]](#ref-10).

## Ranh giới giao tiếp

| Bên gọi → bên nhận | Transport và contract | Hiện trạng |
| --- | --- | --- |
| Trình duyệt → API | HTTP cùng origin, prefix `/api` | Đã triển khai: Health, cấu hình công khai, Better Auth và Market Data REST |
| Trình duyệt ↔ API realtime | WebSocket cùng origin tại `/api/market-data/ws` | Đã triển khai server (`attachMarketDataWs`) và client WebSocket (`createMarketDataWsClient`); Vite proxy `/api` đã bật `ws: true` [[6]](#ref-6) |
| Google/hộp thư → API qua trình duyệt | Callback OAuth hoặc link kiểm token | Đã triển khai dưới `/api/auth/*`, sau đó chuyển về route Web |
| API → PostgreSQL | Drizzle adapter và connection pool | Đã triển khai cho Auth và truy vấn đọc phiên theo lô của WebSocket (`SessionRepository`) |
| API ↔ Binance | HTTPS REST và WSS combined stream | Đã triển khai; chỉ qua `MarketDataProvider` và `MarketDataStreamProvider` [[9]](#ref-9) |
| API → River AI | HTTPS REST (`POST ${RIVER_BASE_URL}/chat/completions`, tương thích OpenAI) | Thiết kế Phase 5b (ADR-021); chỉ qua `RiverStrategyExtractor` sau port `StrategyAiExtractor` |
| Worker → PostgreSQL | pg-boss và `LISTEN/NOTIFY` | Đã triển khai `BacktestJobQueue` (`pg-boss@12.38.2`) và `BacktestProgressBus` (`LISTEN/NOTIFY`) ở Phase 5 (ADR-018) |

Web gọi API qua module `app/api/`; contract Auth hiện nằm trong `apps/web/app/api/auth.ts`. `AuthConfig` và các schema Market Data được kiểm bằng Zod từ `packages/shared`; kết quả Auth lấy type từ Better Auth client [[3]](#ref-3).

### Endpoint ứng dụng

| Method | Path | Session | Response thành công |
| --- | --- | --- | --- |
| GET | `/api/health` | Không yêu cầu | `{ "status": "ok" }`; không kiểm kết nối DB hoặc Worker |
| GET | `/api/auth-config` | Không yêu cầu | `{ "google": boolean }`; true khi cả Google client ID và secret có cấu hình, không lộ giá trị secret |

Nguồn: `health.route.ts`, `auth-config.route.ts` và bootstrap API [[2]](#ref-2).

### Endpoint Market Data

Trạng thái: đã triển khai cho vòng REST tải lịch sử và REST polling. Ở vòng WebSocket, hai endpoint này **tiếp tục giữ vai trò tải lịch sử ban đầu, đổi pair/timeframe khi tạm dừng hoặc đang trực tiếp, và REST backfill sau mất kết nối hoặc bỏ lỡ dữ liệu (MK-105, MK-109, ADR-009)**. Web gọi hai path này qua `app/api/market-data.ts` [[8]](#ref-8). Kiểu response là contract nến và summary trong Market Data; bảng dưới không định nghĩa lại trường [[9, Contract nến và chuẩn hóa]](#ref-9).

| Method | Path | Query | Session | Response thành công |
| --- | --- | --- | --- | --- |
| GET | `/api/market-data/candles` | `pair`, `timeframe`; bắt buộc | Yêu cầu | 200, lịch sử nến (`CandleHistory`) |
| GET | `/api/market-data/summary` | `pair`; bắt buộc | Yêu cầu | 200, summary (`MarketSummary`, bổ sung trường `dataTime` ở vòng WebSocket đã duyệt ngày 2026-11-23, phục vụ MK-111) |

- `pair` và `timeframe` phải thuộc enum trong `packages/shared` (MK-30, MK-32). Query thiếu, sai giá trị hoặc thừa tham số trả 400.
- Client không gửi số nến. Server quyết định số nến: số nến tối đa trên một chart (MK-33) cộng nến khởi động MA (ADR-004), để client không tăng tải lên provider.
- Response có `Cache-Control: no-store`. API cache dữ liệu ngắn hạn phía server; `dataTime` cho biết thời điểm API nhận dữ liệu, nên response từ cache không đổi contract [[9, Cache và giới hạn request]](#ref-9).
- Middleware dùng chung của router ứng dụng kiểm phiên: gọi `auth.api.getSession` với header của request, đổi bằng `fromNodeHeaders` của `better-auth/node`. Endpoint này của Better Auth yêu cầu header và trả `null` khi không có phiên hợp lệ [[4]](#ref-4). Kiểm phiên chạy trước kiểm query. Request không có phiên hợp lệ nhận 401 `UNAUTHENTICATED` kể cả khi query cũng sai, để người chưa đăng nhập không thấy quy tắc validation.

#### Lỗi Market Data

Body theo envelope của router ứng dụng: `{ "error": { "code": string, "message": string } }`. `message` là thông điệp chung, không có status, URL hoặc payload của provider (MK-39); chi tiết nằm trong log [[9, Observability]](#ref-9).

| Nhóm | HTTP | `code` | Web xử lý |
| --- | --- | --- | --- |
| Không có phiên hợp lệ | 401 | `UNAUTHENTICATED` | Chuyển sang màn chặn workspace (MK-40) |
| Input không hợp lệ | 400 | `INVALID_QUERY` | Không xảy ra từ UI; lỗi chung của chart hoặc sidebar kèm thử lại |
| Nguồn dữ liệu không khả dụng hoặc hết timeout | 503 | `MARKET_DATA_UNAVAILABLE` | Lỗi của chart hoặc sidebar kèm thử lại (MK-12, MK-18), hoặc đồng bộ chưa xong khi đang backfill (MK-127) |
| Dữ liệu nguồn sai, gồm payload upstream không parse được | 502 | `MARKET_DATA_INVALID` | Lỗi của chart kèm thử lại, không vẽ nến (MK-45) |
| Lỗi không lường trước | 500 | `INTERNAL_ERROR` | Lỗi kèm thử lại |

503 cho nguồn không khả dụng, vì đây là tình trạng tạm thời và thử lại có thể thành công. 502 cho dữ liệu nguồn sai, vì upstream đã trả lời nhưng response không dùng được. Web phân nhánh theo `code`, không theo status.

### Endpoint Strategy Library và Composite Builder (thiết kế Phase 4)

Trạng thái: đã triển khai 12 endpoint Strategy và Composite ở Phase 5 (ADR-016) trong `apps/api/src/api/routes/strategy.route.ts` và nối với Web tại `apps/web/app/api/strategies.ts` [[14]](#ref-14). Riêng `POST /api/strategies/preview` ở Phase 5 mới chạy bộ trích từ khóa cố định; Phase 5b nâng cấp endpoint này sang River AI (`ADR-021`) hỗ trợ cả nhánh `rule_set` (`ADR-015`), thêm trường `notConverted`, `timeframeAssumed`, `pairsAssumed`, `canSave`, `exitSummary`, `longRules`, cho phép `shortRuleText` là chuỗi rỗng khi không có chiều SHORT, và bổ sung lỗi `502 PREVIEW_INVALID_RESPONSE` cùng `503 PREVIEW_PROVIDER_UNAVAILABLE`. Mọi endpoint dưới đây chạy sau middleware `requireSession` (trả `401 UNAUTHENTICATED` trước khi kiểm input) và cô lập dữ liệu theo `session.user.id` (trả `404 STRATEGY_NOT_FOUND` giống nhau cho item không tồn tại và item của tài khoản khác, SL-28).

| Method | Path | Input chính | Response thành công | Lỗi nghiệp vụ chính |
| --- | --- | --- | --- | --- |
| POST | `/api/strategies/preview` | `StrategyPreviewRequest` (`prompt` theo độ dài mô tả SE-01 hoặc `url` công khai SE-02, SE-45) | 200 `StrategyPreviewResponse` gồm rules, `longRules`/`shortRuleText`/`exitSummary`, giả định có nhãn cùng cờ `timeframeAssumed`/`pairsAssumed` (SE-05, SE-38), danh sách `notConverted` (SE-39), `canSave` và `checks` (SE-41 đến SE-43), `definitionJson` (SE-04) và gợi ý tên/tag (SE-10, SE-15) | `400 INVALID_BODY`, `400 URL_NOT_PUBLIC` (SE-53), `422 PREVIEW_UNREADABLE_PAGE` (SE-46), `422 PREVIEW_NO_STRATEGY` (SE-13), `429 RATE_LIMITED` (kèm `X-Retry-After`), `502 PREVIEW_INVALID_RESPONSE` (SE-100), `503 PREVIEW_PROVIDER_UNAVAILABLE` (SE-99), `504 PREVIEW_TIMEOUT` (SE-40) |
| GET | `/api/strategies` | Query tùy chọn `kind` (`all \| strategy \| composite`), `q` (khớp tên hoặc tag không phân biệt hoa thường, SL-03) | 200 `StrategyListResponse` sắp xếp `updatedAt DESC` (SL-04) kèm tổng số theo loại (SL-02) và `isSignalSource` (SL-10) | `400 INVALID_QUERY` |
| GET | `/api/strategies/:id` | Path `id` (UUID) | 200 `StrategyLibraryItem` kèm danh sách các run gần nhất của item (SL-05) và `revision` | `404 STRATEGY_NOT_FOUND` (SL-28, SE-84) |
| POST | `/api/strategies` | `CreateStrategyInput` (tên SE-07/SE-35, tag SE-94, rules có entry và exit SE-41/SE-42, `executableDefinition`, tùy chọn header `Idempotency-Key` chống tạo trùng SE-32) | 201 `StrategyLibraryItem` với version khởi tạo (SE-09) | `400 INVALID_BODY`, `409 STRATEGY_NAME_TAKEN` (SE-08), `409 LIBRARY_LIMIT_REACHED` (SL-26, SL-27) |
| PATCH | `/api/strategies/:id` | `UpdateStrategyInput` kèm `expectedRevision` (hoặc `expectedVersion`) để khóa lạc quan (SE-49) | 200 `StrategyLibraryItem` giữ `id`, tăng patch version (SE-19, SE-47) | `400 INVALID_BODY`, `404 STRATEGY_NOT_FOUND` (SE-50, SL-28), `409 STRATEGY_CONFLICT` (SE-49), `409 STRATEGY_NAME_TAKEN` (SE-08) |
| PATCH | `/api/strategies/:id/rename` | `RenameStrategyInput` (`name`, tùy chọn `expectedRevision`) | 200 `StrategyLibraryItem` đổi tên, giữ nguyên version (SL-06) | `400 INVALID_BODY`, `404 STRATEGY_NOT_FOUND`, `409 STRATEGY_NAME_TAKEN` (SE-08), `409 STRATEGY_CONFLICT` |
| POST | `/api/strategies/:id/duplicate` | Path `id` | 201 `StrategyLibraryItem` bản sao với tên hậu tố copy (SL-07) và version khởi tạo (SL-20) | `404 STRATEGY_NOT_FOUND`, `409 LIBRARY_LIMIT_REACHED` (SL-26, SL-27) |
| DELETE | `/api/strategies/:id` | Path `id` | 200 `{ "deletedId": string, "undoExpiresAt": string }` (xóa mềm vào cửa sổ Undo SL-19, gỡ `isSignalSource` SL-14, không ảnh hưởng run đang chạy SL-23) | `404 STRATEGY_NOT_FOUND` |
| POST | `/api/strategies/:id/restore` | Path `id` | 200 `StrategyLibraryItem` khôi phục khi còn trong cửa sổ Undo phía server (ADR-016) | `404 STRATEGY_NOT_FOUND`, `410 RESTORE_WINDOW_EXPIRED` (SL-25), `409 STRATEGY_NAME_TAKEN`, `409 LIBRARY_LIMIT_REACHED` |
| POST | `/api/strategies/:id/signal-source` | Path `id` | 200 `StrategyLibraryItem` đặt item làm Realtime signal source duy nhất của tài khoản (SL-10, SL-22) | `404 STRATEGY_NOT_FOUND` |
| POST | `/api/composites` | `CompositeInput` (tối thiểu số block yêu cầu SE-67, block thuộc tập hỗ trợ SE-57, không lặp block SE-92, weight hữu hạn SE-93, tổng weight dương cho Weighted SE-83/BT-66) | 201 `StrategyLibraryItem` loại `composite`, chuẩn hóa tổng weight bằng 1 (BT-66), đặt tên tự động không trùng (SE-69) và version khởi tạo (SE-70) | `400 INVALID_BODY`, `409 LIBRARY_LIMIT_REACHED` (SL-26, SL-27) |
| PATCH | `/api/composites/:id` | `CompositeInput` kèm `expectedRevision` | 200 `StrategyLibraryItem` giữ `id` và tên (SE-71, SE-88), tăng patch version (SE-89) | `400 INVALID_BODY`, `404 STRATEGY_NOT_FOUND` (SE-50), `409 STRATEGY_CONFLICT` (SE-49) |

**Đồng bộ schema:** Phase 5 đã đồng bộ `expectedRevision`, `isSignalSource`, `executableDefinition` và quy tắc tag (SE-94) trong `packages/shared/src/schemas/strategy.schema.ts`. Phase 5b bổ sung `longRules`, `exitSummary`, `timeframeAssumed`, `pairsAssumed`, `notConverted`, `canSave` và cho phép `shortRuleText` rỗng khi không có chiều SHORT (ADR-021).

### Endpoint Backtest (thiết kế Phase 4)

Trạng thái: đã triển khai toàn bộ 6 endpoint Backtest trong `apps/api/src/api/routes/backtest.route.ts` ở Phase 5 (ADR-017, ADR-018) và nối với Web tại `apps/web/app/api/backtest.ts` [[14]](#ref-14), gồm cả `GET /api/backtests/:id/trades` cho phân trang bảng Trades phía server (BT-30). Mọi endpoint yêu cầu `requireSession`, cô lập theo `session.user.id` (trả `404 RUN_NOT_FOUND` cho run không tồn tại hoặc của người dùng khác, BT-90) và đặt `Cache-Control: no-store`. Không cung cấp endpoint xóa run (BT-87).

| Method | Path | Input chính | Response thành công | Lỗi nghiệp vụ chính |
| --- | --- | --- | --- | --- |
| GET | `/api/backtests` | Query tùy chọn `strategyId` (lọc run của một item cho drawer SL-05), `limit` | 200 `BacktestRunListResponse` sắp xếp `startedAt DESC` (BT-25); không chứa mảng `trades` hay `equityCurve` | `400 INVALID_QUERY` |
| GET | `/api/backtests/active` | Không có | 200 `ActiveBacktestResponse` (`{ "run": BacktestRun \| null }`), đọc trạng thái bền mới nhất để phục hồi sau reload (BT-89) | — |
| GET | `/api/backtests/:id` | Path `id` (UUID) | 200 `BacktestRunDetail` gồm snapshot cấu hình/rules (BT-11, BT-27), `drift` so với Library (BT-28), `engineVersion`, `currentEngineVersion`, khoảng nến đã dùng (BT-91, BT-92), summary metrics và chuỗi chart (`backtest_run_series`) | `404 RUN_NOT_FOUND` (BT-90) |
| GET | `/api/backtests/:id/trades` | Path `id`, query `page` (mặc định 1), `pageSize` (tập kích thước trang BT-30) | 200 `{ "items": BacktestTrade[], "page": number, "pageSize": number, "total": number }` đọc có phân trang từ `backtest_trades` | `400 INVALID_QUERY`, `404 RUN_NOT_FOUND` (BT-90) |
| POST | `/api/backtests` | `CreateBacktestInput` (`pair` BT-01, `timeframe` BT-02, `from`/`to` UTC BT-03/BT-04, vốn BT-05, phí BT-06, slippage BT-07, `strategyId` hoặc cấu hình chưa lưu `unsavedDefinition`/`unsavedRules` BT-14/BT-102, tùy chọn `Idempotency-Key` BT-47) | 201 `BacktestRun` ở trạng thái `running`, đã lưu snapshot bất biến và enqueue job vào `BacktestJobQueue` | `400 INVALID_BODY`, `400 CANDLE_LIMIT_EXCEEDED` (BT-77), `404 STRATEGY_NOT_FOUND`, `409 BACKTEST_ALREADY_RUNNING` kèm `{ error, activeRun }` (BT-18, BT-19), `429 RATE_LIMITED` (kèm `X-Retry-After`) |
| POST | `/api/backtests/:id/cancel` | Path `id` | 200 `BacktestRun` (trạng thái thực tế sau khi chờ Worker dừng: `cancelled`, hoặc `completed`/`failed` nếu run kịp kết thúc trước khi hủy có hiệu lực BT-85) | `404 RUN_NOT_FOUND` (BT-90), `504 CANCEL_TIMEOUT` khi quá thời hạn hủy (BT-86) |

**Đồng bộ schema:** Phase 5 đã bổ sung `'1d'` vào `backtestTimeframeSchema` (BT-02) cùng `engineVersion`, `currentEngineVersion`, `candleRange` (BT-91, BT-92), `score`, `profitFactor`, `sharpeRatio` (BT-64, ADR-014) trong `packages/shared/src/schemas/backtest.schema.ts`.

### Endpoint Auth đang dùng trong ứng dụng

Body là JSON; tham số trong cột Input là query khi method là GET. Các giới hạn và hành vi người dùng nằm trong Authentication [[1]](#ref-1); cấu hình backend và route của Better Auth quyết định contract HTTP [[4]](#ref-4).

| Method | Path | Input chính | Kết quả hoặc tác động |
| --- | --- | --- | --- |
| GET | `/api/auth/get-session` | Cookie nếu có | Session và user, hoặc `null` khi không có phiên hợp lệ |
| POST | `/api/auth/sign-in/email` | `email`, `password`, `rememberMe`, `callbackURL` | Tạo session, trả user/token cùng thông tin redirect; đặt cookie |
| POST | `/api/auth/sign-up/email` | `name`, `email`, `password`, `callbackURL` | Response đăng ký không tiết lộ email đã tồn tại; tài khoản mới cần xác minh email trước khi có phiên |
| POST | `/api/auth/send-verification-email` | `email`, `callbackURL` | `{ "status": true }`; gửi link nếu phù hợp |
| GET | `/api/auth/verify-email` | `token`, `callbackURL` | Kiểm link, cập nhật xác minh, redirect về callback của Web; giữ phiên tài khoản khác nếu có (SS-06) |
| POST | `/api/auth/request-password-reset` | `email`, `redirectTo` | `{ "status": true, "message": string }` giống nhau cho email có hoặc không có tài khoản (RP-03) |
| GET | `/api/auth/reset-password/:token` | Path token, query `callbackURL` | Link trong email; redirect tới form Web kèm `token` hoặc `error=INVALID_TOKEN`, chưa đổi password |
| POST | `/api/auth/reset-password` | `token`, `newPassword` | `{ "status": true }`; đổi password, thu hồi session và các link reset còn lại |
| POST | `/api/auth/sign-in/social` | `provider: "google"`, `callbackURL`, `errorCallbackURL` | Trả URL và thông tin redirect để trình duyệt mở Google |
| GET, POST | `/api/auth/callback/google` | Tham số phản hồi OAuth, gồm `code`, `state` hoặc lỗi | Better Auth hoàn tất OAuth, tạo session khi hợp lệ, redirect về Web |
| POST | `/api/auth/sign-out` | Cookie session nếu có | Kết thúc phiên hiện tại và xóa cookie; Web xóa cache sau response thành công |

Các endpoint bắt đầu đăng nhập, gửi email và kiểm link không yêu cầu phiên đăng nhập sẵn; token/state và origin vẫn phải hợp lệ. `get-session` cho phép kiểm cả trạng thái chưa đăng nhập. Sign out sử dụng cookie của phiên cần kết thúc. Cookie, các trường token trả bởi thư viện và token trong path của link reset password không được log [[5]](#ref-5).

### Surface HTTP kế thừa từ Better Auth

Mount toàn bộ handler Better Auth cũng đăng ký các route không có UI tương ứng. Cấu hình hiện không khai báo `disabledPaths`; vì vậy bảng endpoint mà Web đang dùng không phải allowlist của API. Các nhóm dưới đây là surface thư viện, không phải tuyên bố các flow Settings đã được xây [[4]](#ref-4).

| Method | Path sau `/api/auth` | Điều kiện và phạm vi |
| --- | --- | --- |
| POST | `/get-session` | Method bổ sung của thư viện; Web hiện dùng GET |
| GET | `/list-sessions` | Session hợp lệ; liệt kê phiên |
| POST | `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions` | Session và kiểm tra tương ứng của thư viện; thu hồi phiên |
| POST | `/update-user`, `/update-session` | Session; cập nhật trường mà schema thư viện chấp nhận |
| POST | `/change-password`, `/verify-password` | Session và kiểm password; chưa có UI Settings sử dụng |
| GET | `/list-accounts`, `/account-info` | Session; truy cập thông tin provider/account |
| POST | `/link-social`, `/unlink-account`, `/get-access-token`, `/refresh-token` | Kiểm session/provider theo route thư viện; chưa có wrapper Web sử dụng |
| POST | `/change-email`, `/delete-user` | Route có đăng ký nhưng chức năng bị chặn bởi cấu hình mặc định chưa bật |
| GET | `/delete-user/callback` | Có kiểm cấu hình xóa tài khoản, hiện chưa bật |
| GET | `/ok`, `/error` | Route tiện ích của thư viện |

Đầu vào/đầu ra của surface kế thừa do schema route Better Auth sở hữu; nguồn route nằm trong `dist/api/index.mjs` và `dist/api/routes/`. `setPassword` là API server-only, không phải endpoint HTTP được đăng ký bằng path. Khi đưa một route kế thừa vào flow sản phẩm, cần xác định contract được ứng dụng sử dụng và kiểm lại cấu hình bảo mật của route đó [[4]](#ref-4).

### Lỗi và header

| Phạm vi | Contract |
| --- | --- |
| Better Auth | Lỗi thông thường có `code`, `message`; Web unwrap kết quả SDK thành `AuthRequestError` với `status`, `code`, `retryAfter`. Lỗi 429 có thể chỉ có `message`, nên `code` là optional |
| Rate limit | Status 429; `X-Retry-After` cho thời gian chờ. Wrapper Sign in đọc header này để UI xử lý giới hạn số lần |
| Router ứng dụng | Lỗi Market Data theo [bảng riêng](#lỗi-market-data). Lỗi `AppError` có `{ "error": { "code": string, "message": string } }`; route không tồn tại trả 404 với `NOT_FOUND`; lỗi không xác định trả 500 với `INTERNAL_ERROR` |
| Kiểm session của workspace | Request lỗi được Web chuyển thành trạng thái lỗi route 503; `null` được chuyển thành 401. Đây là status nội bộ của router Web, không phải khẳng định endpoint `get-session` luôn trả HTTP 401/503 |

Header chung do middleware API đặt; các thuộc tính cookie, origin, cache và reverse proxy được mô tả trong Security [[5]](#ref-5). Error envelope của Express không được áp đặt lên response Better Auth vì handler Auth xử lý request riêng [[2]](#ref-2).

## Realtime và job contracts

API khởi động `WebSocketServer` cho Market Data qua `attachMarketDataWs` trong `apps/api/src/index.ts`; tùy chọn `ws: true` của Vite cho phép proxy chuyển tiếp WebSocket cùng origin trong development [[2]](#ref-2) [[6]](#ref-6). Mục [Kênh WebSocket Market Data](#kênh-websocket-market-data) dưới đây mô tả contract đã triển khai của vòng WebSocket (ADR-009 đến ADR-011).

HTTP response, event realtime và payload job là ba contract tách biệt; Phase 5 đã triển khai đầy đủ ba lớp contract cho Backtest (`BacktestJobQueue`, `BacktestProgressBus`, `/api/backtests/ws` và job consumer trong `apps/worker`, ADR-018, ADR-019) [[7]](#ref-7) [[13]](#ref-13).

### Kênh WebSocket tiến độ Backtest (thiết kế Phase 4)

Trạng thái: đã triển khai trong `apps/api/src/api/ws/backtest.ws.ts` ở Phase 5 (ADR-019). Kênh này tách biệt với `/api/market-data/ws` để mọi tab workspace (Strategy, Library, Backtest) nhận tiến độ và thông báo kết thúc run (BT-12, BT-16, BT-88) mà không mở kết nối Market Data.

- **Endpoint và bắt tay:** `GET /api/backtests/ws` (`Upgrade: websocket`), tái sử dụng toàn bộ kiểm tra lúc upgrade và cưỡng chế thu hồi phiên của ADR-010 (kiểm `Origin` khớp `BETTER_AUTH_URL`, bắt buộc `WSS` trên production, xác thực cookie phiên qua `auth.api.getSession`, thu hồi phiên qua hook + kiểm tra theo lô `4401`). Giới hạn kết nối mỗi tài khoản dùng bộ đếm riêng `WS_BACKTEST_MAX_CONNECTIONS_PER_USER` (cùng giá trị mặc định với `WS_MAX_CONNECTIONS_PER_USER`, tách độc lập khỏi `/api/market-data/ws` để người dùng mở nhiều tab Realtime vẫn mở được tab Backtest mà không cạn quota lẫn nhau; agent đề xuất theo ủy quyền của product owner; vượt ngưỡng trả `CONNECTION_LIMIT_EXCEEDED` và đóng `4429`).
- **Hướng truyền:** Chỉ server đẩy sự kiện thuộc chính `session.user.id` xuống client (client không cần gửi `subscribe`); mọi khung client gửi lên ngoài ping giao thức đều trả `error` `UNSUPPORTED_MESSAGE`.
- **Thông điệp Server → Client** (Zod strict trong `packages/shared`):

| `type` | Payload chính | Ý nghĩa và driver |
| --- | --- | --- |
| `backtest_progress` | `{ "type": "backtest_progress", "runId": string, "progressPercent": number, "updatedAt": string }` | Cập nhật phần trăm đơn điệu tối đa 1 lần mỗi giây tới mọi tab của người dùng (BT-83, BT-84, BT-88) |
| `backtest_completed` | `{ "type": "backtest_completed", "run": BacktestRun }` | Báo run hoàn tất để cập nhật danh sách, chip và hiện toast kèm **View run** (BT-16, BT-112) |
| `backtest_failed` | `{ "type": "backtest_failed", "run": BacktestRun }` | Báo run lỗi kèm `failureReason` để hiện toast (BT-16, BT-78, BT-79, BT-81, BT-97, BT-107) |
| `backtest_cancelled` | `{ "type": "backtest_cancelled", "run": BacktestRun }` | Báo run đã hủy sạch (BT-20, BT-22) |
| `heartbeat` | `{ "type": "heartbeat", "serverTime": number }` | Giữ kết nối sống qua reverse proxy |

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

| Trường | Bắt buộc tại | Ý nghĩa |
| --- | --- | --- |
| `event` | Mọi điểm log | Tên sự kiện cố định (`backtest.enqueued`, `backtest.started`, `backtest.candles_loaded`, `backtest.completed`, `backtest.failed`, `backtest.cancelled`, `backtest.cancel_requested`, `backtest.worker_terminated`) |
| `runId`, `userId`, `jobId` | API và Worker | Khóa tương quan xuyên tiến trình từ request HTTP tới `worker_threads` |
| `pair`, `timeframe`, `strategyKind`, `engineVersion` | `started`, `completed`, `failed` | Ngữ cảnh tái lập và phân tích hiệu năng (BT-91) |
| `candleCount`, `missingCandleCount` | `candles_loaded`, `completed`, `failed` | Theo dõi tải dữ liệu và chẩn đoán lỗi thiếu nến (BT-77, BT-79, BT-80) |
| `queueWaitMs`, `candleFetchMs`, `workerThreadMs`, `durationMs` | `completed`, `failed`, `cancelled` | Tách thời gian chờ hàng đợi, thời gian tải nến, thời gian tính thuần engine (QA-18) và tổng thời gian chạy |
| `status`, `failureCode` | `completed`, `failed`, `cancelled` | Theo dõi tỷ lệ lỗi theo nhóm (QA-07) |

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

| `type` | Payload chính | Ý nghĩa và kiểm tra |
| --- | --- | --- |
| `subscribe` | `{ "type": "subscribe", "channels": MarketChannel[] }` | Đăng ký bổ sung một hoặc nhiều kênh. Mỗi `MarketChannel` là `{ "kind": "kline", "pair": MarketPair, "timeframe": MarketTimeframe }` hoặc `{ "kind": "summary", "pair": MarketPair }`. Tổng kênh hoạt động trên một kết nối chịu giới hạn số kênh trong [Security](23-security.md#quyết-định) |
| `unsubscribe` | `{ "type": "unsubscribe", "channels": MarketChannel[] }` | Hủy đăng ký các kênh không còn dùng (đổi timeframe một chart, ẩn chart hoặc đổi pair; MK-96, MK-97) |

Tốc độ thông điệp đến từ mỗi kết nối chịu giới hạn tốc độ quy định trong [Security](23-security.md#quyết-định) [[5]](#ref-5).

#### Thông điệp Server → Client

| `type` | Payload chính | Ý nghĩa và driver |
| --- | --- | --- |
| `subscribed` | `{ "type": "subscribed", "channels": MarketChannel[] }` | Xác nhận danh sách kênh hiện đang hoạt động của kết nối sau `subscribe` |
| `unsubscribed` | `{ "type": "unsubscribed", "channels": MarketChannel[] }` | Xác nhận danh sách kênh còn lại sau `unsubscribe` |
| `candle` | `{ "type": "candle", "pair": MarketPair, "timeframe": MarketTimeframe, "candle": Candle, "dataTime": number, "sourceTime"?: number }` | Cập nhật nến đang mở hoặc chốt nến đã đóng; tái sử dụng `candleSchema` của REST [[9, Nến]](#ref-9). `dataTime` là mốc nhận tại API (MK-27, MK-111, QA-05); `sourceTime` là mốc sự kiện của nguồn nếu có, chỉ dùng đo độ trễ và log (QA-14, MK-140) |
| `summary` | `{ "type": "summary", "summary": MarketSummary, "sourceTime"?: number }` | Cập nhật giá gần nhất và thay đổi 24 giờ cho sidebar; tái sử dụng `marketSummarySchema` có `dataTime` (MK-94, MK-111) |
| `heartbeat` | `{ "type": "heartbeat", "serverTime": number }` | Tín hiệu sống ứng dụng gửi định kỳ khi luồng upstream khỏe (nhịp gửi quy định trong [Chuyển giao lịch sử sang trực tiếp, reconnect và REST backfill](10-market-data.md#chuyển-giao-lịch-sử-sang-trực-tiếp-reconnect-và-rest-backfill)); Web dùng để đặt lại bộ đếm dữ liệu cũ (MK-98, MK-99), không thay đổi `dataTime` hiển thị của chart |
| `status` | `{ "type": "status", "upstream": "available" \| "unavailable", "resyncRequired": boolean, "serverTime": number }` | Báo trạng thái nguồn dữ liệu phía sau API. `unavailable` chuyển UI sang cảnh báo nguồn tạm thời không khả dụng (MK-130, MK-39); `available` kèm `resyncRequired: true` kích hoạt Web vào trạng thái đang đồng bộ và chạy REST backfill (MK-104 đến MK-106, QA-06) |
| `error` | `{ "type": "error", "code": WsErrorCode, "message": string }` | Lỗi giao thức hoặc giới hạn tài nguyên, dùng thông điệp chung không lộ chi tiết kỹ thuật (MK-39). `WsErrorCode` gồm: `INVALID_MESSAGE`, `SUBSCRIPTION_LIMIT_EXCEEDED`, `RATE_LIMITED`, `CONNECTION_LIMIT_EXCEEDED` |

#### Mã đóng kết nối (Close Codes)

| Close Code | Ý nghĩa | Hành vi phía Web |
| --- | --- | --- |
| `1000` | Đóng chủ động (tạm dừng cập nhật trực tiếp hoặc rời trang Realtime) | Giữ trạng thái tạm dừng (MK-108) hoặc giải phóng tài nguyên; không tự kết nối lại |
| `1001` | Server đang shutdown | Giữ dữ liệu gần nhất, báo mất kết nối và tự kết nối lại theo backoff (MK-100, MK-101, MK-122) |
| `1006` | Rớt mạng đột ngột hoặc bị từ chối ở bước HTTP upgrade | Nếu xảy ra khi đang mở kết nối, kiểm lại phiên qua `get-session`/revalidation để phát hiện từ chối `401` (MK-118, MK-40); nếu phiên còn hiệu lực thì tự kết nối lại theo backoff có jitter (MK-101, MK-122) |
| `4401` | Phiên hết hạn hoặc bị thu hồi trong lúc kết nối đang mở | Dừng cập nhật và dừng tự kết nối lại trong thời hạn cưỡng chế (MK-121); gọi `revalidate()` mở màn chặn đăng nhập (MK-40, MK-129) |
| `4429` | Vượt giới hạn số tab đồng thời (MK-142) hoặc vượt giới hạn tốc độ thông điệp | Dừng tự kết nối lại; hiển thị cảnh báo vượt giới hạn tab đồng thời khi nhận `CONNECTION_LIMIT_EXCEEDED` hoặc cảnh báo vượt giới hạn tốc độ thao tác khi nhận `RATE_LIMITED`, giữ dữ liệu đã tải |
| `4008` | `SLOW_CONSUMER` — bộ đệm gửi phía server vượt ngưỡng (quyết định chuyển giao ADR-011, ngưỡng trong [Security](23-security.md#quyết-định)) | Tự kết nối lại và chạy đồng bộ bù nến qua REST (MK-104, MK-105) |

## Quyết định

| Hạng mục | Quyết định |
| --- | --- |
| Quyền sở hữu route | Better Auth sở hữu `/api/auth/*`; router Express của ứng dụng sở hữu `/api/health`, `/api/auth-config`, `/api/market-data/*`; WebSocket Gateway sở hữu upgrade `/api/market-data/ws` |
| Callback | URL callback backend thuộc `/api/auth/*`; route form `/reset-password` và route `/sign-up/verify` là Web UI, không thay thế endpoint kiểm token |
| Cấu hình Google | API trả capability công khai; Auth layout dùng false nếu không đọc được cấu hình, không suy ra secret từ phía client |
| Truy cập Market Data | Cả REST và WebSocket đều yêu cầu phiên hợp lệ. Endpoint công khai sẽ biến API thành proxy miễn phí tới Binance |
| Số nến REST | Server quyết định, không nhận từ query |
| Vai trò song song REST và WebSocket | REST phục vụ lịch sử đầu, đổi lựa chọn khi tạm dừng và backfill; WebSocket phục vụ cập nhật trực tiếp và tín hiệu đồng bộ; cả hai dùng chung `candleSchema` và `marketSummarySchema` (ADR-009) |
| Kênh tiến độ Backtest tách riêng (Phase 4) | Tách `/api/backtests/ws` khỏi `/api/market-data/ws` để tránh mở kênh dữ liệu thị trường trên các tab Strategy/Library/Backtest, tái sử dụng xác thực và thu hồi phiên (ADR-010, ADR-019) |
| Tách cổng hàng đợi và bus tiến độ (Phase 4) | Ẩn `pg-boss` và PostgreSQL `LISTEN/NOTIFY` sau `BacktestJobQueue` và `BacktestProgressBus`, payload job chỉ mang `runId` (ADR-018) |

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
