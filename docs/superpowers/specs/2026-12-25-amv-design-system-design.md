# Design system AppleMusicVinyl (token-only)

Ngày: 2026-12-25. Trạng thái: đã duyệt miệng (token-only, giữ look hiện tại, tái sử dụng component, không làm bể UI / không để UI đè nhau, padding-margin và layout theo design system). Chờ xem lại file này trước khi viết plan.

## 1. Mục tiêu

Trích design system từ UI hiện tại. CSS dùng token. Agent luôn tái sử dụng component/class đã có. Padding, margin, gap theo token space. Layout theo flow/constraint đang có của skin. Không làm bể UI, không để khối đè nhau. Không đổi phong cách Liquid Glass, không gộp component trùng, không restyle.

Ràng buộc chung:

- Chỉ sửa `src/` (cộng docs, rule, test). Không sửa tay `index.html`. Hai bản build phải giống hệt nhau.
- Mọi file `.js` / `.css` mới dưới `src/` phải có trong `src/build.manifest.json`.
- Không phát hành OTA. Không commit trừ khi người dùng yêu cầu.
- Token hoá không được đổi layout computed: cùng padding/margin/gap/kích thước/vị trí như trước khi map token.

## 2. Hiện trạng

- `src/core/base.css` đã có `--accent`, `--accent2`, `--accent-rgb`, `--c1/2/3`, `--amv-space-1..5`, `--amv-radius-s|m|l`, `--amv-font-xs|s|m|l`, `--amv-glass-border`. Các token space/radius/font gần như chưa được CSS dùng.
- 14 file CSS còn ~1000 giá trị màu cứng. Cỡ chữ lẻ (`10.5px`, `12.5px`) và bo góc (`7/8/9/11/12/18/20/22/26`) là giá trị đang hiện trên UI.
- `preamble.view.js` ghi đè `--accent`, `--accent2`, `--accent-rgb` theo màu bìa. Phải giữ tên biến này.

## 3. Token

File mới: `src/core/tokens.css`. Đứng **đầu** mảng `css` trong manifest, trước `src/core/base.css`.

Ba lớp, chỉ trong `:root`:

1. Primitive: giá trị thô đang dùng (canvas, chữ, bước alpha trắng/đen, màu trạng thái, space, type, radius, duration).
2. Semantic: vai trò (`--amv-bg`, `--amv-fg`, `--amv-fg-muted`, `--amv-fill`, `--amv-border`, `--amv-danger`, `--amv-ok`, công thức glass).
3. Component: hàng đang phát, ô tìm, pill, menu, toast, thẻ Đang phát. Trỏ về semantic.

Giữ nguyên tên runtime: `--accent`, `--accent2`, `--accent-rgb`, `--c1`, `--c2`, `--c3`, `--bgc1`, `--bgc2`, `--bgc3`, `--buf-pct`, `--amv-sheet-dur`, `--amv-sheet-ease`, `--np-queue-w`.

Alias: `--amv-accent: var(--accent);` `--amv-accent-2: var(--accent2);` `--amv-accent-rgb: var(--accent-rgb);`.

Mở rộng scale cho đúng giá trị đang hiện, không làm tròn:

- Space: giữ `--amv-space-1..5` (`4/8/12/16/24`). Thêm `--amv-space-0: 0`, `--amv-space-05: 2px`, `--amv-space-15: 6px`, `--amv-space-25: 10px`, `--amv-space-35: 14px`. Mọi px khác đang xuất hiện trong `padding` / `margin` / `gap` (ví dụ `3/5/7/9/18/20/28/32/38/72`) có token `--amv-space-px-<n>` đúng số đó. Không làm tròn.
- Type: giữ `11/12/13/15`. Thêm đúng các cỡ CSS đang dùng: `8`, `8.5`, `9`, `9.5`, `10`, `10.5`, `11.5`, `12.5`, `14`, `16`, `17`, `18`, `19`, `22`, `26`. `--amv-font-display-fallback: 120px` chỉ cho glyph đĩa trống.
- Radius: giữ `6/10/16`. Thêm `2/3/5/7/8/9/11/12/14/18/20/22/26`, `--amv-radius-pill: 999px`, `--amv-radius-circle: 50%`.
- Duration/ease: token cho các mốc đang lặp (`140ms`, `180ms`, `220ms`, `380ms`, ease hiện có). Layout `px` tính bằng JS không đưa vào token.

