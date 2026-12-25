#!/usr/bin/env node
// Headless regression for Transfer.it CDN download concurrency:
//  - background transfer downloads wait while a proxy stream watch is active
//  - after the stream finishes they run one at a time (max 1 CDN job)
//  - queued transfer waiters are cancelled cleanly on cancel/album switch
//  - Google Drive downloads keep the global 2-slot concurrency cap (DC_MAX_PARALLEL = 2)
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, mkdirSync as mkdirP } from 'node:fs';
import { dirname, join } from 'node:path';
const REPO = join(new URL('.', import.meta.url).pathname, '..');

async function launchBrowser() {
  let chromium;
  try {
    const mod = await import(join(REPO, 'node_modules', 'playwright-core', 'index.mjs'));
    chromium = mod.chromium;
  } catch {
    const mod = await import('playwright-core');
    chromium = mod.chromium;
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
    } catch {
      /* try next */
    }
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}
const ROOT = join(REPO, 'webview-ui', 'AppleMusicVinyl');
const TMP = '/tmp/nb67/transfer-concurrency-fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };

rmSync(TMP, { recursive: true, force: true });
mkdirSync(join(TMP, 'cache'), { recursive: true });
const mapPath = (p) => {
  const s = String(p || '');
  if (s.startsWith('/tmp/amv-')) return join(TMP, 'mapped' + s);
  return s;
};
const host = { spawns: [], active: 0, maxActive: 0, streamComplete: false, streamError: '', jobDelayMs: 120 };
function writeStatus(path, obj) {
  const p = mapPath(path);
  mkdirP(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(obj));
}
function findCmdIndex(args) {
  for (let i = 0; i < args.length; i++) if (args[i] === 'get' || args[i] === 'gdget') return i;
  return -1;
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
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.exposeFunction('__hostCall', async (method, params) => {
  params = params || {};
  const ok = (o) => Object.assign({ success: true }, o || {});
  const p = mapPath(params.path);
  if (method === 'file.getInfo') {
    if (!existsSync(p)) return ok({ exists: false });
    const s = statSync(p);
    return ok({ exists: true, isFile: s.isFile(), size: s.size, modified: s.mtimeMs });
  }
  if (method === 'file.exists') return ok({ exists: existsSync(p) });
  if (method === 'file.read') {
    if (!existsSync(p)) return { success: false };
    return ok({ content: readFileSync(p, 'utf8') });
  }
  if (method === 'file.delete') { rmSync(p, { force: true }); return ok(); }
  if (method === 'file.mkdir') { mkdirP(p, { recursive: true }); return ok(); }
  if (method === 'file.write') { mkdirP(dirname(p), { recursive: true }); writeFileSync(p, params.content || ''); return ok(); }
  if (method === 'file.list') return ok({ files: [], items: [] });
  if (method === 'shell.spawn') {
    const args = (params.args || []).map(String);
    const ci = findCmdIndex(args);
    if (ci >= 0) {
      const cmd = args[ci];
      const outPath = args[ci + 4];
      const statusPath = args[ci + 5];
      host.spawns.push({ cmd, outPath, at: Date.now() });
      host.active++;
      host.maxActive = Math.max(host.maxActive, host.active);
      try { writeStatus(statusPath, { state: 'running', got: 0, total: 100 }); } catch (e) {}
      setTimeout(() => {
        try {
          mkdirP(dirname(outPath), { recursive: true });
          writeFileSync(outPath, Buffer.alloc(100, 1));
          writeStatus(statusPath, { state: 'done', size: 100 });
        } catch (e) {}
        host.active--;
      }, host.jobDelayMs);
      return ok();
    }
    return ok();
  }
  if (method === 'http.get') {
    const url = String(params.url || '');
    if (/\/health(\?|$)/.test(url)) return ok({ status: 200, body: '{"ok":true,"version":2}', headers: {} });
    if (/\/ping(\?|$)/.test(url)) return ok({ status: 200, body: '{"ok":true,"amv":"stream-proxy","version":2}', headers: {} });
    if (/\/status(\?|$)/.test(url)) {
      const body = JSON.stringify({ ok: true, id: 'streamtest', buffered: host.streamComplete ? 1000 : 512, total: 1000, percent: 50, complete: !!host.streamComplete, error: host.streamError || '' });
      return ok({ status: 200, body, headers: {} });
    }
    return ok({ status: 404, body: '', headers: {} });
  }
  if (method === 'playback.getState') return ok({ state: 'stopped', canSeek: true });
  if (method === 'playback.getCurrentTrack') return ok({ found: false });
  if (method === 'playback.getPosition') return ok({ position: 0, duration: 0 });
  if (method === 'playback.getVolume') return ok({ volume: 70 });
  if (method === 'playback.getPlaybackOrder') return ok({ name: 'default' });
  if (method === 'playlist.getAll') return ok({ playlists: [] });
  if (method === 'playlist.getTracks') return ok({ tracks: [] });
  return ok();
});
await page.addInitScript(() => {
  try { localStorage.clear(); } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
  window.fb2k = { invoke: (m, p) => window.__hostCall(m, p || {}), on: () => {}, off: () => {} };
});
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
await page.waitForFunction(() => !!window.__amvNb65 && typeof window.__amvNb65.dcDownload === 'function', null, { timeout: 15000 });

function makeItem(h, kind, size) {
  return {
    kind, h, key: 'k_' + h, size, localPath: join(TMP, 'cache', h + '.bin'),
    state: 'idle', progress: 0, err: '', title: h,
  };
}

// ---- Scenario 1: active transfer stream watch blocks background downloads, then serializes them ----
await page.evaluate(({ tmp }) => {
  const mk = (h, kind, size) => ({ kind, h, key: 'k_' + h, size, localPath: tmp + '/cache/' + h + '.bin', state: 'idle', progress: 0, err: '', title: h });
  const t1 = mk('t1', 'track', 1000), t2 = mk('t2', 'track', 1000), t3 = mk('t3', 'track', 1000), t4 = mk('t4', 'track', 1000);
  const cover = mk('cov', 'cover', 100);
  const album = { xh: 'XHTEST', source: 'transfer', tracks: [t1, t2, t3, t4], cover };
  window.__tc = { album, items: [t2, t3, t4, cover], res: [] };
  window.__amvNb65.dcTrackStreamWatch(album, t1, { id: 'streamtest', cachePath: tmp + '/streamed.wav' });
}, { tmp: TMP });
await sleep(250);
let info = await page.evaluate(() => window.__amvNb65.transferInfo(window.__tc.album));
check(info.streamActive === true && info.active === false && info.waiters === 0, 'watch active before background downloads ' + JSON.stringify(info));
await page.evaluate(() => {
  const tc = window.__tc;
  for (const it of tc.items) window.__amvNb65.dcDownload(tc.album, it).then((cp) => tc.res.push({ h: it.h, cp }));
  window.__tc.dup = null;
  window.__amvNb65.dcDownload(tc.album, tc.items[0]).then((cp) => { window.__tc.dup = cp; });
});
await sleep(700);
info = await page.evaluate(() => window.__amvNb65.transferInfo(window.__tc.album));
const queuedStates = await page.evaluate(() => window.__tc.items.map((x) => x.state));
check(host.spawns.length === 0 && info.active === false && info.waiters === 4 && info.streamActive === true, '4 background transfer waits queued while stream active (0 spawned) ' + JSON.stringify(info));
check(queuedStates.every((s) => s === 'queued'), 'queued items marked queued ' + JSON.stringify(queuedStates));
// finish the proxy stream (file exists for watch verification)
mkdirSync(TMP, { recursive: true });
writeFileSync(join(TMP, 'streamed.wav'), Buffer.alloc(1000, 7));
host.streamComplete = true;
for (let i = 0; i < 120; i++) {
  await sleep(100);
  const done = await page.evaluate(() => ({ res: window.__tc.res.length, dup: window.__tc.dup, info: window.__amvNb65.transferInfo(window.__tc.album), t1: window.__tc.album.tracks[0].state }));
  if (done.res === 4 && done.dup && host.spawns.length === 4 && !done.info.active) break;
}
const res1 = await page.evaluate(() => window.__tc.res.slice());
const dup1 = await page.evaluate(() => window.__tc.dup);
check(host.spawns.length === 4 && res1.length === 4 && res1.every((r) => r.cp), '4 queued downloads resumed after stream complete');
check(typeof dup1 === 'string' && dup1 === res1.find((r) => r.h === 't2').cp, 'duplicate queued request shares resolved path (not gate fn)');
check(host.maxActive === 1, 'background transfer downloads ran one at a time (maxActive=' + host.maxActive + ')');
check(host.spawns.every((s) => s.cmd === 'get'), 'transfer downloads use get jobs');
const gaps = [];
for (let i = 1; i < host.spawns.length; i++) gaps.push(host.spawns[i].at - host.spawns[i - 1].at);
check(gaps.every((g) => g >= 100), 'sequenced spawn gaps (ms) ' + JSON.stringify(gaps));

// ---- Scenario 2: cancel/album switch cancels queued transfer waiters and leaves no spawns ----
host.spawns = []; host.maxActive = 0; host.active = 0; host.streamComplete = false; host.streamError = '';
await page.evaluate(({ tmp }) => {
  const mk = (h, kind, size) => ({ kind, h, key: 'k_' + h, size, localPath: tmp + '/cache/' + h + '.bin', state: 'idle', progress: 0, err: '', title: h });
  const c1 = mk('c1', 'track', 1000), c2 = mk('c2', 'track', 1000), cc = mk('cc', 'cover', 100);
  const album = { xh: 'XHCANCEL', source: 'transfer', tracks: [c1, c2], cover: cc };
  window.__tc2 = { album, items: [c2, cc], res: [] };
  window.__amvNb65.dcTrackStreamWatch(album, c1, { id: 'streamtest', cachePath: tmp + '/streamed2.wav' });
  for (const it of window.__tc2.items) window.__amvNb65.dcDownload(album, it).then((cp) => window.__tc2.res.push({ h: it.h, cp }));
}, { tmp: TMP });
await sleep(400);
let info2 = await page.evaluate(() => window.__amvNb65.transferInfo(window.__tc2.album));
check(host.spawns.length === 0 && info2.waiters === 2 && info2.streamActive === true, 'cancel case: 2 queued waiters while streaming ' + JSON.stringify(info2));
await page.evaluate(() => window.__amvNb65.dcCancelDownloads(window.__tc2.album));
await sleep(300);
info2 = await page.evaluate(() => window.__amvNb65.transferInfo(window.__tc2.album));
const res2 = await page.evaluate(() => window.__tc2.res.slice());
const st2 = await page.evaluate(() => window.__tc2.items.map((x) => x.state));
check(res2.length === 2 && res2.every((r) => r.cp === null), 'cancelled waiters resolve null');
check(host.spawns.length === 0 && info2.waiters === 0 && st2.every((s) => s === 'idle'), 'cancel removes waiters, starts nothing, resets queued state ' + JSON.stringify({ info2, st2 }));
// stop the watch cleanly
writeFileSync(join(TMP, 'streamed2.wav'), Buffer.alloc(1000, 7));
host.streamComplete = true;
for (let i = 0; i < 30; i++) {
  await sleep(100);
  info2 = await page.evaluate(() => window.__amvNb65.transferInfo(window.__tc2.album));
  if (!info2.streamActive) break;
}
check(info2.streamActive === false && host.spawns.length === 0, 'cancelled waiters stay cancelled after stream ends');

// ---- Scenario 3: Google Drive / Downcode downloads keep the global 2-slot cap ----
host.spawns = []; host.maxActive = 0; host.active = 0;
await page.evaluate(({ tmp }) => {
  const mk = (h) => ({ kind: 'track', h, key: '', size: 100, localPath: tmp + '/cache/' + h + '.bin', state: 'idle', progress: 0, err: '', title: h, gdrive: { mode: 'file', id: 'fid_' + h, resourceKey: '' } });
  const album = { xh: 'gdrive-GD', gdriveId: 'GD', source: 'gdrive', tracks: ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11', 'g12'].map(mk), cover: null };
  window.__tc3 = { album, res: [] };
  for (const it of album.tracks) window.__amvNb65.dcDownload(album, it).then((cp) => window.__tc3.res.push({ h: it.h, cp }));
}, { tmp: TMP });
for (let i = 0; i < 80; i++) {
  await sleep(100);
  if ((await page.evaluate(() => window.__tc3.res.length)) === 12) break;
}
const res3 = await page.evaluate(() => window.__tc3.res.slice());
check(res3.length === 12 && res3.every((r) => r.cp) && host.maxActive === 2, 'Google Drive keeps up to 2 parallel downloads (maxActive=' + host.maxActive + ')');
check(errors.length === 0, 'no page errors ' + JSON.stringify(errors.slice(0, 3)));

await browser.close();
srv.close();
rmSync(TMP, { recursive: true, force: true });
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
