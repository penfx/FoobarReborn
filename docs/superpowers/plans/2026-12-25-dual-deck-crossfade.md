# Dual-deck crossfade 5 giây Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khi hết bài hoặc bấm Next, foobar mix 5 giây qua sidecar dual-deck rồi phát bài kế từ đúng số giây đã mix.

**Architecture:** Foobar phát file trong phần lớn bài. Skin nạp bài kế khi còn 10 giây, bắt đầu mix khi còn 5 giây hoặc khi Next, cho foobar phát `http://127.0.0.1:47890/dual-deck/live.wav` trong cửa sổ fade, rồi trả foobar về file bài kế và seek `inStartSec`. Lỗi thì cắt bài như hiện tại.

**Tech Stack:** Rust sidecar `amv-dual-deck`, JavaScript thuần trong skin foobar2000, Node test, `cargo test`.

Spec: `docs/superpowers/specs/2026-12-25-dual-deck-crossfade-design.md`.

## Global Constraints

- Mix khi hết bài tự chuyển, và khi bấm Next.
- Mix mọi playlist, kể cả album Archive/local, local và remote đã có path phát được.
- Previous và bấm một bài khác trong playlist: cắt như cũ, không mix.
- Crossfade cố định `5000` ms.
- Không làm nâng chất lượng lossless giữa bài trong lần này.
- Không OTA. Không commit trừ khi người dùng yêu cầu.
- Không ghi đè skin đang cài `v2026.12.25.8` bằng bản `v2026.12.25.5` của nhánh `feat/dual-deck-sidecar`.
- Chỉ sửa `src/` cộng sidecar, docs, test. Không sửa tay `webview-ui/AppleMusicVinyl/index.html` hay `AppleMusicCD/webview-ui/AppleMusicVinyl/index.html`.
- Mọi file `.js` / `.css` mới dưới `src/` phải có trong `src/build.manifest.json`.
- Sửa skin phải dựa trên `origin/main` (`v2026.12.25.8`), không dựa trên cây `v2026.12.25.5` hiện tại của nhánh.
- URL skin dùng: `http://127.0.0.1:47890/dual-deck/live.wav`. Không phát `/stream/live.wav` từ skin.
- Bỏ mọi bước commit nếu người dùng chưa yêu cầu commit.

## File Structure

| File | Việc |
|---|---|
| `dual-deck-sidecar/src/server.rs` | Thêm alias `GET /dual-deck/live.wav`. |
| `dual-deck-sidecar/tests/http_ws.rs` | Test alias trả cùng WAV header với `/stream/live.wav`. |
| `dual-deck-sidecar/README.md` | Ghi alias mới. |
| `src/features/dual-deck/dual-deck.logic.js` | Health, spawn, WS, prefetch, mix, fallback, giữ metadata khi đang phát live URL. |
| `src/build.manifest.json` | Thêm `dual-deck.logic.js` ngay trước `quality-upgrade.logic.js`. |
| `src/features/stream-proxy/stream-proxy.logic.js` | Giữ `isStrPath` chỉ khớp `/stream/`. Không đổi regex. |
| `src/features/buffer-cache/buffer-cache.logic.js` | `amvDirectFallbackPath` trả nguyên dual-deck URL. |
| `src/features/playlist/custom-playlists.view.js` | `playRow` không đưa dual-deck URL vào `aqPlayIndex`. |
| `src/features/archive/archive-queue.logic.js` | `aqPlayIndex` / `aqStep` / resolve path bỏ qua download với dual-deck URL; Next archive gọi mix trước. |
| `src/features/buffer-cache/browse-prefetch.logic.js` | `bufStep(1)` gọi mix trước. |
| `src/components/player-controls/player-controls.view.js` | Next gọi mix trước fade/cắt cũ. Previous không gọi mix. |
| `src/features/queue/user-queue.logic.js` | User-queue Next gọi mix trước. |
| `src/features/app/preamble.view.js` | `playback:trackChanged` / vị trí không reset UI khi đang mix live URL. Hết bài gọi mix thay vì cắt ngay. |
| `scripts/test-dual-deck.mjs` | Test helper URL, fade, điều kiện mix, fallback path. |
| `src/core/store.version.js` | Không bump. Giữ `2026.12.25.8` sau khi merge main. |

