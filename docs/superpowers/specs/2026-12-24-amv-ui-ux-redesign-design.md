# Thiết kế lại UI/UX skin AppleMusicVinyl

Ngày: 2026-12-24. Trạng thái: đã duyệt; mục 6 viết lại theo mockup đã duyệt, chờ xem lại.

## 1. Mục tiêu

Sắp xếp lại bố cục và điều hướng, giữ phong cách Liquid Glass và đĩa than. Ba nhu cầu ngang nhau: nghe nhạc trên máy, tìm và nghe nhạc online, thưởng thức màn Đang phát.

Ràng buộc chung:

- Tên bài luôn đọc được (mục 5).
- Không mất tính năng đang chạy: kéo thả file vào playlist, đổi thứ tự bài, menu chuột phải, nút quay về bài đang phát, Yêu thích, lịch sử Archive.org và Downcode, hẹn giờ, fade, lời bài hát, đĩa mini khi tải đệm, khôi phục phiên, VI/EN, OTA.
- Chỉ sửa trong `src/`, build ra hai bản `index.html` giống hệt nhau.
- Không phát hành OTA khi chưa được yêu cầu.

## 2. Khung và điều hướng

Bố cục: một sidebar, vùng chính, thanh phát ở đáy. Đang phát là màn toàn khung trượt lên.

```
THƯ VIỆN      Tất cả bài · Album · Nghệ sĩ · Yêu thích
THÔNG MINH    Nghe gần đây · Nghe nhiều nhất · Mới thêm
KHÁM PHÁ      Archive.org · Downcode & Drive
PLAYLIST  +   playlist đã ghim (trên đầu), rồi các playlist còn lại
(đáy)         VI | EN · version
```

- Sidebar là nơi duy nhất chọn danh sách. Bỏ dropdown playlist (`#plPicker`).
- Tạo playlist bằng nút `+`. Đổi tên, xoá, ghim nằm trong `⋯` hoặc chuột phải trên từng playlist.
- Sidebar gọi thẳng logic playlist. Hiện `library-shell.view.js` giả lập cú bấm vào `#plMenu`, nên phần này phải tách logic khỏi việc vẽ dropdown.
- Nút "Xoá hết" của playlist chuyển vào `⋯` của hàng tiêu đề, giữ cách xác nhận hiện có.
- Chip lọc nguồn (Tất cả, Máy, Archive.org, Downcode) chỉ có trong "Tất cả bài". Chip "Yêu thích" và chip playlist ghim bị bỏ. Giá trị `amv.srcFilter = 'fav'` đã lưu được đưa về `'all'`.
- Mỗi màn thư viện và playlist có một hàng tiêu đề (Archive.org và Downcode theo mục 4): tên, số bài, Phát, Trộn, ô tìm. `⌘K` / `Ctrl+K` đưa con trỏ vào ô tìm. Phát và Trộn áp dụng cho danh sách đang xem.
- Cửa sổ dưới 960px: sidebar thu còn icon.
- Năm mục Album, Nghệ sĩ, Nghe gần đây, Nghe nhiều nhất, Mới thêm được ẩn cho tới đợt 6.

## 3. Thanh phát

Ba vùng:

| Vùng | Nội dung |
|---|---|
| Trái | Bìa (mở Đang phát), tên bài, nghệ sĩ, nhãn định dạng (rê chuột thấy bitrate, sample rate), ♡, thêm vào playlist |
| Giữa | Trộn, trước, phát/dừng, sau, lặp, thanh tua |
| Phải | Hàng đợi, thiết bị phát (icon), âm lượng (dB hiện khi rê chuột), mở rộng |

- Bỏ nút `↑` thừa. VI/EN và version chuyển xuống đáy sidebar.
- Dưới 960px: ẩn trộn, lặp, ♡, thiết bị phát. Âm lượng thu vào popup.
- Giữ cơ chế hiện tại (thanh phát phản chiếu điều khiển của màn Đang phát), chỉ đổi bố cục.

## 4. Danh sách bài và nhạc online

Danh sách:

