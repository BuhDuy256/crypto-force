# Q04 - OSI, TCP/IP, HTTP và WebSocket liên quan như thế nào? Dữ liệu đi qua các tầng mạng ra sao?

Đọc file này để biết vai trò của các giao thức mạng, cách dữ liệu được đóng gói qua các tầng và cách WebSocket hoạt động trên TCP trong Crypto Force.

## Tóm tắt

- **Protocol (giao thức):** Tập quy tắc giúp hai hệ thống trao đổi dữ liệu; mỗi tầng đảm nhận một phần trách nhiệm.
- **OSI (7 tầng)** là mô hình tham chiếu; **TCP/IP (4 tầng)** mô tả bộ giao thức thực tế của Internet.
- **Encapsulation:** Mỗi tầng bọc thêm header trước khi gửi; bên nhận tháo gói ngược lại (**decapsulation**).
- **HTTP và WebSocket** đều nằm ở tầng Application trên nền TCP; nâng cấp WebSocket qua HTTP/1.1 (`101 Switching Protocols`) tái sử dụng chính kết nối TCP đó.
- **Crypto Force** duy trì hai kết nối TCP/WebSocket độc lập: Browser ↔ Backend và Backend ↔ Binance [[1]](#ref-1) [[2]](#ref-2).

## 1. OSI và TCP/IP

| OSI (7 tầng) | TCP/IP (4 tầng) | Giao thức / chức năng chính |
| --- | --- | --- |
| Application, Presentation, Session | **Application** | HTTP, WebSocket, DNS, biểu diễn dữ liệu |
| Transport | **Transport** | TCP, UDP |
| Network | **Internet** | IPv4, IPv6 |
| Data Link, Physical | **Link** | Ethernet, Wi-Fi, cáp / sóng vô tuyến |

## 2. Phối hợp giao thức và đóng gói dữ liệu

```mermaid
flowchart TB
    A["Application<br/>WebSocket Frame = WS Header + Message"]
    B["TLS (WSS)<br/>Mã hóa và bảo vệ toàn vẹn"]
    C["Transport<br/>TCP Segment = TCP Header + Bytes"]
    D["Network<br/>IP Packet = IP Header + TCP Segment"]
    E["Data Link<br/>Frame = Link Header + IP Packet + Trailer"]
    F["Physical<br/>Tín hiệu điện / ánh sáng / sóng"]

    A -->|Encapsulation| B
    B --> C --> D --> E --> F
```

| Protocol | Trách nhiệm | Không tự đảm bảo |
| --- | --- | --- |
| **WebSocket** | Phân tách message bằng frame, giao tiếp hai chiều | Tự khôi phục message bị bỏ lỡ |
| **TLS** | Mã hóa và xác thực kênh truyền | Truyền dữ liệu thay TCP |
| **TCP** | Truyền luồng byte đúng thứ tự, phát hiện mất và truyền lại | Biết ranh giới JSON message |
| **IP** | Định địa chỉ và định tuyến qua mạng | Gói tin chắc chắn tới đích |

Một WebSocket message có thể đi qua nhiều TCP segment; TCP chỉ đảm bảo luồng byte, còn WebSocket framing giúp ứng dụng phân biệt từng message.

## 3. HTTP/1.1 so với WebSocket trên TCP

| Đặc điểm | HTTP/1.1 | WebSocket |
| --- | --- | --- |
| Tầng | Application trên TCP | Application trên TCP |
| Cách giao tiếp | Request → Response | Message hai chiều |
| Bên chủ động gửi | Client gửi request | Cả hai bên sau khi handshake |
| TCP connection | Tái sử dụng qua keep-alive | Duy trì suốt phiên WebSocket |
| Đơn vị dữ liệu | HTTP message | WebSocket frame/message |

## 4. Áp dụng trong Crypto Force

```mermaid
flowchart LR
    C["Browser"]
    B["Backend"]
    X["Binance"]

    C <-->|"WS 1 / TCP 1<br/>Downstream"| B
    B <-->|"WS 2 / TCP 2<br/>Upstream"| X
```

- **WS 1:** Browser kết nối tới Backend để subscribe và nhận dữ liệu thị trường.
- **WS 2:** Backend kết nối tới Binance để nhận event gốc, chuẩn hóa và phân phối qua `MarketDataStreamHub` [[1]](#ref-1) [[2]](#ref-2).
- Hai kết nối dùng hai TCP connection riêng biệt.

## References

1. <a id="ref-1"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
2. <a id="ref-2"></a>[market-data-stream.service.ts](../../../../apps/api/src/services/market-data-stream.service.ts)
