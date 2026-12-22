# Vì sao Crypto Force chọn modular monolith 5 workspace và cưỡng chế ranh giới dependency bằng công cụ nào?

Đọc file này để biết lý do Crypto Force tổ chức mã nguồn thành pnpm monorepo 5 workspace thay vì microservices, cách ESLint và Knip cưỡng chế ranh giới giữa các tầng, và các vết nứt thực tế trong implementation hiện tại.

## Tóm tắt

- Crypto Force chọn **modular monolith tách tiến trình runtime** (`apps/web`, `apps/api`, `apps/worker`) dùng chung hai package thuần (`packages/shared`, `packages/engine`) để chia sẻ schema Zod, kiểu domain và engine tính toán mà không trả chi phí mạng nội bộ hay đồng bộ hợp đồng phân tán của microservices [[1]](#ref-1) [[2]](#ref-2).
- Ranh giới phụ thuộc không chỉ nằm trên giấy mà được cưỡng chế tự động bằng ba lớp: `eslint.config.js` (chặn import chéo app, chặn deep import vào `src/`, tách layer của API, cấm I/O trong `packages/engine`), plugin nội bộ `scripts/eslint-plugin-app-boundaries.mjs` (cấm đọc `process.env` ngoài `configs/`, khóa layer `providers/`), và `scripts/check-exports.mjs` chạy `knip --production` để chặn export thừa [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5).
- Kiểm tra mã nguồn cho thấy bốn khoảng trống thật ở hiện tại: `apps/worker` không được áp các rule layer và `no-process-env` như `apps/api`; logic parse nến Binance bị viết lặp giữa `apps/api` và `apps/worker`; `apps/worker` phải viết SQL thuần với `pg` thay vì dùng chung schema Drizzle của `apps/api`; và `docs/architecture/00-system.md` đang lỗi thời so với code đã triển khai [[3]](#ref-3) [[6]](#ref-6) [[7]](#ref-7) [[8]](#ref-8).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

Hai thái cực đều nhanh chóng tạo nợ kỹ thuật cho một dự án có cả giao diện realtime, API xác thực, engine backtest nặng CPU và job nền:

- **Chia microservices quá sớm (`(Ví dụ giả định)`):** Tách riêng Auth service, Market Data service, Strategy service, Backtest service và News service ngay từ đầu sẽ buộc mỗi thay đổi trên schema chiến lược phải đồng bộ phiên bản API/event qua nhiều repo hoặc nhiều dịch vụ, tăng độ trễ tuần tự hóa và làm môi trường test tích hợp với PostgreSQL phức tạp gấp nhiều lần.
- **Monolith không có ranh giới cưỡng chế bằng máy:** Chỉ viết quy tắc trên README thì sau vài tuần phát triển nhanh, controller sẽ gọi thẳng Drizzle ORM, component React sẽ gọi `fetch` trực tiếp, `packages/engine` sẽ vô tình đọc `process.env` khiến không chạy được tất định trong `worker_threads`, và test sẽ import thẳng hằng số nội bộ của app rồi trở thành test vô nghĩa.

Crypto Force đi theo hướng giữa: giữ một kho mã nguồn chia 5 workspace có chiều phụ thuộc một chiều rõ ràng, tách riêng process `worker` để cô lập CPU nặng, và biến mọi ranh giới quan trọng thành lỗi compile/lint.

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
flowchart TD
    WEB["apps/web<br/>React Router + TanStack Query"]
    API["apps/api<br/>Express + 3 WS Gateways + Drizzle"]
    WRK["apps/worker<br/>pg-boss + BullMQ + worker_threads"]
    ENG["packages/engine<br/>Thuần tính toán, không I/O"]
    SHD["packages/shared<br/>Zod schemas + Ports + Constants"]

    WEB --> SHD
    API --> SHD
    API --> ENG
    WRK --> SHD
    WRK --> ENG
    ENG --> SHD
```

Bên trong `apps/api`, luồng phụ thuộc được ép theo tầng một chiều nhằm giữ adapter ngoài và database tách khỏi logic nghiệp vụ [[3]](#ref-3) [[4]](#ref-4):

```mermaid
flowchart LR
    RT["api/routes và ws"] --> SV["services"]
    SV --> RP["repositories"]
    SV --> IF["Port interfaces<br/>(shared hoặc market-data-provider)"]
    RP --> DB["database và Drizzle ORM"]
    CR["index.ts<br/>Composition Root"] --> SV
    CR --> PR["providers/*<br/>Binance, River AI, pg-boss, BullMQ"]
```

Các chốt chặn tự động đang chạy trong `pnpm check` gồm [[2]](#ref-2):

| Cơ chế kiểm tra | File cấu hình | Ranh giới bị chặn bằng lỗi cứng |
| --- | --- | --- |
| Chặn import chéo app và deep import | `eslint.config.js` (`noAppImports`, `noDeepPackageImports`) [[3]](#ref-3) | Cấm mọi workspace import source từ `apps/*` hoặc chọc sâu vào `@crypto-force/*/src/**` |
| Tách tầng `apps/api` | `eslint.config.js` + `app-boundaries/provider-layers` [[3]](#ref-3) [[4]](#ref-4) | `routes`/`controllers`/`ws` không chạm DB; `services` không dùng Express hay Drizzle; `repositories` không phụ thuộc `services`/`api`; `providers/` chỉ được ghép tại `index.ts` |
| Cấm đọc `process.env` rải rác | `app-boundaries/no-process-env` [[4]](#ref-4) | Bắt mọi biến môi trường trong `apps/api/src/` đi qua `apps/api/src/configs/` (đã validate bằng Zod) |
| Giữ `packages/engine` thuần & `shared` sạch | `eslint.config.js` [[3]](#ref-3) | Cấm `process`, `fetch`, `node:*`, `fs`, `http`, `pg`, `express`, `react`, `ws` trong `packages/engine`; cấm `packages/shared` import `packages/engine` |
| Khóa ranh giới UI Frontend | `eslint.config.js` [[3]](#ref-3) | Cấm `useEffect`/`useLayoutEffect` ngoài `apps/web/app/hooks/`; cấm component/page import trực tiếp `~/api`; cấm `msw`/`mocks` trong code ứng dụng |
| Chặn export chỉ phục vụ test | `scripts/check-exports.mjs` (`knip --production`) [[5]](#ref-5) | Fail build nếu code production export hàm/kiểu mà không có module production nào import |

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

### Cái giá phải trả

- **Chi phí bảo trì cấu hình kiểm soát:** Repo phải duy trì hai plugin ESLint tùy biến (`app-boundaries`, `testware`), bộ unit test cho chính các rule lint (`pnpm check:rules`), và bước build trước `@crypto-force/engine` khi chạy `pnpm dev` [[2]](#ref-2) [[3]](#ref-3).
- **Composition root phình to:** Vì không dùng DI framework và cấm `services/` tự khởi tạo adapter, `apps/api/src/index.ts` hiện dài `344` dòng để nối tay toàn bộ repository, provider, service và 3 WebSocket gateway [[9]](#ref-9).

### Vấn đề đã xác minh trong implementation hiện tại

1. **`apps/worker` đang thiếu lớp bảo vệ ESLint như `apps/api`:** Trong `eslint.config.js`, rule `app-boundaries/no-process-env` chỉ áp cho `apps/api/src/**/*.ts`, còn các rule tách tầng `routes/services/repositories/database` cũng chỉ khai báo trên `apps/api/src/` [[3]](#ref-3). Do đó `apps/worker/src/` hiện chưa có rule lint tự động ngăn `jobs/` gọi thẳng SQL hay đọc `process.env` ngoài `apps/worker/src/configs/`.
2. **Rule `provider-layers` còn cứng tên một file cũ và kéo theo trùng lặp parser Binance:** `scripts/eslint-plugin-app-boundaries.mjs` đang cho phép riêng `apps/api/src/providers/market-data/market-data-provider` được import vào `services/` [[4]](#ref-4), trong khi các cổng mới hơn (`backtest-ports.ts`, `news-ports.ts`, `search-ports.ts`) đã chuyển vào `packages/shared/src/types/` [[10]](#ref-10). Vì `MarketDataProvider` không nằm trong package dùng chung như dự tính xét lại ở quyết định tầng `providers/` (ADR-003) [[11]](#ref-11), `apps/worker/src/services/candle-loader.ts` đã phải tự cài đặt lại hàm `parseKlineBatch` và `CandleBatchSource` riêng để tải nến lịch sử từ Binance [[7]](#ref-7).
3. **Lệch tầng truy cập dữ liệu giữa `apps/api` và `apps/worker`:** Vì `noAppImports` cấm `apps/worker` import schema Drizzle từ `apps/api/src/database/schema/`, gói `apps/worker/package.json` không cài `drizzle-orm` mà dùng trực tiếp driver `pg` với câu SQL viết tay trong `apps/worker/src/repositories/` [[6]](#ref-6). Cách này giữ sạch phụ thuộc giữa hai app nhưng tạo nguy cơ lệch tên cột/ràng buộc giữa migration ở `apps/api` và câu SQL ở `apps/worker` nếu thiếu integration test bao phủ (`Inferred` từ việc schema Drizzle chỉ tồn tại trong `apps/api`).
4. **Tài liệu tổng quan `00-system.md` đã tụt hậu so với mã nguồn:** `docs/architecture/00-system.md` vẫn mô tả `Worker` chưa đăng ký job handler và `packages/engine` chưa export module tính toán [[8]](#ref-8), trong khi thực tế `apps/worker` đã có 4 job handler (`backtest`, `search-evaluate`, `news-collect`, `news-analyze`) còn `packages/engine` đã đăng ký 8 plugin strategy (`ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`, `rule_set`, `macd`, `news_sentiment`, `composite`), cùng bộ indicator, backtester, evaluator và search core [[12]](#ref-12).

## 4. Câu hỏi follow-up thường gặp

**Nếu sau này một phần hệ thống (như News crawler hoặc Backtest worker) cần scale độc lập, modular monolith này có bị kẹt không?**
Không bị kẹt ở tầng tiến trình. `apps/worker` đã hỗ trợ tách vai trò qua biến môi trường `WORKER_ROLES` (`backtest`, `search`, `news-collect`, `news-analyze`) [[12]](#ref-12), nên có thể chạy 4 cụm container worker riêng từ cùng một codebase mà không cần đập đi viết lại thành microservices. Phần khó tách nhất chỉ là ranh giới dữ liệu khi `apps/api` và `apps/worker` cùng đọc/ghi chung một PostgreSQL.

**Tại sao cấm `useEffect` trong component và page ở `apps/web` bằng ESLint?**
Để ép lập trình viên dùng đúng primitive của framework: server state đi qua route loader hoặc TanStack Query, giá trị phái sinh tính ngay khi render, còn đồng bộ thư viện imperative như TradingView Lightweight Charts phải gói vào một hook đặt tên rõ ràng trong `apps/web/app/hooks/` [[3]](#ref-3). Nhờ vậy tránh được chuỗi `useEffect` gọi API lặp và dễ kiểm soát cleanup/abort hơn.

**Vì sao không đưa Drizzle schema vào một package `packages/db` dùng chung giữa API và Worker?**
Đó là hướng tiến hóa tự nhiên khi schema chia sẻ ngày càng lớn. Ở hiện tại, repo tránh tạo thêm package sớm theo nguyên tắc không tạo abstraction trước khi cần, chấp nhận đánh đổi viết SQL thuần trong `apps/worker` để không cho `apps/worker` phụ thuộc `apps/api` [[1]](#ref-1) [[6]](#ref-6).

## References

1. <a id="ref-1"></a>[Project Structure](../../conventions/project-structure.md)
2. <a id="ref-2"></a>[Root package.json](../../../package.json)
3. <a id="ref-3"></a>[eslint.config.js](../../../eslint.config.js)
4. <a id="ref-4"></a>[eslint-plugin-app-boundaries.mjs](../../../scripts/eslint-plugin-app-boundaries.mjs)
5. <a id="ref-5"></a>[check-exports.mjs](../../../scripts/check-exports.mjs)
6. <a id="ref-6"></a>[Worker package.json](../../../apps/worker/package.json)
7. <a id="ref-7"></a>[candle-loader.ts](../../../apps/worker/src/services/candle-loader.ts)
8. <a id="ref-8"></a>[System Context & Architecture Overview](../../architecture/00-system.md)
9. <a id="ref-9"></a>[API index.ts](../../../apps/api/src/index.ts)
10. <a id="ref-10"></a>[Shared package index](../../../packages/shared/src/index.ts)
11. <a id="ref-11"></a>[Architectural Decisions](../../architecture/30-decisions.md)
12. <a id="ref-12"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