- Mỗi dòng: số, bìa, tên và nghệ sĩ, định dạng, thời lượng. Downcode giữ cột dung lượng và phần trăm tải.
- ♡, thêm vào playlist, xoá, tải nằm trong `⋯`. ♡ và `＋` hiện thêm khi rê chuột hoặc focus.
- Khi hẹp: ẩn định dạng trước, rồi ẩn nút rê chuột. Tên bài được phần chỗ còn lại.

Archive.org và Downcode dùng chung một khung:

- Tiêu đề, công tắc "Mở | Lịch sử" bên phải, một ô nhập có nút thao tác bên trong.
- Thẻ link riêng gộp vào dòng thông tin album (link nguồn vẫn bấm được).
- Chip mã gần đây bị bỏ, "Lịch sử" đảm nhiệm.
- Chọn chất lượng Archive.org là một menu cạnh ô tìm.
- Mục tiêu đo được: ở cửa sổ 1280×800, bài đầu tiên của một album bắt đầu ở khoảng y ≤ 220px (hiện khoảng 360px).

## 5. Tên bài và chữ chạy

Component dùng chung `src/components/marquee/`.

- Một dòng. Vừa chỗ thì đứng yên.
- Dài hơn chỗ: dừng 2 giây, chạy tới cuối, dừng, quay lại đầu. Rê chuột thì tạm dừng.
- Chuyển động bằng CSS `transform`. Chỉ đo lại khi chữ hoặc độ rộng đổi.
- Luôn chạy (khi tràn): thanh phát, thẻ thông tin màn Đang phát.
- Trong danh sách và hàng đợi: chỉ dòng đang phát và dòng đang rê chuột hoặc focus. Dòng khác cắt bằng `…`.
- `prefers-reduced-motion`: không chạy. Thanh phát và thẻ thông tin cho tên xuống dòng. Dòng danh sách (cao cố định) cho tối đa 2 dòng, kèm tooltip đủ tên.
- Trình đọc màn hình đọc được tên đầy đủ.

## 6. Màn Đang phát

Vấn đề cần sửa: hàng đợi có hai tên và hai nút đóng mở, nút Hàng đợi sáng khi đang đóng, nút trên thẻ chỉ có hình, điều khiển nằm rải rác, khung lời che đĩa và bị hàng công cụ đè.

### Bố cục

```
[← Thư viện] [☰ Hàng đợi 2]           [ Đĩa | Bìa | Lời ]
┌─ Hàng đợi ───────────┐                    ĐĨA
│ Đang phát            │        VU                        VU
│ Phát tiếp theo [Xoá] │          ┌──────── Thẻ ────────┐
│  ≡ bài bạn thêm    × │          │ tên bài, nghệ sĩ    │
│                      │          │ thanh tua           │
│ Sau đó, từ: …        │          │ điều khiển          │
│    bài trong danh    │          │ âm lượng            │
│    sách đang phát    │          │ nút phụ có chữ      │
│                      │          │ định dạng, thiết bị │
└──────────────────────┘          └─────────────────────┘
```

- Hàng đợi ở **bên trái**, rộng `clamp(320px, 30vw, 420px)`. Hai nút `← Thư viện` và `Hàng đợi` nằm trên khung đó.
- Vùng bên phải canh giữa theo **một trục chung**: ba tab, đĩa/bìa/lời, VU, thẻ và mọi nội dung trong thẻ (tên bài, điều khiển, âm lượng, nút phụ, dòng thông tin). Đóng hàng đợi thì trục này là giữa cửa sổ.
- Nền dùng cùng lớp màu theo bìa album như Thư viện, vẫn che kín Thư viện.

### Ba tab

- `Đĩa · Bìa · Lời` thay cho công tắc Đĩa quay / Bìa vuông và nút Lời. Mỗi lúc chỉ hiện một nội dung.
- Đĩa hay Bìa được nhớ như hiện tại (`amv.artMode`). Lời giữ nguyên khi chuyển bài, mở lại app thì về Đĩa hoặc Bìa.
- Khung lời chỉ chiếm vùng giữa, không đè hàng trên hay thẻ.
- Dùng được bằng phím mũi tên.

### Thẻ điều khiển

