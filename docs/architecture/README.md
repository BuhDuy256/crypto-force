# Architecture

Đọc file này để biết cách Crypto Force được tổ chức để đáp ứng các use case và quality attribute, và tìm file kiến trúc theo từng nhóm quyết định.

Hành vi quan sát được và số đo nằm trong [Use Cases](../UCs/README.md).
File trong thư mục này chỉ mô tả cơ chế và trỏ về ID của use case.

## Table of Contents

| File | Câu hỏi được trả lời |
| --- | --- |
| [00-system.md](00-system.md) | Hệ thống gồm những container nào, trách nhiệm và kết nối là gì, phần nào đã triển khai? |
| [10-market-data.md](10-market-data.md) | Dữ liệu thị trường được lấy, chuẩn hóa và cập nhật realtime thế nào? |
| [11-strategy.md](11-strategy.md) | Strategy được biểu diễn, thực thi và mở rộng thế nào? |
| [12-combination.md](12-combination.md) | Các strategy được kết hợp và tín hiệu được hợp nhất thế nào? |
| [13-backtesting.md](13-backtesting.md) | Backtest được thực thi và giao dịch được mô phỏng thế nào? |
| [14-evaluation.md](14-evaluation.md) | Kết quả được đánh giá, xếp hạng và đưa vào leaderboard thế nào? |
| [15-search.md](15-search.md) | Candidate được sinh, đánh giá và điều phối trong loop thế nào? |
| [16-news-sentiment.md](16-news-sentiment.md) | Tin tức được thu thập, phân tích sentiment và truy vết kết quả thế nào? |
| [20-state-machine.md](20-state-machine.md) | Process và đối tượng nào có vòng đời, ai sở hữu trạng thái và sự kiện nào chuyển trạng thái? |
| [21-database.md](21-database.md) | Hệ thống lưu gì, ERD và constraints là gì, dữ liệu được sở hữu và migrate thế nào? |
| [22-api-endpoints.md](22-api-endpoints.md) | Contract nào đi qua ranh giới hệ thống, ai gọi được và nhận input/output/error gì? |
| [23-security.md](23-security.md) | Tài sản và trust boundary nào được bảo vệ, cơ chế đặt ở đâu và còn gap gì? |
| [30-decisions.md](30-decisions.md) | Vì sao chọn mỗi phương án kiến trúc, trade-off và điều kiện xét lại là gì? |

Các file `00`, `20`–`23` là góc nhìn toàn hệ thống.
Strategy Library, Backtest persistence, API, WebSocket tiến độ và Worker đã triển khai ở Phase 5 (ADR-016 đến ADR-019).
Trích xuất AI qua River AI và plugin `rule_set` thuộc thiết kế Phase 5b (ADR-015, ADR-020, ADR-021).
Các file `11`–`14` mô tả Strategy Engine, Composite Combiner, Backtest Simulator và Evaluator không I/O (ADR-012 đến ADR-015, ADR-020).

`15-search.md` mô tả pure Search core đã triển khai, gồm Shared contracts, miền đánh chỉ số và generator có phiên bản (ADR-022, ADR-023).
Test integration kiểm candidate qua backtest hiện có, gồm composite Majority và Weighted.
Persistence, API và vòng đời Search thuộc các giai đoạn sau.
`16-news-sentiment.md` hiện mới định nghĩa phạm vi module.

