#!/usr/bin/env node
/**
 * NB-116: download format badge shows live "(x%) - FMT" while downloading/queued,
 * never blinks (no CSS animation), and never clips the label in fixed-width row views.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
const historyCss = readFileSync(join(SRC, 'features/history/history-panel.css'), 'utf8');
const syncView = readFileSync(join(SRC, 'features/sync-status/sync-status.view.js'), 'utf8');
check(html.includes('syncStatusPaintPill'), 'static: built index.html contains shared pill painter');
check(!/\.iaFmt\.buf-loading[^{]*\{[^}]*animation\s*:/.test(historyCss), 'static: .iaFmt.buf-loading has no blink animation');
check(!/@keyframes\s+bufPillPulse\b/.test(historyCss), 'static: bufPillPulse keyframes removed');
check(!/\.iaFmt\.buf-loading\.buf-indet\s+\.bufFill[^{]*\{[^}]*animation\s*:/.test(historyCss), 'static: indeterminate .bufFill has no sliding animation');
check(!/@keyframes\s+bufIndet\b/.test(historyCss), 'static: bufIndet keyframes removed');
check(/\(.*%\)\s*-\s*/.test(syncView) || /'\(' \+/.test(syncView) || /pctLabel/.test(syncView), 'static: sync-status painter builds "(x%) - FMT" label');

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
    } catch (e) { /* try next */ }
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch { return null; }
}

