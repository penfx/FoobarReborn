#!/usr/bin/env node
/**
 * NB-100: "+ Thêm file / thư mục" local import button, popover, OS picker helpers,
 * playlist import + live refresh, and real Python folder walker.
 */
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ROOT_WEB = join(ROOT, 'webview-ui', 'AppleMusicVinyl');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
const ok = (cond, msg, detail = '') => {
  if (cond) { pass++; console.log('PASS', msg); }
  else { fail++; console.log('FAIL', msg, detail ? '-> ' + detail : ''); }
};

// ---------------------------------------------------------------------------
// A. Static markup + helper file checks
// ---------------------------------------------------------------------------
const html = existsSync(join(ROOT_WEB, 'index.html')) ? readFileSync(join(ROOT_WEB, 'index.html'), 'utf8') : '';
for (const s of [
  'id="plAddLocalBtn"',
  'id="plAddLocalMenu"',
  'data-local-import="files"',
  'data-local-import="folder"',
  'localImport.button',
  'localImport.addFiles',
  'localImport.addFolder',
  'AMV_LOCAL_WALK_PY',
  'amv-local-pick.json',
  'System.Windows.Forms.OpenFileDialog',
  'System.Windows.Forms.FolderBrowserDialog',
]) {
  ok(html.includes(s), 'static: ' + s);
}
ok(existsSync(join(__dirname, 'amv_local_walk.py')), 'static: scripts/amv_local_walk.py exists');

