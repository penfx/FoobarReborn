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
  // NB-102: cached Archive.org buffer-cache tracks (polluted/empty tags) must resolve via bufMap/archiveMeta.
  const cachedCover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#0ea5e9"/></svg>');
  const cachedUrl = 'https://archive.org/download/real-album-id/Real%20Song%20Name.flac';
  const cachedUrlDecoded = 'https://archive.org/download/real-album-id/Real Song Name.flac';
  const unknownUrl = 'https://archive.org/download/ghost-item/Unreleased%20Demo%20Track.wav';
  const unknownUrlDecoded = 'https://archive.org/download/ghost-item/Unreleased Demo Track.wav';
  try {
    localStorage.setItem('appleMusicCD_bufMap_v1', JSON.stringify({
      byCache: {
        '1299d9f02db651b8.flac': cachedUrl,
        '0f1e2d3c4b5a6978.wav': unknownUrl,
      },
      byUrl: {},
    }));
    localStorage.setItem('amv.archiveMetaByUrl', JSON.stringify({
      [cachedUrl]: { title: 'Real Song Name', artist: 'Real Artist', album: 'Real Album', coverUrl: cachedCover, identifier: 'real-album-id', format: 'FLAC' },
      [cachedUrlDecoded]: { title: 'Real Song Name', artist: 'Real Artist', album: 'Real Album', coverUrl: cachedCover, identifier: 'real-album-id', format: 'FLAC' },
    }));
  } catch (e) {}
  const mp3Track = mk('/music/alb1/03.mp3', 'Gamma', 'Artist A', 'Album One', 150);
  mp3Track.codec = 'MP3'; mp3Track.format = 'MP3';
  const cachedMapped = {
    path: '/tmp/amv-buffer-cache/1299d9f02db651b8.flac', absolutePath: '/tmp/amv-buffer-cache/1299d9f02db651b8.flac', subsong: 0,
    title: '1299d9f02db651b8.flac', artist: 'amv-buffer-cache', album: 'amv-buffer-cache',
    duration: 211, trackNumber: 1, totalTracks: 2, bitrate: 0, codec: 'FLAC', format: 'FLAC',
  };
  const cachedNoMeta = {
    path: '/tmp/amv-buffer-cache/0f1e2d3c4b5a6978.wav', absolutePath: '/tmp/amv-buffer-cache/0f1e2d3c4b5a6978.wav', subsong: 0,
    title: '', artist: '', album: 'amv-buffer-cache',
    duration: 187, trackNumber: 1, totalTracks: 1, bitrate: 0, codec: 'WAV', format: 'WAV',
  };
  window.__nb102Urls = { cachedUrl, unknownUrl, cachedUrlDecoded, unknownUrlDecoded };
  const pl2 = {
    guid: 'pl-b',
    name: 'Extra',
    tracks: [
      Object.assign({}, dupTrack, { index: 0 }),
      mk('/music/alb2/01.flac', 'Beta', 'Artist B', '', 220),
      mp3Track,
      cachedMapped,
      cachedNoMeta,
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
    const cachedMappedRow = L.makeRow({
      path: '/tmp/amv-buffer-cache/1299d9f02db651b8.flac', absolutePath: '/tmp/amv-buffer-cache/1299d9f02db651b8.flac',
      title: '1299d9f02db651b8.flac', artist: 'amv-buffer-cache', album: 'amv-buffer-cache',
      duration: 211, codec: 'FLAC', formats: { folder: 'amv-buffer-cache' },
    }, 0, { guid: 'gc', name: 'Cached' });
    const cachedNoMetaRow = L.makeRow({
      path: '/tmp/amv-buffer-cache/0f1e2d3c4b5a6978.wav', absolutePath: '/tmp/amv-buffer-cache/0f1e2d3c4b5a6978.wav',
      title: '', artist: '', album: 'amv-buffer-cache',
      duration: 187, codec: 'WAV', formats: { folder: 'amv-buffer-cache' },
    }, 1, { guid: 'gc', name: 'Cached' });
    const cachedAlbums = L.groupAlbums([cachedMappedRow, cachedNoMetaRow]);
    const cachedArtists = L.groupArtists([cachedMappedRow, cachedNoMetaRow], cachedAlbums);
    const cachedRealAlbum = cachedAlbums.find((a) => a.album === 'Real Album');
    const unknownAlbum = window.__amvLang.t('browse.unknownAlbum');
    const unknownArtist = window.__amvLang.t('browse.unknownArtist');
    const pollutedAlbumLbl = L.albumLabel({ album: 'amv-buffer-cache', _folder: 'amv-buffer-cache' });
    const pollutedArtistLbl = L.artistLabel({ artist: 'amv-buffer-cache' });
    const musicCacheRow = L.makeRow({
      path: '/Users/test/cache/amv-music-cache/buffer/1299d9f02db651b8.flac',
      absolutePath: '/Users/test/cache/amv-music-cache/buffer/1299d9f02db651b8.flac',
      title: '1299d9f02db651b8.flac', artist: 'buffer', album: 'amv-music-cache',
      duration: 211, codec: 'FLAC', formats: { folder: 'buffer' },
    }, 0, { guid: 'gc', name: 'Cached' });
    const musicCacheAlbumLbl = L.albumLabel({ album: 'amv-music-cache', _folder: 'buffer' });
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
      cachedMappedRow,
      cachedNoMetaRow,
      cachedAlbumLabels: cachedAlbums.map((a) => a.album),
      cachedArtistLabels: cachedArtists.map((a) => a.artist),
      cachedMappedAlbumArtist: cachedRealAlbum ? cachedRealAlbum.artist : '',
      unknownAlbum,
      unknownArtist,
      pollutedAlbumLbl,
      pollutedArtistLbl,
      musicCacheRow,
      musicCacheAlbumLbl,
      idxAlbums: idx.albums.map((a) => ({ album: a.album, artist: a.artist, trackCount: a.trackCount, tracks: a.tracks.map((t) => ({ title: t.title, artist: t.artist, album: t.album })) })),
      idxArtists: idx.artists.map((a) => ({ artist: a.artist, trackCount: a.trackCount })),
    };
  });
  ok(unit.albumCount === 2, 'unit: albums grouped by album title');
  ok(unit.folderFallback, 'unit: folder name album fallback');
  ok(unit.deduped === 22, 'unit: dedupe across playlists (' + unit.deduped + ' unique, want 22)');
  ok(unit.artistCount >= 2, 'unit: artists grouped (' + unit.artistCount + ')');
  ok(unit.hasSharedAlbum, 'unit: shared album present');
  ok(unit.cmAlbumCount === 1, 'unit: multi-artist featuring tracks group into 1 album (' + unit.cmAlbumCount + ')');
  ok(unit.cmTrackCount === 14, 'unit: grouped album has 14 tracks (' + unit.cmTrackCount + ')');
  ok(unit.cmArtist === 'Ness Remix', 'unit: album subtitle uses primary artist (' + unit.cmArtist + ')');

  // ---- NB-102: cached amv-buffer-cache tracks resolve real metadata, never cache dir / hash names ----
  ok(unit.cachedMappedRow.title === 'Real Song Name', 'NB102 unit: cached mapped title resolved (' + unit.cachedMappedRow.title + ')');
  ok(unit.cachedMappedRow.artist === 'Real Artist', 'NB102 unit: cached mapped artist resolved (' + unit.cachedMappedRow.artist + ')');
  ok(unit.cachedMappedRow.album === 'Real Album', 'NB102 unit: cached mapped album resolved (' + unit.cachedMappedRow.album + ')');
  ok(/^data:image\//.test(String(unit.cachedMappedRow.coverUrl || '')), 'NB102 unit: cached mapped cover resolved');
  ok(!/amv-buffer-cache|1299d9f02db651b8/.test(JSON.stringify({
    title: unit.cachedMappedRow.title, artist: unit.cachedMappedRow.artist, album: unit.cachedMappedRow.album,
    albumArtist: unit.cachedMappedRow.albumArtist, folder: unit.cachedMappedRow._folder, coverUrl: unit.cachedMappedRow.coverUrl,
  })), 'NB102 unit: cached mapped row never leaks cache dir or hash');
  ok(unit.cachedNoMetaRow.title === 'Unreleased Demo Track', 'NB102 unit: metadata-less cached title prefers original URL file name (' + unit.cachedNoMetaRow.title + ')');
  ok(unit.cachedNoMetaRow.album === '', 'NB102 unit: metadata-less cached album tag cleared (' + unit.cachedNoMetaRow.album + ')');
  ok(unit.cachedNoMetaRow.artist === '', 'NB102 unit: metadata-less cached artist tag cleared (' + unit.cachedNoMetaRow.artist + ')');
  ok(unit.cachedAlbumLabels.includes('Real Album'), 'NB102 unit: cached track grouped under real album (' + unit.cachedAlbumLabels.join(' | ') + ')');
  ok(unit.cachedAlbumLabels.includes(unit.unknownAlbum), 'NB102 unit: metadata-less cached track grouped under localized unknown album (' + unit.cachedAlbumLabels.join(' | ') + ')');
  ok(!unit.cachedAlbumLabels.some((x) => /amv-buffer-cache/i.test(x)), 'NB102 unit: grouped album labels never amv-buffer-cache');
  ok(unit.cachedArtistLabels.includes('Real Artist'), 'NB102 unit: cached track grouped under real artist (' + unit.cachedArtistLabels.join(' | ') + ')');
  ok(unit.cachedArtistLabels.includes(unit.unknownArtist), 'NB102 unit: metadata-less cached track grouped under unknown artist (' + unit.cachedArtistLabels.join(' | ') + ')');
  ok(!unit.cachedArtistLabels.some((x) => /amv-buffer-cache/i.test(x)), 'NB102 unit: grouped artist labels never amv-buffer-cache');
  ok(unit.cachedMappedAlbumArtist === 'Real Artist', 'NB102 unit: cached album display artist resolved (' + unit.cachedMappedAlbumArtist + ')');
  ok(unit.pollutedAlbumLbl === unit.unknownAlbum, 'NB102 unit: albumLabel rejects amv-buffer-cache (' + unit.pollutedAlbumLbl + ')');
  ok(unit.pollutedArtistLbl === unit.unknownArtist, 'NB102 unit: artistLabel rejects amv-buffer-cache (' + unit.pollutedArtistLbl + ')');
  ok(unit.musicCacheAlbumLbl === unit.unknownAlbum, 'music cache: albumLabel rejects amv-music-cache (' + unit.musicCacheAlbumLbl + ')');
  ok(!/amv-music-cache|^buffer$/i.test(String(unit.musicCacheRow.album || '')), 'music cache: makeRow does not use cache folder as album (' + unit.musicCacheRow.album + ')');
  ok(unit.idxAlbums.some((a) => a.album === 'Real Album' && a.tracks.some((t) => t.title === 'Real Song Name' && t.artist === 'Real Artist')), 'NB102 unit: buildIndex groups cached track under Real Album');
  ok(unit.idxAlbums.some((a) => a.album === unit.unknownAlbum && a.tracks.some((t) => t.title === 'Unreleased Demo Track')), 'NB102 unit: buildIndex groups metadata-less cached track under localized Unknown Album');
  ok(!JSON.stringify(unit.idxAlbums).includes('amv-buffer-cache'), 'NB102 unit: index albums never expose amv-buffer-cache');
  ok(unit.idxArtists.some((a) => a.artist === 'Real Artist' && a.trackCount >= 1), 'NB102 unit: buildIndex groups cached track under Real Artist');
  ok(!JSON.stringify(unit.idxArtists).includes('amv-buffer-cache'), 'NB102 unit: index artists never expose amv-buffer-cache');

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

  // ---- NB-102: shared SongRow component in Album & Artist detail + live status/playing sync ----
  const fillBrowseSearch = async (q) => {
    await page.locator('[data-browse-search]').fill(q);
    await sleep(150);
  };
  await page.click('[data-lib-nav="lib-albums"]');
  await page.waitForFunction(() => document.getElementById('app').classList.contains('amv-browse-mode'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length >= 2, null, { timeout: 10000 });
  await fillBrowseSearch('');
  const albumGridCache = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.libBrowseCardAlbum')].map((c) => c.textContent || '');
    return {
      count: cards.length,
      hasCache: cards.some((t) => /amv-buffer-cache/i.test(t)),
      hasUnknown: cards.some((t) => t.includes(window.__amvLang.t('browse.unknownAlbum'))),
      unknown: window.__amvLang.t('browse.unknownAlbum'),
    };
  });
  ok(!albumGridCache.hasCache, 'NB102 UI: album grid never shows amv-buffer-cache');
  ok(albumGridCache.hasUnknown, 'NB102 UI: album grid shows localized Unknown Album (' + albumGridCache.unknown + ')');

  // Album One detail: shared SongRow structure, FLAC/MP3 pills, actions, row play + playing highlight.
  await fillBrowseSearch('Album One');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length === 1, null, { timeout: 10000 });
  await page.locator('.libBrowseCardAlbum').first().click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow .iaFmt', { timeout: 10000 });
  await sleep(150);
  const albumOneRows = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.libBrowseDetail .libBrowseTrackRow')];
    return rows.map((r) => ({
      hasIdx: !!r.querySelector('.idx .num'),
      hasEq: !!r.querySelector('.idx .eq'),
      hasThumb: !!r.querySelector('.thumb'),
      hasMeta: !!r.querySelector('.meta .tt') && !!r.querySelector('.meta .ar'),
      title: (r.querySelector('.meta .tt') || {}).textContent || '',
      artist: (r.querySelector('.meta .ar') || {}).textContent || '',
      pill: (r.querySelector('.iaFmt') || {}).textContent || '',
      hasFmtLbl: !!r.querySelector('.iaFmt .iaFmtLbl'),
      dur: (r.querySelector('.ln') || {}).textContent || '',
      hasFav: !!r.querySelector('.rowAct.favBtn'),
      hasAdd: !!r.querySelector('.rowAct.addBtn'),
      trackGuid: r.dataset.trackGuid || '',
      trackIndex: r.dataset.trackIndex || '',
    }));
  });
  ok(albumOneRows.length >= 3, 'NB102 UI: album detail renders tracks (got ' + albumOneRows.length + ')');
  ok(albumOneRows.every((r) => r.hasIdx && r.hasEq && r.hasThumb && r.hasMeta && r.hasFmtLbl), 'NB102 UI: album rows use shared SongRow DOM (idx/eq/thumb/meta/iaFmt)');
  ok(albumOneRows.every((r) => r.hasFav && r.hasAdd), 'NB102 UI: album rows have favorite + add-to-playlist buttons');
  ok(albumOneRows.every((r) => /^\d+:\d{2}$/.test(r.dur.trim())), 'NB102 UI: album rows show duration (' + albumOneRows.map((r) => r.dur).join(',') + ')');
  const albumPills = albumOneRows.map((r) => r.pill.trim());
  ok(albumPills.includes('FLAC') && albumPills.includes('MP3'), 'NB102 UI: album rows show FLAC + MP3 format pills (' + albumPills.join(',') + ')');
  ok(albumOneRows.every((r) => r.trackGuid && r.trackIndex !== ''), 'NB102 UI: album rows keep data-track-guid/data-track-index');

  const playsBeforeActions = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  await page.locator('.libBrowseDetail .libBrowseTrackRow .rowAct.favBtn').first().click();
  await sleep(200);
  const favBtnOn = await page.locator('.libBrowseDetail .libBrowseTrackRow .rowAct.favBtn').first().evaluate((el) => el.classList.contains('on'));
  ok(favBtnOn, 'NB102 UI: favorite heart toggles on');
  await page.locator('.libBrowseDetail .libBrowseTrackRow .rowAct.addBtn').first().click();
  await sleep(200);
  const addPickerOpen = await page.evaluate(() => !!document.querySelector('#addPlPicker.open'));
  ok(addPickerOpen, 'NB102 UI: add-to-playlist opens shared picker');
  await page.keyboard.press('Escape');
  await sleep(120);
  const playsAfterActions = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  ok(playsAfterActions === playsBeforeActions, 'NB102 UI: action buttons do not start playback (' + playsBeforeActions + ' -> ' + playsAfterActions + ')');

  await page.locator('.libBrowseDetail .libBrowseTrackRow .meta .tt').first().click();
  await sleep(250);
  const playsAfterRowClick = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  ok(playsAfterRowClick > playsAfterActions, 'NB102 UI: row click plays track (' + playsAfterActions + ' -> ' + playsAfterRowClick + ')');
  const playsBeforeDbl = playsAfterRowClick;
  await page.locator('.libBrowseDetail .libBrowseTrackRow .meta .tt').nth(1).dblclick();
  await sleep(250);
  const playsAfterDbl = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  ok(playsAfterDbl > playsBeforeDbl, 'NB102 UI: row double-click plays track (' + playsBeforeDbl + ' -> ' + playsAfterDbl + ')');

  await page.evaluate(() => {
    const st = window.__lb;
    st.playState = 'playing';
    if (st.playlists[0] && st.playlists[0].tracks[0]) st.current = Object.assign({}, st.playlists[0].tracks[0]);
    window.fb2k.emit('playback:trackChanged', st.current);
    window.fb2k.emit('playback:stateChanged');
  });
  await page.waitForFunction(() => !!document.querySelector('.libBrowseDetail .libBrowseTrackRow.playing'), null, { timeout: 5000 });
  const playingInfo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.libBrowseDetail .libBrowseTrackRow')];
    const row = rows.find((r) => r.classList.contains('playing'));
    return { text: row ? ((row.querySelector('.meta .tt') || {}).textContent || '') : '', run: !!(row && row.classList.contains('run')), idxText: row ? ((row.querySelector('.idx .num') || {}).textContent || '') : '' };
  });
  ok(playingInfo.text === 'One', 'NB102 UI: playing row highlight synced on playback:trackChanged (' + playingInfo.text + ')');
  ok(playingInfo.run, 'NB102 UI: playing row gets running equalizer state');

  // Real Album detail (cached track resolved + live pill sync in place + actions).
  await page.click('.libBrowseBack');
  await sleep(150);
  await fillBrowseSearch('Real Album');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length === 1, null, { timeout: 10000 });
  const realCard = await page.locator('.libBrowseCardAlbum').first().textContent();
  ok(realCard.includes('Real Album') && !/amv-buffer-cache|1299d9f02db651b8/.test(realCard || ''), 'NB102 UI: cached album card shows real album');
  await page.locator('.libBrowseCardAlbum').first().click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow .iaFmt', { timeout: 10000 });
  await sleep(200);
  const realDetail = await page.evaluate(() => {
    const panel = document.querySelector('[data-browse-detail]');
    const row = panel.querySelector('.libBrowseTrackRow');
    return {
      headTitle: (panel.querySelector('.libBrowseDetailHead h2') || {}).textContent || '',
      headSub: (panel.querySelector('.libBrowseDetailSub') || {}).textContent || '',
      title: row ? ((row.querySelector('.meta .tt') || {}).textContent || '') : '',
      artist: row ? ((row.querySelector('.meta .ar') || {}).textContent || '') : '',
      pill: row ? ((row.querySelector('.iaFmt') || {}).textContent || '') : '',
      thumbImg: !!(row && row.querySelector('.thumb img')),
      thumbArt: !!(row && row.querySelector('.thumb') && row.querySelector('.thumb').classList.contains('hasArt')),
      dur: row ? ((row.querySelector('.ln') || {}).textContent || '') : '',
      hasFav: !!(row && row.querySelector('.rowAct.favBtn')),
      hasAdd: !!(row && row.querySelector('.rowAct.addBtn')),
      panelText: panel.textContent || '',
    };
  });
  ok(realDetail.headTitle === 'Real Album', 'NB102 UI: cached album detail header resolves real album (' + realDetail.headTitle + ')');
  ok(realDetail.headSub === 'Real Artist', 'NB102 UI: cached album detail header resolves real artist (' + realDetail.headSub + ')');
  ok(realDetail.title === 'Real Song Name', 'NB102 UI: cached track row resolves real title (' + realDetail.title + ')');
  ok(realDetail.artist === 'Real Artist', 'NB102 UI: cached track row resolves real artist (' + realDetail.artist + ')');
  ok(realDetail.pill.trim() === 'FLAC', 'NB102 UI: cached track row shows FLAC pill (' + realDetail.pill + ')');
  ok(realDetail.hasFav && realDetail.hasAdd && /^\d+:\d{2}$/.test(realDetail.dur.trim()), 'NB102 UI: cached track row has actions + duration');
  ok(!/amv-buffer-cache|1299d9f02db651b8/.test(realDetail.panelText), 'NB102 UI: cached album detail never shows amv-buffer-cache or hash filename');

  // Live sync:status / sync:complete pill updates in place with zero DOM rebuild.
  await page.evaluate(() => {
    const row = document.querySelector('.libBrowseDetail .libBrowseTrackRow');
    window.__nb102Row = row;
    window.__nb102Pill = row && row.querySelector('.iaFmt');
  });
  const liveUrl = await page.evaluate(() => window.__nb102Urls.cachedUrl);
  await page.evaluate((u) => window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'archive', loaded: 40000, total: 100000 }), liveUrl);
  await sleep(100);
  const liveMid = await page.evaluate(() => {
    const row = document.querySelector('.libBrowseDetail .libBrowseTrackRow');
    const pill = row && row.querySelector('.iaFmt');
    return { text: pill ? pill.textContent.trim() : '', sameRow: row === window.__nb102Row, samePill: pill === window.__nb102Pill, node: pill && pill.firstChild ? pill.firstChild.nodeType : 0 };
  });
  ok(/40%/.test(liveMid.text), 'NB102 UI: sync:status updates pill text in place (' + liveMid.text + ')');
  ok(liveMid.sameRow && liveMid.samePill, 'NB102 UI: sync:status does not rebuild detail rows');
  await page.evaluate((u) => window.__amvSyncStatus.report({ url: u }, { state: 'cached', channel: 'archive', loaded: 100000, total: 100000 }), liveUrl);
  await sleep(500);
  const liveDone = await page.evaluate(() => {
    const row = document.querySelector('.libBrowseDetail .libBrowseTrackRow');
    const pill = row && row.querySelector('.iaFmt');
    return { text: pill ? pill.textContent.trim() : '', sameRow: row === window.__nb102Row, samePill: pill === window.__nb102Pill };
  });
  ok(liveDone.text === 'FLAC', 'NB102 UI: sync:complete updates pill back to format in place (' + liveDone.text + ')');
  ok(liveDone.sameRow && liveDone.samePill, 'NB102 UI: sync:complete does not rebuild detail rows');
  await page.waitForFunction(() => !document.getElementById('amvToast').classList.contains('show'), null, { timeout: 6000 }).catch(() => {});
  await page.mouse.move(4, 4);
  await page.screenshot({ path: '/tmp/nb102-album-detail.png' });

  // Metadata-less cached file -> localized Unknown Album, WAV pill, original URL file name title.
  await page.click('.libBrowseBack');
  await sleep(150);
  const unknownAlbumLabel = await page.evaluate(() => window.__amvLang.t('browse.unknownAlbum'));
  await fillBrowseSearch(unknownAlbumLabel);
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardAlbum').length === 1, null, { timeout: 10000 });
  await page.locator('.libBrowseCardAlbum').first().click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow .iaFmt', { timeout: 10000 });
  await sleep(150);
  const unknownDetail = await page.evaluate(() => {
    const panel = document.querySelector('[data-browse-detail]');
    const row = panel.querySelector('.libBrowseTrackRow');
    return {
      headTitle: (panel.querySelector('.libBrowseDetailHead h2') || {}).textContent || '',
      title: row ? ((row.querySelector('.meta .tt') || {}).textContent || '') : '',
      artist: row ? ((row.querySelector('.meta .ar') || {}).textContent || '') : '',
      pill: row ? ((row.querySelector('.iaFmt') || {}).textContent || '') : '',
      panelText: panel.textContent || '',
    };
  });
  ok(unknownDetail.headTitle === unknownAlbumLabel && !/amv-buffer-cache/i.test(unknownDetail.headTitle), 'NB102 UI: metadata-less cached album header uses localized Unknown Album (' + unknownDetail.headTitle + ')');
  ok(unknownDetail.title === 'Unreleased Demo Track', 'NB102 UI: metadata-less cached title uses original URL file name (' + unknownDetail.title + ')');
  ok(unknownDetail.pill.trim() === 'WAV', 'NB102 UI: metadata-less cached row shows WAV pill (' + unknownDetail.pill + ')');
  ok(!/amv-buffer-cache|0f1e2d3c4b5a6978/.test(unknownDetail.panelText), 'NB102 UI: metadata-less cached detail never shows cache dir or hash');

  // Artist detail: shared SongRow + actions (no playback) + cached artist resolution.
  await page.click('.libBrowseBack');
  await sleep(150);
  await page.click('[data-lib-nav="lib-artists"]');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardArtist').length >= 2, null, { timeout: 10000 });
  await fillBrowseSearch('');
  const artistGridCache = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.libBrowseCardArtist')].map((c) => c.textContent || '');
    return { hasCache: cards.some((t) => /amv-buffer-cache|1299d9f02db651b8/.test(t)), texts: cards };
  });
  ok(!artistGridCache.hasCache, 'NB102 UI: artist grid never shows amv-buffer-cache or hash');
  await fillBrowseSearch('Real Artist');
  await page.waitForFunction(() => document.querySelectorAll('.libBrowseCardArtist').length === 1, null, { timeout: 10000 });
  await page.locator('.libBrowseCardArtist').first().click();
  await page.waitForSelector('.libBrowseDetail .libBrowseTrackList .libBrowseTrackRow .iaFmt', { timeout: 10000 });
  await sleep(200);
  const artistDetail = await page.evaluate(() => {
    const panel = document.querySelector('[data-browse-detail]');
    const rows = [...panel.querySelectorAll('.libBrowseTrackRow')];
    return {
      headTitle: (panel.querySelector('.libBrowseDetailHead h2') || {}).textContent || '',
      rows: rows.map((r) => ({
        hasIdx: !!r.querySelector('.idx .num'), hasEq: !!r.querySelector('.idx .eq'), hasThumb: !!r.querySelector('.thumb'),
        hasMeta: !!r.querySelector('.meta .tt') && !!r.querySelector('.meta .ar'),
        title: (r.querySelector('.meta .tt') || {}).textContent || '',
        artist: (r.querySelector('.meta .ar') || {}).textContent || '',
        pill: (r.querySelector('.iaFmt') || {}).textContent || '',
        dur: (r.querySelector('.ln') || {}).textContent || '',
        hasFav: !!r.querySelector('.rowAct.favBtn'), hasAdd: !!r.querySelector('.rowAct.addBtn'),
      })),
      panelText: panel.textContent || '',
    };
  });
  ok(artistDetail.headTitle === 'Real Artist', 'NB102 UI: cached artist detail header resolves real artist (' + artistDetail.headTitle + ')');
  ok(artistDetail.rows.length >= 1 && artistDetail.rows.every((r) => r.hasIdx && r.hasEq && r.hasThumb && r.hasMeta && r.hasFav && r.hasAdd), 'NB102 UI: artist rows use shared SongRow DOM + actions');
  ok(artistDetail.rows.every((r) => r.title === 'Real Song Name' && r.artist === 'Real Artist' && r.pill.trim() === 'FLAC' && /^\d+:\d{2}$/.test(r.dur.trim())), 'NB102 UI: artist rows resolve cached title/artist/format/duration');
  ok(!/amv-buffer-cache|1299d9f02db651b8/.test(artistDetail.panelText), 'NB102 UI: artist detail never shows amv-buffer-cache or hash');
  const playsBeforeArtistFav = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  await page.locator('.libBrowseDetail .libBrowseTrackRow .rowAct.addBtn').first().click();
  await sleep(200);
  const artistPickerOpen = await page.evaluate(() => !!document.querySelector('#addPlPicker.open'));
  await page.keyboard.press('Escape');
  await sleep(120);
  const playsAfterArtistAdd = await page.evaluate(() => window.__lb.calls.filter((c) => c.method === 'playlist.playTrack').length);
  ok(artistPickerOpen && playsAfterArtistAdd === playsBeforeArtistFav, 'NB102 UI: artist detail add action opens picker without playing');
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
  await page.mouse.move(4, 4);
  await sleep(120);
  await page.screenshot({ path: '/tmp/nb102-artist-detail.png' });

  ok(errors.length === 0, 'no pageerror/console.error (' + errors.length + ')');
  if (errors.length) console.log(errors.join('\n'));

  await browser.close();
  srv.close();
}

await runPlaywright();
console.log('\nResults: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);