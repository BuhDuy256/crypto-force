# Security

Đọc file này để biết tài sản và trust boundary của hệ thống được bảo vệ bằng cơ chế nào, cơ chế đặt ở đâu và còn những gap hoặc rủi ro nào.

## Drivers

Hành vi và số đo nằm trong Authentication [[1]](#ref-1), Market Data [[13]](#ref-13), Strategy Engine và Library [[15]](#ref-15) và Backtest [[16]](#ref-16). Bảng dưới chỉ nói cơ chế nào đáp ứng chúng.

| Driver                                                                                                                                                                                                          | Cơ chế đáp ứng                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in, Create account, Verify email, Reset password, Continue with Google                                                                                                                                     | Better Auth mount tại `/api/auth/*` trong API; dữ liệu trong PostgreSQL qua Drizzle adapter [[2, Tech Stack]](#ref-2)                                                                                                                                       |
| Thời hạn phiên khi bật và tắt Keep me signed in (SI-09, SI-10), thời hạn tuyệt đối (SS-05)                                                                                                                      | Cấu hình session của Better Auth; API từ chối session quá thời hạn tuyệt đối                                                                                                                                                                                |
| Giới hạn số lần Sign in, Google và gửi email (SI-06, GO-08, SEC-07); bộ đếm không mất khi khởi động lại (SEC-04)                                                                                                | Rate limiter của Better Auth, storage là bảng `rate_limit` trong PostgreSQL                                                                                                                                                                                 |
| Từ chối password phổ biến hoặc đã bị lộ (CA-14)                                                                                                                                                                 | Danh sách password phổ biến từ SecLists và lời gọi API Pwned Passwords trong `apps/api/src/services/password-check.service.ts`                                                                                                                              |
| Không lộ email đã đăng ký (CA-04, RP-03, SEC-03, SEC-09)                                                                                                                                                        | Response giống nhau; email gửi ở nền; lỗi gửi chỉ ghi log                                                                                                                                                                                                   |
| Header bảo mật (SEC-08), origin và callback (SEC-02), đích sau đăng nhập chỉ là đường dẫn nội bộ (RD-06)                                                                                                        | Header trên response của API, origin check của Better Auth, kiểm tham số `next` ở Web                                                                                                                                                                       |
| Màn chặn workspace và lỗi khi không kiểm được phiên (SS-03, SS-04, SS-07)                                                                                                                                       | Route middleware ở Web [[3, ADR-001]](#ref-3)                                                                                                                                                                                                               |
| Mức bảo mật OWASP ASVS 5.0 L1 cộng một số mục L2 cho Auth/Session                                                                                                                                               | Quyết định mức bảo mật [[3, ADR-002]](#ref-3)                                                                                                                                                                                                               |
| Từ chối mở mới kênh trực tiếp thiếu phiên, kiểm `Origin`, mã hóa `WSS` trên production và dừng cập nhật khi phiên hết hạn hoặc bị thu hồi (MK-118 đến MK-121, MK-129; mở rộng sang OWASP ASVS 5.0 V4.4.1–4.4.2) | Kiểm `Origin`, `WSS` và cookie phiên lúc HTTP upgrade `/api/market-data/ws`; thu hồi qua hook auth trong process kết hợp kiểm tra phiên theo lô (ADR-010) [[14]](#ref-14)                                                                                   |
| Không lộ chi tiết kỹ thuật upstream và loại bỏ dữ liệu trực tiếp sai định dạng (MK-39, MK-128, MK-130)                                                                                                          | Schema Zod strict cho khung vào/ra, thông điệp lỗi chung, không ghi payload upstream ra client hoặc log                                                                                                                                                     |
| Bảo vệ tài nguyên máy chủ và giới hạn số tab đồng thời trên kênh WebSocket (QA-15, MK-142)                                                                                                                      | Giới hạn số kết nối mỗi tài khoản, giới hạn số kênh subscribe, kích thước khung tối đa, tốc độ thông điệp và ngắt client chậm vượt ngưỡng đệm (ADR-011)                                                                                                     |
| Cô lập dữ liệu Strategy Library và Backtest theo tài khoản, không lộ tài nguyên của người khác (SL-28, BT-90)                                                                                                   | Mọi truy vấn đọc/sửa/xóa/hủy bắt buộc lọc `user_id = session.user.id` và trả `404` giống nhau cho ID không tồn tại hoặc thuộc tài khoản khác (ADR-016, ADR-017)                                                                                             |
| Chống SSRF khi Import from a link và giới hạn thời gian đọc trang ngoài (SE-40, SE-45, SE-46, SE-53)                                                                                                            | Phân giải DNS trước khi mở kết nối, chặn dải IP nội bộ/loopback/link-local trên mọi bước chuyển hướng, giới hạn số redirect và kích thước body (ADR-019)                                                                                                    |
| Bảo vệ khóa API trích xuất AI, chống prompt injection từ mô tả hoặc trang web công khai và kiểm chặt cấu trúc đầu ra (SE-99, SE-100, SE-101)                                                                    | Lưu `RIVER_API_KEY` ở cấu hình server (`env.ts`), bọc dữ liệu không tin cậy bằng thẻ phân tách, cắt nội dung trang tối đa 12.000 ký tự, kiểm đầu ra bằng Zod strict trước khi trả preview hoặc lưu DB và không ghi khóa hay nội dung nguồn ra log (ADR-021) |
| Giới hạn tài nguyên lưu trữ, giới hạn số nến, chống chạy song song và cô lập CPU giữa các tài khoản (SL-26, SL-27, BT-18, BT-77, BT-81, QA-04, QA-07, QA-19)                                                    | Transaction khóa advisory theo `user_id` cho giới hạn Library (ADR-016), partial unique index khóa một run thủ công đang chạy mỗi tài khoản (ADR-017), thực thi trong `worker_threads` có timeout (ADR-018)                                                 |
| Xác thực, thu hồi phiên và cô lập kênh WebSocket tiến độ Backtest (BT-12, BT-88)                                                                                                                                | Tái sử dụng bắt tay upgrade (`Origin`, `WSS`, cookie phiên), thu hồi phiên `4401` và chỉ phát sự kiện đúng `user_id` tại `/api/backtests/ws` (ADR-010, ADR-019)                                                                                             |
| Bảo vệ bản nháp trình duyệt gắn với tài khoản và xóa nháp khi Sign out (SE-48, SE-54, SE-55, SE-56, BT-24)                                                                                                      | Khóa lưu trữ trình duyệt chứa `userId` để tách nháp giữa các tài khoản trên cùng máy; Sign out cảnh báo và xóa nháp phía trình duyệt sau response thành công                                                                                                |
| Owner, expiry, bản sao Library và xóa account Search (DI-103, DI-115–DI-117) [[17]](#ref-17)                                                                                                                    | [Search security](#search-security-phase-5), query owner/hạn, khóa user và fencing. Route, WS gateway và rate limit đã triển khai Phase 5                                                                                                                                                       |
| Quan sát loop và chia tài nguyên Search (QA-08, DI-83, DI-84) [[19]](#ref-19) [[17]](#ref-17)                                                                                                                   | REST fallback, quota riêng, request bounds và permit bền                                                                                                                                                                                                    |
| API dưới tải và cách ly account khi tăng song song (QA-21, QA-22) [[19]](#ref-19)                                                                                                                               | Quota và rate limit riêng, Worker không chạy engine trong API. Đo workload QA ở Phase 5/6                                                                                                                                                                   |
| Freshness và hội tụ tab đang kết nối (QA-23, QA-25) [[19]](#ref-19)                                                                                                                                             | WS bình thường kích hoạt REST ngay. Fallback định kỳ chỉ là lớp phục hồi, không chứng minh latency QA                                                                                                                                                       |

## Thành phần

### Tài sản và trust boundary

| Tài sản hoặc boundary                                                      | Cơ chế hiện có                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Giới hạn                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trình duyệt → API (HTTP)                                                   | Cookie session, kiểm origin/callback trong Better Auth, middleware `requireSession` trên `/api/market-data/*`, `/api/strategies/*`, `/api/composites/*`, `/api/backtests/*` (triển khai ở Phase 5) kèm lọc `user_id` sở hữu, kiểm đích điều hướng ở Web, và router Search kiểm session/owner/origin/JSON/body 64 KiB. `/api/search/*` đã triển khai ở Phase 5 | Lớp chặn Web chỉ là UI; quyền truy cập và cô lập dữ liệu luôn được cưỡng chế tại API                                                                             |
| Trình duyệt ↔ API (WebSocket `/api/market-data/ws`, `/api/backtests/ws` và `/api/search/ws`) | Kiểm `Origin` khớp `BETTER_AUTH_URL`, bắt buộc `WSS` trên production, xác thực cookie phiên lúc upgrade, cưỡng chế thu hồi qua hook + kiểm phiên theo lô, validate khung Zod strict, giới hạn kết nối/kênh/kích thước/tốc độ và backpressure; `/api/search/ws` đã triển khai ở Phase 5 và chỉ gửi sự kiện của chính `userId` | Yêu cầu deploy cùng origin qua reverse proxy truyền đúng `X-Forwarded-Proto`. Registry quota Search hiện chỉ trong một process, chưa hỗ trợ nhiều instance |
| API → trang web công khai bên ngoài (Import from a link)                   | Đã triển khai trong `safe-url-fetcher.ts` (Phase 5): phân giải DNS trước kết nối, gắn kết nối tới IP đã phân giải, từ chối IP loopback/private/link-local/CGNAT/multicast (IPv4 và IPv6), kiểm lại trên từng bước redirect (tối đa 5 bước), giới hạn body 2 MB, chỉ nhận `text/*` hoặc `application/xhtml+xml`, áp timeout của preview (SE-40, SE-53, ADR-019)                                                                                                                | Văn bản trích từ trang công khai là đầu vào không tin cậy; trước khi gửi sang LLM phải cắt giới hạn độ dài và bọc thẻ phân tách (ADR-021)                                                                                        |
| API → River AI (trích xuất Strategy, thiết kế Phase 5b)                    | `RIVER_API_KEY` chỉ đọc ở `apps/api/src/configs/env.ts` (bắt buộc ở `production`, tùy chọn ở `development`/`test`), không chuyển cho Web và không ghi log; bọc dữ liệu nguồn trong `<untrusted_strategy_source>`, cắt văn bản trang tối đa 12.000 ký tự, validate response bằng Zod strict (`executableStrategyDefinitionSchema`), áp rate limit `api:preview:<userId>` (10 request/phút) và dùng chung ngân sách thời hạn chờ tạo preview (SE-40, SE-99 đến SE-101, ADR-021) | Chưa triển khai trong `apps/api`; chất lượng phòng thủ prompt injection còn phụ thuộc mô hình nền nhưng mọi định nghĩa thực thi đều bị chặn cứng tại biên Zod và chỉ chạy bốn indicator hỗ trợ (SE-37)                           |
| API → PostgreSQL                                                           | Drizzle adapter; API giữ connection string, không chuyển cho Web                                                                                                                                                                                                                                                                                                                                                                                                              | Token và credential trong DB là dữ liệu nhạy cảm; ERD không thể hiện biện pháp bảo mật của môi trường deploy                                                                                                                     |
| API → Binance (REST và WebSocket)                                          | API giữ kết nối ra ngoài, không để trình duyệt gọi Binance; kiểm dữ liệu trước khi phát ra ngoài; chỉ gửi thông điệp lỗi chung về Web                                                                                                                                                                                                                                                                                                                                         | Dữ liệu thị trường là công khai, nhưng lộ hoặc lạm dụng kênh này sẽ tiêu hết quota IP của server                                                                                                                                 |
| API → Google                                                               | OAuth redirect, kiểm state và xác định danh tính provider                                                                                                                                                                                                                                                                                                                                                                                                                     | Không đồng nhất phiên Google với phiên Crypto Force                                                                                                                                                                              |
| API → dịch vụ email                                                        | Mailer giữ credential Resend; link dùng origin cấu hình                                                                                                                                                                                                                                                                                                                                                                                                                       | Email có token; chế độ console trong development là ngoại lệ log có chủ đích                                                                                                                                                     |
| API → Pwned Passwords                                                      | Gửi prefix hash, không gửi nguyên password; timeout và fallback danh sách cục bộ                                                                                                                                                                                                                                                                                                                                                                                              | Khi dịch vụ lỗi, chỉ còn danh sách password phổ biến                                                                                                                                                                             |
| Log của API                                                                | Pino redact cookie, authorization và Set-Cookie. Log HTTP chỉ ghi nguyên path tĩnh của router ứng dụng; path dưới `/api/auth/` ghi dạng `/api/auth/{*splat}`, path khác ghi `/unmatched`, nên token trong path của link reset password không vào log. Không ghi query                                                                                                                                                                                                         | Redaction theo trường đã cấu hình, không bảo đảm che mọi chuỗi token trong log tùy ý; khi thêm `/api/market-data/ws` phải giữ nguyên nguyên tắc không log cookie và query                                                        |
| Worker → PostgreSQL                                                        | Worker có kết nối queue và DB pool riêng                                                                                                                                                                                                                                                                                                                                                                                                                                      | Worker Backtest parse payload rồi đọc snapshot theo runId và userId. Worker ghi kết quả qua repository riêng; không đọc bảng `account`/`session`/`verification` và không gửi dữ liệu ra ngoài trừ `MarketDataProvider` (ADR-018) |

Các boundary hiện có được xác định từ API bootstrap, cấu hình Auth, password-check service và logger [[4]](#ref-4).

### Cơ chế Auth trong các boundary

```mermaid
flowchart LR
    B[Trình duyệt] --> W[Web: route middleware, Auth UI]
    W -- proxy /api HTTP và WS --> A[API: Better Auth và WS Gateway]
    A --> D[(PostgreSQL: user, session, account, verification, rate_limit)]
    A --> R[Resend: gửi email]
    A --> H[Pwned Passwords API]
    A --> G[Google OAuth]
```

Web gọi API qua proxy `/api`, nên cookie thuộc cùng origin với Web; `BETTER_AUTH_URL` là origin của Web.

## Kịch bản chính

Sign in với giới hạn số lần Sign in (SI-06):

```mermaid
sequenceDiagram
    participant W as Web
    participant A as API (Better Auth)
    participant D as PostgreSQL
    W->>A: POST /api/auth/sign-in/email
    A->>D: Đọc và cập nhật bộ đếm rate_limit theo IP và endpoint
    alt Vượt giới hạn số lần Sign in (SI-06)
        A-->>W: Từ chối kèm thời gian chờ (SI-06)
    else Trong giới hạn
        A->>D: Kiểm password, rồi trạng thái xác minh
        alt Password sai
            A-->>W: Lỗi không khớp (SI-04)
        else Email chưa xác minh
            A-->>W: Lỗi cần xác minh email, không tạo session (SI-05)
        else Hợp lệ
            A->>D: Tạo session
            A-->>W: Set-Cookie (SI-11)
        end
    end
```

Reset password:

```mermaid
sequenceDiagram
    participant W as Web
    participant A as API (Better Auth)
    participant D as PostgreSQL
    participant R as Resend
    W->>A: POST /api/auth/request-password-reset
    A->>D: Lưu token nếu email có tài khoản
    A--)R: Gửi email ở nền
    A-->>W: 200, cùng body cho mọi email (RP-03)
    W->>A: POST /api/auth/reset-password
    A->>D: Kiểm token còn hiệu lực và chưa dùng (RP-04), đổi password
    A->>D: Thu hồi mọi session và token reset khác của tài khoản (RP-04, RP-06)
    A-->>W: 200
```

Bắt tay và cưỡng chế thu hồi phiên trên WebSocket Market Data (ADR-010):

```mermaid
sequenceDiagram
    participant W as Web (nhiều tab cùng phiên)
    participant G as API WS Gateway
    participant S as Better Auth và WsSessionService
    participant R as Session Repository
    participant D as PostgreSQL
    W->>G: HTTP Upgrade /api/market-data/ws kèm Origin và cookie
    G->>G: Kiểm Origin khớp BETTER_AUTH_URL (MK-119) và TLS production (MK-120)
    alt Sai Origin hoặc không mã hóa trên production
        G-->>W: HTTP 403, đóng socket (0 khung WS)
    else Kiểm phiên qua Better Auth
        G->>S: getSession với header upgrade
        S->>D: Đọc bảng session
        alt Thiếu phiên hoặc phiên hết hạn
            G-->>W: HTTP 401, đóng socket (MK-118)
        else Phiên hợp lệ
            G-->>W: Nâng cấp 101 Switching Protocols (hoặc đóng 4429 nếu vượt giới hạn tab)
        end
    end
    Note over G,D: Định kỳ kiểm phiên theo lô qua service và repository hoặc nhận hook thu hồi phiên (MK-121)
    G->>S: Kiểm hiệu lực lô sessionId đang mở
    S->>R: Đọc các bản ghi session theo danh sách id
    R->>D: SELECT id, expires_at FROM session WHERE id IN (...)
    D-->>R: Kết quả phiên còn hiệu lực
    S-->>G: Danh sách phiên bị thu hồi hoặc hết hạn
    G-->>W: Đóng mọi tab của phiên bằng mã 4401 (MK-121, MK-129)
```

## Quyết định

| Hạng mục                                                             | Quyết định                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cookie session                                                       | Thuộc tính cookie phiên (SEC-01) cấu hình trong Better Auth; thuộc tính `Secure` bật theo `NODE_ENV=production`. Thời hạn phiên khi tắt Keep me signed in (SI-10) là mặc định của Better Auth cho phiên `dontRememberMe`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Thời hạn phiên tuyệt đối                                             | Con số của thời hạn tuyệt đối (SS-05) theo mức tái xác thực tối đa cho AAL1 của NIST SP 800-63B [[5]](#ref-5); idle timeout không áp dụng [[3, ADR-002]](#ref-3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Password                                                             | Danh sách password phổ biến (CA-14) lấy các dòng đầu của `Passwords/Common-Credentials/10-million-password-list-top-10000.txt` trong SecLists [[6]](#ref-6), lưu trong `apps/api/src/services/common-passwords.ts`; code ghi commit của SecLists đã dùng. `password-check.service.ts` gọi API Pwned Passwords; khi API lỗi hoặc quá thời gian chờ, service chỉ kiểm danh sách password phổ biến và ghi log cảnh báo (CA-14)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Header bảo mật                                                       | Middleware API đặt `X-Content-Type-Options`, `Referrer-Policy` và CSP `frame-ancestors`. `get-session` được Better Auth đặt `Cache-Control: no-store`; các response Auth khác chưa được middleware ứng dụng đặt header này. `Strict-Transport-Security` đặt ở reverse proxy khi deploy. Trang Choose a new password dùng `Referrer-Policy: no-referrer` qua header HTTP hoặc thẻ `<meta name="referrer" content="no-referrer">` [[7, V3.4.5]](#ref-7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Origin và callback URL                                               | Chỉ chấp nhận request và callback URL thuộc `BETTER_AUTH_URL`. Origin check luôn bật, kể cả khi `NODE_ENV=test` (Better Auth mặc định tắt check này trong test). Link trong email luôn dùng origin của `BETTER_AUTH_URL` (SEC-02)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Đích sau đăng nhập                                                   | Web kiểm tham số `next` trước khi chuyển tiếp, theo quy tắc đích nội bộ (RD-06), để `next` không thành open redirect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Email chưa xác minh                                                  | API kiểm password trước, trạng thái xác minh sau, để password sai luôn trả lỗi không khớp (SI-04, SI-05)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Link xác minh khi đang có phiên tài khoản khác                       | Không tạo session mới cho tài khoản vừa xác minh; giữ session hiện tại (SS-06)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Google                                                               | Request bắt đầu Continue with Google (`/api/auth/sign-in/social`) dùng cùng giới hạn với `/api/auth/sign-in/email` nhưng bộ đếm riêng (GO-08). Cấu hình provider dùng `prompt: 'select_account'` để mở lựa chọn tài khoản (GO-06). Callback chỉ tạo session khi tham số `state` khớp với request đã bắt đầu ở cùng trình duyệt [[8, §10.12]](#ref-8); thiếu hoặc không khớp thì không tạo session và không liên kết tài khoản (GO-04). Luồng Google dùng redirect, không dùng popup hay `postMessage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sign out                                                             | Web gọi `POST /api/auth/sign-out`; Better Auth xóa session trong database và xóa cookie; sau đó Web xóa cache dữ liệu của tài khoản (SS-01). Request thất bại thì Web giữ trạng thái đăng nhập (SS-02)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Màn hình workspace                                                   | Màn chặn chỉ là lớp hiển thị; API tự kiểm session ở mọi endpoint REST và kênh WebSocket cần đăng nhập                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Lấy IP cho rate limit                                                | Better Auth lấy IP từ `X-Forwarded-For` và chỉ tin header có đúng một địa chỉ. Ở development và test, Better Auth dùng `127.0.0.1` khi không có header                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Email trong development                                              | Khi không có `RESEND_API_KEY` và `EMAIL_FROM`, API in nội dung email ra console bằng `console`, không qua `pino` (SEC-06). Đây là ngoại lệ có chủ đích với quy tắc không log token [[9, Backend: responsibilities]](#ref-9). API kiểm hai biến này lúc khởi động ở `NODE_ENV=production` (SEC-06)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Xác thực, `Origin` và `WSS` của WebSocket                            | Tái sử dụng cookie phiên Better Auth cùng origin lúc HTTP upgrade; đã đọc nguyên văn OWASP ASVS 5.0 V4.4.3–4.4.4 ngày 2026-11-23 xác nhận dùng phiên HTTPS chuẩn không phát sinh yêu cầu tạo token WebSocket riêng. Luôn kiểm header `Origin` khớp chính xác `BETTER_AUTH_URL` kể cả khi `NODE_ENV=test` (MK-119, V4.4.2). Trên `NODE_ENV=production`, yêu cầu kết nối mã hóa `WSS` thông qua kiểm tra giao thức từ reverse proxy (`X-Forwarded-Proto: https`, MK-120, V4.4.1) [[3, ADR-010]](#ref-3) [[14]](#ref-14)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Cưỡng chế thu hồi phiên trên WebSocket                               | Kết hợp hai lớp: (1) hook `databaseHooks.session.delete.after` trong `createAuth` đóng ngay kết nối WebSocket thuộc phiên bị thu hồi trên cùng instance; (2) `WsSessionService` kiểm mốc `expiresAt` trong bộ nhớ mỗi **1 giây** (chi phí CPU không đáng kể, không chạm DB, đóng ngay phiên hết hạn tự nhiên trước hạn MK-121) và gọi `SessionRepository` chạy một truy vấn đọc theo lô lên bảng `session` mỗi **3 giây** cho toàn bộ `sessionId` đang mở (ngắn hơn thời hạn cưỡng chế MK-121 để chừa biên 2 giây cho truy vấn DB và khung đóng `4401`; cố định tối đa 1 truy vấn nhẹ mỗi 3 giây thay vì tăng theo số client) [[3, ADR-010]](#ref-3)                                                                                                                                                                                                                                                                                                                                                         |
| Bảo vệ tài nguyên WebSocket                                          | Áp đặt năm ngưỡng cấu hình được (product owner duyệt ngày 2026-11-23): (1) giới hạn kết nối mỗi tài khoản theo quy tắc giới hạn số tab đồng thời (MK-142, cấu hình qua `WS_MAX_CONNECTIONS_PER_USER`, trả `error` `CONNECTION_LIMIT_EXCEEDED` và đóng `4429`, không ngắt tab cũ; tách khỏi bài đo tải bằng tài khoản riêng hoặc cấu hình môi trường test); (2) tối đa **10 kênh subscribe mỗi kết nối** (chừa biên lúc đổi kênh trên 4 chart cộng sidebar mà chặn đăng ký dư thừa); (3) kích thước khung tối đa **4 KB** (`maxPayload: 4096`; khung subscribe JSON nhỏ hơn 200 byte, chặn khung lớn gây tốn RAM); (4) tốc độ tối đa **20 thông điệp mỗi 10 giây mỗi kết nối** (đủ cho thao tác đổi nhanh liên tiếp của người dùng mà chặn spam `subscribe`/`unsubscribe`, vượt ngưỡng trả `RATE_LIMITED` và đóng `4429`); (5) ngắt client chậm bằng mã `4008` khi `bufferedAmount` vượt **64 KB** (chặn phình RAM server và buộc client đồng bộ bù nến qua REST thay vì rơi nến đóng) [[3, ADR-011]](#ref-3) |
| Phân quyền sở hữu và giới hạn tài nguyên Strategy/Backtest (Phase 4) | Mọi truy vấn đọc/sửa/xóa/hủy đều lọc theo `(id, user_id)` từ cookie phiên đã xác thực, không nhận `userId` từ body hay query; ID không tồn tại và ID của người khác trả cùng mã `404` để chống dò ID (SL-28, BT-90). Áp giới hạn số item trong Library (SL-26) bằng advisory lock theo tài khoản (ADR-016), giới hạn 1 run thủ công đang chạy mỗi tài khoản bằng partial unique index (BT-18, ADR-017) và giới hạn số nến mỗi run (BT-77) cùng thời hạn chạy tối đa trong `worker_threads` (BT-81, ADR-018)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Chống SSRF cho Import from a link (Phase 4)                          | Khi `POST /api/strategies/preview` nhận `inputMode: "url"`, API chỉ chấp nhận scheme `http:`/`https:`, phân giải DNS trước khi kết nối, từ chối mọi IP thuộc `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, `::1`, `fc00::/7`, `fe80::/10` và địa chỉ multicast/unspecified; tắt auto-redirect, tự theo tối đa **5 bước chuyển hướng** và kiểm tra lại DNS/IP ở từng bước (agent đề xuất theo ủy quyền của product owner: đủ cho chuỗi rút gọn URL thông thường mà chặn vòng lặp redirect); giới hạn body tải về tối đa **2 MB** (agent đề xuất theo ủy quyền của product owner: đủ đọc trang bài viết chữ mà chặn tải file nhị phân gây tốn RAM) và tổng thời gian theo thời hạn chờ tạo preview (SE-40, SE-53, ADR-019)                                                                                                                                                                                                                                |
| Rate limit thao tác ghi và tạo preview (Phase 4)                     | Áp rate limit theo `userId` cho `POST /api/strategies/preview` (đề xuất **10 request mỗi phút mỗi tài khoản**, agent đề xuất theo ủy quyền của product owner để chặn lạm dụng server fetch trang ngoài) và `POST /api/backtests` (đề xuất **10 request mỗi phút mỗi tài khoản**, agent đề xuất theo ủy quyền của product owner để chống vòng lặp tạo-rồi-hủy liên tục gây tải hàng đợi); vượt ngưỡng trả `429 RATE_LIMITED` kèm `X-Retry-After`. Lưu bộ đếm trong bảng `rate_limit` với tiền tố khóa riêng (`api:preview:<userId>`, `api:backtest:<userId>`) tách khỏi khóa của Better Auth để không mất khi khởi động lại (SEC-04)                                                                                                                                                                                                                                                                                                                                                                          |

## Search security (Phase 5)

Phần này đáp ứng quyền sở hữu, expiry và xóa account (DI-115–DI-117) [[17]](#ref-17).
Route Search, WebSocket gateway, rate limit và Worker handler đã có trong Phase 5.
Schema, transaction và wire format thuộc Database và API, không được định nghĩa lại ở đây [[11]](#ref-11) [[12]](#ref-12).
Agent chốt các biện pháp kỹ thuật dưới đây theo ủy quyền của product owner ngày 2026-12-03.
Các giới hạn vận hành có lý do riêng, không thay stop budget hoặc lịch retry của Discovery.
Report hội tụ Phase 5 hiện failed; phần bảo vệ dưới đây không kèm bằng chứng đạt target tải [[20]](#ref-20).

### Quyền đọc, ghi và tải xuống

API xác thực cookie trước validation và truy vấn dữ liệu Search.
Owner luôn lấy từ session đã xác thực, không lấy từ body, query, cursor hoặc bus.
Mọi đường đọc lọc `(user_id, session_id)` và thời hạn ngay tại snapshot đọc.
Candidate và attempt còn phải thuộc session trong path.
Notification, detail bundle, audit, candle download, Save và Re-test dùng cùng nguyên tắc.
ID thiếu, ID khác owner và ID hết hạn trả cùng `404 SEARCH_UNAVAILABLE`.
Không trả currentSession, input mode, version hoặc digest trước kiểm quyền.
Hết hạn đọc có hiệu lực trước cleanup vật lý.
Paused quá hạn chuyển Failed trong transaction lifecycle trước khi đọc, rồi áp retention của trạng thái cuối [[11]](#ref-11).

Start, Retry, control, Save và đánh dấu notification đã đọc là mutation cùng origin.
API yêu cầu Origin khớp chính xác origin cấu hình, không chấp nhận Origin thiếu hoặc `null`.
JSON mutation yêu cầu `Content-Type: application/json`, shared Zod strict và cookie session.
Không bật credentialed CORS cho origin ngoài cấu hình.
Các bước kiểm này thuộc router Search, không giả định Better Auth bảo vệ route ứng dụng tự động.
Control kiểm revision và deadline dưới khóa phiên. Save/Retry kiểm lại quyền và hạn trong transaction ghi.
Idempotency key và preflight digest không phải credential hoặc bằng chứng quyền sở hữu [[12]](#ref-12).

Response Search đặt `Cache-Control: private, no-store`, kể cả lỗi có currentSession và download.
Download chỉ trả snapshot ready đã giữ, không tải nến mới từ provider để thay thế.
Filename attachment do server tạo từ ID, không dùng tên candidate do client gửi.
Stream kiểm quyền trước header đầu tiên. Trước mỗi chunk, stream kiểm expiresAt đã biết và dừng ngay khi tới hạn.
Kiểm DB định kỳ riêng để phát hiện thu hồi phiên hoặc account bị xóa.
Stream không gửi byte mới sau khi phát hiện mất quyền. Byte client đã nhận không thể bị thu hồi.
Tải theo chunk với backpressure, không ghép cả snapshot vào RAM.

Save đọc definition bền rồi tạo item/version Library bằng cơ chế quota và tên hiện có.
Không nhận definition từ client. Không tạo FK Library tới Search.
Cleanup Search không xóa bản sao Library còn quyền sở hữu (DI-103) [[17]](#ref-17).
Re-test chỉ trả input cho draft. Việc tạo manual run vẫn qua validation và giới hạn Backtest.
Library match phải cùng owner, tên snapshot và canonical executable definition trong cùng snapshot đọc [[12]](#ref-12).

### WebSocket, thu hồi phiên và fallback

Search dùng kênh riêng `/api/search/ws` và quota riêng theo account.
Upgrade kiểm Origin, WSS production và Better Auth cookie như boundary Backtest đã có [[18]](#ref-18).
Gateway Search dự kiến dùng hook thu hồi và kiểm session theo lô trong cơ chế Auth hiện có.
Mỗi lần gửi phải kiểm owner và expiry hiện tại. Bus payload không cấp quyền gửi.
Nếu không kiểm được session hoặc quyền đọc, gateway không phát dữ liệu và đóng kết nối để đồng bộ lại.
Thu hồi cookie session đóng `4401`, vượt quota đóng `4429`, client chậm đóng `4008`.
Sign out thu hồi socket và quyền điều khiển, không dừng Search của account (DI-86) [[17]](#ref-17).

Agent chốt các giá trị sau theo ủy quyền. Đây là mặc định cấu hình được, cần đo lại khi triển khai nhiều API instance.

| Kiểm soát       | Giá trị và lý do                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST fallback   | Tab đang hiển thị đọc active/detail bundle và notifications mỗi 5 giây, kể cả socket còn sống. Chu kỳ chừa biên xử lý trong ngân sách quan sát loop (QA-08). Tab ẩn dừng polling và đồng bộ ngay khi focus [[19]](#ref-19) |
| Gom lượt đọc    | Mỗi tab chỉ có một lượt resync đang chạy. Hint mới đánh dấu cần đọc tiếp. Fallback gộp với lượt đang chạy để tránh bão request                                                                                             |
| Quota socket    | `WS_SEARCH_MAX_CONNECTIONS_PER_USER` mặc định 5. Cho phép nhiều tab Discovery và giới hạn bộ nhớ độc lập với Market Data/Backtest                                                                                          |
| Khung và tốc độ | Max payload 4096 byte, tối đa 20 frame mỗi 10 giây mỗi socket. Search không nhận subscribe tùy ý. Các ngưỡng giữ thao tác ping nhỏ và chặn frame lớn hoặc spam                                                             |
| Backpressure    | Đóng khi bufferedAmount vượt 65536 byte. Event chỉ là hint, nên REST khôi phục dữ liệu mà không giữ hàng đợi vô hạn                                                                                                        |
| Stream          | Mỗi account tối đa 2 candle download đồng thời. Kiểm expiry trước từng chunk, kiểm DB thu hồi mỗi giây giữa các chunk. Giới hạn chặn mở nhiều stream và giữ biên phát hiện thu hồi                                         |

Thiết kế yêu cầu quota socket và stream phải đếm nguyên tử trên mọi API instance đang phục vụ account.
Phase 5 chỉ triển khai `createSearchConnectionRegistry` bằng `Map` trong process API, nên quota chỉ đúng khi có một instance.
Nhiều process cần adapter registry dùng chung trước khi mở rộng deploy; hiện chưa có adapter đó [[21]](#ref-21).
Không tuyên bố quota account đã được bảo vệ khi chạy nhiều instance API.
Khi có adapter dùng chung lỗi, hệ thống phải từ chối upgrade/download mới thay vì bỏ qua quota.
Đóng kết nối hoặc stream giải phóng slot đúng một lần trong process sở hữu registry.
Freshness và hội tụ tab đang kết nối dùng đường WS và REST ngay sau hint (QA-23, QA-25) [[19]](#ref-19).
Nhịp fallback không chứng minh ngân sách freshness. Nó phát hiện hint mất mà socket vẫn còn sống.
Report hội tụ Phase 5 hiện failed, nên chưa có bằng chứng đạt freshness hoặc hội tụ dưới tải [[20]](#ref-20).
Nếu fallback lỗi, UI hiển thị dữ liệu cũ và khóa control.

### Giới hạn request và log

Agent chốt các giới hạn dưới đây theo ủy quyền để chặn thao tác lặp và payload lớn.
Các giới hạn theo account dùng bộ đếm bền `rate_limit`, tiền tố `api:search:<group>:<userId>`.
`search-rate-limit.service.ts` áp bốn nhóm preflight/start/mutation/read với cùng cửa sổ 60 giây [[22]](#ref-22).
Router Search đặt `searchSession`, `searchOwner`, `searchOrigin`, rate limit bucket và `json({ limit: '64kb' })` theo thứ tự trước controller.
Transaction khóa hoặc upsert nguyên tử bộ đếm để nhiều API instance không cùng vượt giới hạn.
Request bị giới hạn trả `429 RATE_LIMITED`, Retry-After và retryAfterSeconds như contract API.
Cursor có chữ ký HMAC-SHA256 từ HKDF của `BETTER_AUTH_SECRET`; sửa owner, route, filter, revision hoặc chữ ký trả `INVALID_CURSOR` [[23]](#ref-23).

| Nhóm request     | Giới hạn và lý do                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Preflight        | 10 request/phút/account. Tính miền có chi phí CPU, không cần chạy theo mỗi phím gõ                                                |
| Start và Retry   | Chung 10 request/phút/account, gồm request trùng key. Chặn vòng tạo-dừng và tombstone tăng nhanh, vẫn cho phép retry mạng hữu hạn |
| Mutation còn lại | Chung 60 request/phút/account. Cho phép control nhiều tab và Save, chặn vòng lặp ghi                                              |
| Đọc              | Chung 300 request/phút/account. Đủ fallback của nhiều tab cùng paging, chặn vòng resync liên tục                                  |
| JSON body        | Tối đa 64 KiB và strict schema. Cấu hình Search chỉ gồm grid hữu hạn, không có định nghĩa executable hoặc candle từ browser       |
| Cursor           | Tối đa 2048 byte, ký và ràng buộc owner/route/filter/revision. Chặn token quá lớn trước decode                                    |
| Trang            | Theo page bounds trong API. Attempt có trang riêng, không nhúng toàn bộ lịch sử recovery vào candidate                            |

Không đưa cookie, token, cursor, body, definition, candle, rules hoặc lỗi SQL/provider thô vào log.
Log Search dùng allowlist: request ID, session/candidate ID, mã lỗi an toàn, trạng thái, revision, thời lượng và số lượng.
Không ghi URL tải xuống đầy đủ hoặc query. Dùng route template cho HTTP log.
Failure trả client lấy mã và message miền đã chuẩn hóa. Stack chỉ đi qua cơ chế log nội bộ đã redact.
Theo dõi lần từ chối quyền, rate limit, permit cách ly, cleanup trễ và resync lỗi bằng counter không chứa nội dung người dùng.

### Worker và xóa account

Queue và bus là tín hiệu không tin cậy. Worker parse strict envelope trước khi đọc repository.
Worker đối chiếu dispatch, owner, session, candidate, attempt token và coordinator epoch từ DB.
Không tin cấu hình, metrics, userId hoặc quyền thực thi chỉ vì chúng có trong message.
Definition và input chỉ lấy từ snapshot/ledger bất biến. Version và digest phải khớp trước thực thi.
Completion kiểm finite metrics, token, fence và deadline trước ghi, rồi acceptance kiểm lại stop boundary [[11]](#ref-11).
Worker chỉ cần bảng Search, queue và dữ liệu input, không cần đọc credential Auth hoặc gửi dữ liệu ra URL do candidate chỉ định.
Engine không I/O. Snapshot loader chỉ dùng MarketDataProvider đã cấu hình phía server.
Permit vật lý chỉ được trả khi có proof thread/process dừng, không chỉ vì lease hết.

Transaction xóa account khóa user độc quyền trước session, fence công việc và hủy dispatch.
Các đường ghi Search khóa user trước session, nên không commit dữ liệu mới sau cascade xóa account.
Permit chưa có proof được cách ly và bỏ liên kết account trước cascade, như schema quy định [[11]](#ref-11).
Gateway đóng socket, ngắt download và loại notification của account bị xóa.
Dispatcher kiểm owner tồn tại và quyền notification trước gửi, không tái tạo hàng từ payload queue cũ.
Job cũ gặp owner/session thiếu kết thúc mà không ghi kết quả hoặc thông báo (DI-117) [[17]](#ref-17).
Quy trình xác nhận xóa account thuộc tính năng quản lý account, chưa được thiết kế này triển khai.

## Rủi ro

- Yêu cầu không cache mọi response Auth (SEC-08) chưa được bao phủ đầy đủ trong code: `security-headers.middleware.ts` chỉ đặt các header chung, còn Better Auth đặt `no-store` cho `get-session`. Cần bổ sung bảo vệ các response Auth còn lại trước khi kết luận đáp ứng đầy đủ yêu cầu này [[10]](#ref-10).
- Xóa session trong database lỗi khi Sign out: Better Auth chỉ ghi log, vẫn xóa cookie và trả thành công. Token đã bị sao chép vẫn dùng được tới khi session hết hạn. Rủi ro chỉ xảy ra khi đồng thời mất token và database lỗi; xử lý phải can thiệp vào luồng nội bộ của Better Auth [[3, ADR-002]](#ref-3).
- Giới hạn Sign in tính theo IP: kẻ tấn công đổi IP liên tục vẫn thử được nhiều password cho một tài khoản [[3, ADR-002]](#ref-3).
- Ràng buộc deploy của giới hạn theo IP (SEC-05) và kiểm `WSS` (MK-120): API chỉ nhận request qua reverse proxy, và proxy phải ghi đè (không nối thêm) `X-Forwarded-For` cùng `X-Forwarded-Proto`. Client gọi thẳng API có thể giả mạo các header này.
- Giới hạn theo IP không ngăn gửi nhiều email vào hộp thư của một người từ nhiều IP, và không bảo vệ quota của Resend. Giới hạn bổ sung trước khi deploy public gồm giới hạn theo địa chỉ email, giới hạn tổng số email mỗi ngày và dọn tài khoản chưa xác minh (SEC-10).
- Password đã bị lộ nhưng không nằm trong danh sách password phổ biến được chấp nhận trong lúc API Pwned Passwords lỗi (CA-14).
- Các cơ chế bảo mật WebSocket (quyết định ADR-010, ADR-011) và giới hạn số tab đồng thời (MK-142) đã được triển khai và kiểm chứng bằng integration test (`ws-gateway.test.ts`), E2E (`websocket-live.spec.ts`) và mutation gate (`ws-mutations.mjs`), dựa trên các mục OWASP ASVS 5.0 V4.4 đọc nguyên văn ngày 2026-11-23 [[14]](#ref-14).
- Ngưỡng tốc độ thông điệp và số kết nối WebSocket nằm trong bộ nhớ process API; khi chạy nhiều instance API sau này, bộ đếm này không dùng chung giữa các instance.
- Registry quota Search cũng nằm trong bộ nhớ một process. Với nhiều API instance, cùng một account có thể vượt quota kết nối hoặc download; chưa có adapter dùng chung [[21]](#ref-21).
- Route Search, owner/expiry và expiry trước cleanup đã được kiểm bằng Playwright trên database Discovery riêng [[24]](#ref-24). Report hội tụ Phase 5 hiện failed, nên chưa có bằng chứng đạt target freshness, hội tụ hoặc phục hồi dưới tải [[20]](#ref-20).
- Các biện pháp phân quyền Strategy/Backtest, chống SSRF cho Import URL và kênh `/api/backtests/ws` (ADR-016 đến ADR-019) đã được triển khai và kiểm chứng bằng integration test và Playwright E2E ở Phase 5; riêng lớp bảo vệ boundary `API → River AI` (ADR-021) là thiết kế Phase 5b, chưa có trong code cho tới khi hoàn tất Phase 5b.

ERD và cơ chế persistence nằm trong Database [[11]](#ref-11); contract endpoint và WebSocket nằm trong API Contracts [[12]](#ref-12). Các hook kiểm password, thời hạn, origin và cấu hình rate limiter được định nghĩa tại `apps/api/src/configs/auth.ts`; gửi email qua `services/auth-email.service.ts` và `services/mailer.ts`.

## References

1. <a id="ref-1"></a>[Authentication](../UCs/authentication.md)
2. <a id="ref-2"></a>[Project: Crypto Force](../../AGENTS.md)
3. <a id="ref-3"></a>[Architectural Decisions](30-decisions.md)
4. <a id="ref-4"></a>[API bootstrap](../../apps/api/src/index.ts), [Auth config](../../apps/api/src/configs/auth.ts), [Password check service](../../apps/api/src/services/password-check.service.ts) và [API logger](../../apps/api/src/configs/logger.ts)
5. <a id="ref-5"></a>[NIST SP 800-63B: Digital Identity Guidelines, Authentication and Lifecycle Management](https://pages.nist.gov/800-63-3/sp800-63b.html)
6. <a id="ref-6"></a>[SecLists](https://github.com/danielmiessler/SecLists)
7. <a id="ref-7"></a>OWASP ASVS 5.0, V3 Web Frontend Security. <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x12-V3-Web-Frontend-Security.md>
8. <a id="ref-8"></a>[RFC 6749: The OAuth 2.0 Authorization Framework](https://www.rfc-editor.org/rfc/rfc6749)
9. <a id="ref-9"></a>[Coding Guidelines](../conventions/code.md)
10. <a id="ref-10"></a>[Security headers middleware](../../apps/api/src/api/middlewares/security-headers.middleware.ts); handler session của Better Auth cài trong workspace tại `apps/api/node_modules/better-auth/dist/api/routes/session.mjs`.
11. <a id="ref-11"></a>[Data Model & Persistence](21-database.md)
12. <a id="ref-12"></a>[API & Realtime Communication Contracts](22-api-endpoints.md)
13. <a id="ref-13"></a>[Market Data](../UCs/market-data.md)
14. <a id="ref-14"></a>OWASP ASVS 5.0, V4 API and Web Service (V4.4 WebSocket), đọc nguyên văn file `0x13-V4-API-and-Web-Service.md` ngày 2026-11-23. <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x13-V4-API-and-Web-Service.md>
15. <a id="ref-15"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
16. <a id="ref-16"></a>[Backtest](../UCs/backtest.md)
17. <a id="ref-17"></a>[Discovery](../UCs/discovery.md)
18. <a id="ref-18"></a>[Backtest WS gateway](../../apps/api/src/api/ws/backtest.ws.ts)
19. <a id="ref-19"></a>[Quality Attributes](../UCs/quality-attributes.md)
20. <a id="ref-20"></a>[Phase 5 convergence summary](../testing/evidence/discovery/phase-5-convergence/summary.json)
21. <a id="ref-21"></a>[Search connection registry](../../apps/api/src/services/search-connection-registry.ts)
22. <a id="ref-22"></a>[Search rate limit service](../../apps/api/src/services/search-rate-limit.service.ts) và [Search routes](../../apps/api/src/api/routes/search.route.ts)
23. <a id="ref-23"></a>[Search cursor codec](../../apps/api/src/services/search-cursor.ts)
24. <a id="ref-24"></a>[Discovery access spec](../../apps/web/e2e/discovery/search-access.spec.ts)
