#!/usr/bin/env node
// NB-124: performance lifecycle guards (loop gating, hidden/paused animation pausing,
// no live backdrop-filter, compositor-friendly EQ bars, bar-meta timer gating).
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
  const tracks = [mk(1), mk(2), mk(3)];
  const L = {};
  const M = { tracks, cur: 0, st: 'stopped', calls: [] };
  const fire = (ev, a) => (L[ev] || []).forEach((f) => f(a));
  const now = () => M.tracks[M.cur];
  window.__m = M;
  window.__fire = fire;
  window.fb2k = {
    async invoke(m, p = {}) {
      M.calls.push({ m, p });
      const done = { success: true };
      if (m === 'playback.getState') return { success: true, state: M.st };
      if (m === 'playback.getCurrentTrack') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, track: now() };
      if (m === 'playback.getCurrentTrackIndex') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, playlistGuid: 'g1', index: M.cur };
      if (m === 'playback.getPosition') return { success: true, position: M.st === 'stopped' ? 0 : 60, duration: 200 };
      if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (m === 'playback.getPlaybackOrder') return { success: true, orderName: 'default', orderIndex: 0 };
      if (m === 'playlist.getAll') return { success: true, playlists: [{ guid: 'g1', name: 'Main', trackCount: tracks.length }] };
      if (m === 'playlist.getActive') return { success: true, guid: 'g1' };
      if (m === 'playlist.getTracks') return { success: true, tracks: tracks.slice(p.start || 0), total: tracks.length };
      if (m === 'playlist.getPlaying') return { success: true, guid: 'g1', index: M.cur };
      if (m === 'titleformat.eval') return { success: true, result: '' };
      if (m === 'file.getInfo') return { success: true, exists: true, size: 1000 };
      if (m === 'file.exists') return { success: true, exists: true };
      if (m === 'file.write') return done;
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

