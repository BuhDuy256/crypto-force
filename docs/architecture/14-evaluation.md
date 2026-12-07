# Evaluation, Ranking & Leaderboard

Đọc file này để biết cách tính metrics, xếp hạng (Ranking) và dựng Leaderboard.

## Drivers

| Driver                                                                                                                                                                                    | Cơ chế đáp ứng                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Công thức Score kết hợp net return, max drawdown và win rate, làm tròn 1 chữ số thập phân (BT-64) [[1, Quy tắc dùng chung]](#ref-1)                                                       | Hàm thuần `calculateBacktestScore` tính `0.4 * R + 0.4 * D + 0.2 * W` với giới hạn `R` và `D` trong `[0, 100]`                                                                                                                                                      |
| Bất biến chi phí `grossPnl - fee - slippage = netPnl` (BT-31) và bảo toàn vốn (BT-109) [[1, Quy tắc dùng chung]](#ref-1)                                                                  | `evaluateBacktest` tổng hợp trực tiếp từ danh sách `trades` và đường `equityCurve` do simulator xuất ra                                                                                                                                                             |
| Run không mở lệnh nào vẫn `Completed`, win rate và per-trade hiển thị `"—"` (BT-82); chỉ số tỷ số có mẫu bằng 0 không tạo `Infinity` hay `NaN` (BT-110) [[1, Quy tắc dùng chung]](#ref-1) | Engine trả `null` cho tỷ số không xác định (`profitFactor`, `sharpeRatio`). Khi không có lệnh nào, `winRatePercent`, `avgNetPerTradeUsd` và `avgCostPerTradeUsd` bằng `0` kèm cờ `hasTrades = false`, và tầng hiển thị định dạng thành `"—"` [[2, ADR-014]](#ref-2) |
| Sàn vốn 0 USD và max drawdown −100 % khi hết vốn (BT-108) [[1, Quy tắc dùng chung]](#ref-1)                                                                                               | `evaluateBacktest` tính drawdown tương đối so với đỉnh equity trước đó và chặn tại `−100 %` khi vốn chạm `0`                                                                                                                                                        |
| Ghi phiên bản engine để truy vết khả năng tái lập kết quả (BT-91, BT-92, BT-111) [[1, Xem danh sách Runs, chi tiết run và kết quả]](#ref-1)                                               | Mỗi kết quả đánh giá mang kèm hằng số `ENGINE_VERSION` theo quy ước đánh phiên bản [[2, ADR-014]](#ref-2)                                                                                                                                                           |

## Thành phần và chỉ số đánh giá

Module `packages/engine/src/evaluation/` chỉ chứa các hàm thuần, không phụ thuộc I/O hay cơ sở dữ liệu:

```mermaid
flowchart LR
    T["Trades[]"] --> EVAL["evaluateBacktest"]
    EQ["EquityCurve[]"] --> EVAL
    CAP["Initial Capital & Candle Range"] --> EVAL
    EVAL --> METRICS["Performance & Cost Metrics"]
    EVAL --> SCORE["calculateBacktestScore (BT-64)"]
    METRICS --> OUT["EngineEvaluationSummary"]
    SCORE --> OUT
```

Bảng ánh xạ nhóm chỉ số mà `evaluateBacktest` xuất ra:

| Nhóm           | Chỉ số                                                                                      | Quy ước tính toán và biên mẫu bằng 0                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lợi nhuận      | `netReturnUsd`, `netReturnPercent`, `buyAndHoldPercent`, `vsBuyAndHoldPts`                  | `netReturnUsd = finalEquity - initialCapital`; `buyAndHoldPercent` tính từ giá đóng cửa nến bắt đầu giao dịch tới nến cuối                                                                                                   |
| Rủi ro         | `maxDrawdownUsd`, `maxDrawdownPercent`                                                      | Giá trị không dương (`<= 0`), tính từ đỉnh equity tích lũy tới điểm thấp nhất sau đó; khi vốn về `0`, `maxDrawdownPercent = -100` (BT-108)                                                                                   |
| Giao dịch      | `totalTrades`, `winningTrades`, `winRatePercent`, `avgNetPerTradeUsd`, `avgCostPerTradeUsd` | Khi `totalTrades === 0`, `winRatePercent`, `avgNetPerTradeUsd`, `avgCostPerTradeUsd` bằng `0` ở trường số cơ sở và kèm cờ `hasTrades = false` (tầng hiển thị hiện `"—"` cho run không có lệnh (BT-82))                       |
| Chi phí        | `grossPnlUsd`, `totalFeeUsd`, `totalSlippageUsd`, `netPnlUsd`, `costShareOfGrossPercent`    | Tổng từ từng trade; khi `grossPnlUsd <= 0`, `costShareOfGrossPercent = 0` để tránh chia cho 0 hoặc tỷ lệ âm vô nghĩa                                                                                                         |
| Tỷ số nâng cao | `profitFactor`, `sharpeRatio`                                                               | `profitFactor = grossProfit / abs(grossLoss)`, trả `null` khi không có lệnh lỗ (`grossLoss === 0`); `sharpeRatio` tính theo lợi nhuận từng lệnh khi `totalTrades >= 2` và độ lệch chuẩn `> 0`, ngược lại trả `null` (BT-110) |
| Xếp hạng       | `score`                                                                                     | Công thức tổng hợp lợi nhuận, drawdown và win rate (BT-64); làm tròn 1 chữ số thập phân                                                                                                                                      |

## Ranh giới Ranking và Leaderboard

- `packages/engine` sở hữu **công thức chấm điểm (`calculateBacktestScore`)** và **bộ chỉ số đánh giá (`evaluateBacktest`)** để bảo đảm cả Backtest thủ công lẫn Strategy Search chấm điểm bằng cùng một hàm thuần.
- Lưu trữ, lọc và sắp xếp bảng xếp hạng Leaderboard thuộc phạm vi của tính năng Discovery (`15-search.md` và `21-database.md`), không nằm trong `packages/engine`. Khi xếp hạng trên Leaderboard, tiêu chí chính là `score` giảm dần; hòa điểm thì ưu tiên `maxDrawdownPercent` ít âm hơn rồi tới `netReturnPercent` cao hơn.

## Quyết định

| Chủ đề                                     | Quyết định                                                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Biểu diễn chỉ số có mẫu bằng 0             | Trả `null` cho `profitFactor` và `sharpeRatio` khi mẫu bằng 0 thay vì `Infinity`/`NaN`; tầng UI định dạng `null` thành `"—"` [[2, ADR-014]](#ref-2)    |
| Công thức Sharpe Ratio trên danh sách lệnh | Tính trên tỷ suất lợi nhuận của từng lệnh đã chốt với lãi suất phi rủi ro bằng `0`, trả `null` khi có dưới 2 lệnh hoặc độ lệch chuẩn bằng `0` (BT-110) |
| Quy ước phiên bản engine                   | Hằng số `ENGINE_VERSION` dạng semver đặt tại `packages/engine`; tăng khi thay đổi công thức chỉ báo, khớp lệnh hoặc đánh giá [[2, ADR-014]](#ref-2)    |

## Rủi ro và giới hạn

- Sharpe Ratio tính theo từng lệnh không chuẩn hóa theo năm bằng số nến vì tần suất giao dịch thay đổi mạnh theo strategy và timeframe; tài liệu người dùng cần hiểu đây là tỷ số lợi nhuận trên độ biến động giữa các lệnh.
- Discovery đã có [schema và Top-K](21-database.md#schema-search-và-top-k-phase-5) cùng [API Search](22-api-endpoints.md#search-http-và-websocket-phase-5) [[3]](#ref-3) [[4]](#ref-4). Hiệu năng truy vấn dưới tải chưa được chứng minh; report hội tụ Phase 5 hiện failed [[5]](#ref-5).

## References

1. <a id="ref-1"></a>[Backtest](../UCs/backtest.md)
2. <a id="ref-2"></a>[Architectural Decisions](30-decisions.md)
3. <a id="ref-3"></a>[Data Model & Persistence](21-database.md)
4. <a id="ref-4"></a>[API & Realtime Communication Contracts](22-api-endpoints.md)
5. <a id="ref-5"></a>[Phase 5 convergence summary](../testing/evidence/discovery/phase-5-convergence/summary.json)
