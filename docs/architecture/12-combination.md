# Composite Strategy & Signal Combination

Đọc file này để biết cách kết hợp nhiều Strategy thành Composite Strategy và xử lý các tín hiệu mâu thuẫn.

## Drivers

| Driver | Cơ chế đáp ứng |
| --- | --- |
| Composite dùng Majority Vote trả tín hiệu nhiều phiếu nhất, hòa trả `HOLD` (BT-65) [[1, Quy tắc dùng chung]](#ref-1) | Hàm `combineMajority` đếm số phiếu `BUY`, `SELL`, `HOLD` tại từng nến và trả `HOLD` khi có từ hai nhãn đồng hạng cao nhất |
| Composite Weighted có đúng một weight cho mỗi block đã chọn (BT-100), chuẩn hóa tổng weights bằng 1 và từ chối tổng bằng 0 (BT-66) [[1, Quy tắc dùng chung]](#ref-1) | `normalizeCompositeWeights` chuẩn hóa vector trọng số trước khi tính; schema Zod và hàm kết hợp từ chối khi độ dài lệch hoặc tổng bằng `0` |
| Composite Weighted tính tổng có trọng số theo quy ước `BUY = +1`, `SELL = -1`, `HOLD = 0` và ngưỡng tạo tín hiệu (BT-95) [[1, Quy tắc dùng chung]](#ref-1) | Hàm `combineWeighted` tính tổng `sum(weight_k * value_k)` với trọng số đã chuẩn hóa rồi so với ngưỡng xác nhận (BT-95) |
| Composite hỗ trợ cả hai chiều `LONG` và `SHORT` theo tín hiệu hợp nhất (BT-71) [[1, Quy tắc dùng chung]](#ref-1) | Plugin tạo bởi `createCompositeStrategy` đặt `defaultAllowShort: true`, nên backtester thực thi composite đồng nhất qua `StrategyPlugin`: `BUY` mở/đảo sang `LONG`, `SELL` mở/đảo sang `SHORT` |
| Composite chỉ dùng các block được hỗ trợ (SE-57, SE-58) và cần số block tối thiểu (SE-67) [[2, Tạo và sửa composite]](#ref-2) | `compositeStrategyDefinitionSchema` kiểm số lượng block tối thiểu, không trùng block và mọi block con đều giải được qua `StrategyRegistry` [[3, Thành phần và ranh giới]](#ref-3) |
| Tín hiệu hợp nhất không dùng dữ liệu tương lai (BT-48) và luôn tất định (BT-111) [[1, Cấu hình và chạy backtest thủ công]](#ref-1) | Kết hợp từng nến độc lập tại chỉ số `i` từ chuỗi tín hiệu nhân quả của từng block con |

## Thành phần và luồng hợp nhất

Module `packages/engine/src/combinations/` tách biệt bước hợp nhất tín hiệu khỏi từng plugin strategy và khỏi vòng lặp mô phỏng giao dịch, đồng thời `packages/engine/src/strategies/composite.strategy.ts` đóng gói `CompositeStrategyDefinition` thành một `StrategyPlugin` chính thức đăng ký trong `StrategyRegistry`:

- **`SignalCombiner` và `SignalCombinerRegistry`**: Hợp đồng và sổ đăng ký cơ chế gộp tín hiệu (`createDefaultSignalCombinerRegistry` đăng ký sẵn `majority` và `weighted`), cho phép thêm cơ chế giải quyết xung đột mới mà không sửa code lõi.
- **`normalizeCompositeWeights(weights)`**: Kiểm tra mọi trọng số không âm và tổng lớn hơn `0`, rồi trả về mảng trọng số mới có tổng bằng `1`.
- **`combineSignalAtBar(signals, method, normalizedWeights, threshold?, combinerRegistry?)`**: Hợp nhất một tập tín hiệu tại cùng một nến `i` qua `SignalCombinerRegistry` (hỗ trợ truyền `threshold` cho phương thức `weighted`).
- **`evaluateCompositeSignals(candles, composite, registry, context?, combinerRegistry?)`**: Tra cứu từng block con qua `StrategyPluginLookup`, tính số nến khởi động chung `maxWarmup = max(childWarmups)`, lấy chuỗi tín hiệu của từng block con trên cùng mảng nến và `context`, rồi hợp nhất theo từng chỉ số `i`. Với `i < maxWarmup`, tín hiệu hợp nhất luôn là `HOLD` để mọi block con đều có đủ dữ liệu khởi động trước khi bỏ phiếu.
- **`createCompositeStrategy(fallbackLookup, combinerRegistry?)`**: Tạo `StrategyPlugin` cho `kind: 'composite'`, tự tổng hợp `getWarmupBars`, `getRequiredNewsLookbackHours`, `generateSignals`, `getOverlays` và `explainSignals` từ các block con để Backtest và Realtime xử lý composite giống hệt strategy đơn.

```mermaid
flowchart LR
    C["Candles (OHLCV)"] --> B1["Block 1 (StrategyPlugin)"]
    C --> B2["Block 2 (StrategyPlugin)"]
    C --> B3["Block N (StrategyPlugin)"]
    B1 --> S1["Signal Series 1"]
    B2 --> S2["Signal Series 2"]
    B3 --> S3["Signal Series N"]
    S1 --> COMB["Signal Combiner (Majority / Weighted)"]
    S2 --> COMB
    S3 --> COMB
    W["Normalized Weights (sum = 1)"] --> COMB
    COMB --> OUT["Composite Signal Series (BUY | SELL | HOLD)"]
```

## Xử lý tín hiệu mâu thuẫn và quy tắc bỏ phiếu

1. **Majority Vote (`majority`)**:
   - Đếm số lần xuất hiện của `BUY`, `SELL` và `HOLD` trong tập block con tại nến `i`.
   - Tìm số phiếu lớn nhất `maxCount`. Nếu duy nhất một nhãn đạt `maxCount`, trả nhãn đó. Nếu hai hoặc ba nhãn cùng đạt `maxCount` (ví dụ 1 `BUY`, 1 `SELL`, 0 `HOLD` hoặc 1 `BUY`, 1 `SELL`, 1 `HOLD`), trả `HOLD` để đáp ứng quy tắc hòa trả `HOLD` (BT-65) [[1, Quy tắc dùng chung]](#ref-1).
2. **Weighted Vote (`weighted`)**:
   - Chuẩn hóa vector trọng số sao cho tổng bằng `1` (BT-66) [[1, Quy tắc dùng chung]](#ref-1). Nếu người gọi truyền trọng số chưa chuẩn hóa nhưng hợp lệ (tổng dương), combiner tự chuẩn hóa một cách tất định trước khi tính để bảo đảm hành vi giống nhau cho cả composite đã lưu lẫn cấu hình chưa lưu (BT-102).
   - Ánh xạ tín hiệu từng block: `BUY -> +1`, `SELL -> -1`, `HOLD -> 0`.
   - Tính `weightedSum = sum(normalizedWeight[k] * numericSignal[k])`.
   - Áp dụng ngưỡng tạo tín hiệu của Weighted (BT-95) [[1, Quy tắc dùng chung]](#ref-1): `weightedSum >= threshold` trả `BUY`, `weightedSum <= -threshold` trả `SELL`, phần còn lại trả `HOLD`. `CompositeStrategyDefinition` hỗ trợ trường tùy chọn `weightedThreshold` trong `(0, 1]` để ghi đè ngưỡng mặc định khi cần.

## Quyết định

| Chủ đề | Quyết định |
| --- | --- |
| Nến khởi động của composite | Lấy `max` của `getWarmupBars()` trên mọi block con; trước chỉ số đó composite luôn trả `HOLD` thay vì bỏ phiếu trên tập block thiếu dữ liệu |
| Chuẩn hóa lại trọng số tại ranh giới engine | Engine luôn gọi `normalizeCompositeWeights` cho chế độ `weighted` dù UI/API đã chuẩn hóa khi lưu, tránh lệch sai số làm tròn hoặc cấu hình chưa lưu |
| Tham số mặc định cho block từ Composite Builder | Builder chỉ gửi tên block (tối đa 5 block, có quick pick `MA + RSI + News` ở `apps/web`). Hàm `toCompositeStrategyDefinition` trong `packages/shared` đổi tên block thành định nghĩa đầy đủ. Giá trị mặc định đều là agent đề xuất: MA là `sma` 20/50 ở chế độ `trend` (cho block một ý kiến liên tục, vì chế độ `crossover` chỉ phát tín hiệu đúng một nến); RSI là 14/30/70 (ví dụ của Project Brief); Bollinger Bands là 20 nến, hệ số 2, `reversion` (mặc định phổ biến của công cụ biểu đồ); Support / Resistance là `lookback` 20, dung sai 0,5 %, `reversion` (không có nguồn ngoài); News Sentiment là `lookbackHours` 24, `buyThreshold` 0,2, `sellThreshold` -0,2, `minConfidence` 0,5, `minArticles` 1 (cùng bộ mặc định `news_sentiment` trong `packages/shared`). Stop loss và take profit của composite là `null` vì Builder chưa có ô nhập. Chờ product owner duyệt từng giá trị. |

## Rủi ro và giới hạn

- Khi kết hợp một strategy dạng cắt nhau tức thời (như MA Crossover) với các strategy dạng vùng (như RSI), tín hiệu `BUY`/`SELL` của MA chỉ xuất hiện đúng một nến nên có thể ít trùng thời điểm với block khác; cấu hình tham số của block cho phép chọn chế độ `crossover` hoặc `trend` để nghiên cứu cả hai cách bỏ phiếu.
- Composite lồng composite (nested composite) không nằm trong phạm vi hiện tại; schema chỉ cho phép kết hợp danh sách `SingleStrategyDefinition`.

## References

1. <a id="ref-1"></a>[Backtest](../UCs/backtest.md)
2. <a id="ref-2"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
3. <a id="ref-3"></a>[Strategy Engine & Extensibility](11-strategy.md)
