# Cấu hình thư mục và giới hạn dung lượng cache nhạc

Ngày: 2026-12-24. Trạng thái: đã duyệt.

## 1. Mục tiêu

Khách tự chọn thư mục lưu file cache nhạc và giới hạn dung lượng. App tự xóa cache cũ khi vượt hạn.

Hiện trạng:

- Buffer Archive.org nằm ở `/tmp/amv-buffer-cache`, trần cứng 5 GB, xóa LRU.
- Cache Downcode / Google Drive / transfer.it nằm ở `/tmp/amv-downcode-cache` hoặc `%TEMP%\amv-downcode-cache`, không có trần dung lượng.
- Cache bìa album nằm ở `%profile%/cache/amv-art-cache`.
- Skin chưa có màn Cài đặt.

Ràng buộc:

- Chỉ sửa `src/`, rồi build hai bản `index.html` giống hệt nhau.
- Không phát hành OTA khi chưa được yêu cầu.
- Làm trên `origin/main` mới nhất. Nhánh local hiện chậm hơn remote.
- Tái sử dụng hộp thoại chọn thư mục native đã có ở nhập playlist (`src/features/playlist/local-import.view.js` trên `origin/main`).

Ngoài phạm vi:

- Cache bìa album.
- Cache RAM khi phát.
- Ô nhập đường dẫn bằng tay.
- Nút xóa toàn bộ cache.

## 2. Quyết định đã chốt

| Hạng mục | Quyết định |
|---|---|
| Đối tượng cấu hình | Thư mục lưu file trên ổ đĩa, không phải RAM |
| Phạm vi cache | File nhạc: Archive.org + Downcode / Drive / transfer.it |
| Bìa album | Giữ `%profile%/cache/amv-art-cache`, không tính vào hạn nhạc |
| Bố cục đĩa | Một thư mục gốc, hai thư mục con `buffer/` và `downcode/` |
| Mặc định thư mục | `%profile%/cache/amv-music-cache` |
| Mặc định hạn | 10 GB |
| Chọn hạn | Chip 5 / 10 / 20 GB, hoặc số GB tùy chỉnh |
| Hạn tùy chỉnh | Tối thiểu 1 GB. Tối đa = chỗ trống ổ + dung lượng cache nhạc hiện có trên ổ đó |
| Đổi thư mục | Chuyển cache sang chỗ mới, rồi xóa thư mục cũ |
| Lần chạy đầu | Chuyển cache tạm cũ sang thư mục mặc định mới, rồi xóa chỗ tạm |
| Chọn thư mục | Chỉ hộp thoại native Finder / Explorer |
| Lối vào | Mục **Cài đặt** ở đáy sidebar |

## 3. Kiến trúc

Thư mục gốc do khách chọn, mặc định `%profile%/cache/amv-music-cache`:

```
amv-music-cache/
  buffer/      Archive.org
  downcode/    Downcode / Drive / transfer.it
```

Thành phần:

- **Cấu hình cache.** Lưu đường dẫn gốc và hạn theo byte. Đọc lúc mở app. Chưa có cấu hình thì dùng mặc định.
- **Bộ quản lý cache nhạc.** Tạo thư mục, đo tổng dung lượng `buffer/` + `downcode/`, chạy LRU, chuyển thư mục, chuyển cache tạm cũ.
- **Buffer Archive.org và Downcode.** Hỏi đường dẫn từ bộ quản lý. Không còn hardcode `/tmp` hay `%TEMP%` cho file nhạc.
- **Nhận diện path cache.** Nhận theo thư mục gốc đã cấu hình và hai thư mục con. Không chỉ dựa vào tên `amv-buffer-cache` / `amv-downcode-cache`.
- **Màn Cài đặt.** Panel Cache nhạc, mở từ đáy sidebar.

Cấu hình lưu cùng cơ chế preference hiện có của skin (`localStorage`). Đường dẫn gốc là path tuyệt đối đã resolve, không lưu chuỗi `%profile%` hay `%TEMP%`.