## Interfaces

Các task sau dùng đúng tên này:

```js
const DD_PORT = 47890;
const DD_FADE_MS = 5000;
const DD_PREFETCH_SEC = 10;
function ddLiveUrl() // 'http://127.0.0.1:47890/dual-deck/live.wav'
function isDualDeckPath(p) // true only for http://127.0.0.1:<port>/dual-deck/
function ddFadeMs(remainingMs, reason) // reason 'eof' | 'next'
function ddShouldMix(ctx)
function ddNextPath(ctx)
async function ddEnsure()
async function ddPrefetchNext()
async function ddStartMix(reason) // true if mix started
async function ddFinishMix()
function ddHolding()
function ddLogicalTrack()
```

`ddShouldMix(ctx)` nhận:

```js
{
  playing: true,
  paused: false,
  repeatTrack: false,
  hasNext: true,
  reason: 'eof', // or 'next'
  durationSec: 191,
  remainingMs: 5000,
  healthOk: true,
  outPath: '/tmp/a.flac',
  inPath: '/tmp/b.flac'
}
```

---

### Task 0: Đưa nhánh lên `origin/main`

**Files:**
- Modify: working tree trên `feat/dual-deck-sidecar`
- Keep: `dual-deck-sidecar/`, `docs/superpowers/specs/2026-12-25-dual-deck-crossfade-design.md`, `docs/superpowers/plans/2026-12-25-dual-deck-crossfade.md`

**Interfaces:**
- Consumes: `origin/main` tại `v2026.12.25.8`
- Produces: `src/core/store.version.js` chứa `2026.12.25.8`; `src/build.manifest.json` có download-manager như main

- [ ] **Step 1: Xác nhận version hiện tại**

Run:

```bash
git rev-parse --abbrev-ref HEAD
git show HEAD:src/core/store.version.js
git show origin/main:src/core/store.version.js
```

Expected: branch `feat/dual-deck-sidecar`; HEAD `2026.12.25.5`; `origin/main` `2026.12.25.8`.

- [ ] **Step 2: Merge main, giữ sidecar chưa commit**

Run:

```bash
git fetch origin
git merge origin/main
```

Expected: merge thành công hoặc conflict chỉ ở file skin/docs. Không `reset --hard`. Không xóa `dual-deck-sidecar/`.

- [ ] **Step 3: Nếu conflict, giữ phía main cho skin/.8 rồi để dual-deck thêm sau**

Với file skin đã có trên main, lấy bản main. Không lấy `index.html` bản `.5`.

- [ ] **Step 4: Xác nhận version sau merge**

Run:

```bash
rg "AMV_VERSION" src/core/store.version.js
test -d dual-deck-sidecar
```

Expected: `2026.12.25.8`; thư mục sidecar còn.

- [ ] **Step 5: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 1: Alias WAV live cho skin

**Files:**
- Modify: `dual-deck-sidecar/src/server.rs`
- Modify: `dual-deck-sidecar/tests/http_ws.rs`
- Modify: `dual-deck-sidecar/README.md`
- Test: `dual-deck-sidecar/tests/http_ws.rs`

**Interfaces:**
- Consumes: `live_wav` hiện có
- Produces: `GET /dual-deck/live.wav` cùng handler với `/stream/live.wav`

- [ ] **Step 1: Viết test fail**

Thêm vào `dual-deck-sidecar/tests/http_ws.rs`:

```rust
#[test]
fn dual_deck_wav_alias_matches_stream_wav_header() {
    let sidecar = spawn_sidecar();
    let stream = http_body(&http_get_prefix(sidecar.port, "/stream/live.wav", 64));
    let alias = http_body(&http_get_prefix(sidecar.port, "/dual-deck/live.wav", 64));
    assert!(stream.starts_with(b"RIFF"));
    assert_eq!(&alias[..12], &stream[..12]);
}
```

- [ ] **Step 2: Chạy test để thấy fail**

Run:

```bash
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/bin:/opt/homebrew/bin:$PATH"
cd dual-deck-sidecar && cargo test --test http_ws dual_deck_wav_alias_matches_stream_wav_header -- --exact
```

Expected: FAIL vì route chưa có, HTTP không phải 200 hoặc body không phải RIFF.

- [ ] **Step 3: Thêm route**

Trong `dual-deck-sidecar/src/server.rs`, thêm vào router:

```rust
.route("/dual-deck/live.wav", get(live_wav))
```

Giữ `/stream/live.wav`.

Trong README Streams, thêm:

```markdown
- `GET /dual-deck/live.wav` → cùng WAV live với `/stream/live.wav` (skin dùng URL này)
```

- [ ] **Step 4: Chạy lại test**

Run:

```bash
cd dual-deck-sidecar && cargo test --test http_ws dual_deck_wav_alias_matches_stream_wav_header -- --exact
```

Expected: PASS.

- [ ] **Step 5: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 2: Helper URL, fade, điều kiện mix

**Files:**
- Create: `src/features/dual-deck/dual-deck.logic.js`
- Create: `scripts/test-dual-deck.mjs`
- Modify: `src/build.manifest.json`

**Interfaces:**
- Consumes: không
- Produces: `ddLiveUrl`, `isDualDeckPath`, `ddFadeMs`, `ddShouldMix`

- [ ] **Step 1: Viết test fail**

Tạo `scripts/test-dual-deck.mjs`:

```js
#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'src/features/dual-deck/dual-deck.logic.js'), 'utf8');
const ctx = { console, window: {} };
vm.createContext(ctx);
vm.runInContext(src + '\nthis.ddLiveUrl=ddLiveUrl;this.isDualDeckPath=isDualDeckPath;this.ddFadeMs=ddFadeMs;this.ddShouldMix=ddShouldMix;', ctx);

assert.equal(ctx.ddLiveUrl(), 'http://127.0.0.1:47890/dual-deck/live.wav');
assert.equal(ctx.isDualDeckPath('http://127.0.0.1:47890/dual-deck/live.wav'), true);
assert.equal(ctx.isDualDeckPath('http://127.0.0.1:47890/stream/live.wav'), false);
assert.equal(ctx.isDualDeckPath('https://archive.org/download/x/a.flac'), false);

assert.equal(ctx.ddFadeMs(12000, 'eof'), 5000);
assert.equal(ctx.ddFadeMs(12000, 'next'), 5000);
assert.equal(ctx.ddFadeMs(1800, 'next'), 1800);
assert.equal(ctx.ddFadeMs(1800, 'eof'), 0);

const base = {
  playing: true, paused: false, repeatTrack: false, hasNext: true,
  reason: 'eof', durationSec: 191, remainingMs: 5000, healthOk: true,
  outPath: '/tmp/a.flac', inPath: '/tmp/b.flac',
};
assert.equal(ctx.ddShouldMix(base), true);
assert.equal(ctx.ddShouldMix({ ...base, paused: true }), false);
assert.equal(ctx.ddShouldMix({ ...base, repeatTrack: true }), false);
assert.equal(ctx.ddShouldMix({ ...base, hasNext: false }), false);
assert.equal(ctx.ddShouldMix({ ...base, healthOk: false }), false);
assert.equal(ctx.ddShouldMix({ ...base, durationSec: 4.2, reason: 'eof' }), false);
assert.equal(ctx.ddShouldMix({ ...base, durationSec: 4.2, reason: 'next', remainingMs: 1800 }), true);
console.log('test-dual-deck helpers ok');
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `node scripts/test-dual-deck.mjs`

Expected: FAIL vì `src/features/dual-deck/dual-deck.logic.js` chưa có.

- [ ] **Step 3: Viết helper tối thiểu**

Tạo `src/features/dual-deck/dual-deck.logic.js`:

```js
  const DD_PORT = 47890;
  const DD_FADE_MS = 5000;
  const DD_PREFETCH_SEC = 10;

  function ddLiveUrl() {
    return 'http://127.0.0.1:' + DD_PORT + '/dual-deck/live.wav';
  }
  function isDualDeckPath(p) {
    return /^https?:\/\/127\.0\.0\.1:\d+\/dual-deck\//i.test(String(p || ''));
  }
  function ddFadeMs(remainingMs, reason) {
    const left = Math.max(0, Number(remainingMs) || 0);
    if (reason === 'eof') return left >= DD_FADE_MS ? DD_FADE_MS : 0;
    if (reason === 'next') return Math.min(DD_FADE_MS, Math.round(left));
    return 0;
  }
  function ddShouldMix(ctx) {
    if (!ctx || !ctx.playing || ctx.paused || ctx.repeatTrack || !ctx.hasNext || !ctx.healthOk) return false;
    if (!ctx.outPath || !ctx.inPath) return false;
    if (ctx.reason === 'eof' && !(Number(ctx.durationSec) >= 5)) return false;
    return ddFadeMs(ctx.remainingMs, ctx.reason) > 0;
  }
