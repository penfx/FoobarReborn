# Now Playing Screen (UI Phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Now Playing screen so the queue really drives foobar2000 and everything right of the queue is centered on one axis.

**Architecture:** A new `user-queue.logic.js` wraps foobar2000's native playback queue (read `queue.get`, write `gf/queue.*`). The old skin queue store stays only as the read-only "context" list behind "Sau đó". The panel renders three sections; the stage keeps vinyl, tonearm, lyrics and mini CD but gets tabs, a new card and a new `layout()`.

**Tech Stack:** Vanilla JS/CSS skin assembled from `src/` by `scripts/build-skin.mjs`; `foo_js_panel` 1.20.0 bridge; `playwright-core` + system Chrome for tests.

**Spec:** `docs/superpowers/specs/2026-12-24-amv-ui-ux-redesign-design.md`, section 6.

## Global Constraints

- Branch `feat/ui-phase-1`. Local commits only: **no push, no OTA release, no version bump**.
- Never edit built `index.html`. After any `src/` change: `node scripts/build-skin.mjs && node scripts/build-skin.mjs --check`. Commit both built copies.
- Every `.js`/`.css` under `src/` is listed in `src/build.manifest.json`.
- The main IIFE starts in `preamble.view.js` and **closes at the end of `history.view.js`**. Later files (`now-playing/*`, `library-shell`, `marquee`) are their own IIFEs and only see `window` globals. New shared names must be prefixed (`uq*`) and listed **before** `history.view.js`.
- Every new UI string exists in both VI and EN blocks of `src/core/i18n.view.js`.
- Tests need: `export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"` and run as `env -u PLAYWRIGHT_BROWSERS_PATH node scripts/<test>.mjs`.
- Commits: author and committer `Luyen Ninh <luyen.ninh@ubisen.net>`, only trailer `Co-authored-by: Luyen Ninh <luyen.ninh@ubisen.net>`. Cursor injects its own trailer into `git commit`, so commit with this script (save as `/tmp/amv-commit.sh`):

```sh
#!/bin/sh
set -e
export GIT_AUTHOR_NAME="Luyen Ninh" GIT_AUTHOR_EMAIL="luyen.ninh@ubisen.net"
export GIT_COMMITTER_NAME="Luyen Ninh" GIT_COMMITTER_EMAIL="luyen.ninh@ubisen.net"
parent=$(git rev-parse HEAD)
new=$(printf '%s\n\nCo-authored-by: Luyen Ninh <luyen.ninh@ubisen.net>\n' "$1" | git commit-tree "$(git write-tree)" -p "$parent")
git update-ref HEAD "$new"
git log -1 --format='%h %an | %cn%n%B'
```

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `scripts/probe-queue.js` | create | One-off check of queue behaviour on real foobar2000 |
| `scripts/test-now-playing.mjs` | create | Browser tests for this phase, one section per task |
| `src/features/queue/user-queue.logic.js` | create | foobar2000 playback queue: read, add, move, remove, clear, play |
| `src/features/now-playing/now-playing.logic.js` | modify | Context list only; mutators and persistence removed |
| `src/features/now-playing/now-playing.view.js` | modify | Three-section panel, drag, open/close rules |
| `src/features/library-shell/library-shell.{css,view.js}` | modify | Panel layout, overlay, Esc order, background |
| `src/features/app/preamble.view.js` | modify | Tabs, `layout()` |
| `src/components/vinyl-disc/vinyl-disc.css` | modify | Lyrics tab hides disc and cover |
| `src/shell/body.html` | modify | Popups moved out, toolbar, panel, tabs, card |
| `src/components/player-controls/*`, `src/features/history/history-panel.css` | modify | Tabs and card styling, Next defers to queue |
| `src/features/{playlist,favorites,downcode,session,sleep-timer}/*` | modify | Menu items and small hooks |

---

### Task 1: Probe the queue on real foobar2000 (gate)

**Files:** Create: `scripts/probe-queue.js`

**Interfaces:** Produces: a yes/no on "playback resumes after the previous position", on which Tasks 3–4 depend.

Source of `foo_js_panel` v1.20.0 already confirms names and parameters (`queue.get`, `gf/queue.add {tracks:[{path,subsong}]}`, `gf/queue.remove {indexes}`, `gf/queue.reorder {order}`, `queue.clear`). Only foobar2000 core behaviour is unknown.

- [ ] **Step 1: Write `scripts/probe-queue.js`**

```js
// Run inside the skin on a real foobar2000 (MCP web_evaluate, or Safari Web Inspector console).
// Precondition: a playlist with 6+ short local tracks is playing, shuffle off.
// It plays a few tracks, edits the playback queue, and clears the queue at the end.
(async () => {
  const fb = window.fb2k;
  const call = (m, p) => fb.invoke(m, p || {});
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const events = [];
  const offs = ['playback:queueChanged', 'playback:trackChanged'].map((ev) =>
    fb.on(ev, (d) => events.push([Math.round(performance.now()), ev, (d && (d.origin || d.title)) || ''])));
  const title = async () => { const r = await call('playback.getCurrentTrack'); return r && r.track ? r.track.title : null; };
  const queued = async () => (await call('queue.get')).items.map((t) => t.title);
  const out = {};
  const loc = await call('playback.getCurrentTrackIndex');
  const rows = (await call('playlist.getTracks', { playlistGuid: loc.playlistGuid, start: loc.index, count: 6, fields: ['path', 'absolutePath', 'title'] })).tracks;
  const ref = (t) => ({ path: t.absolutePath || t.path });
  await call('queue.clear');
  await call('gf/queue.add', { tracks: [ref(rows[3]), ref(rows[4])] });
  out.added = await queued();
  await call('gf/queue.reorder', { order: [1, 0] });
  out.reordered = await queued();
  await call('gf/queue.remove', { indexes: [0] });
  out.removed = await queued();
  out.expectQueued = rows[3].title;
  await call('playback.next'); await wait(1500);
  out.playedQueued = await title();
  out.locationWhileQueued = await call('playback.getCurrentTrackIndex');
  await call('playback.next'); await wait(1500);
  out.expectResume = rows[1].title;
  out.resumed = await title();
  await call('playback.stop'); await wait(500);
  await call('gf/queue.add', { tracks: [ref(rows[5])] });
  await call('playback.next'); await wait(1500);
  out.expectFromStopped = rows[5].title;
  out.fromStopped = await title();
  await call('queue.clear');
  offs.forEach((off) => off && off());
  out.events = events;
  return JSON.stringify(out, null, 2);
})()
```

- [ ] **Step 2: Run it** — needs the user: either enable the MCP server (foobar2000 Preferences → JS Panel) and share the setup line so `web_evaluate` can be used, or paste the file into Safari → Develop → foobar2000 console. Ask before running: it changes playback and makes sound.

- [ ] **Step 3: Gate**

Expected: `reordered` is the reverse of `added`; `removed` has one title; `playedQueued == expectQueued`; `resumed == expectResume`; `fromStopped == expectFromStopped`.

If `resumed` differs: **stop and tell the user**; the "Sau đó" model needs a new decision. If only `fromStopped` differs: in Task 3 `uqPlay`, call `playback.play` when `state === 'stopped'`, then continue.

- [ ] **Step 4: Commit**

```bash
git add scripts/probe-queue.js && sh /tmp/amv-commit.sh "test: probe foobar2000 playback queue behaviour"
```

---

### Task 2: Menus, toast and sleep popup visible in Library

They live inside `#stage`, which is translated off-screen in Library mode (verified: row menu top 1103px in an 800px window).

**Files:**
- Create: `scripts/test-now-playing.mjs`
- Modify: `src/shell/body.html`, `src/features/history/history-panel.css`, `src/features/sleep-timer/sleep-timer.view.js`

**Interfaces:** Produces: test helpers `open(width, height)`, `ok(cond, name, detail)`, mock state `window.__m {tracks, cur, live, st, order, queue, calls}` and `window.__fire(event, data)`.

- [ ] **Step 1: Create the test harness with the first section**

