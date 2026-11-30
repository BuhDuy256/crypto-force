# Changelog

Các thay đổi đáng chú ý về sản phẩm, kiến trúc và quy trình phát triển.

## [Unreleased]

### Added

- Market Data: REST tải lịch sử và cập nhật trực tiếp qua WebSocket, có cache theo pair/timeframe, chia sẻ subscription và phục hồi sau lỗi.
- Strategy, Strategy Library và Backtest: màn Phase 1 chạy trên MSW stub, phủ draft, validation, xung đột run, chart kết quả và bảng trades; use case nháp nằm trong `docs/UCs/`.
- Auth bằng Better Auth: email/password, xác minh email, reset password, Google OAuth và cookie session; email gửi qua Resend.

### Changed

- Kế hoạch Strategy-Backtest nhận Composite Builder (Phase 1b UI trên `/composite`, combiner ở Phase 3 đến 5) và thêm mục Cross-Feature Dependencies; proposed build order cập nhật snapshot theo.
- `pnpm check` gom typecheck, lint, kiểm ranh giới layer và export thừa, testware, tài liệu và formatting; CI chạy cùng bộ kiểm và integration test.

### Fixed

- Continue with Google luôn hiện màn chọn tài khoản: Sign out chỉ kết thúc phiên Crypto Force, lần đăng nhập sau không ngầm dùng lại tài khoản Google đang mở.
- Playwright `--list` không ghi đè kết quả và báo cáo của lần chạy trước.
- Vite tối ưu dependency và biên dịch trước route để tránh reload trang khi cache trống.