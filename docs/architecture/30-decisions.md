# Architectural Decisions

Đọc file này để biết danh sách Architectural Decision Record và lý do chọn từng quyết định.

## ADR-001: Chặn màn hình workspace bằng route middleware ở web

**Status:** Accepted (2026-11-16)

### Bối cảnh

Mọi màn hình workspace chỉ mở được khi có phiên. Khi không có phiên, màn hình hiện lời mời đăng nhập ngay tại URL đó, và đăng nhập xong thì quay lại đúng màn hình [[1, Phiên và Sign out]](#ref-1). Lớp chặn này chỉ phục vụ hiển thị; API vẫn tự kiểm phiên ở từng request [[2]](#ref-2).

Web chạy ở chế độ SPA, nên phiên được kiểm ở trình duyệt bằng `GET /api/auth/get-session`. Loader của từng màn hình không được chạy khi chưa có phiên, vì nó sẽ gọi API và nhận lỗi 401 hàng loạt.

### Quyết định

- Các màn hình workspace nằm dưới một layout route chung. Layout này khai báo `clientMiddleware`, chạy trước mọi loader con.
- Middleware gọi `get-session`:
  - không có phiên thì ném `data(null, { status: 401 })`;
  - không gọi được (mất mạng, API lỗi) thì ném status 503;
  - có phiên thì đưa phiên vào router context để loader dùng lại, không gọi `get-session` lần nữa.
- `ErrorBoundary` của root hiển thị theo status: 401 là màn chặn đăng nhập, 503 là lỗi tải kèm nút thử lại. Layout không có `ErrorBoundary` riêng.
- Khi tab hiện lại (`visibilitychange`), layout chạy lại loader, nên phiên kết thúc ở tab khác sẽ hiện màn chặn ngay tại URL hiện tại.

### Lý do

Middleware chặn được loader con trong cả hai trường hợp: mở thẳng URL và điều hướng trong app. Kiểm phiên trong component (hoặc trong loader của layout) không làm được điều này, vì loader con chạy song song với loader cha.

Màn chặn đặt ở root vì spike trên React Router 8.5.1 cho thấy lỗi từ middleware rơi vào boundary khác nhau. Khi mở thẳng URL, lỗi rơi vào boundary của root. Khi điều hướng trong app, lỗi rơi vào boundary của layout. Xử lý ở root cho cùng một kết quả trong cả hai trường hợp.

### Hệ quả

- Màn hình workspace mới chỉ cần thêm route vào layout; không tự kiểm phiên.
- Màn chặn hiện toàn trang, không có App header. Điều này khớp với yêu cầu, vì khi chưa đăng nhập thì không có gì để hiện trong header.
- Status khác 401 và 503 từ loader con vẫn rơi vào phần hiển thị lỗi chung của root.
- Nếu sau này bật SSR, phải xét lại quyết định này, vì middleware phía server chạy theo cách khác.

## ADR-002: Mức bảo mật Authentication theo OWASP ASVS 5.0 L1 cộng một số mục L2

**Status:** Accepted (2026-11-16)

### Bối cảnh

Crypto Force chỉ mô phỏng: không giữ tiền, không kết nối sàn và không đặt lệnh [[3]](#ref-3). Tài khoản chỉ bảo vệ dữ liệu nghiên cứu của người dùng, như strategy và kết quả backtest. Cần một mức chuẩn để quyết định yêu cầu bảo mật nào của Authentication và Session là bắt buộc, yêu cầu nào là rủi ro chấp nhận.

### Quyết định

- Nền là ASVS 5.0 L1 cho các chương V6 Authentication, V7 Session Management và các mục 3.3, 3.4, 3.5, 3.7 của V3 Web Frontend Security [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6).
- Thêm các mục L2 làm được bằng config, một middleware hoặc một hook nhỏ:
  - thời hạn phiên tuyệt đối 30 ngày (7.3.2), và ghi rõ thời hạn phiên cùng số phiên đồng thời (7.1.1, 7.1.2);
  - kiểm password đã bị lộ khi đăng ký và đặt password mới (6.2.12);
  - header `X-Content-Type-Options`, `Referrer-Policy`, CSP `frame-ancestors` (3.4.4–3.4.6);
  - nút Sign out trên mọi màn hình đã đăng nhập (7.4.4).
- Hành vi cụ thể ghi trong Security [[2]](#ref-2).

### Rủi ro chấp nhận

| Rủi ro                                                                                                             | Mục ASVS           | Lý do chấp nhận                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Không có MFA                                                                                                       | 6.3.3 (L2)         | Mất tài khoản không gây thiệt hại tài chính                                                                                                                                                                          |
| Giới hạn đăng nhập chỉ theo IP; kẻ tấn công đổi IP liên tục vẫn thử được nhiều password cho một tài khoản          | 6.3.1              | Giới hạn theo tài khoản cho phép người khác cố ý khóa tài khoản của người dùng                                                                                                                                       |
| Không có idle timeout                                                                                              | 7.3.1 (L2)         | Đã có thời hạn tuyệt đối và Sign out                                                                                                                                                                                 |
| Phần mềm quét email mở link xác minh trước người dùng thì phiên được tạo trên máy quét, người dùng phải tự Sign in | 3.5.3, 7.6.2 (L2)  | Link xác minh là GET; đổi sang bước xác nhận bằng POST tốn công hơn lợi ích ở mức này                                                                                                                                |
| Xóa session ở DB lỗi khi Sign out thì token đã bị sao chép còn dùng được tới khi hết hạn                           | 7.4.1              | Phải đồng thời mất token và DB lỗi; xử lý phải can thiệp vào luồng nội bộ của Better Auth                                                                                                                            |
| Không chặn password chứa từ theo ngữ cảnh (tên sản phẩm, email)                                                    | 6.1.2, 6.2.11 (L2) | Đã chặn password phổ biến và password đã bị lộ                                                                                                                                                                       |
| Cookie dùng tiền tố `__Secure-`, không phải `__Host-`                                                              | 3.3.3 (L2)         | `__Secure-` đạt L1                                                                                                                                                                                                   |
| Chưa có CSP đầy đủ                                                                                                 | 3.4.3 (L2)         | Làm riêng khi rà bảo mật toàn app                                                                                                                                                                                    |
| Không báo cho người dùng khi đăng nhập đáng ngờ hoặc khi password đổi                                              | 6.3.5, 6.3.7 (L3)  | Ngoài mức đã chọn                                                                                                                                                                                                    |
| Thời gian phản hồi có thể khác nhau giữa email đã và chưa đăng ký                                                  | 6.3.8 (L3)         | Nội dung và status đã giống nhau                                                                                                                                                                                     |
| Chưa có xem và kết thúc từng phiên, xác thực lại trước khi đổi email                                               | 7.5.1, 7.5.2 (L2)  | Thuộc Settings, quyết ở increment đó                                                                                                                                                                                 |
| Không kiểm chữ ký id_token của Google trong luồng authorization code                                               | 6.8.2 (L2)         | Token được nhận trực tiếp từ token endpoint của Google qua TLS; OpenID Connect cho phép dùng xác thực TLS thay cho kiểm chữ ký trong trường hợp này [[7, §3.1.3.7]](#ref-7). Đây là hành vi mặc định của Better Auth |

### Hệ quả

- Mỗi mục L1 và L2 đã chọn phải có test trước khi phát hành.
- Kiểm password đã bị lộ gọi API bên ngoài khi Create account và Reset password.
- Phải nâng lên L2 đầy đủ nếu sau này lưu API key của sàn hoặc đặt lệnh thật.

## ADR-003: Đặt adapter dữ liệu thị trường trong layer `providers/` của API

**Status:** Accepted (2026-11-20)

### Bối cảnh

Backend chỉ được gọi Binance qua `MarketDataProvider`; frontend không gọi Binance [[9, Shared và Engine]](#ref-9). Thêm provider thứ hai không được làm thay đổi frontend (QA-09) [[11, Modifiability]](#ref-11). `apps/api` đã có layer Route, Controller, Service, Repository, Mapper nhưng chưa có nơi cho đầu ra tới API bên ngoài. Worker chưa cần dữ liệu thị trường.

### Phương án đã xét

| Phương án                                                        | Dễ hơn                                                                                         | Khó hơn                                                                                                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Folder `providers/` trong `apps/api`, interface đặt cùng adapter | Một chỗ để đọc interface và adapter; ranh giới import viết được bằng ESLint như các layer khác | Worker không dùng lại được; rule ESLint phải chặn Service import file adapter theo tên file, vì interface và adapter cùng folder |
| Interface do `services/` sở hữu, adapter ở `providers/`          | Đúng nguyên tắc dependency inversion                                                           | Thêm một bước nhảy khi đọc code, khi chỉ có một service và một provider                                                          |
| Interface và adapter trong một package mới                       | API và Worker dùng chung                                                                       | Tạo package khi chưa có bên dùng thứ hai, trái quy tắc không tạo abstraction trước nhu cầu [[9, Dependency rules]](#ref-9)       |

### Quyết định

- Tạo `apps/api/src/providers/market-data/` gồm interface `MarketDataProvider`, kiểu domain và adapter Binance.
- Adapter chuẩn hóa dữ liệu provider sang kiểu domain. Kiểu dữ liệu của Binance không ra khỏi adapter.
- Service chỉ import file interface, không import file adapter. Route và Controller không import `providers/`. `providers/` không import Express, `api/`, `services/`, `repositories/`, `database/`. Rule ESLint được thêm cùng lúc với folder.
- `index.ts` tạo adapter từ cấu hình và truyền qua `AppDependencies`, `ApiRouterDependencies` tới service. Integration test truyền provider giả lập theo cùng đường.

### Lý do

Folder `providers/` có interface cùng adapter tách Binance khỏi service bằng ít thành phần nhất. Composition root hiện có đã truyền dependency qua tham số, nên không cần thư viện DI. Provider giả lập kiểm được ranh giới mà không cần provider thật thứ hai.

### Hệ quả

- Đổi provider chỉ thay adapter và lựa chọn trong composition root [[10, Provider và cách thay thế]](#ref-10).
- Thêm một rule `no-restricted-imports` cho `providers/` trong `eslint.config.js`.
- Xét lại khi Worker cần dữ liệu thị trường, chẳng hạn cho backtest: chuyển interface và kiểu domain sang package có public API.

## ADR-004: Web tính MA của chart từ nến API trả về

**Status:** Accepted (2026-11-20)

### Bối cảnh

Mỗi chart hiển thị MA theo giá đóng cửa (MK-01). MA phủ mọi nến đang hiển thị khi lịch sử đủ (MK-24), tính cả nến đang mở với nhãn giá trị tạm (MK-28) và chỉ dùng nến có thật (MK-36) [[8, Xem lịch sử thị trường]](#ref-8). Chart chỉ hiển thị một số nến giới hạn (MK-33), nên mẫu MA của các nến đầu cần nến trước cửa sổ hiển thị. Chỉ báo dùng cho strategy thuộc `packages/engine`; engine chưa có MA.

### Phương án đã xét

| Phương án                                  | Dễ hơn                                                                           | Khó hơn                                                                                               |
| ------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Web tính MA; API trả thêm nến khởi động MA | Contract chỉ có nến; đổi tham số MA không đổi API; tooltip MA cùng nguồn với nến | Web tải thêm một ít nến; MA của chart và của strategy có thể là hai bản cài đặt                       |
| API tính MA và trả kèm nến                 | Một bản cài đặt có thể dùng `packages/engine`                                    | Contract lớn hơn; mỗi tham số MA mới đổi API; vòng WebSocket phải gửi lại MA khi nến đang mở thay đổi |

### Quyết định

- API trả số nến hiển thị (MK-33) cộng số nến cần cho mẫu MA đầu tiên (MK-24). Contract đánh dấu được nến nào thuộc cửa sổ hiển thị.
- Web tính MA bằng hàm thuần, không I/O, từ toàn bộ nến nhận được; chart chỉ vẽ nến trong cửa sổ hiển thị.

### Lý do

MA trên Realtime chỉ phục vụ hiển thị và tính từ chính các nến Web đã có. Khi WebSocket cập nhật nến đang mở, Web tính lại MA tại chỗ mà không cần server gửi thêm dữ liệu.

### Rủi ro chấp nhận

MA trên chart và MA trong strategy có thể lệch nhau nếu hai bản cài đặt khác nhau.

### Hệ quả

- Contract nến có nến khởi động MA và cách phân biệt nến hiển thị.
- Xét lại khi `packages/engine` có chỉ báo MA cho strategy: Web dùng lại hàm của engine nếu dependency rules cho phép, để chart và strategy dùng cùng một cách tính.

## ADR-005: Số chữ số thập phân của pair là hằng số trong `packages/shared`

**Status:** Accepted (2026-11-20)

### Bối cảnh

Giá hiển thị theo số chữ số thập phân của pair, giá khác 0 không hiển thị thành 0 (MK-44) [[8, Xem lịch sử thị trường]](#ref-8). Danh sách pair là enum nhỏ trong `packages/shared`. Binance công bố bước giá (tick size) trong filter `PRICE_FILTER` của mỗi symbol trong `exchangeInfo`; theo tài liệu, mọi filter của symbol là optional [[12]](#ref-12).

### Phương án đã xét

| Phương án                                                      | Dễ hơn                                                      | Khó hơn                                                                                |
| -------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Hằng số theo pair trong `packages/shared`, cùng danh sách pair | Không thêm request; Web dùng ngay khi render; test đơn giản | Phải cập nhật tay khi Binance đổi tick size hoặc khi thêm pair                         |
| Endpoint metadata đọc `exchangeInfo` qua provider              | Luôn khớp sàn                                               | Thêm endpoint, request và trạng thái lỗi; chart phải chờ metadata trước khi format giá |
| Suy từ chuỗi giá của provider                                  | Không cần metadata                                          | Chuỗi của Binance có số 0 thừa; giá trị không cho biết bước giá                        |

### Quyết định

Chọn hằng số theo pair. Giá trị lấy từ tick size trong `exchangeInfo` của Binance lúc build và ghi nguồn cạnh hằng số [[10, Quyết định]](#ref-10).

Giá trị tra ngày 2026-11-21 từ `GET /api/v3/exchangeInfo`, filter `PRICE_FILTER` [[12]](#ref-12). Product owner duyệt ngày 2026-11-21.

| Pair    | `tickSize` | Số chữ số thập phân |
| ------- | ---------- | ------------------- |
| BTCUSDT | 0.01       | 2                   |
| ETHUSDT | 0.01       | 2                   |
| SOLUSDT | 0.01       | 2                   |

Khi giá có nhiều chữ số hơn số chữ số của pair, Web làm tròn half-up lúc hiển thị: chữ số bỏ đi từ 5 trở lên thì làm tròn lên. Giá luôn hiển thị đủ số chữ số của pair, kể cả số 0 ở cuối. Quy tắc áp dụng cho mọi giá hiển thị: giá cuối, open/high/low/close và MA. Volume không phải giá, không theo quy tắc này. Ví dụ `100.125` hiển thị `100.13`, `153.6` hiển thị `153.60`, `68608` hiển thị `68,608.00`. Chỉ làm tròn khi hiển thị; giá trị domain không đổi. Product owner duyệt ngày 2026-11-21.

### Hệ quả

- Khi symbol không có `PRICE_FILTER`, người build chọn giá trị theo giá thực tế của pair và ghi lý do cạnh hằng số.
- Binance có thể đổi tick size của symbol. Hằng số không tự cập nhật. Giá trị chỉ đúng tại ngày tra; khi Binance đổi, cập nhật hằng số và ngày tra.
- Thêm pair phải thêm số chữ số thập phân cùng lúc; schema dùng chung bắt buộc mỗi pair có giá trị.
- Xét lại khi danh sách pair do người dùng chọn tự do, hoặc khi thêm provider có bước giá khác Binance.

## ADR-006: Cache Market Data trong process API, không lưu vào PostgreSQL

**Status:** Superseded by ADR-008

### Bối cảnh

Mỗi chart hiển thị tối đa 500 nến gần nhất (MK-33). Vòng REST không tự cập nhật chart (MK-27) [[8, Xem lịch sử thị trường]](#ref-8). Binance giới hạn request weight theo IP và khóa IP khi client tiếp tục gửi request sau 429 [[13]](#ref-13). Không có cache, số request tới Binance tăng theo số lần mở Realtime. API chạy một instance trên VPS. Project chỉ thêm Redis khi đo được bottleneck.

### Phương án đã xét

| Phương án                                                   | Dễ hơn                                                                                              | Khó hơn                                                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Cache trong process API, TTL ngắn, decorator quanh provider | Không thêm hạ tầng; mức trần request tới Binance cố định theo số khóa; Service và adapter không đổi | Mất khi khởi động lại; mỗi instance có cache riêng                                                          |
| Lưu nến vào PostgreSQL, đồng bộ từ Binance                  | Giữ được lịch sử dài cho backtest; ít phụ thuộc Binance khi đọc                                     | Cần job đồng bộ, lấp khoảng trống và đối soát với nguồn (MK-35, MK-51); nến đang mở vẫn phải lấy từ Binance |
| Redis dùng chung                                            | Cache chung cho nhiều instance                                                                      | Thêm dịch vụ khi chưa có số đo cần nó                                                                       |
| Không cache                                                 | Đơn giản nhất                                                                                       | Số request tới Binance tăng theo số người dùng; dễ chạm giới hạn IP                                         |

### Quyết định

Chọn cache trong process API với TTL 5 giây, gộp request trùng và không cache lỗi. Decorator cài `MarketDataProvider` và được bọc ở composition root [[10, Cache và giới hạn request]](#ref-10). Không lưu Market Data vào PostgreSQL ở vòng REST.

### Hệ quả

- Khi provider trả thành công, Binance nhận tối đa 504 weight mỗi phút từ một instance [[10, Cache và giới hạn request]](#ref-10). Lỗi không được cache, nên khi Binance lỗi, số lời gọi tăng theo số lần thử lại.
- Dữ liệu có thể cũ tới 5 giây; `dataTime` cho biết thời điểm thật của dữ liệu (MK-27).
- Xét lại khi chạy hơn một instance API, khi backtest cần dữ liệu thị trường dài hạn, hoặc khi vòng WebSocket đổi cách lấy nến đang mở.

## ADR-007: Web làm mới định kỳ bằng cách tải lại toàn bộ cửa sổ nến qua endpoint lịch sử

**Status:** Superseded by ADR-009

### Bối cảnh

Vòng cập nhật định kỳ cho chart và sidebar tự làm mới theo chu kỳ (MK-63, MK-64), giữ tối đa 500 nến gần nhất (MK-67) và không thay dữ liệu bằng dữ liệu cũ hơn (MK-79) [[8, Theo dõi cập nhật định kỳ]](#ref-8). Vòng này là baseline để so sánh độ mới dữ liệu, request upstream và lưu lượng với WebSocket. Baseline không được dựng yếu chỉ để tạo mức cải thiện [[14]](#ref-14). Endpoint lịch sử nến, cache 5 giây trong API và mức trần request Binance theo số khóa đã có từ vòng tải lịch sử (ADR-006) [[10, Cache và giới hạn request]](#ref-10).

### Phương án đã xét

| Phương án                                                                               | Dễ hơn                                                                                                                                                                       | Khó hơn                                                                                                                                                               |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web gọi lại endpoint lịch sử theo chu kỳ, nhận lại toàn bộ cửa sổ nến                   | Không đổi contract và API. Mỗi lần làm mới đã đủ 500 nến và nến khởi động MA, nên không có bước nối nến hay bù khoảng trống. MA tính lại cùng cách với lần tải đầu (ADR-004) | Mỗi lần làm mới nhận lại cả cửa sổ, nên lưu lượng mỗi client lớn                                                                                                      |
| Web gọi endpoint mới chỉ trả các nến từ nến đang mở trở đi, rồi nối vào dữ liệu đang có | Lưu lượng nhỏ                                                                                                                                                                | Thêm endpoint và contract. Web phải nối nến, bỏ nến cũ nhất và tính lại MA. Sau khi tab ẩn lâu hoặc mất mạng, Web phải tự phát hiện khoảng trống và tải lại cả cửa sổ |
| Chu kỳ riêng theo timeframe                                                             | Ít request cho timeframe lớn                                                                                                                                                 | Nến đang mở của timeframe lớn vẫn đổi giá theo từng giao dịch; thêm giá trị cần chốt (OQ-086)                                                                         |
| Server đẩy dữ liệu (SSE hoặc WebSocket)                                                 | Độ mới tốt hơn                                                                                                                                                               | Thuộc vòng WebSocket; không còn là baseline polling                                                                                                                   |

### Quyết định

- Mỗi chart và sidebar là một query riêng của TanStack Query, như vòng tải lịch sử. Khi cập nhật đang bật, query đặt `refetchInterval` bằng chu kỳ làm mới (MK-63, MK-64) và không làm mới khi tab ẩn (MK-76).
- Lần làm mới gọi cùng endpoint lịch sử nến và summary, không đổi contract [[15, Endpoint Market Data]](#ref-15).
- Chu kỳ là một hằng số cho mọi timeframe, đặt bằng TTL cache của API.

### Lý do

Toàn bộ cửa sổ có sẵn trong cache của API, nên chu kỳ bằng TTL không làm tăng request tới Binance (ADR-006). Tải lại cả cửa sổ loại bỏ lỗi nối nến, giữ đúng các rule nến đã kiểm ở vòng tải lịch sử (MK-51, MK-52) và không cần cơ chế bù khoảng trống riêng cho polling.

### Rủi ro chấp nhận

Response lịch sử nến của smoke Binance có 519 nến, khoảng 64 KB JSON chưa nén [[16]](#ref-16). Source của API không có middleware nén response. `Inferred`: 4 chart làm mới mỗi 5 giây nhận khoảng 3 MB mỗi client mỗi phút. Số đo thật thuộc tài liệu kiểm chứng polling.

### Hệ quả

- Request từ browser tới API tăng theo số client: mỗi client có 4 chart và 1 sidebar, mỗi query làm mới một lần mỗi chu kỳ.
- So sánh lưu lượng giữa polling và WebSocket phải ghi rằng polling tải lại toàn bộ cửa sổ. Khi dòng CV về lưu lượng dùng so sánh này, cần kèm điều kiện đó, hoặc thêm phương án chỉ tải nến mới và đo lại.
- Xét lại khi lưu lượng đo được là bottleneck, hoặc khi OQ-086 chốt chu kỳ khác nhau theo timeframe.

## ADR-008: Cache Market Data trong process API, giữ cả lỗi nguồn trong thời gian sống của cache

**Status:** Accepted (2026-11-22)

### Bối cảnh

ADR-006 chọn cache trong process API với TTL 5 giây và không cache lỗi. Lý do không cache lỗi là thao tác thử lại của chart (MK-12) gọi lại nguồn ngay. Ở vòng tải lịch sử, lỗi chỉ dẫn tới lời gọi mới khi người dùng bấm thử lại. Ở vòng cập nhật định kỳ, mỗi client tự làm mới sau mỗi chu kỳ (MK-63, MK-64) [[8, Theo dõi cập nhật định kỳ]](#ref-8). Khi Binance lỗi, single-flight chỉ gộp các lời gọi đồng thời, nên số lời gọi tới Binance tăng theo số client. `Inferred`: với 50 client, mỗi client 5 query làm mới mỗi 5 giây, API có thể gọi Binance khoảng 3000 lần mỗi phút, tức 6000 weight, bằng giới hạn theo IP [[13]](#ref-13). Cooldown 429/418 của adapter chỉ chặn sau khi đã chạm giới hạn. QA-13 yêu cầu mức trần weight không đổi cả khi Binance lỗi [[11, Scalability và Performance]](#ref-11).

### Phương án đã xét

| Phương án                                                               | Dễ hơn                                                                                                                    | Khó hơn                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Giữ ADR-006, chỉ dựa vào cooldown 429/418                               | Không đổi code cache; thử lại của người dùng gọi nguồn ngay                                                               | Số lời gọi tăng theo số client tới khi Binance trả 429; không đạt QA-13 khi Binance lỗi        |
| Decorator giữ lỗi nguồn theo khóa trong cùng TTL với kết quả thành công | Mức trần weight giống khi thành công, không phụ thuộc số client. Logic nằm ở một chỗ, không phụ thuộc cách client làm mới | Thử lại của người dùng trong TTL nhận lại cùng lỗi, tối đa 5 giây                              |
| Web giãn chu kỳ sau mỗi lần làm mới lỗi (backoff)                       | API không đổi                                                                                                             | Chu kỳ người dùng thấy thay đổi khi lỗi; tải lên Binance vẫn phụ thuộc hành vi của từng client |

### Quyết định

Giữ mọi phần của ADR-006, trừ quy tắc không cache lỗi. Decorator giữ kết quả lỗi nguồn không khả dụng và lỗi dữ liệu nguồn sai theo khóa, trong cùng TTL, tính từ lúc provider bên trong reject. Lỗi không lường trước không được giữ. Request cùng khóa trong TTL nhận lại lỗi đó mà không gọi provider.

### Lý do

Phương án này giữ mức trần weight ở một nơi mà mọi client đi qua, nên tải lên Binance không phụ thuộc số client hay cách client làm mới. Chu kỳ làm mới người dùng thấy không đổi khi lỗi.

### Rủi ro chấp nhận

Sau khi Binance phục hồi, chart có thể còn báo lỗi thêm tối đa một TTL cộng một chu kỳ làm mới.

### Hệ quả

- ADR-006 có Status `Superseded by ADR-008`. Mục cache trong thiết kế Market Data mô tả quy tắc giữ lỗi.
- Mức trần weight của Binance khi lỗi bằng mức trần khi thành công [[10, Giới hạn request của Binance]](#ref-10).
- Xét lại cùng các điều kiện của ADR-006, hoặc khi thời gian báo lỗi thêm sau phục hồi làm người dùng khó chịu.

## ADR-009: Chuyển cập nhật trực tiếp sang WebSocket đa kênh kèm shared subscriptions và giữ REST cho lịch sử và backfill

**Status:** Accepted (2026-11-23)

### Bối cảnh

Vòng cập nhật định kỳ (ADR-007) giữ vai trò baseline đo đạc nhưng bộc lộ hai giới hạn đã ghi nhận trong baseline `polling-v2`: mỗi client gửi request HTTP lặp ở mỗi chu kỳ cho các chart mặc định (MK-31) và sidebar làm truy vấn phiên vào PostgreSQL tăng tuyến tính theo số client, và việc tải lại toàn bộ cửa sổ nến chưa nén tiêu thụ `2,65–2,71 MB/client/phút` [[17]](#ref-17). Các yêu cầu cập nhật trực tiếp đòi hỏi cập nhật nến đang mở và giá sidebar không chờ chu kỳ cố định (MK-93, MK-94), đổi timeframe một chart không rơi cập nhật của chart khác (MK-96), độ trễ từ lúc nhận event và độ mới dữ liệu đạt ngưỡng đề ra (QA-05, QA-14), và phục vụ tải đồng thời với tối đa 1 kết nối trực tiếp tới nguồn cho mỗi tổ hợp `(pair, timeframe)` (QA-15) [[8, Theo dõi cập nhật trực tiếp]](#ref-8) [[11, Scalability và Performance]](#ref-11). Đồng thời, hệ thống vẫn phải tách provider khỏi frontend (QA-09) và bù đủ nến đóng bị thiếu sau gián đoạn (MK-105, QA-06, QA-16).

### Phương án đã xét

| Phương án                                                                                                                                                                               | Dễ hơn                                                                                                                                                                                                                                                                                             | Khó hơn                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Một kết nối WebSocket đa kênh mỗi tab (`/api/market-data/ws`) + shared subscriptions trong `MarketDataStreamHub` trên một combined stream tới Binance; giữ REST cho lịch sử và backfill | Giảm mạnh lưu lượng và số HTTP request ở trạng thái ổn định; đổi 1 chart chỉ `unsubscribe`/`subscribe` 1 kênh (MK-96); 1 combined stream Binance chứa tối đa 1024 stream, đủ cho toàn bộ tập pair (MK-32) và timeframe (MK-30) [[18]](#ref-18); giữ nguyên contract REST và cơ chế cache (ADR-008) | Cần quản lý vòng đời kết nối, bộ đếm tham chiếu topic, heartbeat ứng dụng và hợp nhất dữ liệu phía Web                                                                                                           |
| Một kết nối WebSocket riêng cho mỗi chart                                                                                                                                               | Logic mỗi chart độc lập hoàn toàn                                                                                                                                                                                                                                                                  | Nhân số socket trên server theo số chart mặc định (MK-31) cộng sidebar cho mỗi client ở mức tải đồng thời (QA-15), tăng chi phí bắt tay/heartbeat và phức tạp hóa trạng thái kết nối chung của màn hình Realtime |
| Server-Sent Events (SSE) một chiều kèm endpoint HTTP `POST` đổi kênh                                                                                                                    | Dùng HTTP chuẩn, tự reconnect cơ bản phía trình duyệt                                                                                                                                                                                                                                              | Cần kênh HTTP phụ để subscribe/unsubscribe, không có mã đóng chuẩn phân biệt thu hồi phiên (`4401`) hay giới hạn tab (`4429`), lệch khỏi Tech Stack đã chọn (`ws`)                                               |
| Mở kết nối WebSocket trực tiếp từ trình duyệt tới Binance                                                                                                                               | Không tốn tài nguyên fan-out ở API                                                                                                                                                                                                                                                                 | Vi phạm ranh giới provider (QA-09, frontend không gọi Binance trực tiếp), không kiểm soát được chuẩn hóa và không thống nhất cách đo                                                                             |
| Thay luôn tải lịch sử bằng đẩy snapshot qua WebSocket                                                                                                                                   | Chỉ còn một transport                                                                                                                                                                                                                                                                              | Mất tái sử dụng endpoint/cache REST đã kiểm chứng (ADR-008), khung JSON lịch sử 64 KB chặn hàng đợi gửi realtime trên cùng socket                                                                                |

### Quyết định

- Mỗi tab Realtime mở một kết nối WebSocket đa kênh tới `/api/market-data/ws`, dùng chung cho toàn bộ chart đang hiển thị và sidebar; hai chart cùng timeframe trên cùng tab dùng chung một kênh subscribe (MK-125) [[15, Kênh WebSocket Market Data]](#ref-15).
- Backend bổ sung interface `MarketDataStreamProvider` trong `apps/api/src/providers/market-data/market-data-provider.ts` và adapter `BinanceStreamProvider` duy trì một combined stream tới Binance, kèm `MarketDataStreamHub` quản lý sổ đăng ký topic chia sẻ theo bộ đếm tham chiếu và tuần tự hóa JSON một lần mỗi sự kiện để fan-out [[10, Shared subscriptions và fan-out]](#ref-10).
- Giữ nguyên hai endpoint REST lịch sử và cache decorator giữ lỗi nguồn trong TTL (ADR-008) cho lần tải ban đầu, đổi lựa chọn khi đang tạm dừng (MK-109) và đồng bộ bù nến sau gián đoạn (MK-105). Bổ sung trường `dataTime` vào `MarketSummary` để sidebar đáp ứng quy tắc không lùi dữ liệu (MK-111).
- Không tạo bảng lưu nến trong PostgreSQL; phạm vi hiển thị và backfill tối đa bằng cửa sổ lịch sử của chart (MK-33) vẫn lấy trực tiếp từ Binance REST qua cache single-flight.

### Lý do

Tách vai trò giữa WebSocket (đẩy thay đổi nhỏ với độ trễ thấp, shared subscriptions giảm tải upstream và bỏ vòng lặp kiểm phiên HTTP) với REST (tải snapshot lớn qua cache single-flight đã kiểm chứng) giải quyết trực tiếp cả hai nút thắt của baseline polling mà vẫn giữ nguyên `candleSchema`, ranh giới provider (QA-09) và tránh chi phí đồng bộ bảng nến trong PostgreSQL.

### Rủi ro chấp nhận

- `MarketDataStreamHub` nằm trong bộ nhớ của một process API nên chỉ chia sẻ subscription trong phạm vi một instance.
- Khi nhiều client cùng reconnect sau mất mạng diện rộng, đợt REST backfill vẫn tạo cụm HTTP request đồng thời vào API (dù Binance được bảo vệ bởi cache single-flight).

### Hệ quả

- Quyết định làm mới định kỳ (ADR-007) có Status `Superseded by ADR-009` cho hành vi vận hành của Realtime; phiên bản code polling tại commit `2709f3b` vẫn được giữ nguyên làm baseline so sánh.
- Bổ sung `MarketDataStreamProvider`, `BinanceStreamProvider`, `MarketDataStreamHub` và `MarketDataWsGateway` ở Bước 12; không đổi cấu trúc `candleSchema`.
- Xét lại khi hệ thống chạy nhiều hơn một instance API (cần lớp phân phối sự kiện như Redis Pub/Sub) hoặc khi Backtest cần kho lịch sử nến dài hạn trong PostgreSQL.

## ADR-010: Xác thực WebSocket bằng cookie phiên hiện có kết hợp kiểm Origin và cưỡng chế thu hồi theo lô

**Status:** Accepted (2026-11-23)

### Bối cảnh

Kênh WebSocket Market Data phải từ chối mở mới khi không có phiên hợp lệ (MK-118), chỉ chấp nhận kết nối từ `Origin` hợp lệ của ứng dụng (MK-119, OWASP ASVS 5.0 V4.4.2), dùng kết nối mã hóa `WSS` trên production (MK-120, V4.4.1), và dừng gửi cập nhật cùng dừng tự kết nối lại trên mọi tab trong thời hạn cưỡng chế khi phiên hết hạn hoặc bị thu hồi (MK-121, MK-129) [[8, Theo dõi cập nhật trực tiếp]](#ref-8) [[19]](#ref-19). Ngoài ra, phân tích baseline `polling-v2` cho thấy việc gọi truy vấn DB kiểm phiên lặp lại theo từng client ở tần suất cao gây bão hòa `pg.Pool` 10 kết nối (mỗi request REST `Inferred` tạo hai lượt truy vấn DB tuần tự) [[17]](#ref-17). Cần chọn cơ chế xác thực handshake và cơ chế cưỡng chế thu hồi phiên vừa đạt yêu cầu bảo mật vừa không tái tạo nút thắt DB.

### Phương án đã xét

| Phương án                                                                                                                                                                                                                             | Dễ hơn                                                                                                                                                                                                                                                                                                                                                                                       | Khó hơn                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tái sử dụng cookie phiên Better Auth cùng origin lúc HTTP upgrade + kiểm `Origin` chặt + thu hồi qua hook auth trong process kết hợp một truy vấn đọc theo lô lên bảng `session` (chu kỳ trong [Security](23-security.md#quyết-định)) | Không thêm endpoint cấp token và không truyền token qua query string hay bộ nhớ JS; đã đọc nguyên văn OWASP ASVS 5.0 V4.4.3–4.4.4 ngày 2026-11-23 xác nhận dùng lại phiên HTTPS chuẩn không phát sinh yêu cầu quản lý token riêng; số truy vấn kiểm phiên ổn định cố định ở mức 1 câu `SELECT` mỗi chu kỳ theo lô thay vì tăng tuyến tính theo số client như ước tính `Inferred` của polling | Bắt buộc Web và API dùng cùng origin (qua reverse proxy); trình duyệt ẩn HTTP 401 ở bước upgrade thành mã `1006` nên Web cần kiểm lại phiên khi kết nối mới bị từ chối |
| Cấp token WebSocket ngắn hạn qua endpoint HTTP riêng (ASVS V4.4.3–4.4.4)                                                                                                                                                              | Hỗ trợ chạy WebSocket ở domain khác với Web                                                                                                                                                                                                                                                                                                                                                  | Thêm endpoint, thêm một vòng RTT mỗi lần kết nối/reconnect, phải tự quản lý lưu trữ, một lần dùng và thu hồi cho loại token thứ hai                                    |
| Chỉ kiểm phiên lúc HTTP upgrade, không kiểm lại trong vòng đời kết nối                                                                                                                                                                | Không tốn truy vấn định kỳ                                                                                                                                                                                                                                                                                                                                                                   | Vi phạm yêu cầu dừng cập nhật khi phiên hết hạn hoặc bị thu hồi (MK-121) nếu phiên hết hạn tự nhiên hoặc bị xóa ngoài process                                          |
| Gọi `auth.api.getSession` riêng lẻ cho từng kết nối WebSocket theo chu kỳ                                                                                                                                                             | Tái sử dụng trực tiếp API Better Auth                                                                                                                                                                                                                                                                                                                                                        | Lặp lại nút thắt tuyến tính theo số client lên `pg.Pool` ở mức tải đồng thời (QA-15)                                                                                   |

### Quyết định

- Xác thực kết nối `/api/market-data/ws` ở bước HTTP `upgrade` bằng cookie phiên Better Auth hiện có (`auth.api.getSession` với `fromNodeHeaders`), chạy sau khi kiểm header `Origin` khớp chính xác `BETTER_AUTH_URL` (kể cả khi `NODE_ENV=test`) và kiểm kết nối mã hóa `WSS` trên `NODE_ENV=production` [[2, Quyết định]](#ref-2).
- Không cấp token WebSocket riêng; đã xác nhận trên file nguyên văn OWASP ASVS 5.0 `0x13-V4-API-and-Web-Service.md` ngày 2026-11-23 rằng V4.4.3–4.4.4 không áp dụng khi dùng quản lý phiên HTTPS chuẩn [[19]](#ref-19).
- Cưỡng chế thời hạn thu hồi phiên (MK-121) bằng hai lớp: (1) hook `databaseHooks.session.delete.after` trong `createAuth` thông báo ngay cho `MarketDataWsGateway` đóng mọi kết nối thuộc phiên bị thu hồi trên cùng instance bằng mã `4401`; (2) `WsSessionService` kiểm `expiresAt` trong bộ nhớ và gọi `SessionRepository` chạy một truy vấn đọc theo lô (`SELECT id, expires_at FROM session WHERE id IN (...)`) cho toàn bộ `sessionId` đang mở WebSocket theo chu kỳ quy định trong [Security](23-security.md#quyết-định).

### Lý do

Cookie phiên cùng origin tái sử dụng toàn bộ cơ chế cookie `HttpOnly`/`SameSite`/`Secure` hiện có của Better Auth và loại bỏ nguy cơ rò rỉ token trong URL hoặc JavaScript. Kết hợp hook thu hồi tức thì với một truy vấn theo lô qua `WsSessionService` và `SessionRepository` vừa đáp ứng chặt thời hạn cưỡng chế (MK-121) trong mọi kịch bản (kể cả xóa phiên trực tiếp trong DB) vừa giữ truy vấn DB ở hằng số nhỏ không phụ thuộc số client.

### Rủi ro chấp nhận

- Khi triển khai production, reverse proxy bắt buộc định tuyến `/api/market-data/ws` cùng origin với Web và ghi đè chính xác header `X-Forwarded-Proto`.
- Nếu phiên bị xóa trực tiếp trong PostgreSQL từ một công cụ ngoài process API, độ trễ tối đa tới lúc đóng kết nối là một chu kỳ kiểm theo lô cộng thời gian truyền khung đóng `4401` (vẫn nằm trong thời hạn cưỡng chế MK-121).

### Hệ quả

- Bổ sung `apps/api/src/services/ws-session.service.ts` và `apps/api/src/repositories/session.repository.ts` để giữ nguyên ranh giới layer `api/ws/` → `services/` → `repositories/` → `database/` [[9, API: layer-based]](#ref-9).
- Trả mã `4401` khi đóng kết nối đã mở giúp Web dừng tự reconnect ngay và mở màn chặn workspace (MK-40, MK-129); khi bị từ chối `401` ngay lúc upgrade (trình duyệt báo `1006`), Web gọi kiểm phiên để mở màn chặn.
- Xét lại nếu sau này tách WebSocket sang domain khác với Web (khi đó phải cấp token WebSocket riêng và đáp ứng đầy đủ ASVS 5.0 V4.4.3–4.4.4).

## ADR-011: Chuyển giao lịch sử sang trực tiếp bằng đệm sự kiện phía client, vô hiệu hóa cache theo nến đóng và ngắt client chậm để đồng bộ lại

**Status:** Accepted (2026-11-23)

### Bối cảnh

Sau khi mở Realtime, đổi lựa chọn hoặc kết nối lại sau gián đoạn, hệ thống phải không báo đang trực tiếp trước khi đồng bộ xong (MK-104), bù đủ mọi nến đóng bị thiếu mà không tạo nến giả cho khoảng trống thật (MK-35, MK-105), không tạo nến trùng (MK-110), không lùi dữ liệu trên cả chart lẫn sidebar (MK-111), bảo toàn tính toàn vẹn OHLCV của nến đóng (QA-17), và giữ ổn định tài nguyên ở tải đồng thời khi có client đọc chậm (QA-15) [[8, Theo dõi cập nhật trực tiếp]](#ref-8) [[11, Reliability]](#ref-11). Ngoài ra, cache REST có TTL 5 giây (ADR-008) có thể giữ snapshot chụp vài giây trước mốc đóng nến, tạo rủi ro mất bản chốt cuối của nến vừa đóng nếu client vừa reconnect sau mốc đóng nến.

### Phương án đã xét

| Phương án                                                                                                                                                                                                                 | Dễ hơn                                                                                                                                                                                 | Khó hơn                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subscribe WS và bật bộ đệm phía client trước khi gọi REST snapshot + Stream Hub gọi callback vô hiệu hóa cache REST khi nhận nến đóng + kiểm biên nến đóng lúc hợp nhất + ngắt client chậm vượt ngưỡng đệm bằng mã `4008` | Không tạo khoảng trống giữa REST và WS; triệt tiêu lệch OHLCV ở biên TTL cache; không bao giờ làm rơi nến đóng âm thầm khi client chậm; giữ RAM server có trần rõ ràng ở tải đồng thời | Cần hàm hợp nhất tất định phía Web và một nhánh retry đồng bộ nếu phát hiện nến cuối REST chưa đóng khi bộ đệm đã sang nến kế tiếp                      |
| Gọi REST snapshot trước rồi mới `subscribe` WebSocket                                                                                                                                                                     | Không cần bộ đệm sự kiện phía client                                                                                                                                                   | Mọi nến đóng xảy ra trong khoảng thời gian giữa response REST và lúc `subscribe` hoàn tất đều bị mất, vi phạm toàn vẹn OHLCV (QA-17)                    |
| Server giữ ring-buffer nến gần nhất trong RAM để tự phát lại cho client reconnect                                                                                                                                         | Client không cần gọi REST khi đứt kết nối ngắn                                                                                                                                         | Nhân đôi cơ chế lưu trữ lịch sử trên server, vẫn phải fallback REST khi đứt dài hơn dung lượng đệm hoặc khi server restart                              |
| Khi client chậm, chỉ bỏ bớt khung tin trên server mà giữ kết nối mở                                                                                                                                                       | Không làm client reconnect                                                                                                                                                             | Nếu khung bị bỏ là nến đã đóng (`isClosed: true`), chart bị thiếu hoặc sai OHLCV của nến đóng mà không biết để backfill, vi phạm toàn vẹn OHLCV (QA-17) |

### Quyết định

- **Quy trình chuyển giao:** Web luôn gửi `subscribe` và bật bộ đệm sự kiện (giới hạn kích thước đệm quy định trong [Xử lý nến trùng, đến muộn, sai định dạng và client chậm](10-market-data.md#xử-lý-nến-trùng-đến-muộn-sai-định-dạng-và-client-chậm)) trước khi gửi `GET /api/market-data/candles` và `GET /api/market-data/summary`. Sau khi nhận snapshot REST, Web hợp nhất tất định bộ đệm theo `openTime` và `dataTime`, chỉ đánh dấu chart là trực tiếp khi hoàn tất và kiểm không có nến đang mở nào trong snapshot bị bỏ qua bản chốt đóng [[10, Chuyển giao lịch sử sang trực tiếp, reconnect và REST backfill]](#ref-10).
- **Vô hiệu hóa cache REST theo nến đóng:** Khi `MarketDataStreamHub` nhận sự kiện nến có `isClosed: true` cho `(pair, timeframe)`, hub gọi callback `onCandleClosed` được composition root nối tới `invalidateCandles(pair, timeframe)` của `CachedMarketDataProvider` để đợt REST backfill kế tiếp lấy bản đã chốt mới nhất (giữ nguyên single-flight và giữ lỗi nguồn của cơ chế cache ADR-008 mà `services/` không import file cache decorator).
- **Ngắt client chậm để đồng bộ lại:** Khi `ws.bufferedAmount` của một kết nối client vượt ngưỡng đệm quy định trong [Security](23-security.md#quyết-định), `MarketDataWsGateway` đóng kết nối đó bằng mã `4008` (`SLOW_CONSUMER`) và ghi log; client tự kết nối lại theo backoff và chạy REST backfill để bảo toàn toàn vẹn nến đóng.

### Lý do

Subscribe trước rồi mới gọi REST là chuẩn mực tránh khoảng trống chuyển giao mà không đòi hỏi server duy trì lịch sử riêng. Vô hiệu hóa cache khi có nến đóng giữ nguyên lợi ích chống tải của cache trong phần lớn thời gian mà vẫn khép lỗ hổng biên đóng nến. Ngắt client chậm bằng mã `4008` đổi một lần reconnect sạch lấy bảo đảm tuyệt đối không rơi nến đóng âm thầm và không làm phình bộ nhớ của các client khác đang cùng kết nối.

### Rủi ro chấp nhận

- Trong khoảng vài trăm millisecond ngay sau mỗi mốc đóng nến, lượt REST backfill đầu tiên sẽ bị cache miss và gọi Binance (tối đa 1 lần nhờ single-flight, không làm vượt mức trần weight của cơ chế cache ADR-008).
- Một client mạng rất chậm có thể bị ngắt mã `4008` lặp lại và phải chuyển sang chế độ backfill từng đợt tới khi mạng ổn định.

### Hệ quả

- `CachedMarketDataProvider` bổ sung phương thức `invalidateCandles(pair, timeframe)` và composition root truyền callback vào `MarketDataStreamHub`.
- Hàm hợp nhất snapshot + bộ đệm phía Web viết dạng thuần trong `apps/web/app/utils/` để kiểm thử đơn vị toàn bộ trường hợp trùng, đến muộn, sai định dạng và biên đóng nến.
- Xét lại nếu tần suất sự kiện tăng cao làm tỷ lệ ngắt `4008` đáng kể trên mạng bình thường (khi đó có thể nâng ngưỡng `bufferedAmount` hoặc hợp nhất các cập nhật nến đang mở `isClosed: false` trong một cửa sổ ngắn trước khi gửi, vẫn giữ nguyên nguyên tắc không bao giờ bỏ qua nến `isClosed: true`).

## ADR-012: Kiến trúc plugin cho Strategy và tách contract thực thi khỏi mô tả chữ của UI

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Hệ thống phải cho phép thêm strategy mới (ví dụ MACD) mà không sửa code của backtest, evaluation, Search, API hay UI (QA-01) [[11, Modifiability]](#ref-11). Đồng thời, các quy tắc nghiệp vụ yêu cầu chỉ tạo rules từ bốn loại indicator của MVP (SE-37), chặn lưu khi thiếu điều kiện vào/thoát lệnh (SE-41, SE-42), làm run Failed khi rules không hợp lệ (BT-97) và bảo đảm chạy lại cùng đầu vào luôn cho cùng kết quả (BT-111) [[20, Quy tắc dùng chung]](#ref-20) [[21, Quy tắc dùng chung]](#ref-21). Trong Phase 1, UI biểu diễn rules dưới dạng mảng chuỗi đọc được để hiển thị; mảng chuỗi này không đủ chặt để thực thi tất định trong `packages/engine`.

### Phương án đã xét

| Phương án                                                                                                                                                                                      | Dễ hơn                                                                                                                                                                                       | Khó hơn                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Tách contract thực thi `ExecutableStrategyDefinition` (Zod discriminated union theo `kind`) trong `packages/shared` + giao diện `StrategyPlugin` và `StrategyRegistry` trong `packages/engine` | Thêm strategy mới chỉ tạo 1 file plugin và đăng ký tại registry (QA-01); validate tham số tĩnh và runtime tại biên bằng Zod; backtester và combiner không có `switch` theo từng tên strategy | Cần bước ánh xạ từ mô tả/UI sang `ExecutableStrategyDefinition` khi tích hợp API ở Phase 5             |
| Để `packages/engine` tự phân tích mảng chuỗi mô tả của UI                                                                                                                                      | Không cần định nghĩa schema mới                                                                                                                                                              | Dễ gãy khi đổi câu chữ hiển thị, khó kiểm tra biên tham số và dễ sai lệch khi tái lập kết quả (BT-111) |
| Viết cứng `switch (strategy.kind)` ngay trong backtester                                                                                                                                       | Ít file ban đầu                                                                                                                                                                              | Vi phạm trực tiếp mục tiêu không sửa backtester khi thêm strategy mới (QA-01)                          |

### Quyết định

- Định nghĩa `singleStrategyDefinitionSchema`, `compositeStrategyDefinitionSchema` và `executableStrategyDefinitionSchema` trong `packages/shared/src/schemas/engine.schema.ts`.
- Định nghĩa `StrategyPlugin` và `StrategyRegistry` trong `packages/engine/src/strategies/`. Bốn plugin MVP gồm `ma_crossover`, `rsi`, `bollinger_bands` và `support_resistance` đăng ký trong `defaultStrategyRegistry` [[22, Thành phần và ranh giới]](#ref-22).
- `packages/engine` chỉ nhận `ExecutableStrategyDefinition` đã parse hợp lệ; không phụ thuộc định dạng chuỗi hiển thị của UI.

### Lý do

Tách contract thực thi có kiểu rõ ràng giúp `packages/engine` giữ hoàn toàn thuần túy, tất định và kiểm chứng được tính mở rộng qua `StrategyRegistry` mà không sửa backtester hay combiner.

### Hệ quả

- Phase 6 chứng minh thêm strategy thứ năm (MACD) chỉ bằng 1 file plugin và 1 dòng đăng ký, không đụng vào `combinations/`, `backtesting/` hay `evaluation/`.
- Phase 5 cần lưu kèm `ExecutableStrategyDefinition` (hoặc sinh tất định từ cấu hình lưu) trong snapshot của `backtest_runs`.
- Xét lại nếu sau này hỗ trợ biểu thức rule tự do (AST tổng quát) thay cho danh sách plugin tham số hóa.

## ADR-013: Thứ tự khớp lệnh cố định trong từng nến và kế toán giao dịch `float64`

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Backtest phải không dùng dữ liệu tương lai (BT-48), khớp lệnh theo tín hiệu ở giá mở của nến kế tiếp kèm slippage bất lợi (BT-93), dùng toàn bộ vốn sau phí vào lệnh (BT-67), tối đa một lệnh mở (BT-68), xử lý giá mở vượt mức SL/TP (BT-74) trước khi kiểm tra chạm cả SL và TP trong thân nến với ưu tiên SL (BT-73), áp slippage khi đóng ở mức (BT-99), đóng lệnh cuối kỳ (BT-75), chặn sàn vốn 0 USD (BT-108) và bảo toàn đồng thời bất biến chi phí (BT-31) lẫn bất biến vốn (BT-109) [[21, Quy tắc dùng chung]](#ref-21). Ngoài ra, mục tiêu thông lượng yêu cầu xử lý 100.000 nến dưới 1.000 ms p95 trong 1 worker thread (QA-18) [[11, Scalability và Performance]](#ref-11).

### Phương án đã xét

| Phương án                                                                                                                                                                                                                                                             | Dễ hơn                                                                                                                                            | Khó hơn                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Vòng lặp tuyến tính `O(N)` bằng `float64` với thứ tự cố định mỗi nến (open-gap SL/TP → tín hiệu chờ ở giá mở → intrabar SL trước TP → đóng cuối kỳ & cập nhật equity → sinh tín hiệu nến kế tiếp) và công thức kế toán đồng nhất `grossPnl - fee - slippage = netPnl` | Giữ thông lượng cao cho mục tiêu 100.000 nến (QA-18); bảo đảm cả hai bất biến kế toán sai số nhỏ hơn `1e-9`; không phụ thuộc thư viện số học nặng | Có sai số biểu diễn nhị phân nhỏ của IEEE-754 nên test dùng tolerance và DB lưu `NUMERIC`                              |
| Dùng thư viện số thập phân chính xác (`decimal.js` / `big.js`) trong toàn bộ vòng lặp engine                                                                                                                                                                          | Không có sai số nhị phân                                                                                                                          | Chậm hơn nhiều lần trên 100.000 nến và trái quyết định Tech Stack (`float64` trong engine, `NUMERIC` trong PostgreSQL) |

### Quyết định

- `packages/engine` tính toàn bộ chỉ báo, giá khớp, phí, slippage và P/L bằng `number` (`float64`) [[23, Thứ tự xử lý trong mỗi nến]](#ref-23).
- Với mỗi lệnh vào: `entryFee = equity * feeRate`, `entryNotional = equity - entryFee`, `quantity = entryNotional / adverseEntryPrice`, `entrySlippageUsd = quantity * |adverseEntryPrice - rawEntryPrice|`.
- Với mỗi lệnh ra: `exitFee = max(0, quantity * adverseExitPrice) * feeRate`, `exitSlippageUsd = quantity * |adverseExitPrice - rawExitPrice|`, `grossPnlUsd = quantity * sign * (rawExitPrice - rawEntryPrice)` và `netPnlUsd = grossPnlUsd - (entryFee + exitFee) - (entrySlippageUsd + exitSlippageUsd)`.
- Nếu `equity + netPnlUsd <= 0`, chặn `finalEquity = 0`, giới hạn `netPnlUsd = -equity` để giữ bất biến bảo toàn vốn (BT-109), dừng mở lệnh mới và ghi chú vào `assumptions` (BT-108).

### Lý do

Công thức này biến bất biến chi phí (BT-31) và bất biến bảo toàn vốn (BT-109) thành đồng nhất thức đại số cho cả `LONG` và `SHORT`, đồng thời giữ chi phí tính toán tối thiểu cho vòng lặp 100.000 nến.

### Hệ quả

- Test property và test golden so sánh số thực với tolerance (ví dụ `1e-6` cho bất biến kế toán, chặt hơn rất nhiều so với ngưỡng hiển thị 0,01 USD).
- Tầng API/DB (Phase 5) chuyển đổi sang `NUMERIC` khi lưu PostgreSQL và chỉ làm tròn ở tầng hiển thị.
- Xét lại nếu sản phẩm bổ sung giao dịch ký quỹ có phí vay hoặc khớp từng phần theo sổ lệnh.

## ADR-014: Biểu diễn `null` cho tỷ số có mẫu bằng 0 và quy ước `ENGINE_VERSION`

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Kết quả đánh giá không được xuất `Infinity` hoặc `NaN` khi mẫu số bằng 0 như Profit Factor khi không có lệnh lỗ hoặc Sharpe Ratio khi dưới 2 lệnh hay độ lệch chuẩn bằng 0 (BT-110), và phải nhất quán với trường hợp run không có lệnh nào (BT-82) [[21, Quy tắc dùng chung]](#ref-21). Ngoài ra, mỗi run phải lưu phiên bản engine để phát hiện thay đổi thuật toán khi xem lại hoặc chạy lại (BT-91, BT-92) [[21, Xem danh sách Runs, chi tiết run và kết quả]](#ref-21).

### Phương án đã xét

| Phương án                                                                                                                                                     | Dễ hơn                                                                                                                    | Khó hơn                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Trả `null` cho tỷ số không xác định (`profitFactor`, `sharpeRatio`) kèm `ENGINE_VERSION` semver trong `packages/engine`; tầng hiển thị đổi `null` thành `"—"` | Hợp lệ trong JSON và Zod strict; phân biệt rõ giá trị thật bằng `0` với giá trị không xác định; dễ kiểm bằng type `number | null`                                                                                             | Tầng UI phải kiểm `null` trước khi định dạng số |
| Trả chuỗi `"—"` trực tiếp từ engine                                                                                                                           | UI in thẳng không cần đổi                                                                                                 | Trộn lẫn kiểu chuỗi vào kết quả số học, gây khó cho lưu trữ `NUMERIC` và xếp hạng trong Discovery |
| Trả `0` khi mẫu bằng 0                                                                                                                                        | Giữ kiểu `number` thuần                                                                                                   | Làm sai nghĩa thống kê (không có lệnh lỗ khác hoàn toàn với Profit Factor bằng `0`)               |

### Quyết định

- `evaluateBacktest` trả `profitFactor: number | null` và `sharpeRatio: number | null`; khi mẫu bằng 0 hoặc không đủ mẫu, trả `null` [[24, Thành phần và chỉ số đánh giá]](#ref-24).
- `packages/engine` export hằng số `ENGINE_VERSION = '1.0.0'` và gắn vào mọi `EngineBacktestOutput`. Tăng phiên bản mỗi khi công thức chỉ báo, thứ tự khớp lệnh hoặc công thức đánh giá thay đổi.

### Lý do

Kiểu `number | null` giữ ranh giới sạch giữa tính toán thuần (engine) và định dạng hiển thị (UI), đồng thời tránh mọi `NaN`/`Infinity` không tuần tự hóa được sang JSON.

### Hệ quả

- Schema Zod trong `packages/shared` dùng `z.number().finite().nullable()` cho `profitFactor` và `sharpeRatio`.
- Khi nâng `ENGINE_VERSION`, cần cập nhật golden test có chủ đích và ghi rõ lý do trong changelog.
- Xét lại khi bổ sung bộ chỉ số rủi ro mới cần phân biệt nhiều nguyên nhân không xác định.

## ADR-015: Mở rộng Strategy bằng plugin `rule_set` có điều kiện AND/OR thay vì chỉ một indicator

**Status:** Accepted (2026-12-01)

### Bối cảnh

Project Brief nói cùng một indicator sinh ra nhiều strategy, kể cả kiểu breakout, và nêu ví dụ `MA + RSI + News Sentiment` [[3]](#ref-3). Tên mẫu `RSI_BB_LB_LONG_SL2_TP4` của Strategy Engine cho thấy một strategy có nhiều điều kiện cùng lúc. Strategy chỉ lưu được khi có rule vào lệnh (SE-41) và cách thoát lệnh (SE-42) [[20, Tạo và lưu strategy]](#ref-20). Sau ADR-012, mỗi plugin chỉ đọc một indicator và `simulateTrades` thoát lệnh bằng tín hiệu ngược chiều, stop loss hoặc take profit. Khi nối AI tạo strategy từ mô tả tự nhiên hoặc URL công khai, giới hạn một indicator mỗi plugin khiến người dùng không biểu diễn được điều kiện kết hợp AND/OR hoặc rule thoát lệnh riêng mà phải rơi về danh sách không chuyển đổi được (SE-39), còn `composite` lại bị ép hỗ trợ cả SHORT (BT-71).

### Phương án đã xét

| Phương án                                                                                                                                    | Dễ hơn                                                                                                                                                                                                               | Khó hơn                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. Giữ hiện trạng: mỗi plugin một indicator, kết hợp chỉ qua Composite                                                                       | Không đổi code engine. Hành vi dễ kiểm chứng.                                                                                                                                                                        | Không biểu diễn được "RSI < 30 VÀ giá chạm Lower Band" với LONG-only. Không có rule thoát riêng. AI chỉ đóng vai trò điền tham số cho bốn template cố định.        |
| B. Thêm plugin `rule_set`: `entryLong`, `entryShort`, `exitLong`, `exitShort` là cây điều kiện AND/OR độ sâu tối đa 2 trên bốn indicator MVP | Là một plugin đăng ký trong `StrategyRegistry`, bốn plugin cũ và combiner không đổi (QA-01). Schema Zod chặn được cây sai và bảo đảm đủ điều kiện vào/thoát lệnh (SE-41, SE-42). Dùng lại các hàm indicator hiện có. | Cần thêm `generateExitSignals` tùy chọn vào `StrategyPlugin` và cập nhật thứ tự xử lý trong `simulateTrades` (ADR-020). Cần thêm schema và test cho cây điều kiện. |
| C. Biểu thức tự do (DSL hoặc AST tổng quát)                                                                                                  | Biểu diễn được mọi strategy kỹ thuật.                                                                                                                                                                                | Phải thiết kế trình phân tích, kiểm tra kiểu và giới hạn tài nguyên. Khó đảm bảo tính tất định. Vượt quá bốn indicator của MVP (SE-37).                            |

### Quyết định

Chọn phương án B:

- Thêm nhánh `rule_set` vào `executableStrategyDefinitionSchema` trong `packages/shared/src/schemas/engine.schema.ts` gồm bốn mệnh đề tùy chọn `entryLong`, `entryShort`, `exitLong`, `exitShort`, cờ `allowShort`, `stopLossPercent` và `takeProfitPercent`.
- Mỗi mệnh đề không `null` là cây nhóm `{ op: 'and' | 'or', conditions }` độ sâu tối đa **2** (nhóm gốc chứa lá hoặc nhóm con chỉ chứa lá), tối đa **6 điều kiện mỗi nhóm** (agent đề xuất để giới hạn kích thước JSON sinh từ LLM và giữ độ phức tạp đánh giá tuyến tính).
- Tập lá điều kiện chỉ dùng đúng bốn indicator hỗ trợ trong MVP (SE-37): `ma_compare` (so sánh hoặc cắt nhau giữa hai MA), `price_ma` (giá đóng cửa so với MA), `rsi_threshold` (RSI so với ngưỡng hoặc cắt ngưỡng), `bollinger_band` (giá đóng cửa so với dải trên/giữa/dưới) và `support_resistance` (chạm hoặc phá biên hỗ trợ/kháng cự trên cửa sổ liền trước).
- Schema Zod `.superRefine` bắt buộc `rule_set` có ít nhất một điều kiện vào lệnh (SE-41) và mỗi chiều có thể mở lệnh đều có ít nhất một cơ chế thoát (rule thoát riêng, điều kiện ngược chiều, stop loss hoặc take profit, SE-42).
- `ruleSetStrategy` cài `StrategyPlugin` với `generateSignals` (trả `HOLD` nếu cả `entryLong` và `entryShort` cùng đúng trên cùng một nến) và hàm tùy chọn `generateExitSignals` (ADR-020).

### Lý do

Phương án B đáp ứng điều kiện kết hợp AND/OR và rule thoát riêng cho cả mô tả tự nhiên lẫn import từ URL, giữ nguyên bốn plugin cũ, combiner và evaluator (QA-01), đồng thời giữ không gian JSON đủ chặt để LLM sinh đầu ra hợp lệ và xác thực được bằng Zod.

### Rủi ro chấp nhận

Cây AND/OR độ sâu 2 chưa biểu diễn được điều kiện theo chuỗi nhiều nến liên tiếp (ví dụ "RSI dưới 30 trong 3 nến liền"). Những điều kiện này được liệt kê vào danh sách "Not converted" (SE-39).

### Hệ quả

- Cập nhật thứ tự khớp tín hiệu thoát trong `simulateTrades` và nâng `ENGINE_VERSION` trong quyết định tín hiệu thoát riêng (ADR-020).
- Bốn plugin cũ (`ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`) và `composite` giữ nguyên hành vi.
- Xét lại khi cần điều kiện theo chuỗi thời gian hoặc khi bổ sung indicator/sentiment mới ở increment sau.

## ADR-016: Tách bảng `strategies` và `strategy_versions` bất biến kèm khóa lạc quan và cửa sổ Undo ngắn hạn

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Strategy Library lưu cả strategy và composite, mỗi lần lưu khi sửa tăng patch version (SE-19, SE-47, SE-89), đổi tên không tăng version (SL-06), phát hiện xung đột khi sửa song song ở hai tab hoặc khi item đã bị xóa ở tab khác (SE-49, SE-50), tên không trùng không phân biệt hoa thường theo tài khoản (SE-08, SE-69), giới hạn số item mỗi tài khoản (SL-26, SL-27), tối đa một Realtime signal source (SL-10, SL-22) và xóa có Undo ngắn hạn rồi không khôi phục được nữa (SE-36, SL-08, SL-19, SL-25) [[20]](#ref-20).

### Phương án đã xét

| Phương án                                                                                                                                                                                  | Dễ hơn                                                                                                                                        | Khó hơn                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A. Một bảng `strategies` ghi đè trực tiếp cột `rules` khi sửa                                                                                                                              | Ít bảng, truy vấn đơn giản                                                                                                                    | Mất lịch sử version cũ, khó truy vết drift giữa version đã chạy và version hiện tại        |
| B. Tách `strategies` (metadata hiện tại, `revision`, `is_signal_source`, `deleted_at`) và `strategy_versions` (bản ghi append-only theo `(strategy_id, version)`) kèm partial unique index | Giữ lịch sử version đầy đủ, đổi tên không tạo version mới (SL-06), kiểm xung đột sửa bằng `revision` (SE-49), giải phóng tên ngay khi xóa mềm | Cần join hoặc đọc version mới nhất khi mở chi tiết và thêm job dọn bản ghi quá cửa sổ Undo |

### Quyết định

Chọn phương án B [[25, Thiết kế schema Strategy Library và Backtest (Phase 4)]](#ref-25):

- Tách `strategies` và `strategy_versions` (chỉ chèn mới mỗi lần tạo hoặc lưu sửa).
- Dùng partial unique index `(user_id, lower(name)) WHERE deleted_at IS NULL` cho tính duy nhất của tên và `(user_id) WHERE is_signal_source = true AND deleted_at IS NULL` cho signal source duy nhất.
- Dùng cột `revision` tăng đơn điệu ở mỗi lần sửa/đổi tên để khóa lạc quan (`409 STRATEGY_CONFLICT` khi không khớp `expectedRevision`).
- Dùng `deleted_at` cho xóa mềm kèm cửa sổ khôi phục phía server **15 giây** (agent đề xuất theo ủy quyền của product owner: lớn hơn thời hạn toast có Undo SE-36 để chừa biên trễ mạng), từ chối khôi phục bằng `410 RESTORE_WINDOW_EXPIRED` sau mốc này (SL-25).
- Kiểm tra giới hạn số item mỗi tài khoản (SL-26) trong transaction có `pg_advisory_xact_lock(hashtext(user_id))` để chặn vượt ngưỡng khi lưu song song.

### Lý do

Cách tách này thỏa mãn cùng lúc lịch sử version bất biến, đổi tên không tăng version và tính nguyên tử của các ràng buộc duy nhất bằng chính PostgreSQL thay vì kiểm tra lỏng ở tầng ứng dụng.

### Hệ quả

- Dễ mở rộng so sánh giữa các version hoặc audit lịch sử sửa strategy về sau.
- Cần một tác vụ dọn nền xóa vĩnh viễn các bản ghi `strategies` đã quá cửa sổ khôi phục.
- Xét lại nếu sản phẩm chuyển sang yêu cầu thùng rác dài hạn thay vì chỉ Undo trong thời hạn toast (SL-25).

## ADR-017: Khóa chạy đơn lẻ bằng Partial Unique Index và tách bảng `backtest_runs`, `backtest_trades`, `backtest_run_series`

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Mỗi tài khoản chỉ có tối đa một backtest thủ công ở trạng thái `running` tại một thời điểm, không có hàng đợi (BT-18, BT-21, BT-47); trạng thái kết thúc (`completed`, `failed`, `cancelled`) không được đổi ngược (BT-112); mỗi run giữ bản sao bất biến của strategy, cấu hình, phiên bản engine và khoảng nến dù strategy trong Library bị sửa hay xóa (BT-11, BT-28, BT-91, BT-92, SL-23); số liệu giá/phí/P/L lưu bằng `NUMERIC` để giữ bất biến kế toán (BT-31, BT-109); bảng Trades hỗ trợ phân trang (BT-30) và người dùng không xóa từng run (BT-87) [[21]](#ref-21).

### Phương án đã xét

| Phương án                                                                                                                                                                                                                                       | Dễ hơn                                                                                                                 | Khó hơn                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Kiểm tra run đang chạy ở tầng service và lưu toàn bộ `trades` + `equityCurve` trong một cột `jsonb` trên `backtest_runs`                                                                                                                     | Ít bảng, đọc một dòng ra hết                                                                                           | Dễ race condition tạo 2 run `running` khi bấm đúp; `GET /api/backtests` phải cẩn thận không tải cột `jsonb` nặng; khó phân trang Trades phía server khi có hàng nghìn lệnh |
| B. Khóa bằng partial unique index `(user_id) WHERE status = 'running' AND origin = 'manual'`, tách `backtest_trades` (cột `NUMERIC`, index `(run_id, trade_index)`) và `backtest_run_series` (1-1 chứa `equity_curve_json`, `assumptions_json`) | Chặn tuyệt đối race condition ở DB; phân trang Trades hiệu quả; danh sách Runs nhẹ; lưu `NUMERIC` đúng chuẩn tài chính | Ghi kết quả hoàn tất cần một transaction trên 3 bảng                                                                                                                       |

### Quyết định

Chọn phương án B [[25, Thiết kế schema Strategy Library và Backtest (Phase 4)]](#ref-25):

- Bảng `backtest_runs` lưu toàn bộ snapshot bất biến (`strategy_origin` trong `'builtin' | 'library' | 'unsaved'`, `strategy_name_snapshot`, `strategy_version_snapshot`, `rules_snapshot`, `executable_definition_snapshot`, `engine_version`, khoảng nến, `last_heartbeat_at`) và `strategy_id` nullable với `ON DELETE SET NULL`. Nhờ `strategy_origin`, chi tiết run phân biệt chính xác item bị xóa khỏi Library (BT-28) với cấu hình chưa lưu (BT-14, BT-102).
- Partial unique index `uq_backtest_runs_active_manual` khóa duy nhất 1 run thủ công `running` mỗi tài khoản.
- Mọi chuyển trạng thái kết thúc dùng `UPDATE backtest_runs SET status = ... WHERE id = $1 AND status = 'running'` (BT-112).
- Tách `backtest_trades` (kiểu `NUMERIC` không giới hạn scale cho giá, khối lượng, phí, slippage và P/L, chỉ làm tròn khi hiển thị) và `backtest_run_series` khỏi `backtest_runs`. Không cung cấp endpoint xóa run đơn lẻ (BT-87).

### Lý do

Ràng buộc DB loại trừ hoàn toàn race condition ở tầng ứng dụng khi người dùng mở nhiều tab hoặc bấm đúp, đồng thời giữ `GET /api/backtests` nhanh kể cả khi người dùng có nhiều run lịch sử.

### Hệ quả

- Phase 5 viết integration test bắn đồng thời 2 request `POST /api/backtests` để chứng minh đúng 1 request thành công `201` và 1 request nhận `409 BACKTEST_ALREADY_RUNNING`.
- Xét lại khi dung lượng `backtest_trades` và `backtest_run_series` thực tế đòi hỏi chính sách lưu trữ phân tầng hoặc nén dữ liệu cũ.

## ADR-018: Cô lập thực thi Backtest bằng `pg-boss` + `worker_threads` sau cổng `BacktestJobQueue` và `BacktestProgressBus`

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Chạy đồng thời nhiều job backtest theo kịch bản tải đồng thời (QA-04, QA-19) không được làm suy giảm độ trễ HTTP p95 hoặc event-loop lag của API, job lỗi không làm ảnh hưởng job khác (QA-07), hệ thống phải hỗ trợ hủy hợp tác trong thời hạn hủy (BT-20, BT-85, BT-86), dừng cứng khi quá thời hạn chạy tối đa (BT-81), đồng bộ tiến trình đơn điệu giữa các tab (BT-83, BT-84, BT-88) và giữ tiến độ sau reload (BT-89) [[11]](#ref-11) [[21]](#ref-21). Ngoài ra, kiến trúc phải cho phép Discovery sau này chuyển từ PostgreSQL sang Redis (`BullMQ` + Pub/Sub) mà không sửa logic service hay engine.

### Phương án đã xét

| Phương án                                                                                                                                                                                                                                           | Dễ hơn                                                                                                                                   | Khó hơn                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A. Gọi thẳng `pg-boss` và chạy `packages/engine` trên event loop chính của `apps/worker`                                                                                                                                                            | Ít mã cầu nối                                                                                                                            | Nghẽn event loop của Worker, không nhận được tín hiệu hủy nhanh hoặc ngắt cứng khi quá thời hạn, phụ thuộc chặt vào `pg-boss` |
| B. Ẩn hàng đợi và bus sự kiện sau `BacktestJobQueue` (`PgBossBacktestQueue`) và `BacktestProgressBus` (`PgNotifyBacktestProgressBus` dùng PostgreSQL `LISTEN/NOTIFY`); chạy `packages/engine` trong `worker_threads` kèm cờ hủy `SharedArrayBuffer` | Event loop của API và Worker luôn rảnh; hủy hợp tác nhanh và có `worker.terminate()` làm lưới an toàn; dễ thay bằng Redis/BullMQ sau này | Cần thêm lớp adapter mỏng và kiểm soát kết nối `LISTEN` khi reconnect DB                                                      |

### Quyết định

Chọn phương án B [[26, Vòng đời Backtest Run (thiết kế Phase 4)]](#ref-26) [[15, Cổng hàng đợi và bus tiến độ (thiết kế Phase 4)]](#ref-15):

- `apps/api` enqueue payload chỉ gồm `{ runId, userId, origin, enqueuedAt }` qua `BacktestJobQueue`; Phase 5 thêm dependency `pg-boss` vào `apps/api`.
- `apps/worker` chạy số `worker_threads` đồng thời theo biến `WORKER_BACKTEST_CONCURRENCY` (mặc định `min(4, max(1, cpus - 1))`, tối đa `8`; agent đề xuất theo ủy quyền của product owner: trần mặc định 4 tránh tranh chấp kết nối DB và RAM khi nhiều thread tải nến cùng lúc trên một máy chủ, trừ 1 lõi để giữ trống CPU cho API và PostgreSQL, và trần cấu hình tối đa 8 khớp biên mở rộng của QA-03 và QA-19).
- Worker ghi `progress_percent` đơn điệu và `last_heartbeat_at` vào `backtest_runs` tối đa 1 lần mỗi giây và phát qua `BacktestProgressBus` (`NOTIFY backtest_events`).
- Hủy hợp tác dùng hai lớp: API đặt `cancel_requested_at` và phát `cancel_requested`; Worker nhận `NOTIFY` (kèm vòng kiểm dự phòng mỗi **1 giây** — agent đề xuất theo ủy quyền của product owner, trùng nhịp ghi tiến trình và rất nhỏ so với thời hạn hủy BT-86) bật `Atomics.store` trên `SharedArrayBuffer`; nếu thread chưa thoát sau **25 giây** (agent đề xuất theo ủy quyền của product owner để chừa biên 5 giây trong thời hạn hủy run BT-86), Worker gọi `worker.terminate()`.
- Timeout chạy tối đa của một run (BT-81) do Worker giám sát và kết thúc bằng `worker.terminate()` kèm `status = 'failed'`, `failure_code = 'BACKTEST_TIMEOUT'`. Manual backtest cấu hình `retryLimit: 0` để tránh tự chạy lại ngoài ý muốn; để phục hồi sau khi tiến trình Worker chết đột ngột, `apps/worker` chạy bộ đối soát run mồ côi lúc khởi động và định kỳ mỗi **30 giây** (agent đề xuất theo ủy quyền của product owner: đủ nhanh để giải phóng khóa chạy đơn lẻ mà không tạo tải DB) để chuyển các `backtest_runs` đang `running` không còn job `pg-boss` (hoặc quá **60 giây** không cập nhật `last_heartbeat_at`) sang `failed` (`WORKER_CRASHED`) và phát `backtest_failed`.

### Lý do

Sự kết hợp giữa `worker_threads`, `SharedArrayBuffer` và hai cổng interface bảo đảm đồng thời mục tiêu cô lập CPU (QA-19), hủy tin cậy (BT-85, BT-86) và khả năng thay transport ở giai đoạn Discovery.

### Hệ quả

- Dễ đo độc lập `queueWaitMs`, `candleFetchMs` và `workerThreadMs` trong Phase 6 benchmark.
- Khi kết nối PostgreSQL của listener `LISTEN` gián đoạn, API tự động kết nối lại `LISTEN` và Web dùng `GET /api/backtests/active` làm nguồn đồng bộ dự phòng.
- Xét lại khi số lượng job đồng thời của Discovery làm PostgreSQL `pg-boss` hoặc `LISTEN/NOTIFY` trở thành nút thắt đo được (chuyển sang `BullMQ` + Redis Pub/Sub qua cùng hai interface).

## ADR-019: Tách kênh WebSocket `/api/backtests/ws` và chống SSRF nhiều lớp cho Import from a link

**Status:** Accepted (2026-11-30, theo ủy quyền của product owner)

### Bối cảnh

Người dùng cần nhận tiến độ và thông báo hoàn tất backtest trên mọi tab workspace trong thời hạn đồng bộ (BT-12, BT-16, BT-88) mà không ảnh hưởng năng lực tải của kênh Realtime Market Data (QA-15) [[11]](#ref-11) [[21]](#ref-21). Đồng thời, chức năng Import from a link nhận mọi URL `http://`/`https://` công khai (SE-45) nhưng phải chặn `localhost`, IP nội bộ và chuyển hướng tới địa chỉ không công khai (SE-53) trong thời hạn chờ tạo preview (SE-40) [[20]](#ref-20).

### Phương án đã xét

| Phương án                                                                                                                | Dễ hơn                                                                                                                                                                  | Khó hơn                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. Gộp sự kiện backtest vào `/api/market-data/ws`                                                                        | Chỉ có một đường dẫn WS                                                                                                                                                 | Mọi tab Strategy/Library/Backtest phải mở kết nối vào Market Data Gateway, trộn lẫn trách nhiệm và tăng số socket chịu kiểm soát của Market Data |
| B. Tách `/api/backtests/ws` dùng chung lớp xác thực và thu hồi phiên (ADR-010); tách module URL fetcher chống SSRF riêng | Ranh giới rõ ràng giữa dữ liệu thị trường công khai và tiến độ riêng theo `userId`; tái sử dụng hoàn toàn kiểm `Origin`/`WSS`/cookie/`4401`; kiểm soát chặt rủi ro SSRF | Thêm một endpoint upgrade trên cùng HTTP server và một module kiểm IP/redirect                                                                   |

### Quyết định

Chọn phương án B [[15, Kênh WebSocket tiến độ Backtest (thiết kế Phase 4)]](#ref-15) [[2, Quyết định]](#ref-2):

- Gắn `attachBacktestWs` trên cùng HTTP server của `apps/api` cho đường dẫn `GET /api/backtests/ws`, dùng chung kiểm `Origin`, bắt buộc `WSS` trên production, xác thực cookie phiên và `WsSessionService` (đóng `4401` khi phiên bị thu hồi hoặc hết hạn). Kênh dùng bộ đếm giới hạn kết nối riêng `WS_BACKTEST_MAX_CONNECTIONS_PER_USER` (tách khỏi `WS_MAX_CONNECTIONS_PER_USER` của `/api/market-data/ws` để không tranh chấp quota giữa Realtime và Backtest; agent đề xuất theo ủy quyền của product owner) và chỉ truyền sự kiện server → client thuộc đúng `session.user.id`.
- Module tải trang cho `POST /api/strategies/preview` (`inputMode: "url"`) chỉ nhận `http:`/`https:`, phân giải DNS trước khi kết nối, chặn toàn bộ dải IP nội bộ/loopback/link-local/CGNAT/multicast (IPv4 và IPv6), tắt auto-redirect để tự kiểm tra lại IP trên tối đa **5 bước chuyển hướng**, giới hạn kích thước body tối đa **2 MB** và chỉ đọc nội dung văn bản/HTML trong thời hạn chờ tạo preview (SE-40, SE-46, SE-53; các giới hạn 5 bước redirect và 2 MB do agent đề xuất theo ủy quyền của product owner).

### Lý do

Tách kênh WebSocket giữ nguyên đặc tính tải đã kiểm chứng của Market Data Gateway và đơn giản hóa kiểm soát phân quyền theo `userId`. Kiểm tra IP trên từng bước redirect là biện pháp tối thiểu cần thiết để chặn SSRF qua redirect tới `127.0.0.1` hoặc metadata service nội bộ.

### Hệ quả

- `apps/api/src/index.ts` điều phối sự kiện HTTP `upgrade` theo pathname (`/api/market-data/ws` và `/api/backtests/ws`) và đóng cả hai gateway trong bước graceful shutdown.
- Phase 5 cần integration test cho cả URL trỏ thẳng tới `127.0.0.1` lẫn URL công khai trả `302` chuyển hướng tới địa chỉ nội bộ (SE-53).
- Xét lại nếu sản phẩm thêm trung tâm thông báo đa tính năng (Notification panel) cần gộp nhiều loại sự kiện người dùng vào một kênh `/api/events/ws` duy nhất.

## ADR-020: Bổ sung bước tín hiệu thoát riêng trong `simulateTrades` và nâng `ENGINE_VERSION` lên `1.1.0`

**Status:** Accepted (2026-12-01)

### Bối cảnh

ADR-015 bổ sung plugin `rule_set` có điều kiện thoát lệnh tách riêng khỏi điều kiện vào lệnh (`exitLong`, `exitShort`). Trong thứ tự khớp lệnh hiện tại (ADR-013), `simulateTrades` chỉ xử lý một chuỗi tín hiệu `BUY | SELL | HOLD` nên chỉ đóng lệnh bằng tín hiệu ngược chiều hoặc SL/TP. Cần quy định rõ thứ tự ưu tiên khi nến trước phát đồng thời tín hiệu thoát và tín hiệu vào lệnh để bảo toàn tính nhân quả (BT-48), khớp ở giá mở nến kế tiếp (BT-93), bất biến chi phí và vốn (BT-31, BT-109) và phản ánh thay đổi thuật toán qua `ENGINE_VERSION` (BT-91, BT-92, ADR-014) [[21]](#ref-21).

### Phương án đã xét

| Phương án                                                                                                                                                             | Dễ hơn                                                                                                                                                                                                                                       | Khó hơn                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A. Xử lý `pendingExitSignal` trước `pendingSignal` tại giá mở nến `i`, cấm mở lại cùng chiều vừa đóng trên cùng nến, giữ nguyên mọi bước SL/TP và kế toán của ADR-013 | Không đổi hành vi của bốn plugin cũ và `composite` (vì không có `generateExitSignals`); đóng lệnh thoát bảo thủ, không tạo vòng lặp đóng-rồi-mở lại cùng chiều ở cùng giá mở; giữ nguyên `closeReason = 'SIGNAL'` nên không cần migration DB | Cần bổ sung kiểm tra `closedSideThisBar` và nâng `ENGINE_VERSION` lên `1.1.0`                        |
| B. Cho `pendingSignal` chạy trước `pendingExitSignal`                                                                                                                 | —                                                                                                                                                                                                                                            | Nếu nến `i - 1` thỏa cả vào và thoát cùng chiều, lệnh vẫn giữ mở thay vì thoát theo điều kiện bảo vệ |

### Quyết định

Chọn phương án A, mở rộng bước xử lý tín hiệu chờ của ADR-013 (giữ nguyên toàn bộ công thức kế toán `float64`, open-gap SL/TP, intrabar SL trước TP và sàn vốn 0 USD của ADR-013):

- Thêm kiểu `EngineExitSignal = 'EXIT_LONG' | 'EXIT_SHORT' | 'EXIT_BOTH' | 'NONE'` trong `packages/shared` và phương thức tùy chọn `generateExitSignals?(candles, definition): EngineExitSignal[]` trên `StrategyPlugin`.
- Tại bước khớp ở giá mở của nến `i`, ngay sau bước open-gap SL/TP (BT-74) và trước bước khớp `pendingSignal`:
  1. Nếu đang giữ `LONG` và `pendingExitSignal` là `EXIT_LONG` hoặc `EXIT_BOTH`, đóng vị thế tại `candles[i].open` với `closeReason = 'SIGNAL'` và ghi nhớ chiều vừa đóng `closedSideThisBar = 'LONG'`. Tương tự với `SHORT` và `EXIT_SHORT`/`EXIT_BOTH`.
  2. Khi khớp `pendingSignal` (`BUY`/`SELL`), nếu chiều sắp mở trùng `closedSideThisBar`, bỏ qua mở mới trên nến `i`; chiều ngược lại vẫn được phép mở nếu thỏa `allowShort` và còn vốn dương.
- Cuối nến `i` (nếu không phải nến cuối), lưu cả `pendingSignal = signals[i]` và `pendingExitSignal = exitSignals?.[i] ?? 'NONE'` cho nến `i + 1` (BT-48).
- Nâng `ENGINE_VERSION` từ `'1.0.0'` lên `'1.1.0'` (ADR-014).

### Lý do

Đặt tín hiệu thoát trước tín hiệu vào và không mở lại cùng chiều trên cùng giá mở tránh giao dịch giả (churn) khi hai điều kiện trùng thời điểm, đồng thời giữ nguyên 100 % kết quả của bốn plugin và `composite` hiện có vì chúng không sinh `exitSignals`.

### Hệ quả

- Các run cũ lưu `engineVersion = '1.0.0'` sẽ hiển thị ghi chú đổi phiên bản engine khi xem lại theo quy tắc phiên bản engine (BT-92).
- Không cần migration database vì `backtest_trades.close_reason` tiếp tục dùng `'SIGNAL'` và snapshot lưu dạng `jsonb`.
- Golden tests hiện có cần cập nhật kỳ vọng `engineVersion: '1.1.0'` có chủ đích và bổ sung golden + property tests cho `rule_set` và `exitSignals`.

## ADR-021: Trích xuất Strategy từ mô tả và URL qua River AI bằng HTTP `fetch` và kiểm chặt bằng Zod

**Status:** Accepted (2026-12-01)

### Bối cảnh

`POST /api/strategies/preview` ở Phase 5 mới dùng template bắt từ khóa regex nên bỏ qua tham số người dùng nhập và không tạo được danh sách phần không chuyển được (SE-39) hay đánh giá đúng giả định (SE-38). Product owner chọn dịch vụ River AI (endpoint tương thích OpenAI `POST /v1/chat/completions`, mặc định model `deepseek-ai/DeepSeek-V4.1-Flash-1017`) để trích xuất mô tả tự nhiên hoặc nội dung trang công khai sang `ExecutableStrategyDefinition` (gồm bốn plugin đơn, `composite` và `rule_set` của ADR-015). Hệ thống phải giữ tổng thời gian preview trong giới hạn chờ (SE-40), chống prompt injection từ nội dung không tin cậy (SE-101), báo rõ lỗi khi dịch vụ không khả dụng hoặc chưa cấu hình thay vì trả rules giả (SE-99, SE-100), và hỗ trợ hai lớp kiểm thử: test tất định cho các kịch bản lỗi/timeout khó tạo trên mạng thật và test tích hợp/E2E chạy trực tiếp với API River AI thật (đọc `RIVER_API_KEY` từ `.env`).

### Phương án đã xét

| Phương án                                                                                                                                                                                                                        | Dễ hơn                                                                                                                                                                                                                                                        | Khó hơn                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| A. Gọi thẳng River AI bằng `fetch` chuẩn của Node 22 trong adapter `apps/api/src/providers/strategy/river-strategy-extractor.ts` sau port `StrategyAiExtractor`, ép JSON mode + validate Zod strict + tối đa 1 lần retry sửa lỗi | Không thêm dependency ngoài (`openai` SDK); truyền thẳng `AbortSignal` dùng chung ngân sách thời hạn chờ tạo preview (SE-40) giữa URL fetch và LLM call; dễ inject test double và chạy local HTTP stub trong Playwright E2E giống `BinanceMarketDataProvider` | Tự xử lý phân tích cấu trúc response Chat Completions và map HTTP status                                                 |
| B. Cài SDK `openai` chính thức                                                                                                                                                                                                   | Có sẵn type cho toàn bộ bề mặt OpenAI API                                                                                                                                                                                                                     | Kéo thêm gói lớn chỉ cho một endpoint non-streaming; vẫn phải viết wrapper, Zod validation và retry theo nghiệp vụ riêng |
| C. Tự động rơi về regex template khi thiếu `RIVER_API_KEY`                                                                                                                                                                       | Chạy local không cần cấu hình key                                                                                                                                                                                                                             | Làm người dùng và tester nhầm giữa rules do AI sinh và rules giả, trái yêu cầu minh bạch (SE-99)                         |

### Quyết định

Chọn phương án A:

- **Cấu hình môi trường (`packages/shared/src/schemas/env.schema.ts`):** thêm `RIVER_API_KEY` (bắt buộc khi `NODE_ENV=production`, tùy chọn ở `development`/`test`), `RIVER_BASE_URL` (mặc định `https://api.river.ai/v1`) và `RIVER_MODEL` (mặc định `deepseek-ai/DeepSeek-V4.1-Flash-1017`). Khi `RIVER_API_KEY` trống lúc gọi preview, API trả `503 PREVIEW_PROVIDER_UNAVAILABLE` (SE-99).
- **Ranh giới layer:** `StrategyService` sở hữu port `StrategyAiExtractor` (giống `StrategyPreviewFetcher` để tuân thủ rule `app-boundaries/provider-layers`); composition root `apps/api/src/index.ts` khởi tạo `createRiverStrategyExtractor` với `fetch`, `apiKey`, `baseUrl`, `model` và truyền vào service.
- **Ngân sách thời gian và kích thước văn bản:** một mốc thời gian chung cho toàn bộ request preview (SE-40). Với `inputMode: "url"`, văn bản thuần sau khi loại thẻ HTML được cắt tối đa **12.000 ký tự** trước khi gửi lên River AI (agent đề xuất để giữ đủ nội dung bài viết chiến lược trong khi giới hạn chi phí token và độ trễ). Phần thời gian còn lại sau khi tải trang được truyền vào `AbortSignal` của lời gọi LLM.
- **Chống prompt injection và kiểm chặt đầu ra:** nội dung mô tả hoặc trang web được bọc trong thẻ phân tách `<untrusted_strategy_source>` và system prompt chỉ thị bỏ qua mọi mệnh lệnh bên trong thẻ này (SE-101). Gọi với `temperature: 0`, `max_tokens: 2048` (agent đề xuất: đủ cho định nghĩa JSON `rule_set` độ sâu 2 kèm danh sách giả định và phần không chuyển được mà chặn phản hồi kéo dài gây quá hạn hoặc tốn token), `response_format: { type: "json_object" }`. Response được kiểm bằng Zod strict (`executableStrategyDefinitionSchema` cùng danh sách `assumptions`, `notConverted`, `timeframeAssumed`, `pairsAssumed`, `suggestedName`, `suggestedTags`). Nếu lần đầu sai schema, adapter thực hiện tối đa **1 lần thử sửa** trong ngân sách thời gian còn lại bằng cách gửi lại thông báo lỗi Zod (agent đề xuất: cho mô hình một cơ hội sửa lỗi cấu trúc mà không nhân nhiều vòng lặp làm vượt thời hạn chờ tạo preview SE-40); nếu vẫn sai thì trả `502 PREVIEW_INVALID_RESPONSE` (SE-100).
- **Ánh xạ lỗi và bảo mật log:** lỗi mạng, HTTP 401/403/429/5xx từ River AI trả `503 PREVIEW_PROVIDER_UNAVAILABLE`; quá hạn trả `504 PREVIEW_TIMEOUT`; kết quả không có strategy hỗ trợ trả `422 PREVIEW_NO_STRATEGY` (SE-13). Log `pino` chỉ ghi `event`, `userId`, `inputMode`, `model`, `promptVersion`, `durationMs`, `tokenUsage`, `strategyKind`, `notConvertedCount`, `outcome`; không ghi `RIVER_API_KEY`, nội dung prompt hay văn bản trang web.

### Lý do

Dùng `fetch` chuẩn giữ bề mặt phụ thuộc tối giản, kiểm soát chính xác `AbortSignal` cho thời hạn chờ tạo preview (SE-40) dùng chung với SSRF fetcher, và tách ranh giới provider rõ ràng để chạy test tích hợp và Playwright E2E trên local stub mà không tiêu tốn token hay gây flaky.

### Rủi ro chấp nhận

Đầu ra của mô hình ngôn ngữ có thể biến thiên nhẹ giữa các lần gọi hoặc khi River AI cập nhật snapshot model; rủi ro này được kiểm soát bằng `temperature: 0`, phiên bản prompt cố định (`promptVersion`), kiểm chặt Zod và hiển thị đầy đủ rules/giả định/JSON để người dùng duyệt trước khi lưu (SE-52).

### Hệ quả

- Bổ sung trường `longRules`, `notConverted`, `timeframeAssumed`, `pairsAssumed`, `canSave`, `exitSummary` và `shortRuleText` cho phép chuỗi rỗng khi không có chiều SHORT vào `strategyPreviewResponseSchema` trong `packages/shared`.
- Kiểm thử tách hai lớp: (1) unit/contract test với `fetch` giả lập (gồm `504` timeout bằng đồng hồ/timeout ngắn tiêm vào) và Playwright E2E qua local HTTP stub tại `RIVER_BASE_URL` cho các lỗi tất định (`503`, `502` sau retry sửa lỗi, `422`, chặn lưu thiếu exit); (2) bộ live test tích hợp và Playwright E2E bật bằng `RIVER_LIVE_TEST=true` gọi trực tiếp API River AI thật qua `RIVER_API_KEY` trong `.env`, kiểm chứng trích xuất `rule_set` đa điều kiện, tiếng Việt, từ chối prompt không phải strategy (SE-13), phòng thủ prompt injection (SE-101) và chạy backtest thật trên Worker.
- Xét lại nếu sản phẩm cần streaming từng phần câu trả lời lên UI hoặc hỗ trợ người dùng tự chọn nhiều nhà cung cấp LLM khác nhau.

## ADR-022: Đánh chỉ số miền Search hữu hạn bằng segment và mixed-radix

**Status:** Accepted (2026-12-03)

### Bối cảnh

Search cần miền grid hữu hạn, kích thước sau lọc chính xác và sinh không lặp (DI-54, DI-57, DI-59–DI-62) [[27, Miền tìm kiếm và dữ liệu đánh giá]](#ref-27).
Tích block, subset, voting và weights có thể lớn hơn nhiều so với ngân sách đánh giá.
Quyết định kỹ thuật này theo ủy quyền của product owner trong Phase 3 [[28, Phase 3 Decisions]](#ref-28).

### Phương án đã xét

| Phương án                                        | Dễ hơn                                              | Khó hơn                                                                 |
| ------------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------- |
| Dựng toàn tích Cartesian rồi shuffle             | Tra candidate và đếm đơn giản                       | Bộ nhớ tăng theo toàn miền trước khi có kết quả đầu tiên                |
| Sinh độc lập rồi bỏ candidate trùng              | Ít cấu trúc chỉ mục ban đầu                         | Tốn lượt sinh gần hết miền, khó xác nhận exhaustion và xác suất sau lọc |
| Bảng biến thể từng block, segment và mixed-radix | Đếm chính xác, tra rank bất kỳ, không lưu toàn tích | Cần kiểm thứ tự trục, subset và quyền sở hữu weights                    |

### Quyết định

Chọn bảng biến thể từng block với segment theo subset và voting.
Mỗi segment dùng mixed-radix để tra candidate từ rank `bigint`.
Raw count và valid count dùng cùng factors. Hiệu hai count là số candidate bị loại do tuple chéo.
Generator hoán vị rank bằng sparse Fisher-Yates với rejection sampling trên `bigint`.
Thứ tự trục, segment, vector weights và phép lấy mẫu nằm trong thiết kế Search [[29, Miền được đánh chỉ số]](#ref-29).

### Lý do

Kích thước miền không phụ thuộc bộ nhớ đủ để lưu từng candidate.
Rank hữu hạn cho phép chứng minh không lặp và biết chính xác khi hết miền.
Tách bảng biến thể giữ validation chéo gần schema của từng Strategy.

### Rủi ro chấp nhận

Bảng biến thể vẫn tăng theo tích tham số của một block.
Map hoán vị tăng theo số rank đã sinh. Caller phải thực thi budget đánh giá đã duyệt [[27, Quy tắc thực thi và điều khiển]](#ref-27).
Sai thứ tự radix hoặc ghép weight sai block có thể đổi candidate dù count đúng.

### Hệ quả

Test phải kiểm count, rank biên, tuple bị loại và cặp block-weight bằng oracle độc lập.
Xét lại khi đo cho thấy bảng biến thể một block hoặc map đã sinh vượt ngân sách bộ nhớ.
Một biểu diễn mới vẫn phải giữ count chính xác và đổi version nếu thứ tự sinh thay đổi.

## ADR-023: Tách generator thuần có phiên bản và canonical identity khỏi đánh giá và I/O

**Status:** Accepted (2026-12-03)

### Bối cảnh

Thêm cách sinh candidate không được sửa backtester, evaluator hoặc ranking (QA-02, QA-20) [[11, Modifiability]](#ref-11).
Search cần cố định input và tái lập thứ tự theo seed, phiên bản cùng bộ nến (DI-66, DI-106–DI-108) [[27]](#ref-27).
Quyết định này theo ủy quyền của product owner trong Phase 3 [[28, Phase 3 Decisions]](#ref-28).

### Phương án đã xét

| Phương án                                                | Dễ hơn                                                   | Khó hơn                                                      |
| -------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------ |
| Generator tự tải nến, đánh giá và ghi kết quả            | Ít thành phần orchestration ban đầu                      | Khó thay thuật toán, replay phụ thuộc I/O và thứ tự hoàn tất |
| ID từ tên hoặc sequence                                  | ID ngắn, dễ đọc                                          | Không nhận ra cùng định nghĩa khi đổi tên hoặc thứ tự sinh   |
| Generator thuần có version, identity từ định nghĩa chuẩn | Test tất định, dùng lại engine và nhận diện cùng quy tắc | Cần chuẩn hóa block-weight và giữ version khi đổi thuật toán |

### Quyết định

Shared sở hữu schema cấu hình và candidate. Engine sở hữu SearchSpace, identity và `StrategyGenerator` không I/O.
Generator nhận seed cụ thể, trả candidate có sequence, identity và executable definition hoặc `null` khi hết miền.
Random và Domain-guided dùng cùng cơ chế lấy mẫu, khác miền subset đủ điều kiện.
Phiên bản thuật toán đầu là `1.0.0` theo execution design, để có mốc replay trước khi triển khai [[28]](#ref-28).
Identity là canonical JSON của executable definition đã parse, không chứa tên hoặc sequence.
Composite ghép block với weight trước sắp xếp. Majority chuẩn hóa weights thành một, Weighted chia weights cho tổng.
Input và output tách khỏi caller để caller không sửa ngược miền Search.
Warm-up lấy qua `StrategyRegistry`. Backtest và Score dùng lại engine hiện có [[29, Ranh giới engine hiện có]](#ref-29).

### Lý do

Contract executable definition cho phép pipeline đánh giá nhận candidate mà không biết thuật toán sinh.
Canonical identity giữ nghĩa candidate khi đổi tên hoặc đổi thứ tự biểu diễn.
Seed và thứ tự chuẩn tách replay logic khỏi tốc độ đánh giá và mức song song.

### Rủi ro chấp nhận

Replay bằng cách sinh lại rồi bỏ prefix tốn thời gian theo prefix đã sinh.
Identity JSON dài hơn hash nhưng không cần giải quyết collision của hash.
Generator không bảo đảm kết quả được nhận đúng một lần. Persistence và recovery phải bảo vệ điều đó ở giai đoạn sau.

### Hệ quả

Snapshot sau này phải giữ phiên bản generator cùng phiên bản strategy, engine, Score và dữ liệu nến thực tế.
Không dùng version generator thay cho các phiên bản thực thi đó.
Xét lại biểu diễn identity khi storage hoặc độ dài truyền tải trở thành vấn đề đo được.
Xét đổi generator version khi PRNG, indexing hoặc normalization làm thay đổi thứ tự hay nghĩa candidate.
Đánh giá, stop enforcement, retry và recovery giữ ngoài interface generator [[29, Luồng đánh giá và phần chuyển giao]](#ref-29).

## ADR-024: Lưu vòng đời Search trong PostgreSQL và áp dụng kết quả theo thứ tự sinh

**Status:** Accepted (2026-12-03)

### Bối cảnh

Search phải giữ kết quả qua Pause, Stop và worker crash (DI-15, DI-75, DI-77, DI-88) [[27]](#ref-27).
Kết quả song song không được đổi ý nghĩa vòng hoặc chuỗi lỗi theo thứ tự hoàn tất (DI-70, DI-72, DI-112).
Capacity và time budget phải có giới hạn khi mất liên lạc (DI-76, DI-83, DI-111).
Agent chốt thiết kế theo ủy quyền của product owner trong Discovery Phase 4.
Chi tiết transition và recovery thuộc vòng đời Search [[26, Vòng đời Search và recovery (thiết kế Discovery Phase 4)]](#ref-26).

### Phương án đã xét

| Phương án                                                   | Dễ hơn                                       | Khó hơn                                                        |
| ----------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| Dùng trạng thái queue và biến trong coordinator             | Ít bản ghi ứng dụng                          | Không phục hồi được counters, lệnh cũ và kết quả sau crash     |
| Nhận kết quả theo thứ tự thread xong                        | Hiển thị nhanh từng completion               | Thứ tự lỗi, ngưỡng dừng và replay thay đổi theo mức song song  |
| Ledger bền, khóa phiên, fencing và acceptance theo sequence | Giữ một lịch sử quyết định dù queue giao lại | Cần dispatcher, recovery và chỗ giữ kết quả chờ sequence trước |

### Quyết định

PostgreSQL sở hữu trạng thái phiên và ledger candidate.
Lệnh, admission, acceptance và terminal transition tuần tự hóa bằng khóa hàng phiên.
Command revision tách khỏi revision dữ liệu hiển thị.
Generator dựng lại bằng seed và phiên bản, bỏ prefix đã phát bền.
Mỗi admission lưu candidate và ý định dispatch nguyên tử.
Queue và NOTIFY chỉ truyền tín hiệu có thể giao lại.

Completion bền tách khỏi acceptance.
Coordinator áp dụng prefix liên tục theo sequence.
Chỗ giữ budget gồm candidate đang chạy và completion đang chờ.
Vòng logic chỉ mở rộng trong vòng hiện tại, không vượt ranh giới vòng.
Pause giữ vòng dở. Stop chặn acceptance còn lại ngay tại transaction kết thúc.

Lease và epoch bảo vệ quyền ghi của coordinator.
Permit vật lý chỉ trả khi thread dừng hoặc supervisor chứng minh process sở hữu đã chết.
Lease hết chỉ làm permit cách ly, không cho phép chạy thread thay thế.
Phục hồi không an toàn sau lịch retry hữu hạn làm phiên Failed.
Permit vẫn cách ly cho tới khi có bằng chứng dừng.
Thiết kế không hứa tiếp tục thực thi khi không kiểm tra được host.

Tại acceptance boundary, điều kiện Completed có ưu tiên trước ngưỡng chuỗi lỗi. Agent chốt thứ tự này theo ủy quyền của product owner vì phiên phải dừng tại điều kiện đầu tiên đạt. Candidate lỗi vẫn còn trong audit. Đổi lại, phiên có thể Completed dù candidate cuối cũng chạm ngưỡng lỗi.

Terminal transaction giữ kết quả đã nhận và tạo ý định thông báo duy nhất.
Xóa tài khoản fence mọi công việc, không tạo thông báo.
Clock dùng timestamp DB, bao gồm Pausing, chờ tài nguyên và recovery.
Các giá trị lease, nhịp kiểm và lý do chọn nằm trong vòng đời Search [[26]](#ref-26).
Schema và wire contract có tài liệu sở hữu riêng [[25]](#ref-25) [[15]](#ref-15).

### Lý do

Ledger bền tách tính đúng của nghiệp vụ khỏi việc queue giao ít nhất một lần.
Acceptance theo sequence giữ failure streak và vòng trì trệ ổn định.
Tách budget reservation khỏi permit vật lý ngăn cả vượt giới hạn thành công và cấp CPU trùng.
Fencing bảo vệ dữ liệu trong khi cách ly permit bảo vệ giới hạn thực thi.
Clock phía DB không mất thời gian đã tiêu khi coordinator restart.

### Rủi ro chấp nhận

Candidate chậm ở đầu prefix có thể giữ kết quả phía sau chờ.
Timeout và retry có giới hạn chặn việc chờ vô hạn.
Host chưa kiểm tra dừng có thể giữ capacity dù phiên đã Failed.
Cần supervisor chứng minh process chết để khôi phục capacity an toàn.
Khóa hàng phiên tăng contention, nên transaction không chạy engine hoặc tải nến bên trong.
Vòng cuối có thể dở khi deadline hoặc Stop thắng acceptance.

### Hệ quả

Phase 5 phải kiểm crash trước dispatch, trong thread, sau completion và sau acceptance.
Cũng phải kiểm Stop cạnh tranh acceptance, Pause cạnh tranh deadline và epoch cũ gửi kết quả muộn.
Recovery phải giữ counters và lịch retry bền.
Phải đo thời gian chờ đầu prefix, contention và mức sử dụng permit trước khi đổi cơ chế.
Xét lại khi kết quả đo chứng minh acceptance có thứ tự hoặc PostgreSQL là nút thắt.
Cơ chế mới vẫn phải giữ ý nghĩa vòng, stop boundary và kết quả đã chấp nhận.
Phase 5 triển khai liveness process và permit quarantine; cơ chế nằm trong [Lifecycle](20-state-machine.md#vòng-đời-search-và-recovery-phase-5) và quyết định heartbeat process (ADR-029).

## ADR-025: Giữ ledger Search, snapshot dùng chung và truy vấn Top-K từ kết quả đã nhận

**Status:** Accepted (2026-12-03)

### Bối cảnh

Search phải giữ định nghĩa, kết quả và input để audit và replay (DI-99, DI-106–DI-108) [[27]](#ref-27).
Retry tạo phiên mới nhưng giữ seed và input còn hiệu lực (DI-114).
Đổi display sort chỉ sắp lại tập Top-K theo Score (DI-91–DI-95).
Lifecycle yêu cầu acceptance theo sequence, dispatch bền và permit không tự giải phóng khi lease hết [[26]](#ref-26).
Agent chốt thiết kế theo ủy quyền của product owner trong Discovery Phase 4.

### Phương án đã xét

| Phương án                                                               | Dễ hơn                                                        | Khó hơn                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| Chỉ giữ Top-K và gọi lại provider khi replay                            | Ít dữ liệu                                                    | Mất candidate ngoài Top-K và không bảo đảm bộ nến cũ      |
| Mỗi phiên sao chép toàn bộ candle input                                 | Cleanup riêng từng phiên                                      | Retry nhân bản dữ liệu lớn dù input không đổi             |
| Ledger đầy đủ, snapshot cùng owner dùng chung, Top-K truy vấn từ ledger | Giữ audit và input chính xác, không đồng bộ thêm bảng ranking | Cần khóa tham chiếu snapshot, indexes và cleanup đúng hạn |

### Quyết định

Chọn ledger candidate và attempt riêng, snapshot bất biến khi publish, durable dispatch và notification duy nhất theo phiên.
Schema, cột, khóa, indexes và các đơn vị transaction thuộc tài liệu persistence [[25, Schema Search và Top-K (thiết kế Discovery Phase 4)]](#ref-25).
Start giữ session và cấu hình trước I/O. Publish input chỉ hoàn tất placeholder hợp lệ dưới khóa phiên.
Retry dùng snapshot ready cùng owner và giữ snapshot tới khi mọi phiên tham chiếu hết vòng đời.
Lỗi trước publish chưa có bộ nến hợp lệ. Retry giữ settings/seed và tải input mới, phải báo rõ khác biệt này.

Top-K chọn accepted success có trade theo Score, Max DD, Return và sequence.
Display sort chỉ thay thứ tự bên ngoài tập đó. Không lưu bảng Top-K riêng.
Giữ toàn bộ attempted definitions, final metrics và lỗi tới hạn, không giữ trades đầy đủ của từng candidate.
Identity lưu canonical JSON, SHA-256 chỉ phục vụ index và luôn đối chiếu nguyên identity khi digest trùng.
Tiền và metrics dùng numeric không giới hạn scale, không làm tròn thêm Score trước ranking.
Score version dùng artifact digest khi không có version riêng, không tạo semver giả.

Permit cách ly tồn tại độc lập khỏi session và account đã xóa cho tới khi có proof dừng.
Operation tombstone giữ tới khi xóa account. Key hết hạn không tạo phiên mới.
Đường đọc kiểm owner và expiry trong truy vấn, không chờ physical cleanup.
Library giữ bản sao độc lập, không tham chiếu vòng đời Search.

### Lý do

Ledger là nguồn duy nhất cho counters, ranking và audit, nên replay queue không tạo kết quả trùng.
Snapshot dùng chung tránh sao chép nến khi Retry nhưng không cho phiên nguồn quyết định hạn của phiên mới.
Truy vấn Top-K trên partial index tránh cập nhật hai nguồn kết quả trong mỗi acceptance.
Permit độc lập giữ giới hạn vật lý ngay cả khi dữ liệu sản phẩm đã xóa.

### Rủi ro chấp nhận

Ledger và operation tombstone tăng dung lượng theo số lần Start và số candidate đã thử.
Đường đọc Top-K cần đo với workload Search, không suy diễn hiệu năng từ index.
Snapshot cần artifact cũ để replay đúng, chỉ lưu version string không đủ bảo đảm khả năng chạy lại.
Permit chưa có proof dừng có thể giữ capacity lâu sau khi phiên kết thúc.

### Hệ quả

Phase 5 phải kiểm expiry cạnh tranh Retry, Save, export và account deletion.
Phải kiểm SQL ranking với số âm, Score bằng nhau, zero trades và candidate rời Top-K.
Phải kiểm crash trước publish input, sau admission và sau completion, cùng notification phát lại.
Xét lại snapshot sharing khi đo thấy khóa cleanup hoặc lưu trữ PostgreSQL là nút thắt.
Xét lại query Top-K khi đo thấy partial index không đáp ứng ngân sách đọc Leaderboard.
Mọi thay đổi vẫn phải giữ ownership, thời hạn truy cập và ledger acceptance duy nhất.
Phase 5 triển khai cơ chế này; artifact và Node major nằm trong [Data Model & Persistence](21-database.md#schema-search-và-top-k-phase-5) và quyết định artifact replay (ADR-028).

## ADR-026: Dùng HTTP snapshot có revision và WebSocket hint cho Search

**Status:** Accepted (2026-12-03)

### Bối cảnh

Search cần seed và kích thước miền trước Start (DI-62, DI-64) [[27]](#ref-27).
Mất response Start không được tạo phiên kép (DI-81).
Control cũ phải trả trạng thái hiện tại, reconnect phải đọc dữ liệu bền (DI-82, DI-87).
Thông báo terminal phải còn khi người dùng offline (DI-90).
Lifecycle và persistence đã chọn hai revision và notification bền [[26]](#ref-26) [[25]](#ref-25).
Agent chốt contract theo ủy quyền của product owner trong Discovery Phase 4.

### Phương án đã xét

| Phương án                                          | Dễ hơn                                           | Khó hơn                                                     |
| -------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| Mở rộng MSW với state cục bộ và WS delta           | Ít sửa UI ban đầu                                | Thiếu identity, revision, expiry và khôi phục mất event     |
| Event log có replay qua WS                         | Client tiếp tục từ offset                        | Thêm retention, replay và ordering toàn tài khoản           |
| HTTP snapshot theo phiên, operation key và WS hint | REST khôi phục độc lập transport, owner scope rõ | Thêm request đọc và conflict khi dữ liệu đổi giữa các trang |

### Quyết định

Chọn prefix /api/search, shared schemas strict và preflight trả configuration đã có seed.
Start kiểm preflight digest, giữ operation key trước I/O rồi trả session đã reservation.
Retry công bố retained_snapshot và reload_input theo trạng thái input nguồn.
Reload chỉ áp dụng khi nguồn lỗi trước publish input, không giả vờ giữ bộ nến chưa có.
Start/Retry cùng key/digest trả cùng phiên. Tombstone hết hạn không tạo phiên mới.
Control dùng command revision. Dữ liệu dùng event revision.
Detail, candidate và Leaderboard khác revision phải đọc lại, không ghép snapshot.

WS chỉ gửi hint sau commit, terminal event dùng identity notification bền.
Reconnect đọc REST và notification, không replay event log.
Queue chỉ mang identity dispatch/fencing, bus chỉ mang metadata nhỏ có owner.
API kiểm quyền/expiry trước response, action và WS.
Contract và bản đồ thay MSW thuộc API Contracts [[15, Search HTTP và WebSocket (thiết kế Discovery Phase 4)]](#ref-15).

### Lý do

HTTP snapshot và operation key giữ hành vi khi response mất hoặc tab mở lại.
Hai revision tránh progress làm hỏng control hợp lệ nhưng vẫn phát hiện snapshot cũ.
Hint nhỏ không đưa Top-K vào NOTIFY và không biến transport thành nguồn sự thật.
Notification bền đáp ứng offline mà không cần event log toàn hệ thống.

### Rủi ro chấp nhận

Phiên thay đổi nhanh có thể làm pagination nhận nhiều SNAPSHOT_CHANGED.
Export ổn định có thể cần chờ terminal thay vì giữ snapshot DB qua nhiều request.
Preflight phải tính miền trước Start và kiểm lại phiên bản khi reservation.
Operation tombstone tăng metadata tới khi account bị xóa.

### Hệ quả

Phase 5 phải chuyển client và MSW cùng shared wire schemas.
Phải kiểm response Start mất, key sai body, Pause drain, Stop muộn và Retry input mode.
Phải kiểm revision lệch, event trùng, bus mất kết nối và offline notification.
Phải kiểm owner masking và expiry cạnh tranh Save, Re-test và download.
Xét lại WS hint khi tải REST đo được vượt ngân sách hoặc cần replay ngoài retention hiện tại.
Mọi thay đổi vẫn phải giữ kết quả đã nhận, ownership và giới hạn lifecycle.
Phase 5 triển khai contract này; queue, dispatcher và gateway nằm trong [API Contracts](22-api-endpoints.md#queue-dispatcher-và-bus-search).

## ADR-027: Search kiểm owner và expiry tại boundary, dùng quota riêng và bản sao Library độc lập

**Status:** Accepted (2026-12-03), theo ủy quyền của product owner.

### Bối cảnh

Search phải cách ly owner, ngừng truy cập khi hết hạn và dừng dữ liệu sau xóa account (DI-115–DI-117).
Save phải tạo bản sao Library độc lập, không mất theo retention của Search (DI-103).
Các driver này thuộc Discovery [[27]](#ref-27).
WS chỉ gửi hint nên cần fallback REST đủ mới cho quan sát loop (QA-08) [[11]](#ref-11).

### Phương án đã xét

- Tin ID hoặc quyền từ UI: ít truy vấn nhưng client có thể sửa request và dữ liệu đã tải có thể hết hạn.
- Chỉ kiểm quyền lúc mở socket hoặc download: ít chi phí nhưng kết nối dài có thể tiếp tục sau thu hồi.
- Kiểm quyền tại mỗi boundary, fence ghi và quota riêng: tăng truy vấn nhưng giữ cách ly qua REST, WS và Worker.

### Quyết định

Chọn kiểm owner và expiry trong snapshot đọc hoặc transaction ghi, trước khi lộ metadata.
Mutation Search yêu cầu cookie session, JSON strict và Origin khớp origin cấu hình.
Stream kiểm known expiry trước mỗi chunk, kiểm DB định kỳ riêng cho thu hồi và xóa account.
Worker coi queue/bus là tín hiệu, đối chiếu owner, token, epoch và snapshot từ DB trước thực thi hoặc ghi.
Save sao chép definition sang Library bằng transaction hiện có, không tạo FK Library tới Search.
Quota socket/stream và rate limit dùng cùng account trên mọi API instance.
Các giá trị vận hành và lý do nằm trong Search security [[2]](#ref-2), không thay budget hoặc retry của UC.
Audit phân trang attempt riêng thay vì giả định toàn bộ recovery attempts luôn nhỏ [[15]](#ref-15).

### Lý do

Expiry không phụ thuộc cleanup vật lý. Queue giao lại không được khôi phục dữ liệu sau xóa account.
Quota riêng giữ tài nguyên Search có giới hạn mà không chiếm quota kết nối của Market Data hoặc Backtest.
REST fallback phục hồi khi WS còn kết nối nhưng mất hint.

### Rủi ro chấp nhận

Polling, kiểm quyền stream và registry quota làm tăng tải DB hoặc chi phí điều phối.
Thu hồi không thể lấy lại byte client đã nhận.
Quota nhiều instance cần adapter dùng chung trước khi mở rộng deploy.
Rate limit chặn lạm dụng thông thường, không thay phép đo CPU và dung lượng thực tế.

### Hệ quả

Phase 5 phải kiểm owner/expiry trên mọi route, lỗi masking và race Save/Retry với cleanup/xóa account.
Phải kiểm socket bị thu hồi, download tới hạn và job cũ sau cascade.
Phải đo fallback và quota khi nhiều tab reconnect, rồi xét lại giá trị vận hành nếu tải vượt ngân sách.
Giữ accepted counters, retry schedules và fencing đã chốt trong lifecycle.
Phase 5 triển khai boundary này; giới hạn registry hiện tại nằm trong [Security](23-security.md#search-security-phase-5).

## ADR-028: Replay Search bằng artifact ESM pin theo digest, ABI và Node major

**Status:** Accepted (2026-12-05)

### Bối cảnh

Search phải chạy lại cùng candidate, nến và engine để audit (DI-106–DI-108, DI-128) [[27]](#ref-27).
Chạy engine source của deploy hiện tại làm kết quả đổi khi code engine hoặc V8 đổi.
Snapshot chỉ giữ version string không đủ bảo đảm code cũ còn chạy được [[25]](#ref-25).
Phase 5 cần một đường thực thi duy nhất cho cả phiên mới và phiên replay, không có nhánh phụ chỉ dùng khi test.
Product owner chọn full artifact replay ngày 2026-12-04; agent chốt ABI và Node major theo ủy quyền của product owner.

### Phương án đã xét

| Phương án                                             | Dễ hơn                                                    | Khó hơn                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| Chạy source engine hiện tại                            | Không thêm bảng và build                                  | Kết quả replay đổi theo deploy; audit không tái lập                     |
| Lưu toàn bộ `node_modules` của engine                 | Không cần bundle                                          | Dung lượng lớn, import không tất định, khó kiểm ABI                     |
| Một artifact ESM tự chứa, pin digest, ABI và Node major | Replay đúng code, một đường chạy cho mọi phiên            | Tăng dung lượng DB; đổi Node major làm artifact cũ không chạy           |

### Quyết định

Build `packages/engine/dist/search-engine-artifact.mjs` bằng esbuild, từ chối external import, ghi digest SHA-256 và metadata [[30]](#ref-30).
Artifact export ABI 1 gồm `SEARCH_ENGINE_ABI_VERSION`, `describeArtifact`, `openSearchStream` và `evaluateSearchCandidate`.
API và Worker đăng ký artifact hiện tại vào `search_engine_artifacts` lúc boot với `ON CONFLICT DO NOTHING`.
Snapshot tham chiếu artifact bằng `build_digest`; manifest giữ Node major tại Reserve Start.
Worker nạp byte theo digest, kiểm SHA-256, kiểm ABI, ghi file tạm và import; loader cache một promise cho mỗi digest [[31]](#ref-31).
Coordinator và evaluate handler đều dùng loader này, nên không có đường chạy source engine riêng cho Search.
Node major khác manifest làm API từ chối Retry với `REPLAY_UNAVAILABLE`; coordinator và loader cũng từ chối chạy artifact. ABI mới phải giữ ABI 1 gọi được, nếu không snapshot cũ cũng trả `REPLAY_UNAVAILABLE`.
Lifecycle rules chạy từ code hiện tại, không từ artifact, vì đó là rule sản phẩm đã duyệt.

### Lý do

Digest nối đúng byte code đã tạo kết quả, không chỉ một nhãn version.
Một artifact tự chứa loại bỏ phụ thuộc `node_modules` của môi trường replay.
Một đường thực thi giúp test và production dùng cùng cơ chế, tránh nhánh replay chỉ được kiểm khi có sự cố.

### Rủi ro chấp nhận

Artifact trong DB tăng dung lượng theo số engine version được dùng.
Pin Node major làm replay thất bại sau nâng Node, dù code engine không đổi.
ABI 1 phải giữ tương thích lâu hơn một phiên bản engine; thay đổi phá vỡ ABI làm mất replay của snapshot cũ.
Build artifact là bước bắt buộc trước khi chạy API/Worker Search.

### Hệ quả

Dev và CI phải chạy `pnpm --filter @crypto-force/engine build` trước khi khởi động Search.
Cleanup chỉ xóa artifact ngoài digest đang bảo vệ khi không còn snapshot tham chiếu.
Xét lại pin Node major khi có yêu cầu replay xuyên major; khi đó cần kiểm tương thích V8 thay vì bỏ rule.
Xét lại lưu artifact khi đo dung lượng DB hoặc thời gian nạp vượt ngân sách.

## ADR-029: Dùng heartbeat process và self-fence để giữ uy tín lease Search

**Status:** Accepted (2026-12-05)

### Bối cảnh

Search phải phục hồi sau crash và không chạy hai thread cho cùng candidate (DI-88, DI-110, DI-111, QA-24) [[27]](#ref-27).
Lease hết hạn cho phép coordinator mới tiếp quản, nhưng không chứng minh thread cũ đã dừng.
Permit vật lý bảo vệ capacity; trả permit sai có thể chạy quá capacity.
Pg-boss không giữ trạng thái nghiệp vụ và không chứng minh process đã chết.
Product owner chọn heartbeat lease và self-fence ngày 2026-12-04; agent chốt thời gian theo ủy quyền của product owner.

### Phương án đã xét

| Phương án                                      | Dễ hơn                                             | Khó hơn                                                       |
| ---------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| Chỉ dựa vào lease coordinator                  | Ít bảng và ít nhịp                                 | Không biết thread cũ còn chạy; có thể cấp CPU trùng            |
| Dựa vào advisory lock hoặc session DB          | Không cần heartbeat riêng                          | Mất lock không chứng minh thread dừng; khó phân biệt host chết |
| Heartbeat process, self-fence và permit cách ly | Chứng minh process chết, giữ capacity an toàn      | Trễ tối đa 30 giây; cần bảng process và proof dừng             |

### Quyết định

Mỗi Worker tạo `process_incarnation` và ghi `search_worker_processes` lúc boot [[32]](#ref-32).
Process gia hạn heartbeat mỗi 5 giây. Process khác coi incarnation chết khi heartbeat cũ hơn 30 giây theo giờ DB.
Process tự fence khi 15 giây không gia hạn thành công theo đồng hồ monotonic của chính nó: dừng Search thread pool, chờ tối đa 10 giây rồi `process.exit(1)` nếu chưa dừng.
Hai stop proof hợp lệ là `thread_idle` và `thread_terminated`; permit chỉ được trả khi handler ghi một proof đó [[33]](#ref-33).
Cleanup hoặc xóa account chuyển permit `held` sang `quarantined`, bỏ liên kết account/session/candidate và giữ capacity.
Permit của process chết được giải phóng với proof `process_dead`; permit chưa có proof không được cấp lại.

### Lý do

Heartbeat tách "process còn sống" khỏi "job còn trong queue", nên dispatch lại không cấp CPU trùng.
Self-fence dừng thread trước khi process biến mất, giảm khả năng ghi kết quả sau khi mất quyền.
Quarantine giữ giới hạn capacity đúng cho tới khi có bằng chứng dừng, thay vì giải phóng theo lease.

### Rủi ro chấp nhận

Một host mất mạng có thể giữ capacity tới 30 giây trước khi bị coi là chết.
Đồng hồ DB và đồng hồ monotonic của process phải cùng được kiểm trong test.
Self-fence dừng toàn bộ Search thread pool của process, không chỉ một candidate.
Report hội tụ Phase 5 ghi `passed: true` cho recovery trên host local [[34]](#ref-34).

### Hệ quả

Recovery test phải dùng process mới và kiểm proof, không tái dùng object trong cùng process.
Giữ permit cách ly thay vì hạ capacity khi chưa chứng minh process chết.
Xét lại thời gian heartbeat/self-fence khi đo thấy phục hồi vượt ngân sách hoặc giữ capacity quá lâu.
Xét lại heartbeat khi deploy nhiều host cần adapter liveness dùng chung.

## ADR-030: Giữ pg-boss khi bằng chứng Search chưa đủ để chọn queue thay thế

**Status:** Accepted (2026-12-06)

### Bối cảnh

Search cần kiểm tra mở rộng worker, observability, cô lập API và integrity đa tài khoản (QA-03, QA-08, QA-21, QA-22) [[11]](#ref-11).
Lần đo ngày 2026-12-07 chạy đủ bốn tier `1, 2, 4, 8` tại HEAD `eef8e9d`, mỗi tier 64 candidates, seed `20261206` và 100.000 nến tổng hợp [[42]](#ref-42).
Cây làm việc sạch khi đo; manifest ghi phần cứng, dirty paths, digest artifact và hashes build trước/sau [[43]](#ref-43).
Các attempt rời rạc trước đó vẫn nằm trong `scaling-and-isolation-v1` và `scaling-and-isolation-v2`; summary và manifest của v1 giữ nguyên [[35]](#ref-35) [[36]](#ref-36).

| N | Candidates | Wall ms | Candidates/min | Speedup | Scaling factor | API read p95, ms | Control ack p95, ms | Overhead ratio, policy | Overhead ratio, attribution | Max lock waits | Max ungranted locks | Worker peak CPU, % một core | Worker peak RSS, bytes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 64 | 139689 | 27.48963769516569 | 1 | 1 | Không đo | Không đo | 0.9435397194547331 | 0.9425366864655569 | 1 | 0 | 102.55791505791505 | 387170304 |
| 2 | 64 | 80240 | 47.85643070787637 | 1.7408898305084746 | 1.1488377753437995 | Không đo | Không đo | 0.8939887534943339 | 0.8582419420168953 | 2 | 1 | 296.5998043052838 | 580505600 |
| 4 | 64 | 115468 | 33.255967021166036 | 1.2097637440676206 | 3.3064307139431164 | Không đo | Không đo | 0.9264524074405821 | 0.5779780366275074 | 3 | 1 | 310.9756097560976 | 1119088640 |
| 8 | 64 | 167162 | 22.971728024311744 | 0.8356504468718967 | 9.573380867498514 | 1365.0529999999562 | 755.5487999999896 | 0.9297478968702165 | 0.6821563440649816 | 7 | 6 | 295.2525724976614 | 1623011328 |

Scaling factor là `T(N) / (T(1) / N)`; ngưỡng đạt của hệ số mở rộng là `1.2` (QA-03).
Integrity đa tài khoản đạt: không có sequence trùng và không có candidate thuộc tài khoản khác ở cả bốn tier (QA-22).
Observability đạt: 228 mẫu có đủ năm field và dữ liệu tươi (QA-08).
Artifact và compiled bundle không đổi trong suốt lần đo. Process cleanup hoàn tất cho cả bốn tier.

Cô lập API không đạt ở tier 8 (QA-21).
Có 448 request đọc, 0 request lỗi, p95 `1365.0529999999562 ms`, vượt ngân sách `500 ms`.
Tám acknowledgement điều khiển có p95 `755.5487999999896 ms`, nằm dưới ngân sách `1 s`.
Vì vậy lỗi nằm ở đường đọc chứ không ở đường điều khiển.

Tier 1 và tier 2 đạt hệ số mở rộng. Tier 4 và tier 8 vượt ngưỡng `1.2` với hệ số lần lượt `3.3064307139431164` và `9.573380867498514` (QA-03).
Stage breakdown của tier 8 cho thấy permit wait p95 `106213 ms`, queue dispatch wait p95 `22804 ms`, worker thread p95 `10844.107699999997 ms` và DB commit p95 `5688 ms`.
Queue attribution của tier 8 đo admitted backlog p95 `16066 ms`, queue delivery p95 `11207 ms` và SQL trong handler p95 `12086.527400000057 ms`.
Queue delivery bằng cùng bậc với worker thread, nên số đo không quy chi phí cho riêng pg-boss.
Tỷ lệ policy gồm intentional admitted backlog, nên nó nằm trong khoảng `0.8939887534943339` đến `0.9435397194547331` ở cả bốn tier.

Host là một laptop Windows chạy việc khác trong lúc đo.
Driver đạt `110.418683446273` phần trăm một core ở tier 4, nên summary ghi `driverNotSaturated: false` và throughput tier 4 bị giới hạn bởi load generator.
Worker chạm `295.2525724976614` phần trăm CPU ở tier 8, tức gần ba core của 12 CPU logic.
CPU dùng một CPU logic làm `100%`. Sampling không chứng minh không có wait giữa hai mẫu.
Một phiên làm việc khác sửa mã News, API, Worker, Web và `packages/shared` trong lúc đo, từ 11:14 đến 11:25 giờ local; manifest ghi cây sạch lúc 11:03.
Dist của API và Worker không đổi trong suốt lần chạy, nên phép đo dùng bundle đã build trước khi chạy.
Tải từ phiên đó nằm ngoài kiểm soát và có thể làm tăng latency đo được.
Đây không phải production traffic, và mỗi prefix giới hạn 64 candidates thay vì 10.000 candidates của workload QA.

### Phương án đã xét

| Phương án | Dễ hơn | Khó hơn |
| --- | --- | --- |
| Giữ pg-boss, sửa và kiểm chứng workload | Giữ ledger và permit hiện tại | Chưa có kết luận đạt gate tải đồng thời |
| Chuyển Redis/BullMQ ngay | Có thể tách queue khỏi PostgreSQL | Thêm hạ tầng mà chưa biết chi phí nào thuộc queue |

### Quyết định

Theo ủy quyền của product owner, giữ pg-boss đang dùng và hoãn migration.
Evidence có `queueDecision: null`. Đây không phải kết quả policy `keep_pg_boss` [[35]](#ref-35).
Chưa có lần đo hợp lệ đủ cô lập API và coordination để áp dụng quyết định migration.
Không công bố Redis nhanh hơn. Không thêm Redis từ tỷ lệ coordination chưa phân loại.

### Lý do

Tỷ lệ ngoài thread gồm intentional backlog, tải snapshot/artifact, dispatch, permit và scheduling.
Khoảng sau thread tới acceptance cũng gồm scheduling của coordinator.
Công thức đã chốt không đổi, nhưng tỷ lệ đó chưa chứng minh pg-boss là bottleneck [[35]](#ref-35).
Giữ hạ tầng hiện tại tránh chuyển queue trước khi xác định nơi gây lỗi.

### Hệ quả

Phase 6 chưa đạt exit gate. Phép đo artifact cũng chưa đạt latency của Task 42 [[37]](#ref-37).
Lần đo này hoàn tất control sequence và Leaderboard query hợp lệ, nhưng đường đọc vượt ngân sách `500 ms` ở p95.
Bước tiếp theo là Task 44b: đo lại trên host rảnh, tối ưu đường đọc Leaderboard cùng thời gian chờ permit và acceptance, rồi chạy lại bốn tier.
Chỉ xét migration Redis/BullMQ khi một lần chạy đủ bốn tier đạt QA-21 và attribution cho thấy chi phí queue chiếm từ `20%` wall time trở lên.
Công bố lại phần cứng khi đổi host. Không dùng số đo laptop để cam kết scaling production.

## ADR-031: Dùng BullMQ và Redis sau cổng NewsQueue cho News, tách biệt khỏi pg-boss

**Status:** Accepted (2026-12-06)

### Bối cảnh

Pipeline thu thập và phân tích tin tức (NW-12, NW-15 đến NW-17, NW-23, NW-26) cần hàng đợi tách rời bước thu thập và bước phân tích LLM, hỗ trợ lịch chạy lặp theo chu kỳ và retry exponential backoff [[38]](#ref-38). Hệ thống hiện vận hành `pg-boss` trên PostgreSQL cho Backtest (ADR-018) và Discovery Search (ADR-030). Product owner phê duyệt tách riêng hạ tầng hàng đợi của News sang `BullMQ` và Redis để cô lập tải và lỗi của News khỏi PostgreSQL chính [[40, Decisions]](#ref-40).

### Phương án đã xét

| Phương án | Dễ hơn | Khó hơn |
| --- | --- | --- |
| A. Dùng lại `pg-boss` trên PostgreSQL cho hàng đợi News | Không cần container Redis và client mới | Dồn tải polling/retry của crawl và LLM lên cùng database Backtest/Search; không tách được lỗi hàng đợi News khỏi PostgreSQL |
| B. Dùng `BullMQ` + Redis sau interface cổng `NewsQueue`, giữ nguyên `pg-boss` cho Backtest và Search | Cô lập hoàn toàn tải hàng đợi và retry của News khỏi Backtest/Search; hỗ trợ lặp lịch và backoff gốc của `BullMQ`; dễ thay thế sau cổng `NewsQueue` | Thêm container `redis:7-alpine` và quản lý lỗi kết nối Redis ở luồng News |

### Quyết định

Chọn phương án B [[39, Ba cổng adapter và ranh giới phụ thuộc]](#ref-39) [[40, Decisions]](#ref-40):

- Định nghĩa interface `NewsQueue` cùng hai tên hàng đợi cố định `news.collect` và `news.analyze` trong `packages/shared`.
- Cài adapter `BullMqNewsQueue` chỉ tại composition root của `apps/api` và `apps/worker`; service và job handler không import `bullmq` hoặc `ioredis` trực tiếp.
- Giữ nguyên `pg-boss` cho Backtest và Search (ADR-030). Không chuyển Backtest hoặc Search sang Redis theo quyết định này.
- Cô lập lỗi Redis (NW-07, NW-17): khi Redis gián đoạn, thao tác kích hoạt crawl trả lỗi ứng dụng cho người dùng nhưng màn hình News vẫn đọc được tin và sentiment đã lưu trong PostgreSQL, và Chart, Market Data cùng Backtest tiếp tục hoạt động bình thường.

### Lý do

Tách `BullMQ` + Redis riêng cho News sau cổng `NewsQueue` cô lập lỗi và tần suất polling/retry của các tác vụ I/O ngoài mạng khỏi PostgreSQL đang phục vụ giao dịch Backtest và Search, đồng thời giữ ranh giới phụ thuộc sạch để đổi cài đặt hàng đợi nếu nhu cầu vận hành thay đổi.

### Rủi ro chấp nhận

- Phát sinh thêm container Redis trong môi trường local và deploy (`docker-compose.yml`).
- Trạng thái lịch chạy lặp trong Redis không dùng chung transaction PostgreSQL của `news_articles`; `apps/api` và `apps/worker` cần xử lý mất kết nối Redis an toàn mà không làm treo process.

### Hệ quả

- Task 3 bổ sung `redis:7-alpine` vào `docker-compose.yml` và `REDIS_URL` vào biến môi trường; Phase 2 cài `bullmq` và `BullMqNewsQueue` (trì hoãn cài gói ở Phase 1 để giữ kiểm tra export sạch).
- Phase 4 phải kiểm chứng cô lập lỗi: tắt hoặc làm lỗi kết nối Redis trong lúc Chart, Market Data WebSocket và Backtest đang chạy và xác nhận không có lỗi lan truyền (NW-07, NW-17).
- Xét lại nếu chi phí vận hành hai hệ thống hàng đợi (`pg-boss` và Redis/`BullMQ`) vượt lợi ích cô lập trên hạ tầng deploy thực tế.

## ADR-032: Dùng River AI sau cổng SentimentAnalyzer kèm cache PostgreSQL và kiểm chặt Zod

**Status:** Accepted (2026-12-06)

### Bối cảnh

Mỗi bài viết thu thập được cần phân tích nhãn sentiment, điểm số, độ tin cậy, loại sự kiện và bản tóm tắt theo các rule giá trị của News (NW-02 đến NW-04, NW-58) [[38]](#ref-38). Đầu vào là văn bản từ nguồn tin công khai bên ngoài nên có nguy cơ prompt injection hoặc đầu ra LLM sai cấu trúc (NW-47). Đồng thời hệ thống phải kiểm soát chi phí gọi LLM và bảo đảm khả năng truy vết khi thay đổi model hoặc prompt [[40, Decisions]](#ref-40).

### Phương án đã xét

| Phương án | Dễ hơn | Khó hơn |
| --- | --- | --- |
| A. Phân loại bằng từ khóa cục bộ (rule-based) | Không tốn chi phí API và không phụ thuộc mạng ngoài | Độ chính xác ngữ cảnh thấp, khó phân loại đa dạng loại sự kiện và sắc thái thị trường crypto |
| B. Gọi River AI trực tiếp không cache hoặc không kiểm chặt schema | Ít mã cầu nối ban đầu | Gọi lặp lại LLM cho cùng bài viết khi chạy lại hoặc đổi lịch; dễ lưu nhãn sai cấu trúc hoặc dính prompt injection |
| C. Dùng River AI (`POST /v1/chat/completions`) sau `SentimentAnalyzer`, cache PostgreSQL theo `(newsId, model, promptVersion)` và kiểm chặt Zod | Tái sử dụng pattern an toàn đã kiểm chứng từ `river-strategy-extractor.ts`; bỏ qua gọi lặp API khi đã có kết quả đúng phiên bản; từ chối đầu ra hỏng | Phụ thuộc độ trễ và hạn mức của River AI; cần quản lý `promptVersion` khi thay đổi prompt |

### Quyết định

Chọn phương án C [[39, Phòng thủ prompt injection và kiểm tra đầu ra]](#ref-39) [[40, Decisions]](#ref-40):

- Định nghĩa cổng `SentimentAnalyzer` trong `packages/shared`; `RiverSentimentAnalyzer` gọi endpoint River AI `POST /v1/chat/completions` bằng `fetch` chuẩn tương tự `river-strategy-extractor.ts` (`ADR-021`) [[41]](#ref-41).
- Bọc nội dung bài viết trong thẻ phân tách `<untrusted_news_source>`, cắt độ dài văn bản đầu vào, gọi với `temperature: 0` và `response_format: { type: 'json_object' }`, kiểm tra phản hồi bằng `newsSentimentResultSchema` và cho phép tối đa một lần thử sửa lỗi trong phần thời gian chờ còn lại.
- Lưu kết quả vào bảng `news_sentiments` với ràng buộc duy nhất `(news_id, model, prompt_version)` kèm `token_usage_json`. Trước khi gọi River AI, Worker kiểm tra bản ghi theo bộ ba khóa này; nếu đã tồn tại thì tái sử dụng và bỏ qua gọi mạng.
- Khi quá hạn hoặc đầu ra vẫn sai sau một lần thử sửa, từ chối kết quả (không ghi nhãn giả), để job `news.analyze` tự retry theo backoff có trần và giữ nguyên bài viết trong `news_articles` (NW-23, NW-26, NW-47).

### Lý do

Tái sử dụng pattern của `river-strategy-extractor.ts` giữ thống nhất cách phòng thủ prompt injection, kiểm tra Zod và cấu hình môi trường (`RIVER_API_KEY`, `RIVER_BASE_URL`, `RIVER_MODEL`), trong khi khóa `(news_id, model, prompt_version)` vừa tránh lãng phí chi phí LLM vừa cho phép so sánh kết quả khi nâng phiên bản prompt.

### Rủi ro chấp nhận

- Chất lượng phân loại và độ ổn định ngữ nghĩa phụ thuộc snapshot model trên River AI; kiểm soát bằng `temperature: 0`, Zod strict và lưu kèm `model` + `promptVersion`.
- Khi `RIVER_API_KEY` trống ở môi trường development hoặc dịch vụ River AI gián đoạn, các bài viết mới nằm ở trạng thái chờ phân tích thay vì tự gán nhãn mặc định (NW-48).

### Hệ quả

- Bảng `news_sentiments` bắt buộc mang ràng buộc duy nhất `(news_id, model, prompt_version)` (Task 3).
- Phase 2 phải có integration test chứng minh gọi lại pipeline với cùng `(newsId, model, promptVersion)` không phát thêm request tới River AI (0 lần gọi lặp).
- Xét lại nếu cần hỗ trợ nhiều nhà cung cấp LLM song song hoặc chuyển sang mô hình phân loại chạy cục bộ khi khối lượng tin vượt ngân sách API.

## ADR-033: Dùng hai adapter NewsProvider không cần API key cho MVP với pipeline tách ba giai đoạn

**Status:** Accepted (2026-12-06, theo ủy quyền của product owner)

### Bối cảnh

Hệ thống cần thu thập tin tức crypto theo danh sách coin hỗ trợ (NW-01) từ nhiều nguồn mà không gắn cứng logic lưu trữ hoặc phân tích vào một trang web cụ thể [[3, §14]](#ref-3) [[38]](#ref-38). Việc chọn nguồn MVP phải chạy được ngay không cần API key thương mại, tránh flaky trong bộ test tự động và bảo đảm bài viết không bị mất khi dịch vụ LLM gặp sự cố (NW-15, NW-16, NW-22, NW-23). Agent chốt lựa chọn nguồn MVP theo ủy quyền của product owner trong kế hoạch News [[40, Decisions]](#ref-40).

### Phương án đã xét

| Phương án | Dễ hơn | Khó hơn |
| --- | --- | --- |
| A. Gắn một nguồn tin trả phí hoặc cào HTML tùy ý không qua interface | Ít lớp adapter ban đầu | Đòi hỏi API key để chạy local/CI, dễ vỡ khi HTML trang web đổi và vi phạm biên mở rộng nguồn tin |
| B. Crawl và gọi `SentimentAnalyzer` đồng bộ trong cùng handler | Ít bước hàng đợi | Mất bài viết hoặc nghẽn toàn bộ lượt crawl khi River AI chậm hoặc lỗi |
| C. Hai adapter không cần API key (`RssNewsProvider` và `JsonApiNewsProvider`) sau cổng `NewsProvider`, chạy pipeline `Collect -> Store -> Analyze` và stub HTTP cục bộ khi test | Chạy ngay không cần đăng ký key; thêm nguồn mới không sửa core; không mất tin đã thu thập khi LLM lỗi; test tự động ổn định | Cần duy trì ánh xạ định dạng cho từng adapter RSS/JSON và bản kiểm thử live riêng sau cờ opt-in |

### Quyết định

Chọn phương án C [[39, Ba cổng adapter và ranh giới phụ thuộc]](#ref-39) [[40, Decisions]](#ref-40):

- Cài hai adapter MVP cài đặt interface `NewsProvider`: `RssNewsProvider` (cho CoinDesk, Cointelegraph và Decrypt RSS) và `JsonApiNewsProvider` (cho `https://cryptocurrency.cv/api/news`), đều không yêu cầu API key. Đối chiếu với prototype `News.dc.html`: file HTML mẫu liệt kê 10 nguồn minh họa (gắn `Decrypt` là `Website` và chưa có `cryptocurrency.cv`), còn MVP thật dùng RSS cho ba đầu báo trên và JSON API cho `cryptocurrency.cv` [[38]](#ref-38).
- Chuẩn hóa đầu ra mọi adapter về `RawNewsItem` và chống trùng trước/tại bước lưu bằng `canonical_url` và `content_hash` trong `news_articles` (NW-22).
- Bắt buộc tách ba giai đoạn `Collect -> Store -> Analyze` qua `news.collect` (`NewsCollected`) và `news.analyze` (`SentimentAnalyzed`); `NewsProvider` và collect handler tuyệt đối không gọi `SentimentAnalyzer` (NW-23).
- Toàn bộ kiểm thử tự động trong CI và local mặc định chạy qua HTTP stub cục bộ; kiểm thử gọi nguồn thật chỉ kích hoạt qua biến môi trường opt-in.

### Lý do

Hai nguồn không cần API key giúp môi trường phát triển chạy đầy đủ luồng thật mà không bị chặn bởi credential, trong khi tách `Collect -> Store -> Analyze` bảo toàn dữ liệu thu thập khi bước AI gián đoạn và chứng minh khả năng mở rộng adapter `NewsProvider` mà không sửa lưu trữ, dịch vụ phân tích hay UI.

### Rủi ro chấp nhận

- Cấu trúc RSS hoặc endpoint công khai `cryptocurrency.cv` có thể thay đổi hoặc giới hạn tần suất ngoài tầm kiểm soát của Crypto Force; lỗi từng nguồn được cô lập trên bản ghi `news_sources` (NW-15, NW-16).
- Một số nút chọn loại nguồn giao diện (`Website`, `HTML`) chưa có adapter HTML/crawler tổng quát trong MVP và giữ trạng thái cấu hình mở cho các nguồn ngoài phạm vi hiện tại (NW-40).

### Hệ quả

- Phase 2 triển khai `RssNewsProvider`, `JsonApiNewsProvider`, bước lưu chống trùng `Store` và hai handler hàng đợi tách biệt.
- Phase 4 chứng minh khả năng mở rộng bằng cách bổ sung một `NewsProvider` adapter mới mà không chỉnh sửa tầng lưu trữ, `RiverSentimentAnalyzer`, REST API hay `apps/web` [[40, Phase Roadmap]](#ref-40).
- Xét lại khi bổ sung nguồn có trả phí/API key hoặc khi mở rộng sang cào HTML tùy chỉnh có kiểm soát SSRF tương tự `safe-url-fetcher.ts` (ADR-019).

## References

1. <a id="ref-1"></a>[Authentication](../UCs/authentication.md)
2. <a id="ref-2"></a>[Security](23-security.md)
3. <a id="ref-3"></a>[Project Brief](../UCs/sources/project-brief.md)
4. <a id="ref-4"></a>OWASP ASVS 5.0, V6 Authentication. <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x15-V6-Authentication.md>
5. <a id="ref-5"></a>OWASP ASVS 5.0, V7 Session Management. <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x16-V7-Session-Management.md>
6. <a id="ref-6"></a>OWASP ASVS 5.0, V3 Web Frontend Security. <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x12-V3-Web-Frontend-Security.md>
7. <a id="ref-7"></a>OpenID Connect Core 1.0 incorporating errata set 2. <https://openid.net/specs/openid-connect-core-1_0.html>
8. <a id="ref-8"></a>[Market Data](../UCs/market-data.md)
9. <a id="ref-9"></a>[Project Structure](../conventions/project-structure.md)
10. <a id="ref-10"></a>[Market Data & Realtime Updates](10-market-data.md)
11. <a id="ref-11"></a>[Quality Attributes](../UCs/quality-attributes.md)
12. <a id="ref-12"></a>Binance Spot API, General endpoints, Exchange information, đọc ngày 2026-11-20. <https://developers.binance.com/docs/binance-spot-api-docs/rest-api/general-endpoints>
13. <a id="ref-13"></a>Binance Spot API, General API Information (Limits) và response của `GET /api/v3/exchangeInfo?symbol=BTCUSDT`, đọc ngày 2026-11-20. <https://developers.binance.com/docs/binance-spot-api-docs/rest-api/limits>
14. <a id="ref-14"></a>[Market Data sẽ thêm dòng nào vào CV?](../build/feat/market-data/implementation/cv-goal.md)
15. <a id="ref-15"></a>[API Contracts](22-api-endpoints.md)
16. <a id="ref-16"></a>Evidence smoke Binance: [`reconciliation.json`](../testing/evidence/market-data/rest-v1-binance-smoke/reconciliation.json), mảng `candles` có 519 phần tử, 63.992 byte khi serialize JSON
17. <a id="ref-17"></a>[Cache REST bảo vệ Binance như thế nào và vì sao 50 client vẫn nghẽn PostgreSQL trong baseline polling-v2?](../knowledge/market/261222-how-rest-cache-protects-binance-and-bottlenecks.market.md)
18. <a id="ref-18"></a>Binance Spot API, WebSocket Streams (combined streams và limits), đọc ngày 2026-11-23. <https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams>
19. <a id="ref-19"></a>OWASP ASVS 5.0, V4 API and Web Service (V4.4 WebSocket), đọc nguyên văn file `0x13-V4-API-and-Web-Service.md` ngày 2026-11-23. <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x13-V4-API-and-Web-Service.md>
20. <a id="ref-20"></a>[Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md)
21. <a id="ref-21"></a>[Backtest](../UCs/backtest.md)
22. <a id="ref-22"></a>[Strategy Engine & Extensibility](11-strategy.md)
23. <a id="ref-23"></a>[Backtesting & Trade Simulation](13-backtesting.md)
24. <a id="ref-24"></a>[Evaluation, Ranking & Leaderboard](14-evaluation.md)
25. <a id="ref-25"></a>[Data Model & Persistence](21-database.md)
26. <a id="ref-26"></a>[System States & Lifecycle](20-state-machine.md)
27. <a id="ref-27"></a>[Discovery](../UCs/discovery.md)
28. <a id="ref-28"></a>[Phase 3 Execution Design](../build/feat/discovery/implementation/plan/README.md)
29. <a id="ref-29"></a>[Strategy Search & Continuous Loop](15-search.md)
30. <a id="ref-30"></a>[Engine artifact entry](../../packages/engine/src/artifact/entry.ts) và [artifact build script](../../packages/engine/scripts/build-search-artifact.mjs)
31. <a id="ref-31"></a>[Worker artifact loader](../../apps/worker/src/search/artifact-loader.ts)
32. <a id="ref-32"></a>[Search process liveness](../../apps/worker/src/search/process-liveness.ts)
33. <a id="ref-33"></a>[Search thread pool](../../apps/worker/src/search/search-thread-pool.ts) và [permit repository](../../apps/worker/src/repositories/worker-search-permit.repository.ts)
34. <a id="ref-34"></a>[Phase 5 convergence summary](../testing/evidence/discovery/phase-5-convergence/summary.json)

35. <a id="ref-35"></a>[Discovery scaling and isolation summary](../testing/evidence/discovery/scaling-and-isolation-v1/summary.json)
36. <a id="ref-36"></a>[Discovery scaling environment manifest](../testing/evidence/discovery/scaling-and-isolation-v1/manifest.json)
37. <a id="ref-37"></a>[Search artifact throughput summary](../testing/evidence/discovery/artifact-throughput-v1/summary.json)
38. <a id="ref-38"></a>[News](../UCs/news.md)
39. <a id="ref-39"></a>[News Collection & Sentiment Analysis](16-news-sentiment.md)
40. <a id="ref-40"></a>[News and Sentiment Implementation Plan](../build/feat/news/implementation/README.md)
41. <a id="ref-41"></a>[River strategy extractor](../../apps/api/src/providers/strategy/river-strategy-extractor.ts)
42. <a id="ref-42"></a>[Discovery scaling and isolation v3 summary](../testing/evidence/discovery/scaling-and-isolation-v3/summary.json)
43. <a id="ref-43"></a>[Discovery scaling and isolation v3 manifest](../testing/evidence/discovery/scaling-and-isolation-v3/manifest.json)
