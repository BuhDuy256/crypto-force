# p50, p95, p99 khác gì Average latency và đọc các số đo benchmark của Crypto Force thế nào cho đúng?

Đọc file này để biết Average và percentile (p50, p95, p99) khác nhau thế nào, `applyAt` khác `paintAt` ra sao, và cách đọc đúng các số đo trong `comparisonA`, `comparisonB` cùng những giới hạn đo lường của Crypto Force.

## Tóm tắt

- **Average** cộng toàn bộ mẫu rồi chia trung bình nên bị vài mẫu chậm kéo lệch và che mất tỷ lệ người dùng bị chậm; **p50 (median)**, **p95** và **p99** cho biết phân bố ở giữa và ở đuôi chậm hơn [[1]](#ref-1).
- Với hệ thống realtime, p95 thường hữu ích hơn Average vì nó trả lời câu hỏi "95% người dùng nhận cập nhật trong bao lâu", nhưng vẫn phải đọc cùng số mẫu, p50, p99, tỷ lệ lỗi và định nghĩa metric [[1]](#ref-1).
- Crypto Force tách `applyAt` (dữ liệu áp vào Lightweight Charts) và `paintAt` (hai vòng `requestAnimationFrame` sau `applyAt` kèm kiểm đổi pixel canvas); các kết luận về độ mới trực tiếp chỉ tính khi probe chứng minh được `paintAt` [[1]](#ref-1).
- Trong benchmark rút gọn, `comparisonA` có `sourceToChartDelayMs` p95 là `4642 ms` ở REST Polling và `40 ms` ở WebSocket B2 cho 10 Chromium client; `comparisonB` có `chromiumProbeBackendToChartMs` p95 từ `49` đến `135 ms` ở B2 cho 10–400 client với đúng một kết nối upstream [[2]](#ref-2).

## 1. Điều gì sẽ hỏng nếu chỉ báo Average latency?

(Ví dụ giả định) 100 lần cập nhật gồm 90 mẫu `20 ms`, 8 mẫu `200 ms`, 1 mẫu `500 ms` và 1 mẫu `2.000 ms`. Tính theo Nearest Rank:

| Metric | Giá trị | Ý nghĩa |
| --- | ---: | --- |
| Average | `59 ms` | Trung bình cộng; không cho thấy 10% mẫu chậm từ `200 ms` trở lên |
| p50 | `20 ms` | 50% mẫu ≤ `20 ms` |
| p95 | `200 ms` | 95% mẫu ≤ `200 ms` |
| p99 | `500 ms` | 99% mẫu ≤ `500 ms` |
| Max | `2000 ms` | Trường hợp chậm nhất quan sát được |

Average `59 ms` trông gần với trải nghiệm bình thường `20 ms`, nhưng 10 trong 100 lần cập nhật thực sự chậm từ `200 ms` trở lên và một lần chậm tới `2` giây. Nếu chỉ báo Average, đội vận hành không thấy được đuôi chậm này; nếu báo p95 nhưng không nói rõ metric và cửa sổ đo, người đọc dễ so nhầm p95 đo `source → chart` với p95 đo `API → chart` [[1]](#ref-1).

Nearest Rank lấy phần tử thứ `ceil(q × N)` sau khi sắp xếp tăng dần; với `N = 100`, p50 là phần tử thứ 50, p95 là phần tử thứ 95 và p99 là phần tử thứ 99. Khi số mẫu nhỏ, p95 và p99 có thể trùng nhau hoặc trùng Max, nên báo cáo p99 mà thiếu `N` dễ tạo cảm giác chính xác không có thật.

## 2. Cơ chế xử lý trong Crypto Force

Crypto Force không đo một con số "latency" duy nhất. Mỗi metric tương ứng một đoạn trên đường đi từ nguồn dữ liệu tới canvas của trình duyệt.

```mermaid
flowchart LR
 A["Source phát event<br/>sourceAvailableAt"] --> B["API nhận frame<br/>apiReceivedAt"]
 B --> C["Client nhận frame<br/>wsFrameReceivedAt"]
 C --> D["Áp dữ liệu vào chart<br/>applyAt"]
 D --> E["Canvas vẽ xong<br/>paintAt"]
```

| Metric | Điểm bắt đầu → kết thúc | Phản ánh |
| --- | --- | --- |
| `sourceToChartDelayMs` | Source có dữ liệu → `paintAt` | Độ mới dữ liệu người dùng thực sự thấy |
| `backendToChartMs` | `apiReceivedAt` → `paintAt` | Độ trễ từ API nhận frame tới chart vẽ |
| `backendToClientMs` | `apiReceivedAt` → `wsFrameReceivedAt` | Độ trễ truyền frame từ API tới protocol client |
| `applyAt` | Lúc dữ liệu được áp vào Lightweight Charts | Bằng chứng mức ứng dụng đã áp dữ liệu |
| `paintAt` | Hai vòng `requestAnimationFrame` sau `applyAt` kèm kiểm đổi pixel | Bằng chứng canvas đã vẽ thay đổi người dùng thấy |

Định nghĩa metric và cách đo được chốt trong protocol kiểm chứng: `sourceToChartDelayMs` dùng chung điểm bắt đầu `sourceAvailableAt` cho cả polling và WebSocket; `backendToChartMs` không gồm thời gian từ nguồn tới API hay thời gian chờ chu kỳ polling; `backendToClientMs` là metric riêng ở tầng protocol load [[1]](#ref-1). Probe `paintAt` chỉ được tính là hợp lệ khi phép kiểm độ nhạy cho thấy `sameDataNoPixelChange = true` và `changedDataPixelChanged = true` [[1]](#ref-1) [[2]](#ref-2). Mọi phép đo xuyên tiến trình dùng hiệu chuẩn clock-exchange trước và sau mỗi lượt, với ngưỡng biên `maxHalfRttMs <= 50 ms`; nếu vượt ngưỡng thì lượt đo phải được hạ xuống `Inconclusive` [[1]](#ref-1).

### Phép so sánh A: REST Polling so với WebSocket

Dữ liệu dưới đây từ `comparisonA_restPollingVsWebSocket` trong benchmark summary, chế độ `paintAt`, 10 Chromium client [[2]](#ref-2). Ngữ cảnh: `pollingBaselineCommit = 2709f3b`, WebSocket B2 commit `6a4f308`, Node `v22.23.5`, Chromium `159.0.8154.6`, Windows `10.0.26300`, CPU i7-1355U, 12 logical core, nguồn replay `sourcePeriodMs = 7000`, `phaseMs = 1379`, cửa sổ steady rút gọn `21000 ms`, một lượt mỗi mức tải, HTTP/1.1 không nén; REST Polling dùng `dbPoolMax = 10`, WebSocket dùng `dbPoolMax = 20`, cả hai có `dbPoolWaitingMax = 0` [[2]](#ref-2).

| Metric (10 client, `paintAt`) | REST Polling | WebSocket B2 |
| --- | ---: | ---: |
| `sourceToChartDelayMs` p50 / p95 / p99 | `3730 / 4642 / 4642` ms | `36 / 40 / 40` ms |
| `backendToChartMs` p50 / p95 / p99 | không đo (`null`) | `36 / 40 / 40` ms |
| Tỷ lệ dữ liệu cũ Δ = 11 giây / Δ = 1,5 giây | `0% / 24.85%` | `0% / 0%` |
| Steady Browser → API REST request | `200` | `45` |
| Upstream REST request (weight/phút) | `15` (`86` weight/phút) | `0` (`0`) |
| Upstream WS connection (stream) | `0` (`0`) | `1` (`5`) |
| Byte/client/phút | `2377520` | `12614` |
| Clock calibration `maxHalfRttMs` | `2.149` ms | `2.599` ms |

Ở mức 1 client, REST Polling có `sourceToChartDelayMs` p50/p95/p99 là `3694 / 4651 / 4651 ms`, còn WebSocket B2 là `34 / 41 / 41 ms` [[2]](#ref-2). Trong cả hai mức tải, `paintSensitivity` đều đạt `sameDataNoPixelChange: true` và `changedDataPixelChanged: true` [[2]](#ref-2).

### Phép so sánh B: Trước và Sau shared subscriptions

Phép so sánh B chạy trên cùng giao thức WebSocket, cùng `DATABASE_POOL_MAX = 20`, cùng replay WS phát `2` event/giây/kênh với cửa sổ steady rút gọn `8` giây mỗi bậc, một lượt mỗi bậc, tiến trình Node.js `ws` làm load driver độc lập kèm một Chromium probe [[1]](#ref-1) [[2]](#ref-2). Bảng dưới trích `comparisonB_beforeVsAfterSharedSubscriptions` [[2]](#ref-2):

| Mode | Client | Upstream WS (bị từ chối) | Stream | `fanOutRatio` | Protocol `backendToClientMs` p50/95/99 (ms) | Probe `backendToChartMs` p50/95/99 (ms) | Thiếu nến đóng | API CPU / heap (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B1 Trước | 10 | 10 (0) | 50 | 1 | 0 / 2 / 6 | 33 / 45 / 45 | 0 | 3.84% / 56.32 |
| B1 Trước | 50 | 50 (0) | 250 | 1 | 0 / 5 / 13 | 51 / 80 / 80 | 0 | 13.79% / 64.93 |
| B1 Trước | 100 | 100 (0) | 500 | 1 | 0 / 4 / 7 | 52 / 76 / 76 | 0 | 23.18% / 88.58 |
| B1 Trước | 200 | 200 (0) | 1000 | 1 | 0 / 0 / 15 | 66 / 129 / 129 | 0 | 30.42% / 202.56 |
| B1 Trước | 400 | 300 (1636) | 1500 | 1.33 | 0 / 0 / 17 | 123 / 275 / 275 | 1636 | 77.09% / 60.99 |
| B2 Sau | 10 | 1 (0) | 5 | 10 | 1 / 3 / 5 | 38 / 77 / 77 | 0 | 1.63% / 67.09 |
| B2 Sau | 50 | 1 (0) | 5 | 50 | 2 / 10 / 14 | 46 / 68 / 68 | 0 | 7.79% / 64.02 |
| B2 Sau | 100 | 1 (0) | 5 | 100 | 2 / 6 / 10 | 41 / 49 / 49 | 0 | 11.97% / 67.91 |
| B2 Sau | 200 | 1 (0) | 5 | 200 | 3 / 21 / 33 | 31 / 74 / 74 | 0 | 20.97% / 96.14 |
| B2 Sau | 400 | 1 (0) | 5 | 400 | 7 / 75 / 121 | 50 / 135 / 135 | 0 | 33.01% / 160.74 |

Các điểm đáng chú ý của bảng: ở B1 400 client, Binance chỉ mở được tối đa `300` kết nối trong 5 phút nên `1636` lần mở bị từ chối và `missingClosedCandles = 1636`, API CPU `77.09%`, `apiEventLoopLagP95Ms = 69.075`, `loadGenCpuPercent = 50.21%`, `qualifiesUpstreamQuotaAndLatency = false` [[2]](#ref-2). Ở B2 400 client, hệ thống giữ `1` kết nối upstream với `5` stream, `0` nến thiếu/trùng/lệch, `protocolClientsBackendToClientMs` p95 `75 ms`, `chromiumProbeBackendToChartMs` p95 `135 ms`, API CPU `33.01%`, `apiEventLoopLagP95Ms = 53.084`, `loadGenCpuPercent = 37.76% < 70%`, `qualifiesUpstreamQuotaAndLatency = true` [[2]](#ref-2). Mọi dòng B1 từ 10 đến 200 client có `qualifiesUpstreamQuotaAndLatency = true` nhưng `qualifiesQa15SingleUpstream = false` vì số kết nối upstream bằng số client; mọi dòng B2 có `qualifiesQa15SingleUpstream = true` [[2]](#ref-2).

### Phục hồi sau gián đoạn

`recoveryQa16AndQa17` có `16` mẫu ngắt kết nối upstream (`10` mẫu mô phỏng `30` giây, `3` mẫu `120` giây, `3` mẫu `300` giây). Kết quả `recoveryMsPercentiles` là p50 `870.94 ms`, p95 `1388.96 ms`, p99 `1388.96 ms`; toàn bộ 16 mẫu có `missingClosedCandles = 0`, `duplicateOpenTimes = 0`, `ohlcvMismatches = 0`, `qa16Passed = true`, `qa17Passed = true` [[2]](#ref-2).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Giới hạn của chính bộ số đo

- **Benchmark rút gọn, chưa đủ baseline đầy đủ:** Phép so sánh A chỉ chạy cửa sổ steady `21` giây, Phép so sánh B chỉ chạy `8` giây mỗi bậc, một lượt mỗi mức tải; protocol gốc yêu cầu `30` giây warm-up + `180` giây steady + `15` giây tail lặp `3` lần trên môi trường tách máy và có PostgreSQL thật [[1]](#ref-1) [[2]](#ref-2). Vì vậy theo tài liệu kiểm chứng, các yêu cầu độ trễ, độ mới trực tiếp và chia sẻ subscription (QA-05, QA-14, QA-15) vẫn giữ kết luận tổng thể `Inconclusive`; các con số `4642 ms`, `40 ms`, `49–135 ms` chỉ là kết quả của benchmark rút gọn [[1]](#ref-1).
- **Một Chromium probe đại diện cho phía render:** trong Phép so sánh B, mỗi bậc `N` client gồm `N - 1` protocol client WebSocket thật bằng Node.js `ws` và đúng `1` trình duyệt Chromium thật làm probe đo `backendToChartMs` [[1]](#ref-1) [[2]](#ref-2). `protocolClientsBackendToClientMs` đo tới lúc nhận frame, còn `chromiumProbeBackendToChartMs` mới đo tới lúc canvas vẽ; không được cộng hai percentile hoặc coi `1` probe là mô phỏng `N` tiến trình render đồng thời [[1]](#ref-1).
- **Cùng một máy local cho API, DB, load driver và probe:** manifest ghi `win32 10.0.26300`, i7-1355U, 12 logical core, RAM `16857645056` byte nhưng `freeRamBytes` chỉ `2588049408` byte; CPU load generator ở B1 400 đạt `50.21%`, B2 400 đạt `37.76%` (vẫn dưới ngưỡng bão hòa `70%` nhưng chiếm phần đáng kể CPU của host); `apiEventLoopLagP95Ms` ở B2 400 là `53.084` [[2]](#ref-2). Không có bước chạy tách máy để loại ảnh hưởng tranh chấp tài nguyên host.
- **Độ phân giải mẫu thấp (`Inferred`):** Phép so sánh A dùng cửa sổ steady `21000 ms` trong khi `sourcePeriodMs = 7000`, tức chỉ khoảng `3` chu kỳ nguồn trong cửa sổ; vì vậy p95 và p99 thường trùng nhau (`4642/4642` ms ở REST, `40/40` ms ở WebSocket) và p50/p95 có thể sát nhau. Với số mẫu nhỏ như vậy, p99 gần như là Max và không đủ ổn định để diễn giải đuôi chậm.
- **Phép so sánh A không đo cùng metric backend:** `backendToChartMs` của REST Polling là `null` vì polling chỉ đo `sourceToChartDelayMs`; hai chế độ chỉ so ngang được bằng `sourceToChartDelayMs` và tỷ lệ dữ liệu cũ [[2]](#ref-2). Ngoài ra REST Polling trong benchmark là harness mô phỏng chu kỳ 5 giây và cache 5 giây của commit `2709f3b`, không phải một lượt chạy mạng production thật [[1]](#ref-1).
- **Chưa đo độ trễ mạng Binance thật:** nguồn trong cả hai phép so sánh là replay server cục bộ; lượt smoke Binance thật chỉ kéo dài `90` giây, nhận `43` khung kline `1m` (qua `2` khung đóng nến thật, `0` frame lỗi) và `90` khung summary (`0` frame lỗi) nên chỉ đủ kiểm mapping, không đủ mẫu để báo p95 hoặc capacity [[1]](#ref-1). Tài liệu kiến trúc cũng ghi `upstreamDelayMs` dựa trên `dataTime - sourceTime` chịu sai số đồng hồ giữa API và Binance khi đo với nguồn thật [[3]](#ref-3).
- **Bài đo phục hồi mất kết nối (QA-16) mô phỏng thời gian ngắt thay vì giữ socket đóng đủ lâu:** harness xác nhận trạng thái `Nguồn dữ liệu tạm thời không khả dụng` rồi dịch mốc thời gian lịch sử nến theo mức `30/120/300` giây và khôi phục nguồn ngay, thay vì đóng socket chờ đủ thời gian thực; vì vậy `p95 = 1388.96 ms` là thời gian phục hồi sau khi nguồn trở lại, còn mục tiêu phục hồi cho thời gian chờ ngắt thực tế `30–300` giây (QA-16) vẫn được tài liệu kiểm chứng ghi `Inconclusive` [[1]](#ref-1).
- **`eventLoopLagP95Ms` không phải latency người dùng:** Hub ghi log `eventLoopLagP95Ms` từ `monitorEventLoopDelay` của Node để chẩn đoán nghẽn event loop ở API; đó là metric tài nguyên server, không thay thế `sourceToChartDelayMs` hay `backendToChartMs` của trình duyệt [[3]](#ref-3) [[2]](#ref-2).

## 4. Câu hỏi follow-up thường gặp

**Vì sao p95 hữu ích hơn Average latency?**

Vì Average bị các mẫu rất chậm kéo lệch và không cho biết bao nhiêu người dùng chịu chậm; p95 cho biết 95% mẫu nằm dưới ngưỡng nào, nên phản ánh tail latency gần với trải nghiệm thực hơn. Vẫn phải đọc cùng p50, p99, số mẫu và tỷ lệ lỗi [[1]](#ref-1).

**Vì sao `paintAt` quan trọng hơn `applyAt` khi kết luận độ trễ tới chart?**

`applyAt` chỉ chứng minh dữ liệu đã được đưa vào Lightweight Charts; người dùng chỉ thấy khi canvas thực sự vẽ lại. `paintAt` chờ hai vòng `requestAnimationFrame` sau `applyAt` và kiểm pixel canvas thay đổi, nên nếu chưa chứng minh được `paintAt` thì kết luận về độ mới/độ trễ trình duyệt phải giữ `Inconclusive` [[1]](#ref-1).

**Có nên trích `40 ms` hay `135 ms` như cam kết production không?**

Không. Đó là kết quả benchmark rút gọn trên một máy local với một Chromium probe, cửa sổ `21`/`8` giây, một lượt mỗi mức tải và xác thực phiên trong bộ nhớ; baseline đầy đủ `180` giây × 3 trên môi trường tách máy chưa chạy nên kết luận cho độ trễ, độ mới và chia sẻ subscription (QA-05, QA-14, QA-15) vẫn `Inconclusive` [[1]](#ref-1) [[2]](#ref-2).

## References

1. <a id="ref-1"></a>[Kiểm chứng WebSocket cập nhật trực tiếp](../../testing/test-scopes/TS-002-market-data/websocket-verification.md)
2. <a id="ref-2"></a>[WebSocket Benchmark Summary](../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
3. <a id="ref-3"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
