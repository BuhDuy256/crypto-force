# Đánh giá khả năng thích ứng của luồng Market Data cho biểu đồ tần suất cao

Tài liệu này ghi lại câu hỏi nghiên cứu và kết quả đánh giá mã nguồn Market Data hiện tại (`apps/web`, `apps/api`, `packages/shared`) vào ngày 2026-11-30.

## 1. Câu hỏi nghiên cứu

Đối chiếu mã nguồn Market Data hiện tại với bốn nhóm năng lực của hệ thống biểu đồ tài chính thời gian thực:

1. **Hiệu năng hiển thị phía frontend (Frontend Performance):**
   - Dùng Canvas hoặc WebGL thay vì SVG để vẽ hàng nghìn điểm dữ liệu.
   - Áp dụng throttling, debouncing hoặc gom cập nhật theo khung hình (`requestAnimationFrame`) để vẽ lại giao diện ở mức 60 lần/giây.
   - Tách tính toán chỉ báo (MA, RSI, Bollinger Bands) sang Web Workers để giảm tải cho Main Thread.
   - Các mốc tham chiếu: giữ 60 FPS khi nhận từ 100 message/giây trở lên, giảm thời gian phản hồi INP, giảm CPU và RAM khi mở nhiều biểu đồ, tải từ 50.000 nến lịch sử trở lên dưới 500ms.
2. **Luồng dữ liệu thời gian thực và mạng (Data Streaming & Network):**
   - Dùng WebSocket, gRPC-Web hoặc SSE có tự động kết nối lại theo Exponential Backoff và Heartbeat để phát hiện mất kết nối ngầm.
   - Chống trùng lặp gói tin và xử lý gói tin sai thứ tự thời gian.
   - Nén dữ liệu bằng Binary, Protobuf hoặc MessagePack thay cho JSON thuần.
   - Đồng bộ lại các nến bị thiếu qua REST API ngay sau khi WebSocket kết nối lại.
   - Các mốc tham chiếu: độ trễ hiển thị dưới 50ms, giảm 40% đến 60% kích thước gói tin, giữ 99.9% tính toàn vẹn dữ liệu.
3. **Quản lý bộ nhớ (Memory Management):**
   - Dùng Ring Buffer hoặc Data Windowing để giới hạn số nến lưu trong RAM.
   - Hủy đăng ký topic WebSocket và dọn dẹp listener cùng thực thể biểu đồ khi đổi mã hoặc unmount component.
   - Mốc tham chiếu: giữ Heap Size ổn định dưới 100MB sau 8 giờ mở liên tục trên trình duyệt và không rò rỉ bộ nhớ.
4. **Kiến trúc và khả năng mở rộng (Architecture & Scalability):**
   - Dùng một Socket Manager theo mẫu Singleton hoặc Pub-Sub để dùng chung một kết nối WebSocket cho toàn bộ ứng dụng.

> **Câu hỏi:** Mã nguồn Market Data hiện tại đáp ứng bốn nhóm tiêu chí này ở mức nào và gặp giới hạn gì khi mở rộng?

## 2. Kết luận tổng quan

Mã nguồn hiện tại đáp ứng mức cao ở Nhóm 2 (Luồng dữ liệu và mạng) và Nhóm 4 (Kiến trúc và khả năng mở rộng). Mã nguồn đạt mức khá ở Nhóm 3 (Quản lý bộ nhớ). Nhóm 1 (Hiệu năng hiển thị phía frontend) là điểm nghẽn chính nếu hệ thống phải nhận tần suất tick cao hoặc nạp tập lịch sử lớn.

Hệ thống hiện tại phù hợp cho luồng kline của Binance với nhịp khoảng 1 đến 2 tick/giây mỗi kênh và cửa sổ 500 nến. Thiết kế hiện tại ưu tiên tính đúng đắn dữ liệu, phục hồi sau mất mạng, bảo mật phiên và chia sẻ luồng ở backend hơn là xử lý hơn 100 tick/giây ở frontend.

