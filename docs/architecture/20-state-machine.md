# System States & Lifecycle

Đọc file này để biết process và đối tượng nào có vòng đời trong hệ thống, bên sở hữu trạng thái, các sự kiện chuyển trạng thái và cách kết thúc hoặc xử lý lỗi.

## Drivers

| Driver | Cơ chế đáp ứng |
| --- | --- |
| Thời hạn và thu hồi phiên (SS-01, SS-05, RP-06) | API quản lý hiệu lực session; Web nhận biết qua lần kiểm phiên [[1]](#ref-1) |
| Phân biệt chưa đăng nhập và không kiểm được phiên (SS-03, SS-07) | Trạng thái truy cập workspace tách khỏi trạng thái session trong DB |
| Phục hồi khi kết nối Binance bị đóng và đồng bộ lại sau gián đoạn (QA-06, QA-16, MK-98 đến MK-108, MK-122, MK-126 đến MK-130) | Vòng đời kết nối upstream Binance WebSocket, vòng đời kết nối WebSocket của client và máy trạng thái đồng bộ Realtime tại Web (ADR-009 đến ADR-011) [[8]](#ref-8) [[9]](#ref-9) |
| Dừng cập nhật trực tiếp trên mọi tab khi phiên hết hạn hoặc bị thu hồi (MK-121, MK-129) | Hook thu hồi trong API kết hợp kiểm phiên theo lô đóng mọi kết nối WebSocket liên quan bằng mã `4401` (ADR-010) [[6]](#ref-6) |
| Job lỗi có thể được theo dõi (QA-07), cô lập tải đồng thời (QA-04, QA-19), quan sát loop (QA-08) | Thiết kế Phase 4 cho vòng đời `BacktestRun`, Worker `pg-boss` + `worker_threads` và `BacktestProgressBus` (ADR-017, ADR-018); hiện trạng code mới có queue bootstrap, chưa đăng ký handler nghiệp vụ [[2]](#ref-2) [[6]](#ref-6) |
| Chạy một backtest thủ công mỗi tài khoản, hủy hợp tác, khóa trạng thái cuối và đồng bộ giữa các tab (BT-12, BT-18, BT-20, BT-81, BT-83 đến BT-89, BT-112) | Khóa partial unique index cho run `running`, chuyển trạng thái nguyên tử có điều kiện, hủy hai lớp qua `BacktestProgressBus` + `SharedArrayBuffer` và đẩy sự kiện qua `/api/backtests/ws` (ADR-017 đến ADR-019) [[10]](#ref-10) |
| Xóa item Strategy Library có Undo ngắn hạn và khóa lạc quan khi sửa song song (SE-36, SE-49, SE-50, SL-19, SL-25) | Trạng thái mềm `deleted_at` kèm cửa sổ khôi phục giới hạn phía server và kiểm tra phiên bản kỳ vọng khi lưu sửa (ADR-016) [[11]](#ref-11) |

## Đối tượng và bên sở hữu trạng thái

| Đối tượng | Bên sở hữu, representation | Sự kiện chuyển trạng thái |
| --- | --- | --- |
| Process API | Node.js process; HTTP server, WebSocket server và database pool | Khởi động, nhận `SIGINT`/`SIGTERM`, đóng WebSocket server (`1001`) và upstream stream, đóng HTTP server rồi đóng pool |
| Process Worker | Node.js process; PgBoss instance | Khởi động queue, nhận tín hiệu dừng, `boss.stop({ graceful: true })` |
| Phiên | API/Better Auth; bản ghi `session` cùng thời hạn và cookie | Tạo, gia hạn, thu hồi, hết hạn |
| Quyền truy cập workspace tại Web | Router context và kết quả kiểm phiên; không lưu enum trong DB | Điều hướng, tab hiện lại, nhận `401`/`4401` từ Market Data, API trả session/null hoặc lỗi |
| Reset token | API/Better Auth; bản ghi `verification` | Tạo, hết hạn, bị tiêu thụ hoặc bị vô hiệu sau đổi password |
| Kết nối upstream Binance WebSocket | `BinanceStreamProvider` trong process API; trạng thái trong bộ nhớ | Có subscriber đầu tiên, kết nối mở, ping/pong, xoay trước 24 giờ, ngắt kết nối, backoff kết nối lại, hết subscriber quá thời gian giữ |
| Kết nối client WebSocket | `MarketDataWsGateway` trong process API; bảng ánh xạ socket ↔ `(sessionId, userId, channels)` | Upgrade hợp lệ, subscribe/unsubscribe, kiểm phiên theo lô, vượt ngưỡng đệm `SLOW_CONSUMER`, thu hồi phiên (`4401`), client đóng (`1000`), server shutdown (`1001`) |
| Trạng thái kết nối và đồng bộ Realtime | `useRealtimeWorkspace` và WS client tại Web; tách biệt giữa màn hình và từng slot chart | Tải xong lịch sử đầu, tạm dừng/tiếp tục, quá ngưỡng dữ liệu cũ/đặt lại luồng, mất kết nối, backoff, hết hạn tự thử lại, mở lại kết nối, đồng bộ REST thành công hoặc lỗi từng chart, phiên hết hạn |
| Backtest run thủ công (thiết kế Phase 4) | API và Worker qua bản ghi `backtest_runs` trong PostgreSQL; chưa có bảng/handler trong code | Tạo bản ghi `running`, cập nhật `progress_percent` đơn điệu, đặt `cancel_requested_at`, kết thúc nguyên tử sang `completed`, `failed` hoặc `cancelled` (ADR-017, ADR-018) |
| Kênh tiến độ Backtest WebSocket (thiết kế Phase 4) | `BacktestWsGateway` trong API; ánh xạ `userId ↔ sockets` trong bộ nhớ; chưa triển khai trong code | Upgrade hợp lệ tại `/api/backtests/ws`, nhận `LISTEN/NOTIFY` từ `BacktestProgressBus`, đẩy sự kiện cho các tab của cùng tài khoản, thu hồi phiên (`4401`), đóng chủ động (`1000`) hoặc shutdown (`1001`) (ADR-019) |
| Item trong Strategy Library (thiết kế Phase 4) | API qua bản ghi `strategies` trong PostgreSQL; chưa có bảng trong code | Tạo mới (`deleted_at = null`), cập nhật tạo version mới, đổi tên không tăng version, đặt hoặc gỡ signal source, xóa mềm (`deleted_at` trong cửa sổ Undo), khôi phục trong cửa sổ Undo, xóa vĩnh viễn quá hạn (ADR-016) |
| Strategy Search loop | Chưa có representation trạng thái nghiệp vụ trong code | Chưa đăng ký handler hoặc transition của Discovery Search |

Nguồn cho vòng đời process hiện tại là bootstrap API/Worker [[3]](#ref-3); representation dữ liệu nằm trong Database [[4]](#ref-4). Vòng đời session và token được API kiểm, không phụ thuộc việc Web đang mở hay đã đóng.

## Trạng thái

### Process API

```mermaid
stateDiagram-v2
    state "Khởi tạo cấu hình, pool và ứng dụng" as KhoiTao
    state "HTTP và WebSocket server đang phục vụ" as PhucVu
    state "Đóng WebSocket client (1001) và upstream stream" as DongWS
    state "Đóng HTTP server" as DongHTTP
    state "Đóng database pool" as DongDB
    [*] --> KhoiTao
    KhoiTao --> PhucVu: server.listen
    PhucVu --> DongWS: SIGINT hoặc SIGTERM
    DongWS --> DongHTTP: Giải phóng kết nối WS và bộ định thời
    DongHTTP --> DongDB: Callback server.close
    DongDB --> [*]: Ghi lỗi nếu có, kết thúc process
```

Khi nhận `SIGINT` hoặc `SIGTERM`, API thực hiện bước `DongWS` trước: `wsGateway.close()` đóng mọi kết nối WebSocket đang mở bằng mã `1001`, dừng timer heartbeat và timer kiểm phiên, sau đó `streamHub.close()` đóng kết nối upstream Binance trước khi gọi `server.close` rồi đóng `pool` [[3]](#ref-3). Nhờ vậy `server.close` không bị treo do socket WebSocket còn mở.

### Process Worker

```mermaid
stateDiagram-v2
    state "Khởi động pg-boss" as KhoiTao
    state "Queue đã khởi động" as SanSang
    state "Dừng queue theo graceful shutdown" as Dung
    [*] --> KhoiTao
    KhoiTao --> SanSang: boss.start hoàn tất
    SanSang --> SanSang: Sự kiện lỗi được ghi log
    SanSang --> Dung: SIGINT hoặc SIGTERM
    Dung --> [*]: Thành công hoặc lỗi đều kết thúc process
```

Worker log lỗi từ sự kiện `error` của pg-boss. Khi `boss.stop` thành công, Worker kết thúc process với exit code thành công. Khi `boss.stop` lỗi, Worker ghi log lỗi và kết thúc process với exit code lỗi. Trạng thái queue đã khởi động không đồng nghĩa một loại job nghiệp vụ đã được đăng ký [[3]](#ref-3).

### Phiên ở API

```mermaid
stateDiagram-v2
    state "Phiên có hiệu lực" as HieuLuc
    state "Phiên bị thu hồi" as ThuHoi
    state "Phiên hết hạn" as HetHan
    [*] --> HieuLuc: Đăng nhập thành công
    HieuLuc --> HieuLuc: Gia hạn trong giới hạn cho phép
    HieuLuc --> ThuHoi: Sign out hoặc reset password (SS-01, RP-06)
    HieuLuc --> ThuHoi: Đăng nhập email lại thay token cũ
    HieuLuc --> HetHan: Đạt hạn phiên hoặc hạn tuyệt đối (SS-05)
    ThuHoi --> [*]
    HetHan --> [*]
```

Phiên hết hạn có thể còn bản ghi cho tới khi được kiểm hoặc dọn; trạng thái logic không đồng nghĩa bản ghi đã bị xóa ngay tại mốc hết hạn. Hook kiểm hạn và chặn gia hạn nằm trong `createAuth` [[5]](#ref-5). Theo thiết kế xác thực và cưỡng chế phiên WebSocket (ADR-010), khi phiên chuyển sang `ThuHoi` trong process API, hook Auth thông báo ngay cho `MarketDataWsGateway` đóng các kết nối WebSocket thuộc phiên đó; khi phiên chuyển sang `HetHan` hoặc bị xóa ngoài process, vòng kiểm phiên theo lô phát hiện và đóng trong thời hạn cưỡng chế phiên (MK-121) [[6]](#ref-6).

### Kết nối upstream Binance WebSocket

Trạng thái thuộc sở hữu của `BinanceStreamProvider` trong process API [[8]](#ref-8):

```mermaid
stateDiagram-v2
    state "Nghỉ (chưa có subscriber)" as Nghi
    state "Đang mở kết nối Binance" as DangMo
    state "Đang nhận luồng" as DangNhan
    state "Xoay kết nối trước hạn 24 giờ" as Xoay
    state "Chờ backoff kết nối lại" as ChoThuLai
    [*] --> Nghi
    Nghi --> DangMo: Có topic đầu tiên
    DangMo --> DangNhan: Mở xong và gửi SUBSCRIBE
    DangMo --> ChoThuLai: Lỗi mở kết nối
    DangNhan --> Nghi: Không còn topic quá thời gian giữ
    DangNhan --> Xoay: Đạt mốc xoay chủ động hoặc serverShutdown
    Xoay --> DangNhan: Kết nối mới đăng ký xong, đóng kết nối cũ
    Xoay --> ChoThuLai: Kết nối thay thế lỗi
    DangNhan --> ChoThuLai: Mất kết nối hoặc quá hạn im lặng (QA-06)
    ChoThuLai --> DangMo: Hết backoff có jitter
    ChoThuLai --> Nghi: Không còn topic nào
```

Khi chuyển từ `DangNhan` sang `ChoThuLai`, Stream Hub phát khung `status` với `upstream: "unavailable"` tới mọi client đang kết nối (MK-130). Khi quay lại `DangNhan` sau gián đoạn (không phải sau bước `Xoay` thành công liên tục), Hub phát `status` với `upstream: "available", resyncRequired: true` để các client chạy REST backfill bù nến đóng bị thiếu (QA-06, MK-104, MK-105).

### Kết nối WebSocket và đồng bộ Realtime

Trạng thái tách rõ hai tầng trên Web để đồng bộ chính xác từng chart (MK-104, MK-127) mà vẫn hiển thị một trạng thái tổng quan cho màn hình Realtime [[9]](#ref-9):

```mermaid
stateDiagram-v2
    state "Đang đồng bộ (đệm WS + REST)" as DangDongBo
    state "Đang trực tiếp" as DangTrucTiep
    state "Đã tạm dừng (đóng WS 1000)" as TamDung
    state "Dữ liệu cũ" as DuLieuCu
    state "Mất kết nối, đang thử lại" as MatKetNoiThuLai
    state "Mất kết nối hoàn toàn" as MatKetNoi
    state "Đồng bộ chưa xong (một số chart lỗi)" as DongBoChuaXong
    state "Phiên hết hạn (mã 4401)" as PhienHetHan
    [*] --> DangDongBo: Mở Realtime hoặc bật trực tiếp (MK-78)
    DangDongBo --> DangTrucTiep: Mọi chart hiển thị và sidebar xong (MK-106)
    DangDongBo --> DongBoChuaXong: Có chart backfill thất bại (MK-127)
    DongBoChuaXong --> DangDongBo: Đồng bộ lại thủ công (MK-127)
    DangTrucTiep --> TamDung: Người dùng tạm dừng (MK-73, MK-108)
    TamDung --> DangDongBo: Người dùng tiếp tục (MK-107)
    DangTrucTiep --> DuLieuCu: Quá ngưỡng dữ liệu cũ (MK-98)
    DuLieuCu --> DangTrucTiep: Nhận event hợp lệ hoặc heartbeat (MK-98)
    DuLieuCu --> MatKetNoiThuLai: Quá ngưỡng đặt lại luồng (MK-99)
    DangTrucTiep --> MatKetNoiThuLai: Đứt WS hoặc upstream lỗi (MK-100, MK-130)
    MatKetNoiThuLai --> DangDongBo: WS mở lại hoặc upstream hồi phục (MK-104)
    MatKetNoiThuLai --> MatKetNoi: Hết thời hạn tự thử lại (MK-122)
    MatKetNoi --> MatKetNoiThuLai: Kết nối lại thủ công (MK-102)
    DangTrucTiep --> PhienHetHan: Mã đóng 4401 (MK-121)
    PhienHetHan --> [*]: Hiện màn chặn đăng nhập (MK-40)
```

Nhận mã đóng `4401` hoặc HTTP `401` ở bất kỳ trạng thái nào cũng chuyển ngay sang `PhienHetHan`, dừng mọi timer tự kết nối lại (MK-121) và gọi revalidation để hiển thị màn chặn workspace (MK-40, MK-129). Nhận mã `4429` (`CONNECTION_LIMIT_EXCEEDED` hoặc `RATE_LIMITED`) dừng tự kết nối lại và giữ trạng thái cảnh báo kèm dữ liệu đã tải. Ở cấp từng chart, mỗi slot chart giữ trạng thái riêng (`loading_initial`, `initial_error`, `syncing`, `live`, `sync_failed`) nên một chart ở `initial_error` (MK-131) hoặc `sync_failed` (MK-127) không chặn các chart khác nhận cập nhật trực tiếp.

### Vòng đời Backtest Run (thiết kế Phase 4)

Trạng thái nghiệp vụ của một manual backtest run được lưu bền trong cột `status` của bảng `backtest_runs` (chưa có trong migration hiện tại, triển khai ở Phase 5). Từ góc nhìn người dùng, run chỉ có bốn trạng thái: `running`, `completed`, `failed`, `cancelled` [[10, Cấu hình và chạy backtest thủ công]](#ref-10). Cột `cancel_requested_at` biểu diễn tín hiệu yêu cầu hủy khi run vẫn đang `running` mà không tạo trạng thái hiển thị mới:

```mermaid
stateDiagram-v2
    state "Đang chạy (running)" as DangChay
    state "Đang chờ dừng (cancel_requested_at khác null)" as ChoHuy
    state "Hoàn tất (completed)" as HoanTat
    state "Thất bại (failed)" as ThatBai
    state "Đã hủy (cancelled)" as DaHuy
    [*] --> DangChay: Tạo run và enqueue pg-boss (BT-18, BT-47)
    DangChay --> DangChay: Cập nhật tiến trình đơn điệu (BT-83, BT-84)
    DangChay --> ChoHuy: Người dùng yêu cầu hủy (BT-20)
    DangChay --> HoanTat: Engine xong và lưu kết quả (BT-16)
    DangChay --> ThatBai: Lỗi dữ liệu, rules, quá hạn chạy hoặc crash (BT-15, BT-78, BT-79, BT-81, BT-97, BT-107)
    ChoHuy --> DaHuy: Worker dừng trước khi xong (BT-22)
    ChoHuy --> HoanTat: Run kịp xong trước khi hủy có hiệu lực (BT-85)
    ChoHuy --> ThatBai: Run kịp lỗi trước khi hủy có hiệu lực (BT-85)
    ChoHuy --> DangChay: Quá thời hạn hủy, bỏ yêu cầu hủy (BT-86)
    HoanTat --> [*]
    ThatBai --> [*]
    DaHuy --> [*]
```

Các bất biến bảo vệ vòng đời Backtest Run (ADR-017, ADR-018) [[6]](#ref-6):

- **Khóa trạng thái cuối (BT-112):** Mọi câu lệnh cập nhật trạng thái kết thúc phải kèm điều kiện `WHERE id = $1 AND status = 'running'`. Nếu run đã là `completed`, `failed` hoặc `cancelled`, mọi sự kiện hủy muộn hoặc progress trễ đều bị bỏ qua.
- **Khóa chạy đơn lẻ (BT-18, BT-47):** Partial unique index trên `(user_id) WHERE status = 'running' AND origin = 'manual'` trong PostgreSQL bảo đảm tại một thời điểm mỗi người dùng có tối đa một backtest thủ công đang chạy. Khi gặp vi phạm unique index, API trả xung đột kèm thông tin run đang chạy hiện tại (BT-19) mà không tạo hàng đợi (BT-21).
- **Xử lý tranh chấp khi hủy (BT-20, BT-85, BT-86):** Khi nhận yêu cầu hủy, API đặt `cancel_requested_at = now()` trên bản ghi đang `running` và phát sự kiện `cancel_requested` qua `BacktestProgressBus`. Worker nhận sự kiện (hoặc phát hiện qua vòng kiểm dự phòng mỗi 1 giây — agent đề xuất theo ủy quyền của product owner, trùng nhịp ghi tiến trình và rất nhỏ so với thời hạn hủy BT-86) và bật cờ `Atomics.store` trong `SharedArrayBuffer` để `shouldCancel()` của engine dừng hợp tác; nếu worker thread chưa thoát sau ngưỡng ép dừng nội bộ (25 giây, agent đề xuất theo ủy quyền của product owner để chừa biên 5 giây trước thời hạn hủy run BT-86), Worker gọi `worker.terminate()`. Nếu run kịp hoàn tất hoặc lỗi trước khi Worker ghi `cancelled`, trạng thái cuối `completed` hoặc `failed` được giữ nguyên và API trả trạng thái thật đó để Web hiện thông báo tương ứng và cho phép khởi chạy run mới trong luồng hủy để chạy mới (BT-85). Nếu quá thời hạn hủy run (BT-86) mà run vẫn ở `running`, API xóa `cancel_requested_at` và trả lỗi để run cũ tiếp tục chạy.
- **Cô lập lỗi, timeout và phục hồi sau crash (QA-07, BT-81):** Mỗi job chạy trong một `worker_threads` độc lập với bộ đếm thời hạn chạy tối đa của một run (BT-81). Khi quá hạn, Worker bật cờ hủy rồi `worker.terminate()`, ghi `status = 'failed'` với mã `BACKTEST_TIMEOUT`. Nếu tiến trình Worker chết đột ngột, `pg-boss` chỉ làm hết hạn bản ghi job nội bộ (`retryLimit: 0` cho manual backtest để tránh tự chạy lại ngoài ý muốn); vì vậy `apps/worker` chạy một bộ đối soát run mồ côi (orphan-run sweeper) lúc khởi động và định kỳ mỗi 30 giây (agent đề xuất theo ủy quyền của product owner: đủ nhanh để giải phóng khóa chạy đơn lẻ sau crash mà không tạo tải đáng kể cho DB). Bộ đối soát tìm các `backtest_runs` đang `running` nhưng không còn job hoạt động trong `pg-boss` (hoặc `last_heartbeat_at` quá 60 giây, hoặc vượt thời hạn chạy tối đa BT-81), cập nhật nguyên tử sang `status = 'failed'` với mã `WORKER_CRASHED` và phát `backtest_failed` qua `BacktestProgressBus` để giải phóng `uq_backtest_runs_active_manual` mà không ảnh hưởng các job khác (QA-07).

### Luồng thực thi và đồng bộ tiến độ giữa API, Worker và Web (thiết kế Phase 4)

```mermaid
sequenceDiagram
    participant W as Web (các tab của user)
    participant A as API và BacktestWsGateway
    participant D as PostgreSQL (runs, pg-boss, NOTIFY)
    participant K as Worker và worker_threads
    W->>A: POST /api/backtests
    A->>D: INSERT backtest_runs (running) và enqueue pg-boss (BT-18)
    A-->>W: 201 BacktestRun (running)
    K->>D: Nhận job từ pg-boss và đọc lịch sử nến
    K->>K: Chạy packages/engine trong worker_threads (QA-19)
    loop Theo lô nến (tối đa 1 lần mỗi giây)
        K->>D: UPDATE progress_percent đơn điệu và NOTIFY (BT-83, BT-84)
        D-->>A: LISTEN backtest_events
        A-->>W: WS backtest_progress tới mọi tab của user (BT-88)
    end
    K->>D: Transaction lưu trades, series và UPDATE status = completed (BT-112)
    K->>D: NOTIFY backtest_completed
    D-->>A: LISTEN backtest_events
    A-->>W: WS backtest_completed (BT-16)
```

Khi người dùng reload trang hoặc mở tab mới trong lúc run đang chạy (BT-89), Web gọi `GET /api/backtests/active` để lấy `progress_percent` bền mới nhất từ PostgreSQL rồi tiếp tục nhận sự kiện tăng dần qua `/api/backtests/ws`, nên tiến trình không bao giờ quay về 0.

### Vòng đời Strategy Library item (thiết kế Phase 4)

Bản ghi `strategies` có ba trạng thái logic điều khiển bằng cột `deleted_at` (ADR-016) [[6]](#ref-6) [[11]](#ref-11):

- **Đang hoạt động (`deleted_at IS NULL`):** Hiển thị trong Strategy Library, chiếm một chỗ trong giới hạn số item mỗi tài khoản (SL-26), giữ tên duy nhất không phân biệt hoa thường theo tài khoản (SE-08, SE-69) và có thể được chọn làm Realtime signal source (SL-10).
- **Đã xóa trong cửa sổ Undo (`deleted_at` còn trong cửa sổ khôi phục phía server):** Ẩn khỏi danh sách Library, lập tức giải phóng tên và gỡ cờ `is_signal_source` (SL-14). `POST /api/strategies/:id/restore` chỉ khôi phục lại `deleted_at = NULL` nếu còn trong cửa sổ 15 giây kể từ `deleted_at` (agent đề xuất theo ủy quyền của product owner: lớn hơn thời hạn toast có Undo SE-36 để chừa biên trễ mạng) và tên chưa bị item khác chiếm, đồng thời không vượt giới hạn số item (SL-26).
- **Đã quá cửa sổ Undo:** Không thể khôi phục qua API (SL-25); job dọn nền xóa vĩnh viễn bản ghi `strategies` và `strategy_versions` liên quan. Các `backtest_runs` từng tham chiếu item giữ nguyên toàn bộ snapshot nhờ `ON DELETE SET NULL` trên `strategy_id` (BT-11, SL-23).

### Đồng bộ trạng thái tại Web

Web không giữ một bản sao bền của trạng thái session. Middleware đọc API khi điều hướng; khi tab hiện lại, `visibilitychange` gọi revalidation. Kết quả `null` mở màn chặn; request lỗi mở lỗi tải có nút thử lại. Cơ chế hiển thị cụ thể thuộc ADR về màn chặn workspace [[6, ADR-001]](#ref-6).

Web chỉ xóa QueryClient cache và điều hướng sau khi request Sign out thành công. Khi request lỗi, Web không chạy nhánh xóa cache. Đây là chuyển trạng thái phía client sau response, không phải transaction chung với việc xóa session ở DB. Cơ chế và rủi ro thu hồi session nằm trong Security [[7]](#ref-7).

## Quyết định

| Hạng mục | Quyết định |
| --- | --- |
| Trạng thái process và domain | Process phục vụ HTTP/WS hoặc queue có vòng đời riêng, không dùng thay trạng thái session hoặc job |
| Trạng thái logic và persistence | Hiệu lực session tính từ dữ liệu và thời gian; trạng thái kết nối WebSocket chỉ giữ trong bộ nhớ runtime |
| Phân tầng trạng thái Realtime | Tách trạng thái kết nối cấp tab với trạng thái đồng bộ cấp từng chart để xử lý độc lập lỗi khởi tạo (MK-131) và lỗi đồng bộ từng phần (MK-127) |
| Trạng thái chưa triển khai | Vòng đời `BacktestRun`, Worker `worker_threads` và `strategies` là thiết kế Phase 4 (ADR-016 đến ADR-018), triển khai ở Phase 5; không coi là đã có trong code cho tới khi migration và handler hoàn tất. Trạng thái Discovery Search chưa có thiết kế chi tiết |

## Rủi ro

- Với các màn hình workspace chưa mở WebSocket (ví dụ trước khi `/api/backtests/ws` được triển khai ở Phase 5), phiên kết thúc ở tab hoặc thiết bị khác vẫn chỉ đổi sau lần kiểm phiên tiếp theo. Riêng màn hình Realtime đang mở WebSocket nhận tín hiệu đóng `4401` trong thời hạn cưỡng chế phiên (MK-121, ADR-010); kênh `/api/backtests/ws` ở Phase 5 áp dụng cùng cơ chế thu hồi này (ADR-019).
- Trong trường hợp `LISTEN/NOTIFY` của PostgreSQL mất kết nối tạm thời giữa Worker và API, sự kiện tiến độ có thể bị rớt; thiết kế bù đắp bằng việc ghi `progress_percent` xuống bảng `backtest_runs` mỗi giây và để API tự động đăng ký lại `LISTEN` kèm fallback đọc `GET /api/backtests/active` phía Web (BT-88, BT-89).
- Chưa có trạng thái nghiệp vụ của Discovery Search để theo dõi vòng lặp sinh candidate; yêu cầu quan sát trạng thái loop (QA-08) được thiết kế khi triển khai module Search [[2]](#ref-2).

## References

1. <a id="ref-1"></a>[Authentication](../UCs/authentication.md)
2. <a id="ref-2"></a>[Quality Attributes](../UCs/quality-attributes.md)
3. <a id="ref-3"></a>[API bootstrap](../../apps/api/src/index.ts) và [Worker bootstrap](../../apps/worker/src/index.ts)
4. <a id="ref-4"></a>[Data Model & Persistence](21-database.md)
5. <a id="ref-5"></a>[Auth config](../../apps/api/src/configs/auth.ts)
6. <a id="ref-6"></a>[Architectural Decisions](30-decisions.md)
7. <a id="ref-7"></a>[Security](23-security.md), [Workspace layout](../../apps/web/app/routes/workspace-layout.tsx), [Revalidation hook](../../apps/web/app/hooks/useRevalidateOnVisible.ts) và [Auth hooks](../../apps/web/app/hooks/useAuth.ts)
8. <a id="ref-8"></a>[Market Data & Realtime Updates](10-market-data.md)
9. <a id="ref-9"></a>[Market Data](../UCs/market-data.md)
10. <a id="ref-10"></a>[Backtest](../UCs/backtest.md)
11. <a id="ref-11"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