// ---------------------------------------------------------------------------
// B. Real Python folder walker on a temp directory
// ---------------------------------------------------------------------------
let walkPaths = [];
let walkJson = null;
const walkRoot = mkdtempSync(join(tmpdir(), 'amv-local-walk-'));
try {
  const mkf = (rel) => {
    const p = join(walkRoot, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, 'x');
  };
  for (const rel of [
    '01.flac', '2.mp3', '10.dsf', 'album.iso', 'Bài hát.flac',
    'notes.txt', '.hidden.flac', '._mac.flac', '.hiddenDir/secret.flac',
    'sub/a1.flac', 'sub/A2.wav', 'sub/A10.wav',
    'sub/nested/b.DFF', 'sub/nested/readme.txt', 'sub/nested/.hidden.mp3',
  ]) mkf(rel);

  const helper = join(__dirname, 'amv_local_walk.py');
  const r = spawnSync('python3', [helper, 'walk', walkRoot], { encoding: 'utf8' });
  ok(r.status === 0, 'walker: exits 0', ((r.stderr || '') + (r.stdout || '') + String(r.error || '')).slice(0, 400));
  try { walkJson = JSON.parse(r.stdout || '{}'); } catch (e) { walkJson = null; }
  ok(!!(walkJson && walkJson.ok === true), 'walker: outputs ok JSON');
  walkPaths = walkJson && Array.isArray(walkJson.paths) ? walkJson.paths : [];
  const gotRel = walkPaths.map((p) => relative(walkRoot, p).split('\\').join('/'));
  const expectedRel = [
    '01.flac', '2.mp3', '10.dsf', 'album.iso', 'Bài hát.flac',
    'sub/a1.flac', 'sub/A2.wav', 'sub/A10.wav', 'sub/nested/b.DFF',
  ];
  ok(JSON.stringify(gotRel) === JSON.stringify(expectedRel),
    'walker: collects supported audio naturally sorted, skips txt/hidden',
    JSON.stringify(gotRel));
} finally {
  rmSync(walkRoot, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// Browser mock (macOS + Windows fb2k bridge in one page)
// ---------------------------------------------------------------------------
function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  try { localStorage.clear(); } catch (e) {}
  const mk = (path, title) => ({
    path, absolutePath: path, subsong: 0,
    title: title || String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, ''),
    artist: 'Mock Artist', album: 'Mock Album', duration: 180,
    trackNumber: 1, totalTracks: 1, bitrate: 320, codec: 'FLAC', format: 'FLAC',
  });
  const playlists = [
    { guid: 'g-default', name: 'Default Playlist', tracks: [mk('/music/existing.flac', 'Existing Track')] },
    { guid: 'g-chill', name: 'Chill', tracks: [mk('/music/chill.flac', 'Chill Track')] },
    { guid: 'g-archive', name: 'Archive.org', tracks: [] },
    { guid: 'g-fav', name: 'Yêu thích', tracks: [] },
  ];
  const vfs = {};
  const state = {
    playlists, calls: [], spawns: [], addPathsCalls: [], vfs,
    current: playlists[0].tracks[0], playState: 'paused', listeners: {}, activeGuid: 'g-default',
  };
  window.__mock = state;
  window.__testPlatform = 'mac';
  window.__testSpawnFail = false;
  window.__testSpawnDelayMs = 0;
  window.__testPickResult = { ok: true, cancelled: true, paths: [] };
  window.__testFolderResult = { ok: true, paths: [] };
  window.__testTempRoot = 'C:\\Users\\Test\\AppData\\Local\\Temp\\amv-downcode-status';
  window.__testProfileDir = 'C:\\Users\\Test\\AppData\\Roaming\\foobar2000-v2';
  const normWin = (p) => {
    let s = String(p == null ? '' : p).replace(/\//g, '\\').replace(/\\{2,}/g, '\\');
    if (s.length > 3) s = s.replace(/\\+$/, '');
    return s;
  };
  const resolveMockPath = (p) => {
    let s = String(p == null ? '' : p);
    if (/%profile%/i.test(s)) return normWin(s.replace(/%profile%/gi, window.__testProfileDir));
    if (/^[A-Za-z]:[\\/]/.test(s)) return normWin(s);
    return s;
  };
  const expandCmdEnv = (s) => String(s == null ? '' : s)
    .replace(/%APPDATA%/gi, 'C:\\Users\\Test\\AppData\\Roaming')
    .replace(/%LOCALAPPDATA%/gi, 'C:\\Users\\Test\\AppData\\Local')
    .replace(/%ProgramFiles%/gi, 'C:\\Program Files')
    .replace(/%CD%/gi, 'C:\\foobar2000')
    .replace(/%TEMP%/gi, 'C:\\Users\\Test\\AppData\\Local\\Temp');
  const mockCmdExists = (p) => Object.prototype.hasOwnProperty.call(vfs, normWin(p));
  const mockRunCmd = (command) => {
    const parts = String(command || '').split(/\s+&\s+/);
    for (const raw of parts) {
      let part = raw.trim();
      let condOk = true;
      let im;
      while ((im = /^if\s+(not\s+)?exist\s+"([^"]+)"\s+/i.exec(part))) {
        const neg = !!im[1];
        const p = normWin(expandCmdEnv(im[2]));
        const ex = mockCmdExists(p);
        if (neg ? ex : !ex) condOk = false;
        part = part.slice(im[0].length);
      }
      if (!condOk) continue;
      const cm = /^call\s+"([^"]+)"$/i.exec(part);
      if (!cm) continue;
      const cp = normWin(expandCmdEnv(cm[1]));
      const content = vfs[cp] || '';
      if (/amv-resolve-dir\.cmd$/i.test(cp) && content.includes('amv-dir.out') && content.includes('%~dp0')) {
        const dir = cp.replace(/\\[^\\]+$/, '');
        vfs[dir + '\\amv-dir.out'] = dir + '\\\r\n';
      }
    }
  };

  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 180 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'titleformat.eval') return { success: true, result: '' };
      if (method === 'lyrics.get') return { success: true, available: false };
      if (method === 'http.get') return { success: false, status: 404 };
      if (method === 'playlist.getAll') {
        return {
          success: true,
          playlists: playlists.map((p, i) => ({
            index: i, guid: p.guid, name: p.name, trackCount: p.tracks.length,
            isActive: p.guid === state.activeGuid, isLocked: false, isAutoplaylist: false,
          })),
        };
      }
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
        const p = playlists.find((x) => x.guid === (params.playlistGuid || params.guid)) || playlists[0];
        const tracks = p.tracks.map((t, i) => Object.assign({}, t, { index: i, formats: {} }));
        const start = params.start || 0;
        const count = params.count || 500;
        const slice = tracks.slice(start, start + count);
        return { success: true, guid: p.guid, name: p.name, tracks: slice, items: slice, total: tracks.length };
      }
      if (method === 'playlist.setActive') {
        const p = playlists.find((x) => x.guid === params.playlistGuid);
        if (p) { state.activeGuid = p.guid; state.current = p.tracks[0] || state.current; }
        return { success: true, guid: p ? p.guid : '' };
      }
      if (method === 'playlist.create') {
        const name = String(params.name || 'Playlist');
        let p = playlists.find((x) => x.name === name);
        if (!p) {
          p = { guid: 'g-created-' + (playlists.length + 1), name, tracks: [] };
          playlists.push(p);
        }
        return { success: true, guid: p.guid, index: playlists.indexOf(p) };
      }
      if (method === 'playlist.addPaths') {
        const guid = params.playlistGuid || params.guid;
        const p = playlists.find((x) => x.guid === guid) || playlists[0];
        const paths = Array.isArray(params.paths) ? params.paths.map(String) : [];
        state.addPathsCalls.push({ guid: p.guid, paths: paths.slice() });
        for (const path of paths) p.tracks.push(mk(path));
        return { success: true, addedCount: paths.length };
      }
      if (method === 'playlist.playTrack' || method === 'playlist.clear' || method === 'playlist.removeTracks') return { success: true };
      if (method === 'file.mkdir') return { success: true };
      if (method === 'file.write') { vfs[resolveMockPath(params.path)] = String(params.content == null ? '' : params.content); return { success: true }; }
      if (method === 'file.delete') { delete vfs[resolveMockPath(params.path)]; return { success: true }; }
      if (method === 'file.read') {
        const fp = resolveMockPath(params.path);
        if (Object.prototype.hasOwnProperty.call(vfs, fp)) return { success: true, content: vfs[fp] };
        return { success: false, error: 'not found' };
      }
      if (method === 'file.exists') return { success: true, exists: Object.prototype.hasOwnProperty.call(vfs, resolveMockPath(params.path)) };
      if (method === 'file.getInfo') return { success: true, exists: Object.prototype.hasOwnProperty.call(vfs, resolveMockPath(params.path)), size: 1 };
      if (method === 'file.list') return { success: true, items: [] };
      if (method === 'shell.spawn') {
        const exe = String(params.executable || '');
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        state.spawns.push({ executable: exe, args: args.slice(), params: Object.assign({}, params, { args: args.slice() }) });
        if (/^cmd(\.exe)?$/i.test(exe)) {
          if (String(args[0] || '').toLowerCase() === '/c') mockRunCmd(args[1]);
          return { success: true, exitCode: 0, stdout: '' };
        }
        if (window.__testPlatform === 'win' && !/^powershell(\.exe)?$/i.test(exe)) {
          return { success: true, exitCode: 0, stdout: '' };
        }
        if (window.__testSpawnFail) return { success: false, error: 'Mock spawn failed' };
        let outPath = '';
        let mode = 'files';
        if (/powershell/i.test(exe)) {
          const mi = args.indexOf('-Mode');
          if (mi >= 0) mode = args[mi + 1] || 'files';
          const oi = args.indexOf('-OutPath');
          if (oi >= 0) outPath = args[oi + 1] || '';
        } else {
          mode = args[1] === 'pick-folder' ? 'folder' : 'files';
          outPath = args[2] || '';
        }
        const result = mode === 'folder' ? window.__testFolderResult : window.__testPickResult;
        const json = JSON.stringify(result || { ok: true, cancelled: true, paths: [] });
        const delay = Number(window.__testSpawnDelayMs) || 0;
        if (delay > 0) setTimeout(() => { vfs[outPath] = json; }, delay);
        else if (outPath) vfs[outPath] = json;
        return { success: true, exitCode: 0, stdout: '' };
      }
      return { success: true };
    },
    on(ev, cb) { (state.listeners[ev] = state.listeners[ev] || []).push(cb); return () => {}; },
    off() {},
    addEventListener(ev, cb) { return this.on(ev, cb); },
    removeEventListener() {},
  };
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(join(ROOT, 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    try { chromium = (await import('playwright-core')).chromium; } catch { return null; }
  }
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of exePaths) {
    if (!existsSync(executablePath)) continue;
    try {
      return await chromium.launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-gpu-sandbox', '--disable-dev-shm-usage'],
      });
    } catch { /* try next */ }
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch { return null; }
}

