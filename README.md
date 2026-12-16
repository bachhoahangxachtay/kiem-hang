# Kiểm hàng chuyển kho

Phiên bản 16/12 · 17:05

App quét phiếu **Hóa đơn giao hàng** khi chuyển hàng từ kho công ty xuống kho online. App đọc 3 thứ trên phiếu:

- **Số HĐ VAT**: để đếm số phiếu. Mỗi số chỉ được tính một lần.
- **Mã hàng**: tra trong danh mục (635 mã) để ra đúng tên sản phẩm.
- **Số lượng**: cộng dồn theo từng mã trên tất cả các phiếu.

Đặc điểm:

- Đọc chữ ngay trên điện thoại (Tesseract.js), **không dùng AI**, **không gửi ảnh đi đâu**. Sau lần mở đầu tiên, app dùng được cả khi không có mạng.
- Ô nào app chưa chắc sẽ được **tô vàng** để bạn so với ảnh và sửa tay. Dòng không đọc được mã vẫn hiện ra để nhập tay, không bị bỏ sót.
- Dữ liệu lưu trên chính điện thoại hoặc trình duyệt đang dùng. Nút **Làm mới** xoá hết để bắt đầu lượt kiểm mới; danh mục mã hàng được giữ lại.

## Cách quét phiếu

1. Bấm **Quét phiếu**. Lần đầu, cho phép app dùng camera.
2. Canh phiếu theo 3 khung xanh:
   - **Khung 1**: ô Số HĐ VAT.
   - **Khung 2**: cột Mã hàng.
   - **Khung 3**: cột Số lượng.
3. Bấm nút chụp tròn. Quét tiếp phiếu sau. Xong thì bấm **Xong**.
4. Mở một phiếu trong tab **Phiếu** để xem **Ảnh 3 vùng sau lọc**, nếu cần kiểm tra khung đã canh đúng chưa.

Mẹo:

- Không đánh dấu tích bằng bút vào ô Số lượng **trước** khi quét.
- Chụp thẳng, đủ sáng. Nếu máy có đèn, bấm nút **Đèn** ở góc trên.
- Có thể dùng **Chọn ảnh** để đọc ảnh đã chụp sẵn.

## Đưa lên GitHub Pages (làm trên trang web github.com)

1. Đăng nhập github.com, bấm **New repository**. Đặt tên, ví dụ `kiem-hang`, chọn **Public**, rồi bấm **Create repository**.
2. Trong repo mới, bấm **uploading an existing file**. Giải nén file zip, rồi kéo **tất cả file và thư mục bên trong thư mục `kiem-hang`** vào trang:
   - các file `index.html`, `lib.js`, `catalog.js`, `sw.js`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `README.md`
   - thư mục `ocr` và thư mục `lang`
   - file `.nojekyll` (file ẩn; nếu không thấy thì có thể bỏ qua)

   Bấm **Commit changes**.
3. Vào **Settings → Pages**. Ở mục **Source** chọn **Deploy from a branch**, Branch chọn **main**, thư mục **/ (root)**, rồi bấm **Save**.
4. Đợi 1–2 phút. Link app hiện ở đầu trang Pages, có dạng `https://<tên-tài-khoản>.github.io/kiem-hang/`.

Có thể đưa lên bất kỳ dịch vụ web tĩnh nào khác (Netlify, Cloudflare Pages, máy chủ nội bộ…). Chỉ cần chép nguyên thư mục lên. Trang phải chạy qua **https** thì camera mới hoạt động.

## Chạy thử trên máy tính

Mở thẳng file `index.html` bằng cách bấm đúp **sẽ không chạy**, vì trình duyệt chặn bộ đọc chữ khi mở file trực tiếp. Phải mở qua một máy chủ web nhỏ. Ví dụ, máy có Python thì mở cửa sổ lệnh trong thư mục `kiem-hang` và gõ:

```
python -m http.server 8000
```

Rồi mở `http://localhost:8000` trên trình duyệt. Camera chạy được trên `localhost`.

## Dùng trên điện thoại

- Mở link trên Chrome (Android) hoặc Safari (iPhone).
- Lần đầu app tải khoảng 10 MB. Chờ app báo **Sẵn sàng**.
- Để mở nhanh như một app:
  - **Android/Chrome:** menu ⋮ → **Thêm vào màn hình chính**.
  - **iPhone/Safari:** nút Chia sẻ → **Thêm vào MH chính**.

## Cập nhật app

1. Tải các file mới lên đè vào repo.
2. Mỗi lần sửa `index.html`, `lib.js` hoặc file khác, đổi tên bộ nhớ đệm trong `sw.js` (ví dụ `kiem-hang-v19` → `kiem-hang-v20`) để điện thoại tải bản mới.
3. Trên điện thoại, đóng app rồi mở lại 1–2 lần, cho tới khi thấy dòng phiên bản mới ở cuối trang.

## Các file

| File | Vai trò |
|---|---|
| `index.html` | Giao diện app: quét phiếu, danh sách phiếu, bảng tổng, danh mục |
| `lib.js` | Bộ xử lý ảnh và đọc phiếu (3 vùng, đường kẻ bảng, kiểm chéo) |
| `catalog.js` | Danh mục 635 mã hàng (100001–100635) và tên sản phẩm |
| `sw.js` | Lưu app vào máy để dùng khi không có mạng |
| `ocr/` | Bộ đọc chữ Tesseract.js chạy trong trình duyệt |
| `lang/eng.js` | Dữ liệu nhận dạng chữ số và chữ in hoa |