```js
#!/usr/bin/env node
// Now Playing phase: popups, playback queue, panel, tabs. Mock foobar2000 with a native-like playback queue.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const html = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m, d); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (i) => ({ path: '/m/t' + i + '.flac', absolutePath: '/m/t' + i + '.flac', subsong: 0, title: 'Track ' + i, artist: 'Artist', album: 'Al', duration: 200 });
  const L = {};
  const M = { tracks: [1, 2, 3, 4, 5].map(mk), cur: 0, live: null, st: 'playing', order: 'default', queue: [], calls: [] };
  const fire = (ev, a) => (L[ev] || []).forEach((f) => f(a));
  const now = () => M.live || M.tracks[M.cur];
  const find = (p) => M.tracks.find((t) => t.path === p) || Object.assign(mk(0), { path: p, absolutePath: p, title: p });
  const changed = (origin) => fire('playback:queueChanged', { origin });
  window.__m = M;
  window.__fire = fire;
  window.fb2k = {
    async invoke(m, p = {}) {
      M.calls.push({ m, p });
      const done = { success: true };
      if (m === 'queue.get') return { success: true, count: M.queue.length, items: M.queue.map((t, i) => Object.assign({ queueIndex: i }, t)) };
      if (m === 'gf/queue.add') { for (const r of p.tracks) M.queue.push(find(r.path)); changed('user_added'); return done; }
      if (m === 'gf/queue.remove') { M.queue = M.queue.filter((t, i) => !p.indexes.includes(i)); changed('user_removed'); return done; }
      if (m === 'gf/queue.reorder') { M.queue = p.order.map((i) => M.queue[i]); changed('user_added'); return done; }
      if (m === 'queue.clear') { M.queue = []; changed('user_removed'); return done; }
      if (m === 'playback.next') {
        if (M.queue.length) { M.live = M.queue.shift(); changed('playback_advance'); }
        else { M.live = null; M.cur = Math.min(M.cur + 1, M.tracks.length - 1); }
        M.st = 'playing'; fire('playback:trackChanged', now()); return done;
      }
      if (m === 'playlist.playTrack') { M.live = null; M.cur = p.index; M.st = 'playing'; fire('playback:trackChanged', now()); return done; }
      if (m === 'playback.getState') return { success: true, state: M.st };
      if (m === 'playback.getCurrentTrack') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, track: now() };
      if (m === 'playback.getCurrentTrackIndex') return M.st === 'stopped' || M.live ? { success: true, found: false } : { success: true, found: true, playlistGuid: 'g1', index: M.cur };
      if (m === 'playback.getPlaybackOrder') return { success: true, orderName: M.order, orderIndex: 0 };
      if (m === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (m === 'playlist.getAll') return { success: true, playlists: [{ guid: 'g1', name: 'Main', trackCount: M.tracks.length }] };
      if (m === 'playlist.getActive') return { success: true, guid: 'g1' };
      if (m === 'playlist.getTracks') return { success: true, tracks: M.tracks.slice(p.start || 0), total: M.tracks.length };
      if (m === 'titleformat.eval') return { success: true, result: '' };
      return done;
    },
    on(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
  };
}

const srv = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(html); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + srv.address().port + '/';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, headless: true });
const errors = [];
async function open(width = 1280, height = 800) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript(mockInit);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__amvShell && window.__amvNowPlaying && window.__amvNowPlaying.adoptQueue);
  await sleep(2400);
  return page;
}
const close = (page) => page.context().close();

// ---- popups are visible in library mode ----
{
  const p = await open();
  await p.click('#plList .plRow:nth-child(3)', { button: 'right' });
  const r = await p.evaluate(() => { const b = document.getElementById('rowCtxMenu').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: innerHeight }; });
  ok(r.top >= 0 && r.bottom <= r.h && r.bottom > r.top, 'popups: row menu visible in library', JSON.stringify(r));
  await close(p);
}

ok(errors.length === 0, 'no page errors', errors.join(' | '));
await browser.close();
srv.close();
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
```

Later tasks insert their sections **above** the `no page errors` line.

- [ ] **Step 2: Run** `env -u PLAYWRIGHT_BROWSERS_PATH node scripts/test-now-playing.mjs` — Expected: FAIL `popups: row menu visible in library`.

- [ ] **Step 3: Move the three elements out of the stage**

In `src/shell/body.html` cut the whole `<div id="amvToast">`, `<div id="rowCtxMenu">` and `<div id="sleepPop">…</div>` blocks from inside `#stage` and paste them unchanged right after `<div id="addPlPicker" …></div>`.

In `src/features/history/history-panel.css`: in `#amvToast` change `position: absolute` → `position: fixed` and `z-index: 40` → `z-index: 95`; add after `#amvToast.show`:

```css
  #app.amv-lib-mode ~ #amvToast { bottom: 100px; }
```

In `#sleepPop` change `position: absolute; z-index: 30;` → `position: fixed; z-index: 85;`.

In `src/features/sleep-timer/sleep-timer.view.js` replace `positionSleepPop` and the open line:

```js
  function positionSleepPop() {
    const br = sleepBtn.getBoundingClientRect();
    const w = sleepPop.offsetWidth, h = sleepPop.offsetHeight;
    sleepPop.style.top = Math.max(8, Math.round(br.top - h - 8)) + 'px';
    sleepPop.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, br.left))) + 'px';
  }
```

```js
    if (open) { renderSleep(); positionSleepPop(); }
```

- [ ] **Step 4: Build, run the test** — Expected: 2 passed. Also run `scripts/test-ui-smoke.mjs` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add scripts/test-now-playing.mjs src webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "fix: show row menu, toast and sleep popup in library mode"
```

---

### Task 3: foobar2000 playback queue module

**Files:**
- Create: `src/features/queue/user-queue.logic.js`
- Modify: `src/build.manifest.json`, `AGENTS.md` (directory map: add `queue/user-queue.logic.js`), `src/core/i18n.view.js`, `scripts/test-now-playing.mjs`

**Interfaces:**
- Consumes: `callResult(method, params)`, `call`, `on` (bridge), `isStrPath`, `isBufPath`, `showToast`, `T`, `window.__amvBus`.
- Produces: `window.__amvUserQueue = { supported(), items(), count(), isPlayingQueued(), refresh(), addNext(tracks), addLast(tracks), move(from, to), remove(i), clear(), play(i), canQueue(path) }` (`tracks`: `[{path, subsong}]`; writers resolve to `true`/`false`); global `uqMenuItems(tracks)` returning context-menu items; bus event `userqueue:changed`.

- [ ] **Step 1: Add the failing test section**

```js
// ---- playback queue writes go to foobar2000 ----
{
  const p = await open();
  const r = await p.evaluate(async () => {
    const q = window.__amvUserQueue;
    if (!q) return {};
    const t = (i) => [{ path: '/m/t' + i + '.flac' }];
    const names = () => window.__m.queue.map((x) => x.title).join(',');
    await q.addLast(t(3)); await q.addLast(t(4)); await q.addNext(t(5));
    const added = names();
    await q.move(0, 2); const moved = names();
    await q.remove(1); const removed = names();
    const remote = q.canQueue('https://example.com/a.flac');
    await q.clear();
    return { added, moved, removed, remote, cleared: names(), count: q.count() };
  });
  ok(r.added === 'Track 5,Track 3,Track 4', 'queue: add last and add next', r.added);
  ok(r.moved === 'Track 3,Track 4,Track 5', 'queue: move', r.moved);
  ok(r.removed === 'Track 3,Track 5', 'queue: remove', r.removed);
  ok(r.remote === false, 'queue: remote URL cannot be queued');
  ok(r.cleared === '' && r.count === 0, 'queue: clear', r.cleared);
  await close(p);
}
```

- [ ] **Step 2: Run** — Expected: FAIL on the five `queue:` lines.

- [ ] **Step 3: Write `src/features/queue/user-queue.logic.js`**

```js
  // foobar2000's own playback queue ("Play next" / "Add to queue"); it plays before the playlist.
  // Items are added by file path (gf/queue.add) so they keep no playlist position, and playback
  // resumes where it was once the queue is empty.
  const UQ_ADVANCE_WINDOW_MS = 500;
  let uqItems = [];
  let uqSupported = false;
  let uqChain = Promise.resolve();
  let uqAdvancedAt = 0, uqChangedAt = 0, uqPlaying = false;

  async function uqRefresh() {
    const r = await callResult('queue.get');
    if (!r.ok) { if (r.code === 'METHOD_NOT_FOUND') uqSupported = false; return uqItems; }
    uqSupported = true;
    uqItems = (Array.isArray(r.data.items) ? r.data.items : []).map((t) => Object.assign({}, t, { path: t.absolutePath || t.path || '' }));
    if (window.__amvBus) window.__amvBus.emit('userqueue:changed');
    return uqItems;
  }
  // Writes run one at a time: "add next" is an add followed by a reorder.
  function uqRun(job) {
    const next = uqChain.then(job).catch(() => false);
    uqChain = next;
    return next;
  }
  async function uqWrite(method, params) {
    const r = await callResult(method, params);
    if (!r.ok && r.code === 'METHOD_NOT_FOUND') uqSupported = false;
    return r.ok;
  }
  function uqCanQueue(path) {
    const p = String(path || '');
    return !!p && !/^https?:\/\//i.test(p) && !isStrPath(p) && !isBufPath(p);
  }
  function uqAdd(tracks, atFront) {
    return uqRun(async () => {
      const before = (await uqRefresh()).length;
      const refs = tracks.map((t) => ({ path: String(t.path || ''), subsong: t.subsong || 0 }));
      if (!(await uqWrite('gf/queue.add', { tracks: refs }))) return false;
      const total = (await uqRefresh()).length;
      if (total <= before) return false;
      if (!atFront || !before) return true;
      const perm = [...Array(total).keys()];
      perm.unshift(...perm.splice(before));
      const moved = await uqWrite('gf/queue.reorder', { order: perm });
      await uqRefresh();
      return moved;
    });
  }
  function uqMove(from, to) {
    return uqRun(async () => {
      const n = (await uqRefresh()).length;
      if (from < 0 || from >= n || to < 0 || to >= n || from === to) return false;
      const perm = [...Array(n).keys()];
      perm.splice(to, 0, perm.splice(from, 1)[0]);
      const moved = await uqWrite('gf/queue.reorder', { order: perm });
      await uqRefresh();
      return moved;
    });
  }
  function uqRemove(i) {
    return uqRun(async () => {
      const removed = await uqWrite('gf/queue.remove', { indexes: [i] });
      await uqRefresh();
      return removed;
    });
  }
  function uqClear() {
    return uqRun(async () => {
      const cleared = await uqWrite('queue.clear');
      await uqRefresh();
      return cleared;
    });
  }
  // Play a queued item now: move it to the front, then let foobar2000 advance.
  async function uqPlay(i) {
    if (i > 0 && !(await uqMove(i, 0))) return false;
    if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
    return uqWrite('playback.next');
  }
  function uqMenuItems(tracks) {
    if (!uqSupported || !tracks.every((t) => uqCanQueue(t.path))) return [];
    const add = async (atFront) => {
      const done = await uqAdd(tracks, atFront);
      showToast(T(done ? 'queue.added' : 'queue.addFail'), { ms: 2200, err: !done });
    };
    return [
      { label: T('queue.addNext'), action: () => add(true) },
      { label: T('queue.addLast'), action: () => add(false) },
    ];
  }
  // A track change that comes with a "playback_advance" (either order) is a queued item playing.
  on('playback:queueChanged', (e) => {
    if (e && e.origin === 'playback_advance') {
      uqAdvancedAt = Date.now();
      if (uqAdvancedAt - uqChangedAt < UQ_ADVANCE_WINDOW_MS) uqPlaying = true;
    }
    uqRefresh();
  });
  on('playback:trackChanged', () => {
    uqChangedAt = Date.now();
    uqPlaying = uqChangedAt - uqAdvancedAt < UQ_ADVANCE_WINDOW_MS;
    uqRefresh();
  });
  window.__amvUserQueue = {
    supported: () => uqSupported, items: () => uqItems.slice(), count: () => uqItems.length,
    isPlayingQueued: () => uqPlaying, refresh: uqRefresh, canQueue: uqCanQueue,
    addNext: (tracks) => uqAdd(tracks, true), addLast: (tracks) => uqAdd(tracks, false),
    move: uqMove, remove: uqRemove, clear: uqClear, play: uqPlay,
  };
  uqRefresh();