```

File này nằm trong IIFE skin như các `*.logic.js` khác, nên dùng indent 2 space và không `export`.

Thêm vào `src/build.manifest.json` `mainScript`, ngay trước `"src/features/quality-upgrade/quality-upgrade.logic.js"`:

```json
    "src/features/dual-deck/dual-deck.logic.js",
```

- [ ] **Step 4: Chạy test helper**

Run: `node scripts/test-dual-deck.mjs`

Expected: `test-dual-deck helpers ok`

- [ ] **Step 5: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 3: Dual-deck URL không đi stream-proxy / download

**Files:**
- Modify: `src/features/buffer-cache/buffer-cache.logic.js`
- Modify: `src/features/playlist/custom-playlists.view.js`
- Modify: `src/features/archive/archive-queue.logic.js`
- Modify: `scripts/test-dual-deck.mjs`

**Interfaces:**
- Consumes: `isDualDeckPath`, `ddLiveUrl`
- Produces: `amvDirectFallbackPath(ddLiveUrl()) === ddLiveUrl()`; play path không download URL đó

- [ ] **Step 1: Thêm assertion fail vào test**

Nối vào `scripts/test-dual-deck.mjs` trước `console.log`:

```js
const fallbackSrc = fs.readFileSync(path.join(ROOT, 'src/features/buffer-cache/buffer-cache.logic.js'), 'utf8');
assert.match(fallbackSrc, /isDualDeckPath/);
const playRowSrc = fs.readFileSync(path.join(ROOT, 'src/features/playlist/custom-playlists.view.js'), 'utf8');
assert.match(playRowSrc, /isDualDeckPath/);
const aqSrc = fs.readFileSync(path.join(ROOT, 'src/features/archive/archive-queue.logic.js'), 'utf8');
assert.match(aqSrc, /isDualDeckPath/);
assert.doesNotMatch(
  fs.readFileSync(path.join(ROOT, 'src/features/stream-proxy/stream-proxy.logic.js'), 'utf8'),
  /dual-deck/,
);
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `node scripts/test-dual-deck.mjs`

Expected: FAIL `isDualDeckPath` chưa có trong fallback/play path.

- [ ] **Step 3: Sửa fallback và play path**

Trong `amvDirectFallbackPath`, ngay sau `const s = String(pth || ''); if (!s) return '';`:

```js
      if (typeof isDualDeckPath === 'function' && isDualDeckPath(s)) return s;
```