| Nhóm năng lực | Mức đáp ứng | Đã triển khai trong repo | Điểm thiếu hoặc điểm nghẽn |
| --- | --- | --- | --- |
| **1. Hiệu năng frontend** | Thấp đến trung bình | Vẽ bằng Canvas qua `lightweight-charts` v5 | Chưa gom cập nhật bằng `requestAnimationFrame`. Gọi `setData()` toàn bộ 500 nến ở mỗi tick. Tính lại MA(20) 3 lần mỗi tick trên Main Thread. Chưa dùng Web Worker. Chỉ tải 500 nến. |
| **2. Luồng dữ liệu và mạng** | Cao | Backoff kèm full jitter ở cả hai chặng. Heartbeat 5s và phát hiện im lặng 15s/30s. Xoay kết nối Binance ở 23h50m. Chống trùng, chặn lùi thời gian, đệm sự kiện và REST backfill. Đóng slow consumer mã `4008`. | Dùng JSON thuần, chưa dùng Binary hoặc Protobuf. Chọn loại bỏ gói cũ kèm resync thay vì sắp xếp lại gói tin sai thứ tự. |
| **3. Quản lý bộ nhớ** | Khá | Cửa sổ cố định 519 nến. Đệm đồng bộ tối đa 50 sự kiện. Dọn dẹp observer, biểu đồ, timer, listener và hủy đăng ký kênh khi unmount hoặc đổi lựa chọn. Backend tự hủy kênh nhàn rỗi sau 5s. | Tạo mảng và object mới ở mỗi tick thay vì Ring Buffer tại chỗ. Chưa có kiểm thử chạy liên tục 8 giờ để đo Heap Size. |
| **4. Kiến trúc và mở rộng** | Cao | Một kết nối WebSocket chung cho tối đa 4 biểu đồ và summary trên mỗi tab. Backend có Shared Subscription Hub và chỉ serialize JSON một lần trước khi fan-out. Tách lớp Provider Adapter rõ ràng. | Quản lý WebSocket phía frontend đang nằm trong hook của trang Realtime. Hub ở backend chạy trong bộ nhớ của một tiến trình đơn lẻ. |

## 3. Phân tích chi tiết từng nhóm

### 3.1. Hiệu năng hiển thị phía frontend

**Phần đã triển khai (xác nhận từ mã nguồn):**
- Hook `useCandlestickChart` tại `apps/web/app/hooks/useCandlestickChart.ts` (dòng 43 đến 84) dùng `lightweight-charts` v5.3 để vẽ nến, khối lượng và đường MA(20) trên Canvas thay vì SVG.

**Điểm nghẽn khi tăng lên 100 tick/giây hoặc 50.000 nến:**
- **Không gom cập nhật theo khung hình:** Trong `apps/web/app/hooks/useRealtimeWorkspace.ts` (dòng 463 đến 472), mỗi sự kiện `candle` gọi thẳng `client.setQueryData(...)`. React render lại component ngay khi từng tick đến.
- **Thay toàn bộ dữ liệu biểu đồ ở mỗi tick:** Trong `apps/web/app/hooks/useCandlestickChart.ts` (dòng 114 đến 119), mỗi khi `history` đổi tham chiếu, hook gọi `candles.setData(...)`, `volume.setData(...)` và `ma20.setData(...)` cho cả 500 nến thay vì gọi `series.update(...)`.
- **Tính lại `toChartSeries` và MA(20) ba lần mỗi tick trên Main Thread:**
  1. `apps/web/app/pages/Realtime/components/MarketChartCard.tsx` (dòng 36) gọi `toChartSeries(history).ma20.at(-1)` trực tiếp trong hàm render mà không memoize.
  2. `apps/web/app/pages/Realtime/components/CandlestickChart.tsx` (dòng 19) gọi `toChartSeries(history).ma20` trong `useMemo([history])`. Vì `history` là object mới ở mỗi tick, hàm này vẫn chạy lại ở mỗi tick.
  3. `apps/web/app/hooks/useCandlestickChart.ts` (dòng 114) gọi `toChartSeries(history)` lần thứ ba trong `useEffect`.
  - Hàm `toChartSeries` tại `apps/web/app/utils/market-chart.ts` (dòng 4 đến 27) tính MA(20) bằng cách cắt mảng `.slice(index - 19, index + 1).reduce(...)` cho từng nến với độ phức tạp `O(N × 20)`.
