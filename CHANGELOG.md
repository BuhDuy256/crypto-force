# Changelog

Các thay đổi đáng chú ý về sản phẩm, kiến trúc và quy trình phát triển.

## [Unreleased]

### Added

- Discovery: add simulated search controls, responsive rankings, the embedded Composite builder, and Re-test navigation. Check candidate definitions before Library links. Cancel stale polling and break Score ties by drawdown and return.

- Landing idea handoff (`Landing → Auth → Strategy Engine`): lưu ý tưởng trong trình duyệt, hiện thông báo riêng trên Auth, điền sẵn và ưu tiên hơn nháp trên Strategy Engine, xóa sau lần preview đầu tiên hoặc khi Sign out.
- Bằng chứng CV đã kiểm chứng (`cv-goal.md`), hướng dẫn demo đầy đủ (`demo-guide.md`) và cập nhật trạng thái triển khai Phase 6 trên tài liệu kiến trúc `11-strategy.md` và `13-backtesting.md`.
- Bằng chứng benchmark 8 job backtest đồng thời và cô lập API (`docs/testing/evidence/strategy-backtest/api-isolation-v1/`): cả 3 lượt đạt `QA-19`, `QA-04` và `QA-07` (API HTTP p95 trung vị `260,08 ms`, event-loop lag p95 `34,77 ms`, wall time `7,59 s`, `0` lỗi 5xx, `0` sai lệch dữ liệu).
- Harness benchmark thông lượng CPU thuần của backtest engine (`apps/api/perf/strategy-backtest/`) chạy trong worker thread cho 50.000 và 100.000 nến trên 7 strategy kèm cold-spawn overhead và bằng chứng `engine-throughput-v1` (toàn bộ 7 strategy đạt `QA-18` với p95 415–861 ms, tất định 100%, sai số kế toán `<= 1.46e-10`).
- Plugin strategy `macdStrategy` (`packages/engine`, `packages/shared`) chạy đơn, composite và trong worker thread mà không sửa code lõi backtester, combiner, evaluator, worker, API hay web (`QA-01`), kèm bằng chứng `extensibility-macd.json`.
- Provider trích xuất strategy qua River AI (`apps/api/src/providers/strategy/river-strategy-extractor.ts`): gọi `POST /v1/chat/completions` bằng Node `fetch`, bọc thẻ chống prompt injection, cắt nguồn 12.000 ký tự, kiểm Zod strict kèm tối đa 1 lần retry sửa lỗi và bộ test offline + live River AI (`RIVER_LIVE_TEST=true`).
- Engine thuần (`packages/engine`): thêm plugin `ruleSetStrategy` (cây điều kiện AND/OR độ sâu 2 trên MA, RSI, Bollinger Bands, Support/Resistance), hỗ trợ tín hiệu thoát riêng `generateExitSignals` trong `simulateTrades` (chặn mở lại cùng chiều trên cùng nến) và nâng `ENGINE_VERSION` lên `1.1.0`.
- Contract Zod dùng chung trong `packages/shared` cho strategy `rule_set` AND/OR, `EngineExitSignal`, metadata preview AI (`notConverted`, `canSave`, cờ assumed) và biến môi trường River AI (`RIVER_API_KEY`, `RIVER_BASE_URL`, `RIVER_MODEL`).
- Bộ kiểm thử E2E Playwright toàn ngăn xếp cho Strategy Engine, Composite Builder, Library, Backtest, WebSocket tiến độ, drift snapshot và bảo vệ Sign out, gồm River AI stub tiêm lỗi cục bộ (`503`/`502`/`422`/`missing_exit`) và bộ E2E chạy API River AI thật (`RIVER_LIVE_TEST=true`).
- Strategy Library và Backtest: 12 endpoint Strategy/Composite và 6 endpoint Backtest sau `requireSession`, kiểm body/query/UUID bằng Zod, trả `activeRun` cho 409 và `X-Retry-After` cho 429, đặt `no-store` và ghi log theo route template.
- Strategy Library: dịch vụ rate limit theo tài khoản cho bucket `preview` và `backtest` (10 request một phút, khóa `api:` tách khỏi khóa Better Auth) và dịch vụ Strategy/Composite áp giới hạn, chuẩn hóa weight, đặt tên composite tự động và ánh xạ lỗi repository/fetch sang HTTP.
- Backtest: runner `worker_threads` chạy `packages/engine` với cờ hủy `SharedArrayBuffer`, ép dừng sau 25 giây, timeout run 10 phút và entry build riêng cho worker thread.
- Backtest: Drizzle repository cho run snapshot bất biến, một run thủ công đang chạy mỗi tài khoản, phát hiện strategy bị xóa khỏi Library, phân trang trades và cờ hủy.
- Strategy Library: Drizzle repository lưu version bất biến, khóa lạc quan bằng `revision`, giới hạn 200 item dưới advisory lock, cửa sổ Undo 15 giây và một signal source mỗi tài khoản.
- Backtest: bộ tải nến lịch sử theo lô 1.000 nến gồm nến khởi động trước ngày From và loại bỏ trùng biên; fetcher trang Strategy chặn SSRF, kiểm lại IP mỗi redirect, giới hạn 5 redirect, 2 MB và thời hạn đọc.
- Backtest: cổng `BacktestJobQueue`/`BacktestProgressBus` với adapter `pg-boss` (`retryLimit` 0) và `LISTEN/NOTIFY`, kiểm payload/event bằng Zod, giới hạn payload 7.500 byte và tự `LISTEN` lại khi mất kết nối.
- Schema PostgreSQL cho Strategy Library và Backtest: năm bảng Drizzle cho strategy/version và backtest run/trade/series, partial unique index cho tên, signal source và run thủ công đang chạy, kèm migration `0001`.
- Market Data: REST tải lịch sử và cập nhật trực tiếp qua WebSocket, có cache theo pair/timeframe, chia sẻ subscription và phục hồi sau lỗi.
- Thiết kế backend Strategy Library và Backtest (`20`–`23`, `ADR-016`–`ADR-019`): schema versioned/snapshot, khóa 1 run đang chạy, REST & `/api/backtests/ws`, cổng `pg-boss`/`LISTEN/NOTIFY` + `worker_threads` và chống SSRF cho Import URL.
- Pure Strategy & Backtest Engine (`packages/engine`, `packages/shared`): chỉ báo không I/O, 4 plugin strategy MVP, `StrategyRegistry`, composite combiner (Majority/Weighted), trade simulator tất định, evaluator với công thức Score và tài liệu kiến trúc `11`–`14` kèm `ADR-012`–`ADR-014`.
- Auth bằng Better Auth: email/password, xác minh email, reset password, Google OAuth và cookie session. Email gửi qua Resend.