Trong `playRow`, trước nhánh `if (isBufPath(rp) || /^https?:\/\//i.test(rp))`:

```js
    if (typeof isDualDeckPath === 'function' && isDualDeckPath(rp)) return;
```

Trong `aqResolveItemPath`, nếu `overridePath` hoặc `item.url` là dual-deck:

```js
        if (typeof isDualDeckPath === 'function' && isDualDeckPath(ov)) return ov;
```

và với `item.url`:

```js
      if (typeof isDualDeckPath === 'function' && isDualDeckPath(item.url)) return item.url;
```

Không đổi regex `isStrPath`.

- [ ] **Step 4: Chạy lại test**

Run: `node scripts/test-dual-deck.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 4: Runtime sidecar — health, spawn, WS, prefetch, mix

**Files:**
- Modify: `src/features/dual-deck/dual-deck.logic.js`
- Modify: `scripts/test-dual-deck.mjs`

**Interfaces:**
- Consumes: `call`, `callResult` từ `src/core/bridge.js`; helper Task 2
- Produces: `ddEnsure`, `ddPrefetchNext`, `ddStartMix`, `ddFinishMix`, `ddHolding`, `ddLogicalTrack`, `ddNextPath`

- [ ] **Step 1: Thêm test quyết định path và fade window**

Nối vào `scripts/test-dual-deck.mjs`:

```js
vm.runInContext('this.ddNextPath=ddNextPath;this.ddHolding=ddHolding;', ctx);
assert.equal(ctx.ddNextPath({ localCache: '/tmp/b.flac', local: '/music/b.flac', url: 'https://archive.org/download/x/b.flac' }), '/tmp/b.flac');
assert.equal(ctx.ddNextPath({ localCache: '', local: '/music/b.flac', url: 'https://archive.org/download/x/b.flac' }), '/music/b.flac');
assert.equal(ctx.ddNextPath({ localCache: '', local: '', url: 'https://archive.org/download/x/b.flac' }), 'https://archive.org/download/x/b.flac');
assert.equal(ctx.ddHolding(), false);
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `node scripts/test-dual-deck.mjs`

Expected: FAIL `ddNextPath is not defined`.

- [ ] **Step 3: Thêm runtime vào `dual-deck.logic.js`**

Giữ helper Task 2. Thêm state và hàm:

