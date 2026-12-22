# Cache REST bảo vệ Binance như thế nào và vì sao 50 client vẫn nghẽn PostgreSQL trong baseline polling-v2?

Đọc file này để biết cache REST Market Data bảo vệ Binance bằng những cơ chế nào và vì sao baseline `polling-v2` vẫn nghẽn ở PostgreSQL khi có 50 client dù tải lên Binance rất thấp.

## Tóm tắt

- Cache REST là một decorator bọc adapter Binance, gồm bốn lớp bảo vệ chính: **single-flight** gộp request trùng khóa, **negative caching** giữ cả lỗi nguồn trong TTL 5 giây, **cooldown theo `Retry-After`** khi Binance trả 429/418 và **deadline layering** (`5000 ms` ở adapter so với `10 000 ms` ở Web) [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5).
- Nhờ các lớp này, một instance API có mức trần lý thuyết `504 weight/phút` cho tập 3 pair và 6 timeframe hiện tại, thấp xa giới hạn `6000 weight/phút` mỗi IP của Binance; baseline `polling-v2` đo được `120 weight/60 giây` ở cả 1 client và 10 client, kể cả khi nguồn trả lỗi 503 [[1]](#ref-1) [[2]](#ref-2) [[6]](#ref-6).
- Cache chỉ nằm ở đoạn **API → Binance**, không giảm request từ browser vào API; mỗi request vẫn đi qua `requireSession` gọi `auth.api.getSession` và tốn ít nhất hai lượt truy vấn PostgreSQL tuần tự khi chưa bật cookie cache [[1]](#ref-1) [[7]](#ref-7) [[8]](#ref-8).
- Trong baseline `polling-v2` trên máy local, lượt 50 client dừng ở `192,9 giây` trước khi vào steady với pool 10 kết nối, đỉnh `waiting = 143`, event loop p95 `1325,4 ms`, HTTP p95 `10 120 ms`, dù Binance chỉ nhận `158` request upstream; kết quả mức 50 client mang trạng thái `Inconclusive` [[6]](#ref-6).
- Ở vòng polling, mỗi client tải lại toàn bộ cửa sổ 519 nến chưa nén với lưu lượng `2,65–2,71 MB/phút`, làm rõ giới hạn băng thông của REST polling so với WebSocket [[2]](#ref-2) [[6]](#ref-6).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Với 50 client cùng mở Realtime, mỗi client poll 4 chart và 1 sidebar mỗi 5 giây (**Ví dụ giả định**):

- **Cache stampede khi hết hạn:** nếu cache chỉ lưu giá trị thành công và không gộp request đang chạy, đúng lúc khóa `BTCUSDT:5m` hết hạn, 15 người đến trong 200 ms sẽ cùng thấy cache trống và cùng gọi Binance. Single-flight chặn đúng cảnh này bằng cách cho request đầu tiên giữ một promise `pending` trên khóa, các request sau chờ chung kết quả [[3]](#ref-3) [[5]](#ref-5).
- **Retry storm khi Binance lỗi:** nếu cache bỏ qua lỗi nguồn, Binance trả 503 trong 10 giây sẽ khiến mọi đợt poll xuyên thẳng qua cache; phép tính trong quyết định giữ lỗi nguồn cho thấy 50 client × 5 query × 12 lần/phút tạo `3000` request/phút và `6000 weight/phút`, chạm đúng giới hạn IP lúc Binance đang yếu [[2]](#ref-2). Negative caching giữ `MarketDataProviderError` trong 5 giây nên số lời gọi không tăng theo số client [[3]](#ref-3).
- **Khóa IP khi dính 429/418:** nếu adapter vẫn tiếp tục gửi sau khi Binance báo giới hạn, Binance có thể khóa IP từ 2 phút tới 3 ngày; cooldown đọc `Retry-After` và trả `503` ngay trong thời gian đó [[1]](#ref-1) [[4]](#ref-4).
- **Cắt kết nối trước khi API kịp phân loại lỗi:** nếu deadline của Web ngắn hơn deadline gọi Binance, chart sẽ tự hết hạn trước khi API trả `503 MARKET_DATA_UNAVAILABLE` đã phân loại. Thứ tự hiện tại là adapter `5000 ms` và Web `10 000 ms` [[4]](#ref-4) [[5]](#ref-5).

Còn nếu chỉ dựa vào cache mà bỏ qua phần trước cache, hệ thống vẫn hỏng theo cách khác — và đây là sự cố thật đã đo trong baseline `polling-v2`. Mỗi request từ browser vẫn phải đi qua HTTP, `requireSession` đọc phiên trong PostgreSQL rồi mới tới service và cache; khi 50 trình duyệt Chromium cùng chạy trên máy local với API và PostgreSQL, pool 10 kết nối bão hòa, lượt `polling-v2-success-50-r1` dừng ở pha khởi tạo sau `192,9 giây`, dù upstream chỉ nhận `158` request [[6]](#ref-6).

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
flowchart LR
 C[Nhiều client đang poll] -- tăng theo số client --> R[requireSession]
 R -- đọc phiên --> DB[(PostgreSQL pool)]
 R --> S[MarketDataService]
 S --> D[Cache decorator]
 D -- cố định theo số khóa --> B[Binance REST adapter]
 B -- phản hồi 429 hoặc 418 --> K[Cooldown theo Retry-After]
```

```mermaid
sequenceDiagram
 participant S as MarketDataService
 participant D as Cache decorator
 participant B as Binance adapter
 S->>D: Yêu cầu nến theo khóa
 alt Khóa còn hạn
 D-->>S: Trả snapshot đã giữ
 else Đang có request chờ
 D-->>S: Chờ chung promise đang chạy
 else Khóa hết hạn
 D->>B: Gọi nguồn một lần
 alt Thành công
 B-->>D: Nến và dataTime
 D-->>S: Lưu theo TTL tính từ lúc trả về
 else Lỗi nguồn
 B-->>D: Lỗi không khả dụng hoặc dữ liệu sai
 D-->>S: Giữ lỗi theo cùng TTL
 end
 end
```

Cache nằm trong `createCachedMarketDataProvider` ở `apps/api/src/providers/market-data/cached-market-data.provider.ts`, bọc adapter Binance qua cùng interface `MarketDataProvider` do composition root `apps/api/src/index.ts` lắp ráp; `MarketDataService` chỉ nhận interface, không import adapter [[3]](#ref-3) [[4]](#ref-4) [[9]](#ref-9). Hàm `read()` dùng chung cho hai map riêng là `candles` (khóa `candles:pair:timeframe:limit`) và `summaries` (khóa `summary:pair`). Trạng thái của một khóa là một trong ba dạng: `{ pending: Promise }`, `{ value, expiresAt }` hoặc `{ error, expiresAt }`.

Điều quan trọng về thời điểm tính TTL: mốc 5 giây bắt đầu khi provider bên trong resolve hoặc reject, không phải lúc request vào API [[3]](#ref-3) [[1]](#ref-1). Vì vậy (**Ví dụ giả định**), nếu Binance mất 3 giây mới trả nến, snapshot vẫn được dùng trọn 5 giây sau đó. Lỗi `MarketDataProviderError` (cả `unavailable` lẫn `invalid`) được giữ theo cùng TTL; lỗi bất ngờ không phải lỗi provider thì xóa khóa ngay để không che giấu bug nội bộ [[3]](#ref-3) [[2]](#ref-2). Khi `MarketDataStreamHub` nhận nến có `isClosed: true`, hub gọi `invalidateCandles(pair, timeframe)` để lần backfill kế tiếp không đọc snapshot cũ ở biên đóng nến [[1]](#ref-1) [[3]](#ref-3).

Ở adapter Binance, `request()` kiểm `cooldownUntil` trước khi phát request, đặt `AbortController` với deadline `timeoutMs`, đọc header `x-mbx-used-weight-1m` để log, và khi gặp 429/418 thì đọc `Retry-After` (tính bằng giây) để đẩy `cooldownUntil` lên `dataTime + seconds * 1000`; mọi endpoint dùng chung một `cooldownUntil` nên chặn cả klines lẫn ticker [[4]](#ref-4) [[1]](#ref-1). Ở Web, `readJson()` trong `apps/web/app/api/market-data.ts` đặt deadline `CHART_TIMEOUT_MS = 10 000 ms`, dài hơn `timeoutMs = 5000 ms` của adapter, để lỗi nguồn đã phân loại về trước khi chart tự hết hạn [[5]](#ref-5).

Luồng phía trước cache mới là phần giải thích bài đo 50 client. Route Market Data gắn `Cache-Control: no-store` rồi `requireSession(auth)` cho cả `/candles`, `/summary` và `/signals`; middleware này gọi `auth.api.getSession` trên mọi HTTP request [[7]](#ref-7) [[10]](#ref-10). Trong `apps/api/src/configs/auth.ts`, cấu hình `session` chỉ có `expiresIn` và `updateAge`, không bật cookie cache; hook `before` còn đọc cookie phiên đã ký và gọi `internalAdapter.findSession(token)` để tự kiểm tra `expiresAt` trước khi Better Auth xử lý `getSession` [[8]](#ref-8) [[6]](#ref-6). `Inferred` từ đường đi này: một request đọc dữ liệu đã có trong RAM vẫn tạo ít nhất hai lượt truy vấn PostgreSQL tuần tự. Ở commit baseline `2709f3b`, `apps/api/src/database/client.ts` dựng `new pg.Pool({ connectionString })` không truyền `max`, nên pool giữ mặc định 10 kết nối; mã hiện tại truyền `max` từ `DATABASE_POOL_MAX` với mặc định API là 20 [[11]](#ref-11) [[12]](#ref-12) [[13]](#ref-13).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

**Đánh đổi của một cache dùng chung trong process:**

- **Blast radius và head-of-line blocking:** vì mọi client cùng khóa dùng chung trạng thái, một lỗi mạng thoáng qua của một request bị giữ 5 giây và trả cho tất cả client khác poll cùng cặp/khung giờ, kể cả khi Binance đã hồi phục; nút Retry trong cửa sổ đó nhận lại lỗi cũ [[5]](#ref-5). Tương tự, người đến sau khi request đầu bị treo 4,9 giây phải chờ chung tới hết timeout thay vì mở kết nối mới nhanh hơn (`Inferred` từ cơ chế join trong `read()`) [[3]](#ref-3).
- **Độ mới không đồng đều và chỉ an toàn cho dữ liệu công khai:** mọi client trong cửa sổ TTL nhận cùng `dataTime`; khóa cache không chứa `userId`, an toàn vì giá thị trường là dữ liệu công khai nhưng sẽ rò rỉ nếu áp dụng nguyên cách này cho dữ liệu riêng tư (`Inferred` từ cấu trúc khóa) [[3]](#ref-3).
- **Chạy nhiều instance API:** `Map` cache và `cooldownUntil` nằm trong RAM một process; mỗi instance có cache và cooldown riêng nên mức trần weight nhân theo số instance, và hai request liên tiếp có thể rơi vào hai instance với `dataTime` lệch nhau [[3]](#ref-3) [[4]](#ref-4) [[1]](#ref-1).

**Các vấn đề xác minh được trong mã hiện tại:**

1. **`invalidateCandles()` có thể bị ghi đè bởi request đang bay:** khi khóa đang ở dạng `{ pending }`, `invalidateCandles()` chỉ xóa phần tử khỏi `Map`. Khi promise cũ resolve, callback trong `read()` vẫn chạy `entries.set(key, { value, expiresAt: now() + ttlMs })` mà không kiểm khóa có bị vô hiệu hóa trong lúc chờ hay không. `Inferred`: một backfill chạy đồng thời với mốc đóng nến có thể nạp lại snapshot trước mốc đóng vào cache thêm 5 giây nữa.
2. **Khóa cache chứa `limit`, nên các service xin số nến khác nhau nhân số khóa Binance:** `MarketDataService` xin `519` nến, trong khi `RealtimeSignalService` xin `500 + warmup` của strategy (tối đa `1000`) qua cùng provider [[14]](#ref-14) [[15]](#ref-15). `Inferred`: mỗi strategy có warmup khác nhau tạo thêm khóa `candles:pair:timeframe:<limit>`, nên mức trần `504 weight/phút` tính cho 21 khóa cố định không còn đúng khi có nhiều strategy khác nhau đang chạy tín hiệu trực tiếp.
3. **Cooldown bỏ qua trường hợp `Retry-After` không phải số:** adapter chỉ đặt `cooldownUntil` khi `Number(retryAfter)` là số hữu hạn không âm; nếu Binance trả `Retry-After` dạng HTTP-date hoặc thiếu header, adapter vẫn throw lỗi nhưng không khóa lời gọi kế tiếp, nên request sau có thể gọi lại ngay sau khi đã bị 429/418 [[4]](#ref-4).
4. **Mặc định pool hiện tại là 20 nhưng đường đọc DB trên hot path vẫn còn:** `index.ts` truyền `{ max: env.DATABASE_POOL_MAX }` và zod schema cho API mặc định 20 kết nối, khác với 10 kết nối của baseline; nâng pool chỉ giảm xếp hàng chứ không bỏ hai lượt đọc phiên cho mỗi HTTP request, và `requireSession` vẫn gọi `auth.api.getSession` mỗi lần [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9) [[11]](#ref-11) [[12]](#ref-12) [[13]](#ref-13). Quyết định kiến trúc hiện tại chủ động không bật cookie cache cho HTTP để không làm chậm thu hồi phiên [[1]](#ref-1).
5. **Negative caching có thể trả lại lỗi cũ cho nút Retry:** vì lỗi nguồn được giữ đủ 5 giây, người dùng bấm Retry ngay sau khi Binance đã hồi phục vẫn nhận lỗi từ cache cho tới hết TTL; đây là rủi ro được chấp nhận trong quyết định giữ lỗi nguồn [[2]](#ref-2) [[5]](#ref-5).

## 4. Câu hỏi follow-up thường gặp

**Single-flight khác gì một cache thông thường khi khóa vừa hết hạn?**
Cache thường để mọi request thấy khóa hết hạn rồi cùng gọi nguồn; single-flight đặt một promise `pending` lên khóa ngay khi request đầu tiên nhận tải, nên các request cùng khóa trong lúc đó chờ chung promise thay vì mở thêm request tới Binance [[3]](#ref-3) [[5]](#ref-5).

**Vì sao không bật cookie cache của Better Auth để hết nghẽn PostgreSQL?**
Bật cookie cache ngắn hạn sẽ giảm lượt đọc bảng `session` cho các endpoint REST tần suất cao, nhưng làm chậm việc thu hồi phiên ở HTTP; thiết kế hiện tại giữ kiểm phiên nghiêm ngặt ở `requireSession` và giảm số HTTP request bằng vòng WebSocket [[1]](#ref-1) [[6]](#ref-6).

**Vì sao mức 50 client của `polling-v2` là `Inconclusive` thay vì kết luận hệ thống không chịu được 50 client?**
Vì bài đo chạy 50 Chromium, API và PostgreSQL trên cùng một máy Windows nên host bị bão hòa trước khi vào pha warm-up; kết quả chỉ chứng minh pool 10 kết nối bão hòa trên host local đó, còn năng lực production cần đo lại khi tách máy phát tải [[6]](#ref-6).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[Architectural Decisions](../../architecture/30-decisions.md)
3. <a id="ref-3"></a>[cached-market-data.provider.ts](../../../apps/api/src/providers/market-data/cached-market-data.provider.ts)
4. <a id="ref-4"></a>[binance.provider.ts](../../../apps/api/src/providers/market-data/binance.provider.ts)
5. <a id="ref-5"></a>[market-data.ts (Web API)](../../../apps/web/app/api/market-data.ts)
6. <a id="ref-6"></a>[Kiểm chứng REST polling](../../testing/test-scopes/TS-002-market-data/rest-polling-verification.md)
7. <a id="ref-7"></a>[session.middleware.ts](../../../apps/api/src/api/middlewares/session.middleware.ts)
8. <a id="ref-8"></a>[auth.ts](../../../apps/api/src/configs/auth.ts)
9. <a id="ref-9"></a>[index.ts](../../../apps/api/src/index.ts)
10. <a id="ref-10"></a>[market-data.route.ts](../../../apps/api/src/api/routes/market-data.route.ts)
11. <a id="ref-11"></a>[client.ts](../../../apps/api/src/database/client.ts)
12. <a id="ref-12"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
13. <a id="ref-13"></a>[Data Model & Persistence](../../architecture/21-database.md)
14. <a id="ref-14"></a>[market-data.service.ts](../../../apps/api/src/services/market-data.service.ts)
15. <a id="ref-15"></a>[realtime-signal.service.ts](../../../apps/api/src/services/realtime-signal.service.ts)