async function runPlaywright() {
  const browser = await launchBrowser();
  if (!browser) {
    console.log('SKIP playwright (browser unavailable)');
    return;
  }
  const FS = '/tmp/amv-download-badge-percent-mockfs';
  rmSync(FS, { recursive: true, force: true });
  mkdirSync(FS + '/tmp/amv-buffer-cache', { recursive: true });
  const disk = (p) => FS + String(p || '');
  const pageErrors = [];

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

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const ok = (o) => Object.assign({ success: true }, o || {});
    if (method === 'playback.getState') return ok({ state: 'stopped' });
    if (method === 'playback.getCurrentTrack') return ok({ found: false });
    if (method === 'playback.getCurrentTrackIndex') return ok({ found: false });
    if (method === 'playback.getPosition') return ok({ position: 0, duration: 200 });
    if (method === 'playback.getVolume') return ok({ volume: 70 });
    if (method === 'playlist.getAll') return ok({ playlists: [] });
    if (method === 'playlist.getTracks' || method === 'playlist.getItems') return ok({ tracks: [], total: 0 });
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
    if (method === 'file.delete' || method === 'file.mkdir') return ok();
    if (method === 'file.list') return ok({ files: [] });
    if (method === 'shell.spawn') return ok({ exitCode: 0 });
    if (method === 'http.get') {
      const u = String(params.url || '');
      if (/^http:\/\/127\.0\.0\.1:\d+\/(?:health|ping)/i.test(u)) return ok({ status: 200, body: '{"ok":true}' });
      return { success: false, status: 404, body: '' };
    }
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
  await page.waitForFunction(() => !!(window.__amvSyncStatus && window.__amvLang), null, { timeout: 25000 });
  await sleep(200);

  // Build representative row hosts for every track-row view that renders the shared format pill.
  await page.evaluate(() => {
    const specs = {
      ia: { host: 'iaTrk', pill: 'iaFmt' },
      dc: { host: 'dcTrk', pill: 'iaFmt' },
      pl: { host: 'plRow', pill: 'iaFmt' },
      lib: { host: 'libBrowseTrackRow', pill: 'iaFmt' },
      fav: { host: 'favRow', pill: 'iaFmt' },
      np: { host: 'npQRow', pill: 'iaFmt bufPill npQSyncPill' },
    };
    window.__nb116 = { pills: {}, urls: {}, fmts: {} };
    for (const [key, spec] of Object.entries(specs)) {
      const host = document.createElement('div');
      host.className = spec.host;
      const pill = document.createElement('span');
      pill.className = spec.pill;
      pill.style.display = 'none';
      const fill = document.createElement('i');
      fill.className = 'bufFill';
      const lbl = document.createElement('span');
      lbl.className = 'iaFmtLbl';
      pill.appendChild(fill);
      pill.appendChild(lbl);
      let mount = host;
      if (key === 'np') {
        mount = document.createElement('div');
        mount.className = 'npQTail';
        host.appendChild(mount);
      }
      mount.appendChild(pill);
      document.body.appendChild(host);
      window.__nb116.pills[key] = pill;
      window.__nb116.urls[key] = 'https://archive.org/download/nb116-album/' + key + '-track.' + (key === 'pl' || key === 'lib' || key === 'np' ? 'flac' : 'wav');
      window.__nb116.fmts[key] = key === 'pl' || key === 'lib' || key === 'np' ? 'FLAC' : 'WAV';
    }
    window.__nb116Paint = (key, state) => {
      const url = window.__nb116.urls[key];
      const fmt = window.__nb116.fmts[key];
      const patch = Object.assign({ channel: 'archive' }, state);
      window.__amvSyncStatus.report({ url }, patch);
      const pill = window.__nb116.pills[key];
      window.__amvSyncStatus.paintPill(pill, { url, format: fmt, name: 'track.' + fmt.toLowerCase() });
    };
    window.__nb116Read = (key) => {
      const pill = window.__nb116.pills[key];
      const lbl = pill.querySelector('.iaFmtLbl');
      const fill = pill.querySelector('.bufFill');
      const anim = (el) => getComputedStyle(el).animationName;
      return {
        text: String(lbl.textContent || '').trim(),
        cls: pill.className,
        pct: pill.style.getPropertyValue('--buf-pct').trim(),
        animPill: anim(pill),
        animLbl: anim(lbl),
        animFill: anim(fill),
        display: getComputedStyle(pill).display,
      };
    };
  });

  // 1) Live label transitions across every view: 0% -> (0%) - FMT, 42% -> (42%) - FMT, cached -> FMT.
  const viewKeys = ['ia', 'dc', 'pl', 'lib', 'fav', 'np'];
  const transitions = {};
  for (const key of viewKeys) {
    await page.evaluate((key) => {
      const el = window.__nb116.pills[key];
      window.__nb116.sameRefs = window.__nb116.sameRefs || {};
      window.__nb116.sameRefs[key] = {
        pill: el,
        lbl: el.querySelector('.iaFmtLbl'),
        fill: el.querySelector('.bufFill'),
      };
    }, key);

    await page.evaluate((key) => window.__nb116Paint(key, { state: 'downloading', loaded: 0, total: 100, pct: 0 }), key);
    await sleep(60);
    const at0 = await page.evaluate((key) => window.__nb116Read(key), key);

    await page.evaluate((key) => window.__nb116Paint(key, { state: 'downloading', loaded: 42, total: 100, pct: 42 }), key);
    await sleep(60);
    const at42 = await page.evaluate((key) => {
      const r = window.__nb116Read(key);
      const ref = window.__nb116.sameRefs[key];
      const pill = window.__nb116.pills[key];
      r.same = pill === ref.pill && pill.querySelector('.iaFmtLbl') === ref.lbl && pill.querySelector('.bufFill') === ref.fill;
      return r;
    }, key);

    await page.evaluate((key) => window.__nb116Paint(key, { state: 'cached', loaded: 100, total: 100 }), key);
    await sleep(60);
    const cached = await page.evaluate((key) => window.__nb116Read(key), key);

    transitions[key] = { at0, at42, cached };
    const fmt = key === 'pl' || key === 'lib' || key === 'np' ? 'FLAC' : 'WAV';
    check(
      at0.text === '(0%) - ' + fmt && at42.text === '(42%) - ' + fmt && cached.text === fmt &&
        at0.cls.includes('buf-loading') && !cached.cls.includes('buf-loading') &&
        cached.display !== 'none',
      'NB-116: ' + key + ' badge renders 0% -> 42% -> format (' + JSON.stringify({ at0: at0.text, at42: at42.text, cached: cached.text }) + ')',
    );
    check(at42.same && at42.pct === '42%', 'NB-116: ' + key + ' updates label in place at 42% (' + at42.pct + ')');
    check(
      [at0.animPill, at0.animLbl, at0.animFill, at42.animPill, at42.animLbl, at42.animFill].every((n) => n === 'none'),
      'NB-116: ' + key + ' downloading badge/label/fill have no CSS animation (' + JSON.stringify([at0.animPill, at0.animLbl, at0.animFill, at42.animPill, at42.animLbl, at42.animFill]) + ')',
    );
  }

  // 2) Queued / connecting rows show (0%) - FMT, still steady and unanimated.
  for (const key of ['ia', 'dc', 'pl', 'lib', 'fav', 'np']) {
    await page.evaluate((key) => window.__nb116Paint(key, { state: 'queued', total: 100 }), key);
    await sleep(40);
    const q = await page.evaluate((key) => window.__nb116Read(key), key);
    const fmt = key === 'pl' || key === 'lib' || key === 'np' ? 'FLAC' : 'WAV';
    check(
      q.text === '(0%) - ' + fmt && q.cls.includes('buf-loading') && q.cls.includes('buf-indet') &&
        q.animPill === 'none' && q.animLbl === 'none' && q.animFill === 'none',
      'NB-116: ' + key + ' queued badge steady "(0%) - ' + fmt + '" (' + JSON.stringify(q) + ')',
    );
  }

  // 3) 100% / finished state and no clipping in fixed-width row views (.plRow, .libBrowseTrackRow, .npQRow).
  for (const key of ['pl', 'lib', 'np']) {
    for (const vp of [{ width: 1280, height: 800 }, { width: 900, height: 700 }]) {
      await page.setViewportSize(vp);
      await page.evaluate((key) => window.__nb116Paint(key, { state: 'downloading', loaded: 0, total: 0, pct: 100 }), key);
      await sleep(60);
      const wide = await page.evaluate((key) => {
        const pill = window.__nb116.pills[key];
        const lbl = pill.querySelector('.iaFmtLbl');
        const pr = pill.getBoundingClientRect();
        const lr = lbl.getBoundingClientRect();
        return {
          text: String(lbl.textContent || '').trim(),
          pillScroll: pill.scrollWidth, pillClient: pill.clientWidth,
          lblScroll: lbl.scrollWidth, lblClient: lbl.clientWidth,
          pillW: pr.width, lblW: lr.width,
          cls: pill.className,
          anim: [getComputedStyle(pill).animationName, getComputedStyle(lbl).animationName, getComputedStyle(pill.querySelector('.bufFill')).animationName],
        };
      }, key);
      check(
        wide.text === '(100%) - FLAC' && wide.pillScroll <= wide.pillClient && wide.lblScroll <= wide.lblClient &&
          wide.lblW > 0 && wide.pillW > 0 && wide.anim.every((n) => n === 'none'),
        'NB-116: ' + key + ' "(100%) - FLAC" fits without clipping @' + vp.width + 'x' + vp.height + ' (' + JSON.stringify(wide) + ')',
      );
    }
    await page.evaluate((key) => window.__nb116Paint(key, { state: 'cached', loaded: 100, total: 100 }), key);
    await sleep(40);
    const done = await page.evaluate((key) => window.__nb116Read(key), key);
    check(done.text === 'FLAC' && !done.cls.includes('buf-loading') && done.pct === '', 'NB-116: ' + key + ' finished badge returns to static FLAC');
  }

  // 4) Error state unchanged (not regressed into download percent format).
  await page.evaluate(() => window.__nb116Paint('ia', { state: 'error', message: 'boom' }));
  await sleep(40);
  const err = await page.evaluate(() => {
    const r = window.__nb116Read('ia');
    return { text: r.text, cls: r.cls, errorLabel: window.__amvLang.t('pl.dl.error') };
  });
  check(err.cls.includes('buf-error') && err.text === err.errorLabel && err.text !== '(0%) - WAV', 'NB-116: error badge still shows error label (' + JSON.stringify(err) + ')');

  check(pageErrors.length === 0, 'NB-116: no page errors ' + JSON.stringify(pageErrors.slice(0, 2)));

  await browser.close();
  srv.close();
}

await runPlaywright();
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
