# Data Model & Persistence

Đọc file này để biết hệ thống lưu những dữ liệu nào, quan hệ giữa các entity, quyền sở hữu dữ liệu và cách bảo đảm tính toàn vẹn qua persistence và migration.

## Drivers

| Driver                                                                                                                                                                                                                                                                                                   | Cơ chế đáp ứng                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Danh tính và dữ liệu phiên của tài khoản                                                                                                                                                                                                                                                                 | `user` sở hữu quan hệ với `account`, `session` qua foreign key [[1]](#ref-1)                                                                                                                                                    |
| Link reset chỉ dùng một lần (RP-04), thu hồi phiên khi đổi password (RP-06)                                                                                                                                                                                                                              | Dữ liệu tạm `verification` và bản ghi `session`; logic tiêu thụ/thu hồi thuộc Auth                                                                                                                                              |
| Bộ đếm giới hạn không mất khi khởi động lại (SEC-04)                                                                                                                                                                                                                                                     | Rate limiter lưu bảng `rate_limit`                                                                                                                                                                                              |
| Bù nến đóng bị thiếu sau gián đoạn kết nối và dừng kênh trực tiếp khi phiên hết hạn hoặc bị thu hồi (MK-105, MK-121, QA-16)                                                                                                                                                                              | Không thêm bảng lưu nến trong PostgreSQL (backfill đọc qua Binance REST và cache ngắn hạn, ADR-008, ADR-009); truy vấn đọc theo lô lên bảng `session` qua `SessionRepository` (ADR-010) [[8]](#ref-8) [[9]](#ref-9)             |
| Lưu strategy và composite có version bất biến, tên không trùng theo tài khoản, giới hạn số item, đổi tên không tăng version, khóa lạc quan khi sửa song song, xóa có Undo ngắn hạn và 1 signal source (SE-08, SE-09, SE-19, SE-47, SE-49, SE-50, SE-69, SE-70, SE-89, SL-06, SL-10, SL-19, SL-25, SL-26) | Thiết kế Phase 4 tách bảng `strategies` và `strategy_versions`, partial unique index trên tên và signal source, cột `revision` khóa lạc quan và cột `deleted_at` cho cửa sổ Undo (ADR-016) [[8]](#ref-8) [[11]](#ref-11)        |
| Bản sao bất biến của run kèm phiên bản engine và khoảng nến, khóa 1 run thủ công đang chạy mỗi tài khoản, không xóa từng run, lưu số tiền chính xác bằng `NUMERIC` và phân trang bảng Trades (BT-11, BT-18, BT-25, BT-28, BT-30, BT-31, BT-87, BT-91, BT-109, BT-112, SL-23)                             | Thiết kế Phase 4 gồm `backtest_runs`, `backtest_trades` và `backtest_run_series`, partial unique index cho run `running`, `ON DELETE SET NULL` trên `strategy_id` và kiểu cột `NUMERIC` (ADR-017) [[8]](#ref-8) [[12]](#ref-12) |
| Thời hạn giữ kết quả phiên, bản sao Library độc lập và ngừng truy cập sau hạn (DI-99, DI-103, DI-115) [[13]](#ref-13)                                                                                                                                                                                    | Tách hạn truy cập khỏi dọn dữ liệu vật lý theo chính sách Discovery bên dưới. Đây là quyết định đích, chưa phải cơ chế đã triển khai                                                                                            |
| Latency Leaderboard dưới tải và kết quả riêng tài khoản (QA-21, QA-22) [[21]](#ref-21)                                                                                                                                                                                                                   | Index Top-K, query owner, numeric sort và transaction ngắn. Phase 5/6 đo workload QA với PostgreSQL thật                                                                                                                        |
| Cùng revision, giữ kết quả qua crash và không ghi sau terminal (QA-23–QA-25) [[21]](#ref-21)                                                                                                                                                                                                             | REPEATABLE READ bundle, completion bền, khóa session và fencing. Kiểm bằng concurrency và crash tests ở Phase 5                                                                                                                 |
| Thu thập tin đa nguồn chống trùng, truy vấn theo nhiều coin, tách lưu trữ khỏi phân tích sentiment có cache theo model/prompt và giữ cấu hình crawl theo tài khoản (NW-01, NW-02, NW-10 đến NW-13, NW-22, NW-23, NW-58) [[26]](#ref-26)                                                                  | Bốn bảng `news_sources`, `news_articles` (kèm mảng `related_coins` có GIN index và `analysis_enqueued_at`), `news_sentiments` (`UNIQUE (news_id, model, prompt_version)`) và `news_crawl_settings` (ADR-032, ADR-033) [[8]](#ref-8) [[27]](#ref-27) |

## Phạm vi dữ liệu và quyền sở hữu

| Nhóm dữ liệu                                                    | Nơi lưu và bên quản lý                                                                                                                                                                                                              | Hiện trạng                                                            |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Tài khoản, danh tính đăng nhập, phiên và dữ liệu xác thực tạm   | PostgreSQL; schema/migration do API sở hữu, Better Auth thao tác qua Drizzle adapter; `SessionRepository` chỉ đọc bảng `session` theo lô cho WebSocket                                                                              | Có trong migration ứng dụng                                           |
| Bộ đếm giới hạn request                                         | PostgreSQL; rate limiter của Better Auth (thiết kế Phase 4 tái sử dụng cùng bảng `rate_limit` với tiền tố khóa riêng `api:preview:<userId>` và `api:backtest:<userId>` cho Strategy/Backtest để tách biệt hoàn toàn khỏi khóa Auth) | Có bảng `rate_limit`, tồn tại qua lần khởi động process               |
| Hạ tầng queue                                                   | PostgreSQL; pg-boss quản lý schema nội bộ, Worker khởi động queue                                                                                                                                                                   | Không thuộc ERD bảng ứng dụng                                         |
| Market Data (nến, summary và trạng thái subscription WebSocket) | Không lưu bền trong PostgreSQL; cache REST ngắn hạn và sổ đăng ký subscription nằm trong bộ nhớ process API [[8, ADR-008]](#ref-8) [[8, ADR-009]](#ref-8)                                                                           | Không có bảng và không có migration ở cả vòng REST lẫn vòng WebSocket |
| Strategy Library và lịch sử version (thiết kế Phase 4)          | PostgreSQL (`strategies`, `strategy_versions`); API sở hữu schema và migration; Worker không ghi các bảng này                                                                                                                       | Đã có schema và migration ứng dụng [[20]](#ref-20)                    |
| Backtest runs, trades và chuỗi equity (thiết kế Phase 4)        | PostgreSQL (`backtest_runs`, `backtest_trades`, `backtest_run_series`); API tạo/đọc/đánh dấu hủy; Worker cập nhật tiến độ và ghi kết quả cuối                                                                                       | Đã có schema và migration ứng dụng [[20]](#ref-20)                    |
| Ledger và điều phối Search | PostgreSQL; API sở hữu schema và migration | Sáu bảng ledger và bảy bảng điều phối đã có schema Drizzle và migration `0003`–`0008` [[22]](#ref-22) [[23]](#ref-23) [[24]](#ref-24). Transaction repository đã triển khai trong `apps/api` và `apps/worker` |
| Tin tức, sentiment và cấu hình crawl | PostgreSQL (`news_sources`, `news_articles`, `news_sentiments`, `news_crawl_settings`); API sở hữu schema và migration, đọc feed/tổng hợp và ghi cấu hình; Worker ghi bài viết, trạng thái nguồn và kết quả sentiment | Đã có schema Drizzle và migration `0009`–`0011` [[27]](#ref-27) |
| Dữ liệu trình duyệt                                             | Router context, TanStack Query cache, nháp Strategy/Composite gắn tài khoản (SE-54) trong `localStorage` và bộ đệm tạm thời lúc đồng bộ WebSocket                                                                                   | Không phải bản lưu bền của dữ liệu server                             |

ERD Auth dưới đây lấy từ `0000_auth.sql`. Migration ứng dụng còn có các bảng Strategy Library và Backtest [[20]](#ref-20). Realtime phục hồi nến qua Binance REST `klines` và cache single-flight, không cần bảng nến mới [[8, ADR-009]](#ref-8). Cửa sổ hiển thị và bù nến đóng giữ yêu cầu tương ứng (MK-33, MK-105). Các bảng Strategy Library và Backtest đã có migration. Chi tiết quan hệ nằm trong [schema Strategy Library và Backtest](#thiết-kế-schema-strategy-library-và-backtest-phase-4). Worker Backtest đã tải nến theo lô qua candle source và cache trong bộ nhớ [[7]](#ref-7). Search đã có sáu bảng ledger, bảy bảng điều phối, schema Drizzle và migration `0003`–`0008` [[22]](#ref-22) [[23]](#ref-23) [[24]](#ref-24). News và Sentiment đã có bốn bảng cùng schema Drizzle và migration `0009`–`0011` [[27]](#ref-27); chi tiết nằm ở [Schema News và Sentiment](#schema-news-và-sentiment).

`createDatabase` tạo `pg.Pool` và Drizzle client; Better Auth truy cập các bảng qua Drizzle adapter. Tên property TypeScript dùng camelCase, tên cột PostgreSQL dùng snake_case ở cả runtime và drizzle-kit [[2]](#ref-2).

### ERD

ERD dùng tên bảng và cột vật lý từ schema và migration `0000_auth.sql` [[3]](#ref-3). `timestamptz` biểu diễn `timestamp with time zone`; các cột không có PK/FK/UK vẫn có thể là NOT NULL, chi tiết ở bảng ràng buộc bên dưới.

```mermaid
erDiagram
    user ||--o{ session : "có phiên"
    user ||--o{ account : "có danh tính đăng nhập"
    user {
        text id PK
        text name
        text email UK
        boolean email_verified
        text image
        timestamptz created_at
        timestamptz updated_at
    }
    session {
        text id PK
        text token UK
        text user_id FK
        timestamptz expires_at
        text ip_address
        text user_agent
        timestamptz created_at
        timestamptz updated_at
    }
    account {
        text id PK
        text account_id
        text provider_id
        text user_id FK
        text password
        text access_token
        text refresh_token
        text id_token
        timestamptz access_token_expires_at
        timestamptz refresh_token_expires_at
        text scope
        timestamptz created_at
        timestamptz updated_at
    }
    verification {
        text id PK
        text identifier
        text value
        timestamptz expires_at
        timestamptz created_at
        timestamptz updated_at
    }
    rate_limit {
        text id PK
        text key UK
        integer count
        bigint last_request
    }
```

`verification` và `rate_limit` không có foreign key tới `user`. Với bản ghi reset password, `verification.value` là user ID và `identifier` chứa loại token; đây là liên kết logic do ứng dụng quản lý, không được DB bảo vệ bằng FK [[4]](#ref-4).

### Ràng buộc và index

| Bảng           | Ràng buộc và ý nghĩa                                                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`         | Mọi cột bắt buộc trừ `image`; `email` UNIQUE; `email_verified` mặc định false                                                                                                                                                |
| `session`      | Mọi cột bắt buộc trừ `ip_address`, `user_agent`; `token` UNIQUE; khóa chính `id` phục vụ truy vấn theo lô `WHERE id IN (...)` của WebSocket (ADR-010) mà không cần thêm index mới; index `user_id`; FK `user_id` xóa cascade |
| `account`      | Bắt buộc `id`, `account_id`, `provider_id`, `user_id`, timestamps; password, token, hạn token và scope nullable; index `user_id`; FK `user_id` xóa cascade                                                                   |
| `verification` | Mọi cột bắt buộc; index `identifier`, không có UNIQUE cho `identifier`                                                                                                                                                       |
| `rate_limit`   | Mọi cột bắt buộc; `key` UNIQUE; `last_request` là bigint ánh xạ thành number trong Drizzle                                                                                                                                   |

Các bảng có `created_at`, `updated_at` dùng mặc định DB `now()`; cập nhật `updated_at` dùng `$onUpdate` của Drizzle, không có SQL trigger trong migration. ID do Better Auth sinh. Schema không khai báo composite UNIQUE cho `account(provider_id, account_id)` [[3]](#ref-3).

## Thiết kế schema Strategy Library và Backtest (Phase 4)

Các bảng dưới đây có nguồn thiết kế trong ADR-016 và ADR-017 [[8]](#ref-8). Migration Strategy/Backtest đã tồn tại trong source [[20]](#ref-20). Kiểu `uuid` dùng UUIDv7 hoặc `gen_random_uuid()`. Tiền tệ, giá, phí, slippage và chỉ số đánh giá dùng `numeric`. Engine tính float64 và chỉ làm tròn khi hiển thị.

### ERD mục tiêu (Strategy Library và Backtest)

```mermaid
erDiagram
    user ||--o{ strategies : "sở hữu"
    strategies ||--|{ strategy_versions : "có lịch sử version"
    user ||--o{ backtest_runs : "chạy"
    strategies |o--o{ backtest_runs : "nguồn tham chiếu tùy chọn"
    backtest_runs ||--o{ backtest_trades : "chứa lệnh"
    backtest_runs ||--o| backtest_run_series : "chứa chuỗi chart"

    strategies {
        uuid id PK
        text user_id FK
        text kind
        text name
        text source
        jsonb tags
        text current_version
        integer revision
        boolean is_signal_source
        timestamptz deleted_at
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_versions {
        uuid id PK
        uuid strategy_id FK
        text version
        text input_mode
        text prompt
        text url
        jsonb rules_json
        jsonb executable_definition_json
        jsonb blocks_json
        text vote_method
        jsonb weights_json
        timestamptz created_at
    }
    backtest_runs {
        uuid id PK
        text user_id FK
        integer run_number
        text origin
        text status
        integer progress_percent
        uuid strategy_id FK
        text strategy_origin
        text strategy_name_snapshot
        text strategy_version_snapshot
        text strategy_kind_snapshot
        jsonb rules_snapshot
        jsonb executable_definition_snapshot
        text engine_version
        text pair
        text timeframe
        date from_date
        date to_date
        numeric capital_usd
        numeric fee_percent
        integer slippage_bps
        bigint candle_first_time
        bigint candle_last_time
        integer candle_count
        integer missing_candle_count
        numeric net_return_usd
        numeric net_return_percent
        numeric max_drawdown_usd
        numeric max_drawdown_percent
        numeric win_rate_percent
        integer winning_trades
        integer total_trades
        numeric score
        numeric profit_factor
        numeric sharpe_ratio
        numeric gross_pnl_usd
        numeric total_fee_usd
        numeric total_slippage_usd
        numeric net_pnl_usd
        numeric buy_and_hold_percent
        text failure_code
        text failure_reason
        timestamptz cancel_requested_at
        timestamptz last_heartbeat_at
        timestamptz started_at
        timestamptz ended_at
    }
    backtest_trades {
        uuid id PK
        uuid run_id FK
        integer trade_index
        text side
        bigint opened_time_sec
        bigint closed_time_sec
        numeric entry_price
        numeric exit_price
        numeric stop_loss
        numeric take_profit
        numeric quantity
        numeric gross_pnl_usd
        numeric fee_usd
        numeric slippage_usd
        numeric net_pnl_usd
        numeric pnl_percent
        text close_reason
    }
    backtest_run_series {
        uuid run_id PK
        jsonb equity_curve_json
        jsonb assumptions_json
        numeric support_level
        numeric resistance_level
        timestamptz created_at
    }
```

### Ràng buộc, index và bất biến (thiết kế Phase 4)

| Bảng                  | Ràng buộc, index và mục đích bảo vệ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strategies`          | `FK (user_id) REFERENCES user(id) ON DELETE CASCADE`. `CHECK (kind IN ('strategy', 'composite'))`. Partial unique index `uq_strategies_user_name_active` trên `(user_id, lower(name)) WHERE deleted_at IS NULL` bảo đảm tên không trùng không phân biệt hoa thường (SE-08, SE-69) nhưng giải phóng tên ngay khi xóa. Partial unique index `uq_strategies_user_signal_source` trên `(user_id) WHERE is_signal_source = true AND deleted_at IS NULL` bảo đảm mỗi tài khoản có tối đa một signal source (SL-10, SL-22). Index `(user_id, updated_at DESC) WHERE deleted_at IS NULL` phục vụ sắp xếp item mới lưu lên đầu (SL-04). Cột `revision` tăng đơn điệu ở mỗi lần sửa hoặc đổi tên để khóa lạc quan (SE-49)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `strategy_versions`   | `FK (strategy_id) REFERENCES strategies(id) ON DELETE CASCADE`. `UNIQUE (strategy_id, version)` khóa tính duy nhất của mỗi patch version (SE-09, SE-19, SE-47, SE-70, SE-89). Bảng chỉ chèn mới (append-only), không cập nhật tại chỗ; đổi tên item trên `strategies` không tạo dòng mới (SL-06). `executable_definition_json` lưu đối tượng khớp `ExecutableStrategyDefinition` trong `packages/shared` (ADR-012)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `backtest_runs`       | `FK (user_id) REFERENCES user(id) ON DELETE CASCADE`. `FK (strategy_id) REFERENCES strategies(id) ON DELETE SET NULL` để xóa item khỏi Library không làm mất hay sửa bản ghi run (BT-11, SL-23). `CHECK (strategy_origin IN ('builtin', 'library', 'unsaved'))` phân biệt rõ run từ Library bị xóa với run dùng cấu hình chưa lưu (BT-14, BT-28, BT-102). `UNIQUE (user_id, run_number)` cho mã run tăng dần theo tài khoản. Partial unique index `uq_backtest_runs_active_manual` trên `(user_id) WHERE status = 'running' AND origin = 'manual'` khóa tuyệt đối một backtest thủ công đang chạy mỗi tài khoản (BT-18, BT-47). `CHECK (status IN ('running', 'completed', 'failed', 'cancelled'))` và `CHECK (progress_percent BETWEEN 0 AND 100)`. Cột `last_heartbeat_at` phục vụ bộ đối soát run mồ côi khi Worker gặp sự cố. Index `(user_id, started_at DESC)` cho danh sách Runs mới nhất trước (BT-25) và `(user_id, strategy_id, started_at DESC)` cho các run gần nhất trong drawer Library (SL-05). Các cột tiền tệ, phần trăm và tỷ số dùng kiểu `numeric` không giới hạn scale để lưu nguyên độ chính xác số học và chỉ làm tròn khi hiển thị (`profit_factor` và `sharpe_ratio` cho phép `null` khi mẫu bằng 0, ADR-014) |
| `backtest_trades`     | `FK (run_id) REFERENCES backtest_runs(id) ON DELETE CASCADE`. `UNIQUE (run_id, trade_index)` phục vụ phân trang bảng Trades (BT-30) mà không cần quét toàn bộ run. Các cột giá, khối lượng, phí, slippage và P/L dùng kiểu `numeric` không giới hạn scale theo quy ước độ chính xác trong Tech Stack để giữ nguyên bất biến kế toán (BT-31, BT-109) và chỉ làm tròn khi hiển thị                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `backtest_run_series` | `PK` đồng thời là `FK (run_id) REFERENCES backtest_runs(id) ON DELETE CASCADE` (quan hệ 1-1). Tách `equity_curve_json` và `assumptions_json` ra khỏi `backtest_runs` để truy vấn danh sách `GET /api/backtests` và `GET /api/backtests/active` không phải đọc payload mảng lớn                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

- **Phát hiện thay đổi strategy trên chi tiết run (BT-28):** Khi `GET /api/backtests/:id` chạy, API thực hiện `LEFT JOIN strategies` theo `backtest_runs.strategy_id` (kèm điều kiện `strategies.deleted_at IS NULL`). Nếu `strategy_origin = 'library'` và bản ghi join là `NULL` (do `strategy_id` đã `SET NULL` khi xóa vĩnh viễn hoặc `strategies.deleted_at IS NOT NULL`), trả `drift.deletedFromLibrary = true`; với `strategy_origin = 'unsaved'` (BT-14, BT-102) hoặc `'builtin'`, `drift.deletedFromLibrary` luôn là `false`. Nếu bản ghi Library còn tồn tại, so sánh `strategies.name` và `strategies.current_version` với `strategy_name_snapshot` và `strategy_version_snapshot`.
- **Giới hạn số item Library dưới đồng thời (SL-26, SL-27):** Trong transaction tạo hoặc nhân bản item, API lấy `pg_advisory_xact_lock(hashtext(user_id))` rồi đếm `SELECT count(*) FROM strategies WHERE user_id = $1 AND deleted_at IS NULL`; nếu đạt giới hạn số item trong Library (SL-26) thì rollback và trả lỗi đầy Library (SL-27).
- **Không cho xóa từng run (BT-87):** Không có endpoint xóa `backtest_runs`; `ON DELETE CASCADE` từ `user` chỉ phục vụ xóa tài khoản sau này.

## Schema Search và Top-K (Phase 5)

Phần này mô tả schema ledger và coordination đã triển khai cho Search [[14]](#ref-14).
Sáu bảng ledger và bảy bảng điều phối nằm trong schema Drizzle; migration `0003`–`0008` trong `apps/api/drizzle` là migration đã sinh cho các bảng đó [[22]](#ref-22) [[23]](#ref-23) [[24]](#ref-24).
Transaction repository của API và Worker đã đọc/ghi các bảng này.
Việc schema và migration tồn tại trong source không chứng minh một database ngoài môi trường test đã áp dụng chúng.
Report hội tụ Phase 5 đạt `passed: true` trên một host Windows với candle stub cục bộ cho QA-23, QA-24 và QA-25 [[25]](#ref-25).
Agent chốt schema theo ủy quyền của product owner, ngày 2026-12-03, trong ADR-025 [[8]](#ref-8).
Snapshot tái lập, ranking và audit đáp ứng các quy tắc kết quả (DI-91–DI-108) [[13]](#ref-13).

### Quan hệ và kiểu dữ liệu

```mermaid
erDiagram
    search_engine_artifacts ||--o{ search_snapshots : "cấp byte replay"
    user ||--o{ search_snapshots : "sở hữu"
    search_snapshots ||--o{ search_sessions : "cấp đầu vào bất biến"
    search_snapshots ||--|{ search_candle_chunks : "giữ nến đóng"
    search_sessions ||--o{ search_candidates : "giữ ledger"
    search_candidates ||--o{ search_attempts : "thử đánh giá"
    search_sessions ||--o{ search_dispatch : "giữ ý định gửi"
    search_sessions ||--o| search_notifications : "giữ thông báo cuối"
    search_worker_processes ||--o{ search_permits : "sở hữu incarnation"
```

API sở hữu schema và migration. API và Worker thao tác qua repository riêng, không import source nội bộ của nhau.
Mọi cột dưới đây là NOT NULL trừ cột có dấu `?`.
`id` dùng `uuid`, `user_id` dùng `text`, thời điểm dùng `timestamptz`, revision và counter dùng `bigint` không âm.
Số sequence qua JSON phải nằm trong miền số nguyên an toàn của shared schema [[15]](#ref-15).
Domain size dùng `numeric` nguyên không âm và xuất thành decimal string, không ép thành JavaScript number.
JSON bất biến phải qua shared schema trước khi commit.

| Bảng                      | Cột vật lý và kiểu ngoài quy ước chung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Khóa và quan hệ                                                                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_engine_artifacts` | `digest text`, `abi_version integer`, `engine_version text`, `byte_size integer`, `bytes bytea`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | PK `digest`. CHECK digest hex 64, ABI dương, `byte_size = octet_length(bytes)`                                                                                                                                                |
| `search_snapshots`        | `id`, `user_id`, `input_state text`, `input_started_at`, `ready_at?`, `configuration_json jsonb`, `evaluation_json jsonb`, `generator_id text`, `generator_version text`, `engine_version text`, `score_version text`, `strategy_versions_json jsonb`, `build_digest text`, `build_manifest_json jsonb`, `candle_digest? text`, `candle_format? text`, `candle_count? bigint`, `warmup_count? bigint`, `first_open_time_ms? bigint`, `last_open_time_ms? bigint`, `domain_size numeric`, `excluded_count numeric`, `required_warmup_bars bigint`, `created_at`                                                                                                                                  | PK `id`. UNIQUE `(user_id,id)`. FK `user_id` tới `user`, CASCADE. FK `build_digest` tới artifact, `ON DELETE NO ACTION`                                                                                                        |
| `search_candle_chunks`    | `snapshot_id uuid`, `chunk_index integer`, `payload bytea`, `candle_count integer`, `payload_digest text`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | PK `(snapshot_id,chunk_index)`. FK snapshot CASCADE                                                                                                                                                                           |
| `search_sessions`         | `id`, `user_id`, `snapshot_id uuid`, `retry_of_session_id? uuid`, `input_mode text`, `status text`, `activity? text`, `command_revision`, `event_revision`, `coordinator_epoch`, `coordinator_id? text`, `lease_until?`, `emitted_count`, `accepted_sequence`, `evaluated_count`, `failed_count`, `reserved_count`, `round_number`, `round_admitted`, `round_applied`, `round_best_score? numeric`, `stagnant_rounds`, `failure_streak`, `best_score? numeric`, `active_ms`, `active_since?`, `paused_at?`, `paused_expires_at?`, `infra_retry_count`, `infra_retry_at?`, `domain_exhausted boolean`, `stop_reasons_json jsonb`, `failure_code? text`, `created_at`, `ended_at?`, `expires_at?` | PK `id`. UNIQUE `(user_id,id)`. FK user CASCADE. FK `(user_id,snapshot_id)` tới snapshot `ON DELETE NO ACTION ON UPDATE NO ACTION`, không deferrable. FK `(user_id,retry_of_session_id)` tới phiên nguồn, xóa chỉ đặt `retry_of_session_id` NULL |
| `search_candidates`       | `id`, `user_id`, `session_id uuid`, `sequence bigint`, `round_number bigint`, `identity text`, `identity_digest text`, `definition_json jsonb`, `name_snapshot text`, `state text`, `current_attempt_no integer`, `accepted_attempt_no? integer`, `budget_reserved boolean`, `score? numeric`, `net_return_percent? numeric`, `max_drawdown_percent? numeric`, `win_rate_percent? numeric`, `total_trades? bigint`, `metrics_json? jsonb`, `failure_code? text`, `failure_reason? text`, `created_at`, `accepted_at?`                                                                                                                                                                           | PK `id`. UNIQUE `(session_id,id)`, `(session_id,sequence)`, `(session_id,identity_digest)`. FK `(user_id,session_id)` tới phiên CASCADE                                                       |
| `search_attempts`         | `candidate_id uuid`, `attempt_no integer`, `coordinator_epoch bigint`, `attempt_token uuid`, `state text`, `retry_kind? text`, `retry_at?`, `started_at?`, `deadline_at?`, `completed_at?`, `outcome? text`, `metrics_json? jsonb`, `failure_code? text`, `failure_reason? text`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                  | PK `(candidate_id,attempt_no)`. UNIQUE `attempt_token`. FK candidate CASCADE                                                                                                                  |
| `search_dispatch`         | `id`, `session_id uuid`, `candidate_id? uuid`, `attempt_no? integer`, `kind text`, `dedup_key text`, `state text`, `available_at`, `claim_token? uuid`, `claim_until?`, `send_count bigint`, `last_error? text`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | PK `id`. UNIQUE `dedup_key`. FK session CASCADE. FK `(session_id,candidate_id)` tới candidate CASCADE. FK `(candidate_id,attempt_no)` tới attempt CASCADE                                     |
| `search_worker_processes` | `process_incarnation text`, `host_id text`, `started_at`, `heartbeat_at`, `stopped_at?`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | PK `process_incarnation`. CHECK heartbeat không trước start, stopped không trước start. Index một phần `(heartbeat_at)` cho process còn sống                                                    |
| `search_notifications`    | `session_id uuid`, `user_id`, `event_id uuid`, `terminal_status text`, `event_revision bigint`, `created_at`, `read_at?`, `delivered_at?`, `delivery_count bigint`, `next_delivery_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | PK session. UNIQUE event ID. FK `(user_id,session_id)` tới phiên CASCADE                                                                                                                      |
| `search_operations`       | `user_id`, `operation_key_digest text`, `request_digest text`, `operation_kind text`, `resource_id uuid`, `session_id? uuid`, `state text`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | PK `(user_id,operation_key_digest)`. FK user CASCADE. FK session SET NULL. `resource_id` giữ định danh cũ sau dọn                                                                             |
| `search_capacity`         | `id boolean`, `limit_count integer`, `updated_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | PK `id`, CHECK `id = true`. Hàng singleton khóa lượt cấp toàn hệ thống                                                                                                                        |
| `search_account_schedule` | `user_id`, `last_granted_at?`, `ready_since?`, `limit_count integer`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | PK đồng thời FK user CASCADE                                                                                                                                                                  |
| `search_permits`          | `id`, `owner_account_digest? text`, `session_id? uuid`, `candidate_id? uuid`, `attempt_no? integer`, `attempt_token uuid`, `process_incarnation text`, `host_id text`, `state text`, `acquired_at`, `quarantined_at?`, `released_at?`, `release_proof? text`                                                                                                                                                                                                                                                                                                                                                                                                                                    | PK `id`. UNIQUE `attempt_token`. FK session SET NULL. FK candidate SET NULL. Không CASCADE permit từ user hoặc ledger                                                                         |

`search_permits` là dữ liệu điều phối tài nguyên, không phải lịch sử candidate.
Xóa tài khoản xóa liên kết và account digest, nhưng giữ permit chưa chứng minh dừng.
`process_incarnation` phải phân biệt lần khởi động process, không chỉ PID tái sử dụng.
`release_proof` chứa acknowledgement thread dừng hoặc định danh bằng chứng supervisor, không chứa nội dung strategy.

### Constraints và index

| Bảng             | Ràng buộc bắt buộc                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Session          | CHECK status thuộc `running, pausing, paused, completed, stopped, failed`. Activity chỉ thuộc `waiting_for_capacity, loading_input, recovering` hoặc NULL. Activity khác NULL chỉ hợp lệ khi Running hoặc Pausing. Input mode thuộc `initial, retained_snapshot, reload_input`. Partial UNIQUE `(user_id)` khi status thuộc `running, pausing, paused` |
| Session và clock | `accepted_sequence <= emitted_count`. `evaluated_count + failed_count = accepted_sequence`. `reserved_count <= emitted_count - accepted_sequence`. `round_applied <= round_admitted`. Counter không âm. Chỉ Running/Pausing có `active_since`. Chỉ Paused có `paused_at, paused_expires_at`. Chỉ trạng thái cuối có `ended_at, expires_at`             |
| Candidate        | Sequence dương, attempt number không âm. State thuộc `pending, completed, accepted_success, accepted_failure, discarded`. `budget_reserved` chỉ true cho pending hoặc completed. Accepted success có metrics và accepted time. Accepted failure có mã lỗi, không có metrics ranking                                                                    |
| Attempt          | Attempt number dương. State thuộc `pending, running, completed, superseded, cancelled`. Outcome thuộc `success, transient_failure, final_failure` hoặc NULL. Running có start và deadline. Completed có completion time và outcome. Retry kind thuộc `candidate, infrastructure` hoặc NULL                                                             |
| Dispatch         | Kind thuộc `coordinate, evaluate, notify`. State thuộc `pending, claimed, sent, cancelled`. Evaluate bắt buộc có candidate và attempt. Các kind khác không có candidate hoặc attempt. UNIQUE ngăn tạo hai intent cho cùng logical delivery                                                                                                             |
| Operation        | Kind thuộc `start, retry`. State thuộc `live, expired`. Key và request digest giữ nguyên. Live có session ID. Expired không còn cấp quyền tới resource ID                                                                                                                                                                                              |
| Permit           | State thuộc `held, quarantined, released`. Released bắt buộc có thời điểm và proof. Held/quarantined không có released time. Giới hạn capacity dương                                                                                                                                                                                                   |
| Snapshot         | `warmup_count < candle_count`, chunk index không âm, candle count dương. Snapshot ready và chunks bất biến. Placeholder chỉ hoàn tất một lần                                                                                                                                                                                                           |
| Artifact         | `digest` là hex SHA-256 64 ký tự, ABI dương, `byte_size = octet_length(bytes)`. Một digest chỉ có một bộ byte                                                                                                                                                                                                                                          |
| Worker process   | `heartbeat_at >= started_at`, `stopped_at` NULL hoặc `>= started_at`. Index `(heartbeat_at)` chỉ cho process chưa dừng                                                                                                                                                                                                                                  |

Accepted candidate tham chiếu đúng attempt qua FK `(id,accepted_attempt_no)` tới attempt, deferred tới cuối transaction.
Trường `current_attempt_no = 0` chỉ tồn tại trước khi tạo attempt đầu trong admission transaction.
Repository kiểm quan hệ liên bảng, budget, round và deadline dưới khóa session.
CHECK không thay thế khóa transaction cho bất biến có nhiều hàng.

| Index                                                                                                                                                    | Truy vấn được phục vụ                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Session `(user_id,created_at DESC,id DESC)`                                                                                                              | Lịch sử riêng tài khoản                                |
| Session `(expires_at,id)` WHERE expires_at IS NOT NULL                                                                                                   | Dọn dữ liệu cuối hết hạn                               |
| Session `(paused_expires_at,id)` WHERE status = 'paused'                                                                                                 | Kết thúc Paused quá hạn                                |
| Session `(lease_until,id)` WHERE status IN ('running','pausing')                                                                                         | Recovery coordinator                                   |
| Candidate `(session_id,score DESC,max_drawdown_percent DESC,net_return_percent DESC,sequence ASC)` WHERE state = 'accepted_success' AND total_trades > 0 | Chọn Top-K chuẩn                                       |
| Candidate `(session_id,sequence)` WHERE state IN ('pending','completed')                                                                                 | Tìm prefix chưa áp dụng                                |
| Dispatch `(available_at,id)` WHERE state = 'pending'                                                                                                     | Dispatch tới hạn                                       |
| Dispatch `(claim_until,id)` WHERE state = 'claimed'                                                                                                      | Thu hồi claim hết hạn                                  |
| Attempt `(retry_at,candidate_id)` WHERE state = 'completed' AND outcome = 'transient_failure'                                                            | Retry tới hạn                                          |
| Attempt `(deadline_at,candidate_id)` WHERE state = 'running'                                                                                             | Timeout candidate                                      |
| Permit `(owner_account_digest,state)` WHERE state IN ('held','quarantined')                                                                              | Đếm capacity theo account                              |
| Notification `(user_id,created_at DESC)` và `(next_delivery_at)` WHERE delivered_at IS NULL                                                              | Danh sách thông báo và phát lại                        |
| Snapshot `(user_id,id)` và Session `(snapshot_id)`                                                                                                       | Kiểm quyền sở hữu và chống xóa snapshot còn tham chiếu |

Identity lưu nguyên canonical JSON do `canonicalSearchIdentity` tạo, không lấy hash làm định nghĩa [[16]](#ref-16).
Digest dùng SHA-256 của UTF-8 identity để tránh index toàn bộ JSON dài.
Khi trùng digest, repository so sánh nguyên identity.
Cùng identity trả candidate đã có. Khác identity cùng digest làm phiên Failed với lỗi integrity.
Không bỏ candidate mới trong trường hợp hash collision.
ID candidate bất biến khi ra khỏi Top-K. Không dùng rank hoặc sequence làm ID toàn hệ thống.

### Snapshot bất biến và Retry

`configuration_json` lưu cấu hình đã parse, gồm seed cụ thể và topK [[15]](#ref-15).
`evaluation_json` lưu pair, timeframe, khoảng ngày, vốn, phí, slippage và giới hạn dữ liệu đã resolve.
Cũng lưu warm-up, missing-candle policy và các assumptions ảnh hưởng kết quả.
Các phiên dùng chung snapshot chỉ khi cùng owner và cùng toàn bộ input bất biến.
Retry dùng input ready tạo session mới, counters mới, cùng snapshot ID và liên kết về phiên lỗi (DI-114) [[13]](#ref-13).

Snapshot giữ generator ID/version thực tế từ instance, version strategy từ registry đã resolve và `ENGINE_VERSION` được export [[17]](#ref-17).
Reserve Start cố định các version này cùng Score artifact, build digest và build manifest đã kiểm từ preflight.
Manifest giữ nguyên trong loading và failed, không chờ admission mới cố định version (DI-66) [[13]](#ref-13).
Deploy mới không được thay manifest hoặc registry implementation của phiên đã nhận Start.
Score hiện thuộc `calculateBacktestScore`, không có version riêng trong module đã đọc [[18]](#ref-18).
`score_version` vì thế lưu `sha256:<digest>` của artifact Score bất biến trong build manifest, không đặt semver giả.
Manifest giữ digest engine artifact và mapping strategy implementation cùng version để phát hiện version bị tái sử dụng.
Không tìm được đúng artifact thì báo không thể replay, không dùng code mới thay thế.

Định dạng candle đích là `cf-search-candles-v1`, do agent chốt để hash không phụ thuộc cách serialize JSON.
Mỗi record có `openTime` là int64 big-endian theo Unix milliseconds.
Sau timestamp là năm float64 big-endian: open, high, low, close, volume.
Tất cả nến đóng, đã kiểm hữu hạn và OHLCV, sắp tăng nghiêm ngặt theo openTime.
Chuẩn hóa negative zero thành zero trước khi lưu và tính digest.
Không chứa nến đang mở. Dữ liệu gồm cả warm-up và khoảng trading.
Digest SHA-256 bao gồm UTF-8 format ID, byte NUL và chuỗi record theo thứ tự trên.
Chunk giữ các đoạn liên tiếp của chuỗi record, không cắt giữa record.
Chunk digest kiểm payload, còn candle digest kiểm toàn bộ dữ liệu không phụ thuộc kích thước chunk.
Timestamp milliseconds khớp phép tính khoảng nến hiện có trong engine [[19]](#ref-19).

Start tạo phiên `loading_input` trước khi tải và kiểm nến.
Transaction công bố input hoàn tất snapshot sau khi tải và kiểm thành công.
Không giữ khóa DB trong lúc tải nến hoặc chạy engine.
Transaction tạo phiên ghi `active_since` bằng thời điểm DB nhận Start, nên clock gồm thời gian tải input.
Operation reservation và khóa một phiên hoạt động phải tồn tại trước I/O. Cách công bố cụ thể nằm trong đơn vị Start dưới đây.

Snapshot giữ `excluded_count` và `required_warmup_bars` cùng `domain_size` trước publish ready.
Các số miền là số nguyên không âm, cố định cùng cấu hình và manifest tại Reserve Start. Excluded count xuất JSON bằng decimal string như domain size.
Input ready bắt buộc có các trường này. Không tính lại bằng registry mới khi đọc lịch sử.
Session giữ `input_mode` từ lúc tạo, không suy ra từ liên kết Retry có thể bị cleanup xóa.
Candidate giữ `name_snapshot` bất biến tại admission, dùng cho summary, audit và Re-test.
Nhãn dùng tên plugin và tham số đã resolve, hoặc tên composite từ định nghĩa đã lưu.
Nhãn không đổi khi registry hoặc tên Library đổi. Nhãn không phải khóa identity.

### Các đơn vị ghi nguyên tử

Mọi request dùng owner từ authentication, không dùng owner trong payload.
Đường ghi khóa hàng user bằng `FOR KEY SHARE` trước khi khóa session để xóa account không cạnh tranh commit mới.
Allocator còn khóa `search_capacity`, rồi account schedule, rồi session, rồi candidate/attempt/permit.
Các đường cần nhiều loại khóa giữ cùng thứ tự. Không chạy I/O ngoài DB bên trong transaction.

| Đơn vị              | Nội dung cùng transaction                                                                                                                                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reserve Start       | Khóa user, kiểm operation key và phiên hoạt động. Tạo snapshot placeholder với version manifest, build digest và số miền đã kiểm, session Running/loading_input, operation và coordinate intent. Ghi thời điểm DB nhận Start. Placeholder không được admission hoặc export                                                             |
| Publish input       | Tải nến ngoài transaction. Khóa phiên và snapshot placeholder, kiểm epoch và trạng thái chưa cuối. Kiểm artifact đúng manifest đã cố định. Chèn chunks, hoàn tất các trường candle và ghi `ready_at`, tăng event revision. Chỉ sau commit mới cho admission. Nếu lỗi thì kết thúc phiên và giữ lỗi                                     |
| Retry               | Khóa user và phiên nguồn, kiểm owner, trạng thái Failed và hạn. Dùng snapshot ready hoặc tạo placeholder mới khi input cũ failed. Placeholder mới giữ manifest, số miền, cấu hình và seed nguồn. Kiểm artifact còn sẵn sàng trước reservation Retry. Tạo phiên, operation và coordinate intent, không sao chép candidate hoặc counters |
| Control và takeover | Khóa phiên, kiểm command revision, thời hạn và lease. Ghi trạng thái, clock, revision. Takeover tăng epoch. Không tự giải phóng permit                                                                                                                                                                                                 |
| Admission           | Kiểm điều kiện dừng và snapshot ready. Chèn candidate, attempt pending và evaluate intent. Tăng emitted prefix, round admission và reserved count. Không sinh vòng kế tiếp khi vòng hiện tại chưa đóng                                                                                                                                 |
| Cấp permit          | Khóa capacity và account schedule, rồi phiên và attempt. Đếm held/quarantined toàn hệ thống và account. Cấp permit cùng process incarnation và token, cập nhật lượt cấp. Một attempt chỉ có một permit                                                                                                                                 |
| Start thread        | Khóa phiên và attempt, kiểm token, epoch, trạng thái và permit held. Đặt running, started_at và deadline_at. Ghi start trước khi gửi thread thực thi                                                                                                                                                                                   |
| Completion          | Khóa phiên, attempt, kiểm token và epoch. Ghi outcome/metrics duy nhất, candidate completed nếu kết quả cuối. Lặp cùng token chỉ đọc kết quả đã ghi. Không sửa counter và không tự trả permit                                                                                                                                          |
| Retry attempt       | Khóa phiên và candidate. Kiểm retry policy, deadline, điều kiện dừng và permit cũ đã released. Giữ sequence và reservation. Tạo attempt mới và dispatch intent, tăng attempt number, lưu retry schedule                                                                                                                                |
| Acceptance          | Khóa phiên, lấy completion hợp lệ ở accepted_sequence kế tiếp. Kiểm lại deadline. Chép metrics hoặc lỗi cuối sang candidate, trả reservation, tăng counter và revision. Chốt round và Best khi đủ điều kiện. Có thể kết thúc phiên trong cùng transaction                                                                              |
| Terminal            | Chốt clock, lý do, expires_at và revision. Tăng epoch, đánh discarded phần chưa nhận, trả reservation, hủy dispatch chưa chạy. Chèn notification và notify intent duy nhất theo session. Không trả permit chưa có proof                                                                                                                |
| Dispatch claim      | Khóa intent tới hạn bằng `FOR UPDATE SKIP LOCKED`, ghi claim token và hạn. Gửi queue ngoài transaction. Ack phải khớp token. Claim hết hạn được gửi lại, không tạo admission mới                                                                                                                                                       |
| Permit release      | Chỉ ghi released khi có proof khớp process incarnation và attempt token. Lặp proof không giảm capacity lần hai. Session đã xóa vẫn cho phép release permit bằng token                                                                                                                                                                  |
| Save và Re-test     | Khóa phiên và kiểm owner/hạn tại transaction lấy snapshot. Save tạo bản sao Library độc lập bằng quota/name locking của Library. Re-test trả đúng definition và evaluation input, không tự tạo manual run                                                                                                                              |

`input_state` thuộc `loading, ready, failed`.
Chỉ metadata candle và ready_at chưa có trước publish được phép NULL trong snapshot loading hoặc failed.
Version, build_manifest_json, build_digest, cấu hình, seed và số miền luôn có từ Reserve Start.
Ready bắt buộc mọi version, digest, count, domain size, timestamp nến và ready_at đầy đủ.
Chunk chỉ tồn tại cho snapshot ready. Publish chunks và ready cùng transaction.
Configuration, seed và yêu cầu evaluation đã có từ Reserve Start và luôn bất biến.
Publish và Start thread phải kiểm manifest đã cố định, không resolve lại bằng deploy hiện tại.
Artifact không khớp hoặc không còn thì fail an toàn, không tải implementation mới thay thế.
CHECK ready yêu cầu mọi nội dung snapshot và candle digest đầy đủ.
Mỗi placeholder chỉ thuộc một session tới khi ready. Không Retry hoặc dùng chung placeholder.
Quy tắc bất biến áp dụng sau lần chuyển duy nhất từ loading sang ready hoặc failed.
Nếu phiên lỗi trước publish input, chưa có bộ nến hợp lệ để replay.
Retry giữ cấu hình, seed và manifest version nguồn nhưng tạo placeholder mới rồi tải lại nến.
Nếu artifact nguồn không còn, trả REPLAY_UNAVAILABLE và yêu cầu cấu hình phiên mới độc lập.
Phiên mới liên kết phiên lỗi, không nhận candidate cũ và không tuyên bố cùng candle digest.
API phải phân biệt retry tải lại input với retry dùng snapshot ready.
Đây là quyết định theo ủy quyền để xử lý lỗi trước khi bộ nến tồn tại.
Completion đã ghi trước takeover vẫn hợp lệ nếu attempt chưa superseded và token khớp ledger.
Takeover không sửa epoch của completion bền. Late completion từ epoch cũ không được ghi mới.
Attempt thay thế chỉ bắt đầu khi permit cũ có proof dừng, kể cả khi snapshot hoặc account đã bị xóa.

### Top-K, precision và truy cập candidate

Engine vẫn tính float64. Repository kiểm finite trước khi chuyển chuỗi decimal sang `numeric` không giới hạn scale.
DB không nhận `NaN` hoặc infinity trong chỉ số bắt buộc.
CHECK thành công yêu cầu Score, Return, Max DD, Win rate và total trades đầy đủ.
Giá trị numeric bắt buộc phải khác `NaN`, `Infinity` và `-Infinity`.
Tỷ số không xác định lưu NULL trong metrics, không thay bằng zero.
Giữ Score đúng độ chính xác công thức đã dùng, không làm tròn thêm trước ranking [[18]](#ref-18).
Thành công zero trades tăng Evaluated, không cập nhật Best hoặc Top-K (DI-95) [[13]](#ref-13).

Query sau chọn tập Top-K trước display sort. Owner và hạn nằm trong cùng SQL statement.
Trước statement đọc, repository chuyển Paused quá hạn sang Failed trong transaction lifecycle.
Phiên Failed sau chuyển vẫn đọc được kết quả cũ trong retention kết thúc.
`$3` lấy từ snapshot đã kiểm, không lấy K tùy ý từ request.
`statement_timestamp()` là thời điểm DB xét quyền đọc của statement.

```sql
WITH retained AS MATERIALIZED (
  SELECT c.*
  FROM search_sessions s
  JOIN search_candidates c ON c.session_id = s.id AND c.user_id = s.user_id
  WHERE s.id = $1 AND s.user_id = $2
    AND (s.expires_at IS NULL OR s.expires_at > statement_timestamp())
    AND (s.status <> 'paused' OR s.paused_expires_at > statement_timestamp())
    AND c.state = 'accepted_success' AND c.total_trades > 0
  ORDER BY c.score DESC, c.max_drawdown_percent DESC,
           c.net_return_percent DESC, c.sequence ASC
  LIMIT $3
)
SELECT * FROM retained
ORDER BY score DESC, max_drawdown_percent DESC,
         net_return_percent DESC, sequence ASC
```

API chọn outer ORDER BY từ allowlist, không ghép tên cột của client trực tiếp vào SQL.

| Display sort | Outer ORDER BY trong tập retained                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------------- |
| Score        | `score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC`                        |
| Return       | `net_return_percent DESC, score DESC, max_drawdown_percent DESC, sequence ASC`                        |
| Win rate     | `win_rate_percent DESC, score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC` |
| Max DD       | `max_drawdown_percent DESC, score DESC, net_return_percent DESC, sequence ASC`                        |

Max DD âm dùng DESC để giá trị ít âm đứng trước. Không xếp numeric theo chuỗi JSON.
Detail bundle dùng transaction REPEATABLE READ cho session, activity, counters, Best, trang đầu Top-K và candidate optional.
Kiểm owner và hạn cho mọi ID trong transaction đó. Candidate không hợp lệ làm cả bundle trả unavailable.
Chuyển Paused quá hạn trong transaction lifecycle trước khi mở snapshot đọc.
Query Library match của Re-test dùng cùng snapshot đọc với definition, tên và evaluation nguồn.
Save giữ khóa phiên cùng khóa quota/name của Library tới commit, rồi sao chép definition độc lập.
Audit phân trang candidate và attempt riêng, dùng cùng quy tắc revision của API.
PK `(candidate_id,attempt_no)` phục vụ trang attempt tăng dần, không cần index trùng.
Retry candidate giữ bộ đếm lỗi tạm thời bền, không đặt lại khi infrastructure recovery.
Recovery liên tiếp chỉ đặt lại sau acceptance thành công như lifecycle quy định.
Vì một candidate có thể qua nhiều đợt recovery, không nhúng toàn bộ attempts trong một hàng audit.
Query snapshot activity, counters và Top-K dùng cùng transaction REPEATABLE READ và event revision.
Không trả counters revision mới cùng Leaderboard revision cũ.
Best cải thiện chỉ khi Score cao hơn, không dùng tie-break thay điều kiện cải thiện (DI-73) [[13]](#ref-13).
Không lưu bảng Top-K riêng. Index lấy tập retained từ ledger thành công đã nhận.
Candidate rời tập retained vẫn đọc bằng candidate ID và owner tới khi hết hạn.
Response chi tiết tính `inTopK` trên cùng snapshot đọc, không thay định danh candidate đang mở (DI-97) [[13]](#ref-13).
Candidate discarded và failed chỉ dùng audit, không cấp kết quả giả cho Re-test.
Export giữ definition, final metrics/error, sequence, attempt audit và input manifest, không giữ toàn bộ trades.

## Dọn dữ liệu Discovery hết hạn

Quyền đọc dữ liệu Search kết thúc theo quy tắc hết hạn (DI-115), không phụ thuộc thời điểm dọn dữ liệu vật lý [[13]](#ref-13). Việc dọn phải xóa bản ghi và snapshot chỉ còn thuộc phiên hết hạn. Dữ liệu còn được phiên chưa hết hạn tham chiếu hoặc đã sao chép sang Library được giữ theo quyền sở hữu của dữ liệu đó.

Agent chốt theo ủy quyền của product owner ngày 2026-12-03: hoàn tất xóa vật lý trong vòng 24 giờ từ hạn lưu của phiên. Khoảng đệm này cho phép gom lượt dọn thay vì xóa đồng bộ khi có request đọc. Đổi lại, hệ thống phải bảo đảm đường đọc từ chối dữ liệu ngay khi hết hạn và theo dõi việc dọn trễ.

Cleanup khóa session trước khi đổi operation sang expired và xóa ledger, dispatch, notification cùng phiên hết hạn.
Mọi đường đọc, export, Save, Retry và Re-test kiểm hạn trước khi trả dữ liệu (DI-115) [[13]](#ref-13).
Paused quá hạn phải chuyển Failed trước khi đọc hoặc điều khiển và bắt đầu retention kết thúc.
Snapshot chỉ xóa khi không còn session tham chiếu. FK `(user_id,snapshot_id)` dùng `NO ACTION` không deferrable, nên cleanup không thể thắng một Retry vừa commit [[22]](#ref-22).
Retry đã tạo giữ snapshot qua toàn bộ thời gian sống và retention của phiên mới.
Không dùng expires_at của phiên nguồn làm hạn xóa snapshot dùng chung.
Cleanup dùng khóa snapshot khi kiểm NOT EXISTS và DELETE, giữ thứ tự session trước snapshot.
Library sở hữu definition sao chép, không FK vào candidate hoặc snapshot.

Operation tombstone tồn tại tới khi xóa account, không giữ cấu hình hoặc nội dung candle.
Cùng key và khác request digest luôn bị từ chối, kể cả sau expiry.
Cùng key đã expired trả unavailable, không tạo session mới hoặc cấp lại dữ liệu.
Đây là trade-off dung lượng metadata để retry request cũ không tạo Search ngoài ý muốn.
Hạn chế request Start/Retry thuộc cơ chế chống lạm dụng, không xóa tombstone để giải phóng quota.
Notification intent và thông báo account là cùng một hàng, UNIQUE session ngăn tạo thông báo đôi.
Transport có thể phát lại cùng event ID. Delivered_at không biến WebSocket thành ledger.

Xóa account khóa user độc quyền, fence session và hủy dispatch trong cùng transaction.
Transaction xóa xóa dữ liệu thuộc user, snapshot và operation, không phát thông báo.
Permit còn held chuyển quarantined và mất mọi liên kết account/session/candidate trước cascade.
Supervisor vẫn phải chứng minh process incarnation dừng trước khi trả capacity.
Worker không thể tái tạo session hoặc completion sau khi owner không còn.
Cleanup Search chạy trong Worker mỗi giờ và một lần lúc khởi động; hàm `search_cleanup_expired` trong migration `0008` thực hiện chính sách này [[24]](#ref-24).

## Schema News và Sentiment

Phần này mô tả bốn bảng lưu trữ nguồn tin, bài viết chuẩn hóa, cache sentiment và cấu hình crawl theo tài khoản (ADR-032, ADR-033) [[8]](#ref-8) [[27]](#ref-27). API sở hữu schema Drizzle và các migration `0009`–`0011`; API đọc feed/tổng hợp, bật/tắt nguồn và cập nhật cấu hình crawl theo tài khoản, còn Worker ghi bài viết mới, cập nhật sức khỏe nguồn và lưu kết quả phân tích sentiment.

```mermaid
erDiagram
    news_sources ||--o{ news_articles : "cấp bài viết"
    news_articles ||--o{ news_sentiments : "có kết quả phân tích"
    user ||--o| news_crawl_settings : "cấu hình crawl"

    news_sources {
        uuid id PK
        text source_key UK
        text name
        text source_type
        text feed_url
        jsonb assets_json
        boolean enabled
        text health_status
        integer consecutive_failures
        timestamptz last_success_at
        timestamptz last_failure_at
        text last_error_code
        timestamptz created_at
        timestamptz updated_at
    }
    news_articles {
        uuid id PK
        uuid source_id FK
        text external_id
        text canonical_url UK
        text content_hash UK
        text asset
        text_array related_coins
        text title
        text summary
        text content
        timestamptz published_at
        timestamptz fetched_at
        timestamptz analysis_enqueued_at
        timestamptz created_at
    }
    news_sentiments {
        uuid id PK
        uuid news_id FK
        text sentiment
        numeric score
        numeric confidence
        text event_type
        text summary
        text model
        text prompt_version
        jsonb token_usage_json
        timestamptz analyzed_at
    }
    news_crawl_settings {
        uuid id PK
        text user_id FK
        text source_type
        jsonb assets_json
        integer refresh_interval_minutes
        boolean is_crawling
        timestamptz last_crawl_at
        timestamptz created_at
        timestamptz updated_at
    }
```

| Bảng | Ràng buộc, index và mục đích bảo vệ |
| --- | --- |
| `news_sources` | `UNIQUE` `uq_news_sources_source_key` trên `source_key`. `CHECK` `source_type IN ('rss', 'json_api', 'website', 'html')` và `health_status IN ('ok', 'degraded', 'down')`. Theo dõi bộ đếm lỗi `consecutive_failures` để cô lập nguồn lỗi (NW-15, NW-16, NW-36) [[26]](#ref-26) |
| `news_articles` | `FK (source_id) REFERENCES news_sources(id) ON DELETE CASCADE`. Hai `UNIQUE` `uq_news_articles_canonical_url` và `uq_news_articles_content_hash` chống trùng bài viết giữa các lượt thu thập (NW-22). `CHECK (asset IN ('BTC', 'ETH', 'SOL'))`. Cột `related_coins text[] NOT NULL DEFAULT ARRAY[]::text[]` cùng chỉ mục GIN `idx_news_articles_related_coins` (migration `0011`) phục vụ truy vấn đa coin (`related_coins @> ARRAY[$1]::text[]`, fallback `asset`). Tách bạch `published_at` với `fetched_at` để chống look-ahead bias (NW-06). Cột `analysis_enqueued_at` (migration `0010`) theo dõi bàn giao sang hàng đợi `news.analyze` để phục hồi bài chưa phân tích khi Redis gián đoạn (NW-23). Index `(asset, published_at DESC)` và `(source_id, published_at DESC)` phục vụ feed 24 giờ |
| `news_sentiments` | `FK (news_id) REFERENCES news_articles(id) ON DELETE CASCADE`. `UNIQUE` `uq_news_sentiments_news_model_prompt` trên `(news_id, model, prompt_version)` làm khóa cache và truy vết mô hình/phiên bản prompt. `CHECK` `sentiment IN ('positive', 'neutral', 'negative')`, `score` thuộc `[-1, 1]` (NW-02) và `confidence` thuộc `[0, 1]` (NW-58) với kiểu `numeric(5, 4)`. Index `(analyzed_at DESC)` |
| `news_crawl_settings` | `FK (user_id) REFERENCES user(id) ON DELETE CASCADE`. `UNIQUE` `uq_news_crawl_settings_user_id` trên `user_id` bảo đảm mỗi tài khoản có một bản ghi cấu hình. `CHECK` `source_type IN ('rss', 'json_api', 'website', 'html')` và `refresh_interval_minutes IN (1, 2, 3, 4, 5)` (NW-11) |

## Persistence và migration

PostgreSQL chạy qua Docker Compose với named volume `postgres-data`; dừng container không đồng nghĩa xóa volume. API dùng connection pool qua `createDatabase`, nhận địa chỉ kết nối từ `DATABASE_URL` và kích thước pool tối đa `max` từ `DATABASE_POOL_MAX` (`apps/api/src/database/client.ts`) [[2]](#ref-2). Phân tích baseline REST polling cho thấy pool 10 kết nối bão hòa dưới đợt kiểm phiên đồng thời ở mức tải cao nhất trên host local [[10]](#ref-10); ở vòng WebSocket, truy vấn kiểm phiên ở trạng thái ổn định giảm xuống một câu đọc theo lô định kỳ (quyết định xác thực WebSocket ADR-010, chu kỳ nằm trong [Security](23-security.md#quyết-định)), đồng thời biến môi trường `DATABASE_POOL_MAX` có mặc định **20 kết nối** (product owner duyệt ngày 2026-11-23; gấp đôi mặc định 10 của `pg.Pool` để hấp thụ đợt REST backfill đồng loạt khi nhiều client cùng reconnect mà vẫn thấp xa giới hạn mặc định `max_connections = 100` của PostgreSQL; tác động: tăng tối đa 10 kết nối DB mở thêm khi có tải đỉnh). Worker tạo kết nối pg-boss riêng. API và Worker có trách nhiệm đóng kết nối của mình khi shutdown [[5]](#ref-5).

Schema TypeScript được export từ `apps/api/src/database/schema/index.ts`; drizzle-kit sinh SQL vào `apps/api/drizzle/`. Runtime và generator cùng dùng snake_case. Từ repository root, `pnpm db:generate` sinh migration, `pnpm db:migrate` áp dụng migration vào database cấu hình. Các lệnh này là thao tác quản lý schema riêng, không nằm trong bootstrap API [[2]](#ref-2) [[5]](#ref-5).

FK, UNIQUE và NOT NULL được PostgreSQL bảo vệ. Thời hạn, tiêu thụ token và thu hồi phiên là bất biến do Auth adapter/hook thực hiện, không phải CHECK constraint hoặc trigger của DB. Chi tiết cơ chế bảo mật nằm trong Security [[6]](#ref-6). ERD và migration mô tả schema của codebase, không chứng minh một database đang chạy đã áp dụng migration.

## Quyết định

| Hạng mục                                            | Quyết định                                                                                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema sở hữu bởi ứng dụng                          | `apps/api/src/database/schema/index.ts` export schema Auth; migration nằm trong `apps/api/drizzle/`                                                                                                         |
| Toàn vẹn dữ liệu                                    | Quan hệ bắt buộc dùng FK; dữ liệu tạm không có FK cần logic ứng dụng quản lý vòng đời                                                                                                                       |
| Queue                                               | Worker khởi động pg-boss trên cùng `DATABASE_URL`; pg-boss quản lý schema nội bộ riêng. ERD trên chỉ bao gồm bảng trong migration của ứng dụng, không phải bảng nội bộ của queue [[7]](#ref-7)              |
| Market Data vòng REST và vòng WebSocket             | Không lưu nến vào PostgreSQL và không thêm migration mới; backfill dùng Binance REST và cache ngắn hạn, xem lại khi Backtest cần lịch sử dài hạn [[8, ADR-008]](#ref-8) [[8, ADR-009]](#ref-8)              |
| Truy vấn phiên theo lô cho WebSocket                | Dùng `SessionRepository` chỉ đọc trên khóa chính `session.id`, không đổi schema bảng `session` [[8, ADR-010]](#ref-8)                                                                                       |
| Lưu trữ Strategy Library có version (Phase 4)       | Tách `strategies` và `strategy_versions` bất biến; dùng partial unique index cho tên/signal source, `revision` cho khóa lạc quan và `deleted_at` cho cửa sổ Undo ngắn hạn [[8, ADR-016]](#ref-8)            |
| Lưu trữ Backtest runs và khóa chạy đơn lẻ (Phase 4) | Tách `backtest_runs`, `backtest_trades` và `backtest_run_series`; dùng partial unique index khóa 1 run thủ công `running` mỗi tài khoản và `NUMERIC` cho mọi giá trị giá/chi phí/P/L [[8, ADR-017]](#ref-8) |

## Rủi ro

- Dữ liệu `account` và `session` có credential/token nhạy cảm; không đưa nội dung các cột này vào log hoặc response tùy ý.
- Xóa tài khoản xóa cascade dữ liệu Auth, Strategy/Backtest và ledger Search thuộc tài khoản [[22]](#ref-22). Tác vụ xóa tài khoản phải xét riêng dữ liệu `verification` không có FK.
- Migration trong source đã định nghĩa Auth, Strategy Library, Backtest, sáu bảng ledger Search, bảy bảng điều phối Search và bốn bảng News/Sentiment [[3]](#ref-3) [[20]](#ref-20) [[22]](#ref-22) [[23]](#ref-23) [[24]](#ref-24) [[27]](#ref-27). Sự tồn tại của migration không chứng minh database đích đã áp dụng chúng.
- Do không tự xóa run theo thời gian (BT-87), kích thước bảng `backtest_trades` và `backtest_run_series` tăng tuyến tính theo số run của người dùng; cần theo dõi dung lượng trong thực tế trước khi đặt chính sách lưu trữ dài hạn.
- Cấu hình mặc định 10 kết nối của `pg.Pool` có thể tạo hàng đợi khi hàng chục client cùng gọi REST backfill sau một đợt mất mạng diện rộng nếu chưa điều chỉnh `DATABASE_POOL_MAX` [[10]](#ref-10).

## References

1. <a id="ref-1"></a>[Authentication](../UCs/authentication.md)
2. <a id="ref-2"></a>[Database client](../../apps/api/src/database/client.ts) và [Drizzle config](../../apps/api/drizzle.config.ts)
3. <a id="ref-3"></a>[Auth schema](../../apps/api/src/database/schema/auth.ts) và [Auth migration](../../apps/api/drizzle/0000_auth.sql)
4. <a id="ref-4"></a>Better Auth cài trong workspace: `apps/api/node_modules/better-auth/dist/api/routes/password.mjs`.
5. <a id="ref-5"></a>[Docker Compose](../../docker-compose.yml), [API bootstrap](../../apps/api/src/index.ts) và [Workspace commands](../../package.json)
6. <a id="ref-6"></a>[Security](23-security.md)
7. <a id="ref-7"></a>[Worker bootstrap](../../apps/worker/src/index.ts)
8. <a id="ref-8"></a>[Architectural Decisions](30-decisions.md)
9. <a id="ref-9"></a>[Market Data](../UCs/market-data.md)
10. <a id="ref-10"></a>[Cache REST bảo vệ Binance như thế nào và vì sao 50 client vẫn nghẽn PostgreSQL trong baseline polling-v2?](../knowledge/market/261222-how-rest-cache-protects-binance-and-bottlenecks.market.md)
11. <a id="ref-11"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
12. <a id="ref-12"></a>[Backtest](../UCs/backtest.md)
13. <a id="ref-13"></a>[Discovery](../UCs/discovery.md)
14. <a id="ref-14"></a>[System States & Lifecycle](20-state-machine.md)
15. <a id="ref-15"></a>[Shared Search schemas](../../packages/shared/src/schemas/search.schema.ts)
16. <a id="ref-16"></a>[Canonical Search identity](../../packages/engine/src/search/canonical-identity.ts)
17. <a id="ref-17"></a>[Engine exports](../../packages/engine/src/index.ts)
18. <a id="ref-18"></a>[Backtest evaluation](../../packages/engine/src/evaluation/evaluate-backtest.ts)
19. <a id="ref-19"></a>[Candle validation](../../packages/engine/src/backtesting/validate-candles.ts)
20. <a id="ref-20"></a>[Strategy and Backtest migration](../../apps/api/drizzle/0001_famous_warstar.sql) và [Price series migration](../../apps/api/drizzle/0002_early_banshee.sql)
21. <a id="ref-21"></a>[Quality Attributes](../UCs/quality-attributes.md)
22. <a id="ref-22"></a>[Search ledger schema](../../apps/api/src/database/schema/search.ts), [Search ledger migration](../../apps/api/drizzle/0003_search_ledger.sql), [Search ledger constraints](../../apps/api/drizzle/0004_search_ledger_constraints.sql) và [terminal Search function](../../apps/api/drizzle/0007_search_finish_session.sql)
23. <a id="ref-23"></a>[Search coordination schema](../../apps/api/src/database/schema/search-coordination.ts), [Search coordination migration](../../apps/api/drizzle/0005_search_coordination.sql) và [Search capacity seed](../../apps/api/drizzle/0006_search_capacity_seed.sql)
24. <a id="ref-24"></a>[Search cleanup and account fence migration](../../apps/api/drizzle/0008_search_cleanup_and_account_fence.sql)
25. <a id="ref-25"></a>[Phase 5 convergence summary](../testing/evidence/discovery/phase-5-convergence/summary.json)
26. <a id="ref-26"></a>[News](../UCs/news.md)
27. <a id="ref-27"></a>[News schema](../../apps/api/src/database/schema/news.ts), [News tables migration](../../apps/api/drizzle/0009_hard_blockbuster.sql), [News analysis queue timestamp migration](../../apps/api/drizzle/0010_bitter_mercury.sql) và [News related coins migration](../../apps/api/drizzle/0011_news_related_coins.sql)
