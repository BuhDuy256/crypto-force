# Strategy-Backtest: đối chiếu plan với proposed build order

Ngày hỏi: 2026-11-30. Nguồn: [proposed-build-order.md](../proposed-build-order.md) và [implementation/README.md](implementation/README.md). Đây là đối chiếu hai tài liệu, chưa chạy code.

## Câu hỏi

So sánh `implementation/README.md` của strategy-backtest với `proposed-build-order.md`: plan đã handle toàn bộ luồng strategy-backtest chưa? Còn điểm nào dính tới các feature khác không?

## Kết luận

Plan trong implementation README bao phủ **cả 4a và 4b** của proposed-build-order. Nhưng nó chưa bao phủ "toàn bộ luồng strategy-backtest" theo nghĩa người dùng thấy, vì vẫn còn vài điểm dính sang feature khác và vài điểm hở.

## 1. Đối chiếu hai tài liệu

| Proposed build order | Implementation README | Nhận xét |
| --- | --- | --- |
| 4a: UI Integrated, dùng stubs | Phase 1 (Done): MSW stubs, Strategy Engine, Library, Backtest UI, UC draft | Khớp hoàn toàn |
| 4b: Flow Functional, gồm strategy contracts, library, engine, backtesting, evaluation, run results | Phase 2 đến 6 | Khớp, README chia chi tiết hơn |
| 4b cần Market Data history, API, DB, worker, engine | Phase 3 (engine), 4 (DB, API, worker design), 5 (loader, queue, worker) | Khớp |
| Open decisions: OQ-021/022, 023/025, 066/067 | Phase 2 dự kiến giải OQ-001 đến 010, 021 đến 026, 066, 067 | Bao phủ, xem mục 3 |
| Release Ready gates chạy theo từng increment | Phase 6: benchmark; Review Focus của Phase 3, 5, 6 | Bao phủ một phần: chỉ có performance, correctness, isolation |

Phase 2 gần như đã làm xong ngay trong Phase 1: agent đã resolve OQ-001 đến OQ-099 theo ủy quyền của product owner. README vẫn ghi Phase 2 là `Pending`, và `proposed-build-order.md` chưa phản ánh việc này.

## 2. Điểm dính tới feature khác

| Điểm dính | Feature kia | Tình trạng |
| --- | --- | --- |
| Backtest cần nến lịch sử Binance (BT-15, 77, 78, 79, 80) | Market Data | Tracker ghi steps 01 đến 12 đã xong, nhưng benchmark đầy đủ vẫn Inconclusive. Phase 5 cần dùng REST history |
| Strategy làm signal source cho Realtime (SL-10, SL-22, SL-14) | Realtime Strategy Signals (order 6) | Library chỉ giữ nhãn và chọn nguồn. Tính tín hiệu BUY/SELL nằm ngoài phạm vi. Xóa signal source thì Realtime quay về MA Crossover, cần Realtime hỗ trợ |
| Composite builder (BT-65, 66, 95, 100) | Discovery | UC Strategy ghi Composite builder ngoài phạm vi, nhưng Library chứa composite và Backtest phải chạy chúng. Chưa rõ ai chịu trách nhiệm trong plan |
| Score (BT-64) | Discovery và Leaderboard (order 4) | Backtest định nghĩa Score, Discovery dùng để xếp hạng. Discovery đổi cách tính thì UC Backtest phải đổi theo |
| Candidate từ Discovery chuyển sang Backtest (BT-97) | Discovery | Rules của candidate có thể không hợp lệ, hiện chỉ có thông báo lỗi Failed |
| Landing idea handoff (SE-21) | Landing (order 3) | Có rule bỏ nháp khi đến từ Landing, nhưng journey đầy đủ không thuộc plan này |
| Nháp, Sign out, phiên (SE-48, 54, 55, 56, BT-24) | Auth | Cần hành vi Sign out xóa nháp, chưa thấy Auth nhận phần này |
| Toast thay panel thông báo (BT-16) | App header, panel thông báo | Phase 1 cố ý bỏ panel. Phase 4 mới thiết kế lưu thông báo, nhưng không phase nào nhận rõ việc này |
| Sentiment làm điều kiện strategy | News và Sentiment (order 7) | Optional, đúng như proposed order |
| Time zone mặc định (BT-04 chọn UTC) | Settings và Profile, OQ-049 | Backtest đã chốt UTC. Settings có thể muốn đổi sau |

## 3. Điểm còn hở

1. **Hai tài liệu lệch trạng thái.** `proposed-build-order.md` ghi ngày 2026-11-25 và coi Strategy là placeholder. README ghi Phase 1 Done và UC đã draft.
2. **Chưa có chủ cho việc chạy composite trong Backtest.** BT-65, 66, 95 mô tả rule, nhưng plan chỉ nhắc composite trong engine ở Phase 3 và để Composite builder cho Discovery. Cần chốt trước Phase 3.
3. **Phase 2 trong README đã lỗi thời.** Cần quyết định đóng Phase 2, hay giữ nó để review các rule agent tự chốt. Review độc lập cuối cùng vẫn đang chờ, và lần review trước đã báo high-severity vì status Confirmed bị thổi phồng.
4. **Nhiều con số chốt theo ủy quyền, chưa đo.** Ví dụ timeout 10 phút (BT-81, tự ghi cần xem lại khi có benchmark, OQ-066), 500.000 nến, 200 item. Phase 6 là nơi kiểm chứng. Đây là suy luận, chưa kiểm.

## Khuyến nghị

Không cần thêm increment mới. Ba việc nhỏ trước khi vào Phase 3:

- Cập nhật snapshot trong proposed-build-order và trạng thái Phase 2 trong README.
- Chốt composite chạy trong Backtest thuộc phase nào.
- Ghi vào README các điểm dính (Realtime, Discovery, Auth, notification) để mỗi điểm có chủ.

## Quyết định sau review (2026-11-30)

| Điểm | Quyết định | Nơi ghi |
| --- | --- | --- |
| Chủ của việc chạy composite (điểm hở 2) | Chọn option B: làm cả Composite Builder trong plan Strategy-Backtest. Thêm Phase 1b (UI với MSW stub, route `/composite`). Phase 3 đến 5 làm combiner và backend. Building block chỉ gồm MA, RSI, Bollinger Bands, Support/Resistance. SMC và Wyckoff hiện là chưa hỗ trợ | [README](implementation/README.md), dòng Decisions "Composite Builder scope" và Phase 1b |
| Phase 2 lỗi thời (điểm hở 3) | Giữ Phase 2 ở trạng thái Pending để product owner review các rule agent tự chốt | [README](implementation/README.md), Phase 2 |
| Con số chưa đo (điểm hở 4) | Bỏ qua. Con số sẽ được chỉnh khi build. Docs chỉ là tham chiếu chuẩn, không phải mục tiêu | Không ghi thêm |
| Hai tài liệu lệch trạng thái (điểm hở 1) | Đã cập nhật snapshot, trạng thái Strategy-Backtest và Composite Builder | [proposed-build-order.md](../proposed-build-order.md) |
| Điểm dính sang feature khác | Đã thêm mục Cross-Feature Dependencies với chủ đề xuất. Notification panel hoãn | [README](implementation/README.md), mục Cross-Feature Dependencies |
