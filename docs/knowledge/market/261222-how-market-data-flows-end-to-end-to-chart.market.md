# Dữ liệu nến đi qua những thành phần nào từ Binance đến chart và mergeCandleEvent xử lý đồng bộ/lệch ranh giới ra sao?

Đọc file này để biết dữ liệu nến đi qua những thành phần nào từ Binance tới chart, cửa sổ 519 nến được rút gọn ra sao và `mergeCandleEvent` xử lý đồng bộ hoặc lệch ranh giới như thế nào.

## Tóm tắt

- Binance là nguồn Market Data duy nhất; frontend không gọi Binance trực tiếp mà đi qua adapter, Stream Hub và WebSocket Gateway của API [[1]](#ref-1).
- API trả `519` nến cho một chart: `500` nến hiển thị cộng `19` nến khởi động để MA(20) có giá trị ngay từ nến đầu tiên; `warmupCount` đánh dấu phần nến chỉ dùng để tính MA, còn chart chỉ vẽ `500` nến [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).
- Luồng lịch sử đi qua REST rồi gặp luồng trực tiếp tại bước hợp nhất phía Web theo quy trình **Subscribe → Buffer → REST Snapshot → Merge → Live**; hàm thuần `mergeCandleEvent` và `reconcileSnapshotWithBuffer` xử lý trùng nến, đến muộn, sai schema và lệch ranh giới đóng nến [[1]](#ref-1) [[4]](#ref-4).
- Nếu nến cuối trong snapshot còn mở nhưng event đệm đã sang `openTime` mới hơn, merge trả `resync-required` với lý do `missing-closed-boundary` thay vì nối đè dữ liệu chưa xác minh; vượt quá 50 event đệm cũng trả `resync-required` với lý do `buffer-overflow` [[4]](#ref-4) [[1]](#ref-1).
- Trong bài đo `comparisonA_restPollingVsWebSocket` với 10 Chromium client, `sourceToChartDelayMs` p95 là `4.642 ms` với REST polling và `40 ms` với WebSocket, phản ánh độ trễ đầu–cuối trong môi trường benchmark chứ không phải mọi cấu hình production [[1]](#ref-1) [[5]](#ref-5).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Các tình huống dưới đây là **Ví dụ giả định** cho một chart đang mở Realtime:

- **Gọi REST trước rồi mới subscribe:** một nến đóng ngay giữa lúc nhận response REST và lúc lệnh subscribe tới Binance sẽ bị mất, vì không có event nào phủ khoảng thời gian đó. Quy trình đúng là subscribe và bật bộ đệm trước, rồi mới gọi REST snapshot [[1]](#ref-1) [[4]](#ref-4).
- **Subscribe nhưng không có bộ đệm:** event trực tiếp tới trước snapshot REST sẽ bị áp vào dữ liệu cũ hoặc bị ghi đè khi snapshot về, tạo nến trùng hoặc lùi thời gian. `useRealtimeWorkspace` đệm event theo từng kênh trong lúc `syncing` để tránh đúng lỗi này [[6]](#ref-6).
- **Nối đè khi thiếu bản chốt nến trước:** nếu snapshot kết thúc bằng nến đang mở và event kế tiếp đã có `openTime` mới hơn, việc append thẳng sẽ bỏ mất `isClosed` và OHLCV cuối của nến trước. `mergeCandleEvent` trả `resync-required` (`missing-closed-boundary`) để chạy lại backfill thay vì che lỗ hổng [[4]](#ref-4) [[1]](#ref-1).
- **Ghi đè nến đã đóng hoặc nhận dữ liệu cũ:** nếu merge không kiểm `dataTime` và `openTime`, một event đến muộn có thể ghi đè nến đã đóng hoặc chèn nến cũ vào giữa trục thời gian; rule hiện tại bỏ qua các trường hợp đó [[4]](#ref-4) [[1]](#ref-1).
- **Chỉ trả 500 nến mà không có warmup:** MA(20) của 19 nến đầu trong cửa sổ hiển thị sẽ thiếu mẫu; API trả thêm 19 nến và Web dùng toàn bộ chúng để tính MA nhưng chỉ vẽ 500 nến [[1]](#ref-1) [[2]](#ref-2) [[7]](#ref-7).

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
flowchart LR
 BIN[Binance] --> RA[Adapter REST và cache]
 BIN --> SA[Adapter Binance WS]
 RA --> R[API REST]
 SA --> H[Stream Hub]
 H --> G[WS Gateway]
 R --> W[useRealtimeWorkspace]
 G --> C[WS Client]
 C --> W
 W --> M[mergeCandleEvent]
 M --> CH[Chart]
```

```mermaid
sequenceDiagram
 participant W as Web
 participant G as WS Gateway
 participant H as Stream Hub
 participant R as API REST
 W->>G: Mở WS và subscribe các kênh
 G->>H: Đăng ký subscriber
 W->>W: Bật bộ đệm event theo kênh
 par Event trực tiếp đến trong lúc đồng bộ
 H-->>G: Event nến đã chuẩn hóa
 G-->>W: Đẩy event vào bộ đệm
 and Gọi snapshot lịch sử
 W->>R: GET nến theo pair và timeframe
 R-->>W: Snapshot lịch sử kèm dataTime
 end
 W->>W: Hợp nhất snapshot với bộ đệm
 alt Thiếu ranh giới nến đóng
 W->>R: Gọi lại snapshot sau khi xóa bộ đệm
 else Hợp nhất thành công
 W->>W: Chuyển sang trạng thái live
 end
```

### Luồng REST và cửa sổ 519 nến

Một request lịch sử đi theo thứ tự Route → `requireSession` → Controller → `MarketDataService` → `CachedMarketDataProvider` → adapter Binance; service chỉ xin `REQUEST_CANDLES = 500 + 20 - 1 = 519` nến và tính `warmupCount = max(0, candles.length - 500)` trước khi trả `CandleHistory` đã kiểm bằng schema dùng chung [[2]](#ref-2) [[8]](#ref-8) [[9]](#ref-9) [[10]](#ref-10). Cache decorator nằm giữa service và adapter: khóa còn hạn thì trả snapshot cũ kèm `dataTime` cũ, hết hạn mới gọi Binance; adapter gắn `dataTime` theo đồng hồ API và đánh dấu `isClosed = closeTime < dataTime` cho từng nến [[9]](#ref-9) [[10]](#ref-10) [[1]](#ref-1).

Ở Web, `CandlestickChart` cắt `history.candles.slice(history.warmupCount)` để vẽ đúng cửa sổ hiển thị, còn `toChartSeries` tính MA(20) trên toàn bộ mảng nến rồi chỉ bắt đầu xuất điểm MA từ nến có đủ 20 mẫu; nhờ vậy nến hiển thị đầu tiên đã có MA(20) thay vì 19 nến đầu bị trống [[3]](#ref-3) [[7]](#ref-7). Code Web hiện tại không còn vòng polling định kỳ như baseline: `useCandleHistory` và `useMarketSummary` đặt `refetchInterval: false`, `refetchOnWindowFocus: false`, `refetchOnReconnect: false`, `staleTime: Infinity`, còn `MarketChartCard` hiển thị trạng thái tải và nút Retry từ dữ liệu query cache; phần cập nhật liên tục đến từ WebSocket, trong khi số đo baseline `polling-v2` được dùng để đối chiếu [[11]](#ref-11) [[12]](#ref-12) [[13]](#ref-13) [[14]](#ref-14).

### Luồng WebSocket và đồng bộ lịch sử với trực tiếp

Phía API, `BinanceStreamProvider` chuẩn hóa event Binance thành domain event; `MarketDataStreamHub` kiểm schema, chia sẻ subscription theo khóa `kline:<pair>:<timeframe>` hoặc `summary:<pair>`, giữ subscription upstream thêm 5 giây khi hết subscriber, gọi `invalidateCandles` khi gặp nến đóng và tuần tự hóa JSON đúng một lần cho mỗi event để fan-out [[15]](#ref-15) [[1]](#ref-1). `MarketDataWsGateway` xác thực phiên lúc upgrade, quản lý subscribe/unsubscribe theo từng client, giới hạn 10 kênh mỗi kết nối và đẩy frame đã tuần tự hóa tới client [[16]](#ref-16). Phía Web, `createMarketDataWsClient` nhận frame, còn `useRealtimeWorkspace` giữ trạng thái kết nối, bộ đệm theo kênh, danh sách kênh mong muốn và gọi `runBackfill` mỗi khi cần đồng bộ lại [[17]](#ref-17) [[6]](#ref-6) [[18]](#ref-18).

Quy trình chuyển giao luôn theo thứ tự **Subscribe → Buffer → REST Snapshot → Merge → Live**: Web gửi subscribe cho các kênh đang xem và đánh dấu các kênh kline vào `syncingChannelsRef` kèm bộ đệm rỗng; event trực tiếp đến trong lúc đó được đẩy vào `candleBuffersRef` thay vì áp ngay vào query cache. Khi REST snapshot về, `reconcileSnapshotWithBuffer` duyệt bộ đệm theo thứ tự và gọi `mergeCandleEvent` cho từng event; chỉ khi hợp nhất xong và kiểm được không có lệch ranh giới thì history mới được ghi vào query cache và trạng thái chuyển dần sang `live` [[6]](#ref-6) [[4]](#ref-4) [[18]](#ref-18).

`mergeCandleEvent` là hàm thuần trong `apps/web/app/utils/market-candle-merge.ts` và áp các quy tắc sau [[4]](#ref-4):

- Event sai schema, khác `pair`/`timeframe` với history, hoặc có `dataTime < history.dataTime` thì trả `ignored`; event có `openTime` nhỏ hơn nến cuối cũng bị bỏ qua.
- Event cùng `openTime` với nến cuối đang mở (`isClosed: false`) thì thay thế nến cuối tại chỗ và tính lại `warmupCount`; cùng `openTime` với nến cuối đã đóng thì `ignored` để không ghi đè nến đã chốt.
- Event có `openTime` lớn hơn nến cuối đã đóng thì append và cắt mảng về tối đa `500 + 19 = 519` nến; nếu nến cuối chưa đóng thì trả `resync-required` với `reason: 'missing-closed-boundary'`.
- History rỗng thì event đầu tiên được áp với `warmupCount: 0`; bộ đệm quá `50` event hoặc một event trong bộ đệm gây lệch ranh giới làm `reconcileSnapshotWithBuffer` trả `resync-required` với `reason: 'buffer-overflow'` hoặc `'missing-closed-boundary'` [[4]](#ref-4).
- Khi `runBackfill` nhận `resync-required`, nó xóa bộ đệm, xin snapshot REST lần thứ hai và hợp nhất lại; nếu vẫn lỗi thì đánh dấu kênh vào `incompleteChannelsRef` và `hasPartialSyncErrorRef` để trạng thái tổng quan thành `partial_sync` [[6]](#ref-6) [[1]](#ref-1).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

**Đánh đổi của thiết kế hiện tại:**

- **Phức tạp phía client để tránh mất dữ liệu:** bộ đệm, hai hàm merge thuần và trạng thái `syncing` làm tăng số trạng thái phải kiểm; đổi lại hệ thống không tạo khoảng trống giữa REST và WS và không tạo nến trùng [[1]](#ref-1) [[12]](#ref-12).
- **Backfill đồng loạt vẫn tạo cụm HTTP:** khi nhiều client cùng reconnect, mỗi client gọi REST snapshot cho các chart và sidebar, nên dù Binance được cache bảo vệ, đường `requireSession` + PostgreSQL và băng thông HTTP vẫn có thể dồn tải [[1]](#ref-1) [[14]](#ref-14).
- **Một event bị sai hoặc thiếu có thể kéo cả kênh đi backfill:** cơ chế phát hiện lệch ranh giới thay vì tự đoán sẽ tốn thêm một vòng REST, đổi lại đảm bảo OHLCV của nến đóng không bị hỏng âm thầm [[12]](#ref-12).

**Các vấn đề xác minh được trong mã hiện tại:**

1. **Nhánh hợp nhất bộ đệm trong `evaluateReadyState` bỏ qua kết quả `resync-required`:** khi query cache có snapshot và bộ đệm còn event, đoạn này xóa bộ đệm trước, gọi `reconcileSnapshotWithBuffer`, nhưng chỉ xử lý nhánh `ready`; nhánh `resync-required` không kích hoạt `runBackfill`, không đánh dấu `incompleteChannelsRef` và vẫn có thể đi tiếp tới trạng thái `live` [[6]](#ref-6). `Inferred`: một chart tải ban đầu đúng lúc lệch ranh giới có thể hiển thị snapshot cũ mà không tự xin lại backend.
2. **Ngưỡng đệm lệch một đơn vị và im lặng khi tràn:** `useRealtimeWorkspace` khai báo `MAX_BUFFER_CAP = 51`, còn `reconcileSnapshotWithBuffer` coi `bufferedEvents.length > 50` là `buffer-overflow`; event thứ 51 vẫn được đẩy vào bộ đệm nhưng chắc chắn gây resync, và các event sau khi chạm `51` bị bỏ qua âm thầm trong `handleServerMessage` mà không đánh dấu tràn [[6]](#ref-6) [[4]](#ref-4).
3. **`setPair` hủy backfill nhưng không đặt lại `isBackfillingRef`:** `runBackfill` thoát sớm ở cuối khi `isStaleRun()` đúng nên không chạy dòng hạ `isBackfillingRef.current = false`; `setPair` cũng không hạ cờ này mà chỉ hủy controller, xóa bộ đệm và đổi pair [[6]](#ref-6). `Inferred`: nếu người dùng đổi pair đúng lúc một lượt backfill đang chạy, `evaluateReadyState` có thể kẹt ở `syncing` vì kiểm `isBackfillingRef` trước khi xét query, trong khi `resyncNow` cũng từ chối chạy khi cờ còn bật.
4. **Backfill tín hiệu lỗi bị nuốt và không báo `partial_sync`:** nhánh gọi `getRealtimeSignals` trong `runBackfill` có `catch` rỗng, nên lỗi REST của signal không đặt `sawFailure` hay `incompleteChannelsRef`; chart và sidebar vẫn báo đồng bộ xong trong khi badge tín hiệu có thể giữ snapshot cũ [[6]](#ref-6).
5. **Trạng thái `live` có thể xuất hiện khi một chart đang lỗi tải ban đầu:** `evaluateReadyState` chỉ coi query là chưa sẵn sàng khi `fetchStatus === 'fetching'` chưa có data hoặc `status === 'pending'`; query đã chuyển `error` không có data không chặn trạng thái tổng quan, còn listener query cache chỉ hủy kênh đã subscribe của chart lỗi [[6]](#ref-6). `Inferred`: UI toàn trang có thể hiện `live` trong khi một card vẫn ở `initial_error`; đây là chủ ý ở cấp chart nhưng dễ gây hiểu nhầm khi đọc trạng thái tổng quan.

## 4. Câu hỏi follow-up thường gặp

**Vì sao API trả 519 nến thay vì đúng 500 hay 520?**
Vì chart hiển thị tối đa 500 nến và MA(20) cần 19 nến trước cửa sổ để tính giá trị cho nến đầu tiên, nên tổng là `500 + 20 - 1 = 519`; `warmupCount` cho Web biết phải cắt bao nhiêu nến khi vẽ [[2]](#ref-2) [[1]](#ref-1) [[3]](#ref-3).

**Vì sao phải subscribe trước rồi mới gọi REST snapshot?**
Vì mọi nến đóng xảy ra giữa lúc nhận snapshot và lúc subscribe hoàn tất sẽ bị mất nếu không có event nào phủ khoảng đó; đệm event trước rồi hợp nhất sau là cách tránh khoảng trống mà không cần server giữ lịch sử riêng [[1]](#ref-1) [[4]](#ref-4).

**Vì sao lệch ranh giới lại yêu cầu resync thay vì tự vá nến?**
Vì nến cuối trong snapshot đang mở nghĩa là bản chốt cuối của nó chưa được xác minh; server không biết đó là nến bị mất hay chỉ là cập nhật đến muộn, nên gọi lại snapshot sau khi cache đã vô hiệu hóa là cách duy nhất bảo toàn OHLCV đã đóng [[4]](#ref-4) [[1]](#ref-1) [[12]](#ref-12).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[market-data.service.ts](../../../apps/api/src/services/market-data.service.ts)
3. <a id="ref-3"></a>[CandlestickChart.tsx](../../../apps/web/app/pages/Realtime/components/CandlestickChart.tsx)
4. <a id="ref-4"></a>[market-candle-merge.ts](../../../apps/web/app/utils/market-candle-merge.ts)
5. <a id="ref-5"></a>[WebSocket Benchmark Summary](../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
6. <a id="ref-6"></a>[useRealtimeWorkspace.ts](../../../apps/web/app/hooks/useRealtimeWorkspace.ts)
7. <a id="ref-7"></a>[market-chart.ts](../../../apps/web/app/utils/market-chart.ts)
8. <a id="ref-8"></a>[market-data.route.ts](../../../apps/api/src/api/routes/market-data.route.ts)
9. <a id="ref-9"></a>[cached-market-data.provider.ts](../../../apps/api/src/providers/market-data/cached-market-data.provider.ts)
10. <a id="ref-10"></a>[binance.provider.ts](../../../apps/api/src/providers/market-data/binance.provider.ts)
11. <a id="ref-11"></a>[useMarketData.ts](../../../apps/web/app/hooks/useMarketData.ts)
12. <a id="ref-12"></a>[Architectural Decisions](../../architecture/30-decisions.md)
13. <a id="ref-13"></a>[MarketChartCard.tsx](../../../apps/web/app/pages/Realtime/components/MarketChartCard.tsx)
14. <a id="ref-14"></a>[Cache REST bảo vệ Binance như thế nào và vì sao 50 client vẫn nghẽn PostgreSQL trong baseline polling-v2?](261222-how-rest-cache-protects-binance-and-bottlenecks.market.md)
15. <a id="ref-15"></a>[market-data-stream.service.ts](../../../apps/api/src/services/market-data-stream.service.ts)
16. <a id="ref-16"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
17. <a id="ref-17"></a>[market-data-ws.ts](../../../apps/web/app/api/market-data-ws.ts)
18. <a id="ref-18"></a>[System States & Lifecycle](../../architecture/20-state-machine.md)
