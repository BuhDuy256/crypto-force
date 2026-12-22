# Người mua và người bán khớp lệnh trên Order Book như thế nào, và Binance tổng hợp Trade thành dữ liệu Market Data ra sao?

Đọc file này để biết điều kiện khớp lệnh giới hạn, Price–Time Priority, slippage, cách Trade được tổng hợp thành Kline và Ticker, và vì sao Crypto Force chỉ mô phỏng slippage bằng tỷ lệ bps cố định thay vì mô hình hóa độ sâu Order Book.

## Tóm tắt

- **Buyer (Limit Buy)** đặt giá tối đa sẵn sàng trả, **Seller (Limit Sell)** đặt giá tối thiểu sẵn sàng nhận; hai lệnh chỉ có thể khớp khi `Buy Price >= Sell Price` [[1]](#ref-1).
- **Giá khớp không phải trung bình** của giá mua và giá bán: trong khớp lệnh liên tục trên HOSE, giá khớp lấy theo lệnh đối ứng đang chờ trên Order Book [[1]](#ref-1); cùng mức giá thì lệnh vào trước được ưu tiên trước theo nguyên tắc Price–Time Priority [[1]](#ref-1) [[2]](#ref-2).
- Market Order lớn có thể khớp qua nhiều mức giá trên Order Book, tạo ra **slippage**; Crypto Force hiện chỉ nhận **Kline** và **Ticker** đã được Binance tổng hợp từ các Trade, không nhận Order Book hay danh sách Trade thô [[3]](#ref-3).
- Trong backtest, slippage của Crypto Force là một tỷ lệ cố định từ `config.slippageBps`, áp lên giá mở lệnh và giá đóng lệnh độc lập với khối lượng lệnh, độ sâu sổ lệnh hay thanh khoản của từng pair [[4]](#ref-4).

## 1. Điều gì xảy ra phía sau khi giá nhảy trên chart?

Một lệnh Market Buy `1 BTC` đi qua Order Book bán có ba mức giá sẽ khớp từng phần và để lại một mức giá trung bình cao hơn mức ask tốt nhất. Hiện tượng này là slippage, và nó giải thích vì sao cây nến trên chart không cho biết một lệnh lớn thực sự khớp ở giá nào.

### Điều kiện khớp lệnh giới hạn

| Buyer | Seller | Kết quả |
| --- | --- | --- |
| Mua ≤ 105 | Bán ≥ 100 | Có thể khớp |
| Mua ≤ 100 | Bán ≥ 105 | Không khớp, nằm chờ trên Order Book |
| Mua ≤ 100 | Bán ≥ 100 | Có thể khớp |

Khi giá giao nhau (`Seller = 100`, `Buyer = 105`), giá khớp không mặc định là `102,5`. Theo quy tắc khớp lệnh liên tục trên HOSE, giá khớp lấy theo lệnh đối ứng đang nằm chờ [[1]](#ref-1):

| Thứ tự đặt lệnh | Giá khớp | Lý do |
| --- | ---: | --- |
| Seller bán 100 đang chờ → Buyer đặt mua ≤ 105 | 100 | Giá của lệnh bán đang chờ |
| Buyer mua 105 đang chờ → Seller đặt bán ≥ 100 | 105 | Giá của lệnh mua đang chờ |

### Order Book và slippage

(Ví dụ giả định) Order Book có Bid cao nhất là `100`, Ask thấp nhất là `101`, spread bằng `1`:

| Buy — Bid | Khối lượng | Sell — Ask | Khối lượng |
| ---: | ---: | ---: | ---: |
| 100 | 10 | 101 | 15 |
| 99 | 20 | 102 | 25 |
| 98 | 35 | 103 | 40 |

(Ví dụ giả định) Market Buy `1 BTC` trên sổ lệnh bán `95.000 (0,5 BTC)`, `95.100 (0,3 BTC)`, `95.200 (0,7 BTC)` khớp qua ba mức:

```mermaid
flowchart TD
 A["Market Buy: 1 BTC"]
 B["Khớp 0,5 BTC tại 95.000"]
 C["Khớp 0,3 BTC tại 95.100"]
 D["Khớp 0,2 BTC tại 95.200"]
 E["Giá trung bình trước phí: 95.070"]

 A --> B --> C --> D --> E
```

Slippage xuất hiện vì lệnh lớn tiêu thụ hết thanh khoản ở mức giá tốt nhất rồi tràn sang mức kế tiếp. Cùng một cây nến có thể ghi nhận giá cao nhất `95.200`, nhưng không ai nhìn thấy từ Kline rằng lệnh `1 BTC` kia bị trượt trung bình `70` so với mức ask đầu tiên.

### Continuous Matching và Periodic Call Auction

| Đặc điểm | Continuous Matching | Periodic Call Auction |
| --- | --- | --- |
| Thời điểm khớp | Ngay khi có lệnh tương thích | Tại thời điểm xác định như mở hoặc đóng cửa |
| Xác định giá | Theo lệnh đối ứng đang chờ trên HOSE [[1]](#ref-1) | Chọn mức giá tối đa hóa khối lượng khớp theo quy tắc HOSE [[1]](#ref-1) |

Price–Time Priority quyết định thứ tự khớp trong cùng một mức giá: giá tốt hơn được ưu tiên trước, cùng giá thì lệnh vào trước được khớp trước [[1]](#ref-1) [[2]](#ref-2). Vì vậy khối lượng và thứ tự lệnh trên sổ quyết định phần nào của lệnh lớn bị trượt giá.

## 2. Cơ chế xử lý trong Crypto Force

Crypto Force đứng sau Matching Engine của Binance: mỗi Trade được Binance gộp vào Kline theo khung thời gian và vào Ticker 24 giờ, sau đó Backend chỉ chuẩn hóa hai loại dữ liệu tổng hợp này cho biểu đồ và sidebar.

```mermaid
flowchart LR
 A["Lệnh mua và bán"] --> B["Order Book Binance"]
 B --> C["Matching Engine Binance"]
 C --> D["Trades"]
 D --> E["Kline và Ticker"]
 E --> F["Adapter Market Data của API"]
 F --> G["Market Data Service và Stream Hub"]
 G --> H["Chart và Sidebar"]
```

Backend chỉ có hai interface cung cấp dữ liệu thị trường. `MarketDataProvider` phục vụ REST gồm `getCandles` và `getSummary`; `MarketDataStreamProvider` phục vụ luồng trực tiếp gồm `subscribe`, `unsubscribe`, `onCandle`, `onSummary`, `onStatus`, `close` [[3]](#ref-3). Adapter REST trong `binance.provider.ts` gọi `GET /api/v3/klines` và đọc bảy vị trí đầu của mảng Binance (`openTime`, `open`, `high`, `low`, `close`, `volume`, `closeTime`), rồi gọi `GET /api/v3/ticker/24hr` cho `lastPrice` và `priceChangePercent` [[5]](#ref-5). Adapter WebSocket trong `binance-stream.provider.ts` subscribe đúng hai dạng stream `<symbol>@kline_<interval>` và `<symbol>@ticker`, chuẩn hóa `k.t`, `k.o`, `k.h`, `k.l`, `k.c`, `k.v`, `k.x` thành nến và `s`, `c`, `P` thành summary [[6]](#ref-6).

Schema dùng chung chỉ định nghĩa kênh `kline` theo `pair` và `timeframe`, kênh `summary` theo `pair`, cùng kênh `signal` cho tín hiệu strategy; không có kênh `depth`, `bookTicker` hay `aggTrade` [[7]](#ref-7). Vì vậy Crypto Force không thể tái dựng Order Book, không biết khối lượng chờ ở bid/ask, không biết bên mua hay bên bán chủ động, và không biết lệnh có bị khớp từng phần qua nhiều mức giá hay không.

Trong backtest, `simulateTrades` nhận mảng nến đã đóng theo từng khung thời gian và thực hiện kế hoạch trượt giá bằng công thức cố định [[4]](#ref-4):

- `slippageRate = config.slippageBps / 10_000`.
- Khi mở lệnh tại `bar.open` của nến kế tiếp, giá vào là `rawEntryPrice * (1 + slippageRate)` cho LONG hoặc `rawEntryPrice * (1 - slippageRate)` cho SHORT.
- Khi đóng lệnh tại giá mở, stop loss, take profit hoặc giá đóng nến cuối, giá ra bị trừ hoặc cộng `slippageRate` theo chiều bất lợi.
- `entrySlippageUsd` và `exitSlippageUsd` được ghi nhận riêng để bảo toàn phương trình `grossPnlUsd - feeUsd - slippageUsd = netPnlUsd`.

Cách mô phỏng này chỉ cần OHLCV và giữ được thứ tự khớp lệnh cố định trong mỗi nến theo quyết định kỹ thuật về thứ tự khớp lệnh và kế toán `float64` (ADR-013) [[8]](#ref-8), nhưng không phải mô hình Order Book.

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Đánh đổi của thiết kế dữ liệu tổng hợp

Việc chỉ nhận Kline và Ticker giúp Adapter gọn, schema nhỏ và backtest chạy nhanh trên 100.000 nến, nhưng đổi lại là mô phỏng giao dịch thiếu các khía cạnh sau của Order Book thực:

- **Slippage không phụ thuộc kích thước hoặc thanh khoản:** `simulate-trades.ts` dùng cùng một `slippageRate` cho BTCUSDT, ETHUSDT và SOLUSDT dù độ sâu sổ lệnh khác nhau. Một lệnh chiếm toàn bộ `cashEquity` không bị kiểm tra so với `bar.volume`; mã nguồn `simulate-trades.ts` không đọc trường `volume` của nến khi tính quantity [[4]](#ref-4).
- **Không có trạng thái sổ lệnh tại thời điểm khớp:** stop loss và take profit được giả định khớp đúng mức giá đặt (sau khi cộng trừ `slippageRate`) khi nến chạm mức đó; khi cả stop loss và take profit cùng nằm trong biên độ một nến, code ưu tiên stop loss trước mà không cần mô hình intrabar tick [[4]](#ref-4) [[8]](#ref-8).
- **Không phân biệt maker/taker hay phí theo bậc thanh khoản:** phí vào và phí ra dùng chung `config.feePercent`, không có thông tin bên chủ động hay loại lệnh từ Order Book [[4]](#ref-4).
- **Không có spread và độ trượt giữa bid/ask:** Ticker chỉ có `lastPrice` và `change24hPercent`; Kline chỉ có OHLCV, nên spread, bid/ask imbalance và khối lượng chờ không tồn tại trong mô hình dữ liệu [[7]](#ref-7).

### Khoảng trống đã kiểm trong code

- **Adapter bỏ các trường Binance có thể dùng cho phân tích dòng lệnh:** `klineDataSchema` của `binance-stream.provider.ts` chỉ khai báo `t`, `i`, `o`, `h`, `l`, `c`, `v`, `x`; các trường Binance như số lệnh, khối lượng quote, khối lượng taker buy bị `z.object` loại bỏ khi parse [[6]](#ref-6). Ở REST, `klineSchema` là tuple 12 phần tử nhưng mapping chỉ đọc vị trí `0` đến `6`; các vị trí còn lại bị bỏ [[5]](#ref-5). Vì vậy không thể suy ra áp lực mua/bán chủ động từ dữ liệu đã chuẩn hóa.
- **Ticker bị cắt còn ba trường:** `tickerDataSchema` chỉ lấy `s`, `c`, `P` và thời điểm `E`; `marketSummarySchema` chỉ có `pair`, `lastPrice`, `change24hPercent`, `dataTime` [[6]](#ref-6) [[7]](#ref-7). Không có 24h high/low/volume hay số lệnh.
- **Chuỗi giá trong adapter cho phép dấu âm:** `decimalString` dùng regex `/^-?\d+(?:\.\d+)?$/` nên giá âm vẫn parse thành công ở Adapter; lỗi bị phát hiện muộn hơn ở schema nến hoặc Hub và bị ghi log là frame lỗi [[5]](#ref-5) [[6]](#ref-6). Đây là chi tiết biên của validation, không phải mô hình Order Book.
- **Không có ingest Order Book hoặc Trade thô:** `MarketDataStreamChannel` được định nghĩa là `Exclude<MarketChannel, { kind: 'signal' }>`, nên chỉ còn `kline` và `summary`; `MarketDataProvider` cũng không có phương thức lấy depth hay trades [[3]](#ref-3). Nếu strategy cần tín hiệu từ sổ lệnh hoặc phân loại lệnh chủ động, cần mở rộng contract, adapter, Hub và engine chứ không chỉ thêm một trường vào nến.

## 4. Câu hỏi follow-up thường gặp

**Vì sao giá khớp không phải trung bình cộng của giá mua và giá bán?**

Vì trong khớp lệnh liên tục, lệnh đến sau khớp theo giá của lệnh đối ứng đang nằm chờ trên sổ: nếu lệnh bán `100` đang chờ và người mua sẵn sàng trả tới `105`, giá khớp là `100` chứ không phải `102,5` [[1]](#ref-1).

**Crypto Force có mô phỏng slippage theo Order Book không?**

Không. `simulateTrades` dùng `config.slippageBps / 10_000` như một tỷ lệ cố định áp lên giá vào và giá ra; code không đọc khối lượng nến hay độ sâu sổ lệnh để tính trượt giá từng phần [[4]](#ref-4).

**Muốn backtest có partial fill và market impact cần thay đổi gì?**

Cần bổ sung nguồn dữ liệu Order Book hoặc Trade thô vào `MarketDataProvider`/`MarketDataStreamProvider`, schema kênh tương ứng, sau đó thay công thức giá vào/ra trong `simulateTrades` bằng mô hình khớp theo mức giá và khối lượng. Hiện schema kênh chỉ có `kline`, `summary`, `signal` và nến đã chuẩn hóa mất các trường số lệnh và khối lượng taker buy [[7]](#ref-7) [[5]](#ref-5) [[6]](#ref-6).

## References

1. <a id="ref-1"></a>[Quy định giao dịch cổ phiếu — SSI](https://www.ssi.com.vn/khach-hang-ca-nhan/quy-dinh-giao-dich/quy-dinh-giao-dich-co-phieu), truy cập ngày 2026-12-22
2. <a id="ref-2"></a>[Quy định giao dịch của HOSE — FPTS](https://www.fpts.com.vn/ho-tro-khach-hang/giao-dich-chung-khoan/huong-dan-giao-dich-co-phieu/quy-dinh-giao-dich/quy-dinh-giao-dich-cua-hose/), truy cập ngày 2026-12-22
3. <a id="ref-3"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
4. <a id="ref-4"></a>[simulate-trades.ts](../../../packages/engine/src/backtesting/simulate-trades.ts)
5. <a id="ref-5"></a>[binance.provider.ts](../../../apps/api/src/providers/market-data/binance.provider.ts)
6. <a id="ref-6"></a>[binance-stream.provider.ts](../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
7. <a id="ref-7"></a>[market-data.schema.ts](../../../packages/shared/src/schemas/market-data.schema.ts)
8. <a id="ref-8"></a>[Architectural Decisions](../../architecture/30-decisions.md)
