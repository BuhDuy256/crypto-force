# Cookie session với Better Auth, clientMiddleware ở Web và thu hồi phiên trên WebSocket phối hợp như thế nào?

Đọc file này để biết phiên Better Auth được cấu hình và kiểm ở API, chặn màn hình workspace ở Web bằng `clientMiddleware`, và được thu hồi trên WebSocket bằng hook cùng truy vấn theo lô ra sao.

## Tóm tắt

- Better Auth chạy tại `/api/auth/*` với cookie session, xác minh email, giới hạn đăng nhập theo IP, kiểm password phổ biến/đã bị lộ, thời hạn tuyệt đối 30 ngày kẹp bằng hook cập nhật session, token reset 1 giờ và thu hồi phiên khi đổi password [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4).
- Web chạy SPA nên các màn hình workspace nằm dưới `workspace-layout`; `clientMiddleware` gọi `get-session` trước mọi loader con, ném `401` khi thiếu phiên và `503` khi không kiểm được phiên; root `ErrorBoundary` hiển thị màn chặn đăng nhập hoặc lỗi tải, còn `visibilitychange` chạy lại loader để phát hiện phiên kết thúc ở tab khác [[5]](#ref-5) [[6]](#ref-6) [[7]](#ref-7) [[4]](#ref-4).
- Mọi REST endpoint cần đăng nhập đi qua `requireSession`, gọi `auth.api.getSession` trên header request rồi tự kiểm `expiresAt` trước khi đặt `res.locals.userId` [[8]](#ref-8) [[1]](#ref-1) [[3]](#ref-3).
- WebSocket không cấp token riêng: bước HTTP upgrade kiểm `Origin` khớp chính xác `BETTER_AUTH_URL`, bắt buộc TLS trên production và xác thực cookie phiên; sau khi mở, gateway đóng kết nối bằng mã `4401` khi hook xóa session báo ngay, khi phiên hết hạn trong bộ nhớ mỗi 1 giây, hoặc khi truy vấn theo lô mỗi 3 giây phát hiện phiên bị xóa/hết hạn [[9]](#ref-9) [[10]](#ref-10) [[11]](#ref-11) [[4]](#ref-4).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Các tình huống sau là **Ví dụ giả định**:

- **Chỉ kiểm phiên trong component hoặc loader của từng màn hình:** React Router chạy loader con song song với loader cha, nên loader con vẫn gọi API và nhận `401` hàng loạt trước khi màn chặn hiện ra. Spike trên React Router 8.5.1 còn cho thấy lỗi từ middleware rơi vào boundary của root khi mở thẳng URL nhưng rơi vào boundary của layout khi điều hướng trong app, nên dự án đặt `clientMiddleware` ở layout và để root xử lý cả hai trường hợp [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6).
- **Chỉ xác thực phiên lúc mở WebSocket:** nếu không kiểm lại trong vòng đời kết nối, một tab đã mở sẽ tiếp tục nhận cập nhật sau khi phiên hết hạn hoặc bị thu hồi ở thiết bị khác, vi phạm yêu cầu dừng cập nhật khi mất phiên [[9]](#ref-9) [[4]](#ref-4).
- **Gọi `auth.api.getSession` riêng lẻ cho từng kết nối WebSocket theo chu kỳ:** cách này lặp lại nút thắt DB tuyến tính theo số client như vòng REST polling; thiết kế chọn một truy vấn đọc theo lô cho toàn bộ `sessionId` đang mở [[4]](#ref-4) [[10]](#ref-10).
- **Truyền token WebSocket qua query string hoặc để JavaScript đọc:** token lộ trong log, lịch sử trình duyệt và bộ nhớ JS; dự án dùng lại cookie `HttpOnly`/`SameSite`/`Secure` cùng origin nên Web và API phải đi qua cùng reverse proxy [[4]](#ref-4) [[3]](#ref-3).
- **Không kiểm `Origin` ở HTTP upgrade:** trang độc hại có thể mở WebSocket kèm cookie nếu cookie được trình duyệt gửi theo; gateway kiểm `Origin` trước cả bước kiểm phiên và trả `403` nếu thiếu hoặc khác origin [[9]](#ref-9) [[4]](#ref-4).

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
sequenceDiagram
    participant B as Trình duyệt
    participant L as workspace-layout
    participant A as API requireSession
    participant D as Better Auth và PostgreSQL
    B->>L: Mở màn hình workspace
    L->>A: GET /api/auth/get-session
    A->>D: Đọc phiên và kiểm hạn
    alt Có phiên
        D-->>L: Session
        L->>L: Đưa session vào router context cho loader con
    else Thiếu phiên
        D-->>L: Không có phiên
        L-->>B: Ném 401, root hiện màn chặn đăng nhập
    else Không kiểm được phiên
        L-->>B: Ném 503, root hiện lỗi tải
    end
    Note over B,L: visibilitychange chạy lại loader để phát hiện phiên đã kết thúc
```

```mermaid
sequenceDiagram
    participant W as Tab Web
    participant G as WS Gateway
    participant A as Better Auth
    participant H as Hook thu hồi session
    participant D as SessionRepository và PostgreSQL
    W->>G: HTTP Upgrade kèm Origin và cookie
    G->>G: Kiểm Origin, TLS production
    G->>A: getSession từ header upgrade
    A-->>G: Session hợp lệ
    G-->>W: 101 Switching Protocols
    alt Hook xóa session trong cùng process
        H->>G: Thông báo sessionId bị thu hồi
        G-->>W: Đóng 4401
    else Phiên hết hạn hoặc bị xóa ngoài process
        G->>D: Truy vấn kiểm phiên theo lô định kỳ
        D-->>G: Danh sách session không còn hợp lệ
        G-->>W: Đóng 4401
    end
```

### Better Auth hardening ở API

`createAuth` trong `apps/api/src/configs/auth.ts` cấu hình `baseURL`/`trustedOrigins` theo `BETTER_AUTH_URL` và luôn bật origin check kể cả khi `NODE_ENV=test` nhờ `disableOriginCheck: false`; cookie dùng `Secure` khi chạy production [[1]](#ref-1) [[3]](#ref-3). Email/password bật `requireEmailVerification`, token reset hết hạn sau 1 giờ, `revokeSessionsOnPasswordReset` và `onPasswordReset` xóa các token reset khác của cùng tài khoản; response gửi email giống nhau và email được gửi ở nền (`sendInBackground`) để thời gian phản hồi không lộ email đã tồn tại [[1]](#ref-1) [[3]](#ref-3). Hook `before` kiểm độ dài password theo code point và gọi `isRejectedPassword`: service này tra danh sách password phổ biến trước, rồi gửi 5 ký tự đầu của SHA-1 tới Pwned Passwords với header `Add-Padding` và timeout 3 giây; nếu API lỗi hoặc quá giờ thì chỉ danh sách phổ biến được áp dụng và một cảnh báo được ghi log [[2]](#ref-2) [[3]](#ref-3).

Phiên có `expiresIn: 7 * DAY` và `updateAge: DAY`; `databaseHooks.session.update.after` kẹp `expiresAt` không vượt quá `createdAt + 30 ngày` để thời hạn tuyệt đối không bị đẩy lùi vô hạn khi người dùng dùng mỗi ngày [[1]](#ref-1) [[3]](#ref-3). Hook `before` còn đọc cookie phiên đã ký để xóa session đã tới đúng mốc `expiresAt` trước khi Better Auth xử lý request; hook `after` thu hồi session cũ khi đăng nhập email lại, còn luồng verify-email giữ session của tài khoản đang đăng nhập ở tab khác thay vì tạo session mới [[3]](#ref-3) [[4]](#ref-4). Rate limit của Better Auth lưu trong PostgreSQL qua `storage: 'database'` với custom rule `/sign-in/email` là `3 request / 10 giây` theo IP [[3]](#ref-3) [[4]](#ref-4). Khi `databaseHooks.session.delete.after` chạy, `onSessionRevoked` báo cho các WebSocket gateway đóng kết nối thuộc session đó [[1]](#ref-1) [[12]](#ref-12).

Ở HTTP, `requireSession` lấy `auth.api.getSession` với header Node đã chuyển đổi, trả `401 UNAUTHENTICATED` nếu không có phiên hoặc `expiresAt <= Date.now()`, rồi gán `res.locals.userId` cho controller [[8]](#ref-8). Route Market Data và Strategy đều đặt `requireSession` trước controller và trước `express.json()`, nên request chưa xác thực nhận `401` trước khi body được đọc [[8]](#ref-8) [[1]](#ref-1).

### clientMiddleware và kiểm phiên lại ở Web

`workspace-layout.tsx` khai báo `clientMiddleware` gọi `getSession()`: nếu `null` thì ném `data(null, { status: 401 })`, nếu promise reject (mất mạng hoặc API lỗi) thì ném `data(null, { status: 503 })`, nếu có phiên thì đặt vào React Router context để `clientLoader` đọc `user` mà không gọi lại API [[5]](#ref-5) [[4]](#ref-4). `root.tsx` nhận lỗi route ở `ErrorBoundary`: `401` hiển thị `SignInGate` ngay tại URL hiện tại, `503` hiển thị `LoadError`, các lỗi khác hiển thị trang lỗi chung [[6]](#ref-6). Layout gọi `useRevalidateOnVisible`, nên mỗi lần `document.visibilityState` chuyển sang `visible`, `revalidate()` chạy lại loader và `clientMiddleware` kiểm phiên lại; đây là cách tab đang mở phát hiện phiên đã bị kết thúc ở tab hoặc thiết bị khác [[7]](#ref-7) [[5]](#ref-5) [[4]](#ref-4). Với các query Market Data, lỗi `UNAUTHENTICATED` từ REST cũng đi qua `useSessionGate` để gọi `revalidate` thay vì chỉ hiện lỗi chart [[13]](#ref-13).

### Xác thực và thu hồi phiên trên WebSocket

`attachMarketDataWs` nhận `allowedOrigin` là `BETTER_AUTH_URL` và so sánh chính xác với header `Origin` sau khi chuẩn hóa qua `new URL(allowedOrigin).origin`; thiếu hoặc sai origin bị từ chối bằng HTTP `403` trước khi kiểm phiên [[9]](#ref-9) [[4]](#ref-4). Trên production, `requireTls` buộc kết nối phải được đánh dấu TLS qua `X-Forwarded-Proto: https` hoặc socket mã hóa; sau đó gateway gọi `auth.api.getSession` với header của request upgrade, trả `401` nếu không có phiên hay phiên hết hạn, và chỉ khi hợp lệ mới nâng cấp `101` [[9]](#ref-9) [[4]](#ref-4). Sau khi nâng cấp, gateway giới hạn số kết nối đồng thời mỗi tài khoản theo `WS_MAX_CONNECTIONS_PER_USER` (mặc định 4 cho Market Data), gửi `CONNECTION_LIMIT_EXCEEDED` và đóng `4429` nếu vượt; gateway cũng giới hạn 10 kênh mỗi kết nối, payload tối đa 4 KB, 20 thông điệp mỗi 10 giây và đóng client chậm bằng `4008` khi `bufferedAmount` vượt 64 KB [[9]](#ref-9) [[4]](#ref-4).

Cơ chế thu hồi có ba lớp [[9]](#ref-9) [[10]](#ref-10) [[11]](#ref-11) [[12]](#ref-12):

- **Hook trong process:** `session.delete.after` gọi `onSessionRevoked`, composition root chuyển tiếp tới `revokeSession` của cả ba gateway Market Data, Backtest và Search để đóng ngay mọi kết nối thuộc session đó bằng mã `4401`.
- **Kiểm hạn trong bộ nhớ:** mỗi giây gateway gom `{ sessionId, expiresAt }` của các kết nối đang mở, `WsSessionService.findExpiredInMemory` trả các session có `expiresAt <= now` và gateway đóng chúng bằng `4401` mà không chạm DB.
- **Truy vấn theo lô:** mỗi 3 giây gateway gọi `findExpiredOrRevoked`; service lấy danh sách `sessionId` duy nhất, `SessionRepository.findByIds` chạy một câu `SELECT id, expires_at FROM session WHERE id IN (...)` và coi session không còn trong kết quả hoặc đã hết hạn là bị thu hồi; cờ `dbCheckRunning` ngăn hai truy vấn chồng nhau.

Phía Web, nhận mã đóng `4401` đặt `sessionExpiredRef`, dừng retry và gọi `revalidate` để hiện màn chặn đăng nhập; mã `4429` đặt trạng thái `limit_exceeded` và dừng tự kết nối lại [[14]](#ref-14) [[9]](#ref-9). Trình duyệt ẩn HTTP `401` ở bước upgrade thành mã `1006`, nên khi kết nối đầu tiên đóng mà chưa từng mở được, Web gọi `getSession` một lần để phân biệt mất mạng với phiên hết hạn trước khi vào backoff [[14]](#ref-14) [[4]](#ref-4). Sign out từ Web gọi API revoke session, sau đó xóa `QueryClient` và nháp lưu trong trình duyệt của tài khoản [[15]](#ref-15) [[4]](#ref-4).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

**Đánh đổi của thiết kế hiện tại:**

- **Cookie cùng origin thay cho token WebSocket riêng:** bớt được endpoint cấp token và không để token trong URL hay JS, nhưng buộc Web và API phục vụ cùng origin qua reverse proxy, đồng thời bước upgrade phải dựa vào `X-Forwarded-Proto` để biết là TLS [[4]](#ref-4) [[9]](#ref-9).
- **Kiểm phiên HTTP nghiêm ngặt:** không bật cookie cache giúp thu hồi phiên ở HTTP tức thì nhưng mỗi request REST vẫn đọc DB; vòng WebSocket ổn định chỉ kiểm phiên một lần lúc mở kết nối rồi kiểm theo lô nên tránh được lặp DB theo số client [[3]](#ref-3) [[4]](#ref-4) [[1]](#ref-1).
- **Thu hồi theo lô chấp nhận trễ tối đa một chu kỳ:** nếu session bị xóa trực tiếp trong PostgreSQL từ công cụ ngoài process, kết nối đóng chậm nhất sau một chu kỳ 3 giây cộng thời gian gửi khung `4401`; hook chỉ tức thì khi việc xóa đi qua instance API đang giữ kết nối [[4]](#ref-4) [[10]](#ref-10).

**Các vấn đề xác minh được trong mã hiện tại:**

1. **`apps/api/src/app.ts` chưa đặt `trust proxy`:** Express hiện không tin proxy, trong khi Better Auth chỉ tin `X-Forwarded-For` khi header chứa đúng một địa chỉ [[1]](#ref-1) [[3]](#ref-3) [[16]](#ref-16). Nếu đứng sau load balancer nối thêm IP vào header, giới hạn đăng nhập `3 request / 10 giây` theo IP có thể gom nhiều người dùng vào cùng bucket hoặc rơi về IP mặc định, và `req.ip` của Express cũng không phản ánh client thật; repo hiện chưa có cấu hình reverse proxy ghi đè header thay vì nối thêm [[3]](#ref-3) [[16]](#ref-16).
2. **Mỗi HTTP request xác thực tốn nhiều lượt đọc DB:** cấu hình `session` không bật `cookieCache`, `requireSession` gọi `auth.api.getSession` trên mọi request, và hook `before` của `createAuth` còn gọi `internalAdapter.findSession(token)` cho cookie phiên đã ký trước khi Better Auth xử lý `getSession` [[1]](#ref-1) [[3]](#ref-3) [[8]](#ref-8). `Inferred`: một request REST đã đăng nhập tạo ít nhất hai lượt đọc bảng `session` tuần tự; đây là lý do baseline polling bão hòa pool và là đánh đổi có chủ đích để không trễ thu hồi HTTP [[4]](#ref-4) [[1]](#ref-1).
3. **`isTlsRequest` tin trực tiếp header `X-Forwarded-Proto`:** gateway chỉ kiểm header có giá trị đúng `https` (không phân biệt chữ hoa) hoặc socket có `encrypted`, không xác minh request đến từ proxy tin cậy; client gọi thẳng API có thể tự đặt header này để qua kiểm tra TLS production, còn proxy nối chuỗi `https, http` sẽ bị từ chối [[9]](#ref-9) [[4]](#ref-4). Điều kiện deploy vì vậy phải đóng port API trực tiếp và để proxy ghi đè `X-Forwarded-Proto`.
4. **`expiresAt` của kết nối WebSocket là ảnh chụp lúc upgrade:** gateway lưu `expiresAt` vào `ClientConnection` một lần, còn bộ nhớ kiểm hạn dùng đúng giá trị đó mỗi giây; trong khi Better Auth có thể gia hạn phiên theo `updateAge: DAY` bằng cách cập nhật bản ghi DB [[9]](#ref-9) [[10]](#ref-10) [[1]](#ref-1). `Inferred`: một tab Realtime mở lâu hơn thời hạn ban đầu (ví dụ hơn 7 ngày) vẫn có thể bị bộ nhớ đóng bằng `4401` dù bản ghi session trong DB đã được gia hạn hợp lệ.
5. **Không có rate limit cho bước HTTP upgrade trước `getSession`:** gateway chỉ giới hạn số kết nối mỗi tài khoản sau khi đã kiểm phiên và nâng cấp; mỗi request upgrade có `Origin` hợp lệ và cookie sẽ gọi `auth.api.getSession`, tức đi vào DB, cho dù người đó đã đủ tab hoặc lặp upgrade liên tục [[9]](#ref-9) [[14]](#ref-14). `Inferred`: một đợt reconnect dồn dập hoặc client cố ý spam upgrade tạo tải DB tỉ lệ với số lần upgrade, không phải số kết nối được chấp nhận.
6. **Ba gateway chạy ba bộ timer kiểm phiên độc lập:** Market Data, Backtest và Search đều có timer bộ nhớ 1 giây và timer DB 3 giây cùng logic, nên khi cả ba loại kết nối cùng hoạt động có thể có ba lần quét bộ nhớ mỗi giây và ba câu `SELECT` theo lô mỗi 3 giây thay vì một lần dùng chung [[9]](#ref-9) [[17]](#ref-17) [[18]](#ref-18). Chi phí vẫn là hằng số theo số client nhưng bị nhân theo số gateway đang có kết nối.
7. **Header bảo mật và cache response Auth còn hở:** `securityHeaders` mới đặt `X-Content-Type-Options`, `Referrer-Policy` và CSP chỉ có `frame-ancestors 'none'`; `Strict-Transport-Security` phải đặt ở reverse proxy, CSP đầy đủ chưa có, và theo ghi nhận rủi ro của tài liệu Security, Better Auth chỉ đặt `Cache-Control: no-store` cho `get-session` còn các response Auth khác chưa được middleware ứng dụng phủ `no-store` [[3]](#ref-3) [[19]](#ref-19). Logger API cũng chỉ redact `req.headers.cookie`, `req.headers.authorization` và `res.headers["set-cookie"]` [[20]](#ref-20).
8. **Các khoảng trống ASVS L2 được chấp nhận có chủ đích:** không có MFA, không có idle timeout, giới hạn đăng nhập chỉ theo IP nên kẻ tấn công đổi IP vẫn thử được nhiều password cho một tài khoản, cookie dùng tiền tố `__Secure-` thay vì `__Host-`, chưa có danh sách phiên để người dùng xem/kết thúc, chưa kiểm chữ ký `id_token` của Google, và khi Pwned Passwords lỗi thì password đã bị lộ nhưng không nằm trong danh sách phổ biến vẫn được chấp nhận [[4]](#ref-4) [[2]](#ref-2) [[3]](#ref-3). Đây là các rủi ro đã ghi trong quyết định mức bảo mật chứ không phải thiếu sót ngoài ý muốn, nhưng cần nhắc lại khi phỏng vấn về phạm vi bảo mật.

## 4. Câu hỏi follow-up thường gặp

**Vì sao dùng `clientMiddleware` của layout thay vì kiểm phiên trong loader hoặc trong component?**
Vì loader con chạy song song với loader cha nên kiểm phiên trong loader không chặn được loader con gọi API và nhận `401`; `clientMiddleware` chạy trước mọi loader con, còn đặt xử lý lỗi ở root để cả mở thẳng URL lẫn điều hướng trong app cho cùng một màn hình [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6).

**Vì sao không cấp token WebSocket riêng thay vì dùng lại cookie phiên?**
Cookie cùng origin tái sử dụng sẵn `HttpOnly`/`SameSite`/`Secure` và không đưa token vào URL hay bộ nhớ JS; OWASP ASVS 5.0 V4.4.3–4.4.4 đã được đọc để xác nhận dùng phiên HTTPS chuẩn không cần token riêng, đổi lại Web và API bắt buộc cùng origin qua reverse proxy [[4]](#ref-4) [[9]](#ref-9).

**Vì sao vẫn cần truy vấn DB theo lô nếu đã có hook thu hồi tức thì?**
Hook chỉ chạy khi session bị xóa qua instance API đó; session hết hạn tự nhiên hoặc bị xóa từ công cụ ngoài process không kích hoạt hook, nên truy vấn theo lô mỗi 3 giây bảo đảm mọi kết nối bị đóng trong thời hạn cưỡng chế mà chi phí không tăng theo số client [[4]](#ref-4) [[10]](#ref-10) [[11]](#ref-11).

## References

1. <a id="ref-1"></a>[auth.ts](../../../apps/api/src/configs/auth.ts)
2. <a id="ref-2"></a>[password-check.service.ts](../../../apps/api/src/services/password-check.service.ts)
3. <a id="ref-3"></a>[Security](../../architecture/23-security.md)
4. <a id="ref-4"></a>[Architectural Decisions](../../architecture/30-decisions.md)
5. <a id="ref-5"></a>[workspace-layout.tsx](../../../apps/web/app/routes/workspace-layout.tsx)
6. <a id="ref-6"></a>[root.tsx](../../../apps/web/app/root.tsx)
7. <a id="ref-7"></a>[useRevalidateOnVisible.ts](../../../apps/web/app/hooks/useRevalidateOnVisible.ts)
8. <a id="ref-8"></a>[session.middleware.ts](../../../apps/api/src/api/middlewares/session.middleware.ts)
9. <a id="ref-9"></a>[market-data.ws.ts](../../../apps/api/src/api/ws/market-data.ws.ts)
10. <a id="ref-10"></a>[ws-session.service.ts](../../../apps/api/src/services/ws-session.service.ts)
11. <a id="ref-11"></a>[session.repository.ts](../../../apps/api/src/repositories/session.repository.ts)
12. <a id="ref-12"></a>[index.ts](../../../apps/api/src/index.ts)
13. <a id="ref-13"></a>[useMarketData.ts](../../../apps/web/app/hooks/useMarketData.ts)
14. <a id="ref-14"></a>[useRealtimeWorkspace.ts](../../../apps/web/app/hooks/useRealtimeWorkspace.ts)
15. <a id="ref-15"></a>[useAuth.ts](../../../apps/web/app/hooks/useAuth.ts)
16. <a id="ref-16"></a>[app.ts](../../../apps/api/src/app.ts)
17. <a id="ref-17"></a>[backtest.ws.ts](../../../apps/api/src/api/ws/backtest.ws.ts)
18. <a id="ref-18"></a>[search.ws.ts](../../../apps/api/src/api/ws/search.ws.ts)
19. <a id="ref-19"></a>[security-headers.middleware.ts](../../../apps/api/src/api/middlewares/security-headers.middleware.ts)
20. <a id="ref-20"></a>[logger.ts](../../../apps/api/src/configs/logger.ts)
