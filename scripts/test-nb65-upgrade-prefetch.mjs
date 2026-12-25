#!/usr/bin/env node
// NB-65: quality upgrade + prefetch restored, stream proxy stays OFF, corrupted cache guard.
// Headless Chromium with a mocked foobar2000 bridge; file ops + validator run on the real macOS fs/python3
// inside an isolated temp dir (/tmp/nb65/mockfs). Download spawns are recorded, not executed.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '/Users/utninh/yoga/node_modules/playwright-core/index.mjs';
const EXE = '/Users/utninh/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const require_src = readFileSync(join(new URL('.', import.meta.url).pathname, '..', 'webview-ui', 'AppleMusicVinyl', 'index.html'), 'utf8');
const ROOT = join(new URL('.', import.meta.url).pathname, '..', 'webview-ui', 'AppleMusicVinyl');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FS = '/tmp/nb65/mockfs';
const PROFILE = '/tmp/nb65/profile';
rmSync(FS, { recursive: true, force: true });
rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(FS + '/tmp/amv-buffer-cache', { recursive: true });
mkdirSync(PROFILE, { recursive: true });
const disk = (p) => {
  const s = String(p || '');
  if (s === '%profile%' || s.startsWith('%profile%/') || s.startsWith('%profile%\\')) {
    return PROFILE + s.slice('%profile%'.length).replace(/\\/g, '/');
  }
  return FS + s;
};
const mapArg = (a) => (typeof a === 'string' && (a.startsWith('/tmp/') || a === '%profile%' || a.startsWith('%profile%/'))) ? disk(a) : a;
const host = { spawns: [], downloads: [], added: [], played: [], proxy: false };
let pass = 0, fail = 0;
const check = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };

const srv = await new Promise((resolve) => {
  const s = createServer((req, res) => {
    const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
    try { const body = readFileSync(join(ROOT, path)); res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end(); }
  });
  s.listen(0, '127.0.0.1', () => resolve(s));
});
const browser = await chromium.launch({ executablePath: EXE, headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.exposeFunction('__hostCall', async (method, params) => {
  params = params || {};
  const ok = (o) => Object.assign({ success: true }, o || {});
  if (method === 'file.getInfo') {
    const p = disk(params.path);
    if (!existsSync(p)) return ok({ exists: false });
    const s = statSync(p);
    const abs = (String(params.path) === '%profile%' || String(params.path || '').startsWith('%profile%/')) ? p : String(params.path);
    return ok({ exists: true, path: abs, isFile: s.isFile(), isDirectory: s.isDirectory(), size: s.size, modified: s.mtimeMs });
  }
  if (method === 'file.exists') return ok({ exists: params.path === '/usr/bin/curl' || existsSync(disk(params.path)) });
  if (method === 'file.read') { const p = disk(params.path); if (!existsSync(p)) return { success: false }; return ok({ content: readFileSync(p, 'utf8') }); }
  if (method === 'file.delete') { rmSync(disk(params.path), { force: true }); return ok(); }
  if (method === 'file.mkdir') { mkdirSync(disk(params.path), { recursive: true }); return ok(); }
  if (method === 'file.write') { writeFileSync(disk(params.path), params.content || ''); return ok(); }
  if (method === 'file.list') {
    const p = disk(params.path);
    if (!existsSync(p)) return ok({ files: [], directories: [] });
    const files = [];
    const directories = [];
    for (const name of readdirSync(p)) {
      const full = join(p, name);
      const st = statSync(full);
      if (st.isDirectory()) directories.push(name);
      else files.push({ name, path: String(params.path).replace(/\/+$/, '') + '/' + name, size: st.size, modified: st.mtimeMs });
    }
    return ok({ files, directories });
  }
  if (method === 'shell.spawn') {
    const exe = params.executable; const args = (params.args || []).map(String);
    host.spawns.push({ exe, args: args.map((a) => a.slice(0, 60)) });
    if (args.join(' ').includes('amv-stream-proxy') || args.join(' ').includes('stream-proxy')) host.proxy = true;
    if (exe === '/bin/sh' && args[2] === 'amvbuf') { host.downloads.push(args[5]); return ok(); }
    if (exe === '/bin/sh' && args[2] === 'amvkill') return ok();
    try { execFileSync(exe, args.map(mapArg), { timeout: 10000, stdio: 'ignore' }); return ok(); }
    catch (e) { return ok({ exitCode: e.status || 1 }); }
  }
  if (method === 'http.get') { if (/127\.0\.0\.1:4382/.test(params.url || '')) host.proxy = true; return { success: false }; }
  if (method === 'playback.getState') return ok({ state: host.cur ? 'playing' : 'stopped', canSeek: true });
  if (method === 'playback.getCurrentTrack') { const p = host.cur; return p ? ok({ found: true, track: { path: p, absolutePath: p, title: 'x', duration: 200 } }) : ok({ found: false }); }
  if (method === 'playback.getPosition') return ok({ position: 0, duration: 0 });
  if (method === 'playback.getVolume') return ok({ volume: 70 });
  if (method === 'playback.getPlaybackOrder') return ok({ name: 'default' });
  if (method === 'playlist.getAll') return ok({ playlists: [{ guid: 'np1', index: 0, name: 'Now Playing', trackCount: host.np.length, isActive: true }] });
  if (method === 'playlist.getTracks') return ok({ tracks: host.np.map((p) => ({ path: p, absolutePath: p })) });
  if (method === 'playlist.create') return ok({ guid: 'np1' });
  if (method === 'playlist.clear') { host.np.length = 0; return ok(); }
  if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') { for (const p of params.paths || []) { host.np.push(p); host.added.push(p); } return ok({ addedCount: (params.paths || []).length }); }
  if (method === 'playlist.playTrack') { host.played.push({ guid: params.playlistGuid, index: params.index, path: host.np[params.index] }); host.cur = host.np[params.index]; host.curIdx = params.index; return ok(); }
  if (method === 'playback.getCurrentTrackIndex') return host.cur ? ok({ found: true, playlistGuid: 'np1', index: host.curIdx }) : ok({ found: false });
  return ok();
});
host.np = [];
await page.addInitScript(() => {
  try { localStorage.clear(); } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
  window.fb2k = {
    invoke: (m, p) => window.__hostCall(m, p || {}),
    on: () => {}, off: () => {},
  };
});
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
await page.waitForFunction(() => !!window.__amvNb65, null, { timeout: 15000 });

const flags = await page.evaluate(() => window.__amvNb65.flags());
check(flags.proxy === false && flags.prefetch === true && flags.upgrade === true, 'flags: proxy OFF, prefetch ON, upgrade ON ' + JSON.stringify(flags));

// proxy never spawned / returned
const pr = await page.evaluate(async () => [await window.__amvNb65.openStream('https://archive.org/download/x/a.flac'), await window.__amvNb65.ensureProxy()]);
check(pr[0] === null && pr[1] === false && !host.proxy, 'strOpenStream -> null, strEnsureProxy -> false, no proxy spawn/http');

// corrupted guard with real files copied from the old cache
const SRC = '/tmp/amv-buffer-cache/';
const C = await page.evaluate(() => window.__amvMusicCache.bufDir().replace(/\\/g, '/') + '/');
const D = disk(C);
mkdirSync(D, { recursive: true });
const pickFixture = (ext) => {
  const hit = readdirSync(SRC).find((n) => n.toLowerCase().endsWith(ext));
  if (!hit) throw new Error('missing cached ' + ext + ' fixture in ' + SRC);
  return SRC + hit;
};
const MP3_FIXTURE = pickFixture('.mp3');
const FLAC_FIXTURE = pickFixture('.flac');
const mp3Fixture = () => MP3_FIXTURE;
copyFileSync(FLAC_FIXTURE, D + 'good.flac');
copyFileSync(MP3_FIXTURE, D + 'good.mp3');
writeFileSync(D + 'chunk.flac', readFileSync(FLAC_FIXTURE).subarray(0, 64));
writeFileSync(D + 'html.wav', '<html>quota exceeded</html>');
copyFileSync(MP3_FIXTURE, D + 'mp3asflac.flac');
const g = await page.evaluate(async (C) => ({
  goodFlac: await window.__amvNb65.fileOk(C + 'good.flac'),
  goodMp3: await window.__amvNb65.fileOk(C + 'good.mp3'),
  chunk: await window.__amvNb65.fileOk(C + 'chunk.flac'),
  html: await window.__amvNb65.fileOk(C + 'html.wav'),
  mp3asflac: await window.__amvNb65.fileOk(C + 'mp3asflac.flac'),
}), C);
check(g.goodFlac && g.goodMp3, 'valid FLAC / MP3 accepted');
check(!g.chunk && !existsSync(D + 'chunk.flac'), 'partial proxy chunk .flac rejected + deleted');
check(!g.html && !existsSync(D + 'html.wav'), 'HTML page saved as .wav rejected + deleted');
check(!g.mp3asflac && !existsSync(D + 'mp3asflac.flac'), 'MP3 bytes under .flac name rejected + deleted');

// Archive.org track with MP3 + FLAC variants
const ID = 'nb65-album';
const flac = (n) => `https://archive.org/download/${ID}/${n}.flac`;
const mp3 = (n) => `https://archive.org/download/${ID}/${n}.mp3`;
await page.evaluate(({ ID }) => {
  const files = [];
  for (const n of ['01-a', '02-b', '03-c', '04-d']) {
    files.push({ name: n + '.flac', format: 'Flac', size: 30000000 });
    files.push({ name: n + '.mp3', format: 'VBR MP3', size: 6000000 });
  }
  window.__amvNb65.register({ id: ID, files });
}, { ID });
const items = ['01-a', '02-b', '03-c', '04-d'].map((n) => ({ url: flac(n), title: n, artist: 'A', album: 'NB65', identifier: ID }));
const plan = await page.evaluate((u) => window.__amvNb65.plan(u), flac('01-a'));
check(plan && plan.url === mp3('01-a') && plan.target === flac('01-a') && plan.upgrade === true, 'aqPlanStart picks MP3 fast-start, FLAC target ' + JSON.stringify(plan));

host.downloads.length = 0; host.played.length = 0; host.added.length = 0;
await page.evaluate(async (items) => { window.__amvNb65.setQueue(items, 0, 'NB65'); await window.__amvQueue.play(0); }, items);
await sleep(2500);
const played0 = host.played.map((p) => p.path);
console.log('played', JSON.stringify(played0), 'added', JSON.stringify(host.added), 'downloads', JSON.stringify(host.downloads));
check(played0.includes(mp3('01-a')), 'uncached: starts immediately on direct https MP3 URL');
check(!host.added.some((p) => /127\.0\.0\.1/.test(p)), 'no 127.0.0.1 proxy URL in playlist');
check(host.downloads.includes(flac('01-a')), 'HQ FLAC target download started (upgrade)');
const q1 = await page.evaluate(() => ({ q: window.__amvBuf.queue(), w: window.__amvBuf.window(), r: window.__amvBuf.running(), prio: window.__amvNb65.priority() }));
console.log('buf state', JSON.stringify(q1));
check(/if \(amvPrefetchOn\(\)\) scheduleBufWindow\(300\);/.test(require_src), 'aqPlayIndex schedules upcoming-track prefetch (scheduleBufWindow)');
const upg = await page.evaluate(() => { const u = window.__amvUpg.pending(); return u && { targetUrl: u.targetUrl, lowUrl: u.lowUrl, state: u.state }; });
check(upg && upg.targetUrl === flac('01-a') && upg.state === 'waiting', 'upgrade pending MP3 -> FLAC ' + JSON.stringify(upg));

// cached MP3 -> play local mp3 + upgrade
const mp3cp = await page.evaluate((u) => window.__amvNb65.cachePathFor(u), mp3('02-b'));
mkdirSync(disk(mp3cp).replace(/\/[^/]+$/, ''), { recursive: true });
copyFileSync(mp3Fixture(), disk(mp3cp));
host.downloads.length = 0; host.played.length = 0;
await page.evaluate(async (items) => { window.__amvNb65.setQueue(items, 1, 'NB65'); await window.__amvQueue.play(1); }, items);
await sleep(1500);
console.log('played', JSON.stringify(host.played.map((p) => p.path)), 'downloads', JSON.stringify(host.downloads));
check(host.played.some((p) => p.path === mp3cp), 'cached MP3: plays local verified MP3 cache file');
check(host.downloads.includes(flac('02-b')), 'cached MP3: HQ FLAC upgrade download started');

// stale corrupt FLAC cache for track 3 -> rejected, plays direct MP3
const flac3 = await page.evaluate((u) => window.__amvNb65.cachePathFor(u), flac('03-c'));
mkdirSync(disk(flac3).replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(disk(flac3), readFileSync(FLAC_FIXTURE).subarray(0, 64));
host.played.length = 0; host.downloads.length = 0;
await page.evaluate(async (items) => { window.__amvNb65.setQueue(items, 2, 'NB65'); await window.__amvQueue.play(2); }, items);
await sleep(1500);
console.log('played', JSON.stringify(host.played.map((p) => p.path)));
check(!host.played.some((p) => p.path === flac3) && !existsSync(disk(flac3)), 'corrupt cached FLAC never played and deleted');
check(host.played.some((p) => p.path === mp3('03-c')), 'corrupt cached FLAC -> falls back to direct MP3');

// verified HQ cached -> plays local FLAC
const flac4 = await page.evaluate((u) => window.__amvNb65.cachePathFor(u), flac('04-d'));
mkdirSync(disk(flac4).replace(/\/[^/]+$/, ''), { recursive: true });
copyFileSync(FLAC_FIXTURE, disk(flac4));
host.played.length = 0;
await page.evaluate(async (items) => { window.__amvNb65.setQueue(items, 3, 'NB65'); await window.__amvQueue.play(3); }, items);
await sleep(1500);
console.log('played', JSON.stringify(host.played.map((p) => p.path)));
check(host.played.some((p) => p.path === flac4), 'verified HQ FLAC cache: plays local HQ file');

// browse prefetch of an opened album
host.downloads.length = 0;
await page.evaluate((ID) => window.__amvNb65.browse({ id: ID + '-browse', tracks: ['01-a', '02-b', '03-c'].map((n) => ({ url: `https://archive.org/download/${ID}-browse/${n}.flac`, names: [n + '.flac', n + '.mp3'], title: n })) }), ID);
await sleep(2000);
const qb = await page.evaluate(() => ({ q: window.__amvBuf.queue(), r: window.__amvBuf.running() }));
console.log('browse downloads', JSON.stringify(host.downloads), JSON.stringify(qb));
check(host.downloads.some((u) => u.includes('-browse')) || qb.q.length > 0, 'bufBrowseAlbum prefetches album tracks');

// Downcode stays on DC cache
const dc = await page.evaluate(() => window.__amvNb65.dcResolve({ title: 'DC' }, { localPath: '/tmp/amv-downcode-cache/x/01.flac' }, 'http://127.0.0.1:43824/stream/abc/01.flac'));
check(dc === '/tmp/amv-downcode-cache/x/01.flac', 'Downcode resolves to DC cache path, proxy override ignored: ' + dc);
check(!host.proxy && !host.spawns.some((s) => s.args.join(' ').includes('stream-proxy')), 'stream proxy never spawned');
check(errors.length === 0, 'no page errors ' + JSON.stringify(errors.slice(0, 3)));
console.log(`RESULT: ${pass} passed, ${fail} failed`);
await browser.close(); srv.close();
process.exit(fail ? 1 : 0);
