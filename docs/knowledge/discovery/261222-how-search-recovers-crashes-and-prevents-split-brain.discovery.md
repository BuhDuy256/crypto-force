# Search loop phục hồi sau crash, giữ lease bằng heartbeat/self-fencing và đồng bộ lệnh nhiều tab (revision + cursor + WS hint) ra sao?

Đọc file này để biết Crypto Force giữ quyền điều phối Search bằng lease và epoch, phục hồi sau crash bằng heartbeat process và permit proof, áp dụng kết quả theo thứ tự sinh và đồng bộ nhiều tab bằng revision, signed cursor cùng WebSocket hint, kèm các giới hạn đã kiểm chứng của Phase 5.

## Tóm tắt

- PostgreSQL sở hữu toàn bộ trạng thái phiên, ledger candidate và dispatch intent. Coordinator xin lease 30 giây theo giờ DB, gia hạn mỗi 5 giây; mỗi lần tiếp quản tăng `coordinator_epoch` và mọi lệnh ghi đều kiểm epoch để fence coordinator cũ [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4).
- Mỗi Worker Search có `process_incarnation` riêng, ghi `search_worker_processes` và gia hạn heartbeat mỗi 5 giây. Process khác coi incarnation đã chết khi heartbeat cũ hơn 30 giây; process tự fence sau 15 giây không gia hạn thành công theo đồng hồ monotonic, dừng Search thread pool rồi thoát [[5]](#ref-5) [[6]](#ref-6) [[3]](#ref-3).
- Kết quả không được acceptance theo thứ tự thread xong. Handler ghi completion bền trước; coordinator chỉ áp dụng prefix liên tục theo `sequence`, nên vòng, failure streak và điều kiện dừng không phụ thuộc mức song song. Permit vật lý chỉ trả khi có stop proof hoặc khi process sở hữu chắc chắn chết [[7]](#ref-7) [[8]](#ref-8) [[6]](#ref-6) [[3]](#ref-3).
- Nhiều tab đồng bộ bằng HTTP snapshot + revision + signed cursor, còn WebSocket chỉ là hint sau commit. Phase 5 convergence đạt `passed: true` trên một host Windows với candle stub và 16 kiểm tra; các mục tiêu tải đồng thời, isolation API và queue scaling vẫn mở, với tier 8 của bài đo scaling vượt ngân sách đọc API và hệ số mở rộng [[9]](#ref-9) [[10]](#ref-10) [[4]](#ref-4).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

**(Ví dụ giả định)** Nếu coordinator nhận candidate xong theo thứ tự thread trả về, candidate `sequence = 12` có thể được chốt trước `sequence = 10`. Khi `sequence = 10` chạy lại hoặc lỗi, vòng hiện tại, failure streak và điều kiện dừng đã bị tính theo một thứ tự khác; cùng seed nhưng đổi mức song song lại cho kết quả khác, không replay được.

**(Ví dụ giả định)** Nếu chỉ dựa vào lease mà không có epoch fencing, một coordinator bị mất mạng có thể vẫn giữ DB connection cũ hoặc tỉnh lại sau khi coordinator mới đã tiếp quản. Nó ghi completion hoặc acceptance muộn, tạo kết quả trùng hoặc ghi sau khi phiên đã terminal. Nếu lease hết hạn là trả permit ngay, thread cũ chưa chắc đã dừng nên hai thread có thể chạy cùng lúc và vượt giới hạn CPU thật.

**(Ví dụ giả định)** Nếu WebSocket delta là nguồn sự thật và client ghép state từ từng frame, một frame bị mất hoặc đến sai thứ tự làm tab đứng ở revision cũ. Hai tab bấm Stop và Resume gần như đồng thời có thể cùng thắng nếu server không khóa hàng phiên và so `command_revision`. Nếu API tin `userId` từ body/query thay vì cookie session, một tab sửa request có thể đọc hoặc điều khiển phiên của tài khoản khác.

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
sequenceDiagram
    participant W as Worker coordinator
    participant DB as PostgreSQL ledger
    participant Q as Queue và bus
    participant T as Search thread
    W->>DB: Xin lease, tăng coordinator epoch
    loop Vòng lặp heartbeat định kỳ
        W->>DB: Gia hạn lease theo kỳ hạn cấu hình
    end
    W->>DB: Publish snapshot và admit candidate
    Q->>T: Giao job evaluate
    T->>DB: Xin permit rồi chạy thread
    T-->>W: Ghi completion và trả stop proof
    W->>DB: Áp dụng prefix theo sequence
    Note over W,DB: Sau crash, heartbeat quá hạn khiến incarnation cũ bị coi là chết
    Note over W,DB: Coordinator mới tăng epoch, recover attempt và tiếp tục từ prefix bền
```

Luồng trên gói hai lớp quyền khác nhau. **Lease điều phối** thuộc về coordinator trong `search_sessions`: `acquireLease` dùng giờ DB, kiểm trạng thái `running`/`pausing` và lease cũ, tăng `coordinator_epoch`, đặt `lease_until = statement_timestamp() + 30 seconds`; `renewLease` kiểm lại `coordinator_id` và epoch trước khi gia hạn [[2]](#ref-2) [[3]](#ref-3). Manager trong [`search-coordinator-manager.ts`](../../../apps/worker/src/search/search-coordinator-manager.ts) lấy ứng viên từ `listCoordinatorCandidates` (phiên đang chạy và lease rỗng/hết hạn, giới hạn 10) cộng các phiên được đánh thức; sau khi có lease, nó nhớ `epoch` và thời điểm gia hạn theo đồng hồ monotonic, gia hạn mỗi 5 giây, gọi `step` của session coordinator, và quên session ngay khi renewal trả `lost` hoặc process đã bị fence [[1]](#ref-1) [[8]](#ref-8).

**Epoch fencing** nằm trong mọi transaction ghi của worker repository: load view, `admitCandidate`, `applyAcceptedPrefix`, `settleSession`, `failSession`, `publishInput`, `recordCompletion`, `recoverAttempts` và `scheduleDueRetries` đều buộc status còn `running`/`pausing` và `coordinator_epoch` khớp. Khi transaction rollback, admission không để lại candidate trong prefix, coordinator dựng lại generator từ prefix bền thay vì tiến con trỏ từ counter trong RAM [[7]](#ref-7) [[8]](#ref-8) [[3]](#ref-3). Mỗi lần áp dụng prefix là một transaction khóa hàng phiên, kiểm deadline, điều kiện dừng và cập nhật candidate cùng counters; completion trùng không có hiệu lực lần hai, và terminal transition dùng `search_finish_session` để chặn mọi acceptance muộn [[3]](#ref-3) [[11]](#ref-11).

**Process liveness, heartbeat và self-fence** nằm trong [`process-liveness.ts`](../../../apps/worker/src/search/process-liveness.ts). Mỗi process tạo `process_incarnation` bằng UUID, insert `search_worker_processes` với `host_id`, rồi chạy vòng heartbeat 5 giây và watchdog 100 mili giây. `renew()` chạy `UPDATE ... SET heartbeat_at = statement_timestamp() WHERE process_incarnation = $1 AND stopped_at IS NULL`; nếu `rowCount` khác 1 hoặc lỗi renewal kéo dài quá 15 giây theo `performance.now()`, process gọi `fence()`: bật cờ fenced, dừng timer, gọi `stopSearchThreads()`, chờ tối đa 10 giây rồi `exit(1)`. Renewal đang chạy được dedupe bằng một promise `inFlight`; `stop()` gọi `fence(false)` để dừng mềm khi shutdown. Phía permit repository, process có `heartbeat_at` cũ hơn 30 giây được đánh dấu `stopped_at` và permit held/quarantined của nó được giải phóng với proof `process_dead` [[5]](#ref-5) [[6]](#ref-6) [[3]](#ref-3) [[4]](#ref-4).

**Permit vật lý và ordered acceptance.** Handler evaluate xin một permit `held` trong transaction khóa `search_capacity`, lịch tài khoản, session, candidate và attempt; transaction kiểm process còn sống (heartbeat trong 30 giây), kiểm epoch, rồi cấp capacity theo fairness giữa các tài khoản [[6]](#ref-6). Permit chỉ được trả khi handler ghi stop proof `thread_idle` hoặc `thread_terminated`; cleanup hoặc xóa tài khoản chuyển permit sang `quarantined` và giữ capacity tới khi có bằng chứng dừng [[6]](#ref-6) [[3]](#ref-3) [[4]](#ref-4). Completion được ghi bền trước acceptance; coordinator gọi `applyAcceptedPrefix` để áp dụng đúng các sequence liên tục kế tiếp, tính vòng/stagnant/failure streak theo thứ tự sinh và chỉ gọi `settleSession` sau đó. [`search-dispatcher.ts`](../../../apps/worker/src/search/search-dispatcher.ts) claim `search_dispatch` theo lô 50 mỗi 250 mili giây, gửi payload vào pg-boss hoặc phát event qua bus, retry dispatch khi lỗi; dispatcher trong repository sắp `evaluate` theo sequence tăng dần để coordinator thấy prefix sớm [[12]](#ref-12) [[3]](#ref-3) [[13]](#ref-13).

**Recovery sau crash** nằm trong [`worker-search-recovery.repository.ts`](../../../apps/worker/src/repositories/worker-search-recovery.repository.ts). `recoverAttempts` khóa user/session/candidate/attempt rồi: cập nhật các attempt `pending` của epoch cũ sang epoch mới và reset dispatch; tìm các attempt `running` không còn permit held/quarantined (hoặc permit đã released) thuộc epoch cũ để chuyển sang `superseded` và tạo attempt `infrastructure` mới nếu lịch retry còn; nếu hết lịch thì gọi `search_finish_session` với lỗi `INFRASTRUCTURE_RETRY_EXHAUSTED`. `scheduleDueRetries` tạo attempt `candidate` mới cho transient failure đã đến `retry_at`. Session coordinator khi bước vào phiên có `inputState = loading` sẽ nạp artifact, kiểm Node major, tải nến, encode snapshot và publish input một lần; sau đó mở stream theo cấu hình, replay prefix đã phát bền rồi mới admit candidate mới [[7]](#ref-7) [[8]](#ref-8) [[3]](#ref-3).

```mermaid
sequenceDiagram
    participant A as Tab A
    participant B as Tab B
    participant API as API Search
    participant GW as WS gateway
    participant DB as PostgreSQL
    participant W as Worker và bus
    B->>API: Gửi lệnh kèm command revision kỳ vọng
    API->>DB: Khóa hàng phiên, kiểm revision, ghi lệnh và dispatch intent
    W->>DB: Commit acceptance và tăng event revision
    DB-->>GW: NOTIFY event sau commit
    GW->>GW: Kiểm owner, expiry và gom event theo session
    GW-->>A: Gửi hint kèm revision hiện tại
    GW-->>B: Gửi hint kèm revision hiện tại
    A->>API: Đọc lại bundle REST theo revision và cursor
    B->>API: Đọc lại bundle REST theo revision và cursor
    API-->>A: Bundle nguyên tử hoặc snapshot changed
    API-->>B: Bundle nguyên tử hoặc snapshot changed
```

**Đồng bộ nhiều tab** tách hai revision: `command_revision` chỉ tăng khi lệnh điều khiển hoặc trạng thái phiên đổi, còn `event_revision` tăng khi dữ liệu hiển thị đổi. [`search-action.service.ts`](../../../apps/api/src/services/search-action.service.ts) chuyển `expectedCommandRevision` xuống transaction control; control cũ hoặc sai cạnh trả trạng thái hiện tại thay vì suy diễn thành công [[14]](#ref-14) [[3]](#ref-3). [`search.service.ts`](../../../apps/api/src/services/search.service.ts) trả bundle detail/leaderboard/candidate kèm `eventRevision`; leaderboard và candidate nhận `atEventRevision`, nếu revision đã đổi thì repository trả `changed` để API ném `SNAPSHOT_CHANGED` kèm session mới, không ghép dữ liệu hai revision [[15]](#ref-15) [[11]](#ref-11). Cursor trong [`search-cursor.ts`](../../../apps/api/src/services/search-cursor.ts) là payload base64url ký HMAC-SHA256 bằng khóa HKDF từ `BETTER_AUTH_SECRET`; token chứa `v`, `route`, `userId`, `filter`, `revision`, `key`, bị giới hạn 2048 byte và phải khớp đúng scope khi decode, nên sửa filter, owner hay revision đều trả `INVALID_CURSOR` [[16]](#ref-16).

**Bus và WebSocket hint.** Worker/API publish metadata nhỏ qua `pg_notify` trên kênh Search; bus trong [`pg-notify-search-bus.ts`](../../../apps/api/src/providers/search/pg-notify-search-bus.ts) LISTEN trên một client riêng, reconnect sau 1 giây và gọi `onRestored` để gateway gửi `resync_required`. Gateway trong [`search.ws.ts`](../../../apps/api/src/api/ws/search.ws.ts) kiểm Origin, TLS production và cookie session lúc upgrade; áp quota kết nối, giới hạn payload 4 KB, 20 frame/10 giây, đóng client chậm bằng `4008`, kiểm thu hồi phiên hết hạn theo bộ nhớ mỗi 1 giây và DB mỗi 3 giây, đóng `4401` khi mất phiên. Event từ bus chỉ nằm trong `pending` theo session, được gộp theo revision tăng dần rồi phát `search_changed` hoặc `search_terminal` sau khi `authorizeHint` và `terminalHint` kiểm owner/expiry; client nhận hint rồi tự đọc REST, không dựng state từ thứ tự frame [[17]](#ref-17) [[18]](#ref-18) [[15]](#ref-15) [[4]](#ref-4).

**Owner và expiry boundary** do API và repository giữ, không nhận từ body/query/cursor/bus: mọi đường đọc lọc `(user_id, session_id)` và hạn ngay tại snapshot đọc, trả cùng `404 SEARCH_UNAVAILABLE` cho ID thiếu, khác owner hoặc hết hạn; mutation kiểm Origin, `Content-Type` JSON và schema strict; Worker đối chiếu owner, token, epoch và snapshot từ DB trước khi thực thi hoặc ghi [[15]](#ref-15) [[19]](#ref-19) [[4]](#ref-4).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Đánh đổi cơ bản:

- Khóa hàng phiên tuần tự hóa command, admission, acceptance và terminal transaction; vì vậy transaction không được chạy engine hay tải nến bên trong, và transaction ngắn nhưng vẫn tăng contention khi nhiều phiên cùng ghi [[4]](#ref-4).
- Candidate chậm ở đầu prefix giữ các completion phía sau chờ; timeout và retry có giới hạn chặn chờ vô hạn. Host không kiểm tra được có thể giữ permit cách ly tới khi supervisor chứng minh process chết [[4]](#ref-4) [[3]](#ref-3).
- Heartbeat chấp nhận trễ tối đa 30 giây trước khi process khác coi incarnation đã chết; đổi lại cần cả đồng hồ DB và đồng hồ monotonic của process cùng được kiểm trong test [[5]](#ref-5) [[4]](#ref-4).
- Cursor được ký và ràng buộc scope/revision nhưng không có hạn riêng hay cơ chế xoay secret; an toàn của nó phụ thuộc `BETTER_AUTH_SECRET` và filter/revision khớp [[16]](#ref-16).

Các vấn đề đã đối chiếu trực tiếp từ code, evidence và tài liệu hiện tại:

1. **Phase 5 convergence chỉ chứng minh trên local và candle stub.** [`summary.json`](../../testing/evidence/discovery/phase-5-convergence/summary.json) ghi `passed: true` với 100 acceptance sample, 40 control sample, freshness p95 `1.661,43 ms`, convergence p95 `1.048,95 ms` và recovery `24.511 ms` trên một host Windows, process mới, cùng snapshot, không duplicate accepted; nhưng đây là một host local với candle stub, không phải tải production hay nhiều API instance [[9]](#ref-9) [[3]](#ref-3). Quyết định hoãn chuyển queue (ADR-030) ghi bài đo scaling tier 8 vẫn đạt integrity/observability nhưng API read p95 `1.365,05 ms` vượt ngân sách `500 ms`, hệ số mở rộng tier 8 là `9,573` so với ngưỡng `1,2` (tier 4 là `3,306`), permit wait p95 `106.213 ms`, queue dispatch wait p95 `22.804 ms`, worker thread p95 `10.844,11 ms`, DB commit p95 `5.688 ms`; bằng chứng chưa đủ chọn queue thay thế nên migration Redis/BullMQ cho Search bị hoãn và Phase 6 vẫn mở [[4]](#ref-4) [[10]](#ref-10).
2. **Tài liệu trạng thái convergence đang mâu thuẫn.** [`23-security.md`](../../architecture/23-security.md) vẫn ghi report hội tụ Phase 5 failed và chưa có bằng chứng đạt target, trong khi `summary.json` đã `passed: true` và `20-state-machine.md`/`22-api-endpoints.md` đã cập nhật pass; người đọc theo Security có thể kết luận sai về trạng thái bằng chứng [[19]](#ref-19) [[9]](#ref-9) [[13]](#ref-13).
3. **Quota kết nối chỉ đúng trong một process API.** [`search-connection-registry.ts`](../../../apps/api/src/services/search-connection-registry.ts) dùng `Map` trong bộ nhớ cho khóa `socket`/`download` theo `userId`; khi chạy nhiều instance API, cùng một account có thể vượt quota kết nối/download vì mỗi instance đếm riêng. Tài liệu Security cũng ghi nhận thiếu adapter dùng chung và chưa tuyên bố bảo vệ quota đa instance [[20]](#ref-20) [[19]](#ref-19) [[4]](#ref-4).
4. **Mỗi hint WS gọi `authorizeHint` hai lần cho mỗi tab.** `deliver` trong `search.ws.ts` gọi `searchService.authorizeHint` ở dòng kiểm đầu và gọi lại trước khi dựng payload; `authorizeHint` trong `search.service.ts` lại gọi `write.expirePausedSessions(userId)` rồi `read.sessionById`. Vì vậy một event có thể sinh hai lượt đọc/ghi DB trên mỗi tab đang mở; `Inferred` là chi phí này nhân theo số tab và số hint, đáng kể khi nhiều phiên/ nhiều reconnect cùng lúc. Ngoài ra `deliver` bắt mọi lỗi và đóng socket bằng `4401`, nên một lỗi DB tạm thời hoặc lỗi của một subscriber cũng đóng kết nối thay vì chỉ bỏ qua hint [[18]](#ref-18) [[15]](#ref-15).
5. **Coordinator manager xử lý tuần tự mọi session trong một vòng và gia hạn lease trong cùng vòng.** Vòng `run()` duyệt từng session đã own, chờ renewal rồi chờ `step`; nếu một `step` chậm hoặc DB chậm, các session phía sau có thể trễ nhịp renewal 5 giây. Với lease 30 giây, `Inferred` là khi số session owned tăng hoặc repository chậm, lease có thể hết trước khi manager kịp gia hạn, gây takeover không cần thiết; hiện manager chỉ dedupe toàn bộ vòng bằng một promise `active` [[1]](#ref-1) [[2]](#ref-2).
6. **Self-fence thoát cả process Worker, không chỉ Search thread pool.** `fence()` gọi `options.exit(1)` sau khi dừng thread (mặc định `restart = true`), kể cả khi `stopSearchThreads()` thành công; `apps/worker/src/index.ts` mặc định chạy chung một process cho các role trong `WORKER_ROLES` và `env.schema.ts` mặc định bật cả `backtest`, `search`, `news-collect`, `news-analyze`. Vì vậy mất heartbeat Search có thể kết thúc luôn tiến trình đang phục vụ Backtest/News nếu không tách role; đây là hệ quả trực tiếp của code hiện tại [[5]](#ref-5) [[21]](#ref-21) [[22]](#ref-22).
7. **Giải phóng permit theo heartbeat 30 giây có thể không chứng minh thread đã dừng.** `releasePermitsOfDeadProcesses` đánh dấu process có `heartbeat_at` cũ hơn 30 giây là `stopped_at` rồi giải phóng permit held/quarantined với proof `process_dead`. Về lý thuyết, một process bị treo event loop có thể vẫn giữ `worker_threads` đang chạy trong khi timer watchdog và heartbeat đều không chạy; khi đó permit bị giải phóng và coordinator mới có thể cấp capacity trùng. Quyết định heartbeat process và self-fence cho lease Search (ADR-029) chấp nhận heartbeat là định nghĩa process chết; `Inferred` là rủi ro này chỉ được giảm khi OS kết thúc process hoặc thread thực sự dừng [[6]](#ref-6) [[5]](#ref-5) [[4]](#ref-4).
8. **Replay prefix chỉ so candidate cuối.** Khi mở lại stream ở epoch mới, session coordinator bỏ qua `emitted - 1` candidate bằng `stream.next()` rồi chỉ gọi `admitCandidate` cho candidate thứ `emitted` để kiểm replay; các candidate cũ trước đó không được so lại identity trong lần mở stream này (chúng đã nằm bền trong ledger). Với generator tất định, lệch ở trước thường kéo theo lệch ở cuối, nên `Inferred` là rủi ro thấp hiện tại, nhưng phép kiểm replay không bao phủ toàn bộ prefix [[7]](#ref-7).

## 4. Câu hỏi follow-up thường gặp

**Crash giữa lúc ghi completion và acceptance thì sao?**
Completion đã bền trong ledger nên coordinator mới đọc và áp dụng đúng prefix theo sequence, không chạy lại candidate; completion đến muộn sau terminal chỉ dùng dọn tài nguyên chứ không sửa counters hay kết quả [[3]](#ref-3) [[11]](#ref-11).

**Vì sao lease hết hạn không trả permit ngay?**
Lease hết hạn chỉ chứng minh coordinator mất quyền ghi, không chứng minh thread cũ đã dừng. Permit giữ capacity vật lý nên chỉ trả khi thread báo `thread_idle`/`thread_terminated` hoặc process sở hữu được xác định chết với proof `process_dead`; trường hợp chưa có proof thì permit chuyển `quarantined` [[6]](#ref-6) [[3]](#ref-3) [[4]](#ref-4).

**Tại sao dùng cả cursor ký HMAC lẫn `atEventRevision`?**
Cursor giữ vị trí trang và ràng buộc owner/route/filter; `atEventRevision` buộc dữ liệu trả về thuộc đúng snapshot mà client đang xem. Nếu event revision đã đổi giữa hai trang, API trả `SNAPSHOT_CHANGED` kèm session mới để client đọc lại thay vì ghép hai revision [[16]](#ref-16) [[15]](#ref-15) [[11]](#ref-11).

## References

1. <a id="ref-1"></a>[search-coordinator-manager.ts](../../../apps/worker/src/search/search-coordinator-manager.ts)
2. <a id="ref-2"></a>[worker-search.repository.ts](../../../apps/worker/src/repositories/worker-search.repository.ts)
3. <a id="ref-3"></a>[System States & Lifecycle](../../architecture/20-state-machine.md)
4. <a id="ref-4"></a>[Architectural Decisions](../../architecture/30-decisions.md)
5. <a id="ref-5"></a>[process-liveness.ts](../../../apps/worker/src/search/process-liveness.ts)
6. <a id="ref-6"></a>[worker-search-permit.repository.ts](../../../apps/worker/src/repositories/worker-search-permit.repository.ts)
7. <a id="ref-7"></a>[search-session-coordinator.ts](../../../apps/worker/src/search/search-session-coordinator.ts)
8. <a id="ref-8"></a>[worker-search-recovery.repository.ts](../../../apps/worker/src/repositories/worker-search-recovery.repository.ts)
9. <a id="ref-9"></a>[Phase 5 convergence summary](../../testing/evidence/discovery/phase-5-convergence/summary.json)
10. <a id="ref-10"></a>[Discovery scaling and isolation v3 summary](../../testing/evidence/discovery/scaling-and-isolation-v3/summary.json)
11. <a id="ref-11"></a>[Data Model & Persistence](../../architecture/21-database.md)
12. <a id="ref-12"></a>[search-dispatcher.ts](../../../apps/worker/src/search/search-dispatcher.ts)
13. <a id="ref-13"></a>[API & Realtime Communication Contracts](../../architecture/22-api-endpoints.md)
14. <a id="ref-14"></a>[search-action.service.ts](../../../apps/api/src/services/search-action.service.ts)
15. <a id="ref-15"></a>[search.service.ts](../../../apps/api/src/services/search.service.ts)
16. <a id="ref-16"></a>[search-cursor.ts](../../../apps/api/src/services/search-cursor.ts)
17. <a id="ref-17"></a>[pg-notify-search-bus.ts](../../../apps/api/src/providers/search/pg-notify-search-bus.ts)
18. <a id="ref-18"></a>[search.ws.ts](../../../apps/api/src/api/ws/search.ws.ts)
19. <a id="ref-19"></a>[Security](../../architecture/23-security.md)
20. <a id="ref-20"></a>[search-connection-registry.ts](../../../apps/api/src/services/search-connection-registry.ts)
21. <a id="ref-21"></a>[Worker bootstrap](../../../apps/worker/src/index.ts)
22. <a id="ref-22"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
