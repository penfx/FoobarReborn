#!/usr/bin/env node
// Music cache settings: default root, quota, LRU, migrate, move, UI.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const html = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m, d); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GB = 1024 * 1024 * 1024;

function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const vfs = window.__vfs = window.__vfs || {};
  const dirs = window.__dirs = window.__dirs || { '/Users/test': true, '/Users/test/cache': true };
  const mk = (i) => ({ path: '/m/t' + i + '.flac', absolutePath: '/m/t' + i + '.flac', subsong: 0, title: 'Track ' + i, artist: 'Artist', album: 'Album', duration: 200 });
  const M = window.__m = { tracks: [1, 2, 3].map(mk), cur: 0, st: 'stopped', calls: [], playlists: null };
  M.playlists = [{ guid: 'g1', name: 'Main', tracks: M.tracks.slice() }];
  const L = {};
  const fire = (ev, a) => (L[ev] || []).forEach((f) => f(a));
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const parent = (p) => { const n = norm(p); const i = n.lastIndexOf('/'); return i > 0 ? n.slice(0, i) : '/'; };
  const ensureDir = (p) => { let cur = norm(p); while (cur && cur !== '/') { dirs[cur] = true; cur = parent(cur); } };
  window.fb2k = {
    async invoke(m, p = {}) {
      M.calls.push({ m, p });
      const done = { success: true };
      const path = String(p.path || '');
      if (m === 'file.getInfo') {
        if (path === '%profile%' || path === '%profile%/') return { success: true, exists: true, path: '/Users/test', isDirectory: true };
        const n = norm(path);
        if (window.__missingRoot && (n === window.__missingRoot || n.indexOf(window.__missingRoot + '/') === 0)) {
          return { success: true, exists: false, size: 0 };
        }
        if (vfs[n] != null) return { success: true, exists: true, path: n, size: vfs[n].size || String(vfs[n].content || '').length, modified: vfs[n].modified || Date.now(), isDirectory: false };
        if (dirs[n]) return { success: true, exists: true, path: n, isDirectory: true, size: 0 };
        return { success: true, exists: false, size: 0 };
      }
      if (m === 'file.exists') {
        const n = norm(path);
        return { success: true, exists: vfs[n] != null || !!dirs[n] };
      }
      if (m === 'file.mkdir') { ensureDir(path); return done; }
      if (m === 'file.write') {
        if (window.__writeFail) return { success: false, error: 'write failed' };
        const n = norm(path);
        ensureDir(parent(n));
        vfs[n] = { content: String(p.content || ''), size: String(p.content || '').length, modified: Date.now() };
        return done;
      }
      if (m === 'file.delete') {
        const n = norm(path);
        delete vfs[n];
        delete dirs[n];
        return done;
      }
      if (m === 'file.list') {
        const n = norm(path);
        const files = [];
        const directories = [];
        for (const k of Object.keys(vfs)) {
          if (parent(k) === n) files.push(k.split('/').pop());
        }
        for (const k of Object.keys(dirs)) {
          if (k !== n && parent(k) === n) directories.push(k.split('/').pop());
        }
        // Live file.list returns bare names. Sizes come from file.getInfo.
        return { success: true, files, directories, items: files.slice() };
      }
      if (m === 'file.read') {
        const n = norm(path);
        if (vfs[n] == null) return { success: false, error: 'missing' };
        return { success: true, content: vfs[n].content || '' };
      }
      if (m === 'shell.spawn') {
        const exe = String(p.executable || '');
        const args = p.args || [];
        if (exe === '/bin/df' || (args[0] === '-kP')) {
          // Live shell.spawn reports exit only. It does not return stdout.
          return { success: true, exitCode: 0, exited: true, processId: 1 };
        }
        if (exe === '/bin/sh' && args[0] === '-c' && /df -kP/.test(String(args[1] || ''))) {
          const out = String(args[args.length - 1] || '');
          const text = 'Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/disk 100000000 1 ' + String(window.__freeKb || 50000000) + ' 1% /\n';
          const n = norm(out);
          ensureDir(parent(n));
          vfs[n] = { content: text, size: text.length, modified: Date.now() };
          return { success: true, exitCode: 0, exited: true, processId: 1 };
        }
        if (args.some((a) => /pick-folder|pick-dir|amv-cache-pick|FolderBrowserDialog/.test(String(a)))) {
          const out = args.find((a) => /\.json$/i.test(String(a))) || '';
          const payload = window.__pickCancel
            ? { ok: true, cancelled: true, paths: [], folder: '' }
            : { ok: true, cancelled: false, folder: window.__pickFolder || '', paths: window.__pickFolder ? [window.__pickFolder] : [] };
          if (out) {
            const n = norm(out);
            ensureDir(parent(n));
            vfs[n] = { content: JSON.stringify(payload), size: JSON.stringify(payload).length, modified: Date.now() };
          }
          return { success: true, stdout: 'ok', exitCode: 0 };
        }
        if (/python/i.test(exe) && args.some((a) => /amv-music-cache-move\.py$/.test(String(a)))) {
          if (window.__moveFail) return { success: false, error: 'move failed', exitCode: 1 };
          const src = args[args.length - 2];
          const dst = args[args.length - 1];
          const sn = norm(src), dn = norm(dst);
          ensureDir(dn);
          for (const k of Object.keys(vfs)) {
            if (k === sn || k.indexOf(sn + '/') === 0) {
              const nk = dn + k.slice(sn.length);
              vfs[nk] = vfs[k];
              delete vfs[k];
            }
          }
          for (const k of Object.keys(dirs)) {
            if (k === sn || k.indexOf(sn + '/') === 0) {
              dirs[dn + k.slice(sn.length)] = true;
              delete dirs[k];
            }
          }
          return { success: true, stdout: 'ok', exitCode: 0 };
        }
        return { success: false, error: 'spawn blocked in test' };
      }
      if (m === 'playback.getState') return { success: true, state: M.st };
      if (m === 'playback.getCurrentTrack') return { success: true, found: false };
      if (m === 'playback.getCurrentTrackIndex') return { success: true, found: false };
      if (m === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (m === 'playback.getPlaybackOrder') return { success: true, orderName: 'default', orderIndex: 0 };
      if (m === 'playlist.getAll') return { success: true, playlists: M.playlists.map((pl) => ({ guid: pl.guid, name: pl.name, trackCount: pl.tracks.length })) };
      if (m === 'playlist.getActive') return { success: true, guid: 'g1' };
      if (m === 'playlist.getTracks') {
        const pl = M.playlists.find((x) => x.guid === p.playlistGuid) || M.playlists[0];
        return { success: true, tracks: pl.tracks.slice(), total: pl.tracks.length };
      }
      if (m === 'playlist.addPaths' || m === 'playlist.addPathsSequential') {
        const pl = M.playlists.find((x) => x.guid === p.playlistGuid) || M.playlists[0];
        const paths = p.paths || [];
        for (const path of paths) pl.tracks.push({ path, absolutePath: path, title: path });
        return { success: true, addedCount: paths.length };
      }
      if (m === 'playlist.reorder') {
        const pl = M.playlists.find((x) => x.guid === p.playlistGuid) || M.playlists[0];
        const order = p.newOrder || [];
        pl.tracks = order.map((i) => pl.tracks[i]).filter(Boolean);
        return done;
      }
      if (m === 'playlist.removeTracks') {
        const pl = M.playlists.find((x) => x.guid === p.playlistGuid) || M.playlists[0];
        const drop = new Set((p.items || []).map((i) => Number(i)));
        pl.tracks = pl.tracks.filter((_, i) => !drop.has(i));
        return done;
      }
      if (m === 'titleformat.eval') return { success: true, result: '' };
      if (m === 'queue.get') return { success: true, count: 0, items: [] };
      return done;
    },
    on(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
  };
}

const srv = createServer((q, r) => {
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  r.end(html);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + srv.address().port + '/';
const exe = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: exe, headless: true });

async function open(seed) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(mockInit);
  if (seed) await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__amvMusicCache && window.__amvMusicCache.ready, { timeout: 8000 }).catch(() => {});
  try { await page.evaluate(() => window.__amvMusicCache && window.__amvMusicCache.ready()); } catch (e) {}
  await sleep(200);
  return page;
}

