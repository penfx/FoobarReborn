# Nút Cập nhật: OTA trong app hoặc mở installer theo OS

Ngày: 2026-12-25. Trạng thái: đã duyệt.

## 1. Mục tiêu

Khách bấm nút **Cập nhật** ở góc dưới. Nếu bản mới là auto-update thì cập nhật trong app, không mở Terminal hay PowerShell. Nếu bản mới là update manual thì mở đúng shell theo OS, với tham số profile đã điền sẵn.

Hiện trạng:

- Số version góc dưới đã bấm được để kiểm tra OTA.
- OTA chỉ tải và ghi `index.html`. Bản mới được stage, khách vẫn phải bấm **Tải lại**.
- `version.json` chưa phân biệt auto và manual.
- Installer đã có sẵn: `install.sh` trên macOS, `install.ps1` trên Windows. Cả hai nhận thư mục profile qua `FOOBAR_DIR`. Windows còn nhận `-FoobarDir`.

Ràng buộc:

- Chỉ sửa `src/` cùng `version.json` / script phát hành khi cần, rồi build hai bản `index.html` giống hệt nhau.
- Làm trên `origin/main` mới nhất. Cây local đang lệch remote.
- Không bundle Python embed trong task này.
- Không phát hành OTA khi chưa được yêu cầu.

Ngoài phạm vi:

- Tự cài Python embed.
- Đổi kiến trúc OTA sang tải nhiều file nhị phân.
- Tự chạy installer im lặng, không hiện cửa sổ shell.

## 2. Quyết định đã chốt

| Hạng mục | Quyết định |
|---|---|
| Nút | Nút **Cập nhật** luôn hiện ở góc dưới phải, cạnh `VI \| EN` và số version |
| Auto-update | Bấm nút thì cập nhật trong app. Không mở Terminal / PowerShell |
| Manual update | Bấm nút thì mở Terminal trên macOS, PowerShell trên Windows |
| Phân loại bản mới | `version.json` có `mode`: `"auto"` hoặc `"manual"` |
| Manifest cũ không có `mode` | Coi là `"auto"` để không phá OTA HTML hiện tại |
| Tham số installer | Điền sẵn thư mục profile foobar đang dùng |
| Bản đã mới nhất | Toast báo đang ở bản mới nhất. Không mở shell |
| OTA nền | Giữ kiểm tra định kỳ. Bản `auto` vẫn được tải sẵn. Bản `manual` không áp dụng như HTML OTA |

## 3. Hành vi nút

1. Khách bấm **Cập nhật**.
2. App đọc `version.json`.
3. Nếu không có bản mới hơn: toast đang ở bản mới nhất.
4. Nếu bản mới `mode: "auto"`:
   - Tải HTML nếu chưa stage.
   - Áp dụng file đã stage.
   - Tải lại panel.
   - Không mở shell.
5. Nếu bản mới `mode: "manual"`:
   - Suy ra thư mục profile từ đường dẫn `index.html` hiện tại.
   - macOS: mở Terminal, chạy `install.sh` với `FOOBAR_DIR=<profile>`.
   - Windows: mở PowerShell, chạy `install.ps1` với `-FoobarDir <profile>` và `$env:FOOBAR_DIR=<profile>`.
   - Không tự áp dụng OTA HTML cho bản manual.

Bấm số version cũng chạy cùng luồng với nút **Cập nhật**. Không để hai nút làm hai việc khác nhau.

## 4. Manifest

`version.json` thêm trường:

```json
{
  "version": "2026.12.25.2",
  "sha256": "<html sha256>",
  "url": "https://raw.githubusercontent.com/penfx/FoobarReborn/main/webview-ui/AppleMusicVinyl/index.html",
  "notes": "...",
  "mode": "auto"
}
```

Quy tắc:

- `mode` thiếu hoặc không hợp lệ: `"auto"`.
- `mode: "manual"`: nút mở installer. `sha256` / `url` vẫn giữ để tương thích bộ đọc hiện tại, nhưng nút không dùng chúng để cập nhật trong app.
- `scripts/update-ota-manifest.sh` mặc định ghi `"mode": "auto"`. Bản cần installer phải ghi `"manual"` khi phát hành.

## 5. Mở shell

Profile lấy từ target OTA hiện có, cắt hậu tố `webview-ui/AppleMusicVinyl/index.html`. Nếu không suy ra được profile, toast lỗi và không mở shell.

macOS:

- Ghi một file `.command` tạm trong thư mục status/profile.
- Nội dung gọi `install.sh` với `FOOBAR_DIR` đã export.
- `open` file đó để Terminal hiện lên.

Windows:

- `Start-Process powershell.exe` để cửa sổ hiện lên, không dùng spawn ẩn.
- Lệnh tải `install.ps1` rồi gọi với `-FoobarDir`.
- `ExecutionPolicy Bypass`, tương thích PowerShell 5.1.

Khách nhìn thấy cửa sổ installer và tự xác nhận nếu script hỏi. App không đóng foobar2000 hộ khách.

## 6. UI

- Nút **Cập nhật** dùng cùng ngôn ngữ với `VI | EN` và version.
- Đang kiểm tra / đang tải: nút báo trạng thái, không bấm chồng.
- Bản manual: toast ngắn kiểu “Mở Terminal/PowerShell để cập nhật”.
- i18n VI/EN.
- Không che thanh player, VU, hay nút ngôn ngữ.

## 7. Kiểm thử

- Manifest `auto` + bản mới: bấm nút thì stage, apply, reload. Không spawn Terminal/PowerShell.
- Manifest `manual` + bản mới: bấm nút thì spawn đúng lệnh theo OS, có profile. Không ghi đè `index.html` bằng OTA.
- Manifest không có `mode`: xử lý như `auto`.
- Đã mới nhất: toast, không spawn.
- Không suy ra được profile khi manual: toast lỗi, không spawn.
- `node scripts/build-skin.mjs --check` và `node scripts/test-build-skin.mjs`.
- Test OTA hiện có vẫn đạt; thêm case cho `mode` và nhánh mở installer.

## 8. Rủi ro

- Cây local lệch `origin/main`. Phải mang thay đổi lên main hiện tại, không sửa bản HTML cũ.
- `shell.spawn` của foobar có thể không hiện cửa sổ nếu gọi PowerShell/Terminal trực tiếp. Phải dùng `open` / `Start-Process`.
- Đường dẫn profile có khoảng trắng. Lệnh phải quote đúng.
- OTA hiện tại của khách cũ chưa có nút mới. Nút chỉ xuất hiện sau khi họ nhận được bản HTML có tính năng này. Bản đầu tiên chứa nút vẫn phải tới máy khách bằng OTA auto hoặc cài lại.