## 4. Giao diện Cài đặt

Đáy sidebar có mục **Cài đặt**, cạnh VI/EN và version. Mở panel Cache nhạc.

Nội dung panel, theo thứ tự:

1. Tiêu đề: Cache nhạc.
2. Mô tả chức năng: Cache nhạc lưu bài đã tải để lần sau phát nhanh hơn, không tải lại. File nằm trên ổ đĩa máy bạn.
3. Vì sao cần cấu hình: Mặc định cache ở thư mục hồ sơ người dùng, tối đa 10 GB. Ổ hệ thống đầy thì nên chuyển sang ổ khác. Máy ít chỗ thì hạ giới hạn; nghe nhiều album lossless thì nâng lên.
4. Cơ chế tự xóa: Khi tổng file trong `buffer` + `downcode` vượt giới hạn, app xóa bài lâu không nghe nhất trước, cho đến khi dưới hạn. Bài đang phát và bài đang tải được giữ. File đã xóa sẽ tải lại khi nghe lại.
5. Đường dẫn thư mục gốc, chỉ đọc.
6. Nút **Chọn thư mục…** mở Finder / Explorer.
7. Dung lượng đang dùng / giới hạn, ví dụ `3.2 / 10 GB`.
8. Chip nhanh: **5 GB**, **10 GB**, **20 GB**. Chip đang chọn được đánh dấu.
9. Ô nhập GB tùy chỉnh và nút **Áp dụng**.
10. Nút **Mặc định**: đưa thư mục về `%profile%/cache/amv-music-cache` và hạn về 10 GB. Đổi thư mục mặc định vẫn chạy luồng chuyển file ở mục 5.

Chữ Việt / Anh theo ngôn ngữ skin. Không có ô gõ đường dẫn tay.

## 5. Luồng

### 5.1 Mở app

1. Đọc cấu hình. Chưa có thì dùng `%profile%/cache/amv-music-cache` và 10 GB.
2. Resolve `%profile%` thành path thật. Tạo gốc, `buffer/`, `downcode/` nếu chưa có.
3. Nếu còn cache tạm cũ ở `/tmp/amv-buffer-cache`, `/tmp/amv-downcode-cache`, hoặc `%TEMP%\amv-downcode-cache`: chuyển vào thư mục con tương ứng, cập nhật path trong playlist và hàng đợi, rồi xóa chỗ tạm khi đã chuyển hết.
4. Đo tổng dung lượng. Vượt hạn thì chạy LRU.

Nếu khách đã chọn thư mục khác mặc định, cache tạm cũ vẫn chuyển vào thư mục đang cấu hình, không tạo thêm bản ở mặc định.

Nếu ổ mặc định còn trống ít hơn 10 GB, vẫn dùng thư mục mặc định. Hạn giữ 10 GB; LRU chạy khi cache vượt hạn. Không chặn mở app vì ổ gần đầy.

### 5.2 Đổi thư mục

1. Khách bấm **Chọn thư mục…**. Hủy hộp thoại thì không đổi gì.
2. Từ chối nếu trùng thư mục hiện tại, không ghi được, hoặc chỗ trống nhỏ hơn 1 GB. Chỗ trống ở đây là dung lượng còn ghi được trên ổ đích, chưa tính cache sẽ chuyển sang.
3. Tạm dừng nhận tải cache mới.
4. Chuyển `buffer/` và `downcode/` sang gốc mới. File đang phát hoặc đang tải: đợi phát/tải xong rồi mới chuyển file đó. Không cắt bài đang nghe.
5. Cập nhật path đã lưu trong map cache, playlist, hàng đợi.
6. Chỉ khi chuyển xong mới xóa gốc cũ và lưu cấu hình mới.
7. Nếu gốc mới đã vượt hạn: chạy LRU.
8. Mở lại tải cache.

Nút **Mặc định** dùng cùng luồng này khi thư mục hiện tại khác mặc định.

### 5.3 Đổi giới hạn