{
  const page = await open();
  const snap = await page.evaluate(() => ({
    has: !!window.__amvMusicCache,
    root: window.__amvMusicCache && window.__amvMusicCache.root(),
    buf: window.__amvMusicCache && window.__amvMusicCache.bufDir(),
    dc: window.__amvMusicCache && window.__amvMusicCache.dcDir(),
    limit: window.__amvMusicCache && window.__amvMusicCache.limitBytes(),
  }));
  ok(String(snap.root || '').replace(/\\/g, '/').endsWith('/cache/amv-music-cache'), 'default root', JSON.stringify(snap));
  ok(String(snap.buf || '').replace(/\\/g, '/').endsWith('/cache/amv-music-cache/buffer'), 'default buffer dir', JSON.stringify(snap));
  ok(String(snap.dc || '').replace(/\\/g, '/').endsWith('/cache/amv-music-cache/downcode'), 'default downcode dir', JSON.stringify(snap));
  ok(snap.limit === 10 * GB, 'default limit 10 GB', String(snap.limit));
  await page.context().close();
}

{
  const page = await open();
  const minOk = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.validateLimitGb(0.5); } catch (e) { return { err: String(e && e.message || e) }; }
  });
  ok(minOk && minOk.ok === false, 'reject < 1 GB', JSON.stringify(minOk));
  const tenOk = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.validateLimitGb(10); } catch (e) { return { err: String(e && e.message || e) }; }
  });
  ok(tenOk && tenOk.ok === true, 'accept 10 GB under cap', JSON.stringify(tenOk));
  await page.evaluate(() => { window.__freeKb = 100 * 1024; });
  const overOk = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.validateLimitGb(10); } catch (e) { return { err: String(e && e.message || e) }; }
  });
  ok(overOk && overOk.ok === false, 'reject limit over cap', JSON.stringify(overOk));
  await page.context().close();
}