`10-market-data.md` có thiết kế và hiện trạng ba vòng: REST lịch sử, cập nhật định kỳ và cập nhật trực tiếp bằng WebSocket.
Baseline cập nhật định kỳ đóng băng tại commit `2709f3b`. Quyết định WebSocket nằm trong nhóm kết nối và đồng bộ trực tiếp (ADR-009 đến ADR-011).
Bức tranh triển khai hiện tại nằm trong [thành phần hệ thống](00-system.md#thành-phần).

## Driver và file đáp ứng

| Driver | File |
| --- | --- |
| [Authentication](../UCs/authentication.md): Sign in, Google, Create account, Reset password | [00-system.md](00-system.md), [21-database.md](21-database.md), [22-api-endpoints.md](22-api-endpoints.md), [23-security.md](23-security.md) |
| [Authentication](../UCs/authentication.md#phiên-và-sign-out): màn chặn, kiểm lại phiên, Sign out và thời hạn phiên (SS-01–SS-08) | [20-state-machine.md](20-state-machine.md), [23-security.md](23-security.md); quyết định màn chặn trong [30-decisions.md](30-decisions.md) |
| [Authentication](../UCs/authentication.md#bảo-mật): origin, cookie, rate limit và lưu bộ đếm (SEC-01–SEC-09) | [21-database.md](21-database.md), [22-api-endpoints.md](22-api-endpoints.md), [23-security.md](23-security.md); mức bảo mật trong [30-decisions.md](30-decisions.md) |
| [Market Data](../UCs/market-data.md): xem lịch sử nến trên nhiều chart, lỗi, dữ liệu đúng nguồn và cập nhật định kỳ (MK-01–MK-92) | [10-market-data.md](10-market-data.md), [21-database.md](21-database.md), [22-api-endpoints.md](22-api-endpoints.md); provider, MA và cache trong [30-decisions.md](30-decisions.md) |
| [Market Data](../UCs/market-data.md#theo-dõi-cập-nhật-trực-tiếp): cập nhật trực tiếp, mất kết nối, dữ liệu cũ, phục hồi đồng bộ và bảo mật WebSocket (MK-93–MK-142) | [00-system.md](00-system.md), [10-market-data.md](10-market-data.md), [20-state-machine.md](20-state-machine.md), [21-database.md](21-database.md), [22-api-endpoints.md](22-api-endpoints.md), [23-security.md](23-security.md); quyết định WebSocket trong [30-decisions.md](30-decisions.md) |
| [Strategy Engine, Composite Builder và Strategy Library](../UCs/strategy-engine.md): indicator hỗ trợ, trích xuất AI, điều kiện AND/OR, validation rules, block composite, lưu version, khóa lạc quan, xóa có Undo, chống SSRF và phân quyền (SE-01–SE-102, SL-01–SL-28) | [11-strategy.md](11-strategy.md), [12-combination.md](12-combination.md), [20-state-machine.md](20-state-machine.md), [21-database.md](21-database.md), [22-api-endpoints.md](22-api-endpoints.md), [23-security.md](23-security.md); kiến trúc plugin, trích xuất AI, lưu trữ và SSRF trong [30-decisions.md](30-decisions.md) |
| [Backtest](../UCs/backtest.md): bỏ phiếu composite, khớp lệnh không look-ahead, kế toán chi phí, sàn vốn, chấm điểm, snapshot bất biến, khóa 1 run, hủy hợp tác, đồng bộ tiến độ và tính tất định (BT-01–BT-112) | [11-strategy.md](11-strategy.md), [12-combination.md](12-combination.md), [13-backtesting.md](13-backtesting.md), [14-evaluation.md](14-evaluation.md), [20-state-machine.md](20-state-machine.md), [21-database.md](21-database.md), [22-api-endpoints.md](22-api-endpoints.md), [23-security.md](23-security.md); khớp lệnh, lưu trữ, worker và WS tiến độ trong [30-decisions.md](30-decisions.md) |
| [Modifiability](../UCs/quality-attributes.md#modifiability): thêm Strategy, thêm cách sinh candidate (QA-01, QA-02) | [11-strategy.md](11-strategy.md), [15-search.md](15-search.md), [30-decisions.md](30-decisions.md) |
| [Scalability và Performance](../UCs/quality-attributes.md#scalability-và-performance): backtest nhiều candidate, thông lượng engine và tải đồng thời (QA-03, QA-04, QA-18, QA-19) | [13-backtesting.md](13-backtesting.md), [15-search.md](15-search.md), [20-state-machine.md](20-state-machine.md), [22-api-endpoints.md](22-api-endpoints.md), [23-security.md](23-security.md), [30-decisions.md](30-decisions.md) |
| [Modifiability](../UCs/quality-attributes.md#modifiability): thêm provider dữ liệu thị trường (QA-09) | [10-market-data.md](10-market-data.md), [30-decisions.md](30-decisions.md) |
| [Scalability và Performance](../UCs/quality-attributes.md#scalability-và-performance): mở Realtime và đổi timeframe (QA-10, QA-11) | [10-market-data.md](10-market-data.md) |
| [Scalability và Performance](../UCs/quality-attributes.md#scalability-và-performance): request tới Binance khi nhiều client làm mới định kỳ (QA-13) | [10-market-data.md](10-market-data.md), [30-decisions.md](30-decisions.md) |
| [Scalability và Performance](../UCs/quality-attributes.md#scalability-và-performance): tải đồng thời và chia sẻ subscription WebSocket (QA-15) | [10-market-data.md](10-market-data.md), [23-security.md](23-security.md), [30-decisions.md](30-decisions.md) |
| [Realtime](../UCs/quality-attributes.md#realtime): độ mới dữ liệu khi làm mới định kỳ (QA-12) | [10-market-data.md](10-market-data.md), [30-decisions.md](30-decisions.md) |
| [Realtime](../UCs/quality-attributes.md#realtime): độ trễ nhận event và độ mới dữ liệu trực tiếp (QA-05, QA-14) | [10-market-data.md](10-market-data.md), [22-api-endpoints.md](22-api-endpoints.md), [30-decisions.md](30-decisions.md) |
| [Reliability](../UCs/quality-attributes.md#reliability): mất kết nối Binance, phục hồi đồng bộ, toàn vẹn OHLCV và job lỗi (QA-06, QA-07, QA-16, QA-17) | [10-market-data.md](10-market-data.md), [20-state-machine.md](20-state-machine.md), [22-api-endpoints.md](22-api-endpoints.md), [30-decisions.md](30-decisions.md), [13-backtesting.md](13-backtesting.md) |
| [Observability](../UCs/quality-attributes.md#observability): trạng thái của loop (QA-08) | [15-search.md](15-search.md) |
| [Discovery](../UCs/discovery.md#miền-tìm-kiếm-và-dữ-liệu-đánh-giá): grid hữu hạn, không lặp, nhóm domain, kích thước và warm-up (DI-51–DI-69) | [15-search.md](15-search.md), quyết định indexed space và pure generators trong [30-decisions.md](30-decisions.md) |
| [Discovery](../UCs/discovery.md#kết-quả-lịch-sử-và-kiểm-chứng-candidate): identity, thứ tự và replay (DI-97, DI-106–DI-108, DI-128) | [15-search.md](15-search.md), [30-decisions.md](30-decisions.md) |
| [Modifiability](../UCs/quality-attributes.md#modifiability): generator dùng lại backtester, evaluator và ranking (QA-20) | [15-search.md](15-search.md), [30-decisions.md](30-decisions.md) |
| [Discovery](../UCs/discovery.md): thời hạn kết quả, bản sao Library độc lập và ngừng truy cập sau hạn (DI-99, DI-103, DI-115) | [21-database.md](21-database.md#dọn-dữ-liệu-discovery-hết-hạn), chính sách đích cho persistence của Search |