- **Kiểm tra schema Zod hai lần cho mỗi nến ở frontend:** Client kiểm tra lần đầu tại `apps/web/app/api/market-data-ws.ts` (dòng 59). Hàm `mergeCandleEvent` kiểm tra lần thứ hai tại `apps/web/app/utils/market-candle-merge.ts` (dòng 39 đến 46).
- **Chưa dùng Web Worker và giới hạn 500 nến lịch sử:** Backend hiện trả 519 nến gồm 500 nến hiển thị và 19 nến warmup (`apps/api/src/services/market-data.service.ts`, dòng 14 đến 16). Với tải 1 đến 2 tick/giây trên 500 nến, giao diện vẫn hoạt động ổn định. Khi tăng lên 100 tick/giây hoặc 50.000 nến, cách cài đặt hiện tại có thể làm tụt FPS và tăng INP (suy luận từ mã nguồn, chưa đo thực tế bằng profiler).

### 3.2. Luồng dữ liệu thời gian thực và mạng

**Phần đã triển khai (xác nhận từ mã nguồn):**
- **Tự động kết nối lại theo Exponential Backoff kèm full jitter ở cả hai chặng:**
  - Chặng Web đến API dùng backoff từ 1s đến 16s với trần thử lại 120s. Client tự thử kết nối nhanh trong khoảng 0 đến 500ms khi trình duyệt phát sự kiện `online` hoặc khi tab hiện lại (`apps/web/app/hooks/useRealtimeWorkspace.ts`, dòng 574 đến 585 và 698 đến 720).
  - Chặng API đến Binance dùng backoff từ 1s đến 15s và giới hạn tối đa 5 lệnh điều khiển mỗi giây. Adapter còn xoay kết nối chủ động ở mốc 23 giờ 50 phút hoặc khi nhận `serverShutdown` bằng một socket song song chờ ACK trước khi đóng socket cũ (`apps/api/src/providers/market-data/binance-stream.provider.ts`, dòng 17 và 216 đến 276).
- **Heartbeat và phát hiện mất kết nối ngầm:**
  - Server gửi gói `heartbeat` mỗi 5s (`apps/api/src/api/ws/market-data.ws.ts`, dòng 256 đến 262).
  - Client đo thời gian im lặng bằng đồng hồ đơn điệu `performance.now()` để không phụ thuộc giờ hệ thống. Sau 15s không có tín hiệu hợp lệ, trạng thái chuyển sang `stale`. Sau 30s, client chủ động đóng socket mã `4000` và kết nối lại (`apps/web/app/hooks/useRealtimeWorkspace.ts`, dòng 174 đến 193). Frame sai định dạng không đặt lại bộ đếm này.
- **Toàn vẹn dữ liệu và REST backfill:**
  - Hàm `mergeCandleEvent` (`apps/web/app/utils/market-candle-merge.ts`, dòng 35 đến 108) chặn `dataTime` lùi, chặn nến có `openTime` nhỏ hơn nến cuối và không ghi đè nến đã đóng (`isClosed === true`). Khi nhận nến mới nhưng nến cuối chưa đóng, hàm trả `resync-required` để gọi REST backfill.
  - Trong lúc chạy backfill, sự kiện WebSocket đi vào bộ đệm tối đa 50 sự kiện rồi hợp nhất qua `reconcileSnapshotWithBuffer`. Nếu bộ đệm tràn, client tự đồng bộ lại (`apps/web/app/hooks/useRealtimeWorkspace.ts`, dòng 314 đến 336).
  - Backend xóa cache REST của cặp `(pair, timeframe)` ngay khi có nến đóng để tránh trả dữ liệu cũ (`apps/api/src/services/market-data-stream.service.ts`, dòng 85 đến 87 và `apps/api/src/providers/market-data/cached-market-data.provider.ts`, dòng 73 đến 86).
  - Gateway đóng kết nối slow consumer bằng mã `4008` khi `bufferedAmount` vượt 64KB (`apps/api/src/api/ws/market-data.ws.ts`, dòng 122 đến 145).

**Phần chưa triển khai so với tiêu chí tham chiếu:**
- Hệ thống dùng JSON thuần, chưa chuyển sang Binary, Protobuf hoặc MessagePack.
- Client không sắp xếp lại gói tin đến sai thứ tự thời gian. Thay vào đó, client bỏ qua gói cũ và gọi REST backfill khi thiếu biên đóng nến.

### 3.3. Quản lý bộ nhớ