```js
  let ddActive = 'A';
  let ddHold = false;
  let ddLogical = null;
  let ddMixTimer = 0;
  let ddOutPath = '';
  let ddInPath = '';
  let ddInStartSec = 0;
  let ddFadeMsActive = 0;
  let ddWs = null;

  function ddHolding() { return ddHold; }
  function ddLogicalTrack() { return ddLogical; }
  function ddIdleDeck() { return ddActive === 'A' ? 'B' : 'A'; }
  function ddNextPath(item) {
    if (!item) return '';
    if (item.localCache) return String(item.localCache);
    if (item.local) return String(item.local);
    return String(item.url || '');
  }

  async function ddEnsure() {
    try {
      const r = await fetch('http://127.0.0.1:' + DD_PORT + '/health');
      if (r && r.ok) return true;
    } catch (e) {}
    const bin = '/Users/utninh/Working/FoobarReborn/dual-deck-sidecar/target/release/amv-dual-deck';
    try {
      await call('shell.spawn', { executable: bin, args: ['--port', String(DD_PORT)] });
    } catch (e) { return false; }
    try {
      const r2 = await fetch('http://127.0.0.1:' + DD_PORT + '/health');
      return !!(r2 && r2.ok);
    } catch (e2) { return false; }
  }

  function ddWsSend(obj) {
    return new Promise((resolve) => {
      try {
        if (!ddWs || ddWs.readyState !== 1) {
          ddWs = new WebSocket('ws://127.0.0.1:' + DD_PORT + '/ws');
          ddWs.addEventListener('open', () => { ddWs.send(JSON.stringify(obj)); });
        } else ddWs.send(JSON.stringify(obj));
        const onMsg = (ev) => {
          let msg = null;
          try { msg = JSON.parse(String(ev.data || '')); } catch (e) { return; }
          if (!msg || msg.type === 'telemetry') return;
          ddWs.removeEventListener('message', onMsg);
          resolve(msg);
        };
        ddWs.addEventListener('message', onMsg);
        setTimeout(() => resolve({ ok: false, error: 'timeout' }), 8000);
      } catch (e) { resolve({ ok: false, error: String(e) }); }
    });
  }

  async function ddLoad(deck, path) {
    const ack = await ddWsSend({ op: 'load', deck, path });
    return !!(ack && ack.ok);
  }

  async function ddPrefetchNext() {
    if (!(await ddEnsure())) return false;
    const next = typeof ddResolveNextItem === 'function' ? await ddResolveNextItem() : null;
    const inPath = ddNextPath(next);
    const outPath = typeof ddResolveCurrentPath === 'function' ? await ddResolveCurrentPath() : '';
    if (!inPath || !outPath) return false;
    ddOutPath = outPath;
    ddInPath = inPath;
    if (!(await ddLoad(ddActive, outPath))) return false;
    if (!(await ddLoad(ddIdleDeck(), inPath))) return false;
    const played = await ddWsSend({ op: 'play' });
    return !!(played && played.ok);
  }

  async function ddStartMix(reason) {
    const st = await call('playback.getState');
    const pos = await call('playback.getPosition');
    const remainingMs = Math.max(0, ((pos && pos.duration) || 0) - ((pos && pos.position) || 0)) * 1000;
    const ctx = {
      playing: !!(st && st.state === 'playing'),
      paused: !!(st && st.state === 'paused'),
      repeatTrack: !!(order && order.name === 'repeat-track'),
      hasNext: !!ddInPath,
      reason,
      durationSec: (pos && pos.duration) || 0,
      remainingMs,
      healthOk: await ddEnsure(),
      outPath: ddOutPath,
      inPath: ddInPath,
    };
    if (!ddShouldMix(ctx)) return false;
    const fadeMs = ddFadeMs(remainingMs, reason);
    const from = ddActive;
    const to = ddIdleDeck();
    const xf = await ddWsSend({ op: 'crossfade', from, to, ms: fadeMs });
    if (!xf || !xf.ok) return false;
    ddHold = true;
    ddLogical = track;
    ddFadeMsActive = fadeMs;
    ddInStartSec = fadeMs / 1000;
    ddActive = to;
    await call('playlist.playPath', { path: ddLiveUrl() }).catch(() => null);
    const playedLive = await call('playback.getState');
    if (!playedLive) {
      ddHold = false;
      return false;
    }
    if (ddMixTimer) clearTimeout(ddMixTimer);
    ddMixTimer = setTimeout(() => { ddFinishMix().catch(() => {}); }, fadeMs);
    return true;
  }

  async function ddFinishMix() {
    if (ddMixTimer) { clearTimeout(ddMixTimer); ddMixTimer = 0; }
    const path = ddInPath;
    const seekTo = ddInStartSec;
    ddHold = false;
    if (!path) return false;
    const played = await call('playlist.playPath', { path });
    if (!played) {
      await call('playback.next');
      return false;
    }
    const seeked = await call('playback.setPosition', { position: seekTo });
    if (!seeked) await call('playback.setPosition', { position: 0 });
    ddLogical = null;
    return true;
  }
```

`playlist.playPath` phải được kiểm tra trên bridge thật lúc làm task này. Nếu bridge không có `playlist.playPath`, dùng playlist tạm 1 hàng giống Now Playing, phát URL/file đó, không ghi vào playlist người dùng đang mở. Ghi rõ nhánh đã chọn bằng comment một dòng trong file.

Thêm `ddResolveCurrentPath` / `ddResolveNextItem` ngay trong file này:

- Current: `track.absolutePath || track.path`, nếu remote thì lấy cache path khi `bufIsReady`.
- Next: user queue item đầu nếu `window.__amvUserQueue.count() > 0`; không thì archive/downcode queue index+1; không thì playlist index+1. Repeat playlist và đang ở hàng cuối thì next là hàng 0.

Poll vị trí mỗi 250 ms khi `state === 'playing'` và không `ddHold`: còn `<= 10` giây thì `ddPrefetchNext()` một lần cho bài hiện tại; còn `<= 5` giây thì `ddStartMix('eof')`.

- [ ] **Step 4: Chạy test helper + path**

Run: `node scripts/test-dual-deck.mjs`

Expected: PASS. Test này không cần foobar.

- [ ] **Step 5: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 5: Gắn Next, hết bài, Previous

**Files:**
- Modify: `src/components/player-controls/player-controls.view.js`
- Modify: `src/features/archive/archive-queue.logic.js`
- Modify: `src/features/buffer-cache/browse-prefetch.logic.js`
- Modify: `src/features/queue/user-queue.logic.js`
- Modify: `src/features/app/preamble.view.js`
- Modify: `scripts/test-dual-deck.mjs`

**Interfaces:**
- Consumes: `ddStartMix('next')`, `ddStartMix('eof')`, `ddHolding`, `ddLogicalTrack`
- Produces: Next/EOF đi mix trước; Previous không gọi `ddStartMix`

- [ ] **Step 1: Thêm assertion wiring**

Nối vào `scripts/test-dual-deck.mjs`:

```js
const nextSrc = fs.readFileSync(path.join(ROOT, 'src/components/player-controls/player-controls.view.js'), 'utf8');
assert.match(nextSrc, /ddStartMix\('next'\)/);
assert.doesNotMatch(nextSrc.split('btnPrev.addEventListener')[1].split('btnNext.addEventListener')[0], /ddStartMix/);
const preSrc = fs.readFileSync(path.join(ROOT, 'src/features/app/preamble.view.js'), 'utf8');
assert.match(preSrc, /ddHolding/);
assert.match(preSrc, /ddStartMix\('eof'\)/);
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `node scripts/test-dual-deck.mjs`

Expected: FAIL vì Next/preamble chưa gọi dual-deck.

- [ ] **Step 3: Sửa Next**

Đầu handler `btnNext`:

```js
    if (typeof ddStartMix === 'function' && await ddStartMix('next')) return;
```

Giữ nguyên Previous, không thêm `ddStartMix`.

`aqStep(1)`, `bufStep(1)`, `uqPlay`, và nhánh user-queue Next cũng gọi:

```js
    if (typeof ddStartMix === 'function' && await ddStartMix('next')) return true;
```

`aqStep(-1)` / `bufStep(-1)` không gọi mix.

- [ ] **Step 4: Sửa hết bài và giữ UI**

Trong `preamble.view.js` `playback:stopped` nhánh `eof`, trước `aqStep(1)` / next hiện tại:

```js
      if (typeof ddStartMix === 'function') {
        ddStartMix('eof').then((ok) => { if (!ok && typeof aqStep === 'function') aqStep(1); }).catch(() => {});
        return;
      }
```

Chỉ dùng nhánh này khi dual-deck chưa kịp mix ở mốc 5 giây. Nếu poll 250 ms đã mix, eof không được cắt thêm.

`playback:trackChanged`:

```js
    if (typeof ddHolding === 'function' && ddHolding()) {
      const logical = typeof ddLogicalTrack === 'function' ? ddLogicalTrack() : null;
      if (logical) track = logical;
      syncAll();
      return;
    }
