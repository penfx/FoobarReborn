#!/usr/bin/env node
/**
 * NB-112: Background link/archive jobs tracked in Download Manager.
 *
 * Covers:
 *  - submitting a link starts an independent background job and returns control immediately
 *  - multiple link jobs in flight (gdrive + transfer.it); second submit does not cancel the first
 *  - navigating away / switching screens does not abort in-flight jobs
 *  - Download Manager phase labels VI + EN (resolving / downloading / extracting / ready / error / cancelled)
 *  - archive job phases + progress; archive download respects the global 2-slot scheduler
 *  - resolve/list jobs do not count toward the download cap
 *  - Cancel stops only that job + writes the existing .abort file / cleans status
 *  - Retry re-runs a failed job
 *  - "Xem chi tiết" opens #dcDetailModal with NB-111 diagnostics (status/code/url/content-type/reason/sandbox srcdoc/raw)
 *  - clicking a Ready job opens the cached album in Downcode without re-resolving
 *  - duplicate links get independent job rows (no task merge)
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname as pathDirname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const SRC = join(__dirname, '..', 'src');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const i18nSrc = readFileSync(join(SRC, 'core/i18n.view.js'), 'utf8');

let pass = 0;
let fail = 0;
const check = (c, m, detail) => {
  if (c) { pass++; console.log('PASS', m); }
  else {
    fail++;
    console.log('FAIL', m, detail === undefined ? '' : ('-> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- static checks ----------------
for (const s of [
  'window.__amvDowncodeJobs =',
  'function dcLinkJobStart',
  'function dcLinkJobCancel',
  'function dcLinkJobRetry',
  'function dcLinkJobOpen',
  'function dcLinkJobRunPrepare',
  'function dcLinkJobHandleListing',
  'function dlMgrRegisterDc',
  'jobKind: \'linkjob\'',
  'dlmgr.phase.resolving',
  'dlmgr.phase.downloading',
  'dlmgr.phase.extracting',
  'dlmgr.phase.ready',
  'dlSchedCancelWait',
  'id="dcDetailModal"',
]) {
  check(html.includes(s), 'built html contains: ' + s);
}
for (const key of ['dlmgr.phase.resolving', 'dlmgr.phase.downloading', 'dlmgr.phase.extracting', 'dlmgr.phase.ready', 'dlmgr.open']) {
  const n = (i18nSrc.match(new RegExp("'" + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'", 'g')) || []).length;
  check(n >= 2, 'i18n has VI + EN key: ' + key, n);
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
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of exePaths) {
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] }); } catch (e) {}
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch (e) { return null; }
}

function bgMockInit() {
  const ok = (o) => Object.assign({ success: true }, o || {});
  const state = {
    vfs: {}, resolveCfg: {}, gd: {}, transfer: {},
    resolveSpawns: [], resolveWaits: [], gdprepareSpawns: [], abortWrites: [], passWrites: [],
    pendingResolve: {},
    archiveMode: 'downloading', archiveDone: {}, statusRuntime: {},
    calls: [],
  };
  state.finishResolve = (input, res) => {
    const q = state.pendingResolve[input];
    if (!q || !q.length) return false;
    const p = q.shift();
    p.done(res);
    return true;
  };
  window.__bgMock = state;
  const mkNodes = (album, count) => {
    const out = [];
    for (let i = 1; i <= count; i++) {
      const h = album.toLowerCase().replace(/[^a-z0-9]/g, '') + 't' + i;
      out.push({
        t: 0, h, id: h, name: String(i).padStart(2, '0') + ' - ' + album + ' ' + i + '.flac',
        path: album + '/' + String(i).padStart(2, '0') + ' - ' + album + ' ' + i + '.flac',
        size: 123456, key: 'k_' + h, resourceKey: '',
        gdrive: { mode: 'file', id: h, resourceKey: '' },
      });
    }
    return out;
  };
  state.mkNodes = mkNodes;
  const statusFor = (path) => {
    const rt = state.statusRuntime[path];
    if (!rt) return null;
    const mode = state.archiveMode;
    if (mode === 'done') {
      state.archiveDone[rt.fid] = true;
      return { state: 'done', stage: 'done', done: true, pct: 100, size: 1000 };
    }
    if (mode === 'error') return { state: 'error', stage: 'error', code: 'network', error: 'Mock archive failure' };
    if (mode === 'needs_password') return { state: 'needs_password', badPassword: false, fileName: 'Secret.zip' };
    if (mode === 'bad_password') return { state: 'needs_password', badPassword: true, fileName: 'Secret.zip' };
    if (mode === 'extracting') return { state: 'running', stage: 'extracting', phase: 'extract', got: 1, total: 4, pct: 25 };
    return { state: 'running', stage: 'downloading', phase: 'download', loaded: 500 * 1024 * 1024, total: 1000 * 1024 * 1024, speed: 2048, pct: 50 };
  };
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return ok({ state: 'stopped' });
      if (method === 'playback.getCurrentTrack') return ok({ found: false });
      if (method === 'playback.getCurrentTrackIndex') return ok({ found: false });
      if (method === 'playback.getPosition') return ok({ position: 0, duration: 200 });
      if (method === 'playback.getVolume') return ok({ volume: 70 });
      if (method === 'playback.getPlaybackOrder') return ok({ order: 'default', name: 'default', index: 0 });
      if (method === 'playback.getOutputDevices') return ok({ devices: [], active: '' });
      if (method === 'titleformat.eval') return ok({ result: '' });
      if (method === 'lyrics.get') return ok({ available: false });
      if (method === 'queue.get') return ok({ items: [] });
      if (method === 'playlist.getAll') return ok({ playlists: [{ index: 0, guid: 'g1', name: 'Chill', trackCount: 0, isActive: true, isLocked: false, isAutoplaylist: false }] });
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') return ok({ tracks: [], total: 0 });
      if (method === 'playlist.getActive') return ok({ playlist: { guid: 'g1', name: 'Chill', trackCount: 0 }, guid: 'g1', name: 'Chill' });
      if (method === 'playlist.create') return ok({ guid: 'g-new' });
      if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') return ok({ addedCount: (params.paths || []).length });
      if (method === 'http.get') return { success: false, status: 404, body: '' };
      if (method === 'file.getInfo') return ok({ exists: false });
      if (method === 'file.exists') {
        const p = String(params.path || '');
        if (/python|curl/i.test(p)) return ok({ exists: true });
        return ok({ exists: Object.prototype.hasOwnProperty.call(state.vfs, p) });
      }
      if (method === 'file.read') {
        const p = String(params.path || '');
        if (p.endsWith('.status')) {
          const st = statusFor(p);
          if (st) return ok({ content: JSON.stringify(st) });
          return { success: false };
        }
        if (Object.prototype.hasOwnProperty.call(state.vfs, p)) return ok({ content: String(state.vfs[p]) });
        return { success: false };
      }
      if (method === 'file.write') {
        const p = String(params.path || '');
        state.vfs[p] = params.content || '';
        if (p.endsWith('.abort')) state.abortWrites.push(p);
        if (p.endsWith('.pass')) state.passWrites.push(p);
        return ok();
      }
      if (method === 'file.delete') {
        const p = String(params.path || '');
        delete state.vfs[p];
        if (p.endsWith('.status')) delete state.statusRuntime[p];
        return ok();
      }
      if (method === 'file.mkdir' || method === 'file.list') return ok({ files: [], directories: [] });
      if (method === 'shell.spawn') {
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        if (args.some((a) => /--version/.test(a))) return ok({ exitCode: 0, stdout: 'Python 3.12.0' });
        const cmd = ['resolve_input', 'gdlist', 'list', 'gdprepare', 'tiprepare', 'tilist', 'gdget', 'get'].find((c) => args.includes(c)) || '';
        const outPath = [...args].reverse().find((a) => a.endsWith('.json')) || '';
        if (cmd === 'resolve_input') {
          const input = args[args.indexOf('resolve_input') + 1] || '';
          state.resolveSpawns.push(input);
          state.resolveWaits.push(Number(params.waitForExitMs));
          const cfg = state.resolveCfg[input] || null;
          if (cfg && cfg.hold) {
            return await new Promise((resolve) => {
              if (!state.pendingResolve[input]) state.pendingResolve[input] = [];
              state.pendingResolve[input].push({
                outPath,
                done: (resObj) => {
                  if (outPath) state.vfs[outPath] = JSON.stringify(resObj || { ok: false, code: 'invalid', error: 'Mock invalid' });
                  resolve(ok({ exitCode: 0 }));
                },
              });
            });
          }
          if (outPath) state.vfs[outPath] = JSON.stringify(cfg && cfg.res ? cfg.res : { ok: false, code: 'invalid', error: 'Mock invalid input' });
          return ok({ exitCode: 0 });
        }
        if (cmd === 'gdlist') {
          const fid = args[args.indexOf('gdlist') + 1] || '';
          const g = state.gd[fid] || null;
          let res;
          if (!g) res = { ok: false, code: 'not_found', error: 'Mock unknown drive id' };
          else if (g.errorRes) res = g.errorRes;
          else if (g.pending && !state.archiveDone[fid]) res = g.pendingRes;
          else res = g.after || g.list;
          if (outPath) state.vfs[outPath] = JSON.stringify(res);
          return ok({ exitCode: 0 });
        }
        if (cmd === 'list') {
          const xh = args[args.indexOf('list') + 1] || '';
          const t = state.transfer[xh] || null;
          const res = t ? t.list : { ok: false, code: 'api', error: 'Mock unknown transfer' };
          if (outPath) state.vfs[outPath] = JSON.stringify(res);
          return ok({ exitCode: 0 });
        }
        if (cmd === 'gdprepare' || cmd === 'tiprepare') {
          const i = args.indexOf(cmd);
          const statusPath = cmd === 'gdprepare' ? (args[i + 7] || '') : (args[i + 8] || '');
          const fid = cmd === 'gdprepare' ? (args[i + 1] || '') : '';
          state.gdprepareSpawns.push({ cmd, statusPath, fid, at: Date.now(), args });
          if (statusPath) state.statusRuntime[statusPath] = { fid: fid || 'ti' };
          return ok({ exitCode: 0 });
        }
        return ok({ exitCode: 0 });
      }
      return ok();
    },
    on() { return () => {}; },
    off() {},
  };
}

async function runPlaywright() {
  const browser = await launchBrowser();
  if (!browser) {
    console.log('SKIP playwright (browser unavailable)');
    return;
  }
  const FS = '/tmp/amv-bg-link-jobs-mockfs';
  rmSync(FS, { recursive: true, force: true });
  mkdirSync(FS + '/tmp/amv-downcode-cache', { recursive: true });
  mkdirSync(FS + '/tmp/amv-buffer-cache', { recursive: true });
  const pageErrors = [];
  const consoleErrors = [];

  const srv = await new Promise((resolve) => {
    const s = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
      if (path === 'favicon.ico') { res.writeHead(204); res.end(); return; }
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await page.addInitScript(bgMockInit);
  await page.addInitScript(() => {
    try { localStorage.clear(); } catch (e) {}
    window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
    window.__AMV_OTA_APPLY_DELAY_MS = 600000;
  });
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.__amvDownloadManager && window.__amvDowncodeJobs && window.__amvLang && window.__amvDriveDetails && window.__amvDlSched), null, { timeout: 20000 });
  await sleep(300);

  const goDc = async () => {
    await page.click('[data-lib-nav="online-dc"]').catch(() => {});
    await page.waitForFunction(() => {
      const el = document.getElementById('dcCode');
      return !!el && el.getClientRects().length > 0;
    }, null, { timeout: 4000 }).catch(() => {});
  };
  const submit = async (value) => {
    await page.fill('#dcCode', value);
    await page.click('#dcSubmit');
  };
  const jobByNorm = async (norm, pred) => {
    return await page.waitForFunction(({ norm, pred }) => {
      const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === norm);
      if (!list.length) return null;
      if (!pred) return list[list.length - 1];
      const hit = list.find((j) => pred(j));
      return hit || null;
    }, { norm, pred: pred || null }, { timeout: 8000 }).then((h) => h.jsonValue());
  };
  const waitJob = async (norm, pred, timeout = 6000, idx = -1) => {
    const h = await page.waitForFunction(({ norm, predSrc, idx }) => {
      const pred = new Function('j', 'return (' + predSrc + ')(j);');
      const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === norm);
      const j = idx < 0 ? list[list.length - 1] : list[idx];
      return j && pred(j) ? j : null;
    }, { norm, predSrc: pred.toString(), idx }, { timeout }).catch(() => null);
    return h ? await h.jsonValue() : null;
  };
  const dmTask = async (norm, idx = -1) => {
    const id = await page.evaluate(({ norm, idx }) => {
      const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === norm);
      const j = idx < 0 ? list[list.length - 1] : list[idx];
      return j ? j.id : '';
    }, { norm, idx });
    if (!id) return null;
    return await page.evaluate((id) => window.__amvDownloadManager.get(id), id);
  };
  const openDm = async () => {
    if (!(await page.evaluate(() => window.__amvDownloadManagerUI && window.__amvDownloadManagerUI.isOpen()))) {
      await page.click('#libNavDownloadsBtn');
      await page.waitForFunction(() => document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 3000 });
    }
    await sleep(100);
  };
  const closeDm = async () => {
    if (await page.evaluate(() => document.getElementById('dlMgrModal').classList.contains('open'))) {
      await page.keyboard.press('Escape');
      await sleep(120);
    }
  };
  const rowText = async (id) => page.evaluate((id) => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="' + id + '"]');
    if (!row) return null;
    return {
      state: (row.querySelector('.dlMgrState') || {}).textContent.trim(),
      pct: (row.querySelector('.dlMgrPct') || {}).textContent.trim(),
      bytes: (row.querySelector('.dlMgrBytes') || {}).textContent.trim(),
      phase: row.dataset.phase || '',
      dataState: row.dataset.state || '',
      acts: [...row.querySelectorAll('.dlMgrAct')].map((b) => b.dataset.act),
      details: (row.querySelector('[data-act="details"]') || {}).textContent || '',
    };
  }, id);
  const setLang = async (lang) => {
    await page.evaluate((l) => window.__amvLang.set(l), lang);
    await sleep(160);
  };

  const dr = (fid) => `https://drive.google.com/file/d/${fid}/view`;
  const readyRes = (fid) => ({ ok: true, kind: 'gdrive', norm: dr(fid), link: dr(fid), host: 'drive.google.com', gdriveType: 'file', gdriveId: fid, resourceKey: '', note: 'Album ' + fid });

  await goDc();

  // ================= 1. Submit returns control immediately; resolve -> ready; click-to-open from cache =================
  console.log('\n[1. Non-blocking submit + resolving phase + navigation-safe + click-to-open]');
  const READY_A = 'demoReadyA001';
  const URL_A = dr(READY_A);
  await page.evaluate(({ URL_A, READY_A, nodes }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_A] = { hold: true };
    m.gd[READY_A] = {
      list: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: READY_A, title: 'Album Alpha', total: 2, format: 'file', cacheKey: 'gdrive-' + READY_A, nodes },
    };
  }, { URL_A, READY_A, nodes: [] });
  await page.evaluate(({ READY_A }) => {
    const m = window.__bgMock;
    m.gd[READY_A].list.nodes = m.mkNodes('Alpha', 2);
  }, { READY_A });
  const t0 = Date.now();
  await submit(URL_A);
  const submitMs = Date.now() - t0;
  check(submitMs < 1500, 'submit returns control immediately while resolve is pending', submitMs);
  await page.waitForFunction((u) => (window.__bgMock.pendingResolve[u] || []).length === 1, URL_A, { timeout: 3000 });
  const resolveLoading = await page.evaluate(() => {
    const msg = document.getElementById('dcMsg');
    return {
      text: (msg && msg.textContent) || '',
      spin: !!(msg && msg.querySelector('.iaSpin')),
      waits: window.__bgMock.resolveWaits.slice(),
    };
  });
  check(resolveLoading.text.includes('Đang xử lý') && resolveLoading.spin, 'decode/link submit shows immediate loading spinner in Downcode view', resolveLoading);
  check(resolveLoading.waits.length > 0 && resolveLoading.waits.every((w) => w === 0), 'decode/link resolve_input spawns detached (waitForExitMs: 0, never blocks UI)', resolveLoading.waits);
  const jobA0 = await waitJob(URL_A, (j) => j.state === 'resolving');
  check(!!jobA0 && jobA0.phase === 'resolving', 'job is created in resolving phase immediately', jobA0);
  const taskA0 = await dmTask(URL_A);
  check(!!taskA0 && taskA0.jobKind === 'linkjob' && taskA0.state === 'resolving' && taskA0.phase === 'resolving', 'Download Manager task registered in resolving phase', taskA0);
  await openDm();
  const rowA0 = await rowText(taskA0.id);
  check(!!rowA0 && rowA0.state === 'Đang giải mã link', 'VI resolving label in Download Manager row', rowA0);
  await setLang('en');
  const rowAen0 = await rowText(taskA0.id);
  check(!!rowAen0 && rowAen0.state === 'Resolving link', 'EN resolving label in Download Manager row', rowAen0);
  await setLang('vi');
  await closeDm();

  // Navigate away while job is in flight: must not abort/cancel it.
  await page.click('[data-lib-nav="online-ia"]').catch(() => {});
  await sleep(220);
  check(await page.evaluate(() => (window.__bgMock.abortWrites || []).length === 0), 'navigating away writes no abort file');
  const jobAaway = await page.evaluate((u) => window.__amvDowncodeJobs.list().find((j) => j.norm === u), URL_A);
  check(!!jobAaway && jobAaway.state === 'resolving', 'job still resolving after switching screens', jobAaway);

  // Finish resolve/list while away from Downcode.
  await page.evaluate((u) => {
    window.__bgMock.finishResolve(u, {
      ok: true, kind: 'gdrive', norm: u, link: u, host: 'drive.google.com',
      gdriveType: 'file', gdriveId: 'demoReadyA001', resourceKey: '', note: 'Album Alpha',
    });
  }, URL_A);
  const jobA1 = await waitJob(URL_A, (j) => j.state === 'cached' && j.phase === 'ready');
  check(!!jobA1, 'job becomes Ready after resolving away from Downcode', jobA1);
  const taskA1 = await dmTask(URL_A);
  check(!!taskA1 && taskA1.state === 'cached' && taskA1.phase === 'ready', 'DM task is cached/ready', taskA1);
  await openDm();
  const rowA1vi = await rowText(taskA1.id);
  check(!!rowA1vi && rowA1vi.state === 'Sẵn sàng', 'VI ready label in Download Manager row', rowA1vi);
  await setLang('en');
  const rowA1en = await rowText(taskA1.id);
  check(!!rowA1en && rowA1en.state === 'Ready', 'EN ready label in Download Manager row', rowA1en);
  await setLang('vi');
  const resolveBeforeOpen = await page.evaluate((u) => window.__bgMock.resolveSpawns.filter((x) => x === u).length, URL_A);
  // Click the Ready row itself (not an action button) -> jumps to cached album in Downcode.
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskA1.id}"] .dlMgrRowTitle`);
  await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show'), null, { timeout: 4000 });
  const openedA = await page.evaluate(() => ({
    title: (document.getElementById('dcTitle') || {}).textContent.trim(),
    rows: document.querySelectorAll('#dcTracks .dcTrk').length,
    dmOpen: document.getElementById('dlMgrModal').classList.contains('open'),
    sideDc: document.getElementById('side').classList.contains('dcMode'),
  }));
  check(openedA.title === 'Album Alpha' && openedA.rows === 2 && !openedA.dmOpen && openedA.sideDc, 'clicking Ready job opens cached album in Downcode', openedA);
  const resolveAfterOpen = await page.evaluate((u) => window.__bgMock.resolveSpawns.filter((x) => x === u).length, URL_A);
  check(resolveAfterOpen === resolveBeforeOpen, 'click-to-open uses cached result without re-resolving', { resolveBeforeOpen, resolveAfterOpen });

  // ================= 2. Multiple in-flight: second submission does not cancel first =================
  console.log('\n[2. Multiple in-flight jobs keep independent state]');
  const URL_ONE = dr('demoMultiOne01');
  const URL_TWO = 'https://transfer.it/t/trTwoXh';
  await page.evaluate(({ URL_ONE, URL_TWO }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_ONE] = { hold: true };
    m.resolveCfg[URL_TWO] = { hold: true };
    m.gd.demoMultiOne01 = {
      list: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: 'demoMultiOne01', title: 'Album One', total: 1, format: 'file', cacheKey: 'gdrive-demoMultiOne01', nodes: m.mkNodes('One', 1) },
    };
    m.transfer.trTwoXh = {
      list: {
        ok: true, kind: 'transfer', xh: 'trTwoXh', title: 'Album Two', total: 2,
        nodes: [
          { t: 0, h: 'twoH1', name: '01 - Two A.flac', path: 'Album Two/01 - Two A.flac', size: 1000, key: 'k1' },
          { t: 0, h: 'twoH2', name: '02 - Two B.flac', path: 'Album Two/02 - Two B.flac', size: 2000, key: 'k2' },
        ],
      },
    };
  }, { URL_ONE, URL_TWO });
  await goDc();
  await submit(URL_ONE);
  await page.waitForFunction((u) => (window.__bgMock.pendingResolve[u] || []).length === 1, URL_ONE, { timeout: 3000 });
  await submit(URL_TWO);
  await page.waitForFunction((u) => (window.__bgMock.pendingResolve[u] || []).length === 1, URL_TWO, { timeout: 3000 });
  const multi0 = await page.evaluate(() => ({
    jobs: window.__amvDowncodeJobs.list().map((j) => ({ norm: j.norm, state: j.state })),
    aborts: window.__bgMock.abortWrites.length,
  }));
  check(multi0.jobs.filter((j) => j.norm === URL_ONE)[0].state === 'resolving' && multi0.jobs.filter((j) => j.norm === URL_TWO)[0].state === 'resolving', 'both first and second link jobs are in flight', multi0);
  check(multi0.aborts === 0, 'second submit does not abort the first job', multi0.aborts);
  // Resolve second first; first must remain resolving.
  await page.evaluate((u) => {
    window.__bgMock.finishResolve(u, { ok: true, kind: 'transfer', norm: u, link: u, host: 'transfer.it', xh: 'trTwoXh', note: '' });
  }, URL_TWO);
  const jobTwo = await waitJob(URL_TWO, (j) => j.state === 'cached' && j.phase === 'ready');
  check(!!jobTwo, 'second job completes ready while first is still running', jobTwo);
  const jobOneStill = await page.evaluate((u) => window.__amvDowncodeJobs.list().find((j) => j.norm === u), URL_ONE);
  check(jobOneStill && jobOneStill.state === 'resolving', 'first job is not cancelled/discarded after second completes', jobOneStill);
  await page.evaluate((u) => {
    window.__bgMock.finishResolve(u, { ok: true, kind: 'gdrive', norm: u, link: u, host: 'drive.google.com', gdriveType: 'file', gdriveId: 'demoMultiOne01', resourceKey: '', note: 'Album One' });
  }, URL_ONE);
  const jobOne = await waitJob(URL_ONE, (j) => j.state === 'cached' && j.phase === 'ready');
  check(!!jobOne, 'first job completes ready independently', jobOne);
  const taskOne = await dmTask(URL_ONE);
  const taskTwo = await dmTask(URL_TWO);
  check(taskOne && taskTwo && taskOne.id !== taskTwo.id && taskOne.state === 'cached' && taskTwo.state === 'cached', 'two independent DM tasks exist for both jobs', { one: taskOne && taskOne.id, two: taskTwo && taskTwo.id });
  await openDm();
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskOne.id}"] .dlMgrRowTitle`);
  await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show') && (document.getElementById('dcTitle') || {}).textContent.trim() === 'Album One', null, { timeout: 4000 });
  await openDm();
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskTwo.id}"] .dlMgrRowTitle`);
  await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show') && (document.getElementById('dcTitle') || {}).textContent.trim() === 'Album Two', null, { timeout: 4000 });
  const twoRows = await page.evaluate(() => document.querySelectorAll('#dcTracks .dcTrk').length);
  check(twoRows === 2, 'second Ready job opens its own cached tracklist', twoRows);
  check(await page.evaluate(({ a, b }) => window.__bgMock.resolveSpawns.filter((x) => x === a).length === 1 && window.__bgMock.resolveSpawns.filter((x) => x === b).length === 1, { a: URL_ONE, b: URL_TWO }), 'opening Ready jobs never re-runs resolve_input', true);

  // ================= 3. Archive phases / progress / background + cancel only one =================
  console.log('\n[3. Archive phases, progress, background continuation, per-job cancel]');
  const ARCH_C = 'demoArchC0001';
  const URL_C = dr(ARCH_C);
  const ARCH_RES_C = { ok: true, kind: 'gdrive', norm: URL_C, link: URL_C, host: 'drive.google.com', gdriveType: 'file', gdriveId: ARCH_C, resourceKey: '', note: 'Archive C.zip' };
  const PENDING_C = {
    ok: true, pending: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ARCH_C, title: 'Archive C.zip',
    archivePath: '/tmp/amv-downcode-cache/gdrive-' + ARCH_C + '/archive.zip',
    extractDir: '/tmp/amv-downcode-cache/gdrive-' + ARCH_C + '/extracted',
    archiveExt: 'zip', archiveSize: 1000,
  };
  await page.evaluate(({ URL_C, ARCH_C, ARCH_RES_C, PENDING_C }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_C] = { res: ARCH_RES_C };
    m.archiveMode = 'downloading';
    m.gd[ARCH_C] = {
      pending: true, pendingRes: PENDING_C,
      after: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ARCH_C, title: 'Archive Album C', total: 2, format: 'file', cacheKey: 'gdrive-' + ARCH_C, nodes: m.mkNodes('ArchiveC', 2) },
    };
  }, { URL_C, ARCH_C, ARCH_RES_C, PENDING_C });
  await goDc();
  await submit(URL_C);
  const taskC0 = await (async () => {
    const id = await page.evaluate((u) => {
      const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === u);
      return list.length ? list[list.length - 1].id : '';
    }, URL_C);
    return id;
  })();
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.phase === 'downloading' && Number(t.loaded) > 0;
  }, taskC0, { timeout: 6000 });
  await openDm();
  const rowC_dl = await rowText(taskC0);
  check(!!rowC_dl && rowC_dl.state === 'Đang tải' && rowC_dl.phase === 'downloading', 'VI downloading phase label in DM', rowC_dl);
  check(/50%/.test(rowC_dl.pct || '') && rowC_dl.bytes.includes('500'), 'download progress shown from archive status', rowC_dl);
  await setLang('en');
  const rowC_dlen = await rowText(taskC0);
  check(!!rowC_dlen && rowC_dlen.state === 'Downloading', 'EN downloading phase label in DM', rowC_dlen);
  await setLang('vi');

  // Submit a second link while archive C is still downloading -> C keeps running.
  const URL_D = dr('demoHoldD0001');
  await page.evaluate(({ URL_D }) => { window.__bgMock.resolveCfg[URL_D] = { hold: true }; }, { URL_D });
  await closeDm();
  await goDc();
  await submit(URL_D);
  await page.waitForFunction((u) => (window.__bgMock.pendingResolve[u] || []).length === 1, URL_D, { timeout: 3000 });
  const taskC_afterD = await page.evaluate((id) => window.__amvDownloadManager.get(id), taskC0);
  check(!!taskC_afterD && (taskC_afterD.phase === 'downloading' || taskC_afterD.phase === 'extracting') && taskC_afterD.state !== 'cancelled', 'second submission does not cancel in-flight archive download', taskC_afterD);
  const jobC_afterD = await page.evaluate((u) => window.__amvDowncodeJobs.list().find((j) => j.norm === u), URL_C);
  check(!!jobC_afterD && !jobC_afterD.error && jobC_afterD.state !== 'cancelled', 'archive job still alive after second submit', jobC_afterD);

  // Extract phase.
  await page.evaluate(() => { window.__bgMock.archiveMode = 'extracting'; });
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.phase === 'extracting';
  }, taskC0, { timeout: 5000 });
  await openDm();
  const rowC_ex = await rowText(taskC0);
  check(!!rowC_ex && rowC_ex.state === 'Đang giải nén' && rowC_ex.phase === 'extracting', 'VI extracting phase label in DM', rowC_ex);
  await setLang('en');
  const rowC_exen = await rowText(taskC0);
  check(!!rowC_exen && rowC_exen.state === 'Extracting', 'EN extracting phase label in DM', rowC_exen);
  await setLang('vi');

  // Cancel the second (resolving) job D only; archive C must keep going and become Ready.
  const taskD0 = await dmTask(URL_D);
  await openDm();
  const rowD0 = await rowText(taskD0.id);
  check(!!rowD0 && rowD0.acts.includes('cancel') && !rowD0.acts.includes('pause'), 'resolving job row exposes Cancel only (no pause)', rowD0);
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskD0.id}"] [data-act="cancel"]`);
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.state === 'cancelled';
  }, taskD0.id, { timeout: 3000 });
  const taskD_cancelled = await page.evaluate((id) => window.__amvDownloadManager.get(id), taskD0.id);
  const taskC_still = await page.evaluate((id) => window.__amvDownloadManager.get(id), taskC0);
  check(!!taskD_cancelled && taskD_cancelled.state === 'cancelled' && !!taskC_still && taskC_still.state !== 'cancelled', 'Cancel stops only the targeted job', { d: taskD_cancelled, c: taskC_still });
  await openDm();
  const rowDc = await rowText(taskD0.id);
  check(!!rowDc && rowDc.state === 'Đã hủy', 'VI cancelled label in DM row', rowDc);
  await setLang('en');
  const rowDcen = await rowText(taskD0.id);
  check(!!rowDcen && rowDcen.state === 'Cancelled', 'EN cancelled label in DM row', rowDcen);
  await setLang('vi');
  // Pending resolve of cancelled D completing later must be ignored.
  await page.evaluate((u) => {
    window.__bgMock.finishResolve(u, { ok: true, kind: 'gdrive', norm: u, link: u, host: 'drive.google.com', gdriveType: 'file', gdriveId: 'demoHoldD0001', resourceKey: '', note: 'D' });
  }, URL_D);
  await sleep(250);
  const jobD_late2 = await page.evaluate((u) => window.__amvDowncodeJobs.list().find((j) => j.norm === u), URL_D);
  check(!!jobD_late2 && jobD_late2.state === 'cancelled', 'late result for cancelled job is ignored', jobD_late2);

  // Finish archive C -> Ready -> click opens extracted album.
  await page.evaluate(() => { window.__bgMock.archiveMode = 'done'; });
  const jobC_ready = await waitJob(URL_C, (j) => j.state === 'cached' && j.phase === 'ready');
  check(!!jobC_ready, 'archive job becomes Ready after download + extract + relist', jobC_ready);
  const taskC_ready = await page.evaluate((id) => window.__amvDownloadManager.get(id), taskC0);
  check(!!taskC_ready && taskC_ready.state === 'cached' && taskC_ready.phase === 'ready', 'archive DM task cached/ready', taskC_ready);
  const cResolvesBefore = await page.evaluate((u) => window.__bgMock.resolveSpawns.filter((x) => x === u).length, URL_C);
  await openDm();
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskC0}"] .dlMgrRowTitle`);
  await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show') && (document.getElementById('dcTitle') || {}).textContent.trim() === 'Archive Album C', null, { timeout: 4000 });
  const cOpened = await page.evaluate(() => ({ rows: document.querySelectorAll('#dcTracks .dcTrk').length, title: (document.getElementById('dcTitle') || {}).textContent.trim() }));
  check(cOpened.rows === 2 && cOpened.title === 'Archive Album C', 'clicking Ready archive job opens extracted album/tracklist', cOpened);
  const cResolvesAfter = await page.evaluate((u) => window.__bgMock.resolveSpawns.filter((x) => x === u).length, URL_C);
  check(cResolvesAfter === cResolvesBefore, 'archive Ready click does not re-resolve or re-prepare', { cResolvesBefore, cResolvesAfter });

  // Cancel during active archive prepare writes the existing .abort file + cleans status.
  const ARCH_E = 'demoArchE0001';
  const URL_E = dr(ARCH_E);
  const PENDING_E = {
    ok: true, pending: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ARCH_E, title: 'Archive E.zip',
    archivePath: '/tmp/amv-downcode-cache/gdrive-' + ARCH_E + '/archive.zip',
    extractDir: '/tmp/amv-downcode-cache/gdrive-' + ARCH_E + '/extracted',
    archiveExt: 'zip', archiveSize: 1000,
  };
  await page.evaluate(({ URL_E, ARCH_E, PENDING_E }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_E] = { res: { ok: true, kind: 'gdrive', norm: URL_E, link: URL_E, host: 'drive.google.com', gdriveType: 'file', gdriveId: ARCH_E, resourceKey: '', note: 'Archive E.zip' } };
    m.archiveMode = 'downloading';
    m.gd[ARCH_E] = { pending: true, pendingRes: PENDING_E, after: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ARCH_E, title: 'Archive E', nodes: m.mkNodes('ArchiveE', 1) } };
  }, { URL_E, ARCH_E, PENDING_E });
  await page.evaluate(() => { window.__bgMock.abortWrites = []; });
  await goDc();
  await submit(URL_E);
  const taskE0 = await (async () => {
    const id = await page.evaluate((u) => {
      const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === u);
      return list.length ? list[list.length - 1].id : '';
    }, URL_E);
    return id;
  })();
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.phase === 'downloading' && t.state === 'downloading';
  }, taskE0, { timeout: 6000 });
  await openDm();
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskE0}"] [data-act="cancel"]`);
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.state === 'cancelled';
  }, taskE0, { timeout: 3000 });
  await page.waitForFunction(() => window.__bgMock.abortWrites.some((p) => /\.abort$/.test(p)), null, { timeout: 3000 }).catch(() => {});
  const eCancel = await page.evaluate(() => ({
    aborts: window.__bgMock.abortWrites.slice(),
    statusKeys: Object.keys(window.__bgMock.statusRuntime || {}),
  }));
  check(eCancel.aborts.some((p) => /\.abort$/.test(p)), 'Cancel writes .abort file for archive Python process', eCancel.aborts);
  check(await page.evaluate((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.state === 'cancelled';
  }, taskE0), 'archive job cancelled in DM after Cancel', eCancel);
  await closeDm();

  // ================= 4. Failed job diagnostics: Xem chi tiết + Retry =================
  console.log('\n[4. Failed job: Xem chi tiết diagnostics modal + Retry]');
  const RETRY_G = 'demoRetry001';
  const URL_G = dr(RETRY_G);
  const QUOTA_BODY = '<!DOCTYPE html><html><head><title>Google Drive – Đã vượt quá hạn mức cho phép</title></head><body><p>Rất tiếc, hiện tại bạn không thể xem hoặc tải tệp này xuống.</p></body></html>';
  const QUOTA_DIAG = {
    source: 'gdrive', operation: 'gdlist', stage: 'list', code: 'quota', category: 'QUOTA_EXCEEDED', reasonKey: 'quota',
    httpStatus: 200, method: 'GET',
    url: 'https://drive.usercontent.google.com/download?id=' + RETRY_G,
    finalUrl: 'https://drive.usercontent.google.com/download?id=' + RETRY_G,
    contentType: 'text/html; charset=utf-8',
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, max-age=0' },
    body: QUOTA_BODY, bodyBytes: QUOTA_BODY.length, bodyTruncated: false,
    link: URL_G, error: 'Google Drive tạm giới hạn lượt tải, thử lại sau',
  };
  await page.evaluate(({ URL_G, RETRY_G, QUOTA_DIAG }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_G] = { res: { ok: true, kind: 'gdrive', norm: URL_G, link: URL_G, host: 'drive.google.com', gdriveType: 'file', gdriveId: RETRY_G, resourceKey: '', note: 'Retry.zip' } };
    m.gd[RETRY_G] = { errorRes: { ok: false, code: 'quota', error: 'Google Drive tạm giới hạn lượt tải, thử lại sau', diag: QUOTA_DIAG } };
  }, { URL_G, RETRY_G, QUOTA_DIAG });
  await goDc();
  await submit(URL_G);
  const jobG_err = await waitJob(URL_G, (j) => j.state === 'error' && j.phase === 'error');
  check(!!jobG_err, 'failed link job enters error state', jobG_err);
  const taskG_err = await dmTask(URL_G);
  check(!!taskG_err && taskG_err.state === 'error' && !!taskG_err.diag && taskG_err.diag.category === 'QUOTA_EXCEEDED', 'failed DM task keeps normalized diagnostics', taskG_err && { state: taskG_err.state, cat: taskG_err.diag && taskG_err.diag.category });
  await openDm();
  const rowG_err_vi = await rowText(taskG_err.id);
  check(!!rowG_err_vi && rowG_err_vi.state === 'Lỗi' && rowG_err_vi.details === 'Xem chi tiết' && rowG_err_vi.acts.includes('retry') && rowG_err_vi.acts.includes('cancel'), 'VI error row has localized label + Xem chi tiết/Retry/Cancel', rowG_err_vi);
  await setLang('en');
  const rowG_err_en = await rowText(taskG_err.id);
  check(!!rowG_err_en && rowG_err_en.state === 'Error' && rowG_err_en.details === 'View details', 'EN error row label + details button localized', rowG_err_en);
  await setLang('vi');
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskG_err.id}"] [data-act="details"]`);
  await page.waitForFunction(() => document.getElementById('dcDetailModal').classList.contains('open'), null, { timeout: 3000 });
  await sleep(220);
  const modal = await page.evaluate(() => {
    const meta = [...document.querySelectorAll('#dcDetailMeta .dcDetailMetaRow')].map((r) => [(r.querySelector('.dcDetailMetaKey') || {}).textContent || '', (r.querySelector('.dcDetailMetaVal') || {}).textContent || '']);
    const frame = document.getElementById('dcDetailFrame');
    return {
      open: document.getElementById('dcDetailModal').classList.contains('open'),
      title: (document.getElementById('dcDetailTitle') || {}).textContent || '',
      reason: (document.getElementById('dcDetailReason') || {}).textContent || '',
      meta: Object.fromEntries(meta),
      sandbox: frame ? frame.getAttribute('sandbox') : null,
      srcdoc: frame ? frame.srcdoc : '',
      raw: (document.getElementById('dcDetailRaw') || {}).textContent || '',
      tabs: [...document.querySelectorAll('#dcDetailModal [data-dc-detail-tab]')].map((b) => b.dataset.dcDetailTab),
    };
  });
  check(modal.open && modal.sandbox === '' && modal.srcdoc.includes('Rất tiếc') && modal.raw.includes('vượt quá hạn mức'), 'Xem chi tiết opens #dcDetailModal with sandboxed srcdoc + raw body', { open: modal.open, sandbox: modal.sandbox });
  check(modal.reason.includes('hạn mức') || modal.reason.toLowerCase().includes('quota'), 'details modal shows localized reason', modal.reason);
  check(modal.meta['Mã lỗi'] === 'quota' && modal.meta['Phân loại'] === 'QUOTA_EXCEEDED' && modal.meta['Mã HTTP'] === '200' && String(modal.meta['Content-Type']).includes('text/html'), 'details modal shows status/code/category/content-type', modal.meta);
  check(String(modal.meta['URL yêu cầu'] || '').includes('drive.usercontent.google.com'), 'details modal shows request URL', modal.meta['URL yêu cầu']);
  await page.click('#dcDetailModal [data-dc-detail-tab="raw"]');
  await sleep(60);
  const rawTab = await page.evaluate(() => ({
    rawHidden: document.getElementById('dcDetailRaw').hidden,
    frameHidden: document.getElementById('dcDetailFrame').hidden,
  }));
  check(rawTab.rawHidden === false && rawTab.frameHidden === true, 'raw view tab shows HTML/text body', rawTab);
  await page.keyboard.press('Escape');
  await sleep(100);
  check(await page.evaluate(() => !document.getElementById('dcDetailModal').classList.contains('open') && document.getElementById('dlMgrModal').classList.contains('open')), 'Escape closes details modal only, leaves Download Manager open');

  // Retry failed job -> mock now succeeds.
  await page.evaluate(({ RETRY_G }) => {
    const m = window.__bgMock;
    m.gd[RETRY_G] = {
      list: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: RETRY_G, title: 'Retried Album', total: 1, format: 'file', cacheKey: 'gdrive-' + RETRY_G, nodes: m.mkNodes('Retried', 1) },
    };
  }, { RETRY_G });
  const gSpawnsBeforeRetry = await page.evaluate((u) => window.__bgMock.resolveSpawns.filter((x) => x === u).length, URL_G);
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskG_err.id}"] [data-act="retry"]`);
  const jobG_ready = await waitJob(URL_G, (j) => j.state === 'cached' && j.phase === 'ready', 7000);
  check(!!jobG_ready, 'Retry re-runs failed job to Ready', jobG_ready);
  const gSpawnsAfterRetry = await page.evaluate((u) => window.__bgMock.resolveSpawns.filter((x) => x === u).length, URL_G);
  check(gSpawnsAfterRetry === gSpawnsBeforeRetry + 1, 'Retry ran resolve_input again for the failed job', { before: gSpawnsBeforeRetry, after: gSpawnsAfterRetry });
  await setLang('vi');
  await openDm();
  const rowG_ready = await rowText(taskG_err.id);
  check(!!rowG_ready && rowG_ready.state === 'Sẵn sàng', 'VI Ready label shown after retry succeeds', rowG_ready);
  await page.click(`#dlMgrList .dlMgrRow[data-id="${taskG_err.id}"] .dlMgrRowTitle`);
  await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show') && (document.getElementById('dcTitle') || {}).textContent.trim() === 'Retried Album', null, { timeout: 4000 });
  check(true, 'Ready retried job opens cached retried album');
  check(await page.evaluate(() => !document.getElementById('dlMgrModal').classList.contains('open')), 'clicking Ready retried job closes Download Manager');

  // ================= 5. Concurrency cap + duplicate link independence =================
  console.log('\n[5. Concurrency cap semantics + duplicate link jobs]');
  // Resolve/list tasks must not count toward the 2-download DM cap.
  const HOLD_H = dr('demoHoldH0001');
  await page.evaluate(({ HOLD_H }) => { window.__bgMock.resolveCfg[HOLD_H] = { hold: true }; }, { HOLD_H });
  await closeDm();
  await goDc();
  await submit(HOLD_H);
  await page.waitForFunction((u) => (window.__bgMock.pendingResolve[u] || []).length === 1, HOLD_H, { timeout: 3000 });
  const capRes = await page.evaluate(() => {
    const mgr = window.__amvDownloadManager;
    mgr.register({ id: 'cap-gen-1', key: 'cap-gen-1', title: 'Cap 1', source: 'archive', state: 'downloading', loaded: 1, total: 10 });
    mgr.register({ id: 'cap-gen-2', key: 'cap-gen-2', title: 'Cap 2', source: 'archive', state: 'downloading', loaded: 1, total: 10 });
    mgr.register({ id: 'cap-gen-3', key: 'cap-gen-3', title: 'Cap 3', source: 'archive', state: 'downloading', loaded: 0, total: 10 });
    const r = {
      g1: mgr.get('cap-gen-1').state,
      g2: mgr.get('cap-gen-2').state,
      g3: mgr.get('cap-gen-3').state,
      resolving: mgr.list().filter((t) => t.jobKind === 'linkjob' && t.state === 'resolving').length,
    };
    ['cap-gen-1', 'cap-gen-2', 'cap-gen-3'].forEach((id) => mgr.unregister(id));
    return r;
  });
  check(capRes.resolving >= 1 && capRes.g1 === 'downloading' && capRes.g2 === 'downloading' && capRes.g3 === 'queued', 'resolve/list jobs do not count toward the 2-download cap', capRes);
  await page.evaluate((u) => { window.__bgMock.finishResolve(u, { ok: false, code: 'invalid', error: 'Mock invalid input' }); }, HOLD_H);
  await waitJob(HOLD_H, (j) => j.state === 'error');

  // Archive download waits for a free global scheduler slot, then starts; cap stays <= 2.
  const ARCH_I = 'demoArchI0001';
  const URL_I = dr(ARCH_I);
  const PENDING_I = {
    ok: true, pending: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ARCH_I, title: 'Archive I.zip',
    archivePath: '/tmp/amv-downcode-cache/gdrive-' + ARCH_I + '/archive.zip',
    extractDir: '/tmp/amv-downcode-cache/gdrive-' + ARCH_I + '/extracted',
    archiveExt: 'zip', archiveSize: 1000,
  };
  await page.evaluate(({ URL_I, ARCH_I, PENDING_I }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_I] = { res: { ok: true, kind: 'gdrive', norm: URL_I, link: URL_I, host: 'drive.google.com', gdriveType: 'file', gdriveId: ARCH_I, resourceKey: '', note: 'Archive I.zip' } };
    m.archiveMode = 'downloading';
    m.gd[ARCH_I] = { pending: true, pendingRes: PENDING_I, after: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ARCH_I, title: 'Archive I', nodes: m.mkNodes('ArchiveI', 1) } };
    window.__testSlotReleases = [];
    window.__testSlotReleases.push(window.__amvDlSched.tryAcquire('cap:slotA', { kind: 'test' }));
    window.__testSlotReleases.push(window.__amvDlSched.tryAcquire('cap:slotB', { kind: 'test' }));
  }, { URL_I, ARCH_I, PENDING_I });
  const prepSpawnsBefore = await page.evaluate(() => window.__bgMock.gdprepareSpawns.length);
  await goDc();
  await submit(URL_I);
  const taskI0 = await (async () => {
    const id = await page.evaluate((u) => {
      const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === u);
      return list.length ? list[list.length - 1].id : '';
    }, URL_I);
    return id;
  })();
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.state === 'queued' && t.phase === 'downloading';
  }, taskI0, { timeout: 6000 });
  await sleep(650);
  const queuedI = await page.evaluate(({ id, before }) => ({
    spawns: window.__bgMock.gdprepareSpawns.length - before,
    task: window.__amvDownloadManager.get(id),
    active: window.__amvDlSched.activeCount(),
  }), { id: taskI0, before: prepSpawnsBefore });
  check(queuedI.spawns === 0 && queuedI.task.state === 'queued' && queuedI.task.phase === 'downloading' && queuedI.active <= 2, 'archive download waits while 2 global download slots are busy', queuedI);
  // Free one slot -> gdprepare starts.
  await page.evaluate(() => { const r = window.__testSlotReleases.shift(); if (r) r(); });
  await page.waitForFunction((id) => {
    const t = window.__amvDownloadManager.get(id);
    return t && t.state === 'downloading' && t.phase === 'downloading';
  }, taskI0, { timeout: 5000 });
  const startedI = await page.evaluate(({ id, before }) => ({
    spawns: window.__bgMock.gdprepareSpawns.length - before,
    task: window.__amvDownloadManager.get(id),
    active: window.__amvDlSched.activeCount(),
  }), { id: taskI0, before: prepSpawnsBefore });
  check(startedI.spawns === 1 && startedI.task.state === 'downloading' && startedI.active <= 2, 'archive download starts only after a global download slot frees', startedI);
  await page.evaluate(() => { window.__bgMock.archiveMode = 'done'; window.__amvDlSched.tryAcquire('cap:slotC', { kind: 'test' }); });
  const jobI_ready = await waitJob(URL_I, (j) => j.state === 'cached' && j.phase === 'ready', 6000);
  check(!!jobI_ready, 'archive job finishes ready after slot available', jobI_ready);
  await page.evaluate(() => {
    for (const r of window.__testSlotReleases) { try { if (r) r(); } catch (e) {} }
    window.__testSlotReleases = [];
  });

  // Same link submitted twice -> two independent job rows (no merge).
  const DUP = 'demoDupLink01';
  const URL_DUP = dr(DUP);
  await page.evaluate(({ URL_DUP, DUP }) => {
    const m = window.__bgMock;
    m.resolveCfg[URL_DUP] = { res: { ok: true, kind: 'gdrive', norm: URL_DUP, link: URL_DUP, host: 'drive.google.com', gdriveType: 'file', gdriveId: DUP, resourceKey: '', note: 'Duplicate Album' } };
    m.gd[DUP] = { list: { ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: DUP, title: 'Duplicate Album', total: 1, format: 'file', cacheKey: 'gdrive-' + DUP, nodes: m.mkNodes('Duplicate', 1) } };
  }, { URL_DUP, DUP });
  const dupCountBefore = await page.evaluate((u) => window.__amvDowncodeJobs.list().filter((j) => j.norm === u).length, URL_DUP);
  await goDc();
  await submit(URL_DUP);
  await submit(URL_DUP);
  const dupJobs = await page.waitForFunction((u) => {
    const list = window.__amvDowncodeJobs.list().filter((j) => j.norm === u && j.state === 'cached' && j.phase === 'ready');
    return list.length === 2 ? list : null;
  }, URL_DUP, { timeout: 6000 }).then((h) => h.jsonValue()).catch(() => null);
  check(!!dupJobs && dupJobs.length === 2 && dupJobs[0].id !== dupJobs[1].id, 'submitting the same link twice creates two independent job rows', dupJobs);
  const dupTaskCount = await page.evaluate((ids) => ids.filter((id) => !!window.__amvDownloadManager.get(id)).length, dupJobs ? dupJobs.map((j) => j.id) : []);
  check(dupJobs && dupTaskCount === 2, 'both duplicate-link jobs remain tracked in Download Manager', dupTaskCount);
  check(await page.evaluate(() => window.__amvDownloadManager.list().filter((t) => t.jobKind === 'linkjob').length >= 2), 'linkjob tasks are present in DM registry');

  check(pageErrors.length === 0, 'zero page errors (' + pageErrors.slice(0, 3).join('; ') + ')');
  check(consoleErrors.length === 0, 'zero console errors (' + consoleErrors.slice(0, 3).join('; ') + ')');

  await page.close();
  await browser.close();
  srv.close();
  rmSync(FS, { recursive: true, force: true });
}

try {
  await runPlaywright();
} catch (e) {
  fail++;
  console.error('FATAL', e && e.stack || e);
}
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
