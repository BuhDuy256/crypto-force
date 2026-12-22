# simulateTrades ngăn look-ahead bias, cố định thứ tự khớp lệnh trong nến và xử lý tỷ số có mẫu bằng 0 như thế nào?

Đọc file này để biết `simulateTrades` ngăn look-ahead, cố định thứ tự khớp lệnh trong từng nến, mô hình phí và slippage, và vì sao các tỷ số có mẫu bằng 0 trả về `null`.

## Tóm tắt

- Tín hiệu của nến `i` chỉ được lưu thành tín hiệu chờ cho nến `i + 1`; `simulateTrades` khớp tín hiệu vào/đảo và tín hiệu thoát tại `open` của nến kế tiếp, chỉ dùng dữ liệu tới hết nến `i` [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).
- Thứ tự khớp trong một nến được cố định: open-gap Stop Loss/Take Profit → tín hiệu thoát riêng tại giá mở → tín hiệu vào/đảo tại giá mở → intraday Stop Loss trước Take Profit → đóng cuối kỳ → ghi equity và xếp hàng tín hiệu cho nến sau [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).
- Kế toán dùng `float64` hai chiều phí, slippage bất lợi theo bps trên mọi lần khớp, toàn bộ vốn sau phí vào lệnh, tối đa một vị thế và sàn vốn 0 USD; `gross - fee - slippage = net` và `initialCapital + sum(netPnl) = finalEquity` được kiểm bằng tolerance [[1]](#ref-1) [[2]](#ref-2) [[4]](#ref-4) [[5]](#ref-5).
- `evaluateBacktest` trả `null` cho `profitFactor` khi không có lệnh lỗ và cho `sharpeRatio` khi dưới 2 lệnh hoặc độ lệch chuẩn bằng 0; run không có lệnh vẫn `completed` với `hasTrades = false`, win rate 0 và điểm 60.0 [[6]](#ref-6) [[7]](#ref-7) [[4]](#ref-4). `ENGINE_VERSION` hiện là `1.1.0` [[8]](#ref-8).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Look-ahead bias xảy ra khi tín hiệu tính từ dữ liệu cuối nến `i` lại được khớp bằng giá trong nến `i`. (Ví dụ giả định) Một chiến lược RSI mua khi RSI dưới 30: nến `i` giảm mạnh làm RSI tại close xuống 25. Nếu backtest mua ở chính `close` hoặc `open` của nến `i`, nó đã "biết trước" việc RSI sẽ thấp nhờ giá đóng cửa vừa mới tạo ra tín hiệu; kết quả là lợi nhuận ảo không thể giao dịch thật. Crypto Force tính tín hiệu từ nến đã đóng và chỉ khớp ở `open` nến `i + 1` [[1]](#ref-1) [[8]](#ref-8). Cách ngây thơ tương tự là để indicator đọc nến tương lai, ví dụ cửa sổ trung bình lấy cả nến chưa đóng; test property kiểm bằng cách sửa nến tương lai và khẳng định tín hiệu quá khứ không đổi [[5]](#ref-5).

Cách ngây thơ thứ hai là không cố định thứ tự xử lý trong nến hoặc bỏ qua độ bất định của đường đi giá trong nến. (Ví dụ giả định) Một nến `low` chạm Stop Loss và `high` chạm Take Profit cùng lúc; nếu simulator duyệt qua TP trước hoặc chỉ nhìn giá đóng cửa, lệnh được chốt lời trong khi thứ tự tick thật không biết trước. Tương tự, nếu nến mở cửa vượt hẳn qua mức Stop Loss mà simulator vẫn khớp tại mức Stop Loss thay vì tại giá mở, kết quả tốt hơn thực tế. Thiết kế hiện tại xử lý open-gap trước, rồi intraday SL trước TP để bảo thủ [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).

Cách ngây thơ thứ ba là coi mọi tỷ số là `number` và chia thẳng. (Ví dụ giả định) Một run không có lệnh thua có `grossLoss = 0`; phép chia `grossProfit / grossLoss` cho ra `Infinity` hoặc `NaN`. Khi ghi JSON/PostgreSQL hoặc đưa đi xếp hạng, `Infinity`/`NaN` làm hỏng schema hoặc biến một run chưa đủ mẫu thành "vô cực tốt". Quyết định biểu diễn tỷ số có mẫu bằng 0 (ADR-014) chọn trả `null` cho tỷ số không xác định thay vì `0` hay `Infinity` [[6]](#ref-6) [[2]](#ref-2) [[7]](#ref-7).

## 2. Cơ chế xử lý trong Crypto Force

Luồng vào của engine bắt đầu bằng `validateCandles`: kiểm từng nến qua `engineCandleSchema` (OHLC dương, `high >= max(open, close, low)`, `low <= min(open, close)`, volume không âm, `openTime` tăng nghiêm ngặt), giới hạn số nến giao dịch, không chèn nến giả cho khoảng trống, đếm số nến thiếu theo `timeframe` và từ chối nếu tỷ lệ thiếu vượt `maxMissingRatio` [[9]](#ref-9). `runBacktest` xác định `tradingStartIndex = Math.max(config.warmupCount, requiredWarmup)`, sinh tín hiệu và tín hiệu thoát một lần qua plugin registry, rồi giao cho `simulateTrades` [[8]](#ref-8) [[10]](#ref-10). Composite cũng hợp nhất tín hiệu tại từng nến từ chuỗi tín hiệu nhân quả của các block con qua `combineSignalAtBar`/`evaluateCompositeSignals` nên không dùng dữ liệu tương lai [[11]](#ref-11) [[12]](#ref-12).

```mermaid
sequenceDiagram
    participant C as Chuỗi nến
    participant P as StrategyPlugin
    participant T as simulateTrades
    C->>P: Nến 0 tới nến i đã đóng
    P-->>T: Tín hiệu i và tín hiệu thoát i
    T->>T: Lưu thành tín hiệu chờ cho nến kế tiếp
    C->>T: Mở nến i cộng một
    T->>T: Khớp tại giá mở của nến i cộng một
```

### Từng bước trong một nến

`simulateTrades` giữ trạng thái gồm `cashEquity`, `peakEquity`, `bankrupt`, `openPosition`, `pendingSignal` và `pendingExitSignal`, khởi tạo `pendingSignal = 'HOLD'`, `pendingExitSignal = 'NONE'` và duyệt nến từ `tradingStartIndex` tới cuối mảng [[3]](#ref-3). Tại mỗi nến `i`, thứ tự cố định là:

1. **Open-gap Stop Loss / Take Profit.** Nếu đang mở vị thế từ nến trước và `open` của nến `i` đã vượt SL/TP, đóng ngay tại `open` với lý do `OPEN_GAP_STOP_LOSS` hoặc `OPEN_GAP_TAKE_PROFIT`; với LONG kiểm `open <= stopLoss` rồi `open >= takeProfit`, với SHORT đảo dấu [[3]](#ref-3).
2. **Tín hiệu thoát riêng chờ tại giá mở.** `pendingExitSignal` sinh ở nến `i - 1` được khớp tại `candles[i].open`: `EXIT_LONG`/`EXIT_BOTH` đóng LONG, `EXIT_SHORT`/`EXIT_BOTH` đóng SHORT với `closeReason = 'SIGNAL'`, ghi nhớ `closedSideThisBar` rồi reset tín hiệu thoát chờ về `NONE` [[3]](#ref-3) [[2]](#ref-2).
3. **Tín hiệu vào/đảo chờ tại giá mở.** `pendingSignal` sinh ở nến `i - 1` được xử lý tại `candles[i].open`: nếu đang giữ vị thế ngược chiều thì đóng tại `open`; nếu sau khi đóng chưa có vị thế, không phá sản và chiều sắp mở không trùng `closedSideThisBar` thì mở vị thế mới (SHORT chỉ mở khi `allowShort` bật); tín hiệu chờ reset về `HOLD` [[3]](#ref-3).
4. **Stop Loss / Take Profit trong thân nến.** Nếu vị thế vẫn mở, kiểm `low`/`high` của nến `i`; nếu cả SL lẫn TP đều bị chạm, SL được chọn trước TP và lệnh đóng tại đúng mức SL (hoặc TP nếu chỉ TP bị chạm) với lý do `STOP_LOSS`/`TAKE_PROFIT` [[3]](#ref-3) [[2]](#ref-2).
5. **Đóng cuối kỳ.** Nếu là nến cuối và còn vị thế, đóng tại `candles[i].close` với lý do `END_OF_PERIOD` [[3]](#ref-3).
6. **Ghi equity, drawdown và Buy & Hold.** `accountValueUsd` là `cashEquity` khi không giữ vị thế hoặc ở nến cuối, ngược lại là mark-to-market tại `close`; `peakEquity` cập nhật theo giá trị cao nhất đã thấy; `drawdownUsd`/`drawdownPercent` là chênh so với đỉnh; `buyAndHoldUsd` tính từ giá đóng cửa nến đầu tiên giao dịch [[3]](#ref-3).
7. **Xếp hàng tín hiệu nhân quả.** Nếu chưa phải nến cuối, `pendingSignal = signals[i]` và `pendingExitSignal = exitSignals?.[i] ?? 'NONE'` cho nến `i + 1`; tín hiệu ở nến cuối không bao giờ được khớp [[3]](#ref-3).

```mermaid
flowchart TD
    A["Bắt đầu nến i"] --> B["Kiểm tra mở cửa vượt Stop Loss hoặc Take Profit"]
    B --> C["Khớp tín hiệu thoát chờ tại giá mở"]
    C --> D["Khớp tín hiệu vào hoặc đảo chiều tại giá mở"]
    D --> E["Kiểm tra Stop Loss rồi Take Profit trong thân nến"]
    E --> F["Đóng vị thế còn mở ở nến cuối kỳ nếu cần"]
    F --> G["Ghi equity, drawdown và xếp hàng tín hiệu cho nến kế tiếp"]
```

### Công thức phí, slippage và sàn vốn

Với `feeRate = feePercent / 100` và `slippageRate = slippageBps / 10_000` [[3]](#ref-3):

- Mở lệnh: giá mở thực tế bất lợi `entryPrice = open * (1 + slippageRate)` cho LONG hoặc `open * (1 - slippageRate)` cho SHORT; `entryFee = equity * feeRate`; `entryNotional = equity - entryFee`; `quantity = entryNotional / entryPrice`; `entrySlippage = quantity * |entryPrice - rawEntry|`. Stop Loss và Take Profit được tính từ `entryPrice` theo phần trăm cấu hình [[3]](#ref-3).
- Đóng lệnh: `exitPrice` bất lợi theo chiều ngược lại (`*(1 - slippageRate)` cho LONG, `*(1 + slippageRate)` cho SHORT); `exitFee = max(0, quantity * exitPrice) * feeRate`; `exitSlippage = quantity * |exitPrice - rawExit|`; `grossPnlUsd = quantity * sign * (rawExit - rawEntry)`; `netPnlUsd = grossPnlUsd - feeUsd - slippageUsd`; `pnlPercent = netPnlUsd / equityAtEntry * 100` [[3]](#ref-3).
- Phá sản: nếu `equityAtEntry + netPnlUsd <= 0`, vốn được chặn về `0`, `netPnlUsd` bị giới hạn thành `-equityAtEntry`, `grossPnlUsd` được tính lại để giữ bất biến chi phí, `bankrupt = true` và mọi lệnh mới bị chặn [[3]](#ref-3) [[2]](#ref-2).
- Trong lúc chạy, engine kiểm `shouldCancel()` mỗi 256 nến và phát tiến độ theo phần trăm nguyên không giảm qua `onProgress` [[3]](#ref-3) [[8]](#ref-8).

### Vì sao tỷ số mẫu bằng 0 trả `null`

`evaluateBacktest` cộng dồn từ `trades`: `winningTrades` chỉ đếm lệnh có `netPnlUsd > 0`; `grossProfit` là tổng `netPnlUsd` dương; `grossLoss` là tổng trị tuyệt đối `netPnlUsd` âm; các chi phí, gross/net P/L cộng tổng theo từng trường [[7]](#ref-7). Từ đó:

- `winRatePercent`, `avgNetPerTradeUsd`, `avgCostPerTradeUsd` bằng `0` khi `totalTrades = 0` và `hasTrades = false`; tầng hiển thị đổi thành `"—"` [[6]](#ref-6) [[7]](#ref-7).
- `profitFactor = grossLoss > 0 ? grossProfit / grossLoss : null`: không có lệnh lỗ nghĩa là mẫu số bằng 0 nên tỷ số không xác định, không phải vô cực [[7]](#ref-7) [[2]](#ref-2).
- `sharpeRatio` chỉ tính khi `totalTrades >= 2`; lấy mảng `trade.pnlPercent`, tính trung bình và độ lệch chuẩn mẫu với mẫu số `n - 1`; nếu `stdDev > 0` và hữu hạn thì trả `mean / stdDev`, ngược lại `null` [[7]](#ref-7) [[6]](#ref-6).
- `costShareOfGrossPercent = grossPnlUsd > 0 ? totalCost / grossPnlUsd * 100 : 0` để tránh chia cho 0 hoặc tỷ lệ âm vô nghĩa [[7]](#ref-7).
- `calculateBacktestScore` gồm `returnScore = clamp(50 + netReturnPercent, 0, 100)`, `drawdownScore = clamp(100 - 2 * |maxDrawdownPercent|, 0, 100)`, `winRateScore = hasTrades ? clamp(winRatePercent, 0, 100) : 0`, làm tròn 1 chữ số thập phân [[7]](#ref-7).

`ENGINE_VERSION` hiện là `1.1.0`: quyết định quy ước phiên bản engine (ADR-014) ban đầu đặt `1.0.0`, rồi quyết định bổ sung bước tín hiệu thoát riêng (ADR-020) tăng lên `1.1.0` trong `simulateTrades`; golden test kiểm `engineVersion === '1.1.0'` [[2]](#ref-2) [[4]](#ref-4) [[8]](#ref-8).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Cái giá đầu tiên là mô hình khớp lệnh rất đơn giản so với giao dịch thật: mỗi lúc chỉ một vị thế, dùng toàn bộ vốn sau phí, không leverage, không khớp từng phần, không phí vay cho SHORT, không ràng buộc lot size/tick size và slippage là hằng số bps trên mọi lệnh [[1]](#ref-1) [[3]](#ref-3). Cái giá thứ hai là `float64` để lại sai số nhỏ đã nêu trong quyết định kế toán giao dịch `float64` (ADR-013); các bất biến chỉ đúng trong tolerance [[2]](#ref-2) [[4]](#ref-4) [[5]](#ref-5). Cái giá thứ ba là thứ tự SL trước TP là giả định bảo thủ vì dữ liệu nến OHLC không cho biết tick nào xảy ra trước trong nến.

Các giới hạn và vấn đề đã kiểm trực tiếp trong code:

1. **Mark-to-market trong equity curve bỏ chi phí đóng lệnh.** `computeMarkToMarketEquity(closePrice)` trả `entryNotional + quantity * sign * (closePrice - entryPrice)`, tức chỉ trừ phí vào lệnh đã nằm trong `entryNotional` và chưa trừ phí thoát/slippage thoát [[3]](#ref-3). Vì vậy điểm equity trước khi đóng lệnh cao hơn giá trị thực nhận nếu đóng tại `close`, và đường equity có thể giảm đột ngột ở nến đóng lệnh dù giá không đổi. Hệ quả cụ thể: max drawdown tính từ đường equity này có thể bị đánh giá thấp hơn thực tế khi lệnh còn mở.

2. **SHORT không có phí vay và không có cơ chế thanh lý ký quỹ.** Khi `allowShort` bật, simulator mở SHORT với cùng công thức notional, ghi vào `assumptions` là "SHORT positions do not incur borrow fees", và khi giá tăng làm vốn âm thì chỉ chặn sàn 0 USD thay vì mô phỏng margin call [[3]](#ref-3) [[8]](#ref-8) [[1]](#ref-1). Với vị thế SHORT, drawdown thực tế có thể bị giới hạn khác so với sàn giả định của simulator.

3. **Không có partial fill, không chia nhiều vị thế và luôn all-in.** `openNewPosition` dùng `entryNotional = cashEquity - entryFee`, không có tham số position size; `SimulationState` chỉ có một `openPosition` [[3]](#ref-3). Tín hiệu cùng chiều khi đang có vị thế bị bỏ qua, tín hiệu ngược chiều đóng rồi mở lại toàn bộ nếu còn vốn; không có trailing stop, không có dời SL/TP theo thời gian.

4. **Thứ tự intraday là một giả định nhân tạo.** Bước intraday chọn SL trước TP nếu cả hai cùng chạm (`hitSl && stopLoss` trước `hitTp && takeProfit`) [[3]](#ref-3), đúng với quy ước bảo thủ của quyết định thứ tự khớp lệnh trong nến (ADR-013) [[2]](#ref-2), nhưng dữ liệu OHLCV không đủ để biết thứ tự thật. Một chiến lược có SL và TP gần nhau có thể bị đánh giá thấp hơn thực tế hoặc ngược lại tùy việc SL luôn là kết cục xấu nhất; đây là đánh đổi có chủ ý chứ không phải mô phỏng đường đi giá.

5. **`profitFactor` dùng P/L sau phí chứ không dùng `grossPnlUsd`.** Trong `evaluateBacktest`, biến `grossProfit` cộng `trade.netPnlUsd` dương và `grossLoss` cộng `|trade.netPnlUsd|` âm [[7]](#ref-7); tên biến dễ gây hiểu là tổng gross P/L, nhưng `profitFactor` thực chất là tỷ số tổng lãi ròng / tổng lỗ ròng. Cách tính này khớp với việc xếp hạng theo lợi nhuận ròng, còn nếu người đọc hiểu `profitFactor` theo định nghĩa gross thì con số sẽ khác.

6. **Tỷ số Sharpe chưa chuẩn hóa theo năm và dùng mẫu lệnh.** `sharpeRatio = mean(pnlPercent) / stdDev(pnlPercent)` với độ lệch chuẩn mẫu `n - 1`, không nhân theo số kỳ/năm, trả `null` khi dưới 2 lệnh hoặc `stdDev = 0` [[7]](#ref-7) [[6]](#ref-6). Vì vậy hai chiến lược có tần suất giao dịch rất khác nhau không so Sharpe trực tiếp được; tài liệu architecture đã ghi đây là giới hạn cần hiểu là "lợi nhuận trên độ biến động giữa các lệnh" [[6]](#ref-6).

7. **Run không mở lệnh nào vẫn nhận điểm 60.0.** Golden test xác nhận `calculateBacktestScore(0, 0, 0, false) === 60` [[4]](#ref-4) [[7]](#ref-7): `returnScore = 50`, `drawdownScore = 100`, `winRateScore = 0`. Search loại candidate không có trade khỏi Best/Top-K [[13]](#ref-13), nhưng ở backtest thủ công một strategy đứng im vẫn có điểm 60, cao hơn nhiều strategy có lệnh thua; đây là hành vi hiện tại của công thức chứ không phải lỗi tính toán.

8. **Không kiểm `isClosed` của nến trong `validateCandles`.** `engineCandleSchema` có trường `isClosed` tùy chọn [[14]](#ref-14), nhưng `validateCandles` chỉ dùng `engineCandleSchema.safeParse` và không từ chối nến có `isClosed === false` [[9]](#ref-9). Worker hiện dựng nến lịch sử với `isClosed: true` trong `candle-loader.ts`, nên đường chạy hiện tại không bị ảnh hưởng; nếu caller khác truyền nến đang mở thì engine vẫn mô phỏng như nến đã đóng (`Inferred`: rủi ro cho caller ngoài Worker, chưa thấy trong luồng production hiện tại).

9. **Sai lệch warm-up giữa validate và vị trí bắt đầu giao dịch.** `runBacktest` bắt đầu giao dịch tại `Math.max(config.warmupCount, requiredWarmup)` [[8]](#ref-8), còn `validateCandles` đếm nến thiếu từ `config.warmupCount + 1` [[9]](#ref-9) và `simulateTrades` dùng `candles.length - config.warmupCount` làm mẫu số tiến độ [[3]](#ref-3). Khi plugin cần thêm nến warm-up, nến warm-up bị tính vào thống kê thiếu nến và tiến độ nhảy bước đầu tiên; kết quả backtest vẫn đúng nhưng metadata `missingCandleCount`/`candleCount` không khớp hoàn toàn với cửa sổ giao dịch thật.

10. **Nhánh phá sản làm `grossPnlUsd` không còn là lãi giá thuần.** Khi vốn chạm sàn 0, `simulateTrades` gán `netPnlUsd = -equityAtEntry` rồi tính lại `grossPnlUsd = netPnlUsd + feeUsd + slippageUsd` [[3]](#ref-3). Bất biến kế toán được giữ nguyên, nhưng giá trị gross của lệnh cuối là số suy ra để khép đẳng thức, không phải `quantity * sign * (rawExit - rawEntry)` ban đầu.

11. **Tín hiệu ở nến warm-up không được dùng.** `pendingSignal` khởi tạo `HOLD` và tín hiệu chỉ được xếp hàng sau khi xử lý nến `i`; do đó tín hiệu phát ở nến `tradingStartIndex - 1` (nếu có) không bao giờ được khớp tại nến đầu tiên [[3]](#ref-3). Với các plugin có warm-up đúng bằng nến đầu tiên có tín hiệu, lệnh đầu tiên vì thế bị trễ thêm một nến; đây là hệ quả của quy tắc nhân quả "chỉ khớp ở nến kế tiếp" chứ không phải lỗi.

## 4. Câu hỏi follow-up thường gặp

**Tại sao Stop Loss được ưu tiên khi cùng một nến chạm cả Stop Loss lẫn Take Profit?**
Vì OHLCV không cho biết thứ tự tick trong nến; chọn SL trước là quy ước bảo thủ theo quyết định (ADR-013), tránh tạo lợi nhuận từ một thứ tự khớp có lợi không kiểm chứng được [[2]](#ref-2) [[1]](#ref-1). Open-gap được kiểm trước bước intraday nên nến mở cửa vượt SL vẫn đóng tại `open` thay vì tại mức SL [[3]](#ref-3).

**Tín hiệu sinh ở cuối nến `i` được khớp ở đâu?**
Nó được lưu vào `pendingSignal` (và `pendingExitSignal` cho tín hiệu thoát riêng) rồi khớp tại `open` của nến `i + 1` với slippage bất lợi; tín hiệu ở nến cuối bị bỏ qua [[3]](#ref-3) [[1]](#ref-1). Trên cùng nến `i + 1`, tín hiệu thoát chờ được xử lý trước tín hiệu vào và nếu vừa đóng cùng chiều thì không mở lại cùng chiều đó [[2]](#ref-2) [[3]](#ref-3).

**Vì sao `profitFactor` và `sharpeRatio` trả `null` thay vì `0` hoặc `Infinity`?**
Vì mẫu số bằng 0 hoặc không đủ mẫu không cho một tỷ số có nghĩa; trả `null` phân biệt "không xác định" với giá trị thật bằng `0`, tránh `NaN`/`Infinity` khi serialize JSON và khi xếp hạng; UI hiển thị `null` thành `"—"` [[6]](#ref-6) [[2]](#ref-2) [[7]](#ref-7).

## References

1. <a id="ref-1"></a>[Backtesting & Trade Simulation](../../architecture/13-backtesting.md)
2. <a id="ref-2"></a>[Architectural Decisions](../../architecture/30-decisions.md)
3. <a id="ref-3"></a>[simulate-trades.ts](../../../packages/engine/src/backtesting/simulate-trades.ts)
4. <a id="ref-4"></a>[backtest-golden.test.ts](../../../packages/engine/test/backtest-golden.test.ts)
5. <a id="ref-5"></a>[backtest-properties.test.ts](../../../packages/engine/test/backtest-properties.test.ts)
6. <a id="ref-6"></a>[Evaluation, Ranking & Leaderboard](../../architecture/14-evaluation.md)
7. <a id="ref-7"></a>[evaluate-backtest.ts](../../../packages/engine/src/evaluation/evaluate-backtest.ts)
8. <a id="ref-8"></a>[run-backtest.ts](../../../packages/engine/src/backtesting/run-backtest.ts)
9. <a id="ref-9"></a>[validate-candles.ts](../../../packages/engine/src/backtesting/validate-candles.ts)
10. <a id="ref-10"></a>[Strategy Engine & Extensibility](../../architecture/11-strategy.md)
11. <a id="ref-11"></a>[Composite Strategy & Signal Combination](../../architecture/12-combination.md)
12. <a id="ref-12"></a>[combine-signals.ts](../../../packages/engine/src/combinations/combine-signals.ts)
13. <a id="ref-13"></a>[System States & Lifecycle](../../architecture/20-state-machine.md)
14. <a id="ref-14"></a>[engine.schema.ts](../../../packages/shared/src/schemas/engine.schema.ts)
