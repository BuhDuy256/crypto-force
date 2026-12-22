# Có thực sự cần Backend Proxy cho Binance Public Market Data không, và `RealtimeSignalService` làm thay đổi lập luận này ra sao?

Đọc file này để biết cách phản biện quyết định `Browser → Backend → Binance` của Crypto Force so với kết nối trực tiếp từ trình duyệt, sự thay đổi của bài toán khi hệ thống bổ sung `RealtimeSignalService`, và những vấn đề thực tế đang tồn tại trong implementation hiện tại.

## Tóm tắt

- Ở giai đoạn chỉ hiển thị nến và ticker công khai từ Binance, quyết định bắt buộc đi qua Backend Proxy (ADR-009) có dấu hiệu lập luận vòng tròn khi loại phương án Direct vì vi phạm ràng buộc Frontend không gọi Binance (QA-09), và benchmark `B1 → B2` chỉ chứng minh hiệu quả của Shared Subscriptions *bên trong Proxy* chứ chưa đo đối chứng với Direct [[1]](#ref-1) [[2]](#ref-2).
- Khi Crypto Force triển khai `RealtimeSignalService`, bức tranh thay đổi thực chất: Backend nay thực sự là một **consumer của live stream** để chấm tín hiệu chiến lược riêng trong Strategy Library (`strategyService.getDetail`) và ghép dữ liệu sentiment 24 giờ từ PostgreSQL (`newsSentimentSource.listSentimentForWindow`), việc mà trình duyệt gọi thẳng Binance không tự thực hiện được [[3]](#ref-3) [[4]](#ref-4).
- Đánh đổi lớn nhất nằm ở tầng thực thi hiện tại của Proxy: `market-data.ws.ts` chưa tự đăng ký `kline` khi client chỉ subscribe `signal`, mỗi tick qua throttle vẫn truy vấn DB và tính lại toàn bộ cửa sổ hơn 500 nến trên main thread API, và `candleCache` của `RealtimeSignalService` không phát hiện lỗ hổng nến đóng khi upstream gián đoạn [[3]](#ref-3) [[4]](#ref-4).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Khi chỉ nhìn vào tính năng biểu đồ giá ban đầu, một câu hỏi phỏng vấn rất sắc bén là: *“Binance mở sẵn WebSocket công khai miễn phí, sao không để trình duyệt nối thẳng tới Binance cho nhẹ server, mà phải dựng cả WebSocket Gateway, `MarketDataStreamHub`, quản lý `refCount`, xử lý slow consumer rồi chịu thêm một điểm lỗi chung?”*

Nếu trả lời theo quán tính bằng ba lý do quen thuộc — *“để có Shared Subscriptions, để che adapter Binance và để xác thực người dùng”* — câu trả lời sẽ lộ ngay hai điểm yếu:

- **Shared Subscriptions** giải quyết bài toán do chính kiến trúc Proxy tạo ra (gom kết nối đi từ IP của Backend). Trong mô hình Direct, Backend không mở kết nối upstream nên cũng không có traffic cần gom.
- **Xác thực phiên** ở WebSocket Gateway bảo vệ quyền dùng proxy của Crypto Force, không biến giá `BTCUSDT` công khai thành dữ liệu bí mật.

Ngược lại, nếu chọn **Direct ngây thơ** cho toàn bộ sản phẩm hiện tại, luồng **Realtime Strategy Signals** sẽ gãy ngay: trình duyệt không thể tự giữ logic thực thi `@crypto-force/engine` đồng bộ với định nghĩa chiến lược riêng trên DB và bảng `news_sentiments` trong PostgreSQL mà không kéo lại dữ liệu từ Backend [[3]](#ref-3).

## 2. Cơ chế xử lý trong Crypto Force

Kiến trúc hiện tại vận hành theo mô hình **Backend Proxy có consumer nghiệp vụ**, khác với giai đoạn đầu chỉ chuyển tiếp nến thuần túy [[1]](#ref-1) [[4]](#ref-4).

```mermaid
flowchart TB
    subgraph Direct["A. Direct (chỉ hợp chart công khai)"]
        B1["Binance Public WS"] --> BR1["Browser: Adapter + Merge + Chart"]
    end

    subgraph Proxy["B. Proxy hiện tại trong Crypto Force"]
        B2["Binance WS"] --> AD["BinanceStreamProvider"]
        AD --> HUB["MarketDataStreamHub"]
        HUB -->|"Fan-out và onCandle"| GW["MarketDataWsGateway"]
        GW <-->|"Cập nhật nến và chấm tín hiệu"| SIG["RealtimeSignalService"]
        DB[("PostgreSQL: Library và News")] --> SIG
        GW --> BR2["Browser: Chart + Signal Badges"]
    end
```

```mermaid
sequenceDiagram
    participant C as Trình duyệt
    participant G as MarketDataWsGateway
    participant H as MarketDataStreamHub
    participant S as RealtimeSignalService
    participant D as PostgreSQL

    H-->>G: Event nến mới từ Binance
    G->>S: Cập nhật cửa sổ nến trong RAM
    loop Từng subscriber kênh signal
        G->>S: Yêu cầu chấm tín hiệu từ cache
        S->>D: Đọc định nghĩa chiến lược và sentiment
        S-->>G: Snapshot tín hiệu và overlay
        G-->>C: Đẩy frame loại signal
    end
```

Các điểm mấu chốt mà sơ đồ không hiện hết nằm trực tiếp ở mã nguồn:

- **Tái sử dụng `@crypto-force/engine` trên live stream:** `createRealtimeSignalService` dùng `defaultStrategyRegistry` để chạy cùng thuật toán với Backtest cho chiến lược tích hợp `MA Crossover`, chiến lược người dùng lưu trong Library, chiến lược ghép `Composite` và chiến lược `news_sentiment` [[3]](#ref-3).
- **Lớp dữ liệu riêng của người dùng:** Khi người dùng chọn một chiến lược trong Library, `resolveStrategy` gọi `strategyService.getDetail(userId, strategyId)` để kiểm tra quyền sở hữu và fallback về `MA Crossover (built-in)` kèm `fallbackNotice` nếu chiến lược bị xóa hoặc không còn thực thi được [[3]](#ref-3).
- **Throttle tín hiệu nến đang mở:** Trong `attachMarketDataWs`, các cập nhật nến đang mở (`!event.candle.isClosed`) bị giới hạn tần suất bằng hằng số `SIGNAL_OPEN_CANDLE_THROTTLE_MS` (1.000 ms) và khóa `entry.inFlight`, còn nến đã đóng được đánh giá ngay để phát marker xác nhận [[4]](#ref-4).
- **Kiến trúc chuẩn hóa tập trung:** Mọi thay đổi ở định dạng Binance được chặn tại `BinanceStreamProvider`, còn trình duyệt chỉ làm việc với contract của `@crypto-force/shared` [[5]](#ref-5).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Cái giá phải trả của mô hình Proxy

| Hạng mục | Mô hình Direct | Mô hình Proxy hiện tại |
| --- | --- | --- |
| Tải CPU và băng thông tại API | Không tốn cho live market data | Tăng theo số subscriber fan-out và số lượt chấm tín hiệu [[2]](#ref-2) [[4]](#ref-4) |
| Điểm lỗi trung gian | Chủ yếu phụ thuộc Binance và mạng client | Thêm lỗi API, slow consumer và nghẽn event loop ảnh hưởng mọi client [[4]](#ref-4) |
| Khả năng chạy tín hiệu riêng theo user | Khó đồng bộ với Library và `news_sentiments` | Dùng chung `@crypto-force/engine` và dữ liệu PostgreSQL tại Backend [[3]](#ref-3) |
| Mở rộng nhiều instance API | Không cần đồng bộ trạng thái stream | `MarketDataStreamHub` và `candleCache` đang giữ in-memory theo từng process [[1]](#ref-1) [[3]](#ref-3) |

### Vấn đề đã xác minh trong implementation hiện tại

1. **Đăng ký kênh `signal` không tự đăng ký upstream `kline`:** Trong `handleClientMessage` của `market-data.ws.ts`, khi `channel.kind === 'signal'`, code chỉ thêm mục vào bản đồ `signalSubscriptions` mà không gọi `streamHub.subscribe` cho `kline:${pair}:${timeframe}` [[4]](#ref-4). `Inferred` từ nhánh `if/else` tại `market-data.ws.ts`: nếu một client chỉ subscribe kênh `signal` mà không có client nào đang subscribe kênh `kline` tương ứng, `streamHub.onCandle` sẽ không nhận được sự kiện để kích hoạt tính tín hiệu.
2. **Truy vấn DB lặp và chạy engine trên main thread của API:** Mỗi lần `unsubscribeHubCandle` gọi `realtimeSignalService.evaluateFromCache`, hàm này chạy lại `resolveStrategy` (truy vấn `strategyService.getDetail` vào PostgreSQL nếu dùng chiến lược Library), truy vấn lại `newsSentimentSource.listSentimentForWindow` (nếu là chiến lược có tin tức) và chạy đồng bộ toàn bộ cửa sổ 500 nến cộng nến warmup trên **event loop chính của API** thay vì đẩy sang worker thread hoặc cache kết quả theo `(strategyId, pair, timeframe)` [[3]](#ref-3) [[4]](#ref-4). Dưới nhiều client cùng xem tín hiệu, đây là điểm tốn CPU và kết nối DB trực tiếp trên process API (`Inferred` từ cấu trúc vòng lặp `for (const entry of bucket.values())` trong `market-data.ws.ts`).
3. **`candleCache` của `RealtimeSignalService` thiếu kiểm tra đứt ranh giới nến và thiếu giới hạn bộ nhớ:** Hàm `mergeLiveCandleIntoWindow` trong `realtime-signal.service.ts` chỉ kiểm tra `event.dataTime < window.dataTime` rồi cập nhật hoặc `push` nến mới hơn, không kiểm tra trường hợp bị rớt một hoặc nhiều nến đã đóng giữa chừng khi upstream WS mất kết nối như `mergeCandleEvent` ở Frontend, và bản đồ `candleCache` không có cơ chế TTL hay thu hồi khóa cũ khi cặp tiền không còn ai theo dõi [[3]](#ref-3).
4. **Chưa có benchmark đối chứng Direct so với Proxy:** Bộ đo trong `ws-v1-benchmarks/summary.json` chỉ so sánh `B1` (mỗi client mở một upstream WS qua Proxy) với `B2` (Shared Subscriptions qua Proxy: 300 xuống 1 kết nối upstream, API CPU từ `77,09%` xuống `33,01%`, `backendToChartMs` p95 từ `275 ms` xuống `135 ms` ở 400 protocol client kèm 1 Chromium probe) [[2]](#ref-2). Số liệu đó chứng minh Shared Subscriptions vượt trội bên trong Proxy, nhưng không chứng minh Proxy nhanh hoặc rẻ hơn Direct cho dữ liệu nến thuần túy.

## 4. Câu hỏi follow-up thường gặp

**Nếu tách nến công khai sang Direct và chỉ giữ Backend cho `RealtimeSignalService`, hệ thống có đơn giản hơn không?**
Không hẳn đơn giản hơn: cả Frontend lẫn Backend sẽ phải cùng duy trì adapter Binance và hai kết nối upstream độc lập có thể lệch thời điểm đóng nến, khiến marker tín hiệu từ Backend vẽ lệch thanh nến trên chart của trình duyệt (`Inferred` từ cơ chế gắn marker theo `openTime` trong `realtime-signal.service.ts` [[3]](#ref-3)). Giữ một đường dẫn sự kiện qua `MarketDataStreamHub` hợp lý hơn khi Backend đã thật sự tiêu thụ live stream, miễn là sửa lỗi thiếu auto-subscribe `kline` và tối ưu cache đánh giá tín hiệu.

**Vì sao quyết định chuyển sang WebSocket đa kênh qua Backend (ADR-009) từng bị coi là lập luận vòng tròn, và bây giờ nên bảo vệ nó thế nào trong phỏng vấn?**
Trong phiên bản ban đầu, ràng buộc Frontend không gọi Binance (QA-09) đã mặc định trước việc đặt adapter ở Backend nên lấy nó để bác bỏ Direct là tự khẳng định chính mình [[1]](#ref-1) [[6]](#ref-6). Khi đi phỏng vấn, cách trả lời vững nhất là thừa nhận thẳng điều đó cho giai đoạn chỉ vẽ chart, rồi chỉ ra bước ngoặt thực tế trong code hiện tại: Backend cần ghép live candle với chiến lược riêng và bảng `news_sentiments` trong PostgreSQL để tạo `RealtimeSignalSnapshot` [[3]](#ref-3).

**Nếu có 200 user cùng bật `MA Crossover (built-in)` trên `BTCUSDT:1m`, implementation hiện tại có tính trùng 200 lần không?**
Có. Vòng lặp trong `unsubscribeHubCandle` của `market-data.ws.ts` duyệt từng `entry` trong `signalSubscriptions` và gọi `evaluateFromCache` độc lập cho mỗi client thay vì gộp theo khóa `(pair, timeframe, strategyId, candleDataTime)` [[4]](#ref-4). Gom đánh giá theo chữ ký chiến lược và tách cache định nghĩa chiến lược là cải tiến trực tiếp nhất trước khi cần tách service riêng.

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[WebSocket Benchmark Summary](../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
3. <a id="ref-3"></a>[realtime-signal.service.ts](../../../apps/api/src/services/realtime-signal.service.ts)
4. <a id="ref-4"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
5. <a id="ref-5"></a>[binance-stream.provider.ts](../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
6. <a id="ref-6"></a>[Architectural Decisions](../../architecture/30-decisions.md)