const pageHtml = existsSync(join(ROOT_WEB, 'index.html')) ? readFileSync(join(ROOT_WEB, 'index.html')) : Buffer.from('');
function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(pageHtml);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/index.html` }));
  });
}

async function openPage(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('http://127.0.0.1:')) return route.continue();
    return route.abort();
  });
  await context.addInitScript(mockInit);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.__amvShell && window.__amvCustomPlaylists && window.__amvLibBrowse !== undefined || window.__amvLibraryBrowse), null, { timeout: 30000 }).catch(() => {});
  await sleep(1600);
  await page.evaluate(() => {
    window.__spy = { shell: 0, browse: 0, browseMarkDirty: 0 };
    if (window.__amvShell && typeof window.__amvShell.refreshPlaylists === 'function') {
      const o = window.__amvShell.refreshPlaylists;
      window.__amvShell.refreshPlaylists = function () { window.__spy.shell++; return o.apply(this, arguments); };
    }
    if (window.__amvLibraryBrowse) {
      const o = window.__amvLibraryBrowse.refresh;
      window.__amvLibraryBrowse.refresh = function () { window.__spy.browse++; return o ? o.apply(this, arguments) : undefined; };
      const md = window.__amvLibraryBrowse.markDirty;
      window.__amvLibraryBrowse.markDirty = function () { window.__spy.browseMarkDirty++; return md ? md.apply(this, arguments) : undefined; };
    }
  });
  return { context, page, pageErrors };
}

async function resetToast(page) {
  await page.evaluate(() => {
    const t = document.getElementById('amvToast');
    if (t) t.classList.remove('show', 'err');
    const m = document.getElementById('toastMsg');
    if (m) m.textContent = '';
  });
}

async function resetImportState(page) {
  await page.evaluate(() => {
    window.__mock.addPathsCalls = [];
    window.__mock.spawns = [];
    if (window.__spy) window.__spy.shell = window.__spy.browse = window.__spy.browseMarkDirty = 0;
  });
}

async function clickMenuOption(page, mode) {
  await page.click('#plAddLocalBtn');
  await sleep(80);
  await page.click(`#plAddLocalMenu [data-local-import="${mode}"]`);
}

