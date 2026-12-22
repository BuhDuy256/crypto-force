# Cache kết quả sentiment theo (newsId, model, promptVersion) giải quyết bài toán chi phí, tái lập và truy vết ra sao?

Đọc file này để biết Crypto Force cache kết quả phân tích sentiment theo bộ ba `(newsId, model, promptVersion)`, ép cấu trúc đầu ra của River AI bằng Zod kèm một lần sửa lỗi, lưu token usage để truy vết, và các gap còn lại trong code hiện tại.

## Tóm tắt

- Bảng `news_sentiments` có ràng buộc unique `(news_id, model, prompt_version)`; Analyze handler kiểm cache trước khi gọi LLM và lưu kết quả bằng `ON CONFLICT DO NOTHING`, nên cùng bài với cùng model/prompt không gọi lại River AI, còn khi đổi model hoặc prompt version thì có dòng kết quả riêng để so sánh mà không ghi đè bản cũ [[1]](#ref-1) [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4).
- `RiverSentimentAnalyzer` gọi `POST /chat/completions` với `temperature: 0`, `response_format: json_object`, bọc nội dung bài trong thẻ `<untrusted_news_source>`, cắt tổng input tối đa 4.000 ký tự, parse envelope bằng Zod, parse kết quả bằng `newsSentimentResultSchema` strict và cho tối đa một lượt repair trong cùng timeout [[5]](#ref-5) [[6]](#ref-6) [[7]](#ref-7).
- Kết quả trả về mang sẵn `model`, `promptVersion` và `tokenUsage` cộng dồn qua các lần thử; handler parse lại, đối chiếu model/prompt với payload, lưu `token_usage_json`, còn lỗi thì đặt `analysis_enqueued_at = NULL` rồi ném lại cho queue để retry thay vì lưu nhãn giả [[5]](#ref-5) [[1]](#ref-1) [[2]](#ref-2).
- Gap chính: `NEWS_SENTIMENT_PROMPT_VERSION` đặt tay (`v1`) và không băm từ `systemPrompt`; `workerEnvSchema` không bắt buộc `RIVER_API_KEY` ở production dù `apiEnvSchema` có; `response.json()` không giới hạn byte; escape tag chỉ thay ký tự đầu tiên mỗi match; thiếu log thời lượng/retry/truncation và chưa có cơ chế cách ly sentiment bất thường; truy vấn backtest có fallback sang sentiment khác cặp model/prompt [[8]](#ref-8) [[5]](#ref-5) [[2]](#ref-2) [[7]](#ref-7) [[9]](#ref-9) [[10]](#ref-10).

## 1. Điều gì sẽ hỏng nếu làm cách ngây thơ?

**(Ví dụ giả định)** Mỗi lượt Collect lại gọi LLM cho toàn bộ bài viết, kể cả bài đã phân tích từ hôm trước hoặc bài đang được retry sau lỗi mạng. Chi phí token tăng theo số lượt crawl và số lần retry thay vì theo số bài mới; nếu nhà cung cấp LLM chậm, hàng đợi Analyze phình lên.

**(Ví dụ giả định)** Nếu cache chỉ theo `newsId`, khi đổi system prompt hoặc đổi model thì kết quả cũ vẫn được trả về; sửa prompt không có tác dụng cho tới khi xóa cache. Ngược lại, nếu ghi đè bản ghi cũ tại chỗ khi đổi prompt thì mất khả năng so sánh kết quả giữa hai phiên bản prompt, và không biết một backtest đã dùng kết quả của model nào.

**(Ví dụ giả định)** Nếu tin LLM trả về rồi ghi thẳng vào DB, một response JSON thiếu field, điểm ngoài miền `[-1, 1]` hoặc bị prompt injection từ bài báo có thể tạo nhãn sai mà không có lỗi rõ ràng. Nếu lưu kết quả lỗi thành `neutral` mặc định, hệ thống không còn phân biệt bài chưa phân tích với bài phân tích thất bại.

## 2. Cơ chế xử lý trong Crypto Force

```mermaid
sequenceDiagram
    participant H as Analyze handler
    participant DB as PostgreSQL
    participant A as RiverSentimentAnalyzer
    participant R as River AI
    H->>DB: Tìm cache theo newsId, model, promptVersion
    alt Đã có bản ghi cache
        DB-->>H: Trả kết quả, handler dừng với cache_hit
    else Chưa có cache
        H->>DB: Đọc bài viết theo newsId
        H->>A: analyze(title, summary, content, asset)
        A->>R: Gửi prompt có thẻ phân tách, temperature 0
        R-->>A: Envelope JSON và token usage
        A->>A: Kiểm envelope, parse kết quả bằng Zod
        alt Kết quả hợp lệ
            A-->>H: NewsSentimentResult kèm model và promptVersion
            H->>DB: Lưu news_sentiments và token_usage_json
        else Kết quả sai cấu trúc
            A->>R: Tối đa một lượt repair kèm lỗi schema
            R-->>A: Phản hồi sửa lỗi hoặc vẫn sai
            A-->>H: Ném lỗi, handler đặt lại analysis_enqueued_at null
        end
    end
```

**Hợp đồng dữ liệu và cache.** [`news-analyze.handler.ts`](../../../apps/worker/src/jobs/news-analyze.handler.ts) parse payload `newsAnalyzeJobPayloadSchema` (gồm `newsId`, `model`, `promptVersion`, `requestedAt`), kiểm `signal` rồi gọi `findCachedSentiment(newsId, model, promptVersion)`. Nếu tìm thấy bản ghi đúng bộ ba, handler trả ngay `cache_hit`. Nếu không, handler đọc bài trong `news_articles`; bài không tồn tại trả `missing_article`. Handler từ chối nếu `payload.model` hoặc `payload.promptVersion` khác analyzer hiện tại, gọi `sentimentAnalyzer.analyze`, parse lại kết quả bằng `newsSentimentResultSchema`, kiểm tiếp model/promptVersion khớp payload, rồi gọi `saveSentiment`. Nếu có lỗi ở bất kỳ bước phân tích/lưu nào, handler gọi `markAnalysisPending` để đặt `analysis_enqueued_at = NULL` rồi ném lại lỗi cho BullMQ retry; không có nhãn mặc định nào được ghi [[1]](#ref-1) [[2]](#ref-2) [[6]](#ref-6) [[7]](#ref-7).

[`worker-news.repository.ts`](../../../apps/worker/src/repositories/worker-news.repository.ts) thực hiện cả hai phía cache: `findCachedSentiment` query đúng `WHERE news_id = $1 AND model = $2 AND prompt_version = $3` rồi parse kết quả trả về bằng `newsSentimentResultSchema`; `saveSentiment` insert vào `news_sentiments` với `ON CONFLICT (news_id, model, prompt_version) DO NOTHING`, nên nếu một worker khác vừa lưu cùng bộ ba thì bản ghi đầu tiên được giữ và không tạo dòng trùng. Cột `token_usage_json` chỉ ghi khi kết quả có `tokenUsage`, còn `model`, `prompt_version` luôn lấy từ analyzer chứ không tin field do LLM tự khai [[2]](#ref-2) [[6]](#ref-6).

```mermaid
erDiagram
    news_articles ||--o{ news_sentiments : "có kết quả phân tích"
    news_articles {
        uuid id PK
        text title
        text summary
        text content
        text asset
        timestamptz published_at
    }
    news_sentiments {
        uuid id PK
        uuid news_id FK
        text sentiment
        numeric score
        numeric confidence
        text event_type
        text summary
        text model
        text prompt_version
        jsonb token_usage_json
        timestamptz analyzed_at
    }
```

**Schema và ràng buộc tin cậy.** Schema Drizzle trong [`news.ts`](../../../apps/api/src/database/schema/news.ts) đặt `unique('uq_news_sentiments_news_model_prompt')` trên `(newsId, model, promptVersion)`, khóa ngoại `newsId` có `ON DELETE CASCADE`, cột `score`/`confidence` là `numeric(5,4)`, cùng các check `sentiment IN ('positive','neutral','negative')`, `score BETWEEN -1 AND 1`, `confidence BETWEEN 0 AND 1`; `token_usage_json` lưu JSON gồm `promptTokens`, `completionTokens`, `totalTokens`. Shared schema [`news.schema.ts`](../../../packages/shared/src/schemas/news.schema.ts) dùng `strictObject` cho `newsSentimentResultSchema`: `sentiment`, `score`, `confidence`, `eventType` thuộc 8 giá trị, `summary` trim non-empty, `model`, `promptVersion` non-empty và `tokenUsage` strict không âm hoặc null. Nhờ vậy dữ liệu đi vào cache luôn có đủ trường để lọc, tính tổng hợp 24 giờ và truy vết [[3]](#ref-3) [[6]](#ref-6) [[7]](#ref-7) [[4]](#ref-4).

**Gọi River AI, phòng thủ prompt injection và Zod.** [`river-sentiment-analyzer.ts`](../../../apps/worker/src/news/river-sentiment-analyzer.ts) khởi tạo analyzer với `model`, `promptVersion` (mặc định `'news-sentiment-v1'` nếu không truyền), timeout mặc định 30 giây và `maxInputChars` mặc định 4.000. Nếu `apiKey` rỗng hoặc chỉ khoảng trắng, analyzer ném `SENTIMENT_PROVIDER_UNAVAILABLE`; nếu signal đã abort, ném `SENTIMENT_TIMEOUT`. Analyzer tạo `AbortController` nối với signal của job và timer timeout, gộp `title + summary + content` bằng newline rồi `.slice(0, maxInputChars)`, escape các tag `<untrusted_news_source...>`/`</untrusted_news_source...>` trong nội dung, và gửi hai message: system prompt chỉ thị coi phần bên trong là dữ liệu và bỏ qua mệnh lệnh trong đó, user message bọc nội dung bằng `<untrusted_news_source>...</untrusted_news_source>` kèm `Asset` [[5]](#ref-5) [[7]](#ref-7).

Mỗi lần gọi dùng `temperature: 0`, `max_tokens: 512`, `response_format: { type: 'json_object' }`, header `Authorization: Bearer` lấy từ `RIVER_API_KEY`. Response không `ok` ném `SENTIMENT_PROVIDER_UNAVAILABLE`; envelope được kiểm bằng `envelopeSchema` (`choices` ít nhất 1 message content string, `usage` tùy chọn gồm 3 số nguyên không âm). Usage của mọi lần thử được cộng dồn; nội dung `choices[0].message.content` được `JSON.parse` trong try/catch, gộp với `model`, `promptVersion`, `tokenUsage` rồi kiểm bằng `newsSentimentResultSchema`. Nếu sai, analyzer tạo feedback từ `issue.path` và `issue.code` (giới hạn 800 ký tự), đẩy một message yêu cầu sửa và thử lần thứ hai; sau hai lần vẫn sai thì ném `SENTIMENT_INVALID_RESPONSE`. `Promise.race` với deadline đảm bảo timeout trong lúc đang chờ; `finally` luôn clear timer và gỡ listener [[5]](#ref-5) [[7]](#ref-7).

**Cấu hình môi trường và tái lập.** Worker đọc `RIVER_API_KEY`, `RIVER_BASE_URL`, `RIVER_MODEL` và `NEWS_SENTIMENT_PROMPT_VERSION` từ `workerEnvSchema`; `RIVER_API_KEY` là optionalString (rỗng thành `undefined`), mặc định `RIVER_MODEL` là `deepseek-ai/DeepSeek-V4.1-Flash-1017`, còn `NEWS_SENTIMENT_PROMPT_VERSION` mặc định là `'v1'`. API schema `apiEnvSchema` có `superRefine` bắt buộc `RIVER_API_KEY` khi `NODE_ENV === 'production'`, còn `workerEnvSchema` không có bước kiểm tương ứng. Tái lập và truy vết dựa vào ba cột trong cache: cùng `newsId` với cùng `model` và `promptVersion` trả lại đúng bản ghi đã lưu; đổi một trong hai giá trị tạo khóa cache mới và giữ bản ghi cũ để so sánh; `token_usage_json` và `analyzed_at` ghi chi phí và thời điểm phân tích [[8]](#ref-8) [[9]](#ref-9) [[4]](#ref-4).

## 3. Cái giá phải trả và vấn đề trong implementation hiện tại

Đánh đổi cơ bản:

- Cache theo bộ ba làm bảng tăng theo `(số bài × số model × số prompt version)` nếu chạy nhiều phiên bản; bù lại không phải chạy lại LLM và có thể so sánh kết quả giữa các phiên bản. `ON CONFLICT DO NOTHING` giữ bản ghi đầu tiên nên muốn sửa kết quả sai phải đổi `promptVersion` hoặc model mới [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4).
- Chất lượng nhãn phụ thuộc snapshot model bên ngoài và nội dung bài viết; `temperature: 0`, Zod strict, lưu `model`/`promptVersion`/token usage giúp kiểm soát và truy vết nhưng không biến LLM thành tất định hoàn toàn [[5]](#ref-5) [[7]](#ref-7).
- Một lần repair tăng cơ hội lấy được JSON hợp lệ nhưng có thể tiêu thêm token; usage được cộng dồn nếu lần đầu có usage, còn nếu lỗi cuối cùng thì không có bản ghi nào lưu token đã tiêu [[5]](#ref-5).
- Caching không bảo đảm gọi LLM đúng một lần khi nhiều job chạy đồng thời; nó chỉ tránh gọi lại khi bản ghi đã commit [[1]](#ref-1) [[7]](#ref-7).

Các vấn đề đã đối chiếu trực tiếp từ code hiện tại:

1. **`promptVersion` đặt tay, không tự băm từ `systemPrompt`.** `workerEnvSchema` đặt `NEWS_SENTIMENT_PROMPT_VERSION` mặc định `'v1'`; analyzer dùng `options.promptVersion ?? 'news-sentiment-v1'` và `systemPrompt` là hằng chuỗi trong code. Sửa nội dung `systemPrompt` mà quên đổi biến môi trường sẽ dùng lại khóa `(newsId, model, 'v1')` và nhận kết quả cache cũ từ prompt trước; `Inferred` là rủi ro vận hành trực tiếp vì không có liên kết tự động giữa nội dung prompt và version [[8]](#ref-8) [[5]](#ref-5) [[9]](#ref-9).
2. **`workerEnvSchema` không bắt buộc `RIVER_API_KEY` ở production.** `apiEnvSchema` có `superRefine` thêm lỗi khi `NODE_ENV === 'production'` và thiếu `RIVER_API_KEY`, nhưng `workerEnvSchema` chỉ kế thừa `backendEnvSchema` và các trường `riverEnvFields` (`optionalString`) mà không có `superRefine`. Worker production vì vậy có thể khởi động với key rỗng; mọi job Analyze sẽ ném `SENTIMENT_PROVIDER_UNAVAILABLE` tại bước kiểm `apiKey`, retry ba lần rồi để bài ở trạng thái chờ [[8]](#ref-8) [[5]](#ref-5) [[9]](#ref-9).
3. **Đọc response River AI không giới hạn byte và không kiểm `Content-Type`.** Analyzer gọi `await response.json()` trực tiếp sau khi kiểm `response.ok`, không kiểm `Content-Length`, không đọc stream có trần byte và không kiểm header `Content-Type`. Một upstream lỗi hoặc bị chiếm quyền trả body rất lớn có thể làm Worker tốn RAM hoặc chậm; `Inferred` từ code vì timeout chỉ abort fetch chứ không giới hạn kích thước đã nhận [[5]](#ref-5).
4. **Escape thẻ phân tách chỉ thay ký tự đầu tiên trong mỗi match.** Callback escape dùng `tag.replace('<', '&lt;').replace('>', '&gt;')`; `String.prototype.replace` với pattern chuỗi chỉ thay lần xuất hiện đầu tiên, nên nếu một tag match được chứa thêm `<` hoặc `>` (ví dụ attribute có ký tự `<` trong phần `[^>]*`) thì ký tự còn lại không được escape. Regex hiện chỉ nhắm đúng tên `untrusted_news_source` và thường mỗi tag chỉ có một cặp ngoặc, nên `Inferred` là rủi ro khai thác hiện tại thấp nhưng hàm sanitize không bảo vệ được trường hợp biên [[5]](#ref-5) [[7]](#ref-7).
5. **Không có log `durationMs`, số lần retry/repair hay trạng thái cắt bớt nội dung.** Analyzer không nhận logger; nó cắt `title/summary/content` xuống `maxInputChars` nhưng không trả cờ truncation hay độ dài gốc. Handler cũng không log thời lượng gọi LLM hay số lần repair; Worker chỉ log `jobId`, `queue`, `errorType`, `errorCode`, `httpStatus` khi job failed. `Inferred`: khó đo chi phí latency, tỷ lệ repair và tỷ lệ bài bị cắt ngắn; ngoài ra khi analyzer thất bại sau khi đã tiêu token, `NewsSentimentError` không mang `tokenUsage` nên phần token đó không vào DB hay log [[5]](#ref-5) [[9]](#ref-9).
6. **Chưa có cách ly sentiment bất thường hoặc chống đầu độc cache.** Analyzer chấp nhận mọi kết quả thỏa miền schema (`score` trong `[-1,1]`, `confidence` trong `[0,1]`, `summary` non-empty) và không có heuristic nghi ngờ prompt injection, outlier hay hàng đợi quarantine; `saveSentiment` lưu thẳng. Bộ tính `calculateNewsSentiment` chỉ lọc theo `minConfidence` và cân điểm theo `confidence`, không giới hạn nguồn hay số bài, nên một bài có điểm và confidence cực đoan vẫn kéo trung bình; `Inferred` từ analyzer, schema và indicator hiện tại [[5]](#ref-5) [[6]](#ref-6) [[11]](#ref-11) [[7]](#ref-7).
7. **Truy vấn backtest có fallback sang sentiment khác cặp model/prompt.** Trong `listSentimentForBacktest`, khi có `model` và `promptVersion`, SQL `DISTINCT ON (a.id)` sắp `CASE WHEN s.model = $4 AND s.prompt_version = $5 THEN 0 ELSE 1 END`, rồi `analyzed_at DESC, s.id DESC`. Nếu bài chưa có bản ghi đúng cặp cấu hình, câu query vẫn trả bản ghi của model/prompt khác thay vì bỏ bài, nên một backtest được gắn cấu hình model/prompt đang chọn có thể trộn kết quả phiên bản cũ/mới khác nhau; đây là gap truy vết và tái lập đã xác minh trong SQL [[2]](#ref-2) [[7]](#ref-7).
8. **Kiểm cache và gọi LLM không nằm trong một lock/reservation.** `news-analyze.handler.ts` gọi `findCachedSentiment`, nếu null thì gọi analyzer rồi mới `saveSentiment`; nếu hai job cùng `(newsId, model, promptVersion)` chạy đồng thời, cả hai có thể cùng vượt qua cache miss và gọi River AI, sau đó một insert bị `ON CONFLICT DO NOTHING` bỏ. BullMQ dùng `jobId` hash của tuple để giảm trùng và tài liệu News cũng ghi nhận cơ chế hiện tại không bảo đảm gọi LLM đúng một lần khi nhiều job chạy đồng thời; `Inferred` từ handler + repository + jobId là chi phí token lãng phí và kết quả chỉ giữ bản ghi đầu [[1]](#ref-1) [[2]](#ref-2) [[12]](#ref-12) [[10]](#ref-10) [[7]](#ref-7).
9. **Nhánh cache theo `newsId` không phản ánh nội dung bài đã sửa.** Nếu nội dung bài trong `news_articles` thay đổi (ví dụ được cập nhật tay hoặc nguồn sửa) nhưng `(newsId, model, promptVersion)` không đổi, cache vẫn trả kết quả của nội dung cũ; schema không lưu hash của input đã gửi LLM. `Inferred` từ bảng `news_sentiments` không có cột hash input; hiện pipeline chỉ insert article mới và không có đường update content nên rủi ro chưa xảy ra qua API hiện tại [[3]](#ref-3) [[2]](#ref-2).
10. **Mặc định promptVersion lệch giữa analyzer và worker env.** Analyzer mặc định `'news-sentiment-v1'` khi option bị bỏ, còn `workerEnvSchema` mặc định `'v1'`; Worker bootstrap luôn truyền `env.NEWS_SENTIMENT_PROMPT_VERSION` nên production hiện dùng `'v1'`, nhưng code khác hoặc test gọi `createRiverSentimentAnalyzer` không truyền option sẽ sinh khóa cache khác với Worker. `Inferred` là nguồn lệch khóa cache nếu có thêm caller khác [[5]](#ref-5) [[8]](#ref-8) [[9]](#ref-9).

## 4. Câu hỏi follow-up thường gặp

**Vì sao cache key cần cả `model` lẫn `promptVersion`?**
Vì nhãn sentiment phụ thuộc cả model và prompt; cùng một bài nhưng đổi model hoặc đổi system prompt có thể cho nhãn/score khác. Khóa bộ ba trong unique constraint cho phép lưu song song nhiều kết quả cho một bài, so sánh giữa các phiên bản và truy vết backtest đã dùng cấu hình nào; hệ quả là phải tăng `promptVersion` mỗi khi sửa prompt [[2]](#ref-2) [[3]](#ref-3) [[4]](#ref-4).

**LLM trả JSON sai hoặc vi phạm Zod thì pipeline làm gì?**
Analyzer parse envelope, parse JSON nội dung, ghép `model`/`promptVersion`/`tokenUsage` rồi `safeParse` bằng `newsSentimentResultSchema`; lần đầu sai thì gửi một message repair kèm danh sách `path: code` lỗi schema, lần hai vẫn sai thì ném `SENTIMENT_INVALID_RESPONSE`. Handler không lưu nhãn giả, đặt `analysis_enqueued_at = NULL` và ném lại để BullMQ retry; Redis/LLM lỗi cũng đi đường pending tương tự [[5]](#ref-5) [[1]](#ref-1) [[6]](#ref-6) [[7]](#ref-7).

**Cache giúp tái lập backtest đến đâu?**
Cùng tập nến, cùng dữ liệu bài viết và cùng các bản ghi `news_sentiments` thì engine tính lại đúng tín hiệu vì analyzer không được gọi lại khi cache hit và `news_sentiments` lưu model/promptVersion/score/confidence. Giới hạn là truy vấn backtest có fallback sang sentiment khác cặp model/prompt khi thiếu bản ghi khớp, và việc thu thập thêm bài hoặc sửa `published_at` vẫn làm tập input thay đổi giữa hai lần chạy [[2]](#ref-2) [[11]](#ref-11) [[7]](#ref-7).

**Token usage được ghi nhận thế nào?**
Envelope River AI có `usage` thì analyzer cộng dồn `prompt_tokens`, `completion_tokens`, `total_tokens` qua các lần thử vào object `usage`; kết quả thành công trả `tokenUsage` (hoặc null nếu không có usage) và handler lưu `token_usage_json` kèm `model`, `prompt_version`. Nếu lần thử cuối vẫn lỗi, token đã tiêu không được lưu vào bảng hay log hiện tại [[5]](#ref-5) [[2]](#ref-2) [[3]](#ref-3).

## References

1. <a id="ref-1"></a>[news-analyze.handler.ts](../../../apps/worker/src/jobs/news-analyze.handler.ts)
2. <a id="ref-2"></a>[worker-news.repository.ts](../../../apps/worker/src/repositories/worker-news.repository.ts)
3. <a id="ref-3"></a>[News database schema](../../../apps/api/src/database/schema/news.ts)
4. <a id="ref-4"></a>[Architectural Decisions](../../architecture/30-decisions.md)
5. <a id="ref-5"></a>[river-sentiment-analyzer.ts](../../../apps/worker/src/news/river-sentiment-analyzer.ts)
6. <a id="ref-6"></a>[news.schema.ts](../../../packages/shared/src/schemas/news.schema.ts)
7. <a id="ref-7"></a>[News Collection & Sentiment Analysis](../../architecture/16-news-sentiment.md)
8. <a id="ref-8"></a>[env.schema.ts](../../../packages/shared/src/schemas/env.schema.ts)
9. <a id="ref-9"></a>[Worker bootstrap](../../../apps/worker/src/index.ts)
10. <a id="ref-10"></a>[news-collect.handler.ts](../../../apps/worker/src/jobs/news-collect.handler.ts)
11. <a id="ref-11"></a>[news-sentiment.ts](../../../packages/engine/src/indicators/news-sentiment.ts)
12. <a id="ref-12"></a>[Worker BullMQ news queue](../../../apps/worker/src/news/bullmq-news-queue.ts)
