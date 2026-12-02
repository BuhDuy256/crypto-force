# Mục tiêu Kiến thức và CV cho Discovery, Leaderboard và Continuous Loop

Đọc file này để biết mục tiêu kiến thức kỹ thuật, câu chuyện giá trị cho CV, các chỉ số cần đo và phạm vi bằng chứng dự kiến cho Discovery, Leaderboard và Continuous Strategy Loop.

## Định hướng câu chuyện giá trị

Market Data chứng minh năng lực xử lý luồng I/O thời gian thực, còn Strategy và Backtest chứng minh lõi tính toán thuần (`packages/engine`) và cô lập CPU ở quy mô backtest thủ công [[1, §24 và §25]](#ref-1). Discovery, Leaderboard và Continuous Loop khép kín vòng lặp kiến trúc của Project Brief với **3 khía cạnh cốt lõi**:

- **Pluggable Search & Maintainability:** Tách `StrategyGenerator` (Random Search, Domain-guided Search, hướng mở rộng Genetic Search) khỏi Backtester, Evaluator và Leaderboard để thay thuật toán tìm kiếm mà không sửa lõi thực thi [[1, §9, §17 và §26]](#ref-1).
- **Bounded Continuous Loop & Operational Control:** Vận hành vòng lặp `Generate → Backtest → Evaluate → Rank → Leaderboard` có **Stop Condition** rõ ràng (số candidate, thời gian chạy, số vòng không cải thiện), hỗ trợ Pause/Resume giữ nguyên tiến độ, Stop giữ kết quả đã tìm được và phục hồi khi worker lỗi [[1, §12]](#ref-1) [[2, Vòng đời một phiên Search]](#ref-2).
- **High-Throughput Queue, Ranking & Observability:** Điều phối hàng trăm tới hàng nghìn candidate qua hàng đợi job, xếp hạng Top-K Leaderboard theo thời gian thực qua WebSocket, và chỉ chuyển hạ tầng hàng đợi hoặc cache (ví dụ Redis/BullMQ) khi có số liệu đo chứng minh `pg-boss` là bottleneck [[1, §11 và §17]](#ref-1).

## Đóng góp cho kiến thức kỹ thuật

| Trụ cột kiến thức | Bản chất kỹ thuật cần nắm vững | Cách hiện thực hóa dự kiến trong Discovery | Bằng chứng mục tiêu trong repo |
| --- | --- | --- | --- |
| **Tách biệt Search Algorithm (Strategy/Generator Pattern)** | Tách logic sinh candidate khỏi thực thi backtest và chấm điểm để thêm hoặc thay thuật toán tìm kiếm mà không ảnh hưởng các lớp sau [[1, §26]](#ref-1). | Interface `StrategyGenerator` trong `packages/engine` với `RandomGenerator` và `DomainGuidedGenerator` (kết hợp theo nhóm Trend, Momentum, Volatility, Structure), tái sử dụng nguyên khối `runBacktest` và `calculateBacktestScore`. | `docs/architecture/15-search.md`, `packages/engine/src/search/` và diff chứng minh thêm generator không sửa Backtester hoặc Evaluator. |
| **Vòng đời phiên Search và Stop Conditions** | Tránh vòng lặp vô hạn (`while(true)`), xử lý race condition giữa Pause, Resume, Stop và điều kiện dừng tự động [[1, §12]](#ref-1). | State machine chặt (`NotStarted → Running ↔ Paused → Completed | Stopped | Failed`), kiểm tra 3 điều kiện dừng độc lập (chạm điều kiện đầu tiên thì dừng) và lưu bền vững trạng thái phiên trong PostgreSQL [[2, Cấu hình Search]](#ref-2). | `docs/architecture/20-state-machine.md`, integration tests cho Pause/Resume/Stop và recovery khi worker dừng giữa chừng. |
| **Xếp hạng Top-K và cập nhật Leaderboard thời gian thực** | Duy trì bảng xếp hạng chính xác, tránh ghi đè lẫn nhau khi nhiều worker cùng trả kết quả, và đẩy cập nhật mượt tới UI [[1, §11 và §18]](#ref-1). | Tái sử dụng `calculateBacktestScore` (`BT-64`), lưu kết quả thí nghiệm kèm snapshot cấu hình để Re-test sang Backtest, phát sự kiện `LeaderboardUpdated` qua progress bus và WebSocket. | `docs/architecture/14-evaluation.md`, `21-database.md`, API/WS tests và Playwright E2E luồng Discovery → Re-test. |
| **Mở rộng quy mô có bằng chứng (Evidence-Driven Scaling)** | Đo giới hạn thật của `pg-boss` + PostgreSQL trên tải nhiều candidate trước khi thêm Redis/BullMQ [[1, §17 và §23]](#ref-1). | Tái sử dụng port `BacktestJobQueue` và `BacktestProgressBus`; benchmark thông lượng candidate/phút, độ trễ cập nhật Leaderboard và tỷ lệ lỗi job ở nhiều mức concurrency. | Script benchmark và bằng chứng JSON trong `docs/testing/evidence/discovery/` (sẽ tạo ở pha kiểm chứng). |

## Các chỉ số, cách đo và giá trị cho CV

> Mức độ giá trị là đánh giá đề xuất cho CV Developer. Các con số thực tế chỉ được ghi sau khi có lượt đo tái lập được, không ước lượng hoặc điền trước.

| Chỉ số | Mức độ giá trị cho CV | Cách đo dự kiến | Giá trị thể hiện trong CV |
| --- | --- | --- | --- |
| **Thông lượng đánh giá candidate (candidates/phút)** | Rất cao | Chạy phiên Search cố định seed với bộ nến chuẩn (ví dụ 100–500 candidate) trên nhiều mức concurrency worker; đo tổng thời gian, p95 mỗi candidate và tỷ lệ hoàn tất. | Năng lực điều phối bài toán compute-intensive song song qua job queue |
| **Chi phí thay đổi khi thêm Search Algorithm** | Cao | Thêm `DomainGuidedGenerator` sau `RandomGenerator` và thống kê số file lõi bị sửa ở Backtester, Evaluator, Ranking và UI. | Kiến trúc tách lớp thực chất cho phép hoán đổi thuật toán tìm kiếm |
| **Độ tin cậy vòng đời phiên (Pause/Resume/Stop/Recovery)** | Cao | Kiểm thử tự động chuyển trạng thái, bảo toàn tiến độ khi Pause/Resume, giữ Leaderboard khi Stop, và phục hồi phiên khi worker dừng đột ngột. | Độ bền vận hành của hệ thống xử lý nền dài hạn |
| **Độ trễ cập nhật tiến trình và Leaderboard** | Bổ trợ | Đo độ trễ từ lúc worker hoàn tất đánh giá một candidate tới lúc UI nhận cập nhật `SearchProgress` và `LeaderboardUpdated` qua WebSocket. | Khả năng quan sát (observability) và trải nghiệm realtime cho tác vụ nền |

## Trạng thái kết quả đo kiểm chứng

**Chưa đo (Planned).** Tính năng Discovery, Leaderboard và Continuous Loop chưa bắt đầu triển khai. Bảng số liệu thực tế, môi trường đo, phạm vi kiểm thử tự động và mẫu dòng CV đã xác thực sẽ được bổ sung tại đây sau khi hoàn tất pha benchmark và kiểm chứng.

## Giá trị ngoài chỉ số (Câu chuyện kiến trúc khi phỏng vấn)

| Chủ đề phỏng vấn | Lập luận kỹ thuật và trade-off cần chuẩn bị | Bằng chứng dự kiến |
| --- | --- | --- |
| **Tách Search Generator khỏi Backtester và Evaluator** | Mọi generator chỉ xuất `CandidateStrategy` hợp lệ theo Zod schema; Backtester và Evaluator không cần biết candidate đến từ Random, Domain-guided hay Genetic Search [[1, §26]](#ref-1). | Interface `StrategyGenerator`, `docs/architecture/15-search.md` và test thay generator. |
| **Vì sao tách kết quả Search khỏi lịch sử Backtest thủ công** | Một phiên Search tạo hàng trăm tới hàng nghìn candidate; tách bảng thí nghiệm Search khỏi `backtest_runs` thủ công giúp danh sách Runs không bị nhiễu và chỉ tạo run chính thức khi người dùng bấm **Re-test** [[2, Tổng quan]](#ref-2). | Schema `docs/architecture/21-database.md` và luồng Re-test sang Backtest. |
| **Khi nào giữ `pg-boss` và khi nào chuyển sang Redis/BullMQ** | Dựa trên số đo thông lượng candidate và lock contention trên PostgreSQL thay vì thêm hạ tầng theo cảm tính; port `BacktestJobQueue` và `BacktestProgressBus` đã cô lập sẵn chi tiết hạ tầng. | ADR trong `docs/architecture/30-decisions.md` và báo cáo benchmark Discovery. |

## References

1. <a id="ref-1"></a>[Project Brief](../../../../UCs/sources/project-brief.md)
2. <a id="ref-2"></a>[Discovery Requirements](../../../../design/prototype/docs/requirements/discovery.md)
3. <a id="ref-3"></a>[Quality Attributes](../../../../UCs/quality-attributes.md)
4. <a id="ref-4"></a>[Evaluation, Ranking & Leaderboard](../../../../architecture/14-evaluation.md)
5. <a id="ref-5"></a>[Strategy Search & Continuous Loop](../../../../architecture/15-search.md)
