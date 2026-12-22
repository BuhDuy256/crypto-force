# Discovery đánh chỉ số miền tìm kiếm mixed-radix, sinh candidate có seed tất định và tạo canonical identity thế nào?

Đọc file này để biết Crypto Force biểu diễn miền Strategy Search hữu hạn bằng segment và mixed-radix, sinh candidate tất định không lặp từ seed, chuẩn hóa canonical identity và các vấn đề còn lại trong implementation hiện tại.

## Tóm tắt

- Miền Search không dựng toàn bộ tích Cartesian của các block. Mỗi block được liệt kê thành bảng biến thể hợp lệ theo `searchParameterOrder`; mỗi subset block cùng voting/weights là một segment, và mỗi segment dùng mixed-radix với kích thước cộng dồn bằng `bigint` [[1]](#ref-1) [[2]](#ref-2).
- Generator không lưu candidate trong RAM. Mulberry32 kết hợp rejection sampling và sparse Fisher-Yates hoán vị trực tiếp các rank `bigint`, nên mỗi rank chỉ được sinh tối đa một lần, stream tái lập theo seed/phiên bản và hết miền trả `null` [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5).
- Canonical identity là canonical JSON của executable definition đã qua schema. Composite chuẩn hóa weights theo Majority hoặc Weighted, ghép cặp block-weight trước khi sắp block theo kind/canonical JSON/weight, nên tên và sequence không làm đổi identity [[6]](#ref-6).
- Implementation hiện tại có ba gap rõ ràng: `stratified` được đăng ký nhưng không nằm trong `searchMethodSchema` nên không tới được qua artifact/HTTP; block `news_sentiment` có thể sinh tới 3,2 triệu variant ngay khi dựng space; và `StratifiedGenerator` chỉ dùng seed làm offset modulo thay vì trộn PRNG [[7]](#ref-7) [[8]](#ref-8) [[2]](#ref-2) [[9]](#ref-9).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

**(Ví dụ giả định)** Một miền gồm 4 block, mỗi block có vài trăm biến thể, cộng thêm subset và các vector weight của composite. Nếu code dựng toàn bộ tích Cartesian vào một array rồi mới shuffle, bộ nhớ phải chứa hàng triệu đến hàng chục triệu object trước khi candidate đầu tiên được đánh giá, dù ngân sách chỉ vài trăm candidate. Với block `news_sentiment` có 5 trục và tối đa 20 giá trị mỗi trục, riêng bảng biến thể của một block đã là `20^5 = 3.200.000` tổ hợp.

**(Ví dụ giả định)** Cách ngây thơ thứ hai là sinh ngẫu nhiên độc lập rồi kiểm tra trùng bằng một `Set`. Khi miền vừa hoặc khi tiến gần cuối miền, tỷ lệ trùng tăng, generator tốn gần hết miền cho mỗi candidate mới và không thể phân biệt "hết miền" với "chưa may mắn". Một cách khác là dùng `Math.random()` hoặc mã hash phụ thuộc môi trường: hai tab hoặc hai lần chạy lại không tái lập được cùng thứ tự, nên replay sau crash phải đánh giá lại từ đầu.

**(Ví dụ giả định)** Nếu identity lấy tên strategy hoặc sequence, hai candidate giống nhau về định nghĩa đăng ký dưới hai tên khác nhau sẽ bị coi là hai candidate; đổi thứ tự block trong composite cũng tạo identity khác dù tập luật giống nhau. Nếu cộng `weight` bằng số thực trước khi chuẩn hóa, `0,1 + 0,2 + 0,7` có thể khác `1` ở bit cuối và identity đổi theo thứ tự hoặc cách biểu diễn weight.

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
flowchart LR
    Input["SearchSpaceInput"] --> Validate["Schema lọc grid và method"]
    Validate --> Block["Liệt kê variant hợp lệ từng block"]
    Block --> Segment["Sinh segment theo subset, voting và weights"]
    Segment --> Size["Cộng size và excluded bằng bigint"]
    Size --> At["at: tra rank bằng mixed-radix"]
    At --> Definition["Executable definition độc lập"]
```

Luồng dựng miền bắt đầu từ `createSearchSpace` trong [`search-space.ts`](../../../packages/engine/src/search/search-space.ts): schema shared kiểm grid số/enum, loại trùng và sắp theo thứ tự chuẩn, giới hạn mỗi trục tối đa 20 giá trị, mỗi block kind chỉ xuất hiện một lần và `domain_guided` phải có MA, RSI cùng Bollinger hoặc support/resistance [[2]](#ref-2). `parameterAxes` lấy thứ tự trục từ `plugin.searchParameterOrder`; `enumerateBlock` duyệt đệ quy các trục từ trái sang phải, trục phải thay đổi nhanh nhất, rồi giữ lại tuple qua `singleStrategyDefinitionSchema.safeParse`. `rawSize` là tích độ dài các trục trước lọc chéo; `variants` chỉ chứa tuple hợp lệ [[1]](#ref-1).

Block được sắp theo code point của `kind`, block đầu tiên giữ bit thấp nhất trong mask subset. Với mỗi mask khác rỗng, Random nhận mọi subset; Domain-guided chỉ nhận subset có đủ nhóm domain. Singleton tạo một segment không có chiều voting. Composite tạo segment Majority với một vector toàn số 1 và segment Weighted với mọi composition nguyên dương của 10, chia từng phần cho 10. `weightVectors` sinh các composition theo thứ tự từ điển; `at(rank)` lấy weight trước (trục nhanh nhất), sau đó chia rank cho từng block theo thứ tự ngược để chọn biến thể, trả định nghĩa đơn hoặc composite đã ghép đúng weight với từng block [[1]](#ref-1) [[10]](#ref-10). Mỗi lần `at` trả bản copy cạn để caller sửa kết quả không làm đổi miền; `requiredWarmupBars` là warm-up lớn nhất qua `StrategyRegistry` trên mọi biến thể hợp lệ của các block đủ điều kiện.

```mermaid
sequenceDiagram
    participant Caller as Coordinator
    participant Gen as Seeded generator
    participant Space as SearchSpace
    participant Identity as Canonical identity
    Caller->>Gen: next()
    Gen->>Gen: Mulberry32 và rejection sampling lấy index
    Gen->>Gen: Sparse Fisher-Yates đổi index thành rank
    Gen->>Space: at(rank)
    Space-->>Gen: Executable definition
    Gen->>Identity: canonicalSearchIdentity(definition)
    Identity-->>Gen: Chuỗi canonical JSON
    Gen-->>Caller: Candidate hoặc null khi hết miền
```

Phần sinh candidate nằm trong [`seeded-generator.ts`](../../../packages/engine/src/search/seeded-generator.ts); `RandomGenerator` và `DomainGuidedGenerator` chỉ bọc cùng một cơ chế với ID và version `1.0.0`, và đều từ chối nếu `space.method` không khớp ID [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5). State của Mulberry32 là số unsigned 32-bit, seed được kiểm bởi `searchSeedSchema` trong miền `0..4.294.967.295`. `drawBelow(bound)` lấy số bit của `bound - 1`, ghép các word 32-bit theo thứ tự cố định, che bit thừa và bỏ mẫu nếu giá trị vượt bound; bound bằng 1 trả 0 mà không tiêu thụ word, nên không dùng modulo để tránh thiên lệch.

Sparse Fisher-Yates giữ `remaining = space.size` và một `Map<bigint, bigint> swaps`. Mỗi lần sinh, generator rút `index` trong `remaining`, lấy `rank = swaps.get(index) ?? index`, ghi giá trị tại `remaining - 1` vào khóa `index`, xóa khóa `last` rồi giảm `remaining`. Map chỉ lớn theo số rank đã sinh, không theo toàn bộ miền; mỗi rank còn lại có cùng xác suất được chọn và không cần sinh lại khi trùng. `sequence` tăng theo thứ tự sinh, độc lập với thứ tự các thread hoàn tất đánh giá. Muốn resume, coordinator dựng lại stream cùng cấu hình rồi bỏ prefix đã ghi bền; bản thân generator không đọc storage [[3]](#ref-3) [[10]](#ref-10).

Canonical identity nằm trong [`canonical-identity.ts`](../../../packages/engine/src/search/canonical-identity.ts). Hàm parse definition qua `executableStrategyDefinitionSchema`, serialize object với key sắp theo code point ở mọi cấp. Với composite, Majority ép mọi weight thành 1; Weighted chuẩn hóa từng weight bằng cách đổi số thập phân sang `BigInt` theo số mũ chung rồi chia cho tổng, tránh sai số cộng float. Hàm ghép mỗi block với weight tương ứng trước khi sắp cặp theo `kind`, canonical JSON của block và weight, rồi serialize lại. Nhờ vậy đổi tên hoặc thứ tự block nhưng giữ đúng cặp block-weight cho cùng identity; hoán weight giữa hai block khác nhau thì identity đổi [[6]](#ref-6) [[10]](#ref-10). `GeneratorRegistry` trong [`generator-registry.ts`](../../../packages/engine/src/search/generator-registry.ts) đăng ký generator theo ID, từ chối đăng ký trùng và tạo generator cho artifact entry; artifact entry dùng registry thay vì nhánh cứng nên thêm generator chỉ cần đi qua contract candidate [[8]](#ref-8) [[9]](#ref-9) [[11]](#ref-11).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Đánh đổi được chấp nhận trong thiết kế hiện tại:

- Bộ nhớ vẫn tăng theo tích các trục của **một block** vì `variants` được liệt kê đầy đủ; chỉ tích giữa các block và voting/weights là không bị dựng [[1]](#ref-1) [[11]](#ref-11).
- `Map` của sparse Fisher-Yates tăng theo số rank đã sinh. Nếu chạy hết một miền rất lớn, bộ nhớ map có thể lớn; resume cũng tốn thời gian tỷ lệ với prefix phải bỏ [[3]](#ref-3) [[11]](#ref-11).
- Identity là chuỗi JSON đầy đủ nên dài hơn hash, nhưng tránh được bài toán collision; bảng ledger vẫn dùng digest như index và đối chiếu lại toàn identity khi digest trùng [[11]](#ref-11).
- Test miền lớn dựng được `697.077.760.000.000` rank bằng `bigint` mà không dựng tích candidate; đổi axis order, enum order, PRNG hoặc normalization được xem là thay đổi thuật toán và cần xét tăng generator version [[12]](#ref-12) [[10]](#ref-10) [[11]](#ref-11).

Các vấn đề đã đối chiếu trực tiếp từ code hiện tại:

1. **`stratified` không đi qua được đường thực thi có kiểm cấu hình.** `defaultGeneratorRegistry` đăng ký `random`, `domain_guided` và `stratified`, nhưng `searchMethodSchema` chỉ có `random` và `domain_guided`; `createSearchSpace` parse method bằng schema đó, còn `openSearchStream` trong artifact gọi registry theo `configuration.method`. `describeArtifact` cũng chỉ khai báo `generatorVersions` cho `random` và `domain_guided`. Vì vậy `StratifiedGenerator` hiện chỉ gọi được nếu dựng `SearchSpace` thủ công, không tới được qua HTTP preflight/start hay artifact Search [[8]](#ref-8) [[2]](#ref-2) [[1]](#ref-1) [[9]](#ref-9) [[7]](#ref-7).
2. **`StratifiedGenerator` không kiểm method của space và không trộn seed.** Khác với seeded generator, constructor không kiểm `space.method === 'stratified'`; seed chỉ được lấy `BigInt(seed) % width` làm offset cho từng stratum, nên các seed đồng dư theo độ rộng stratum cho cùng thứ tự, và tham số `strataCount` (mặc định 4) không nằm trong ID/version công bố. Đây là mâu thuẫn tiềm tàng với ý niệm generator có phiên bản tái lập [[7]](#ref-7) [[8]](#ref-8) [[11]](#ref-11).
3. **Bảng biến thể một block có thể phình rất lớn và chạy ngay trong request API.** `enumerateBlock` gọi `singleStrategyDefinitionSchema.safeParse` cho từng tổ hợp rồi lưu toàn bộ object vào `variants`; sau đó vòng warm-up duyệt lại mọi variant của block đủ điều kiện. Với `news_sentiment` có 5 trục và giới hạn 20 giá trị/trục, cấu hình tối đa tạo tới `20^5 = 3.200.000` lần parse và object trước khi đánh giá candidate. `preflight` và `start` gọi `openSearchStream` trực tiếp trong process API, nên `Inferred` là CPU/RAM tăng và event loop bị giữ trong lúc tính miền; `rank`/`size` dùng `bigint` vẫn chính xác nhưng không giảm chi phí liệt kê variant [[1]](#ref-1) [[2]](#ref-2) [[13]](#ref-13).
4. **Thứ tự block chuẩn bị chia giữa hai comparator và phụ thuộc locale.** `preflight` sắp block theo mảng `['ma_crossover', 'rsi', 'bollinger_bands', 'support_resistance']` nên `news_sentiment` có `indexOf` bằng `-1` và bị đưa lên đầu; `start` lại sắp theo `localeCompare`. Cả hai đường vẫn tự nhất quán vì `preflight` luôn sắp lại theo mảng cố định trước khi tính digest, nhưng `requestDigest` dùng `stable()` cũng sắp key bằng `localeCompare`, khác với canonical JSON code point của engine. Với các kind ASCII hiện tại `Inferred` là chưa gây mismatch thực tế, nhưng quy tắc thứ tự đang bị lặp ở hai nơi và phụ thuộc ICU/locale của môi trường [[13]](#ref-13) [[6]](#ref-6).
5. **Copy trong `SearchSpace.at` là shallow copy.** Block được copy bằng `{ ...variant }` và weights bằng `[...weights]`. Với các schema strategy hiện tại chỉ có scalar thì an toàn, nhưng nếu sau này plugin có tham số mảng/object lồng nhau, caller sửa output có thể làm đổi miền hoặc candidate sau; `Inferred` từ cấu trúc copy hiện tại [[1]](#ref-1).
6. **Registry không kiểm generator trả về khớp registration.** `GeneratorRegistry.create` tin tưởng factory trả đúng `id`/`version` đã đăng ký; seeded generator có tự kiểm method nhưng `StratifiedGenerator` thì không, nên contract ID/version chỉ được cưỡng chế một phần [[8]](#ref-8) [[7]](#ref-7).

## 4. Câu hỏi follow-up thường gặp

**Vì sao dùng mixed-radix thay vì lưu array candidate?**
Vì kích thước miền có thể lên hàng trăm nghìn tỷ rank trong khi ngân sách chỉ vài trăm candidate. `SearchSpace` chỉ giữ bảng biến thể từng block và segment; `at(rank)` là một phép chia mixed-radix trên `bigint`, nên `size`/`excludedCount` chính xác mà không cần dựng tích [[1]](#ref-1) [[11]](#ref-11) [[12]](#ref-12).

**Làm sao chắc chắn generator không sinh trùng?**
Sparse Fisher-Yates là hoán vị trên tập `0..size-1`; mỗi lần rút chỉ lấy một phần tử còn lại và loại nó khỏi tập, nên mỗi rank xuất hiện đúng một lần trước khi `remaining` về 0 và `next()` trả `null` [[3]](#ref-3) [[10]](#ref-10).

**Khi nào phải tăng generator version và khi nào chỉ đổi identity?**
Đổi PRNG, rejection sampling, thứ tự trục/enum, quy tắc segment hay cách chuẩn hóa weight làm đổi thứ tự hoặc nghĩa candidate thì cần xét tăng generator version để replay vẫn có ý nghĩa. Còn biểu diễn block/tên gọi khác đi mà canonical identity vẫn giữ nguyên thì không làm đổi candidate theo identity [[6]](#ref-6) [[10]](#ref-10) [[11]](#ref-11).

## References

1. <a id="ref-1"></a>[search-space.ts](../../../packages/engine/src/search/search-space.ts)
2. <a id="ref-2"></a>[search.schema.ts](../../../packages/shared/src/schemas/search.schema.ts)
3. <a id="ref-3"></a>[seeded-generator.ts](../../../packages/engine/src/search/seeded-generator.ts)
4. <a id="ref-4"></a>[random-generator.ts](../../../packages/engine/src/search/random-generator.ts)
5. <a id="ref-5"></a>[domain-guided-generator.ts](../../../packages/engine/src/search/domain-guided-generator.ts)
6. <a id="ref-6"></a>[canonical-identity.ts](../../../packages/engine/src/search/canonical-identity.ts)
7. <a id="ref-7"></a>[stratified-generator.ts](../../../packages/engine/src/search/stratified-generator.ts)
8. <a id="ref-8"></a>[generator-registry.ts](../../../packages/engine/src/search/generator-registry.ts)
9. <a id="ref-9"></a>[entry.ts](../../../packages/engine/src/artifact/entry.ts)
10. <a id="ref-10"></a>[Strategy Search & Continuous Loop](../../architecture/15-search.md)
11. <a id="ref-11"></a>[Architectural Decisions](../../architecture/30-decisions.md)
12. <a id="ref-12"></a>[search-space.test.ts](../../../packages/engine/test/search-space.test.ts)
13. <a id="ref-13"></a>[search.service.ts](../../../apps/api/src/services/search.service.ts)
