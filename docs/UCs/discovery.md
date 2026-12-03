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

Các luồng dưới đây mô tả hành vi mục tiêu. Nhãn `Inferred` giữ nguyên mức chưa xác nhận của hành vi chỉ có trong prototype. Các quyết định còn mở nằm trong Open Questions [[6, Discovery]](#ref-6).

## Quy tắc dùng chung

| ID | Rule | Giá trị | Đo tại | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| DI-01 | Đánh giá candidate trong Search không thêm run vào lịch sử Backtest thủ công | 0 run | Chênh lệch số run thủ công trước và sau đánh giá candidate | Nguồn ghi Confirmed [[2]](#ref-2) | Confirmed |
| DI-02 | Search không tạo thông báo riêng cho từng candidate | 0 thông báo | Thông báo phát sinh khi đánh giá một candidate | Nguồn ghi Confirmed [[2]](#ref-2) | Confirmed |
| DI-03 | Phiên tự kết thúc khi đạt bất kỳ điều kiện dừng đang bật | — | — | Nguồn ghi Confirmed [[2, Cấu hình Search]](#ref-2) | Confirmed |
| DI-04 | Search không có điều kiện dừng theo ngưỡng Score | — | — | Nguồn ghi Confirmed [[2, Cấu hình Search]](#ref-2) | Confirmed |

## Cấu hình Search (UC-DI-01)

- Trigger: người dùng mở Search settings.
- Precondition: người dùng đã đăng nhập. Phiên không ở Running hoặc Paused.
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
| DI-05 | Search method hiển thị Random, Domain-guided và Genetic kèm mô tả | 3 lựa chọn | Danh sách Search method | [[2, Cấu hình Search]](#ref-2). Genetic là mở rộng không bắt buộc trong đề bài [[7, §9]](#ref-7) | Inferred |
| DI-06 | Candidates evaluated đang bật chỉ nhận giá trị trong khoảng cho phép | 10–10.000 candidate | Trường Candidates evaluated trước Start | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-07 | Search time đang bật chỉ nhận giá trị trong khoảng cho phép | 1–1.440 phút | Trường Search time trước Start | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-08 | Rounds without a better candidate đang bật chỉ nhận giá trị trong khoảng cho phép | 1–500 vòng | Trường Rounds without a better candidate trước Start | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-09 | Các điều kiện dừng bật và tắt độc lập | — | — | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-10 | Settings khóa khi phiên ở Running hoặc Paused, kèm lời nhắc Stop để sửa | — | — | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-11 | Settings đã đóng hiển thị tóm tắt phương thức và điều kiện đang bật | — | — | [[2, Cấu hình Search]](#ref-2) | Inferred |

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-12 | Giá trị của điều kiện đang bật nằm ngoài khoảng | Lỗi ngay dưới trường đó | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-13 | Không bật điều kiện dừng nào | Thông báo yêu cầu bật ít nhất một điều kiện dừng | [[2, Cấu hình Search]](#ref-2) | Inferred |
| DI-14 | Người dùng chọn Start khi cấu hình còn lỗi | Settings mở, toast báo lỗi và focus tới trường lỗi đầu tiên. Phiên không bắt đầu | [[2, Cấu hình Search]](#ref-2) | Inferred |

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
    state "Tạm dừng" as P
    state "Hoàn tất" as C
    state "Người dùng dừng" as S
    state "Lỗi" as F
    [*] --> N
    N --> R: Bắt đầu phiên
    R --> P: Pause
    P --> R: Resume cùng phiên
    R --> C: Đạt điều kiện dừng
    R --> S: Stop
    P --> S: Stop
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
| DI-17 | Pause chỉ có khi Running | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |
| DI-18 | Resume chỉ có khi Paused | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |
| DI-19 | Stop có khi Running hoặc Paused | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |
| DI-20 | Start new search sau trạng thái kết thúc tạo phiên mới với cấu hình hiện tại | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |
| DI-21 | Retry with the same settings sau Failed tạo phiên mới với cấu hình của phiên lỗi | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |
| DI-22 | Rời Discovery rồi quay lại vẫn thấy trạng thái và tiến độ phiên | — | — | [[2, Vòng đời một phiên Search]](#ref-2). Phạm vi reload còn mở [[6]](#ref-6) | Inferred |
| DI-23 | Tiến độ tiếp tục tính khi người dùng ở màn hình khác | — | — | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-24 | Phiên gặp lỗi | Failed kèm lý do và Retry with the same settings. Leaderboard giữ kết quả trước lỗi | [[2, Khi phiên Search kết thúc]](#ref-2) | Inferred |
| DI-43 | Người dùng chọn Stop khi Running hoặc Paused | Kết thúc với phản hồi Stop giữ kết quả (DI-16) | [[2, Vòng đời một phiên Search]](#ref-2) | Confirmed |
| DI-44 | Người dùng chọn Start new search sau khi phiên kết thúc | Bắt đầu phiên mới với cấu hình hiện tại (DI-20) | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |
| DI-45 | Người dùng chọn Retry with the same settings sau Failed | Bắt đầu phiên mới với cấu hình phiên lỗi (DI-21) | [[2, Vòng đời một phiên Search]](#ref-2) | Inferred |

Điểm xử lý candidate đang đánh giá khi Pause còn mở [[6]](#ref-6), xem [ranh giới Pause](../open-questions.md#oq-015). Thời gian Paused chưa có cách tính đã chốt, xem [đồng hồ Search](../open-questions.md#oq-020).

## Theo dõi Search activity (UC-DI-03)

- Trigger: người dùng mở Discovery khi đã có phiên.
- Precondition: người dùng đã đăng nhập.
- Thành công: người dùng phân biệt được tiến độ, trạng thái và lý do kết thúc.
- Thất bại: khi không đọc được trạng thái, phản hồi còn chờ quyết định trong [phục hồi phiên](../open-questions.md#oq-104).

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
| DI-25 | Activity hiển thị số candidate đã đánh giá, số vòng, số vòng chưa cải thiện và thời gian đã chạy | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Inferred |
| DI-26 | Mỗi điều kiện đang bật có thanh tiến trình theo giới hạn tương ứng | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Inferred |
| DI-27 | Best so far hiển thị Score, Return và Max DD của candidate tốt nhất hiện tại | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Inferred |
| DI-28 | Best so far nhắc re-test trên dữ liệu độc lập trước khi kết luận | — | — | [[2, Theo dõi tiến trình]](#ref-2) | Inferred |
| DI-29 | Banner Completed nêu điều kiện dừng đã đạt | — | — | [[2, Khi phiên Search kết thúc]](#ref-2) | Inferred |
| DI-30 | Banner Stopped by you nêu số candidate đã đánh giá trước khi dừng | — | — | [[2, Khi phiên Search kết thúc]](#ref-2) | Inferred |
| DI-31 | Phiên kết thúc tạo toast và thông báo kết thúc phiên | — | — | [[2, Khi phiên Search kết thúc]](#ref-2). Gửi khi ở màn khác còn mở [[6]](#ref-6) | Inferred |

Thông báo toàn workspace không thuộc UI Phase 1 [[4, Decisions]](#ref-4). Quy tắc đếm vòng và xác định cải thiện nằm trong [định nghĩa tiến độ](../open-questions.md#oq-101). Quy tắc chọn lý do khi nhiều điều kiện cùng đạt nằm trong [điều kiện dừng đồng thời](../open-questions.md#oq-102).

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-46 | Phiên Completed | Banner nêu điều kiện dừng đã đạt (DI-29) | [[2, Khi phiên Search kết thúc]](#ref-2) | Inferred |
| DI-47 | Phiên Stopped by you | Banner nêu số candidate trước khi dừng (DI-30) | [[2, Khi phiên Search kết thúc]](#ref-2) | Inferred |
| DI-48 | Phiên Failed | Lý do lỗi và hành động Retry (DI-24) | [[2, Khi phiên Search kết thúc]](#ref-2) | Inferred |

## Xem Leaderboard và Re-test candidate (UC-DI-04)

- Trigger: người dùng mở Leaderboard.
- Precondition: người dùng đã đăng nhập. Re-test cần có candidate.
- Thành công: Backtest chọn sẵn candidate người dùng đã chọn.
- Thất bại: lỗi tải hoặc candidate không còn khả dụng chưa có phản hồi đã chốt, xem [toàn vẹn kết quả](../open-questions.md#oq-106).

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
| DI-32 | Leaderboard cho chọn Return, Win rate, Max DD hoặc Score, mặc định Score | 4 tiêu chí | Tiêu đề cột và Sort by | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-33 | Max DD xếp từ mức sụt giảm nhỏ nhất | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-34 | Cột đang xếp hạng có thuộc tính aria-sort | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-35 | Mỗi candidate hiển thị Return, Win rate, Max DD, Score, số trades và thanh so sánh Return với Max DD | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-36 | Candidate có số trades dưới ngưỡng hiển thị nhãn few | 50 trades | Số trades của candidate trên Leaderboard | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-37 | Màn hình hẹp dùng card có Score, Return, Max DD và Re-test | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-38 | More metrics trên card mở Win rate, số trades và thanh so sánh | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-39 | Score và Max DD có tooltip giải thích | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-40 | Re-test chỉ liên kết Library item khi tên và executable definition cùng khớp candidate | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-41 | Re-test không có Library item khớp mở candidate dạng unsaved với rules và definition của candidate | — | — | [[2, Xem và mở candidate]](#ref-2) | Inferred |
| DI-42 | Leaderboard không có candidate hiển thị trạng thái rỗng thay cho candidate minh họa | — | — | Phạm vi UI đã duyệt [[4, Phase 1 UI scope]](#ref-4), trạng thái rỗng trong prototype [[8]](#ref-8) | Inferred |

Công thức Score thuộc quy tắc chấm điểm Backtest (BT-64), không định nghĩa lại tại Discovery [[5, Quy tắc dùng chung]](#ref-5). Giá trị K và phạm vi giữ kết quả còn mở tại [Top-K và retention](../open-questions.md#oq-014). Genetic chưa phải cam kết engine MVP [[7, §9]](#ref-7), xem [phạm vi phương thức](../open-questions.md#oq-100).

| ID | Điều kiện | Phản hồi người dùng thấy | Nguồn | Trạng thái |
| --- | --- | --- | --- | --- |
| DI-49 | Leaderboard không có candidate | Hiển thị trạng thái rỗng (DI-42) | [[4, Decisions]](#ref-4) [[8]](#ref-8) | Inferred |
| DI-50 | Re-test không có Library item khớp tên và definition | Mở candidate dạng unsaved trong Backtest (DI-41) | [[2, Xem và mở candidate]](#ref-2) | Inferred |

## Dùng Composite Builder trong Discovery (UC-DI-05)

- Trigger: người dùng mở Composite Builder trong Discovery.
- Precondition: người dùng đã đăng nhập.
- Thành công: lưu composite hoặc chuyển cấu hình sang Backtest theo hành vi Builder [[3, Tạo và sửa composite]](#ref-3).
- Thất bại: dùng luồng lỗi của Builder, không tạo quy tắc Builder riêng trong Discovery [[3, Tạo và sửa composite]](#ref-3).

Luồng chính, luồng thay thế, nháp, lưu và sửa composite thuộc mục Tạo và sửa composite của Strategy Engine [[3]](#ref-3). Việc nhúng Builder không xác lập quan hệ giữa cấu hình Builder và không gian Search. Quan hệ đó còn mở tại [nguồn sinh candidate](../open-questions.md#oq-012).

## Gap analysis

Baseline độc lập: 16 kịch bản do reviewer viết ngày 2026-12-03 chỉ từ actor và mục tiêu Discovery, không đọc spec, prototype hay code. Phạm vi áp dụng là yêu cầu quan sát được của Search và Leaderboard. Đây là đối chiếu yêu cầu, không phải kết quả test hay chứng nhận accessibility.

| ID | Gap | Baseline | Quyết định | Trạng thái |
| --- | --- | --- | --- | --- |
| GDI-01 | Cấu hình cơ bản có nhưng chưa đủ miền tìm kiếm và dữ liệu | Kịch bản 1–2: partial | Giữ [nguồn candidate](../open-questions.md#oq-012), [dữ liệu đánh giá](../open-questions.md#oq-013) và [parameter grids](../open-questions.md#oq-100) mở | Open |
| GDI-02 | Dừng có giới hạn đã có, cách chọn lý do đồng thời chưa có | Kịch bản 3: partial | Giữ quy tắc đạt bất kỳ điều kiện nào (DI-03). Mở [ranh giới dừng](../open-questions.md#oq-102) | Open |
| GDI-03 | Activity có chỉ số nhưng chưa định nghĩa đơn vị vòng và cải thiện | Kịch bản 4: partial | Mở [định nghĩa tiến độ](../open-questions.md#oq-101) và [thời gian Paused](../open-questions.md#oq-020) | Open |
| GDI-04 | Pause và Resume có nhưng xử lý đánh giá đang chạy chưa chốt | Kịch bản 5: partial | Giữ [ranh giới Pause](../open-questions.md#oq-015) mở | Open |
| GDI-05 | Chưa có kết quả cho lệnh lặp hoặc lệnh xung đột | Kịch bản 6: missing | Mở [lệnh đồng thời](../open-questions.md#oq-103), giữ [giới hạn phiên](../open-questions.md#oq-017) mở | Open |
| GDI-06 | Failed và Retry có nhưng chưa phân loại lỗi và khử trùng | Kịch bản 7: partial | Giữ [phân loại lỗi](../open-questions.md#oq-016), mở [Retry](../open-questions.md#oq-110) | Open |
| GDI-07 | Chuyển màn có nhưng reload và mất kết nối chưa có cam kết | Kịch bản 8: partial | Mở [phục hồi phiên](../open-questions.md#oq-104), giữ [thông báo ngoài Discovery](../open-questions.md#oq-018) mở | Open |
| GDI-08 | Sort và card có nhưng chưa có chính sách hòa điểm và tập kết quả | Kịch bản 9: partial | Giữ [Top-K và retention](../open-questions.md#oq-014), mở [thứ tự xếp hạng](../open-questions.md#oq-105) | Open |
| GDI-09 | Chưa có quy tắc cho candidate lỗi, trùng và cập nhật khi đang chọn | Kịch bản 10: missing | Mở [toàn vẹn kết quả](../open-questions.md#oq-106) | Open |
| GDI-10 | Rules được chuyển nhưng ngữ cảnh dữ liệu Re-test chưa chốt | Kịch bản 11: partial | Giữ [lưu candidate](../open-questions.md#oq-019), mở [ngữ cảnh Re-test](../open-questions.md#oq-111) | Open |
| GDI-11 | Chưa có yêu cầu riêng về quyền truy cập Search | Kịch bản 12: missing | Mở [cách ly tài khoản](../open-questions.md#oq-107) | Open |
| GDI-12 | Có focus lỗi và aria-sort nhưng chưa phủ bàn phím và thông báo trạng thái | Kịch bản 13: partial | Mở [accessibility Discovery](../open-questions.md#oq-108) | Open |
| GDI-13 | Chưa có thông tin đủ tái lập một lần Search | Kịch bản 14: missing | Mở [khả năng tái lập](../open-questions.md#oq-109) | Open |
| GDI-14 | Có cảnh báo kiểm chứng độc lập nhưng chưa có ngữ cảnh so sánh đầy đủ | Kịch bản 15–16: partial | Giữ cảnh báo re-test (DI-28). Mở [đánh giá công bằng](../open-questions.md#oq-112) | Open |

Tốc độ mô phỏng, số candidate cố định mỗi vòng và trigger Failed của Genetic trong prototype không phải quy tắc sản phẩm [[2, Theo dõi tiến trình]](#ref-2) [[2, Khi phiên Search kết thúc]](#ref-2).

## References

1. <a id="ref-1"></a>[System Description](sources/system-description.md)
2. <a id="ref-2"></a>[Discovery](../design/prototype/docs/requirements/discovery.md)
3. <a id="ref-3"></a>[Strategy Engine, Composite Builder và Strategy Library](strategy-engine.md)
4. <a id="ref-4"></a>[Discovery, Leaderboard, and Continuous Loop Implementation Plan](../build/feat/discovery/implementation/README.md)
5. <a id="ref-5"></a>[Backtest](backtest.md)
6. <a id="ref-6"></a>[Open Questions](../open-questions.md)
7. <a id="ref-7"></a>[Project Brief](sources/project-brief.md)
8. <a id="ref-8"></a>Trạng thái Leaderboard rỗng trong [States — Crypto Force](../design/prototype/screens/States.dc.html).
