# Backtest dùng partial unique index, pg-boss, worker_threads, LISTEN/NOTIFY và orphan sweeper ra sao?

Đọc file này để biết cách một Backtest job được khóa theo tài khoản, chạy trong `worker_threads`, hủy hợp tác, đẩy tiến độ qua `LISTEN/NOTIFY` tới WebSocket và được dọn khi worker chết.

## Tóm tắt

- PostgreSQL giữ nguồn sự thật: partial unique index `uq_backtest_runs_active_manual` chặn mỗi tài khoản có tối đa một run `manual` đang `running`; `backtest_runs` giữ snapshot bất biến, `backtest_trades` và `backtest_run_series` tách riêng; mọi chuyển trạng thái cuối dùng `UPDATE ... WHERE status = 'running'` [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).
- API tạo run rồi enqueue `pg-boss` với payload tối thiểu `{ runId, userId, origin, enqueuedAt }`; Worker nhận job, tải nến/tin, chạy `packages/engine` trong `worker_threads` qua pool có timeout 600 giây, hủy hai lớp bằng `cancel_requested_at` + `SharedArrayBuffer` + `worker.terminate()` sau 25 giây, và ghi kết quả trong một transaction [[2]](#ref-2) [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6) [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9).
- Tiến độ được ghi DB tối đa mỗi giây bằng `GREATEST` để đơn điệu và phát `NOTIFY backtest_events`; API `LISTEN` rồi gateway `/api/backtests/ws` fan-out theo `userId`; orphan sweeper chạy lúc khởi động và mỗi 30 giây để đánh dấu run mồ côi `failed` (`WORKER_CRASHED`) [[10]](#ref-10) [[2]](#ref-2) [[11]](#ref-11) [[12]](#ref-12) [[13]](#ref-13) [[14]](#ref-14).
- Các vấn đề đã kiểm trong code: sweeper đo timeout từ `started_at` còn timeout thread bắt đầu sau khi tải nến nên có thể đánh dấu failed một run còn sống; downsample equity xảy ra hai lần; phần lớn tải nến/dựng price series/pack `SharedArrayBuffer` vẫn chạy trên main thread của Worker; createRun bỏ qua `idempotencyKey`; run completed có equity curve một điểm bị API trả `result: null` [[4]](#ref-4) [[7]](#ref-7) [[8]](#ref-8) [[13]](#ref-13) [[15]](#ref-15) [[16]](#ref-16).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Cách ngây thơ thứ nhất là kiểm tra "user này đang có run chưa" bằng `SELECT` rồi `INSERT` trong service. (Ví dụ giả định) Người dùng bấm đúp hoặc mở hai tab và gửi hai `POST /api/backtests` gần như đồng thời; cả hai transaction cùng đọc thấy chưa có run `running`, cả hai cùng insert, tạo ra hai run song song cho một tài khoản và nhân đôi tải CPU/database. Crypto Force đẩy ràng buộc xuống PostgreSQL bằng partial unique index trên `(user_id) WHERE status = 'running' AND origin = 'manual'`; request thứ hai nhận lỗi unique index và API đổi thành `409 BACKTEST_ALREADY_RUNNING` kèm run đang chạy [[1]](#ref-1) [[2]](#ref-2) [[4]](#ref-4).

Cách ngây thơ thứ hai là chạy `packages/engine` ngay trên event loop chính của Worker. (Ví dụ giả định) Một run 100.000 nến chiếm CPU vài trăm mili giây đến vài giây; trong lúc đó timer cập nhật tiến độ, timer orphan sweeper, nhận tín hiệu `NOTIFY cancel_requested` và các job khác của Worker đều bị trễ. Nếu muốn dừng cứng một run treo thì không có cách nào ngoài giết cả process Worker, làm chết luôn các job khác. Thiết kế tách `worker_threads` để CPU engine nằm trong thread riêng, main thread vẫn nhận sự kiện và có thể gọi `worker.terminate()` khi timeout hoặc sau thời gian hủy [[2]](#ref-2) [[8]](#ref-8).

Cách ngây thơ thứ ba là truyền tiến độ qua bộ nhớ trong process hoặc ghi DB mỗi nến. API và Worker là hai process khác nhau nên biến trong bộ nhớ của Worker không tới được WebSocket ở API; nếu không có PostgreSQL làm trung gian thì tiến độ biến mất khi tab mới mở hoặc API restart. Ngược lại, ghi DB và phát `NOTIFY` mỗi nến sẽ tạo hàng trăm nghìn lệnh ghi/notify cho một run. Crypto Force giới hạn ghi tiến độ tối đa một lần mỗi giây, phát `NOTIFY` trên kênh `backtest_events`, và giữ trạng thái bền trong bảng `backtest_runs` để Web đọc lại bằng `GET /api/backtests/active` khi reload [[10]](#ref-10) [[2]](#ref-2) [[4]](#ref-4) [[11]](#ref-11) [[14]](#ref-14).

Cách ngây thơ thứ tư là để `retryLimit` mặc định cho job backtest thủ công. (Ví dụ giả định) Worker bị crash giữa chừng; pg-boss tự retry job và chạy lại một backtest mà người dùng tưởng đã hủy hoặc đã thấy lỗi. Hệ thống đặt `retryLimit: 0` cho `backtest.manual` và dùng orphan sweeper để chuyển run mồ côi sang `failed` thay vì tự chạy lại; chỉ có một nơi giải phóng khóa chạy là trạng thái cuối do sweeper ghi [[2]](#ref-2) [[5]](#ref-5) [[6]](#ref-6) [[13]](#ref-13).

## 2. Cơ chế xử lý trong Crypto Force

### Khóa chạy, snapshot và lưu kết quả

Bảng `backtest_runs` có `UNIQUE (user_id, run_number)`, partial unique index `uq_backtest_runs_active_manual` trên `(user_id) WHERE status = 'running' AND origin = 'manual'`, các CHECK cho `strategy_origin` (`builtin`, `library`, `unsaved`), `status` (`running`, `completed`, `failed`, `cancelled`) và `progress_percent` trong `[0, 100]` [[3]](#ref-3). Bảng `backtest_trades` có PK riêng, FK `run_id` cascade, unique `(run_id, trade_index)` để phân trang và các cột tiền tệ/phần trăm dùng `numeric`; bảng `backtest_run_series` có PK vừa là FK tới `run_id` (quan hệ 1-1) chứa `equity_curve_json`, `price_series_json`, `assumptions_json`, `support_level`, `resistance_level` [[3]](#ref-3) [[1]](#ref-1).

`backtest.service.ts` xử lý `createRun` theo thứ tự: kiểm rate limit bucket `backtest`; ước lượng số nến từ `from`/`to`/`timeframe` và từ chối nếu vượt `MAX_BACKTEST_CANDLES = 500_000`; dựng snapshot (`strategyOrigin`, `strategyNameSnapshot`, `strategyVersionSnapshot`, `strategyKindSnapshot`, `rulesSnapshot`, `executableDefinitionSnapshot`, `engineVersion = ENGINE_VERSION`); gọi `insertRunningRun` để insert và map lỗi unique index thành `409` kèm `activeRun` (thử lại một lần nếu run vừa xong); rồi enqueue payload `{ runId, userId, origin: 'manual', enqueuedAt }` [[4]](#ref-4) [[17]](#ref-17). Nếu enqueue lỗi, `markEnqueueFailed` đánh dấu run `failed` để không giữ khóa; nếu API crash giữa insert và enqueue, run `running` không có job sẽ được sweeper dọn về sau [[4]](#ref-4) [[17]](#ref-17) [[13]](#ref-13).

Worker `backtest.handler.ts` gọi `loadRunningSnapshot(runId, userId)` (chỉ nhận run `running` đúng user), validate `executable_definition_snapshot` bằng `executableStrategyDefinitionSchema`, tra plugin để tính `warmupCount` và dựng `engineBacktestConfigSchema`; nếu snapshot không còn `running` thì handler trả về mà không làm gì [[7]](#ref-7) [[15]](#ref-15). Khi hoàn tất, repository `commitCompleted` mở transaction, cập nhật `backtest_runs` với `WHERE id = $1 AND status = 'running'`, insert `backtest_trades` từ `jsonb_to_recordset` và insert `backtest_run_series`; nếu số dòng update khác 1 thì rollback và trả `false` để handler không phát sự kiện hoàn tất giả [[15]](#ref-15). `commitFailed` và `commitCancelled` cũng có điều kiện `status = 'running'`, giữ khóa trạng thái cuối (BT-112 trong tài liệu trạng thái) [[15]](#ref-15) [[10]](#ref-10) [[2]](#ref-2).

### Worker pool, timeout và hủy hai lớp

`apps/worker/src/index.ts` chỉ tạo `PgBoss` khi role `backtest` hoặc `search` bật; nhánh Backtest tạo `progressBus`, thread pool với kích thước `BACKTEST_WORKER_CONCURRENCY`, orphan sweeper, gọi `sweeper.sweepOnce()` lúc khởi động rồi `boss.work('backtest.manual', { localConcurrency: BACKTEST_WORKER_CONCURRENCY, pollingIntervalSeconds: 0.5 })` [[6]](#ref-6). Nếu có role `backtest` mà không có `boss`/`candleSource` thì nhánh này không chạy; `workerEnvSchema` mặc định `WORKER_ROLES` gồm cả bốn role nên production mặc định vẫn bật [[6]](#ref-6).

`backtest-thread-runner.ts` cung cấp hai đường: `startBacktestThread` tạo worker mới mỗi lần (dùng cho test/direct), còn `createBacktestThreadPool` tạo sẵn `size` worker và tái sử dụng khi một run kết thúc bình thường [[8]](#ref-8). Mỗi run có một `SharedArrayBuffer` nhỏ làm cờ hủy (`Int32Array`) và một `SharedArrayBuffer` chứa nến đóng gói (`Float64Array`, 7 trường mỗi nến gồm `openTime`, OHLCV và `isClosed`) [[8]](#ref-8). Thread `backtest-worker-thread.ts` giải nén, gọi `runBacktest` với `shouldCancel: () => Atomics.load(cancelFlag, 0) === 1` và `onProgress` gửi message về parent; lỗi `BacktestEngineError` mã `CANCELLED` gửi message `cancelled`, lỗi khác gửi `failed` [[9]](#ref-9) [[7]](#ref-7). Engine kiểm `shouldCancel()` mỗi 256 nến và ném `CANCELLED` khi cờ bật [[18]](#ref-18).

Engine không tự đo thời gian thực hay tạo thread; nó chỉ nhận callbacks `onProgress` và `shouldCancel` từ caller [[19]](#ref-19) [[18]](#ref-18). Timeout và hủy do main thread của Worker giám sát: `DEFAULT_RUN_TIMEOUT_MS = 600_000` và `DEFAULT_FORCE_TERMINATE_MS = 25_000` [[8]](#ref-8). Khi hết giờ chạy, parent bật cờ hủy, gọi `worker.terminate()` và trả `failed` với mã `BACKTEST_TIMEOUT`; khi nhận yêu cầu hủy, parent bật cờ hủy và đặt timer 25 giây; nếu thread chưa thoát thì `worker.terminate()` và trả `cancelled` với `forced: true` [[8]](#ref-8). Pool đánh dấu worker không tái sử dụng nếu bị timeout/terminate/exit lỗi và tạo worker mới bù vào danh sách idle [[8]](#ref-8).

Phía API, `cancelRun` gọi repository `requestCancel` để đặt `cancel_requested_at`; nếu run đã terminal thì trả run đó; nếu chưa thì phát sự kiện `cancel_requested` qua `BacktestProgressBus` rồi gọi `waitForTerminal` [[4]](#ref-4) [[17]](#ref-17). `waitForTerminal` subscribe bus, lặp đọc row trong PostgreSQL cho tới khi `status` là `completed`/`failed`/`cancelled`, đồng thời đặt timer `DEFAULT_CANCEL_TIMEOUT_MS = 30_000`; hết 30 giây mà run vẫn `running` thì xóa `cancel_requested_at` và trả `504 CANCEL_TIMEOUT` [[4]](#ref-4). Ở Worker, `backtest.handler.ts` nhận `cancel_requested` từ bus (chỉ lọc đúng `runId` và `userId`), đặt timer 1 giây làm vòng kiểm dự phòng `isCancelRequested` trong DB, rồi gọi `controller.abort()` cho fetch nến và `thread.requestCancel()` cho thread; sau khi thread trả `cancelled`, handler gọi `commitCancelled`; nếu run kịp `completed` trước khi hủy có hiệu lực thì trạng thái `completed` được giữ [[7]](#ref-7) [[4]](#ref-4) [[17]](#ref-17).

### Tiến độ LISTEN/NOTIFY tới WebSocket

Khi handler tick mỗi 1 giây, nó gọi `updateProgressAndHeartbeat(run.id, progressPercent, now)` với SQL `progress_percent = GREATEST(progress_percent, $2), last_heartbeat_at = $3 WHERE id = $1 AND status = 'running'`, rồi phát `{ type: 'progress', runId, userId, progressPercent, updatedAt }` qua bus [[15]](#ref-15) [[7]](#ref-7). Bus phía Worker (`worker-progress-bus.ts`) và phía API (`pg-notify-bus.ts`) dùng một `pg.Pool` để `SELECT pg_notify($1, $2)` trên kênh `backtest_events`, một `pg.Client` riêng để `LISTEN`, tự kết nối lại sau 1 giây khi lỗi/end, và kiểm payload bằng `backtestBusEventSchema` trước khi fan-out cho subscriber; payload bị giới hạn 7.500 byte [[11]](#ref-11) [[14]](#ref-14).

API `apps/api/src/index.ts` tạo một `progressBus` dùng chung cho `backtestService` và `attachBacktestWs`, rồi gắn gateway WebSocket riêng tại `/api/backtests/ws` với quota `WS_BACKTEST_MAX_CONNECTIONS_PER_USER` [[20]](#ref-20) [[12]](#ref-12). Gateway kiểm `Origin`, bắt buộc TLS khi production, xác thực cookie phiên bằng Better Auth và từ chối nếu session hết hạn; khi phiên bị thu hồi hoặc hết hạn theo chu kỳ kiểm trong bộ nhớ/DB, gateway đóng kết nối bằng mã `4401`; kết nối vượt quota nhận `4429`; client chậm với `bufferedAmount > 65536` bị đóng `4008` [[12]](#ref-12). Gateway đăng ký một subscriber với bus, map sự kiện thành frame `backtest_progress`, `backtest_completed`, `backtest_failed`, `backtest_cancelled`, bỏ qua `cancel_requested` (sự kiện nội bộ API/Worker), và gửi heartbeat mỗi 5 giây [[12]](#ref-12).

```mermaid
sequenceDiagram
    participant W as Tab Web
    participant A as API và gateway WebSocket
    participant D as PostgreSQL
    participant K as Worker
    participant T as worker_threads
    W->>A: Tạo backtest
    A->>D: Ghi run running kèm snapshot và enqueue job
    D-->>K: pg-boss giao job
    K->>D: Đọc snapshot và nến lịch sử
    K->>T: Chạy engine với cờ hủy dùng chung
    loop Tối đa mỗi giây
        K->>D: Cập nhật tiến độ đơn điệu và phát NOTIFY
        D-->>A: LISTEN nhận sự kiện
        A-->>W: Khung tiến độ
    end
    K->>D: Transaction lưu lệnh, chuỗi và trạng thái cuối
    K->>D: Phát NOTIFY trạng thái cuối
    D-->>A: LISTEN nhận sự kiện
    A-->>W: Khung hoàn tất, thất bại hoặc đã hủy
```

### Orphan sweeper

`orphan-run-sweeper.ts` chạy `sweepOnce` lúc khởi động Worker và định kỳ mỗi `30_000 ms`; mỗi lần quét tìm các run `running` có `started_at < now - 60_000` hoặc `started_at < now - 600_000` qua `findOrphanedRunningRuns`, sau đó hỏi lại `pg-boss` xem job của run còn ở trạng thái `created`/`retry`/`active` không [[13]](#ref-13) [[6]](#ref-6) [[5]](#ref-5). Nếu job còn active và heartbeat chưa cũ và thời gian chạy chưa vượt ngưỡng thì bỏ qua; ngược lại gọi `commitFailed` với mã `WORKER_CRASHED` và `failureReason = 'The worker stopped before the run finished.'`, guard yêu cầu một trong ba điều kiện: thiếu job (`queueMissing`), heartbeat cũ hơn 60 giây hoặc `started_at` cũ hơn 600 giây, rồi phát sự kiện `failed` để giải phóng partial unique index [[13]](#ref-13) [[15]](#ref-15).

```mermaid
flowchart LR
    S["Sweeper quét định kỳ"] --> Q["Tìm run running đã cũ"]
    Q --> C{"Job pg-boss còn active?"}
    C -->|Có, heartbeat tươi và chưa quá hạn| B["Bỏ qua run"]
    C -->|Không hoặc quá hạn| F["Cập nhật failed WORKER_CRASHED"]
    F --> N["Phát sự kiện failed để giải phóng khóa chạy"]
```

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Cái giá của thiết kế: (1) mỗi chuyển trạng thái cuối phải giữ điều kiện `status = 'running'` và xử lý kết quả `rowCount !== 1` để chống race; (2) Worker và API đều có một `pg.Client` LISTEN riêng cộng với pool publisher, nghĩa là thêm connection và reconnect logic; (3) `NOTIFY` không bền, sự kiện có thể mất khi listener reconnect hoặc nếu Web mở tab sau khi sự kiện đã phát; (4) tiến độ chỉ mịn tới 1% theo nến và cập nhật tối đa mỗi giây, nên run rất ngắn có thể chỉ thấy bước nhảy từ 0 lên 100.

Các vấn đề đã kiểm trực tiếp trong code:

1. **Sweeper có thể đánh dấu failed một run còn sống vì đo timeout từ `started_at`.** Sweeper dùng `started_at < now - 600_000` và guard `started_at < maxStartedBefore` [[15]](#ref-15), nhưng timer `DEFAULT_RUN_TIMEOUT_MS = 600_000` của thread chỉ bắt đầu khi `threadRunner.run(...)` được gọi, sau khi Worker đã tải snapshot, nến và (nếu cần) tin tức [[7]](#ref-7) [[8]](#ref-8). Nếu thời gian chờ queue + tải nến + tải tin làm tổng thời gian từ lúc tạo run vượt 10 phút trước khi thread chạy xong, điều kiện `runtimeExceeded` thành `true`; sweeper không còn bị `active && !heartbeatStale` chặn vì `runtimeExceeded`, nên gọi `commitFailed`, và guard cũng đúng vì `started_at < maxStartedBefore`. Khi worker thread kết thúc sau đó, `commitCompleted` trả `false` và kết quả engine bị bỏ. Đây là race giữa hai đồng hồ đo khác mốc thời gian.

2. **Điều kiện quét của sweeper dùng `started_at` cho cả hai ngưỡng heartbeat.** `findOrphanedRunningRuns` có `WHERE status = 'running' AND (started_at < $1 OR started_at < $2)` với `$1 = now - 60s` và `$2 = now - 600s` [[15]](#ref-15), rồi mới tính `heartbeat_stale = last_heartbeat_at IS NOT NULL AND last_heartbeat_at < $1`. Hệ quả: một run có heartbeat mất nhưng mới bắt đầu dưới 60 giây chưa vào danh sách quét; ngược lại mọi run đã bắt đầu trên 60 giây đều vào danh sách dù heartbeat tươi. Tệ hơn, nếu `last_heartbeat_at IS NULL` (worker chết trước lần cập nhật đầu tiên) thì `heartbeat_stale` là `false`; nếu job vẫn còn active trong pg-boss, sweeper chờ tới mốc `started_at + 600s` mới dọn, giữ khóa một run chết tới 10 phút.

3. **Downsample equity curve xảy ra hai lần.** Thread `backtest-worker-thread.ts` đã gọi `downsampleSeries(output.equityCurve)` trước khi postMessage `completed` [[9]](#ref-9); sau đó `backtest.handler.ts` trong `finish` lại gọi `downsampleSeries(outcome.output.equityCurve)` một lần nữa trước khi giao cho `commitCompleted` [[7]](#ref-7). Cả hai tầng đều là code production, nên kết quả lưu DB là ảnh thu nhỏ của mảng đã thu nhỏ, tốn thêm CPU và có thể làm mất thêm điểm equity so với một lần downsample.

4. **Phần lớn công việc nặng vẫn nằm trên main thread của Worker.** `worker_threads` chỉ chạy `runBacktest`; trước khi gọi thread, `backtest.handler.ts` tự gọi `loadHistoricalCandles`, dựng mảng `closes`, chạy `calculateSma(closes, 20)` và `calculateSma(closes, 50)`, quét toàn bộ nến để tìm `minLow`/`maxHigh`, downsample và tạo `priceSeries` [[7]](#ref-7) [[21]](#ref-21). Khi pool chạy, `createBacktestThreadPool.run` còn gọi `packCandlesShared(params.candles)` đồng bộ trên main thread để tạo `SharedArrayBuffer` kích thước `số nến * 7 * 8` byte (với 500.000 nến là khoảng 28 MB) rồi mới `postMessage` [[8]](#ref-8). Điều này làm giảm mức cô lập CPU mà kiến trúc hướng tới; một backtest lớn vẫn có thể làm trễ timer tick tiến độ và các job khác trên main thread trong lúc tải nến, tính chỉ báo, downsample và đóng gói (`Inferred`: chưa có số đo event-loop lag cho phần này trong repo).

5. **Thứ tự commit quyết định trạng thái `cancelled` hay `failed` khi hủy muộn.** Handler kiểm hủy trước khi fetch nến: sau khi subscribe và đặt timer, nó gọi `await checkCancellation()` và nếu `controller.signal.aborted` thì `finish({ status: 'cancelled', forced: false, workerThreadMs: 0 })` [[7]](#ref-7). `finish` vẫn đi qua `commitCancelled` với điều kiện `status = 'running'`; nếu run đã bị sweeper chuyển `failed` trong lúc API nhận cancel thì `commitCancelled` trả `false` và handler dừng không phát sự kiện, còn API `waitForTerminal` vẫn đọc thấy `failed` và trả run đó [[15]](#ref-15) [[4]](#ref-4). Hành vi này đúng với khóa trạng thái cuối nhưng cho thấy queue chậm và sweeper có thể quyết định run kết thúc là `cancelled` hay `failed`.

6. **Gateway WebSocket không gửi trạng thái hiện tại khi client vừa kết nối.** `attachBacktestWs` chỉ đăng ký nhận sự kiện bus và forward các sự kiện phát sau thời điểm kết nối; nó không đọc DB để gửi snapshot run đang chạy cho client mới [[12]](#ref-12). Do đó nếu tab mở sau khi sự kiện `completed` đã phát hoặc trong lúc LISTEN reconnect, client không nhận lại sự kiện cuối qua WebSocket; tài liệu kiến trúc dựa vào `GET /api/backtests/active` để Web đồng bộ lại tiến độ bền khi reload/mở tab [[10]](#ref-10) [[2]](#ref-2). `GET /api/backtests/active` có trong API nhưng việc bù trạng thái cuối cho một run đã xong phụ thuộc client gọi REST chi tiết.

7. **Hai bản cài bus gần như sao chép nhau.** `apps/api/src/providers/backtest/pg-notify-bus.ts` và `apps/worker/src/services/worker-progress-bus.ts` có logic parse notification, reconnect, giới hạn 7.500 byte gần như trùng nhau [[11]](#ref-11) [[14]](#ref-14). Mỗi process tạo hai connection cho bus (một pool publisher + một client listener), và mỗi lần `waitForTerminal` của API chỉ thêm subscriber vào cùng instance chứ không mở connection mới; đây là điểm cần đồng bộ sửa khi đổi schema sự kiện hoặc cơ chế reconnect.

8. **`createRun` bỏ qua `idempotencyKey` đầu vào.** Chữ ký `createRun(userId, input, _idempotencyKey)` nhận tham số nhưng không lưu hay dùng nó [[4]](#ref-4). Nếu client retry một request sau khi run đầu đã kết thúc (khi partial unique index không còn chặn), hệ thống tạo một run mới thay vì trả lại kết quả cũ; chỉ khi run đầu còn `running` thì `409` mới ngăn được (`Inferred`: chưa thấy client nào gửi idempotency key trong repo, nhưng API nhận tham số này).

9. **Snapshot definition nullable và validate definition bị trì hoãn tới Worker.** `executable_definition_snapshot` là cột `jsonb` nullable trong schema [[3]](#ref-3); `createBacktestInputSchema` cho phép `strategyId: null` kèm `strategyName` bất kỳ và `unsavedDefinition` tùy chọn [[22]](#ref-22). `snapshotOf` chỉ coi đúng tên `'MA Crossover'` là builtin có definition mặc định; tên khác không có `unsavedDefinition` sẽ lưu snapshot definition `null` và run được enqueue thành công, sau đó Worker mới fail với `INVALID_STRATEGY_RULES` [[4]](#ref-4) [[7]](#ref-7). Run tốn một vòng queue/lock cho lỗi lẽ ra phát hiện được ở API.

10. **Cột `origin` không có CHECK constraint.** Schema có CHECK cho `strategy_origin`, `status` và `progress_percent` nhưng không có CHECK cho `origin` [[3]](#ref-3); partial unique index chỉ áp dụng cho `origin = 'manual'`. Hiện service luôn ghi `manual`, nên chưa có lỗi, nhưng nếu sau này thêm origin khác mà quên cập nhật index/CHECK thì khóa một-run-mỗi-tài-khoản sẽ không còn chắc chắn.

11. **Run completed có thể bị API trả `result: null` khi thiếu nến warm-up.** `runBacktest` có nhánh `tradingStartIndex >= candles.length`: trả `trades: []` và `equityCurve` chỉ gồm một điểm với vốn ban đầu [[16]](#ref-16). Worker lưu bình thường và đánh dấu `completed`; nhưng API `parseEquityCurveStrict` yêu cầu mảng có ít nhất 2 phần tử và `parsePriceSeriesStrict` cũng yêu cầu ít nhất 2 phần tử, nên `resultOf` trả `null` cho một run `completed` [[4]](#ref-4). Run vẫn hiện trạng thái `Completed` nhưng không có summary/equity curve để hiển thị.

12. **`progress` được phát lại mỗi giây dù giá trị phần trăm không đổi.** Timer `tick()` trong handler gọi `updateProgressAndHeartbeat` và `progressBus.publish` mỗi 1 giây bất kể `progressPercent` có tăng hay không [[7]](#ref-7); điều này giữ heartbeat tươi nhưng tạo một `NOTIFY` mỗi giây cho mỗi run đang chạy và fan-out tới mọi tab của user, chưa có cơ chế gộp/so sánh trước khi phát [[11]](#ref-11) [[12]](#ref-12).

## 4. Câu hỏi follow-up thường gặp

**Tại sao khóa một-run-mỗi-tài-khoản phải nằm ở database thay vì Redis?**
Vì API có thể chạy nhiều process/tab và yêu cầu này phải nguyên tử với việc tạo run trong cùng transaction/nghiệp vụ lưu run; partial unique index trên PostgreSQL vừa chặn race, vừa cho phép map lỗi thành `409` kèm run đang chạy, và khi run kết thúc thì index tự giải phóng đúng theo trạng thái bền [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).

**Worker hủy một backtest đang chạy như thế nào?**
Hai lớp: cờ hợp tác bằng `cancel_requested_at` trong DB + `NOTIFY cancel_requested` để `thread.requestCancel()` bật `Atomics` trên `SharedArrayBuffer`, engine kiểm `shouldCancel()` mỗi 256 nến và ném `CANCELLED`; nếu thread không thoát trong 25 giây, parent gọi `worker.terminate()` và commit `cancelled` với `forced: true`; API chờ tối đa 30 giây rồi trả `504 CANCEL_TIMEOUT` nếu run vẫn `running` [[2]](#ref-2) [[4]](#ref-4) [[7]](#ref-7) [[8]](#ref-8) [[18]](#ref-18).

**Tại sao cần orphan sweeper khi đã có pg-boss?**
Vì manual backtest đặt `retryLimit: 0` để không tự chạy lại ngoài ý muốn, nên khi process Worker chết, pg-boss chỉ làm job hết hạn chứ không đổi `backtest_runs.status` khỏi `running`; run mồ côi sẽ giữ partial unique index vô thời hạn. Sweeper tìm run không còn job active hoặc heartbeat cũ/vượt thời gian, ghi `failed` với `WORKER_CRASHED` và phát sự kiện `failed` để giải phóng khóa [[2]](#ref-2) [[13]](#ref-13) [[6]](#ref-6) [[5]](#ref-5).

## References

1. <a id="ref-1"></a>[Data Model & Persistence](../../architecture/21-database.md)
2. <a id="ref-2"></a>[Architectural Decisions](../../architecture/30-decisions.md)
3. <a id="ref-3"></a>[backtest.ts schema](../../../apps/api/src/database/schema/backtest.ts)
4. <a id="ref-4"></a>[backtest.service.ts](../../../apps/api/src/services/backtest.service.ts)
5. <a id="ref-5"></a>[pg-boss-queue.ts](../../../apps/api/src/providers/backtest/pg-boss-queue.ts)
6. <a id="ref-6"></a>[apps/worker/src/index.ts](../../../apps/worker/src/index.ts)
7. <a id="ref-7"></a>[backtest.handler.ts](../../../apps/worker/src/jobs/backtest.handler.ts)
8. <a id="ref-8"></a>[backtest-thread-runner.ts](../../../apps/worker/src/services/backtest-thread-runner.ts)
9. <a id="ref-9"></a>[backtest-worker-thread.ts](../../../apps/worker/src/services/backtest-worker-thread.ts)
10. <a id="ref-10"></a>[System States & Lifecycle](../../architecture/20-state-machine.md)
11. <a id="ref-11"></a>[pg-notify-bus.ts](../../../apps/api/src/providers/backtest/pg-notify-bus.ts)
12. <a id="ref-12"></a>[backtest.ws.ts](../../../apps/api/src/api/ws/backtest.ws.ts)
13. <a id="ref-13"></a>[orphan-run-sweeper.ts](../../../apps/worker/src/services/orphan-run-sweeper.ts)
14. <a id="ref-14"></a>[worker-progress-bus.ts](../../../apps/worker/src/services/worker-progress-bus.ts)
15. <a id="ref-15"></a>[worker-backtest.repository.ts](../../../apps/worker/src/repositories/worker-backtest.repository.ts)
16. <a id="ref-16"></a>[run-backtest.ts](../../../packages/engine/src/backtesting/run-backtest.ts)
17. <a id="ref-17"></a>[backtest.repository.ts](../../../apps/api/src/repositories/backtest.repository.ts)
18. <a id="ref-18"></a>[simulate-trades.ts](../../../packages/engine/src/backtesting/simulate-trades.ts)
19. <a id="ref-19"></a>[Backtesting & Trade Simulation](../../architecture/13-backtesting.md)
20. <a id="ref-20"></a>[apps/api/src/index.ts](../../../apps/api/src/index.ts)
21. <a id="ref-21"></a>[candle-loader.ts](../../../apps/worker/src/services/candle-loader.ts)
22. <a id="ref-22"></a>[backtest.schema.ts](../../../packages/shared/src/schemas/backtest.schema.ts)
