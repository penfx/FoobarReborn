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
  const mk = (i) => ({ path: '/m/t' + i + '.flac', absolutePath: '/m/t' + i + '.flac', subsong: 0, title: 'Track ' + i, artist: 'Artist', album: 'Album ' + i, duration: 200 });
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
      if (m === 'playlist.playTrack') {
        const finish = () => {
          const list = p.playlistGuid === 'np' ? (M.np || []) : M.tracks;
          const t = list[p.index] || M.tracks[p.index];
          M.live = null;
          M.cur = t ? Math.max(0, M.tracks.findIndex((x) => x.path === t.path)) : p.index;
          M.active = p.playlistGuid || M.active;
          M.st = 'playing';
          fire('playback:trackChanged', now());
        };
        if (M.holdPlay) { M.releasePlay = finish; return done; }
        finish();
        return done;
      }
      if (m === 'playback.getState') return { success: true, state: M.st };
      if (m === 'playback.getCurrentTrack') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, track: now() };
      if (m === 'playback.getCurrentTrackIndex') return M.st === 'stopped' || M.live ? { success: true, found: false } : { success: true, found: true, playlistGuid: 'g1', index: M.cur };
      if (m === 'playback.getPlaybackOrder') return { success: true, orderName: M.order, orderIndex: 0 };
      if (m === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (m === 'playlist.getAll') return { success: true, playlists: [{ guid: 'g1', name: 'Main', trackCount: M.tracks.length }].concat(M.np ? [{ guid: 'np', name: 'Now Playing', trackCount: M.np.length }] : []) };
      if (m === 'playlist.getActive') return { success: true, guid: M.active || 'g1' };
      if (m === 'playlist.create') { M.np = []; return { success: true, guid: 'np' }; }
      if (m === 'playlist.clear') { if (p.playlistGuid === 'np') M.np = []; return done; }
      if (m === 'playlist.addPaths' || m === 'playlist.addPathsSequential') {
        if (p.playlistGuid === 'np') M.np = (p.paths || []).map(find);
        return { success: true, addedCount: (p.paths || []).length };
      }
      if (m === 'playlist.removeTracks') {
        const drop = new Set(p.items || []);
        if (p.playlistGuid === 'np' && Array.isArray(M.np)) M.np = M.np.filter((_, i) => !drop.has(i));
        if (p.playlistGuid === 'g1') M.tracks = M.tracks.filter((_, i) => !drop.has(i));
        return done;
      }
      if (m === 'playlist.setActive') { M.active = p.playlistGuid || M.active; return done; }
      if (m === 'playlist.getTracks') {
        const tracks = p.playlistGuid === 'np' ? (M.np || []) : M.tracks;
        return { success: true, tracks: tracks.slice(p.start || 0), total: tracks.length };
      }
      if (m === 'titleformat.eval') return { success: true, result: '' };
      if (m === 'file.getInfo') {
        const path = String(p.path || '');
        if (/amv-downcode-cache/.test(path)) return { success: true, exists: false, size: 0 };
        return { success: true, exists: true, size: 1000 };
      }
      if (m === 'file.exists') return { success: true, exists: !/amv-downcode-cache/.test(String(p.path || '')) };
      if (m === 'file.write') { M.writes = M.writes || []; M.writes.push({ path: p.path, content: String(p.content || '') }); return done; }
      if (m === 'shell.spawn') return { success: false, error: 'no python in test' };
      return done;
    },
    on(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
  };
}

const srv = createServer((q, r) => {
  if ((q.url || '').startsWith('/~art/track')) {
    r.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    r.end('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#0284c7"/></svg>');
    return;
  }
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  r.end(html);
});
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
  await p.evaluate(() => { window.__m.st = 'stopped'; window.__fire('playback:stopped', { reason: 'eof' }); });
  await sleep(900);
  ok(await p.evaluate(() => !window.__m.calls.some((c) => /^playlist\.(create|clear|addPaths|playTrack)$/.test(c.m))), 'defer: end of track does not advance the skin queue');
  await p.evaluate(() => { window.__m.st = 'playing'; });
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

