# Python embed Windows và bản cập nhật manual

Ngày: 2026-12-25. Trạng thái: đã duyệt.

## 1. Mục tiêu

Sửa lỗi Downcode trên Windows khi máy khách không có Python 3. Bản phát hành này là `mode: "manual"`: khách bấm **Cập nhật**, app mở PowerShell, installer tải Python embeddable vào profile foobar. App hiện banner tiến trình cho đến khi xong hoặc lỗi.

Hiện trạng:

- Windows dò `py`, `python`, `python3` và một số thư mục cài đặt. Không có Python thì Downcode báo thiếu Python.
- `install.ps1` chưa cài Python.
- OTA chỉ ghi `index.html`.
- Bản `2026.12.25.3` đã có nút **Cập nhật** và `mode` auto/manual.
- Máy còn bản cũ hơn `2026.12.25.3` bỏ qua `mode`, tự OTA HTML, rồi thấy version đã mới.

Ràng buộc:

- Chỉ Windows amd64 nhận Python embed. macOS giữ `/usr/bin/python3`.
- Không commit binary Python vào repo.
- Không bundle Python cho Windows 32-bit hoặc ARM64 trong bản này.
- Sửa `src/` rồi build hai bản `index.html` giống hệt nhau.
- Phát hành OTA `manual` sau khi code xong, vì khách cần chạy lại installer.

## 2. Quyết định đã chốt

| Hạng mục | Quyết định |
|---|---|
| Runtime | Python embeddable chính thức, `3.14.11`, gói `python-3.14.11-embed-amd64.zip` |
| Nguồn tải | `https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip` |
| Toàn vẹn | SHA-256 `52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964`. Hash lệch thì dừng, không giải nén |
| Thư mục | `<profile>\amv-python\` |
| Ưu tiên resolver | Nếu `<profile>\amv-python\python.exe` chạy được thì dùng file đó trước `py` / `python` hệ thống |
| Đã có embed chạy được | Bỏ qua bước tải |
| Bản phát hành | `OTA_MODE=manual` |
| Thiếu embed trên Windows | Nút **Cập nhật** mở installer dù version đã khớp |
| UI | Banner tiến trình, không chỉ toast |

## 3. Installer Windows

`install.ps1` thêm bước cài Python embed sau khi đã biết `$FoobarDir`, trước khi kết thúc.

1. Tạo `<FoobarDir>\amv-python\` nếu chưa có.
2. Ghi `progress.json` với `step` hiện tại.
3. Nếu `python.exe` trong thư mục đó chạy được `-c "import sys"` thì ghi `step=python-ready` và sang bước skin.
4. Tải zip vào `%TEMP%`, tính SHA-256, so với hash ghim.
5. Giải nén đè vào `<FoobarDir>\amv-python\`.
6. Chạy lại `python.exe -c "import sys"`. Thất bại thì ghi `step=error` và dừng installer.
7. Tiếp tục chép skin như hiện tại, cập nhật `progress.json` theo bước.
8. Kết thúc thành công: `step=done`, `done=true`.

`progress.json`:

```json
{
  "step": "download-python",
  "done": false,
  "error": ""
}
```

`step` hợp lệ: `start`, `download-python`, `extract-python`, `python-ready`, `copy-skin`, `done`, `error`.

`install.sh` không tải Python. macOS manual update vẫn chạy installer hiện tại.

## 4. Resolver

`amvResolvePython3()` trên Windows:

1. Suy ra profile từ status root hoặc đường dẫn `index.html`.
2. Thử `<profile>\amv-python\python.exe` bằng probe hiện có.
3. Thành công thì cache kết quả đó.
4. Thất bại thì giữ nguyên thứ tự dò hiện tại.

macOS không đổi.

Thông báo thiếu Python trên Windows đổi thành hướng dẫn bấm **Cập nhật** để cài Python đi kèm. Vẫn giữ diagnostic kỹ thuật.

## 5. Nút Cập nhật

Giữ luồng `auto` / `manual` của bản trước, thêm hai nhánh:

1. Windows và thiếu embed chạy được: mở installer, kể cả khi `version.json` không mới hơn bản đang chạy.
2. Bản `manual` hoặc nhánh thiếu embed: hiện banner tiến trình, poll `progress.json` mỗi 500ms.

Đã mới nhất, không phải Windows hoặc embed đã sẵn: toast đang ở bản mới nhất, không mở shell.

Không suy ra được profile: toast lỗi, không mở shell.

OTA nền vẫn không áp HTML cho bản `manual`.

## 6. UI tiến trình

Banner riêng `#amvSetupPill`, cùng vị trí banner OTA. Không dùng chung nút Tải lại của OTA auto.

Khi bắt đầu sửa:

- Nút **Cập nhật** disabled, chữ trạng thái.
- Banner hiện bước hiện tại, VI/EN.

Map bước:

| `step` | VI |
|---|---|
| `start` | Đang mở trình cập nhật... |
| `download-python` | Đang tải Python... |
| `extract-python` | Đang giải nén Python... |
| `python-ready` | Python đã sẵn sàng |
| `copy-skin` | Đang cập nhật giao diện... |
| `done` | Cập nhật xong. Hãy tải lại panel. |
| `error` | Cập nhật thất bại |

`done`: banner giữ, có nút **Tải lại**.
`error`: banner đỏ, hiện `error`, nút **Cập nhật** bấm lại được.

Poll dừng khi `done` hoặc `error`, hoặc sau 10 phút thì báo hết thời gian chờ.

macOS manual: banner dùng `start` rồi chờ installer. Không có bước tải Python.

Startup Windows: nếu thiếu embed, banner nhắc bấm **Cập nhật**. Không tự mở PowerShell.

## 7. Kiểm thử

- `install.ps1` chứa URL zip, SHA-256, `amv-python`, `progress.json`.
- Hash helper từ chối file sai.
- Resolver Windows ưu tiên `amv-python\python.exe`.
- HTML có `#amvSetupPill` hoặc logic banner setup, `progress.json`, nhánh thiếu embed.
- `node scripts/test-ota.mjs`, `node scripts/test-windows-python-downcode.mjs`, `node scripts/build-skin.mjs --check`, `node scripts/test-build-skin.mjs`.

## 8. Rủi ro

- Máy khách chặn python.org thì installer báo lỗi trên banner.
- OTA HTML cũ có thể đưa UI mới tới máy chưa có embed. Nhánh thiếu embed phải mở installer dù version đã khớp.
- `shell.spawn` phải tiếp tục dùng `Start-Process` để PowerShell hiện cửa sổ.
- Đường dẫn profile có khoảng trắng phải được quote.
