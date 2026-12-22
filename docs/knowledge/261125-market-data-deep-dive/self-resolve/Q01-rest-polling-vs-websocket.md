# Q01 - Khác biệt cốt lõi giữa REST Polling và WebSocket là gì? Vấn đề mỗi cơ chế giải quyết và đánh đổi?

Đọc file này để biết khác biệt cốt lõi, vấn đề giải quyết và đánh đổi giữa REST Polling và WebSocket khi cập nhật dữ liệu thị trường trong Crypto Force [[1]](#ref-1).

## Tóm tắt

- **REST Polling:** Client chủ động gửi request hỏi Server theo chu kỳ; đơn giản, stateless, dễ cache nhưng độ trễ phụ thuộc polling interval và phát sinh request/payload lặp lại.
- **WebSocket:** Server chủ động đẩy dữ liệu (server push) qua kết nối persistent hai chiều; độ trễ gần với network latency nhưng stateful và cần quản lý lifecycle, heartbeat, reconnect, backfill.
- **Crypto Force:** kết hợp cả hai — REST lấy lịch sử nến và backfill khi đồng bộ, WebSocket đẩy cập nhật giá/nến trực tiếp [[2]](#ref-2).

## 1. Cơ chế và độ trễ

- **REST Polling** theo mô hình client-driven pull: Client gọi API theo chu kỳ (ví dụ giả định: mỗi 5 giây). Nếu Binance có giá mới lúc `10:00:01` nhưng Client vừa gọi lúc `10:00:00`, dữ liệu trên màn hình trễ tới `10:00:05` (4 giây). Độ trễ bị giới hạn bởi **polling interval**.
- **WebSocket** theo mô hình event-driven push: Server gửi ngay event mới qua kết nối đã mở mà không đợi Client hỏi. Độ trễ chủ yếu là **network latency** và chi phí xử lý.
- **Chi phí vận hành:** REST Polling tốn `repeated requests`, `response payload` và `backend processing`. WebSocket tốn `open connections`, `connection state`, `buffers` và `heartbeat`.

## 2. Ưu điểm của REST Polling và giới hạn của WebSocket

- **Đơn giản hơn:** Không cần subscription registry, heartbeat, reconnect/resubscribe hay fan-out nhiều client như WebSocket.
- **Dễ test và retry:** Input/output rõ ràng trên từng cặp request–response; WebSocket phức tạp hơn ở integration và E2E test.
- **Phù hợp Stateless API:** Server không cần nhớ trạng thái hội thoại giữa các request, giúp horizontal scaling và failover đơn giản hơn. Ngược lại, WebSocket là stateful vì backend cần lưu bảng đăng ký kiểu:

```ts
const subscriptions = new Map<string, string[]>([
  ['client-A', ['BTCUSDT:1m']],
  ['client-B', ['BTCUSDT:1m', 'ETHUSDT:5m']],
]);
```

- **Thân thiện hạ tầng HTTP:** Dễ cache, cân bằng tải và quan sát (observability) theo request.
- **Hạn chế của REST Polling:** Khó chọn interval cân bằng giữa độ mới và tải; nhiều client poll đồng thời dễ tải lại toàn bộ candle window gây lãng phí băng thông.

## 3. Ma trận đánh đổi

| Dimension | REST Polling | WebSocket | Trade-off / Khi nào quan trọng |
| --- | --- | --- | --- |
| **Communication Model** | `-` Client pull theo chu kỳ | `+` Server push theo event | Push phù hợp khi cần dữ liệu mới ngay; pull phù hợp khi chỉ kiểm tra định kỳ. |
| **Connection Lifecycle** | `±` Request–response độc lập (tái sử dụng TCP) | `±` Persistent connection | Kết nối lâu dài hợp streaming nhưng cần heartbeat, cleanup và quản lý tài nguyên. |
| **Application State** | `+` Không cần lưu subscription state | `-` Cần lưu connection và subscription state | Ít state giúp vận hành dễ; state cho phép push đúng đối tượng. |
| **Latency / Freshness** | `-` Phụ thuộc polling interval | `+` Không chờ chu kỳ polling | WebSocket ưu thế khi freshness là yêu cầu bắt buộc. |
| **Network Overhead** | `-` Request/response lặp lại | `+` Event frames và heartbeat | WebSocket hiệu quả khi update dày; update thưa có thể không đáng giữ socket. |
| **Recovery** | `+` Retry request và lấy snapshot mới | `-` Reconnect, resubscribe và cần backfill | Reconnect không tự khôi phục event bị lỡ. |
| **Scaling** | `±` HTTP requests dễ phân phối độc lập | `±` Long-lived connections và fan-out | REST hợp stateless scaling; WebSocket giảm tải upstream nhờ shared subscriptions. |
| **Data Access** | `±` Snapshot, history, query theo nhu cầu | `±` Continuous live updates | Hai cơ chế phục vụ nhu cầu khác nhau và thường đi cùng nhau. |

*Ký hiệu: `+` thuận lợi, `-` bất lợi, `±` phụ thuộc ngữ cảnh yêu cầu.*

## 4. Nguyên tắc lựa chọn

- **Chọn REST Polling** khi không đòi hỏi realtime chặt, dữ liệu ít đổi và ưu tiên sự đơn giản.
- **Chọn WebSocket** khi dữ liệu thay đổi liên tục, cần độ trễ thấp và server-driven push.
- **Chọn Hybrid** (như Crypto Force) khi cần cả lịch sử/snapshot lẫn live updates và khôi phục sau mất kết nối [[2]](#ref-2).

## References

1. <a id="ref-1"></a>[Market Data Fundamentals](../fundamentals.md)
2. <a id="ref-2"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