// ---- end of a YouTube stream must not advance a leftover Archive.org queue ----
{
  const p = await open();
  const eofCalls = async (live) => {
    await p.evaluate(async (lv) => {
      window.__amvNb65.setQueue(window.__m.tracks.map((t) => ({ local: t.path, title: t.title })), 0, 'Archive album');
      window.__m.live = lv;
      window.__m.st = 'playing';
      window.__fire('playback:trackChanged', lv || window.__m.tracks[window.__m.cur]);
    }, live);
    await sleep(600);
    await p.evaluate(() => { window.__m.calls.length = 0; window.__m.st = 'stopped'; window.__fire('playback:stopped', { reason: 'eof' }); });
    await sleep(900);
    return p.evaluate(() => window.__m.calls.filter((c) => /^playlist\.(addPaths|addPathsSequential|playTrack)$/.test(c.m)).length);
  };
  const yt = 'http://127.0.0.1:43821/stream/yt0123456789ab/E1Lsw2d36gQ.m4a';
  const ytCalls = await eofCalls({ path: yt, absolutePath: yt, subsong: 0, title: 'E1Lsw2d36gQ', artist: '', album: '', duration: 405 });
  ok(ytCalls === 0, 'eof: YouTube stream end does not play the next Archive.org queue track', String(ytCalls));
  const ownCalls = await eofCalls(null);
  ok(ownCalls > 0, 'eof: Archive.org queue track end still advances the queue', String(ownCalls));
  await close(p);
}
{
  const ia = (i) => 'https://archive.org/download/amvtest/t' + i + '.flac';
  const str = 'http://127.0.0.1:43821/stream/s1/t1.flac';
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(mockInit);
  await ctx.addInitScript(([s, u]) => { localStorage.setItem('appleMusicCD_strMap_v1', JSON.stringify({ byStream: { [s]: u }, byOrig: { [u]: s }, byCache: {} })); }, [str, ia(1)]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__amvShell && window.__amvNb65);
  await sleep(2400);
  await p.evaluate(([s, items]) => {
    window.__amvNb65.setQueue(items, 0, 'Archive album');
    window.__m.live = { path: s, absolutePath: s, subsong: 0, title: 'Track 1', artist: 'A', album: 'Archive album', duration: 200 };
    window.__m.st = 'playing';
    window.__fire('playback:trackChanged', window.__m.live);
  }, [str, [1, 2, 3].map((i) => ({ url: ia(i), title: 'Track ' + i }))]);
  await sleep(600);
  await p.evaluate(() => { window.__m.calls.length = 0; window.__m.st = 'stopped'; window.__fire('playback:stopped', { reason: 'eof' }); });
  await sleep(1500);
  const r = await p.evaluate(() => ({ idx: window.__amvNowPlaying.getQueue().index, calls: window.__m.calls.map((c) => c.m).filter((m) => /^playlist\./.test(m)) }));
  ok(r.idx === 1 || r.calls.some((m) => /addPaths|playTrack/.test(m)), 'eof: proxied Archive.org stream end still advances the queue', JSON.stringify(r));
  await ctx.close();
}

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

  const a = await p.locator('#npQueueList .npQUser').nth(0).boundingBox({ timeout: 2000 }).catch(() => null);
  const b = await p.locator('#npQueueList .npQUser').nth(1).boundingBox({ timeout: 2000 }).catch(() => null);
  if (a && b) {
    await p.mouse.move(a.x + 60, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(a.x + 60, b.y + b.height - 3, { steps: 6 });
    await p.mouse.up();
    await sleep(500);
  }
  s = await snap();
  ok(s.rows.slice(1, 3).join() === '+Track 5,+Track 4' && !s.live, 'panel: drag reorders without playing', s.rows.join());

  await p.dblclick('#npQueueList .npQUser >> nth=1', { timeout: 2000 }).catch(() => {});
  await sleep(900);
  s = await snap();
  ok(s.live === 'Track 4' && s.rows[0] === '*Track 4' && s.rows[1] === '+Track 5' && s.rows[2] === 'Track 2', 'panel: click plays a queued row, later list unchanged', s.rows.join());

  await p.hover('#npQueueList .npQUser', { timeout: 2000 }).catch(() => {});
  await p.click('#npQueueList .npQUser .npQDel', { timeout: 2000 }).catch(() => {});
  await sleep(400);
  s = await snap();
  ok(!s.rows.some((r) => r.startsWith('+')) && s.badge === '', 'panel: remove', s.rows.join());

  await p.evaluate(() => { window.__m.order = 'shuffle'; window.__fire('playback:orderChanged'); });
  await sleep(500);
  s = await snap();
  ok(s.secs.includes('Trong danh sách: Main'), 'panel: shuffle heading', s.secs.join('|'));
  await close(p);
}

