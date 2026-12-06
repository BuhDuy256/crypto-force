# Mục tiêu Kiến thức và CV cho Discovery, Leaderboard và Continuous Loop

Đọc file này để biết kết quả kiểm chứng, giới hạn bằng chứng và mẫu dòng CV cho Discovery, Leaderboard và Continuous Loop.

## Kết quả đo kiểm chứng

Generator proof và latency artifact v2 đã đạt. Scaling/isolation đang chờ kết quả cuối [[1]](#ref-1).
Các phép đo dùng một host Windows, nến synthetic tất định và local kline stub.
Batch có giới hạn, không phải production traffic hoặc phiên đủ 10.000 candidates [[2]](#ref-2) [[3]](#ref-3).

| Môi trường | Giá trị ghi trong manifest |
| --- | --- |
| OS | Windows `10.0.26300`, x64 |
| CPU | `13th Gen Intel(R) Core(TM) i7-1355U`, 12 logical cores |
| RAM | `16857645056` bytes |
| Runtime | Node `v22.23.5`, pnpm `12.25.1` |
| PostgreSQL của scaling | `17.10` |
| Dataset artifact | `100000` nến đóng, `BTCUSDT`, `1m`, seed `20261206` |
| Iterations artifact | 5 warm-up và 20 measured iterations mỗi profile |
| Batch scaling | 64 candidates mỗi tier, concurrency 1/2/4/8, tối đa 4 accounts |

Nguồn môi trường và cấu hình nằm trong manifests [[2]](#ref-2) [[3]](#ref-3).
Máy có công việc chạy đồng thời. Benchmark không tách được ảnh hưởng của scheduler hoặc thermal throttling.

### Mở rộng generator

`StratifiedGenerator` chạy qua backtest, compiled artifact, Worker ledger và API Top-K hiện có.
Thay đổi production của proof chỉ có generator mới và public export.
Không sửa backtesting, combinations, evaluation, Worker evaluate handler, API ranking hoặc Web (QA-02, QA-20) [[4]](#ref-4).
Proof không thêm generator thứ ba vào UI hoặc runtime `SearchMethod`.
Nó truyền candidates vào consumer hiện có, không chứng minh runtime replay của method mới [[4]](#ref-4).

### Throughput Search artifact

Benchmark giữ 280 measured samples trên 14 profiles. Mỗi profile có kết quả tất định và không có evaluation failure.
Artifact digest không đổi trong lần đo [[5]](#ref-5).

| Profile | Blocks | p50 ms | p95 ms |
| --- | --- | --- | --- |
| ma_crossover | 1 | 138.9106999999999 | 327.53999999999996 |
| rsi | 1 | 105.79880000000048 | 292.65639999999985 |
| bollinger_bands | 1 | 122.70589999999902 | 214.09590000000026 |
| support_resistance | 1 | 139.84979999999996 | 226.09189999999944 |
| random_2_majority | 2 | 208.04620000000068 | 304.0154000000002 |
| random_2_weighted | 2 | 311.78190000000177 | 521.659599999999 |
| random_3_majority | 3 | 285.4047999999966 | 481.4997000000003 |
| random_3_weighted | 3 | 238.27210000000196 | 529.5285000000003 |
| domain_guided_3_majority | 3 | 220.59420000000682 | 337.0601999999999 |
| domain_guided_3_weighted | 3 | 359.36989999999787 | 659.3172999999952 |
| random_4_majority | 4 | 322.27290000001085 | 511.3436000000074 |
| random_4_weighted | 4 | 208.85779999999795 | 330.1843999999983 |
| domain_guided_4_majority | 4 | 313.75560000000405 | 620.3255000000063 |
| domain_guided_4_weighted | 4 | 275.9621000000043 | 449.3677000000025 |

Các giá trị giữ nguyên precision trong summary [[5]](#ref-5).
Cả mười profiles tối đa ba blocks đạt ngưỡng latency (QA-18).
p95 lớn nhất của nhóm này là `659.3172999999952 ms`.
Lần v1 không đạt được giữ nguyên để đối chiếu, không bị thay bằng một kết quả pass.
Bốn-block được báo riêng, không áp ngưỡng ba-block (QA-22).
Timer bao quanh evaluation trong một persistent thread, loại startup, import và message transport [[2]](#ref-2).

### Scaling, API isolation và queue

| Tier | Attempt | Candidates | Wall ms | Candidates/phút | Speedup | Scaling factor |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | attempt-2 | 64 | 99574 | 38.56428384919758 | 1 | 1 |
| 2 | attempt-2 | 64 | 52283 | 73.44643574393206 | 1.9045196335328882 | 1.0501335690039568 |
| 4 | attempt-2 | Incomplete | Không đủ batch | Chưa đo | Chưa đo | Chưa đo |
| 8 | attempt-5 | 64 | 221622 | 17.326799685951755 | Không so khác attempt | Không so khác attempt |

Tier 2 đạt scaling factor của batch đã đo (QA-03). Không có kết luận đạt toàn bộ bốn tiers.
Tier 4 ngừng heartbeat và kẹt tiến độ. Tier 8 đủ candidate prefix nhưng Pause drain timeout [[6]](#ref-6).

- 348 detail reads hợp lệ có p95 `249.0451999999932 ms`, không lỗi.
- 348 Leaderboard responses HTTP `400` do fixture thiếu query parameters được giữ riêng.
- Năm trong tám control acknowledgements có p95 `587.7073999999993 ms`.
- Control sequence chưa hoàn tất. Không tuyên bố API isolation pass (QA-21).
- Ledger cuối có zero duplicate sequences và zero candidate ownership violations.
- Cross-account HTTP denial checks chưa hoàn tất. Integrity và observability toàn workload chưa được chứng minh (QA-08, QA-22).

Các số liệu partial và từng attempt nằm trong summary [[6]](#ref-6).
`queueDecision: null`. Coordination ratio chứa backlog, snapshot loading, scheduling và acceptance delay.
Ratio này không xác định chi phí riêng của pg-boss.
Quyết định queue giữ hạ tầng hiện tại trong khi chờ evidence hợp lệ, không phải policy pass (ADR-030) [[7]](#ref-7).
Không có phép đo Redis để so sánh.

### Hội tụ và recovery Phase 5

Retained summary ghi `passed: true` với 100 acceptance samples và 40 control samples [[8]](#ref-8).

| Kết quả | Giá trị |
| --- | --- |
| Acceptance freshness p95 upper bound (QA-23) | `1661.42919921875 ms` |
| Control convergence p95 upper bound (QA-25) | `1048.945068359375 ms` |
| Recovery sau Worker kill (QA-24) | `24511 ms` |
| Rollbacks | `0` |
| Terminal ledger changes | `0` |
| Recovery duplicate count | `0` |
| Snapshot trước/sau recovery | Giữ cùng ID |

Đây là phép đo Phase 5 được giữ lại, không phải convergence rerun trong Task 45.
Nó không thay thế benchmark tải nhiều accounts của Phase 6.

## Phạm vi kiểm thử tự động

| Phạm vi Discovery | Files | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- |
| Shared schemas | 2 | 28 | 0 | 0 |
| Engine Search | 7 | 52 | 0 | 0 |
| API Search | 13 | 89 | 0 | 0 |
| Worker Search | 15 | 114 | 0 | 0 |
| Web Discovery | 5 | 34 | 0 | 0 |
| Benchmark helpers | 2 | 11 | 0 | 0 |
| Browser flow/access | 2 | 2 | 0 | 0 |

Tổng: `28 + 52 + 89 + 114 + 34 + 11 + 2 = 330` unique cases pass. Không fail hoặc skip trong lượt cuối.
API count gồm một test observability có sẵn chưa commit khi chạy.
Không cộng Auth, Realtime, Strategy, Market Data hoặc các test engine ngoài Search.

Phạm vi, command, retries và phần chưa kiểm nằm trong report Task 45 [[1]](#ref-1).
Không cộng test ngoài Discovery hoặc số lần retry thành test cases mới.

## Mẫu dòng trong CV

- Added a deterministic strategy generator without edits to backtesting, evaluation, Worker execution, API ranking, or Web consumers.
- Measured 14 Search profiles on 100,000 candles with 280 deterministic samples and a maximum three-block p95 of 659.3172999999952 ms.

Hai mẫu chỉ nêu kết quả có evidence [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6).
Không dùng câu chữ tuyên bố production throughput, đầy đủ API isolation hoặc Redis nhanh hơn.

## References

1. <a id="ref-1"></a>[Task 45: CV Evidence, Demo Guide, and Exit Status](reports/task-45-cv-evidence-demo-guide-and-exit.md)
2. <a id="ref-2"></a>[Search artifact throughput manifest](../../../../testing/evidence/discovery/artifact-throughput-v2/manifest.json)
3. <a id="ref-3"></a>[Scaling and isolation manifest](../../../../testing/evidence/discovery/scaling-and-isolation-v1/manifest.json)
4. <a id="ref-4"></a>[Generator extensibility evidence](../../../../testing/evidence/discovery/extensibility-generator.json)
5. <a id="ref-5"></a>[Search artifact throughput summary](../../../../testing/evidence/discovery/artifact-throughput-v2/summary.json)
6. <a id="ref-6"></a>[Scaling and isolation summary](../../../../testing/evidence/discovery/scaling-and-isolation-v1/summary.json)
7. <a id="ref-7"></a>[Architecture Decisions](../../../../architecture/30-decisions.md#adr-030-giữ-pg-boss-khi-bằng-chứng-search-chưa-đủ-để-chọn-queue-thay-thế)
8. <a id="ref-8"></a>[Phase 5 convergence summary](../../../../testing/evidence/discovery/phase-5-convergence/summary.json)
