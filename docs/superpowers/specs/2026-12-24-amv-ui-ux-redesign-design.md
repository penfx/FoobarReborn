# Thiết kế lại UI/UX skin AppleMusicVinyl

Ngày: 2026-12-24. Trạng thái: chờ duyệt.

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

- Nền dùng cùng lớp màu theo bìa album như Thư viện, vẫn che kín Thư viện.
- Một hàng công cụ: về Thư viện và Hàng đợi (trái), Đĩa quay / Bìa vuông (giữa), Lời (phải). Vùng đĩa bắt đầu dưới hàng này.
- Đĩa co theo chiều cao. Dưới khoảng 680px thì ẩn VU.
- Thẻ thông tin: tên bài, nghệ sĩ, định dạng, thanh tua, điều khiển, rồi một hàng gồm ♡, thêm, tải, hẹn giờ, fade, âm lượng, thiết bị phát.
- Hàng đợi đóng mở được. Dưới 960px thì nổi đè lên thay vì đẩy đĩa.
- Giữ nguyên đĩa than, cần kim, lời bài hát, đĩa mini.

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

1. Sửa smoke test, biến chung, component chữ chạy.
2. Sidebar và hàng tiêu đề (ẩn 5 mục).
3. Thanh phát.
4. Danh sách bài, Archive.org, Downcode.
5. Màn Đang phát.
6. Năm mục thư viện.

## Ngoài phạm vi

Đổi phong cách thị giác, viết lại cơ chế đồng bộ thanh phát, dùng Media Library của foobar2000, quét thư mục tải về.
