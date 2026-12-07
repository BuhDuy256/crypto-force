# Bằng chứng kiểm thử

Đọc file này để tìm bằng chứng thô của các lần đo và các lần chạy kiểm thử theo tính năng.

Mỗi thư mục con chứa bằng chứng của một tính năng. File `manifest.json` ghi môi trường và cấu hình của lần chạy. File `summary.json` ghi kết quả tổng hợp và các ngưỡng đã so. File `samples.jsonl` giữ từng mẫu thô. Khi một lần chạy thay thế lần trước trong cùng thư mục, báo cáo ghi rõ lần chạy bị thay thế.

| Tính năng | Thư mục | Nội dung |
| --- | --- | --- |
| Market Data | [market-data](market-data/) | Ảnh giao diện, log REST và WebSocket, preflight |
| Strategy, Backtest | [strategy-backtest](strategy-backtest/) | Thông lượng engine, cô lập API, bằng chứng mở rộng |
| Discovery | [discovery/phase-5-convergence](discovery/phase-5-convergence/) | Freshness, hội tụ điều khiển nhiều tab, phục hồi sau khi Worker dừng (QA-23, QA-24, QA-25). Retained summary ghi `passed: true` trên host local |
| Discovery | [discovery/phase-5-e2e](discovery/phase-5-e2e/) | Playwright flow từ Search tới manual Backtest, ảnh giao diện 1440x900 và 390x844, và owner/expiry trên Search API |
| Discovery | [discovery/extensibility-generator.json](discovery/extensibility-generator.json) | Bằng chứng generator thứ ba chạy qua artifact, Worker ledger và API Top-K |
| Discovery | [discovery/artifact-throughput-v1](discovery/artifact-throughput-v1/) | Thông lượng Search artifact. Bảy profile tối đa ba block vượt ngưỡng latency (QA-18). Bốn block có kết quả riêng (QA-22) |
| Discovery | [discovery/scaling-and-isolation-v1/](discovery/scaling-and-isolation-v1/) | Các attempts scaling, prefix tier 8 và gate chưa đóng. Raw evidence giữ lỗi fixture và timeout điều khiển |
| Discovery | [discovery/scaling-and-isolation-v2/](discovery/scaling-and-isolation-v2/) | Lần chạy đủ bốn tier trên cây làm việc bẩn. QA-22 và QA-08 đạt; QA-21 hỏng ở tier 8 với p95 `701.2682999999379 ms`; `queueDecision: null` |
| Discovery | [discovery/scaling-and-isolation-v3/](discovery/scaling-and-isolation-v3/) | Lần chạy đủ bốn tier tại HEAD `eef8e9d`. QA-22 và QA-08 đạt; QA-21 hỏng ở tier 8 với p95 `1365.0529999999562 ms`; QA-03 hỏng; `queueDecision: null` |
