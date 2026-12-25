#!/usr/bin/env node
/**
 * NB-109: 2-tier local file matching for online tracks (Archive.org / Downcode G-Drive / transfer.it).
 * Headless Chromium with a mocked foobar2000 bridge + in-memory files/playlists.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const HTML = readFileSync(join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
const ok = (cond, msg, detail = '') => {
  if (cond) { pass++; console.log('PASS', msg); }
  else { fail++; console.log('FAIL', msg, detail ? '-> ' + detail : ''); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launchBrowser() {
  let chromium;
  try {
    const mod = await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'));
    chromium = mod.chromium;
  } catch {
    try { chromium = (await import('playwright-core')).chromium; } catch { return null; }
  }
  const exes = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const executablePath of exes) {
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] }); } catch {}
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch { return null; }
}

const NOW_PLAYING_GUID = 'np1';

function createHost(cfg = {}) {
  const host = {
    files: new Map(),
    dirs: new Set(['/mock/profile', '~', '~/Music', '~/Music/Downcode', '/tmp']),
    playlists: [],
    np: [],
    played: [],
    added: [],
    downloads: [],
    spawns: [],
    cur: '',
    curIdx: -1,
    curGuid: '',
    state: 'stopped',
    dcResolve: cfg.dcResolve || null,
    dcList: cfg.dcList || null,
    missingPaths: new Set(cfg.missingPaths || []),
  };
  for (const f of cfg.files || []) {
    const path = String(f.path || f);
    const content = f.content != null ? String(f.content) : 'x'.repeat(Number(f.size || 1000));
    host.files.set(path, { content, size: f.size != null ? Number(f.size) : content.length, modified: f.modified || Date.now() });
  }
  for (const p of cfg.playlists || []) {
    host.playlists.push({ guid: p.guid || 'main', name: p.name || 'Main', tracks: (p.tracks || []).map((t) => Object.assign({ path: t.path, absolutePath: t.absolutePath || t.path, subsong: t.subsong || 0 }, t)) });
  }
  if (!host.playlists.length) host.playlists.push({ guid: 'main', name: 'Main', tracks: [] });
  return host;
}

async function attachHost(page, host) {
  const norm = (p) => String(p == null ? '' : p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const isDir = (p) => {
    const n = norm(p);
    if (host.dirs.has(n)) return true;
    const prefix = n === '/' ? '/' : n + '/';
    for (const k of host.files.keys()) if (norm(k).startsWith(prefix)) return true;
    for (const k of host.dirs) if (norm(k).startsWith(prefix)) return true;
    return false;
  };
  const listDir = (dir) => {
    const base = norm(dir);
    const prefix = base === '/' ? '/' : base + '/';
    const files = [];
    const dirs = new Set();
    for (const [p, f] of host.files) {
      const np = norm(p);
      if (!np.startsWith(prefix)) continue;
      const rest = np.slice(prefix.length);
      const i = rest.indexOf('/');
      if (i < 0) files.push({ name: rest, path: np, size: f.size, modified: f.modified });
      else dirs.add(rest.slice(0, i));
    }
    for (const d of host.dirs) {
      const nd = norm(d);
      if (!nd.startsWith(prefix)) continue;
      const rest = nd.slice(prefix.length);
      if (rest && !rest.includes('/')) dirs.add(rest);
    }
    return { success: true, files, directories: [...dirs], items: files.concat([...dirs].map((name) => ({ name, dir: true }))) };
  };
  const playlistByGuid = (guid) => host.playlists.find((p) => p.guid === guid) || null;

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const good = (o) => Object.assign({ success: true }, o || {});
    if (method === 'file.getInfo') {
      const p = String(params.path || '');
      if (p === '%profile%') return good({ exists: true, path: '/mock/profile', isDirectory: true, size: 0 });
      const np = norm(p);
      if (host.missingPaths.has(p) || host.missingPaths.has(np)) return good({ exists: false, size: 0 });
      const f = host.files.get(p) || host.files.get(np);
      if (f) return good({ exists: true, path: p, isFile: true, isDirectory: false, size: f.size, modified: f.modified });
      if (isDir(p)) return good({ exists: true, path: p, isFile: false, isDirectory: true, size: 0 });
      return good({ exists: false, size: 0 });
    }
    if (method === 'file.exists') {
      const p = String(params.path || '');
      if (p === '/usr/bin/curl' || p === '/usr/bin/python3') return good({ exists: true });
      return good({ exists: host.files.has(p) || host.files.has(norm(p)) || isDir(p) });
    }
    if (method === 'file.list') return listDir(params.path);
    if (method === 'file.mkdir') { host.dirs.add(norm(params.path)); return good(); }
    if (method === 'file.write') {
      const content = String(params.content ?? '');
      host.files.set(String(params.path || ''), { content, size: content.length, modified: Date.now() });
      return good();
    }
    if (method === 'file.read') {
      const p = String(params.path || '');
      const f = host.files.get(p) || host.files.get(norm(p));
      if (!f) return { success: false, error: 'not found' };
      return good({ content: f.content });
    }
    if (method === 'file.delete') {
      const p = String(params.path || '');
      host.files.delete(p); host.files.delete(norm(p));
      return good();
    }
    if (method === 'shell.spawn') {
      const exe = String(params.executable || '');
      const args = (params.args || []).map(String);
      host.spawns.push({ exe, args: args.map((a) => a.slice(0, 120)) });
      if (args.includes('amvbuf')) {
        host.downloads.push(args[5] || '');
        return good({ exitCode: 0 });
      }
      const cmdIdx = args.findIndex((a) => ['resolve_input', 'gdlist', 'gdprepare', 'list', 'get', 'gdget', 'tilist'].includes(a));
      if (cmdIdx >= 0) {
        const cmd = args[cmdIdx];
        if (cmd === 'resolve_input' || cmd === 'list' || cmd === 'tilist') {
          const out = args[args.length - 1];
          const payload = host.dcResolve || { ok: false, error: 'no resolve mock' };
          const content = JSON.stringify(payload);
          host.files.set(out, { content, size: content.length, modified: Date.now() });
          return good({ exitCode: 0 });
        }
        if (cmd === 'gdlist') {
          const out = args[args.length - 1];
          const payload = host.dcList || { ok: false, error: 'no list mock' };
          const content = JSON.stringify(payload);
          host.files.set(out, { content, size: content.length, modified: Date.now() });
          return good({ exitCode: 0 });
        }
        if (cmd === 'get' || cmd === 'gdget') {
          // Real download spawns are recorded; tests asserting local match expect none.
          host.downloads.push(cmd + ':' + (args[cmdIdx + 1] || ''));
          return good({ exitCode: 0 });
        }
      }
      return good({ exitCode: 0 });
    }
    if (method === 'http.get') return { success: false, status: 0 };
    if (method === 'playlist.getAll') {
      const lists = host.playlists.map((p, i) => ({ guid: p.guid, index: i, name: p.name, trackCount: p.guid === NOW_PLAYING_GUID ? host.np.length : p.tracks.length, isActive: p.guid === NOW_PLAYING_GUID }));
      lists.push({ guid: NOW_PLAYING_GUID, index: lists.length, name: 'Now Playing', trackCount: host.np.length, isActive: true });
      return good({ playlists: lists });
    }
    if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
      const guid = params.playlistGuid || '';
      const start = Number(params.start) || 0;
      const count = Number(params.count) || 500;
      let arr;
      if (guid === NOW_PLAYING_GUID) {
        arr = host.np.map((p, i) => ({ path: p, absolutePath: p, subsong: 0, title: '', artist: '', album: '', duration: 0, index: i }));
      } else {
        const pl = playlistByGuid(guid);
        arr = pl ? pl.tracks.slice() : [];
      }
      const slice = arr.slice(start, start + count);
      return good({ tracks: slice, items: slice, total: arr.length });
    }
    if (method === 'playlist.create') {
      const p = { guid: 'pl-' + (host.playlists.length + 1), name: params.name || '', tracks: [] };
      host.playlists.push(p);
      return good({ guid: p.guid });
    }
    if (method === 'playlist.clear') {
      if (params.playlistGuid === NOW_PLAYING_GUID) host.np.length = 0;
      else { const pl = playlistByGuid(params.playlistGuid); if (pl) pl.tracks.length = 0; }
      return good();
    }
    if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') {
      const guid = params.playlistGuid || '';
      const paths = (params.paths || []).map(String);
      if (guid === NOW_PLAYING_GUID) {
        for (const p of paths) { host.np.push(p); host.added.push(p); }
      } else {
        const pl = playlistByGuid(guid);
        if (pl) for (const p of paths) { pl.tracks.push({ path: p, absolutePath: p, title: '', artist: '', album: '', duration: 0 }); host.added.push(p); }
      }
      return good({ addedCount: paths.length });
    }
    if (method === 'playlist.reorder') {
      const guid = params.playlistGuid || '';
      const order = params.newOrder || [];
      if (guid === NOW_PLAYING_GUID) {
        const old = host.np.slice();
        host.np = order.map((i) => old[i]).filter((x) => x !== undefined);
      } else {
        const pl = playlistByGuid(guid);
        if (pl) { const old = pl.tracks.slice(); pl.tracks = order.map((i) => old[i]).filter(Boolean); }
      }
      return good();
    }
    if (method === 'playlist.removeTracks') {
      const guid = params.playlistGuid || '';
      const drop = new Set((params.items || []).map(Number));
      if (guid === NOW_PLAYING_GUID) host.np = host.np.filter((_, i) => !drop.has(i));
      else { const pl = playlistByGuid(guid); if (pl) pl.tracks = pl.tracks.filter((_, i) => !drop.has(i)); }
      return good();
    }
    if (method === 'playlist.setActive') return good();
    if (method === 'playlist.playTrack') {
      const guid = params.playlistGuid || '';
      const idx = Number(params.index) || 0;
      const arr = guid === NOW_PLAYING_GUID ? host.np : (playlistByGuid(guid) || { tracks: [] }).tracks.map((t) => t.path);
      const path = arr[idx];
      if (path !== undefined) {
        host.cur = path; host.curIdx = idx; host.curGuid = guid; host.state = 'playing';
        host.played.push({ guid, index: idx, path });
      }
      return good();
    }
    if (method === 'playback.getState') return good({ state: host.state, canSeek: true });
    if (method === 'playback.getCurrentTrack') {
      return host.cur ? good({ found: true, track: { path: host.cur, absolutePath: host.cur, title: '', duration: 200 } }) : good({ found: false });
    }
    if (method === 'playback.getCurrentTrackIndex') {
      return host.cur ? good({ found: true, playlistGuid: host.curGuid, index: host.curIdx }) : good({ found: false });
    }
    if (method === 'playback.getPosition') return good({ position: 0, duration: 200 });
    if (method === 'playback.getVolume') return good({ volume: 70, volumeDb: -6, muted: false });
    if (method === 'playback.getPlaybackOrder') return good({ name: 'default', orderName: 'default', orderIndex: 0 });
    if (method === 'queue.get') return good({ count: 0, items: [] });
    if (method === 'titleformat.eval') return good({ result: '' });
    if (method === 'gf/shell.showFile') return good();
    return good();
  });
}

const srv = await new Promise((resolve) => {
  const s = createServer((req, res) => {
    const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
    try {
      const body = readFileSync(join(ROOT, path));
      res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  s.listen(0, '127.0.0.1', () => resolve(s));
});

const browser = await launchBrowser();
if (!browser) {
  console.log('SKIP local-file-match UI tests (no Chromium/playwright available)');
  srv.close();
  process.exit(0);
}

// ---- static source guards ----
ok(HTML.includes('__amvLocalMatch'), 'built html includes local-match module');
ok(HTML.includes('amv_local_source_map_v1'), 'built html includes source map storage key');
ok(HTML.includes('localMatchResolveDowncode'), 'built html wires Downcode local resolve');

async function openPage(cfg) {
  const host = createHost(cfg);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await attachHost(page, host);
  await page.addInitScript(() => {
    try { localStorage.clear(); } catch (e) {}
    window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
    window.__AMV_OTA_APPLY_DELAY_MS = 600000;
    window.fb2k = {
      invoke: (m, p) => window.__hostCall(m, p || {}),
      on: () => {}, off: () => {},
    };
  });
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.__amvLocalMatch && window.__amvNb65 && window.__amvQueue && window.__amvSyncStatus), null, { timeout: 20000 });
  await page.waitForTimeout(250);
  await Promise.race([
    page.evaluate(() => window.__amvMusicCache && window.__amvMusicCache.ready ? window.__amvMusicCache.ready().then(() => true).catch(() => false) : true),
    sleep(3000),
  ]);
  return { page, host, context, errors };
}

async function resetLocalMatch(page) {
  await page.evaluate(async () => {
    const lm = window.__amvLocalMatch;
    lm.sourceMap.clear();
    lm.sourceMap.reload();
    lm.invalidateDowncodeScan();
    await lm.refreshIndex();
  });
}

// ======================= 1. Pure helpers + source keys =======================
{
  const { page, context, errors } = await openPage({ files: [], playlists: [] });
  const r = await page.evaluate(() => {
    const lm = window.__amvLocalMatch;
    const spec = (s) => lm.isLossless(s);
    const keysArchive = lm.sourceKeys({ url: 'https://archive.org/download/album-id/01%20-%20B%C3%A0i%20H%C3%A1t.flac', identifier: 'album-id', name: '01 - Bài Hát.flac' });
    const keysGdrive = lm.sourceKeys({ source: 'gdrive', gdrive: { mode: 'file', id: 'gd123' }, name: 'x.flac' });
    const keysTransfer = lm.sourceKeys({ source: 'transfer', xh: 'trABC', h: 'handle1', name: 'x.flac' });
    return {
      norm1: lm.normalizeText('01 - Đường Về'),
      norm2: lm.normalizeText('1-01 Đường Về'),
      norm3: lm.normalizeText('02. Bài Hát (Live)!'),
      norm4: lm.normalizeText('01_Hello   World'),
      fn1: lm.normalizeFilename('~/Music/Downcode/Album/01 - Đường Về.FLAC'),
      fn2: lm.normalizeFilename('01 - duong ve.mp3'),
      fnDiff: lm.normalizeFilename('01 - song.flac') !== lm.normalizeFilename('02 - song.flac'),
      lossless: {
        flac: spec('a.flac'), wav: spec('a.wav'), aiff: spec('a.aiff'), aif: spec('a.aif'), ape: spec('a.ape'),
        wv: spec('a.wv'), dsf: spec('a.dsf'), dff: spec('a.dff'), dsd: spec('a.dsd'), iso: spec('a.iso'),
        tak: spec('a.tak'), tta: spec('a.tta'), alac: spec('a.alac'),
        m4a: spec('a.m4a'), m4aAac: spec({ name: 'a.m4a', format: 'AAC' }), m4aAlac: spec({ name: 'a.m4a', format: 'ALAC' }),
        mp3: spec('a.mp3'), ogg: spec('a.ogg'), opus: spec('a.opus'),
      },
      keysArchive, keysGdrive, keysTransfer,
      kArchive: lm.archiveKey('album-id', '01 - Bài Hát.flac'),
      kGdrive: lm.gdriveKey('gd123'),
      kTransfer: lm.transferitKey('trABC', 'handle1'),
    };
  });
  ok(r.norm1 === 'duong ve', 'normalizeText: Vietnamese diacritics + track prefix (01 - )', r.norm1);
  ok(r.norm2 === 'duong ve', 'normalizeText: disc-track prefix (1-01 )', r.norm2);
  ok(r.norm3 === 'bai hat live', 'normalizeText: punctuation + case folded', r.norm3);
  ok(r.norm4 === 'hello world', 'normalizeText: underscore + whitespace collapsed', r.norm4);
  ok(r.fn1 === r.fn2, 'normalizeFilename: path/diacritics/case/extension insensitive', `${r.fn1} vs ${r.fn2}`);
  ok(r.fnDiff, 'normalizeFilename keeps track number significant');
  ok(Object.entries(r.lossless).filter(([k]) => !['m4a', 'm4aAac', 'mp3', 'ogg', 'opus'].includes(k)).every(([, v]) => v === true), 'lossless formats accepted (FLAC/WAV/AIFF/APE/WV/DSD/ISO/TAK/TTA/ALAC)', JSON.stringify(r.lossless));
  ok(r.lossless.m4a === false && r.lossless.m4aAac === false, 'm4a treated lossy unless known ALAC/lossless');
  ok(r.lossless.m4aAlac === true, 'm4a with ALAC format treated lossless');
  ok(r.lossless.mp3 === false && r.lossless.ogg === false && r.lossless.opus === false, 'lossy formats detected');
  ok(r.keysArchive.includes(r.kArchive) && r.kArchive === 'archive:album-id/01 bai hat', 'Archive source key', JSON.stringify(r.keysArchive));
  ok(r.keysGdrive.includes('gdrive:gd123'), 'Google Drive source key', JSON.stringify(r.keysGdrive));
  ok(r.keysTransfer.includes('transferit:trABC/handle1'), 'transfer.it source key', JSON.stringify(r.keysTransfer));
  ok(errors.length === 0, 'section 1: no page errors', errors.join('; '));
  await context.close();
}

// ======================= 2. Tier 1: source map, stale pruning, filename + size =======================
{
  const files = [
    { path: '/Library/Albums/Bai Hat.flac', size: 4000000 },
    { path: '/Library/Albums/GDrive.flac', size: 111111 },
    { path: '/Library/Albums/Transfer.flac', size: 222222 },
    { path: '~/Music/Downcode/Album A/02 - Track.flac', size: 123456 },
    { path: '~/Music/Downcode/Album A/OnlyLossy.mp3', size: 555555 },
    { path: '~/Music/Downcode/Album A/Both.flac', size: 777777 },
    { path: '~/Music/Downcode/Album A/Both.mp3', size: 777777 },
  ];
  const { page, host, context, errors } = await openPage({ files, playlists: [] });
  await resetLocalMatch(page);
  const archiveUrl = 'https://archive.org/download/album-id/01%20-%20B%C3%A0i%20H%C3%A1t.flac';
  const gdriveSubject = { source: 'gdrive', gdrive: { mode: 'file', id: 'gd123' }, name: 'x.flac' };
  const transferSubject = { source: 'transfer', xh: 'trABC', h: 'handle1', name: 'x.flac' };

  const recorded = await page.evaluate(async ({ archiveUrl, gdriveSubject, transferSubject }) => {
    const lm = window.__amvLocalMatch;
    const a = await lm.recordSource({ url: archiveUrl, identifier: 'album-id', name: '01 - Bài Hát.flac' }, '/Library/Albums/Bai Hat.flac');
    const g = await lm.recordSource(gdriveSubject, '/Library/Albums/GDrive.flac');
    const t = await lm.recordSource(transferSubject, '/Library/Albums/Transfer.flac');
    const raw = JSON.parse(localStorage.getItem(lm.SOURCE_MAP_KEY) || '{}');
    return { a, g, t, raw, keys: Object.keys(raw) };
  }, { archiveUrl, gdriveSubject, transferSubject });
  ok(recorded.a && recorded.g && recorded.t, 'recordSource writes Archive/GDrive/transfer.it mappings');
  const archiveKey = 'archive:album-id/01 bai hat';
  const recA = recorded.raw[archiveKey];
  ok(recA && recA.path === '/Library/Albums/Bai Hat.flac' && recA.size === 4000000 && recA.format === 'flac' && recA.updatedAt > 0, 'source map entry shape {path,size,format,updatedAt}', JSON.stringify(recA));
  ok(recorded.raw['gdrive:gd123'] && recorded.raw['gdrive:gd123'].path === '/Library/Albums/GDrive.flac', 'gdrive:<fileId> map entry');
  ok(recorded.raw['transferit:trABC/handle1'] && recorded.raw['transferit:trABC/handle1'].path === '/Library/Albums/Transfer.flac', 'transferit:<code>/<handle> map entry');

  const byMap = await page.evaluate(async ({ archiveUrl, gdriveSubject, transferSubject }) => {
    const lm = window.__amvLocalMatch;
    const a = await lm.resolve({ url: archiveUrl, name: '01 - Bài Hát.flac', title: 'Unrelated Title', album: 'Unrelated Album', size: 4000000, lossless: true });
    const g = await lm.resolve(Object.assign({}, gdriveSubject, { title: 'Unrelated G', album: 'Unrelated G Album', size: 111111, lossless: true }));
    const t = await lm.resolve(Object.assign({}, transferSubject, { title: 'Unrelated T', album: 'Unrelated T Album', size: 222222, lossless: true }));
    return { a, g, t };
  }, { archiveUrl, gdriveSubject, transferSubject });
  ok(byMap.a && byMap.a.tier === 'source-map' && byMap.a.path === '/Library/Albums/Bai Hat.flac', 'Tier 1 source map resolves Archive.org track', JSON.stringify(byMap.a));
  ok(byMap.g && byMap.g.tier === 'source-map' && byMap.g.path === '/Library/Albums/GDrive.flac', 'Tier 1 source map resolves G-Drive track', JSON.stringify(byMap.g));
  ok(byMap.t && byMap.t.tier === 'source-map' && byMap.t.path === '/Library/Albums/Transfer.flac', 'Tier 1 source map resolves transfer.it track', JSON.stringify(byMap.t));

  // stale mapping: delete the local file -> resolve must prune the mapping and fall through
  const stale = await page.evaluate(async ({ archiveUrl }) => {
    const lm = window.__amvLocalMatch;
    // Remove the mapped file from the mock fs by overwriting with an empty 0-byte file.
    await window.__hostCall('file.write', { path: '/Library/Albums/Bai Hat.flac', content: '' });
    const hit = await lm.resolve({ url: archiveUrl, name: '01 - Bài Hát.flac', title: 'Unrelated Title', album: 'Unrelated Album', size: 4000000, lossless: true });
    const raw = JSON.parse(localStorage.getItem(lm.SOURCE_MAP_KEY) || '{}');
    return { hit, pruned: !raw['archive:album-id/01 bai hat'] };
  }, { archiveUrl });
  ok(stale.hit === null, 'stale/deleted mapped local file is not returned');
  ok(stale.pruned, 'stale source map mapping pruned from localStorage');

  // LRU / size cap
  const cap = await page.evaluate(() => {
    const lm = window.__amvLocalMatch;
    lm.sourceMap.clear();
    const max = lm.SOURCE_MAP_MAX;
    for (let i = 0; i < max + 5; i++) lm.sourceMap.set('k' + i, { path: '/x/' + i + '.flac', size: 1, format: 'flac', updatedAt: i });
    const raw = JSON.parse(localStorage.getItem(lm.SOURCE_MAP_KEY) || '{}');
    const keys = Object.keys(raw);
    return { len: keys.length, max, hasOld: !!raw.k0 || !!raw.k4, hasNew: !!raw['k' + (max + 4)] };
  });
  ok(cap.len === cap.max && !cap.hasOld && cap.hasNew, 'source map bounded by LRU/size cap', JSON.stringify(cap));

  // Tier 1 normalized filename + exact byte size
  const nameSize = await page.evaluate(async () => {
    const lm = window.__amvLocalMatch;
    lm.sourceMap.clear(); lm.sourceMap.reload();
    const hit = await lm.resolve({ url: 'https://example.org/download/x/02%20-%20Track.flac', name: '02 - TRACK.FLAC', title: 'No Metadata Match', album: 'No Album', size: 123456, lossless: true });
    const wrong = await lm.resolve({ url: 'https://example.org/download/x/02%20-%20Track.flac', name: '02 - TRACK.FLAC', title: 'No Metadata Match', album: 'No Album', size: 123457, lossless: true });
    return { hit, wrong };
  });
  ok(nameSize.hit && nameSize.hit.tier === 'filename-size' && nameSize.hit.path === '~/Music/Downcode/Album A/02 - Track.flac', 'Tier 1 normalized filename + exact byte size matches ~/Music/Downcode', JSON.stringify(nameSize.hit));
  ok(nameSize.wrong === null, 'Tier 1 normalized filename rejects when byte size differs');

  const qGuardName = await page.evaluate(async () => {
    const lm = window.__amvLocalMatch;
    const losslessReject = await lm.resolve({ name: 'OnlyLossy.flac', title: 'No Meta', album: 'None', size: 555555, lossless: true });
    const lossyAllow = await lm.resolve({ name: 'OnlyLossy.mp3', title: 'No Meta', album: 'None', size: 555555, lossless: false });
    const preferFlac = await lm.resolve({ name: 'Both.mp3', title: 'No Meta', album: 'None', size: 777777, lossless: false });
    return { losslessReject, lossyAllow, preferFlac };
  });
  ok(qGuardName.losslessReject === null, 'quality guard: Lossless request never matches local MP3 (even same stem+size)');
  ok(qGuardName.lossyAllow && qGuardName.lossyAllow.path.endsWith('OnlyLossy.mp3'), 'quality guard: Lossy request may match local MP3', JSON.stringify(qGuardName.lossyAllow));
  ok(qGuardName.preferFlac && qGuardName.preferFlac.path.endsWith('Both.flac'), 'quality guard: Lossy request prefers Lossless local file when multiple match', JSON.stringify(qGuardName.preferFlac));
  ok(errors.length === 0, 'section 2: no page errors', errors.join('; '));
  ok(host.downloads.length === 0, 'section 2: no network downloads triggered');
  await context.close();
}

// ======================= 3. Tier 2: metadata / duration / fallback / quality guard =======================
{
  const localTracks = [
    { path: '/Library/Local/d1.flac', title: '01 - Đường Về', artist: 'Nghệ Sĩ A', album: 'Album Thử', duration: 200, format: 'FLAC', codec: 'FLAC' },
    { path: '/Library/Local/d2.mp3', title: 'Chỉ Có MP3', artist: 'Artist B', album: 'Album Lossy', duration: 180, format: 'MP3', codec: 'MP3' },
    { path: '/Library/Local/f1.flac', title: 'Chung Tên', artist: 'Artist C', album: 'Album Chung', duration: 240, format: 'FLAC', codec: 'FLAC' },
    { path: '/Library/Local/f2.mp3', title: 'Chung Tên', artist: 'Artist C', album: 'Album Chung', duration: 240, format: 'MP3', codec: 'MP3' },
    { path: '/Library/Local/w1.wav', title: 'Lossless Wav', artist: 'Artist D', album: 'Album WAV', duration: 150, format: 'WAV', codec: 'WAV' },
    { path: '/Library/Local/ds1.dsf', title: 'DSD Track', artist: 'Artist E', album: 'Album DSD', duration: 200, format: 'DSF', codec: 'DSF' },
    { path: '/Library/Local/m1.m4a', title: 'M4A Aac', artist: 'Artist F', album: 'Album M4A', duration: 190, format: 'AAC', codec: 'AAC' },
    { path: '/Library/Local/m2.m4a', title: 'M4A Alac', artist: 'Artist G', album: 'Album ALAC', duration: 200, format: 'ALAC', codec: 'ALAC' },
    { path: '/Library/Local/fallback.flac', title: 'Không Album', artist: 'Ca Sĩ', album: '', duration: 210, format: 'FLAC', codec: 'FLAC' },
    { path: '/Library/Local/album-only.flac', title: 'Chỉ Album', artist: '', album: 'Album Khác', duration: 170, format: 'FLAC', codec: 'FLAC' },
  ];
  const files = localTracks.map((t, i) => ({ path: t.path, size: 500000 + i }));
  const { page, context, errors } = await openPage({ files, playlists: [{ guid: 'main', name: 'Main', tracks: localTracks }] });
  await resetLocalMatch(page);
  const res = await page.evaluate(async () => {
    const lm = window.__amvLocalMatch;
    const r = async (s) => {
      const hit = await lm.resolve(Object.assign({ url: 'https://example.org/stream/x.mp3', title: '', artist: '', album: '', duration: 0 }, s));
      return hit ? { path: hit.path, tier: hit.tier, lossless: hit.lossless, albumMatch: hit.albumMatch, fallbackArtist: hit.fallbackArtist, durationDiff: hit.durationDiff } : null;
    };
    return {
      exactAlbum: await r({ title: 'Đường Về', artist: 'Nghệ Sĩ A', album: 'Album Thử', duration: 202.5, lossless: true }),
      durEdge: await r({ title: 'Đường Về', artist: 'Nghệ Sĩ A', album: 'Album Thử', duration: 203, lossless: true }),
      durReject: await r({ title: 'Đường Về', artist: 'Nghệ Sĩ A', album: 'Album Thử', duration: 204, lossless: true }),
      fallbackLocalAlbumMissing: await r({ title: 'Không Album', artist: 'Ca Sĩ', album: '', duration: 210, lossless: true }),
      fallbackOnlineAlbumOnly: await r({ title: 'Không Album', artist: 'Ca Sĩ', album: 'Some Album', duration: 210, lossless: true }),
      fallbackOnlineAlbumMissing: await r({ title: 'Đường Về', artist: 'Nghệ Sĩ A', album: '', duration: 200, lossless: true }),
      albumMismatchNoFallback: await r({ title: 'Đường Về', artist: 'Nghệ Sĩ A', album: 'Album Khác', duration: 200, lossless: true }),
      losslessRejectMp3: await r({ title: 'Chỉ Có MP3', artist: 'Artist B', album: 'Album Lossy', duration: 180, lossless: true }),
      lossyAllowMp3: await r({ title: 'Chỉ Có MP3', artist: 'Artist B', album: 'Album Lossy', duration: 180, lossless: false }),
      losslessWav: await r({ title: 'Lossless Wav', artist: 'Artist D', album: 'Album WAV', duration: 150, lossless: true }),
      losslessDsd: await r({ title: 'DSD Track', artist: 'Artist E', album: 'Album DSD', duration: 200, lossless: true }),
      lossyPreferFlac: await r({ title: 'Chung Tên', artist: 'Artist C', album: 'Album Chung', duration: 240, lossless: false }),
      m4aAacRejectedForFlac: await r({ title: 'M4A Aac', artist: 'Artist F', album: 'Album M4A', duration: 190, lossless: true }),
      m4aAlacAcceptedForFlac: await r({ title: 'M4A Alac', artist: 'Artist G', album: 'Album ALAC', duration: 200, lossless: true }),
    };
  });
  ok(res.exactAlbum && res.exactAlbum.tier === 'metadata' && res.exactAlbum.path === '/Library/Local/d1.flac' && res.exactAlbum.albumMatch === true, 'Tier 2 (title, album) + Vietnamese diacritics/track-number normalization', JSON.stringify(res.exactAlbum));
  ok(res.durEdge && res.durEdge.path === '/Library/Local/d1.flac', 'Tier 2 duration tolerance accepts exactly 3s difference', JSON.stringify(res.durEdge));
  ok(res.durReject === null, 'Tier 2 duration tolerance rejects > 3s difference');
  ok(res.fallbackLocalAlbumMissing && res.fallbackLocalAlbumMissing.path === '/Library/Local/fallback.flac' && res.fallbackLocalAlbumMissing.fallbackArtist === true, 'Tier 2 fallback (title, artist) when online/local album is missing', JSON.stringify(res.fallbackLocalAlbumMissing));
  ok(res.fallbackOnlineAlbumOnly && res.fallbackOnlineAlbumOnly.path === '/Library/Local/fallback.flac', 'Tier 2 fallback (title, artist) when online album missing but local has album', JSON.stringify(res.fallbackOnlineAlbumOnly));
  ok(res.fallbackOnlineAlbumMissing && res.fallbackOnlineAlbumMissing.path === '/Library/Local/d1.flac', 'Tier 2 fallback (title, artist) when online album missing', JSON.stringify(res.fallbackOnlineAlbumMissing));
  ok(res.albumMismatchNoFallback === null, 'Tier 2 primary album mismatch does not fall back to artist when both albums present');
  ok(res.losslessRejectMp3 === null, 'quality guard Tier 2: Lossless online track MUST NOT match local MP3');
  ok(res.lossyAllowMp3 && res.lossyAllowMp3.path === '/Library/Local/d2.mp3', 'quality guard Tier 2: Lossy online track can match local MP3', JSON.stringify(res.lossyAllowMp3));
  ok(res.losslessWav && res.losslessWav.path === '/Library/Local/w1.wav', 'quality guard Tier 2: Lossless online track matches local WAV', JSON.stringify(res.losslessWav));
  ok(res.losslessDsd && res.losslessDsd.path === '/Library/Local/ds1.dsf', 'quality guard Tier 2: Lossless online track matches local DSD', JSON.stringify(res.losslessDsd));
  ok(res.lossyPreferFlac && res.lossyPreferFlac.path === '/Library/Local/f1.flac', 'quality guard Tier 2: Lossy online track prefers local FLAC over MP3', JSON.stringify(res.lossyPreferFlac));
  ok(res.m4aAacRejectedForFlac === null, 'quality guard Tier 2: m4a/AAC is treated lossy and rejected for Lossless request');
  ok(res.m4aAlacAcceptedForFlac && res.m4aAlacAcceptedForFlac.path === '/Library/Local/m2.m4a', 'quality guard Tier 2: m4a with ALAC format is accepted as lossless', JSON.stringify(res.m4aAlacAcceptedForFlac));
  ok(errors.length === 0, 'section 3: no page errors', errors.join('; '));
  await context.close();
}

// ======================= 4. E2E: Archive.org play + prefetch skip =======================
{
  const localPath = '/Library/Local/archive-local.flac';
  const cfg = {
    files: [{ path: localPath, size: 6000000 }, { path: '/Library/Local/archive-prefetch.flac', size: 6000000 }],
    playlists: [{
      guid: 'main', name: 'Main', tracks: [
        { path: localPath, title: 'Track E2E', artist: 'Artist E2E', album: 'Album E2E', duration: 200, format: 'FLAC', codec: 'FLAC' },
        { path: '/Library/Local/archive-prefetch.flac', title: 'Prefetch Track', artist: 'Artist E2E', album: 'Album E2E', duration: 210, format: 'FLAC', codec: 'FLAC' },
      ],
    }],
  };
  const { page, host, context, errors } = await openPage(cfg);
  await resetLocalMatch(page);
  const ID = 'lm-arc-e2e';
  const flacUrl = `https://archive.org/download/${ID}/01-track.flac`;
  const mp3Url = `https://archive.org/download/${ID}/01-track.mp3`;
  await page.evaluate(({ ID }) => {
    window.__amvNb65.register({ id: ID, files: [
      { name: '01-track.flac', format: 'Flac', size: 30000000 },
      { name: '01-track.mp3', format: 'VBR MP3', size: 6000000 },
    ] });
  }, { ID });
  const item = { url: flacUrl, name: '01-track.flac', title: 'Track E2E', artist: 'Artist E2E', album: 'Album E2E', duration: 200, size: 30000000, identifier: ID, lossless: true };
  await page.evaluate(async (item) => {
    window.__amvNb65.setQueue([item], 0, 'E2E');
    await window.__amvQueue.play(0);
  }, item);
  await sleep(700);
  const play = await page.evaluate((url) => ({
    played: window.__amvNb65 ? null : null,
    np: (window.__amvLocalMatch ? null : null),
    status: window.__amvSyncStatus.get({ url }),
  }), flacUrl);
  const playedPaths = host.played.map((p) => p.path);
  ok(playedPaths.includes(localPath), 'E2E Archive play uses verified local file directly', JSON.stringify(playedPaths));
  ok(!host.downloads.includes(flacUrl) && !host.downloads.includes(mp3Url), 'E2E Archive play skips remote download/prefetch of matched track', JSON.stringify(host.downloads));
  ok(play.status && play.status.state === 'cached' && play.status.localPath === localPath, 'E2E Archive syncStatus reflects cached local path', JSON.stringify(play.status));

  // prefetch skip
  host.downloads.length = 0;
  await page.evaluate(async ({ ID }) => {
    await window.__amvNb65.browse({
      id: ID + '-browse', title: 'Album E2E', creator: 'Artist E2E',
      tracks: [{ url: `https://archive.org/download/${ID}-browse/01-prefetch.flac`, name: '01-prefetch.flac', title: 'Prefetch Track', artist: 'Artist E2E', album: 'Album E2E', duration: 210, size: 6000000, fmt: 'FLAC', lossless: true, names: ['01-prefetch.flac', '01-prefetch.mp3'] }],
    });
  }, { ID });
  await sleep(700);
  ok(!host.downloads.some((u) => u.includes('-browse')), 'E2E Archive browse prefetch skips downloading locally matched track', JSON.stringify(host.downloads));
  ok(errors.length === 0, 'section 4: no page errors', errors.join('; '));
  await context.close();
}

// ======================= 5. E2E: Downcode download skip + saved map + status pill =======================
{
  const dcLocal = '/Library/Local/dc-local.flac';
  const pillLocal = '/Library/Local/pill-track.flac';
  const downcodeScanPath = '~/Music/Downcode/Album A/02 - Track.flac';
  const savedMapPath = '~/Music/Downcode/Saved Album/saved.flac';
  const cfg = {
    files: [
      { path: dcLocal, size: 8000000 },
      { path: pillLocal, size: 4200000 },
      { path: downcodeScanPath, size: 123456 },
      { path: savedMapPath, size: 900000 },
    ],
    playlists: [{
      guid: 'main', name: 'Main', tracks: [
        { path: dcLocal, title: 'DC Track E2E', artist: 'A', album: 'Downcode E2E', duration: 200, format: 'FLAC', codec: 'FLAC' },
        { path: pillLocal, title: 'Pill Track', artist: 'P', album: 'Pill Album', duration: 180, format: 'FLAC', codec: 'FLAC' },
      ],
    }],
    dcResolve: {
      ok: true, kind: 'gdrive', norm: '1111-2222',
      link: 'https://drive.google.com/file/d/pill-album/view',
      host: 'drive.google.com', gdriveType: 'file', gdriveId: 'pill-album', note: 'Pill Album.zip',
    },
    dcList: {
      ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: 'pill-album', title: 'Pill Album', total: 1,
      nodes: [{ t: 0, id: 'pill1', h: 'pill1', name: '01 - Pill Track.flac', path: 'Pill Album/01 - Pill Track.flac', size: 4200000, gdrive: { mode: 'file', id: 'pill1' } }],
    },
  };
  const { page, host, context, errors } = await openPage(cfg);
  await resetLocalMatch(page);

  const dcRes = await page.evaluate(async ({ dcLocal, downcodeScanPath, savedMapPath }) => {
    const lm = window.__amvLocalMatch;
    const alb1 = { title: 'Downcode E2E', source: 'gdrive', xh: 'gdrive-abc', gdriveId: 'abc' };
    const it1 = {
      kind: 'track', h: 't1', key: '', id: 'f1', name: '01 - Track.flac', path: 'Album/01 - Track.flac',
      title: 'DC Track E2E', size: 8000000, ext: 'flac', fmt: 'FLAC',
      gdrive: { mode: 'file', id: 'f1' }, source: 'gdrive',
      localPath: '/tmp/amv-downcode-cache/gdrive-abc/01 - Track.flac', state: 'idle', progress: 0, err: '',
    };
    const cp1 = await window.__amvNb65.dcDownload(alb1, it1);
    const state1 = { cp: cp1, state: it1.state, localPath: it1.localPath };

    const alb2 = { title: 'Other Album', source: 'gdrive', xh: 'gdrive-y', gdriveId: 'y' };
    const it2 = {
      kind: 'track', h: 't2', key: '', id: 'f2', name: '02 - Track.flac', path: 'X/02 - Track.flac',
      title: 'Completely Different', size: 123456, ext: 'flac', fmt: 'FLAC',
      gdrive: { mode: 'file', id: 'f2' }, source: 'gdrive',
      localPath: '/tmp/amv-downcode-cache/gdrive-y/02 - Track.flac', state: 'idle', progress: 0, err: '',
    };
    const cp2 = await window.__amvNb65.dcDownload(alb2, it2);
    const state2 = { cp: cp2, state: it2.state, localPath: it2.localPath };

    // Source-map based Downcode match (G-Drive fileId -> local file)
    const okMap = await lm.recordSource({ source: 'gdrive', gdrive: { mode: 'file', id: 'gd-map-1' }, name: 'mapped.flac' }, dcLocal);
    const alb3 = { title: 'Map Album', source: 'gdrive', xh: 'gdrive-m', gdriveId: 'm' };
    const it3 = {
      kind: 'track', h: 't3', key: '', id: 'gd-map-1', name: 'mapped.flac', path: 'M/mapped.flac',
      title: 'Mapped Unique Title', size: 999999, ext: 'flac', fmt: 'FLAC',
      gdrive: { mode: 'file', id: 'gd-map-1' }, source: 'gdrive',
      localPath: '/tmp/amv-downcode-cache/gdrive-m/mapped.flac', state: 'idle', progress: 0, err: '',
    };
    const cp3 = await window.__amvNb65.dcDownload(alb3, it3);
    const state3 = { cp: cp3, state: it3.state, mapHit: okMap };

    // Saved-to-~/Music/Downcode updates map (transfer.it key)
    const savedTrack = {
      kind: 'track', h: 'handle9', key: '', id: 'tr9', name: 'orig.flac', path: 'Orig/orig.flac',
      title: 'Saved Track', size: 900000, ext: 'flac', fmt: 'FLAC', source: 'transfer',
      localPath: '/tmp/amv-downcode-cache/trCode/handle9/orig.flac', state: 'idle',
    };
    const saved = await lm.recordDowncodeSaved({ title: 'Saved Album', source: 'transfer', xh: 'trCode' }, 'Saved Album', [{ track: savedTrack, fileName: 'saved.flac' }]);
    const raw = JSON.parse(localStorage.getItem(lm.SOURCE_MAP_KEY) || '{}');
    return { state1, state2, state3, saved, savedKey: raw['transferit:trCode/handle9'] };
  }, { dcLocal, downcodeScanPath, savedMapPath });

  ok(dcRes.state1.cp === dcLocal && dcRes.state1.state === 'ready' && dcRes.state1.localPath === dcLocal, 'E2E Downcode download uses local playlist match (Tier 2) and marks ready', JSON.stringify(dcRes.state1));
  ok(dcRes.state2.cp === downcodeScanPath && dcRes.state2.state === 'ready', 'E2E Downcode download uses ~/Music/Downcode filename+size match (Tier 1)', JSON.stringify(dcRes.state2));
  ok(dcRes.state3.cp === dcLocal && dcRes.state3.mapHit, 'E2E Downcode download uses source map gdrive:<fileId> match and marks ready', JSON.stringify(dcRes.state3));
  ok(dcRes.saved && dcRes.saved.includes(savedMapPath) && dcRes.savedKey && dcRes.savedKey.path === savedMapPath && dcRes.savedKey.size === 900000, 'saving to ~/Music/Downcode records Tier 1 map entry', JSON.stringify(dcRes.savedKey));
  ok(host.downloads.length === 0, 'E2E Downcode downloads skip all remote spawns on local matches', JSON.stringify(host.downloads));
  await context.close();

  // Downcode UI (fresh page): row status pill + checkmark become ready after local-match hydration
  const uiRun = await openPage(cfg);
  const uiPage = uiRun.page;
  await resetLocalMatch(uiPage);
  await uiPage.evaluate(() => {
    const seg = document.querySelector('#sideTabs .seg[data-tab="dc"]');
    if (seg) seg.click();
  });
  await uiPage.waitForTimeout(120);
  await uiPage.fill('#dcCode', '1111-2222');
  await uiPage.click('#dcSubmit');
  let rowReady = false;
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    rowReady = await uiPage.evaluate(() => {
      const iv = document.getElementById('dcItemView');
      if (!iv || !iv.classList.contains('show')) return false;
      const row = document.querySelector('#dcTracks .dcTrk');
      return !!(row && row.querySelector('.ln') && row.querySelector('.ln').textContent.trim() === '✓');
    });
    if (rowReady) break;
  }
  const ui = await uiPage.evaluate(() => {
    const row = document.querySelector('#dcTracks .dcTrk');
    const pill = row ? row.querySelector('.iaFmt') : null;
    return {
      row: !!row,
      ln: row && row.querySelector('.ln') ? row.querySelector('.ln').textContent.trim() : '',
      readyCls: !!(pill && pill.classList.contains('buf-ready')),
      label: pill && pill.querySelector('.iaFmtLbl') ? pill.querySelector('.iaFmtLbl').textContent : '',
      title: row && row.querySelector('.tt') ? row.querySelector('.tt').textContent : '',
    };
  });
  ok(ui.row && ui.ln === '✓', 'Downcode view track row shows ready checkmark for local match', JSON.stringify(ui));
  ok(ui.readyCls && ui.label === 'FLAC', 'Downcode view status pill reflects ready/cached state', JSON.stringify(ui));
  ok(!uiRun.host.downloads.some((d) => /^(get|gdget):/.test(d)), 'Downcode UI local match triggers no network download', JSON.stringify(uiRun.host.downloads));
  ok(uiRun.errors.length === 0, 'section 5 UI: no page errors', uiRun.errors.join('; '));
  await uiRun.context.close();
  ok(errors.length === 0, 'section 5: no page errors', errors.join('; '));
}

await browser.close();
srv.close();
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
