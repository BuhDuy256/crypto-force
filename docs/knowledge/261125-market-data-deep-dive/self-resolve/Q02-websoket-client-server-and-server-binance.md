# Q02 - WebSocket kết nối Client, Backend và Binance như thế nào?

Đọc file này để biết kiến trúc hai tầng WebSocket (downstream và upstream), cách phân biệt connection với subscription, cơ chế shared subscriptions bằng reference counting và luồng fan-out trong Crypto Force.

## Tóm tắt

- Crypto Force tách **hai kết nối WebSocket độc lập**: downstream (`Browser ↔ Backend`) và upstream (`Backend ↔ Binance`), không phải một TCP connection xuyên suốt [[1]](#ref-1).
- Backend đồng thời đóng vai trò **WebSocket Server** với trình duyệt [[2]](#ref-2) [[3]](#ref-3) và **WebSocket Client** với Binance [[5]](#ref-5).
- `MarketDataStreamHub` quản lý shared subscriptions theo `refCount` và trì hoãn hủy đăng ký 5 giây khi hết subscriber [[4]](#ref-4).
- Khi có event mới, Hub chuẩn hóa, serialize một lần và **fan-out** tới mọi client đang theo dõi topic đó [[1]](#ref-1) [[4]](#ref-4).

## 1. Kiến trúc hai tầng WebSocket

```mermaid
flowchart LR
    C1[Client A]
    C2[Client B]
    C3[Client C]

    subgraph Backend
        G[WebSocket Gateway]
        H[MarketDataStreamHub]
        P[Binance WS Adapter]
        G <--> H
        H <--> P
    end

    B[Binance]

    C1 <-->|Downstream WS| G
    C2 <-->|Downstream WS| G
    C3 <-->|Downstream WS| G
    P <-->|Upstream WS| B
```

Backend nhận dữ liệu từ Binance qua `BinanceStreamProvider` [[5]](#ref-5), xử lý qua `MarketDataStreamHub` [[4]](#ref-4) và chuyển tiếp qua `attachMarketDataWs` [[3]](#ref-3) tới WebSocket client trên trình duyệt [[2]](#ref-2).

## 2. Connection, Subscription và Multiplexing

- **Connection:** Đường truyền WebSocket giữa hai endpoint.
- **Subscription:** Đăng ký logic nhận dữ liệu của một kênh, ví dụ `BTCUSDT:1m`.
- **Multiplexing:** Một connection mang nhiều logical subscriptions.
- **Shared Subscriptions:** Nhiều downstream clients cùng dùng chung một upstream subscription.

## 3. Shared Subscriptions và Reference Counting

- Mỗi tab trình duyệt mở một downstream WebSocket tới `/api/market-data/ws` [[2]](#ref-2) [[3]](#ref-3).
- Client đầu tiên subscribe `BTCUSDT:1m` khiến Hub yêu cầu adapter đăng ký upstream channel với Binance [[4]](#ref-4) [[5]](#ref-5).
- Các client tiếp theo subscribe cùng kênh sẽ tái sử dụng upstream subscription sẵn có thay vì mở đăng ký trùng; Hub đếm số subscriber bằng `refCount` [[4]](#ref-4).
- Khi `refCount` về `0`, Hub giữ subscription thêm 5 giây rồi mới unsubscribe upstream để tránh đăng ký/hủy liên tục khi người dùng đổi tab hoặc reload [[1]](#ref-1) [[4]](#ref-4).

## 4. Data Flow và Fan-out

```mermaid
sequenceDiagram
    participant A as Client A
    participant B as Client B
    participant H as Backend Hub
    participant X as Binance

    A->>H: Subscribe BTCUSDT:1m
    H->>X: SUBSCRIBE btcusdt@kline_1m
    B->>H: Subscribe BTCUSDT:1m
    Note over H,X: Tái sử dụng upstream subscription

    X-->>H: Candle Event
    par Fan-out
        H-->>A: Candle Event
    and
        H-->>B: Candle Event
    end

    A->>H: Unsubscribe
    Note over H: B vẫn subscribe
    B->>H: Unsubscribe
    Note over H: refCount = 0, delay 5s
    H->>X: UNSUBSCRIBE
```

## 5. Ví dụ giả định: 100 clients cùng xem `BTCUSDT:1m`

| Thành phần | Số lượng |
| --- | ---: |
| Downstream WebSocket connections | 100 |
| Upstream WebSocket connections | 1 |
| Logical upstream subscriptions | 1 |
| Event nhận từ Binance mỗi lần cập nhật | 1 |
| Client nhận event qua fan-out | 100 |

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[market-data-ws.ts](../../../../apps/web/app/api/market-data-ws.ts)
3. <a id="ref-3"></a>[market-data.ws.ts](../../../../apps/api/src/api/ws/market-data.ws.ts)
4. <a id="ref-4"></a>[market-data-stream.service.ts](../../../../apps/api/src/services/market-data-stream.service.ts)
5. <a id="ref-5"></a>[binance-stream.provider.ts](../../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
