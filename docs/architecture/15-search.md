# Strategy Search & Continuous Loop

Đọc file này để biết cách sinh Candidate, vận hành Search Loop, điều kiện dừng và cách thay Search Algorithm.

## Drivers

| Driver                                                                                                                        | Cơ chế đáp ứng                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Miền hữu hạn và kích thước chính xác (DI-51, DI-57, DI-60–DI-62) [[1, Miền tìm kiếm và dữ liệu đánh giá]](#ref-1)             | Schema scalar, bảng biến thể từng block và segment đánh chỉ số bằng `bigint`                      |
| Random không lặp và Domain-guided đủ nhóm (DI-54–DI-56) [[1]](#ref-1)                                                         | Miền subset theo method và hoán vị sparse Fisher-Yates                                            |
| Weights hữu hạn và đúng block (DI-58–DI-59) [[1]](#ref-1)                                                                     | Integer composition, vector theo thứ tự block chuẩn                                               |
| Cùng dữ liệu và warm-up (DI-66–DI-69) [[1]](#ref-1)                                                                           | Metadata warm-up lớn nhất qua `StrategyRegistry`, input tách khỏi caller                          |
| Định danh và tái lập phiên (DI-97, DI-106–DI-108, DI-128) [[1]](#ref-1)                                                       | Canonical JSON, seed cụ thể, phiên bản generator và thứ tự chuẩn                                  |
| Thêm generator không sửa backtester, evaluator và ranking (QA-02, QA-20) [[2, Modifiability]](#ref-2)                         | `StrategyGenerator` chỉ trả executable definition qua contract chung                              |
| Tái sử dụng engine khi mở rộng Strategy (QA-01) [[2]](#ref-2)                                                                 | Warm-up qua plugin và thực thi qua engine hiện có, không sao chép indicator                       |
| Bộ đếm, dừng và phục hồi (DI-63, DI-71, DI-78–DI-79, DI-88), quan sát loop (QA-08) [[1]](#ref-1) [[2, Observability]](#ref-2) | Pure core cung cấp sequence, identity và hết miền. Orchestrator giai đoạn sau sở hữu các hiệu ứng |

## Thành phần và ranh giới

Shared contracts, SearchSpace và hai generator đã triển khai trong các package thuần.
Các test integration truyền candidate tới backtest hiện có [[8]](#ref-8).
Runtime Search, storage, HTTP/WS và benchmark thuộc giai đoạn sau [[3, Task Order and Review Focus]](#ref-3).

```mermaid
flowchart LR
    Contracts["Shared: contract Search"]
    Space["Engine: SearchSpace"]
    Generator["Engine: StrategyGenerator"]
    Registry["Engine: StrategyRegistry hiện có"]
    Backtest["Engine: runBacktest hiện có"]
    Evaluation["Engine: đánh giá và Score hiện có"]
    Contracts -->|"Kiểm tra cấu hình và candidate"| Space
    Space -->|"Tra rank và metadata"| Generator
    Space -->|"Yêu cầu warm-up"| Registry
    Generator -->|"Định nghĩa có thể thực thi"| Backtest
    Backtest -->|"Tính chỉ số"| Evaluation
    Backtest -->|"Thực thi plugin"| Registry
```

Diagram thể hiện quan hệ thành phần trong hai package. Caller truyền candidate và nến tới backtest, generator không gọi backtest.

| Thành phần              | Trách nhiệm và contract                                                                                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared Search contracts | `SearchConfiguration` bắt buộc có `method`, `seed`, `space`, `stopConditions`, `topK`. Method là `random` hoặc `domain_guided`. Genetic chưa thuộc enum thực thi                                    |
| `SearchSpaceInput`      | Chứa `blocks: { kind, parameters }[]`, `voteMethods`, `risk`. Risk gồm `allowShort`, `stopLossPercent`, `takeProfitPercent`                                                                         |
| Stop conditions         | `candidates`, `timeMinutes`, `stagnantRounds` nhận số nguyên hợp lệ hoặc `null`. Null tắt điều kiện. Ít nhất một điều kiện bật. Miền giá trị nằm trong UC [[1, Cấu hình Search (UC-DI-01)]](#ref-1) |
| `SearchCandidate`       | Chứa `sequence` là số nguyên dương an toàn, `identity` là string không rỗng, `definition` qua `executableStrategyDefinitionSchema`                                                                  |
| Hàm mặc định            | `createDefaultSearchConfiguration(seed)` yêu cầu seed cụ thể và trả object mới. Grids và settings lấy từ UC [[1, Miền tìm kiếm và dữ liệu đánh giá]](#ref-1)                                        |
| `SearchSpace`           | Parse và tách input, tính `size`, số candidate bị loại và warm-up. `at(rank)` tra một định nghĩa độc lập bằng rank `bigint`                                                                         |
| `StrategyGenerator`     | Công bố ID, version và `next()` trả candidate kế tiếp hoặc `null` khi hết miền. Hai implementation ban đầu là `RandomGenerator` và `DomainGuidedGenerator`                                          |

Risk mặc định của contract là `allowShort: true`, stop loss và take profit đều `null` [[3, Phase 3 Decisions]](#ref-3).
Seed ngẫu nhiên khi người dùng bỏ trống thuộc caller, ngoài pure core.
Thêm generator chỉ cần tuân thủ contract candidate để dùng lại backtest, evaluator và ranking.
Thêm loại Strategy vào miền Search vẫn cần tham số hợp lệ và nhóm domain công bố trong settings [[1, Miền tìm kiếm và dữ liệu đánh giá]](#ref-1).
Thiết kế không tuyên bố đã chứng minh khả năng mở rộng toàn bộ Search cho mọi Strategy mới.

### Ranh giới engine hiện có

Các điểm sau đã đối chiếu trực tiếp trên source:

| Nguồn                                                                                                                                                                                 | Hiện trạng                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [`engine.schema.ts`](../../packages/shared/src/schemas/engine.schema.ts), `singleStrategyDefinitionSchema`, `compositeStrategyDefinitionSchema`, `executableStrategyDefinitionSchema` | Shared đã kiểm định nghĩa đơn và composite, gồm điều kiện chéo MA/RSI và cặp block-weight           |
| [`types.ts`](../../packages/engine/src/strategies/types.ts), `StrategyPlugin`                                                                                                         | Plugin cung cấp `getWarmupBars` và `generateSignals`                                                |
| [`registry.ts`](../../packages/engine/src/strategies/registry.ts), `StrategyRegistry.require`                                                                                         | Registry tìm plugin theo kind và báo lỗi khi thiếu plugin                                           |
| [`run-backtest.ts`](../../packages/engine/src/backtesting/run-backtest.ts), `RunBacktestInput`, `runBacktest`                                                                         | Backtest nhận candles, strategy, config. Hàm dùng registry và gọi `evaluateBacktest` để tạo summary |
| [`search.schema.ts`](../../packages/shared/src/schemas/search.schema.ts)                                                                                                              | Shared kiểm cấu hình, miền, seed và candidate. Hàm mặc định yêu cầu seed cụ thể                     |
| [`search-space.ts`](../../packages/engine/src/search/search-space.ts)                                                                                                                 | Engine dựng segment, tra rank, tính số loại và warm-up qua registry                                 |
| [`types.ts`](../../packages/engine/src/search/types.ts), [`seeded-generator.ts`](../../packages/engine/src/search/seeded-generator.ts)                                                | Contract generator và phép hoán vị có seed dùng chung cho Random và Domain-guided                   |
| [`canonical-identity.ts`](../../packages/engine/src/search/canonical-identity.ts)                                                                                                     | Identity giữ cặp block-weight và chuẩn hóa tỷ lệ Weighted                                           |
| [`search-integration.test.ts`](../../packages/engine/test/search-integration.test.ts)                                                                                                 | Golden order, replay, generator bổ sung và composite Majority/Weighted chạy qua public backtest     |

Tái sử dụng mô phỏng, đánh giá và Score theo kiến trúc hiện có [[4]](#ref-4) [[5]](#ref-5).
Singles nhận risk của cấu hình, gồm `allowShort`.
Composite hiện hỗ trợ hai hướng giao dịch và không có trường `allowShort` ngoài cùng.
Search giữ hành vi đó, đặt SL/TP ở composite ngoài cùng và `null` ở từng block [[3, Phase 3 Decisions]](#ref-3).

## Miền được đánh chỉ số

Shared từ chối giá trị riêng lẻ sai kiểu, không hữu hạn, ngoài miền và field không biết.
Shared cũng từ chối kind trùng hoặc block không còn tuple hợp lệ.
Caller kiểm `SearchConfiguration` bằng schema Shared trước khi dựng SearchSpace.
`createSearchSpace` tự kiểm miền và method, không nhận toàn bộ cấu hình phiên.
Với `domain_guided`, cấu hình thiếu MA, RSI hoặc cả Bollinger lẫn S/R phải bị từ chối.
Lỗi thiếu nhóm bắt buộc chặn Start (DI-56), không tạo miền rỗng hoặc đổi sang Random [[1, Miền tìm kiếm và dữ liệu đánh giá]](#ref-1).
Hết miền là trạng thái generator đã sinh hết candidate của một cấu hình hợp lệ, không phải lỗi cấu hình.
Danh sách scalar loại trùng trước khi kiểm giới hạn số giá trị khác nhau.
Grid có một phần hợp lệ vẫn dùng được. SearchSpace chỉ loại tuple sai ràng buộc chéo khi dựng bảng biến thể.
Ví dụ, MA có `fastPeriod >= slowPeriod` không tạo candidate. Một scalar ngoài miền không được âm thầm bỏ qua.

SearchSpace chỉ lưu bảng biến thể của từng block, không dựng toàn tích Cartesian của candidate [[3, Indexed Domain]](#ref-3).
Số tăng dần, enum theo thứ tự chuẩn. Trường MA dùng `signalMode` để khớp schema thực thi, dù nhãn grid UC là `mode`.
Thứ tự trục và enum là một phần của phiên bản thuật toán:

| Kind                 | Thứ tự trục, trục phải thay đổi nhanh nhất         |
| -------------------- | -------------------------------------------------- |
| `ma_crossover`       | `fastPeriod`, `slowPeriod`, `maType`, `signalMode` |
| `rsi`                | `period`, `oversold`, `overbought`                 |
| `bollinger_bands`    | `period`, `stdDevMultiplier`, `mode`               |
| `support_resistance` | `lookback`, `tolerancePercent`, `mode`             |

Enum chuẩn là `sma, ema`, `trend, crossover`, `reversion, breakout`.
Engine sắp kind theo code point, không dùng locale. Thứ tự hiển thị mặc định của Shared vẫn theo UC [[1]](#ref-1).

1. SearchSpace sắp block theo kind rồi duyệt subset mask tăng dần. Block đầu giữ bit thấp nhất.
2. Random nhận mọi subset khác rỗng. Domain-guided chỉ nhận subset có MA, RSI và Bollinger hoặc S/R.
3. Singleton tạo một segment, không có chiều voting. Composite tạo segment Majority rồi Weighted nếu method tương ứng được chọn.
4. Majority có một vector toàn số một. Weighted dùng composition nguyên dương của mười, chia từng phần cho mười.
5. Vector weights sắp từ điển theo phần nguyên, cùng thứ tự block chuẩn. Mỗi block luôn giữ đúng weight của nó.
6. Mỗi segment có tích mixed-radix của số biến thể block, với vector weight là trục nhanh nhất.

Composition nguyên biểu diễn đúng bước weights của UC, tránh cộng số thực để dựng miền [[1, Miền tìm kiếm và dữ liệu đánh giá]](#ref-1).
`size` là tổng kích thước segment bằng `bigint`.
`at(rank)` tìm segment rồi chia rank theo radix để chọn biến thể và weights.
Số raw dùng scalar khác nhau trước lọc chéo và cùng subset, voting, weight factors.
Số bị loại bằng raw size trừ valid size. Đây là số candidate không hợp lệ, không phải lỗi đánh giá.
Count qua API sau này phải serialize thành chuỗi thập phân, không chuyển sang `number` [[3, Phase 3 Decisions]](#ref-3).

SearchSpace lấy warm-up lớn nhất qua plugin cho mọi biến thể hợp lệ xuất hiện trong segment đủ điều kiện.
Caller dùng metadata này để tải và kiểm bộ nến chung trước đánh giá.
SearchSpace không tải nến hoặc đọc đồng hồ.
Input đã parse được tách khỏi arrays của caller. Mỗi lần `at` trả định nghĩa độc lập, kể cả arrays lồng nhau.
Caller sửa input hoặc output cũ không làm đổi miền hay candidate sau.

## Sinh không lặp, identity và replay

Hai generator yêu cầu method của SearchSpace khớp method của mình.
Mỗi generator nhận seed unsigned cụ thể, kể cả seed zero, và dùng cùng phép hoán vị hữu hạn [[3, Seeded Sampling]](#ref-3).
Phiên bản thuật toán ban đầu là `1.0.0`, theo quyết định thiết kế Phase 3, không phải số đo phiên bản app.

Mulberry32 tạo word unsigned theo thứ tự phép toán cố định của execution design [[3, Seeded Sampling]](#ref-3).
Để lấy số dưới `bound` dương, generator dùng số bit của `bound - 1n`.
Generator ghép word đầu ở phía có trọng số cao, che bit thừa và bỏ mẫu từ bound trở lên.
Bound bằng một trả zero mà không tiêu thụ word. Generator không lấy modulo để tránh thiên lệch.

Sparse Fisher-Yates giữ map `bigint` và biến `remaining = size`:

1. Rút `j` trong miền còn lại. Rank xuất ra là `map.get(j) ?? j`.
2. Đặt `last = remaining - 1n`. Gán `map.get(last) ?? last` vào khóa `j`.
3. Xóa khóa `last` rồi giảm remaining. Khi remaining bằng zero, `next()` trả `null`.

Map tăng theo số rank đã sinh, không theo toàn miền.
Mỗi rank còn lại có cùng xác suất được chọn. Không cần sinh lại khi candidate trùng.
Sequence tăng theo thứ tự sinh, độc lập thứ tự hoàn tất đánh giá.
Resume tái tạo cùng stream và bỏ prefix đã giữ. Pure core không xác nhận kết quả hoặc phục hồi storage.

Identity là canonical JSON sau khi parse executable schema.
Identity chứa kind, tham số thực thi, risk, voting và cặp block-weight, không chứa tên hoặc sequence.
Với composite, thuật toán ghép block với weight trước khi sắp block.
Majority chuẩn hóa weights thành một. Weighted chia từng weight cho tổng.
Thuật toán sắp đệ quy object keys theo code point rồi serialize [[3, Indexed Domain]](#ref-3).
Đổi tên hoặc thứ tự block kèm đúng weights không đổi identity. Hoán weights giữa hai block khác nhau có thể đổi identity.

Replay chính xác cần cùng input, seed, generator version và các phiên bản strategy, engine, Score, bộ nến [[1, Kết quả, lịch sử và kiểm chứng candidate]](#ref-1).
Giai đoạn snapshot phải giữ phiên bản thực tế. Thiết kế pure core không tạo giá trị giả cho các phiên bản đó.
Đổi indexing, normalization hoặc PRNG cần xét đổi generator version để giữ ý nghĩa replay.

## Luồng đánh giá và phần chuyển giao

```mermaid
sequenceDiagram
    participant Caller as Caller tương lai
    participant Shared as Shared contracts
    participant Space as SearchSpace
    participant Generator as Generator
    participant Engine as runBacktest hiện có
    participant Evaluation as Evaluator hiện có
    Caller->>Shared: Kiểm cấu hình và seed (DI-60–DI-64)
    Shared-->>Caller: Cấu hình hợp lệ
    Caller->>Space: Dựng miền theo method
    Space-->>Caller: Kích thước, số loại và warm-up (DI-62, DI-68)
    Note over Caller: Tải và kiểm bộ nến chung bên ngoài pure core (DI-67–DI-69)
    Caller->>Generator: Khởi tạo với miền và seed
    Caller->>Generator: Lấy candidate kế tiếp (DI-54, DI-108)
    Generator->>Space: Tra rank đã lấy mẫu
    Space-->>Generator: Định nghĩa độc lập
    Generator-->>Caller: Candidate hoặc hết miền
    opt Có candidate và còn budget
        Caller->>Engine: Truyền định nghĩa, nến và config chung
        Engine->>Evaluation: Tính summary và Score
        Evaluation-->>Engine: Chỉ số
        Engine-->>Caller: Kết quả đánh giá
    end
```

Caller tương lai sở hữu đồng hồ, giới hạn thực thi, accepted-result counters và Top-K.
Generator biết đã sinh bao nhiêu candidate, không biết bao nhiêu kết quả thành công được giữ.
Trần an toàn và stop conditions phải được thực thi ngoài generator trước đánh giá và trước nhận kết quả [[1, Quy tắc thực thi và điều khiển]](#ref-1).

| Handoff Phase 5            | Phần pure core cung cấp          | Thiết kế Phase 4 đã có                                                                                                                                                    |
| -------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dữ liệu chung              | Warm-up lớn nhất                 | [Snapshot input bất biến](21-database.md#snapshot-bất-biến-và-retry)                                                                                                      |
| Persistence và Leaderboard | Identity, sequence, definition   | [Schema và Top-K](21-database.md#schema-search-và-top-k-thiết-kế-discovery-phase-4)                                                                                       |
| Điều khiển và quan sát     | Hết miền hữu hạn                 | [Lifecycle](20-state-machine.md#vòng-đời-search-và-recovery-thiết-kế-discovery-phase-4) và [API](22-api-endpoints.md#search-http-và-websocket-thiết-kế-discovery-phase-4) |
| Retry và phục hồi          | Stream tái lập, prefix có thể bỏ | [Lifecycle](20-state-machine.md#vòng-đời-search-và-recovery-thiết-kế-discovery-phase-4) và [Search security](23-security.md#search-security-thiết-kế-discovery-phase-4)   |

State machine, database, API và security giữ tài liệu sở hữu riêng [[6]](#ref-6).
Phase 5 triển khai các contract đó. Thiết kế Phase 4 không chứng minh runtime hoặc throughput.
Không có endpoint, bảng lưu Search hoặc lifecycle worker mới trong thiết kế pure core.
Các ADR về bộ nhớ miền và ranh giới generator nằm ở quyết định indexed space (ADR-022) và pure generators (ADR-023) [[7]](#ref-7).

Test integration dùng nến đóng, warm-up chung và plugin thật.
Test giữ thứ tự seed cố định và xác nhận định nghĩa composite có thể thực thi [[8]](#ref-8).
Kiểm chứng này không chứng minh recovery, storage, API, Top-K hoặc throughput.

## References

1. <a id="ref-1"></a>[Discovery](../UCs/discovery.md)
2. <a id="ref-2"></a>[Quality Attributes](../UCs/quality-attributes.md)
3. <a id="ref-3"></a>[Phase 3 Execution Design](../build/feat/discovery/implementation/plan/README.md)
4. <a id="ref-4"></a>[Backtesting & Trade Simulation](13-backtesting.md)
5. <a id="ref-5"></a>[Evaluation, Ranking & Leaderboard](14-evaluation.md)
6. <a id="ref-6"></a>[Architecture](README.md)
7. <a id="ref-7"></a>[Architecture Decisions](30-decisions.md)
8. <a id="ref-8"></a>[Search Integration Tests](../../packages/engine/test/search-integration.test.ts)
