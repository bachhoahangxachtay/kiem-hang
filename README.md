# Kiểm hàng chuyển kho

App chụp hóa đơn giao hàng, tự đọc **số SO**, **mã hàng** và **số lượng**, rồi cộng tổng theo từng mã hàng khi chuyển hàng từ kho công ty xuống kho online.

- Đọc ảnh ngay trên điện thoại, không dùng AI, không gửi ảnh đi đâu.
- Mỗi số SO chỉ được tính một lần. Mã hàng trùng ở nhiều phiếu thì cộng dồn.
- Có nút **Làm mới** để xoá hết và bắt đầu lượt kiểm mới.
- Sau lần mở đầu tiên, app dùng được cả khi không có mạng.
- Dữ liệu lưu trên chính điện thoại hoặc trình duyệt đang dùng. Mỗi máy có một bảng tổng riêng.

## Đưa lên GitHub Pages (làm trên trang web github.com)

1. Đăng nhập github.com, bấm **New repository**. Đặt tên, ví dụ `kiem-hang`, chọn **Public**, rồi bấm **Create repository**.
2. Trong repo mới, bấm **uploading an existing file**. Giải nén file zip, rồi kéo **tất cả file và thư mục bên trong** (`index.html`, `lib.js`, `sw.js`, `manifest.webmanifest`, 2 file icon, thư mục `ocr`, thư mục `lang`, file `.nojekyll`) vào trang. Bấm **Commit changes**.
   - Nếu không thấy file `.nojekyll` (file ẩn) thì có thể bỏ qua.
3. Vào **Settings → Pages**. Ở mục **Source** chọn **Deploy from a branch**, Branch chọn **main**, thư mục **/ (root)**, rồi bấm **Save**.
4. Đợi 1–2 phút. Link app sẽ hiện ở đầu trang Pages, có dạng `https://<tên-tài-khoản>.github.io/kiem-hang/`.

## Dùng trên điện thoại

- Mở link trên Chrome (Android) hoặc Safari (iPhone).
- Chờ dòng **"Sẵn sàng chụp"** hiện ra. Lần đầu app tải khoảng 12 MB.
- Để mở nhanh như một app:
  - **Android/Chrome:** menu ⋮ → **Thêm vào màn hình chính**.
  - **iPhone/Safari:** nút Chia sẻ → **Thêm vào MH chính**.

## Cập nhật app

Tải các file mới lên đè vào repo. Khi sửa `index.html`, `lib.js` hoặc các file khác, hãy đổi tên bộ nhớ đệm trong `sw.js` (ví dụ `kiem-hang-v1` → `kiem-hang-v2`) để điện thoại tải bản mới.
