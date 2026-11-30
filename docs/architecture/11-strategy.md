# Strategy Engine & Extensibility

Đọc file này để biết cách Strategy Engine hoạt động và cách thêm Strategy mới mà ít ảnh hưởng đến hệ thống hiện tại.

## Drivers

| Driver | Cơ chế đáp ứng |
| --- | --- |
| Thêm Strategy mới dùng được ngay trong backtest, composite và Search mà không sửa code của backtest, evaluation, Search, API hay UI (QA-01) [[1, Modifiability]](#ref-1) | Giao diện `StrategyPlugin` và `StrategyRegistry` tách định nghĩa tham số và sinh tín hiệu của từng strategy khỏi backtester và combiner [[4, ADR-012]](#ref-4) |
| Chỉ tạo rules từ các indicator được hỗ trợ trong MVP (SE-37) và chặn lưu hoặc chạy khi thiếu điều kiện vào/thoát lệnh (SE-41, SE-42, BT-97) [[2, Quy tắc dùng chung]](#ref-2) [[3, Cấu hình và chạy backtest thủ công]](#ref-3) | Schema Zod có phân biệt theo `kind` trong `packages/shared` kiểm tra tham số từng loại strategy trước khi thực thi |
| Tín hiệu tại một nến chỉ dùng dữ liệu tới hết nến đó, không dùng nến tương lai (BT-48) [[3, Cấu hình và chạy backtest thủ công]](#ref-3) | Mọi indicator và `StrategyPlugin.generateSignals` tính tuần tự theo chỉ số `0..t`; không truy cập phần tử sau `t` |
| Chiều lệnh đi theo rules của strategy khi không có rule SHORT (BT-70) [[3, Quy tắc dùng chung]](#ref-3) | Cờ `allowShort` trên `SingleStrategyDefinition` quyết định simulator có mở SHORT từ tín hiệu `SELL` hay chỉ đóng LONG |
| Nến phẳng hoặc khối lượng bằng 0 không tạo `NaN` hay lỗi run (BT-106) [[3, Quy tắc dùng chung]](#ref-3) | Indicator trả giá trị hữu hạn khi mẫu số bằng 0 (RSI trả `50`, độ lệch chuẩn Bollinger trả `0`, Support/Resistance trả `HOLD` khi hai biên trùng nhau) |
| Chạy lại cùng đầu vào và phiên bản engine luôn cho kết quả khớp nhau (BT-111) [[3, Quy tắc dùng chung]](#ref-3) | Toàn bộ hàm trong `packages/engine` không I/O, không đọc đồng hồ hệ thống, không đọc biến môi trường và không dùng ngẫu nhiên không có seed [[5, Shared và Engine]](#ref-5) |

## Thành phần và ranh giới

`packages/engine` tổ chức phần Strategy thành ba nhóm thuần túy không I/O:

- **`indicators/`**: Các hàm tính chuỗi chỉ báo từ mảng nến OHLCV bằng `float64`: `calculateSma`, `calculateEma`, `calculateRsi`, `calculateBollingerBands` và `calculateSupportResistance`. Mỗi hàm trả mảng cùng độ dài với mảng nến đầu vào; vị trí chưa đủ nến khởi động mang giá trị `null`.
- **`strategies/`**: Định nghĩa giao diện `StrategyPlugin`, sổ đăng ký `StrategyRegistry` và 4 plugin của MVP (`maCrossoverStrategy`, `rsiStrategy`, `bollingerBandsStrategy`, `supportResistanceStrategy`). Mỗi plugin khai báo `kind`, hàm tính số nến khởi động tối thiểu (`getWarmupBars`) và hàm sinh chuỗi tín hiệu (`generateSignals`).
- **`packages/shared` (`engine.schema.ts`)**: Giữ hợp đồng dữ liệu Zod dùng chung (`SingleStrategyDefinition`, `CompositeStrategyDefinition`, `ExecutableStrategyDefinition`) để Web, API, Worker và Engine dùng chung một cấu trúc kiểm tra dữ liệu [[4, ADR-012]](#ref-4).

```mermaid
flowchart LR
    C["Candles (OHLCV)"] --> IND["indicators/ (SMA, EMA, RSI, BB, S/R)"]
    DEF["ExecutableStrategyDefinition (packages/shared)"] --> REG["StrategyRegistry"]
    REG --> P1["MA Crossover Plugin"]
    REG --> P2["RSI Plugin"]
    REG --> P3["Bollinger Bands Plugin"]
    REG --> P4["Support / Resistance Plugin"]
    IND --> P1
    IND --> P2
    IND --> P3
    IND --> P4
    P1 --> SIG["Signal Series (BUY | SELL | HOLD)"]
    P2 --> SIG
    P3 --> SIG
    P4 --> SIG
```

## Cơ chế chỉ báo và sinh tín hiệu

Mọi chỉ báo chỉ đọc nến từ chỉ số `0` tới `i` để bảo vệ tính nhân quả (BT-48) [[3, Cấu hình và chạy backtest thủ công]](#ref-3):

| Chỉ báo / Plugin | Công thức tính | Điều kiện `BUY` / `SELL` | Xử lý nến phẳng (BT-106) |
| --- | --- | --- | --- |
| SMA (`period`) | Trung bình cộng giá `close` trên `[i - period + 1 .. i]` | — | Giữ nguyên giá `close` hữu hạn |
| EMA (`period`) | Khởi tạo tại `period - 1` bằng SMA, sau đó `close * k + prev * (1 - k)` với `k = 2 / (period + 1)` | — | Giữ nguyên giá `close` hữu hạn |
| RSI (`period`) | Làm mượt Wilder cho trung bình gain/loss từ chỉ số `period` | `rsi <= oversold` → `BUY`; `rsi >= overbought` → `SELL` | Khi cả `avgGain` và `avgLoss` bằng `0` trả `50`; khi chỉ `avgLoss` bằng `0` trả `100` |
| Bollinger Bands (`period`, `stdDevMultiplier`, `mode`) | `middle = SMA(period)`, độ lệch chuẩn tổng thể `sigma`, `upper/lower = middle ± m * sigma` | `mode = reversion`: `close <= lower` → `BUY`, `close >= upper` → `SELL`. `mode = breakout`: ngược lại, `close >= upper` → `BUY`, `close <= lower` → `SELL` (chỉ khi `upper > lower`) | Khi `sigma = 0` (`upper === lower`), trả `HOLD` để không tạo tín hiệu giả |
| Support / Resistance (`lookback`, `tolerancePercent`, `mode`) | `support = min(low)` và `resistance = max(high)` trên `lookback` nến liền trước `[i - lookback .. i - 1]` | `mode = reversion`: `close <= support * (1 + tol)` → `BUY`, `close >= resistance * (1 - tol)` → `SELL`. `mode = breakout`: `close > resistance * (1 + tol)` → `BUY`, `close < support * (1 - tol)` → `SELL` | Khi `support === resistance`, trả `HOLD` |
| MA Crossover (`fastPeriod`, `slowPeriod`, `maType`) | Tính hai chuỗi MA nhanh và chậm; `fastPeriod < slowPeriod` | `BUY` khi `fast` cắt lên `slow`; `SELL` khi `fast` cắt xuống `slow` | Hai đường bằng nhau trả `HOLD` |

Số nến khởi động (`getWarmupBars`) là số nến tối thiểu trước chỉ số bắt đầu giao dịch để plugin tạo được tín hiệu hợp lệ. Nến nằm trong vùng khởi động luôn trả `HOLD`.

## Quy trình thêm Strategy mới

Để đáp ứng kịch bản thêm Strategy mới không sửa phần lõi (QA-01) [[1, Modifiability]](#ref-1):

1. Thêm nhánh schema tham số của strategy mới vào `singleStrategyDefinitionSchema` trong `packages/shared/src/schemas/engine.schema.ts` (nếu cần contract chung với UI/API).
2. Tạo file plugin mới trong `packages/engine/src/strategies/` cài giao diện `StrategyPlugin` (`kind`, `getWarmupBars`, `generateSignals`).
3. Đăng ký plugin vào `defaultStrategyRegistry` trong `packages/engine/src/strategies/registry.ts`.

Các module `combinations/`, `backtesting/` và `evaluation/` chỉ làm việc qua `StrategyRegistry` và chuỗi `Signal`, nên không cần chỉnh sửa khi thêm strategy thứ năm (ví dụ MACD).

## Quyết định

| Chủ đề | Quyết định |
| --- | --- |
| Tách contract thực thi khỏi mô tả chữ của UI | `packages/engine` nhận `ExecutableStrategyDefinition` có cấu trúc Zod chặt, không phân tích chuỗi mô tả tự nhiên [[4, ADR-012]](#ref-4) |
| Chuẩn làm mượt RSI và độ lệch chuẩn Bollinger | Dùng Wilder smoothing cho RSI và độ lệch chuẩn tổng thể cho Bollinger Bands, khớp cách tính mặc định của TradingView và TA-Lib |
| Cửa sổ Support / Resistance | Tính trên `lookback` nến đóng liền trước `[i - lookback .. i - 1]` để loại trừ tự tham chiếu và bảo đảm không dùng dữ liệu tương lai (BT-48) |

## Rủi ro và giới hạn

- Mỗi plugin hiện chỉ đọc một indicator. Điều kiện kết hợp AND/OR trong một strategy và rule thoát lệnh riêng chưa có; thiết kế đề xuất nằm ở ADR-015 (Proposed) trong [Architectural Decisions](30-decisions.md#adr-015-mở-rộng-strategy-bằng-plugin-rule_set-có-điều-kiện-andor-thay-vì-chỉ-một-indicator).
- Các plugin trong MVP sinh tín hiệu từ dữ liệu OHLCV thuần; điều kiện sentiment từ News chưa thuộc phạm vi hiện tại và sẽ được nối qua một loại input mở rộng ở increment sau.
- Quá trình chuyển đổi mô tả tự nhiên hoặc nội dung URL sang `ExecutableStrategyDefinition` nằm ngoài `packages/engine` vì phụ thuộc I/O và dịch vụ phân tích bên ngoài.

## References

1. <a id="ref-1"></a>[Quality Attributes](../UCs/quality-attributes.md)
2. <a id="ref-2"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
3. <a id="ref-3"></a>[Backtest](../UCs/backtest.md)
4. <a id="ref-4"></a>[Architectural Decisions](30-decisions.md)
5. <a id="ref-5"></a>[Project Structure](../conventions/project-structure.md)