// ---- shuffle keeps the playing track in the list and marks that row ----
{
  const p = await open();
  await p.evaluate(() => {
    window.__m.order = 'shuffle';
    window.__fire('playback:orderChanged');
    window.__amvShell.openNowPlaying();
  });
  await sleep(500);
  const rowState = (i) => p.evaluate((idx) => {
    const row = document.querySelector('#npQueueList .npQRow[data-slot="later-' + idx + '"]');
    return row ? { title: row.querySelector('.npQTt').textContent, playing: row.classList.contains('playing') } : null;
  }, i);
  const first = await rowState(0);
  ok(first && first.title === 'Track 1' && first.playing, 'shuffle: playing track stays in the list as the playing row', JSON.stringify(first));
  await p.evaluate(() => {
    window.__m.cur = 2;
    window.__fire('playback:trackChanged', window.__m.tracks[2]);
  });
  await sleep(400);
  const prev = await rowState(0);
  const next = await rowState(2);
  ok(next && next.title === 'Track 3' && next.playing, 'shuffle: list row becomes playing when that track starts', JSON.stringify(next));
  ok(prev && prev.title === 'Track 1' && !prev.playing, 'shuffle: previous list row stops being the playing row', JSON.stringify(prev));
  const look = await p.evaluate(() => {
    const pick = (el) => {
      if (!el) return null;
      const s = getComputedStyle(el);
      return { bg: s.backgroundImage, border: s.borderTopColor, shadow: s.boxShadow, radius: s.borderRadius };
    };
    return {
      queue: pick(document.querySelector('#npQueueList .npQRow[data-slot="later-2"]')),
      playlist: pick(document.querySelector('#plList .plRow.playing')),
    };
  });
  ok(look.queue && look.playlist && look.queue.bg === look.playlist.bg && look.queue.border === look.playlist.border && look.queue.shadow === look.playlist.shadow, 'shuffle: playing list row matches the playlist playing row', JSON.stringify(look));
  await close(p);
}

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
  await n.click('#sleepBtn', { timeout: 2000 }).catch(() => {});
  await n.keyboard.press('Escape');
  await sleep(200);
  ok((await mode()) === 'stage' && !(await n.evaluate(() => document.getElementById('sleepPop').classList.contains('open'))), 'esc: closes popup first');
  await n.keyboard.press('Escape');
  await sleep(500);
  ok((await mode()) === 'library', 'esc: then returns to library');
  await close(n);
}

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

