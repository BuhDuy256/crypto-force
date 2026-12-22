# OSI, TCP/IP, HTTP/1.1 và WebSocket liên quan thế nào trên đường truyền Browser ↔ Backend ↔ Binance?

Đọc file này để biết các tầng OSI và TCP/IP, cách đóng gói dữ liệu, quan hệ giữa HTTP/1.1 và WebSocket trên TCP, và những điểm cần cấu hình thật trên đường truyền Browser ↔ Backend ↔ Binance của Crypto Force.

## Tóm tắt

- **OSI (7 tầng)** là mô hình tham chiếu và **TCP/IP (4 tầng)** mô tả bộ giao thức thực tế của Internet; mỗi tầng bọc thêm header khi gửi (**encapsulation**) và tháo gói khi nhận (**decapsulation**), với TCP cung cấp luồng byte tin cậy ở tầng Transport [[1]](#ref-1).
- **HTTP/1.1 và WebSocket** đều là giao thức tầng Application trên TCP; WebSocket bắt đầu bằng HTTP/1.1 request có `Upgrade: websocket`, server trả `101 Switching Protocols`, rồi hai bên nói chuyện bằng frame trên chính kết nối TCP đó [[2]](#ref-2).
- Crypto Force dùng **hai kết nối TCP/WebSocket độc lập**: Browser ↔ Backend (downstream) và Backend ↔ Binance (upstream), mỗi kết nối có handshake, TLS và vòng đời riêng [[3]](#ref-3).
- Trên production, việc nâng cấp HTTP thành WebSocket phụ thuộc reverse proxy chuyển đúng header `Upgrade` và ghi đè `X-Forwarded-Proto`; repo chỉ có proxy Vite cho dev và không có cấu hình reverse proxy production [[4]](#ref-4) [[5]](#ref-5).

## 1. Điều gì xảy ra phía sau khi giá nhảy trên chart?

(Ví dụ giả định) Trình duyệt mở Realtime tại `https://app.example.com`, nhận một frame nến `BTCUSDT:1m` vừa đóng. Frame đó không nhảy trực tiếp từ Binance tới trình duyệt: nó đi từ Binance qua TLS/TCP tới Backend, được Backend chuẩn hóa và fan-out, rồi đi qua TLS/TCP thứ hai tới trình duyệt. Mỗi chặng đều đóng gói và tháo gói qua đủ các tầng.

### OSI và TCP/IP

| OSI (7 tầng) | TCP/IP (4 tầng) | Giao thức và chức năng chính |
| --- | --- | --- |
| Application, Presentation, Session | **Application** | HTTP, WebSocket, DNS, biểu diễn dữ liệu |
| Transport | **Transport** | TCP, UDP |
| Network | **Internet** | IPv4, IPv6 |
| Data Link, Physical | **Link** | Ethernet, Wi-Fi, cáp hoặc sóng vô tuyến |

Một WebSocket message có thể bị TCP chia thành nhiều TCP segment. TCP bảo đảm luồng byte đúng thứ tự và truyền lại byte mất, nhưng TCP không biết ranh giới giữa hai JSON message; WebSocket frame mới là thứ giúp ứng dụng tách từng message [[1]](#ref-1).

```mermaid
flowchart TB
 A["Application: WebSocket frame"]
 B["TLS: mã hóa và xác thực kênh"]
 C["Transport: TCP segment"]
 D["Network: IP packet"]
 E["Data Link: frame"]
 F["Physical: tín hiệu"]

 A -->|Đóng gói| B
 B --> C --> D --> E --> F
```

Bảng trách nhiệm tương ứng:

| Giao thức | Trách nhiệm | Không tự đảm bảo |
| --- | --- | --- |
| **WebSocket** | Tách message bằng frame, giao tiếp hai chiều | Khôi phục message bị bỏ lỡ khi mất kết nối |
| **TLS** | Mã hóa và xác thực kênh truyền | Thay thế TCP hoặc bảo đảm thứ tự ứng dụng |
| **TCP** | Luồng byte đúng thứ tự, phát hiện mất và truyền lại | Biết ranh giới JSON message |
| **IP** | Định địa chỉ và định tuyến qua mạng | Gói tin chắc chắn tới đích |

### HTTP/1.1 so với WebSocket trên TCP

| Đặc điểm | HTTP/1.1 | WebSocket |
| --- | --- | --- |
| Tầng | Application trên TCP | Application trên TCP |
| Cách giao tiếp | Request → Response | Message hai chiều sau handshake |
| Bên chủ động gửi | Client gửi request | Cả hai bên sau khi kết nối mở |
| TCP connection | Có thể tái sử dụng qua keep-alive | Duy trì suốt phiên WebSocket |
| Đơn vị dữ liệu | HTTP message | WebSocket frame/message |

Handshake WebSocket dùng chính cú pháp HTTP/1.1: client gửi request với các header nâng cấp, server chấp nhận bằng `101 Switching Protocols`, sau đó cùng kết nối TCP chuyển sang giao thức WebSocket [[2]](#ref-2). Nếu reverse proxy không chuyển tiếp đúng các header nâng cấp, request dừng ở HTTP thường và kết nối live không bao giờ mở được; nếu proxy chuyển được request nhưng không đặt `X-Forwarded-Proto: https`, Backend sẽ từ chối ở bước kiểm TLS production [[6]](#ref-6) [[7]](#ref-7).

## 2. Cơ chế xử lý trong Crypto Force

Backend dùng cùng một HTTP server để vừa phục vụ REST bằng Express, vừa nhận các sự kiện `upgrade` của WebSocket. Ba gateway WebSocket được gắn vào cùng `server` theo pathname riêng: `/api/market-data/ws`, `/api/backtests/ws` và `/api/search/ws` (đường dẫn cụ thể nằm trong `index.ts` và các file gateway) [[7]](#ref-7) [[6]](#ref-6). Express không xử lý request upgrade WebSocket, nên các request này không đi qua middleware `pino-http` của Express [[3]](#ref-3).

```mermaid
sequenceDiagram
 participant B as Browser
 participant P as Vite hoặc Reverse Proxy
 participant G as API WS Gateway
 participant H as Stream Hub
 participant X as BinanceStreamProvider
 participant S as Binance

 B->>P: GET /api/market-data/ws kèm Upgrade
 P->>G: Chuyển request và header nâng cấp
 G->>G: Kiểm Origin, TLS, phiên đăng nhập
 alt Hợp lệ
 G-->>B: 101 Switching Protocols
 else Bị từ chối
 G-->>B: 401 hoặc 403 rồi đóng socket
 end
 B->>G: subscribe kênh kline
 G->>H: Đăng ký kênh cho client
 H->>X: subscribe channel
 X->>S: SUBSCRIBE stream
 S-->>X: Frame kline
 X->>H: Event đã chuẩn hóa
 H-->>G: Frame JSON đã tuần tự hóa
 G-->>B: WebSocket frame
```

Trong `attachMarketDataWs` của `market-data.ws.ts`, WebSocket server được tạo với `noServer: true` và gắn qua `server.on('upgrade', handleUpgrade)` [[6]](#ref-6). Handler kiểm theo thứ tự: pathname đúng `/api/market-data/ws`, cờ `closing`, header `Origin` khớp chính xác origin của `BETTER_AUTH_URL`, điều kiện TLS nếu `requireTls` bật, rồi gọi `auth.api.getSession` để xác thực cookie phiên trước khi gọi `wss.handleUpgrade` [[6]](#ref-6). Kiểm TLS trong `isTlsRequest` chấp nhận hai nguồn: header `x-forwarded-proto` bằng `https` hoặc socket có cờ `encrypted` [[6]](#ref-6). `index.ts` bật `requireTls` khi `NODE_ENV === 'production'` và truyền `allowedOrigin` từ `BETTER_AUTH_URL` [[7]](#ref-7).

Phía upstream, `createBinanceStreamProvider` mở một kết nối WebSocket tới `env.BINANCE_WS_URL`, dùng combined stream và gửi các lệnh `SUBSCRIBE`/`UNSUBSCRIBE` dạng JSON tới Binance [[8]](#ref-8) [[7]](#ref-7). Phía browser, `getMarketDataWsUrl` tạo URL từ `window.location.host`, chọn `wss:` khi trang là `https:` và `ws:` khi không phải HTTPS; kết nối mở một socket cho mỗi tab và gửi khung `subscribe`/`unsubscribe` [[9]](#ref-9).

Ở môi trường dev, `vite.config.ts` cấu hình proxy `/api` tới `API_PROXY_TARGET` với `ws: true` và `changeOrigin: true`, nên browser chỉ nói chuyện với origin Vite và Vite chuyển tiếp cả HTTP lẫn WebSocket upgrade sang API [[5]](#ref-5). Ở production không có cấu hình reverse proxy nào trong repo; hệ thống dựa vào giả định rằng reverse proxy định tuyến `/api/market-data/ws` cùng origin với web, chuyển tiếp `Upgrade`/`Connection` và ghi đè `X-Forwarded-Proto` [[3]](#ref-3).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Đánh đổi của kiến trúc hai kết nối TCP

Tách hai kết nối Browser ↔ Backend và Backend ↔ Binance cho phép Backend xác thực, chuẩn hóa, dùng chung subscription và fan-out mà browser không bao giờ gọi Binance trực tiếp [[3]](#ref-3). Cái giá là đường truyền có hai handshake TCP/TLS độc lập, hai nơi phải theo dõi độ sống của kết nối, và một hop proxy bổ sung ở giữa; lỗi ở bất kỳ tầng nào cũng làm chart đứng im dù kết nối còn lại vẫn mở.

### Vấn đề đã kiểm trong source và cấu hình

- **Không có cấu hình `trust proxy` cho Express:** `app.ts` chỉ gắn `pino-http`, security headers, Better Auth và router API; không có lời gọi `app.set('trust proxy',...)` nào trong repo [[4]](#ref-4). Riêng WebSocket tự đọc `x-forwarded-proto` trong `isTlsRequest`, còn các middleware Express dựa vào `req.ip`, `req.protocol` hoặc `req.secure` sẽ không nhận ra proxy phía trước nếu sau này được thêm vào. Hệ quả này là `Inferred` từ việc thiếu cấu hình trong `app.ts`.
- **`isTlsRequest` tin header `X-Forwarded-Proto`:** nếu API production bị gọi trực tiếp không qua reverse proxy, client có thể tự gửi `X-Forwarded-Proto: https` để vượt qua cờ `requireTls` [[6]](#ref-6) [[7]](#ref-7). Biện pháp đúng nằm ở reverse proxy phải ghi đè header này và không để người dùng cuối tự đặt; tài liệu kiến trúc đã ghi đây là ràng buộc triển khai và V4.1.3 của OWASP ASVS liên quan tới header do trung gian đặt [[3]](#ref-3). Trong repo hiện không có file cấu hình Nginx/Caddy nào để kiểm chứng điều kiện này.
- **Không có cấu hình reverse proxy production trong repo:** chỉ có proxy dev của Vite với `ws: true` [[5]](#ref-5). Mọi thay đổi production phải tự mang cấu hình forward upgrade và `X-Forwarded-Proto`; đây là khoảng trống giữa dev và deploy, không phải lỗi của `vite.config.ts`.
- **Server không gửi WebSocket ping/pong giao thức và không có dead-peer timeout:** `market-data.ws.ts` tạo `WebSocketServer` với `maxPayload: 4096`, lắng nghe `message`, `close`, `error` nhưng không gọi `ws.ping()`, không lắng nghe `pong`, không đặt timer `terminate()` cho socket im lặng [[6]](#ref-6). Thay vào đó gateway gửi khung JSON `heartbeat` mỗi `5_000 ms` để client đo độ tươi bằng `performance.now()`; client chuyển sang `stale` ở 15 giây và chủ động đóng để kết nối lại ở 30 giây [[6]](#ref-6) [[10]](#ref-10). Vì vậy việc phát hiện kết nối chết phụ thuộc vào hành vi reconnect của client, còn server chỉ dọn socket khi có sự kiện `close`/`error` hoặc khi ghi frame và `bufferedAmount` vượt 64 KB.
- **Heartbeat bị bỏ qua khi upstream không khả dụng:** vòng heartbeat kiểm `streamHub.isUpstreamAvailable()` và return ngay nếu upstream đang `unavailable` [[6]](#ref-6) [[11]](#ref-11). Trong lúc đó client nhận `status(unavailable)` và xóa các timer phát hiện dữ liệu cũ [[10]](#ref-10). Nếu kết nối mạng của client chết im lặng đúng lúc Binance đang lỗi, cả hai phía không trao đổi frame và server không có cơ chế ping để phát hiện; client chỉ biết khi socket phát sinh lỗi hoặc khi upstream hồi phục (nhận định `Inferred` từ luồng timer trong `market-data.ws.ts` và `useRealtimeWorkspace.ts`).
- **Bước `getSession` ở upgrade không có timeout:** `handleUpgrade` gọi `auth.api.getSession` rồi chỉ `rejectUpgrade` hoặc `wss.handleUpgrade` khi promise kết thúc; không có `socket.setTimeout` hay hủy socket khi client đóng giữa lúc chờ [[6]](#ref-6). Nếu truy vấn phiên chậm, raw socket bị giữ mở lâu hơn bình thường cho tới khi promise resolve hoặc reject; code không có timeout nên đây là khoảng trống resilience (`Inferred` cho tác động kéo dài).
- **Từ chối upgrade bằng HTTP thủ công:** `rejectUpgrade` ghi thẳng `HTTP/1.1 401/403` rồi `socket.destroy()` [[6]](#ref-6) [[7]](#ref-7). Phía browser, một HTTP 401 ở bước nâng cấp bị biểu diễn thành close code `1006`; client đã xử lý bằng cách gọi `getSession()` để mở màn chặn khi lần kết nối đầu thất bại [[3]](#ref-3) [[10]](#ref-10).

## 4. Câu hỏi follow-up thường gặp

**Vì sao WebSocket vẫn cần HTTP nếu sau khi kết nối thì không dùng HTTP nữa?**

Vì WebSocket dùng HTTP/1.1 Upgrade để thương lượng trên một port và origin sẵn có; sau `101 Switching Protocols`, cùng kết nối TCP đó đổi sang giao thức WebSocket với frame riêng [[2]](#ref-2). Cách này cho phép tái sử dụng TLS, cookie và quy tắc same-origin của trình duyệt.

**Tại sao Crypto Force gửi khung `heartbeat` ứng dụng thay vì chỉ dựa vào ping/pong giao thức?**

Vì JavaScript trong trình duyệt không nhìn thấy frame ping/pong giao thức của WebSocket, nên client không thể dùng nó để tính dữ liệu cũ; gateway gửi JSON `heartbeat` mỗi 5 giây để client cập nhật mốc tín hiệu sống bằng đồng hồ đơn điệu và áp ngưỡng 15 giây/30 giây [[3]](#ref-3) [[6]](#ref-6) [[10]](#ref-10).

**Nếu triển khai sau Nginx hoặc reverse proxy khác cần kiểm gì?**

Cần cùng origin cho web và API, forward `Upgrade`/`Connection` cho `/api/market-data/ws` (cùng các đường WebSocket khác), và ghi đè `X-Forwarded-Proto` vì `isTlsRequest` đọc đúng header này để bật điều kiện WSS production [[6]](#ref-6) [[3]](#ref-3). Trong repo không có file cấu hình proxy production nên bước này phải được kiểm ở môi trường deploy thật.

## References

1. <a id="ref-1"></a>[RFC 9293 — Transmission Control Protocol (TCP)](https://www.rfc-editor.org/rfc/rfc9293), truy cập ngày 2026-12-22
2. <a id="ref-2"></a>[RFC 6455 — The WebSocket Protocol](https://www.rfc-editor.org/rfc/rfc6455), truy cập ngày 2026-12-22
3. <a id="ref-3"></a>[Market Data & Realtime Updates](../../architecture/10-market-data.md)
4. <a id="ref-4"></a>[app.ts](../../../apps/api/src/app.ts)
5. <a id="ref-5"></a>[vite.config.ts](../../../apps/web/vite.config.ts)
6. <a id="ref-6"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
7. <a id="ref-7"></a>[index.ts](../../../apps/api/src/index.ts)
8. <a id="ref-8"></a>[binance-stream.provider.ts](../../../apps/api/src/providers/market-data/binance-stream.provider.ts)
9. <a id="ref-9"></a>[market-data-ws.ts](../../../apps/web/app/api/market-data-ws.ts)
10. <a id="ref-10"></a>[useRealtimeWorkspace.ts](../../../apps/web/app/hooks/useRealtimeWorkspace.ts)
11. <a id="ref-11"></a>[market-data-stream.service.ts](../../../apps/api/src/services/market-data-stream.service.ts)
