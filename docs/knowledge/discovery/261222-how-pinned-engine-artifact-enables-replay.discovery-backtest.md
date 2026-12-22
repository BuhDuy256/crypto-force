# Vì sao Search chạy qua artifact ESM pin theo digest, ABI và Node major để đảm bảo replay?

Đọc file này để biết Crypto Force pin engine Search thành một file ESM tự chứa kiểm SHA-256 digest, ABI 1 và Node major, cách Worker nạp artifact qua loader và thread pool, cách candle snapshot được mã hóa nhị phân, cùng các gap thực tế trong boot, deploy và tài liệu benchmark.

## Tóm tắt

- Search không chạy source engine hiện tại của deploy. Build esbuild gộp `packages/engine/src/artifact/entry.ts` thành một file ESM tự chứa, từ chối mọi external import, rồi tính SHA-256 digest và ghi metadata [[1]](#ref-1) [[2]](#ref-2).
- API và Worker đăng ký artifact hiện tại vào bảng `search_engine_artifacts` lúc boot; `search_snapshots.build_digest` trỏ tới đúng byte code, còn manifest giữ Node major tại lúc Reserve Start. Worker nạp byte theo digest, kiểm SHA-256, kiểm ABI 1 và Node major trước khi chạy, ghi file tạm rồi import và cache promise theo digest [[3]](#ref-3) [[4]](#ref-4) [[5]](#ref-5) [[6]](#ref-6).
- Candle snapshot được mã hóa thành record nhị phân 48 byte (`int64` cộng 5 `float64`), chia chunk 20.000 record, mỗi chunk có digest riêng và toàn snapshot có digest SHA-256 gồm format; Worker truyền `Float64Array` trên `SharedArrayBuffer` vào `worker_threads`, còn tín hiệu hủy dùng `Atomics` [[7]](#ref-7) [[8]](#ref-8) [[9]](#ref-9).
- Gap chính: API top-level await nạp artifact trước khi listen và Worker Search role không được cô lập lỗi khỏi các role khác; repo chưa có Dockerfile/step đóng gói artifact thành file runtime; loader phụ thuộc caller gọi `assertSameNodeMajor` và cache vĩnh viễn; tài liệu benchmark vừa nói chưa đạt vừa nói đã đạt latency gate [[4]](#ref-4) [[5]](#ref-5) [[3]](#ref-3) [[10]](#ref-10) [[11]](#ref-11).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

**(Ví dụ giả định)** Một phiên Search tạo kết quả bằng engine phiên bản cũ. Deploy mới sửa công thức indicator hoặc evaluator, hoặc chỉ build lại với một dependency mới. Nếu replay đọc source engine hiện tại, cùng candidate và cùng nến cho ra metrics khác; audit không tái lập được kết quả đã công bố. Nếu snapshot chỉ lưu chuỗi `engineVersion: "1.1.0"`, không có gì bảo đảm code của `1.1.0` vẫn còn chạy được sau nhiều lần deploy, vì package nội bộ có thể đã đổi hoặc không còn trong image.

**(Ví dụ giả định)** Một cách khác là lưu cả `node_modules` của engine rồi import lại. Dung lượng lớn, import phụ thuộc cấu trúc thư mục và có thể kéo theo module có I/O hoặc side effect. Còn nếu chạy candidate trực tiếp trong process API, một candidate nặng hoặc vòng lặp lỗi giữ event loop và làm treo mọi request HTTP khác.

**(Ví dụ giả định)** Nếu truyền nến sang worker thread bằng JSON, mỗi lần đánh giá phải serialize/parse hàng chục nghìn object, dễ mất mát theo number formatting hoặc thứ tự field; nếu không có digest của snapshot, một lỗi đọc chunk hoặc đổi dữ liệu giữa hai lần chạy không bị phát hiện.

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
flowchart LR
    Build["Build script esbuild"] --> Artifact["Artifact ESM kèm digest"]
    Artifact --> Register["API và Worker đăng ký byte lúc boot"]
    Register --> DB[("search_engine_artifacts")]
    DB --> Snapshot["Snapshot giữ build_digest và manifest Node major"]
    Snapshot --> Loader["Loader kiểm digest, ABI, Node major"]
    Loader --> Cache["File tạm đã xác minh"]
    Cache --> Pool["Thread pool và SharedArrayBuffer"]
    Pool --> Thread["Worker thread gọi artifact"]
```

**Build artifact.** [`build-search-artifact.mjs`](../../../packages/engine/scripts/build-search-artifact.mjs) dùng esbuild gộp [`entry.ts`](../../../packages/engine/src/artifact/entry.ts) thành `packages/engine/dist/search-engine-artifact.mjs` với format ESM, platform node, target `node22`, không minify, không sourcemap và không legal comments. Script đọc metafile và ném lỗi nếu bất kỳ output nào còn external import, sau đó tính SHA-256 trên byte file và ghi `search-engine-artifact.json` gồm `digest`, `abiVersion`, `engineVersion` và `byteSize` [[2]](#ref-2). Artifact export `SEARCH_ENGINE_ABI_VERSION = 1`, `describeArtifact()`, `openSearchStream()` và `evaluateSearchCandidate()`. `openSearchStream` kiểm `searchConfigurationSchema`, dựng `SearchSpace` và generator qua `defaultGeneratorRegistry`; `evaluateSearchCandidate` kiểm definition/config, đọc mảng `Float64Array` gồm record 6 số (`openTime`, OHLCV), dựng nến đã đóng, gọi `runBacktestSummary` kèm `newsItems` tùy chọn và `shouldCancel` đọc `Atomics.load` trên `cancelFlag`, rồi trả metrics hoặc failure mã hóa lỗi [[1]](#ref-1). Lifecycle rules (stop, budget, vòng, retry) cố ý nằm ngoài artifact để sửa rule sản phẩm không làm đổi artifact của phiên đang chạy [[6]](#ref-6) [[12]](#ref-12).

**Đăng ký và snapshot.** API bootstrap trong [`apps/api/src/index.ts`](../../../apps/api/src/index.ts) gọi `loadSearchEngineArtifactFile(defaultSearchEngineArtifactPath())`: đọc file, tính digest, import module, kiểm `SEARCH_ENGINE_ABI_VERSION === 1` và có `describeArtifact`, rồi insert byte vào `search_engine_artifacts` với `onConflictDoNothing`. Service Search dùng `digest`, `nodeMajor` từ `process.versions.node` và module để chạy preflight; snapshot lưu `buildDigest`, manifest có `artifactDigest` và `nodeMajor`, còn `scoreVersion`/`strategyVersions` dùng `sha256:<buildDigest>` [[13]](#ref-13) [[4]](#ref-4) [[7]](#ref-7) [[6]](#ref-6). Worker bootstrap trong [`apps/worker/src/index.ts`](../../../apps/worker/src/index.ts) đăng ký artifact hiện tại bằng `registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath())`, rồi tạo loader dùng chung cho coordinator và evaluate handler; cả hai đường đều gọi loader này nên không có nhánh chạy source engine riêng [[5]](#ref-5) [[3]](#ref-3) [[12]](#ref-12).

**Loader và kiểm tra.** [`artifact-loader.ts`](../../../apps/worker/src/search/artifact-loader.ts) tính Node major bằng `parseInt(process.versions.node, 10)`; `assertSameNodeMajor` ném `NODE_MAJOR_MISMATCH` nếu manifest khác. `defaultSearchEngineArtifactPath()` dùng `import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs')`; package engine export đường dẫn này tới `./dist/search-engine-artifact.mjs` [[14]](#ref-14). `createSearchArtifactLoader.load(digest)` cache một promise cho mỗi digest. Lần load đầu query `SELECT bytes, abi_version FROM search_engine_artifacts WHERE digest = $1`; thiếu dòng trả `ARTIFACT_MISSING`; `sha256(bytes)` khác digest trả `ARTIFACT_DIGEST_MISMATCH`; `abi_version` khác 1 trả `ARTIFACT_ABI_UNSUPPORTED`. Byte hợp lệ được ghi vào thư mục cache tạm dưới dạng `<digest>.mjs` (nếu file đã có và digest khớp thì dùng lại; nếu không thì ghi file `.tmp` theo UUID rồi rename), sau đó import bằng file URL và kiểm lại `module.SEARCH_ENGINE_ABI_VERSION !== 1` trong `importArtifactModule`. Promise lỗi bị xóa khỏi cache để lần sau thử lại; promise thành công được giữ [[3]](#ref-3). Coordinator trong [`search-session-coordinator.ts`](../../../apps/worker/src/search/search-session-coordinator.ts) gọi loader và `assertSameNodeMajor(view.nodeMajor)` trước khi publish snapshot hoặc mở stream; nếu lỗi, phiên chuyển Failed với failure code trong nhánh đó [[15]](#ref-15).

```mermaid
sequenceDiagram
    participant C as Coordinator hoặc evaluate
    participant L as Artifact loader
    participant DB as search_engine_artifacts
    participant F as Cache file tạm
    participant P as Thread pool
    participant T as Worker thread
    C->>L: load(digest)
    L->>DB: Đọc bytes và abi_version
    L->>L: Kiểm SHA-256 và ABI 1
    L->>F: Ghi tmp rồi rename nếu cần
    L->>L: Import module, cache promise theo digest
    C->>P: run(artifactPath, candles, cancelFlag)
    P->>F: Spawn worker thread với entry
    P->>T: postMessage Float64Array chia sẻ và cancel buffer
    T->>T: Import artifact path, gọi evaluateSearchCandidate
    T-->>P: Trả outcome và chứng cứ thread_idle hoặc thread_terminated
```

**Candle snapshot và worker thread.** [`candle-snapshot-codec.ts`](../../../apps/worker/src/search/candle-snapshot-codec.ts) kiểm nến trước khi encode: `isClosed === true`, `openTime` là số nguyên an toàn tăng dần, OHLCV hữu hạn, giá dương, volume không âm và high/low bao đúng OHLC. Mỗi record 48 byte ghi `BigInt64BE(openTime)` rồi 5 `DoubleBE` (chuẩn hóa `-0` thành `0`); chunk mặc định 20.000 record, mỗi chunk có `payloadDigest` SHA-256, digest toàn snapshot băm format string, byte 0 rồi nối các chunk. Decode kiểm `chunkIndex` liên tục, digest từng chunk, độ dài bội 48, digest tổng rồi validate lại nến. Nhờ record cố định và không phụ thuộc JSON, cùng tập nến cho cùng byte và digest [[7]](#ref-7).

[`search-thread-pool.ts`](../../../apps/worker/src/search/search-thread-pool.ts) cấp phát `Float64Array` trên `SharedArrayBuffer` qua `packSearchCandles`, chạy worker thread theo hàng đợi tối đa kích thước pool. Mỗi task có `cancelFlag` là `Int32Array` 4 byte trên `SharedArrayBuffer`; khi quá `timeoutMs`, pool gọi `requestStop`: set `Atomics.store(cancelFlag, 0, 1)`, nếu task còn trong queue thì kết thúc ngay với `thread_idle`, nếu đang chạy thì chờ tối đa 5 giây rồi `worker.terminate()`. Worker trả message với `taskId` khớp thì task kết thúc `thread_idle`; worker `error`/`exit` bất thường hoặc terminate cưỡng bức cho `thread_terminated` và mã `THREAD_CRASHED` nếu chưa có outcome. [`search-worker-thread.ts`](../../../apps/worker/src/search/search-worker-thread.ts) giữ `Map` module theo `artifactPath`, import artifact bằng file URL lần đầu rồi gọi `evaluateSearchCandidate` với definition, config, candles, `newsItems` và `cancelFlag` nhìn từ buffer chia sẻ [[8]](#ref-8) [[9]](#ref-9).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Đánh đổi đã chấp nhận:

- Bảng artifact tăng dung lượng DB theo số engine version được lưu; pin Node major làm artifact cũ không chạy sau khi nâng major dù code engine không đổi; ABI 1 phải được giữ tương thích lâu dài, nếu thay đổi phá vỡ ABI 1 thì snapshot cũ phải trả `REPLAY_UNAVAILABLE` [[12]](#ref-12) [[6]](#ref-6).
- Build artifact là bước bắt buộc trước khi chạy API/Worker Search; `pnpm dev` có build engine trước, còn khi chạy riêng API/Worker hoặc deploy phải bảo đảm file artifact tồn tại tại đường dẫn runtime [[12]](#ref-12) [[14]](#ref-14).
- Thread pool giữ tối đa `SEARCH_WORKER_CONCURRENCY` worker thread sống để tái sử dụng; mỗi thread giữ module cache artifact theo path, nên đổi nhiều digest trong cùng process có thể làm tăng bộ nhớ module [[8]](#ref-8) [[9]](#ref-9).

Các vấn đề đã đối chiếu trực tiếp từ code, evidence và tài liệu hiện tại:

1. **API và Worker chết lúc boot nếu artifact chưa được build.** `apps/api/src/index.ts` có top-level `await loadSearchEngineArtifactFile(defaultSearchEngineArtifactPath())` trước khi insert DB và trước `app.listen`; thiếu file artifact làm cả API không khởi động, kéo theo Auth, Market Data và News chứ không riêng Discovery. Ở Worker, khối `roles.has('search')` gọi `registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath())` không có `try/catch`; khối News nằm sau khối Search, nên khi Search role lỗi boot, process Worker (mặc định bật cả bốn role) không bao giờ tới khối News [[4]](#ref-4) [[5]](#ref-5) [[16]](#ref-16).
2. **Chưa có cơ chế đóng gói artifact trong deploy.** Repo không có `Dockerfile`/`.dockerignore`; [`docker-compose.yml`](../../../docker-compose.yml) chỉ có `postgres` và `redis`. `packages/engine/package.json` export artifact từ `./dist/search-engine-artifact.mjs`, còn `tsup` của API/Worker bundle source workspace (`noExternal`) nhưng artifact được resolve lúc runtime bằng `import.meta.resolve` qua package export, không nằm trong bundle app. `Inferred`: nếu deploy chỉ copy `apps/api/dist` và `apps/worker/dist` cùng node_modules đã prune hoặc không giữ file `packages/engine/dist/search-engine-artifact.mjs`, boot sẽ ném lỗi resolve/ENOENT; repo hiện chưa có bước kiểm chứng đóng gói này [[4]](#ref-4) [[5]](#ref-5) [[14]](#ref-14) [[17]](#ref-17) [[18]](#ref-18).
3. **Kiểm tra Node major và hợp lệ artifact không tự đóng trong loader.** `loadVerified` chỉ kiểm `abi_version` từ DB và digest byte; `assertSameNodeMajor` là hàm export riêng mà coordinator/evaluate handler phải gọi, không nằm trong `load(digest)`. `importArtifactModule` chỉ kiểm hằng `SEARCH_ENGINE_ABI_VERSION === 1`, không kiểm đủ các hàm `openSearchStream`/`evaluateSearchCandidate`; `registerWorkerSearchArtifact` ghi cứng `abi_version = 1`. Phía API, `loadSearchEngineArtifactFile` chỉ kiểm hằng ABI và `describeArtifact` tồn tại, không kiểm hai hàm còn lại. Nếu artifact bị cắt cụt nhưng vẫn giữ hằng ABI và describe, lỗi chỉ lộ ra khi preflight hoặc evaluate chạy [[3]](#ref-3) [[13]](#ref-13) [[1]](#ref-1).
4. **Cache của loader không giới hạn và dùng chung thư mục tmp.** `pending` giữ promise thành công mãi mãi theo từng digest trong vòng đời process; `cacheDirectory` mặc định là `join(tmpdir(), 'crypto-force-search-artifacts')`, không tạo thư mục riêng theo process/user, không dọn file cũ và không đặt permission đặc biệt. File cache được verify digest trước khi import, nhưng `search-worker-thread.ts` import lại theo path mà không kiểm digest/ABI trong thread; `Inferred` là có cửa sổ TOCTOU nếu file cache bị thay sau bước verify bởi tiến trình khác có quyền ghi tmp [[3]](#ref-3) [[9]](#ref-9).
5. **Failure code của coordinator làm mất chi tiết lỗi artifact.** Trong `loadInput`, `code` khởi tạo `'ARTIFACT_UNAVAILABLE'`, sau khi loader và `assertSameNodeMajor` xong mới đổi thành `'INPUT_LOAD_FAILED'` trước khi gọi `loadCandles`; khối `catch` dùng đúng một biến `code` đó cho `failSession`. Vì vậy lỗi `NODE_MAJOR_MISMATCH`, `ARTIFACT_MISSING`, `ARTIFACT_DIGEST_MISMATCH` đều bị ghi thành `ARTIFACT_UNAVAILABLE`; ngược lại lỗi ở `encodeCandleSnapshot` hoặc `publishInput` sau đó cũng thành `INPUT_LOAD_FAILED` dù có thể là lỗi dữ liệu nến hoặc lỗi DB. Nhánh mở stream trong `step` cũng gộp mọi lỗi loader/Node major/stream thành `ARTIFACT_UNAVAILABLE` [[15]](#ref-15) [[3]](#ref-3).
6. **Tài liệu benchmark latency gate mâu thuẫn với evidence.** [`docs/architecture/README.md`](../../architecture/README.md) ghi "Benchmark artifact chưa đạt latency gate", trong khi [`15-search.md`](../../architecture/15-search.md) ghi benchmark v2 đạt latency gate; quyết định hoãn chuyển queue (ADR-030) cũng ghi phép đo artifact chưa đạt latency của Task 42. Evidence thực tế cho thấy bản v1 có `passed: false` với ngưỡng `1.000 ms` (ví dụ Bollinger p95 `1.080,2569 ms`, Support/Resistance p95 `1.055,5194 ms`), còn bản v2 có `passed: true` với cùng ngưỡng `1.000 ms`; manifest v2 chạy trên laptop Windows 12 logical cores, Node `v22.23.5`, cây làm việc có dirty paths và 100.000 nến tổng hợp, 20 vòng đo sau 5 vòng warm-up, không tính import/transport/startup [[10]](#ref-10) [[11]](#ref-11) [[19]](#ref-19) [[20]](#ref-20) [[12]](#ref-12) [[6]](#ref-6).
7. **Pin Node major là rào cản nâng cấp có chủ đích.** API tính `nodeMajor` từ `process.versions.node` và từ chối Retry trên major khác với `REPLAY_UNAVAILABLE`; loader và coordinator cũng kiểm manifest major trước khi chạy artifact. Đổi Node major làm mất khả năng replay các snapshot cũ ngay cả khi code engine và ABI 1 không đổi; quyết định pin artifact Search theo digest, ABI và Node major (ADR-028) chấp nhận điều này và xem việc kiểm tương thích V8 là điều kiện xét lại khi cần replay xuyên major [[4]](#ref-4) [[3]](#ref-3) [[12]](#ref-12).
8. **Artifact lỗi bị nuốt thành `ENGINE_ERROR` trong evaluate.** `evaluateSearchCandidate` bắt mọi exception và trả `{ kind: 'failure', code: 'ENGINE_ERROR' }` cho lỗi không phải `BacktestEngineError`; lỗi runtime bên trong artifact không được phân biệt với lỗi dữ liệu hay lỗi strategy, nên `Inferred` là khó chẩn đoán khi replay lỗi trên artifact cũ [[1]](#ref-1).

## 4. Câu hỏi follow-up thường gặp

**Vì sao pin theo digest thay vì chỉ lưu `engineVersion`?**
Vì version string là nhãn do artifact công bố, không ràng buộc byte code; digest SHA-256 nối trực tiếp kết quả với đúng tập byte đã chạy. API/Worker còn lưu cả byte artifact trong DB để có thể nạp lại đúng code đó trên môi trường replay [[2]](#ref-2) [[3]](#ref-3) [[12]](#ref-12).

**Vì sao cần kiểm cả ABI và Node major?**
ABI 1 bảo đảm contract export/input/output giữa worker và artifact còn gọi được; Node major bảo vệ trước khác biệt V8/runtime có thể làm kết quả số học hoặc hành vi built-in đổi. Đổi ABI phá vỡ hoặc đổi Node major đều đưa snapshot cũ về `REPLAY_UNAVAILABLE` thay vì âm thầm cho kết quả khác [[3]](#ref-3) [[12]](#ref-12) [[6]](#ref-6).

**Vì sao snapshot nến dùng binary 48 byte thay vì JSON?**
Record cố định giữ đúng byte khi encode lại, digest toàn snapshot kiểm được cả thứ tự chunk lẫn từng giá trị, payload nhỏ và truyền được qua `SharedArrayBuffer` zero-copy vào worker thread; JSON tốn CPU parse và dễ phụ thuộc cách serialize [[7]](#ref-7) [[8]](#ref-8) [[1]](#ref-1).

**Vì sao lifecycle rules không nằm trong artifact?**
Vì stop, budget, vòng và retry là rule sản phẩm đã duyệt, cần sửa được giữa các deploy mà không đổi artifact của phiên đang chạy; artifact pin đúng phần tính chỉ số và sinh candidate, còn quyết định dừng vẫn chạy từ code hiện tại [[6]](#ref-6) [[12]](#ref-12).

## References

1. <a id="ref-1"></a>[entry.ts](../../../packages/engine/src/artifact/entry.ts)
2. <a id="ref-2"></a>[build-search-artifact.mjs](../../../packages/engine/scripts/build-search-artifact.mjs)
3. <a id="ref-3"></a>[artifact-loader.ts](../../../apps/worker/src/search/artifact-loader.ts)
4. <a id="ref-4"></a>[API bootstrap](../../../apps/api/src/index.ts)
5. <a id="ref-5"></a>[Worker bootstrap](../../../apps/worker/src/index.ts)
6. <a id="ref-6"></a>[Strategy Search & Continuous Loop](../../architecture/15-search.md)
7. <a id="ref-7"></a>[candle-snapshot-codec.ts](../../../apps/worker/src/search/candle-snapshot-codec.ts)
8. <a id="ref-8"></a>[search-thread-pool.ts](../../../apps/worker/src/search/search-thread-pool.ts)
9. <a id="ref-9"></a>[search-worker-thread.ts](../../../apps/worker/src/search/search-worker-thread.ts)
10. <a id="ref-10"></a>[Architecture Table of Contents](../../architecture/README.md)
11. <a id="ref-11"></a>[Artifact throughput v2 summary](../../testing/evidence/discovery/artifact-throughput-v2/summary.json)
12. <a id="ref-12"></a>[Architectural Decisions](../../architecture/30-decisions.md)
13. <a id="ref-13"></a>[search-engine-artifact.ts](../../../apps/api/src/providers/search/search-engine-artifact.ts)
14. <a id="ref-14"></a>[packages/engine/package.json](../../../packages/engine/package.json)
15. <a id="ref-15"></a>[search-session-coordinator.ts](../../../apps/worker/src/search/search-session-coordinator.ts)
16. <a id="ref-16"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
17. <a id="ref-17"></a>[apps/worker/tsup.config.ts](../../../apps/worker/tsup.config.ts)
18. <a id="ref-18"></a>[docker-compose.yml](../../../docker-compose.yml)
19. <a id="ref-19"></a>[Artifact throughput v1 summary](../../testing/evidence/discovery/artifact-throughput-v1/summary.json)
20. <a id="ref-20"></a>[Artifact throughput v2 manifest](../../testing/evidence/discovery/artifact-throughput-v2/manifest.json)
