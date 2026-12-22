# Q05 - Người mua và người bán khớp lệnh như thế nào? Sàn xác định giá giao dịch ra sao?

Đọc file này để biết điều kiện khớp lệnh giới hạn, cách Order Book và Matching Engine xác định giá khớp, hiện tượng slippage và cách giao dịch tạo ra dữ liệu Market Data cho Crypto Force.

## Tóm tắt

- **Buyer (Limit Buy)** đặt giá tối đa sẵn sàng trả; **Seller (Limit Sell)** đặt giá tối thiểu sẵn sàng nhận; hai lệnh chỉ có thể khớp khi `Buy Price >= Sell Price`.
- **Giá khớp không phải trung bình** của giá mua và giá bán: trong khớp lệnh liên tục trên HOSE, giá khớp là giá của lệnh đối ứng đang chờ trên Order Book [[1]](#ref-1).
- HOSE áp dụng nguyên tắc **Price–Time Priority** (ưu tiên giá tốt hơn trước, cùng giá thì lệnh vào trước ưu tiên trước) [[2]](#ref-2).
- Market Order lớn có thể khớp qua nhiều mức giá trên Order Book, tạo ra **slippage** (trượt giá).
- Crypto Force không tự khớp lệnh mà nhận **Kline** và **Ticker** đã được Binance tổng hợp từ các Trade [[3]](#ref-3).

## 1. Điều kiện tương thích giá giữa hai Limit Orders

| Buyer | Seller | Kết quả |
| --- | --- | --- |
| Mua ≤ 105 | Bán ≥ 100 | Có thể khớp |
| Mua ≤ 100 | Bán ≥ 105 | Không khớp (nằm chờ trên Order Book) |
| Mua ≤ 100 | Bán ≥ 100 | Có thể khớp |

Khi giá giao nhau (`Seller = 100`, `Buyer = 105`), giá khớp không mặc định là `102,5`. Theo quy tắc khớp lệnh liên tục trên HOSE, giá khớp lấy theo lệnh đối ứng đang nằm chờ [[1]](#ref-1):

| Thứ tự đặt lệnh | Giá khớp | Lý do |
| --- | ---: | --- |
| Seller bán 100 đang chờ → Buyer đặt mua ≤ 105 | **100** | Giá của lệnh bán đang chờ |
| Buyer mua 105 đang chờ → Seller đặt bán ≥ 100 | **105** | Giá của lệnh mua đang chờ |

## 2. Order Book, Price–Time Priority và Slippage

Ví dụ giả định về Order Book (Bid cao nhất là `100`, Ask thấp nhất là `101`, spread = `1`):

| Buy — Bid | Khối lượng | Sell — Ask | Khối lượng |
| ---: | ---: | ---: | ---: |
| 100 | 10 | 101 | 15 |
| 99 | 20 | 102 | 25 |
| 98 | 35 | 103 | 40 |

Ví dụ giả định về **Slippage** khi đặt Market Buy `1 BTC` trên sổ lệnh bán `95.000 (0,5 BTC)`, `95.100 (0,3 BTC)`, `95.200 (0,7 BTC)`:

```mermaid
flowchart TD
    A["Market Buy: 1 BTC"]
    B["Khớp 0,5 BTC @ 95.000"]
    C["Khớp 0,3 BTC @ 95.100"]
    D["Khớp 0,2 BTC @ 95.200"]
    E["Giá trung bình chưa phí: 95.070"]

    A --> B --> C --> D --> E
```

## 3. Continuous Matching và Periodic Call Auction

| Đặc điểm | Continuous Matching | Periodic Call Auction |
| --- | --- | --- |
| Thời điểm khớp | Ngay khi có lệnh tương thích | Tại thời điểm xác định (mở/đóng cửa) |
| Xác định giá | Theo lệnh đối ứng đang chờ (trên HOSE) [[1]](#ref-1) | Chọn mức giá tối đa hóa khối lượng khớp theo quy tắc HOSE [[1]](#ref-1) |

## 4. Từ Trade đến Market Data trong Crypto Force

```mermaid
flowchart LR
    A["Buy / Sell Orders"] --> B["Order Book"] --> C["Matching Engine"] --> D["Trades"] --> E["Market Data"] --> F["Crypto Force"]
```

Mỗi Trade ghi nhận giá, khối lượng và thời điểm; Binance tổng hợp thành **Kline** (OHLCV theo khung thời gian) và **Ticker** (giá gần nhất và biến động 24h), sau đó Backend Crypto Force chuẩn hóa để hiển thị [[3]](#ref-3).

## References

1. <a id="ref-1"></a>[Quy định giao dịch cổ phiếu — SSI](https://www.ssi.com.vn/khach-hang-ca-nhan/quy-dinh-giao-dich/quy-dinh-giao-dich-co-phieu)
2. <a id="ref-2"></a>[Quy định giao dịch của HOSE — FPTS](https://www.fpts.com.vn/ho-tro-khach-hang/giao-dich-chung-khoan/huong-dan-giao-dich-co-phieu/quy-dinh-giao-dich/quy-dinh-giao-dich-cua-hose/)
3. <a id="ref-3"></a>[Market Data & Realtime Updates](../../../architecture/10-market-data.md)
