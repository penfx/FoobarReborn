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
  // NB-91: same album, 14 tracks, featuring variants in the artist tag.
  const cmTracks = [];
  for (let i = 0; i < 14; i++) {
    const artist = i < 12 ? 'Ness Remix' : (i === 12 ? 'Ness Remix, Gia Huy' : 'Ness Remix, Gia Huy Singer ...');
    cmTracks.push(mk('/music/cm/' + String(i + 1).padStart(2, '0') + '.flac', 'CM Track ' + (i + 1), artist, 'Nhạc Cách Mạng (Remixes)', 180));
  }
  const pl1 = {
    guid: 'pl-a',
    name: 'Main',
    tracks: [
      mk('/music/alb1/01.flac', 'One', 'Artist A', 'Album One', 200),
      mk('/music/alb1/02.flac', 'Two', 'Artist A', 'Album One', 210),
      dupTrack,
      folderOnly,
      ...cmTracks,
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
    const cmRows = [];
    for (let i = 0; i < 14; i++) {
      const artist = i < 12 ? 'Ness Remix' : (i === 12 ? 'Ness Remix, Gia Huy' : 'Ness Remix, Gia Huy Singer ...');
      cmRows.push(L.makeRow({
        path: '/cm/' + i + '.flac', absolutePath: '/cm/' + i + '.flac', title: 'CM ' + i,
        artist, album: 'Nhạc Cách Mạng (Remixes)', duration: 180, trackNumber: i + 1,
        formats: { folder: '?' },
      }, i, { guid: 'g', name: 'P' }));
    }
    const cmAlbums = L.groupAlbums(cmRows);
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
      cmAlbumCount: cmAlbums.length,
      cmTrackCount: cmAlbums[0] ? cmAlbums[0].trackCount : 0,
      cmArtist: cmAlbums[0] ? cmAlbums[0].artist : '',
    };
  });
  ok(unit.albumCount === 2, 'unit: albums grouped by album title');
  ok(unit.folderFallback, 'unit: folder name album fallback');
  ok(unit.deduped === 19, 'unit: dedupe across playlists (' + unit.deduped + ' unique, want 19)');
  ok(unit.artistCount >= 2, 'unit: artists grouped (' + unit.artistCount + ')');
  ok(unit.hasSharedAlbum, 'unit: shared album present');
  ok(unit.cmAlbumCount === 1, 'unit: multi-artist featuring tracks group into 1 album (' + unit.cmAlbumCount + ')');
  ok(unit.cmTrackCount === 14, 'unit: grouped album has 14 tracks (' + unit.cmTrackCount + ')');
  ok(unit.cmArtist === 'Ness Remix', 'unit: album subtitle uses primary artist (' + unit.cmArtist + ')');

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

  // ---- NB-91: album grouping, detail layout/elevation, browse router ----
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 15000 });
  await page.locator('[data-browse-search]').fill('');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.libBrowseCardAlbum')).some((c) => c.textContent.includes('Nhạc Cách Mạng (Remixes)')), null, { timeout: 10000 });
  const cmCards = await page.locator('.libBrowseCardAlbum', { hasText: 'Nhạc Cách Mạng (Remixes)' }).count();
  ok(cmCards === 1, 'NB91: 14 tracks with featuring variants render as 1 album card (got ' + cmCards + ')');
  const cmCard = page.locator('.libBrowseCardAlbum', { hasText: 'Nhạc Cách Mạng (Remixes)' }).first();
  const cmMeta = await cmCard.locator('.libBrowseCardMeta').textContent();
  const cmSub = await cmCard.locator('.libBrowseCardSub').textContent();
  ok(/\b14\b/.test(cmMeta || ''), 'NB91: album card shows 14 tracks (' + (cmMeta || '').trim() + ')');
  ok((cmSub || '').trim() === 'Ness Remix', 'NB91: album subtitle uses primary artist (' + (cmSub || '').trim() + ')');
  await page.screenshot({ path: '/tmp/nb91-album-grid.png' });

  await cmCard.click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow', { timeout: 10000 });
  await sleep(150);
  const detailInfo = await page.evaluate(() => {
    const grid = document.querySelector('[data-browse-grid]');
    const pane = document.getElementById('libBrowse');
    const back = document.querySelector('.libBrowseBack');
    const detail = document.querySelector('[data-browse-detail]');
    const head = document.querySelector('.libBrowseDetailHead');
    const art = document.querySelector('.libBrowseDetailArt');
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const gr = grid ? grid.getBoundingClientRect() : null;
    const backR = back ? back.getBoundingClientRect() : null;
    const paneR = pane ? pane.getBoundingClientRect() : null;
    const hit = backR ? document.elementFromPoint(backR.left + backR.width / 2, backR.top + backR.height / 2) : null;
    return {
      gridDisplay: cs(grid) ? cs(grid).display : '',
      gridHeight: gr ? gr.height : -1,
      backVisible: !!backR && backR.width > 0 && backR.height > 0,
      backTopOffset: backR && paneR ? backR.top - paneR.top : 9999,
      backUnobstructed: !!hit && (hit === back || back.contains(hit)),
      trackCount: document.querySelectorAll('.libBrowseDetail .libBrowseTrackRow').length,
      detailShadow: cs(detail) ? cs(detail).boxShadow : '',
      headShadow: cs(head) ? cs(head).boxShadow : '',
      artShadow: cs(art) ? cs(art).boxShadow : '',
    };
  });
  ok(detailInfo.gridDisplay === 'none' || detailInfo.gridHeight === 0, 'NB91: album detail hides grid (display=' + detailInfo.gridDisplay + ', h=' + detailInfo.gridHeight + ')');
  ok(detailInfo.backVisible && detailInfo.backTopOffset < 80 && detailInfo.backUnobstructed, 'NB91: album back link visible at top unobstructed (offset=' + detailInfo.backTopOffset + ')');
  ok(detailInfo.trackCount === 14, 'NB91: album detail lists all 14 tracks (got ' + detailInfo.trackCount + ')');
  ok(detailInfo.headShadow !== 'none' && detailInfo.detailShadow !== 'none' && detailInfo.artShadow !== 'none', 'NB91: album detail/header/art have box-shadow');
  await page.screenshot({ path: '/tmp/nb91-album-detail.png' });

  await page.click('.libBrowseBack');
  await page.waitForFunction(() => window.getComputedStyle(document.querySelector('[data-browse-grid]')).display !== 'none', null, { timeout: 10000 });
  await page.click('[data-lib-nav="lib-artists"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardArtist').length >= 2, null, { timeout: 10000 });
  await page.locator('.libBrowseCardArtist').first().click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow', { timeout: 10000 });
  const artistGridHidden = await page.evaluate(() => {
    const grid = document.querySelector('[data-browse-grid]');
    const r = grid ? grid.getBoundingClientRect() : null;
    return { display: grid ? getComputedStyle(grid).display : '', height: r ? r.height : -1 };
  });
  ok(artistGridHidden.display === 'none' || artistGridHidden.height === 0, 'NB91: artist detail hides grid (display=' + artistGridHidden.display + ', h=' + artistGridHidden.height + ')');

  const waitLibNavPlaylist = () => page.waitForSelector('#libNavPlaylists .libNavBtn[data-lib-nav="pl-pl-a"]', { state: 'attached', timeout: 10000 });
  await waitLibNavPlaylist();

  // Router: dynamic PLAYLISTS click from Albums grid.
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 10000 });
  await page.locator('#libNavPlaylists .libNavBtn[data-lib-nav="pl-pl-a"]').click();
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#plListWrap .plRow').length > 0, null, { timeout: 10000 });
  const afterGridNav = await page.evaluate(() => {
    const app = document.getElementById('app');
    const browse = document.getElementById('libBrowse');
    const btn = document.querySelector('#libNavPlaylists .libNavBtn[data-lib-nav="pl-pl-a"]');
    const wrap = document.getElementById('plListWrap');
    const side = document.getElementById('side');
    const wr = wrap ? wrap.getBoundingClientRect() : null;
    const sr = side ? side.getBoundingClientRect() : null;
    return {
      browseHidden: !!browse && (browse.hidden || getComputedStyle(browse).display === 'none'),
      browseMode: app.classList.contains('amv-browse-mode'),
      btnOn: !!btn && btn.classList.contains('on'),
      wrapVisible: !!wr && wr.width > 0 && wr.height > 0 && getComputedStyle(wrap).display !== 'none',
      sideVisible: !!sr && sr.width > 0,
    };
  });
  ok(afterGridNav.browseHidden && !afterGridNav.browseMode, 'NB91: dynamic playlist click from grid closes browse');
  ok(afterGridNav.btnOn, 'NB91: clicked playlist highlighted in libNav');
  ok(afterGridNav.wrapVisible && afterGridNav.sideVisible, 'NB91: playlist list visible after dynamic nav');
  const playsBefore = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  const plRow = page.locator('#plListWrap .plRow:not(.playing)').first();
  await plRow.click();
  await sleep(150);
  const rowSelected = await page.evaluate(() => !!document.querySelector('#plListWrap .plRow.selected'));
  ok(rowSelected, 'NB91: playlist rows clickable after nav');
  await plRow.hover();
  await plRow.locator('.playMini').click();
  await sleep(400);
  const playsAfter = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  ok(playsAfter > playsBefore, 'NB91: playlist row play works after nav (' + playsBefore + ' -> ' + playsAfter + ')');
  await page.screenshot({ path: '/tmp/nb91-after-playlist-click.png' });

  // Router: dynamic PLAYLISTS click from album detail.
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 10000 });
  await page.locator('.libBrowseCardAlbum', { hasText: 'Nhạc Cách Mạng (Remixes)' }).first().click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow', { timeout: 10000 });
  await page.locator('#libNavPlaylists .libNavBtn[data-lib-nav="pl-pl-b"]').click();
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 10000 });
  const afterDetailNav = await page.evaluate(() => {
    const app = document.getElementById('app');
    const browse = document.getElementById('libBrowse');
    const btn = document.querySelector('#libNavPlaylists .libNavBtn[data-lib-nav="pl-pl-b"]');
    return {
      browseHidden: !!browse && (browse.hidden || getComputedStyle(browse).display === 'none'),
      browseMode: app.classList.contains('amv-browse-mode'),
      btnOn: !!btn && btn.classList.contains('on'),
    };
  });
  ok(afterDetailNav.browseHidden && !afterDetailNav.browseMode && afterDetailNav.btnOn, 'NB91: dynamic playlist click from detail closes browse');

  // Router: All Tracks closes browse.
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 10000 });
  await page.click('[data-lib-nav="lib-all"]');
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 5000 });
  ok(await page.evaluate(() => !document.getElementById('app').classList.contains('amv-browse-mode') && document.getElementById('libBrowse').hidden), 'NB91: All Tracks closes browse');

  // Router: Favorites closes browse.
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 10000 });
  await page.click('[data-lib-nav="smart-fav"]');
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 5000 });
  ok(await page.evaluate(() => !document.getElementById('app').classList.contains('amv-browse-mode') && document.getElementById('libBrowse').hidden), 'NB91: Favorites closes browse');

  // Router: side tab switch closes browse.
  await page.click('[data-lib-nav="lib-all"]');
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 5000 });
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 10000 });
  await page.evaluate(() => {
    const seg = document.querySelector('#sideTabs .seg[data-tab="ia"]');
    if (seg) seg.click();
  });
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 5000 });
  ok(await page.evaluate(() => !document.getElementById('app').classList.contains('amv-browse-mode') && document.getElementById('side').classList.contains('iaMode')), 'NB91: side tab switch closes browse');
  await page.evaluate(() => {
    const seg = document.querySelector('#sideTabs .seg[data-tab="lib"]');
    if (seg) seg.click();
  });

  ok(errors.length === 0, 'no pageerror/console.error (' + errors.length + ')');
  if (errors.length) console.log(errors.join('\n'));

  await browser.close();
  srv.close();
}

await runPlaywright();
console.log('\nResults: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);