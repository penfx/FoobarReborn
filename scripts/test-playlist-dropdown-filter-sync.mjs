#!/usr/bin/env node
/**
 * NB-62: Top playlist dropdown stays in sync with #srcFilter pills (VI + EN).
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const CHROME = [
  process.env.CHROME_EXECUTABLE_PATH,
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/local/bin/google-chrome',
].find((p) => p && existsSync(p)) || '/usr/local/bin/google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
for (const sym of ['activateSourceFilterPill', 'sourceFilterScopeSuffix', 'pickerVisibleTrackCount']) {
  assert.ok(html.includes(sym), `index.html missing ${sym}`);
}

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1);
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/index.html` }));
  });
}

function mockInit() {
  try {
    if (!sessionStorage.getItem('__amvPlSyncMock')) {
      localStorage.clear();
      sessionStorage.setItem('__amvPlSyncMock', '1');
    }
  } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title, artist, duration, srcHint) => ({
    path: p,
    absolutePath: p,
    subsong: 0,
    title,
    artist: artist || 'Artist',
    album: 'Album',
    duration: duration || 200,
    trackNumber: 1,
    totalTracks: 1,
    bitrate: 320,
    _srcHint: srcHint,
  });
  const playlists = [
    {
      guid: 'g-quan',
      name: 'Quán',
      tracks: [
        mk('/music/local-a.mp3', 'Local A', 'A', 180, 'local'),
        mk('/tmp/amv-ia-cache/ia-a.flac', 'Archive A', 'B', 190, 'archive'),
        mk('/music/local-b.mp3', 'Local B', 'C', 170, 'local'),
      ],
    },
    {
      guid: 'g-chill',
      name: 'Chill',
      tracks: [mk('/music/chill.mp3', 'Chill One', 'D', 210, 'local')],
    },
  ];
  const state = { playlists, favorites: [], playState: 'stopped', current: playlists[0].tracks[0] };
  window.__mock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: 0, muted: false };
      if (method === 'playback.getPlaybackOrder') return { success: true, order: 'default', name: 'default', index: 0 };
      if (method === 'playlist.getAll') {
        return {
          success: true,
          playlists: state.playlists.map((p, i) => ({
            index: i,
            guid: p.guid,
            name: p.name,
            trackCount: p.tracks.length,
            isActive: p.guid === 'g-quan',
            isLocked: false,
            isAutoplaylist: false,
          })),
        };
      }
      if (method === 'playlist.getTracks') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid);
        const tracks = p ? p.tracks : [];
        const start = params.start || 0;
        const count = params.count || 500;
        return {
          success: true,
          tracks: tracks.slice(start, start + count).map((t, i) => ({ ...t, index: start + i, formats: {} })),
          total: tracks.length,
        };
      }
      if (method === 'playlist.setActive') return { success: true };
      if (method === 'playback.getCurrentTrackIndex') return { success: true, found: true, playlistGuid: 'g-quan', index: 0 };
      if (method === 'lyrics.get') return { success: true, available: false };
      if (method === 'file.exists' || method === 'file.getInfo') return { success: true, exists: false };
      return { success: true };
    },
    on() {
      return () => {};
    },
  };
}

async function readPicker(page) {
  return page.evaluate(() => ({
    name: (document.getElementById('plPickName') || {}).textContent?.replace(/\s+/g, ' ').trim() || '',
    count: (document.getElementById('plPickCount') || {}).textContent?.trim() || '',
    favMode: document.getElementById('side')?.classList.contains('favMode'),
  }));
}

async function pillOn(page, sel) {
  return page.$eval(sel, (e) => e.classList.contains('on'));
}

async function run() {
  const { srv, url } = await startServer();
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 400, height: 900 });
  await page.evaluateOnNewDocument(mockInit);
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('amv.pinnedPlaylists.v1', JSON.stringify(['g-quan']));
    localStorage.setItem('appleMusicCD_favorites_v1', JSON.stringify([
      { key: 'k1', path: '/music/local-a.mp3', title: 'Local A', artist: 'A', source: 'local', duration: 180 },
      { key: 'k2', path: '/tmp/amv-ia-cache/ia-a.flac', title: 'Archive A', artist: 'B', source: 'archive', duration: 190 },
    ]));
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(2500);

  // VI: open pinned Quán from pill
  const pinnedSel = '#srcFilter .srcPill.pinnedPill[data-pinned-guid="g-quan"]';
  await page.waitForSelector(pinnedSel, { timeout: 10000 });
  await page.click(pinnedSel);
  await sleep(600);
  let p = await readPicker(page);
  assert.ok(p.name.includes('Quán') && !p.name.includes('Tất cả'), `pinned opens Quán picker, got "${p.name}"`);
  assert.ok(p.count.includes('3'), `Quán count in picker (${p.count})`);
  assert.ok(await pillOn(page, pinnedSel), 'pinned pill active');

  // All chip → dropdown Tất cả + full library count
  await page.click('#srcFilter .srcPill[data-src="all"]');
  await sleep(700);
  p = await readPicker(page);
  assert.equal(p.name, 'Tất cả', `All chip sets picker to Tất cả, got "${p.name}"`);
  assert.ok(await pillOn(page, '#srcFilter .srcPill[data-src="all"]'), 'All pill on after All chip');
  assert.ok(!(await pillOn(page, pinnedSel)), 'pinned pill off after All');

  // Favorites chip → Yêu thích in dropdown
  await page.click('#srcFilter .srcPill[data-src="fav"]');
  await sleep(500);
  p = await readPicker(page);
  assert.ok(p.name.includes('Yêu thích'), `Favorites chip sets Yêu thích, got "${p.name}"`);
  assert.ok(p.favMode, 'favorites mode on');
  assert.ok(await pillOn(page, '#srcFilter .srcPill[data-src="fav"]'), 'Favorites pill on');

  // Local sub-filter in favorites → suffix + count
  await page.click('#srcFilter .srcPill[data-src="local"]');
  await sleep(400);
  p = await readPicker(page);
  assert.ok(p.name.includes('Yêu thích') && p.name.includes('Máy'), `fav+local picker label: "${p.name}"`);

  // Dropdown All entry → All pill
  await page.click('#plPickBtn');
  await sleep(200);
  await page.click('#plMenu .allEntry');
  await sleep(700);
  p = await readPicker(page);
  assert.equal(p.name, 'Tất cả', `menu All syncs picker (${p.name})`);
  assert.ok(await pillOn(page, '#srcFilter .srcPill[data-src="all"]'), 'menu All activates All pill');

  // EN
  await page.evaluate(() => window.__amvLang.set('en'));
  await sleep(400);
  await page.click('#srcFilter .srcPill[data-src="archive"]');
  await sleep(400);
  p = await readPicker(page);
  assert.ok(p.name.includes('All') && p.name.includes('Archive.org'), `EN all+archive picker: "${p.name}"`);

  await page.click(pinnedSel);
  await sleep(600);
  p = await readPicker(page);
  assert.ok(p.name.startsWith('Quán'), `EN pinned Quán: "${p.name}"`);

  await page.click('#plPickBtn');
  await sleep(150);
  await page.click('#plMenu .favEntry');
  await sleep(500);
  p = await readPicker(page);
  assert.ok(p.name.includes('Favorites'), `menu Favorites syncs (${p.name})`);
  assert.ok(await pillOn(page, '#srcFilter .srcPill[data-src="fav"]'), 'menu Favorites activates pill');

  console.log('OK: playlist dropdown ↔ filter pill sync (VI + EN)');
  await browser.close();
  srv.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});