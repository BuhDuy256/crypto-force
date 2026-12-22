# Q06 - Kline và Ticker là gì? Nến đang mở và nến đã đóng khác nhau như thế nào?

Đọc file này để biết cấu trúc dữ liệu Kline và Ticker từ Binance, vòng đời của một nến đang mở so với nến đã đóng và cách Backend Crypto Force chuẩn hóa, vô hiệu hóa cache khi nến đóng.

## Tóm tắt

- **Kline (OHLCV):** Tổng hợp giá và khối lượng trong một timeframe cố định (`1m`, `5m`, `1h`…) để vẽ biểu đồ nến.
- **Ticker:** Tóm tắt thị trường gồm `lastPrice` và phần trăm thay đổi 24 giờ cho sidebar.
- **Open Candle (`isClosed: false`)** vẫn tiếp tục biến động High/Low/Close/Volume; **Closed Candle (`isClosed: true`)** là giá trị cuối cùng của khung thời gian [[1]](#ref-1) [[2]](#ref-2).
- Khi nhận nến đã đóng, `MarketDataStreamHub` gọi `onCandleClosed` để làm mới REST cache [[1]](#ref-1) [[4]](#ref-4).

## 1. So sánh Kline và Ticker

| Đặc điểm | Kline | Ticker |
| --- | --- | --- |
| Mục đích | Biểu diễn diễn biến giá trong một khung thời gian | Tóm tắt trạng thái thị trường |
| Dữ liệu chính | `open`, `high`, `low`, `close`, `volume` | `lastPrice`, `change24hPercent` |
| Phụ thuộc timeframe | Có (`1m`, `5m`, `1h`…) | Không (cửa sổ 24 giờ) |
| Hiển thị | Candlestick chart | Giá và biến động ở sidebar |
| REST API Binance | `/api/v3/klines` [[3]](#ref-3) | `/api/v3/ticker/24hr` [[3]](#ref-3) |
| WebSocket stream | `btcusdt@kline_1m` [[2]](#ref-2) | `btcusdt@ticker` [[2]](#ref-2) |

## 2. Open Candle và Closed Candle

| Thuộc tính | Open Candle | Closed Candle |
| --- | --- | --- |
| `isClosed` | `false` | `true` (`k.x = true` từ Binance [[2]](#ref-2)) |
| `open` | Cố định | Cố định |
| `high` / `low` / `close` | Còn thay đổi | Giá trị chốt |
| `volume` | Có thể tăng | Khối lượng cuối cùng |

Hết mốc thời gian của nến trên đồng hồ máy khách chưa đồng nghĩa Frontend đã nhận được event đóng nến; Frontend vẫn dựa vào sự kiện từ nguồn.

Ví dụ giả định cho nến `BTCUSDT` khung `1m`: mở lúc `10:00:00` với OHLCV `95.000 / 95.200 / 94.900 / 95.100 / 12,5`. Trong lúc mở (`isClosed: false`), các bản tin cùng `openTime` cập nhật tại chỗ; khi `isClosed: true`, giá trị được chốt.

## 3. Mapping trường dữ liệu trong `BinanceStreamProvider`

| Binance Kline (`k.*`) | Crypto Force | Binance Ticker | Crypto Force |
| --- | --- | --- | --- |
| `k.t` | `openTime` | `s` | `pair` |
| `k.i` | `timeframe` | `c` | `lastPrice` |
| `k.o` / `k.h` / `k.l` / `k.c` | `open` / `high` / `low` / `close` | `P` | `change24hPercent` |
| `k.v` / `k.x` | `volume` / `isClosed` | `E` | `sourceTime` (nếu có) |

`dataTime` ghi nhận thời điểm Backend chuẩn hóa dữ liệu [[2]](#ref-2). Khi Frontend nhận event, `openTime` xác định nến đích và `dataTime` giúp chặn cập nhật cũ ghi đè dữ liệu mới [[1]](#ref-1).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[binance-stream.provider.ts](../../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
3. <a id="ref-3"></a>[binance.provider.ts](../../../../apps/api/src/providers/market-data/binance.provider.ts)
4. <a id="ref-4"></a>[market-data-stream.service.ts](../../../../apps/api/src/services/market-data-stream.service.ts)
