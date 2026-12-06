# Changelog

Các thay đổi đáng chú ý về sản phẩm và kiến trúc.

## [Unreleased]

### Added

- Search có StratifiedGenerator và benchmark lưu mẫu thô. Latency chưa đạt ngưỡng. Scaling còn gate mở và chưa đủ bằng chứng đổi queue.

- Discovery có demo guide và CV evidence. Bộ kiểm chứng gồm 330 cases pass, bao gồm Search tới Backtest và owner/expiry.
- Skill `format-and-typecheck` hướng dẫn agent chạy ESLint, Prettier và typecheck theo phạm vi thay đổi.
- Discovery kết nối Search API thật, đồng bộ revision và hỗ trợ history, Retry, Save, Re-test cùng thông báo bền.

- Search dọn phiên hết hạn, giữ artifact cần replay và chuyển permit sang quarantine khi xóa account.
- Search có HTTP API cho phiên, Save, Re-test, audit và tải nến, cùng WebSocket hints kiểm quyền từ dữ liệu bền.
- Search kết nối coordinator, dispatcher, queue và evaluate handler với vòng đời Worker.
- Search có heartbeat, self-fence, permit theo capacity và fairness, cùng thread pool riêng có stop proof.
- Search có repository quét lease, phục hồi attempt và lập lịch retry candidate hoặc hạ tầng.
- Search có loader artifact kiểm SHA-256 trước khi ghi file và import, cùng chỗ đăng ký artifact cho API và worker.
- Search có codec snapshot nến nhị phân, kiểm SHA-256 và tái lập dữ liệu không phụ thuộc kích thước chunk.
- Search ghi ledger của worker theo transaction cho lease, admission, acceptance và pause, kèm một terminal function duy nhất để kết thúc phiên.
- Search có quy tắc thuần cho stop, admission, round, drain, retry và thời gian active.
- Discovery có Search core thuần, Random và Domain-guided generators. Seed cho phép tái lập thứ tự candidate.
- Search có shared schemas strict cho HTTP, WebSocket, queue và bus để ràng buộc dữ liệu trao đổi.
- Search có engine artifact độc lập, ABI v1 và SHA-256 digest để lưu bản engine phục vụ replay.
- Search có bảng lưu artifact, snapshot nến, phiên, candidate và attempt, kèm ràng buộc quyền sở hữu và kết quả.
- Search có bảng điều phối dispatch, thông báo, operation và permit, kèm capacity mặc định và đăng ký worker process.
- Miền Search có chỉ số hỗ trợ đếm chính xác, loại trùng và tính warm-up mà không dựng toàn bộ candidate.
- Strategy Engine hỗ trợ Library, Composite, trích xuất strategy qua River AI, rule_set và MACD.
- Backtest có engine tất định, worker riêng, snapshot, tiến độ WebSocket và bộ kiểm thử tích hợp.
- Market Data hỗ trợ tải nến lịch sử, WebSocket trực tiếp, cache và chia sẻ subscription.
- Authentication hỗ trợ email/password, Google OAuth, xác minh email và reset password qua Resend.
- Landing giữ ý tưởng qua Authentication để điền vào Strategy Engine.

### Changed

- Kiến trúc Discovery cập nhật runtime Search, artifact replay, liveness và giới hạn registry một API instance.
- Hook sau khi agent sửa file tự chạy eslint --fix và prettier --write. ESLint thêm quy tắc dòng trống giữa function, class, type và khai báo.
- Leaderboard bổ sung điều khiển chiều sort trên mobile, định nghĩa chỉ số và nhãn giới hạn hiển thị.
- Backtest dùng worker pool, dữ liệu nến dùng chung và tải nến song song.
- Strategy Library và Backtest dùng API thật, WebSocket và phân trang trades.

### Fixed

- Discovery cải thiện focus khi mở settings, vùng bấm và các thuộc tính accessibility.
- Composite Builder giữ nháp, sao chép đúng cấu hình và hiển thị trọng số trên mobile.
- Backtest giữ ngữ cảnh khi tải Library lỗi và giữ vùng zoom khi đổi kích thước chart.
- Google OAuth luôn mở lựa chọn tài khoản sau Sign out.
