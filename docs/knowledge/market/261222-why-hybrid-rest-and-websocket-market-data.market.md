# Vì sao Crypto Force kết hợp REST Polling/Snapshot và WebSocket thay vì chỉ dùng một giao thức?

Đọc file này để biết vì sao Crypto Force dùng REST để tải lịch sử và backfill, dùng WebSocket để đẩy cập nhật trực tiếp, các số đo so sánh giữa hai giao thức và những khoảng trống còn lại trong implementation hiện tại.

## Tóm tắt

- **REST** phù hợp cho snapshot lớn, tải lịch sử và lấy lại dữ liệu bị thiếu: request độc lập, stateless, có cache single-flight và giữ lỗi nguồn trong TTL [[1]](#ref-1).
- **WebSocket** phù hợp cho cập nhật tăng dần độ trễ thấp: server chủ động đẩy nến đang mở, nến đóng và giá sidebar, tránh chu kỳ polling và payload lặp lại [[1]](#ref-1).
- Crypto Force ghép hai giao thức theo quy trình **subscribe → đệm sự kiện → REST snapshot → hợp nhất**: REST chỉ chạy khi mở Realtime, đổi lựa chọn lúc tạm dừng hoặc backfill sau gián đoạn; WebSocket phụ trách trạng thái live [[1]](#ref-1).
- Trong benchmark rút gọn 10 Chromium client, `sourceToChartDelayMs` p95 giảm từ `4642 ms` ở REST Polling xuống `40 ms` ở WebSocket, lưu lượng còn `12614` so với `2377520` byte/client/phút [[2]](#ref-2) [[3]](#ref-3).

## 1. Điều gì sẽ hỏng nếu chỉ dùng một giao thức?

(Ví dụ giả định) Nếu chỉ dùng REST Polling chu kỳ 5 giây, Binance có giá mới lúc `10:00:01` nhưng client vừa gọi lúc `10:00:00` thì dữ liệu phải tới `10:00:05`, trễ tới 4 giây; nếu đồng thời 10 client cùng tải lại toàn bộ cửa sổ 519 nến mỗi lần làm mới, lưu lượng HTTP tăng tuyến tính theo số client dù chỉ có vài nến thực sự thay đổi [[1]](#ref-1).

Ngược lại, nếu chỉ dùng WebSocket, hai vấn đề khác xuất hiện: WebSocket không tự phát lại event bị bỏ lỡ khi mất mạng, nên client reconnect sau vài phút sẽ thiếu nến đóng; còn gửi snapshot lịch sử khoảng 64 KB JSON qua cùng socket sẽ chặn hàng đợi gửi các cập nhật realtime nhỏ phía sau [[1]](#ref-1). Vì vậy snapshot lớn và luồng delta nhỏ nên đi hai đường khác nhau.

### Ma trận đánh đổi

| Dimension | REST Polling | WebSocket | Khi nào quan trọng |
| --- | --- | --- | --- |
| **Communication Model** | Client pull theo chu kỳ | Server push theo event | Cần dữ liệu mới ngay thì push có lợi thế |
| **Connection Lifecycle** | Request–response độc lập, tái sử dụng TCP | Persistent connection | Streaming cần heartbeat, cleanup và quản lý tài nguyên |
| **Application State** | Không lưu subscription state | Cần lưu connection và subscription state | Ít state dễ vận hành; state cho phép push đúng đối tượng |
| **Latency / Freshness** | Phụ thuộc polling interval | Không chờ chu kỳ polling | Freshness là yêu cầu bắt buộc với chart realtime |
| **Network Overhead** | Request và response lặp lại | Frame event và heartbeat | Update dày thì WebSocket hiệu quả hơn |
| **Recovery** | Retry request và lấy snapshot mới | Reconnect, resubscribe, cần backfill | Reconnect không tự khôi phục event bị lỡ |
| **Scaling** | Dễ phân phối request độc lập | Long-lived connection và fan-out | REST hợp stateless scaling; WebSocket giảm tải upstream nhờ shared subscriptions |
| **Data Access** | Snapshot, lịch sử, query theo nhu cầu | Cập nhật liên tục | Hai cơ chế phục vụ hai nhu cầu khác nhau |

### Số đo Phép so sánh A

Bảng dưới lấy từ `comparisonA_restPollingVsWebSocket` trong benchmark summary, chế độ `paintAt` (đã kiểm độ nhạy đổi pixel canvas), mức 10 Chromium client [[2]](#ref-2) [[3]](#ref-3):

| Metric trong cửa sổ steady 21 giây | REST Polling (`2709f3b`) | WebSocket B2 (`6a4f308`) |
| --- | ---: | ---: |
| `sourceToChartDelayMs` p50 / p95 / p99 | `3730 / 4642 / 4642` ms | `36 / 40 / 40` ms |
| `backendToChartMs` p50 / p95 / p99 | không đo (`null`) | `36 / 40 / 40` ms |
| Thời gian dữ liệu cũ ở Δ = 1,5 giây | `24.85%` | `0%` |
| Browser → API REST request trong cửa sổ steady | `200` | `45` (chủ yếu là cold load của 9 worker client) |
| Upstream REST request (weight/phút) | `15` request (`86` weight/phút ở cửa sổ 21 giây) | `0` (`0`) |
| Upstream WebSocket connection (stream) | `0` (`0`) | `1` (`5`) |
| Byte mỗi client mỗi phút | `2377520` | `12614` |
| Clock calibration `maxHalfRttMs` | `2.149` ms | `2.599` ms |

Ngữ cảnh đo: cùng một máy Windows local, Node `v22.23.5`, Chromium `159.0.8154.6`, nguồn replay có `sourcePeriodMs = 7000` và `phaseMs = 1379`, một lượt mỗi mức tải, cửa sổ steady rút gọn `21` giây, HTTP/1.1 không nén, `dbPoolMax` là `10` cho REST Polling và `20` cho WebSocket (cả hai có `dbPoolWaitingMax = 0`) [[3]](#ref-3). Ở mức 1 client, REST Polling là `3694 / 4651 / 4651` ms và WebSocket B2 là `34 / 41 / 41` ms [[3]](#ref-3). Đây là benchmark rút gọn, không phải baseline đầy đủ `30s + 180s + 15s × 3`; phần giới hạn được ghi rõ trong mục 3 [[2]](#ref-2).

## 2. Cơ chế xử lý trong Crypto Force

Crypto Force dùng REST cho ba việc: tải lịch sử lần đầu, đổi pair/timeframe khi người dùng đang tạm dừng, và backfill nến đóng thiếu sau khi kết nối lại hoặc nguồn Binance báo cần resync [[1]](#ref-1). REST route đặt `Cache-Control: no-store` và gọi `requireSession(auth)` trên từng request, nên mỗi request độc lập và có thể bị dùng lại khi nhiều client cùng backfill nhờ cache decorator phía API [[4]](#ref-4).

```mermaid
sequenceDiagram
 participant W as Web tab
 participant G as WS Gateway
 participant H as Stream Hub
 participant R as REST API và Cache
 participant X as Binance

 W->>G: Mở WS và subscribe các kênh
 G->>H: Đăng ký topic cho client
 W->>W: Bật bộ đệm event và chuyển syncing
 par Nhận event mới trong lúc đồng bộ
 X-->>H: Event nến hoặc summary
 H-->>G: Fan-out frame
 G-->>W: Đẩy vào bộ đệm
 and Gọi REST snapshot
 W->>R: GET candles và summary
 R->>X: Gọi Binance khi cache miss
 X-->>R: Snapshot kèm dataTime
 R-->>W: Snapshot nến đóng và nến đang mở
 end
 W->>W: Hợp nhất snapshot với bộ đệm
 W->>W: Chuyển sang live khi mọi chart xong
```

Gateway trong `market-data.ws.ts` gắn mỗi kết nối upstream TLS thành một `ClientConnection`, xác thực phiên ở bước upgrade và nhận các khung `subscribe`/`unsubscribe` của client đa kênh [[5]](#ref-5). Trong `useRealtimeWorkspace.ts`, hàm `connectWebSocket` gửi `subscribe` ngay khi socket mở; `handleServerMessage` đệm các frame `candle` vào `candleBuffersRef` khi kênh còn trong `syncingChannelsRef`, còn `runBackfill` gọi song song `getCandleHistory`, `getMarketSummary` và `getRealtimeSignals` cho các timeframe đang hiển thị [[6]](#ref-6). Sau khi snapshot về, `reconcileSnapshotWithBuffer` chạy `mergeCandleEvent` cho từng event đã đệm; nếu gặp event của nến mới trong khi nến cuối snapshot vẫn đang mở, hàm trả `resync-required` để client gọi lại REST một lần nữa thay vì nối dữ liệu qua khoảng trống [[7]](#ref-7) [[6]](#ref-6).

WebSocket gateway trong `market-data.ws.ts` chỉ mở một kết nối đa kênh cho mỗi tab; khi người dùng đổi timeframe, hook tính chênh lệch `toUnsubscribe`/`toSubscribe` và chỉ gửi khung cho phần thay đổi [[6]](#ref-6). Phía Backend, `MarketDataStreamHub` gọi `streamProvider.subscribe` khi topic có subscriber đầu tiên và không gọi lại cho các client sau; sự kiện nến đóng kích hoạt `onCandleClosed` để xóa cache nến REST trước khi lần backfill kế tiếp đọc lại [[8]](#ref-8) [[1]](#ref-1). Cache decorator có TTL `5000 ms`, single-flight theo khóa `candles:<pair>:<timeframe>:<limit>` hoặc `summary:<pair>`, và giữ cả lỗi nguồn trong TTL để số request tới Binance không tăng theo số client [[8]](#ref-8).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Đánh đổi của kiến trúc hybrid

- **Hai nguồn dữ liệu phải hòa khớp:** nến đến từ REST snapshot và từ WebSocket có thể lệch thời điểm; Web phải hợp nhất theo `openTime` và `dataTime`, phát hiện thiếu biên đóng nến và có nhánh gọi lại REST. Trạng thái kết nối ở `useRealtimeWorkspace.ts` có chín giá trị (`syncing`, `live`, `stale`, `reconnecting`, `disconnected`, `unavailable`, `partial_sync`, `paused`, `limit_exceeded`), phản ánh độ phức tạp của việc phối hợp hai giao thức [[6]](#ref-6).
- **Backfill dồn cụm khi nhiều client reconnect:** khi mạng trở lại, mỗi tab gọi REST cho 4 timeframe + summary + signal; cache single-flight bảo vệ Binance nhưng API vẫn nhận cụm HTTP đồng thời. Kiến trúc đã ghi đây là rủi ro chấp nhận của quyết định dùng WebSocket đa kênh và giữ REST cho backfill [[1]](#ref-1).
- **REST response chưa nén:** `app.ts` chỉ gắn `pino-http`, security headers, Better Auth và router API, không có middleware nén HTTP [[9]](#ref-9). Quyết định giữ HTTP/1.1 không nén để so sánh công bằng với baseline polling; khi nhiều client backfill cùng lúc, payload cửa sổ nến lớn vẫn truyền nguyên kích thước [[1]](#ref-1).

### Vấn đề đã kiểm trong code

- **Lệch mốc giới hạn bộ đệm 50 và 51 event:** `useRealtimeWorkspace.ts` đặt `MAX_BUFFER_CAP = 51` và cho phép push khi `buffer.length < MAX_BUFFER_CAP`, nên bộ đệm có thể dài tới 51 event [[6]](#ref-6). Trong khi đó `market-candle-merge.ts` đặt `MAX_BUFFERED_EVENTS = 50` và trả `resync-required` khi `bufferedEvents.length > 50` [[7]](#ref-7). Một kênh tích đúng 51 event trong lúc đồng bộ sẽ kích hoạt thêm một lượt REST backfill dù tài liệu mô tả giới hạn là 50 sự kiện mỗi kênh [[1]](#ref-1).
- **Lỗi REST signal không được phản ánh vào trạng thái đồng bộ:** trong `runBackfill`, lời gọi `getRealtimeSignals` có nhánh `catch` bỏ qua lỗi với ghi chú "Non-blocking"; chart và sidebar vẫn có thể chuyển sang `live` trong khi snapshot tín hiệu strategy bị lỗi hoặc cũ hơn [[6]](#ref-6). Đây là chủ ý giữ chart làm nguồn chính cho trạng thái đồng bộ, nhưng người dùng không thấy cảnh báo riêng cho overlay tín hiệu.
- **Ngân sách kênh mặc định chỉ còn một kênh dự phòng:** `buildDesiredChannels` thêm một kênh `kline`, một kênh `signal` cho mỗi timeframe duy nhất và một kênh `summary` [[6]](#ref-6). Với 4 chart mặc định `5m`, `15m`, `1h`, `4h`, một tab đã dùng `4 + 4 + 1 = 9` kênh trong khi gateway giới hạn `MAX_CHANNELS_PER_CONNECTION = 10` [[5]](#ref-5). Nếu sau này thêm loại kênh thứ tư (ví dụ Order Book) hoặc cho phép nhiều hơn 4 timeframe duy nhất, tab mặc định sẽ vượt giới hạn và nhận `SUBSCRIPTION_LIMIT_EXCEEDED`.
- **Cache summary không bị xóa khi nến đóng:** `onCandleClosed` chỉ gọi `invalidateCandles(pair, timeframe)`, và phương thức này chỉ xóa các khóa bắt đầu bằng `candles:<pair>:<timeframe>:` [[8]](#ref-8) [[1]](#ref-1). Cache `summary:<pair>` vẫn còn hạn tối đa `5000 ms`, nên một client vừa reconnect ngay sau mốc đóng nến có thể nhận summary REST hơi cũ cho tới khi frame summary WebSocket kế tiếp tới hoặc TTL hết.
- **Benchmark chứng minh trong điều kiện rút gọn:** `ws-v1-benchmarks/summary.json` chạy cửa sổ steady `21 giây` cho Phép so sánh A và `8 giây` mỗi bậc cho Phép so sánh B, một lượt mỗi mức tải, xác thực phiên trong bộ nhớ cho tiến trình phát tải, cùng một máy local và `dbPoolMax` khác nhau (`10` so với `20`) giữa hai chế độ [[2]](#ref-2) [[3]](#ref-3). Vì vậy các kết luận QA-05, QA-14, QA-15 ở baseline đầy đủ `180 giây × 3` vẫn giữ `Inconclusive`; số `4642 ms` và `40 ms` chỉ là kết quả của benchmark rút gọn, không phải cam kết production [[2]](#ref-2).
- **Định nghĩa metric không đối xứng giữa hai chế độ:** trong `comparisonA_restPollingVsWebSocket`, `backendToChartMs` của REST Polling là `null` còn của WebSocket B2 được đo; chỉ `sourceToChartDelayMs` và tỷ lệ dữ liệu cũ là so ngang được giữa hai chế độ [[3]](#ref-3). Nếu trích dẫn số phải nêu đúng metric và cửa sổ đo, tránh ghép `sourceToChartDelayMs` của chế độ này với `backendToChartMs` của chế độ kia.

## 4. Câu hỏi follow-up thường gặp

**Vì sao không gửi luôn snapshot lịch sử 519 nến qua WebSocket để chỉ dùng một giao thức?**

Vì một khung JSON lịch sử khoảng 64 KB sẽ chặn hàng đợi gửi các cập nhật realtime nhỏ trên cùng socket; REST đã có endpoint, cache single-flight và cơ chế giữ lỗi nguồn được kiểm chứng, nên tách snapshot sang REST và delta sang WebSocket rẻ hơn về độ trễ và giữ nguyên contract [[1]](#ref-1) [[8]](#ref-8).

**Làm sao tránh mất nến đóng ở ranh giới giữa REST snapshot và WebSocket?**

Web gửi `subscribe` và bật bộ đệm trước khi gọi REST; sau khi nhận snapshot, `reconcileSnapshotWithBuffer` hợp nhất theo `openTime`/`dataTime`, và nếu phát hiện nến cuối snapshot còn mở nhưng bộ đệm đã có nến kế tiếp thì trả `resync-required` để gọi REST lại thay vì nối qua khoảng trống [[6]](#ref-6) [[7]](#ref-7).

**Số đo `4642 ms` so với `40 ms` chứng minh điều gì và không chứng minh điều gì?**

Nó chứng minh trong benchmark rút gọn 10 Chromium client, cùng nguồn replay và cùng cửa sổ 21 giây, WebSocket cập nhật tới chart nhanh hơn và ít lưu lượng hơn REST Polling [[3]](#ref-3). Nó không chứng minh hiệu năng production vì thiếu lặp `180 giây × 3` tách máy, chỉ có một Chromium probe và chạy cùng host với API/DB [[2]](#ref-2).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[Kiểm chứng WebSocket cập nhật trực tiếp](../../testing/test-scopes/TS-002-market-data/websocket-verification.md)
3. <a id="ref-3"></a>[WebSocket Benchmark Summary](../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
4. <a id="ref-4"></a>[market-data.route.ts](../../../apps/api/src/api/routes/market-data.route.ts)
5. <a id="ref-5"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
6. <a id="ref-6"></a>[useRealtimeWorkspace.ts](../../../apps/web/app/hooks/useRealtimeWorkspace.ts)
7. <a id="ref-7"></a>[market-candle-merge.ts](../../../apps/web/app/utils/market-candle-merge.ts)
8. <a id="ref-8"></a>[cached-market-data.provider.ts](../../../apps/api/src/providers/market-data/cached-market-data.provider.ts)
9. <a id="ref-9"></a>[app.ts](../../../apps/api/src/app.ts)
