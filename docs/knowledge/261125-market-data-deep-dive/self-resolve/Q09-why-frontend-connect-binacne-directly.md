# Q09 - Có thực sự cần Backend Proxy cho Binance Public Market Data?

Đọc file này để đánh giá phản biện quyết định `Browser → Backend → Binance` của Crypto Force so với kết nối trực tiếp `Browser → Binance` cho dữ liệu thị trường công khai.

## Tóm tắt

- Backend Proxy mang lại **độ phức tạp vận hành cao hơn** Direct Connection: thêm WebSocket Gateway, `MarketDataStreamHub`, fan-out, quản lý vòng đời hai tầng socket và điểm lỗi trung gian [[1]](#ref-1) [[3]](#ref-3) [[5]](#ref-5).
- Shared Subscriptions, Provider Abstraction và Authentication giải quyết tốt bài toán **bên trong kiến trúc Proxy**, nhưng không tự chứng minh bắt buộc phải dùng Proxy cho Binance Public Market Data [[4]](#ref-4) [[5]](#ref-5).
- Lập luận trong ADR-009 có dấu hiệu lập luận vòng tròn (circular reasoning) khi loại Direct vì vi phạm ràng buộc Frontend không gọi Binance (QA-09), vốn đã giả định trước mô hình Backend Provider [[2]](#ref-2).
- Benchmark B1/B2 chỉ chứng minh Shared Subscriptions hiệu quả hơn so với mỗi client một upstream connection *bên trong Proxy*, **không** so sánh Proxy với Direct [[6]](#ref-6).
- **`Inferred`:** Với phạm vi chỉ hiển thị dữ liệu công khai và chưa có nhu cầu backend consumer dùng chung live stream, có rủi ro over-engineering; chưa nên đổi kiến trúc ngay nếu không có bài đo đối chứng Direct và đánh giá chi phí chuyển đổi.

## 1. So sánh hai kiến trúc

```mermaid
flowchart TB
    subgraph A["A. Direct"]
        XA["Binance Public WS"] --> BA["Browser: WS + Adapter + Merge + Chart"]
    end
    subgraph B["B. Proxy (hiện tại)"]
        XB["Binance Public WS"] --> P["Backend: Adapter → Hub → WS Gateway"] --> CA["Browser: WS Client + Merge + Chart"]
    end
```

| Tiêu chí | Browser → Binance (Direct) | Browser → Backend → Binance (Proxy) |
| --- | --- | --- |
| Số thành phần live data | Ít hơn (Browser adapter + merge) | Nhiều hơn (Gateway + Hub + Backend adapter) |
| CPU/băng thông fan-out Backend | Không phát sinh cho live data | Tăng theo số subscriber |
| Điểm lỗi chung | Chủ yếu nguồn và mạng client | Thêm lỗi API/backpressure ảnh hưởng mọi client |
| Quota Binance | Phân tán theo IP client (nhưng có thể gom qua NAT) | Tập trung tại IP Backend (được gom bằng Shared Subscriptions) |
| Chuẩn hóa dữ liệu | Làm được ở Frontend | Tập trung ở Backend (tiện khi nhiều consumer) |
| Scale nhiều instance API | Không cần đồng bộ Hub | Hub in-memory chưa tự chia sẻ giữa process [[1]](#ref-1) |

## 2. Phản biện các lý do thường dùng

- **Shared Subscriptions:** Giảm tải upstream rất mạnh trong Proxy (`B1 → B2`: 300 xuống 1 upstream WS, API CPU `77,09% → 33,01%`, `backendToChartMs` p95 `275 ms → 135 ms` ở 400 protocol clients + 1 Chromium probe [[6]](#ref-6)), nhưng trong Direct API không có upstream traffic để gom.
- **Provider Abstraction:** Mapping `k.t`, `k.o`, `k.c`, `k.x` trong `BinanceStreamProvider` [[4]](#ref-4) vẫn thực hiện được ở Frontend; Backend chỉ thực sự có lợi rõ khi nhiều ứng dụng client hoặc worker backend cần dùng chung một contract.
- **Authentication / Validation:** Xác thực phiên ở Gateway kiểm soát quyền dùng *dịch vụ proxy của ứng dụng* [[5]](#ref-5), không biến dữ liệu công khai của Binance thành dữ liệu riêng tư.

## 3. Khi nào Backend Proxy thực sự đáng chi phí? (`Inferred` / `Agent đề xuất`)

- Khi Backend Strategy Engine / Worker cũng cần tiêu thụ chính live stream đó để ra tín hiệu thống nhất.
- Khi hệ thống phân phối dữ liệu có bản quyền/giới hạn quyền truy cập riêng thay vì dữ liệu công khai.
- Khi có bằng chứng đo đạc trực tiếp rằng Direct gặp giới hạn quota, lỗi mạng trên nhóm người dùng mục tiêu hoặc thua kém về độ trễ/độ ổn định so với Proxy.

## 4. Cách kiểm chứng lại công bằng (`Agent đề xuất`)

Thực hiện một prototype nhỏ `Browser → Binance` dùng chung schema, quy tắc merge và REST backfill rồi đo đối chứng với Proxy trên cùng tập metric (`sourceToChartDelayMs` p50/p95/p99, số nến thiếu/trùng sau reconnect, CPU/RAM phía Browser và Backend, thời gian resync). Chỉ quyết định thay đổi ADR-009 sau khi có số liệu đối chứng hoặc yêu cầu sản phẩm độc lập.

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[Architecture Decision Records](../../../architecture/30-decisions.md)
3. <a id="ref-3"></a>[market-data-stream.service.ts](../../../../apps/api/src/services/market-data-stream.service.ts)
4. <a id="ref-4"></a>[binance-stream.provider.ts](../../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
5. <a id="ref-5"></a>[market-data.ws.ts](../../../../apps/api/src/api/ws/market-data.ws.ts)
6. <a id="ref-6"></a>[WebSocket Benchmark Summary](../../../testing/evidence/market-data/ws-v1-benchmarks/summary.json)