{
  const page = await open();
  await page.evaluate((gb) => {
    const vfs = window.__vfs;
    const dirs = window.__dirs;
    const buf = window.__amvMusicCache.bufDir();
    const dc = window.__amvMusicCache.dcDir();
    const album = dc.replace(/\\/g, '/') + '/album';
    dirs[album] = true;
    const now = Date.now();
    vfs[buf.replace(/\\/g, '/') + '/old.flac'] = { content: '', size: 6 * gb, modified: now - 20000 };
    vfs[album + '/a.flac'] = { content: '', size: 5 * gb, modified: now - 10000 };
  }, GB);
  const usage = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.usage(); } catch (e) { return { err: String(e && e.message || e) }; }
  });
  ok(usage && usage.bytes === 11 * GB, 'usage sums buffer and downcode', JSON.stringify(usage && usage.bytes));
  const ev = await page.evaluate(async (gb) => {
    try {
      await window.__amvMusicCache.setLimitBytes(10 * gb);
      const playingPath = window.__amvMusicCache.bufDir() + '/old.flac';
      return await window.__amvMusicCache.evict({ playingPath });
    } catch (e) { return { err: String(e && e.message || e), deleted: [] }; }
  }, GB);
  ok(Array.isArray(ev && ev.deleted) && ev.deleted.every((p) => !/old\.flac$/.test(p)), 'does not delete playing file', JSON.stringify(ev));
  const left = await page.evaluate(() => {
    const vfs = window.__vfs;
    const buf = String(window.__amvMusicCache.bufDir()).replace(/\\/g, '/');
    const dc = String(window.__amvMusicCache.dcDir()).replace(/\\/g, '/');
    return {
      old: !!vfs[buf + '/old.flac'],
      down: !!vfs[dc + '/album/a.flac'],
    };
  });
  ok(left.old === true, 'playing buffer file kept', JSON.stringify(left));
  ok(left.down === false, 'older-or-unprotected downcode file deleted', JSON.stringify(left));
  await page.context().close();
}

