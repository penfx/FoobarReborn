# Dual-deck crossfade 5 giây khi chuyển bài

Ngày: 2026-12-25. Trạng thái: đã duyệt miệng (cách 1: foobar phát file, 5 giây cuối mới mix live). Chờ xem lại file này trước khi viết plan.

## 1. Mục tiêu

Khi hết bài hoặc bấm Next, hai bài mix equal-power **5 giây**. Foobar vẫn là player. Ngoài cửa sổ mix, foobar phát file như hiện tại để metadata, seek, lyric, artwork không đổi.

Phạm vi đã chốt:

- Mix khi hết bài tự chuyển, và khi bấm Next.
- Mix mọi playlist, kể cả album Archive/local, local và remote đã có path phát được.
- Previous và bấm một bài khác trong playlist: cắt như cũ, không mix.
- Crossfade cố định `5000` ms.
- Không làm nâng chất lượng lossless giữa bài trong lần này.
- Không OTA. Không commit trừ khi người dùng yêu cầu.
- Không ghi đè skin đang cài `v2026.12.25.8` bằng bản `v2026.12.25.5` của nhánh `feat/dual-deck-sidecar`.

## 2. Hiện trạng

- Sidecar `amv-dual-deck` chạy `127.0.0.1:47890`. Có `/health`, `/stream/live.pcm`, `/stream/live.wav`, `/ws`.
- Crossfade equal-power đã có. `seek` chỉ nhận `positionSec = 0`.
- Load local dùng Symphonia. Load `http(s)` dùng ffmpeg và timeout load của engine là 8 giây.
- Skin không gọi sidecar.
- `isStrPath` khớp `http://127.0.0.1:<port>/stream/`. URL live hiện tại bị coi là stream-proxy, fallback rỗng, phát báo “Không phát được file đệm”.
- Play URL `http(s)` trong playlist đi `aqPlayIndex` và có thể `aqDownload`. Stream vô hạn không được tải kiểu đó.
- Nhánh hiện tại ở `v2026.12.25.5`. `origin/main` và skin đang cài là `v2026.12.25.8`. Sửa skin phải dựa trên `origin/main`.

## 3. Cách làm

Foobar phát file trong phần lớn bài. Gần cuối bài, skin nạp trước bài kế vào deck còn lại. Đúng lúc mix, sidecar crossfade, foobar chuyển sang stream live. Hết 5 giây, foobar phát bài kế từ giây thứ 5, vì 5 giây đầu của bài kế đã phát trong lúc mix.

```text
file A đang phát
  -> còn 10s: nạp B
  -> còn 5s hoặc Next: foobar phát live mix, A fade out, B fade in
  -> hết fade: foobar phát file B, seek tới đúng số giây đã mix
```

Nếu sidecar tắt, nạp lỗi, hoặc không có bài kế: chuyển bài như hiện tại. Hết bài tự chuyển thì không mix khi bài hiện tại dài dưới 5 giây.

## 4. URL live

Sidecar thêm alias cùng nội dung với `/stream/live.wav`:

- `GET /dual-deck/live.wav`

Skin chỉ dùng URL này:

- `http://127.0.0.1:47890/dual-deck/live.wav`

URL này không được khớp `isStrPath`. Mọi chỗ play/download phải nhận ra dual-deck URL và đưa thẳng cho foobar, không `aqDownload`, không đổi sang cache path.

`/stream/live.wav` giữ nguyên cho test sidecar. Skin không phát URL `/stream/`.

## 5. Thành phần

| Đơn vị | Việc |
|---|---|
| `dual-deck-sidecar` | Alias `/dual-deck/live.wav`. Giữ mixer, load, crossfade. |
| `src/features/dual-deck/dual-deck.logic.js` | Health, spawn, WS, chọn path phát được, prefetch, bắt đầu/kết thúc mix, fallback. |
| Play path hiện có | `playRow`, `aqPlayIndex`, `aqStep`, `bufStep`, Next, user queue Next gọi dual-deck trước khi cắt bài. |
| `src/build.manifest.json` | Thêm file JS mới. |

Không thêm UI mới. Không đổi layout Now Playing.

## 6. Khi nào mix

Mix khi đủ tất cả điều kiện:

- Đang phát, không pause.
- Repeat không phải `repeat-track`.
- Có bài kế: hàng kế trong playlist, item kế trong archive/downcode queue, hoặc item kế trong user queue.
- Path bài hiện tại và bài kế resolve được thành file local hoặc URL mà sidecar load kịp.
- Sidecar `/health` ok.

Không mix:

- Bấm Previous.
- Bấm một hàng playlist khác hàng kế theo Next.
- Repeat one.
- Bài cuối và không repeat playlist.
- Hết bài tự chuyển mà bài hiện tại dài dưới 5 giây.
- Seek hoặc stop do người dùng trước khi mix bắt đầu: hủy prefetch, phát như cũ.
- Pause trước khi mix bắt đầu: giữ prefetch, chưa mix. Play lại thì tiếp tục chờ mốc mix.