```

In `src/build.manifest.json` add `"src/features/queue/user-queue.logic.js",` in `mainScript` directly before `"src/features/history/history.view.js",` (the main IIFE ends in that file; `now-playing.logic.js` is a separate IIFE).

In `src/core/i18n.view.js` add to the VI block:

```js
      'queue.addNext': 'Phát tiếp theo',
      'queue.addLast': 'Thêm vào hàng đợi',
      'queue.added': 'Đã thêm vào hàng đợi',
      'queue.addFail': 'Không thêm được vào hàng đợi',
```

and to the EN block:

```js
      'queue.addNext': 'Play next',
      'queue.addLast': 'Add to queue',
      'queue.added': 'Added to queue',
      'queue.addFail': 'Could not add to queue',
```

- [ ] **Step 4: Build, run** `test-now-playing.mjs`, `test-build-skin.mjs`, `test-i18n.mjs` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src scripts AGENTS.md webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "feat: foobar2000 playback queue module"
```

---

### Task 4: Skin auto-advance defers to the queue

**Files:**
- Modify: `src/components/player-controls/player-controls.view.js` (btnNext), `src/features/app/preamble.view.js` (`playback:stopped`), `src/features/downcode/downcode.logic.js` (`playback:stopped`), `src/features/now-playing/now-playing.logic.js` (`followLiveTrack`), `scripts/test-now-playing.mjs`

**Interfaces:** Consumes `window.__amvUserQueue.count()` / `.isPlayingQueued()`.

- [ ] **Step 1: Add the failing test section**

```js
// ---- Next and end-of-track use the queue even while a skin queue is active ----
{
  const p = await open();
  await p.evaluate(async () => {
    window.__amvNb65.setQueue(window.__m.tracks.map((t) => ({ local: t.path, title: t.title })), 0, 'Yêu thích');
    await window.__amvUserQueue.addLast([{ path: '/m/t4.flac' }]);
    window.__amvShell.openNowPlaying();
    window.__m.calls.length = 0;
  });
  // end of track first: the context track is still current, so the old code would advance the skin queue
  await p.evaluate(() => { window.__fire('playback:stopped', { reason: 'eof' }); });
  await sleep(900);
  ok(await p.evaluate(() => !window.__m.calls.some((c) => /^playlist\.(create|clear|addPaths|playTrack)$/.test(c.m))), 'defer: end of track does not advance the skin queue');
  await p.click('#btnNext');
  await sleep(900);
  const r = await p.evaluate(() => ({
    next: window.__m.calls.some((c) => c.m === 'playback.next'),
    jumped: window.__m.calls.some((c) => c.m === 'playlist.playTrack'),
    title: document.getElementById('title').textContent,
    index: window.__amvNowPlaying.getQueue().index,
  }));
  ok(r.next && !r.jumped && r.title === 'Track 4', 'defer: Next plays the queued track', JSON.stringify(r));
  ok(r.index === 0, 'defer: context position stays while a queued track plays', String(r.index));
  await close(p);
}
```

- [ ] **Step 2: Run** — Expected: FAIL on the `defer:` lines.

- [ ] **Step 3: Implement**

`player-controls.view.js`, in the `btnNext` handler, after the `lsRestoredShowing` line:

```js
    if (window.__amvUserQueue && window.__amvUserQueue.count() > 0) { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.next'); return; }
```

`preamble.view.js`, `playback:stopped`, replace the `if` condition:

```js
    if (e && e.reason === 'eof' && !(window.__amvUserQueue && window.__amvUserQueue.count() > 0) && typeof aqQueueActiveForCurrent === 'function' && activeArchiveQueue && activeArchiveQueue.index < activeArchiveQueue.items.length - 1) {
```

`downcode.logic.js`, `playback:stopped`, after the `reason !== 'eof'` line:

```js
    if (window.__amvUserQueue && window.__amvUserQueue.count() > 0) return;
```

`now-playing.logic.js`, first line of `followLiveTrack`:

```js
      if (window.__amvUserQueue && window.__amvUserQueue.isPlayingQueued()) return;
```

- [ ] **Step 4: Build, run** `test-now-playing.mjs` and `test-now-playing-repeat.mjs` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src scripts webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "fix: let foobar2000 play queued tracks before the skin queue advances"
```

---

### Task 5: "Phát tiếp theo" / "Thêm vào hàng đợi" menu items

**Files:**
- Modify: `src/features/playlist/custom-playlists.view.js` (two `openRowCtxMenu` calls), `src/features/favorites/favorites.view.js` (one), `scripts/test-now-playing.mjs`

**Interfaces:** Consumes `uqMenuItems(tracks)`. `custom-playlists.view.js` runs inside the main IIFE, so it can call `uqMenuItems` directly. `favorites.view.js` also runs inside that IIFE. No `⋯` menu exists in the skin today; phase 5 adds it to the lists.

- [ ] **Step 1: Add the failing test section**

```js
// ---- row menu adds to the queue ----
{
  const p = await open();
  await p.click('#plList .plRow:nth-child(3)', { button: 'right' });
  const labels = await p.evaluate(() => [...document.querySelectorAll('#rowCtxMenu .ctxItem')].map((b) => b.textContent));
  ok(labels.includes('Phát tiếp theo') && labels.includes('Thêm vào hàng đợi'), 'menu: queue items present', labels.join('|'));
  await p.click('#rowCtxMenu .ctxItem:has-text("Thêm vào hàng đợi")', { timeout: 3000 }).catch(() => {});
  await sleep(400);
  const q = await p.evaluate(() => window.__m.queue.map((t) => t.title).join(','));
  ok(q === 'Track 3', 'menu: add to queue', q);
  await close(p);
}
```

- [ ] **Step 2: Run** — Expected: FAIL on the `menu:` lines.

- [ ] **Step 3: Implement** — in both playlist menus add this line between the play item and the delete item:

```js
          ...uqMenuItems([{ path: row.absolutePath || row.path, subsong: row.subsong || 0 }]),