{
  const page = await open();
  const paths = await page.evaluate(async () => {
    try { await window.__amvMusicCache.ready(); } catch (e) {}
    const api = window.__amvMusicCache || {};
    return {
      buf: typeof api.cachePathFor === 'function' ? api.cachePathFor('https://archive.org/download/x/a.flac') : '',
      dc: typeof api.dcRoot === 'function' ? api.dcRoot() : '',
      isBuf: typeof api.isBufPath === 'function' ? api.isBufPath(api.bufDir() + '/abcd.flac') : false,
      oldBuf: typeof api.isBufPath === 'function' ? api.isBufPath('/tmp/amv-buffer-cache/abcd.flac') : false,
    };
  });
  ok(/amv-music-cache[\\/]buffer[\\/]/.test(paths.buf), 'buffer writes under new root', paths.buf);
  ok(/amv-music-cache[\\/]downcode$/.test(String(paths.dc).replace(/\\/g, '/')), 'downcode root moved', paths.dc);
  ok(paths.isBuf === true, 'isBufPath accepts new buffer dir');
  ok(paths.oldBuf === true, 'isBufPath still accepts legacy temp buffer');
  await page.context().close();
}

{
  const page = await open();
  const kinds = await page.evaluate(() => {
    const root = String(window.__amvMusicCache.root() || '').replace(/\\/g, '/');
    const classify = window.__amvPlaylist && window.__amvPlaylist.classifyTrackSource;
    const L = window.__amvLibraryBrowseLogic;
    const bufRow = L && L.makeRow ? L.makeRow({
      path: root + '/buffer/abcd1234abcd1234.flac',
      absolutePath: root + '/buffer/abcd1234abcd1234.flac',
      title: 'abcd1234abcd1234.flac',
      artist: 'buffer',
      album: 'amv-music-cache',
    }, 0, { guid: 'g', name: 'P' }) : null;
    return {
      archive: classify ? classify({ path: root + '/buffer/abcd.flac' }) : '',
      down: classify ? classify({ path: root + '/downcode/xh/01.flac' }) : '',
      album: L && L.albumLabel ? L.albumLabel({ album: 'amv-music-cache', _folder: 'buffer' }) : '',
      rowAlbum: bufRow ? bufRow.album : '',
      unknown: window.__amvLang && window.__amvLang.t ? window.__amvLang.t('browse.unknownAlbum') : '',
    };
  });
  ok(kinds.archive === 'archive', 'classify new buffer path as archive', JSON.stringify(kinds));
  ok(kinds.down === 'downcode', 'classify new downcode path as downcode', JSON.stringify(kinds));
  ok(kinds.album === kinds.unknown, 'browse rejects amv-music-cache album label', JSON.stringify(kinds));
  ok(!/amv-music-cache|^buffer$/i.test(String(kinds.rowAlbum || '')), 'browse row does not use cache folder as album', JSON.stringify(kinds));
  await page.context().close();
}

function seedLegacy() {
  const dirs = window.__dirs;
  const vfs = window.__vfs;
  dirs['/tmp'] = true;
  dirs['/tmp/amv-buffer-cache'] = true;
  dirs['/tmp/amv-downcode-cache'] = true;
  dirs['/tmp/amv-downcode-cache/xh'] = true;
  vfs['/tmp/amv-buffer-cache/aa.flac'] = { content: 'a', size: 1, modified: Date.now() };
  vfs['/tmp/amv-downcode-cache/xh/01.flac'] = { content: 'b', size: 1, modified: Date.now() };
  window.__m.playlists[0].tracks = [
    { path: '/tmp/amv-buffer-cache/aa.flac', absolutePath: '/tmp/amv-buffer-cache/aa.flac', title: 'A', artist: 'A', album: 'A', duration: 1 },
    { path: '/tmp/amv-downcode-cache/xh/01.flac', absolutePath: '/tmp/amv-downcode-cache/xh/01.flac', title: 'B', artist: 'B', album: 'B', duration: 1 },
  ];
  window.__m.tracks = window.__m.playlists[0].tracks;
}

{
  const page = await open(seedLegacy);
  const snap = await page.evaluate(() => ({
    movedBuf: !!window.__vfs['/Users/test/cache/amv-music-cache/buffer/aa.flac'],
    oldBuf: !!window.__vfs['/tmp/amv-buffer-cache/aa.flac'],
    movedDc: !!window.__vfs['/Users/test/cache/amv-music-cache/downcode/xh/01.flac'],
    oldDc: !!window.__vfs['/tmp/amv-downcode-cache/xh/01.flac'],
    playlistPaths: (window.__m.playlists[0].tracks || []).map((t) => t.path),
  }));
  ok(snap.movedBuf, 'legacy buffer moved', JSON.stringify(snap));
  ok(!snap.oldBuf, 'legacy buffer removed', JSON.stringify(snap));
  ok(snap.movedDc, 'legacy downcode moved', JSON.stringify(snap));
  ok(!snap.oldDc, 'legacy downcode removed', JSON.stringify(snap));
  ok(snap.playlistPaths.every((p) => !/\/tmp\/amv-/.test(p)), 'playlist paths rewritten', JSON.stringify(snap.playlistPaths));
  await page.context().close();
}

