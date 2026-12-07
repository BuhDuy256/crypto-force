# Task 33: Web API, WebSocket và Sign out

Đọc file này để biết thay đổi, kết quả kiểm chứng và giới hạn của Task 33.

## Phạm vi

Web dùng Strategy detail, signal source, Undo deadline và revision từ API.
Backtest nhận progress và terminal events qua WebSocket.
Client tải lại dữ liệu khi kết nối lại và revalidate session khi nhận mã đóng `4401`.
Sign out thành công xóa cache và draft của user đó.
Sign out thất bại giữ draft, cache và trang hiện tại.

Kết quả đã lưu cung cấp metrics, candles, equity và trade markers.
Bảng trades tải từng trang từ server.
SL/TP không được cấu hình có giá trị `null` và hiển thị “—”.
Chart không tạo đường giá cho mức SL/TP trống.
Composite chưa lưu chuyển executable definition sang Backtest.
Run detail trả executable snapshot để Run again và Copy settings khôi phục đúng cấu hình.
Worker giữ cột `DATE` dưới dạng chuỗi ngày để tránh lệch ngày khi đổi timezone.

Người dùng đã cho phép mở rộng các file cần thiết.
Các file code và test thay đổi:

| Thư mục | File |
| --- | --- |
| `apps/web/app/api/` | `backtest-ws.ts`, `backtest-ws.test.ts`, `backtest.ts`, `strategies.ts` |
| `apps/web/app/hooks/` | `useAuth.ts`, `useAuth.signout-guards.test.tsx`, `useBacktestCharts.ts`, `useBacktestFinishNotice.ts`, `useBacktests.ts`, `useBacktests.rerun.test.tsx`, `useStrategies.ts`, `useStrategies.revision.test.tsx` |
| `apps/web/app/layouts/workspace/` | `AppHeader.tsx` |
| `apps/web/app/pages/Backtest/` | `BacktestPage.tsx`, `components/BacktestResultsSection.tsx`, `components/BacktestSetupForm.tsx`, `components/BacktestTradesTable.tsx` |
| `apps/web/app/pages/StrategyEngine/` | `StrategyEnginePage.tsx` |
| `apps/web/app/pages/StrategyLibrary/` | `StrategyLibraryPage.tsx`, `components/StrategyDetailDrawer.tsx` |
| `apps/web/app/pages/CompositeBuilder/` | `CompositeBuilderPage.tsx` |
| `apps/web/app/utils/` | `strategy-draft.ts` |
| `apps/web/` | `vitest.config.ts` |
| `apps/api/` | `src/services/backtest.service.ts`, `test/strategy-backtest/backtest-service.test.ts`, `test/strategy-backtest/http-contracts.test.ts` |
| `apps/worker/` | `src/repositories/worker-backtest.repository.ts`, `test/backtest-worker.test.ts` |
| `packages/shared/src/schemas/` | `backtest.schema.ts`, `backtest.schema.test.ts` |

## Kiểm chứng

