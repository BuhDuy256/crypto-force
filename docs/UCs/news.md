# News

Đọc file này để biết hành vi thu thập và lọc tin tức, xem tổng hợp sentiment 24 giờ và chi tiết bài viết, quản lý nguồn tin, xem thông tin trích xuất, và đưa sentiment vào strategy khi nhìn từ bên ngoài.

## Tổng quan

Actor là người dùng đã đăng nhập, hệ thống nguồn tin bên ngoài và dịch vụ phân tích ngôn ngữ. Người dùng cấu hình và bật/tắt việc thu thập tin tức crypto theo coin, theo dõi bảng tin và chỉ số sentiment trong 24 giờ gần nhất, xem chi tiết bài viết, quản lý trạng thái bật/tắt của các nguồn tin có sẵn, xem thông tin phiên bản trích xuất và chuyển điều kiện sentiment sang Strategy Engine [[1, §14, §15]](#ref-1) [[2]](#ref-2).

Trong phạm vi: cấu hình tham số thu thập (`Source type`, `Assets`, `Refresh every`), điều khiển `Start crawl` / `Stop crawl`, xem và lọc feed tin tức 24 giờ gần nhất, xem tổng hợp `Sentiment, last 24h`, mở drawer chi tiết bài viết, bật/tắt nguồn tin trong drawer `News sources`, xem lịch sử phiên bản mẫu trích xuất, chuyển điều kiện hoặc mẫu sentiment sang Strategy Engine, đánh giá strategy dùng sentiment một cách tất định theo mốc thời gian nến và cô lập lỗi khi nguồn tin, dịch vụ phân tích hoặc dịch vụ điều phối thu thập gặp sự cố [[1, §25]](#ref-1) [[2]](#ref-2) [[3, ADR-031]](#ref-3) [[3, ADR-033]](#ref-3).

Ngoài phạm vi: tự động sửa mẫu trích xuất (`Self-healing`) dù khối minh họa trong prototype mang nhãn "Under review · not in current scope" [[2]](#ref-2), thêm website tùy ý ngoài danh sách nguồn đã cấu hình [[2]](#ref-2), và xem hoặc tìm kiếm bài viết cũ hơn 24 giờ (xem [OQ-042](../open-questions.md#oq-042)). Lưu ý đối chiếu prototype: `News.dc.html` liệt kê 10 nguồn mẫu minh họa (gắn `Decrypt` là `Website` và không có nguồn JSON API); tập nguồn hoạt động thực tế do cấu hình hệ thống quyết định [[2]](#ref-2) [[3, ADR-033]](#ref-3).

| Tiền tố | Nhóm | Nguồn |
| --- | --- | --- |
| `NW` | News và Sentiment: cấu hình thu thập, feed tin tức, tổng hợp sentiment 24 giờ, chi tiết bài viết, quản lý nguồn tin, trích xuất, tích hợp strategy và xử lý gián đoạn | [[1, §14, §15]](#ref-1) [[2]](#ref-2) |

```mermaid
flowchart LR
    U([Người dùng đã đăng nhập]) --> C[Cấu hình và điều khiển thu thập tin]
    U --> F[Xem và lọc feed tin tức]
    U --> D[Xem tổng hợp sentiment và chi tiết bài viết]
    U --> S[Quản lý nguồn tin]
    U --> M[Xem cách trích xuất và giới hạn bảo trì]
    U --> ST[Đưa sentiment vào strategy]
    C --> N([Nguồn tin bên ngoài])
    C --> L([Dịch vụ phân tích ngôn ngữ])
```

## Quy tắc dùng chung

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-01 | Tin tức trong hệ thống được gắn với ít nhất một coin trong danh sách hỗ trợ gồm `BTC`, `ETH`, `SOL` | 3 coin | Tập giá trị `Asset` trên bộ lọc và thẻ coin của bài viết | Prototype `News.dc.html` [[2]](#ref-2); quy tắc xử lý bài nhiều coin xem [OQ-038](../open-questions.md#oq-038) | Inferred |
| NW-02 | Điểm sentiment của mỗi bài viết nằm trong khoảng từ `−1` đến `+1` | −1 đến +1 | Trường `Sentiment score` trong drawer chi tiết bài viết | Project Brief [[1, §15]](#ref-1) và prototype `News.dc.html` [[2]](#ref-2) | Confirmed |
| NW-03 | Nhãn sentiment của bài viết thuộc đúng một trong ba mức `Positive`, `Neutral` hoặc `Negative` | 3 nhãn | Nhãn sentiment trên dòng bài viết và chip lọc feed | Project Brief [[1, §15]](#ref-1) và prototype `News.dc.html` [[2]](#ref-2); ngưỡng quy đổi xem [OQ-036](../open-questions.md#oq-036) | Confirmed |
| NW-04 | Mỗi bài viết trên feed và trong drawer chi tiết được gắn một nhãn loại sự kiện phân loại | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-05 | Sentiment chỉ là đầu vào tùy chọn và chỉ ảnh hưởng tới tín hiệu giao dịch khi strategy có rule sử dụng sentiment | — | — | Project Brief [[1, §15]](#ref-1) và prototype `News.dc.html` [[2]](#ref-2) | Confirmed |
| NW-06 | Khi đánh giá strategy hoặc backtest, strategy dùng tín hiệu sentiment tại một nến chỉ đọc các bài viết có thời điểm đăng không muộn hơn thời điểm của nến đó | 0 bài viết tương lai | Tập bài viết được đưa vào tính tín hiệu tại mỗi nến trong Strategy Engine và Backtest | Quyết định chống look-ahead bias [[3, ADR-033]](#ref-3) và nguyên tắc nhân quả ([Backtest](backtest.md#quy-tắc-dùng-chung), BT-48) | Confirmed |
| NW-07 | Khi nguồn tin bên ngoài, dịch vụ phân tích ngôn ngữ hoặc dịch vụ điều phối thu thập gặp sự cố, các tính năng Chart, Market Data và Backtest không dùng dữ liệu tin tức vẫn hoạt động bình thường | 0 lỗi lan truyền | Tỷ lệ lỗi của luồng xem Chart, Market Data và Backtest không dùng News trong lúc luồng News gặp lỗi | Project Brief [[1, §25]](#ref-1) và quyết định cô lập lỗi [[3, ADR-031]](#ref-3) | Confirmed |
| NW-08 | Thông báo lỗi hiển thị trên màn hình News không chứa chi tiết kỹ thuật nội bộ, stack trace hay khóa truy cập dịch vụ | 0 chi tiết nội bộ | Nội dung cảnh báo, thông báo trạng thái và toast trên màn hình News | Agent đề xuất theo quy chuẩn an toàn hiển thị của Crypto Force (tương đồng MK-39). Lý do: tránh lộ địa chỉ nguồn nội bộ và thông số kỹ thuật ra giao diện. Khác với prototype: `News.dc.html` chỉ có chuỗi thông báo tĩnh demo, chưa có lỗi từ dịch vụ thật [[2]](#ref-2) | Proposed |
| NW-47 | Khi kết quả trả về từ dịch vụ phân tích ngôn ngữ sai định dạng hoặc chứa chỉ thị ngoài phạm vi phân loại, Crypto Force từ chối kết quả đó và không hiển thị nhãn sentiment giả | 0 nhãn giả | Nhãn sentiment của bài viết khi dịch vụ phân tích trả đầu ra sai định dạng | Quyết định kiểm chặt đầu ra AI [[3, ADR-032]](#ref-3) | Confirmed |
| NW-49 | Trạng thái thu thập, lỗi tải feed và cảnh báo nguồn tin được thông báo cho trình đọc màn hình mà không cướp tiêu điểm bàn phím | — | — | Agent đề xuất theo WCAG 2.2 SC 4.1.3 (mức AA) [[4]](#ref-4). Lý do: người dùng trình đọc màn hình nhận biết thay đổi trạng thái nền mà không mất vị trí thao tác. Khác với prototype: `News.dc.html` gắn `role="status"`/`role="alert"` cho vài khối tĩnh, chưa gắn đồng bộ cho mọi thông báo thu thập và lỗi tải [[2]](#ref-2) | Proposed |
| NW-62 | Nhãn sentiment và trạng thái hoạt động của nguồn tin luôn hiển thị chữ hoặc biểu tượng đi kèm màu sắc | — | — | Agent đề xuất theo WCAG 2.2 SC 1.4.1 (mức A) [[4]](#ref-4). Lý do: không phụ thuộc duy nhất vào màu sắc để phân biệt `Positive`/`Neutral`/`Negative` hoặc nguồn lỗi. Khớp cách hiển thị chữ kèm chấm màu của prototype [[2]](#ref-2) | Proposed |

## Cấu hình và điều khiển thu thập tin

- Trigger: người dùng mở màn hình News và thao tác trên form `Crawl settings`.
- Precondition: người dùng đã đăng nhập vào workspace.
- Thành công: người dùng chọn được loại nguồn, tập coin, chu kỳ làm mới, khởi động hoặc dừng thu thập tin, và mở được drawer cấu hình nguồn.
- Thất bại: một nguồn tin quá hạn hoặc trả lỗi thì bị bỏ qua và đánh dấu chưa phản hồi để tự thử lại; khi dịch vụ điều phối thu thập tạm ngừng, nút điều khiển được mở khóa lại kèm thông báo lỗi chung (NW-08).

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    participant N as Nguồn tin bên ngoài
    U->>S: Chọn Source type, Assets và Refresh every
    U->>S: Bấm Start crawl
    S-->>U: Khóa nút Start crawl ở trạng thái đang khởi động (NW-12, NW-59)
    S->>N: Thu thập tin mới từ các nguồn đang bật
    alt Thu thập khởi chạy thành công
        N-->>S: Danh sách bài viết hoặc lỗi từng nguồn
        S-->>U: Đổi nút thành Stop crawl và cập nhật feed (NW-12, NW-15)
    else Dịch vụ điều phối thu thập gián đoạn
        S-->>U: Mở khóa nút và báo lỗi tạm thời không khả dụng (NW-17)
    end
```

```mermaid
stateDiagram-v2
    state "Chờ lệnh thu thập" as Idle
    state "Đang gửi lệnh khởi động" as Starting
    state "Đang thu thập định kỳ" as Crawling
    [*] --> Idle
    Idle --> Starting: Bấm Start crawl (NW-12)
    Starting --> Crawling: Khởi chạy thành công
    Starting --> Idle: Điều phối thu thập lỗi (NW-17)
    Crawling --> Idle: Bấm Stop crawl, giữ tin đã có (NW-13)
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Chọn `Source type` (`Website`, `RSS` hoặc `HTML`), `Assets` (`BTC, ETH, SOL`, `BTC`, `ETH` hoặc `SOL`) và chu kỳ `Refresh every` (`1` đến `5` phút) |
| 2 | Người dùng | Bấm **Start crawl** |
| 3 | Crypto Force | Vô hiệu hóa nút ở trạng thái `Starting…` cho tới khi yêu cầu khởi động hoàn tất, sau đó chuyển nút sang **Stop crawl** |
| 4 | Crypto Force | Thu thập bài viết từ các nguồn đang bật; khi người dùng bấm **Stop crawl**, dừng thu thập mới và giữ nguyên các bài viết đã có |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-09 | Nhóm nút `Source type` trên form `Crawl settings` cung cấp ba lựa chọn `Website`, `RSS` và `HTML` | 3 lựa chọn | Nhóm nút `Source type` trên form `Crawl settings` | Prototype `News.dc.html` [[2]](#ref-2); hành vi lọc xem [OQ-041](../open-questions.md#oq-041) | Inferred |
| NW-10 | Ô chọn `Assets` trên form `Crawl settings` cung cấp bốn lựa chọn: `BTC, ETH, SOL`, `BTC`, `ETH` và `SOL` | 4 lựa chọn | Danh sách `<option>` của ô `Assets` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-11 | Nhóm nút `Refresh every` trên form `Crawl settings` cho phép chọn năm mức chu kỳ làm mới: `1`, `2`, `3`, `4` và `5` phút | 1 đến 5 phút | Năm nút trong nhóm `Refresh every` | Prototype `News.dc.html` [[2]](#ref-2); phạm vi chu kỳ crawler xem [OQ-040](../open-questions.md#oq-040) | Inferred |
| NW-12 | Sau khi bấm **Start crawl**, nút chuyển sang trạng thái bận (`Starting…`) và bị vô hiệu hóa tới khi yêu cầu khởi động xong, rồi chuyển thành **Stop crawl** | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-59 | Bấm liên tiếp vào nút **Start crawl** khi nút đang ở trạng thái bận chỉ gửi tối đa một yêu cầu bắt đầu thu thập | 1 yêu cầu | Số yêu cầu bắt đầu thu thập được gửi từ lúc bấm tới khi nút chuyển thành `Stop crawl` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-13 | Khi người dùng bấm **Stop crawl**, việc thu thập tin mới dừng lại và toàn bộ bài viết đã thu thập trước đó vẫn giữ nguyên trong danh sách | — | — | Prototype `News.dc.html` [[2]](#ref-2); giữ trạng thái giữa các phiên xem [OQ-039](../open-questions.md#oq-039) | Inferred |
| NW-14 | Bấm **Configure sources** mở drawer `News sources` | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| NW-15 | Một nguồn tin bên ngoài quá thời hạn phản hồi (`timeout`) trong lượt thu thập | Nguồn lỗi bị bỏ qua ở lượt hiện tại, các nguồn khỏe vẫn trả tin bình thường, dòng nguồn đó trong drawer hiển thị ghi chú chưa phản hồi ở lần crawl gần nhất và tự thử lại | Prototype `News.dc.html` [[2]](#ref-2) và quyết định cô lập lỗi nguồn [[3, ADR-033]](#ref-3) | Confirmed |
| NW-16 | Nguồn tin bên ngoài trả lỗi máy chủ hoặc định dạng feed bị hỏng | Bản ghi lỗi bị loại bỏ mà không làm hỏng bài viết đã lưu, nguồn được đánh dấu để tự thử lại theo lịch, các nguồn khác tiếp tục bình thường | Quyết định cô lập lỗi nguồn [[3, ADR-033]](#ref-3) và prototype `News.dc.html` [[2]](#ref-2) | Confirmed |
| NW-17 | Dịch vụ điều phối thu thập gặp sự cố khi bấm **Start crawl** hoặc **Stop crawl** | Hiển thị thông báo lỗi chung cho biết thu thập tin tạm thời không khả dụng, mở khóa lại nút điều khiển để người dùng thử lại, không làm gián đoạn Chart, Market Data và Backtest | Quyết định cô lập lỗi hạ tầng hàng đợi [[3, ADR-031]](#ref-3) | Confirmed |

## Xem và lọc feed tin tức

- Trigger: người dùng mở màn hình News hoặc chọn chip lọc theo sentiment trong panel `Incoming news`.
- Precondition: người dùng đã đăng nhập.
- Thành công: bảng `Incoming news` hiển thị danh sách bài viết trong 24 giờ gần nhất kèm bộ đếm từng nhãn sentiment và số bài đang hiển thị.
- Thất bại: feed hiển thị trạng thái rỗng theo nguyên nhân tương ứng (tắt hết nguồn hoặc bộ lọc không khớp) hoặc báo lỗi tải dữ liệu có nút thử lại.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    participant L as Dịch vụ phân tích ngôn ngữ
    S->>L: Gửi nội dung bài viết mới cần phân tích
    alt Phân tích hợp lệ
        L-->>S: Nhãn, điểm sentiment, độ tin cậy, loại sự kiện và tóm tắt
    else Quá hạn hoặc đầu ra sai định dạng
        S-->>S: Giữ nguyên bài viết chờ tự thử lại, không gán nhãn giả (NW-23, NW-26, NW-47)
    end
    U->>S: Mở màn hình News hoặc chọn chip lọc sentiment
    S-->>U: Danh sách bài viết trong 24 giờ và bộ đếm theo nhãn (NW-18, NW-19, NW-60)
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Mở màn hình News |
| 2 | Crypto Force | Hiển thị các chip lọc `All`, `Positive`, `Neutral`, `Negative` kèm số lượng bài của các nguồn đang bật và bảng `Incoming news` gồm 5 cột |
| 3 | Người dùng | Chọn một chip lọc sentiment để thu hẹp danh sách |
| 4 | Crypto Force | Cập nhật danh sách bài viết hiển thị và dòng đếm tổng số bài trong 24 giờ gần nhất; nếu có bài bị ẩn do nguồn bị tắt, hiển thị dòng thông báo kèm link **Manage sources** |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-18 | Bảng `Incoming news` mặc định hiển thị các bài viết có thời điểm xuất bản trong cửa sổ `24 giờ` gần nhất | 24 giờ | Khoảng thời gian từ thời điểm xuất bản bài viết tới thời điểm hiện tại của feed | Prototype `News.dc.html` [[2]](#ref-2); xem câu hỏi mở rộng lịch sử tại [OQ-042](../open-questions.md#oq-042) | Inferred |
| NW-60 | Bảng `Incoming news` hiển thị năm cột gồm `Time`, `Asset`, `Headline` (tiêu đề và tóm tắt), `Sentiment` (nhãn và loại sự kiện) và `Source` | 5 cột | Số cột tiêu đề của bảng `Incoming news` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-19 | Nhóm chip lọc sentiment hiển thị bốn nút `All`, `Positive`, `Neutral` và `Negative`, mỗi nút kèm số lượng bài viết thuộc các nguồn đang bật | 4 nút lọc | Nhóm nút `Filter by sentiment` trong panel `Incoming news` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-20 | Dòng đếm cuối panel `Incoming news` hiển thị số bài viết đang thấy trên tổng số bài viết của 24 giờ gần nhất | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-21 | Khi có ít nhất một bài viết bị ẩn vì nguồn tương ứng đang tắt, dòng thông báo số bài bị ẩn kèm nút **Manage sources** xuất hiện và mở drawer `News sources` khi bấm | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-22 | Cùng một bài viết trùng đường dẫn chuẩn hóa hoặc trùng nội dung chỉ xuất hiện một lần trên feed | 0 bản sao trùng | Số dòng hiển thị cho cùng một bài viết qua các lượt thu thập | Quyết định chống trùng lặp [[3, ADR-033]](#ref-3) và Project Brief [[1, §14]](#ref-1) | Confirmed |
| NW-23 | Bài viết đã thu thập luôn được lưu lại trước khi có kết quả phân tích sentiment, không bị mất khi dịch vụ phân tích gặp sự cố | 0 bài viết bị mất | Số bài viết đã thu thập còn tồn tại khi dịch vụ phân tích lỗi | Quyết định tách thu thập và phân tích [[3, ADR-033]](#ref-3) | Confirmed |

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| NW-24 | Tất cả nguồn tin đều đang tắt | Vùng feed hiển thị thông báo cho biết mọi nguồn đang tắt và hướng dẫn bật lại ít nhất một nguồn trong `Configure sources` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-25 | Có nguồn tin đang bật nhưng bộ lọc sentiment đang chọn không có bài viết nào | Vùng feed hiển thị thông báo không có bài phù hợp và gợi ý chọn bộ lọc sentiment khác | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-26 | Dịch vụ phân tích ngôn ngữ quá thời hạn phản hồi (`timeout`) hoặc trả đầu ra không hợp lệ | Bài viết được giữ lại ở trạng thái chờ phân tích thay vì gán nhãn sentiment giả; Chart, Market Data và Backtest không bị ảnh hưởng | Quyết định cô lập lỗi và kiểm tra đầu ra [[3, ADR-032]](#ref-3) | Confirmed |
| NW-27 | Không tải được danh sách feed hoặc tổng hợp sentiment | Hiển thị thông báo lỗi tải dữ liệu và nút thử lại, giữ các tab workspace khác hoạt động bình thường | Agent đề xuất theo mẫu xử lý lỗi tải dữ liệu ([OQ-075](../open-questions.md#oq-075)). Lý do: phân biệt lỗi mạng/dịch vụ với trạng thái rỗng. Khác với prototype: `News.dc.html` dùng dữ liệu mẫu tĩnh tại chỗ nên chưa có trạng thái lỗi tải dữ liệu [[2]](#ref-2) | Proposed |

## Xem tổng hợp sentiment 24 giờ và chi tiết bài viết

- Trigger: người dùng đọc panel `Sentiment, last 24h` ở cột bên phải hoặc bấm tiêu đề một bài viết trong feed.
- Precondition: người dùng đã đăng nhập; với drawer chi tiết, có ít nhất một bài viết trong feed.
- Thành công: panel tổng hợp hiển thị đúng các chỉ số 24 giờ, hoặc drawer chi tiết mở ra với đầy đủ thông tin bài viết và đóng sạch kèm trả tiêu điểm bàn phím về nút tiêu đề đã mở drawer.
- Thất bại: khi chưa có bài viết được phân tích trong 24 giờ, các chỉ số tổng hợp không bị chia cho 0 và không hiển thị `NaN` (NW-48).

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Xem panel Sentiment, last 24h
    S-->>U: Thanh phân bố 3 nhóm, biến động 24h, top loại sự kiện và 3 chỉ số (NW-28 đến NW-31)
    U->>S: Bấm tiêu đề một bài viết trong feed
    S-->>U: Mở drawer chi tiết bài viết và chuyển focus vào drawer (NW-32)
    U->>S: Bấm Close, X, nền tối hoặc nhấn phím Escape
    S-->>U: Đóng drawer và trả focus về nút tiêu đề đã mở (NW-33, NW-39)
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Quan sát panel `Sentiment, last 24h` gồm thanh phân bố `Positive` / `Neutral` / `Negative`, dòng chênh lệch 24 giờ, bảng `Top event types` và ba chỉ số `Average confidence`, `Articles analysed (24h)`, `Source coverage` |
| 2 | Người dùng | Bấm vào tiêu đề một bài viết trong `Incoming news` |
| 3 | Crypto Force | Mở drawer chi tiết bài viết với các nhãn phân loại, siêu dữ liệu (`Published`, `Source`, `Event type`, `Sentiment score`), `Extracted summary`, đường dẫn bài gốc và nút chuyển sang Strategy Engine |
| 4 | Người dùng | Bấm **Close**, nút `X`, vùng nền tối bên ngoài hoặc nhấn phím `Escape` |
| 5 | Crypto Force | Đóng drawer và đưa focus bàn phím trở về đúng nút tiêu đề bài viết vừa mở |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-28 | Panel `Sentiment, last 24h` hiển thị thanh phân bố tỷ lệ phần trăm ba nhóm `Positive`, `Neutral` và `Negative` có tổng bằng `100 %` | 100 % | Tổng tỷ lệ ba phần của thanh phân bố trong panel `Sentiment, last 24h` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-29 | Panel `Sentiment, last 24h` hiển thị mức thay đổi điểm phần trăm (`pts`) của nhóm `Positive` và `Negative` trong `24 giờ` gần nhất so với `24 giờ` liền trước | 24 giờ so với 24 giờ trước | Dòng so sánh dưới thanh phân bố của panel `Sentiment, last 24h` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-30 | Bảng `Top event types` trong panel `Sentiment, last 24h` liệt kê tối đa `5` loại sự kiện hàng đầu kèm tỷ trọng phần trăm | 5 nhóm | Số dòng tối đa trong bảng `Top event types` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-31 | Panel `Sentiment, last 24h` hiển thị ba chỉ số tổng hợp: `Average confidence`, `Articles analysed (24h)` và `Source coverage` | 3 chỉ số | Danh sách chỉ số dưới bảng `Top event types` | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-58 | Giá trị `Average confidence` trong panel `Sentiment, last 24h` nằm trong khoảng từ `0` đến `1` | 0 đến 1 | Giá trị `Average confidence` trong panel `Sentiment, last 24h` | Prototype `News.dc.html` [[2]](#ref-2) và quyết định đánh giá độ tin cậy [[3, ADR-032]](#ref-3) | Confirmed |
| NW-32 | Drawer chi tiết bài viết hiển thị `Asset`, nhãn sentiment, tiêu đề, `Published`, `Source`, `Event type`, `Sentiment score` (NW-02), `Extracted summary`, liên kết mở bài gốc ở tab mới không cho phép tab đích truy cập ngược tab hiện tại, và nút **Add {coin} sentiment as a condition** | — | — | Prototype `News.dc.html` [[2]](#ref-2) và quyết định lưu URL bài gốc ([OQ-071](../open-questions.md#oq-071)) | Confirmed |
| NW-33 | Drawer chi tiết bài viết đóng khi người dùng bấm **Close**, nút đóng (`X`), vùng nền tối bên ngoài hoặc nhấn phím `Escape` | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-39 | Khi đóng drawer chi tiết bài viết hoặc drawer `News sources`, tiêu điểm bàn phím (focus) trở về đúng nút đã kích hoạt mở drawer đó | — | — | Prototype `News.dc.html` qua cơ chế modal dùng chung (`modal-focus.js`) [[2]](#ref-2) | Inferred |
| NW-48 | Các bài viết đang chờ phân tích hoặc phân tích lỗi chưa có điểm sentiment không được quy thành `0` trong tổng hợp `Sentiment, last 24h` và `Average confidence`; khi chưa có bài nào hoàn tất phân tích thì các tỷ lệ không phát sinh `NaN` | 0 bài chưa phân tích trong mẫu số | Tập bài viết đưa vào phép tính `Average confidence` và tỷ lệ phần trăm 24 giờ | Agent đề xuất theo nguyên tắc toàn vẹn chỉ số (tương đồng BT-110). Lý do: tránh kéo lệch chỉ số trung bình và phân bố về `0` khi dịch vụ phân tích chậm hoặc lỗi. Khác với prototype: `News.dc.html` chỉ chứa 6 bài mẫu đã có sẵn điểm tĩnh [[2]](#ref-2) | Proposed |

## Quản lý nguồn tin

- Trigger: người dùng bấm **Configure sources** trên form `Crawl settings` hoặc bấm **Manage sources** ở thông báo bài viết bị ẩn dưới feed.
- Precondition: người dùng đã đăng nhập.
- Thành công: người dùng xem được trạng thái từng nguồn tin, bật hoặc tắt từng nguồn và thấy danh sách feed cập nhật tương ứng ngay lập tức.
- Thất bại: nếu toàn bộ nguồn bị tắt, cảnh báo hiện trong drawer và vùng feed trống cho tới khi ít nhất một nguồn được bật lại; nguồn đang lỗi ở lần thu thập gần nhất hiện ghi chú trạng thái không phản hồi.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Bấm Configure sources hoặc Manage sources
    S-->>U: Mở drawer News sources với danh sách nguồn và trạng thái hoạt động (NW-34, NW-36)
    U->>S: Bật hoặc tắt công tắc của một nguồn
    alt Tất cả nguồn đều bị tắt
        S-->>U: Hiện cảnh báo mọi nguồn đang tắt và ẩn toàn bộ feed (NW-37, NW-61)
    else Còn ít nhất một nguồn bật
        S-->>U: Áp dụng cho lượt thu thập tới và ẩn hoặc hiện ngay bài của nguồn đó trên feed (NW-35, NW-61)
    end
    U->>S: Bấm Done, X, nền tối hoặc nhấn phím Escape
    S-->>U: Đóng drawer và trả focus về nút đã mở (NW-38, NW-39)
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Bấm **Configure sources** hoặc **Manage sources** |
| 2 | Crypto Force | Mở drawer `News sources` liệt kê tên nguồn, loại nguồn, các coin theo dõi, ghi chú nếu không phản hồi ở lượt thu thập gần nhất và công tắc bật/tắt |
| 3 | Người dùng | Bật hoặc tắt công tắc của một nguồn tin |
| 4 | Crypto Force | Lưu trạng thái mới để áp dụng từ lượt thu thập kế tiếp và ẩn/hiện ngay bài viết của nguồn đó trên feed; nếu tất cả nguồn đều tắt thì hiện cảnh báo trong drawer |
| 5 | Người dùng | Bấm **Done**, nút `X`, nền tối hoặc nhấn phím `Escape` để đóng drawer và nhận lại focus về nút đã mở |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-34 | Drawer `News sources` hiển thị mỗi nguồn tin với tên nguồn, loại nguồn, các coin theo dõi và công tắc bật/tắt (`switch`) | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-35 | Thay đổi trạng thái bật hoặc tắt của mỗi nguồn tin có hiệu lực từ lượt thu thập kế tiếp | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-61 | Khi tắt một nguồn tin trong drawer `News sources`, các bài viết thuộc nguồn đó bị ẩn ngay khỏi bảng `Incoming news` hiện tại; khi bật lại thì hiển thị lại | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-36 | Khi một nguồn đang bật không phản hồi ở lượt thu thập gần nhất, dòng nguồn đó trong drawer `News sources` hiển thị ghi chú chưa phản hồi và cho biết hệ thống tự thử lại | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-37 | Khi tất cả nguồn tin đều tắt, drawer `News sources` hiển thị cảnh báo cho biết News sẽ trống tới khi bật lại ít nhất một nguồn | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-38 | Drawer `News sources` đóng khi người dùng bấm **Done**, nút đóng (`X`), vùng nền tối bên ngoài hoặc nhấn phím `Escape` | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-40 | Người dùng không thêm được website tùy ý ngoài danh sách nguồn cấu hình sẵn trong phạm vi hiện tại | 0 nguồn tùy ý | Các thao tác khả dụng trong drawer `News sources` | Prototype `News.dc.html` [[2]](#ref-2) và mô tả News [[5, Quản lý nguồn tin]](#ref-5) | Confirmed |

## Xem cách trích xuất và giới hạn bảo trì

- Trigger: người dùng mở rộng khối `Sources & extraction` ở cuối màn hình News.
- Precondition: người dùng đã đăng nhập.
- Thành công: người dùng xem được các bước trích xuất mẫu, danh sách phiên bản template và ranh giới không bật tự động sửa mẫu (`Self-healing`).
- Thất bại: thao tác **View diff** trên `Self-healing` bị vô hiệu hóa vì nằm ngoài phạm vi hiện tại (NW-45).

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Bấm **Show details** trên panel `Sources & extraction` |
| 2 | Crypto Force | Mở rộng khối `How articles are extracted` (lịch sử phiên bản template và nút `Restore`) cùng khối tham khảo `Self-healing` gắn nhãn "Under review · not in current scope" |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-45 | Khối `Self-healing` trong panel `Sources & extraction` giữ nguyên ngoài phạm vi triển khai hiện tại ("Under review · not in current scope") và không tự động cập nhật mẫu trích xuất | — | — | Prototype `News.dc.html` [[2]](#ref-2) và mô tả News [[5, Xem cách trích xuất bài viết]](#ref-5) | Confirmed |
| NW-46 | Mục `How articles are extracted` trong panel `Sources & extraction` hiển thị các phiên bản template và nút `Restore` kèm toast có `Undo` trong thời hạn | 8 giây | Thời gian hiển thị nút `Undo` trên toast sau khi bấm `Restore` | Prototype `News.dc.html` [[2]](#ref-2); phạm vi thực tế xem [OQ-043](../open-questions.md#oq-043) | Inferred |

## Đưa sentiment vào strategy

- Trigger: người dùng bấm **Add as a condition** hoặc **Start a sentiment strategy (sample)** trong panel `Use in strategies`, hoặc bấm **Add {coin} sentiment as a condition** trong drawer chi tiết bài viết.
- Precondition: người dùng đã đăng nhập.
- Thành công: Crypto Force chuyển sang Strategy Engine kèm điều kiện sentiment hoặc chiến lược mẫu đã điền sẵn; khi người dùng chạy backtest, strategy dùng tín hiệu sentiment tạo tín hiệu tất định mà không đọc tin tương lai (NW-06).
- Thất bại: nếu strategy chưa có dữ liệu tin tức hợp lệ ở giai đoạn backtest tương ứng, tín hiệu giữ nguyên tính nhất quán theo quy tắc cấu hình mà không tạo dữ liệu giả.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Bấm Add condition hoặc Start a sentiment strategy
    S-->>U: Chuyển sang Strategy Engine kèm điều kiện sentiment hoặc chiến lược mẫu (NW-41 đến NW-43)
    U->>S: Chạy backtest strategy có tín hiệu sentiment
    S-->>U: Tín hiệu BUY/SELL/HOLD tất định chỉ từ tin tức đã đăng tới thời điểm nến (NW-06, NW-44)
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Chọn một hành động trong `Use in strategies` hoặc từ drawer chi tiết bài viết |
| 2 | Crypto Force | Chuyển sang màn hình Strategy Engine và điền điều kiện sentiment 24 giờ cho coin tương ứng hoặc chiến lược mẫu kết hợp sentiment |
| 3 | Người dùng | Tạo hoặc chạy backtest cho strategy có điều kiện sentiment |
| 4 | Crypto Force | Tính tín hiệu tất định tại từng nến chỉ dựa trên tin tức lịch sử thỏa điều kiện nhân quả (NW-06) |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| NW-41 | Chọn **Add as a condition** trong panel `Use in strategies` mở Strategy Engine và nối điều kiện sentiment 24 giờ cho `BTC` vào cuối mô tả strategy hiện tại | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-42 | Chọn **Add {coin} sentiment as a condition** trong drawer chi tiết bài viết mở Strategy Engine và nối điều kiện sentiment 24 giờ của đúng coin trong bài vào strategy hiện tại | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-43 | Chọn **Start a sentiment strategy (sample)** trong panel `Use in strategies` mở Strategy Engine với mô tả mẫu kết hợp sentiment 24 giờ cho `BTC`, `MA(50)` và `Stop loss 2%` | — | — | Prototype `News.dc.html` [[2]](#ref-2) | Inferred |
| NW-44 | Chạy lại backtest có strategy dùng tín hiệu sentiment với cùng bộ nến, cấu hình và tập bài viết lịch sử luôn tạo ra cùng chuỗi tín hiệu `BUY`, `SELL`, `HOLD` | 100 % khớp | So sánh chuỗi tín hiệu giữa hai lần chạy cùng đầu vào | Project Brief [[1, §15]](#ref-1) và nguyên tắc tất định ([Backtest](backtest.md#quy-tắc-dùng-chung), BT-111) | Confirmed |

## Gap analysis

Baseline độc lập, đối chiếu ngày 2026-12-06:

- Bộ use case và danh sách kịch bản biên/lỗi độc lập cho bài toán News & Sentiment do subagent viết ngày 2026-12-06 chỉ nhận mục tiêu vùng chức năng và actor, không đọc file tài liệu hay code nào trong repo.
- WCAG 2.2 mức A và AA: SC 1.4.1 (mức A, dùng chữ/biểu tượng kèm màu sắc), SC 2.4.3 (mức A, thứ tự focus khi mở/đóng hộp thoại) và SC 4.1.3 (mức AA, thông báo trạng thái qua `aria-live`) [[4]](#ref-4).

| ID | Gap | Baseline | Quyết định | Trạng thái |
| --- | --- | --- | --- | --- |
| NW-50 | Cần xác nhận quy tắc hoàn trả focus về phần tử kích hoạt sau khi đóng drawer chi tiết bài viết hoặc drawer nguồn tin | WCAG 2.2 SC 2.4.3 | Đóng bất kỳ drawer nào phải trả focus về đúng nút đã mở drawer đó (NW-39) | Closed |
| NW-51 | Thông báo trạng thái thu thập, lỗi tải feed và nhãn sentiment cần hỗ trợ trình đọc màn hình và không phụ thuộc duy nhất vào màu sắc | WCAG 2.2 SC 1.4.1 và SC 4.1.3 | Thông báo qua vùng live region không cướp focus (NW-49) và giữ chữ/biểu tượng kèm màu (NW-62) | Closed |
| NW-52 | Chưa có quy tắc loại trừ bài viết chưa hoàn tất phân tích khỏi mẫu số trung bình sentiment 24 giờ | Bộ use case độc lập (2026-12-06) | Không tính bài chờ phân tích thành `0` trong tổng hợp 24 giờ và giữ chỉ số không sinh `NaN` (NW-48) | Closed |
| NW-53 | Văn bản từ nguồn tin bên ngoài có thể chứa chỉ thị prompt injection hoặc làm sai cấu trúc kết quả phân tích | Bộ use case độc lập (2026-12-06) | Coi nội dung bài viết là dữ liệu không tin cậy và từ chối đầu ra sai cấu trúc (NW-47) | Closed |
| NW-54 | Tài liệu mô tả prototype chưa ghi đầy đủ các chỉ số `Average confidence`, `Articles analysed (24h)`, `Source coverage`, biến động 24 giờ và khác với quyết định lưu URL bài gốc | Đối chiếu chéo `News.dc.html` [[2]](#ref-2) với `news.md` [[5]](#ref-5) | Lấy `News.dc.html` làm nguồn giao diện chuẩn và giữ lưu URL bài gốc ([OQ-071](../open-questions.md#oq-071)) (NW-29, NW-31, NW-32) | Closed |
| NW-55 | Chưa chốt ngưỡng điểm quy đổi sang `Positive`, `Neutral`, `Negative` và công thức tổng hợp sentiment 24 giờ cho strategy | Bộ use case độc lập (2026-12-06) | Giữ mở để product owner chốt ngưỡng và công thức tổng hợp ([OQ-036](../open-questions.md#oq-036), [OQ-037](../open-questions.md#oq-037)) | Open |
| NW-56 | Chưa chốt quy tắc gắn nhiều coin và phạm vi lọc của `Source type` / `Assets` / `Refresh every` ở crawl nền | Bộ use case độc lập (2026-12-06) | Giữ mở theo danh sách câu hỏi News ([OQ-038](../open-questions.md#oq-038), [OQ-039](../open-questions.md#oq-039), [OQ-040](../open-questions.md#oq-040), [OQ-041](../open-questions.md#oq-041)) | Open |
| NW-57 | Chưa chốt nhu cầu xem tin cũ hơn 24 giờ, tìm kiếm từ khóa và phạm vi quản lý phiên bản template extraction | Bộ use case độc lập (2026-12-06) | Giữ mở theo danh sách câu hỏi News ([OQ-042](../open-questions.md#oq-042), [OQ-043](../open-questions.md#oq-043)) | Open |

## References

1. <a id="ref-1"></a>[Project Brief](sources/project-brief.md)
2. <a id="ref-2"></a>Màn News của prototype, [`News.dc.html`](../design/prototype/screens/News.dc.html)
3. <a id="ref-3"></a>[Architectural Decisions](../architecture/30-decisions.md)
4. <a id="ref-4"></a>W3C, *Web Content Accessibility Guidelines (WCAG) 2.2*, W3C Recommendation, 12/12/2024. <https://www.w3.org/TR/WCAG22/>
5. <a id="ref-5"></a>[News](../design/prototype/docs/requirements/news.md)