{
  const page = await open(() => {
    const dirs = window.__dirs;
    const vfs = window.__vfs;
    dirs['/tmp'] = true;
    dirs['/tmp/amv-buffer-cache'] = true;
    dirs['/tmp/amv-downcode-cache'] = true;
    dirs['/tmp/amv-downcode-cache/xh'] = true;
    vfs['/tmp/amv-buffer-cache/aa.flac'] = { content: 'a', size: 1, modified: Date.now() };
    vfs['/tmp/amv-downcode-cache/xh/01.flac'] = { content: 'b', size: 1, modified: Date.now() };
    window.__moveFail = true;
  });
  const snap = await page.evaluate(() => ({
    oldBuf: !!window.__vfs['/tmp/amv-buffer-cache/aa.flac'],
    movedBuf: !!window.__vfs['/Users/test/cache/amv-music-cache/buffer/aa.flac'],
  }));
  ok(snap.oldBuf === true && snap.movedBuf === false, 'failed migrate keeps legacy files', JSON.stringify(snap));
  await page.context().close();
}

{
  const page = await open();
  await page.evaluate(() => {
    const buf = String(window.__amvMusicCache.bufDir()).replace(/\\/g, '/');
    window.__vfs[buf + '/keep.flac'] = { content: 'k', size: 4, modified: Date.now() };
    window.__dirs['/Volumes'] = true;
    window.__dirs['/Volumes/Music'] = true;
    window.__m.playlists[0].tracks = [{ path: buf + '/keep.flac', absolutePath: buf + '/keep.flac', title: 'Keep' }];
  });
  const moved = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.moveRoot('/Volumes/Music/amv-music-cache'); }
    catch (e) { return { err: String(e && e.message || e) }; }
  });
  const snap = await page.evaluate(() => ({
    root: window.__amvMusicCache.root(),
    newFile: !!window.__vfs['/Volumes/Music/amv-music-cache/buffer/keep.flac'],
    oldFile: !!window.__vfs['/Users/test/cache/amv-music-cache/buffer/keep.flac'],
    oldRoot: !!window.__dirs['/Users/test/cache/amv-music-cache'],
    saved: localStorage.getItem('amv.musicCache.v1'),
    playlist: (window.__m.playlists[0].tracks[0] || {}).path || '',
  }));
  ok(moved && moved.ok === true, 'moveRoot succeeds', JSON.stringify(moved));
  ok(/\/Volumes\/Music\/amv-music-cache$/.test(String(snap.root || '').replace(/\\/g, '/')), 'moveRoot updates root', JSON.stringify(snap));
  ok(snap.newFile === true, 'moveRoot moves files', JSON.stringify(snap));
  ok(snap.oldFile === false, 'moveRoot removes old files', JSON.stringify(snap));
  ok(/\/Volumes\/Music\/amv-music-cache\/buffer\/keep\.flac$/.test(String(snap.playlist || '').replace(/\\/g, '/')), 'moveRoot rewrites playlist path', JSON.stringify(snap));
  await page.context().close();
}

{
  const page = await open();
  const same = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.moveRoot(window.__amvMusicCache.root()); }
    catch (e) { return { err: String(e && e.message || e) }; }
  });
  ok(same && same.ok === false && same.errorKey === 'cache.sameRoot', 'moveRoot rejects same root', JSON.stringify(same));
  await page.evaluate(() => { window.__freeKb = 100 * 1024; });
  const low = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.moveRoot('/Volumes/Music/amv-music-cache'); }
    catch (e) { return { err: String(e && e.message || e) }; }
  });
  ok(low && low.ok === false && low.errorKey === 'cache.freeLow', 'moveRoot rejects low free space', JSON.stringify(low));
  await page.context().close();
}

