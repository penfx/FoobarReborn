# FoobarReborn — AppleMusicCD Liquid Glass Skin

**AppleMusicCD** là skin Liquid Glass cho **foobar2000 macOS**, chạy trên **Panels UI (reborn)** và **JS Panel** (WebView).

*AppleMusicCD is a Liquid Glass skin for foobar2000 on macOS, built on Panels UI (reborn) and JS Panel (WebView).*

![FoobarReborn AppleMusicCD — đĩa than, cần kim và hai đồng hồ VU trên skin Liquid Glass đang phát album lossless từ Archive.org · AppleMusicCD vinyl turntable, tonearm and dual VU meters with an Archive.org lossless album](screenshots/archive-turntable.jpg)

## Cài đặt nhanh · Quick install

**Bước 1 · Step 1:** Chạy lệnh cài đặt · Run the install command

```bash
curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash
```

Chạy lại lệnh trên bất cứ lúc nào để **cập nhật** lên bản mới nhất. Bản cũ được tự động sao lưu vào `~/Library/foobar2000-v2/.backups/`.

Installer tự cài **luôn cả hai component bắt buộc** nếu máy còn thiếu: Panels UI (reborn) `foo_ui_panels` **1.31.0** và JS Panel `foo_js_panel` **1.20.0** (gói gốc nằm sẵn trong `components/`). Component đã có sẽ được giữ nguyên; muốn cài lại/ghi đè thì chạy `FORCE_COMPONENTS=1 bash install.sh` (bản cũ được sao lưu trước).

Installer đặt skin thẳng vào thư mục mặc định của Panels UI `~/Library/foobar2000-v2/foo_ui_panels/` (không cần chọn skin), đồng thời giữ bản cài `~/Library/foobar2000-v2/AppleMusicCD/` cho hồ sơ cũ. Với hồ sơ mới (chưa chọn User interface module) và foobar2000 đang không chạy, installer tự bật luôn Panels UI (reborn) làm giao diện — chạy một lệnh rồi mở foobar2000 là thấy skin, không cần thao tác trong Preferences.

*The installer puts the skin straight into Panels UI's default folder `~/Library/foobar2000-v2/foo_ui_panels/` and also keeps installing `~/Library/foobar2000-v2/AppleMusicCD/` for existing profiles. On a fresh profile with foobar2000 not running, it also activates Panels UI (reborn) as the User interface module — run the one command, open foobar2000, and the skin is there with no Preferences steps.*

*The installer also installs both required components — Panels UI (reborn) `foo_ui_panels` 1.31.0 and JS Panel `foo_js_panel` 1.20.0 — from the bundled `components/` folder if missing, in one step. Existing components are kept unless `FORCE_COMPONENTS=1` is set (old ones are backed up first).*

*Run the same command again at any time to update. The previous installation is backed up automatically.*

Hoặc tải repo về rồi:

- Nhấp đúp **`Install.command`** trong Finder, hoặc
- Chạy `./install.sh` trong Terminal.

*Or clone the repo, then double-click `Install.command`, or run `./install.sh`.*

> **Lưu ý · Note:** nếu repo ở chế độ riêng tư (private), lệnh `curl` ở trên cần quyền truy cập. Khi đó hãy tải repo về và dùng `Install.command` hoặc `./install.sh`.

**Bước 2 · Step 2:** Mở foobar2000 → **Preferences → Display → User interface module** → chọn **Panels UI (reborn)** → khởi động lại (restart) foobar2000.

![Bước 2: Preferences → Display → User interface module → Panels UI (reborn), rồi khởi động lại foobar2000 · Step 2: select Panels UI (reborn), then restart foobar2000](screenshots/preferences-display-panels-ui.jpg)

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

1. Mở hoặc khởi động lại foobar2000 — skin **AppleMusicCD** tự hiện.
2. Không cần chọn skin trong Preferences: installer đặt sẵn skin vào thư mục mặc định của Panels UI (`~/Library/foobar2000-v2/foo_ui_panels/`), với hồ sơ mới thì tự bật Panels UI (reborn) làm User interface module.
3. Dự phòng thôi: nếu giao diện vẫn là mặc định (hồ sơ đã chọn UI khác, hoặc foobar2000 đang chạy lúc cài nên installer không ghi `config.sqlite`), vào **Preferences → Display → User interface module** → chọn **Panels UI (reborn)** rồi khởi động lại foobar2000 (hoặc thoát hẳn foobar2000 rồi chạy lại lệnh cài). Nếu cần chọn lại skin: **Preferences → Display → Panels UI (reborn)** để trống *Skins root folder*, *Main script* = `main.txt` (tự động).
4. Nếu skin chưa cập nhật: chuột phải lên panel → **Reload**, hoặc mở lại foobar2000.

Các file được cài vào:

```
~/Library/foobar2000-v2/foo_ui_panels/                       ← skin mặc định của Panels UI (main.txt, foo_ui_panels.ini, js/, images/, preview.png, webview-ui/)
~/Library/foobar2000-v2/AppleMusicCD/                        ← bản skin cho hồ sơ cũ trỏ Skins root vào profile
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
