# Hướng dẫn Demo Discovery, Leaderboard và Continuous Loop

Đọc file này để chạy demo Discovery, xem proof mở rộng generator và tái lập các phép đo đã lưu.

Phase 6 chưa đóng. Latency artifact chưa đạt và scaling/isolation còn gate mở.
Kết quả cùng giới hạn nằm trong mục tiêu CV [[1]](#ref-1).

## 1. Chuẩn bị và khởi động local

Tạo `.env` từ `.env.example` khi chưa có cấu hình local.
Dùng Node.js `>=22.22` và pnpm theo `packageManager` của repo.
Frontend cần `VITE_API_MOCKING=false` để gọi API thật [[2]](#ref-2).

Chạy từ repository root:

```powershell
pnpm install
pnpm db:up
pnpm db:migrate
pnpm --filter @crypto-force/engine build
pnpm dev
```

Mở `http://localhost:5173` và đăng nhập.
Web, API và Worker cần cùng cấu hình database.
Search thật tải dữ liệu qua backend MarketDataProvider.
Local kline stub chỉ thuộc môi trường benchmark/E2E, không phải nguồn mặc định của demo dev [[2]](#ref-2) [[3]](#ref-3).

## 2. Demo giao diện `/discovery`

Thực hiện flow theo hành vi Discovery [[4]](#ref-4).

1. Mở `/discovery`. Chọn **Random** hoặc **Domain-guided** trong Search settings.
2. Chọn pair, timeframe, khoảng ngày và cấu hình đánh giá.
3. Chọn các strategy blocks và parameter grids. Xem search-space preview trước khi Start.
4. Bật giới hạn candidates, thời gian hoặc stagnant rounds. Không demo một vòng lặp không giới hạn.
5. Mở Composite Builder từ Discovery. Kiểm tra các blocks, vote method và weights trước khi quay lại cấu hình Search.
6. Start phiên. Quan sát status, evaluated count, failed count, active duration và candidate đứng đầu.
7. Pause và chờ trạng thái ổn định. Resume để tiếp tục phiên. Stop để kết thúc và giữ kết quả đã nhận.
8. Xem Top-K Leaderboard. Đổi sorting rồi mở candidate detail.
9. Save candidate vào Strategy Library. Mở Library để xem bản sao đã lưu.
10. Chọn **Re-test**. Kiểm tra `/backtest` nhận đúng definition và evaluation settings.
11. Chỉ tạo manual Backtest khi người dùng chọn chạy. Search và Re-test handoff không tự tạo manual run.

Không tuyên bố candidate đứng đầu bảo đảm lợi nhuận thật [[4]](#ref-4).
Re-test giữ definition snapshot. Library link dùng item phù hợp khi có, kèm thông tin version drift nếu cần [[3]](#ref-3).

Chạy hai browser specs bằng config Discovery riêng:

```powershell
pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-flow.spec.ts --workers=1
pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-access.spec.ts --workers=1
```

Chạy từng spec riêng. Config khởi động server cô lập ở port `5188` với database suffix `_e2e_discovery`.
Specs dùng Web, API, Worker và PostgreSQL thật cùng local candle stub [[5]](#ref-5).
Không chạy toàn bộ `pnpm test:e2e` cho walkthrough này.

## 3. Demo proof mở rộng generator

Proof thêm `StratifiedGenerator` nhưng không sửa các consumer lõi (QA-02, QA-20) [[6]](#ref-6).
Xem production diff của proof:

```powershell
git show 001685b -- packages/engine/src/search/stratified-generator.ts packages/engine/src/index.ts
git diff 001685b^ 001685b -- packages/engine/src/backtesting packages/engine/src/combinations packages/engine/src/evaluation apps/worker/src apps/api/src apps/web/app
```

Lệnh thứ hai không có diff của proof.
Kiểm tra lại contract bằng compiled artifact và PostgreSQL:

```powershell
pnpm --filter @crypto-force/engine build
pnpm --filter @crypto-force/engine exec vitest run test/generator-extensibility.test.ts
pnpm db:up
pnpm --filter @crypto-force/api exec vitest run test/search/generator-extensibility.test.ts
```

Proof truyền candidates vào backtest, artifact, Worker ledger và API Top-K hiện có.
UI vẫn chỉ có Random và Domain-guided. Không demo Stratified như một lựa chọn SearchMethod mới [[6]](#ref-6).

## 4. Tái lập benchmark và đọc evidence

Đọc manifest và summary trước khi chạy lại.
Các commands bên dưới ghi vào thư mục evidence hiện có. Giữ riêng evidence cũ nếu cần so sánh [[7]](#ref-7) [[8]](#ref-8).
Không build hoặc sửa production code trong khi đang đo.
Không chạy nhiều phép đo cùng lúc trên host này.

```powershell
pnpm db:up
pnpm --filter @crypto-force/engine build
pnpm --filter @crypto-force/api build
pnpm --filter @crypto-force/worker build
node apps/api/perf/discovery/artifact-benchmark.mjs
node apps/api/perf/discovery/scaling-harness.mjs --tiers=1,2,4,8 --candidates-per-tier=64
```

Artifact benchmark đo 100.000 nến mỗi profile và báo riêng 3-block/4-block.
Retained run có latency gate fail. Không dùng một profile pass để thay kết luận toàn bộ run [[7]](#ref-7).
Scaling dùng ports `3014`/`3114` và database suffix `_perf_discovery`.
Retained attempts còn runtime/control blockers. Queue migration được hoãn vì evidence chưa đủ (ADR-030) [[8]](#ref-8) [[9]](#ref-9).

Convergence runner là phép đo riêng, không phải Playwright spec:

```powershell
pnpm --filter @crypto-force/engine build
pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts
```

Runner đo acceptance freshness, multi-tab control convergence và Worker kill/recovery.
Retained Phase 5 summary ghi pass. Task 45 không chạy lại phép đo này [[10]](#ref-10).

| Evidence | Nội dung |
| --- | --- |
| `docs/testing/evidence/discovery/extensibility-generator.json` | Generator proof và diff scope |
| `docs/testing/evidence/discovery/artifact-throughput-v1/` | Manifest, 280 raw samples và latency gate |
| `docs/testing/evidence/discovery/scaling-and-isolation-v1/` | Các attempts, partial metrics, runtime failures và diagnostics |
| `docs/testing/evidence/discovery/phase-5-convergence/` | Freshness, control convergence và recovery |
| `docs/testing/evidence/discovery/phase-5-e2e/` | Browser captures cho Search → Backtest |

## References

1. <a id="ref-1"></a>[Mục tiêu Kiến thức và CV cho Discovery, Leaderboard và Continuous Loop](cv-goal.md)
2. <a id="ref-2"></a>[Project instructions](../../../../../AGENTS.md)
3. <a id="ref-3"></a>[Strategy Search & Continuous Loop](../../../../architecture/15-search.md)
4. <a id="ref-4"></a>[Discovery](../../../../UCs/discovery.md)
5. <a id="ref-5"></a>[Discovery Playwright configuration](../../../../../apps/web/playwright.discovery.config.ts)
6. <a id="ref-6"></a>[Generator extensibility evidence](../../../../testing/evidence/discovery/extensibility-generator.json)
7. <a id="ref-7"></a>[Task 42: Search Artifact Throughput Benchmark](reports/task-42-artifact-throughput-benchmark.md)
8. <a id="ref-8"></a>[Task 44: Scaling Benchmark and Queue Decision](reports/task-44-run-scaling-benchmark-and-queue-decision.md)
9. <a id="ref-9"></a>[Architecture Decisions](../../../../architecture/30-decisions.md#adr-030-giữ-pg-boss-khi-bằng-chứng-search-chưa-đủ-để-chọn-queue-thay-thế)
10. <a id="ref-10"></a>[Phase 5 convergence summary](../../../../testing/evidence/discovery/phase-5-convergence/summary.json)