- Rộng tối đa 760px. Thứ tự: tên bài (chữ chạy), nghệ sĩ và album, thanh tua, trộn/trước/phát/sau/lặp, âm lượng, hàng nút phụ, dòng thông tin.
- Nút phụ có chữ: Yêu thích, Vào playlist, Tải về (chỉ khi tải được), Hẹn giờ tắt (kèm thời gian còn lại), Chuyển bài mượt: Bật/Tắt. Hẹp thì xuống dòng.
- Dòng thông tin: định dạng và các nhãn trạng thái hiện có, menu thiết bị phát.
- Giữ hành vi hiện có của thẻ, ví dụ bấm dòng phụ để mở link Archive.org.

### Hàng đợi

Lỗi đang có (đã tái hiện trên mock): sửa hàng đợi chỉ đổi bản hiển thị của skin. foobar2000 vẫn phát theo playlist của nó, và hàng đợi tự đầy lại khi sang bài. Vì vậy hàng đợi chuyển sang dùng hàng đợi phát của foobar2000 (`queue.*`).

Khung gồm ba phần:

| Phần | Nội dung | Thao tác |
|---|---|---|
| Đang phát | Bài hiện tại | |
| Phát tiếp theo | Bài người dùng tự thêm, đọc từ `queue.get` | Bấm để phát, kéo đổi thứ tự, `×` để bỏ, `Xoá` bỏ hết |
| Sau đó, từ: {nguồn} | Các bài sau bài hiện tại trong danh sách đang phát | Chỉ bấm để phát, không sửa playlist của người dùng |

- Một tên "Hàng đợi" và một nút đóng mở; bỏ nút `☰` trong khung. Nút sáng khi **đang mở**. Số trên nút là số bài trong "Phát tiếp theo", bằng 0 thì ẩn.
- Menu chuột phải và `⋯` của bài có "Phát tiếp theo" (chèn đầu) và "Thêm vào hàng đợi" (thêm cuối).
- Hết các bài tự thêm thì phát tiếp bài kế sau chỗ đang nghe dở trong danh sách. Vì vậy thêm bằng `gf/queue.add` theo đường dẫn file, không gắn vị trí playlist. Không dùng `queue.addPaths`: nó chép bài vào playlist `[WebView Queue]` và phát tiếp trong đó.
- Mã nguồn `foo_js_panel` 1.20.0 (chung cho macOS và Windows) có sẵn `gf/queue.remove` và `gf/queue.reorder`, gọi được qua `window.fb2k.invoke`. Chèn đầu là thêm rồi đổi thứ tự.
- Khung cập nhật theo `playback:queueChanged` và `playback:trackChanged`, nên thay đổi làm ngay trong foobar2000 cũng hiện ra.
- Khi "Phát tiếp theo" có bài, nút Bài sau và lúc hết bài phải theo foobar2000, không đi qua `aqStep` (đường riêng hiện dùng cho nhạc online).
- "Phát tiếp theo" trống: hiện gợi ý "Chuột phải một bài để thêm". Hết danh sách: "Hết danh sách".
- Đang trộn bài: tiêu đề phần dưới là "Trong danh sách: {nguồn}", kèm "thứ tự phát ngẫu nhiên".
- Không phát gì và không có bài nào: "Chưa có bài nào, hãy chọn bài trong Thư viện".
- Component không có `queue.*`: ẩn "Phát tiếp theo" và hai mục menu, chỉ còn danh sách.
- Đợt này áp dụng cho bài trong playlist và Yêu thích. Bài online chưa tải trong Archive.org và Downcode chưa có hai mục menu.
- Bỏ hàng đợi riêng của skin lưu trong `amv.npQueue.v1`.
- Nhớ trạng thái mở/đóng khung (`amv.npQueueOpen`), mặc định mở.

### Cửa sổ nhỏ và bàn phím

- Dưới 960px: hàng đợi luôn đóng khi vào màn, mở thì trượt đè từ bên trái, bấm ra ngoài là đóng.
- Hai VU đối xứng hai bên đĩa, mép ngoài thẳng mép thẻ. Ẩn ở tab Lời, khi cao dưới khoảng 680px hoặc không đủ chỗ hai bên đĩa.
- Đĩa co theo chiều cao.
- `Esc` đóng lần lượt: menu hoặc popup, hàng đợi đang đè, rồi về Thư viện.

### Khi làm