// ---- song row stays put and shows format ----
{
  const p = await open();
  await p.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(700);
  const before = await p.evaluate(() => {
    const row = document.querySelector('#npQueueList .npQRow[data-i="4"]');
    if (row) row._keep = 1;
    const pill = row && row.querySelector('.npQSyncPill');
    return {
      api: !!(window.__amvSongRow && window.__amvSongRow.paintThumb && window.__amvSongRow.paintStatus),
      fmt: pill ? (pill.textContent || '').trim() : '',
      shown: !!(pill && getComputedStyle(pill).display !== 'none'),
      img: !!(row && row.querySelector('.npQThumb img')),
    };
  });
  ok(before.api, 'song row: shared component is available');
  ok(before.fmt === 'FLAC' && before.shown, 'song row: queue shows FLAC', JSON.stringify(before));
  ok(before.img, 'song row: queue row shows cover art');
  await p.evaluate(() => {
    window.__m.cur = 1;
    window.__fire('playback:trackChanged', window.__m.tracks[1]);
  });
  await sleep(80);
  const soon = await p.evaluate(() => {
    const cur = document.querySelector('#npQueueList .npQRow.playing .npQTt');
    return cur ? cur.textContent : '';
  });
  ok(soon === 'Track 2', 'song row: playing row follows the live track immediately', soon);
  await sleep(400);
  const after = await p.evaluate(() => {
    const row = [...document.querySelectorAll('#npQueueList .npQRow')].find((r) => r._keep === 1);
    return { kept: !!row, title: row && row.querySelector('.npQTt').textContent };
  });
  ok(after.kept && after.title === 'Track 5', 'song row: unchanged queue row is not rebuilt', JSON.stringify(after));
  await p.evaluate(() => { window.__m.calls.length = 0; });
  await p.click('#npQueueList .npQRow[data-i="4"]');
  await sleep(200);
  const single = await p.evaluate(() => ({
    played: window.__m.calls.some((c) => c.m === 'playlist.playTrack'),
    selected: !!document.querySelector('#npQueueList .npQRow[data-i="4"].selected'),
    cur: window.__m.cur,
  }));
  ok(!single.played && single.selected && single.cur === 1, 'queue: single click selects without playing', JSON.stringify(single));
  const artBefore = await p.evaluate(() => (document.getElementById('art') || {}).getAttribute('src') || '');
  await p.evaluate(() => { window.__m.holdPlay = true; window.__m.releasePlay = null; });
  await p.dblclick('#npQueueList .npQRow[data-i="4"]');
  await sleep(200);
  const early = await p.evaluate(() => ({
    art: (document.getElementById('art') || {}).getAttribute('src') || '',
    cur: window.__m.cur,
  }));
  ok(early.cur === 1 && early.art.includes('t5.flac') && early.art !== artBefore, 'disc: cover changes before the chosen track finishes loading', JSON.stringify({ artBefore, early }));
  await p.evaluate(() => { window.__m.holdPlay = false; if (window.__m.releasePlay) window.__m.releasePlay(); });
  await sleep(1200);
  const twice = await p.evaluate(() => window.__m.cur);
  ok(twice === 4, 'queue: double click plays the row', String(twice));
  const lib = await p.evaluate(() => {
    const row = document.querySelector('#plList .plRow');
    const pill = row && row.querySelector('.iaFmt');
    return { fmt: pill ? (pill.textContent || '').trim() : '', shown: !!(pill && getComputedStyle(pill).display !== 'none') };
  });
  ok(lib.fmt === 'FLAC' && lib.shown, 'song row: library row shows FLAC', JSON.stringify(lib));
  await close(p);
}

