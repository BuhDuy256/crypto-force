# Kline và Ticker khác nhau gì, nến đang mở và nến đã đóng hoạt động thế nào trong Crypto Force?

Đọc file này để biết cấu trúc Kline và Ticker, vòng đời nến đang mở và nến đã đóng, cách `BinanceStreamProvider`, cache REST và Stream Hub xử lý nến đóng, cùng các điểm khác biệt giữa luồng REST và WebSocket.

## Tóm tắt

- **Kline (OHLCV)** tổng hợp giá và khối lượng trong một timeframe để vẽ nến; **Ticker** tóm tắt giá gần nhất và mức thay đổi 24 giờ cho sidebar [[1]](#ref-1).
- **Open Candle (`isClosed: false`)** vẫn đổi `high`, `low`, `close`, `volume`; **Closed Candle (`isClosed: true`)** là bản chốt cuối cùng của khung thời gian [[1]](#ref-1).
- WebSocket lấy `isClosed` trực tiếp từ cờ `k.x` của Binance; REST Binance không trả cờ này nên adapter so `closeTime < dataTime` theo đồng hồ API [[2]](#ref-2) [[3]](#ref-3) [[1]](#ref-1).
- Khi nhận nến có `isClosed: true`, callback `onCandleClosed` được nối tới `invalidateCandles(pair, timeframe)` của cache REST để lần backfill sau không trả snapshot cũ [[4]](#ref-4), và được `MarketDataStreamHub` gọi trước khi fan-out [[5]](#ref-5).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Nếu Frontend coi mỗi frame kline là một nến mới hoặc tự đoán nến đã đóng bằng đồng hồ máy khách, chart sẽ nhân đôi nến, vẽ nhầm nến chưa chốt hoặc đánh dấu đóng sớm hơn sự kiện thật từ nguồn. Crypto Force khóa nến theo `openTime` và chỉ chuyển trạng thái đóng khi dữ liệu nguồn báo đã đóng.

### So sánh Kline và Ticker

| Đặc điểm | Kline | Ticker |
| --- | --- | --- |
| Mục đích | Diễn biến giá trong một khung thời gian | Tóm tắt trạng thái thị trường 24 giờ |
| Dữ liệu chính | `open`, `high`, `low`, `close`, `volume` | `lastPrice`, `change24hPercent` |
| Phụ thuộc timeframe | Có (`1m`, `5m`, `1h`…) | Không, dùng cửa sổ 24 giờ |
| Hiển thị | Candlestick chart | Giá và biến động ở sidebar |
| REST Binance | `GET /api/v3/klines` [[3]](#ref-3) | `GET /api/v3/ticker/24hr` [[3]](#ref-3) |
| WebSocket stream | `<symbol>@kline_<interval>` [[2]](#ref-2) | `<symbol>@ticker` [[2]](#ref-2) |

### Open Candle và Closed Candle

| Thuộc tính | Open Candle | Closed Candle |
| --- | --- | --- |
| `isClosed` | `false` | `true` |
| Nguồn WebSocket | `k.x = false` | `k.x = true` [[2]](#ref-2) |
| Nguồn REST | `closeTime >= dataTime` | `closeTime < dataTime` [[3]](#ref-3) |
| `open` | Cố định | Cố định |
| `high`, `low`, `close` | Còn thay đổi | Giá trị chốt |
| `volume` | Có thể tăng | Khối lượng cuối cùng |

(Ví dụ giả định) Nến `BTCUSDT` khung `1m` mở lúc `10:00:00` với OHLCV `95.000 / 95.200 / 94.900 / 95.100 / 12,5`. Trong lúc mở, nhiều frame cùng `openTime` cập nhật tại chỗ; khi `10:00:59` qua, đồng hồ máy khách đã sang `10:01:00` nhưng nến vẫn phải chờ frame có `isClosed: true` từ Binance. Hết mốc thời gian trên đồng hồ máy khách chưa đồng nghĩa Frontend đã nhận được bản chốt.

### Mapping trường dữ liệu

`BinanceStreamProvider` đọc frame combined stream và chuẩn hóa như sau [[2]](#ref-2):

| Binance Kline (`k.*`) | Crypto Force | Binance Ticker | Crypto Force |
| --- | --- | --- | --- |
| `k.t` | `openTime` | `s` | `summary.pair` |
| `k.i` | `timeframe` | `c` | `summary.lastPrice` |
| `k.o`, `k.h`, `k.l`, `k.c` | `open`, `high`, `low`, `close` | `P` | `summary.change24hPercent` |
| `k.v` | `volume` | `E` (nếu có) | `sourceTime` |
| `k.x` | `isClosed` | thời điểm API nhận frame | `summary.dataTime` |
| `E` (nếu có) | `sourceTime` | | |
| thời điểm API nhận frame | `dataTime` | | |

Với nến, `dataTime` nằm ở cấp thông điệp `candle`; với summary, `dataTime` nằm trong đối tượng `summary` và được gắn bằng `now()` của API khi nhận frame [[2]](#ref-2) [[6]](#ref-6). Adapter REST `binance.provider.ts` đọc mảng 12 phần tử của `GET /api/v3/klines`, chỉ dùng vị trí `0` đến `6` là `openTime`, `open`, `high`, `low`, `close`, `volume`, `closeTime`, rồi đặt `isClosed: closeTime < dataTime` [[3]](#ref-3).

## 2. Cơ chế xử lý trong Crypto Force

Vòng đời một nến trong chart đi qua hai nguồn: REST snapshot cung cấp lịch sử gồm cả nến đang mở, còn WebSocket cung cấp bản cập nhật tại chỗ cho nến mở và bản chốt khi nến đóng.

```mermaid
stateDiagram-v2
    state "Chưa có nến" as ChuaCoNen
    state "Nến đang mở" as NenDangMo
    state "Nến đã đóng" as NenDaDong

    [*] --> ChuaCoNen
    ChuaCoNen --> NenDangMo: Nhận nến có isClosed false
    NenDangMo --> NenDangMo: Cùng openTime cập nhật tại chỗ
    NenDangMo --> NenDaDong: Nhận frame isClosed true
    NenDaDong --> NenDaDong: Bỏ qua bản trùng openTime
    NenDaDong --> NenDangMo: openTime mới mở nến kế tiếp
```

Trong `MarketDataStreamHub`, `handleCandle` dựng thông điệp `{ type: 'candle', pair, timeframe, candle, dataTime, sourceTime? }`, validate bằng `wsServerMessageSchema` của `packages/shared`, rồi mới làm các việc tiếp theo [[5]](#ref-5) [[6]](#ref-6). Nếu `event.candle.isClosed` là `true`, hub gọi `onCandleClosed(event.pair, event.timeframe)` trước khi fan-out; nếu không phải đóng nến thì bỏ qua bước vô hiệu hóa cache. Hub cập nhật `lastValidEventAt` của topic bằng `event.dataTime` rồi tuần tự hóa `JSON.stringify(parsed.data)` đúng một lần và gửi cùng chuỗi cho mọi subscriber của kênh [[5]](#ref-5).

```mermaid
sequenceDiagram
 participant X as Binance
 participant P as BinanceStreamProvider
 participant H as MarketDataStreamHub
 participant C as Cache REST
 participant W as Web client

 X-->>P: Frame kline đang mở
 P->>H: Event có isClosed false
 H->>H: Validate và serialize một lần
 H-->>W: Fan-out candle đang mở
 X-->>P: Frame kline đã đóng
 P->>H: Event có isClosed true
 H->>C: onCandleClosed xóa cache nến
 H-->>W: Fan-out candle đã đóng
 W->>W: Hợp nhất theo openTime và dataTime
```

`createMarketDataStreamHub` nhận callback `onCandleClosed` từ composition root; trong `index.ts`, callback này gọi thẳng `marketDataProvider.invalidateCandles(pair, timeframe)` trên cache decorator [[5]](#ref-5) [[4]](#ref-4). `CachedMarketDataProvider` không giữ cache theo thời gian vô hạn: mỗi entry nến có khóa `candles:<pair>:<timeframe>:<limit>`, TTL `5000 ms`, và `invalidateCandles` xóa mọi khóa có tiền tố `candles:<pair>:<timeframe>:` [[4]](#ref-4). TTL bắt đầu từ lúc provider resolve hoặc reject, và lỗi `MarketDataProviderError` cũng được giữ theo khóa trong cùng TTL [[4]](#ref-4) [[1]](#ref-1).

Phía Web, `mergeCandleEvent` của `market-candle-merge.ts` là hàm thuần quyết định kết quả hợp nhất [[7]](#ref-7):

- Event có `dataTime` nhỏ hơn `history.dataTime` hoặc `openTime` nhỏ hơn nến cuối thì bị bỏ qua.
- Cùng `openTime` với nến cuối đang mở thì thay thế tại chỗ OHLCV, `isClosed` và `dataTime`; cùng `openTime` với nến cuối đã đóng thì bỏ qua.
- `openTime` mới hơn nến cuối đã đóng thì nối vào cuối mảng, cắt bớt để giữ tối đa `500` nến hiển thị cộng `19` nến warm-up (tổng `519`).
- `openTime` mới hơn nhưng nến cuối trong snapshot vẫn đang mở thì trả `resync-required` để gọi REST backfill lại thay vì nối qua khoảng trống.

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Đánh đổi của cách chuẩn hóa

- **Hai nguồn `isClosed` khác nhau:** WebSocket tin cờ `k.x` của Binance, REST suy ra từ `closeTime < dataTime` theo đồng hồ API [[2]](#ref-2) [[3]](#ref-3) [[1]](#ref-1). Điều này giúp luồng trực tiếp giảm phụ thuộc lệch đồng hồ API với Binance, nhưng ở REST, một lệch đồng hồ nhỏ giữa hai máy chủ vẫn có thể làm nến sát biên bị đánh dấu đóng hoặc mở khác với cờ `k.x`.
- **Xóa cache nến đổi lấy một lần gọi Binance:** mỗi khi có nến đóng, cache nến của khóa `(pair, timeframe)` bị xóa; lượt REST backfill ngay sau đó sẽ miss và gọi Binance một lần (được single-flight gộp nếu nhiều request đến cùng lúc) [[4]](#ref-4). Đây là cái giá đã chấp nhận để tránh trả snapshot cũ ngay sau mốc đóng nến [[1]](#ref-1).
- **Ticker tách khỏi nến:** sidebar nhận kênh `summary` riêng, không dùng chung kênh `kline`; lỗi hoặc chậm ở một kênh không kéo theo kênh còn lại, nhưng client phải so `dataTime` riêng cho cả chart và sidebar [[7]](#ref-7) [[1]](#ref-1).

### Vấn đề đã kiểm trong code

- **Trường `lastValidEventAt` của `TopicEntry` được ghi nhưng không được đọc:** trong `market-data-stream.service.ts`, `lastValidEventAt` được gán ở `handleCandle` và `handleSummary` nhưng không có chỗ nào đọc giá trị này trong chính file [[5]](#ref-5). Việc phát hiện dữ liệu cũ hoàn toàn dựa vào khung `heartbeat` và timer 15 giây/30 giây phía Web, không dùng trạng thái này ở server.
- **REST lấy `dataTime` trước khi đọc xong body:** `binance.provider.ts` gán `const dataTime = now()` ngay sau khi `fetch` resolve (đã có header response), trước khi `await response.json()` hoàn tất [[3]](#ref-3). Thời gian đọc và parse body không được phản ánh vào `dataTime`; `isClosed: closeTime < dataTime` cũng dùng mốc sớm hơn thời điểm dữ liệu thực sự sẵn sàng trong API. Đây là chi tiết đo nhỏ nhưng ảnh hưởng tới biên nến.
- **`invalidateCandles` không xóa cache summary:** callback `onCandleClosed` chỉ gọi `invalidateCandles(pair, timeframe)`; map `summaries` trong `CachedMarketDataProvider` khóa theo `summary:<pair>` không bị chạm tới [[4]](#ref-4). Một client reconnect ngay sau mốc đóng nến có thể nhận summary REST còn hạn tối đa `5000 ms`; frame WebSocket kế tiếp hoặc hết TTL mới làm mới giá trị này.
- **Schema Adapter bỏ qua trường Binance và chấp nhận giá âm ở tầng parse:** `klineDataSchema` và `tickerDataSchema` là `z.object` không strict, nên các trường Binance ngoài danh sách khai báo bị loại bỏ; `E` là optional nên `sourceTime` có thể vắng mặt [[2]](#ref-2). Regex `decimalString` cho phép dấu `-`, nên chuỗi giá âm vẫn parse ở Adapter trước khi bị schema nến `z.number().positive()` hoặc Hub loại bỏ [[2]](#ref-2) [[6]](#ref-6).
- **Ticker chỉ mang ba trường dữ liệu:** `tickerDataSchema` chỉ lấy `s`, `c`, `P`, và `marketSummarySchema` chỉ có `pair`, `lastPrice`, `change24hPercent`, `dataTime` [[2]](#ref-2) [[6]](#ref-6). Binance trả payload `24hrTicker` giàu trường hơn (open/high/low/volume/quote volume…), nhưng Crypto Force loại bỏ khi parse; sidebar không thể hiển thị các chỉ số 24 giờ khác nếu không mở rộng contract.
- **Rủi ro đồng hồ API chạy lùi (`Inferred`):** `dataTime` dùng `Date.now` của API; `mergeCandleEvent` và `handleServerMessage` so `event.dataTime < current.dataTime` để chặn dữ liệu cũ [[7]](#ref-7) [[5]](#ref-5). Nếu đồng hồ máy chủ API bị chỉnh lùi trong lúc chạy, các frame mới có thể mang `dataTime` nhỏ hơn mốc đã áp dụng và bị client bỏ qua cho tới khi đồng hồ vượt lại mốc cũ; đây là suy luận từ việc so sánh `Date.now` không có cơ chế bù trừ số học.

## 4. Câu hỏi follow-up thường gặp

**Vì sao REST và WebSocket xác định nến đã đóng theo hai cách khác nhau?**

Binance WebSocket cung cấp sẵn cờ `k.x`, còn REST `/api/v3/klines` chỉ trả `closeTime` và không có cờ đóng; `binance.provider.ts` so `closeTime < dataTime` theo đồng hồ API lúc nhận response [[2]](#ref-2) [[3]](#ref-3). Luồng WebSocket vì vậy chính xác hơn ở biên nến nếu đồng hồ API lệch với Binance [[1]](#ref-1).

**Vì sao phải gọi `onCandleClosed` để xóa cache REST?**

Cache REST TTL 5 giây có thể đang giữ snapshot chụp trước mốc đóng nến. Nếu client reconnect ngay sau khi nến đóng, snapshot cũ sẽ đánh dấu nến đó là `isClosed: false`; `invalidateCandles` buộc lần backfill kế tiếp lấy bản chốt mới từ Binance thay vì trả cache cũ [[5]](#ref-5) [[4]](#ref-4) [[1]](#ref-1).

**Client xử lý nến trùng hoặc đến muộn như thế nào?**

`mergeCandleEvent` bỏ event có `dataTime` nhỏ hơn mốc hiện tại hoặc `openTime` nhỏ hơn nến cuối; event cùng `openTime` với nến đang mở thì cập nhật tại chỗ, với nến đã đóng thì bị bỏ qua; nếu thiếu biên đóng nến thì trả `resync-required` để gọi REST lại [[7]](#ref-7).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[binance-stream.provider.ts](../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
3. <a id="ref-3"></a>[binance.provider.ts](../../../apps/api/src/providers/market-data/binance.provider.ts)
4. <a id="ref-4"></a>[cached-market-data.provider.ts](../../../apps/api/src/providers/market-data/cached-market-data.provider.ts)
5. <a id="ref-5"></a>[market-data-stream.service.ts](../../../apps/api/src/services/market-data-stream.service.ts)
6. <a id="ref-6"></a>[market-data.schema.ts](../../../packages/shared/src/schemas/market-data.schema.ts)
7. <a id="ref-7"></a>[market-candle-merge.ts](../../../apps/web/app/utils/market-candle-merge.ts)