**Phần đã triển khai (xác nhận từ mã nguồn):**
- **Data Windowing cứng ở 519 nến:** `mergeCandleEvent` giữ tối đa 519 nến trong mảng lịch sử (`apps/web/app/utils/market-candle-merge.ts`, dòng 9 đến 11 và 94 đến 98). Bộ đệm đồng bộ bị chặn ở 50 sự kiện.
- **Dọn dẹp tài nguyên khi unmount hoặc đổi kênh:**
  - `useCandlestickChart` gọi `observer.disconnect()` và `chart.remove()` khi unmount (`apps/web/app/hooks/useCandlestickChart.ts`, dòng 94 đến 98).
  - `useRealtimeWorkspace` tính chênh lệch kênh để gửi `unsubscribe`, xóa bộ đệm, hủy mọi timer, hủy request backfill đang chạy và gỡ listener `online` cùng `visibilitychange` (`apps/web/app/hooks/useRealtimeWorkspace.ts`, dòng 648 đến 726).
  - Backend dọn dẹp bảng ánh xạ kết nối khi client đóng và hủy đăng ký kênh upstream sau 5s không có người nghe (`apps/api/src/services/market-data-stream.service.ts`, dòng 196 đến 205).

**Giới hạn và phần chưa kiểm chứng:**
- Client tạo mảng nến mới bằng cú pháp spread ở mỗi tick thay vì dùng Ring Buffer tại chỗ. Khi tần suất tick tăng cao, cách này có thể tăng áp lực lên Garbage Collector.
- Chưa có bài kiểm thử chạy liên tục 8 giờ trên trình duyệt để xác nhận mức Heap Size thực tế.

### 3.4. Kiến trúc và khả năng mở rộng

**Phần đã triển khai (xác nhận từ mã nguồn):**
- **Frontend dùng một WebSocket chung trên mỗi tab:** `useRealtimeWorkspace` mở một kết nối WebSocket duy nhất cho tối đa 4 biểu đồ và khung `MarketSummary`. Hàm `buildDesiredChannels` loại bỏ kênh trùng khi hai biểu đồ chọn cùng timeframe (`apps/web/app/hooks/useRealtimeWorkspace.ts`, dòng 45 đến 61).
- **Backend chia sẻ subscription và serialize một lần:** `createMarketDataStreamHub` (`apps/api/src/services/market-data-stream.service.ts`, dòng 89 đến 99) dùng cơ chế đếm tham chiếu theo `(pair, timeframe)` để nhiều client dùng chung một luồng từ Binance. Hub serialize JSON một lần trước khi gửi tới mọi subscriber.
- **Quan sát hiệu năng và tách ranh giới module:** Hub đo độ trễ event loop qua `monitorEventLoopDelay` và ghi chỉ số `fanOutRatio`, `eventLoopLagP95Ms`, `heapUsedMb`, `rssMb` mỗi 10s. Luồng dữ liệu tách qua interface `MarketDataStreamProvider` để thay nguồn dữ liệu mà không sửa frontend.

**Giới hạn hiện tại:**
- Phía frontend, vòng đời WebSocket gắn trong hook của trang Realtime, chưa tách thành Socket Manager dùng chung cho các route khác.
- Phía backend, Hub lưu trạng thái trong bộ nhớ của một tiến trình API, chưa có lớp Pub-Sub phân tán (như Redis) để mở rộng ngang nhiều instance.

## 4. Khuyến nghị bước tiếp theo

Chưa cần triển khai Protobuf hoặc Web Worker ngay vì quy mô hiện tại chỉ gồm 500 nến và một đường MA(20). Khuyến nghị thực hiện ba thay đổi sau ở frontend để giải quyết điểm nghẽn render trước khi chạy benchmark:

1. **Chuyển `useCandlestickChart` sang `series.update()` cho live tick.** Chỉ gọi `setData()` khi tải lần đầu, khi đổi pair hoặc timeframe và sau khi chạy REST backfill.
2. **Xóa hai lần gọi thừa `toChartSeries` và một lần kiểm tra Zod lặp trong `mergeCandleEvent`.** Đổi hàm tính MA(20) sang cửa sổ trượt `O(N)` hoặc tính tăng dần cho nến cuối.
3. **Thêm cơ chế gom cập nhật theo `requestAnimationFrame` trong `useRealtimeWorkspace`.** Gộp các tick cùng kênh trong một khung hình để giới hạn số lần cập nhật giao diện ở mức 60 lần/giây.

Sau khi hoàn tất ba bước này, chạy benchmark với luồng mock tần suất cao để đo FPS, CPU và độ trễ từ backend tới biểu đồ làm bằng chứng cho [../implementation/cv-goal.md](../implementation/cv-goal.md).