// ---- cached downloads keep their song titles in the queue ----
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(mockInit);
  await ctx.addInitScript(() => {
    const url = 'https://archive.org/download/hoang-hai-cd-lang-tham/02.%20Luu%20But%20Ngay%20Xanh.mp3';
    const key = 'https://archive.org/download/hoang-hai-cd-lang-tham/02. Luu But Ngay Xanh.mp3';
    const path = '/tmp/amv-buffer-cache/d20c1d42606691e8.mp3';
    const meta = {
      title: 'Luu But Ngay Xanh',
      artist: 'Hoàng Hải Entertainment',
      album: 'CD LẶNG THẦM: Hoàng Hải',
      coverUrl: 'https://archive.org/download/hoang-hai-cd-lang-tham/HoangHaiCD-LangTham-2.jpg',
      identifier: 'hoang-hai-cd-lang-tham',
      format: 'MP3',
      cachePath: path,
    };
    localStorage.setItem('appleMusicCD_bufMap_v1', JSON.stringify({ byCache: { 'd20c1d42606691e8.mp3': url }, byUrl: { [key]: meta } }));
    localStorage.setItem('amv.archiveMetaByUrl', JSON.stringify({ [key]: meta }));
    if (window.__m) {
      window.__m.tracks = [{ path, absolutePath: path, subsong: 0, title: 'd20c1d42606691e8', artist: '', album: '', duration: 472, codec: '' }];
      window.__m.cur = 0;
    }
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__amvShell && window.__amvNowPlaying && window.__amvNowPlaying.adoptPlaylist);
  await sleep(2200);
  await p.evaluate(() => window.__amvNowPlaying.adoptPlaylist('g1', 0, 'Main'));
  await p.evaluate(() => window.__amvShell.openNowPlaying());
  await p.evaluate(() => window.__fire('playback:trackChanged', window.__m.tracks[0]));
  await sleep(700);
  const shown = await p.evaluate(() => {
    const row = document.querySelector('#npQueueList .npQRow.playing') || document.querySelector('#npQueueList .npQRow');
    const img = row && row.querySelector('.npQThumb img');
    const card = document.getElementById('title');
    return {
      title: row ? row.querySelector('.npQTt').textContent : '',
      artist: row ? row.querySelector('.npQAr').textContent : '',
      cover: img ? (img.getAttribute('src') || '') : '',
      card: card ? card.textContent : '',
    };
  });
  ok(shown.title === 'Luu But Ngay Xanh', 'queue: cached file shows the song title', JSON.stringify(shown));
  ok(shown.artist === 'Hoàng Hải Entertainment', 'queue: cached file shows the artist', JSON.stringify(shown));
  ok(/HoangHaiCD-LangTham-2|hoang-hai-cd-lang-tham/.test(shown.cover), 'queue: cached file shows archive cover', shown.cover);
  ok(shown.card === 'Luu But Ngay Xanh', 'card: cached file shows the song title', shown.card);
  const kept = await p.evaluate(() => {
    const key = 'https://archive.org/download/hoang-hai-cd-lang-tham/02. Luu But Ngay Xanh.mp3';
    const am = JSON.parse(localStorage.getItem('amv.archiveMetaByUrl') || '{}');
    return am[key] && am[key].title;
  });
  ok(kept === 'Luu But Ngay Xanh', 'meta: cache filename does not replace the song title', kept);
  const libTitle = await p.evaluate(() => {
    const row = document.querySelector('#plList .plRow .tt');
    return row ? row.textContent : '';
  });
  ok(libTitle === 'Luu But Ngay Xanh', 'playlist: cached file shows the song title', libTitle);
  await ctx.close();
}

// ---- missing Downcode cache files must not be handed to foobar2000 ----
{
  const p = await open();
  const missing = '/tmp/amv-downcode-cache/gdrive-missingAlbum/01.Gone.wav';
  await p.evaluate(async (path) => {
    window.__m.tracks = [
      { path: '/m/t1.flac', absolutePath: '/m/t1.flac', subsong: 0, title: 'Track 1', artist: 'Artist', album: 'Album', duration: 200 },
      { path, absolutePath: path, subsong: 0, title: '01.Gone', artist: '', album: '', duration: 120 },
    ];
    window.__m.cur = 0;
    window.__m.st = 'playing';
    await window.__amvNowPlaying.adoptPlaylist('g1', 0, 'Main');
    window.__fire('playback:trackChanged', window.__m.tracks[0]);
    window.__amvShell.openNowPlaying();
  }, missing);
  await sleep(700);
  const pruned = await p.evaluate((path) => {
    const q = window.__amvNowPlaying.getQueue();
    const titles = [...document.querySelectorAll('#npQueueList .npQTt')].map((el) => el.textContent || '');
    return {
      queue: q.tracks.map((t) => t.local || t.path),
      playlist: window.__m.tracks.map((t) => t.path),
      titles,
      stillQueued: q.tracks.some((t) => (t.local || t.path) === path),
    };
  }, missing);
  ok(!pruned.stillQueued && !pruned.playlist.includes(missing) && !pruned.titles.includes('01.Gone'), 'missing cache: unloadable file is removed from the album queue', JSON.stringify(pruned));
  await p.evaluate(() => { window.__m.calls.length = 0; });
  await p.evaluate(async () => { await window.__amvNowPlaying.playQueueIndex(0); });
  await sleep(900);
  const sent = await p.evaluate((path) => {
    const hits = [];
    for (const c of window.__m.calls) {
      if (c.m === 'playlist.addPaths' && (c.p.paths || []).includes(path)) hits.push('addPaths');
      if (c.m === 'playlist.playTrack') {
        const played = (window.__m.np || [])[c.p.index];
        if (played && played.path === path) hits.push('playTrack');
      }
    }
    return hits;
  }, missing);
  ok(sent.length === 0, 'missing cache: foobar is not asked to open the missing Downcode file', JSON.stringify(sent));
  await close(p);
}

