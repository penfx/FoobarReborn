# FoobarReborn — AppleMusicCD Liquid Glass Skin

**AppleMusicCD** là skin Liquid Glass cho **foobar2000 macOS**, chạy trên **Panels UI (reborn)** và **JS Panel** (WebView).

*AppleMusicCD is a Liquid Glass skin for foobar2000 on macOS, built on Panels UI (reborn) and JS Panel (WebView).*

## Cài đặt nhanh · Quick install

```bash
curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash
```

Chạy lại lệnh trên bất cứ lúc nào để **cập nhật** lên bản mới nhất. Bản cũ được tự động sao lưu vào `~/Library/foobar2000-v2/.backups/`.

Installer tự cài **luôn cả hai component bắt buộc** nếu máy còn thiếu: Panels UI (reborn) `foo_ui_panels` **1.31.0** và JS Panel `foo_js_panel` **1.20.0** (gói gốc nằm sẵn trong `components/`). Component đã có sẽ được giữ nguyên; muốn cài lại/ghi đè thì chạy `FORCE_COMPONENTS=1 bash install.sh` (bản cũ được sao lưu trước).

*The installer also installs both required components — Panels UI (reborn) `foo_ui_panels` 1.31.0 and JS Panel `foo_js_panel` 1.20.0 — from the bundled `components/` folder if missing, in one step. Existing components are kept unless `FORCE_COMPONENTS=1` is set (old ones are backed up first).*

*Run the same command again at any time to update. The previous installation is backed up automatically.*

Hoặc tải repo về rồi:

- Nhấp đúp **`Install.command`** trong Finder, hoặc
- Chạy `./install.sh` trong Terminal.

*Or clone the repo, then double-click `Install.command`, or run `./install.sh`.*

> **Lưu ý · Note:** nếu repo ở chế độ riêng tư (private), lệnh `curl` ở trên cần quyền truy cập. Khi đó hãy tải repo về và dùng `Install.command` hoặc `./install.sh`.

Biến môi trường · Environment variables:

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `FOOBAR_DIR` | `$HOME/Library/foobar2000-v2` | Thư mục cấu hình của foobar2000 |
| `REPO_REF` | `main` | Nhánh hoặc tag được tải khi cài qua `curl` |
| `FORCE_COMPONENTS` | `0` | Đặt `1` để cài lại/ghi đè `foo_ui_panels` và `foo_js_panel` từ `components/` |

## Yêu cầu · Requirements

- foobar2000 for Mac (đã kiểm thử với v2.26.3) — cài trước khi chạy installer
- Component **Panels UI (reborn)** — `foo_ui_panels` 1.31.0 (installer tự cài)
- Component **JS Panel** — `foo_js_panel` 1.20.0 (cần cho giao diện WebView Liquid Glass; installer tự cài)

## Sau khi cài · After installing

1. Mở hoặc khởi động lại foobar2000.
2. **Preferences → Display → Panels UI (reborn)** → chọn skin **AppleMusicCD**.
3. Nếu giao diện chưa đổi, chọn lại skin hoặc khởi động lại foobar2000.

Các file được cài vào:

```
~/Library/foobar2000-v2/AppleMusicCD/                         ← skin cho Panels UI
~/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html ← giao diện WebView
~/Library/foobar2000-v2/user-components/foo_ui_panels/foo_ui_panels.component/
~/Library/foobar2000-v2/user-components/foo_js_panel/foo_js_panel.component/
```

## Tính năng · Features

- Bố cục Liquid Glass 2 cột, kéo để đổi độ rộng; nền đổi màu theo ảnh bìa album.
- Đồng hồ VU Liquid Glass phản ứng theo âm lượng theo thời gian thực.
- Đĩa than xoay có cần kim (tonearm) chuyển động.
- Thanh tua (seekbar) với thời gian đã phát / còn lại.
- Lời bài hát đồng bộ, tự tìm trên **LRCLIB**, nút **Lưu .lrc**.
- **Archive.org**: tìm nhạc, dán link, phát trực tuyến; chọn chất lượng **Lossless / Cao / Nhẹ**.
- Phát từ bộ nhớ đệm trên máy (local-first) để không hiện hộp thoại "Processing Files"; tự buffer trước ±5 bài liền kề, có % tiến độ ngay trên nhãn định dạng; khởi động bằng bản nhẹ rồi chuyển mượt sang Lossless.
- Nút **↓ Tải về** lưu vào `~/Music/Archive.org/<Album>/`.
- **♥ Yêu thích** nằm trong dropdown playlist, đồng bộ với playlist `Yêu thích`.
- Bấm vào ca sĩ / album của bài Archive.org để mở đúng album đó.
- **Hẹn giờ tắt nhạc**: 15 phút, 30 phút, 1, 3, 5, 6 tiếng hoặc nhập số tiếng tuỳ ý.
- **Nhớ trạng thái**: lần mở sau khôi phục tab, album, hàng đợi, bài đang nghe và vị trí; bấm ▶ để phát tiếp, không tự phát.

## Cấu trúc repo · Repository layout

- `AppleMusicCD/` — skin cho Panels UI (`main.txt`, `foo_ui_panels.ini`, `js/`, `images/`, `preview.png`)
- `webview-ui/AppleMusicVinyl/index.html` — giao diện WebView (bản sao giống hệt nằm trong `AppleMusicCD/webview-ui/`)
- `components/` — gói component gốc `foo_ui_panels_1.31.0.fb2k-component`, `foo_js_panel_1.20.0.fb2k-component` (kèm `README.md`, `SHA256SUMS`)
- `install.sh` — script cài đặt / cập nhật (skin + component)
- `Install.command` — bản nhấp đúp cho macOS
- `INSTALL.txt` — hướng dẫn cài thủ công
