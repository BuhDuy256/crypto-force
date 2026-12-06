# Open Questions

Đọc file này để biết những câu hỏi sản phẩm và kỹ thuật chưa được quyết, mức ưu tiên, việc mà mỗi câu đang chặn, và kết quả của các câu đã giải quyết.

## Quy ước

- **ID** có dạng `OQ-XXX`, tăng dần, không đổi và không tái sử dụng. Link tới một câu bằng `open-questions.md#oq-xxx`.
- **Ưu tiên:**
  - **High:** chặn engine, schema DB, kiến trúc hoặc expected value của test. Phải quyết trước khi code module đó.
  - **Medium:** chặn API hoặc flow của một module.
  - **Low:** chi tiết UI, quyết khi làm tới màn hình đó.
- **Chặn:** phần việc không thể hoàn thành khi câu hỏi chưa có câu trả lời.
- **Vòng đời:** câu Open nằm trong section theo module. Khi được quyết, nội dung chốt được ghi vào tài liệu chính hoặc ADR, còn câu hỏi chuyển xuống [Resolved & Dropped](#resolved--dropped) kèm trích dẫn tới nơi đã ghi. Câu không còn cần thiết chuyển sang Dropped kèm lý do. Không xoá câu hỏi.

## Engine & Backtest

Không có câu hỏi mở. Các câu đã chốt nằm trong [Resolved & Dropped](#resolved--dropped).

## Discovery

Không có câu hỏi mở. Các quyết định nằm trong [Resolved & Dropped](#resolved--dropped).

## Strategy library


Không có câu hỏi mở. Các câu đã chốt nằm trong [Resolved & Dropped](#resolved--dropped).

## Realtime & Market data

| ID | Câu hỏi | Điều đã biết | Chặn | Ưu tiên | Nguồn |
| --- | --- | --- | --- | --- | --- |
| <a id="oq-034"></a>OQ-034 | Cờ onboarding tính theo tài khoản hay theo thiết bị? Có Hide riêng từng bước không? | Done dựa trên cờ lưu trong trình duyệt | — | Low | [[5]](#ref-5) |
| <a id="oq-086"></a>OQ-086 | Chart theo timeframe lớn (1h, 4h, 1d) có cần chu kỳ làm mới dài hơn 5 giây không? | Vòng cập nhật định kỳ dùng một chu kỳ 5 giây cho mọi chart (MK-63), product owner duyệt ngày 2026-11-22. Chu kỳ dài hơn giảm request từ browser và lưu lượng, nhưng nến đang mở của các timeframe này vẫn đổi giá theo từng giao dịch [[16, Theo dõi cập nhật định kỳ]](#ref-16) | — | Low | [[16]](#ref-16) |

## News & Sentiment

| ID | Câu hỏi | Điều đã biết | Chặn | Ưu tiên | Nguồn |
| --- | --- | --- | --- | --- | --- |
| <a id="oq-036"></a>OQ-036 | Ngưỡng điểm cho từng nhãn Positive, Neutral, Negative là bao nhiêu? | Điểm từ −1 tới +1; điểm do LLM API tính qua `SentimentAnalyzer` [[7, Tech Stack]](#ref-7) | Sentiment Service, Sentiment strategy | High | [[8]](#ref-8) |
| <a id="oq-037"></a>OQ-037 | Sentiment 24 giờ của một coin được tổng hợp từ các bài thế nào (trung bình, có trọng số theo nguồn)? | Điều kiện strategy dùng "sentiment 24 giờ của coin" | Sentiment strategy | High | [[8]](#ref-8) |
| <a id="oq-038"></a>OQ-038 | Một bài nhắc tới nhiều coin xử lý thế nào? Sentiment áp dụng cho mọi pair của coin đó không? | Tin gắn với coin (BTC, ETH, SOL), không phải pair | Schema News, Sentiment strategy | Medium | [[8]](#ref-8) |
| <a id="oq-039"></a>OQ-039 | Crawl chạy liên tục ở nền và giữ trạng thái giữa các phiên không? | Start/Stop chỉ giữ trong trang; crawl chạy trong `apps/worker` [[7, Tech Stack]](#ref-7) | Job định kỳ trong worker | Medium | [[8]](#ref-8) |
| <a id="oq-040"></a>OQ-040 | "Refresh every" là chu kỳ crawl, hay chỉ là chu kỳ làm mới giao diện? | Có lựa chọn 1–5 phút | Job định kỳ trong worker | Medium | [[8]](#ref-8) |
| <a id="oq-041"></a>OQ-041 | Source type lọc nguồn hay là cấu hình crawl? Assets có lọc feed không? | Đổi giá trị không ảnh hưởng tới feed | News Provider | Medium | [[8]](#ref-8) |
| <a id="oq-042"></a>OQ-042 | Có cần xem tin cũ hơn 24 giờ, hoặc tìm theo từ khóa không? | Feed chỉ có 24 giờ | — | Low | [[8]](#ref-8) |
| <a id="oq-043"></a>OQ-043 | Quản lý phiên bản template extraction có thuộc phạm vi hiện tại không, hay đi cùng self-healing? | Restore và Apply có trong UI, không gắn với self-healing | — | Low | [[8]](#ref-8) |

## Auth & Settings

| ID | Câu hỏi | Điều đã biết | Chặn | Ưu tiên | Nguồn |
| --- | --- | --- | --- | --- | --- |
| <a id="oq-048"></a>OQ-048 | Có cho đổi email không? Có cần xác minh email mới không? | Ô Email sửa được nhưng không được lưu | API Settings | Medium | [[10]](#ref-10) |
| <a id="oq-049"></a>OQ-049 | Time zone ảnh hưởng tới thời gian nào: chart, tin, run, ngày "hôm nay" khi validate Backtest? "Hôm nay" tính theo time zone người dùng hay UTC? | Có lựa chọn Asia/Ho_Chi_Minh và UTC; prototype cố định "hôm nay" là 14/11/2026. Backtest đã chốt ngày "hôm nay" theo UTC [[19, Cấu hình và chạy backtest thủ công]](#ref-19) | Lưu và hiển thị thời gian, validation Backtest | Medium | [[10]](#ref-10) [[4]](#ref-4) |
| <a id="oq-050"></a>OQ-050 | Đổi password có đăng xuất các thiết bị khác không? | Chưa thể hiện | Cấu hình session | Medium | [[10]](#ref-10) |
| <a id="oq-051"></a>OQ-051 | Nếu Google là cách đăng nhập duy nhất, có chặn Disconnect hoặc yêu cầu đặt password trước không? | Chuyển trạng thái ngay, không xác nhận | Luồng tài khoản liên kết | Medium | [[10]](#ref-10) |
| <a id="oq-052"></a>OQ-052 | Xóa tài khoản có cần nhập password, có thời gian chờ hoặc cách khôi phục không? Backtest và phiên Search đang chạy xử lý ra sao? | Xóa ngay sau khi gõ DELETE | API xóa tài khoản, worker | Medium | [[10]](#ref-10) |
| <a id="oq-055"></a>OQ-055 | Research defaults áp dụng cho form Backtest mới, cho Realtime, hay cả hai? Có áp dụng lại với form đang mở không? | Có Pair, Timeframe, Capital, Fee, Slippage trong Profile nhưng Backtest không đọc | — | Low | [[10]](#ref-10) |
| <a id="oq-056"></a>OQ-056 | Undo của "Sign out thiết bị khác" có thực hiện được không, hay cần hộp thoại xác nhận trước? | Có Undo trong toast | — | Low | [[10]](#ref-10) |
| <a id="oq-057"></a>OQ-057 | Email thông báo được gửi ngay hay gộp lại? Weekly research summary gồm nội dung gì? | Có toggle email nhưng chưa có luồng gửi | — | Low | [[10]](#ref-10) |
| <a id="oq-058"></a>OQ-058 | Export data xuất những dữ liệu nào, định dạng gì, giao cho người dùng bằng cách nào? | Chỉ có toast | — | Low | [[10]](#ref-10) |
| <a id="oq-059"></a>OQ-059 | Ảnh đại diện giới hạn định dạng, dung lượng, cách crop thế nào? | Chọn được file nhưng không lưu | — | Low | [[10]](#ref-10) |

## Workspace & Public pages

| ID | Câu hỏi | Điều đã biết | Chặn | Ưu tiên | Nguồn |
| --- | --- | --- | --- | --- | --- |
| <a id="oq-060"></a>OQ-060 | Thông báo có phụ thuộc tùy chọn trong Settings › Notifications không? Có cần thông báo qua email không? | Backtest tạo thông báo khi kết thúc; Discovery tạo khi phiên kết thúc lúc màn Discovery đang mở | Notifications | Medium | [[6]](#ref-6) |
| <a id="oq-062"></a>OQ-062 | "Discovery found a better candidate" và "Extraction template updated" có thật không, và khi nào thì phát ra? | Hai thông báo này là dữ liệu cố định | — | Low | [[6]](#ref-6) |
| <a id="oq-063"></a>OQ-063 | Trang chân trang nào cần có ở bản đầu và nội dung lấy từ đâu? | Terms, Privacy Policy, Risk disclosure trỏ `#`; Documentation và System status ghi "planned"; Support và Social ghi "not configured" | — | Low | [[11]](#ref-11) |
| <a id="oq-064"></a>OQ-064 | Khách chưa đăng nhập vào URL không tồn tại thì thấy 404 hay được đưa về Landing? | Trang 404 có link vào workspace | — | Low | [[11]](#ref-11) |
| <a id="oq-065"></a>OQ-065 | "Try again" trên 404 có nên tải lại URL vừa lỗi thay vì mở Realtime không? | Nút này mở Realtime | — | Low | [[11]](#ref-11) |
| <a id="oq-075"></a>OQ-075 | Khi tải hoặc làm mới dữ liệu thất bại (Library, Runs, News feed), màn hình nào giữ dữ liệu cũ và giữ trong bao lâu? Retry chỉ do người dùng bấm, hay hệ thống tự thử lại? | Prototype có pattern hiển thị cho lỗi tải, dữ liệu cũ được giữ lại và offline, kèm nút Retry; chưa có quy tắc retry | Xử lý lỗi API ở frontend | Low | [[14]](#ref-14) |
| <a id="oq-076"></a>OQ-076 | Người dùng chọn theme sáng/tối thế nào: theo cài đặt hệ thống, tự chọn trong Settings, hay cả hai? Lựa chọn lưu theo tài khoản hay theo trình duyệt? | Prototype chỉ có theme tối và Settings không có tùy chọn theme. `apps/web` có token cho cả hai theme, mặc định là theme tối | UI chọn theme, lưu lựa chọn theme | Low | [[10]](#ref-10) |
| <a id="oq-081"></a>OQ-081 | Kết quả backtest minh họa trên Landing lấy từ đâu: số cố định ghi rõ là minh họa, hay một sample run thật do `packages/engine` chạy trên dữ liệu lịch sử Binance rồi lưu thành snapshot tĩnh để prerender? Nếu dùng sample run thật thì chọn strategy, pair, timeframe, khoảng ngày, phí và slippage nào? | Landing đang hiển thị số cố định chuyển từ prototype (ví dụ +8.42%, 61.80%, 110 of 178 trades) kèm nhãn "Example" và caption nói đây không phải kết quả đã kiểm chứng. Đề xuất sample run thật chưa được chốt | Nội dung khối Backtest result trên Landing, nhãn "Example" | Low | [[11]](#ref-11) |

## Testing

| ID | Câu hỏi | Điều đã biết | Chặn | Ưu tiên | Nguồn |
| --- | --- | --- | --- | --- | --- |
| <a id="oq-068"></a>OQ-068 | Loại test nào chạy trên mỗi commit, loại nào chạy định kỳ? | Tiêu chí vào/ra đang là Proposed | Pipeline CI | Medium | [[2]](#ref-2) [[12]](#ref-12) |

## Resolved & Dropped

| ID | Câu hỏi | Trạng thái | Kết quả | Ghi tại |
| --- | --- | --- | --- | --- |
| <a id="oq-031"></a>OQ-031 | Tín hiệu BUY/SELL trên chart được tính realtime từ rules của strategy, hay chỉ minh họa? | Resolved | Tính thật phía backend (`RealtimeSignalService` trong `apps/api` dùng `@crypto-force/engine`) trên luồng REST và WebSocket, tránh đặt logic strategy ở frontend (Project Brief §17, §27); tín hiệu trên nến đang mở mang nhãn provisional, marker lịch sử chỉ đặt trên nến đã đóng. Product owner duyệt ngày 2026-12-06 | [[21, Quyết định]](#ref-21) [[22, Endpoint Market Data]](#ref-22) |
| <a id="oq-033"></a>OQ-033 | Overlay cố định theo signal source, hay người dùng tự chọn? | Resolved | Backend tự sinh overlay theo signal source (MA fast/slow cho MA Crossover, Upper/Mid/Lower cho Bollinger Bands, Support/Resistance cho SR, MA(20) tham chiếu cho RSI/MACD/`rule_set`/Composite); frontend chỉ render series nhận được. Product owner duyệt ngày 2026-12-06 | [[21, Quyết định]](#ref-21) [[22, Endpoint Market Data]](#ref-22) |
| <a id="oq-113"></a>OQ-113 | Khi grids hoặc thứ tự block khác nhau, thế nào là candidate trùng và kết quả thiếu chỉ số được xử lý ra sao? | Resolved | Định danh theo nội dung (DI-128) và loại kết quả hỏng (DI-129). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-114"></a>OQ-114 | Grids của Search có tham số mà Builder chưa cho sửa: Save to Library có làm mất chúng không? | Resolved | Lưu bản sao nguyên định nghĩa qua form tên, không thay tham số bằng mặc định Builder (DI-102). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-115"></a>OQ-115 | Khi mọi candidate đều không giao dịch, Best so far và số vòng không cải thiện được tính ra sao? | Resolved | Chỉ candidate đủ điều kiện xếp hạng thiết lập Best so far (DI-73), candidate không giao dịch vẫn tính Evaluated (DI-95). Vòng không có cải thiện tăng bộ đếm (DI-74). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-116"></a>OQ-116 | Candidate đã lưu hoặc được chọn có bị mất khi rời Top-K, hết retention hoặc engine thay đổi không? | Resolved | Giữ định danh khi đổi hạng (DI-97), Library độc lập retention (DI-103), dữ liệu hết hạn không cho Re-test (DI-96), engine đổi có cảnh báo (DI-127). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-012"></a>OQ-012 | Search sinh candidate từ đâu: composite hiện tại trên builder, một strategy trong Library, hay toàn bộ building blocks? | Resolved | Nguồn block và Builder (DI-51–DI-57). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-013"></a>OQ-013 | Search chạy trên pair, timeframe và khoảng thời gian nào? | Resolved | Ngữ cảnh đánh giá và dữ liệu (DI-65–DI-69). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-014"></a>OQ-014 | Leaderboard thuộc từng phiên hay tích lũy? Phiên mới có xóa kết quả cũ không? Giữ bao nhiêu candidate? | Resolved | Top-K theo phiên, lịch sử và retention (DI-91–DI-101). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-015"></a>OQ-015 | Khi Pause, candidate đang backtest được chạy xong hay bị hủy và chạy lại khi Resume? | Resolved | Pause chờ phần đang đánh giá (DI-75), Stop vẫn cắt (DI-77). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-016"></a>OQ-016 | Lỗi nào làm phiên Search Failed, lỗi nào chỉ bỏ qua candidate? | Resolved | Lỗi candidate và lỗi toàn phiên (DI-109–DI-113). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-017"></a>OQ-017 | Có cho chạy nhiều phiên Search song song không? Có cần lịch sử các phiên không? | Resolved | Một phiên hoạt động mỗi tài khoản, lịch sử và concurrency (DI-80, DI-83, DI-98). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-018"></a>OQ-018 | Thông báo kết thúc phiên Search có được gửi khi người dùng đang ở màn hình khác không? | Resolved | Thông báo kết thúc theo tài khoản (DI-90). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-019"></a>OQ-019 | Có cần lưu một candidate thành composite hoặc strategy trong Library không? | Resolved | Save to Library độc lập retention (DI-102–DI-103). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-020"></a>OQ-020 | Thời gian ở trạng thái Paused có tính vào giới hạn Search time không? | Resolved | Đồng hồ chỉ loại thời gian Paused đã xác nhận (DI-76). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-100"></a>OQ-100 | Phương thức nào thuộc MVP, gồm Genetic hay không? Miền và bước tham số, tổ hợp block, weights, seed và giới hạn không gian tìm kiếm là gì? | Resolved | Random và Domain-guided, grids hữu hạn, seed và trần an toàn (DI-05, DI-54–DI-64). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-101"></a>OQ-101 | Một vòng gồm những candidate nào? Khi nào tính candidate đã đánh giá, và thế nào là cải thiện? | Resolved | Vòng logic, Evaluated và cải thiện theo Score (DI-70–DI-74). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-102"></a>OQ-102 | Khi nhiều điều kiện dừng cùng đạt, hiển thị lý do nào? Có cho vượt giới hạn do candidate đang chạy không? | Resolved | Không nhận kết quả sau dừng, liệt kê các lý do đồng thời (DI-77–DI-79). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-103"></a>OQ-103 | Start lặp, nhiều tab và lệnh Pause, Resume, Stop xung đột cho kết quả nào? | Resolved | Giới hạn phiên, lệnh lặp và xung đột (DI-80–DI-85). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-104"></a>OQ-104 | Reload, đóng trình duyệt, mất mạng, hết phiên đăng nhập và đăng nhập lại khôi phục Search ra sao? Trạng thái cũ hiển thị thế nào? | Resolved | Khôi phục, mất mạng và retry hạ tầng (DI-86–DI-88, DI-111). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-105"></a>OQ-105 | Return, Win rate và Score xếp chiều nào? Hòa điểm xử lý thế nào? Sort áp dụng trên Top-K đã giữ hay toàn bộ candidate? | Resolved | Tập Top-K và tie-break tất định (DI-91–DI-95). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-106"></a>OQ-106 | Candidate trùng, lỗi, thiếu chỉ số hoặc không còn khả dụng hiển thị thế nào? Cập nhật hạng có giữ candidate đang chọn không? | Resolved | Kết quả lỗi, hết hạn và giữ định danh (DI-95–DI-97, DI-109). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-107"></a>OQ-107 | Quyền đọc và điều khiển Search, candidate được giới hạn theo tài khoản thế nào? Sign out và xóa tài khoản xử lý phiên đang chạy ra sao? | Resolved | Cách ly và xóa tài khoản (DI-116–DI-117). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-108"></a>OQ-108 | Chốt yêu cầu bàn phím, focus, đọc trạng thái tiến độ và tooltip của Discovery thế nào? | Resolved | Bàn phím, focus, tooltip và trạng thái (DI-118–DI-120). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-109"></a>OQ-109 | Thông tin nào phải giữ để tái lập Search và candidate, gồm seed, cấu hình, dữ liệu và phiên bản đánh giá? | Resolved | Snapshot dữ liệu, phiên bản và replay (DI-106–DI-108). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-110"></a>OQ-110 | Retry giữ hay đặt lại kết quả nào? Có tự retry không, giới hạn bao nhiêu và khi nào phải dừng? | Resolved | Retry hữu hạn và phiên mới độc lập (DI-89, DI-111–DI-114). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-111"></a>OQ-111 | Re-test chuyển pair, timeframe, khoảng ngày, phí và slippage thế nào? Liên kết candidate nguồn và dữ liệu kiểm chứng độc lập hiển thị ra sao? | Resolved | Chuyển đầy đủ ngữ cảnh và cảnh báo trùng mẫu (DI-104–DI-105, DI-127). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-112"></a>OQ-112 | Search dùng giả định và dữ liệu nào để so sánh công bằng? Thiếu nến, warm-up, ít trades và rò rỉ dữ liệu tương lai xử lý thế nào? | Resolved | Cùng dữ liệu, đủ warm-up, nhân quả và loại zero-trade (DI-67–DI-69, DI-95). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-030"></a>OQ-030 | Chọn pair trong Search có mở Realtime với pair đó không? | Resolved | Pair Search độc lập, không tự đổi Realtime (DI-65). Agent chốt theo ủy quyền của product owner, 2026-12-03 | [[20]](#ref-20) |
| <a id="oq-066"></a>OQ-066 | Backtest một candidate trên bộ nến cố định được phép mất tối đa bao lâu? | Resolved | Dưới 1.000 ms ở percentile 95 cho bộ nến cố định 100.000 nến (tối thiểu 100.000 nến/giây) trong 1 worker thread không I/O (QA-18). Agent chốt theo ủy quyền của product owner, 2026-11-30 | [[17, Scalability và Performance]](#ref-17) |
| <a id="oq-067"></a>OQ-067 | Bao nhiêu client WebSocket và bao nhiêu job đồng thời là mục tiêu của load test? | Resolved | Market Data: tối thiểu 50 client WebSocket đồng thời (QA-15, duyệt ngày 2026-11-23). Backtest: 8 job backtest đồng thời (mỗi job 100.000 nến) với API HTTP p95 dưới 500 ms, event-loop lag p95 dưới 50 ms, 0 job lỗi và hoàn tất trong 15 giây (QA-19). Agent chốt theo ủy quyền của product owner, 2026-11-30 | [[17, Scalability và Performance]](#ref-17) |
| <a id="oq-027"></a>OQ-027 | Tag tự do hay chọn từ danh sách? Có giới hạn số lượng không? | Resolved | Tag tự do, bỏ khoảng trắng đầu cuối, không trùng không phân biệt hoa thường, tối đa 10 tag mỗi item và 24 ký tự mỗi tag (SE-94). Agent chốt theo ủy quyền của product owner, 2026-11-30 | [[18, Quy tắc dùng chung]](#ref-18) |
| <a id="oq-028"></a>OQ-028 | Có cho đặt tên composite ngay khi lưu không? | Resolved | Giữ tên tự sinh kèm số khi trùng khi lưu (SE-69) và đổi tên trong Library (SL-06); không thêm ô đặt tên trên Composite Builder trong MVP. Agent chốt theo ủy quyền của product owner, 2026-11-30 | [[18, Tạo và sửa composite]](#ref-18) |
| <a id="oq-001"></a>OQ-001 | Công thức Score: trọng số và cách chuẩn hóa? | Resolved | Score từ 0 đến 100 điểm, bằng 0,4 × điểm return + 0,4 × điểm drawdown + 0,2 × win rate (BT-64). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-002"></a>OQ-002 | Majority Vote khi hòa có phải luôn là HOLD? | Resolved | Tín hiệu có nhiều phiếu nhất thắng; khi từ hai tín hiệu trở lên cùng có nhiều phiếu nhất thì trả HOLD (BT-65). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-003"></a>OQ-003 | Weights có đi theo đúng danh sách block đã chọn không? Tổng weights có phải bằng 1 không? | Resolved | Mỗi block đã chọn có đúng một weight (BT-100); khi lưu, Crypto Force chuẩn hóa tổng weights bằng 1 (BT-66); ngưỡng ±0,3 cho BUY và SELL (BT-95). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-004"></a>OQ-004 | Mỗi lệnh dùng bao nhiêu vốn? Có cho mở nhiều lệnh cùng lúc không? | Resolved | Mỗi lệnh dùng toàn bộ giá trị tài khoản sau phí vào lệnh (BT-67), tối đa một lệnh mở (BT-68), tín hiệu ngược chiều đóng và đảo lệnh (BT-69), khớp ở giá mở của nến kế tiếp (BT-93). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-005"></a>OQ-005 | LONG và SHORT áp dụng cho mọi strategy, hay theo rules của từng strategy? | Resolved | Theo rules của strategy: không có rule SHORT thì chỉ LONG (BT-70); composite BUY mở LONG, SELL mở SHORT (BT-71); SHORT không tính phí vay (BT-94). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-006"></a>OQ-006 | Các lỗi khác của backtest (thiếu dữ liệu, timeout, rules không hợp lệ) hiển thị ra sao? Lỗi nào nên chặn ngay ở form? | Resolved | Nguồn dữ liệu lỗi, thiếu nến trên 5 %, quá 10 phút và rules không hợp lệ làm run Failed kèm lý do (BT-78, BT-79, BT-81, BT-97); thiếu nến ít vẫn Completed kèm ghi chú (BT-80); strategy đã lưu được kiểm rules khi lưu (SE-41, SE-42). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Cấu hình và chạy backtest thủ công]](#ref-19) [[18, Tạo và lưu strategy]](#ref-18) |
| <a id="oq-007"></a>OQ-007 | Run có 0 trade hiển thị là Completed với cảnh báo, hay một trạng thái khác? | Resolved | Completed kèm banner "No trades were opened in this period" (BT-82). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Cấu hình và chạy backtest thủ công]](#ref-19) |
| <a id="oq-008"></a>OQ-008 | Phần trăm tiến trình của run được tính theo tiêu chí nào? | Resolved | Số nến đã mô phỏng chia cho tổng số nến, không giảm (BT-83, BT-84). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Cấu hình và chạy backtest thủ công]](#ref-19) |
| <a id="oq-009"></a>OQ-009 | Nếu Cancel không thành công thì báo thế nào, và run mới có được chạy không? | Resolved | Run xong trước khi hủy giữ kết quả và run mới vẫn chạy (BT-85); hủy quá 30 giây báo lỗi, run mới không chạy (BT-86). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Xử lý xung đột run đang chạy và hủy run]](#ref-19) |
| <a id="oq-010"></a>OQ-010 | Runs được giữ bao lâu, bao nhiêu run? Có cho xóa run không? | Resolved | Khi tài khoản còn tồn tại, không tự xóa run và không cho xóa từng run (BT-87). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Xem danh sách Runs, chi tiết run và kết quả]](#ref-19) |
| <a id="oq-011"></a>OQ-011 | Có cần xuất danh sách trades ra file không? | Resolved | Không xuất file trong MVP (gap BT-61, Accepted). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Gap analysis]](#ref-19) |
| <a id="oq-021"></a>OQ-021 | Hệ thống phân tích mô tả và link ra rules thế nào? Khi không chắc chắn thì hỏi lại người dùng hay đánh dấu giả định? | Resolved | Rules chỉ dùng MA, RSI, Bollinger Bands, Support / Resistance (SE-37); giá trị không nêu được điền mặc định và mang nhãn "(assumed)", không hỏi lại (SE-38); phần không chuyển được có nhãn "Not converted" (SE-39); lưu là chấp nhận giả định (SE-52); preview chờ tối đa 60 giây (SE-40). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quy tắc dùng chung]](#ref-18) [[18, Tạo và lưu strategy]](#ref-18) |
| <a id="oq-022"></a>OQ-022 | Lỗi validation nào chặn việc lưu, lỗi nào chỉ là cảnh báo? | Resolved | Chặn lưu khi thiếu rule vào lệnh hoặc cách thoát lệnh (SE-41, SE-42); giả định "(assumed)" và thiếu stop loss chỉ là cảnh báo (SE-43). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Tạo và lưu strategy]](#ref-18) |
| <a id="oq-023"></a>OQ-023 | Người dùng có được sửa tham số của từng rule hoặc sửa JSON không? | Resolved | Không; sửa mô tả hoặc link rồi preview lại (SE-44). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quy tắc dùng chung]](#ref-18) |
| <a id="oq-024"></a>OQ-024 | Danh sách domain được hỗ trợ khi import, và cách xử lý trang cần đăng nhập hoặc có paywall? | Resolved | Không giới hạn domain (SE-45); trang cần đăng nhập, paywall hoặc không phải trang chữ báo lý do (SE-46); link tới địa chỉ không công khai bị từ chối (SE-53). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Tạo và lưu strategy]](#ref-18) |
| <a id="oq-025"></a>OQ-025 | Có cần phân biệt minor và major version (đổi logic so với chỉ đổi tham số) không? | Resolved | Không phân biệt; mỗi lần lưu khi sửa tăng patch (SE-47). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quy tắc dùng chung]](#ref-18) |
| <a id="oq-026"></a>OQ-026 | Xóa một item đang có run chạy: chặn hay cho phép, và run đó hiển thị ra sao? | Resolved | Cho phép; run chạy tiếp với bản sao cấu hình (SL-23), hộp thoại ghi item có run đang chạy (SL-24). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quản lý Strategy Library]](#ref-18) |
| <a id="oq-029"></a>OQ-029 | Sau 8 giây Undo, có cách khôi phục item đã xóa nào khác không? | Resolved | Không; sau khi toast đóng, item đã xóa không khôi phục được (SL-25). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quản lý Strategy Library]](#ref-18) |
| <a id="oq-053"></a>OQ-053 | Có cần thông báo "phiên đã hết hạn" riêng không? Dữ liệu đang nhập dở được xử lý thế nào? | Resolved | Không thêm thông báo riêng; màn chặn hiện có của Authentication giữ nguyên. Strategy Engine và Composite builder giữ dữ liệu đang nhập qua nháp: nháp được khôi phục khi cùng tài khoản đăng nhập lại (SE-48), gắn với tài khoản (SE-54), và bị xóa khi Sign out (SE-55) sau hộp thoại cảnh báo (SE-56). Các màn khác không giữ dữ liệu đang nhập khi phiên kết thúc. Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Khôi phục bản nháp và sửa strategy]](#ref-18) [[9, Phiên và Sign out]](#ref-9) |
| <a id="oq-088"></a>OQ-088 | Hai tab cùng sửa một strategy, hoặc strategy bị xóa ở tab khác trong lúc đang sửa: lưu đè, báo xung đột hay lưu thành item mới? | Resolved | Không ghi đè: item đã lưu hoặc đổi tên ở tab khác báo và cho Reload (SE-49); item đã bị xóa cho Save as new strategy (SE-50). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Khôi phục bản nháp và sửa strategy]](#ref-18) |
| <a id="oq-089"></a>OQ-089 | Lưu strategy thất bại (mất mạng, lỗi máy chủ) thì báo gì và nội dung đang nhập được giữ ra sao? | Resolved | Toast lỗi, giữ nội dung và nháp, cho lưu lại (SE-51). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Tạo và lưu strategy]](#ref-18) |
| <a id="oq-090"></a>OQ-090 | Mỗi người dùng được lưu tối đa bao nhiêu item trong Library? | Resolved | Tối đa 200 item mỗi người dùng (SL-26), báo khi đầy (SL-27). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quản lý Strategy Library]](#ref-18) |
| <a id="oq-091"></a>OQ-091 | Khi một nến chạm cả stop loss và take profit, lệnh đóng theo mức nào? Khi nến mở vượt qua stop loss, lệnh đóng ở giá mở hay giá stop? | Resolved | Xử lý giá mở vượt stop loss hoặc take profit trước, đóng ở giá mở (BT-74). Nếu lệnh vẫn mở và nến chạm cả hai mức, đóng ở stop loss (BT-73). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-092"></a>OQ-092 | Lệnh còn mở khi hết khoảng thời gian được đóng ở giá cuối kèm phí, hay báo là chưa chốt? | Resolved | Đóng ở giá đóng cửa của nến cuối, có phí và slippage, ghi "Closed at end of period" (BT-75). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-093"></a>OQ-093 | Nến khởi động của indicator (ví dụ 50 nến cho MA(50)) lấy trước ngày From, hay nằm trong khoảng và không giao dịch? | Resolved | Lấy trước ngày From và không giao dịch trong các nến đó (BT-76); không đủ nến thì bắt đầu giao dịch muộn và ghi ngày đó (BT-96); nến khởi động không tính vào giới hạn và tiến trình (BT-98). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-094"></a>OQ-094 | Mỗi run được xử lý tối đa bao nhiêu nến, và form báo gì khi khoảng thời gian quá dài với timeframe đã chọn? | Resolved | Tối đa 500.000 nến mỗi run, form báo lỗi khi vượt (BT-77). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Quy tắc dùng chung]](#ref-19) |
| <a id="oq-095"></a>OQ-095 | Backtest có cần timeframe 1d như Realtime không? | Resolved | Có; ô Timeframe gồm 1m, 5m, 15m, 1h, 4h, 1d (BT-02). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Cấu hình và chạy backtest thủ công]](#ref-19) |
| <a id="oq-096"></a>OQ-096 | Khi hai tab cùng mở một run, trạng thái ở tab kia cập nhật trong bao lâu? Reload hoặc mở lại tab hiển thị trạng thái hiện tại của run ra sao? | Resolved | Tab khác cập nhật trong 5 giây (BT-88); reload hiển thị trạng thái hiện tại, tiến trình không về 0 (BT-89). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Xem danh sách Runs, chi tiết run và kết quả]](#ref-19) |
| <a id="oq-097"></a>OQ-097 | Mở link run hoặc strategy của người dùng khác thì hiển thị gì, và có để lộ việc đối tượng tồn tại không? | Resolved | "Strategy not found" và "Run not found" giống nhau cho đối tượng của người khác và đối tượng không tồn tại (SL-28, BT-90). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[18, Quản lý Strategy Library]](#ref-18) [[19, Xem danh sách Runs, chi tiết run và kết quả]](#ref-19) |
| <a id="oq-098"></a>OQ-098 | Run có lưu phiên bản engine và khoảng dữ liệu nến đã dùng để chạy lại cho ra cùng kết quả không? | Resolved | Có; chi tiết run ghi phiên bản engine và khoảng nến (BT-91), và ghi chú khi engine đã đổi (BT-92). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Xem danh sách Runs, chi tiết run và kết quả]](#ref-19) |
| <a id="oq-099"></a>OQ-099 | Có cần so sánh song song kết quả của một run với lần chạy lại bằng version hiện tại của strategy, kèm danh sách rule đã đổi không? | Resolved | Không trong MVP; ghi chú strategy đã đổi và Run again with these settings đủ để so sánh (gap BT-60, Accepted). Agent chốt theo ủy quyền của product owner, 2026-11-28 | [[19, Gap analysis]](#ref-19) |
| <a id="oq-087"></a>OQ-087 | Giới hạn số tab Realtime nhận cập nhật trực tiếp đồng thời trên mỗi tài khoản là bao nhiêu, và tab vượt giới hạn hiển thị hành vi nào (cảnh báo và tạm dừng, chuyển sang làm mới thủ công, hay ngắt tab cũ nhất)? | Resolved | Tối đa 4 tab đồng thời mỗi tài khoản; tab vượt giới hạn nhận cảnh báo và dừng tự kết nối lại mà không ngắt các tab đang mở (MK-142). Product owner duyệt ngày 2026-11-23 | [[16, Theo dõi cập nhật trực tiếp]](#ref-16) [[15, Quyết định]](#ref-15) |
| <a id="oq-035"></a>OQ-035 | Có báo mất kết nối khi người dùng đã tạm dừng Live không? | Resolved | Giữ trạng thái tạm dừng và không hiện cảnh báo mất kết nối; kết nối lại và đồng bộ khi người dùng chọn tiếp tục (MK-108). Product owner duyệt ngày 2026-11-23 | [[16, Theo dõi cập nhật trực tiếp]](#ref-16) |
| <a id="oq-032"></a>OQ-032 | "Load 1,000 past candles" áp dụng cho một chart hay tất cả, và có giới hạn không? | Dropped | Product owner bỏ thao tác tải thêm lịch sử khỏi Realtime | [[16, Xem lịch sử thị trường]](#ref-16) |
| <a id="oq-085"></a>OQ-085 | Khi cập nhật trực tiếp thêm nến mới, chart giữ cố định 500 nến gần nhất hay số nến tăng dần? | Resolved | Giữ 500 nến gần nhất sau mỗi lần làm mới; nến cũ nhất rời chart khi có nến mới. Product owner duyệt ngày 2026-11-22. Vòng WebSocket xét lại nếu cách cập nhật khác | [[16, Theo dõi cập nhật định kỳ]](#ref-16) |
| <a id="oq-082"></a>OQ-082 | Khi chưa đủ nến cho MA(20), hiển thị thế nào? Nến đang mở có được tính vào mẫu không? | Resolved | Không vẽ điểm MA thiếu mẫu, hiển thị chưa đủ dữ liệu. MA phủ mọi nến đang hiển thị khi lịch sử đủ. Nến đang mở được tính, điểm MA của nó có nhãn giá trị tạm | [[16, Xem lịch sử thị trường]](#ref-16) |
| <a id="oq-083"></a>OQ-083 | MA và volume của sidebar theo chart nào? Volume là nến cuối hay cả vùng, dùng đơn vị base hay quote? | Resolved | Sidebar không hiển thị MA và volume. Mỗi chart hiển thị MA và volume của chính nó. Volume theo base asset | [[16, Xem lịch sử thị trường]](#ref-16) |
| <a id="oq-084"></a>OQ-084 | Lịch sử có bao gồm nến đang mở không? Người dùng phân biệt nến đang mở với nến đã đóng thế nào? | Resolved | Lịch sử gồm nến đang mở, có nhãn chữ “đang mở”. Màn hình hiển thị thời điểm dữ liệu | [[16, Xem lịch sử thị trường]](#ref-16) |
| <a id="oq-070"></a>OQ-070 | Run backtest chạy ở server hay chỉ trong trình duyệt? Run có tiếp tục sau khi Sign out không? | Resolved | Chạy ở server trong `apps/worker` qua `pg-boss`, nên run tiếp tục sau khi Sign out | [[7, Tech Stack]](#ref-7) |
| <a id="oq-071"></a>OQ-071 | Có mở bài gốc không? Có lưu toàn văn không? | Resolved | Có. Schema News gồm `content` và `url` | [[13, §14]](#ref-13) |
| <a id="oq-072"></a>OQ-072 | Khi đăng nhập trên thiết bị khác, dữ liệu nào cần đồng bộ? | Resolved | Library, Runs và Notifications lưu trong PostgreSQL nên đồng bộ theo tài khoản. Bản nháp của Strategy Engine và Composite builder vẫn lưu trong trình duyệt | [[7, Tech Stack]](#ref-7) [[3, Bản nháp]](#ref-3) |
| <a id="oq-073"></a>OQ-073 | Mọi run Completed dùng chung một bộ kết quả mẫu | Dropped | Đây là dữ liệu minh họa của prototype, không phải câu hỏi sản phẩm | [[4]](#ref-4) |
| <a id="oq-061"></a>OQ-061 | "Leave without saving?" có cần chặn link trong nội dung trang và nút Back của trình duyệt không? | Resolved | Hộp thoại chặn mọi điều hướng trong ứng dụng ra khỏi Settings; Back/Forward, đóng tab và tải lại trang dùng cảnh báo của trình duyệt | [[10, Lưu Profile]](#ref-10) [[6, Rời trang khi còn thay đổi chưa lưu]](#ref-6) |
| <a id="oq-074"></a>OQ-074 | Lỗi sai thông tin kích hoạt bằng password `wrongpass`; link reset dùng nút preview | Dropped | Đây là trigger demo của prototype, không phải yêu cầu | [[9]](#ref-9) |
| <a id="oq-044"></a>OQ-044 | Số lần thử sai, thời gian khóa và cách mở khóa? | Resolved | Giới hạn 5 lần Sign in trong 15 phút theo địa chỉ IP, không khóa theo tài khoản; hết thời gian thì tự mở khóa | [[9, Sign in]](#ref-9) |
| <a id="oq-045"></a>OQ-045 | Phiên có thời hạn bao lâu khi bật và khi tắt "Keep me signed in"? | Resolved | Bật: 7 ngày, tự gia hạn khi dùng. Tắt: kết thúc khi đóng trình duyệt | [[9, Sign in]](#ref-9) |
| <a id="oq-046"></a>OQ-046 | Google sign-in có tạo tài khoản mới nếu email chưa tồn tại không? Có cần bước Verify không? | Resolved | Có tạo tài khoản mới, không cần bước Verify | [[9, Sign in]](#ref-9) |
| <a id="oq-047"></a>OQ-047 | Link reset password có hiệu lực bao lâu và dùng được mấy lần? | Resolved | 1 giờ, dùng một lần; đặt password mới thì đăng xuất mọi phiên cũ | [[9, Reset password]](#ref-9) |
| <a id="oq-054"></a>OQ-054 | Đã đăng nhập mà mở Auth thì chuyển thẳng vào workspace hay hiện "đang đăng nhập với …"? | Resolved | Chuyển thẳng tới đích theo quy tắc chuyển tiếp | [[9, Chuyển tiếp sau khi đăng nhập]](#ref-9) |
| <a id="oq-069"></a>OQ-069 | Chốt công cụ testing nào trong danh sách Proposed? | Resolved | `Vitest` cho unit và integration test, `Playwright` cho E2E. Các công cụ còn lại vẫn là Proposed | [[7, Tech Stack]](#ref-7) [[2, Công cụ]](#ref-2) |
| <a id="oq-077"></a>OQ-077 | Continue with Google bằng email đã có tài khoản email/password thì xử lý thế nào? Nếu tài khoản đó chưa xác minh email thì sao? | Resolved | Tài khoản đã xác minh thì liên kết Google vào tài khoản đó. Chưa xác minh thì không đăng nhập, Auth báo email đã được đăng ký và gợi ý Sign in hoặc Reset password | [[9, Sign in]](#ref-9) |
| <a id="oq-078"></a>OQ-078 | Giới hạn Sign in theo ngưỡng nào, đếm lần sai hay mọi lần bấm, và tính theo IP, theo tài khoản hay cả hai? | Resolved | Dùng mặc định của Better Auth: 3 request/10 giây theo IP, đếm mọi lần bấm, không khóa theo tài khoản | [[9, Sign in]](#ref-9) [[15, Giới hạn số lần đăng nhập]](#ref-15) |
| <a id="oq-079"></a>OQ-079 | Gửi link xác minh, gửi link reset và Create account được giới hạn bao nhiêu lần? Có cần giới hạn theo email để chặn việc spam email vào hộp thư người khác không? | Resolved | Hiện tại dùng mặc định của Better Auth theo IP. Trước khi deploy public thêm giới hạn 3 email/địa chỉ/giờ, giới hạn tổng theo ngày thấp hơn quota kèm cảnh báo, và dọn tài khoản chưa xác minh sau 7 ngày | [[15, Giới hạn gửi email]](#ref-15) |
| <a id="oq-080"></a>OQ-080 | Có chốt các hành vi chỉ có trong code (nội dung lỗi, thời điểm báo lỗi, giới hạn độ dài, tải lại Check your email, mở link reset khi đang đăng nhập, lỗi server) làm requirement không? | Resolved | Chốt cả 6 hành vi; thêm Full name tối đa 100 ký tự, password 8–128 ký tự | [[9]](#ref-9) |

## References

1. <a id="ref-1"></a>[Discovery](design/prototype/docs/requirements/discovery.md)
2. <a id="ref-2"></a>[Test Strategy](testing/test-strategy.md)
3. <a id="ref-3"></a>[Strategy Engine và Strategy library](design/prototype/docs/requirements/strategy-engine.md)
4. <a id="ref-4"></a>[Backtest](design/prototype/docs/requirements/backtest.md)
5. <a id="ref-5"></a>[Realtime](design/prototype/docs/requirements/realtime.md)
6. <a id="ref-6"></a>[Workspace](design/prototype/docs/requirements/workspace.md)
7. <a id="ref-7"></a>[Project: Crypto Force](../CLAUDE.md)
8. <a id="ref-8"></a>[News](design/prototype/docs/requirements/news.md)
9. <a id="ref-9"></a>[Authentication](UCs/authentication.md)
10. <a id="ref-10"></a>[Settings](design/prototype/docs/requirements/settings.md)
11. <a id="ref-11"></a>[Public pages](design/prototype/docs/requirements/public-pages.md)
12. <a id="ref-12"></a>[CI/CD](development/cicd.md)
13. <a id="ref-13"></a>[Project Brief](UCs/sources/project-brief.md)
14. <a id="ref-14"></a>[Crypto Force UI Prototype](design/prototype/README.md)
15. <a id="ref-15"></a>[Security](architecture/23-security.md)

16. <a id="ref-16"></a>[Market Data](UCs/market-data.md)
17. <a id="ref-17"></a>[Quality Attributes](UCs/quality-attributes.md)
18. <a id="ref-18"></a>[Strategy Engine và Strategy Library](UCs/strategy-engine.md)
19. <a id="ref-19"></a>[Backtest](UCs/backtest.md)
20. <a id="ref-20"></a>[Discovery](UCs/discovery.md)
21. <a id="ref-21"></a>[Market Data & Realtime Updates](architecture/10-market-data.md)
22. <a id="ref-22"></a>[API & Realtime Communication Contracts](architecture/22-api-endpoints.md)
