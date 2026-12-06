# UI Conventions

Đọc file này để biết cấu trúc code React, cách gom nhóm component và các tiêu chuẩn chất lượng giao diện bắt buộc cho `apps/web`.

Quy ước này bổ sung cho [Code](code.md) và [Project Structure](project-structure.md) với tầng giao diện người dùng. Mọi quy tắc dưới đây được kiểm trong bước review diff *(review: skill `review-change`)* và kiểm chứng trên trình duyệt đối với thay đổi hành vi giao diện.

## Cấu trúc code và gom nhóm component

Component của một màn hình hoặc tính năng được tổ chức theo **trách nhiệm hiển thị và quyền sở hữu state**, không cắt máy móc 1–1 theo từng thẻ `<div>` trong HTML prototype:

- **Page container:** Điều phối dữ liệu từ TanStack Query, trạng thái URL/filter cấp trang và bố cục tổng thể. Không nhồi JSX chi tiết của nhiều card vào một file trang dài.
- **Section card anh em:** Mỗi khối chức năng độc lập (bộ lọc, danh sách, bảng tổng hợp) là một component con dùng chung primitive `Card` và `CardHeader` của `shadcn/ui` để giữ khung hiển thị đồng nhất.
- **Drawer và Dialog:** Tách thành component riêng theo ngữ cảnh mở (chi tiết mục, quản lý cấu hình), dùng primitive của `shadcn/ui` / Radix để giữ nguyên focus management và phím `Esc`.
- **Display formatter thuần:** Đặt các hàm định dạng ngày giờ, con số, nhãn trạng thái và chuyển đổi lỗi kỹ thuật sang thông điệp thân thiện vào module tiện ích thuần (ví dụ `*-display.ts`) để kiểm thử đơn vị và tránh lặp logic định dạng trong JSX.
- **Một nguồn sự thật cho state:** Không sao chép props hoặc dữ liệu TanStack Query vào `useState`. Dữ liệu suy diễn (lọc, sắp xếp, đếm, định dạng hiển thị) tính trực tiếp trong render hoặc `useMemo` khi nặng, không đồng bộ qua `useEffect` [[1]](#ref-1) [[2]](#ref-2).
- **Reset state và sự kiện đúng chỗ:** Khi cần đặt lại state khi đối tượng thay đổi, truyền prop `key` thay vì gọi `setState` trong `useEffect`. Hành động phát sinh từ tương tác người dùng (submit, mutation, điều hướng) đặt trực tiếp trong event handler; chỉ dùng `useEffect` để đồng bộ với hệ thống bên ngoài React (WebSocket, biểu đồ, DOM API) [[2]](#ref-2).
- **Composition thay cho prop drilling:** Ưu tiên truyền `children` hoặc slot component cho layout/card thay vì truyền danh sách props dài qua nhiều tầng trung gian [[1]](#ref-1).

## Tiêu chuẩn hiển thị cốt lõi

| Nhóm vấn đề | Tiêu chuẩn cần đạt |
| --- | --- |
| **Flicker & Layout shift** | Background refresh, hover hoặc đổi trang không làm bật-tắt banner đột ngột, không làm sập bảng đang hiển thị dữ liệu và không làm nhảy chiều cao vùng chứa; giữ Cumulative Layout Shift (CLS) ở mức `<= 0.1` bằng cách dành sẵn không gian cho bảng, biểu đồ và skeleton [[3]](#ref-3). Lỗi refetch nền không thay thế dữ liệu đã tải thành công. |
| **IA & phân tầng** | Không lặp hai control làm cùng một việc trên một màn hình; không trộn KPI chính với thông số kỹ thuật phụ; không ép nhiều nhóm thông tin khác nhau vào cùng một dòng. |
| **Căn lề bảng & số** | Mọi cột số dùng `tabular-nums`, `text-right` và padding khớp giữa `th` và `td`; icon sort hoặc tooltip không đẩy chữ lệch mép phải. |
| **Chiều cao & nhịp control** | Các control nằm trên cùng một hàng (input, select, button, segmented tab) có cùng chiều cao (`h-9`); khoảng cách giữa label và input đồng nhất trong cùng form. |
| **Tương phản trạng thái chọn** | Ở dark mode, trạng thái đang chọn dùng nền nổi rõ (`bg-primary text-primary-foreground`) kèm icon hoặc viền phân biệt; không dùng `bg-accent` hay `bg-primary/15` mờ. Tỷ lệ tương phản đạt tối thiểu `4.5:1` cho chữ thường, `3:1` cho chữ lớn (WCAG 2.2 SC 1.4.3) và `3:1` cho viền control, icon trạng thái, focus indicator (WCAG 2.2 SC 1.4.11) [[4]](#ref-4). |
| **Framing giữa card anh em** | Các card đứng cạnh nhau dùng cùng `Card`, `CardHeader`, padding, `rounded-xl` và `bg-card`. |
| **Không lộ code hoặc dữ liệu thô** | Không in tên biến `camelCase`, chuỗi ISO timestamp thô, UUID nội bộ (như `run.id`) hoặc `error.message` kỹ thuật trực tiếp ra giao diện. Mọi giá trị hiển thị đi qua display formatter. |
| **Không nối chuỗi động bằng dấu `·`** | Không ghép nhiều giá trị động thành một chuỗi ngăn bởi dấu `·` khiến độ dài thay đổi thất thường và xuống dòng làm rung khung chứa; tách thành các phần tử có bố cục ổn định. |

## Khả năng truy cập, tương tác và biểu mẫu

| Hạng mục | Tiêu chuẩn cần đạt |
| --- | --- |
| **Semantic HTML & Bàn phím** | Hành động dùng `<button>`, điều hướng dùng `<a>` hoặc `<Link>`; không gắn `onClick` vào `<div>` hay `<span>` thay cho nút. Mọi chức năng thao tác được hoàn toàn bằng bàn phím và không bẫy focus (WCAG 2.2 SC 2.1.1, 2.1.2); focus indicator luôn nhìn thấy và không bị che khuất bởi sticky bar hoặc overlay (SC 2.4.7, 2.4.11) [[4]](#ref-4). |
| **Kích thước vùng bấm & Nhãn icon** | Mọi phần tử tương tác đạt vùng bấm tối thiểu `24×24` CSS px hoặc có khoảng cách tương đương (WCAG 2.2 SC 2.5.8 Level AA) [[4]](#ref-4). Nút chỉ có icon bắt buộc có `aria-label` rõ nghĩa [[5]](#ref-5). |
| **Biểu mẫu & Validation** | Mỗi input gắn `<label>` tường minh; không chặn thao tác dán (`paste`). Lỗi nhập liệu hiển thị cạnh trường tương ứng và đưa focus tới lỗi đầu tiên khi submit. Nút submit khóa hoặc hiện trạng thái đang xử lý trong lúc mutation chạy để tránh gửi trùng [[5]](#ref-5). |
| **Trạng thái dữ liệu & Chuyển động** | Mọi vùng dữ liệu có đủ 4 trạng thái (đang tải, có dữ liệu, rỗng có hướng dẫn hành động, lỗi có cách thử lại) mà không làm vỡ bố cục. Animation và transition tôn trọng `prefers-reduced-motion` [[5]](#ref-5). |

## References

1. <a id="ref-1"></a>[Thinking in React](https://react.dev/learn/thinking-in-react)
2. <a id="ref-2"></a>[You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
3. <a id="ref-3"></a>[Cumulative Layout Shift (CLS)](https://web.dev/articles/cls)
4. <a id="ref-4"></a>[Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/)
5. <a id="ref-5"></a>[Web Interface Guidelines](https://interface.guide)
