# Vì sao packages/engine phải thuần, không I/O, tất định và xử lý float64 so với NUMERIC như thế nào?

Đọc file này để biết vì sao `packages/engine` giữ thuần, không I/O và tất định, cách engine tính bằng `float64` trong khi PostgreSQL lưu `NUMERIC`, và những giới hạn còn lại của implementation hiện tại.

## Tóm tắt

- `packages/engine` chỉ phụ thuộc `@crypto-force/shared`; rule ESLint chặn `process`, `fetch`, `node:*`, `fs`, Express, React, `pg`, `pg-boss`, Drizzle và `ws` trong `packages/engine/src/**/*.ts`, nên cùng một package chạy được trong `worker_threads`, process API và bundle Search mà không kéo theo hạ tầng [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).
- Engine tất định vì không đọc đồng hồ, biến môi trường hay random không seed; Search dùng generator seed cố định và replay từ snapshot đã lưu, còn backtest gắn `ENGINE_VERSION` vào output để biết thuật toán nào đã tạo kết quả [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6) [[7]](#ref-7).
- Trong engine mọi phép tính dùng `number` (`float64`) để giữ thông lượng vòng lặp 100.000 nến và không gian tìm kiếm; PostgreSQL lưu giá, phí, slippage, P/L và tỷ số bằng `numeric` không giới hạn scale, còn API/UI chỉ đổi qua lại bằng `Number(...)` ở biên [[5]](#ref-5) [[8]](#ref-8) [[7]](#ref-7) [[9]](#ref-9) [[10]](#ref-10).
- Đánh đổi hiện tại: `NUMERIC` không khôi phục phần thập phân đã bị float64 làm tròn, `ENGINE_VERSION` phải tăng tay, `runBacktest` parse Zod toàn bộ output mỗi lần chạy, và `warmupCount` trong validate/progress lệch `tradingStartIndex` khi indicator warm-up dài hơn cấu hình [[7]](#ref-7) [[9]](#ref-9) [[11]](#ref-11) [[10]](#ref-10) [[12]](#ref-12) [[13]](#ref-13) [[14]](#ref-14) [[15]](#ref-15).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Cách ngây thơ thứ nhất là để engine tự gọi `fetch`, đọc biến môi trường hoặc import driver database. Khi đó, một backtest muốn lấy nến hay tin tức sẽ phụ thuộc mạng và cấu hình của process đang chạy. Worker thread không còn là cùng một hàm thuần với cùng input, kết quả replay trên máy khác hoặc ở thời điểm khác có thể khác. (Ví dụ giả định) Một Search snapshot chạy lại sau một tháng lấy danh sách tin theo `Date.now()` thay vì snapshot news đã lưu sẽ tạo chuỗi tín hiệu khác dù cùng `engine_version` và cùng nến. Ngoài ra, bundle Search chạy trong môi trường tối giản sẽ kéo theo module Node không tồn tại.

Cách ngây thơ thứ hai là dùng số thập phân chính xác như `decimal.js` trong toàn bộ vòng lặp engine, hoặc ngược lại, dùng `float` nhưng làm tròn từng bước để "cho sạch". Lựa chọn thứ nhất làm chậm vòng lặp trên 100.000 nến và hàng nghìn candidate Search; lựa chọn thứ hai phá bất biến kế toán vì `fee + slippage + net` không còn khép kín sau mỗi lần làm tròn. Quyết định thứ tự khớp lệnh và kế toán `float64` (ADR-013) đã loại phương án thư viện số thập phân và chọn `float64` kèm test tolerance [[5]](#ref-5) [[16]](#ref-16). (Ví dụ giả định) Nếu làm tròn phí vào lệnh ở 2 chữ số rồi mới cộng dồn 10.000 lệnh, chênh lệch giữa `initialCapital + sum(netPnl)` và `finalEquityUsd` có thể lớn hơn ngưỡng `1e-6` mà test property đang kiểm [[17]](#ref-17).

Cách ngây thơ thứ ba là coi `NUMERIC` trong PostgreSQL như nơi tính toán chính xác bù cho mọi sai số. `NUMERIC` chỉ lưu đúng chuỗi thập phân mà API truyền vào; nó không biến một số `float64` đã cộng dồn lệch thành số thập phân đúng của phép tính ban đầu. Muốn khôi phục độ chính xác thập phân thì phải tính bằng số thập phân từ đầu, tức là quay lại cái giá thông lượng của engine.

## 2. Cơ chế xử lý trong Crypto Force

`runBacktest(input, options?)` là cửa vào thuần túy của engine [[7]](#ref-7). Hàm kiểm tra `config` bằng `engineBacktestConfigSchema`, tra plugin theo `strategy.kind` trong `StrategyRegistry` (mặc định là `defaultStrategyRegistry`), cho plugin tự kiểm định nghĩa bằng `definitionSchema`, gọi `validateCandles`, sinh tín hiệu và tín hiệu thoát, rồi chuyển sang `simulateTrades` và `evaluateBacktest`. Kết quả cuối được `engineBacktestOutputSchema.parse` kiểm lại trước khi trả về [[7]](#ref-7) [[18]](#ref-18) [[11]](#ref-11) [[9]](#ref-9) [[10]](#ref-10).

```mermaid
flowchart LR
    C["Nến OHLCV và cấu hình"] --> V["Kiểm tra nến và tham số"]
    S["Định nghĩa strategy đã chuẩn hóa"] --> R["StrategyRegistry"]
    R --> G["Sinh tín hiệu và tín hiệu thoát"]
    V --> SIM["Mô phỏng lệnh bằng float64"]
    G --> SIM
    SIM --> EV["Tính chỉ số và điểm bằng float64"]
    EV --> OUT["Kết quả kèm ENGINE_VERSION"]
    OUT --> DB["Worker ghi PostgreSQL NUMERIC"]
    OUT --> ART["Bundle Search dùng lại cùng engine"]
```

Ranh giới "thuần" được ép bằng cấu hình ESLint cho `packages/engine/src/**/*.ts`: `no-restricted-globals` cấm `process` và `fetch`; `no-restricted-imports` cấm `node:*`, `fs`, `path`, `http`, `https`, `net`, `child_process` và các thư viện hạ tầng/UI như `express`, `react`, `pg`, `pg-boss`, `drizzle-orm`, `ws` [[1]](#ref-1). `packages/engine/package.json` chỉ khai báo dependency `@crypto-force/shared`; package export entry TypeScript `./src/index.ts` cho API/Worker và một artifact `./dist/search-engine-artifact.mjs` được build bằng esbuild cho Search [[2]](#ref-2) [[19]](#ref-19).

Tính tất định đến từ ba quy ước. Thứ nhất, engine không gọi `Date.now`, `Math.random` hay `performance` trong source; thời gian chỉ xuất hiện dưới dạng `openTime` do input truyền vào. Thứ hai, Search dùng `RandomGenerator` bọc `createSeededGenerator(space, seed, id, version)` nên cùng seed và version sinh cùng chuỗi candidate [[6]](#ref-6). Thứ ba, mọi kết quả backtest mang `ENGINE_VERSION = '1.1.0'`; phiên bản này tăng khi công thức chỉ báo, thứ tự khớp lệnh hoặc công thức đánh giá đổi, và golden test kiểm giá trị hiện tại [[16]](#ref-16) [[7]](#ref-7) [[15]](#ref-15). Test property `backtest-properties.test.ts` kiểm thêm rằng sửa nến tương lai không đổi tín hiệu trong quá khứ và các bất biến kế toán giữ trong tolerance [[17]](#ref-17).

Ở tầng gọi, `apps/worker` chạy `runBacktest` trong `worker_threads` và truyền `onProgress`/`shouldCancel`; thread chỉ nhận dữ liệu đã được worker tải sẵn và trả kết quả JSON-serializable về main thread [[3]](#ref-3). Process API dùng lại các hàm/hằng thuần như `ENGINE_VERSION`, `canonicalSearchIdentity`, `searchCandidateRules` hoặc `searchActiveMs` mà không tự chạy mô phỏng backtest; Web hiện chưa import engine. Bundle Search đóng gói riêng để artifact có digest và `engine_version` lưu trong `search_engine_artifacts`/`search_snapshots` [[20]](#ref-20) [[2]](#ref-2) [[19]](#ref-19).

Về số học, `simulateTrades` tính `feeRate = feePercent / 100`, `slippageRate = slippageBps / 10_000`, rồi dùng các công thức `float64`:

- Vào lệnh: `entryFee = equity * feeRate`, `entryNotional = equity - entryFee`, `quantity = entryNotional / entryPrice`, `entrySlippage = quantity * |entryPrice - rawEntryPrice|`.
- Ra lệnh: `exitFee = max(0, quantity * exitPrice) * feeRate`, `exitSlippage = quantity * |exitPrice - rawExitPrice|`, `grossPnl = quantity * sign * (rawExitPrice - rawEntryPrice)`, `netPnl = grossPnl - fee - slippage`.
- `evaluateBacktest` cộng dồn từ danh sách trade và đường equity, trả `number | null` cho tỷ số có mẫu bằng 0, rồi tính `score` bằng `0.4 * returnScore + 0.4 * drawdownScore + 0.2 * winRateScore` làm tròn 1 chữ số [[9]](#ref-9) [[10]](#ref-10) [[8]](#ref-8).

Biên engine ↔ PostgreSQL nằm ở `backtest_runs`, `backtest_trades`, `backtest_run_series`: các cột tiền tệ, phần trăm và tỷ số dùng `numeric()` không giới hạn scale [[12]](#ref-12). Worker truyền thẳng `engine.summary` và `engine.trades` dưới dạng tham số/JSON vào câu lệnh SQL rồi PostgreSQL ép sang `numeric` [[13]](#ref-13); API đọc lại bằng `Number(...)` khi map sang contract HTTP và chỉ làm tròn khi hiển thị [[14]](#ref-14). Vì vậy `float64` quyết định giá trị, còn `numeric` giữ nguyên giá trị thập phân của số `float64` đó.

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Cái giá chính của thiết kế hiện tại là bốn thứ đi kèm nhau: (1) test phải dùng tolerance thay vì so tuyệt đối; (2) engine phải validate output bằng Zod sau mỗi lần chạy; (3) `ENGINE_VERSION` là kỷ luật thủ công; và (4) caller phải tự lo mọi I/O (nến, tin tức, thông báo hoàn tất) thay cho engine. Dưới đây là các điểm đã kiểm trực tiếp trong code.

1. **`ENGINE_VERSION` không được tự động ràng buộc với thay đổi công thức.** Hằng số `'1.1.0'` nằm cứng trong `run-backtest.ts` [[7]](#ref-7); quyết định quy ước phiên bản engine (ADR-014) ban đầu ghi `'1.0.0'`, sau đó quyết định bổ sung bước tín hiệu thoát riêng (ADR-020) nâng lên `'1.1.0'` [[16]](#ref-16). Golden test chỉ khẳng định output là `'1.1.0'` [[15]](#ref-15); không có check tự động nào buộc tăng version khi đổi công thức, nên một thay đổi không bump version vẫn pass test và làm run cũ trông như cùng thuật toán (`Inferred`: rủi ro quy trình, chưa quan sát thấy lần bỏ sót nào trong repo).

2. **Chi phí validate mỗi lần chạy nằm ngay trên đường nóng.** `runBacktest` luôn gọi `engineBacktestOutputSchema.parse(...)` trên toàn bộ `trades` và `equityCurve` [[7]](#ref-7), còn `validateCandles` gọi `engineCandleSchema.safeParse(candle)` cho từng nến [[11]](#ref-11). Với giới hạn 500.000 nến của API, đây là hàng trăm nghìn lần parse Zod trước khi vòng lặp bắt đầu (`Inferred`: chi phí thật chưa đo trong tài liệu này, nhưng code xác nhận parse từng phần tử chứ không phải một lần).

3. **`warmupCount` dùng cho kiểm tra thiếu nến và tiến độ khác chỉ số bắt đầu giao dịch.** `runBacktest` đặt `tradingStartIndex = Math.max(config.warmupCount, requiredWarmup)` [[7]](#ref-7), nhưng `validateCandles` đếm khoảng trống bắt đầu từ `config.warmupCount + 1` [[11]](#ref-11) và `simulateTrades` tính mẫu số tiến độ bằng `candles.length - config.warmupCount` [[9]](#ref-9). Khi indicator cần nhiều nến warm-up hơn `config.warmupCount`, các nến warm-up thêm vẫn bị tính vào `missingCandleCount` và điểm phần trăm đầu tiên có thể nhảy lên trên 0. Đây là sai lệch có thật giữa hai con số trong code.

4. **Sai số float64 đi vào `numeric` và không được khôi phục.** Worker truyền trực tiếp `s.netReturnUsd`, `s.score`, `s.profitFactor` và từng trường trade dưới dạng số JavaScript vào câu lệnh `numeric` [[13]](#ref-13); API đổi ngược sang `Number(...)` [[14]](#ref-14). Golden test chấp nhận sai số `1e-9` cho bất biến chi phí và `toBeCloseTo(..., 8)` cho từng trường [[15]](#ref-15); `evaluateBacktest` cộng `trade.netPnlUsd` thành `netPnlUsd` còn `finalEquityUsd` đến từ vòng chạy của simulator nên hai vế bảo toàn vốn có thể lệch vài ulp (`Inferred`: hệ quả trực tiếp của phép cộng float64 không kết hợp, được thừa nhận bằng quyết định tolerance kế toán `float64` (ADR-013) [[16]](#ref-16)).

5. **Nhánh phá sản thay đổi ý nghĩa `grossPnlUsd`.** Khi `equityAtEntry + netPnlUsd <= 0`, `simulateTrades` đặt vốn về `0`, gán `netPnlUsd = -equityAtEntry` rồi gán lại `grossPnlUsd = netPnlUsd + feeUsd + slippageUsd` [[9]](#ref-9). Bất biến `gross - fee - slippage = net` được giữ, nhưng `grossPnlUsd` của lệnh đó không còn là lợi nhuận giá thuần túy; tổng `grossPnlUsd` trong summary vì thế là số điều chỉnh, không phải tổng chênh lệch giá.

6. **Rule lint chặn I/O nhưng không chặn toàn bộ nguồn phi tất định.** ESLint chỉ cấm `process`, `fetch` và các import hạ tầng [[1]](#ref-1), không cấm `Date.now` hay `Math.random`. Source engine hiện tại không dùng các hàm đó (đã kiểm bằng tìm kiếm trong `packages/engine/src`), nên tính tất định hiện dựa vào test `backtest-properties.test.ts` và review [[17]](#ref-17) hơn là một rule lint chặn cứng.

7. **Bộ nhớ và dữ liệu truyền vào thread.** Worker thread chỉ cô lập vòng lặp engine; việc tải nến và dựng `priceSeries` vẫn nằm ngoài thread. Khi pool chạy, main thread của Worker còn phải đóng gói toàn bộ nến vào `SharedArrayBuffer` trước khi gửi (`packCandlesShared`) [[3]](#ref-3), nên lợi ích "không I/O" của engine không đồng nghĩa toàn bộ chi phí chuẩn bị dữ liệu backtest biến mất khỏi event loop của Worker.

## 4. Câu hỏi follow-up thường gặp

**Nếu strategy cần tin tức hoặc dữ liệu ngoài thì engine vẫn thuần bằng cách nào?**
Caller tải dữ liệu rồi truyền vào input hoặc `StrategyExecutionContext`. Backtest worker gọi `newsRepository.listSentimentForBacktest(...)` rồi truyền `newsItems` cho `runBacktest`; plugin `news_sentiment` chỉ đọc `context.newsItems` và tính tín hiệu, không gọi mạng [[4]](#ref-4) [[7]](#ref-7) [[3]](#ref-3).

**Tại sao không dùng `NUMERIC` khắp engine cho đơn giản?**
Vì mục tiêu thông lượng Search/backtest trên 100.000 nến cần `float64`; quyết định kế toán `float64` (ADR-013) loại thư viện số thập phân vì chậm hơn nhiều lần trong vòng lặp [[16]](#ref-16). Thiết kế chấp nhận sai số nhỏ trong engine và chỉ bảo toàn độ chính xác lưu trữ bằng `numeric` ở DB, test bằng tolerance [[8]](#ref-8) [[12]](#ref-12) [[15]](#ref-15).

**Replay Search dựa vào những gì để không lệch kết quả?**
Dựa vào snapshot nến và cấu hình bất biến, seed cố định, `generator_version`, `engine_version` và digest artifact đã lưu trong `search_snapshots`/`search_engine_artifacts`; generator sinh lại đúng prefix từ seed và definition đã lưu thay vì dựa vào state đã chấm [[20]](#ref-20) [[6]](#ref-6) [[19]](#ref-19).

## References

1. <a id="ref-1"></a>[eslint.config.js](../../../eslint.config.js)
2. <a id="ref-2"></a>[packages/engine/package.json](../../../packages/engine/package.json)
3. <a id="ref-3"></a>[backtest-worker-thread.ts](../../../apps/worker/src/services/backtest-worker-thread.ts)
4. <a id="ref-4"></a>[Strategy Engine & Extensibility](../../architecture/11-strategy.md)
5. <a id="ref-5"></a>[Backtesting & Trade Simulation](../../architecture/13-backtesting.md)
6. <a id="ref-6"></a>[random-generator.ts](../../../packages/engine/src/search/random-generator.ts)
7. <a id="ref-7"></a>[run-backtest.ts](../../../packages/engine/src/backtesting/run-backtest.ts)
8. <a id="ref-8"></a>[Evaluation, Ranking & Leaderboard](../../architecture/14-evaluation.md)
9. <a id="ref-9"></a>[simulate-trades.ts](../../../packages/engine/src/backtesting/simulate-trades.ts)
10. <a id="ref-10"></a>[evaluate-backtest.ts](../../../packages/engine/src/evaluation/evaluate-backtest.ts)
11. <a id="ref-11"></a>[validate-candles.ts](../../../packages/engine/src/backtesting/validate-candles.ts)
12. <a id="ref-12"></a>[backtest.ts schema](../../../apps/api/src/database/schema/backtest.ts)
13. <a id="ref-13"></a>[worker-backtest.repository.ts](../../../apps/worker/src/repositories/worker-backtest.repository.ts)
14. <a id="ref-14"></a>[backtest.service.ts](../../../apps/api/src/services/backtest.service.ts)
15. <a id="ref-15"></a>[backtest-golden.test.ts](../../../packages/engine/test/backtest-golden.test.ts)
16. <a id="ref-16"></a>[Architectural Decisions](../../architecture/30-decisions.md)
17. <a id="ref-17"></a>[backtest-properties.test.ts](../../../packages/engine/test/backtest-properties.test.ts)
18. <a id="ref-18"></a>[registry.ts](../../../packages/engine/src/strategies/registry.ts)
19. <a id="ref-19"></a>[index.ts](../../../packages/engine/src/index.ts)
20. <a id="ref-20"></a>[Data Model & Persistence](../../architecture/21-database.md)
