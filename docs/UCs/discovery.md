# Discovery

Đọc file này để biết hành vi cấu hình, điều khiển và theo dõi Search, đọc Leaderboard và chuyển candidate sang Backtest.

## Tổng quan

Discovery giúp tìm và so sánh strategy bằng dữ liệu lịch sử. Candidate đứng đầu không bảo đảm lợi nhuận thật [[1, §6]](#ref-1). Search không tạo run trong lịch sử Backtest thủ công và không tạo thông báo riêng cho từng candidate [[2]](#ref-2).

| Actor | Mục tiêu |
| --- | --- |
| Người dùng đã đăng nhập | Cấu hình Search có giới hạn, điều khiển phiên, so sánh candidate và chọn candidate để kiểm chứng |

Trong phạm vi: Search settings, vòng đời phiên, Search activity, Top-K Leaderboard, Re-test và điểm vào Composite Builder [[2]](#ref-2). Builder dùng hành vi tạo và sửa composite đã định nghĩa trong Strategy Engine [[3, Tạo và sửa composite]](#ref-3).

Ngoài phạm vi: đặt lệnh thật, quản lý thông báo toàn workspace, Realtime onboarding và Settings [[4, Decisions]](#ref-4). Backtest thủ công sau khi nhận candidate thuộc Backtest [[5, Cấu hình và chạy backtest thủ công]](#ref-5).

| Tiền tố | Nhóm | Nguồn |
| --- | --- | --- |
| `UC-DI` | Mục tiêu người dùng trong Discovery | [[2]](#ref-2) |
| `DI` | Hành vi Search và Leaderboard | [[2]](#ref-2) |
| `GDI` | Khoảng trống Discovery so với baseline độc lập | Bộ kịch bản độc lập trong Gap analysis |

```mermaid
flowchart LR
    U([Người dùng đã đăng nhập]) --> C[Cấu hình Search]
    U --> L[Điều khiển phiên Search]
    U --> M[Theo dõi Search activity]
    U --> R[So sánh và Re-test candidate]
    U --> B[Tạo và sửa composite]
```

Các rule mô tả hành vi mục tiêu, không phải khả năng đã triển khai. Agent chốt các quyết định Discovery theo ủy quyền của product owner ngày 2026-12-03. Cơ sở là mục tiêu kiến trúc của Project Brief [[7, §9–12, §17, §26]](#ref-7). Kết quả câu hỏi nằm trong Open Questions [[6, Resolved & Dropped]](#ref-6).

## Quy tắc dùng chung

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-01 | Đánh giá candidate trong Search không thêm run vào lịch sử Backtest thủ công | 0 run | Chênh lệch số run thủ công trước và sau đánh giá candidate | Nguồn ghi Confirmed [[2]](#ref-2) | Confirmed |
| DI-02 | Search không tạo thông báo riêng cho từng candidate | 0 thông báo | Thông báo phát sinh khi đánh giá một candidate | Nguồn ghi Confirmed [[2]](#ref-2) | Confirmed |
| DI-03 | Phiên tự kết thúc khi đạt bất kỳ điều kiện dừng đang bật | — | — | Nguồn ghi Confirmed [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-04 | Search không có điều kiện dừng theo ngưỡng Score | — | — | Nguồn ghi Confirmed [[2, Cấu hình Search]](#ref-2) | Confirmed |

## Cấu hình Search (UC-DI-01)

- Trigger: người dùng mở Search settings.
- Precondition: người dùng đã đăng nhập. Phiên không ở Running, Pausing hoặc Paused.
- Thành công: cấu hình không còn lỗi và có thể dùng để Start.
- Thất bại: trường lỗi giữ giá trị để người dùng sửa. Start không tạo phiên.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Mở Search settings
    S-->>U: Hiển thị phương thức và điều kiện dừng
    U->>S: Chọn phương thức, bật điều kiện và nhập giới hạn
    S-->>U: Hiển thị lỗi tại trường nếu có
    U->>S: Đóng Search settings
    S-->>U: Hiển thị tóm tắt cấu hình
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Mở Search settings và chọn phương thức |
| 2 | Người dùng | Bật điều kiện dừng và nhập giới hạn tương ứng |
| 3 | Crypto Force | Kiểm tra các điều kiện đang bật |
| 4 | Người dùng | Đóng settings để xem tóm tắt phương thức và điều kiện đang bật |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-05 | Search method cho chọn Random và Domain-guided. Genetic có nhãn chưa hỗ trợ và không chọn được | 2 phương thức thực thi | Danh sách Search method | Agent chốt theo ủy quyền: đáp ứng cả tìm kiếm ngẫu nhiên và tri thức domain của đề bài [[7, §9]](#ref-7). Genetic là mở rộng, không giả lập thực thi | Confirmed |
| DI-06 | Candidates evaluated đang bật chỉ nhận giá trị trong khoảng cho phép | 10–10.000 candidate | Trường Candidates evaluated trước Start | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-07 | Search time đang bật chỉ nhận giá trị trong khoảng cho phép | 1–1.440 phút | Trường Search time trước Start | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-08 | Rounds without a better candidate đang bật chỉ nhận giá trị trong khoảng cho phép | 1–500 vòng | Trường Rounds without a better candidate trước Start | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-09 | Các điều kiện dừng bật và tắt độc lập | — | — | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-10 | Settings khóa khi phiên ở Running, Pausing hoặc Paused, kèm lời nhắc Stop để sửa | — | — | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-11 | Settings đã đóng hiển thị tóm tắt phương thức và điều kiện đang bật | — | — | [[2, Cấu hình Search]](#ref-2) | Confirmed |

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-12 | Giá trị của điều kiện đang bật nằm ngoài khoảng | Lỗi ngay dưới trường đó | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-13 | Không bật điều kiện dừng nào | Thông báo yêu cầu bật ít nhất một điều kiện dừng | [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-14 | Người dùng chọn Start khi cấu hình còn lỗi | Settings mở, toast báo lỗi và focus tới trường lỗi đầu tiên. Phiên không bắt đầu | [[2, Cấu hình Search]](#ref-2) | Confirmed |

## Điều khiển phiên Search (UC-DI-02)

- Trigger: người dùng chọn Start search.
- Precondition: cấu hình hợp lệ. Người dùng đã đăng nhập.
- Thành công: phiên kết thúc do điều kiện dừng hoặc Stop, giữ kết quả đã tìm được.
- Thất bại: phiên Failed hiển thị lý do và hành động Retry with the same settings.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Start search
    S-->>U: Running và toast bắt đầu
    U->>S: Pause
    S-->>U: Paused và tiến độ hiện tại
    U->>S: Resume
    S-->>U: Tiếp tục cùng phiên
    S-->>U: Completed khi đạt điều kiện dừng
```

```mermaid
stateDiagram-v2
    state "Chưa bắt đầu" as N
    state "Đang chạy" as R
    state "Đang tạm dừng" as D
    state "Tạm dừng" as P
    state "Hoàn tất" as C
    state "Người dùng dừng" as S
    state "Lỗi" as F
    [*] --> N
    N --> R: Bắt đầu phiên
    R --> D: Yêu cầu Pause
    D --> P: Hoàn tất phần đang đánh giá
    D --> C: Đạt điều kiện dừng
    D --> S: Stop
    D --> F: Lỗi không phục hồi được
    P --> R: Resume cùng phiên
    R --> C: Đạt điều kiện dừng
    R --> S: Stop
    P --> S: Stop
    P --> F: Hết thời hạn lưu phiên tạm dừng
    R --> F: Phiên gặp lỗi
    C --> R: Bắt đầu phiên mới
    S --> R: Bắt đầu phiên mới
    F --> R: Retry hoặc bắt đầu phiên mới
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Chọn Start search với cấu hình hợp lệ |
| 2 | Crypto Force | Hiển thị Running và toast nhắc phiên tự dừng ở điều kiện đầu tiên đạt tới |
| 3 | Người dùng | Chọn Pause để tạm dừng |
| 4 | Crypto Force | Hiển thị Paused, giữ tiến độ và báo số candidate đã đánh giá |
| 5 | Người dùng | Chọn Resume |
| 6 | Crypto Force | Tiếp tục cùng phiên tới khi đạt điều kiện dừng |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-15 | Resume tiếp tục cùng phiên và không đặt lại tiến độ | — | — | Nguồn ghi Confirmed [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-16 | Stop kết thúc phiên với trạng thái Stopped by you và giữ kết quả đã tìm được | — | — | Nguồn ghi Confirmed [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-17 | Pause chỉ có khi Running | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-18 | Resume chỉ có khi Paused | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-19 | Stop có khi Running, Pausing hoặc Paused | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-20 | Start new search sau trạng thái kết thúc tạo phiên mới với cấu hình hiện tại | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-21 | Retry with the same settings sau Failed tạo phiên mới với cấu hình của phiên lỗi | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-22 | Rời Discovery rồi quay lại vẫn thấy trạng thái và tiến độ phiên | — | — | [[2, Vòng đời một phiên Search]](#ref-2). Bao gồm reload và đăng nhập lại, xem khôi phục phiên (DI-86) | Confirmed |
| DI-23 | Tiến độ tiếp tục tính khi người dùng ở màn hình khác | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-24 | Phiên gặp lỗi | Failed kèm lý do và Retry with the same settings. Leaderboard giữ kết quả trước lỗi | [[2, Khi phiên Search kết thúc]](#ref-2) | Confirmed |
| DI-43 | Người dùng chọn Stop khi Running, Pausing hoặc Paused | Kết thúc với phản hồi Stop giữ kết quả (DI-16) | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-44 | Người dùng chọn Start new search sau khi phiên kết thúc | Bắt đầu phiên mới với cấu hình hiện tại (DI-20) | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-45 | Người dùng chọn Retry with the same settings sau Failed | Bắt đầu phiên mới với cấu hình phiên lỗi (DI-21) | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |

Ranh giới Pause và đồng hồ Search tuân theo điều khiển phiên (DI-75, DI-76).

## Theo dõi Search activity (UC-DI-03)

- Trigger: người dùng mở Discovery khi đã có phiên.
- Precondition: người dùng đã đăng nhập.
- Thành công: người dùng phân biệt được tiến độ, trạng thái và lý do kết thúc.
- Thất bại: khi không đọc được trạng thái, giữ bản đã tải kèm nhãn mất kết nối và thời điểm đồng bộ cuối (DI-87).

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Mở Discovery có phiên
    S-->>U: Trạng thái, tiến độ và Best so far
    S-->>U: Banner lý do kết thúc khi phiên kết thúc
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Người dùng | Mở Discovery để theo dõi phiên |
| 2 | Crypto Force | Hiển thị Search activity và Best so far |
| 3 | Crypto Force | Khi phiên kết thúc, hiển thị banner theo trạng thái |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-25 | Activity hiển thị số candidate đã đánh giá, số vòng, số vòng chưa cải thiện và thời gian đã chạy | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Confirmed |
| DI-131 | Activity hiển thị thời gian đánh giá trung bình mỗi lượt đánh giá đã hoàn tất và ẩn mục này khi chưa có lượt đánh giá hoàn tất | — | — | Agent đề xuất bổ sung quan sát tiến trình cho vòng lặp Search [[7, §12]](#ref-7) | Proposed |
| DI-132 | Khi phiên đang Running hoặc Pausing, Activity hiển thị danh sách candidate đang được backtest theo thứ tự sinh | Tối đa 10 candidate | Danh sách candidate đang đánh giá trên Activity | Agent đề xuất bổ sung quan sát tiến trình cho vòng lặp Search [[7, §12]](#ref-7); giới hạn 10 để giữ bố cục Activity ổn định | Proposed |
| DI-26 | Mỗi điều kiện đang bật có thanh tiến trình theo giới hạn tương ứng | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Confirmed |
| DI-27 | Best so far hiển thị Score, Return và Max DD của candidate tốt nhất hiện tại | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Confirmed |
| DI-28 | Best so far nhắc re-test trên dữ liệu độc lập trước khi kết luận | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Confirmed |
| DI-29 | Banner Completed nêu điều kiện dừng đã đạt | — | — | [[2, Khi phiên Search kết thúc]](#ref-2) | Confirmed |
| DI-30 | Banner Stopped by you nêu số candidate đã đánh giá trước khi dừng | — | — | [[2, Khi phiên Search kết thúc]](#ref-2) | Confirmed |
| DI-31 | Phiên kết thúc tạo toast và thông báo kết thúc phiên | — | — | [[2, Khi phiên Search kết thúc]](#ref-2). Thông báo kết thúc thuộc tài khoản, kể cả khi đang ở màn khác (DI-90) | Confirmed |

Thông báo toàn workspace không thuộc UI Phase 1 [[4, Decisions]](#ref-4). Yêu cầu đích gồm thông báo kết thúc phiên (DI-90). Đơn vị tiến độ và điều kiện dừng nằm trong quy tắc thực thi dưới đây.

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-46 | Phiên Completed | Banner nêu điều kiện dừng đã đạt (DI-29) | [[2, Khi phiên Search kết thúc]](#ref-2) | Confirmed |
| DI-47 | Phiên Stopped by you | Banner nêu số candidate trước khi dừng (DI-30) | [[2, Khi phiên Search kết thúc]](#ref-2) | Confirmed |
| DI-48 | Phiên Failed | Lý do lỗi và hành động Retry (DI-24) | [[2, Khi phiên Search kết thúc]](#ref-2) | Confirmed |

## Xem Leaderboard và Re-test candidate (UC-DI-04)

- Trigger: người dùng mở Leaderboard.
- Precondition: người dùng đã đăng nhập. Re-test cần có candidate.
- Thành công: Backtest chọn sẵn candidate người dùng đã chọn.
- Thất bại: lỗi tải giữ dữ liệu cũ kèm thời điểm đồng bộ. candidate hết hạn báo không còn khả dụng (DI-87, DI-96).

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant S as Crypto Force
    U->>S: Chọn tiêu chí xếp hạng
    S-->>U: Hiển thị candidate theo tiêu chí
    U->>S: Re-test candidate
    S-->>U: Mở Backtest với candidate đã chọn sẵn
```

| Bước | Actor | Hành động |
| --- | --- | --- |
| 1 | Crypto Force | Hiển thị Top-K theo Score mặc định |
| 2 | Người dùng | Chọn tiêu đề cột trên desktop hoặc Sort by trên màn hình hẹp |
| 3 | Crypto Force | Hiển thị danh sách theo tiêu chí đã chọn |
| 4 | Người dùng | Xem chỉ số và chọn Re-test trên candidate |
| 5 | Crypto Force | Mở Backtest với candidate đã chọn sẵn |

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-32 | Leaderboard cho chọn Return, Win rate, Max DD hoặc Score, mặc định Score | 4 tiêu chí | Tiêu đề cột và Sort by | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-33 | Max DD xếp từ mức sụt giảm nhỏ nhất | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-34 | Cột đang xếp hạng có thuộc tính aria-sort | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-35 | Mỗi candidate hiển thị Return, Win rate, Max DD, Score, số trades và thanh so sánh Return với Max DD | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-133 | Mỗi candidate trên bảng Leaderboard, mục More metrics của card màn hình hẹp và hộp thoại chi tiết hiển thị thêm Sharpe và Profit factor, hiện dấu gạch khi tỷ số không xác định | — | — | [[7, §10–11]](#ref-7); quy tắc tỷ số có mẫu bằng 0 của Backtest (BT-110) [[5, Quy tắc dùng chung]](#ref-5) | Confirmed |
| DI-36 | Candidate có số trades dưới ngưỡng hiển thị nhãn few | 50 trades | Số trades của candidate trên Leaderboard | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-37 | Màn hình hẹp dùng card có Score, Return, Max DD và Re-test | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-38 | More metrics trên card mở Win rate, số trades và thanh so sánh | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-39 | Score và Max DD có tooltip giải thích | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-40 | Re-test chỉ liên kết Library item khi tên và executable definition cùng khớp candidate | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-41 | Re-test không có Library item khớp mở candidate dạng unsaved với rules và definition của candidate | — | — | [[2, Xem và mở candidate]](#ref-2) | Confirmed |
| DI-42 | Leaderboard không có candidate hiển thị trạng thái rỗng thay cho candidate minh họa | — | — | Phạm vi UI đã duyệt [[4, Phase 1 UI scope]](#ref-4), trạng thái rỗng trong prototype [[8]](#ref-8) | Confirmed |

Công thức Score thuộc quy tắc chấm điểm Backtest (BT-64), không định nghĩa lại tại Discovery [[5, Quy tắc dùng chung]](#ref-5). Tập Top-K và thứ tự hòa điểm tuân theo quy tắc kết quả (DI-91–DI-95).

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-49 | Leaderboard không có candidate | Hiển thị trạng thái rỗng (DI-42) | [[4, Decisions]](#ref-4) [[8]](#ref-8) | Confirmed |
| DI-50 | Re-test không có Library item khớp tên và definition | Mở candidate dạng unsaved trong Backtest (DI-41) | [[2, Xem và mở candidate]](#ref-2) | Confirmed |

## Dùng Composite Builder trong Discovery (UC-DI-05)

- Trigger: người dùng mở Composite Builder trong Discovery.
- Precondition: người dùng đã đăng nhập.
- Thành công: lưu composite hoặc chuyển cấu hình sang Backtest theo hành vi Builder [[3, Tạo và sửa composite]](#ref-3).
- Thất bại: dùng luồng lỗi của Builder, không tạo quy tắc Builder riêng trong Discovery [[3, Tạo và sửa composite]](#ref-3).

Luồng chính, luồng thay thế, nháp, lưu và sửa composite thuộc mục Tạo và sửa composite của Strategy Engine [[3]](#ref-3). Builder không tự đổi không gian Search. Người dùng có thể chọn Use blocks in Search để đưa tập block hiện tại vào settings khi không có phiên hoạt động (DI-52).

## Miền tìm kiếm và dữ liệu đánh giá

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-51 | Search sinh strategy đơn hoặc composite từ tập block người dùng chọn, không đọc ngầm item Library | — | — | Agent chốt theo ủy quyền, 2026-12-03: miền thử nghiệm tường minh, mở rộng theo Strategy mới [[7, §7–9]](#ref-7) | Confirmed |
| DI-52 | Use blocks in Search chỉ sao chép lựa chọn block từ Builder, không thay đổi nháp Builder | — | — | Agent chốt theo ủy quyền, 2026-12-03: tái sử dụng ý tưởng mà không ràng buộc hai mục tiêu | Confirmed |
| DI-53 | Settings cho chọn MA, RSI, Bollinger Bands và Support / Resistance | 4 block | Danh sách block trong Search settings | Agent chốt theo ủy quyền, 2026-12-03: khớp phạm vi Strategy Engine [[3, Tạo và sửa composite]](#ref-3) | Confirmed |
| DI-54 | Random lấy mẫu không lặp trên toàn miền hợp lệ đã chọn bằng seed của phiên | — | — | Agent chốt theo ủy quyền, 2026-12-03: thử cả strategy đơn và composite, tránh lãng phí đánh giá trùng [[7, §9]](#ref-7) | Confirmed |
| DI-55 | Domain-guided chỉ sinh composite gồm Trend, Momentum và ít nhất một nhóm Structure hoặc Volatility | — | — | Agent chốt theo ủy quyền, 2026-12-03: đưa tri thức bổ trợ vào Search [[7, §9]](#ref-7). MA thuộc Trend, RSI thuộc Momentum, S/R thuộc Structure, Bollinger thuộc Volatility | Confirmed |
| DI-56 | Domain-guided thiếu nhóm bắt buộc báo lỗi tại lựa chọn block và chặn Start | — | — | Agent chốt theo ủy quyền, 2026-12-03: không âm thầm chuyển sang Random | Confirmed |
| DI-57 | Mỗi candidate chứa tối đa một instance của mỗi loại block | 1 instance mỗi loại | Danh sách block trong định nghĩa candidate | Agent chốt theo ủy quyền, 2026-12-03: loại tổ hợp lặp cùng indicator, cho phép tập con của các block đã chọn | Confirmed |
| DI-58 | Composite Search dùng Majority hoặc Weighted theo lựa chọn settings | 2 cách bỏ phiếu | Danh sách phương pháp kết hợp | Agent chốt theo ủy quyền, 2026-12-03: kế thừa hành vi bỏ phiếu Backtest [[5, Quy tắc dùng chung]](#ref-5) | Confirmed |
| DI-59 | Weights Search là số dương theo bước và có tổng bằng một | Bước 0,1, tổng 1 | Vector weights của candidate Weighted | Agent chốt theo ủy quyền, 2026-12-03: miền hữu hạn chứa 0,4/0,3/0,3. Weight 0 tương đương bỏ block nên không sinh | Confirmed |
| DI-60 | Search cho nhập danh sách giá trị hữu hạn cho từng tham số của block đã chọn | 1–20 giá trị mỗi tham số | Số giá trị khác nhau trong một danh sách settings | Agent chốt theo ủy quyền, 2026-12-03: đủ khảo sát có kiểm soát, không giới hạn ở preset | Confirmed |
| DI-61 | Settings báo lỗi cho tham số không hữu hạn, sai kiểu hoặc không thỏa ràng buộc của strategy | — | — | Agent chốt theo ủy quyền, 2026-12-03: không cắt ngầm giá trị sai. MA nhanh phải nhỏ hơn MA chậm, RSI oversold nhỏ hơn overbought | Confirmed |
| DI-62 | Settings hiển thị số candidate hợp lệ sau loại trùng trước Start | — | — | Agent chốt theo ủy quyền, 2026-12-03: người dùng thấy kích thước không gian và số tổ hợp bị loại | Confirmed |
| DI-63 | Một phiên chỉ đánh giá tối đa số candidate duy nhất trong giới hạn an toàn | 100.000 candidate | Tổng candidate có kết quả thành công hoặc lỗi cuối cùng trong phiên | Agent chốt theo ủy quyền, 2026-12-03: mở rộng hơn giới hạn bật ở prototype nhưng chặn bùng nổ tổ hợp. Không gian có thể lớn hơn giới hạn | Confirmed |
| DI-64 | Seed là số nguyên không dấu, được sinh khi bỏ trống và hiển thị trước Start | 0–4.294.967.295 | Trường Seed của cấu hình phiên | Agent chốt theo ủy quyền, 2026-12-03: seed 32-bit cho phép tái lập và chia sẻ cấu hình thử nghiệm | Confirmed |
| DI-65 | Search dùng pair, timeframe, ngày UTC, vốn, phí và slippage do người dùng chọn trước Start | — | — | Agent chốt theo ủy quyền, 2026-12-03: dùng tập lựa chọn và validation của Backtest [[5, Cấu hình và chạy backtest thủ công]](#ref-5). Không đổi pair Realtime | Confirmed |
| DI-66 | Cấu hình được cố định khi Start được chấp nhận, kể cả grids và các phiên bản strategy | — | — | Agent chốt theo ủy quyền, 2026-12-03: sửa Library hoặc Builder không đổi thí nghiệm đang chạy | Confirmed |
| DI-67 | Mọi candidate của phiên dùng cùng bộ nến đóng và cùng giả định mô phỏng | — | — | Agent chốt theo ủy quyền, 2026-12-03: đánh giá công bằng với quy tắc chi phí, SHORT và Score của Backtest [[5, Quy tắc dùng chung]](#ref-5) | Confirmed |
| DI-68 | Search chỉ bắt đầu đánh giá sau khi đủ nến warm-up cho candidate có nhu cầu lớn nhất trong miền | — | — | Agent chốt theo ủy quyền, 2026-12-03: không so các candidate trên khoảng giao dịch khác nhau. Thiếu nến hoặc sai OHLCV làm phiên Failed trước đánh giá | Confirmed |
| DI-69 | Search không dùng nến sau thời điểm tạo tín hiệu hoặc nến đang mở | 0 nến tương lai | Bộ dữ liệu có thể tác động lên tín hiệu tại mỗi thời điểm | Agent chốt theo ủy quyền, 2026-12-03: kế thừa nguyên tắc nhân quả Backtest [[5, Quy tắc dùng chung]](#ref-5) | Confirmed |

Grids mặc định dưới đây là agent đề xuất và chốt theo ủy quyền ngày 2026-12-03. Chúng là miền nghiên cứu, không phải khuyến nghị đầu tư. Người dùng được sửa từng danh sách trong giới hạn tham số (DI-60, DI-61). Các tổ hợp sai ràng buộc bị loại trước khi tính kích thước miền. Danh sách có thứ tự tăng dần cho số và thứ tự hiển thị cho enum.

| Block | Grid mặc định | Lý do và thay đổi so với nguồn |
| --- | --- | --- |
| MA (Trend) | fastPeriod: 10, 20, 50. slowPeriod: 20, 50, 200. maType: sma, ema. mode: trend, crossover | Các cặp 10/20, 20/50, 50/200 có trong đề bài [[7, §9]](#ref-7). Mở rộng tích chéo hợp lệ và hai cách biểu diễn xu hướng để nghiên cứu thay vì một preset |
| RSI (Momentum) | period: 14, 21. oversold: 20, 25, 30. overbought: 70, 75, 80 | Bao phủ ví dụ đề bài [[7, §6, §9]](#ref-7), mở rộng tích chéo quanh các ví dụ |
| Bollinger (Volatility) | period: 20, 30. stdDevMultiplier: 1.5, 2, 2.5. mode: reversion, breakout | Agent đề xuất quanh mốc 20/2, kiểm tra độ nhạy và cả hai cách giao dịch nêu trong đề bài [[7, §6]](#ref-7) |
| S/R (Structure) | lookback: 20, 50, 100. tolerancePercent: 0.25, 0.5, 1. mode: reversion, breakout | Agent đề xuất để so độ nhạy cửa sổ và vùng giá. Đề bài chỉ nêu ý tưởng, không cho các mốc [[7, §6]](#ref-7) |

Random cho chọn kích thước từ strategy đơn tới toàn tập block đã chọn. Domain-guided lấy đúng một block mỗi nhóm được dùng và không sinh strategy đơn. Với bốn block ban đầu, miền Domain-guided gồm MA + RSI + S/R, MA + RSI + Bollinger và MA + RSI + S/R + Bollinger. Không chọn ngầm sentiment, SMC hay Wyckoff khi chúng chưa có khả năng thực thi đã duyệt.

Settings mặc định chọn cả bốn block, Random, cả Majority và Weighted, Top-K mặc định và trần candidate theo bảng cấu hình. Giới hạn Candidates mặc định là 500, Search time là 60 phút và vòng không cải thiện là 50. Cả ba bật. Agent chốt các mặc định này để có cả ngân sách khối lượng, thời gian và độ trì trệ, dựa trên ví dụ vòng lặp của đề bài [[7, §12]](#ref-7). Người dùng được tắt từng điều kiện nhưng trần an toàn vẫn áp dụng (DI-63). Giới hạn nhập Candidates giữ 10–10.000 (DI-06).

Ngưỡng Weighted và cách chuẩn hóa dùng quy tắc Backtest (BT-66, BT-95), không tìm kiếm một công thức bỏ phiếu khác [[5, Quy tắc dùng chung]](#ref-5). Stop loss và take profit có thể cấu hình chung theo miền hợp lệ của Backtest, mặc định không đặt. Chúng được cố định cho toàn phiên. Strategy mới tham gia Search khi có tham số hợp lệ và nhóm domain công bố được trong settings. Không cần sửa quy tắc xếp hạng để thêm strategy.

## Quy tắc thực thi và điều khiển

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-70 | Một vòng gồm một nhóm candidate duy nhất theo thứ tự sinh, vòng cuối có thể ít hơn | Tối đa 25 candidate | Số candidate trong một vòng | Agent chốt theo ủy quyền, 2026-12-03: batch logic cố định để không phụ thuộc số lượt xử lý đồng thời. Giữ kích thước prototype, không giữ tốc độ mô phỏng | Confirmed |
| DI-71 | Evaluated chỉ tăng khi candidate đã có kết quả đánh giá thành công được giữ | 1 lần mỗi candidate | Chênh lệch bộ đếm khi một kết quả thành công được chấp nhận | Agent chốt theo ủy quyền, 2026-12-03: retry và kết quả trùng không làm tăng bộ đếm | Confirmed |
| DI-72 | Một vòng chỉ kết thúc khi từng candidate của vòng có kết quả thành công hoặc lỗi cuối cùng | — | — | Agent chốt theo ủy quyền, 2026-12-03: đếm vòng không phụ thuộc thứ tự hoàn tất | Confirmed |
| DI-73 | Cải thiện là Score của candidate đủ điều kiện xếp hạng cao hơn Best so far theo độ chính xác của công thức Score Backtest | — | — | Agent chốt theo ủy quyền, 2026-12-03: Candidate đủ điều kiện đầu tiên thiết lập Best so far và tính là cải thiện. Khi chưa có candidate đủ điều kiện, Best so far hiện chưa có kết quả. Không dùng Return hay tie-break thay điều kiện cải thiện [[5, Quy tắc dùng chung]](#ref-5) | Confirmed |
| DI-74 | Vòng có cải thiện đặt lại số vòng không cải thiện, vòng không có kết quả thành công vẫn tính không cải thiện | 0 vòng sau cải thiện | Bộ đếm sau khi kết thúc vòng | Agent chốt theo ủy quyền, 2026-12-03: ngăn vòng lặp vô hạn khi mọi candidate lỗi | Confirmed |
| DI-75 | Pause ngừng nhận candidate mới và chờ các candidate đang đánh giá hoàn tất trước khi xác nhận Paused | — | — | Agent chốt theo ủy quyền, 2026-12-03: UI hiển thị Pausing trong lúc chờ. Không hủy công việc hợp lệ | Confirmed |
| DI-76 | Search time cộng thời gian từ Running tới Paused hoặc trạng thái kết thúc, gồm chờ xử lý và phục hồi khi Running | 0 giây Paused | Đồng hồ hoạt động của phiên, loại khoảng Paused đã xác nhận | Agent chốt theo ủy quyền, 2026-12-03: tránh tiêu hao ngân sách khi người dùng chủ động tạm dừng | Confirmed |
| DI-77 | Khi đạt giới hạn thời gian, Stop hoặc điều kiện dừng khác, phiên không nhận thêm kết quả mới | 0 cập nhật sau điểm dừng | Chênh lệch kết quả sau thời điểm kết thúc được chấp nhận | Agent chốt theo ủy quyền, 2026-12-03: hủy phần đang xử lý, giữ mọi kết quả đã chấp nhận. Không đợi hết vòng | Confirmed |
| DI-78 | Khi nhiều điều kiện cùng đạt, banner liệt kê mọi điều kiện đạt ở điểm dừng | — | — | Agent chốt theo ủy quyền, 2026-12-03: không che lý do. Thứ tự hiển thị là candidate, thời gian, không cải thiện, hết miền, trần an toàn | Confirmed |
| DI-79 | Hết miền hợp lệ kết thúc Completed kể cả chưa đạt giới hạn người dùng | — | — | Agent chốt theo ủy quyền, 2026-12-03: Random và Domain-guided không phát lại candidate để kéo dài phiên | Confirmed |
| DI-80 | Một tài khoản chỉ có một phiên Running, Pausing hoặc Paused | 1 phiên hoạt động | Số phiên hoạt động của tài khoản trên mọi thiết bị | Agent chốt theo ủy quyền, 2026-12-03: giữ điều khiển nhất quán, vẫn cho các tài khoản khác chạy độc lập | Confirmed |
| DI-81 | Lệnh Start gửi lại với cùng mã thao tác trả cùng phiên | 1 phiên mỗi mã thao tác | Số phiên được tạo bởi các lần gửi lại cùng thao tác Start | Agent chốt theo ủy quyền, 2026-12-03: không tạo phiên kép khi response mất | Confirmed |
| DI-82 | Lệnh điều khiển dựa trên trạng thái cũ bị từ chối và trả trạng thái hiện tại | — | — | Agent chốt theo ủy quyền, 2026-12-03: lệnh được chấp nhận trước có hiệu lực trước. Stop trên trạng thái kết thúc chỉ trả trạng thái đó | Confirmed |
| DI-83 | Hệ thống xử lý candidate đồng thời trong giới hạn công bố | Tối đa 8 candidate toàn hệ thống, 2 candidate mỗi tài khoản | Số candidate đang đánh giá tại một thời điểm | Agent chốt theo ủy quyền, 2026-12-03: khớp tải 8 job của QA hiện có, chia tài nguyên thay vì chạy tuần tự toàn Search | Confirmed |
| DI-84 | Phiên chờ tài nguyên hiển thị Waiting for capacity trong Running | — | — | Agent chốt theo ủy quyền, 2026-12-03: chia lượt theo tài khoản, không để một tài khoản chiếm mọi lượt. Thời gian chờ vẫn tính Search time | Confirmed |
| DI-85 | Lệnh Stop khi đang Pausing vẫn kết thúc phiên | — | — | Agent chốt theo ủy quyền, 2026-12-03: yêu cầu Stop không bị mất khi đang chờ Pause | Confirmed |
| DI-86 | Reload, đóng tab, Sign out hoặc hết phiên đăng nhập không dừng Search | — | — | Agent chốt theo ủy quyền, 2026-12-03: đăng nhập lại cùng tài khoản khôi phục trạng thái, kết quả và lịch sử từ hệ thống | Confirmed |
| DI-87 | Mất kết nối giữ dữ liệu cuối kèm thời điểm đồng bộ và khóa điều khiển đến khi đọc lại trạng thái | — | — | Agent chốt theo ủy quyền, 2026-12-03: tự đồng bộ khi mạng phục hồi, có nút Retry. Không báo thành công cho lệnh chưa xác nhận | Confirmed |
| DI-88 | Khởi động lại sau lỗi xử lý tiếp tục cùng phiên với kết quả đã chấp nhận | 0 kết quả mất hoặc đếm lặp | Đối chiếu tiến độ và candidate trước và sau phục hồi | Agent chốt theo ủy quyền, 2026-12-03: không yêu cầu mở trình duyệt. Chỉ đánh giá lại phần chưa có kết quả | Confirmed |
| DI-89 | Lỗi tạm thời của đánh giá được tự thử lại rồi ghi lỗi cuối cùng nếu vẫn thất bại | 2 lần retry sau lần đầu, chờ 1 và 4 giây | Lịch sử lần thử của cùng candidate | Agent chốt theo ủy quyền, 2026-12-03: đủ chịu lỗi ngắn, không retry vô hạn. Sai định nghĩa hoặc lỗi tính toán tất định không retry | Confirmed |
| DI-90 | Mỗi phiên kết thúc có một thông báo trong tài khoản với link về phiên | 1 thông báo | Số thông báo của phiên Completed, Stopped hoặc Failed | Agent chốt theo ủy quyền, 2026-12-03: có thông báo dù ở màn khác hoặc đang offline. Toast chỉ hiện khi đang dùng workspace | Confirmed |

Stop conditions luôn được kiểm tra trước khi bắt đầu đánh giá tiếp và trước khi chấp nhận kết quả. Giới hạn Candidates chỉ tính kết quả thành công (DI-71). Số kết quả thành công đã nhận cộng số candidate đang đánh giá không vượt giới hạn Candidates đang bật. Tổng thành công và lỗi cuối cùng chịu trần an toàn (DI-63). Pausing vẫn thuộc Running để tính thời gian và áp dụng điều kiện dừng. Nếu điều kiện dừng đạt khi Pausing, phiên kết thúc thay vì chuyển Paused.

## Kết quả, lịch sử và kiểm chứng candidate

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-91 | Leaderboard thuộc riêng từng phiên và giữ Top-K theo Score | K mặc định 10, cho chọn 1–100 | Số candidate được giữ trên Leaderboard phiên | Agent chốt theo ủy quyền, 2026-12-03: mặc định theo ví dụ Project Brief [[7, §11]](#ref-7). Trần 100 cho khảo sát mà giới hạn dữ liệu | Confirmed |
| DI-92 | Đổi tiêu chí sort chỉ sắp xếp lại tập Top-K đã giữ theo Score | — | — | Agent chốt theo ủy quyền, 2026-12-03: UI ghi rõ phạm vi. Không trình bày như Top-K toàn miền theo Return | Confirmed |
| DI-93 | Score, Return và Win rate xếp giảm dần, Max DD xếp từ giá trị ít âm hơn | — | — | Agent chốt theo ủy quyền, 2026-12-03: khớp cách đọc hiệu quả và rủi ro của đề bài [[7, §10–11]](#ref-7) | Confirmed |
| DI-94 | Hòa tiêu chí sort được phân xử bằng Score, Max DD ít âm hơn, Return rồi thứ tự sinh sớm hơn | — | — | Agent chốt theo ủy quyền, 2026-12-03: bỏ tiêu chí đã dùng trước đó. Thứ tự không phụ thuộc thời điểm hoàn tất | Confirmed |
| DI-95 | Candidate không có trade được tính Evaluated nhưng không vào Leaderboard | 0 trade | Số trade của candidate bị loại khỏi xếp hạng | Agent chốt theo ủy quyền, 2026-12-03: tránh strategy không giao dịch thắng nhờ điểm rủi ro. Candidate có ít trade vẫn có nhãn few (DI-36) | Confirmed |
| DI-96 | Candidate hết thời hạn lưu báo không còn khả dụng và không cho Re-test hoặc Save | — | — | Agent chốt theo ủy quyền, 2026-12-03: không chuyển ngầm sang candidate khác. Lỗi tải lần đầu có Retry thay cho empty state | Confirmed |
| DI-97 | Candidate đang được xem giữ nguyên định danh khi thứ hạng thay đổi | — | — | Agent chốt theo ủy quyền, 2026-12-03: không chuyển focus sang hàng mới. Candidate rời Top-K có nhãn ngoài Top-K, vẫn xem tới khi hết hạn | Confirmed |
| DI-98 | Lịch sử phiên cho mở lại cấu hình, lý do kết thúc và Top-K của phiên cũ | — | — | Agent chốt theo ủy quyền, 2026-12-03: Start mới không xóa kết quả phiên trước. Tên Library thay đổi không sửa snapshot | Confirmed |
| DI-99 | Phiên kết thúc giữ cấu hình, mọi định nghĩa candidate đã thử, chỉ số và lỗi cuối cùng trong thời hạn | 30 ngày từ lúc kết thúc | Thời điểm hết quyền đọc và Re-test dữ liệu phiên | Agent chốt theo ủy quyền, 2026-12-03: giữ khả năng audit và replay, chi phí bị chặn bởi trần đánh giá. Không giữ toàn bộ trade của từng candidate | Confirmed |
| DI-100 | Phiên Paused quá hạn kết thúc Failed với lý do hết hạn tạm dừng | 7 ngày từ khi xác nhận Paused | Thời gian liên tục ở Paused | Agent chốt theo ủy quyền, 2026-12-03: tránh khóa tài khoản vô hạn. Kết quả sau đó tuân theo retention phiên kết thúc | Confirmed |
| DI-101 | Chi tiết phiên hiển thị ngày hết hạn trước khi dữ liệu bị xóa | — | — | Agent chốt theo ủy quyền, 2026-12-03: người dùng có thể lưu candidate vào Library trước hạn | Confirmed |
| DI-102 | Save to Library mở form tên để lưu bản sao nguyên định nghĩa candidate | — | — | Agent chốt theo ủy quyền, 2026-12-03: dùng quy tắc tên, quota, lỗi lưu và version của Library [[3]](#ref-3). Áp dụng cho cả candidate đơn và composite. Giữ nguyên mọi tham số và weights, không thay bằng mặc định của Builder | Confirmed |
| DI-103 | Candidate đã lưu vào Library không mất khi dữ liệu Search hết hạn | — | — | Agent chốt theo ủy quyền, 2026-12-03: Library sở hữu bản sao độc lập. Không thay thế snapshot bằng tham chiếu có thể bị sửa | Confirmed |
| DI-104 | Re-test điền đúng định nghĩa, pair, timeframe, ngày, vốn, phí và slippage của candidate nguồn | — | — | Agent chốt theo ủy quyền, 2026-12-03: không tự chạy run. Người dùng xác nhận Run backtest trong Backtest [[5]](#ref-5) | Confirmed |
| DI-105 | Re-test hiển thị mã phiên nguồn và cảnh báo khi khoảng dữ liệu kiểm chứng trùng Search | — | — | Agent chốt theo ủy quyền, 2026-12-03: cho sửa khoảng kiểm chứng độc lập. Chạy lại cùng khoảng là reproduction, không phải bằng chứng ngoài mẫu | Confirmed |
| DI-106 | Chi tiết phiên cho tải cấu hình, seed, phiên bản generator, strategy, engine, Score và định danh bộ nến | — | — | Agent chốt theo ủy quyền, 2026-12-03: đủ audit nguồn kết quả. Ghi thêm thứ tự sinh và trạng thái cuối của từng candidate | Confirmed |
| DI-107 | Bộ nến đóng dùng cho Search được tải lại nguyên vẹn trong thời hạn lưu của phiên | — | — | Agent chốt theo ủy quyền, 2026-12-03: lưu dữ liệu nghiên cứu chứ không chỉ ghi pair và khoảng ngày. Engine cũ không còn khả dụng phải báo rõ không thể replay | Confirmed |
| DI-108 | Chạy lại với cùng đầu vào, seed và các phiên bản cho cùng thứ tự candidate và kết quả | 100 % candidate khớp | So sánh hai lượt chạy không bị ngắt hoặc giới hạn theo đồng hồ, với sai số chỉ số của Backtest | Agent chốt theo ủy quyền, 2026-12-03: định danh và thứ tự logic không phụ thuộc mức song song. Time budget có thể tạo tập kết quả ngắn khác nhau | Confirmed |

## Lỗi, retry và quyền truy cập

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-109 | Lỗi candidate cuối cùng không đưa candidate vào Leaderboard và tăng bộ đếm Failed candidates | 1 lần mỗi candidate | Bộ đếm lỗi sau khi hết retry hoặc gặp lỗi tất định | Agent chốt theo ủy quyền, 2026-12-03: kết quả lỗi không tạo chỉ số giả và không làm hỏng candidate khác | Confirmed |
| DI-110 | Phiên Failed khi dữ liệu chung không hợp lệ hoặc hết retry phục hồi hạ tầng | — | — | Agent chốt theo ủy quyền, 2026-12-03: lỗi candidate riêng chỉ bỏ candidate. Lỗi xác thực hoặc quyền không retry | Confirmed |
| DI-111 | Hạ tầng tạm thời lỗi được thử phục hồi có giới hạn | 3 lần sau lần đầu, chờ 5, 15, 30 giây | Các lần phục hồi liên tiếp không thành công của phiên | Agent chốt theo ủy quyền, 2026-12-03: chặn vòng lỗi vô hạn. Running vẫn tính thời gian, đạt điều kiện dừng thì kết thúc Completed trước retry tiếp | Confirmed |
| DI-112 | Phiên Failed khi gặp một chuỗi lỗi candidate cuối cùng liên tiếp | 10 candidate lỗi liên tiếp | Chuỗi candidate theo thứ tự sinh, reset khi có thành công | Agent chốt theo ủy quyền, 2026-12-03: phát hiện lỗi toàn miền trước khi lãng phí toàn bộ budget | Confirmed |
| DI-113 | Một candidate vượt thời hạn đánh giá ghi lỗi cuối cùng và không retry timeout | 10 phút từ khi bắt đầu mỗi lần đánh giá | Thời gian thực hiện một candidate, không tính chờ tài nguyên | Agent chốt theo ủy quyền, 2026-12-03: khớp giới hạn Backtest [[5]](#ref-5). Giới hạn Search hoặc Stop đến trước vẫn cắt sớm | Confirmed |
| DI-114 | Retry with the same settings tạo phiên độc lập có liên kết về phiên lỗi | 0 kết quả chuyển sang phiên mới | Số kết quả cũ xuất hiện như đánh giá mới | Agent chốt theo ủy quyền, 2026-12-03: giữ nguyên seed và snapshot đầu vào, bộ đếm mới bằng 0. Nếu snapshot hết hạn phải cấu hình phiên mới | Confirmed |
| DI-115 | Dữ liệu hết hạn không còn được đọc, tải về hoặc Re-test | 0 truy cập thành công sau hạn | Response đọc và hành động sau thời điểm expiresAt | Agent chốt theo ủy quyền, 2026-12-03: quyền truy cập kết thúc đúng hạn lưu, kể cả khi dữ liệu chưa được dọn khỏi hệ thống | Confirmed |
| DI-116 | Người dùng chỉ đọc và điều khiển phiên cùng candidate của tài khoản mình | 0 dữ liệu tài khoản khác | Kết quả truy cập theo mã phiên hoặc candidate của tài khoản khác | Agent chốt theo ủy quyền, 2026-12-03: cùng phản hồi không tìm thấy như mã không tồn tại | Confirmed |
| DI-117 | Xóa tài khoản dừng Search và xóa dữ liệu Discovery của tài khoản | — | — | Agent chốt theo ủy quyền, 2026-12-03: không phát thông báo hay khôi phục kết quả sau xóa. Quy trình xác nhận xóa thuộc quản lý tài khoản | Confirmed |

Các trường hợp phát sinh từ grids, retention và lưu candidate được chốt cùng phạm vi Phase 2 [[6, Resolved & Dropped]](#ref-6).

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-128 | Hai candidate là trùng khi cùng loại strategy, tham số, tập block, cách bỏ phiếu và weights sau chuẩn hóa | — | — | Agent chốt theo ủy quyền, 2026-12-03: tên và thứ tự liệt kê block không tạo candidate mới. Weights luôn đi cùng block tương ứng | Confirmed |
| DI-129 | Candidate thiếu Score, Return, Max DD hoặc chỉ số không hữu hạn bị ghi lỗi đánh giá | — | — | Agent chốt theo ủy quyền, 2026-12-03: không xếp hạng kết quả hỏng. Tỷ số không xác định được phép hiện dấu gạch theo Backtest [[5, Quy tắc dùng chung]](#ref-5) | Confirmed |
| DI-130 | Cấu hình phiên chỉ nhận số nguyên cho giới hạn candidate, số vòng và thời gian theo phút | — | — | Agent chốt theo ủy quyền, 2026-12-03: loại số thập phân, NaN và Infinity. Giữ khoảng giá trị đã chốt (DI-06–DI-08) | Confirmed |

## Bàn phím và phản hồi trạng thái

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-118 | Mọi hành động Discovery dùng được bằng bàn phím và có focus nhìn thấy | — | — | Agent chốt theo ủy quyền, 2026-12-03: áp dụng WCAG 2.2 SC 2.1.1 (A), 2.1.2 (A), 2.4.3 (A), 2.4.7 (AA) [[9]](#ref-9) | Confirmed |
| DI-119 | Tooltip mở được bằng focus và đóng được bằng Escape mà không mất focus của điều khiển | — | — | Agent chốt theo ủy quyền, 2026-12-03: WCAG 2.2 SC 1.4.13 (AA) [[9]](#ref-9). Tooltip không biến mất khi con trỏ chuyển vào nội dung | Confirmed |
| DI-120 | Trình đọc màn hình nhận nhãn trường, lỗi và thay đổi trạng thái phiên mà không chuyển focus | — | — | Agent chốt theo ủy quyền, 2026-12-03: WCAG 2.2 SC 3.3.1 (A), 3.3.2 (A), 4.1.2 (A), 4.1.3 (AA) [[9]](#ref-9). Không đọc lại từng tick tiến độ | Confirmed |
| DI-121 | Lỗi gửi lệnh giữ lựa chọn và cho đọc lại trạng thái trước khi gửi lại | — | — | Agent chốt theo ủy quyền, 2026-12-03: không suy ra Stop hoặc Start thành công chỉ từ thao tác bấm | Confirmed |

Các nhánh bổ sung áp dụng cho các use case cấu hình, điều khiển và xem kết quả ở trên.

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-122 | Start khi có phiên hoạt động từ tab khác | Mở phiên hoạt động thay vì tạo phiên mới | Giới hạn phiên (DI-80), agent chốt theo ủy quyền | Confirmed |
| DI-123 | Không đủ nến hoặc warm-up cho miền đã chọn | Failed ghi khoảng nến thiếu, giữ settings để sửa và tạo phiên mới | Dữ liệu đánh giá (DI-68), agent chốt theo ủy quyền | Confirmed |
| DI-124 | Candidate bị lỗi hoặc không có trade | Activity tăng bộ đếm tương ứng, Leaderboard không thêm hàng giả | Candidate lỗi (DI-109) và không giao dịch (DI-95), agent chốt theo ủy quyền | Confirmed |
| DI-125 | Chọn phiên cũ khi một phiên khác đang hoạt động | Xem cấu hình và kết quả phiên cũ, điều khiển chỉ tác động phiên hoạt động có mã hiển thị | Lịch sử phiên (DI-98), agent chốt theo ủy quyền | Confirmed |
| DI-126 | Save to Library thất bại hoặc Library đầy | Giữ candidate và dữ liệu nhập, hiển thị lỗi Library, cho thử lại trong hạn lưu | Lưu candidate (DI-102), quy tắc Library [[3]](#ref-3) | Confirmed |
| DI-127 | Re-test khi dữ liệu Search vẫn còn nhưng engine đã thay phiên bản | Mở cấu hình với cảnh báo kết quả mới có thể khác. Không gọi đó là replay chính xác | Tái lập phiên (DI-106–DI-108), agent chốt theo ủy quyền | Confirmed |

## Gap analysis

Baseline độc lập: 16 kịch bản do reviewer viết ngày 2026-12-03 chỉ từ actor và mục tiêu Discovery, không đọc spec, prototype hay code. Phạm vi áp dụng là yêu cầu quan sát được của Search và Leaderboard. Đây là đối chiếu yêu cầu, không phải kết quả test hay chứng nhận accessibility. Các gap được đóng bằng rule đích, không có nghĩa sản phẩm đã thực thi rule. Baseline accessibility bổ sung là các success criteria đã nêu tại quy tắc bàn phím (DI-118–DI-120) [[9]](#ref-9).

| ID | Gap | Baseline | Quyết định | Trạng thái |
| --- | --- | --- | --- | --- |
| GDI-01 | Cấu hình cơ bản có nhưng chưa đủ miền tìm kiếm và dữ liệu | Kịch bản 1–2: partial | Miền block và grids (DI-51–DI-69) | Closed |
| GDI-02 | Dừng có giới hạn đã có, cách chọn lý do đồng thời chưa có | Kịch bản 3: partial | Ranh giới và lý do dừng (DI-63, DI-77–DI-79) | Closed |
| GDI-03 | Activity có chỉ số nhưng chưa định nghĩa đơn vị vòng và cải thiện | Kịch bản 4: partial | Đếm vòng và cải thiện (DI-70–DI-74), đồng hồ (DI-76) | Closed |
| GDI-04 | Pause và Resume có nhưng xử lý đánh giá đang chạy chưa chốt | Kịch bản 5: partial | Pause và điểm dừng (DI-75, DI-77, DI-85) | Closed |
| GDI-05 | Chưa có kết quả cho lệnh lặp hoặc lệnh xung đột | Kịch bản 6: missing | Lệnh đồng thời và giới hạn phiên (DI-80–DI-84, DI-121, DI-122) | Closed |
| GDI-06 | Failed và Retry có nhưng chưa phân loại lỗi và khử trùng | Kịch bản 7: partial | Phân loại lỗi và retry (DI-88–DI-89, DI-109–DI-114) | Closed |
| GDI-07 | Chuyển màn có nhưng reload và mất kết nối chưa có cam kết | Kịch bản 8: partial | Khôi phục và thông báo (DI-86–DI-90) | Closed |
| GDI-08 | Sort và card có nhưng chưa có chính sách hòa điểm và tập kết quả | Kịch bản 9: partial | Top-K, sort và retention (DI-91–DI-101) | Closed |
| GDI-09 | Chưa có quy tắc cho candidate lỗi, trùng và cập nhật khi đang chọn | Kịch bản 10: missing | Toàn vẹn kết quả và định danh (DI-71, DI-95–DI-97, DI-109, DI-128–DI-129) | Closed |
| GDI-10 | Rules được chuyển nhưng ngữ cảnh dữ liệu Re-test chưa chốt | Kịch bản 11: partial | Lưu và Re-test (DI-102–DI-105, DI-126–DI-127) | Closed |
| GDI-11 | Chưa có yêu cầu riêng về quyền truy cập Search | Kịch bản 12: missing | Cách ly và xóa tài khoản (DI-116–DI-117) | Closed |
| GDI-12 | Có focus lỗi và aria-sort nhưng chưa phủ bàn phím và thông báo trạng thái | Kịch bản 13: partial | Bàn phím, tooltip và thông báo (DI-118–DI-120) | Closed |
| GDI-13 | Chưa có thông tin đủ tái lập một lần Search | Kịch bản 14: missing | Snapshot và replay (DI-106–DI-108, DI-114) | Closed |
| GDI-14 | Có cảnh báo kiểm chứng độc lập nhưng chưa có ngữ cảnh so sánh đầy đủ | Kịch bản 15–16: partial | Cùng bộ nến và mô phỏng, không dùng tương lai (DI-67–DI-69, DI-95, DI-105) | Closed |

Tốc độ mô phỏng và trigger Failed của Genetic trong prototype không phải quy tắc sản phẩm. Kích thước vòng logic được chốt riêng tại quy tắc đơn vị vòng (DI-70) [[2, Theo dõi tiến trình]](#ref-2) [[2, Khi phiên Search kết thúc]](#ref-2).

## References

1. <a id="ref-1"></a>[System Description](sources/system-description.md)
2. <a id="ref-2"></a>[Discovery](../design/prototype/docs/requirements/discovery.md)
3. <a id="ref-3"></a>[Strategy Engine, Composite Builder và Strategy Library](strategy-engine.md)
4. <a id="ref-4"></a>[Discovery, Leaderboard, and Continuous Loop Implementation Plan](../build/feat/discovery/implementation/README.md)
5. <a id="ref-5"></a>[Backtest](backtest.md)
6. <a id="ref-6"></a>[Open Questions](../open-questions.md)
7. <a id="ref-7"></a>[Project Brief](sources/project-brief.md)
8. <a id="ref-8"></a>Trạng thái Leaderboard rỗng trong [States — Crypto Force](../design/prototype/screens/States.dc.html).
9. <a id="ref-9"></a>W3C, [Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/2024/REC-WCAG22-20241212/), Recommendation ngày 2024-12-12, đọc ngày 2026-12-03.