{
  const page = await open();
  await page.evaluate(() => {
    const buf = String(window.__amvMusicCache.bufDir()).replace(/\\/g, '/');
    window.__vfs[buf + '/keep.flac'] = { content: 'k', size: 4, modified: Date.now() };
    window.__writeFail = true;
  });
  const fail = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.moveRoot('/Volumes/Other/amv-music-cache'); }
    catch (e) { return { err: String(e && e.message || e) }; }
  });
  const snap = await page.evaluate(() => ({
    root: window.__amvMusicCache.root(),
    oldFile: !!window.__vfs['/Users/test/cache/amv-music-cache/buffer/keep.flac'],
  }));
  ok(fail && fail.ok === false, 'moveRoot fails when write fails', JSON.stringify(fail));
  ok(/\/Users\/test\/cache\/amv-music-cache$/.test(String(snap.root || '').replace(/\\/g, '/')), 'write fail keeps old root', JSON.stringify(snap));
  ok(snap.oldFile === true, 'write fail keeps old files', JSON.stringify(snap));
  await page.context().close();
}

{
  const page = await open();
  await page.evaluate(() => { window.__missingRoot = String(window.__amvMusicCache.root()).replace(/\\/g, '/'); });
  const miss = await page.evaluate(async () => {
    try { return await window.__amvMusicCache.moveRoot('/Volumes/Music/amv-music-cache'); }
    catch (e) { return { err: String(e && e.message || e) }; }
  });
  const root = await page.evaluate(() => window.__amvMusicCache.root());
  ok(miss && miss.ok === false && miss.errorKey === 'cache.driveMissing', 'moveRoot reports missing drive', JSON.stringify(miss));
  ok(/\/Users\/test\/cache\/amv-music-cache$/.test(String(root || '').replace(/\\/g, '/')), 'missing drive keeps config root', String(root));
  await page.context().close();
}

{
  const page = await open();
  ok(await page.locator('#libNavSettings').count() === 1, 'settings button in sidebar');
  await page.click('#libNavSettings');
  ok(await page.locator('#musicCachePanel').isVisible(), 'cache panel opens');
  const text = await page.locator('#musicCachePanel').innerText();
  ok(/lưu bài đã tải|keeps downloaded tracks/i.test(text), 'shows purpose');
  ok(/10 GB/.test(text), 'shows why config exists');
  ok(/lâu không nghe|longest time/i.test(text), 'shows LRU explanation');
  ok(await page.locator('#musicCachePath').getAttribute('readonly') !== null, 'path is read-only');
  const pathBefore = await page.locator('#musicCachePath').inputValue();
  await page.evaluate(() => { window.__pickCancel = true; });
  await page.click('#musicCachePick');
  await sleep(400);
  const pathAfter = await page.locator('#musicCachePath').inputValue();
  ok(pathAfter === pathBefore, 'cancel folder picker keeps path', pathBefore + ' -> ' + pathAfter);
  await page.click('#musicCacheLimit5');
  await sleep(300);
  const limit5 = await page.evaluate(() => window.__amvMusicCache.limitBytes());
  ok(limit5 === 5 * GB, 'chip 5 GB sets limit', String(limit5));
  const usage = await page.locator('#musicCacheUsage').innerText();
  ok(/\/\s*5\s*GB/.test(usage), 'usage shows new limit', usage);
  await page.fill('#musicCacheCustom', '7');
  await page.click('#musicCacheApply');
  await sleep(300);
  const limit7 = await page.evaluate(() => window.__amvMusicCache.limitBytes());
  ok(limit7 === 7 * GB, 'custom GB apply sets limit', String(limit7));
  await page.fill('#musicCacheCustom', '0.5');
  await page.click('#musicCacheApply');
  await sleep(200);
  const limitBad = await page.evaluate(() => window.__amvMusicCache.limitBytes());
  const errText = await page.locator('#musicCacheErr').innerText();
  ok(limitBad === 7 * GB && /1 GB/.test(errText), 'custom below 1 GB is rejected', JSON.stringify({ limitBad, errText }));
  await page.evaluate(() => { window.__amvLang && window.__amvLang.set('en'); });
  await sleep(150);
  const en = await page.locator('#musicCachePanel').innerText();
  ok(/keeps downloaded tracks/i.test(en), 'panel copy switches to English', en);
  await page.context().close();
}