### Changed
- Đổi thư mục tài liệu build từ `docs/build/01-prototype-to-implementation/` sang `docs/build/feat/`, cập nhật các liên kết và tạo khung tài liệu `discovery/implementation/` (`README.md`, `cv-goal.md`).

- Tối ưu đường nóng Worker và API cho backtest đồng thời: warm `worker_threads` pool với `SharedArrayBuffer` zero-copy, tải nến song song có cache theo burst, downsample chuỗi chart `1.000` điểm, bỏ tra cứu session trùng và giới hạn inline trades trên `GET /api/backtests/:id` (`200` dòng).
- UI Strategy Engine (`apps/web`): đổi nút sang `Analyze strategy`, hiển thị nhiều `longRules`, dòng `Exit`, mục `Not converted`, nhãn `(assumed)` có điều kiện, chặn `Save strategy` khi thiếu entry/exit (gồm trường hợp bỏ `Short` làm mất exit của `rule_set`) và đồng bộ fixture MSW.
- `StrategyService` và `apps/api/src/index.ts` dùng `StrategyAiExtractor` (River AI) cho `POST /api/strategies/preview` với ngân sách chung 60 giây, kiểm `canSave`/checks, mã lỗi `422`/`502`/`503`/`504` và log `strategy.preview_ai` không rò rỉ nội dung.
- Strategy Library và Backtest dùng API thật, cập nhật tiến độ qua WebSocket, tải trades theo trang và xóa draft theo user khi Sign out.
- `pnpm check` gom typecheck, lint, kiểm ranh giới layer và export thừa, testware, tài liệu và formatting. CI chạy cùng bộ kiểm và integration test.

### Fixed

- Backtest giữ ngữ cảnh strategy khi danh sách strategy lỗi 500 kèm lỗi và Retry, bọc tên strategy dài không tràn ngang trên mobile, đưa mục chi phí và giả định lên trước biểu đồ và danh sách lệnh, và tự refit biểu đồ khi đổi kích thước màn hình trong khi giữ vùng zoom của người dùng và nhãn lệnh trong khung vẽ.
- Composite Builder dùng bố cục hai cột trên desktop, xếp dòng trọng số không cuộn ngang trên mobile và giữ chiều cao nút hành động.
- Composite Builder giữ nháp khi mở hoặc lưu ngữ cảnh khác. Duplicate dùng đúng bản sao, và MA mới thêm trong Edit có weight 0,30.
- Continue with Google luôn hiện màn chọn tài khoản: Sign out chỉ kết thúc phiên Crypto Force, lần đăng nhập sau không ngầm dùng lại tài khoản Google đang mở.
- Playwright `--list` không ghi đè kết quả và báo cáo của lần chạy trước.
- Vite tối ưu dependency và biên dịch trước route để tránh reload trang khi cache trống.
