#!/usr/bin/env node
/**
 * NB-73: Library shell + independent Now Playing queue.
 */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

let pass = 0;
let fail = 0;
const ok = (c, m) => {
  if (c) { pass++; console.log('PASS', m); }
  else { fail++; console.log('FAIL', m); }
};

for (const s of [
  'id="libNav"',
  'id="libPlayerBar"',
  'id="npShell"',
  'id="npQueuePanel"',
  'id="npQueueToggleBtn"',
  'data-shell-mode',
  'translate3d(0, 100%, 0)',
  'cubic-bezier(0.22, 1, 0.36, 1)',
  'prefers-reduced-motion',
  'window.__amvShell',
  'replaceQueue',
  'addToQueue',
  'playNext',
  'removeFromQueue',
  'moveQueueItem',
  'clearQueue',
  'amv.npQueue.v1',
  'ui:mode',
  'queue:changed',
]) {
  ok(html.includes(s), 'static: ' + s);
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    try {
      chromium = (await import('playwright-core')).chromium;
    } catch (e) {
      console.log('SKIP playwright (playwright-core not installed); static checks only');
      return null;
    }
  }
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of exePaths) {
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    } catch { /* */ }
  }
  try {
    return await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  } catch (e) {
    console.log('SKIP playwright launch:', String(e.message || e));
    return null;
  }
}