| Lệnh hoặc phạm vi | Kết quả |
| --- | --- |
| Web `vitest run` | Exit 0. 58 test trong 12 file pass. |
| Shared `vitest run src/schemas/backtest.schema.test.ts` | Exit 0. 6 test pass. |
| API `vitest run test/strategy-backtest/backtest-service.test.ts test/strategy-backtest/http-contracts.test.ts` | Exit 0. 23 test pass. |
| Worker `vitest run test/backtest-worker.test.ts` | Exit 0. 9 test pass. |
| Typecheck của Web, API, shared và worker | Exit 0. |
| Build Web và worker | Exit 0. |
| ESLint theo file đã sửa | Exit 0. |
| Prettier theo file đã sửa | Exit 0. |
| `pnpm check:docs` | Exit 1. Chỉ có 28 finding cũ trong `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `pnpm check:exports` | Exit 1. 11 export và 14 type đã tồn tại không có production importer. |
| `graphify update .` | Exit 0. Graph bỏ qua 564 file không có extractor. Hai file thay đổi không sinh symbol. |

Browser chạy Web, API, worker, PostgreSQL và queue thật trên cổng `5183` và `3010`.
Database riêng có hậu tố `_task33_verify`.
Email chỉ ghi ra console.
Binance HTTP boundary cung cấp candle tuples tất định.
Web không gọi Binance trực tiếp.

- Save strategy, detail drawer và signal source đã lưu qua API.
- Run thật hoàn tất với 196 trades. Trang 2 tải từ server và hiển thị trades 11–20.
- Run built-in `1d` giữ đúng ngày và hiển thị SL/TP trống.
- Chart đã render với attribution của TradingView.
- Tab Library khác nhận toast hoàn tất.
- Restart process API làm số request active tăng từ 2 lên 3 sau reconnect.
- Candle boundary trả `503` làm worker phát event failed.
- Job đang chờ queue vẫn hoàn tất sau Sign out. Draft của user khác được giữ.
- Composite chưa lưu hoàn tất với UUID `7200673f-f384-4dd1-ae23-3a140caed129`.
- Lượt Composite hợp lệ xác nhận không có service worker hoặc registration.
- Thu hồi session trong DB làm UI hiện sign-in gate, giữ URL Backtest trong link tiếp tục.
- Composite chưa lưu, Run again và Copy settings đều hoàn tất, giữ cùng executable definition.

Ba UUID của lượt recovery cuối:

- `0d98b8a3-62e5-40d2-be67-dd37843118fe`.
- `a35b172d-6739-4fa6-ae3a-0e70a33df355`.
- `8a687281-7923-42a9-afad-6b3512bfbaea`.

Một lượt Composite dùng nhầm MSW trả ID mẫu `R-1043` đã bị loại.
Môi trường được khởi động lại với `VITE_API_MOCKING=false` trước lượt hợp lệ.
Restart API tạo lỗi kết nối tạm thời như dự kiến.
Browser cũng có cảnh báo font preload trong dev.

## Bằng chứng test phát hiện lỗi

| Lỗi gốc hoặc mutation | Kết quả |
| --- | --- |
| Module WS chưa tồn tại | Test ban đầu fail. |
| Bỏ delivery, stop codes, reconnect callback và clear timer | Cả 7 WS test fail. |
| Socket double bỏ message và close events | 5 WS test fail. |
| Giữ draft sau logout thành công, xóa draft khi logout thất bại | Cả 2 Sign-out test fail. |
| HTTP Sign out trả `500` | Test thành công fail tại navigation. |
| Built-in snapshot có definition `null` | API snapshot assertion fail. |
| Schema SL/TP chưa nullable | Shared schema test từ chối `null`. |
| Worker đổi `DATE` UTC+7 sang UTC | Ngày `2026-01-01` thành `2025-12-31`. |
| Bỏ SQL date formatting với DATE parser UTC+7 riêng | Regression ngày fail, không phụ thuộc timezone máy. |
| Rename gửi revision cũ | Hai Rename regression fail. |
| Editor không giữ snapshot | Regression Strategy Engine và Composite fail. |
| HTTP Rename trả `409` với revision hợp lệ | Test Rename thành công fail. |
| Run detail không trả executable snapshot | HTTP contract regression fail. |
| Run again và Copy settings bỏ executable snapshot | Cả hai Web regression fail. |
| HTTP rerun trả `500` | Cả hai recovery test fail tại assertion thành công. |

Tất cả mutation đã được khôi phục trước các lần kiểm tra pass.

## Review

Reviewer độc lập tìm thấy một lỗi mức medium về vòng đời revision.
Rename nay giữ revision từ lúc bắt đầu nhập.
Strategy Engine và Composite giữ dữ liệu gốc cùng revision của editor.
Mutation hook yêu cầu caller truyền trường `expectedRevision`.
Bốn regression test kiểm refetch và conflict qua các màn thật.
Reviewer kiểm lại xác nhận lỗi revision đã được sửa.
Lượt đó tìm thấy lỗi mất definition khi chạy lại Composite chưa lưu.
API detail và form recovery nay giữ executable snapshot.
HTTP regression và hai Web regression đã có kết quả fail trước sửa, pass sau sửa.
Reviewer kiểm lại snapshot recovery và không có finding mới.

## Giới hạn

Bảng phân trang từ server nhưng detail vẫn tải toàn bộ trades cho chart markers.
Sorting áp dụng cho trang hiện tại. API chưa có tham số sorting.
Chưa đo hiệu năng payload của run lớn.
Run cũ thiếu price candles không được tạo dữ liệu giả.
UI báo chart data không có cho các run đó.
Chưa kiểm Undo deadline trên browser trong task này.
Task 34 vẫn sở hữu bộ E2E đầy đủ.
Migration `0002` đã được áp dụng trong database kiểm thử.
Database chính cần migration đó trước khi chạy code mới.
