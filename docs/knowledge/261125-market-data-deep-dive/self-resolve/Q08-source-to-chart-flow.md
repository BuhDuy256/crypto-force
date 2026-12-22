# Q08 - Dữ liệu Market Data đi qua những thành phần nào từ Binance đến chart của người dùng?

Đọc file này để biết luồng dữ liệu đầu–cuối từ Binance qua Backend tới biểu đồ trên trình duyệt, trách nhiệm của từng thành phần và cách REST phối hợp với WebSocket để bảo toàn dữ liệu.

## Tóm tắt

- **Binance** là nguồn Market Data (Kline và Ticker); Frontend không kết nối trực tiếp tới Binance [[1]](#ref-1).
- Luồng trực tiếp đi theo thứ tự: `Binance → Adapter → Stream Hub → WS Gateway → WS Client → Merge → Chart` [[1]](#ref-1).
- Luồng lịch sử/backfill đi qua REST API rồi gặp luồng trực tiếp tại bước hợp nhất dữ liệu ở Frontend theo quy trình **Subscribe → Buffer → REST Snapshot → Merge → Live** [[1]](#ref-1).
- Nếu thiếu event đóng nến trước khi nhận nến mới, hàm merge yêu cầu resync thay vì nối đè dữ liệu chưa xác minh [[7]](#ref-7).

## 1. Kiến trúc và trách nhiệm từng thành phần

```mermaid
flowchart TD
    B["Binance Market Data"]

    subgraph API["Backend — apps/api"]
        A["Binance WS Adapter<br/>Parse và chuẩn hóa"]
        H["MarketDataStreamHub<br/>Validate, Shared Subscriptions, Fan-out"]
        G["WebSocket Gateway<br/>Quản lý Client Connections"]
        R["REST API<br/>Historical Snapshot / Backfill"]
    end

    subgraph WEB["Frontend — apps/web"]
        W["WebSocket Client<br/>Nhận và validate message"]
        M["Realtime Workspace<br/>Buffer + Merge dữ liệu"]
        C["Candlestick Chart<br/>Render OHLCV"]
    end

    B -->|"WebSocket Events"| A -->|"Domain Events"| H -->|"Serialized Messages"| G -->|"Downstream WS"| W --> M --> C
    B -->|"REST"| R -->|"Snapshot"| M
```

| Thành phần | Trách nhiệm chính | Code |
| --- | --- | --- |
| Binance WS Adapter | Nhận Binance event, parse và chuẩn hóa về Domain Model | `createBinanceStreamProvider` [[2]](#ref-2) |
| MarketDataStreamHub | Validate schema, chia sẻ subscription (`refCount`), idle unsubscribe 5s, fan-out | `createMarketDataStreamHub` [[3]](#ref-3) |
| WebSocket Gateway | Xác thực phiên, quản lý subscribe/unsubscribe và gửi frame | `attachMarketDataWs` [[4]](#ref-4) |
| WS Client | Mở kết nối, nhận và kiểm tra message từ Backend | `createMarketDataWsClient` [[5]](#ref-5) |
| Realtime Workspace | Điều phối đồng bộ REST/WS, buffer và trạng thái kết nối | `useRealtimeWorkspace` [[6]](#ref-6) |
| Candle Merge | Hợp nhất nến, chặn cập nhật cũ hoặc sai schema | `mergeCandleEvent`, `reconcileSnapshotWithBuffer` [[7]](#ref-7) |

## 2. Đồng bộ REST và WebSocket khi mở chart

```mermaid
sequenceDiagram
    participant W as Frontend
    participant G as WS Gateway
    participant H as Stream Hub
    participant R as REST API

    W->>G: Open WS + Subscribe BTCUSDT:1m
    G->>H: Đăng ký subscriber
    Note over W: Buffer các live events
    W->>R: GET historical candles
    H-->>W: Live event A (giữ trong buffer)
    R-->>W: Historical snapshot
    W->>W: Merge snapshot + buffer, kiểm ranh giới nến
    W->>W: Cập nhật chart và chuyển sang Live
```

## 3. Xử lý event thiếu hoặc sai thứ tự

Trong `mergeCandleEvent` [[7]](#ref-7):

| Tình huống | Xử lý |
| --- | --- |
| Event sai schema | Bỏ qua |
| Event có `dataTime` cũ hơn history | Bỏ qua |
| Cập nhật nến đang mở cùng `openTime` | Thay thế nến cuối |
| Nến cuối đã đóng, nhận nến mới | Append nến mới |
| Nến cuối chưa đóng, đã nhận `openTime` mới hơn | Trả `resync-required` (`missing-closed-boundary`) |

## 4. Bằng chứng benchmark

Trong bài đo `comparisonA_restPollingVsWebSocket` (10 Chromium clients), `sourceToChartDelayMs` p95 là `4.642 ms` với REST Polling và `40 ms` với WebSocket B2 (p50: `3.730 ms` → `36 ms`) [[8]](#ref-8). Đây là số đo đầu–cuối trong môi trường benchmark, không đại diện cho mọi cấu hình production.

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[binance-stream.provider.ts](../../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
3. <a id="ref-3"></a>[market-data-stream.service.ts](../../../../apps/api/src/services/market-data-stream.service.ts)
4. <a id="ref-4"></a>[market-data.ws.ts](../../../../apps/api/src/api/ws/market-data.ws.ts)
5. <a id="ref-5"></a>[market-data-ws.ts](../../../../apps/web/app/api/market-data-ws.ts)
6. <a id="ref-6"></a>[useRealtimeWorkspace.ts](../../../../apps/web/app/hooks/useRealtimeWorkspace.ts)
7. <a id="ref-7"></a>[market-candle-merge.ts](../../../../apps/web/app/utils/market-candle-merge.ts)
8. <a id="ref-8"></a>[WebSocket Benchmark Summary](../../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
