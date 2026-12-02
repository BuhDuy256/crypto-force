# Hướng dẫn Demo Strategy và Backtest

Đọc file này để chạy môi trường cục bộ, trình diễn luồng Strategy Engine, Strategy Library, Composite Builder và Backtest, kiểm chứng khả năng mở rộng `macdStrategy` và tái lập các benchmark đã đo.

## 1. Thiết lập và khởi động môi trường cục bộ

Yêu cầu môi trường: Node.js `>=22.22`, `pnpm` 9 và Docker Desktop đang chạy.

1. Tạo file `.env` từ `.env.example` ở thư mục gốc và kiểm tra các biến cần thiết:
   - `DATABASE_URL=postgres://crypto_force:crypto_force@localhost:5432/crypto_force` (khớp với `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`).
   - `BETTER_AUTH_SECRET`: chuỗi bí mật tối thiểu 32 ký tự (ví dụ tạo bằng `openssl rand -base64 32`).
   - `BETTER_AUTH_URL=http://localhost:5173`.
   - `VITE_API_MOCKING=false` để frontend gọi API thật thay vì MSW stub.
   - `RIVER_API_KEY`: cấu hình khi muốn demo trích xuất River AI thật (nếu để trống, API trả lỗi nhà cung cấp không sẵn sàng với mã `503 PREVIEW_PROVIDER_UNAVAILABLE` theo yêu cầu tách biệt lỗi AI (SE-99) [[1, Tạo và lưu strategy]](#ref-1)).
   - `RESEND_API_KEY` và `EMAIL_FROM`: có thể để trống ở môi trường dev để API in email xác thực ra console.
2. Cài dependencies và khởi động PostgreSQL cùng schema mới nhất:

```bash
pnpm install
pnpm db:up
pnpm db:migrate
```

3. Khởi động đồng thời Web (`http://localhost:5173`), API (`http://localhost:3000`) và Worker (`apps/worker`):

```bash
pnpm dev
```

4. Mở `http://localhost:5173`, đăng ký hoặc đăng nhập tài khoản để truy cập workspace.

## 2. Kịch bản demo giao diện trực tiếp

### Strategy Engine (`/strategy`)

1. Nhập mô tả chiến lược bằng ngôn ngữ tự nhiên (hoặc dán URL bài viết công khai) rồi kích hoạt trích xuất preview qua River AI.
2. Kiểm tra khối kết quả preview:
   - Xác minh các điều kiện ngoài 4 indicator MVP được liệt kê trong mục `Not converted` (SE-39) [[1, Quy tắc dùng chung]](#ref-1).
   - Xác minh nhãn `(assumed)` chỉ xuất hiện ở các tham số do hệ thống giả định, không hiện ở tham số người dùng đã nêu rõ (SE-05) [[1, Tạo và lưu strategy]](#ref-1).
3. Kiểm tra validation chặn lưu:
   - Thử một mô tả thiếu điều kiện vào lệnh hoặc thiếu điều kiện thoát lệnh; xác nhận thông báo lỗi hiển thị rõ và nút **Save** bị vô hiệu hóa để không cho lưu chiến lược thiếu điều kiện (SE-41, SE-42) [[1, Tạo và lưu strategy]](#ref-1).
4. Sửa lại mô tả hợp lệ và bấm **Save** để lưu vào Strategy Library.

### Strategy Library (`/library`)

1. Mở danh sách Strategy Library, tìm item vừa lưu và kiểm tra số phiên bản ban đầu (`v1`).
2. Chỉnh sửa nội dung item rồi lưu lại để xác nhận hệ thống tăng phiên bản (`v2`).
3. Thử các thao tác **Duplicate** (tự đánh số tránh trùng tên) và **Delete** kèm nút **Undo** trong cửa sổ hoàn tác.
4. **Kiểm chứng cô lập snapshot:** Sau khi đã chạy ít nhất một backtest ở bước dưới, quay lại Strategy Library để sửa tham số, đổi tên hoặc xóa strategy gốc, rồi mở lại run đã lưu trong Backtest để xác nhận rules, phiên bản và kết quả của run không thay đổi [[2, Quy tắc dùng chung]](#ref-2).

### Composite Builder (`/composite`)

1. Mở `/composite` và chọn từ 2 đến 4 block trong nhóm được hỗ trợ (MA, RSI, Bollinger Bands, Support/Resistance); xác nhận SMC và Wyckoff hiển thị trạng thái không hỗ trợ.
2. Chuyển qua lại giữa hai chế độ bỏ phiếu **Majority vote** và **Weighted**; trong chế độ **Weighted**, điều chỉnh trọng số từng block và quan sát kiểm tra tổng trọng số dương.
3. Lưu composite vào Strategy Library hoặc bấm chuyển thẳng sang Backtest với cấu hình hiện tại.

### Backtest (`/backtest`)

1. Chọn một strategy đơn hoặc composite từ Library, chọn cặp giao dịch (ví dụ `BTCUSDT`), khung thời gian, khoảng ngày `From`–`To`, vốn ban đầu, phí và slippage, rồi bấm chạy backtest.
2. **Tiến trình thời gian thực qua WebSocket:** Quan sát chip tiến trình trên App Header cập nhật đơn điệu qua `/api/backtests/ws` trong lúc worker chạy trên `worker_threads`.
3. **Hộp thoại xung đột run đang chạy và luồng hủy:** Khi một backtest đang ở trạng thái `Queued` hoặc `Running`, thử bấm chạy thêm một backtest thủ công thứ hai để mở hộp thoại xung đột run đang chạy (active-run conflict dialog) [[2, Xử lý xung đột run đang chạy và hủy run]](#ref-2). Chọn hủy run cũ hoặc bấm **Cancel** trực tiếp trên run đang chạy để kiểm chứng hủy hợp tác (cooperative cancellation).
4. **Trực quan hóa kết quả sau khi hoàn tất:**
   - Kiểm tra biểu đồ **Equity** và **Drawdown** vẽ bằng Lightweight Charts (kèm attribution).
   - Mở bảng **Trades** để kiểm tra giá vào/ra, phí, slippage, lý do đóng lệnh (`Stop Loss`, `Take Profit`, `Signal`, `Closed at end of period`) và phân trang.
   - Kiểm tra bảng phân tách chi phí xác nhận bất biến kế toán `Gross P/L - Total Fee - Total Slippage = Net P/L`.

## 3. Kiểm chứng khả năng mở rộng plugin (`macdStrategy`)

Phần này chứng minh việc thêm `macdStrategy` (`kind: 'macd'`) đáp ứng yêu cầu mở rộng strategy không sửa lõi (QA-01) [[3, Modifiability]](#ref-3) và quy trình thêm plugin trong tài liệu kiến trúc [[4, Quy trình thêm Strategy mới]](#ref-4):

1. Kiểm tra chứng cứ diff đã lưu tại `docs/testing/evidence/strategy-backtest/extensibility-macd.json`:
   - `changedProductionFiles`: chỉ `5` file ở `packages/shared` (schema + export) và `packages/engine/src/strategies/` (`macd.strategy.ts` + `registry.ts` + export).
   - `coreLayersEdited`: `0` file thay đổi ở `backtesting`, `combinations`, `evaluation`, `worker`, `api` và `web`.
2. Chạy lại bộ test chứng minh `macdStrategy` hoạt động xuyên suốt schema, engine (đơn và composite) và worker thread (cần `pnpm db:up` cho test worker):

```bash
pnpm --filter @crypto-force/shared test -- src/schemas/engine.schema.test.ts
pnpm --filter @crypto-force/engine test -- test/macd-extensibility.test.ts
pnpm --filter @crypto-force/worker test -- test/macd-extensibility.test.ts
```

## 4. Tái lập benchmark và đường dẫn bằng chứng

Toàn bộ script benchmark nằm trong `apps/api/perf/strategy-backtest/`. Trước khi chạy, build production cho API và Worker:

```bash
pnpm --filter @crypto-force/api build
pnpm --filter @crypto-force/worker build
```

### Benchmark thông lượng CPU của engine thuần (`engine-benchmark.mjs`)

Chạy benchmark xác định (`seed = 20261202`) trên `50,000` và `100,000` nến qua cả `6` strategy đơn (`ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`, `macd`, `rule_set`) và `composite_3_block` trong persistent worker thread, kèm cold-spawn compiled worker:

```bash
node --import tsx apps/api/perf/strategy-backtest/engine-benchmark.mjs
```

- Bằng chứng đã lưu:
  - `docs/testing/evidence/strategy-backtest/engine-throughput-v1/manifest.json`
  - `docs/testing/evidence/strategy-backtest/engine-throughput-v1/summary.json`

### Benchmark cô lập API và 8 job đồng thời (`isolation-run.mjs`)

Yêu cầu PostgreSQL đang chạy (`pnpm db:up`) và dừng `pnpm dev` nếu có tiến trình khác chiếm cổng `3097` hoặc `3098`. Chạy lệnh `seed` trước để khởi tạo database benchmark (`<POSTGRES_DB>_backtest_perf`) và tạo tài khoản đo trong `node_modules/.cache/strategy-backtest-perf/credentials.json`, sau đó chạy `3` lượt đo độc lập (`r1`–`r3`), so sánh `10 s` Baseline với `8` job `100,800` nến đồng thời cùng `10` API client và kịch bản tiêm lỗi job:

```bash
node apps/api/perf/strategy-backtest/isolation-run.mjs seed
node apps/api/perf/strategy-backtest/isolation-run.mjs run --runs=3
```

- Bằng chứng đã lưu:
  - `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json`
  - `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/` đến `r3/` (gồm `manifest.json`, `baseline.json`, `under-load.json`, `jobs.json`, `fault-isolation.json`, `ws-progress.json`, `api-event-loop.jsonl`, `host-monitor.jsonl`).

Bảng tổng hợp toàn bộ kết quả đo và giới hạn kết luận của benchmark có kiểm soát nằm trong tài liệu mục tiêu kiến thức và CV [[5, Kết quả đo kiểm chứng]](#ref-5).

## References

1. <a id="ref-1"></a>[Strategy Engine, Composite Builder và Strategy Library](../../../../UCs/strategy-engine.md)
2. <a id="ref-2"></a>[Backtest](../../../../UCs/backtest.md)
3. <a id="ref-3"></a>[Quality Attributes](../../../../UCs/quality-attributes.md)
4. <a id="ref-4"></a>[Strategy Engine & Extensibility](../../../../architecture/11-strategy.md)
5. <a id="ref-5"></a>[Mục tiêu Kiến thức và CV cho Strategy và Backtest](cv-goal.md)