- Giữ nguyên đĩa than, cần kim, lời bài hát, đĩa mini. Logic hàng đợi viết lại theo mục "Hàng đợi".
- Việc đầu tiên: thử trên foobar2000 thật hai điều chỉ chạy mới biết: hết hàng đợi thì phát tiếp đúng chỗ, và thứ tự sự kiện.
- Sửa lỗi đang có: menu chuột phải, thông báo và popup hẹn giờ nằm trong màn Đang phát nên không hiện khi đang ở Thư viện.
- Test trước cho: thêm, chèn đầu, bỏ, đổi thứ tự, xoá; và Bài sau khi hàng đợi có bài.
- Vị trí đĩa, thẻ và VU đang do `layout()` trong `src/features/app/preamble.view.js` tính, nên phải sửa hàm này.

## 7. Năm mục thư viện

Nguồn: các bài trong "Tất cả bài" **và** có file trên máy. "Có file trên máy" nghĩa là đường dẫn không phải URL, không nằm trong thư mục đệm tạm `amv-*-cache`, và file tồn tại. Bài đã tải về `~/Music/Downcode`, `~/Music/Archive.org` được tính.

Lưu ý: file đã tải nhưng không nằm trong playlist nào sẽ không xuất hiện. Thư mục tải không được quét riêng.

Không dùng `classifyTrackSource` cho việc này, vì nó xếp cả file đã tải vào nhóm `archive` / `downcode`.

| Mục | Cách tính | Hiển thị |
|---|---|---|
| Album | Nhóm theo album và album artist (không có thì chỉ theo album). Thiếu tag vào "Không rõ album" | Lưới bìa, bấm vào xem bài |
| Nghệ sĩ | Nhóm theo nghệ sĩ | Danh sách, bấm vào xem album và bài |
| Nghe gần đây | Nhật ký nghe | 100 bài mới nhất, không trùng |
| Nghe nhiều nhất | Đếm trong nhật ký | Top 50 kèm số lần |
| Mới thêm | `modified` từ `file.getInfo`, hỏi theo lô và cache | 100 bài mới nhất |

Nhật ký nghe:

- File `~/Music/AppleMusicVinyl/play-log.json`, khoá bài là đường dẫn và subsong.
- Ghi một lượt khi đã nghe đủ 30 giây (tua không tính), hoặc nghe hết nếu bài ngắn hơn.
- Bắt đầu trống. Chỉ ghi khi skin đang mở.
- Giữ tối đa 5.000 lượt, nên số đếm chỉ tính trong cửa sổ đó. Ghi có debounce.
- File hỏng: đổi tên thành `.bak`, tạo file mới, app không treo.
- `modified` là ngày sửa file, nên file chép từ nơi khác có thể giữ ngày cũ.

## 8. Nền tảng và truy cập

- Biến chung trong `src/core/base.css` cho khoảng cách, bo góc, cỡ chữ (tối thiểu 11px), bề mặt kính. Chỉ thay trong file được sửa.
- Menu `⋯` dùng được bằng bàn phím, đóng bằng `Esc`, trả focus về nút mở. Có `focus-visible`.
- Mọi chuỗi mới có bản VI và EN.
- File mới phải có trong `src/build.manifest.json`.

## 9. Kiểm thử

- Sửa `scripts/test-ui-smoke.mjs` để chạy được trong repo: khai báo `playwright-core`, truyền một tham số cho `addInitScript`. Cập nhật các assert theo giao diện mới.
- Viết test trước cho chữ chạy, nhật ký nghe, gom Album/Nghệ sĩ.
- Sau mỗi đợt: build, `--check`, `test-build-skin.mjs`, các feature test trong `AGENTS.md`.
- Smoke test chạy trên mock. Người dùng cần kiểm tra trên foobar2000 thật (macOS và Windows) sau mỗi đợt.

## 10. Thứ tự làm

Mỗi đợt có plan và nhóm commit riêng.

1. Sửa smoke test, biến chung, component chữ chạy. (Đã làm.)
2. Màn Đang phát.
3. Sidebar và hàng tiêu đề (ẩn 5 mục).
4. Thanh phát.
5. Danh sách bài, Archive.org, Downcode.
6. Năm mục thư viện.

## Ngoài phạm vi

Đổi phong cách thị giác, viết lại cơ chế đồng bộ thanh phát, dùng Media Library của foobar2000, quét thư mục tải về.