`base.css` giữ layout nền, `#bgLayer`, `.glass`. `.glass` chuyển sang token, giá trị thị giác không đổi. Token cũ trong `base.css` chuyển sang `tokens.css` (một nguồn).

Quy tắc map: mỗi giá trị CSS đổi sang `var(--amv-...)` **cùng giá trị computed**. Không gộp `.55` với `.52`. Không đổi `10.5px` thành `11px`. Padding, margin, gap hiện có map 1:1 sang token space; không “dọn” `10px` thành `8px` hay `12px`.

Semantic space (alias, không đổi px):

| Token | Trỏ tới | Dùng cho |
|---|---|---|
| `--amv-inset-shell` | `--amv-space-3` (12px) | padding khung `#libShell` / `#npShell` (cạnh trên/ngang; đáy shell giữ `10px` = `--amv-space-25`) |
| `--amv-gap-shell` | `--amv-space-25` (10px) | gap lưới shell |
| `--amv-inset-panel` | `--amv-space-3` (12px) | padding trong panel/nav khi giá trị hiện tại là 12px |
| `--amv-gap-row` | `--amv-space-2` (8px) | gap hàng điều khiển / hàng tiêu đề khi giá trị hiện tại là 8px |
| `--amv-gap-tight` | `--amv-space-15` (6px) | gap chặt khi giá trị hiện tại là 6px |

Nếu selector đang dùng px khác bảng trên, map sang primitive đúng px đó. Semantic chỉ dùng khi khớp giá trị hiện tại.

## 4. Tái sử dụng component

Trước khi thêm UI, agent phải tìm component/class đã có. Có cái phù hợp thì dùng. Chỉ tạo mới khi không có cái nào làm đúng việc đó, và ghi lý do.

Danh mục bắt buộc kiểm tra:

| Có sẵn | Đường / class | Việc |
|---|---|---|
| Glass | `.glass` trong `base.css` | Bề mặt kính. Không tạo `.amv-card` / `.panel` mới |
| Marquee | `src/components/marquee/` | Tên bài tràn. Không viết chữ chạy mới |
| Song row helpers | `src/components/song-row/` | Cover, format, trạng thái tải |
| Hàng bài | `.plRow`, `.favRow`, `.iaTrk`, `.npQRow`, `.histRow`, `.iaRes` | Giữ class hiện tại. Không thêm `.songRow` mới trong đợt này |
| Transport | `.ctl`, `player-controls` | Nút phát. Không vẽ bộ nút mới |
| Hành động hàng | `.rowAct` | ♡ / tải / xoá |
| Pill lọc | `.srcPill`, `.iaChip`, `.histPill` | Giữ cả ba. Không gộp thành pill mới |
| Format | `.iaFmt` | Nhãn định dạng / buffer |
| Đĩa | `vinyl-disc`, `mini-cd` | Đĩa chính và đĩa mini |
| Nút pill | `.libPillBtn`, `.iaBtn`, `.cardAct` | Dùng class đúng ngữ cảnh hiện có |
| Segment | `#sideTabs .seg`, `.panelSubTabs .subSeg`, `#artModeSwitch` | Tab/segment hiện có |
| Search | `#searchInput`, `#iaSearch`, `#dcCode`, `#favSearch`, `.histSearchInput`, `#libGlobalSearch` | Ô tìm hiện có |
| Overlay | `#rowCtxMenu`, `#addPlPicker`, `#sleepPop`, `#amvToast`, `#iaGallery`, `#outDevMenu` | Menu/popup hiện có |

Đợt này **chỉ token hoá** CSS của các class trên. Không gộp `.srcPill` với `.histPill`. Không viết lại hàng bài. Không thêm thư mục `src/components/` mới.

## 5. Cập nhật UI

Sửa 14 file CSS hiện có để dùng `var(--amv-*)` (và biến runtime đã liệt kê). Kết quả nhìn phải trùng UI hiện tại. Không đổi cấu trúc grid/flex, không đổi `z-index`, không đổi breakpoint `960px` / `959px` / `720px`.