// ---- clicking a playable queue row must not reopen missing Downcode files already in Now Playing ----
{
  const p = await open();
  const missing = '/tmp/amv-downcode-cache/gdrive-18Q8-_6jjnHOefKAyWjmQFsb0dFw7tJRe/01.Mongolian.wav';
  const local = '/Users/utninh/Downloads/ok.flac';
  const remote = 'https://archive.org/download/happy/a.mp3';
  await p.evaluate(async ({ missing, local, remote }) => {
    window.__m.tracks = [
      { path: remote, absolutePath: remote, subsong: 0, title: 'Happy', artist: '', album: '', duration: 200 },
      { path: local, absolutePath: local, subsong: 0, title: 'Doi Thay', artist: 'A', album: 'B', duration: 200 },
      { path: missing, absolutePath: missing, subsong: 0, title: 'Mongolian', artist: '', album: '', duration: 120 },
    ];
    window.__m.cur = 0;
    window.__m.st = 'playing';
    window.__m.writes = [];
    await window.__amvNowPlaying.adoptPlaylist('g1', 0, 'Main');
    window.__fire('playback:trackChanged', window.__m.tracks[0]);
    window.__amvShell.openNowPlaying();
  }, { missing, local, remote });
  await sleep(700);
  await p.evaluate(() => { window.__m.calls.length = 0; window.__m.writes = []; });
  await p.dblclick('#npQueueList .npQRow[data-i="1"]');
  await sleep(1200);
  const first = await p.evaluate((missing) => {
    const hits = [];
    for (const c of window.__m.calls) {
      if ((c.m === 'playlist.addPaths' || c.m === 'playlist.addPathsSequential') && (c.p.paths || []).includes(missing)) hits.push(c.m);
      if (c.m === 'playlist.playTrack') {
        const list = c.p.playlistGuid === 'np' ? (window.__m.np || []) : window.__m.tracks;
        const played = list[c.p.index];
        if (played && played.path === missing) hits.push('playTrack');
      }
    }
    for (const w of window.__m.writes || []) {
      if (String(w.content || '').includes(missing)) hits.push('m3u');
    }
    return { hits, np: (window.__m.np || []).map((t) => t.path), plays: window.__m.calls.filter((c) => c.m === 'playlist.playTrack').map((c) => c.p) };
  }, missing);
  ok(first.hits.length === 0, 'playable click: missing Downcode path is not opened', JSON.stringify(first));
  ok(first.plays.some((x) => x.playlistGuid === 'np'), 'playable click: playback starts on the Now Playing playlist', JSON.stringify(first.plays));

  await p.evaluate((missing) => {
    window.__m.np = (window.__m.np || []).concat([{ path: missing, absolutePath: missing, subsong: 0, title: 'Mongolian', artist: '', album: '', duration: 120 }]);
    window.__m.calls.length = 0;
    window.__m.writes = [];
  }, missing);
  await p.evaluate(async () => { await window.__amvNowPlaying.playQueueIndex(1); });
  await sleep(1200);
  const again = await p.evaluate((missing) => {
    const np = (window.__m.np || []).map((t) => t.path);
    const opened = [];
    for (const c of window.__m.calls) {
      if ((c.m === 'playlist.addPaths' || c.m === 'playlist.addPathsSequential') && (c.p.paths || []).includes(missing)) opened.push(c.m);
      if (c.m === 'playlist.playTrack') {
        const list = c.p.playlistGuid === 'np' ? (window.__m.np || []) : window.__m.tracks;
        if (list.some((t) => t && t.path === missing)) opened.push('playlist-still-has-missing');
        const played = list[c.p.index];
        if (played && played.path === missing) opened.push('playTrack');
      }
    }
    return { np, opened, plays: window.__m.calls.filter((c) => c.m === 'playlist.playTrack') };
  }, missing);
  ok(!again.np.includes(missing) && again.opened.length === 0, 'second click: stale missing Downcode path is removed before playback', JSON.stringify(again));
  await close(p);
}

