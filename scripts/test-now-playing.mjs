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

  await p.click('#npQueueList .npQUser >> nth=1', { timeout: 2000 }).catch(() => {});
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

ok(errors.length === 0, 'no page errors', errors.join(' | '));
await browser.close();
srv.close();
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