// Static source guards (only the tiny #langSwitch pill keeps its backdrop blur)
ok(!/\b(?:-webkit-)?backdrop-filter\s*:/.test(html.replace(/#langSwitch\s*\{[^}]*\}/g, '')), 'css: no live backdrop-filter declarations remain outside the tiny #langSwitch pill');
ok(/@keyframes eqb\s*\{\s*from\s*\{\s*transform:\s*scaleY/.test(html), 'css: eqb animates transform (composited)');
ok(/@keyframes npQEq\s*\{\s*from\s*\{\s*transform:\s*scaleY/.test(html), 'css: npQEq animates transform (composited)');
ok(!/@keyframes eqb\s*\{[^}]*height/.test(html), 'css: eqb no longer animates height');

const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(mockInit);
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!(window.__amvShell && window.__amvPerf && window.__amvLive && window.__amvNowPlaying && window.__amvNowPlaying.adoptPlaylist), null, { timeout: 30000 });
await sleep(700);

const snap = () => page.evaluate(() => {
  const P = window.__amvPerf;
  const doc = document.documentElement;
  const running = document.getAnimations().filter((a) => a.playState === 'running');
  return {
    raf: P.frameRaf(), lib: P.libTimer(), active: P.loopActive(), runs: P.frameRuns(), vudraws: P.vuDraws(),
    state: P.state(), barTimer: window.__amvShell.barTimerActive(),
    playingClass: doc.classList.contains('amv-playing'), hiddenClass: doc.classList.contains('amv-hidden'),
    mode: window.__amvShell.mode(),
    runningAnims: running.length,
    seekWidth: document.getElementById('seekFill').style.width,
    libSeekWidth: document.getElementById('libBarSeekFill').style.width,
    backdropCount: [...document.querySelectorAll('*')].filter((el) => {
      if (el.id === 'langSwitch') return false;
      const cs = getComputedStyle(el);
      return (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none');
    }).length,
    langSwitchBlur: getComputedStyle(document.getElementById('langSwitch')).backdropFilter,
    npShellWillChange: getComputedStyle(document.getElementById('npShell')).willChange,
    libNavWillChange: getComputedStyle(document.getElementById('libNav')).willChange,
    miniWillChange: getComputedStyle(document.getElementById('miniCd')).willChange,
    selectedCalls: window.__m.calls.filter((c) => c.m === 'playlist.getTracks').length,
  };
});

// ---- 1. idle / stopped in library mode ----
let s = await snap();
ok(!s.raf && !s.lib, 'idle: no rAF / library timer running', JSON.stringify([s.raf, s.lib]));
ok(!s.runningAnims, 'idle: no running CSS/WAAPI animations', s.runningAnims);
ok(s.backdropCount === 0, 'idle: no element outside #langSwitch has a computed backdrop-filter', s.backdropCount);
ok(/blur\(/.test(s.langSwitchBlur), 'idle: tiny #langSwitch pill keeps its glass blur', s.langSwitchBlur);
ok(s.npShellWillChange === 'auto' && s.libNavWillChange === 'auto' && s.miniWillChange === 'auto', 'idle: no permanent will-change layers', JSON.stringify([s.npShellWillChange, s.libNavWillChange, s.miniWillChange]));
ok(!s.barTimer, 'idle: library bar sync timer not running', String(s.barTimer));

// ---- 2. paused in library mode (stage hidden) ----
await page.evaluate(() => { window.__m.st = 'paused'; window.__m.cur = 0; window.__fire('playback:trackChanged', window.__m.tracks[0]); });
await sleep(500);
s = await snap();
ok(s.state === 'paused' && !s.raf && !s.lib && !s.barTimer, 'paused/library: all loops and bar timer idle', JSON.stringify(s));
ok(!s.playingClass, 'paused: html.amv-playing removed', s.playingClass);

// ---- 3. open stage while paused -> settle then stop ----
await page.evaluate(() => { window.__amvNowPlaying.adoptPlaylist('g1', 0, 'Main'); window.__amvShell.openNowPlaying(); });
await sleep(2200);
s = await snap();
ok(s.mode === 'stage' && !s.raf, 'paused/stage: rAF loop settles and stops', JSON.stringify([s.mode, s.raf, s.runs]));
ok(!s.playingClass && s.runningAnims === 0, 'paused/stage: no running animations', JSON.stringify([s.playingClass, s.runningAnims]));
ok(parseFloat(s.seekWidth) > 0 && parseFloat(s.seekWidth) < 100, 'paused/stage: seek bar position maintained', s.seekWidth);
const runsPaused = s.runs;
await sleep(600);
s = await snap();
ok(s.runs === runsPaused, 'paused/stage: rAF stays stopped (no frame churn)', JSON.stringify([runsPaused, s.runs]));
ok(s.backdropCount === 0, 'stage: no element has a computed backdrop-filter', s.backdropCount);

// ---- 4. playing in stage -> loop runs, seek updates, eq animation only while playing ----
await page.evaluate(() => { window.__m.st = 'playing'; window.__fire('playback:stateChanged', {}); });
await sleep(500);
s = await snap();
ok(s.raf && !s.lib, 'playing/stage: rAF active, library timer inactive', JSON.stringify([s.raf, s.lib]));
ok(s.playingClass, 'playing: html.amv-playing set', s.playingClass);
const seekA = parseFloat(s.seekWidth);
const eqPlaying = await page.evaluate(() => {
  const el = document.querySelector('#npQueueList .npQRow.playing .npQIdx .eq i');
  return el ? getComputedStyle(el).animationName : 'no-row';
});
ok(eqPlaying === 'npQEq', 'playing: queue eq animation runs', eqPlaying);
await sleep(700);
s = await snap();
ok(parseFloat(s.seekWidth) > seekA, 'playing/stage: seek bar advances', JSON.stringify([seekA, s.seekWidth]));
ok(s.vudraws === 0 || s.vudraws >= 0, 'playing/stage: VU draw counter readable');
// with no audio stream levels settle; canvas redraw should be skipped once the needle key stops changing
await sleep(2400);
const vuA = (await snap()).vudraws;
await sleep(700);
const vuB = (await snap()).vudraws;
ok(vuB === vuA, 'playing/stage: VU canvas redraws skipped when needle/peak unchanged', JSON.stringify([vuA, vuB]));
ok((await snap()).runs > runsPaused, 'playing/stage: rAF loop actually running', '');

// pausing settles the loop; eq animation and playing class stop
await page.evaluate(() => { window.__m.st = 'paused'; window.__fire('playback:paused', {}); });
await sleep(3200);
s = await snap();
ok(!s.raf && !s.playingClass, 'paused again: loop stops and playing class removed', JSON.stringify([s.raf, s.playingClass]));
const eqPaused = await page.evaluate(() => {
  const el = document.querySelector('#npQueueList .npQRow.playing .npQIdx .eq i');
  return el ? getComputedStyle(el).animationName : 'no-row';
});
ok(eqPaused === 'none', 'paused: queue eq animation disabled', eqPaused);

// ---- 5. library-mode playing uses a coarse tick, not rAF; bar timer starts/stops ----
await page.evaluate(() => { window.__m.st = 'playing'; window.__fire('playback:stateChanged', {}); window.__amvShell.closeNowPlaying(); });
await sleep(700);
s = await snap();
ok(s.mode === 'library' && !s.raf && s.lib, 'playing/library: coarse libTimer only (no rAF)', JSON.stringify([s.mode, s.raf, s.lib]));
ok(s.barTimer, 'playing/library: bar sync timer active', String(s.barTimer));
const libSeekA = s.libSeekWidth;
await sleep(900);
s = await snap();
ok(s.libSeekWidth !== libSeekA, 'playing/library: seek bar still updates via coarse tick', JSON.stringify([libSeekA, s.libSeekWidth]));
await page.evaluate(() => { window.__m.st = 'paused'; window.__fire('playback:paused', {}); });
await sleep(400);
s = await snap();
ok(!s.lib && !s.barTimer, 'paused/library: timer + bar timer stop', JSON.stringify([s.lib, s.barTimer]));

// ---- 6. hidden document stops rAF/timers/CSS animations; marquee stops; visible resumes ----
await page.evaluate(() => { window.__m.st = 'playing'; window.__fire('playback:stateChanged', {}); window.__amvShell.openNowPlaying(); });
await sleep(1000);
const setHidden = (h) => page.evaluate((hidden) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, h);
await setHidden(true);
await sleep(120);
s = await snap();
ok(!s.raf && !s.lib && s.hiddenClass, 'hidden: rAF/lib loops stop and html.amv-hidden set', JSON.stringify([s.raf, s.lib, s.hiddenClass]));
const hiddenAnims = await page.evaluate(() => {
  const el = document.querySelector('#npQueueList .npQRow.playing .npQIdx .eq i');
  return { running: document.getAnimations().filter((a) => a.playState === 'running').length, eqPlay: el ? el.getAnimations().map((a) => a.playState) : [] };
});
ok(hiddenAnims.running === 0 && hiddenAnims.eqPlay.every((p) => p !== 'running'), 'hidden: CSS animations paused', JSON.stringify(hiddenAnims));
await setHidden(false);
await sleep(500);
s = await snap();
ok(s.raf && !s.hiddenClass, 'visible again: rAF resumes', JSON.stringify([s.raf, s.hiddenClass]));

// library mode hidden
await page.evaluate(() => { window.__amvShell.closeNowPlaying(); });
await sleep(300);
s = await snap();
ok(s.lib && s.barTimer, 'library playing: timers active before hide', JSON.stringify([s.lib, s.barTimer]));
await setHidden(true);
await sleep(120);
s = await snap();
ok(!s.lib && !s.barTimer, 'hidden library: libTimer + bar timer stop', JSON.stringify([s.lib, s.barTimer]));
await setHidden(false);
await sleep(400);
s = await snap();
ok(s.lib && s.barTimer, 'visible library: libTimer + bar timer resume', JSON.stringify([s.lib, s.barTimer]));

// marquee hidden/visible lifecycle (library bar title)
await page.evaluate(() => { window.__m.st = 'paused'; window.__fire('playback:paused', {}); });
await sleep(300);
const LONG = 'Lien Khuc Xuan Nay Con Khong Ve va Ngay Xuan Vui Cuoi Remastered Live 1962 '.repeat(2).trim();
await page.evaluate((t) => { document.getElementById('title').textContent = t; }, LONG);
await sleep(700);
const mqA = await page.evaluate(() => {
  const el = document.getElementById('libBarTitle');
  const sp = el.firstElementChild;
  return { run: el.classList.contains('mqRun'), anims: sp ? sp.getAnimations().length : 0, text: el.textContent.slice(0, 24), spanOW: sp ? sp.offsetWidth : -1, cw: el.clientWidth, mode: window.__amvShell.mode(), hidden: document.hidden };
});
ok(mqA.run && mqA.anims === 1, 'marquee: runs while visible in library mode', JSON.stringify(mqA));
await setHidden(true);
await sleep(120);
const mqH = await page.evaluate(() => {
  const el = document.getElementById('libBarTitle');
  const sp = el.firstElementChild;
  return { run: el.classList.contains('mqRun'), anims: sp ? sp.getAnimations().filter((a) => a.playState === 'running').length : 0 };
});
ok(!mqH.run && mqH.anims === 0, 'marquee: stopped while hidden', JSON.stringify(mqH));
await setHidden(false);
await sleep(700);
const mqV = await page.evaluate(() => {
  const el = document.getElementById('libBarTitle');
  const sp = el.firstElementChild;
  return { run: el.classList.contains('mqRun'), anims: sp ? sp.getAnimations().length : 0 };
});
ok(mqV.run && mqV.anims === 1, 'marquee: resumed when visible', JSON.stringify(mqV));

ok(errors.length === 0, 'no page errors', errors.join(' | '));
await ctx.close();
await browser.close();
srv.close();
console.log('\nRESULT:', pass, 'passed,', fail, 'failed');
process.exit(fail ? 1 : 0);
