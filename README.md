# FoobarReborn — AppleMusicCD Liquid Glass Skin

**AppleMusicCD** là skin Liquid Glass cho **foobar2000** (macOS và Windows), dùng **Panels UI (reborn)** và **JS Panel** (WebView).

![Skin AppleMusicCD với đĩa than, cần kim và hai đồng hồ VU trên nền Liquid Glass](screenshots/archive-turntable.jpg)

## Cài đặt

**Bước 1 — Chạy lệnh cài đặt**

macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.ps1 | iex
```

**Bước 2 — Bật skin:** Mở foobar2000 → **Preferences → Display → User interface module** → chọn **Panels UI (reborn)** → khởi động lại foobar2000.

![Chọn Panels UI (reborn) trong Preferences → Display → User interface module](screenshots/preferences-display-panels-ui.jpg)

> **Windows 10:** cần Microsoft Edge WebView2 Runtime (Windows 11 đã có sẵn). Nếu chưa thấy skin, mở **Preferences → Display → Panels UI (reborn)** và chọn thư mục `AppleMusicCD`.

## Tính năng

- Giao diện Liquid Glass 2 cột, kéo để đổi độ rộng; nền đổi màu theo ảnh bìa album.
- Đĩa than xoay có cần kim chuyển động; hai đồng hồ VU phản ứng theo âm lượng.
- Thanh tua và thời gian đã phát / còn lại.
- Fade âm thanh mượt khi đổi bài (mặc định bật, nút cạnh hẹn giờ tắt nhạc).
- Lời bài hát đồng bộ, tự tìm trên **LRCLIB**, lưu `.lrc`.
- **Archive.org**: tìm nhạc, dán link, phát trực tuyến, chọn chất lượng Lossless / Cao / Nhẹ.
- Phát mượt từ bộ đệm trên máy (progressive stream qua proxy Python cục bộ — nghe được sau ~1–2 giây, không cần tải full trước), tự đệm trước tối đa 5 bài song song, tự chuyển sang lossless khi tải xong.
- Tải bài Archive.org về máy.
- **Downcode & G-Drive**: nhập mã downcode.org hoặc dán trực tiếp link Google Drive / transfer.it / archive.org; đọc danh sách bài trong file `.zip` lớn trên Drive mà không cần tải hết cả file, hỗ trợ thư mục Drive công khai, nghe và tải từng bài về máy (`~/Music/Downcode/<Album>/`).
- **Lịch sử**: mục **Lịch sử** nằm trong tab **Archive.org** (Tìm kiếm | Lịch sử) và **Downcode & G-Drive** (Tải mã & Link | Lịch sử), mỗi bên lưu riêng album/từ khóa đã mở; dòng đầu **tên album** (hoặc từ khóa), dòng dưới mã/link/identifier và số bài; bấm để mở lại, tìm/lọc, xóa từng mục hoặc xóa lịch sử của tab đó.
- Tab **Playlist** mặc định mở **Tất cả** bài từ mọi playlist (bỏ trùng, ẩn bản gương `Yêu thích`), kèm thanh lọc theo nguồn: Tất cả / Yêu thích / Máy / Archive.org / Downcode.
- Hỗ trợ đa ngôn ngữ Anh / Việt (chuyển nhanh ở góc dưới bên phải cạnh version).
- Kéo-thả file/thư mục từ Finder vào playlist; xoá bài trong playlist.
- **♥ Yêu thích** trong dropdown playlist, đồng bộ playlist `Yêu thích`.
- **Playlist tùy chỉnh**: tạo, đổi tên, xóa playlist trong dropdown playlist; nút **+** “Thêm vào playlist” ở bài đang phát, danh sách bài, Archive.org và Downcode & G-Drive (từng bài hoặc cả album), có thể tạo playlist mới ngay trong bảng chọn.
- **Ghim playlist**: bấm biểu tượng ghim trên playlist trong dropdown để hiện nhanh ngay cạnh **Yêu thích** trên thanh lọc, theo thứ tự ghim; tên và số bài tự cập nhật, bỏ ghim hoặc xóa playlist sẽ tự ẩn.
- **Hẹn giờ tắt nhạc** 15 phút, 30 phút, 1/3/5/6 giờ hoặc tuỳ ý.
- Nhớ tab, album, hàng đợi, bài đang nghe và vị trí khi mở lại.
- **Tự động cập nhật OTA**: cài 1 lần duy nhất, tự kiểm tra & tải bản mới từ GitHub (bản mới được áp dụng khi bấm Tải lại hoặc ở lần mở foobar2000 tiếp theo).

> Khi phát hành bản mới, chạy `scripts/update-ota-manifest.sh` để cập nhật `version.json`. Bản đã tải sẽ được áp dụng khi bấm **Tải lại** hoặc ở lần mở foobar2000 tiếp theo (lúc đó panel có thể tự tải lại một lần do hot reload).
