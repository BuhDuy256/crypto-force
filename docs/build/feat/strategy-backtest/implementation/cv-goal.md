# Mục tiêu Kiến thức và CV cho Strategy và Backtest

Đọc file này để biết mục tiêu kiến thức kỹ thuật, câu chuyện giá trị cho CV, các kết quả đo kiểm chứng và câu chữ CV đã xác thực của Strategy và Backtest.

## Định hướng câu chuyện giá trị

Market Data chứng minh năng lực xử lý luồng I/O thời gian thực (WebSocket fan-out, chia sẻ subscription, tự kết nối lại và bù nến thiếu). Strategy và Backtest tập trung vào nửa còn lại của bài toán kỹ thuật trong Project Brief [[1, §24 và §25]](#ref-1) với **3 khía cạnh kiến trúc cốt lõi**:

- **Modifiability & Extensibility:** Tách lõi `packages/engine` thuần tính toán (zero I/O) với Plugin/Registry và 4 lớp độc lập (`Indicator → Strategy/Composite → Trade Simulator → Evaluator`), cho phép thêm strategy mới mà không sửa Backtester, Evaluator, Worker hay API [[1, §6 và §24]](#ref-1).
- **Correctness, Determinism & Reproducibility:** Bảo đảm kết quả tất định, chống look-ahead bias, khóa bất biến kế toán (`Gross P/L - Fee - Slippage = Net P/L`), tính bằng `float64` nhưng lưu `NUMERIC`, và đóng băng **immutable run snapshot** để sửa hoặc xóa strategy trong Library không làm đổi lịch sử run [[1, §21]](#ref-1) [[3, Snapshot cấu hình của run]](#ref-3).
- **CPU Isolation & Async Job Reliability:** Tách tính toán CPU-bound khỏi Express API sang `apps/worker` chạy trong `worker_threads`, kết hợp state machine chặt (`Queued → Running → Completed | Failed | Cancelled`), chặn chạy chồng nhiều backtest thủ công [[3, Khi đã có backtest đang chạy]](#ref-3), cooperative cancellation và phục hồi khi worker dừng đột ngột.

Các bài toán hàng đợi tải cao hàng nghìn job/phút, cache dataset nến dùng chung nhiều worker và bảng xếp hạng Top-K thời gian thực (nơi Redis phát huy giá trị trực tiếp) thuộc phạm vi **Discovery và Continuous Loop**, không gượng ép đưa vào Strategy và Backtest. Ghép các phần lại, dự án chứng minh năng lực thiết kế theo từng bài toán thật trên cả hai trục: **I/O-bound realtime** và **CPU-bound async compute**.

## Đóng góp cho kiến thức kỹ thuật

| Trụ cột kiến thức | Bản chất kỹ thuật cần nắm vững | Cách hiện thực hóa trong Strategy và Backtest | Bằng chứng trong repo |
| --- | --- | --- | --- |
| **Kiến trúc Plugin và Pure Core (OCP)** | Tách lõi nghiệp vụ thuần tính toán (không I/O, không đồng hồ hệ thống, không ngẫu nhiên không kiểm soát) khỏi lớp hạ tầng API, database và queue [[1, §6 và §27]](#ref-1). | `packages/engine` tách 4 lớp: `Indicators`, `Strategies` qua Registry, `Backtester` và `Evaluator`. Thêm `macdStrategy` chỉ cài đặt interface và đăng ký vào Registry, không sửa Backtester, Worker hay API. | `docs/architecture/11-strategy.md` đến `14-evaluation.md`, `packages/engine/src/strategies/macd.strategy.ts` và `docs/testing/evidence/strategy-backtest/extensibility-macd.json`. |
| **Độ đúng của mô phỏng tài chính** | Tránh các lỗi làm sai lệch kết quả backtest: **look-ahead bias** (dùng dữ liệu tương lai tại thời điểm ra quyết định), xử lý sai thứ tự Stop Loss và Take Profit trong cùng cây nến, và sai số cộng dồn dấu phẩy động. | Tại nến `t`, strategy chỉ nhận dữ liệu tới nến `t`. Engine tính bằng `float64` để giữ tốc độ tìm kiếm, còn database lưu giá, phí và P/L bằng kiểu `NUMERIC`. Khóa chặt bất biến kế toán `Gross P/L - Fee - Slippage = Net P/L`. | `packages/engine/test/backtest-golden.test.ts` (7 golden tests) và `packages/engine/test/backtest-properties.test.ts` (2 property-based tests qua 30 seeded regimes). |
| **Thực thi bất đồng bộ và cô lập CPU** | Không chạy tính toán nặng trên event loop của Express hoặc luồng chính của worker để tránh làm chậm API và làm đứt heartbeat hàng đợi. | API xác thực đầu vào, tạo snapshot run, đẩy job vào `pg-boss` và trả phản hồi sớm. `apps/worker` chạy `packages/engine` trong pool `worker_threads` kèm timeout, cooperative cancellation và phục hồi khi worker dừng đột ngột [[1, §12 và §17]](#ref-1). | `apps/worker/src/jobs/`, `apps/worker/src/services/backtest-thread-runner.ts`, `docs/architecture/20-state-machine.md` và `apps/worker/test/backtest-worker.test.ts`. |
| **Khả năng tái lập (Reproducibility)** | Thiết kế dữ liệu sao cho lịch sử thí nghiệm giữ nguyên giá trị kiểm chứng ngay cả khi định nghĩa gốc trong thư viện bị sửa, đổi tên hoặc xóa [[1, §21]](#ref-1) [[3, Snapshot cấu hình của run]](#ref-3). | Mỗi bản ghi `backtest_runs` lưu **immutable snapshot** gồm toàn bộ rules, tham số, phiên bản strategy và cấu hình chạy tại thời điểm kích hoạt. | `docs/architecture/21-database.md`, Drizzle schema trong `apps/api/src/db/schema/` và integration test trong `apps/worker/test/backtest-worker.test.ts`. |
| **Kiểm chứng và tối ưu hiệu năng CPU** | Dùng kiểm thử bất biến để bắt lỗi logic khó thấy và profiling để tìm bottleneck thuật toán trước khi mở rộng sang tìm kiếm nhiều tổ hợp. | Chạy benchmark trên bộ nến cố định có seed, đo thông lượng trong worker thread và so sánh độ trễ API giữa Baseline với 8 job backtest đồng thời. | `apps/api/perf/strategy-backtest/` và bằng chứng JSON trong `docs/testing/evidence/strategy-backtest/`. |

## Các chỉ số, cách đo và giá trị cho CV

> Mức độ giá trị là đánh giá đề xuất cho CV Developer của dự án này. **Rất cao**: chứng minh năng lực tính toán, cô lập tải hoặc độ đúng cốt lõi của hệ thống. **Cao**: chứng minh chất lượng kiến trúc và độ tin cậy vận hành. **Bổ trợ**: làm rõ trải nghiệm người dùng cuối.

| Chỉ số | Mức độ giá trị cho CV | Cách đo | Giá trị thể hiện trong CV |
| --- | --- | --- | --- |
| **Thời gian chạy một backtest và thông lượng nến** | Rất cao | Đo thời gian thực thi p50/p95 (ms) và số nến xử lý mỗi giây trên bộ nến lịch sử cố định (50.000 và 100.000 nến) với cấu hình máy và bộ strategy được ghi rõ. | Năng lực tối ưu thuật toán tính indicator và mô phỏng giao dịch trên CPU |
| **Cô lập CPU và độ ổn định API khi chạy backtest** | Rất cao | Chạy 8 job backtest (100.800 nến/job) qua `pg-boss` và `worker_threads` đồng thời với tải đọc/ghi tới API. Đo API HTTP p95 latency và event-loop lag trước/trong khi chạy backtest. | Khả năng tách tải CPU-bound khỏi đường request chính để giữ API và WebSocket ổn định |
| **Độ đúng mô phỏng và chống look-ahead bias** | Rất cao | Chạy bộ golden tests (so với kết quả tính tay với sai số cho phép đã chốt) và property-based tests kiểm tra tính tất định 100%, không đổi tín hiệu tại nến `t` khi thay đổi mọi nến sau `t`, và cân bằng kế toán P/L. | Kỷ luật kỹ thuật và độ tin cậy của logic tài chính |
| **Chi phí thay đổi khi mở rộng strategy (OCP)** | Cao | Thêm một strategy mới (`macdStrategy` sau bốn strategy ban đầu và `rule_set`) và thống kê số file lõi bị sửa ở Backtester, Combiner, Evaluator, Worker, API và Web. | Khả năng thiết kế kiến trúc mở rộng thực chất, có thể kiểm tra bằng diff |
| **Độ tin cậy vòng đời job (Cancel và Recovery)** | Cao | Kiểm tra tự động việc hủy run đang chạy (cooperative cancellation), ngăn chạy chồng nhiều backtest thủ công cùng lúc [[3, Khi đã có backtest đang chạy]](#ref-3), và phục hồi trạng thái khi worker dừng giữa chừng. | Khả năng xử lý race condition và độ bền vận hành của hệ thống bất đồng bộ |
| **Tính toàn vẹn snapshot lịch sử** | Cao | Chạy integration test sửa nội dung, đổi tên và xóa strategy trong Strategy Library [[2, Sửa một item trong Library]](#ref-2) rồi kiểm tra lại chi tiết và khả năng chạy lại của các run đã lưu. | Tư duy mô hình hóa dữ liệu cho audit và tái lập kết quả |
| **Độ trễ cập nhật tiến trình tới giao diện** | Bổ trợ | Đo thời gian từ khi worker phát sự kiện tiến trình tới khi client nhận sự kiện qua WebSocket `/api/backtests/ws` trong lúc chạy 8 job đồng thời. | Hoàn thiện trải nghiệm theo dõi tác vụ nền theo thời gian thực |

## Kết quả đo kiểm chứng

> **Giới hạn kết luận (benchmark có kiểm soát):** Toàn bộ số liệu dưới đây được đo trên máy cục bộ với bộ nến tổng hợp có seed và kline stub cục bộ (`127.0.0.1:3098`), không phải lưu lượng người dùng production hay độ trễ mạng Binance trực tiếp. Khi so sánh trước và sau tối ưu, bộ nến đầu vào, cấu hình máy và tham số phí/slippage được giữ cố định.

### Môi trường đo và bộ dữ liệu

- **Máy đo:** Windows `10.0.26300` (`x64`), CPU `13th Gen Intel(R) Core(TM) i7-1355U` (`12` logical cores), RAM `16,857,645,056 bytes` (~15,7 GiB), Node.js `v22.23.5`, PostgreSQL `17.10`, `ENGINE_VERSION = 1.1.0`.
- **Bộ dữ liệu thông lượng engine (`docs/testing/evidence/strategy-backtest/engine-throughput-v1/`):** Ghi nhận `2026-12-02T01:29:33.347Z`, git SHA `d44141ae08ed256859ac5b830bcb6d48031d1e3d`. Dữ liệu OHLCV tổng hợp có seed cố định (`seed = 20261202`, `BTCUSDT`, khung `1m`, `basePrice = 50,000`, `capitalUsd = 10,000`, `feePercent = 0.1%`, `slippageBps = 5`). Đo `5` lượt warm-up cộng `20` lượt tính chỉ số cho `50,000` và `100,000` nến trong một persistent worker thread, kèm `5` lượt cold-spawn compiled worker ở `100,000` nến.
- **Bộ dữ liệu cô lập API (`docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json`):** Ghi nhận `2026-12-02T06:12:16.610Z`. Gồm `3` lượt đo độc lập (`r1`–`r3`), chạy bản build production (`apps/api/dist/index.js` và `apps/worker/dist/index.js`, `BACKTEST_WORKER_CONCURRENCY = 8`). Mỗi lượt gồm `10 s` Baseline không có backtest và pha Under Load chạy `8` job đồng thời (`2025-01-01` đến `2025-03-11`, `100,800` nến/job) cùng `10` API client song song (`200 ms` think time mỗi client) và kịch bản tiêm lỗi `1` job.

### Kiểm chứng mở rộng strategy không sửa lõi (`extensibility-macd.json`)

Kiểm chứng yêu cầu thêm strategy mới không sửa lõi (QA-01) [[7, Modifiability]](#ref-7) bằng cách thêm `macdStrategy` (`kind: 'macd'`, ghi nhận `2026-12-02T00:56:30Z`):

| Hạng mục | Kết quả đo |
| --- | --- |
| File production thay đổi (`5` file) | `packages/shared/src/schemas/engine.schema.ts`, `packages/shared/src/index.ts`, `packages/engine/src/strategies/macd.strategy.ts`, `packages/engine/src/strategies/registry.ts`, `packages/engine/src/index.ts` |
| Số file lõi bị sửa theo lớp | `backtesting`: `0`, `combinations`: `0`, `evaluation`: `0`, `worker`: `0`, `api`: `0`, `web`: `0` |
| Khả năng chạy của `macdStrategy` | Chạy trực tiếp trong backtest đơn, composite và worker thread qua `StrategyRegistry` |

### Thông lượng CPU của engine thuần (`engine-throughput-v1`)

Toàn bộ `7/7` strategy ở mốc `100,000` nến đạt yêu cầu thông lượng dưới `1,000 ms` ở p95 (QA-18) [[7, Scalability và Performance]](#ref-7), tất định `100%` và sai số kế toán dưới `1e-6` (`qa18All100kPassed: true`):

| Strategy (`100,000` nến, persistent worker) | Trades | p50 (ms) | p95 (ms) | Nến/giây (p95) | Tất định | `accountingMaxDelta` | Kết quả |
| --- | ---: | ---: | ---: | ---: | :---: | ---: | :---: |
| `ma_crossover` | `2,520` | `439.03` | `598.93` | `166,965` | `true` | `1.46e-11` | Đạt |
| `rsi` | `736` | `368.10` | `415.11` | `240,902` | `true` | `1.46e-10` | Đạt |
| `bollinger_bands` | `2,656` | `343.15` | `506.81` | `197,314` | `true` | `1.64e-11` | Đạt |
| `support_resistance` | `7,560` | `438.50` | `696.88` | `143,497` | `true` | `3.09e-11` | Đạt |
| `macd` | `8,541` | `519.48` | `615.01` | `162,600` | `true` | `2.73e-11` | Đạt |
| `rule_set` | `81` | `552.73` | `689.36` | `145,061` | `true` | `2.73e-12` | Đạt |
| `composite_3_block` | `4,772` | `602.70` | `861.09` | `116,132` | `true` | `4.37e-11` | Đạt |

- Ở mốc `50,000` nến, cả `7/7` strategy đều đạt (`p95Ms` từ `345.22 ms` cho `rsi` đến `405.22 ms` cho `rule_set`, `deterministic: true`, `accountingMaxDelta <= 5.83e-11`).
- Đo riêng chi phí khởi tạo worker mới (cold-spawn compiled worker ở `100,000` nến, `5` lượt): `ma_crossover` đạt p50 `1,667.47 ms` / p95 `1,888.66 ms` (overhead khởi tạo ước tính p50 `1,228.44 ms`); `composite_3_block` đạt p50 `1,748.49 ms` / p95 `1,851.23 ms` (overhead p50 `1,145.79 ms`). Đây là lý do worker dùng thread pool giữ nóng tiến trình.

### Cô lập API: Baseline vs Under Load (`api-isolation-v1`)

Tổng hợp 3 lượt đo (`r1`–`r3`), đạt đồng thời mục tiêu cô lập 8 job đồng thời (QA-19), độ trễ API khi tải backtest (QA-04) và cô lập lỗi job (QA-07) [[7, Scalability và Performance]](#ref-7) [[7, Reliability]](#ref-7) (`qa19Passed: true`, `qa07Passed: true`, `allPassed: true`):

| Chỉ số (`3` lượt `r1`–`r3`) | Baseline (median; min–max) | Under Load 8 job (median; min–max) | Ngưỡng mục tiêu | Kết quả |
| --- | --- | --- | --- | :---: |
| API HTTP p50 (ms) | `29.85` (`28.37`–`30.30`) | `121.70` (`107.43`–`122.34`) | — | — |
| API HTTP p95 (ms) | `102.83` (`100.24`–`112.06`) | `260.08` (`231.23`–`281.35`) | `< 500` (QA-19, QA-04) | Đạt |
| API HTTP p99 (ms) | `136.91` (`134.40`–`214.01`) | `313.39` (`287.70`–`340.50`) | — | — |
| API event-loop lag p95 (ms) | `23.58` (`23.54`–`23.67`) | `34.77` (`34.67`–`35.91`) | `< 50` (QA-19) | Đạt |
| Tổng thời gian 8 job `100,800` nến (ms) | — | `7,588.51` (`7,525.64`–`9,949.11`) | `<= 15,000` (QA-19) | Đạt |
| Job lỗi / lệch kết quả / HTTP 5xx | — | `0` / `0` / `0` trên cả `3/3` lượt (`8/8` job hoàn tất) | `0` (QA-19) | Đạt |
| Cô lập lỗi job (`qa07Passed`) | — | `true` trên `3/3` lượt | `0` job khác lỗi (QA-07) | Đạt |
| CPU tiến trình (median) | — | API `74.96%`, Worker `139.28%`, Driver `1.54%` (`driverSaturated: false`) | Driver không bão hòa | Đạt |
| RAM cực đại (min–max) | — | API `144.66`–`179.20 MB`, Worker `1,194.55`–`1,276.94 MB` | — | — |

### Độ trễ cập nhật tiến trình WebSocket

- Trong 3 lượt đo Under Load 8 job đồng thời (`api-isolation-v1/summary.json`), độ trễ phát sự kiện tiến trình qua `/api/backtests/ws` (`wsProgressLagP95Ms`) đạt median `599 ms` (`min 581 ms`, `max 1,029 ms`).
- Độ trễ sự kiện kết thúc (`wsTerminalLagP95Ms`) ghi nhận trên từng lượt: `r1 = 2,152 ms`, `r2 = 1,508 ms`, `r3 = 1,869 ms` (median `1,869 ms`), bao gồm bước commit trades và series vào PostgreSQL trước khi phát thông báo hoàn tất.

### Phạm vi kiểm thử tự động đã chạy lại khi đóng Phase 6

Tổng số kiểm thử tự động chạy trực tiếp trong phạm vi Strategy và Backtest là **`211` tests passed, `4` tests skipped** (`39 + 35 + 137` passed):

| Lệnh chạy | Kết quả | Chi tiết phạm vi và loại trừ |
| --- | --- | --- |
| `pnpm --filter @crypto-force/engine test` | `6` files, `39` passed, `0` skipped | `indicators.test.ts` (`5`), `strategies-and-composite.test.ts` (`8`), `backtest-golden.test.ts` (`7` golden tests), `macd-extensibility.test.ts` (`7`), `rule-set.test.ts` (`10`), `backtest-properties.test.ts` (`2` property-based tests qua `30` seeded regimes). |
| `pnpm --filter @crypto-force/worker test` | `5` files, `35` passed, `0` skipped | `chart-series.test.ts` (`2`), `candle-loader.test.ts` (`13`), `macd-extensibility.test.ts` (`2`), `backtest-thread-runner.test.ts` (`9`), `backtest-worker.test.ts` (`9`). |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/` | `10` files passed, `1` file skipped; `137` passed, `4` skipped (`141` total) | `4` test bị skip thuộc `river-strategy-extractor.live.test.ts` (yêu cầu `RIVER_LIVE_TEST=true`). Loại trừ khỏi lệnh này: `apps/api/test/auth/`, `apps/api/test/market-data/`, `packages/shared`, `apps/web` (component và Playwright E2E) và các test `node:test` trong `apps/api/perf/`. |

## Mẫu dòng trong CV

Áp dụng nguyên tắc viết bullet ngắn gọn, ưu tiên kết quả và cơ chế tạo ra kết quả (Action → Context → End result) trong khoảng 1–2 dòng [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6). Dự án Crypto Force trên CV chỉ nên chọn tổng cộng 3–4 bullet, trong đó Strategy và Backtest đóng góp **1–2 bullet** tập trung vào hiệu năng tính toán bất đồng bộ và kiến trúc mở rộng. Các con số dưới đây khớp trực tiếp với bằng chứng đo trong `docs/testing/evidence/strategy-backtest/` (benchmark cục bộ có kiểm soát):

- **CPU isolation và compute performance:** Built a deterministic, zero-I/O backtesting engine and async `pg-boss` + `worker_threads` execution pipeline with cooperative cancellation, processing `100,000` historical candles per run in `415–861 ms` (p95 across 7 strategies) while keeping API HTTP p95 at `260.08 ms` and event-loop lag p95 at `34.77 ms` under `8` concurrent `100,800`-candle jobs (3-run median).
- **Extensibility và correctness:** Architected a plugin-based strategy and trade-simulation engine with immutable run snapshots and zero look-ahead bias guarantees, enabling a new `macdStrategy` plugin to run across single, composite, and worker-thread backtests with `0` edits to core backtesting, worker, API, or web layers, verified by `39` engine tests (`7` golden tests and `2` property-based suites across `30` seeded regimes).
- **Async lifecycle và full-stack integration:** Engineered an end-to-end backtest workflow with versioned strategy snapshots, cooperative job cancellation, real-time WebSocket progress streaming (`599 ms` median p95 progress lag under 8-job load), and interactive Lightweight Charts equity/drawdown visualization, backed by `35` worker tests and `137` API Strategy & Backtest tests.

## Giá trị ngoài chỉ số (Câu chuyện kiến trúc khi phỏng vấn)

| Chủ đề phỏng vấn | Lập luận kỹ thuật và trade-off có thể trình bày | Bằng chứng nên chuẩn bị |
| --- | --- | --- |
| **Vì sao chọn `pg-boss` trên PostgreSQL thay vì thêm Redis và BullMQ ngay** | Giảm số thành phần hạ tầng cần vận hành, đồng bộ vòng đời dữ liệu giữa bảng `backtest_runs` và hàng đợi job trên cùng PostgreSQL; chỉ chuyển sang BullMQ khi đo được `pg-boss` là bottleneck. | ADR trong `docs/architecture/30-decisions.md` kèm điều kiện xem xét lại. |
| **Vì sao tách `packages/engine` không có I/O** | Cho phép chạy kiểm thử logic trong vài trăm mili-giây không cần database, chạy an toàn bên trong `worker_threads`, và tái sử dụng nguyên khối cho Backtest, Discovery và Realtime Signals [[1, §24]](#ref-1). | Sơ đồ phụ thuộc workspace, quy tắc ESLint boundary và `39` engine tests. |
| **Vì sao tính bằng `float64` nhưng lưu `NUMERIC`** | Cân bằng giữa tốc độ CPU khi quét nhiều tổ hợp chiến lược và độ chính xác lưu trữ tài chính; kiểm soát sai số làm tròn ở ranh giới hiển thị và bằng các bất biến kế toán (`accountingMaxDelta <= 1.46e-10` trên 100.000 nến). | ADR, schema Drizzle kiểu `NUMERIC` và `engine-throughput-v1/summary.json`. |
| **Vì sao lưu Immutable Snapshot thay vì chỉ giữ khóa ngoại tới Strategy** | Sửa hoặc xóa strategy trong Library không làm thay đổi lịch sử kết quả backtest; giao diện chỉ rõ phiên bản strategy đã dùng tại thời điểm chạy [[1, §21]](#ref-1) [[3, Snapshot cấu hình của run]](#ref-3). | ERD trong `docs/architecture/21-database.md` và integration test tái lập run sau khi sửa/xóa strategy. |
| **Xử lý race condition ở vòng đời job** | Giải thích cách xử lý khi người dùng bấm Cancel đúng lúc job sắp hoàn tất, bấm "Cancel it and run the new one", hoặc worker dừng đột ngột khi đang giữ job. | State diagram trong `docs/architecture/20-state-machine.md` và `apps/worker/test/backtest-worker.test.ts`. |

## References

1. <a id="ref-1"></a>[Project Brief](../../../../UCs/sources/project-brief.md)
2. <a id="ref-2"></a>[Strategy Engine và Strategy library](../../../../design/prototype/docs/requirements/strategy-engine.md)
3. <a id="ref-3"></a>[Backtest](../../../../design/prototype/docs/requirements/backtest.md)
4. <a id="ref-4"></a>[Action-Oriented Accomplishment Statements](https://careerdevelopment.princeton.edu/resume-guide/action-oriented-accomplishment-statements)
5. <a id="ref-5"></a>[Accomplishment Statements](https://www.scu.edu/careercenter/toolkit/resumes/accomplishment-statements/)
6. <a id="ref-6"></a>[Resume Educational Videos — 4 Tips to Writing Strong Bullets](https://cdn.cdo.mit.edu/wp-content/uploads/sites/67/2020/05/Resume-Educational-Videos-2018-Slides.pdf)
7. <a id="ref-7"></a>[Quality Attributes](../../../../UCs/quality-attributes.md)
