# Changelog

Các thay đổi đáng chú ý về sản phẩm và kiến trúc.

## [Unreleased]

### Added

- News có giao diện `/news` nối API thật (feed, sentiment 24 giờ, điều khiển crawl, drawer bài viết/nguồn, chuyển sang Strategy Engine), pipeline BullMQ, cache sentiment và strategy backtest chặn tin tương lai.
- Realtime Strategy Signals tính tín hiệu qua plugin strategy và hiển thị BUY/SELL/HOLD, marker nến đã đóng kèm giải thích cùng chỉ số, overlay theo strategy, và dùng news sentiment đã lưu khi strategy cần.
- Strategy Engine đưa Composite thành plugin thường, trả overlay và giải thích tín hiệu cho từng strategy, và mở registry cho combiner lẫn generator.
- Discovery kết nối Search API thật, đồng bộ revision và hỗ trợ history, Retry, Save, Re-test cùng thông báo bền.
- Discovery hiển thị Sharpe, profit factor, thời lượng job trung bình và candidate đang backtest ở leaderboard, dialog ứng viên và thẻ tiến độ.
- Search dọn phiên hết hạn, giữ artifact cần replay và chuyển permit sang quarantine khi xóa account.
- Search có HTTP API cho phiên, Save, Re-test, audit và tải nến, cùng WebSocket hints kiểm quyền từ dữ liệu bền.
- Search kết nối coordinator, dispatcher, queue và evaluate handler với vòng đời Worker.
- Search có heartbeat, self-fence, permit theo capacity và fairness, cùng thread pool riêng có stop proof.
- Discovery có Search core thuần, Random và Domain-guided generators. Seed cho phép tái lập thứ tự candidate.
- Strategy Engine hỗ trợ Library, Composite, trích xuất strategy qua River AI, rule_set và MACD.
- Backtest có engine tất định, worker riêng, snapshot, tiến độ WebSocket và bộ kiểm thử tích hợp.
- Market Data hỗ trợ tải nến lịch sử, WebSocket trực tiếp, cache và chia sẻ subscription.
- Authentication hỗ trợ email/password, Google OAuth, xác minh email và reset password qua Resend.
- Landing giữ ý tưởng qua Authentication để điền vào Strategy Engine.

### Changed

- Tổ chức lại `docs/knowledge/` thành 7 thư mục theo flow chính (`market/`, `strategy/`, `backtest/`, `discovery/`, `news/`, `auth/`, `system/`) với định dạng `YYMMDD-<chủ-đề>.<feature-flows>.md`, gộp ghi chú cũ/self-resolve thành 24 câu hỏi phỏng vấn và cập nhật liên kết trong `docs/architecture/`.
- Giao diện `apps/web` có tiêu chuẩn chung trong `docs/conventions/ui.md`. Review và lập kế hoạch dùng cùng tiêu chuẩn đó.
- Kiến trúc Discovery cập nhật runtime Search, artifact replay, liveness và giới hạn registry một API instance.
- Hook sau khi agent sửa file tự chạy eslint --fix và prettier --write. ESLint thêm quy tắc dòng trống giữa function, class, type và khai báo.
- Leaderboard bổ sung điều khiển chiều sort trên mobile, định nghĩa chỉ số và nhãn giới hạn hiển thị.
- Backtest dùng worker pool, dữ liệu nến dùng chung và tải nến song song.
- Strategy Library và Backtest dùng API thật, WebSocket và phân trang trades.

### Fixed

- Backtest dùng sentiment đã lưu khi strategy cần News và lấy warmup cùng lookback tin tức từ plugin strategy, nên rule_set và composite cũng đúng.
- Worker Search chỉ yêu cầu restart khi fence để lại thread đang chạy, không còn exit 1 khi dừng bình thường.
- Search chỉ validate summary sau backtest, giữ nguyên metrics và tránh sao chép toàn bộ output không dùng.
- Discovery cải thiện focus khi mở settings, vùng bấm và các thuộc tính accessibility.
- Composite Builder giữ nháp, sao chép đúng cấu hình và hiển thị trọng số trên mobile.
- Backtest giữ ngữ cảnh khi tải Library lỗi và giữ vùng zoom khi đổi kích thước chart.
- Google OAuth luôn mở lựa chọn tài khoản sau Sign out.