{
  const page = await open(() => {
    const fb = window.fb2k;
    const orig = fb.invoke.bind(fb);
    fb.invoke = async (m, p = {}) => {
      if (m === 'shell.spawn') {
        const args = (p && p.args) || [];
        const target = String(args[args.length - 1] || '');
        const dfTarget = (p.executable === '/bin/sh' && args[0] === '-c' && /df -kP/.test(String(args[1] || '')))
          ? String(args[args.length - 2] || '')
          : target;
        if ((p.executable === '/bin/df' || args[0] === '-kP' || (p.executable === '/bin/sh' && /df -kP/.test(String(args[1] || '')))) && /%/.test(dfTarget)) {
          return { success: false, error: 'No such file or directory', exitCode: 1 };
        }
      }
      const r = await orig(m, p);
      if (m !== 'file.getInfo' || !r || r.success === false || !r.exists) return r;
      const raw = String((p && p.path) || '').replace(/%profile%/ig, '/Users/test').replace(/\\/g, '/').replace(/\/+$/, '');
      const name = raw.split('/').pop() || '';
      const parent = raw.slice(0, Math.max(0, raw.length - name.length - 1)) || '/';
      return {
        success: true,
        exists: true,
        isDirectory: !!r.isDirectory,
        isFile: !r.isDirectory,
        size: r.size || 0,
        modified: r.modified || 0,
        name,
        extension: '',
        parent,
      };
    };
  });
  const snap = await page.evaluate(() => ({
    root: window.__amvMusicCache && window.__amvMusicCache.root(),
    buf: window.__amvMusicCache && window.__amvMusicCache.bufDir(),
    dc: window.__amvMusicCache && window.__amvMusicCache.dcDir(),
  }));
  ok(snap.root === '/Users/test/cache/amv-music-cache', 'resolves profile root from getInfo parent and name', JSON.stringify(snap));
  ok(snap.buf === '/Users/test/cache/amv-music-cache/buffer', 'buffer dir is absolute for shell download', JSON.stringify(snap));
  ok(snap.dc === '/Users/test/cache/amv-music-cache/downcode', 'downcode dir is absolute for python download', JSON.stringify(snap));
  ok(!/%/.test(String(snap.root || '') + String(snap.buf || '') + String(snap.dc || '')), 'resolved cache paths have no profile token', JSON.stringify(snap));
  const five = await page.evaluate(async () => window.__amvMusicCache.validateLimitGb(5));
  ok(five && five.ok === true, '5 GB limit is accepted after profile resolve', JSON.stringify(five));
  await page.evaluate(() => document.getElementById('libNavSettings').click());
  await page.waitForFunction(() => {
    const el = document.getElementById('musicCachePath');
    return el && el.value && el.value.indexOf('%') < 0;
  }, { timeout: 4000 }).catch(() => {});
  const shown = await page.locator('#musicCachePath').inputValue();
  ok(shown === '/Users/test/cache/amv-music-cache', 'cache dialog shows the absolute folder', shown);
  await page.click('#musicCacheLimit5');
  await page.waitForFunction(() => window.__amvMusicCache.limitBytes() === 5 * 1024 * 1024 * 1024, { timeout: 4000 }).catch(() => {});
  const limit5 = await page.evaluate(() => window.__amvMusicCache.limitBytes());
  const err5 = await page.locator('#musicCacheErr').innerText().catch(() => '');
  ok(limit5 === 5 * GB, '5 GB chip changes the cache limit', JSON.stringify({ limit5, err5 }));
  await page.click('#musicCacheReset');
  await sleep(300);
  const afterReset = await page.evaluate(() => ({
    root: window.__amvMusicCache.root(),
    limit: window.__amvMusicCache.limitBytes(),
    err: (document.getElementById('musicCacheErr') || {}).textContent || '',
  }));
  ok(afterReset.root === '/Users/test/cache/amv-music-cache' && afterReset.limit === 10 * GB && !afterReset.err, 'default button restores the absolute profile cache', JSON.stringify(afterReset));
  await page.context().close();
}

await browser.close();
srv.close();
console.log(fail ? ('FAILED ' + fail + ' / ' + (pass + fail)) : ('ALL PASSED ' + pass));
process.exit(fail ? 1 : 0);