function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title) => ({ path: p, absolutePath: p, subsong: 0, title, artist: 'A', album: 'Al', duration: 180, trackNumber: 1, totalTracks: 1, bitrate: 320 });
  const playlists = [{ guid: 'g1', name: 'Chill', tracks: [mk('/music/a.mp3', 'Local A'), mk('/music/b.mp3', 'Local B')] }];
  const state = { playlists, current: playlists[0].tracks[0], playState: 'playing', calls: [], listeners: {} };
  window.__mock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 12, duration: 180 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (method === 'playlist.getAll') return { success: true, playlists: playlists.map((p) => ({ guid: p.guid, name: p.name })) };
      if (method === 'playlist.create') return { success: true, guid: 'np' };
      if (method === 'playlist.clear' || method === 'playlist.setActive' || method === 'playlist.playTrack') return { success: true };
      if (method === 'playlist.addPaths') return { success: true, addedCount: (params.paths || []).length };
      if (method === 'playlist.getTracks') {
        const pl = playlists.find((p) => p.guid === params.playlistGuid) || playlists[0];
        const tracks = (pl.tracks || []).map((t) => ({ path: t.path }));
        return { success: true, tracks, total: tracks.length };
      }
      if (method === 'titleformat.eval') return { success: true, result: 'x' };
      return { success: true };
    },
    on() {},
  };
}

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      try {
        const body = readFileSync(join(ROOT, 'index.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
      } catch {
        res.writeHead(404); res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/index.html' }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const { srv, url } = await startServer();
  mkdirSync('/tmp/nb73-lib-np', { recursive: true });
  const browser = await launchBrowser();
  if (!browser) {
    srv.close();
    console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed (playwright skipped)');
    if (fail > 0) process.exit(1);
    return;
  }
  const context = await browser.newContext();
  await context.addInitScript(mockInit);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__amvShell && window.__amvNowPlaying && window.__amvNowPlaying.replaceQueue, null, { timeout: 30000 });
  await sleep(1500);

  ok(await page.evaluate(() => document.getElementById('app').classList.contains('amv-lib-mode')), 'default library mode');
  ok((await page.$$('#libNav .libNavBtn')).length >= 8, 'lib nav sections');

  await page.click('[data-lib-nav="online-ia"]');
  await sleep(200);
  ok(await page.evaluate(() => document.getElementById('side').classList.contains('iaMode')), 'nav opens Archive.org');

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(200);

  await page.keyboard.press('Control+K');
  await sleep(100);
  ok(await page.evaluate(() => document.activeElement && (document.activeElement.id === 'libGlobalSearch' || document.activeElement.id === 'searchInput')), 'Ctrl+K focuses search');

  await page.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(200);
  ok(await page.evaluate(() => document.getElementById('app').classList.contains('amv-stage-mode')), 'open stage');
  ok(await page.evaluate(() => window.__amvShell.mode() === 'stage'), 'shell mode stage');

  await page.evaluate(() => window.__amvShell.closeNowPlaying());
  await sleep(150);
  ok(await page.evaluate(() => window.__amvShell.mode() === 'library'), 'collapse to library');

  const q = await page.evaluate(async () => {
    localStorage.removeItem('amv.npQueue.v1');
    const iaTr = { url: 'https://archive.org/download/x/a.flac', title: 'Archive Track', artist: 'IA', album: 'Al', duration: 200 };
    const dcTr = { url: 'https://example.com/dc.mp3', title: 'DC Track', artist: 'DC', album: 'Al2', duration: 210 };
    await window.__amvNowPlaying.replaceQueue([iaTr, dcTr], 0, { title: 'Mixed Queue' });
    await window.__amvNowPlaying.addToQueue({ local: '/music/c.mp3', title: 'Local C', artist: 'L', duration: 100 });
    const g1 = window.__amvNowPlaying.getQueue();
    window.__amvNowPlaying.removeFromQueue(1);
    window.__amvNowPlaying.moveQueueItem(1, 0);
    const g2 = window.__amvNowPlaying.getQueue();
    window.__amvNowPlaying.clearQueue();
    const persisted = localStorage.getItem('amv.npQueue.v1');
    await window.__amvNowPlaying.replaceQueue([iaTr], 0, { title: 'Persist' });
    const reload = localStorage.getItem('amv.npQueue.v1');
    window.__amvNowPlaying.reload();
    return { n1: g1.tracks.length, n2: g2.tracks.length, persisted: !!persisted, reload: !!reload };
  });
  ok(q.n1 === 3, 'addToQueue mixes sources (3 tracks)');
  ok(q.n2 === 2, 'remove + move');
  ok(q.reload, 'persistence localStorage');

  await page.evaluate(() => {
    if (window.__amvSyncStatus) {
      window.__amvSyncStatus.report({ url: 'https://archive.org/download/x/a.flac' }, { state: 'downloading', channel: 'archive', loaded: 500, total: 5000, pct: 10 });
    }
  });
  await sleep(100);
  ok(await page.evaluate(() => {
    window.__amvShell.openNowPlaying();
    const row = document.querySelector('#npQueueList .npQRow .iaFmt');
    return !!(row && (row.classList.contains('buf-loading') || row.querySelector('.bufFill')));
  }), 'sync pill on np queue row');


  // ---- NB-74: live playback sync (stage + bottom bar), badge separators, queue auto-populate ----
  {
    const ctx2 = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    await ctx2.addInitScript(() => {
      window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
      window.__AMV_OTA_APPLY_DELAY_MS = 60000;
      const L = {};
      window.__L = L;
      const mk = (i) => ({ path: '/m/t' + i + '.flac', absolutePath: '/m/t' + i + '.flac', subsong: 0, title: 'Track ' + i, artist: 'Artist ' + i, album: 'Al', duration: 200 + i });
      const M = { st: 'stopped', cur: 0, pos: 0, tracks: [mk(1), mk(2), mk(3)] };
      window.__m = M;
      window.fb2k = {
        async invoke(m, params) {
          params = params || {};
          if (m === 'playback.getState') return { success: true, state: M.st };
          if (m === 'playback.getCurrentTrack') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, track: M.tracks[M.cur] };
          if (m === 'playback.getCurrentTrackIndex') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, playlistGuid: 'g1', index: M.cur };
          if (m === 'playback.getPosition') return { success: true, position: M.pos, duration: 203 };
          if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -1.2, muted: false };
          if (m === 'titleformat.eval') {
            const t = M.tracks[M.cur];
            const pt = String(params.pattern || '');
            if (pt.includes('codec')) return { success: true, result: 'FLAC' };
            if (pt.includes('bitrate')) return { success: true, result: '941' };
            if (pt.includes('samplerate')) return { success: true, result: '44100' };
            if (pt.includes('artist')) return { success: true, result: t.artist };
            if (pt.includes('title')) return { success: true, result: t.title };
            return { success: true, result: '' };
          }
          if (m === 'config.getOutputDevices') return { success: true, devices: [{ name: 'Default', id: 'd0', isCurrent: false }, { name: 'FOSTEX HP-A3', id: 'd1', isCurrent: true }] };
          if (m === 'playlist.getAll') return { success: true, playlists: [{ guid: 'g1', name: 'Quan' }] };
          if (m === 'playlist.getTracks') return { success: true, tracks: M.tracks, total: M.tracks.length };
          if (m === 'playlist.getActive') return { success: true, guid: 'g1' };
          return { success: true };
        },
        on(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
      };
    });
    const p2 = await ctx2.newPage();
    const errs = [];
    p2.on('pageerror', (e) => errs.push(String(e)));
    await p2.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p2.waitForFunction(() => window.__amvShell && window.__amvNowPlaying, null, { timeout: 30000 });
    await sleep(2600);

    const snap = () => p2.evaluate(() => {
      const g = (id) => document.getElementById(id);
      const t = (id) => (g(id) ? g(id).textContent : null);
      const rect = (id) => { const b = g(id).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const ids = {};
      for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
      return {
        title: t('title'), tCur: t('tCur'), tDur: t('tDur'),
        stagePause: g('icoPause').style.display, clonePause: g('libClone_icoPause') ? g('libClone_icoPause').style.display : null,
        barTitle: t('libBarTitle'), barArtist: t('libBarArtist'), fmt: t('libBarFmt'),
        barCur: t('libBarCur'), barDur: t('libBarDur'), barOut: t('libBarOutName'), outDev: t('outDevName'),
        shuffleOn: g('btnShuffle').classList.contains('on'), cloneShuffleOn: g('libClone_btnShuffle') ? g('libClone_btnShuffle').classList.contains('on') : null,
        npRows: document.querySelectorAll('#npQueueList .npQRow').length,
        npPlaying: [...document.querySelectorAll('#npQueueList .npQRow')].findIndex((r) => r.classList.contains('playing')),
        dups: Object.values(ids).filter((n) => n > 1).length,
        bar: rect('libPlayerBar'), lang: rect('langSwitch'), ver: rect('amvVersion'),
      };
    });
    const fire = (ev, arg) => p2.evaluate(([ev, arg]) => { for (const f of window.__L[ev] || []) f(arg); }, [ev, arg]);

    ok((await p2.evaluate(() => (window.__L['playback:trackChanged'] || []).length)) >= 4, 'NB-74: preamble playback listeners registered (bridge before preamble)');
    ok((await p2.evaluate(() => (window.__L['playback:time'] || []).length)) >= 1, 'NB-74: playback:time listener registered');

    let s0 = await snap();
    ok(s0.npRows === 3, 'NB-74: empty Now Playing queue auto-populates from active playlist on startup (' + s0.npRows + ')');
    ok(s0.dups === 0, 'NB-74: bottom bar clones have no duplicate DOM ids');

    await p2.evaluate(() => { window.__m.st = 'playing'; window.__m.pos = 42; });
    await fire('playback:trackChanged', null);
    await fire('playback:time', { position: 42 });
    await sleep(1600);
    let s1 = await snap();
    ok(s1.title === 'Track 1', 'NB-74: stage title follows live track (' + s1.title + ')');
    ok(s1.stagePause === 'block', 'NB-74: stage shows Pause while playing');
    ok(s1.clonePause === 'block', 'NB-74: bottom bar shows Pause while playing');
    ok(s1.barTitle === 'Track 1' && /Artist 1/.test(s1.barArtist || ''), 'NB-74: bottom bar title/artist follow live track');
    ok(s1.tDur !== '0:00' && s1.barDur === s1.tDur && s1.barCur === s1.tCur, 'NB-74: bottom bar time mirrors stage (' + s1.barCur + '/' + s1.barDur + ')');
    ok(s1.fmt === 'FLAC \u00b7 941 kbps \u00b7 44.1 kHz', 'NB-74: format badge joined with " \u00b7 " (' + s1.fmt + ')');
    ok(!/FLAC\d/.test(s1.fmt || ''), 'NB-74: format badge never glued');
    ok(s1.outDev === 'FOSTEX HP-A3' && s1.barOut === 'FOSTEX HP-A3', 'NB-74: output device live on stage + bottom bar (' + s1.barOut + ')');
    ok(s1.lang.b <= (await p2.evaluate(() => window.innerHeight)) - 2 && s1.bar.b <= (await p2.evaluate(() => window.innerHeight)) - 2, 'NB-74: VI/EN + player bar inside viewport (bar ' + Math.round(s1.bar.b) + ', lang ' + Math.round(s1.lang.b) + ')');

    await p2.evaluate(() => { window.__m.cur = 1; });
    await fire('playback:trackChanged', null);
    await sleep(1200);
    let s2 = await snap();
    ok(s2.title === 'Track 2' && s2.barTitle === 'Track 2', 'NB-74: track change updates stage + bottom bar');
    ok(s2.npPlaying === 1, 'NB-74: Now Playing queue highlights live track (' + s2.npPlaying + ')');

    await p2.evaluate(() => { window.__m.st = 'paused'; });
    await fire('playback:paused', null);
    await fire('playback:stateChanged', null);
    await sleep(900);
    let s3 = await snap();
    ok(s3.stagePause === 'none' && s3.clonePause === 'none', 'NB-74: paused shows Play on stage + bottom bar');

    // artwork mirror
    await p2.evaluate(() => {
      const px = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      for (const id of ['art', 'coverArt']) { const e = document.getElementById(id); e.src = px; e.style.display = 'block'; }
    });
    await sleep(700);
    ok(await p2.evaluate(() => /data:image/.test(document.getElementById('libBarThumb').style.backgroundImage)), 'NB-74: bottom bar artwork mirrors live art');

    // favorite heart mirror
    await p2.evaluate(() => { document.getElementById('favNowBtn').classList.add('on'); });
    await sleep(700);
    ok(await p2.evaluate(() => document.getElementById('libBarFav').classList.contains('on')), 'NB-74: bottom bar heart mirrors favorite state');

    // shuffle mirror
    await p2.evaluate(() => { document.getElementById('btnShuffle').classList.add('on'); });
    await sleep(700);
    ok(await p2.evaluate(() => document.getElementById('libClone_btnShuffle').classList.contains('on')), 'NB-74: bottom bar shuffle mirrors stage');

    // collapse button vs art mode switch in stage
    await p2.evaluate(() => window.__amvShell.openNowPlaying());
    await sleep(700);
    const ov = await p2.evaluate(() => {
      const a = document.getElementById('npCollapseBtn').getBoundingClientRect();
      const b = document.getElementById('artModeSwitch').getBoundingClientRect();
      const lang = document.getElementById('langSwitch').getBoundingClientRect();
      return { overlap: !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top), langRight: lang.right, vw: innerWidth };
    });
    ok(!ov.overlap, 'NB-74: collapse button does not overlap Vinyl/Square switch');
    ok(ov.langRight <= ov.vw, 'NB-74: VI/EN pill fully inside viewport on stage');
    ok(errs.length === 0, 'NB-74: no page errors (' + errs.join(' | ') + ')');

    // ---- NB-75: queue toolbar toggle, row layout, sheet CSS, sidebar playlists, chrome hide ----
    await p2.evaluate(() => {
      window.__amvShell.closeNowPlaying();
      const p = document.getElementById('npQueuePanel');
      if (p) p.classList.remove('open');
      window.__amvShell.openNowPlaying();
    });
    await sleep(400);
  ok(await p2.evaluate(() => {
    const btn = document.getElementById('npQueueToggleBtn');
    const p = document.getElementById('npQueuePanel');
    return !!(btn && btn.offsetParent !== null && p && !p.classList.contains('open'));
  }), 'NB-75: queue toggle visible when panel collapsed');
    await p2.evaluate(() => {
      const b = document.getElementById('npQueueToggleBtn');
      if (b) b.click();
    });
    await sleep(250);
    ok(await p2.evaluate(() => document.getElementById('npQueuePanel').classList.contains('open')), 'NB-75: queue toggle opens panel');

    const rowChk = await p2.evaluate(() => {
      const row = document.querySelector('#npQueueList .npQRow');
      if (!row) return { ok: false, why: 'no row' };
      const del = row.querySelector('.npQDel');
      const pill = row.querySelector('.npQSyncPill');
      const idlePill = pill && (pill.classList.contains('npQSyncIdle') || pill.style.display === 'none');
      const tail = row.querySelector('.npQTail');
      const drt = del ? del.getBoundingClientRect() : null;
      const trt = tail ? tail.getBoundingClientRect() : null;
      const delRow = del && tail && drt && trt && Math.abs(drt.top - trt.top) < 6;
      const title = row.querySelector('.npQTt')?.textContent || '';
      const badTitle = /\/tmp\/|%(20|2F)/i.test(title);
      return { ok: !!del && delRow && idlePill && !badTitle, delRow, idlePill, title };
    });
    ok(rowChk.ok, 'NB-75: single-line npQRow, no idle pill, clean title (' + JSON.stringify(rowChk) + ')');

    ok(await p2.evaluate(() => {
      const sh = document.getElementById('npShell');
      const st = sh && getComputedStyle(sh);
      return !!(st && /matrix|translate/.test(st.transform) && st.transitionDuration && st.transitionDuration !== '0s');
    }), 'NB-75: npShell slide transition CSS');

    await p2.evaluate(() => window.__amvShell.closeNowPlaying());
    await sleep(350);
    ok(await p2.evaluate(() => document.getElementById('app').getAttribute('data-shell-mode') === 'library'), 'NB-75: data-shell-mode library after collapse');

    await p2.waitForFunction(() => document.querySelectorAll('#plMenu .plItem[data-guid]').length > 0, null, { timeout: 8000 });
    await p2.evaluate(() => {
      if (window.__amvShell.refreshPlaylists) window.__amvShell.refreshPlaylists();
    });
    await p2.waitForFunction(() => document.querySelectorAll('#libNavPlaylists .libNavBtn').length > 0, null, { timeout: 5000 });
    await p2.click('#libNavPlaylists .libNavBtn');
    await sleep(700);
    ok(await p2.evaluate(() => {
      const side = document.getElementById('side');
      const activeNav = document.querySelector('#libNavPlaylists .libNavBtn.on');
      const plActive = document.querySelector('#plMenu .plItem.active:not(.allEntry):not(.favEntry)');
      const pick = (document.getElementById('plPickName') || {}).textContent || '';
      return !!(side && !side.classList.contains('iaMode') && activeNav && plActive && /Chill|Quan/i.test(pick));
    }), 'NB-75: sidebar playlist click selects playlist in library');

    await p2.click('[data-lib-nav="online-ia"]');
    await sleep(300);
    ok(await p2.evaluate(() => {
      const bar = document.getElementById('libTopBar');
      const side = document.getElementById('side');
      return side.classList.contains('iaMode') && bar && getComputedStyle(bar).display === 'none';
    }), 'NB-75: libTopBar hidden on Archive.org');

    await p2.click('[data-lib-nav="online-dc"]');
    await sleep(300);
    ok(await p2.evaluate(() => {
      const bar = document.getElementById('libTopBar');
      return document.getElementById('side').classList.contains('dcMode') && bar && getComputedStyle(bar).display === 'none';
    }), 'NB-75: libTopBar hidden on Downcode');

    await p2.evaluate(() => window.__amvShell.closeNowPlaying());
    await sleep(200);
    const foot = await snap();
    ok(foot.lang.b <= (await p2.evaluate(() => window.innerHeight)) - 2, 'NB-75: VI/EN pill inside viewport, not clipped');

    await ctx2.close();
  }

  await context.close();
  await browser.close();
  srv.close();
  console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
  if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });