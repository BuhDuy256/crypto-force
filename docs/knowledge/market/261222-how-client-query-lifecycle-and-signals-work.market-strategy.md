# TanStack Query v5 xử lý retry/hủy request ra sao khi đổi pair và Realtime Strategy Signals cập nhật trên chart thế nào?

Đọc file này để biết TanStack Query v5 xử lý retry, hủy request và chia sẻ fetch ra sao khi đổi pair, và Realtime Strategy Signals được tính ở API rồi cập nhật vào chart qua REST và WebSocket như thế nào.

## Tóm tắt

- Ở TanStack Query v5, query chưa có data khi fetch lại quay về `status: 'pending'`, `error: null`; `errorUpdateCount` vẫn tăng và không về 0 khi fetch bắt đầu, nên nút Retry dựa vào `!data && errorUpdateCount > 0` giữ được trên màn hình trong lúc thử lại [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).
- Khi observer cuối cùng rời query và query function đã đọc `signal`, query hủy fetch và trả state về như trước; nếu query function không đọc `signal` hoặc không chuyển tiếp nó xuống `fetch`, request HTTP vẫn chạy tới deadline 10 giây [[1]](#ref-1) [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6).
- Khi một fetch đang chạy, `refetch()` trên query chưa có data trả lại promise đang chạy; `observer.refetch()` mặc định bật `cancelRefetch` nhưng với query chưa có data thì vẫn dùng chung promise, nên guard `if (query.isFetching) return` chỉ là lớp phòng thủ thêm [[1]](#ref-1) [[5]](#ref-5) [[6]](#ref-6).
- Code Web hiện tại đặt `retry: false`, `staleTime: Infinity`, `refetchInterval: false`, `refetchOnWindowFocus: false`, `refetchOnReconnect: false` cho các query Market Data; REST chỉ còn dùng cho tải ban đầu, đổi lựa chọn và backfill, còn cập nhật trực tiếp ghi vào query cache qua WebSocket [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9).
- Realtime Strategy Signals có hai nguồn: `GET /api/market-data/signals` trả snapshot lúc tải ban đầu/backfill, và kênh `signal` trên `/api/market-data/ws` được `RealtimeSignalService` đánh giá lại theo từng nến qua engine; client ghi snapshot vào query cache theo khóa `['market-data', 'signals', pair, timeframe, strategyId]` [[10]](#ref-10) [[11]](#ref-11) [[12]](#ref-12) [[13]](#ref-13).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Lỗi đã xảy ra thật trong quá trình build REST Market Data là **nút Retry dựa vào `isError`**: khi người dùng bấm Retry trên query chưa có data, state chuyển về `pending` và `error: null`, nên nút biến mất khỏi DOM, focus bị mất và nút chỉ xuất hiện lại nếu retry lỗi; bộ kiểm thử phải dùng điều kiện `!data && errorUpdateCount > 0` để giữ nút và giữ focus [[1]](#ref-1) [[3]](#ref-3).

Ba kịch bản **Ví dụ giả định** khi đổi pair hoặc xử lý tín hiệu theo cách ngây thơ:

- **Đổi pair mà không hủy request cũ:** nếu query function nhận `signal` nhưng không truyền nó xuống `fetch`, request nến của pair cũ vẫn chạy tới deadline 10 giây, chiếm kết nối và tạo lỗi `failed` trong browser dù kết quả không còn dùng; test mutation trong build đã chứng minh mutant "không chuyển tiếp abort" kéo request cũ tới deadline 10 giây [[1]](#ref-1) [[6]](#ref-6).
- **Gọi `refetch()` liên tục mà tưởng tạo nhiều request:** với query chưa có data, TanStack Query trả lại promise đang chạy thay vì mở request mới; bỏ guard `if (query.isFetching) return` làm mutant tương đương, nhưng vẫn giữ guard để bảo vệ trường hợp query đã có data và test kiểm `aria-disabled` cùng số request [[1]](#ref-1) [[6]](#ref-6).
- **Tính strategy ngay trong React theo mỗi nến:** nếu Web tự chạy engine, mỗi chart/tab phải tải đủ warmup, tự đồng bộ chỉ báo và dễ lệch với backtest; Crypto Force đặt `RealtimeSignalService` ở API để frontend không chứa logic strategy và chỉ nhận `RealtimeSignalSnapshot` đã tính [[14]](#ref-14) [[11]](#ref-11).

Một chi tiết nữa của môi trường phát triển: React `StrictMode` chạy thêm một chu kỳ setup/cleanup cho mỗi Effect, nên observer đầu rời query và request đầu của mỗi query bị hủy rồi được request thứ hai thay thế (`Inferred` từ hành vi observer của TanStack Query và cách test theo request cuối cùng) [[1]](#ref-1) [[15]](#ref-15) [[6]](#ref-6). Với WebSocket, `useRealtimeWorkspace` cố ý hoãn `connectWebSocket(false)` bằng `setTimeout(..., 0)` để tránh StrictMode tạo hai lần HTTP upgrade trước khi cleanup chạy [[13]](#ref-13).

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
sequenceDiagram
 participant U as Người dùng
 participant C as MarketChartCard
 participant Q as TanStack Query
 participant A as Web API
 U->>C: Bấm Retry khi chart chưa có dữ liệu
 C->>Q: query.refetch()
 Q-->>C: Chuyển pending, error null, giữ errorUpdateCount
 C->>Q: Gắn AbortSignal vào queryFn
 Q->>A: GET nến kèm thời hạn chờ (MK-34)
 alt Đổi pair khi request cũ đang chạy
 C->>Q: Observer cũ unmount theo queryKey cũ
 Q-->>A: Hủy request cũ qua AbortSignal
 Q->>A: GET nến cho queryKey mới
 else Request hoàn tất
 A-->>Q: CandleHistory
 Q-->>C: data mới, error null
 end
```

```mermaid
sequenceDiagram
 participant W as Web
 participant G as WS Gateway
 participant S as RealtimeSignalService
 participant E as Engine
 participant R as Strategy repository
 W->>G: Subscribe kênh signal cho pair, timeframe, strategy
 W->>W: Gọi REST lấy snapshot tín hiệu ban đầu
 S->>R: Đọc strategy của người dùng
 S->>E: generateSignals trên cửa sổ nến
 E-->>S: Tín hiệu, marker và overlay
 S-->>W: Snapshot tín hiệu qua REST hoặc WS
 G->>S: Nến live từ Stream Hub
 S->>E: Đánh giá lại bằng cửa sổ cache
 E-->>S: Tín hiệu mới
 S-->>G: Snapshot có provisional cho nến mở
 G-->>W: message type signal
 W->>W: Ghi vào query cache theo strategyId
```

### Vòng đời query khi Retry và đổi pair

`useMarketData.ts` khai báo `requestOptions` dùng chung cho candles, summary và signals: `retry: false`, `refetchOnMount: false`, `refetchOnReconnect: false`, `refetchInterval: false`, `refetchOnWindowFocus: false`; mỗi hook bổ sung `staleTime: Infinity` và `queryFn` nhận `signal` từ TanStack Query, truyền vào `getCandleHistory`/`getMarketSummary`/`getRealtimeSignals` rồi tiếp tục truyền xuống `fetch` qua `AbortController` nối trong `readJson` [[7]](#ref-7) [[16]](#ref-16). Nhờ đọc và chuyển tiếp `signal`, khi observer cuối cùng rời query — ví dụ đổi pair tạo query key mới và làm card cũ unmount — controller của query bị abort và request HTTP cũ kết thúc ngay thay vì chờ đủ `10 000 ms` [[1]](#ref-1) [[4]](#ref-4) [[16]](#ref-16).

`MarketChartCard` và `MarketSummary` dùng cùng một mẫu cho nút Retry: `showRetry = !data && errorUpdateCount > 0`, nút đặt `aria-disabled={isFetching}` và handler bỏ qua khi `isFetching` rồi gọi `query.refetch()`; nhờ vậy nút vẫn nằm trong DOM và giữ focus trong lúc retry đưa query về `pending`, kể cả khi lần retry trước đó lỗi tiếp [[8]](#ref-8) [[9]](#ref-9) [[7]](#ref-7) [[1]](#ref-1) [[3]](#ref-3) [[17]](#ref-17). `queryFn` còn so `dataTime`: nếu response tới có `dataTime` nhỏ hơn data đang có trong cache thì trả lại data hiện tại để không lùi dữ liệu [[7]](#ref-7). Khi query lỗi với `code === 'UNAUTHENTICATED'`, `useSessionGate` gọi `revalidate` để route hiện màn chặn đăng nhập thay vì lỗi chart [[7]](#ref-7).

Với WebSocket, `useRealtimeWorkspace` không dùng `refetchInterval`; nó mở một kết nối đa kênh, subscribe các kênh `kline`, `signal` và `summary`, đệm event nến trong lúc đồng bộ, rồi ghi trực tiếp `CandleHistory`, `MarketSummary` và `RealtimeSignalSnapshot` vào query cache bằng `client.setQueryData` [[13]](#ref-13) [[7]](#ref-7). Đổi pair reset bộ đệm, đổi `desiredChannels`, hủy `backfillAbortRef` và để query key mới tự fetch REST; đổi timeframe của một slot chỉ unsubscribe/subscribe phần kênh chênh lệch và giữ các chart khác [[13]](#ref-13).

### Realtime Strategy Signals trên chart

Nguồn snapshot ban đầu là `GET /api/market-data/signals`: route gắn `Cache-Control: no-store` và `requireSession`, controller kiểm query bằng `realtimeSignalSnapshotInputSchema` rồi gọi `getSignalSnapshot({ userId, pair, timeframe, strategyId })` [[10]](#ref-10) [[18]](#ref-18). Trong `RealtimeSignalService`, `resolveStrategy` trả strategy của người dùng nếu có và executable; nếu không có `strategyId`, strategy đã bị xóa hoặc definition không executable thì rơi về `MA Crossover (built-in)` với `fallbackNotice` [[11]](#ref-11). Service lấy số nến `500 + getRequiredWarmup(definition)`, giới hạn tối đa `1000` nến từ `MarketDataProvider`, tính `generateSignals`, `generateExitSignals`, `explainSignals`, `getOverlays` và tạo `markers` chỉ cho nến đã đóng trong cửa sổ hiển thị 500 nến; `latestSignal` có thể đến từ nến đang mở nên snapshot gắn `provisional: !lastCandle.isClosed` [[11]](#ref-11). Với strategy cần tin tức, service đọc `listSentimentForWindow` theo lookback của plugin; `dataTime` của snapshot lấy từ cửa sổ nến [[11]](#ref-11).

Kênh `signal` trên WebSocket được `MarketDataWsGateway` quản lý trong `signalSubscriptions` theo khóa kline; khi Stream Hub phát event nến, gateway gọi `realtimeSignalService.onLiveCandle(event)` để cập nhật cửa sổ cache rồi với mỗi subscription gọi `evaluateFromCache` và gửi frame `{ type: 'signal', signal }` [[12]](#ref-12) [[11]](#ref-11). Nến đang mở bị throttle tối đa mỗi 1 giây một lần đánh giá cho mỗi subscription, còn nến đã đóng được đánh giá ngay; cờ `inFlight` bỏ qua event mới nếu lần đánh giá trước chưa xong [[12]](#ref-12). Phía Web, `useRealtimeSignals` tạo query key `['market-data', 'signals', pair, timeframe, strategyId ?? 'builtin']`; handler `case 'signal'` kiểm pair, so `dataTime` rồi `setQueryData`, còn `runBackfill` gọi thêm REST signals song song với chart và summary; `MarketChartCard` hiển thị badge `latestSignal` kèm nhãn `(provisional)` khi snapshot đang dựa trên nến mở, hoặc `Signals paused` khi workspace dừng/đang kết nối lại [[13]](#ref-13) [[8]](#ref-8) [[9]](#ref-9).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

**Đánh đổi của mô hình hiện tại:**

- **Không tự retry và không polling mặc định:** `retry: false` và tắt mọi nguồn refetch tự động giúp chart không tự bắn request khi lỗi hoặc khi tab hiện lại, đổi lại người dùng phải bấm Retry cho lỗi tải ban đầu, còn dữ liệu trực tiếp phụ thuộc hoàn toàn vào vòng WebSocket và backfill [[7]](#ref-7) [[13]](#ref-13).
- **Đánh giá tín hiệu lặp theo từng người xem:** mỗi tab có subscription riêng nên cùng một pair/timeframe có thể bị đánh giá lại nhiều lần cho nhiều client; đổi lại API giữ được phân quyền strategy theo tài khoản và frontend không chứa engine [[11]](#ref-11) [[12]](#ref-12) [[14]](#ref-14).
- **Bộ nhớ query giữ theo `strategyId`:** khi người dùng đổi strategy nguồn, query key mới được tạo và query cũ vẫn nằm trong cache tới khi bị dọn; đổi lại lịch sử tín hiệu từng strategy không trộn vào nhau [[13]](#ref-13) [[7]](#ref-7).

**Các vấn đề xác minh được trong mã hiện tại:**

1. **Nút Retry signals không dùng `errorUpdateCount`:** khối Retry của tín hiệu trong `MarketChartCard` chỉ render khi `signalQuery.isError`, nên khi bấm "Retry signals" trên query chưa có data, query quay về `pending` và cả khối lỗi biến mất trong lúc tải; focus bị mất đúng lỗi mà chart và sidebar đã tránh bằng `errorUpdateCount` [[8]](#ref-8) [[9]](#ref-9) [[1]](#ref-1) [[3]](#ref-3).
2. **`evaluateFromCache` chấp nhận cửa sổ cache ngắn hơn warmup cần thiết:** điều kiện tái sử dụng là `cached.candles.length >= Math.min(requiredCandles, DISPLAY_CANDLES)`, tức chỉ đòi tối thiểu 500 nến; nếu strategy cần warmup lớn hơn 500 (ví dụ slow period cao), cache 519 nến vẫn được dùng dù `requiredCandles` lớn hơn, nên tín hiệu có thể được tính khi thiếu nến khởi động [[11]](#ref-11) [[7]](#ref-7) [[14]](#ref-14).
3. **Subscription chỉ có kênh `signal` không tự kéo subscription kline upstream:** trong `handleClientMessage`, nhánh `channel.kind === 'signal'` chỉ thêm vào `signalSubscriptions` mà không gọi `streamHub.subscribe` cho kênh kline tương ứng; gateway chỉ nhận được event nến nếu có client khác (hoặc chính client đó) đã subscribe kênh `kline`, nên một client chỉ subscribe `signal` sẽ không nhận tín hiệu mới [[12]](#ref-12). Client UI hiện tại luôn gửi kèm kênh kline trong `buildDesiredChannels` nên đường UI bình thường không gặp lỗi này, nhưng contract WebSocket vẫn cho phép subscribe độc lập [[13]](#ref-13).
4. **`resolveStrategy` gọi `strategyService.getDetail` cho từng client ở mỗi lần đánh giá:** `getDetail` đọc strategy và danh sách backtest gần đây từ DB, nên mỗi nến đóng (hoặc mỗi 1 giây với nến mở) mỗi subscription có thể tạo thêm truy vấn DB và một lần chạy engine trùng lặp; không có cache theo `strategyId`/user hay gộp các client dùng chung strategy [[11]](#ref-11) [[12]](#ref-12) [[19]](#ref-19). `Inferred`: với nhiều tab cùng theo một strategy, tải DB và CPU engine tăng theo số subscription chứ không theo số strategy.
5. **Cửa sổ cache nến bị ghi đè theo request snapshot:** `getSignalSnapshot` luôn gọi `loadCandleWindow` với `requiredCandles` của strategy hiện tại rồi gán lại `candleCache` cho khóa `pair:timeframe`, còn `evaluateFromCache` có thể tái sử dụng cửa sổ nhỏ hơn; hai strategy khác warmup trên cùng pair/timeframe có thể thay nhau rút ngắn cửa sổ cache và gây thêm lượt tải nến [[11]](#ref-11).
6. **Backfill tín hiệu bỏ qua lỗi hoàn toàn:** nhánh gọi `getRealtimeSignals` trong `runBackfill` có `catch` rỗng, không đánh dấu `partial_sync` hay `incompleteChannelsRef`, nên chart có thể báo đồng bộ xong trong khi query tín hiệu vẫn giữ snapshot cũ hoặc checkpoint lỗi trước đó [[13]](#ref-13).

## 4. Câu hỏi follow-up thường gặp

**Vì sao điều kiện hiện Retry dùng `errorUpdateCount` thay vì `isError`?**
Vì khi query chưa có data bắt đầu fetch lại, TanStack Query v5 đặt `status: 'pending'` và `error: null`, làm `isError` false và nút biến mất; `errorUpdateCount` là tổng số lỗi và không về 0 khi fetch bắt đầu, nên `!data && errorUpdateCount > 0` giữ nút và focus xuyên suốt lần retry [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3).

**Làm sao request nến cũ thực sự bị hủy khi đổi pair?**
Query function phải nhận `signal` từ TanStack Query, chuyển nó vào `getCandleHistory`, rồi `readJson` tạo `AbortController` nối với `signal` và truyền controller đó vào `fetch`; thiếu một mắt nối, query vẫn hủy observer nhưng request HTTP cũ tiếp tục chạy tới deadline [[1]](#ref-1) [[4]](#ref-4) [[16]](#ref-16) [[6]](#ref-6).

**Vì sao Realtime Strategy Signals cần cả REST lẫn WebSocket?**
REST trả snapshot đầy đủ ban đầu hoặc sau khi reconnect/backfill, còn WebSocket chỉ đẩy snapshot mới mỗi khi có nến khiến cửa sổ thay đổi; `runBackfill` vẫn gọi `/signals` song song để không giữ tín hiệu cũ khi chart đã bù dữ liệu [[10]](#ref-10) [[11]](#ref-11) [[12]](#ref-12) [[13]](#ref-13).

## References

1. <a id="ref-1"></a>[query.ts, @tanstack/query-core 5.107.1](https://unpkg.com/@tanstack/query-core@5.107.1/src/query.ts), TanStack, truy cập ngày 2026-11-21
2. <a id="ref-2"></a>[useQuery](https://tanstack.com/query/v5/docs/framework/react/reference/useQuery), TanStack Query v5 docs, truy cập ngày 2026-11-21
3. <a id="ref-3"></a>[Kết quả build REST Market Data](../../build/feat/market-data/implementation/work/step-08-rest-build/execution.md)
4. <a id="ref-4"></a>[Query Cancellation](https://tanstack.com/query/v5/docs/framework/react/guides/query-cancellation), TanStack Query v5 docs, truy cập ngày 2026-11-21
5. <a id="ref-5"></a>[queryObserver.ts, @tanstack/query-core 5.107.1](https://unpkg.com/@tanstack/query-core@5.107.1/src/queryObserver.ts), TanStack, truy cập ngày 2026-11-21
6. <a id="ref-6"></a>[rest-history.spec.ts](../../../apps/web/e2e/market-data/rest-history.spec.ts)
7. <a id="ref-7"></a>[useMarketData.ts](../../../apps/web/app/hooks/useMarketData.ts)
8. <a id="ref-8"></a>[MarketChartCard.tsx](../../../apps/web/app/pages/Realtime/components/MarketChartCard.tsx)
9. <a id="ref-9"></a>[MarketSummary.tsx](../../../apps/web/app/pages/Realtime/components/MarketSummary.tsx)
10. <a id="ref-10"></a>[market-data.route.ts](../../../apps/api/src/api/routes/market-data.route.ts)
11. <a id="ref-11"></a>[realtime-signal.service.ts](../../../apps/api/src/services/realtime-signal.service.ts)
12. <a id="ref-12"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
13. <a id="ref-13"></a>[useRealtimeWorkspace.ts](../../../apps/web/app/hooks/useRealtimeWorkspace.ts)
14. <a id="ref-14"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
15. <a id="ref-15"></a>[StrictMode](https://react.dev/reference/react/StrictMode), React docs, truy cập ngày 2026-11-21
16. <a id="ref-16"></a>[market-data.ts (Web API)](../../../apps/web/app/api/market-data.ts)
17. <a id="ref-17"></a>[useRetryFocus.ts](../../../apps/web/app/hooks/useRetryFocus.ts)
18. <a id="ref-18"></a>[market-data.controller.ts](../../../apps/api/src/api/controllers/market-data.controller.ts)
19. <a id="ref-19"></a>[strategy.service.ts](../../../apps/api/src/services/strategy.service.ts)