Ngoài phạm vi CSS đợt này:

- Toạ độ/kích thước đĩa, thẻ, VU trong `preamble.view.js` (`layout()`). Giữ nguyên hàm này.
- Màu vẽ canvas/VU.
- Màu JS `titleEl.style.color` (`#f5f5f7`, `#aaaab2`) giữ nguyên hành vi; không đổi layout.
- Theme sáng. Restyle. Đổi IA.

## 5b. Không làm bể UI, không để UI đè nhau

Sau mỗi lần sửa CSS phải giữ các bất biến sau. Vỡ một cái là chưa xong.

**Khung cửa sổ**

- `html, body, #app` cao 100%, `overflow: hidden`. Không để nội dung đẩy trang cuộn.
- Library: `#libShell` grid `nav | main` / `nav | player`. Player bar luôn nằm hàng dưới, không đè danh sách.
- Stage: `#npShell` `position: fixed; inset: 0`. Hàng đợi trái, sân khấu phải. Dưới 960px hàng đợi overlay, không đẩy sân khấu ra ngoài.
- `#libShell` / `#npShell` con phải `min-width: 0; min-height: 0` để chữ cắt `ellipsis` thay vì tràn sang cột bên.

**Không đè**

- Khối trong flow (sidebar, main, player, hàng bài, thẻ Đang phát) không dùng `position: absolute` để “chỗ cho vừa”. Absolute chỉ cho lớp đã có: nền, đĩa, kim, seek thumb, badge trên nút, overlay/menu/toast/gallery.
- Overlay đã có giữ đúng lớp: menu ngữ cảnh, picker playlist, sleep, toast, gallery, OTA pill, hàng đợi hẹp. Không thêm overlay mới đè player hoặc sidebar.
- `#info` (thẻ Đang phát), đĩa, VU, lời: vị trí do `layout()` tính. Token không đổi công thức đó. Lời không được che hàng điều khiển; VU không được đè thẻ.
- Chữ dài: một dòng + ellipsis, hoặc marquee có sẵn. Không để tên bài đẩy nút ra khỏi hàng.
- `z-index` hiện có giữ nguyên. Không thêm `z-index` mới trong đợt token.

**Cửa sổ kiểm tra (smoke / tay)**

- 1280×800 library: sidebar, danh sách, player bar tách hàng, không chồng.
- 1280×800 Đang phát: hàng đợi (nếu mở), đĩa, thẻ, VU không chồng lên nhau.
- 900×700: sidebar ẩn theo rule hiện có; player vẫn dưới; hàng đợi overlay không che nút `← Thư viện` / `Hàng đợi`.
- Toast, lang, version, OTA không che nút phát trên player bar.

## 5c. Flow layout và constraint layout

Hai chế độ layout của skin. UI mới phải vào đúng chế độ, không trộn lung tung.

**Flow (mặc định)** — CSS Grid / Flex. Dùng cho Thư viện, danh sách, sidebar, player bar, hàng đợi, hàng tiêu đề.

- Cha: `display: grid` hoặc `flex`; con co bằng `flex: 1; min-width: 0` hoặc `minmax(0, 1fr)`.
- Khoảng cách: `gap` / `padding` / `margin` = token space. Cấm số px trần trong CSS mới.
- Hàng bài: chiều cao cố định hiện có (`50px` playlist, `52px` yêu thích, `44px` archive/queue). Không để nội dung đội chiều cao hàng.
- Breakpoint: `< 960px` sidebar thành icon/ẩn theo CSS hiện có. Không thêm breakpoint mới trong đợt này.

**Constraint (sân khấu Đang phát)** — `layout()` đặt `left/top/width/height` cho `#discWrap`, `#coverWrap`, `#tonearm`, `#info`, `#vus`, `#lyricsOverlay`, `#artModeSwitch`.

- Một trục giữa cho tab, đĩa/bìa/lời, VU, thẻ.
- Thẻ rộng tối đa 760px. Hàng đợi `clamp(320px, 30vw, 420px)`.
- Không thay `layout()` bằng absolute CSS đoán toạ độ.
- Token chỉ thay màu/bo/spacing bên trong các khối đó, không thay kích thước do JS gán.