// ---- queue shows tracks that are downloading or waiting to download, with progress ----
{
  const p = await open();
  const ready = '/tmp/amv-downcode-cache/gdrive-folder-qdl/01.Ready.flac';
  const downloading = '/tmp/amv-downcode-cache/gdrive-folder-qdl/02.Down.flac';
  const waiting = '/tmp/amv-downcode-cache/gdrive-folder-qdl/03.Wait.flac';
  const gone = '/tmp/amv-downcode-cache/gdrive-folder-qdl/04.Gone.flac';
  await p.evaluate(async ({ ready, downloading, waiting, gone }) => {
    const orig = window.fb2k.invoke.bind(window.fb2k);
    window.fb2k.invoke = async (m, params = {}) => {
      if (m === 'file.getInfo') {
        const path = String(params.path || '');
        if (path === ready) return { success: true, exists: true, size: 4096 };
        if (/amv-downcode-cache/.test(path)) return { success: true, exists: false, size: 0 };
      }
      return orig(m, params);
    };
    window.__amvSyncStatus.report(
      { localPath: downloading, path: downloading },
      { state: 'downloading', channel: 'gdrive', loaded: 42, total: 100, pct: 42 },
    );
    window.__amvSyncStatus.report(
      { localPath: waiting, path: waiting },
      { state: 'queued', channel: 'gdrive', total: 100 },
    );
    const item = (path, title) => ({
      path, local: path, url: '', title, artist: 'Liu Jiajia', album: 'QDL', duration: 200,
    });
    window.__amvNowPlaying.adoptQueue([
      item(ready, 'Ready Song'),
      item(downloading, 'Downloading Song'),
      item(waiting, 'Waiting Song'),
      item(gone, 'Gone Song'),
    ], 0, { title: 'QDL Album' });
    window.__amvShell.openNowPlaying();
  }, { ready, downloading, waiting, gone });
  await sleep(800);
  const shown = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('#npQueueList .npQRow')].map((row) => {
      const title = (row.querySelector('.npQTt') || {}).textContent || '';
      const pill = row.querySelector('.npQSyncPill');
      const lbl = pill && pill.querySelector('.iaFmtLbl');
      return {
        title,
        text: lbl ? String(lbl.textContent || '') : String((pill && pill.textContent) || ''),
        loading: !!(pill && pill.classList.contains('buf-loading')),
      };
    });
    const q = window.__amvNowPlaying.getQueue();
    return {
      titles: rows.map((r) => r.title),
      rows,
      queue: q.tracks.map((t) => t.title),
    };
  });
  ok(shown.queue.includes('Downloading Song') && shown.titles.includes('Downloading Song'), 'queue keeps a track that is still downloading', JSON.stringify(shown));
  ok(shown.queue.includes('Waiting Song') && shown.titles.includes('Waiting Song'), 'queue keeps a track that is waiting to download', JSON.stringify(shown));
  const down = shown.rows.find((r) => r.title === 'Downloading Song');
  const wait = shown.rows.find((r) => r.title === 'Waiting Song');
  ok(!!(down && down.loading && /42%/.test(down.text)), 'queue shows download progress', JSON.stringify(down));
  ok(!!(wait && wait.loading && /^\(0%\) - [A-Z0-9]+$/.test(wait.text)), 'queue marks a track preparing to download steady (0%) - FMT queued badge', JSON.stringify(wait));
  ok(!shown.queue.includes('Gone Song') && !shown.titles.includes('Gone Song'), 'queue still drops a cache file that is gone and not downloading', JSON.stringify(shown));
  await close(p);
}

