# Backtesting & Trade Simulation

Đọc file này để biết cách mô phỏng giao dịch và chạy nhiều Backtest.

## Drivers

| Driver | Cơ chế đáp ứng |
| --- | --- |
| Tín hiệu và lệnh không dùng dữ liệu tương lai (BT-48); khớp ở giá mở của nến kế tiếp kèm slippage bất lợi (BT-93) [[1, Cấu hình và chạy backtest thủ công]](#ref-1) | Pipeline tính tín hiệu trên nến đóng `i` và chỉ khớp lệnh ở giá mở của nến `i + 1` [[2, ADR-013]](#ref-2) |
| Toàn bộ vốn sau phí vào lệnh (BT-67), tối đa 1 lệnh mở (BT-68), tín hiệu ngược chiều đóng và đảo chiều nếu được phép (BT-69, BT-70, BT-71) [[1, Quy tắc dùng chung]](#ref-1) | Máy trạng thái vị thế (`null | OpenPosition`) trong `simulateTrades` kiểm soát tối đa một vị thế và tính khối lượng từ vốn hiện hành trừ phí vào lệnh |
| Xử lý giá mở vượt mức (BT-74), chạm đồng thời stop loss và take profit thì chọn stop loss (BT-73), áp slippage khi đóng ở mức (BT-99), đóng lệnh cuối kỳ (BT-75) [[1, Quy tắc dùng chung]](#ref-1) | Thứ tự kiểm tra cố định trong mỗi nến: open-gap SL/TP → intrabar SL trước TP → khớp tín hiệu chờ ở giá mở → đóng cuối kỳ tại nến cuối [[2, ADR-013]](#ref-2) |
| Phí hai chiều (BT-62), SHORT không tính phí vay (BT-94), bất biến kế toán chi phí (BT-31) và bảo toàn vốn (BT-109), sàn vốn 0 USD khi hết vốn (BT-108) [[1, Quy tắc dùng chung]](#ref-1) | Tính `grossPnl`, `feeUsd`, `slippageUsd`, `netPnl` bằng `float64` theo công thức đồng nhất; chặn mở lệnh mới và giữ vốn `0` khi tài khoản chạm sàn |
| Nến khởi động trước ngày From (BT-76, BT-96, BT-98), giới hạn số nến (BT-77), không tạo nến giả (BT-105), từ chối OHLCV lỗi (BT-107) và ngưỡng thiếu nến (BT-79, BT-80) [[1, Quy tắc dùng chung]](#ref-1) | Bước tiền xử lý `validateCandles` kiểm toàn vẹn OHLCV, đếm số nến thiếu trong khoảng thực thi và tách chỉ số bắt đầu giao dịch từ `warmupCount` |
| Tiến trình đơn điệu theo số nến (BT-83, BT-84), hủy hợp tác, lưu phiên bản engine (BT-91) và tính tất định (BT-111) [[1, Cấu hình và chạy backtest thủ công]](#ref-1) | `runBacktest` nhận callback `onProgress` và `shouldCancel`, gắn hằng số `ENGINE_VERSION` và không đọc trạng thái ngoài input |
| Thông lượng 100.000 nến dưới 1.000 ms p95 trong 1 worker thread (QA-18) và cô lập tải đồng thời (QA-03, QA-04, QA-07, QA-19) [[3, Scalability và Performance]](#ref-3) | Vòng lặp tuyến tính `O(N)` bằng mảng thuần `float64` không cấp phát thừa; chạy trong `worker_threads` ở tầng `apps/worker` (Phase 4–5) |

## Thành phần và luồng thực thi thuần túy

Module `packages/engine/src/backtesting/` đóng gói toàn bộ quá trình mô phỏng không I/O qua hàm đầu vào `runBacktest(input, options?)`:

```mermaid
sequenceDiagram
    participant Caller as Worker hoặc Test
    participant Val as Candle Validator
    participant Reg as StrategyRegistry / Combiner
    participant Sim as Trade Simulator
    participant Eval as Evaluator
    Caller->>Val: Truyền candles, warmupCount, config
    Val-->>Caller: Báo lỗi khi OHLCV sai (BT-107) hoặc thiếu quá ngưỡng (BT-79)
    Caller->>Reg: Sinh chuỗi tín hiệu nhân quả (BT-48)
    Reg-->>Caller: Signal[] và requiredWarmup
    Caller->>Sim: Mô phỏng từng nến từ tradingStartIndex
    Sim-->>Caller: Progress đơn điệu (BT-83, BT-84) và kiểm tra hủy
    Sim-->>Eval: Danh sách trades, equityCurve, assumptions
    Eval-->>Caller: EngineBacktestOutput kèm ENGINE_VERSION (BT-91)
```

- **Kiểm tra dữ liệu nến (`validateCandles`)**:
  - Từ chối ngay bằng lỗi có mã `INVALID_MARKET_DATA` khi tồn tại giá không dương, `high < max(open, close, low)`, `low > min(open, close)`, `volume < 0`, hoặc `openTime` không tăng nghiêm ngặt (BT-107).
  - Không nội suy hay chèn nến giả cho khoảng trống thời gian (BT-105). Đếm số khoảng trống trong khoảng giao dịch (`candles.slice(warmupCount)`) dựa trên khoảng cách `timeframeMs` để tính `missingCandleCount` và tỷ lệ thiếu; từ chối bằng mã `EXCESSIVE_MISSING_CANDLES` khi vượt ngưỡng (BT-79), hoặc ghi vào `assumptions` khi thiếu trong ngưỡng cho phép (BT-80).
  - Kiểm tra số nến trong khoảng giao dịch không vượt giới hạn mỗi run (BT-77) mà không tính nến khởi động (BT-98).
- **Xác định chỉ số bắt đầu giao dịch (`tradingStartIndex`)**:
  - `requiredWarmup` và kiểm tra tham số (`definitionSchema`) đi đồng nhất qua `StrategyPlugin` tra từ `StrategyRegistry` (kể cả `composite` và plugin tùy biến), không rẽ nhánh cứng theo `kind`.
  - Nếu `warmupCount >= requiredWarmup`, giao dịch bắt đầu ngay tại `warmupCount` (nến đầu của khoảng `From..To`, BT-76).
  - Nếu trước `From` không đủ nến khởi động (`warmupCount < requiredWarmup`), giao dịch lùi sang `requiredWarmup` và ghi ngày bắt đầu thực tế vào `assumptions` (BT-96).

## Thứ tự xử lý trong mỗi nến

Tại mỗi nến `i` từ `tradingStartIndex` tới `candles.length - 1`, `simulateTrades` thực hiện đúng thứ tự cố định để loại trừ mơ hồ và bảo vệ bất biến kế toán [[2, ADR-013]](#ref-2) [[2, ADR-020]](#ref-2):

1. **Kiểm tra giá mở vượt mức Stop Loss / Take Profit (BT-74)**:
   - Với vị thế đang mở từ các nến trước, nếu `candles[i].open` đã vượt qua mức Stop Loss hoặc Take Profit, đóng ngay tại `candles[i].open` kèm slippage bất lợi (BT-99).
2. **Khớp tín hiệu thoát riêng chờ ở giá mở của nến `i` (ADR-020, BT-93)**:
   - Nếu plugin cung cấp `generateExitSignals` và đang có vị thế khớp với `pendingExitSignal` sinh ở cuối nến `i - 1` (`EXIT_LONG` / `EXIT_BOTH` cho `LONG`, `EXIT_SHORT` / `EXIT_BOTH` cho `SHORT`), đóng vị thế tại `candles[i].open` kèm phí và slippage với `closeReason = 'SIGNAL'` và ghi nhớ chiều vừa đóng `closedSideThisBar`.
3. **Khớp tín hiệu vào/đảo chiều chờ ở giá mở của nến `i` (BT-93)**:
   - Tín hiệu `pendingSignal` sinh ở cuối nến `i - 1` được xử lý tại `candles[i].open` (áp slippage bất lợi).
   - Nếu chiều sắp mở trùng `closedSideThisBar` vừa đóng bởi tín hiệu thoát riêng trên cùng nến `i` → bỏ qua mở lại cùng chiều (ADR-020).
   - Nếu đang có vị thế cùng chiều → bỏ qua (BT-68).
   - Nếu đang có vị thế ngược chiều → đóng vị thế hiện tại tại `candles[i].open` kèm phí và slippage; nếu còn vốn dương và chiều mới được phép (BT-69, BT-70, BT-71) thì mở ngay vị thế mới ở cùng mức giá mở này.
   - Nếu chưa có vị thế và chiều mới được phép và vốn dương → mở vị thế mới với toàn bộ vốn sau phí vào lệnh (BT-67).
4. **Kiểm tra chạm Stop Loss / Take Profit trong thân nến (BT-73)**:
   - Nếu vị thế vẫn đang mở, kiểm tra `low`/`high` của nến `i`. Nếu cả hai mức đều bị chạm trong cùng nến, đóng ở mức Stop Loss để giữ nguyên tắc bảo thủ (BT-73), kèm slippage bất lợi (BT-99).
5. **Đóng lệnh cuối kỳ (BT-75) và cập nhật đường equity cùng sàn vốn (BT-108)**:
   - Nếu `i === candles.length - 1` và còn vị thế đang mở, đóng ở `candles[i].close` kèm phí và slippage, gắn nhãn lý do đóng `"Closed at end of period"` (BT-75).
   - Ghi điểm equity mark-to-market tại `candles[i].close` (hoặc vốn tiền mặt khi không giữ vị thế hay tại nến cuối), cùng giá trị Buy & Hold tham chiếu.
   - Nếu sau khi đóng lệnh tài khoản chạm `0` hoặc âm, đặt vốn về `0`, dừng mở mọi lệnh mới và ghi chú vào `assumptions` (BT-108).
6. **Tạo tín hiệu cho nến kế tiếp (BT-48)**:
   - Nếu `i < candles.length - 1`, lưu `signals[i]` làm `pendingSignal` và `exitSignals?.[i] ?? 'NONE'` làm `pendingExitSignal` cho nến `i + 1`.

Khi triển khai bước tín hiệu thoát riêng (Phase 5b), `ENGINE_VERSION` tăng từ `'1.0.0'` lên `'1.1.0'` để các run cũ ghi nhận thay đổi thuật toán (BT-91, BT-92, ADR-020).

## Kế toán giao dịch và bất biến

Mỗi lệnh đóng thỏa đồng thời hai bất biến bằng `float64` (trình bày chi tiết công thức trong ADR-013 [[2, ADR-013]](#ref-2)):

- `grossPnlUsd - feeUsd - slippageUsd = netPnlUsd` (đáp ứng yêu cầu bảng chi phí giao dịch BT-31).
- `initialCapital + sum(trade.netPnlUsd) = finalEquityUsd` (đáp ứng bất biến bảo toàn vốn BT-109).

## Thực thi đa worker và hủy hợp tác

- `packages/engine` không tạo thread hay kết nối queue; thay vào đó hàm `runBacktest` nhận hai callback tùy chọn: `onProgress(percent)` (phát giá trị nguyên không giảm theo số nến đã xử lý, BT-83, BT-84) và `shouldCancel()` (kiểm tra định kỳ theo lô nến để dừng sớm sạch sẽ khi người dùng hủy run).
- Thời hạn chạy tối đa của một run (BT-81) do worker thực thi bằng cách dừng `worker_threads`. Engine không đo thời gian thực nên chỉ cung cấp callback `shouldCancel`.
- Kiến trúc hàng đợi `pg-boss`, `worker_threads`, khóa chạy đồng thời và WebSocket tiến trình thuộc thiết kế Backend & Worker (Phase 4, cập nhật tại `20-state-machine.md` và `22-api-endpoints.md`) để đáp ứng các mục tiêu đồng thời (QA-03, QA-04, QA-07, QA-19) [[3, Scalability và Performance]](#ref-3).

## Rủi ro và giới hạn

- Mô hình khớp lệnh giả định thanh khoản vô hạn tại giá mở nến kế tiếp và mức SL/TP kèm slippage cố định theo bps, không mô phỏng sổ lệnh (order book) hay khớp từng phần.
- Khi tài khoản bị cháy trên lệnh `SHORT` do giá tăng đột biến quá 100%, vốn được chặn ở `0 USD` theo quy tắc sàn vốn (BT-108), bỏ qua cơ chế thanh lý ký quỹ (margin call) của sàn thật.
- Thông lượng 100.000 nến (QA-18), tải 8 job đồng thời (QA-19, QA-04) và cô lập lỗi job (QA-07) đã được đo kiểm chứng ở Phase 6 trong môi trường benchmark cục bộ có kiểm soát (`docs/testing/evidence/strategy-backtest/engine-throughput-v1/` và `api-isolation-v1/`) [[4, Kết quả đo kiểm chứng]](#ref-4); số đo này dùng bộ nến xác định và kline stub cục bộ, không đại diện cho lưu lượng production hay độ trễ mạng Binance trực tiếp.

## References

1. <a id="ref-1"></a>[Backtest](../UCs/backtest.md)
2. <a id="ref-2"></a>[Architectural Decisions](30-decisions.md)
3. <a id="ref-3"></a>[Quality Attributes](../UCs/quality-attributes.md)
4. <a id="ref-4"></a>[Mục tiêu Kiến thức và CV cho Strategy và Backtest](../build/feat/strategy-backtest/implementation/cv-goal.md)
