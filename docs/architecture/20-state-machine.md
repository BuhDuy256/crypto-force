# System States & Lifecycle

Đọc file này để biết process và đối tượng nào có vòng đời trong hệ thống, bên sở hữu trạng thái, các sự kiện chuyển trạng thái và cách kết thúc hoặc xử lý lỗi.

## Drivers

| Driver                                                                                                                                                    | Cơ chế đáp ứng                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thời hạn và thu hồi phiên (SS-01, SS-05, RP-06)                                                                                                           | API quản lý hiệu lực session; Web nhận biết qua lần kiểm phiên [[1]](#ref-1)                                                                                                                                                    |
| Phân biệt chưa đăng nhập và không kiểm được phiên (SS-03, SS-07)                                                                                          | Trạng thái truy cập workspace tách khỏi trạng thái session trong DB                                                                                                                                                             |
| Phục hồi khi kết nối Binance bị đóng và đồng bộ lại sau gián đoạn (QA-06, QA-16, MK-98 đến MK-108, MK-122, MK-126 đến MK-130)                             | Vòng đời kết nối upstream Binance WebSocket, vòng đời kết nối WebSocket của client và máy trạng thái đồng bộ Realtime tại Web (ADR-009 đến ADR-011) [[8]](#ref-8) [[9]](#ref-9)                                                 |
| Dừng cập nhật trực tiếp trên mọi tab khi phiên hết hạn hoặc bị thu hồi (MK-121, MK-129)                                                                   | Hook thu hồi trong API kết hợp kiểm phiên theo lô đóng mọi kết nối WebSocket liên quan bằng mã `4401` (ADR-010) [[6]](#ref-6)                                                                                                   |
| Job lỗi có thể được theo dõi (QA-07), cô lập tải đồng thời (QA-04, QA-19), quan sát loop (QA-08)                                                          | Vòng đời BacktestRun qua pg-boss, worker_threads và progress bus đã có handler, thread pool và bộ đối soát (ADR-017, ADR-018) [[2]](#ref-2) [[6]](#ref-6)                                                                       |
| Chạy một backtest thủ công mỗi tài khoản, hủy hợp tác, khóa trạng thái cuối và đồng bộ giữa các tab (BT-12, BT-18, BT-20, BT-81, BT-83 đến BT-89, BT-112) | Khóa partial unique index cho run `running`, chuyển trạng thái nguyên tử có điều kiện, hủy hai lớp qua `BacktestProgressBus` + `SharedArrayBuffer` và đẩy sự kiện qua `/api/backtests/ws` (ADR-017 đến ADR-019) [[10]](#ref-10) |
| Xóa item Strategy Library có Undo ngắn hạn và khóa lạc quan khi sửa song song (SE-36, SE-49, SE-50, SL-19, SL-25)                                         | Trạng thái mềm `deleted_at` kèm cửa sổ khôi phục giới hạn phía server và kiểm tra phiên bản kỳ vọng khi lưu sửa (ADR-016) [[11]](#ref-11)                                                                                       |

| Search có giới hạn, điều khiển bền và phục hồi cùng phiên (DI-03, DI-15–DI-31, DI-63, DI-70–DI-90, DI-100, DI-109–DI-114, DI-117) | Ledger bền, khóa phiên, acceptance theo sequence, lease, permit và heartbeat process đã triển khai trong Discovery Phase 5 [[13]](#ref-13) |
| Tải Search đồng thời và không lặp kết quả (QA-21, QA-22) [[2]](#ref-2) | Worker threads, permit bền, fairness và ledger acceptance theo sequence. Phase 5 chưa đo workload QA; throughput thuộc Phase 6 |
| Phục hồi trong ngân sách và hội tụ lệnh nhiều tab (QA-24, QA-25) [[2]](#ref-2) | Lease, deadline và proof dừng chạy song song, khóa phiên và terminal fencing. Report hội tụ Phase 5 Run 4 đạt `passed: true` (`16/16` kiểm tra trên một host Windows với candle stub cục bộ) [[14]](#ref-14) |

## Đối tượng và bên sở hữu trạng thái

| Đối tượng                                          | Bên sở hữu, representation                                                                      | Sự kiện chuyển trạng thái                                                                                                                                                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Process API                                        | Node.js process; HTTP server, WebSocket server và database pool                                 | Khởi động, nhận `SIGINT`/`SIGTERM`, đóng WebSocket server (`1001`) và upstream stream, đóng HTTP server rồi đóng pool                                                                                                  |
| Process Worker                                     | Node.js process; PgBoss instance                                                                | Khởi động queue, nhận tín hiệu dừng, `boss.stop({ graceful: true })`                                                                                                                                                   |
| Phiên                                              | API/Better Auth; bản ghi `session` cùng thời hạn và cookie                                      | Tạo, gia hạn, thu hồi, hết hạn                                                                                                                                                                                         |
| Quyền truy cập workspace tại Web                   | Router context và kết quả kiểm phiên; không lưu enum trong DB                                   | Điều hướng, tab hiện lại, nhận `401`/`4401` từ Market Data, API trả session/null hoặc lỗi                                                                                                                              |
| Reset token                                        | API/Better Auth; bản ghi `verification`                                                         | Tạo, hết hạn, bị tiêu thụ hoặc bị vô hiệu sau đổi password                                                                                                                                                             |
| Kết nối upstream Binance WebSocket                 | `BinanceStreamProvider` trong process API; trạng thái trong bộ nhớ                              | Có subscriber đầu tiên, kết nối mở, ping/pong, xoay trước 24 giờ, ngắt kết nối, backoff kết nối lại, hết subscriber quá thời gian giữ                                                                                  |
| Kết nối client WebSocket                           | `MarketDataWsGateway` trong process API; bảng ánh xạ socket ↔ `(sessionId, userId, channels)`   | Upgrade hợp lệ, subscribe/unsubscribe, kiểm phiên theo lô, vượt ngưỡng đệm `SLOW_CONSUMER`, thu hồi phiên (`4401`), client đóng (`1000`), server shutdown (`1001`)                                                     |
| Trạng thái kết nối và đồng bộ Realtime             | `useRealtimeWorkspace` và WS client tại Web; tách biệt giữa màn hình và từng slot chart         | Tải xong lịch sử đầu, tạm dừng/tiếp tục, quá ngưỡng dữ liệu cũ/đặt lại luồng, mất kết nối, backoff, hết hạn tự thử lại, mở lại kết nối, đồng bộ REST thành công hoặc lỗi từng chart, phiên hết hạn                     |
| Backtest run thủ công (thiết kế Phase 4)           | API và Worker qua bản ghi `backtest_runs`, handler và repository đã có trong source             | Tạo bản ghi `running`, cập nhật `progress_percent` đơn điệu, đặt `cancel_requested_at`, kết thúc nguyên tử sang `completed`, `failed` hoặc `cancelled` (ADR-017, ADR-018)                                              |
| Kênh tiến độ Backtest WebSocket (thiết kế Phase 4) | `BacktestWsGateway` đã có trong API, giữ ánh xạ `userId ↔ sockets` trong bộ nhớ                 | Upgrade hợp lệ tại `/api/backtests/ws`, nhận `LISTEN/NOTIFY` từ `BacktestProgressBus`, đẩy sự kiện cho các tab của cùng tài khoản, thu hồi phiên (`4401`), đóng chủ động (`1000`) hoặc shutdown (`1001`) (ADR-019)     |
| Item trong Strategy Library (thiết kế Phase 4)     | API qua bảng `strategies` và router Library đã có trong source                                  | Tạo mới (`deleted_at = null`), cập nhật tạo version mới, đổi tên không tăng version, đặt hoặc gỡ signal source, xóa mềm (`deleted_at` trong cửa sổ Undo), khôi phục trong cửa sổ Undo, xóa vĩnh viễn quá hạn (ADR-016) |
| Process liveness của Search (Phase 5)               | Bảng `search_worker_processes`; mỗi process có `process_incarnation` và heartbeat do chính process gia hạn | Ghi danh lúc boot, gia hạn mỗi 5 giây, bị coi là chết sau 30 giây theo giờ DB, tự fence sau 15 giây không gia hạn thành công [[15]](#ref-15) |
| Strategy Search loop (Phase 5)                       | PostgreSQL sở hữu trạng thái; Worker điều phối bằng lease, ghi completion rồi acceptance theo sequence | Chuyển Running, Pausing, Paused và trạng thái cuối; fence công việc cũ; phục hồi phần chưa có kết quả [[13]](#ref-13) |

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

Trạng thái nghiệp vụ của một manual backtest run được lưu bền trong cột `status` của bảng `backtest_runs` (đã có migration Strategy/Backtest). Từ góc nhìn người dùng, run chỉ có bốn trạng thái: `running`, `completed`, `failed`, `cancelled` [[10, Cấu hình và chạy backtest thủ công]](#ref-10). Cột `cancel_requested_at` biểu diễn tín hiệu yêu cầu hủy khi run vẫn đang `running` mà không tạo trạng thái hiển thị mới:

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

### Vòng đời Search và recovery (Phase 5)

Search chạy thật trong Phase 5: bảng ledger và coordination đã có migration, coordinator và evaluate handler chạy trong `apps/worker`, API mở route Search và WebSocket hint.
Pure generator vẫn có `StrategyGenerator.next()`, không sở hữu đồng hồ hay kết quả [[12]](#ref-12).
Worker Backtest giữ handler, thread pool và bộ đối soát riêng [[3]](#ref-3).
Search dùng lại ranh giới tính thuần, không dùng lịch sử hoặc thông báo từng Backtest run.

PostgreSQL sở hữu phiên, sổ candidate và tiến độ đã chấp nhận.
API nhận lệnh. Search coordinator trong Worker nhận quyền điều phối có lease.
Mỗi phép chuyển trạng thái khóa hàng phiên trước khi đọc lại điều kiện.
Queue và bus chỉ đánh thức consumer. Chúng không thay thế dữ liệu bền.
Quyền điều phối và thứ tự kết quả nằm trong ADR-024; liveness process nằm trong ADR-029 [[6]](#ref-6).
Trạng thái schema và migration đã có trong source; report hội tụ Phase 5 Run 4 đạt `passed: true` cho mục tiêu phục hồi (QA-24) và hội tụ lệnh nhiều tab (QA-25) trên một host Windows với candle stub cục bộ [[14]](#ref-14).

```mermaid
stateDiagram-v2
    state "Đang chạy" as Running
    state "Đang tạm dừng" as Pausing
    state "Tạm dừng" as Paused
    state "Hoàn tất" as Completed
    state "Người dùng dừng" as Stopped
    state "Lỗi" as Failed
    [*] --> Running: Tạo phiên mới
    Running --> Pausing: Nhận Pause hợp lệ
    Pausing --> Paused: Hết việc đã nhận và chưa đạt điều kiện dừng
    Paused --> Running: Nhận Resume hợp lệ
    Running --> Completed: Đạt điều kiện dừng
    Pausing --> Completed: Đạt điều kiện dừng
    Running --> Stopped: Nhận Stop
    Pausing --> Stopped: Nhận Stop
    Paused --> Stopped: Nhận Stop
    Running --> Failed: Lỗi chung không phục hồi
    Pausing --> Failed: Lỗi chung không phục hồi
    Paused --> Failed: Hết hạn tạm dừng
```

Không lưu trạng thái Idle. Trạng thái chưa có phiên là kết quả truy vấn rỗng.
`waiting_for_capacity`, `loading_input` và `recovering` là activity của Running hoặc Pausing, không phải trạng thái phiên mới.
Pause giữ activity cần thiết cho công việc đã nhận, kể cả chờ retry hoặc recovery trong drain.
Không mở admission mới trong Pausing. Khi chuyển Paused hoặc trạng thái cuối, activity về NULL.
Pause trước publish input không hủy snapshot load đã nhận. Publish vẫn kiểm fence và deadline trước drain.
Các trạng thái cuối không có cạnh quay lại Running.
Start và Retry tạo ID phiên mới, giữ phiên cũ độc lập (DI-20, DI-21, DI-114) [[13]](#ref-13).

| Sự kiện               | Điều kiện khi giữ khóa phiên                                                              | Hiệu lực nguyên tử                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Start                 | Cấu hình hợp lệ, tài khoản tồn tại, không có phiên hoạt động                              | Tạo Running, snapshot cấu hình, seed cụ thể và ý định dispatch. Cùng operation key trả cùng phiên (DI-80, DI-81) |
| Pause                 | Running và command revision khớp                                                          | Chuyển Pausing, khóa admission mới. Giữ công việc đã nhận, gồm retry còn hợp lệ (DI-75)                          |
| Drain                 | Pausing, input load đã kết thúc và không còn candidate chưa kết thúc trong prefix đã nhận | Kiểm mọi điều kiện dừng trước. Nếu chưa đạt, chuyển Paused và chốt active time                                   |
| Resume                | Paused, chưa hết hạn tạm dừng, command revision khớp                                      | Chuyển Running, mở đoạn active time mới. Giữ prefix, vòng dở và counters (DI-15)                                 |
| Stop                  | Running, Pausing hoặc Paused, command revision khớp                                       | Chuyển Stopped, chốt thời gian, fence công việc còn lại và lưu ý định thông báo (DI-16, DI-77, DI-85)            |
| Điều kiện dừng        | Running hoặc Pausing                                                                      | Chuyển Completed, lưu mọi lý do đồng thời theo thứ tự hiển thị của điều kiện dừng (DI-78)                        |
| Lỗi chung             | Running hoặc Pausing và không còn phục hồi hợp lệ                                         | Chuyển Failed, giữ kết quả đã chấp nhận (DI-24, DI-110)                                                          |
| Hết hạn Paused        | Paused và đạt hạn tạm dừng                                                                | Chuyển Failed, đặt retention của phiên kết thúc (DI-100)                                                         |
| Stop muộn             | Phiên đã ở trạng thái cuối                                                                | Trả phiên hiện tại. Không tăng revision, không tạo thông báo                                                     |
| Lệnh cũ hoặc sai cạnh | Command revision khác hoặc trạng thái không cho phép                                      | Từ chối kèm trạng thái hiện tại. Không suy diễn thành công (DI-82, DI-121)                                       |
| Xóa tài khoản         | Quyền sở hữu còn hiệu lực tại transaction xóa                                             | Fence phiên và dispatch, xóa dữ liệu theo quyền sở hữu. Không tạo thông báo (DI-117)                             |

Command revision chỉ tăng khi lệnh điều khiển hoặc trạng thái phiên thay đổi.
Một revision sự kiện riêng tăng khi dữ liệu hiển thị thay đổi.
Progress liên tục không làm lệnh hợp lệ từ tab hiện tại lỗi chỉ vì một tick.
Hai lệnh cùng command revision cạnh tranh trên khóa phiên. Transaction nhận trước quyết định trạng thái mới.
Admission, acceptance và terminal transition phải đọc cùng hàng phiên.
API đọc lại deadline trước lệnh, nên Resume không thắng việc hết hạn Paused.
Stop hợp lệ ưu tiên ý định dừng của người dùng tại transaction đó.
Nếu transaction trước đã kết thúc phiên, Stop chỉ trả trạng thái cuối.

#### Process liveness, dispatch và terminal

Mỗi process Worker Search tạo `process_incarnation` mới và ghi vào `search_worker_processes` lúc boot [[15]](#ref-15).
Process gia hạn `heartbeat_at` mỗi 5 giây. Process khác chỉ coi incarnation đó là chết khi `heartbeat_at` cũ hơn 30 giây tính bằng giờ PostgreSQL.
Nếu process không gia hạn thành công trong 15 giây theo đồng hồ monotonic của chính nó, process tự fence: dừng Search thread pool, chờ tối đa 10 giây rồi gọi `process.exit(1)` nếu chưa dừng. Process đã fence không gia hạn incarnation cũ lần nữa.
Backtest thread độc lập không bị dừng trong bước fence đầu tiên.

Dispatcher claim `search_dispatch` theo lô 50 với nhịp 250 mili giây [[16]](#ref-16).
Dispatcher sắp xếp dòng `evaluate` theo `sequence` tăng dần (`coordinate` và `notify` đi trước) để coordinator áp dụng prefix liên tục.
Dispatcher giữ lại dòng `evaluate` của tài khoản đang chạm giới hạn permit (`held` và `quarantined`) để tránh vòng lặp hoãn 1 giây vô ích. Quyền cấp permit cuối cùng vẫn nằm ở scheduler trong transaction.
Một dòng `coordinate` hoặc `evaluate` được gửi vào `SearchJobQueue`; dòng `notify` được phát qua `SearchEventBus`.
Bootstrap Worker gọi `boss.work` trực tiếp cho hai queue `search.coordinate` và `search.evaluate`, với local concurrency lần lượt 1 và `SEARCH_WORKER_CONCURRENCY`.
Evaluate handler riêng nhận job, xin permit, kiểm fence, nạp artifact và snapshot, chạy thread, ghi completion rồi trả permit.
Queue ack chỉ sau khi handler hoàn tất; retry state nằm trong DB, không dựa vào retry của queue.

Terminal transition dùng hàm `search_finish_session` trong transaction đang giữ khóa phiên [[17]](#ref-17).
Hàm cập nhật trạng thái, chốt active time, đặt `expires_at`, tăng command/event revision và epoch, hủy phần ledger chưa áp dụng, hủy dispatch, rồi tạo notification và notify intent duy nhất.
Stop muộn trên phiên terminal trả NULL và không tăng revision.

##### Stop proof, permit và quarantine

Mỗi lần đánh giá giữ một permit từ lúc thread bắt đầu đến khi có proof dừng.
Hai proof hợp lệ là `thread_idle` sau message kết quả và `thread_terminated` sau khi `worker.terminate()` hoàn tất [[18]](#ref-18).
Permit chỉ được trả khi handler ghi một trong hai proof đó. Hết lease không trả permit.
Khi cleanup hoặc xóa account gặp permit `held`, permit chuyển `quarantined`, mất liên kết account/session/candidate và vẫn giữ capacity.
Process được xác định chết theo heartbeat 30 giây giải phóng permit với proof `process_dead`.
Permit chưa có proof dừng không được cấp lại cho thread thay thế [[19]](#ref-19).

#### Admission, vòng logic và chấp nhận kết quả

Coordinator dựng lại generator đúng seed, cấu hình và phiên bản.
Coordinator bỏ prefix đã phát bền trước khi lấy candidate tiếp.
Không dùng Evaluated làm con trỏ generator.
Mỗi admission ghi candidate, sequence, identity và dispatch intent trong cùng transaction.
Nếu transaction rollback, candidate chưa thuộc prefix. Coordinator phải dựng lại từ prefix bền trước lần admission tiếp theo.
Candidate bị replay phải khớp identity và definition đã lưu.
Sai khác phiên bản hoặc identity làm phiên Failed, không chuyển ngầm sang generator mới.

Vòng logic xác định từ sequence và kích thước vòng được duyệt (DI-70) [[13]](#ref-13).
Coordinator chỉ nhận candidate của vòng hiện tại.
Một vòng đầy chờ toàn bộ thành viên kết thúc trước khi mở vòng sau.
Hết miền hoặc hết chỗ budget có thể tạo vòng cuối ngắn.
Pause không chốt vòng ngắn: phần đã nhận hoàn tất, phần chưa nhận tiếp tục khi Resume.
Vòng chỉ tăng counter khi mọi thành viên của vòng đã được áp dụng.
Stop và deadline có thể kết thúc giữa vòng. Vòng dở không tăng completed rounds.

Hai loại chỗ giữ độc lập:

- Chỗ budget giữ từ admission đến acceptance hoặc hủy. Chỗ này gồm kết quả xong nhưng đang chờ sequence trước.
- Permit vật lý giữ từ lúc bắt đầu thread đến khi thread dừng chắc chắn. Kết quả đã ghi chưa tự giải phóng permit.

Admission chỉ thành công khi tổng thành công đã nhận và chỗ budget chưa giải quyết còn dưới giới hạn Candidates đang bật.
Tổng thành công, lỗi cuối cùng và chỗ budget chưa giải quyết cũng phải còn dưới trần an toàn.
Khi lỗi cuối cùng được áp dụng, chỗ budget được trả. Lỗi không tiêu giới hạn thành công nhưng tiêu trần an toàn.
Do đó, completion lệch thứ tự không thể làm vượt budget.
Các giới hạn và cách đếm nằm trong quy tắc thực thi (DI-63, DI-71, DI-77) [[13]](#ref-13).

Thread ghi completion thành công hoặc lỗi vào sổ bền sau khi kiểm fence.
Completion chưa phải acceptance.
Coordinator chỉ áp dụng prefix liên tục kế tiếp theo sequence.
Mỗi lần áp dụng khóa phiên, kiểm deadline và mọi điều kiện dừng, rồi cập nhật candidate và counters cùng transaction.
Một completion trùng không có hiệu lực lần hai.
Thành công không có trade vẫn tăng Evaluated, không tham gia Best hoặc Top-K.
Kết quả thiếu chỉ số bắt buộc hoặc không hữu hạn trở thành lỗi cuối cùng (DI-95, DI-109, DI-129) [[13]](#ref-13).

Sau mỗi acceptance, coordinator kiểm lại giới hạn trước trạng thái lỗi. Khi đồng thời đạt điều kiện dừng và chuỗi lỗi, phiên Completed và giữ lỗi candidate trong audit. Agent chốt thứ tự này theo ủy quyền của product owner để ưu tiên điểm dừng bắt buộc (DI-03).
Failure streak dùng thứ tự sinh, không dùng thứ tự thread xong (DI-112).
Thành công đặt lại streak.
Khi đóng vòng, chỉ Score đủ điều kiện cao hơn Best mới tính cải thiện (DI-73, DI-74).
Hòa Score hoặc chỉ thay tie-break không đặt lại stagnant rounds.
Hết miền chỉ thành điều kiện kết thúc khi không còn candidate của miền đang chờ acceptance.
Dừng cuối cùng không chờ hết vòng.
Transaction kết thúc hủy phần prefix chưa áp dụng và ghi trạng thái audit `discarded`.
Completion đến sau điểm dừng chỉ phục vụ dọn tài nguyên, không sửa kết quả hoặc counters (DI-77).

#### Đồng hồ, retry và phân phối tài nguyên

Active time bằng thời gian đã chốt cộng thời gian từ lần vào Running gần nhất tới thời điểm DB hiện tại.
Pausing, chờ tài nguyên, tải input và recovery nằm trong đoạn đó.
Chuyển Paused hoặc trạng thái cuối chốt đoạn active time. Resume mở đoạn mới.
Không dùng thời gian trình duyệt hoặc monotonic clock của process đã chết làm đồng hồ phiên.
Stop từ Paused giữ nguyên active time.
Đến hạn thời gian, hệ thống từ chối acceptance ngay cả khi sweeper chưa cập nhật trạng thái cuối.

Search coordinator có vòng kiểm deadline độc lập với completion và lượng subscriber.
Agent chốt theo ủy quyền của product owner: kiểm deadline và công việc cần phục hồi mỗi giây.
Nhịp này giữ activity trong ngân sách độ cũ của quan sát loop (QA-08) [[2]](#ref-2).
Kiểm deadline tại admission và acceptance vẫn là hàng rào chính.
Nhịp quét không cho phép nhận kết quả quá hạn.

Retry candidate chỉ dùng lịch và số lần của lỗi tạm thời (DI-89).
Candidate giữ sequence, identity và budget reservation qua các lần thử.
Retry không sinh candidate mới.
Lỗi tất định, lỗi quyền và timeout không retry.
Mốc timeout candidate bắt đầu khi thread chạy, không tính chờ capacity (DI-113).
Hạ tầng dùng bộ đếm và lịch phục hồi riêng của phiên (DI-111).
Các bộ đếm retry tồn tại bền. Restart không đặt chúng về không.
Một completion chấp nhận thành công đặt lại chuỗi phục hồi hạ tầng liên tiếp.
Nếu tới điểm retry mà điều kiện dừng đã đạt, phiên Completed trước khi thử lại.
Nếu hết retry trước, phiên Failed.
Không đánh dấu mọi candidate đang chờ là lỗi chỉ vì một outage chung.

Scheduler giữ permit toàn hệ thống và theo tài khoản bằng transaction, không đếm riêng trong từng process.
Giới hạn xử lý candidate giữ nguyên quy tắc capacity (DI-83) [[13]](#ref-13).
Scheduler chọn tài khoản đủ điều kiện có lượt cấp gần nhất cũ nhất.
Mỗi lượt cấp một permit rồi xét lại hàng đợi tài khoản.
Tài khoản có việc sẵn sàng không bị tài khoản mới lặp lại chiếm mọi lượt (DI-84).
Hàng đợi manual Backtest giữ đường thực thi riêng. Không tính Search candidate như manual run.
Thiết kế capacity này giới hạn Search candidate. Ngân sách CPU chung với manual Backtest cần kiểm bằng tải ở Phase 5 và benchmark.

Agent chốt lease điều phối dài 30 giây, gia hạn mỗi 5 giây theo ủy quyền của product owner.
Khoảng lease cho phép nhiều lần heartbeat trước khi fencing và ngắn hơn deadline candidate.
Đây là tham số vận hành đề xuất, không đổi số lần retry hoặc time budget của UC.
Lúc lease hết, coordinator cũ mất quyền ghi.
Coordinator mới tăng epoch trước khi nhận quyền.
Mọi completion mang epoch của candidate attempt.
Coordinator mới có thể chấp nhận completion bền đã ghi trước fencing nếu attempt đó còn hợp lệ.
Không chạy lại candidate đã có completion hợp lệ hoặc kết quả đã chấp nhận.

Permit của thread không tự hết theo lease coordinator.
Chỉ giải phóng permit sau acknowledgement thread dừng hoặc bằng chứng supervisor rằng process sở hữu đã chết.
Nếu Worker mất liên lạc mà chưa chứng minh thread dừng, permit chuyển cách ly.
Fencing chặn ghi dữ liệu, không chứng minh CPU ngừng chạy.
Không cấp lại permit cách ly cho thread thay thế.
Trong lúc đó phiên vẫn tính thời gian và hiển thị recovery hoặc chờ capacity.
Sau lịch phục hồi hạ tầng có giới hạn, phiên Failed nếu chưa thể khôi phục quyền thực thi an toàn (DI-110, DI-111).
Permit vẫn cách ly đến khi supervisor xác nhận process chết.
Thiết kế chọn không vượt capacity trước khả năng luôn tiếp tục khi host không thể kiểm tra.

#### Ngân sách phục hồi và lệnh đồng thời

Recovery dùng target đầu-cuối trong kịch bản phục hồi (QA-24) [[2]](#ref-2).
Agent chốt theo ủy quyền: kiểm gate lease, retry deadline và proof song song sau khi hạ tầng sẵn sàng.
Retry deadline đã lưu không được đặt lại từ lúc lease hết. Deadline quá khứ được xét ngay.
Probe kiểm gate chưa phải lần retry thực thi, không tiêu hoặc đặt lại bộ đếm retry.
Takeover vẫn phải có fencing hợp lệ. Admission vẫn phải có proof thread/process cũ dừng.
Không cộng thời gian lease còn lại rồi mới bắt đầu toàn bộ lịch retry từ đầu.

Với lease và lịch retry hiện có, lease còn lại và lần retry kế tiếp đều chờ tối đa 30 giây.
Khi proof đã sẵn sàng, gate đủ điều kiện sau tối đa 31 giây, gồm một nhịp quét.
Agent phân bổ 29 giây còn lại cho takeover, DB, dispatch và admission theo ủy quyền.
Đây là phân bổ thiết kế dựa trên target QA, chưa phải số đo hoặc bằng chứng đạt target.
Nếu proof đến muộn hoặc dispatch không đạt ngân sách QA, ghi nhận target phục hồi chưa đạt.
Không trả permit cách ly để tạo số đo phục hồi tốt hơn.
Nếu retry thực thi vẫn lỗi, giữ nguyên lịch, bộ đếm và điều kiện kết thúc đã duyệt.

Khóa phiên chọn một thứ tự commit cho lệnh và acceptance cạnh tranh.
Terminal transition fence mọi acceptance muộn, không chờ tab khác hội tụ.
Harness hội tụ Phase 5 đạt `passed: true` với hội tụ lệnh nhiều tab `p95 1.048,95 ms` và 0 thay đổi ledger sau terminal (QA-25) trên một host Windows với candle stub cục bộ [[2]](#ref-2) [[14]](#ref-14).
Phase 6 đo tải đồng thời và bậc song song theo workload QA (QA-21, QA-22) [[2]](#ref-2).
Không áp ngưỡng engine ba block cho candidate bốn block.
Recovery test phải ghi lúc hạ tầng sẵn sàng, proof hợp lệ, takeover và admission đầu tiên.
Điểm bắt đầu phép đo không phải lúc process mới nhận job.
Report hội tụ Phase 5 đạt `passed: true` với thời gian phục hồi `24.511 ms` (dưới ngưỡng 60 giây của QA-24) trên process incarnation mới và cùng snapshot [[14]](#ref-14).

#### Các điểm crash và trạng thái cuối

| Điểm gián đoạn                                   | Phục hồi từ dữ liệu bền                                                                               |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Trước commit tạo phiên                           | Không có phiên hoặc dispatch mới. Cùng operation key có thể thử lại                                   |
| Sau commit nhưng trước enqueue                   | Dispatcher đọc intent còn chờ và gửi lại. Queue trùng vẫn chỉ có một quyền xử lý                      |
| Trong thread, chưa có completion                 | Fence attempt cũ. Sau khi thu hồi permit an toàn, thử tiếp phần chưa có kết quả trong budget phục hồi |
| Completion đã ghi, chưa acceptance               | Đọc completion và áp dụng đúng sequence. Không backtest lại                                           |
| Acceptance đã commit, chưa queue acknowledgement | Giao lại job chỉ đọc kết quả đã nhận. Không tăng counter hoặc Top-K                                   |
| Sau terminal commit, trước WS                    | Dữ liệu cuối và thông báo đã bền. Dispatcher thử phát lại, Web đọc REST để đồng bộ                    |
| API hoặc browser ngừng hoạt động                 | Worker tiếp tục. Sign out chỉ thu hồi quyền điều khiển của client (DI-86)                             |

Terminal transaction đồng thời chốt state, thời gian, lý do, revision và ý định thông báo duy nhất theo phiên.
Cũng trong transaction đó, tăng fence để chặn admission và acceptance còn lại.
Worker nhận tín hiệu hủy hợp tác rồi ép dừng thread nếu cần.
Permit vật lý chỉ trả khi có bằng chứng dừng.
Thông báo bền không đồng nghĩa toast hoặc frame WS chỉ giao một lần.
Consumer khử trùng bằng ID thông báo.
Không phát hoặc tái tạo thông báo nếu tài khoản đã bị xóa.
Retention và xóa vật lý thuộc Database [[4]](#ref-4). Contract và quyền truy cập thuộc Security [[7]](#ref-7).

#### Cleanup và retention

Worker chạy Search cleanup mỗi giờ và một lần lúc khởi động [[20]](#ref-20).
Hàm `search_cleanup_expired` chốt phiên Paused quá hạn thành Failed, rồi xóa phiên terminal đã hết hạn theo lô.
Cleanup xóa snapshot chỉ khi không còn phiên nào tham chiếu, và xóa artifact ngoài digest đang được bảo vệ khi không còn snapshot dùng digest đó.
Cleanup không xóa bản sao Library (DI-103).
Đường đọc đã từ chối dữ liệu hết hạn trước khi cleanup chạy; cleanup chỉ giải phóng dung lượng.
Permit chưa có proof dừng chuyển `quarantined` và giữ capacity thay vì bị xóa cùng phiên.

### Đồng bộ trạng thái tại Web

Web không giữ một bản sao bền của trạng thái session. Middleware đọc API khi điều hướng; khi tab hiện lại, `visibilitychange` gọi revalidation. Kết quả `null` mở màn chặn; request lỗi mở lỗi tải có nút thử lại. Cơ chế hiển thị cụ thể thuộc ADR về màn chặn workspace [[6, ADR-001]](#ref-6).

Web chỉ xóa QueryClient cache và điều hướng sau khi request Sign out thành công. Khi request lỗi, Web không chạy nhánh xóa cache. Đây là chuyển trạng thái phía client sau response, không phải transaction chung với việc xóa session ở DB. Cơ chế và rủi ro thu hồi session nằm trong Security [[7]](#ref-7).

## Quyết định

| Hạng mục                        | Quyết định                                                                                                                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trạng thái process và domain    | Process phục vụ HTTP/WS hoặc queue có vòng đời riêng, không dùng thay trạng thái session hoặc job                                                                                                        |
| Trạng thái logic và persistence | Hiệu lực session tính từ dữ liệu và thời gian; trạng thái kết nối WebSocket chỉ giữ trong bộ nhớ runtime                                                                                                 |
| Phân tầng trạng thái Realtime   | Tách trạng thái kết nối cấp tab với trạng thái đồng bộ cấp từng chart để xử lý độc lập lỗi khởi tạo (MK-131) và lỗi đồng bộ từng phần (MK-127)                                                           |
| Trạng thái chưa triển khai      | BacktestRun, Worker threads và Strategy Library đã có migration và handler trong source (ADR-016 đến ADR-018). Vòng đời Discovery Search cũng đã có schema, migration, coordinator và evaluate handler từ Phase 5 (ADR-024, ADR-029); report hội tụ Phase 5 Run 4 đạt `passed: true` (`16/16` kiểm tra: độ tươi chấp nhận kết quả p95 `1.661,43 ms` (QA-23), hội tụ lệnh nhiều tab p95 `1.048,95 ms` (QA-25), phục hồi sau khi worker dừng đột ngột `24.511 ms` (QA-24)) trên một host Windows với candle stub cục bộ [[14]](#ref-14) |

## Rủi ro

- Với màn hình workspace chưa mở WebSocket, phiên kết thúc ở tab hoặc thiết bị khác chỉ hiện sau lần kiểm phiên tiếp theo. Realtime và Backtest đã có gateway WebSocket cùng hook thu hồi tại API [[3]](#ref-3). Kết nối đang mở nhận mã đóng `4401` khi phiên hết hạn hoặc bị thu hồi. Cơ chế và giới hạn thu hồi nằm trong Security (ADR-010, ADR-019) [[7]](#ref-7).
- Trong trường hợp `LISTEN/NOTIFY` của PostgreSQL mất kết nối tạm thời giữa Worker và API, sự kiện tiến độ có thể bị rớt; thiết kế bù đắp bằng việc ghi `progress_percent` xuống bảng `backtest_runs` mỗi giây và để API tự động đăng ký lại `LISTEN` kèm fallback đọc `GET /api/backtests/active` phía Web (BT-88, BT-89).
- Report hội tụ Phase 5 Run 4 đã đạt độ tươi chấp nhận kết quả (QA-23), phục hồi khi worker dừng đột ngột (QA-24) và hội tụ lệnh nhiều tab (QA-25) trên một host Windows với candle stub cục bộ [[14]](#ref-14), và đường đọc API đã được kiểm tự động cho 5 chỉ số quan sát loop (QA-08) trong điều kiện một phiên. Tuy nhiên, benchmark thông lượng và mở rộng đa tài khoản Phase 6 cho hệ số mở rộng (QA-03), thông lượng thuần engine (QA-18), cô lập API đa tài khoản (QA-21), tải đồng thời không trùng/lẫn (QA-22) và độ tươi quan sát loop dưới tải 4 tài khoản (QA-08) chưa chạy [[2]](#ref-2).
- Registry quota Search hiện là bộ đếm trong bộ nhớ của một process API. Deploy nhiều instance API có thể vượt quota kết nối và download của một account; chưa có adapter dùng chung. Cơ chế này chưa hỗ trợ multi-instance [[21]](#ref-21).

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

12. <a id="ref-12"></a>[Search types](../../packages/engine/src/search/types.ts)
13. <a id="ref-13"></a>[Discovery](../UCs/discovery.md)
14. <a id="ref-14"></a>[Phase 5 convergence summary](../testing/evidence/discovery/phase-5-convergence/summary.json)
15. <a id="ref-15"></a>[Search process liveness](../../apps/worker/src/search/process-liveness.ts)
16. <a id="ref-16"></a>[Search dispatcher](../../apps/worker/src/search/search-dispatcher.ts)
17. <a id="ref-17"></a>[Terminal Search function](../../apps/api/drizzle/0007_search_finish_session.sql)
18. <a id="ref-18"></a>[Search thread pool](../../apps/worker/src/search/search-thread-pool.ts)
19. <a id="ref-19"></a>[Worker Search permit repository](../../apps/worker/src/repositories/worker-search-permit.repository.ts)
20. <a id="ref-20"></a>[Search cleanup function](../../apps/api/drizzle/0008_search_cleanup_and_account_fence.sql) và [cleanup runner](../../apps/worker/src/search/search-cleanup.ts)
21. <a id="ref-21"></a>[Search connection registry](../../apps/api/src/services/search-connection-registry.ts)
