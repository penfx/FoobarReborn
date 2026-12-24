#!/usr/bin/env node
/**
 * NB-86: Albums / Artists library browse + live refresh.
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
  '__amvLibraryBrowseLogic',
  '__amvLibraryBrowse',
  'id="libBrowse"',
  'amv-browse-mode',
  'data-browse-grid',
  'browse.unknownAlbum',
  'browse.playAlbum',
  'sync:complete',
]) {
  ok(html.includes(s), 'static: ' + s);
}

function mk(path, title, artist, album, dur) {
  return {
    path, absolutePath: path, subsong: 0, title, artist, album,
    duration: dur || 200, trackNumber: 1, totalTracks: 1, bitrate: 320, codec: 'FLAC', format: 'FLAC',
  };
}

function mockBrowseInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (path, title, artist, album, dur) => ({
    path, absolutePath: path, subsong: 0, title, artist, album,
    duration: dur || 200, trackNumber: 1, totalTracks: 1, bitrate: 320, codec: 'FLAC', format: 'FLAC',
  });
  const dupTrack = mk('/music/shared/dup.flac', 'Dup', 'Shared Artist', 'Shared Album', 180);
  const folderOnly = mk('/music/no-tags/track.flac', 'Mystery', '', '', 195);
  const pl1 = {
    guid: 'pl-a',
    name: 'Main',
    tracks: [
      mk('/music/alb1/01.flac', 'One', 'Artist A', 'Album One', 200),
      mk('/music/alb1/02.flac', 'Two', 'Artist A', 'Album One', 210),
      dupTrack,
      folderOnly,
    ],
  };
  const pl2 = {
    guid: 'pl-b',
    name: 'Extra',
    tracks: [
      Object.assign({}, dupTrack, { index: 0 }),
      mk('/music/alb2/01.flac', 'Beta', 'Artist B', '', 220),
    ],
  };
  const playlists = [pl1, pl2];
  const metaByPath = {};
  for (const p of playlists) for (const t of p.tracks) metaByPath[t.path] = Object.assign({}, t);
  const findPl = (guid) => playlists.find((p) => p.guid === guid) || null;
  const mkFromPath = (path) => metaByPath[path] ? Object.assign({}, metaByPath[path]) : mk(path, 'X', 'Y', 'Z', 100);
  const state = { playlists, calls: [], listeners: {}, playState: 'paused', current: pl1.tracks[0] };
  window.__lb = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (method === 'playlist.getAll') {
        return { success: true, playlists: playlists.map((p) => ({ guid: p.guid, name: p.name, trackCount: p.tracks.length })) };
      }
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
        const p = findPl(params.playlistGuid) || playlists[0];
        const all = p.tracks.map((t, i) => Object.assign({}, t, { index: typeof t.index === 'number' ? t.index : i }));
        const start = params.start || 0;
        const count = params.count || all.length;
        return { success: true, tracks: all.slice(start, start + count), total: all.length };
      }
      if (method === 'playlist.playTrack') {
        const p = findPl(params.playlistGuid) || playlists[0];
        const tr = p.tracks[params.index];
        if (tr) state.current = Object.assign({}, tr);
        state.playState = 'playing';
        return { success: true };
      }
      if (method === 'titleformat.eval') return { success: true, result: '' };
      return { success: true };
    },
    on(ev, cb) {
      (state.listeners[ev] = state.listeners[ev] || []).push(cb);
    },
    emit(ev, data) {
      for (const fn of state.listeners[ev] || []) fn(data);
    },
  };
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    try { chromium = (await import('playwright-core')).chromium; } catch { return null; }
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
  } catch {
    return null;
  }
}

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const body = readFileSync(join(ROOT, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(body);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/index.html' }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runPlaywright() {
  const browser = await launchBrowser();
  if (!browser) {
    console.log('SKIP playwright (no browser)');
    return;
  }
  const { srv, url } = await startServer();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push('console: ' + msg.text());
  });
  await page.addInitScript(mockBrowseInit);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.fb2k && window.__amvLibraryBrowseLogic && window.__amvLibraryBrowse, null, { timeout: 60000 });

  const unit = await page.evaluate(async () => {
    const L = window.__amvLibraryBrowseLogic;
    const rows = [
      L.makeRow({ path: '/a/1.flac', absolutePath: '/a/1.flac', title: 'T1', artist: 'Ar', album: 'Al', duration: 100, formats: { folder: '?' } }, 0, { guid: 'g', name: 'P' }),
      L.makeRow({ path: '/a/2.flac', absolutePath: '/a/2.flac', title: 'T2', artist: 'Ar', album: 'Al', duration: 50, formats: { folder: '?' } }, 1, { guid: 'g', name: 'P' }),
      L.makeRow({ path: '/b/x.flac', absolutePath: '/b/x.flac', title: 'X', artist: '', album: '', duration: 60, formats: { folder: 'FolderAlbum' } }, 0, { guid: 'g2', name: 'P2' }),
    ];
    const albums = L.groupAlbums(rows);
    const folderAlb = albums.find((a) => a.album === 'FolderAlbum');
    const keys = new Set(rows.map((r) => L.trackKey(r)));
    const idx = await L.buildIndex();
    const deduped = idx.tracks.length;
    return {
      albumCount: albums.length,
      folderFallback: !!folderAlb,
      uniqueKeys: keys.size,
      deduped,
      artistCount: idx.artists.length,
      hasSharedAlbum: idx.albums.some((a) => a.album === 'Shared Album' && a.trackCount >= 1),
    };
  });
  ok(unit.albumCount === 2, 'unit: albums grouped by artist+album');
  ok(unit.folderFallback, 'unit: folder name album fallback');
  ok(unit.deduped === 5, 'unit: dedupe across playlists (' + unit.deduped + ' unique, want 5)');
  ok(unit.artistCount >= 2, 'unit: artists grouped (' + unit.artistCount + ')');
  ok(unit.hasSharedAlbum, 'unit: shared album present');

  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 15000 });
  ok(await page.isVisible('#libBrowse'), 'UI: browse pane visible');
  ok(await page.isHidden('#side'), 'UI: playlist side hidden');
  const cards = await page.locator('.libBrowseCardAlbum').count();
  ok(cards >= 2, 'UI: album cards rendered (' + cards + ')');

  const search = await page.locator('[data-browse-search]');
  await search.fill('Album One');
  await sleep(100);
  const filtered = await page.locator('.libBrowseCardAlbum').count();
  ok(filtered === 1, 'UI: search filters albums');

  await page.locator('.libBrowseCardAlbum').first().click();
  await page.waitForSelector('.libBrowseTrackList .libBrowseTrackRow', { timeout: 10000 });
  ok(await page.isVisible('.libBrowsePlayBtn'), 'UI: album detail with play');
  await page.click('.libBrowseTrackRow');
  await sleep(200);
  const played = await page.evaluate(() => window.__lb.calls.some((c) => c.method === 'playlist.playTrack'));
  ok(played, 'UI: track play invokes playlist.playTrack');

  await page.click('.libBrowseBack');
  await sleep(150);
  ok(await page.isVisible('[data-browse-grid]'), 'UI: back to album grid');

  await page.click('[data-lib-nav="lib-artists"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardArtist').length >= 2, null, { timeout: 10000 });
  const artCards = await page.locator('.libBrowseCardArtist').count();
  ok(artCards >= 2, 'UI: artist cards (' + artCards + ')');
  await page.locator('.libBrowseCardArtist').first().click();
  await page.waitForSelector('.libBrowseDetail', { timeout: 10000 });
  await page.click('[data-play-artist]');
  await sleep(200);
  ok(await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length >= 2), 'UI: play all artist');

  await page.evaluate(() => {
    const st = window.__lb;
    st.playlists[0].tracks.push({
      path: '/music/new/dragged.flac', absolutePath: '/music/new/dragged.flac',
      title: 'Dragged In', artist: 'Drag Artist', album: 'Dragged Album', duration: 111,
      codec: 'FLAC', subsong: 0,
    });
    window.fb2k.emit('playlist:itemsAdded', { playlistGuid: 'pl-a' });
  });
  await sleep(600);
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 5, null, { timeout: 10000 });
  const afterDrag = await page.locator('.libBrowseCardAlbum').count();
  ok(afterDrag > cards, 'auto: playlist add refreshes albums (' + afterDrag + ' > ' + cards + ')');

  await page.evaluate(() => {
    window.__amvBus.emit('sync:complete', { id: 'mock-dl', path: '/music/new/dragged.flac' });
  });
  await sleep(500);
  await page.locator('[data-browse-search]').fill('Dragged');
  await sleep(150);
  ok(await page.locator('.libBrowseCardAlbum').count() >= 1, 'auto: sync:complete keeps library fresh');

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(200);
  ok(!(await page.evaluate(() => document.getElementById('app').classList.contains('amv-browse-mode'))), 'UI: leaving nav closes browse');

  ok(errors.length === 0, 'no pageerror/console.error (' + errors.length + ')');
  if (errors.length) console.log(errors.join('\n'));

  await browser.close();
  srv.close();
}

await runPlaywright();
console.log('\nResults: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);