```

and in the favorites menu:

```js
          ...uqMenuItems([{ path: f.path, subsong: f.subsong || 0 }]),
```

- [ ] **Step 4: Build, run** — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src scripts webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "feat: play next and add to queue in track menus"
```

---

### Task 6: Three-section queue panel

**Files:**
- Modify: `src/shell/body.html`, `src/features/now-playing/now-playing.view.js`, `now-playing.logic.js`, `now-playing.css`, `src/features/app/preamble.view.js` (`syncAll`), `src/core/i18n.view.js`, `scripts/test-now-playing.mjs`, `scripts/test-library-now-playing.mjs`, `scripts/test-ui-smoke.mjs`

**Interfaces:**
- Consumes `window.__amvUserQueue`, `getQueue()`, `playQueueIndex(i, track)`.
- Produces DOM: `.npQSec` headers, `.npQEmpty`, `.npQRow.playing` (current), `.npQRow.npQUser[data-u]`, context rows `.npQRow[data-i]`. `__amvNowPlaying` no longer has `playNext`, `addToQueue`, `removeFromQueue`, `moveQueueItem`, `clearQueue`, `reload`.

- [ ] **Step 1: Add the failing test section**

```js
// ---- three-section panel ----
{
  const p = await open();
  const snap = () => p.evaluate(() => ({
    secs: [...document.querySelectorAll('#npQueueList .npQSec > span:first-child')].map((e) => e.textContent),
    rows: [...document.querySelectorAll('#npQueueList .npQRow')].map((r) => (r.classList.contains('playing') ? '*' : r.classList.contains('npQUser') ? '+' : '') + r.querySelector('.npQTt').textContent),
    empty: [...document.querySelectorAll('#npQueueList .npQEmpty')].map((e) => e.textContent),
    badge: document.getElementById('npQueueBadge').dataset.empty === '1' ? '' : document.getElementById('npQueueBadge').textContent,
    live: window.__m.live && window.__m.live.title,
  }));
  await p.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(700);
  let s = await snap();
  ok(s.secs.join('|') === 'Đang phát|Phát tiếp theo|Sau đó, từ: Main', 'panel: three sections', s.secs.join('|'));
  ok(s.rows.join() === '*Track 1,Track 2,Track 3,Track 4,Track 5' && s.badge === '', 'panel: current and later rows', s.rows.join());
  ok(s.empty.includes('Chuột phải một bài để thêm'), 'panel: empty hint', s.empty.join('|'));

  await p.evaluate(async () => { const q = window.__amvUserQueue; await q.addLast([{ path: '/m/t4.flac' }]); await q.addLast([{ path: '/m/t5.flac' }]); });
  await sleep(300);
  s = await snap();
  ok(s.rows.slice(1, 3).join() === '+Track 4,+Track 5' && s.badge === '2', 'panel: user rows and badge', s.rows.join() + ' badge=' + s.badge);

  const a = await p.locator('#npQueueList .npQUser').nth(0).boundingBox();
  const b = await p.locator('#npQueueList .npQUser').nth(1).boundingBox();
  await p.mouse.move(a.x + 60, a.y + a.height / 2);
  await p.mouse.down();
  await p.mouse.move(a.x + 60, b.y + b.height - 3, { steps: 6 });
  await p.mouse.up();
  await sleep(500);
  s = await snap();
  ok(s.rows.slice(1, 3).join() === '+Track 5,+Track 4' && !s.live, 'panel: drag reorders without playing', s.rows.join());

  await p.click('#npQueueList .npQUser >> nth=1');
  await sleep(900);
  s = await snap();
  ok(s.live === 'Track 4' && s.rows[0] === '*Track 4' && s.rows[1] === '+Track 5' && s.rows[2] === 'Track 2', 'panel: click plays a queued row, later list unchanged', s.rows.join());

  await p.hover('#npQueueList .npQUser');
  await p.click('#npQueueList .npQUser .npQDel');
  await sleep(400);
  s = await snap();
  ok(!s.rows.some((r) => r.startsWith('+')) && s.badge === '', 'panel: remove', s.rows.join());

  await p.evaluate(() => { window.__m.order = 'shuffle'; window.__fire('playback:orderChanged'); });
  await sleep(500);
  s = await snap();
  ok(s.secs.includes('Trong danh sách: Main'), 'panel: shuffle heading', s.secs.join('|'));
  await close(p);
}
```

- [ ] **Step 2: Run** — Expected: FAIL on the `panel:` lines.

- [ ] **Step 3: Markup, strings, hook**

`body.html` — replace the whole `<aside id="npQueuePanel">…</aside>`:

```html
    <aside id="npQueuePanel" class="glass npQueuePanel open" aria-label="Hàng đợi" data-i18n-aria-label="shell.queueToggle">
      <div class="npQHead">
        <div class="npQTitle" data-i18n="shell.queueToggle">Hàng đợi</div>
      </div>
      <div id="npQueueList" class="npQueueList" role="list"></div>
    </aside>
```

`i18n.view.js` VI (delete `shell.queueMeta` from VI and EN; keep `shell.nowPlayingQueue`, the logic file still uses it):

```js
      'queue.current': 'Đang phát',
      'queue.next': 'Phát tiếp theo',
      'queue.later': 'Sau đó, từ: {src}',
      'queue.inList': 'Trong danh sách: {src}',
      'queue.shuffle': 'thứ tự phát ngẫu nhiên',
      'queue.emptyNext': 'Chuột phải một bài để thêm',
      'queue.emptyLater': 'Hết danh sách',
      'queue.empty': 'Chưa có bài nào, hãy chọn bài trong Thư viện',
      'queue.more': '…và {n} bài nữa',
```

EN:

```js
      'queue.current': 'Now playing',
      'queue.next': 'Play next',
      'queue.later': 'Then, from: {src}',
      'queue.inList': 'In: {src}',
      'queue.shuffle': 'shuffled order',
      'queue.emptyNext': 'Right-click a track to add it',
      'queue.emptyLater': 'End of list',
      'queue.empty': 'Nothing yet, pick a track in the Library',
      'queue.more': '…and {n} more',
```

`preamble.view.js`, last line of `syncAll` (after `layout();`):

```js
    if (window.__amvBus) window.__amvBus.emit('np:synced');
```

- [ ] **Step 4: View and logic**

`now-playing.view.js`:

1. Delete the constants `metaEl`, `toggleBtn`, `clearBtn`, and the functions `fmtDur`'s sibling `totalDur`.
2. In `setQueueOpen` delete the `toggleBtn` line.
3. Replace `render()` with:

