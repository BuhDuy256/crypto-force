# Mục tiêu Kiến thức và CV cho News và Sentiment

Đọc file này để biết mục tiêu kiến thức kỹ thuật, câu chuyện giá trị cho CV, các chỉ số và kết quả đo, và quyết định phạm vi của News và Sentiment.

## Định hướng câu chuyện giá trị

Market Data chứng minh năng lực xử lý I/O thời gian thực, còn Strategy, Backtest và Discovery giải quyết bài toán tính toán CPU-bound và mở rộng tìm kiếm chiến lược. News và Sentiment bổ sung cho CV góc kỹ thuật mà phần cốt lõi chưa có: **thu thập dữ liệu định kỳ đa nguồn**, **tích hợp LLM có kiểm soát chi phí và truy vết**, **cô lập lỗi dịch vụ ngoài**, và **mở rộng engine sang tín hiệu phi kỹ thuật** [[1, §14]](#ref-1) [[1, §15]](#ref-1).

Làm News ở mức cơ bản (crawl một nguồn RSS rồi gọi LLM lấy nhãn hiển thị lên danh sách) chỉ lặp lại CRUD và gọi API ngoài, ít tạo thêm sức nặng cho CV. Giá trị thực sự chỉ xuất hiện khi triển khai pipeline `Collect → Store → Analyze sentiment` gắn với tái sử dụng kết quả phân tích và đưa `NewsSentimentStrategy` vào chạy backtest cùng các chỉ báo kỹ thuật [[1, §15]](#ref-1).

## Đóng góp cho kiến thức kỹ thuật

| Trụ cột kiến thức | Bản chất kỹ thuật cần nắm vững | Cách hiện thực hóa trong News | Trạng thái |
| --- | --- | --- | --- |
| **Adapter chuẩn hóa đa nguồn (`NewsProvider`)** | Tách logic thu thập dữ liệu khỏi nguồn tin cụ thể để đổi hoặc thêm nguồn mà không ảnh hưởng các bước lưu trữ và phân tích phía sau [[1, §14]](#ref-1). | Định nghĩa interface `NewsProvider` nhận từ RSS, News API hoặc Crawler và trả về cùng schema `NewsItem` chuẩn, chống trùng theo URL hoặc nội dung trước khi lưu. | `Verified` |
| **Pipeline bất đồng bộ có lịch và tách trách nhiệm** | Tách việc crawl tin khỏi việc gọi model phân tích sentiment; không nối thẳng crawler vào model để tránh mất dữ liệu hoặc nghẽn khi model chậm/lỗi [[1]](#ref-1). | Worker chạy cron thu thập tin định kỳ, lưu tin mới vào PostgreSQL và đẩy từng job phân tích sang hàng đợi qua `SentimentAnalyzer`, hỗ trợ retry và backoff khi LLM API gặp lỗi hoặc rate limit. | `Verified` |
| **Tích hợp LLM có truy vết và tối ưu chi phí** | Bảo đảm kết quả phân tích tái lập được khi đổi prompt hoặc model, đồng thời tránh gọi lại LLM cho cùng một dữ liệu đầu vào. | Lưu kết quả `sentiment` và `score` kèm tên model và phiên bản prompt; tái sử dụng kết quả đã lưu thay vì gọi lại API ngoài. | `Verified` |
| **Cô lập lỗi dịch vụ ngoài (Fault Isolation)** | Nguồn tin bên ngoài hoặc LLM API không ổn định không được phép làm gián đoạn luồng giá thời gian thực, biểu đồ hay backtest [[1]](#ref-1). | News chạy trong worker tách biệt khỏi Express API và Market Data stream; lỗi thu thập hoặc phân tích chỉ ghi trạng thái retry trên job của News. | `Verified` |
| **Kết hợp dữ liệu định lượng và phi cấu trúc** | Đưa tín hiệu cảm xúc thị trường thành một strategy plugin tuân theo cùng contract với các chỉ báo kỹ thuật [[1, §15]](#ref-1). | Bổ sung `NewsSentimentStrategy` (ví dụ ngưỡng trung bình sentiment theo cửa sổ thời gian) để phối hợp với MA, RSI hoặc Support/Resistance trong Backtest và Search. | `Verified` |

## Các chỉ số và giá trị cho CV

Bốn chỉ số dưới đây là mục tiêu thiết kế và đã có kết quả đo trên môi trường kiểm thử; số liệu đo nằm ở mục Kết quả đo thực tế bên dưới.

| Chỉ số | Mức độ giá trị cho CV | Cách đo | Giá trị thể hiện trong CV |
| --- | --- | --- | --- |
| **Tỷ lệ tái sử dụng kết quả sentiment (Cache/Dedup Hit Rate)** | Rất cao | Đo tỷ lệ tin và phiên bản prompt tái sử dụng kết quả đã lưu mà không gọi lại LLM API khi chạy lại pipeline hoặc nạp trùng nguồn tin. | Tư duy kiểm soát chi phí và tính tái lập khi tích hợp AI vào production |
| **Chi phí thay đổi khi thêm nguồn tin mới (`NewsProvider`)** | Cao | Thêm một nguồn tin mới (RSS hoặc News API khác) và thống kê số file bị sửa ở lớp lưu trữ, sentiment service, worker và UI. | Khả năng thiết kế adapter boundary thực chất |
| **Cô lập lỗi khi nguồn tin hoặc LLM API gián đoạn** | Cao | Tiêm lỗi timeout/HTTP 500 vào `NewsProvider` và `SentimentAnalyzer`, kiểm tra tỷ lệ lỗi của API Chart, Market Data WebSocket và Backtest. | Năng lực cô lập sự cố phụ thuộc bên ngoài |
| **Khả năng phối hợp `NewsSentimentStrategy` trong Backtest** | Cao | Chạy backtest tổ hợp strategy kỹ thuật kèm `NewsSentimentStrategy` trên cùng tập dữ liệu nến và tin tức lịch sử có seed, kiểm tra tính tất định và không có look-ahead bias theo mốc `publishedAt`. | Khả năng mở rộng kiến trúc engine sang tín hiệu phi kỹ thuật |

## Kết quả đo thực tế (Measured Evidence)

Bảng dưới đây nối từng chỉ số với file evidence ghi lệnh chạy, số test đã pass và giá trị quan sát được.

| Chỉ số | Kết quả đo | Evidence |
| --- | --- | --- |
| **Chi phí thay đổi khi thêm nguồn tin mới (`NewsProvider`)** | Thêm `createRedditJsonNewsProvider` cần tạo một file production và không sửa `packages/shared`, repository, collect handler, analyze handler, sentiment analyzer, API hay Web; 2 test pass | [extensibility-provider-v1.json](../../../testing/evidence/news/extensibility-provider-v1.json) |
| **Tỷ lệ tái sử dụng kết quả sentiment (Cache/Dedup Hit Rate)** | Nạp lại 10 tin đã có: 10/10 tin bị bỏ qua (`100%`). Phân tích lại cùng `(newsId, model, promptVersion)`: 10/10 lần đọc cache (`100%`), 0 lời gọi River AI thêm | [cache-hit-and-backtest-v1.json](../../../testing/evidence/news/cache-hit-and-backtest-v1.json) |
| **Truy vết phiên bản prompt** | Đổi prompt sang `v2` tạo 10 kết quả mới và giữ 10 kết quả `v1`, tổng 20 dòng `news_sentiments` | [cache-hit-and-backtest-v1.json](../../../testing/evidence/news/cache-hit-and-backtest-v1.json) |
| **Cô lập lỗi khi nguồn tin hoặc LLM API gián đoạn** | Nguồn tin lỗi HTTP 500 hoặc timeout, River AI lỗi HTTP 429 hoặc 500 hoặc JSON sai, Redis không kết nối được: 0 lỗi 5xx ở Market Data REST, Market Data WebSocket và Backtest | [fault-isolation-v1.json](../../../testing/evidence/news/fault-isolation-v1.json) |
| **Khả năng phối hợp `NewsSentimentStrategy` trong Backtest** | Backtest composite có `news_sentiment` chạy tất định; tin có `publishedAt` sau mốc nến không đổi giao dịch trước đó; 7 test pass | [cache-hit-and-backtest-v1.json](../../../testing/evidence/news/cache-hit-and-backtest-v1.json) |

Điều kiện đo: PostgreSQL chạy bằng Docker Compose và mọi phản hồi từ nguồn tin (RSS, Reddit listing) cùng River AI đến từ local HTTP stub tất định. Không có lời gọi tới nguồn tin thật hoặc River AI thật, nên chi phí API và độ trễ của nhà cung cấp không nằm trong các số liệu này. Mỗi file evidence ghi lệnh chạy và số test đã pass để tái lập kết quả.

## Lựa chọn hạ tầng Queue và AI đã chốt

- **Queue cho News (`BullMQ` + Redis):** Product owner chốt dùng `BullMQ` + Redis riêng cho pipeline News (bọc sau port `NewsQueue`), tách biệt khỏi `pg-boss` đang phục vụ Backtest và Search. Quyết định này bổ sung kinh nghiệm vận hành Redis/BullMQ và cô lập tải/lỗi của News khỏi cơ sở dữ liệu chính.
- **Phân tích sentiment (`River AI`):** Dùng River AI (`POST /v1/chat/completions`) sau port `SentimentAnalyzer`, tái sử dụng pattern validate Zod, chống prompt injection và đánh phiên bản prompt từ `river-strategy-extractor.ts`.
- **Nguồn tin MVP (`NewsProvider`):** Cài đặt hai adapter không cần API key là `RssNewsProvider` (CoinDesk, Cointelegraph, Decrypt) và `JsonApiNewsProvider` (`https://cryptocurrency.cv/api/news`), kiểm thử tự động qua local HTTP stub.

## Giá trị ngoài chỉ số (Câu chuyện kiến trúc khi phỏng vấn)

| Chủ đề phỏng vấn | Lập luận kỹ thuật và trade-off có thể trình bày | Ghi chú |
| --- | --- | --- |
| **Vì sao tách bước Crawl và bước Analyze sentiment qua queue** | Crawl I/O và gọi LLM có độ trễ, hạn mức và tỷ lệ lỗi khác nhau; tách qua queue giúp không mất tin đã thu thập khi LLM lỗi, dễ kiểm soát concurrency theo rate limit của nhà cung cấp LLM. | Tránh thiết kế ghép thẳng `Crawler → Model` [[1]](#ref-1). |
| **Vì sao ưu tiên hoàn thiện phần lõi trước khi làm News** | Flow cốt lõi (`Market Data → Strategy → Backtest → Discovery`) giải quyết các bài toán concurrency, realtime và tính toán tất định nặng ký nhất của sản phẩm; News là module độc lập nên có thể trì hoãn mà không ảnh hưởng giá trị demo hay câu chuyện CV chính. | Chỉ mở rộng sang News khi phần lõi đã ổn định hoặc khi muốn bổ sung mảng tích hợp AI/LLM. |

## References

1. <a id="ref-1"></a>[Project Brief](../../../UCs/sources/project-brief.md)
