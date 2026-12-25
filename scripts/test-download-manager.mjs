#!/usr/bin/env node
/**
 * NB-108: Download Manager UI + engine tests.
 * Static checks + real Chrome/Playwright:
 *  - footer button/badge/progress, panel open/close, live in-place progress
 *  - pause/resume/cancel/retry real hooks + paused tasks not auto-restarted
 *  - sync-status fallback rows, bulk controls, clear completed, VI/EN labels
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname as pathDirname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const SRC = join(__dirname, '..', 'src');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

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
const manifest = JSON.parse(readFileSync(join(SRC, 'build.manifest.json'), 'utf8'));
const cssIdx = manifest.css.indexOf('src/features/library-shell/library-shell.css');
const dmCssIdx = manifest.css.indexOf('src/features/download-manager/download-manager.css');
const logicIdx = manifest.mainScript.indexOf('src/features/sync-status/sync-status.logic.js');
const dmLogicIdx = manifest.mainScript.indexOf('src/features/download-manager/download-manager.logic.js');
const dmViewIdx = manifest.mainScript.indexOf('src/features/download-manager/download-manager.view.js');
check(dmCssIdx > cssIdx && cssIdx >= 0, 'manifest: download-manager.css is loaded after library-shell.css');
check(dmLogicIdx > logicIdx && logicIdx >= 0, 'manifest: download-manager.logic.js loads after sync-status/downcode/buffer modules');
check(dmViewIdx > dmLogicIdx && dmViewIdx >= 0, 'manifest: download-manager.view.js loads after logic');
check(existsSync(join(SRC, 'features/download-manager/download-manager.logic.js')), 'download-manager.logic.js exists');
check(existsSync(join(SRC, 'features/download-manager/download-manager.view.js')), 'download-manager.view.js exists');
check(existsSync(join(SRC, 'features/download-manager/download-manager.css')), 'download-manager.css exists');
for (const s of [
  'id="libNavDownloadsBtn"',
  'class="libNavBtn libNavDlMgrBtn"',
  'id="libNavDlMgrBadge"',
  'data-i18n="dlmgr.title"',
  'id="dlMgrModal"',
  'id="dlMgrPauseAll"',
  'id="dlMgrResumeAll"',
  'id="dlMgrClearDone"',
  'id="dlMgrEmpty"',
  'window.__amvDownloadManager =',
  'function bufPauseByKey',
  'function bufCancelByKey',
  'function bufPauseEntry',
  'function dcPauseTask',
  'function dcResumeTask',
  'function dcCancelTask',
  'function dcRetryTask',
  'dlMgrPauseDerived',
  'dlMgrSyncFromStatus',
  'pauseAll: dlMgrPauseAll',
  'resumeAll: dlMgrResumeAll',
  'clearCompleted: dlMgrClearCompleted',
]) {
  check(html.includes(s), 'built index.html contains: ' + s);
}
check(/libNavFoot[\s\S]*libNavDownloadsBtn[\s\S]*libNavSettings/.test(html), 'footer: Downloads button sits before Settings inside .libNavFoot');

// ---------------- Playwright harness ----------------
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
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    } catch (e) {}
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch (e) { return null; }
}

async function runPlaywright() {
  const browser = await launchBrowser();
  if (!browser) {
    console.log('SKIP playwright (browser unavailable)');
    return;
  }
  const FS = '/tmp/amv-download-manager-mockfs';
  rmSync(FS, { recursive: true, force: true });
  mkdirSync(FS + '/tmp/amv-buffer-cache', { recursive: true });
  mkdirSync(FS + '/tmp/amv-downcode-cache', { recursive: true });
  const disk = (p) => FS + String(p || '');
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

  const page = await browser.newPage({ viewport: { width: 1320, height: 860 } });
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const ok = (o) => Object.assign({ success: true }, o || {});
    if (method === 'playback.getState') return ok({ state: 'stopped' });
    if (method === 'playback.getCurrentTrack') return ok({ found: false });
    if (method === 'playback.getCurrentTrackIndex') return ok({ found: false });
    if (method === 'playback.getPosition') return ok({ position: 0, duration: 200 });
    if (method === 'playback.getVolume') return ok({ volume: 70 });
    if (method === 'playback.getPlaybackOrder' || method === 'playback.getPlaybackOrder') return ok({ order: 'default', name: 'default', index: 0 });
    if (method === 'playback.getOutputDevices') return ok({ devices: [], active: '' });
    if (method === 'titleformat.eval') return ok({ result: '' });
    if (method === 'lyrics.get') return ok({ available: false });
    if (method === 'queue.get') return ok({ items: [] });
    if (method === 'playlist.getAll') return ok({ playlists: [{ index: 0, guid: 'g1', name: 'Chill', trackCount: 0, isActive: true, isLocked: false, isAutoplaylist: false }] });
    if (method === 'playlist.getTracks' || method === 'playlist.getItems') return ok({ tracks: [], total: 0 });
    if (method === 'playlist.getActive') return ok({ playlist: { guid: 'g1', name: 'Chill', trackCount: 0 }, guid: 'g1', name: 'Chill' });
    if (method === 'playlist.create') return ok({ guid: 'g-new' });
    if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') return ok({ addedCount: (params.paths || []).length });
    if (method === 'http.get') {
      const u = String(params.url || '');
      if (/^http:\/\/127\.0\.0\.1:\d+\/(?:health|ping)/i.test(u)) return ok({ status: 200, body: '{"ok":true}' });
      return { success: false, status: 404, body: '' };
    }
    if (method === 'file.getInfo') {
      const p = disk(params.path);
      if (!existsSync(p)) return ok({ exists: false });
      const s = statSync(p);
      return ok({ exists: true, isFile: s.isFile(), size: s.size, modified: s.mtimeMs });
    }
    if (method === 'file.exists') {
      const p = String(params.path || '');
      if (p === '/usr/bin/curl' || p === '/usr/bin/python3' || p === 'python' || p === 'python3') return ok({ exists: true });
      return ok({ exists: existsSync(disk(p)) });
    }
    if (method === 'file.read') {
      const p = disk(params.path);
      if (!existsSync(p)) return { success: false };
      return ok({ content: readFileSync(p, 'utf8') });
    }
    if (method === 'file.write') {
      const p = disk(params.path);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, params.content || '');
      return ok();
    }
    if (method === 'file.delete') {
      try { rmSync(disk(params.path), { force: true }); } catch (e) {}
      return ok();
    }
    if (method === 'file.mkdir') {
      try { mkdirSync(disk(params.path), { recursive: true }); } catch (e) {}
      return ok();
    }
    if (method === 'file.list') return ok({ files: [] });
    if (method === 'shell.spawn') return ok({ exitCode: 0 });
    return ok();
  });

  await page.addInitScript(() => {
    try { localStorage.clear(); } catch (e) {}
    window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
    window.__AMV_OTA_APPLY_DELAY_MS = 600000;
    window.fb2k = {
      invoke: (m, p) => window.__hostCall(m, p || {}),
      on: () => () => {},
      off: () => {},
    };
  });

  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
  await page.waitForFunction(() => !!(window.__amvDownloadManager && window.__amvLang && window.__amvDownloadManagerUI), null, { timeout: 20000 });
  await sleep(300);

  // --- 1. Sidebar button + initial empty state / VI labels ---
  const init = await page.evaluate(() => {
    const b = document.getElementById('libNavDownloadsBtn');
    const s = document.getElementById('libNavSettings');
    const foot = document.querySelector('.libNavFoot');
    const nb = b ? b.getBoundingClientRect() : null;
    const ns = s ? s.getBoundingClientRect() : null;
    const badge = document.getElementById('libNavDlMgrBadge');
    const lbl = b ? b.querySelector('.libNavLblTxt') : null;
    return {
      exists: !!b,
      inFoot: !!(foot && b && foot.contains(b)),
      visible: !!nb && nb.width > 0 && nb.height > 0,
      aboveSettings: !!(nb && ns && nb.bottom <= ns.top + 1),
      hasIco: !!(b && b.querySelector('.libNavIco')),
      hasLbl: !!(lbl && lbl.getAttribute('data-i18n') === 'dlmgr.title'),
      labelVi: lbl ? (lbl.textContent || '').trim() : '',
      badgeHidden: !!(badge && badge.hidden),
      lang: window.__amvLang.get(),
    };
  });
  check(init.exists && init.inFoot && init.visible, 'sidebar: #libNavDownloadsBtn visible inside .libNavFoot', init);
  check(init.aboveSettings, 'sidebar: Downloads button sits above #libNavSettings without overlap', init);
  check(init.hasIco && init.hasLbl, 'sidebar: button has .libNavIco + inner data-i18n label');
  check(init.labelVi === 'Đang tải', 'sidebar: VI label is "Đang tải"', init.labelVi);
  check(init.badgeHidden, 'sidebar: active badge hidden when 0 downloads');

  await page.click('#libNavDownloadsBtn');
  await page.waitForFunction(() => document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 3000 });
  const emptyVi = await page.evaluate(() => ({
    open: document.getElementById('dlMgrModal').classList.contains('open'),
    emptyShown: !document.getElementById('dlMgrEmpty').hidden,
    emptyText: (document.getElementById('dlMgrEmpty').textContent || '').trim(),
    title: (document.getElementById('dlMgrTitle').textContent || '').trim(),
    pauseAll: (document.getElementById('dlMgrPauseAll').textContent || '').trim(),
    resumeAll: (document.getElementById('dlMgrResumeAll').textContent || '').trim(),
    clearDone: (document.getElementById('dlMgrClearDone').textContent || '').trim(),
  }));
  check(emptyVi.open && emptyVi.emptyShown, 'panel: opens from footer button with empty state');
  check(emptyVi.emptyText === 'Không có tiến trình tải nào', 'panel: VI empty state text', emptyVi.emptyText);
  check(emptyVi.title === 'Đang tải', 'panel: VI title', emptyVi.title);
  check(emptyVi.pauseAll === 'Tạm dừng tất cả' && emptyVi.resumeAll === 'Tiếp tục tất cả' && emptyVi.clearDone === 'Xóa đã xong', 'panel: VI bulk controls labels', emptyVi);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 2000 });
  check(await page.evaluate(() => !document.getElementById('dlMgrModal').classList.contains('open') && document.getElementById('dlMgrModal').getAttribute('aria-hidden') === 'true'), 'panel: Escape closes the modal');

  // --- 2. Register tasks with real custom hooks ---
  const MB = 1024 * 1024;
  await page.evaluate((MB) => {
    window.__dmTestCalls = { t1: { pause: 0, resume: 0, cancel: 0, retry: 0 }, t2: { pause: 0, resume: 0, cancel: 0, retry: 0 }, t3: { pause: 0, resume: 0, cancel: 0, retry: 0 }, t4: { pause: 0, resume: 0, cancel: 0, retry: 0 } };
    const mkHooks = (id) => ({
      pause() { window.__dmTestCalls[id].pause++; },
      resume() { window.__dmTestCalls[id].resume++; },
      cancel() { window.__dmTestCalls[id].cancel++; },
      retry() { window.__dmTestCalls[id].retry++; },
    });
    const mgr = window.__amvDownloadManager;
    mgr.register(Object.assign({
      id: 't1', key: 't1', title: 'Midnight Track', artist: 'Artist A', album: 'Album A',
      source: 'archive', format: 'FLAC', state: 'downloading',
      loaded: 42 * MB, total: 100 * MB, pct: 42, url: 'https://archive.org/download/demo/Midnight.flac',
    }, mkHooks('t1')));
    mgr.register(Object.assign({
      id: 't2', key: 't2', title: 'Local Drive Song', artist: 'Artist B', album: 'Album B',
      source: 'gdrive', format: 'MP3', state: 'downloading',
      loaded: 10 * MB, total: 50 * MB, pct: 20,
    }, mkHooks('t2')));
    mgr.register(Object.assign({
      id: 't3', key: 't3', title: 'Transfer Track', artist: 'Artist C', album: 'Album C',
      source: 'transfer', format: 'WAV', state: 'queued',
      loaded: 0, total: 20 * MB, pct: 0,
    }, mkHooks('t3')));
    mgr.register(Object.assign({
      id: 't4', key: 't4', title: 'Broken Track', artist: 'Artist D', album: 'Album D',
      source: 'downcode', format: 'FLAC', state: 'error',
      loaded: 5 * MB, total: 10 * MB, pct: 50, error: 'Network error',
    }, mkHooks('t4')));
  }, MB);
  await sleep(120);

  const sideActive = await page.evaluate(() => {
    const badge = document.getElementById('libNavDlMgrBadge');
    const b = document.getElementById('libNavDownloadsBtn');
    const fill = b.querySelector('.libNavDlBar > i');
    return { badge: (badge.textContent || '').trim(), hidden: badge.hidden, activeClass: b.classList.contains('libNav-dl-active'), width: fill ? fill.style.width : '' };
  });
  check(!sideActive.hidden && sideActive.badge === '3', 'sidebar: badge shows active count 3 (2 downloading + 1 queued)', sideActive);
  check(sideActive.activeClass && sideActive.width !== '' && sideActive.width !== '0%', 'sidebar: bottom progress bar active while downloading', sideActive);

  if (process.env.NB108_SHOT_DIR) {
    await page.screenshot({ path: join(process.env.NB108_SHOT_DIR, 'nb108-sidebar.png') });
  }

  // --- 3. Open panel, rows + progress + in-place update ---
  await page.click('#libNavDownloadsBtn');
  await page.waitForFunction(() => document.getElementById('dlMgrModal').classList.contains('open') && document.querySelectorAll('#dlMgrList .dlMgrRow').length === 4, null, { timeout: 3000 });
  const rows0 = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    window.__dmRowRef = row;
    window.__dmFillRef = row && row.querySelector('.dlMgrProgressFill');
    window.__dmPctRef = row && row.querySelector('.dlMgrPct');
    window.__dmBytesRef = row && row.querySelector('.dlMgrBytes');
    const t = (sel) => (row && row.querySelector(sel) ? (row.querySelector(sel).textContent || '').trim() : '');
    const rowOf = (id) => document.querySelector('#dlMgrList .dlMgrRow[data-id="' + id + '"]');
    return {
      count: document.querySelectorAll('#dlMgrList .dlMgrRow').length,
      title: t('.dlMgrRowTitle'),
      meta: t('.dlMgrRowMeta'),
      fmt: t('.dlMgrFmt'),
      state: t('.dlMgrState'),
      pct: t('.dlMgrPct'),
      bytes: t('.dlMgrBytes'),
      width: row ? row.querySelector('.dlMgrProgressFill').style.width : '',
      hasBar: !!(row && row.querySelector('.dlMgrProgress')),
      t2Source: (rowOf('t2').querySelector('.dlMgrRowMeta').textContent || '').trim(),
      t3State: (rowOf('t3').querySelector('.dlMgrState').textContent || '').trim(),
      t4Retry: !!(rowOf('t4') && rowOf('t4').querySelector('[data-act="retry"]')),
      t4Cancel: !!(rowOf('t4') && rowOf('t4').querySelector('[data-act="cancel"]')),
    };
  });
  check(rows0.count === 4, 'panel: renders 4 live task rows', rows0.count);
  check(rows0.title === 'Midnight Track' && rows0.meta.includes('Artist A') && rows0.meta.includes('Album A') && rows0.meta.includes('Archive.org'), 'row: title + artist/album/source', rows0);
  check(rows0.fmt === 'FLAC' && rows0.state === 'Đang tải' && rows0.pct === '42%', 'row: format/state/percent badges', rows0);
  check(rows0.hasBar && rows0.width === '42%', 'row: progress bar at 42%', rows0);
  check(/42\.0\s*\/\s*100\.0\s*MB/.test(rows0.bytes), 'row: loaded MB / total MB text', rows0.bytes);
  check(rows0.t2Source.includes('G-Drive'), 'row: G-Drive source label', rows0.t2Source);
  check(rows0.t3State === 'Đang chờ', 'row: queued state label', rows0.t3State);
  check(rows0.t4Retry && rows0.t4Cancel, 'row: errored task shows Retry + Cancel');

  if (process.env.NB108_SHOT_DIR) {
    await sleep(350);
    await page.screenshot({ path: join(process.env.NB108_SHOT_DIR, 'nb108-panel.png') });
  }

  // Live in-place progress update (no row recreation)
  await page.evaluate((MB) => {
    window.__amvDownloadManager.update('t1', { loaded: 63 * MB, total: 100 * MB });
  }, MB);
  await sleep(80);
  const live = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    const sameRow = row && row === window.__dmRowRef;
    const sameFill = row && row.querySelector('.dlMgrProgressFill') === window.__dmFillRef;
    const samePct = row && row.querySelector('.dlMgrPct') === window.__dmPctRef;
    const sameBytes = row && row.querySelector('.dlMgrBytes') === window.__dmBytesRef;
    return {
      sameRow, sameFill, samePct, sameBytes, connected: !!(row && row.isConnected),
      width: row ? row.querySelector('.dlMgrProgressFill').style.width : '',
      pct: row ? (row.querySelector('.dlMgrPct').textContent || '').trim() : '',
      bytes: row ? (row.querySelector('.dlMgrBytes').textContent || '').trim() : '',
    };
  });
  check(live.sameRow && live.sameFill && live.samePct && live.sameBytes && live.connected, 'live update: row/fill/pct/bytes DOM nodes updated in place', live);
  check(live.width === '63%' && live.pct === '63%' && /63\.0\s*\/\s*100\.0\s*MB/.test(live.bytes), 'live update: progress width/text update to 63%', live);

  // --- 4. Pause -> hook + paused state + not auto-restarted ---
  await page.click('#dlMgrList .dlMgrRow[data-id="t1"] [data-act="pause"]');
  await page.waitForFunction(() => window.__amvDownloadManager.get('t1').state === 'paused', null, { timeout: 3000 });
  const paused = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    return {
      calls: window.__dmTestCalls.t1.pause,
      state: window.__amvDownloadManager.get('t1').state,
      rowState: (row.querySelector('.dlMgrState').textContent || '').trim(),
      hasResume: !!row.querySelector('[data-act="resume"]'),
      hasPause: !!row.querySelector('[data-act="pause"]'),
      hasCancel: !!row.querySelector('[data-act="cancel"]'),
      width: row.querySelector('.dlMgrProgressFill').style.width,
    };
  });
  check(paused.calls === 1 && paused.state === 'paused', 'pause: invokes task pause hook and sets state paused', paused);
  check(paused.rowState === 'Tạm dừng' && paused.hasResume && paused.hasCancel && !paused.hasPause, 'pause: row shows Paused + Resume/Cancel buttons', paused);
  check(paused.width === '63%', 'pause: keeps progress while paused', paused.width);

  const notResurrected = await page.evaluate(async () => {
    // Simulate sync-status mirroring and scheduler reconcile ticks while paused.
    window.__amvSyncStatus.report({ url: 'https://archive.org/download/demo/Midnight.flac' }, { state: 'downloading', channel: 'archive', loaded: 70 * 1024 * 1024, total: 100 * 1024 * 1024 });
    window.__amvDownloadManager.reconcile();
    await new Promise((r) => setTimeout(r, 900));
    return { state: window.__amvDownloadManager.get('t1').state, resumeCalls: window.__dmTestCalls.t1.resume, pauseCalls: window.__dmTestCalls.t1.pause };
  });
  check(notResurrected.state === 'paused' && notResurrected.resumeCalls === 0, 'pause: sync mirror/reconcile do not auto-restart a paused task', notResurrected);
  const promotedAfterPause = await page.evaluate(() => window.__amvDownloadManager.get('t3').state);
  check(promotedAfterPause === 'downloading', 'pause: pausing one active task promotes the next queued task immediately (t3 downloading)', promotedAfterPause);

  // --- 5. Resume -> hook + queued (2 slots already active) ---
  await page.click('#dlMgrList .dlMgrRow[data-id="t1"] [data-act="resume"]');
  await page.waitForFunction(() => window.__amvDownloadManager.get('t1').state === 'queued', null, { timeout: 3000 });
  const resumed = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    return {
      calls: window.__dmTestCalls.t1.resume,
      state: window.__amvDownloadManager.get('t1').state,
      rowState: (row.querySelector('.dlMgrState').textContent || '').trim(),
      hasPause: !!row.querySelector('[data-act="pause"]'),
      hasResume: !!row.querySelector('[data-act="resume"]'),
      downloading: window.__amvDownloadManager.list().filter((t) => t.state === 'downloading').length,
    };
  });
  check(resumed.calls === 1 && resumed.state === 'queued' && resumed.rowState === 'Đang chờ' && resumed.hasPause && !resumed.hasResume && resumed.downloading === 2, 'resume: invokes resume hook and queues task while 2 slots are active', resumed);

  // --- 6. Cancel -> hook + cancelled state + Retry ---
  await page.click('#dlMgrList .dlMgrRow[data-id="t1"] [data-act="cancel"]');
  await page.waitForFunction(() => window.__amvDownloadManager.get('t1').state === 'cancelled', null, { timeout: 3000 });
  const cancelled = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    const badge = document.getElementById('libNavDlMgrBadge');
    return {
      calls: window.__dmTestCalls.t1.cancel,
      state: window.__amvDownloadManager.get('t1').state,
      rowState: (row.querySelector('.dlMgrState').textContent || '').trim(),
      hasRetry: !!row.querySelector('[data-act="retry"]'),
      hasCancel: !!row.querySelector('[data-act="cancel"]'),
      badge: (badge.textContent || '').trim(),
    };
  });
  check(cancelled.calls === 1 && cancelled.state === 'cancelled' && cancelled.rowState === 'Đã hủy' && cancelled.hasRetry && !cancelled.hasCancel, 'cancel: invokes cancel hook and shows Retry button', cancelled);
  check(cancelled.badge === '2', 'cancel: removes task from active badge count', cancelled.badge);

  // --- 7. Retry on cancelled + on errored task (respects the 2-slot cap) ---
  await page.click('#dlMgrList .dlMgrRow[data-id="t1"] [data-act="retry"]');
  await page.waitForFunction(() => window.__amvDownloadManager.get('t1').state === 'queued', null, { timeout: 3000 });
  const retried1 = await page.evaluate(() => ({ calls: window.__dmTestCalls.t1.retry, state: window.__amvDownloadManager.get('t1').state, hasPause: !!document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"] [data-act="pause"]'), downloading: window.__amvDownloadManager.list().filter((t) => t.state === 'downloading').length }));
  check(retried1.calls === 1 && retried1.state === 'queued' && retried1.hasPause && retried1.downloading === 2, 'retry (cancelled): invokes retry hook and queues task without exceeding the 2-slot cap', retried1);

  await page.click('#dlMgrList .dlMgrRow[data-id="t4"] [data-act="retry"]');
  await page.waitForFunction(() => window.__amvDownloadManager.get('t4').state === 'queued', null, { timeout: 3000 });
  const retried4 = await page.evaluate(() => ({ calls: window.__dmTestCalls.t4.retry, state: window.__amvDownloadManager.get('t4').state, rowState: (document.querySelector('#dlMgrList .dlMgrRow[data-id="t4"] .dlMgrState').textContent || '').trim() }));
  check(retried4.calls === 1 && retried4.state === 'queued' && retried4.rowState === 'Đang chờ', 'retry (errored): invokes retry hook and queues task while 2 slots are active', retried4);

  // --- 8. Bulk pause all / resume all ---
  await page.click('#dlMgrPauseAll');
  await page.waitForFunction(() => window.__amvDownloadManager.list().every((t) => t.state === 'paused' || t.state === 'cached' || t.state === 'cancelled'), null, { timeout: 3000 });
  const allPaused = await page.evaluate(() => ({
    states: window.__amvDownloadManager.list().map((t) => t.state),
    pauseCalls: { t1: window.__dmTestCalls.t1.pause, t2: window.__dmTestCalls.t2.pause, t3: window.__dmTestCalls.t3.pause, t4: window.__dmTestCalls.t4.pause },
    badge: (document.getElementById('libNavDlMgrBadge').textContent || '').trim(),
    resumeAllDisabled: document.getElementById('dlMgrResumeAll').disabled,
  }));
  check(allPaused.states.filter((s) => s === 'paused').length === 4 && allPaused.pauseCalls.t2 === 1 && allPaused.pauseCalls.t3 === 1 && allPaused.pauseCalls.t4 === 1, 'pause all: pauses every active task via hooks', allPaused);
  check(allPaused.badge === '4' && !allPaused.resumeAllDisabled, 'pause all: active badge counts paused tasks and Resume all enabled', allPaused);
  const pausedHeader = await page.evaluate(() => (document.getElementById('dlMgrSummary').textContent || '').trim());
  check(/^0 đang tải/.test(pausedHeader) && pausedHeader.includes('4 tạm dừng'), 'pause all: header shows 0 đang tải and 4 tạm dừng', pausedHeader);
  const pausedDownloading = await page.evaluate(() => window.__amvDownloadManager.list().filter((t) => t.state === 'downloading').length);
  check(pausedDownloading === 0, 'pause all: zero tasks remain in downloading state', pausedDownloading);

  await page.click('#dlMgrResumeAll');
  await page.waitForFunction(() => window.__amvDownloadManager.list().filter((t) => t.state === 'paused').length === 0, null, { timeout: 3000 });
  await sleep(120);
  const allResumed = await page.evaluate(() => ({
    states: window.__amvDownloadManager.list().map((t) => t.state),
    downloading: window.__amvDownloadManager.list().filter((t) => t.state === 'downloading').length,
    queued: window.__amvDownloadManager.list().filter((t) => t.state === 'queued').length,
    header: (document.getElementById('dlMgrSummary').textContent || '').trim(),
    resumeCalls: { t1: window.__dmTestCalls.t1.resume, t2: window.__dmTestCalls.t2.resume, t3: window.__dmTestCalls.t3.resume, t4: window.__dmTestCalls.t4.resume },
  }));
  check(allResumed.downloading === 2 && allResumed.queued === 2 && allResumed.resumeCalls.t2 === 1 && allResumed.resumeCalls.t3 === 1 && allResumed.resumeCalls.t4 === 1, 'resume all: resumes via hooks but only 2 active download at once, rest queued', allResumed);
  check(allResumed.header.includes('2 đang tải') && allResumed.header.includes('2 đang chờ'), 'resume all: header reports "2 đang tải · 2 đang chờ"', allResumed.header);

  // --- 9. Clear completed removes completed/cancelled rows ---
  await page.evaluate(() => {
    window.__amvDownloadManager.register({ id: 'done1', key: 'done1', title: 'Done Song', source: 'archive', format: 'FLAC', state: 'cached', loaded: 10 * 1024 * 1024, total: 10 * 1024 * 1024 });
    window.__amvDownloadManager.cancel('t2');
  });
  await sleep(120);
  const beforeClear = await page.evaluate(() => ({
    count: document.querySelectorAll('#dlMgrList .dlMgrRow').length,
    clearDisabled: document.getElementById('dlMgrClearDone').disabled,
  }));
  check(beforeClear.count === 5 && !beforeClear.clearDisabled, 'clear completed: completed + cancelled rows present before clear', beforeClear);
  await page.click('#dlMgrClearDone');
  await sleep(120);
  const afterClear = await page.evaluate(() => ({
    count: document.querySelectorAll('#dlMgrList .dlMgrRow').length,
    ids: [...document.querySelectorAll('#dlMgrList .dlMgrRow')].map((r) => r.dataset.id),
    states: window.__amvDownloadManager.list().map((t) => ({ id: t.id, state: t.state })),
  }));
  check(afterClear.count === 3 && !afterClear.ids.includes('done1') && !afterClear.ids.includes('t2'), 'clear completed: removes cached + cancelled rows, keeps active rows', afterClear);
  check(afterClear.states.every((t) => ['downloading', 'queued', 'paused'].includes(t.state)), 'clear completed: active tasks remain in registry', afterClear.states);

  // --- 10. Sync-status fallback (no registered hooks) ---
  await page.evaluate(() => {
    // Free the second global slot so the fallback row can start downloading.
    for (const t of window.__amvDownloadManager.list()) {
      if (t.id !== 't1') window.__amvDownloadManager.unregister(t.id);
    }
    window.__amvSyncStatus.report({ url: 'https://archive.org/download/fallback-album/Fallback%20Song.flac' }, {
      state: 'downloading', channel: 'archive', loaded: 12 * 1024 * 1024, total: 40 * 1024 * 1024, pct: 30,
    });
  });
  await sleep(180);
  const fallback = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id^="sync:"]');
    const task = window.__amvDownloadManager.list().find((t) => String(t.id).startsWith('sync:'));
    return {
      rowExists: !!row,
      id: task ? task.id : '',
      state: task ? task.state : '',
      pct: row ? (row.querySelector('.dlMgrPct').textContent || '').trim() : '',
      source: row ? (row.querySelector('.dlMgrRowMeta').textContent || '').trim() : '',
      width: row ? row.querySelector('.dlMgrProgressFill').style.width : '',
      hasPause: !!(row && row.querySelector('[data-act="pause"]')),
      pctFromSync: window.__amvSyncStatus.get({ url: 'https://archive.org/download/fallback-album/Fallback%20Song.flac' }).pct,
    };
  });
  check(fallback.rowExists && fallback.hasPause && fallback.state === 'downloading', 'sync fallback: creates live row from sync-status store with derived controls', fallback);
  check(fallback.width === '30%' && fallback.pct === '30%' && fallback.source.includes('Archive.org'), 'sync fallback: shows live 30% + Archive.org source', fallback);

  // fallback pause/resume/cancel controls work (derived; no custom hooks)
  await page.click('#dlMgrList .dlMgrRow[data-id^="sync:"] [data-act="pause"]');
  await page.waitForFunction(() => {
    const t = window.__amvDownloadManager.list().find((x) => String(x.id).startsWith('sync:'));
    return t && t.state === 'paused';
  }, null, { timeout: 3000 });
  const fbPaused = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id^="sync:"]');
    return { rowState: (row.querySelector('.dlMgrState').textContent || '').trim(), hasResume: !!row.querySelector('[data-act="resume"]') };
  });
  check(fbPaused.rowState === 'Tạm dừng' && fbPaused.hasResume, 'sync fallback: Pause transitions row to paused + Resume', fbPaused);
  await page.click('#dlMgrList .dlMgrRow[data-id^="sync:"] [data-act="resume"]');
  await page.waitForFunction(() => {
    const t = window.__amvDownloadManager.list().find((x) => String(x.id).startsWith('sync:'));
    return t && t.state === 'downloading';
  }, null, { timeout: 3000 });
  check(true, 'sync fallback: Resume returns row to downloading');
  await page.click('#dlMgrList .dlMgrRow[data-id^="sync:"] [data-act="cancel"]');
  await page.waitForFunction(() => {
    const t = window.__amvDownloadManager.list().find((x) => String(x.id).startsWith('sync:'));
    return t && t.state === 'cancelled';
  }, null, { timeout: 3000 });
  check(true, 'sync fallback: Cancel marks row cancelled');

  // --- 11. EN labels live switch ---
  await page.evaluate(() => window.__amvLang.set('en'));
  await sleep(150);
  const en = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    const btn = document.getElementById('libNavDownloadsBtn');
    const lbl = btn.querySelector('.libNavLblTxt');
    const empty = document.getElementById('dlMgrEmpty');
    return {
      lang: window.__amvLang.get(),
      btnLabel: (lbl.textContent || '').trim(),
      title: (document.getElementById('dlMgrTitle').textContent || '').trim(),
      rowState: (row.querySelector('.dlMgrState').textContent || '').trim(),
      pauseBtn: (row.querySelector('[data-act="pause"]').textContent || '').trim(),
      cancelBtn: (row.querySelector('[data-act="cancel"]').textContent || '').trim(),
      pauseAll: (document.getElementById('dlMgrPauseAll').textContent || '').trim(),
      resumeAll: (document.getElementById('dlMgrResumeAll').textContent || '').trim(),
      clearDone: (document.getElementById('dlMgrClearDone').textContent || '').trim(),
      emptyText: (empty.textContent || '').trim(),
    };
  });
  check(en.lang === 'en' && en.btnLabel === 'Downloading' && en.title === 'Downloading', 'i18n EN: sidebar + panel title live switch', en);
  check(en.rowState === 'Downloading' && en.pauseBtn === 'Pause' && en.cancelBtn === 'Cancel', 'i18n EN: row state + action labels', en);
  check(en.pauseAll === 'Pause all' && en.resumeAll === 'Resume all' && en.clearDone === 'Clear completed', 'i18n EN: bulk labels', en);
  check(en.emptyText === 'No active downloads', 'i18n EN: empty state label', en.emptyText);

  // Pause a row in EN to verify Resume/Retry labels
  await page.click('#dlMgrList .dlMgrRow[data-id="t1"] [data-act="pause"]');
  await page.waitForFunction(() => window.__amvDownloadManager.get('t1').state === 'paused', null, { timeout: 3000 });
  const enPaused = await page.evaluate(() => {
    const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="t1"]');
    return { state: (row.querySelector('.dlMgrState').textContent || '').trim(), resume: (row.querySelector('[data-act="resume"]').textContent || '').trim() };
  });
  check(enPaused.state === 'Paused' && enPaused.resume === 'Resume', 'i18n EN: paused state + Resume label', enPaused);

  await page.evaluate(() => {
    // clean active tasks to test EN empty state + clear completed
    for (const t of window.__amvDownloadManager.list()) window.__amvDownloadManager.unregister(t.id);
  });
  await sleep(120);
  const enEmpty = await page.evaluate(() => {
    const empty = document.getElementById('dlMgrEmpty');
    return { shown: !empty.hidden, text: (empty.textContent || '').trim(), rows: document.querySelectorAll('#dlMgrList .dlMgrRow').length, badgeHidden: document.getElementById('libNavDlMgrBadge').hidden };
  });
  check(enEmpty.shown && enEmpty.text === 'No active downloads' && enEmpty.rows === 0 && enEmpty.badgeHidden, 'EN empty state + hidden badge when no downloads', enEmpty);

  // back to VI empty label
  await page.evaluate(() => window.__amvLang.set('vi'));
  await sleep(120);
  const viEmpty = await page.evaluate(() => ({
    text: (document.getElementById('dlMgrEmpty').textContent || '').trim(),
    btn: (document.querySelector('#libNavDownloadsBtn .libNavLblTxt').textContent || '').trim(),
  }));
  check(viEmpty.text === 'Không có tiến trình tải nào' && viEmpty.btn === 'Đang tải', 'i18n VI live switches back', viEmpty);

  // --- 12. Close via close button / backdrop / Escape ---
  await page.click('#dlMgrClose');
  await page.waitForFunction(() => !document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 2000 });
  check(true, 'panel: close button closes modal');
  await page.click('#libNavDownloadsBtn');
  await page.waitForFunction(() => document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 2000 });
  await page.click('#dlMgrBackdrop', { position: { x: 5, y: 5 } });
  await page.waitForFunction(() => !document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 2000 });
  check(true, 'panel: backdrop click closes modal');
  await page.click('#libNavDownloadsBtn');
  await page.waitForFunction(() => document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 2000 });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('dlMgrModal').classList.contains('open'), null, { timeout: 2000 });
  check(await page.evaluate(() => !document.getElementById('dlMgrModal').classList.contains('open')), 'panel: Escape closes modal');

  check(pageErrors.length === 0, 'zero page errors', pageErrors.slice(0, 3));
  check(consoleErrors.length === 0, 'zero console errors', consoleErrors.slice(0, 3));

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
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