```js
    const LATER_CAP = 200;
    let drag = null, suppressClick = false;

    function uq() { return window.__amvUserQueue || null; }
    function isShuffle() { return typeof order !== 'undefined' && /^(shuffle|random)/.test(order.name || ''); }
    function isSomethingLoaded() {
      if (typeof state === 'undefined' || state !== 'stopped') return true;
      return typeof lsRestoredShowing === 'function' && lsRestoredShowing();
    }

    function buildRow(t, opts) {
      const el = document.createElement('div');
      el.className = 'npQRow' + (opts.cls ? ' ' + opts.cls : '');
      el.tabIndex = 0;
      el.setAttribute('role', 'listitem');
      el._track = t;
      const num = document.createElement('span');
      num.className = 'npQIdx';
      num.innerHTML = '<span class="npQNum"></span><span class="eq"><i></i><i></i><i></i></span>';
      num.firstChild.textContent = opts.num;
      const thumb = document.createElement('div');
      thumb.className = 'npQThumb';
      paintThumb(thumb, opts.cover);
      const body = document.createElement('div');
      body.className = 'npQBody';
      body.innerHTML = '<div class="npQTt"></div><div class="npQAr"></div>';
      body.querySelector('.npQTt').textContent = rowTitle(t);
      body.querySelector('.npQAr').textContent = rowArtist(t);
      const pill = document.createElement('span');
      pill.className = 'iaFmt bufPill npQSyncPill npQSyncIdle';
      const dur = document.createElement('span');
      dur.className = 'npQDur';
      dur.textContent = fmtDur(t.duration);
      const tail = document.createElement('div');
      tail.className = 'npQTail';
      tail.append(pill, dur);
      if (opts.onRemove) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'npQDel';
        del.textContent = '×';
        del.title = T('pl.ctx.remove');
        del.setAttribute('aria-label', del.title);
        del.addEventListener('click', (ev) => { ev.stopPropagation(); opts.onRemove(); });
        tail.appendChild(del);
      }
      el.append(num, thumb, body, tail);
      paintQueuePill(pill, rowUrl(t), formatLabel(t));
      if (opts.onPlay) {
        el.addEventListener('click', (ev) => { if (!suppressClick && !ev.target.closest('.npQDel')) opts.onPlay(); });
        el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target === el) opts.onPlay(); });
      }
      return el;
    }

    function addSection(title, note, onClear) {
      const head = document.createElement('div');
      head.className = 'npQSec';
      const name = document.createElement('span');
      name.textContent = title;
      head.appendChild(name);
      if (note) {
        const extra = document.createElement('span');
        extra.className = 'npQSecNote';
        extra.textContent = note;
        head.appendChild(extra);
      }
      if (onClear) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'npQueueClear';
        btn.textContent = T('common.clear');
        btn.addEventListener('click', onClear);
        head.appendChild(btn);
      }
      listEl.appendChild(head);
    }

    function addEmpty(key, vars) {
      const el = document.createElement('div');
      el.className = 'npQEmpty';
      el.textContent = T(key, vars);
      listEl.appendChild(el);
    }

    function render() {
      if (drag && drag.active) return;
      const q = window.__amvNowPlaying.getQueue();
      const tracks = q.tracks || [];
      const idx = q.index || 0;
      const src = (q.sourceMeta && q.sourceMeta.title) || T('shell.queueToggle');
      const userQueue = uq();
      const user = userQueue ? userQueue.items() : [];
      const isQueuedPlaying = !!(userQueue && userQueue.isPlayingQueued());
      const live = typeof track !== 'undefined' ? track : null;
      const current = isSomethingLoaded() ? (isQueuedPlaying ? live : tracks[idx]) : null;
      const liveSrc = liveArtSrc();
      updateQueueBadge(user.length);
      listEl.textContent = '';
      if (!current && !tracks.length && !user.length) { addEmpty('queue.empty'); return; }

      if (current) {
        addSection(T('queue.current'));
        const cover = isQueuedPlaying ? (liveSrc || derivedCoverUrl(current)) : resolveRowCover(current, idx, idx, tracks, liveSrc);
        const el = buildRow(current, { cls: 'playing', num: '', cover });
        if (!isQueuedPlaying) el.dataset.i = String(idx);
        listEl.appendChild(el);
      }
      if (userQueue && userQueue.supported()) {
        addSection(T('queue.next'), '', user.length ? () => userQueue.clear() : null);
        if (!user.length) addEmpty('queue.emptyNext');
        user.forEach((t, u) => {
          const el = buildRow(t, { cls: 'npQUser', num: '≡', cover: derivedCoverUrl(t), onPlay: () => userQueue.play(u), onRemove: () => userQueue.remove(u) });
          el.dataset.u = String(u);
          listEl.appendChild(el);
        });
      }
      if (!tracks.length) return;
      const shuffled = isShuffle();
      let rest = tracks.map((t, i) => i);
      if (current && !shuffled) rest = rest.slice(idx + 1);
      else if (current && !isQueuedPlaying) rest = rest.filter((i) => i !== idx);
      addSection(T(shuffled ? 'queue.inList' : 'queue.later', { src }), shuffled ? T('queue.shuffle') : '');
      if (!rest.length) addEmpty('queue.emptyLater');
      for (const i of rest.slice(0, LATER_CAP)) {
        const t = tracks[i];
        const el = buildRow(t, { num: String(i + 1), cover: resolveRowCover(t, i, idx, tracks, liveSrc), onPlay: () => window.__amvNowPlaying.playQueueIndex(i, t) });
        el.dataset.i = String(i);
        listEl.appendChild(el);
      }
      if (rest.length > LATER_CAP) addEmpty('queue.more', { n: rest.length - LATER_CAP });
    }

    // Reorder user rows by pointer drag, or Alt+Up/Down; Delete removes.
    const userRows = () => [...listEl.querySelectorAll('.npQRow.npQUser')];
    listEl.addEventListener('pointerdown', (ev) => {
      const row = ev.target.closest('.npQRow.npQUser');
      if (!row || ev.button !== 0 || ev.target.closest('.npQDel')) return;
      drag = { row, from: Number(row.dataset.u), y: ev.clientY, active: false };
    });
    window.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      if (!drag.active && Math.abs(ev.clientY - drag.y) < 5) return;
      drag.active = true;
      drag.row.classList.add('dragging');
      const others = userRows().filter((r) => r !== drag.row);
      if (!others.length) return;
      const before = others.find((r) => ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
      if (before) listEl.insertBefore(drag.row, before);
      else others[others.length - 1].after(drag.row);
    });
    function endDrag() {
      if (!drag) return;
      const done = drag;
      drag = null;
      if (!done.active) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      uq().move(done.from, userRows().indexOf(done.row)).then(render);
    }
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    listEl.addEventListener('keydown', (ev) => {
      const row = ev.target.closest('.npQRow.npQUser');
      if (!row) return;
      const u = Number(row.dataset.u);
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); uq().remove(u); return; }
      if (!ev.altKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
      ev.preventDefault();
      const to = u + (ev.key === 'ArrowUp' ? -1 : 1);
      uq().move(u, to).then((moved) => { if (moved) userRows()[to].focus(); });
    });
```

4. In the wiring at the bottom delete the `toggleBtn` and `clearBtn` blocks, and add:

```js
    if (window.__amvBus && typeof window.__amvBus.on === 'function') {
      window.__amvBus.on('userqueue:changed', render);
      window.__amvBus.on('np:synced', render);
    }
    const shuffleBtn = document.getElementById('btnShuffle');
    if (shuffleBtn) new MutationObserver(render).observe(shuffleBtn, { attributes: true, attributeFilter: ['class'] });
```

`now-playing.logic.js`:

1. Replace `LS_KEY`'s use: delete `persist`, `loadPersisted` and their calls, and in their place add `try { localStorage.removeItem('amv.npQueue.v1'); } catch (e) {}`.
2. Delete `asArray`, `playNext`, `addToQueue`, `removeFromQueue`, `moveQueueItem`, `clearQueue`, the `userCleared` variable and every use of it.
3. Remove those names and `reload` from the `api` object.

`now-playing.css` — append:

```css
  .npQSec { display: flex; align-items: baseline; gap: 8px; padding: 12px 8px 4px; font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: rgba(255, 255, 255, .55); }
  .npQSec > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .npQSecNote { font-weight: 500; text-transform: none; letter-spacing: 0; }
  .npQSec .npQueueClear { text-transform: none; }
  .npQEmpty { padding: 6px 8px 10px; font-size: 12px; color: rgba(255, 255, 255, .45); }
  .npQRow.npQUser { cursor: grab; touch-action: none; -webkit-user-select: none; user-select: none; }
  .npQRow.dragging { opacity: .6; background: rgba(255, 255, 255, .12); }
  .npQRow:focus-visible { outline: 2px solid var(--accent2); outline-offset: -2px; }
```

- [ ] **Step 5: Update the two old tests**

`test-library-now-playing.mjs`:
- Static list: remove `'addToQueue'`, `'playNext'`, `'removeFromQueue'`, `'moveQueueItem'`, `'clearQueue'`, `'amv.npQueue.v1'`; add `'__amvUserQueue'`, `'gf/queue.add'`.
- Replace the block `const q = await page.evaluate(...)` and its three `ok(...)` with:

```js
  await page.evaluate(async () => {
    const iaTr = { url: 'https://archive.org/download/x/a.flac', title: 'Archive Track', artist: 'IA', album: 'Al', duration: 200 };
    await window.__amvNowPlaying.replaceQueue([iaTr], 0, { title: 'Mixed Queue' });
  });
```

- `npPlaying`: compute `[...rows].find((r) => r.classList.contains('playing'))?.dataset.i` and assert `=== '1'`.
- NB-75 row check: the first row is now the current track with no remove button, so return `{ ok: !!tail && idlePill && !badTitle, idlePill, title }`.
- NB-77 `clickRowAndSnap`: click `document.querySelector('#npQueueList .npQRow[data-i="' + row + '"]')`, and set `playingRow` from the playing row's `dataset.i` (as a number).
- NB-77 sections 3 and 5: "Sau đó" lists only rows after the current one, so call `adoptPlaylist(..., 0, ...)` in section 5 (was `3`).

`test-ui-smoke.mjs` section 5:
- `playingRow` → `Number(document.querySelector('#npQueueList .npQRow.playing')?.dataset.i)`.
- "queue contents stay intact" → compare `window.__amvNowPlaying.getQueue().tracks.map((t) => t.title).join('|')` with `before.titles.join('|')`.

- [ ] **Step 6: Build, run** `test-now-playing`, `test-library-now-playing`, `test-ui-smoke`, `test-marquee`, `test-i18n` — Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add src scripts webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "feat: three-section queue panel backed by foobar2000"
```

---

### Task 7: Panel on the left, overlay on narrow windows, Esc order

**Files:**
- Modify: `src/shell/body.html`, `src/features/library-shell/library-shell.css`, `library-shell.view.js`, `src/features/now-playing/now-playing.view.js`, `src/features/history/history.view.js`, `src/core/i18n.view.js`, `scripts/test-now-playing.mjs`, `scripts/test-library-now-playing.mjs`

**Interfaces:** Consumes bus event `ui:mode {mode}`, `setQueuePanelOpen(open)`. Produces `localStorage['amv.npQueueOpen']` (`'0'` closed).

- [ ] **Step 1: Add the failing test section**

```js
// ---- panel layout, remember state, narrow overlay, Esc order ----
{
  const p = await open();
  await p.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(700);
  const box = () => p.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { panel: r('#npQueuePanel').toJSON(), bar: r('.npStageToolbar').toJSON(), stage: r('#stage').toJSON(),
      open: document.getElementById('npQueuePanel').classList.contains('open'), mode: document.getElementById('app').dataset.shellMode };
  });
  let s = await box();
  ok(s.panel.width >= 320 && s.panel.width <= 420 && s.panel.right <= s.stage.left, 'layout: queue column on the left', JSON.stringify(s.panel));
  ok(s.bar.bottom <= s.panel.top + 1, 'layout: toolbar above the queue', s.bar.bottom + ' / ' + s.panel.top);
  await p.click('#npQueueToggleBtn');
  await sleep(600);
  s = await box();
  ok(!s.open && Math.abs(s.stage.left + s.stage.width / 2 - 640) <= 2, 'layout: closed queue centers the stage', JSON.stringify(s.stage));
  await p.click('#npCollapseBtn');
  await p.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(600);
  ok(!(await box()).open, 'layout: closed state is remembered');
  await close(p);

  const n = await open(900, 760);
  await n.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(700);
  const isOpen = () => n.evaluate(() => document.getElementById('npQueuePanel').classList.contains('open'));
  const mode = () => n.evaluate(() => document.getElementById('app').dataset.shellMode);
  const width = () => n.evaluate(() => document.getElementById('stage').getBoundingClientRect().width);
  ok(!(await isOpen()), 'narrow: queue closed on entry');
  const w0 = await width();
  await n.click('#npQueueToggleBtn');
  await sleep(600);
  ok((await isOpen()) && (await width()) === w0, 'narrow: queue overlays the stage');
  await n.mouse.click(860, 300);
  await sleep(500);
  ok(!(await isOpen()), 'narrow: click outside closes');
  await n.click('#npQueueToggleBtn');
  await n.keyboard.press('Escape');
  await sleep(500);
  ok(!(await isOpen()) && (await mode()) === 'stage', 'esc: closes the overlay queue first');
  await n.click('#sleepBtn');
  await n.keyboard.press('Escape');
  await sleep(200);
  ok((await mode()) === 'stage' && !(await n.evaluate(() => document.getElementById('sleepPop').classList.contains('open'))), 'esc: closes popup first');
  await n.keyboard.press('Escape');
  await sleep(500);
  ok((await mode()) === 'library', 'esc: then returns to library');
  await close(n);
}
```

- [ ] **Step 2: Run** — Expected: FAIL on `layout:`, `narrow:`, `esc:` lines.

- [ ] **Step 3: Markup and strings**

`body.html` — move `<div class="npStageToolbar glass">…</div>` out of `#npStageWrap` to be the first child of `#npShell`, and change the collapse button content to:

```html
        <button type="button" id="npCollapseBtn" class="npToolbarBtn npCollapseBtn" title="Back to Library (Esc)" data-i18n-title="shell.backLibrary" aria-label="Library" data-i18n-aria-label="shell.backLibrary">&#8592; <span data-i18n="shell.library">Thư viện</span></button>
```

`i18n.view.js`: `'shell.library': 'Thư viện',` (VI), `'shell.library': 'Library',` (EN).

- [ ] **Step 4: CSS** — in `library-shell.css`:

1. In `#npShell { … }` replace `background: #141417;` with:

```css
    --np-queue-w: clamp(320px, 30vw, 420px);
    background:
      radial-gradient(ellipse 78% 68% at 24% 18%, rgba(var(--bgc1), .55) 0%, rgba(var(--bgc1), 0) 68%),
      radial-gradient(ellipse 74% 66% at 82% 24%, rgba(var(--bgc2), .45) 0%, rgba(var(--bgc2), 0) 70%),
      radial-gradient(ellipse 84% 62% at 50% 92%, rgba(var(--bgc3), .40) 0%, rgba(var(--bgc3), 0) 72%),
      #141417;
```

2. In `.npQueuePanel` add `margin-top: 54px;`.
3. In `#npShell:has(.npQueuePanel.open)` replace the columns with `var(--np-queue-w) minmax(0, 1fr)`.
4. Delete the `.npQueueToggle` rule.
5. Replace `.npCollapseBtn { … }` with `.npCollapseBtn { padding: 0 12px; }`.
6. Replace the three `.npQueueToggleBtn[aria-expanded=…]` rules with:

```css
  .npQueueToggleBtn[aria-expanded="true"] { background: rgba(var(--accent-rgb), .26); border-color: rgba(var(--accent-rgb), .48); }
  .npQueueToggleBtn[aria-expanded="true"]:hover { background: rgba(var(--accent-rgb), .36); }
```

7. Delete both `@container` rules (`max-width: 620px`, `max-width: 400px`) and add:

```css
  @media (max-width: 959px) {
    #npShell:has(.npQueuePanel.open), #npShell:not(:has(.npQueuePanel.open)) { grid-template-columns: minmax(0, 0px) minmax(0, 1fr); }
    #npShell #npStageWrap { grid-column: 1 / -1; }
    .npQueuePanel, .npQueuePanel:not(.open) { position: absolute; left: 12px; top: 66px; bottom: 12px; width: min(360px, 86vw); margin-top: 0; z-index: 34; }
    .npQueuePanel.open { background: rgba(22, 20, 26, .96); }
    .npQueuePanel:not(.open) { transform: translate3d(-110%, 0, 0); }
  }
```

- [ ] **Step 5: Behaviour**

`now-playing.view.js` — add near `toggleQueue`, and make `toggleQueue` remember the choice:

```js
    const OPEN_KEY = 'amv.npQueueOpen';
    const NARROW_PX = 960;
    const isNarrow = () => window.innerWidth < NARROW_PX;

    function toggleQueue() {
      if (!panel) return;
      const open = !panel.classList.contains('open');
      setQueueOpen(open);
      if (!isNarrow()) { try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch (e) {} }
    }
    function applyEntryState() {
      let saved = '';
      try { saved = localStorage.getItem(OPEN_KEY) || ''; } catch (e) {}
      setQueueOpen(!isNarrow() && saved !== '0');
    }
```

and in the wiring:

```js
    if (window.__amvBus) window.__amvBus.on('ui:mode', (e) => { if (e && e.mode === 'stage') applyEntryState(); });
    document.addEventListener('pointerdown', (ev) => {
      if (!isNarrow() || !panel.classList.contains('open')) return;
      if (ev.target.closest('#npQueuePanel, .npStageToolbar, #rowCtxMenu, #libPlayerBar')) return;
      setQueueOpen(false);
    });
```

`library-shell.view.js` — replace the Escape branch:

```js
      if (ev.key === 'Escape' && isStage()) {
        if (ev.defaultPrevented) return;
        ev.preventDefault();
        const sleepPop = document.getElementById('sleepPop');
        if (sleepPop && sleepPop.classList.contains('open')) { sleepPop.classList.remove('open'); return; }
        const panel = document.getElementById('npQueuePanel');
        if (window.innerWidth < 960 && panel && panel.classList.contains('open')) { window.__amvNowPlaying.setQueuePanelOpen(false); return; }
        closeNowPlaying();
        return;
      }
```

`history.view.js` — in the output-device Escape line add `ev.preventDefault();` before `ev.stopPropagation();`. Then make `layout()` follow the column animation (today it runs once, mid-transition, and the disc stays off center). Replace the `ResizeObserver` line near the end of the file:

```js
  if (typeof ResizeObserver === 'function') { try { const ro = new ResizeObserver(() => layout()); ro.observe(infoEl); ro.observe(stageEl); } catch (e) {} }
```

- [ ] **Step 6: Update `test-library-now-playing.mjs` NB-75** — opening the screen now applies the remembered state, so replace the three lines that remove the `open` class with `localStorage.setItem('amv.npQueueOpen', '0');` before `openNowPlaying()`.

- [ ] **Step 7: Build, run** `test-now-playing`, `test-ui-smoke`, `test-library-now-playing` — Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src scripts webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "feat: queue on the left with overlay and Esc order"
```

---

### Task 8: Tabs, centered card, symmetric VU

**Files:**
- Modify: `src/shell/body.html`, `src/features/app/preamble.view.js`, `src/features/session/session.logic.js`, `src/components/player-controls/player-controls.css`, `player-controls-layout.css`, `player-controls.view.js`, `src/features/history/history-panel.css`, `src/features/favorites/favorites.view.js` (`paintDlBtn`), `src/features/library-shell/library-shell.css`, `src/components/vinyl-disc/vinyl-disc.css`, `src/core/i18n.view.js`, `scripts/test-now-playing.mjs`, `scripts/test-ui-smoke.mjs`

**Interfaces:** Produces `#artModeSwitch[role=tablist]` with `[data-art-mode=vinyl]`, `[data-art-mode=cover]`, `#lyricsBtn`; `#infoLine`.

