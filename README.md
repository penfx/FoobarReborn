# FoobarReborn — AppleMusicCD skin

Skin **AppleMusicCD** cho foobar2000 macOS (Panels UI reborn + JS Panel / foo_js_panel), giao diện Liquid Glass với WebView.

## Cấu trúc

- `AppleMusicCD/` — thư mục skin cho Panels UI reborn (`main.txt`, `foo_ui_panels.ini`, `js/stage.js`, `images/`, `preview.png`).
  - `AppleMusicCD/webview-ui/AppleMusicVinyl/index.html` — giao diện WebView (bản chính).
- `webview-ui/AppleMusicVinyl/index.html` — bản sao giống hệt của giao diện WebView, đặt ở `<profile>/webview-ui/AppleMusicVinyl/index.html`.
- `INSTALL.txt` — hướng dẫn cài đặt.

## Cài đặt (macOS)

1. Chép `AppleMusicCD/` vào `~/Library/foobar2000-v2/foo_ui_panels/`.
2. Chép `webview-ui/AppleMusicVinyl/index.html` vào `~/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html`.
3. Preferences › Display › Panels UI (reborn) › chọn skin **AppleMusicCD**.

## Tính năng

- Giao diện Liquid Glass 2 cột, chỉnh được độ rộng; nền theo màu album.
- Đồng hồ VU analog, cần kim (tonearm), thanh tua (seekbar).
- Lời bài hát đồng bộ, tự tìm trên LRCLIB, nút Lưu .lrc.
- Archive.org: tìm kiếm, dán link, phát trực tuyến; nút ↓ Tải về lưu vào `~/Music/Archive.org/<Album>/`.
- ♥ Yêu thích: nút tim trên Player Card và từng dòng; danh sách **♥ Yêu thích** nằm trong dropdown playlist dưới tab Thư viện, đồng bộ playlist `Yêu thích`.
- Bấm vào ca sĩ / album (hoặc nhãn ARCHIVE.ORG) của bài Archive.org để mở đúng album đó.
- Hẹn giờ tắt nhạc: 15 phút, 30 phút, 1, 3, 5, 6 tiếng hoặc nhập số tiếng tuỳ ý; fade dần rồi dừng.
- Chọn chất lượng audio cho Archive.org: **Lossless** (mặc định) / **Cao** / **Nhẹ**, áp dụng cho phát, buffer trước và tải về.
- Buffer trước ±5 bài liền kề (Archive.org) vào `/tmp/amv-buffer-cache/`, tối đa 2 lượt tải song song, giữ khoảng 15 file.
- Khởi động nhanh: nếu bản chất lượng đã chọn chưa có trong bộ đệm, phát bản nhẹ trước rồi chuyển mượt sang bản chất lượng cao (micro-fade, tua về đúng vị trí) khi tải xong.