```

Seek UI khi đang hold: lấy vị trí logic = vị trí bài ra tại lúc bắt đầu mix + thời gian đã mix, không lấy duration stream.

- [ ] **Step 5: Pause và seek khi đang mix**

Trong `dual-deck.logic.js`:

- `playback:paused` khi `ddHold`: gửi `{op:'pause'}`.
- play lại khi `ddHold`: gửi `{op:'play'}`.
- `playback:seeked` khi `ddHold` và seek không phải do `ddFinishMix`: hủy timer, `ddHold = false`, phát lại `ddOutPath`, rồi `playback.setPosition` theo seek người dùng.

- [ ] **Step 6: Chạy test wiring**

Run: `node scripts/test-dual-deck.mjs`

Expected: PASS.

- [ ] **Step 7: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 6: Build skin và test hồi quy

**Files:**
- Modify: `webview-ui/AppleMusicVinyl/index.html` chỉ bằng `node scripts/build-skin.mjs`
- Modify: `AppleMusicCD/webview-ui/AppleMusicVinyl/index.html` chỉ bằng cùng lệnh build
- Test: `scripts/test-dual-deck.mjs`, `scripts/test-build-skin.mjs`, `scripts/test-design-tokens.mjs`

**Interfaces:**
- Consumes: mọi file Task 1–5
- Produces: hai `index.html` giống hệt, chứa `isDualDeckPath` và `/dual-deck/live.wav`

- [ ] **Step 1: Build**

Run:

```bash
node scripts/build-skin.mjs
node scripts/build-skin.mjs --check
node scripts/test-build-skin.mjs
node scripts/test-design-tokens.mjs
node scripts/test-dual-deck.mjs
node scripts/test-audio-fade.mjs
```

Expected: tất cả exit 0. `--check` báo hai output khớp.

- [ ] **Step 2: Xác nhận version không bị hạ**

Run: `rg "AMV_VERSION = " src/core/store.version.js webview-ui/AppleMusicVinyl/index.html`

Expected: `2026.12.25.8`.

- [ ] **Step 3: Không cài đè profile**

Không chạy `install.sh`. Không copy `index.html` vào `~/Library/foobar2000-v2`.

- [ ] **Step 4: Commit**

Bỏ qua, trừ khi người dùng yêu cầu commit.

---

### Task 7: Nghe trên foobar khi người dùng bảo cài bản test

**Files:**
- None bắt buộc. Chỉ chạy khi người dùng yêu cầu nghe trên foobar đang mở.

**Interfaces:**
- Consumes: binary `dual-deck-sidecar/target/release/amv-dual-deck`, skin đã build `v2026.12.25.8`
- Produces: xác nhận nghe mix 5 giây

- [ ] **Step 1: Build release sidecar**

Run:

```bash
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/bin:/opt/homebrew/bin:$PATH"
cd dual-deck-sidecar && cargo build --release
curl -sS http://127.0.0.1:47890/health
```

Expected: health `{"ok":true,"amv":"dual-deck","port":47890}` sau khi process chạy. Nếu port đang giữ process cũ chưa có alias, dừng process đó rồi chạy binary mới.

- [ ] **Step 2: Chỉ cài skin nếu người dùng yêu cầu và version build là `2026.12.25.8`**

Không tự copy đè `~/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html`.

- [ ] **Step 3: Checklist nghe**

- Album local: hết bài, mix 5 giây, bài kế từ khoảng giây thứ 5.
- Next giữa bài: mix 5 giây.
- Previous: không mix.
- Tắt sidecar: Next cắt bài như cũ.

---

## Self-review

Spec coverage:

- Mix 5 giây hết bài / Next: Task 4, Task 5
- Previous không mix: Task 5
- URL `/dual-deck/live.wav`: Task 1, Task 3
- Không `isStrPath` / không download: Task 3
- Prefetch 10 giây: Task 4
- Fallback: Task 4 `ddStartMix` trả false
- UI giữ metadata: Task 5
- Pause/seek khi mix: Task 5
- Không đè skin `.5`: Task 0, Task 6, Task 7
- Không lossless upgrade / không OTA / không commit mặc định: Global Constraints

Không còn TBD. Tên hàm thống nhất `ddStartMix`, `ddHolding`, `isDualDeckPath`.