- [ ] **Step 1: Add the failing test section**

```js
// ---- tabs, centered card, VU ----
{
  const p = await open(1440, 900);
  await p.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(900);
  const g = () => p.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const mid = (s) => { const b = r(s); return b.left + b.width / 2; };
    const shown = (s) => { const e = document.querySelector(s); return getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
    return { axis: mid('#stage'), tabs: mid('#artModeSwitch'), disc: mid('#discWrap'), card: mid('#info'), cardW: r('#info').width,
      vu: shown('#vus'), vuL: r('#vuL').toJSON(), vuR: r('#vuR').toJSON(), info: r('#info').toJSON(), discBox: r('#discWrap').toJSON(),
      tabCount: document.querySelectorAll('#artModeSwitch [role="tab"]').length, selected: [...document.querySelectorAll('#artModeSwitch [aria-selected="true"]')].map((b) => b.textContent.trim()).join(),
      lyrics: document.getElementById('lyricsOverlay').classList.contains('open'), acts: document.getElementById('cardActs').textContent };
  });
  let s = await g();
  ok([s.tabs, s.disc, s.card].every((x) => Math.abs(x - s.axis) <= 2), 'center: tabs, disc and card share one axis', JSON.stringify([s.axis, s.tabs, s.disc, s.card]));
  ok(s.tabCount === 3 && s.cardW <= 760, 'tabs: three tabs, card max 760', s.tabCount + ' ' + s.cardW);
  ok(s.vu && Math.abs(s.vuL.left - s.info.left) <= 2 && Math.abs(s.vuR.right - s.info.right) <= 2 && s.vuL.right <= s.discBox.left && s.vuR.left >= s.discBox.right, 'vu: flanks the disc, aligned with the card', JSON.stringify([s.vuL, s.info, s.discBox]));
  ok(['Yêu thích', 'Vào playlist', 'Hẹn giờ tắt', 'Chuyển bài mượt'].every((t) => s.acts.includes(t)), 'card: labelled buttons', s.acts);
  await p.click('#npQueueToggleBtn');
  await sleep(900);
  s = await g();
  ok(Math.abs(s.disc - s.axis) <= 2 && Math.abs(s.card - s.axis) <= 2, 'center: disc follows when the queue closes', JSON.stringify([s.axis, s.disc, s.card]));
  await p.click('#npQueueToggleBtn');
  await sleep(900);
  await p.click('#lyricsBtn');
  await sleep(600);
  s = await g();
  ok(s.lyrics && !s.vu && s.selected === 'Lời', 'tabs: lyrics hides VU', s.selected);
  ok(await p.evaluate(() => ['#discWrap', '#tonearm'].every((q) => getComputedStyle(document.querySelector(q)).opacity === '0')), 'tabs: lyrics shows only lyrics');
  await p.click('#artModeSwitch [data-art-mode="vinyl"]');
  await p.keyboard.press('ArrowRight');
  await sleep(400);
  s = await g();
  ok(!s.lyrics && s.selected === 'Bìa', 'tabs: arrow keys switch', s.selected);
  await p.setViewportSize({ width: 1440, height: 640 });
  await sleep(500);
  ok(!(await g()).vu, 'vu: hidden on short windows');
  await close(p);
}
```

- [ ] **Step 2: Run** — Expected: FAIL on `center:`, `tabs:`, `vu:`, `card:`.

- [ ] **Step 3: Markup**

`body.html` — delete the old `#lyricsBtn` button and replace `#artModeSwitch` (keep each existing `<svg>` inside its button):

```html
  <div id="artModeSwitch" class="glass" role="tablist" aria-label="Kiểu hiển thị" data-i18n-aria-label="artMode.aria">
    <button class="artModeBtn on" type="button" role="tab" data-art-mode="vinyl" aria-selected="true" data-i18n="np.tabVinyl">Đĩa</button>
    <button class="artModeBtn" type="button" role="tab" data-art-mode="cover" aria-selected="false" data-i18n="np.tabCover">Bìa</button>
    <button id="lyricsBtn" class="artModeBtn" type="button" role="tab" aria-selected="false"><span class="dot"></span><span data-i18n="lyrics.label">Lời</span></button>
  </div>
```

(The two art tabs drop their `<svg>` icons: the label is the whole content.)

Restructure `#info`: `#headRow` keeps only `#headText`; `#seekRow` unchanged; `#ctrlRow` keeps only `.ctlGroup`; then `<div class="volCol">` holding only `.volGroup`; then `#cardActs`; then:

```html
    <div id="infoLine">
      <div id="badges"></div>
      <!-- the existing #outDevBtn button, unchanged -->
    </div>
```

Inside `#cardActs`, order `favNowBtn, addNowBtn, dlNowBtn, sleepBtn, fadeBtn`, and add after the icon in each:

```html
<span class="caLbl" data-i18n="card.fav">Yêu thích</span>        <!-- favNowBtn -->
<span class="caLbl" data-i18n="card.add">Vào playlist</span>     <!-- addNowBtn -->
<span class="caLbl" data-i18n="card.sleep">Hẹn giờ tắt</span>    <!-- sleepBtn, before #sleepTxt -->
<span class="caLbl">Chuyển bài mượt</span>                       <!-- fadeBtn, painted by JS -->
```

(`dlNowBtn` gets its label from CSS because `paintDlBtn` rewrites its content.)

`i18n.view.js` VI / EN:

```js
      'np.tabVinyl': 'Đĩa', 'np.tabCover': 'Bìa',
      'card.fav': 'Yêu thích', 'card.add': 'Vào playlist', 'card.dl': 'Tải về', 'card.sleep': 'Hẹn giờ tắt',
      'card.fadeOn': 'Chuyển bài mượt: Bật', 'card.fadeOff': 'Chuyển bài mượt: Tắt',
```

```js
      'np.tabVinyl': 'Disc', 'np.tabCover': 'Cover',
      'card.fav': 'Favorite', 'card.add': 'Add to playlist', 'card.dl': 'Download', 'card.sleep': 'Sleep timer',
      'card.fadeOn': 'Smooth transition: On', 'card.fadeOff': 'Smooth transition: Off',
```

- [ ] **Step 4: Tab behaviour** — `preamble.view.js`:

1. Move `let lyricsOpen = false;` from near line 301 up to the `artMode` declarations (before `syncArtModeUI`).
2. In `syncArtModeUI` replace the `for` loop:

```js
    for (const b of artModeBtns) {
      const on = !lyricsOpen && b.getAttribute('data-art-mode') === artMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    lyricsBtn.classList.toggle('on', lyricsOpen);
    lyricsBtn.setAttribute('aria-selected', lyricsOpen ? 'true' : 'false');
```

3. Replace the art button click handlers and add arrow keys:

```js
  for (const b of artModeBtns) {
    b.addEventListener('click', () => {
      setLyricsOpen(false);
      const m = b.getAttribute('data-art-mode');
      if (m && m !== artMode) setArtMode(m, true);
    });
  }
  modeSwitchEl.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    const tabs = [...modeSwitchEl.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus(); next.click();
  });
```

4. At the end of `setLyricsOpen` add `syncArtModeUI();` and `layout();`; change the click line to `lyricsBtn.addEventListener('click', () => setLyricsOpen(true));`.

`session.logic.js`: delete `if (s.lyricsOpen) setLyricsOpen(true);` (spec: restart shows Đĩa or Bìa).

- [ ] **Step 5: `layout()`** — replace everything from `const vuH = …` to the end of the `for (const m of vu)` loop:

```js
    const cardW = Math.min(760, Math.max(200, W - 8));
    infoEl.style.width = cardW + 'px';
    const s = uiScale();
    titleEl.style.fontSize = Math.round(20 * s) + 'px';
    titleEl.style.lineHeight = Math.round(27 * s) + 'px';
    subEl.style.fontSize = Math.round(13.5 * s) + 'px';
    subEl.style.lineHeight = Math.round(19 * s) + 'px';
    setBadgeFonts();
    infoCardH = infoEl.offsetHeight || Math.round(250 * s);

    // Leave a bottom-right strip clear for the fixed language toggle pill on narrower stages.
    const bottomPad = W < 860 ? 24 : 2;
    const infoTop = H - bottomPad - infoCardH;
    stageHeaderBottom = modeSwitchEl.offsetHeight || 34;
    const cdTop = stageHeaderBottom + 12;
    const cdBottom = infoTop - 12;
    const cdArea = Math.max(80, cdBottom - cdTop);
    // Room for two VU meters is reserved from the disc size; 0.66 keeps the tonearm inside the stage.
    const VU_MIN = 96, VU_GAP = 12;
    const hasVuRoom = H >= 680 && cardW >= 2 * (VU_MIN + VU_GAP) + 280;
    const D = Math.max(80, Math.min(Math.round(W * 0.66), cdArea, hasVuRoom ? cardW - 2 * (VU_MIN + VU_GAP) : cdArea));
    const cx = Math.round(W / 2);
    const cy = cdTop + Math.round(cdArea / 2);

    const discLeft = cx - D / 2, discTop = cy - D / 2;
    discWrap.style.left = discLeft + 'px';
    discWrap.style.top = discTop + 'px';
    discWrap.style.width = D + 'px';
    discWrap.style.height = D + 'px';
    fallbackEl.firstChild.style.fontSize = Math.round(D * 0.22) + 'px';

    // Position tonearm SVG cleanly at upper-right of disc (sibling of #discWrap in #stage).
    // viewBox is "-80 0 240 280": L=80 extra width on the left keeps the swung-in headshell unclipped;
    // subtract L*scale from left so the pivot (116,48) stays at the exact same screen position.
    const armH = Math.round(D * 0.86);
    const armScale = armH / 280;
    const armLeft = Math.round(D * 0.72);
    const armTop = Math.round(-D * 0.03);
    tonearmEl.style.width = (240 * armScale) + 'px';
    tonearmEl.style.height = armH + 'px';
    tonearmEl.style.left = (discLeft + armLeft - 80 * armScale) + 'px';
    tonearmEl.style.top = (discTop + armTop) + 'px';
    tonearmEl.style.transformOrigin = ((D / 2 - armLeft + 80 * armScale) + 'px ' + (D / 2 - armTop) + 'px');

    const cardLeft = Math.round((W - cardW) / 2);
    lyricsOverlay.style.left = cardLeft + 'px';
    lyricsOverlay.style.right = cardLeft + 'px';
    lyricsOverlay.style.top = cdTop + 'px';
    lyricsOverlay.style.height = cdArea + 'px';

    const C = Math.max(40, Math.min(cdArea - 8, Math.round(W * 0.78), W - 16));
    coverWrap.style.left = Math.round((W - C) / 2) + 'px';
    coverWrap.style.top = Math.round(cdTop + (cdArea - C) / 2) + 'px';
    coverWrap.style.width = C + 'px';
    coverWrap.style.height = C + 'px';
    coverFallbackEl.firstChild.style.fontSize = Math.round(C * 0.24) + 'px';

    infoEl.style.top = infoTop + 'px';
    stateEl.style.left = cardLeft + 'px';
    stateEl.style.top = (infoTop - 16) + 'px'; stateEl.style.fontSize = '10.5px';

    // Two VU meters flank the disc, outer edges on the card edges; hidden on lyrics, short or narrow stages.
    const vuSide = Math.min(180, Math.floor((cardW - D) / 2) - VU_GAP);
    const showVu = hasVuRoom && !lyricsOpen && vuSide >= VU_MIN;
    const vuW = Math.max(VU_MIN, vuSide), vuH = Math.round(vuW / 1.68);
    vusEl.style.display = showVu ? 'flex' : 'none';
    vusEl.style.left = cardLeft + 'px';
    vusEl.style.width = cardW + 'px';
    vusEl.style.top = Math.round(cy + D / 2 - vuH) + 'px';
    if (outDevMenu.classList.contains('open')) positionOutDevMenu();
    for (const m of vu) {
      m.canvas.style.width = vuW + 'px'; m.canvas.style.height = vuH + 'px';
      m.canvas.width = Math.round(vuW * dpr); m.canvas.height = Math.round(vuH * dpr);
      m.w = vuW; m.h = vuH;
    }
```

- [ ] **Step 6: CSS and labels**

`player-controls.css`:
- `#artModeSwitch`: `top: 0; left: 50%; transform: translateX(-50%); height: 34px;`.
- `#artModeSwitch .artModeBtn`: add `min-width: 84px; font-size: 13px;`.
- `#discWrap.dimmed + #tonearm`: `opacity: 0`. In `vinyl-disc.css` also set `opacity: 0` on `#discWrap.dimmed` and `#coverWrap.dimmed` (the lyrics tab shows only lyrics).
- Delete the `.compact` rules and the `#lyricsBtn`, `#lyricsBtn:hover`, `#lyricsBtn.active` rules; keep the `.dot` rules, changing `#lyricsBtn.active .dot` to `#lyricsBtn.on .dot`.
- `#info`: `text-align: center; width: min(760px, calc(100% - 8px));`.
- `#title`, `#sub`: `text-align: center;`.
- `#vus`: replace position rules with `position: absolute; z-index: 4; left: 0; display: flex; justify-content: space-between; align-items: center; pointer-events: none;` (no transform).

`library-shell.css`: delete the two `#app.amv-stage-mode #artModeSwitch` / `#lyricsBtn` override blocks and their comment.

`player-controls-layout.css`: replace the `#ctrlRow`, `#badges`, `.ctlGroup` grid rules, the `.volCol` rule, and the `821px` and `500px` container blocks with:

```css
  #ctrlRow { position: relative; z-index: 1; display: flex; justify-content: center; margin-top: 8px; }
  .ctlGroup { display: flex; align-items: center; gap: 8px; }
  .volCol { position: relative; z-index: 1; display: flex; justify-content: center; margin-top: 4px; }
  #infoLine { position: relative; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 14px; margin-top: 8px; min-width: 0; }
  #badges { justify-content: center; min-width: 0; }
```

`history-panel.css`: replace `#cardActs` … `.cardAct svg` with:

```css
  #cardActs { position: relative; z-index: 1; display: none; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 8px; }
  #cardActs.show { display: flex; }
  .cardAct {
    height: 30px; border-radius: 999px; cursor: pointer; padding: 0 12px; position: relative; font: inherit; font-size: 12px; font-weight: 600;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; color: rgba(255,255,255,.78);
    background: rgba(255,255,255,.08); border: 0;
    transition: background .16s ease, color .16s ease, box-shadow .16s ease, transform .12s ease;
  }
  .cardAct:hover { background: rgba(255,255,255,.16); color: #fff; }
  .cardAct:active { transform: scale(.96); }
  .cardAct svg { width: 16px; height: 16px; display: block; }
  #dlNowBtn::after { content: attr(data-lbl); }
```

(`#dlNowBtn { display: none; }` and `#dlNowBtn.show` stay.)

`favorites.view.js`, `paintDlBtn`, after `b.style.display = …`:

```js
    b.dataset.lbl = T('card.dl');
```

`player-controls.view.js`:

```js
  function paintFadeBtnTitle() {
    const fb = $('fadeBtn');
    if (!fb) return;
    fb.title = amvFadeEnabled ? T('player.fadeOn') : T('player.fadeOff');
    const lbl = fb.querySelector('.caLbl');
    if (lbl) lbl.textContent = T(amvFadeEnabled ? 'card.fadeOn' : 'card.fadeOff');
  }
  document.addEventListener('amv-lang-change', paintFadeBtnTitle);
```

- [ ] **Step 7: Update `test-ui-smoke.mjs` section 4** — remove the three `#artModeSwitch` vs `#lyricsBtn` overlap assertions (lyrics is now a tab inside the switch); keep the toolbar-clearance assertions.

- [ ] **Step 8: Build, run every test in Task 9 Step 1** — Expected: all pass.

- [ ] **Step 9: Commit**

```bash
git add src scripts webview-ui AppleMusicCD && sh /tmp/amv-commit.sh "feat: now playing tabs, centered card and flanking VU"
```

---

### Task 9: Verify and hand over

- [ ] **Step 1: Full suite**

```bash
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node scripts/build-skin.mjs --check
for t in test-build-skin test-now-playing test-ui-smoke test-library-now-playing test-marquee test-now-playing-repeat test-ota test-audio-fade test_stream_proxy_ui test-windows-python-downcode test-playlist-after-archive test-i18n test-sync-status; do env -u PLAYWRIGHT_BROWSERS_PATH node scripts/$t.mjs > /tmp/$t.log 2>&1 || echo "FAILED $t"; done
python3 scripts/test_stream_proxy_e2e.py
```

Expected: no `FAILED` line, e2e passes.

- [ ] **Step 2: Screenshots** — 1440×900 and 900×760, queue open and closed, each tab. Look at each one for clipped or overlapping content and fix before reporting.

- [ ] **Step 3: Real foobar2000** — with MCP on: `web_screenshot`, and repeat "add next, reorder, remove, let the queue run out". Otherwise ask the user to do it. Windows cannot be checked from this Mac; say so in the report.

- [ ] **Step 4: Stop for the user's review.** Do not push or release.