async function runBrowser() {
  const browser = await launchBrowser();
  if (!browser) { ok(false, 'browser: no Chromium/Chrome available'); return; }
  const { srv, url } = await startServer();
  try {
    // ================= macOS page =================
    const { context, page, pageErrors } = await openPage(browser, url);
    const btnVisible = await page.evaluate(() => {
      const b = document.getElementById('plAddLocalBtn');
      if (!b) return false;
      const r = b.getBoundingClientRect();
      const st = getComputedStyle(b);
      return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    });
    ok(btnVisible, 'browser: #plAddLocalBtn visible in All Tracks');
    if (!btnVisible) {
      await context.close();
      return;
    }

    let txt = await page.$eval('#plAddLocalBtn', (e) => e.textContent.replace(/\s+/g, ' ').trim());
    ok(txt.includes('+ Thêm file / thư mục'), 'VI button label', txt);
    let menuTxt = await page.$$eval('#plAddLocalMenu [data-local-import]', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
    ok(menuTxt.length === 2 && menuTxt[0] === 'Thêm file nhạc…' && menuTxt[1] === 'Thêm thư mục nhạc…', 'VI popover labels', JSON.stringify(menuTxt));

    // Geometry across widths (All Tracks)
    for (const [w, h] of [[900, 700], [1280, 800], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      await sleep(280);
      const g = await page.evaluate(() => {
        const rect = (id) => {
          const e = document.getElementById(id);
          if (!e) return null;
          const r = e.getBoundingClientRect();
          const st = getComputedStyle(e);
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0 };
        };
        return { btn: rect('plAddLocalBtn'), search: rect('searchInput'), picker: rect('plPickBtn'), head: rect('sideHead'), vw: innerWidth, vh: innerHeight };
      });
      const overlap = (a, b) => !!(a && b && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
      ok(g.btn && g.btn.visible, `geometry ${w}: button visible`);
      ok(g.btn && g.btn.left >= 0 && g.btn.right <= g.vw && g.btn.top >= 0 && g.btn.bottom <= g.vh, `geometry ${w}: button inside viewport`, JSON.stringify(g.btn));
      ok(!overlap(g.btn, g.search), `geometry ${w}: button does not overlap search box`, JSON.stringify({ btn: g.btn, search: g.search }));
      ok(!overlap(g.btn, g.picker), `geometry ${w}: button does not overlap playlist picker`, JSON.stringify({ btn: g.btn, picker: g.picker }));
      ok(g.head && g.btn && g.btn.right <= g.head.right + 1 && g.btn.left >= g.head.left - 1, `geometry ${w}: button stays inside header row`, JSON.stringify({ btn: g.btn, head: g.head }));
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await sleep(250);

    // Local Files visibility + screenshot
    await page.click('[data-lib-nav="lib-local"]');
    await sleep(450);
    let st = await page.evaluate(() => {
      const b = document.getElementById('plAddLocalBtn');
      const r = b ? b.getBoundingClientRect() : null;
      return { nav: !!(document.querySelector('#libNav .libNavBtn.on[data-lib-nav="lib-local"]')), visible: !!r && r.width > 0 && getComputedStyle(b).display !== 'none' };
    });
    ok(st.nav && st.visible, 'browser: button visible in Local Files');
    mkdirSync('/tmp', { recursive: true });
    await page.screenshot({ path: '/tmp/nb100-local-files-1280.png' });

    // Popover open/close + screenshot
    await page.click('#plAddLocalBtn');
    await sleep(160);
    st = await page.evaluate(() => {
      const m = document.getElementById('plAddLocalMenu');
      const b = document.getElementById('plAddLocalBtn');
      return { open: m.classList.contains('open'), ariaHidden: m.getAttribute('aria-hidden'), expanded: b.getAttribute('aria-expanded'), items: m.querySelectorAll('[data-local-import]').length };
    });
    ok(st.open && st.ariaHidden === 'false' && st.expanded === 'true' && st.items === 2, 'popover opens with 2 options', JSON.stringify(st));
    await page.screenshot({ path: '/tmp/nb100-add-menu-open.png' });
    await page.keyboard.press('Escape');
    await sleep(100);
    st = await page.evaluate(() => ({ open: document.getElementById('plAddLocalMenu').classList.contains('open'), ariaHidden: document.getElementById('plAddLocalMenu').getAttribute('aria-hidden') }));
    ok(!st.open && st.ariaHidden === 'true', 'Escape closes popover', JSON.stringify(st));
    await page.click('#plAddLocalBtn');
    await sleep(120);
    await page.mouse.click(8, 8);
    await sleep(140);
    st = await page.evaluate(() => document.getElementById('plAddLocalMenu').classList.contains('open'));
    ok(!st, 'outside click closes popover');

    // Hide on Archive.org/Downcode online views
    await page.click('[data-lib-nav="online-ia"]');
    await sleep(350);
    const hiddenOnline = await page.evaluate(() => {
      const b = document.getElementById('plAddLocalBtn');
      return !b || getComputedStyle(b).display === 'none' || b.closest('#plAddLocalWrap').getBoundingClientRect().width === 0;
    });
    ok(hiddenOnline, 'button hidden on Archive.org online view');
    await page.click('[data-lib-nav="lib-all"]');
    await sleep(500);

    // EN labels
    await page.evaluate(() => window.__amvLang.set('en'));
    await sleep(150);
    txt = await page.$eval('#plAddLocalBtn', (e) => e.textContent.replace(/\s+/g, ' ').trim());
    ok(txt.includes('+ Add files / folder'), 'EN button label after switch', txt);
    menuTxt = await page.$$eval('#plAddLocalMenu [data-local-import]', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
    ok(menuTxt.length === 2 && menuTxt[0] === 'Add audio files…' && menuTxt[1] === 'Add music folder…', 'EN popover labels after switch', JSON.stringify(menuTxt));
    await page.evaluate(() => window.__amvLang.set('vi'));
    await sleep(120);

    // Custom playlist view: button visible
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('#libNavPlaylists .libNavBtn')].find((x) => x.textContent.trim() === 'Chill');
      if (b) b.click();
    });
    await sleep(550);
    st = await page.evaluate(() => {
      const b = document.getElementById('plAddLocalBtn');
      const r = b ? b.getBoundingClientRect() : null;
      return { visible: !!r && r.width > 0, pick: (document.getElementById('plPickName') || {}).textContent || '' };
    });
    ok(st.visible && st.pick.includes('Chill'), 'button visible in custom playlist view', JSON.stringify(st));

    // ---- macOS: pick files (delayed output file -> polling, unicode, dedupe) ----
    await page.evaluate(() => {
      window.__testPlatform = 'mac';
      window.__testSpawnFail = false;
      window.__testSpawnDelayMs = 250;
      window.__testPickResult = { ok: true, paths: ['/Users/Test/Music/Thêm bài.flac', '/music/chill.flac', '/Users/Test/Music/bài mới.mp3'] };
      window.__testFolderResult = { ok: true, paths: [] };
    });
    await resetToast(page);
    await resetImportState(page);
    await clickMenuOption(page, 'files');
    await page.waitForFunction(() => window.__mock.addPathsCalls.length >= 1, null, { timeout: 6000 }).catch(() => {});
    await sleep(700);
    let res = await page.evaluate(() => {
      const sp = window.__mock.spawns.find((s) => /python3/i.test(s.executable));
      return {
        calls: window.__mock.addPathsCalls.slice(),
        spawn: sp || null,
        vfsKeys: Object.keys(window.__mock.vfs),
        script: sp && sp.args[0] ? window.__mock.vfs[sp.args[0]] || '' : '',
        toast: (document.getElementById('toastMsg') || {}).textContent || '',
        toastShow: document.getElementById('amvToast').classList.contains('show'),
        toastErr: document.getElementById('amvToast').classList.contains('err'),
        spy: window.__spy,
        rows: [...document.querySelectorAll('#plList .plRow')].map((e) => ((e.querySelector('.tt') || {}).textContent || '').trim()),
      };
    });
    ok(res.calls.length === 1 && res.calls[0].guid === 'g-chill', 'mac files: addPaths targets active custom playlist', JSON.stringify(res.calls));
    ok(res.calls.length === 1 && JSON.stringify(res.calls[0].paths) === JSON.stringify(['/Users/Test/Music/Thêm bài.flac', '/Users/Test/Music/bài mới.mp3']), 'mac files: unicode paths kept + existing deduped', JSON.stringify(res.calls[0] && res.calls[0].paths));
    ok(res.spawn && res.spawn.executable === '/usr/bin/python3' && res.spawn.args[0] === '/tmp/amv-downcode-status/amv-local-walk.py' && res.spawn.args[1] === 'pick-files' && res.spawn.args[2] === '/tmp/amv-downcode-status/amv-local-pick.json' && res.spawn.args[3] === 'Chọn file nhạc', 'mac files: spawn python helper with script/out/prompt', JSON.stringify(res.spawn && { exe: res.spawn.executable, args: res.spawn.args }));
    ok(res.spawn && res.spawn.params.waitForExitMs === 120000, 'mac files: waitForExitMs 120000', res.spawn && String(res.spawn.params.waitForExitMs));
    ok(res.script.includes('choose file') && res.script.includes('with multiple selections allowed') && res.script.includes('os.walk'), 'mac files: helper script written to status root');
    ok(res.toast === 'Đã thêm 2 bài vào Chill' && res.toastShow && !res.toastErr, 'mac files: VI success toast', res.toast);
    ok(res.spy.browse >= 1 && res.spy.shell >= 1, 'mac files: library browse + sidebar playlists refreshed', JSON.stringify(res.spy));
    ok(res.rows.includes('Thêm bài') && res.rows.includes('bài mới'), 'mac files: playlist rows reloaded with new tracks', JSON.stringify(res.rows));

    // ---- macOS: pick folder from Local Files/All Tracks -> Default Playlist (real walker output) ----
    await page.evaluate(() => {
      [...document.querySelectorAll('#libNav .libNavBtn')].find((b) => b.dataset.libNav === 'lib-all').click();
    });
    await sleep(500);
    await page.evaluate(() => {
      [...document.querySelectorAll('#libNav .libNavBtn')].find((b) => b.dataset.libNav === 'lib-local').click();
    });
    await sleep(500);
    await page.evaluate((folderResult) => {
      window.__testPlatform = 'mac';
      window.__testSpawnDelayMs = 0;
      window.__testFolderResult = folderResult;
    }, walkJson || { ok: true, paths: [] });
    await resetToast(page);
    await resetImportState(page);
    await clickMenuOption(page, 'folder');
    await page.waitForFunction(() => window.__mock.addPathsCalls.length >= 1, null, { timeout: 6000 }).catch(() => {});
    await sleep(800);
    res = await page.evaluate(() => {
      const sp = window.__mock.spawns.find((s) => /python3/i.test(s.executable));
      return {
        calls: window.__mock.addPathsCalls.slice(),
        spawn: sp ? { executable: sp.executable, args: sp.args.slice() } : null,
        script: sp && sp.args[0] ? window.__mock.vfs[sp.args[0]] || '' : '',
        toast: (document.getElementById('toastMsg') || {}).textContent || '',
        toastShow: document.getElementById('amvToast').classList.contains('show'),
        toastErr: document.getElementById('amvToast').classList.contains('err'),
        spy: window.__spy,
        stored: (window.__mock.playlists.find((p) => p.guid === 'g-default') || { tracks: [] }).tracks.map((t) => t.path),
        rows: [...document.querySelectorAll('#plList .plRow')].map((e) => ((e.querySelector('.tt') || {}).textContent || '').trim()),
      };
    });
    const nWalk = walkPaths.length;
    ok(res.calls.length === 1 && res.calls[0].guid === 'g-default', 'mac folder (Local Files): adds to Default Playlist', JSON.stringify(res.calls.map((c) => c.guid)));
    ok(res.calls.length === 1 && JSON.stringify(res.calls[0].paths) === JSON.stringify(walkPaths), 'mac folder: recursively collected audio (flac/mp3/dsf/iso/dff, no txt/hidden)', JSON.stringify(res.calls[0] && res.calls[0].paths));
    ok(res.spawn && res.spawn.args[1] === 'pick-folder' && res.spawn.args[3] === 'Chọn thư mục nhạc', 'mac folder: spawn pick-folder prompt', JSON.stringify(res.spawn && res.spawn.args));
    ok(res.script.includes('choose folder') && res.script.includes('AUDIO_EXTS'), 'mac folder: helper has folder dialog + extension list');
    ok(res.toast === `Đã thêm ${nWalk} bài vào Default Playlist` && res.toastShow && !res.toastErr, 'mac folder: VI success toast', res.toast);
    ok(res.spy.browse >= 1 && res.spy.shell >= 1, 'mac folder: Library Browse refresh triggered', JSON.stringify(res.spy));
    ok(walkPaths.every((p) => res.stored.includes(p)), 'mac folder: tracks present in Default Playlist mock');
    ok(res.rows.includes('01') || res.rows.includes('Bài hát'), 'mac folder: playlist rows refreshed', JSON.stringify(res.rows.slice(0, 12)));

    // ---- macOS: folder with zero audio -> clean toast ----
    await page.evaluate(() => { window.__testFolderResult = { ok: true, paths: [] }; });
    await resetToast(page);
    await resetImportState(page);
    await clickMenuOption(page, 'folder');
    await sleep(600);
    res = await page.evaluate(() => ({
      calls: window.__mock.addPathsCalls.length,
      toast: (document.getElementById('toastMsg') || {}).textContent || '',
      show: document.getElementById('amvToast').classList.contains('show'),
      err: document.getElementById('amvToast').classList.contains('err'),
    }));
    ok(res.calls === 0 && res.toast === 'Không tìm thấy file nhạc trong thư mục đã chọn' && res.show && !res.err, 'mac folder: zero audio toast', JSON.stringify(res));

    // ---- macOS: cancel is silent ----
    await page.evaluate(() => { window.__testPickResult = { ok: true, cancelled: true, paths: [] }; });
    await resetToast(page);
    await resetImportState(page);
    await clickMenuOption(page, 'files');
    await sleep(550);
    res = await page.evaluate(() => ({
      calls: window.__mock.addPathsCalls.length,
      show: document.getElementById('amvToast').classList.contains('show'),
      err: document.getElementById('amvToast').classList.contains('err'),
      toast: (document.getElementById('toastMsg') || {}).textContent || '',
    }));
    ok(res.calls === 0 && !res.show && !res.err, 'mac: cancel closes silently with no error toast', JSON.stringify(res));

    // ---- macOS: real spawn error -> short error toast ----
    await page.evaluate(() => { window.__testSpawnFail = true; });
    await resetToast(page);
    await resetImportState(page);
    await clickMenuOption(page, 'files');
    await sleep(450);
    res = await page.evaluate(() => ({
      show: document.getElementById('amvToast').classList.contains('show'),
      err: document.getElementById('amvToast').classList.contains('err'),
      toast: (document.getElementById('toastMsg') || {}).textContent || '',
    }));
    ok(res.show && res.err && /Không thể mở cửa sổ chọn file/.test(res.toast), 'mac: spawn failure shows error toast', JSON.stringify(res));
    await page.evaluate(() => { window.__testSpawnFail = false; });

    // ---- chunking > 500 paths ----
    await resetToast(page);
    await resetImportState(page);
    const chunkInfo = await page.evaluate(async () => {
      const paths = Array.from({ length: 501 }, (_, i) => '/music/bulk/' + String(i + 1).padStart(4, '0') + '.flac');
      await window.__amvLocalImport.importPaths(paths);
      return {
        calls: window.__mock.addPathsCalls.map((c) => ({ guid: c.guid, n: c.paths.length })),
        toast: (document.getElementById('toastMsg') || {}).textContent || '',
        spy: Object.assign({}, window.__spy),
      };
    });
    ok(chunkInfo.calls.length === 2 && chunkInfo.calls[0].n === 500 && chunkInfo.calls[1].n === 1 && chunkInfo.calls.every((c) => c.guid === 'g-default'), 'chunking: 501 paths split into 500 + 1 addPaths calls', JSON.stringify(chunkInfo.calls));
    ok(chunkInfo.toast === 'Đã thêm 501 bài vào Default Playlist', 'chunking: toast reports 501 added', chunkInfo.toast);
    ok(chunkInfo.spy.browse >= 1 && chunkInfo.spy.shell >= 1, 'chunking: refreshes library browse + sidebar', JSON.stringify(chunkInfo.spy));
    ok(pageErrors.length === 0, 'mac page: no uncaught page errors', pageErrors.join(' | '));
    await context.close();

    // ================= Windows page =================
    const win = await openPage(browser, url);
    const wpage = win.page;
    await wpage.evaluate(() => {
      document.documentElement.classList.add('platform-windows');
      window.amvIsWindowsPlatform = () => true;
      window.__testPlatform = 'win';
    });
    // custom playlist for Windows files test
    await wpage.evaluate(() => {
      const b = [...document.querySelectorAll('#libNavPlaylists .libNavBtn')].find((x) => x.textContent.trim() === 'Chill');
      if (b) b.click();
    });
    await sleep(500);
    await wpage.evaluate(() => {
      window.__testSpawnDelayMs = 0;
      window.__testPickResult = { ok: true, paths: ['C:\\Users\\Test\\Music\\bài win.flac', 'C:\\Users\\Test\\Music\\disc.iso'] };
      window.__testFolderResult = { ok: true, paths: [] };
    });
    await resetToast(wpage);
    await resetImportState(wpage);
    await clickMenuOption(wpage, 'files');
    await wpage.waitForFunction(() => window.__mock.addPathsCalls.length >= 1, null, { timeout: 6000 }).catch(() => {});
    await sleep(700);
    const REAL_ROOT = 'C:\\Users\\Test\\AppData\\Roaming\\foobar2000-v2\\amv-downcode-status';
    res = await wpage.evaluate(() => {
      const sps = window.__mock.spawns.filter((s) => /powershell/i.test(s.executable));
      const sp = sps[0] || null;
      const fileCalls = window.__mock.calls.filter((c) => /^file\./.test(c.method));
      return {
        calls: window.__mock.addPathsCalls.slice(),
        spawns: sps.map((s) => ({ exe: s.executable, args: s.args.slice(), wait: s.params.waitForExitMs })),
        script: sp ? window.__mock.vfs[sp.args[sp.args.indexOf("-File") + 1]] || '' : '',
        filePaths: fileCalls.map((c) => String((c.params && c.params.path) || '')),
        toast: (document.getElementById('toastMsg') || {}).textContent || '',
        show: document.getElementById('amvToast').classList.contains('show'),
        err: document.getElementById('amvToast').classList.contains('err'),
        spy: Object.assign({}, window.__spy),
      };
    });
    const helperSpawns = res.spawns;
    ok(res.calls.length === 1 && res.calls[0].guid === 'g-chill' && JSON.stringify(res.calls[0].paths) === JSON.stringify(['C:\\Users\\Test\\Music\\bài win.flac', 'C:\\Users\\Test\\Music\\disc.iso']), 'win files: adds unicode paths to active playlist', JSON.stringify(res.calls));
    const sp0 = helperSpawns[0];
    ok(!!sp0 && sp0.exe === 'powershell.exe' && JSON.stringify(sp0.args) === JSON.stringify([
      '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', REAL_ROOT + '\\amv-local-pick.ps1',
      '-Mode', 'files', '-OutPath', REAL_ROOT + '\\amv-local-pick.json', '-Prompt', 'Chọn file nhạc',
    ]), 'win files: powershell spawn flags/script/out/prompt', JSON.stringify(sp0 && sp0.args));
    ok(!!sp0 && sp0.wait === 120000, 'win files: waitForExitMs 120000', sp0 && String(sp0.wait));
    ok(res.script.includes('System.Windows.Forms.OpenFileDialog') && res.script.includes('Multiselect = $true') && res.script.includes('UTF8Encoding($false)') && res.script.includes('*.flac;*.wav;') && res.script.includes('*.dsf;'), 'win files: ps1 has OpenFileDialog + audio filter + UTF8 no BOM');
    ok(helperSpawns.every((s) => !/%(?:TEMP|profile)%/i.test(JSON.stringify(s.args))), 'win: no helper spawn argument contains literal %TEMP%/%profile%', JSON.stringify(helperSpawns.map((s) => s.args)));
    ok(res.filePaths.every((p) => !/%TEMP%/i.test(p)), 'win: no file.* path contains literal %TEMP%', JSON.stringify(res.filePaths));
    const pickFilePaths = res.filePaths.filter((p) => /amv-local-pick/i.test(p));
    ok(pickFilePaths.length > 0 && pickFilePaths.every((p) => p.startsWith(REAL_ROOT + '\\') && !/%profile%/i.test(p)), 'win files: local-import file.* paths use resolved real root', JSON.stringify(pickFilePaths));
    ok(res.toast === 'Đã thêm 2 bài vào Chill' && res.show && !res.err, 'win files: success toast', res.toast);
    ok(res.spy.browse >= 1 && res.spy.shell >= 1, 'win files: refreshes browse + sidebar', JSON.stringify(res.spy));

    // Windows folder from Local Files -> Default Playlist
    await wpage.evaluate(() => { [...document.querySelectorAll('#libNav .libNavBtn')].find((b) => b.dataset.libNav === 'lib-all').click(); });
    await sleep(500);
    await wpage.evaluate(() => { [...document.querySelectorAll('#libNav .libNavBtn')].find((b) => b.dataset.libNav === 'lib-local').click(); });
    await sleep(500);
    const winFolderPaths = ['C:\\Users\\Test\\Music\\aloft.flac', 'C:\\Users\\Test\\Music\\disc.iso', 'C:\\Users\\Test\\Music\\song.dsf'];
    await wpage.evaluate((paths) => { window.__testFolderResult = { ok: true, paths }; }, winFolderPaths);
    await resetToast(wpage);
    await resetImportState(wpage);
    await clickMenuOption(wpage, 'folder');
    await wpage.waitForFunction(() => window.__mock.addPathsCalls.length >= 1, null, { timeout: 6000 }).catch(() => {});
    await sleep(800);
    res = await wpage.evaluate(() => {
      const sps = window.__mock.spawns.filter((s) => /powershell/i.test(s.executable));
      const sp = sps[0] || null;
      const fileCalls = window.__mock.calls.filter((c) => /^file\./.test(c.method));
      return {
        calls: window.__mock.addPathsCalls.slice(),
        spawns: sps.map((s) => ({ exe: s.executable, args: s.args.slice(), wait: s.params.waitForExitMs })),
        script: sp ? window.__mock.vfs[sp.args[sp.args.indexOf("-File") + 1]] || '' : '',
        filePaths: fileCalls.map((c) => String((c.params && c.params.path) || '')),
        toast: (document.getElementById('toastMsg') || {}).textContent || '',
        show: document.getElementById('amvToast').classList.contains('show'),
        err: document.getElementById('amvToast').classList.contains('err'),
        spy: Object.assign({}, window.__spy),
      };
    });
    ok(res.calls.length === 1 && res.calls[0].guid === 'g-default' && JSON.stringify(res.calls[0].paths) === JSON.stringify(winFolderPaths), 'win folder (Local Files): adds collected audio to Default Playlist', JSON.stringify(res.calls));
    const wsp = res.spawns[0];
    ok(!!wsp && wsp.exe === 'powershell.exe' && wsp.args.includes('-Mode') && wsp.args[wsp.args.indexOf('-Mode') + 1] === 'folder', 'win folder: calls powershell -Mode folder');
    ok(res.script.includes('System.Windows.Forms.FolderBrowserDialog') && res.script.includes('GetDirectories') && res.script.includes('GetFiles'), 'win folder: ps1 has FolderBrowserDialog + recursive enumeration');
    ok(res.spawns.every((s) => !/%(?:TEMP|profile)%/i.test(JSON.stringify(s.args))), 'win folder: no helper spawn arg contains literal %TEMP%/%profile%', JSON.stringify(res.spawns.map((s) => s.args)));
    ok(res.filePaths.every((p) => !/%TEMP%/i.test(p)), 'win folder: no file.* path contains literal %TEMP%', JSON.stringify(res.filePaths));
    const pickFolderPaths = res.filePaths.filter((p) => /amv-local-pick/i.test(p));
    ok(pickFolderPaths.length > 0 && pickFolderPaths.every((p) => p.startsWith(REAL_ROOT + '\\') && !/%profile%/i.test(p)), 'win folder: local-import file.* paths use resolved real root', JSON.stringify(pickFolderPaths));
    ok(res.toast === 'Đã thêm 3 bài vào Default Playlist' && res.show && !res.err, 'win folder: success toast', res.toast);
    ok(res.spy.browse >= 1 && res.spy.shell >= 1, 'win folder: refreshes browse + sidebar', JSON.stringify(res.spy));

    // Windows cancel silent
    await wpage.evaluate(() => { window.__testPickResult = { ok: true, cancelled: true, paths: [] }; });
    await resetToast(wpage);
    await resetImportState(wpage);
    await clickMenuOption(wpage, 'files');
    await sleep(600);
    res = await wpage.evaluate(() => ({
      calls: window.__mock.addPathsCalls.length,
      show: document.getElementById('amvToast').classList.contains('show'),
      err: document.getElementById('amvToast').classList.contains('err'),
    }));
    ok(res.calls === 0 && !res.show && !res.err, 'win: cancel is silent', JSON.stringify(res));
    ok(win.pageErrors.length === 0, 'win page: no uncaught page errors', win.pageErrors.join(' | '));
    await win.context.close();
  } finally {
    await browser.close().catch(() => {});
    srv.close();
  }
}

(async () => {
  try {
    await runBrowser();
  } catch (e) {
    ok(false, 'browser: test crashed', String(e && e.stack ? e.stack : e));
  }
  console.log(`test-local-import: pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})();