// ---- paused playback does not show a PAUSED label ----
{
  const p = await open();
  await p.evaluate(() => {
    window.__m.st = 'paused';
    window.__fire('playback:paused', {});
    window.__amvShell.openNowPlaying();
  });
  await sleep(500);
  const label = await p.evaluate(() => {
    const el = document.getElementById('state');
    return { text: el ? String(el.textContent || '').trim() : 'missing', display: el ? getComputedStyle(el).display : '' };
  });
  ok(label.text === '', 'paused: PAUSED label is not shown', JSON.stringify(label));
  await close(p);
}

// ---- album link from Now Playing returns to the Library album ----
{
  const p = await open();
  const remote = 'https://archive.org/download/skynote-live/01.flac';
  await p.evaluate(async (path) => {
    const orig = window.fb2k.invoke.bind(window.fb2k);
    window.fb2k.invoke = async (m, params = {}) => {
      if (m === 'http.get' && String(params.url || '').includes('archive.org/metadata/skynote-live')) {
        return {
          success: true,
          status: 200,
          body: JSON.stringify({
            metadata: { identifier: 'skynote-live', title: 'SKYNote Live', creator: 'Quoc Thien', year: '2025', mediatype: 'audio' },
            files: [{ name: '01.flac', source: 'original', format: 'Flac', track: '1', length: '200', size: '20000000' }],
          }),
        };
      }
      return orig(m, params);
    };
    window.__m.tracks = [{ path, absolutePath: path, subsong: 0, title: 'Tu Dung Thanh Nguoi La', artist: 'Quoc Thien', album: 'Mini Live Stage SKYNote', duration: 200 }];
    window.__m.cur = 0;
    window.__m.live = null;
    window.__m.st = 'playing';
    window.__fire('playback:trackChanged', window.__m.tracks[0]);
    window.__amvShell.openNowPlaying();
  }, remote);
  await p.waitForFunction(() => document.getElementById('sub') && document.getElementById('sub').classList.contains('iaLink'), null, { timeout: 4000 }).catch(() => {});
  const before = await p.evaluate(() => ({
    mode: document.getElementById('app').dataset.shellMode,
    link: document.getElementById('sub').classList.contains('iaLink'),
    title: document.getElementById('sub').title || '',
  }));
  await p.click('#sub');
  await sleep(700);
  const after = await p.evaluate(() => ({
    mode: document.getElementById('app').dataset.shellMode,
    tab: document.getElementById('side') && document.getElementById('side').classList.contains('iaMode'),
    item: (document.getElementById('iaItemId') || {}).textContent || '',
    view: document.getElementById('iaItemView') && getComputedStyle(document.getElementById('iaItemView')).display !== 'none',
  }));
  ok(before.mode === 'stage' && before.link, 'album link: now playing shows the album link', JSON.stringify(before));
  ok(after.mode === 'library', 'album link: click returns to Library', JSON.stringify(after));
  ok(after.tab && after.item === 'skynote-live', 'album link: Library opens that album', JSON.stringify(after));
  await close(p);
}

ok(errors.length === 0, 'no page errors', errors.join(' | '));
await browser.close();
srv.close();
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
