# Components đi kèm · Bundled components

Các gói gốc `.fb2k-component` (chứa bản macOS `*.component`, universal x86_64 + arm64,
đã ký ad-hoc) để `install.sh` cài tự động cùng skin:

| Component | Phiên bản | Gói trong `components/` | Nguồn gốc |
| --- | --- | --- | --- |
| Panels UI (reborn) — `foo_ui_panels` | 1.31.0 | `foo_ui_panels_1.31.0.fb2k-component` | foobar2000.org/components (component `0597abf09404a4a10fecb28071146dca`) |
| JS Panel — `foo_js_panel` | 1.20.0 | `foo_js_panel_1.20.0.fb2k-component` | github.com/santiagorod92/foo_js_panel release v1.20.0 |

`install.sh` chỉ giải nén thư mục `mac/<tên>.component/` từ mỗi gói và đặt vào
`~/Library/foobar2000-v2/user-components/<tên>/<tên>.component/`.
Không ghi đè component đã có, trừ khi đặt `FORCE_COMPONENTS=1`.

Băm SHA-256: xem `SHA256SUMS` (cả gói `.fb2k-component` lẫn binary macOS bên trong).