UI mới (sau đợt này):

1. Tái sử dụng component (mục 4).
2. Đặt vào flow của cha hiện có (`#libMain`, `#side`, `#libPlayerBar`, `.npQueueList`, `#info`).
3. Padding/margin/gap lấy token.
4. Kiểm tra 1280×800 và 900×700: không tràn, không đè.

## 6. Agent rule và docs

Tạo `.cursor/rules/foobar-design-system.mdc` (`alwaysApply: true`):

- Token sống trong `src/core/tokens.css`. CSS mới dùng `var(--amv-*)` hoặc biến runtime ở mục 3.
- Cấm hex/rgba mới trong `src/**/*.css` ngoài `tokens.css` và allowlist (mục 7).
- Padding, margin, gap mới hoặc sửa phải dùng token space (mục 3). Cấm px trần.
- Trước khi thêm UI: kiểm tra bảng mục 4. Cấm tạo component/class mới khi đã có cái dùng được.
- Layout mới theo mục 5c: flow grid/flex, hoặc constraint `layout()` trên sân khấu. Cấm absolute để xếp khối flow.
- Không làm bể UI, không để khối đè nhau (mục 5b). Sau đổi UI phải kiểm tra 1280×800 và 900×700.
- File `.css` mới phải vào manifest.

Cập nhật `AGENTS.md` và `.cursor/rules/foobar-architecture.mdc`: thêm `tokens.css`, nhắc reuse, space token, layout flow/constraint.

Docs người đọc: `docs/design-system/MASTER.md` (token + bảng component + layout + chống đè). Spec này là nguồn quyết định; MASTER là bản tra cứu khi code.

## 7. Kiểm thử

Tạo `scripts/test-design-tokens.mjs`:

- `tokens.css` có trong manifest và đứng trước `base.css`.
- `src/**/*.css` trừ `tokens.css` không chứa hex/`rgb()`/`rgba()` literal, trừ allowlist:
  - `src/components/vinyl-disc/vinyl-disc.css`
  - selector vẽ đĩa trong `src/components/player-controls/player-controls.css`: `#disc`, `#fallback`, `.grooves`, `.rim`, `.labelRing`, `.sheen`, `.hole`
  - `src/components/mini-cd/mini-cd.css` (đĩa mini, vòng tiến độ, nhãn %)
  - `#000` / `#000000` trong `mask-image` / `-webkit-mask-image`
  - Test chỉ bắt màu trong **giá trị** CSS (`#` + 3/4/6/8 hex, `rgb()`, `rgba()`), không bắt id như `#addPlPicker`
- `src/**/*.css` trừ `tokens.css`: `padding`, `margin`, `gap` (kể cả `-top/right/bottom/left`) không còn số `px` trần; chỉ `0`, `auto`, `%`, `var(--amv-...)`, `calc(...)` chứa token. Allowlist: `margin: -5px` / `-15.5%` / `-1.6%` căn giữa thumb/lỗ đĩa; `layout()` gán px bằng JS.
- Sau build: `node scripts/build-skin.mjs`, `--check`, `node scripts/test-build-skin.mjs`, `node scripts/test-design-tokens.mjs`.
- Chạy `node scripts/test-ui-smoke.mjs` nếu Chrome/`playwright-core` sẵn. Không sửa assert layout trừ khi token làm vỡ selector.
- Nếu smoke không chạy được: mở skin mock hoặc file build, kiểm tra tay các cửa sổ mục 5b.

Không bump `AMV_VERSION`.

## 8. Thứ tự làm

1. `tokens.css` + chuyển token khỏi `base.css` + manifest.
2. Token hoá CSS theo component sẵn có; padding/margin/gap sang token space; không đổi grid/flex/`z-index`/`layout()`.
3. Rule, `AGENTS.md`, `MASTER.md` (kèm chống đè + flow/constraint).
4. Test token + build + smoke/kiểm tra cửa sổ mục 5b.

## Ngoài phạm vi

Đổi look, gộp pill/hàng trùng, theme sáng, canvas VU, viết lại `layout()`, thêm breakpoint, OTA, commit tự động.
