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

  await context.close();
  await browser.close();
  srv.close();
  console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
  if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });