# MarketDataStreamHub quản lý hai tầng WebSocket, refCount, trễ hủy 5 giây và ngắt client chậm như thế nào?

Đọc file này để biết `MarketDataStreamHub` chia sẻ subscription giữa nhiều client theo bộ đếm tham chiếu, tuần tự hóa và fan-out một lần, giữ topic thêm 5 giây khi hết subscriber, ngắt client chậm bằng mã `4008`, và quản lý vòng đời hai tầng WebSocket cùng phiên đăng nhập.

## Tóm tắt

- Crypto Force tách **hai kết nối WebSocket độc lập**: downstream Browser ↔ Backend và upstream Backend ↔ Binance; Backend vừa là WebSocket Server với trình duyệt vừa là WebSocket Client với Binance [[1]](#ref-1).
- `MarketDataStreamHub` dùng `Map` subscriber của từng topic làm bộ đếm tham chiếu, chỉ gọi `streamProvider.subscribe` khi topic chuyển từ không có subscriber sang có subscriber đầu tiên, và giữ channel upstream thêm `5000 ms` sau khi subscriber cuối rời đi [[2]](#ref-2) [[1]](#ref-1).
- Mỗi event hợp lệ được validate bằng schema dùng chung, `JSON.stringify` đúng một lần rồi gửi cùng chuỗi tới mọi subscriber của topic [[2]](#ref-2).
- Gateway đóng client có `ws.bufferedAmount` vượt `65536` byte bằng mã `4008` để client reconnect và backfill thay vì bỏ âm thầm nến đóng; phiên hết hạn hoặc bị thu hồi bị đóng bằng mã `4401` qua hook tức thì và kiểm tra theo lô [[3]](#ref-3) [[1]](#ref-1).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

(Ví dụ giả định) 100 client cùng mở một tab xem `BTCUSDT` với 4 chart `5m`, `15m`, `1h`, `4h` và sidebar. Nếu mỗi client mở một kết nối upstream riêng tới Binance, hệ thống sẽ tạo 100 kết nối và 500 stream upstream chỉ để phục vụ cùng một tập dữ liệu; Binance giới hạn mở kết nối theo IP và tốc độ lệnh điều khiển trên một kết nối, nên cách ngây thơ chạm giới hạn rất nhanh [[1]](#ref-1). Nếu mỗi client lại tự `JSON.stringify` một bản event giống hệt nhau, CPU của API tăng theo số subscriber dù nội dung không đổi.

| Thành phần | Cách ngây thơ | Cách của Hub |
| --- | ---: | ---: |
| Downstream WebSocket connection | 100 | 100 |
| Upstream WebSocket connection | 100 | 1 |
| Logical upstream stream | 500 | 5 |
| Event nhận từ Binance mỗi lần nguồn cập nhật | 100 | 1 |
| Số lần `JSON.stringify` mỗi event | 100 | 1 |
| Frame gửi tới client mỗi event | 100 | 100 |

Hai tình huống khác cũng dễ hỏng nếu làm ngây thơ. Thứ nhất, hủy upstream ngay khi subscriber cuối rời đi: người dùng đổi timeframe hoặc reload tab sẽ tạo cặp `UNSUBSCRIBE`/`SUBSCRIBE` liên tiếp, dễ chạm trần 5 thông điệp điều khiển mỗi giây của Binance [[1]](#ref-1). Thứ hai, khi một client chậm, bỏ bớt khung trên server có thể làm rơi đúng khung `isClosed: true` của nến đã đóng; giữ toàn bộ khung trong bộ đệm thì RAM của API tăng không giới hạn [[1]](#ref-1).

## 2. Cơ chế xử lý trong Crypto Force

### Shared subscription và fan-out một lần

```mermaid
sequenceDiagram
 participant A as Client A
 participant B as Client B
 participant G as API Gateway
 participant H as Stream Hub
 participant P as BinanceStreamProvider
 participant X as Binance

 A->>G: subscribe BTCUSDT:5m
 G->>H: subscribe client A vào topic
 H->>P: subscribe channel kline
 P->>X: SUBSCRIBE btcusdt@kline_5m
 B->>G: subscribe BTCUSDT:5m
 G->>H: subscribe client B vào topic
 Note over H: Subscriber tăng từ 1 lên 2
 X-->>P: Frame kline
 P->>H: Event đã chuẩn hóa
 H->>H: Validate và serialize một lần
 par Fan-out
 H-->>G: Gửi frame cho client A
 G-->>A: WebSocket frame
 and
 H-->>G: Gửi frame cho client B
 G-->>B: WebSocket frame
 end
 A->>G: unsubscribe BTCUSDT:5m
 B->>G: unsubscribe BTCUSDT:5m
 H->>H: Subscriber về 0, bật timer trì hoãn hủy đăng ký
 H->>P: unsubscribe channel sau độ trễ nghỉ
 P->>X: UNSUBSCRIBE btcusdt@kline_5m
```

Trong `market-data-stream.service.ts`, mỗi topic được lưu trong `topics: Map<string, TopicEntry>` với khóa `kline:<pair>:<timeframe>` hoặc `summary:<pair>` [[2]](#ref-2). `TopicEntry` gồm `channel`, `subscribers: Map<clientId, sink>`, `idleTimer` và `lastValidEventAt`. Bộ đếm tham chiếu thực chất là kích thước của `subscribers`: `subscribe` thêm client vào map, nếu topic vừa được tạo thì gọi `streamProvider.subscribe(channel)`; nếu topic đã có thì xóa `idleTimer` đang chờ và thêm subscriber mà không gọi lại provider [[2]](#ref-2).

Khi `unsubscribe` hoặc `removeClient` làm `subscribers.size` về `0`, `scheduleIdleUnsubscribe` đặt timer `IDLE_UNSUBSCRIBE_DELAY_MS = 5_000`. Callback kiểm tra lại hai điều kiện trước khi hủy: `topic.subscribers.size === 0` và `topics.get(key) === topic` [[2]](#ref-2). Nhờ vậy, một subscriber mới đến trong cửa sổ 5 giây sẽ `clearTimeout` và giữ nguyên upstream subscription; nếu topic bị thay bằng một `TopicEntry` khác cho cùng khóa thì timer cũ không xóa nhầm topic mới.

### Đường đi của một event

`handleCandle` dựng thông điệp JSON từ `StreamCandleEvent`, kiểm bằng `wsServerMessageSchema` của `packages/shared`; nếu parse thất bại thì tăng `droppedInvalidEvents`, ghi log `warn` và return, không fan-out [[2]](#ref-2). Với event hợp lệ, hub gọi `onCandleClosed` nếu `event.candle.isClosed`, gọi các `candleListeners` (dùng cho tín hiệu strategy trực tiếp), cập nhật `lastValidEventAt` của topic, rồi nếu topic có subscriber thì `JSON.stringify(parsed.data)` một lần và gọi từng `sink(serialized)` [[2]](#ref-2). `handleSummary` làm tương tự cho topic `summary:<pair>` nhưng không có bước `onCandleClosed`.

Hub cũng chạy `setInterval` mỗi `METRICS_INTERVAL_MS = 10_000` để ghi log tổng hợp khi có client: `activeWsClients`, `activeTopics`, `upstreamSubscriptions`, `fanOutRatio`, `eventLoopLagP95Ms`, `heapUsedMb`, `rssMb`, `droppedInvalidEvents` [[2]](#ref-2). `monitorEventLoopDelay({ resolution: 20 })` được bật từ lúc tạo hub và reset sau mỗi lần log.

### Vòng đời upstream Binance

```mermaid
stateDiagram-v2
    state "Nghỉ" as Nghi
    state "Đang mở" as DangMo
    state "Đang nhận" as DangNhan
    state "Xoay kết nối" as Xoay
    state "Chờ thử lại" as ChoThuLai
    state "Đã đóng" as DaDong

    [*] --> Nghi
    Nghi --> DangMo: Có topic đầu tiên
    DangMo --> DangNhan: Socket mở và SUBSCRIBE thành công
    DangMo --> ChoThuLai: Mở kết nối lỗi
    DangNhan --> DangNhan: Frame kline hoặc ticker hợp lệ
    DangNhan --> Xoay: Đạt mốc xoay hoặc serverShutdown
    Xoay --> DangNhan: Socket thay thế nhận ack
    Xoay --> ChoThuLai: Cả hai socket đóng
    DangNhan --> ChoThuLai: Socket chính đóng
    ChoThuLai --> DangMo: Hết backoff
    DangNhan --> Nghi: Hết topic quá độ trễ nghỉ
    Nghi --> DaDong: close()
    DangNhan --> DaDong: close()
```

`createBinanceStreamProvider` giữ một `activeStreams: Set<string>` các tên stream Binance và gom lệnh điều khiển vào `pendingSubscribe`/`pendingUnsubscribe` [[4]](#ref-4). `flushPendingCommands` chỉ cho gửi khi `canSendCommand` xác nhận trong cửa sổ `COMMAND_WINDOW_MS = 1000` chưa có đủ `MAX_COMMANDS_PER_SECOND = 5` lệnh; nếu chưa đủ thì hẹn `scheduleRateLimitedFlush` theo mốc lệnh cũ nhất [[4]](#ref-4). Kết nối tới Binance là một combined stream; khi socket mở, provider gửi một lệnh `SUBSCRIBE` chứa toàn bộ `activeStreams` hiện có và phát `status(available, resyncRequired: isReconnect)` [[4]](#ref-4).

Provider tự xoay kết nối bằng timer `ROTATION_INTERVAL_MS = (23 * 60 + 50) * 60 * 1_000` (23 giờ 50 phút, chừa 10 phút trước giới hạn cứng 24 giờ của Binance) hoặc khi nhận `serverShutdown` [[4]](#ref-4) [[1]](#ref-1). Khi xoay, provider mở `rotatingSocket` song song, gửi `SUBSCRIBE` cho toàn bộ stream và chờ ack có `id` khớp `rotationAckId`; chỉ khi ack về mới hoán đổi `currentSocket`, đóng socket cũ bằng mã `1000` và bỏ qua mọi event phát ra từ socket không phải `currentSocket` để tránh nhân đôi dữ liệu [[4]](#ref-4). Khi socket chính đóng bất thường, `scheduleReconnect` tính backoff full jitter `Math.floor(Math.min(15000, 1000 * 2 ** attempt) * random())`, phát `status(unavailable, resyncRequired: false)` và hẹn mở lại [[4]](#ref-4).

### Gateway, giới hạn tài nguyên và thu hồi phiên

`attachMarketDataWs` trong `market-data.ws.ts` tạo `WebSocketServer({ noServer: true, maxPayload: 4096 })` và gắn một `ClientConnection` cho mỗi socket sau khi nâng cấp thành công [[3]](#ref-3). Các giới hạn cứng trong file này:

| Hằng số | Giá trị | Tác dụng |
| --- | ---: | --- |
| `MAX_CHANNELS_PER_CONNECTION` | `10` | Giới hạn số kênh một kết nối được subscribe |
| `MAX_PAYLOAD_BYTES` | `4096` | `maxPayload` của `WebSocketServer` |
| `RATE_LIMIT_MAX_MESSAGES` / `RATE_LIMIT_WINDOW_MS` | `20` / `10_000` | Quá giới hạn thì gửi `RATE_LIMITED` và đóng `4429` |
| `MAX_BUFFERED_BYTES` | `65_536` | Ngưỡng `ws.bufferedAmount` để ngắt client chậm bằng `4008` |
| `HEARTBEAT_INTERVAL_MS` | `5_000` | Gửi khung `heartbeat` khi upstream khả dụng |
| `SIGNAL_OPEN_CANDLE_THROTTLE_MS` | `1_000` | Giới hạn tần suất đánh giá lại tín hiệu trên nến đang mở |
| `MEMORY_SESSION_CHECK_MS` / `DB_SESSION_CHECK_MS` | `1_000` / `3_000` | Chu kỳ kiểm phiên trong bộ nhớ và kiểm theo lô ở DB |

`deliverFrame` kiểm `client.ws.bufferedAmount > MAX_BUFFERED_BYTES` trước và sau khi gọi `ws.send(frame)`; nếu vượt ngưỡng, `closeSlowConsumer` ghi log `closeCode: 4008` kèm `bufferedAmount`, gọi `cleanupConnection(client)` để gỡ client khỏi mọi map và `streamHub.removeClient`, rồi `ws.close(4008, 'Slow consumer')` [[3]](#ref-3). `cleanupConnection` cũng gỡ client khỏi `connections`, `userConnections`, `sessionConnections`, `signalSubscriptions` và gọi `streamHub.removeClient(client.id)` để nhả subscriber khỏi topic tương ứng [[3]](#ref-3).

Cưỡng chế phiên dùng ba đường song song. `createAuth` nhận `onSessionRevoked` và composition root nối callback này vào `wsGateway.revokeSession(sessionId)` để đóng ngay các kết nối của phiên bằng `4401` [[5]](#ref-5) [[3]](#ref-3). Ngoài ra gateway chạy timer `1000 ms` gọi `wsSessionService.findExpiredInMemory` để đóng kết nối có `expiresAt <= now`, và timer `3000 ms` gọi `findExpiredOrRevoked` để đối chiếu các `sessionId` còn mở với bảng `session` qua `SessionRepository` và đóng các phiên đã bị xóa hoặc hết hạn bằng `4401` [[3]](#ref-3) [[6]](#ref-6). Cờ `dbCheckRunning` ngăn hai lượt kiểm DB chạy chồng nhau.

Phía Web, `createMarketDataWsClient` mở một `WebSocket` tới `/api/market-data/ws` dựa trên `location.host` và giao thức trang, validate mọi khung server bằng `wsServerMessageSchema` [[7]](#ref-7). `useRealtimeWorkspace` đóng socket bằng mã `1000` khi người dùng tạm dừng hoặc unmount, dừng reconnect khi nhận `4401` (phiên hết hạn) hoặc `4429` (vượt giới hạn kết nối/tốc độ), và tự kết nối lại theo backoff cơ sở `1000 ms`, nhân `2`, trần `16_000 ms`, full jitter có sàn `200 ms`, tối đa `120_000 ms` [[3]](#ref-3) [[7]](#ref-7).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Đánh đổi của thiết kế Hub

- **Hub nằm trong bộ nhớ một process API:** shared subscription và `revokeSession` chỉ có hiệu lực trong một instance; chạy nhiều instance API sẽ nhân bản kết nối upstream và hook thu hồi trong process không đóng được socket ở instance khác [[1]](#ref-1). Giới hạn này đã được ghi nhận là rủi ro chấp nhận của kiến trúc hiện tại.
- **Giữ topic thêm 5 giây giữ tài nguyên upstream:** mỗi khóa hết subscriber vẫn chiếm một stream upstream trong 5 giây; khi người dùng đổi pair/timeframe liên tục, nhiều khóa có thể cùng ở trạng thái chờ hủy. Đổi lại, hệ thống tránh được chuỗi `UNSUBSCRIBE`/`SUBSCRIBE` liên tiếp và bảo vệ giới hạn 5 lệnh điều khiển mỗi giây của Binance [[1]](#ref-1).
- **Ngắt client chậm bằng `4008` thay vì bỏ frame:** client chậm phải chịu một lần reconnect và REST backfill, nhưng không bao giờ mất nến đóng âm thầm và không làm phình bộ đệm của server; đây là đánh đổi có chủ đích của quyết định về client chậm và chuyển giao dữ liệu (ADR-011) [[1]](#ref-1).

### Vấn đề đã kiểm trong code

- **`lastValidEventAt` được ghi nhưng không được đọc:** `handleCandle` và `handleSummary` gán `topic.lastValidEventAt = event.dataTime`, nhưng không có nhánh nào trong `market-data-stream.service.ts` đọc trường này [[2]](#ref-2). Nó không tham gia phát hiện dữ liệu cũ hay dọn topic; độ tươi hoàn toàn do client đo bằng `heartbeat`.
- **Client chỉ subscribe kênh `signal` không nhận khung `status` và không được tính vào metrics:** trong gateway, `streamHub.onStatus` chỉ gửi frame cho các connection có `channels.size === 0`, còn `MarketDataStreamHub.handleStatus` chỉ gửi vào `clientSinks` là những client đã gọi `streamHub.subscribe` (tức có kênh `kline` hoặc `summary`) [[3]](#ref-3) [[2]](#ref-2). Client chỉ subscribe `signal` không nằm ở cả hai tập này nên không nhận `status(unavailable/available)`; ngoài ra `metricsTimer` của Hub return sớm khi `clientSinks.size === 0`, nên metrics log cũng bỏ qua phiên chỉ có client `signal` [[2]](#ref-2).
- **Cờ `dbCheckRunning` có thể kẹt vĩnh viễn khi truy vấn DB không trả về:** timer `DB_SESSION_CHECK_MS` return ngay nếu `dbCheckRunning` đang `true`; cờ này chỉ được hạ trong `.finally` của `wsSessionService.findExpiredOrRevoked(active)` [[3]](#ref-3). `WsSessionService.findExpiredOrRevoked` và `SessionRepository` không có timeout hay `AbortSignal` trong đoạn code này [[6]](#ref-6), nên một truy vấn DB treo sẽ dừng vòng kiểm phiên theo lô cho tới khi promise kết thúc; hook thu hồi tức thì và kiểm `expiresAt` trong bộ nhớ vẫn chạy (phần hệ quả kéo dài là `Inferred`).
- **`open` của socket upstream gửi `SUBSCRIBE` không qua kiểm tần suất lệnh:** `canSendCommand` chỉ được dùng trong `flushPendingCommands`; nhánh `socket.on('open')` gọi thẳng `sendControl(socket, 'SUBSCRIBE', params)` cho cả kết nối thường lẫn kết nối xoay [[4]](#ref-4). `sendControl` vẫn đẩy timestamp vào `sentCommandTimestamps`, nhưng bản thân lệnh `SUBSCRIBE` ban đầu không được kiểm tra trước khi gửi; nếu trong cùng cửa sổ 1 giây đã có lệnh khác (ví dụ đang xoay và vừa flush lệnh khác), số lệnh gửi đi có thể vượt mốc `5` lệnh/giây của Binance.
- **Backoff full jitter có thể trả về `0 ms`:** `scheduleReconnect` tính `Math.floor(cap * random())` mà không có sàn như phía Web (`Math.max(200,...)`) [[4]](#ref-4) [[7]](#ref-7). Với `random()` rất nhỏ (đặc biệt ở `attempt = 0`, `cap = 1000`), `backoffMs` có thể là `0`, khiến vòng reconnect thử lại gần như ngay lập tức; đây là biên của full jitter khi `random` tiêm vào trả giá trị gần 0.
- **`fanOutRatio` bị pha loãng bởi topic đang chờ hủy:** metrics tính `upstreamSubscriptions = topics.size` và `fanOutRatio = totalSubscribers / upstreamSubscriptions`, trong khi `totalSubscribers` chỉ cộng topic có subscriber [[2]](#ref-2). Trong 5 giây chờ hủy, topic có `subscribers.size === 0` vẫn nằm trong `topics`, nên `fanOutRatio` thấp hơn tỷ lệ thực tế của các topic đang hoạt động; chỉ số log này có thể gây hiểu nhầm khi chẩn đoán tải.
- **`deliverFrame` có thể xóa subscriber ngay trong vòng fan-out:** khi một sink gọi `deliverFrame` và bị ngắt `4008`, `closeSlowConsumer` gọi `cleanupConnection` rồi `streamHub.removeClient`, làm xóa phần tử khỏi chính `topic.subscribers` đang được `for...of` duyệt trong `handleCandle` hoặc `handleSummary` [[3]](#ref-3) [[2]](#ref-2). Code dựa vào việc `Map` bỏ qua phần tử đã bị xóa khi đang duyệt; không có bản sao danh sách subscriber trước khi fan-out, nên thứ tự và tập client nhận frame phụ thuộc vào hành vi duyệt `Map` (nhận định `Inferred` cho tương tác giữa hai module).
- **Khung vượt `maxPayload` không đi vào `handleClientMessage`:** `WebSocketServer` được tạo với `maxPayload: 4096`; khi frame lớn hơn giới hạn, thư viện `ws` từ chối frame và phát lỗi/đóng kết nối ở tầng giao thức, nên gateway chỉ còn `ws.on('error', cleanupConnection)` chứ không gửi khung JSON `error` với mã `INVALID_MESSAGE` [[3]](#ref-3). Biên 4095/4096/4097 byte đã được ghi trong kế hoạch kiểm thử [[8]](#ref-8); hành vi đóng cụ thể do thư viện `ws` quyết định (`Inferred` từ việc gateway không tự bắt lỗi payload lớn).

## 4. Câu hỏi follow-up thường gặp

**Vì sao `refCount` được cài bằng `Map` subscriber thay vì một biến số đếm riêng?**

Vì mỗi client cần một `sink` riêng để gateway gửi frame; `Map<clientId, sink>` vừa lưu sink vừa cho biết số subscriber qua `.size`, đồng thời tự chống trùng nếu cùng `clientId` subscribe lại cùng kênh [[2]](#ref-2).

**Vì sao giữ upstream subscription thêm 5 giây khi hết subscriber?**

Để tránh gửi `UNSUBSCRIBE` rồi `SUBSCRIBE` liên tiếp khi người dùng đổi pair/timeframe nhanh hoặc reload tab, và để không chạm giới hạn 5 lệnh điều khiển mỗi giây của Binance; nếu subscriber quay lại trong cửa sổ đó, `idleTimer` bị xóa [[2]](#ref-2) [[1]](#ref-1).

**Vì sao client chậm bị đóng mã `4008` thay vì bỏ bớt frame?**

Bỏ frame có thể làm mất đúng khung nến đã đóng (`isClosed: true`) mà client không biết để backfill. Đóng `4008` buộc client reconnect và chạy REST backfill để bảo toàn tính toàn vẹn OHLCV, đổi lại client chậm phải chịu reconnect [[3]](#ref-3) [[1]](#ref-1).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[market-data-stream.service.ts](../../../apps/api/src/services/market-data-stream.service.ts)
3. <a id="ref-3"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
4. <a id="ref-4"></a>[binance-stream.provider.ts](../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
5. <a id="ref-5"></a>[index.ts](../../../apps/api/src/index.ts)
6. <a id="ref-6"></a>[ws-session.service.ts](../../../apps/api/src/services/ws-session.service.ts)
7. <a id="ref-7"></a>[market-data-ws.ts](../../../apps/web/app/api/market-data-ws.ts)
8. <a id="ref-8"></a>[Kiểm chứng WebSocket cập nhật trực tiếp](../../testing/test-scopes/TS-002-market-data/websocket-verification.md)
