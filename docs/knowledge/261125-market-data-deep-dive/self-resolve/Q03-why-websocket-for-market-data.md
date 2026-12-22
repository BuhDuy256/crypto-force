# Q03 - Vì sao WebSocket phù hợp với Market Data?

Đọc file này để biết những đặc điểm của Market Data khiến WebSocket phù hợp cho cập nhật trực tiếp, cùng các đánh đổi về thiết kế và vận hành trong Crypto Force.

## Tóm tắt

- Market Data thay đổi liên tục, đòi hỏi độ trễ thấp và có nhiều người dùng cùng theo dõi một nguồn dữ liệu [[1]](#ref-1).
- WebSocket cho phép Backend chủ động gửi dữ liệu mới đến Client mà không phải chờ chu kỳ REST Polling [[1]](#ref-1).
- Shared Subscriptions giúp nhiều Client chia sẻ chung một đăng ký dữ liệu từ Binance [[1]](#ref-1).
- Đánh đổi: Backend phải quản lý vòng đời kết nối, trạng thái đăng ký, slow consumers và phục hồi bằng REST backfill khi mất kết nối [[1]](#ref-1).
- Crypto Force chọn kiến trúc hybrid: REST tải lịch sử và bù dữ liệu thiếu, WebSocket đảm nhiệm cập nhật trực tiếp [[1]](#ref-1).

## 1. Vì sao Market Data hợp với WebSocket?

- **Continuous Updates:** Giá, volume và nến đổi liên tục không phụ thuộc thời điểm Client gửi request; server push phù hợp hơn pull theo chu kỳ [[1]](#ref-1).
- **Low Latency & Data Freshness:** Bỏ được thời gian chờ của polling interval. Trong bài đo rút gọn 10 Chromium clients, độ trễ `sourceToChartDelayMs` p95 giảm từ `4.642 ms` (REST Polling) xuống `40 ms` (WebSocket B2) [[2]](#ref-2).
- **Incremental Updates:** Chỉ gửi nến đang thay đổi thay vì tải lại toàn bộ snapshot. Đổi lại, Client phải quản lý local state và xử lý duplicate/out-of-order events [[1]](#ref-1).
- **Multiple Consumers:** Nhiều tab theo dõi cùng pair/timeframe; Backend dùng Shared Subscriptions + fan-out để tránh đăng ký trùng với Binance [[1]](#ref-1).
- **Long-lived Connections:** Một kết nối bền vững hỗ trợ subscribe/unsubscribe linh hoạt hai chiều, nhưng khiến backend mang tính stateful và cần xử lý riêng khi scale ngang (`Inferred` từ kiến trúc Hub in-memory [[1]](#ref-1)).
- **Data Integrity & Recovery:** WebSocket không tự lấy lại event bị mất khi rớt mạng, nên bắt buộc kết hợp REST backfill và đối chiếu ranh giới nến trước khi coi là đã đồng bộ [[1]](#ref-1).

## 2. Tổng hợp đánh đổi

| Đặc điểm Market Data | WebSocket đáp ứng | Đánh đổi |
| --- | --- | --- |
| Continuous Updates | Server Push | Quản lý connection lifecycle và heartbeat |
| Low Latency | Không chờ polling interval | Cần stale detection và reconnection |
| Incremental Updates | Chỉ gửi phần thay đổi | Client phải merge và validate thứ tự |
| Multiple Consumers | Shared Subscriptions & Fan-out | Quản lý registry, `refCount`, slow consumers |
| Long-lived Monitoring | Persistent bidirectional connection | Backend stateful, phức tạp hơn khi scale ngang |
| Data Integrity | Live events kết hợp REST backfill | Phục hồi/resync phức tạp hơn REST thuần |

*Ghi chú (`Agent đề xuất`):* Các đặc điểm trên là đánh đổi theo ngữ cảnh Market Data, không phải ưu thế tuyệt đối trong mọi hệ thống.

## 3. Ràng buộc vận hành

- Reverse proxy và hạ tầng phải hỗ trợ kết nối WebSocket lâu dài và chuyển đúng header upgrade.
- Shared Subscriptions giúp giảm số kết nối/subscription trùng về Binance và tránh chạm rate limit của nguồn.
- Với phạm vi hiện tại (1 instance API), registry in-memory đáp ứng đủ; nếu mở rộng nhiều instance thì cần xem lại cơ chế phân phối giữa các instance [[1]](#ref-1).

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[Kiểm chứng WebSocket cập nhật trực tiếp](../../../testing/test-scopes/TS-002-market-data/websocket-verification.md)