Hết bài tự chuyển: bắt đầu mix khi còn `5.0` giây. Nạp bài kế khi còn `10.0` giây.

Next: bắt đầu mix ngay. Fade `min(5000, remainingMs)` nếu còn dưới 5 giây; còn từ 5 giây trở lên thì fade đủ 5000 ms. `inStartSec` luôn bằng `fadeMs/1000`. Phần còn lại của bài hiện tại bị bỏ sau fade, đúng hành vi Next.

User queue Next được tính là Next.

## 7. Luồng

### 7.1 Prefetch

Khi còn 10 giây, resolve bài kế. Ưu tiên file local/cache đã có trên máy. Không có cache thì dùng path local hoặc URL gốc. Gửi `load` vào deck đang rảnh. Deck đang phát là deck active.

### 7.2 Bắt đầu mix

1. Nếu bài kế chưa load xong, chờ tối đa phần thời gian còn lại trước mốc mix. Không kịp thì fallback cắt bài.
2. Ghi nhận `outPath`, `inPath`, `inStartSec = fadeMs/1000`.
3. `play` sidecar nếu chưa play.
4. `crossfade` từ deck hiện tại sang deck kia với `ms = fadeMs`.
5. Cho foobar phát dual-deck URL. Không đưa URL này vào playlist người dùng.
6. UI vẫn hiện bài đang ra cho đến hết fade. Thời lượng/seek bar lấy từ bài logic, không lấy duration vô hạn của stream.

### 7.3 Kết thúc mix

1. Sau `fadeMs`, bảo foobar phát `inPath`.
2. `playback.setPosition` = `inStartSec`.
3. Deck vừa vào trở thành deck active cho lần mix sau.
4. Nếu phát file B hoặc seek thất bại: phát `inPath` từ `0` và không giữ stream live.

### 7.4 Fallback

Mọi lỗi health, spawn, load, WS, play live URL: gọi đúng đường Next/hết bài hiện tại. Không toast mới bắt buộc. Không để foobar kẹt ở stream live.

## 8. Sidecar process

Skin gọi `GET http://127.0.0.1:47890/health`. Nếu chưa chạy, `shell.spawn` binary `amv-dual-deck --port 47890`.

Thứ tự tìm binary:

1. `dual-deck-sidecar/target/release/amv-dual-deck` trong repo, phục vụ test trên máy này.
2. Binary cạnh profile foobar nếu sau này có bước cài. Lần này không viết installer.

Spawn thất bại thì dual-deck tắt, playback cũ giữ nguyên.

WS dùng `ws://127.0.0.1:47890/ws`. Lệnh: `load`, `play`, `pause`, `crossfade`, `switch`, `status`.

Load HTTPS Archive chỉ khi không có file local/cache. Timeout theo engine 8 giây. Quá hạn thì fallback.

## 9. Đồng bộ với skin hiện tại

- `amvFadeBeforeManualChange` không chạy chồng lên dual-deck mix. Next đi dual-deck trước; dual-deck bỏ qua thì mới fade/cắt như cũ.
- Quality-upgrade giữa bài giữ nguyên. Dual-deck không thay `upgSmoothSwap` lần này.
- `playback:trackChanged` khi vào live URL không được reset UI về một bài “không tên”. Skin giữ metadata bài logic.
- Pause khi đang mix: `pause` sidecar và foobar. Play lại tiếp tục mix nếu fade chưa xong.
- Seek khi đang mix: hủy mix, phát lại file bài đang ra, rồi seek như người dùng yêu cầu.
- Không sửa tay `webview-ui/.../index.html`. Sửa `src/`, rồi `node scripts/build-skin.mjs`.

## 10. Kiểm thử

Sidecar:

- `cargo test` trong `dual-deck-sidecar/`.
- `GET /dual-deck/live.wav` trả WAV header giống `/stream/live.wav`.

Skin:

- `node scripts/build-skin.mjs`
- `node scripts/build-skin.mjs --check`
- `node scripts/test-build-skin.mjs`
- Test mới: dual-deck URL không khớp `isStrPath`, không bị `amvDirectFallbackPath` trả rỗng theo kiểu stream-proxy, play path không gọi download cho URL đó.

Nghe trên foobar, sau khi skin nguồn đã ở `v2026.12.25.8` cộng dual-deck:

- Album local: hết bài, nghe mix 5 giây, bài kế tiếp tục từ khoảng giây thứ 5.
- Bấm Next giữa bài: mix 5 giây sang bài kế.
- Bấm Previous: không mix.
- Tắt sidecar: Next vẫn chuyển bài như cũ.

Không copy `index.html` đè profile đang chạy khi bản build còn thấp hơn `v2026.12.25.8`.

## 11. Ngoài phạm vi

- AutoMix kiểu Apple theo key/tempo.
- Nâng lossless giữa bài bằng dual-deck.
- Seek tùy ý trên sidecar.
- UI bật/tắt, slider thời lượng mix.
- Phát live URL như một hàng playlist.
- OTA, installer, commit, trừ khi người dùng yêu cầu.
