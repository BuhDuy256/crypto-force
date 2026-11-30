# Strategy và Backtest: giải thích từ góc nhìn người dùng

Ngày hỏi: 2026-11-30. Nguồn: [strategy-engine.md](../../../../UCs/strategy-engine.md) và [backtest.md](../../../../UCs/backtest.md), bản draft sau Phase 1 của [strategy-backtest](../../strategy-backtest/implementation/README.md).

## Câu hỏi

Sau khi hoàn thành Phase 1 của strategy-backtest, đã có một draft về specification. Giải thích một cách "user" về tính năng Strategy và Backtest là làm gì, kèm ví dụ ở góc độ user.

## Trả lời

**Kết luận:** Strategy là "công thức giao dịch" bạn viết ra và lưu lại. Backtest là bước thử công thức đó trên giá quá khứ để xem nó sẽ lãi hay lỗ. Bạn dùng Strategy trước, rồi Backtest để kiểm tra nó, và chưa phải bỏ tiền thật. Nội dung dựa trên hai file UC draft. Chưa chạy app nên chưa kiểm chứng bằng giao diện thật.

### 1. Strategy làm gì

Một strategy là bộ quy tắc rõ ràng. Nó trả lời bốn câu hỏi:

- Khi nào vào lệnh?
- Khi nào thoát lệnh?
- Stop loss và take profit đặt ở đâu?
- Chạy trên timeframe và cặp nào?

Người dùng không phải viết code. Họ viết bằng lời hoặc dán link một bài viết về strategy. Hệ thống đọc và dựng thành rules.

**Một lần dùng điển hình:**

1. Mở **Strategy Engine** và gõ: "Mua khi RSI dưới 30 và giá chạm dải dưới Bollinger. Bán khi RSI trên 60. Stop loss 2%, take profit 4%."
2. Bấm **Preview example rules**. Hệ thống hiện bảng rules (Go long, Short, Risk, Timeframe, Pairs).
3. Chỗ nào người dùng không nói, hệ thống tự điền giá trị mặc định và gắn nhãn **(assumed)**. Ví dụ quên nói timeframe, hệ thống điền 1h và ghi "(assumed)".
4. Phần nào hệ thống không hiểu nằm ở mục **Not converted**. Ví dụ nhắc đến "MACD" mà MVP chưa hỗ trợ, người dùng biết ngay phần đó không có trong strategy.
5. Hệ thống gợi ý tên và tag. Người dùng sửa nếu muốn, rồi bấm **Save strategy**. Strategy vào **Library** ở version 1.0.0.

**Những điều cần biết:**

- Người dùng **không sửa trực tiếp** từng rule. Muốn đổi thì sửa mô tả rồi Preview lại. Mô tả là nguồn duy nhất của rules (SE-44).
- Lưu bị chặn nếu thiếu rule vào lệnh hoặc thiếu cách thoát lệnh (SE-41, SE-42). Giả định "(assumed)" hay thiếu stop loss chỉ hiện cảnh báo, không chặn lưu (SE-43).
- Thoát nửa chừng thì có bản nháp tự lưu và được khôi phục lần sau (SE-16, SE-17).
- Sửa strategy đã lưu thì version tăng 1.0.0 → 1.0.1 (SE-19).
- **Library** là kho strategy của người dùng, tối đa 200 item (SL-26). Người dùng lọc, tìm theo tên hoặc tag, đổi tên, nhân bản, xóa (có Undo 8 giây), hoặc chọn một strategy làm nguồn tín hiệu cho màn Realtime.

### 2. Backtest làm gì

Backtest trả lời câu hỏi: "Nếu năm ngoái tôi dùng đúng strategy này thì kết quả ra sao?"

**Một lần dùng điển hình:**

1. Sau khi lưu, toast hiện link **Backtest it**. Người dùng bấm vào, strategy được chọn sẵn.
2. Điền: cặp **BTCUSDT**, timeframe **1h**, từ **01/01/2025** đến **30/06/2025**, vốn **1.000 USD**, phí **0,1%**, slippage **5 bps**. Slippage là độ trượt giá khi khớp lệnh. Form báo lỗi ngay dưới từng ô nếu nhập sai, ví dụ ngày To trước ngày From.
3. Bấm **Run backtest**. Thanh tiến trình chạy, và trên header có chip "Backtest 45%".
4. Người dùng có thể sang tab khác làm việc, run vẫn chạy (BT-12). Xong thì toast hiện "Backtest #12 finished" kèm **View run**.
5. Đọc kết quả: return, drawdown (mức sụt tối đa từ đỉnh), win rate, bảng từng trade, chi phí giao dịch, chart giá có đánh dấu các lệnh, và một điểm **Score** từ 0 đến 100.

Ví dụ kết quả: "+18% sau 6 tháng nhưng drawdown −35%". Người dùng thấy lãi nhưng phải chịu sụt rất sâu, nên cân nhắc lại.

**Điểm giúp người dùng tin kết quả:**

- Card **Assumptions** ghi rõ hệ thống đã giả định gì (BT-72). Ví dụ: vốn mỗi lệnh là toàn bộ tài khoản, mỗi lúc chỉ một lệnh mở, và khi một nến chạm cả stop loss lẫn take profit thì tính là dính stop loss (cách tính bảo thủ, BT-73).
- Tín hiệu chỉ dùng dữ liệu đến hết nến đó, không "nhìn trước" tương lai (BT-48).
- Mỗi run **lưu bản sao strategy** tại lúc chạy (BT-11). Sửa strategy sau đó thì kết quả cũ không đổi, chỉ có ghi chú "strategy đã đổi" (BT-28).
- Tab **Runs** liệt kê mọi lần chạy. **Run again with these settings** chạy lại, **Copy settings** nạp cấu hình để chỉnh rồi chạy mới.

**Các tình huống thường gặp:**

- Mỗi lúc chỉ chạy được **1 backtest** (BT-18). Bấm Run khi đang có run khác thì hộp thoại hỏi có muốn hủy run cũ không.
- Run có thể **Failed**: ngày From sớm hơn ngày cặp coin được niêm yết (BT-15), thiếu dữ liệu nến quá 5% (BT-79), hoặc chạy quá 10 phút (BT-81). Mỗi lần fail đều có lý do ghi rõ.
- Strategy không mở được lệnh nào thì run vẫn Completed, kèm banner "No trades were opened in this period" (BT-82).

### 3. Hai tính năng nối với nhau

```mermaid
flowchart LR
    A[Mô tả ý tưởng] --> B[Preview rules]
    B --> C[Save vào Library]
    C --> D[Backtest trên giá quá khứ]
    D --> E{Kết quả ổn?}
    E -- Chưa --> F[Sửa mô tả, version tăng]
    F --> B
    E -- Ổn --> G[Dùng làm signal source cho Realtime]
```

### Điều chưa chắc

- Phần lớn rule trong spec do agent tự chốt theo ủy quyền của product owner, chưa kiểm trên sản phẩm. Ví dụ: 200 item, 10 phút, 500.000 nến.
- Review độc lập cuối cùng cho các rule này vẫn đang chờ kết quả tại thời điểm trả lời.