1. Chip 5 / 10 / 20 GB lưu ngay nếu hạn không vượt trần: chỗ trống ổ + dung lượng cache nhạc hiện có trên ổ đó.
2. Số tùy chỉnh chỉ lưu khi bấm **Áp dụng** và nằm trong khoảng 1 GB đến trần đó.
3. Nếu dung lượng đang dùng vượt hạn mới: chạy LRU ngay.
4. Cập nhật dòng dung lượng trên panel.

### 5.4 LRU chung

- Cộng dung lượng file trong `buffer/` và `downcode/`. Không tính bìa album.
- Giữ: bài đang phát, bài đang tải, lô prefetch đang mở, file trong cửa sổ buffer hiện tại.
- Xóa file lâu không dùng nhất trước, không phân biệt Archive.org hay Downcode, đến khi tổng dưới hạn.
- Trước khi xóa file, playlist đang trỏ file đó được đưa về URL gốc nếu còn phát online được. Không xóa hàng đang phát.
- File `.part` / `.pid` / `.abort` cũ hơn 1 giờ vẫn bị dọn như hiện tại, trong đúng thư mục con.

## 6. Xử lý lỗi

- Không ghi được thư mục mới: giữ thư mục cũ, báo lỗi, không chuyển file.
- Chỗ trống ổ mới nhỏ hơn 1 GB: từ chối, báo dung lượng trống.
- Chuyển file giữa chừng thất bại: giữ cấu hình cũ; không xóa gốc cũ; lần mở sau hoặc lần thử lại chuyển nốt phần còn thiếu.
- Ổ cache biến mất, ví dụ rút ổ ngoài: báo cache không dùng được; phát online nếu nguồn còn URL; giữ cấu hình.
- Số GB trống, nhỏ hơn 1, hoặc lớn hơn trần (chỗ trống ổ + dung lượng cache nhạc hiện có trên ổ đó): không lưu, hiện lỗi dưới ô nhập. Chip 5 / 10 / 20 GB cũng bị từ chối nếu vượt trần.
- LRU không đủ file để xóa vì mọi file còn lại đang được giữ: tạm vượt hạn; dọn lại khi các file đó không còn bị giữ.
- Hủy hộp thoại chọn thư mục: không đổi gì.
- Cache tạm cũ chuyển một phần: lần mở sau chuyển nốt; không xóa chỗ tạm khi chưa chuyển hết.

Thông báo lỗi dùng toast hoặc dòng lỗi trên panel Cài đặt, theo ngôn ngữ skin.

## 7. Kiểm thử

- Mặc định tạo `%profile%/cache/amv-music-cache` với `buffer/` và `downcode/`, hạn 10 GB.
- Chip 5 / 10 / 20 GB và số tùy chỉnh đổi hạn. Từ chối số nhỏ hơn 1 GB và số lớn hơn trần đã định ở mục 2.
- Vượt hạn: LRU xóa trên cả hai thư mục con. Không xóa bài đang phát hoặc đang tải.
- Đổi thư mục: file sang gốc mới, playlist và hàng đợi cập nhật path, gốc cũ bị xóa.
- Lần đầu: cache `/tmp` và `%TEMP%` được chuyển, chỗ tạm bị xóa sau khi chuyển hết.
- Lỗi ghi, ổ mất, chuyển dở: giữ cấu hình cũ, không mất file.
- Bìa album vẫn ở `%profile%/cache/amv-art-cache`, không tính vào hạn nhạc.
- Panel Cài đặt hiện đủ mô tả chức năng, lý do cấu hình, và cơ chế tự xóa.
- Chọn thư mục chỉ qua hộp thoại native.
- Build: `node scripts/build-skin.mjs`, `node scripts/build-skin.mjs --check`, `node scripts/test-build-skin.mjs`.
- File `.js` / `.css` mới phải có trong `src/build.manifest.json`.

## 8. Không làm trong đợt này

- Cấu hình cache bìa album.
- Giới hạn riêng cho Archive.org và Downcode.
- Xóa cache thủ công.
- Đồng bộ cấu hình cache qua OTA hay nhiều máy.
