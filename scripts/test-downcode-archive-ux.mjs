#!/usr/bin/env node
/**
 * Archive download progress card (Downcode G-Drive): in-place updates, stages, cancel/retry.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const htmlPath = join(ROOT, 'index.html');

let pass = 0;
let fail = 0;
const ok = (c, m, d = '') => {
  if (c) { pass++; console.log('PASS', m); }
  else { fail++; console.log('FAIL', m, d ? '-> ' + d : ''); }
};

async function launchChrome() {
  let chromium;
  try {
    chromium = (await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    chromium = (await import('playwright-core')).chromium;
  }
  for (const executablePath of [
    process.env.CHROME_EXECUTABLE_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)) {
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    } catch { /* next */ }
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

function archMockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  window.__AMV_DC_ARCH_STALL_MS = 1400;
  const vfs = {};
  const gdriveNodes = [
    { t: 0, id: 'a1', h: 'a1', name: '01 - Track.flac', path: 'Album/01 - Track.flac', size: 32000000, gdrive: { mode: 'file', id: 'a1' } },
  ];
  const state = {
    vfs, gdlistN: 0, archTick: 0, archMode: 'progress', cardRemovals: 0, calls: [],
    archStatus: false, stalledLoaded: 412000000,
  };
  window.__archMock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'titleformat.eval') return { success: true, result: '' };
      if (method === 'playlist.getAll') return { success: true, playlists: [] };
      if (method === 'playlist.getTracks') return { success: true, tracks: [], total: 0 };
      if (method === 'playback.getState') return { success: true, state: 'stopped' };
      if (method === 'playback.getCurrentTrack') return { success: true, found: false };
      if (method === 'file.mkdir' || method === 'file.write' || method === 'file.delete') return { success: true };
      if (method === 'file.read') {
        const p = String(params.path || '');
        if (state.archStatus && p.endsWith('.status')) {
          const tick = state.archTick++;
          if (state.archMode === 'stall') {
            return {
              success: true,
              content: JSON.stringify({
                state: 'running', stage: 'downloading', phase: 'download',
                loaded: state.stalledLoaded, got: state.stalledLoaded, total: 475000000, speed: 0, pct: 87,
              }),
            };
          }
          if (state.archMode === 'error') {
            return {
              success: true,
              content: JSON.stringify({ state: 'error', stage: 'error', code: 'network', error: 'Mock network error' }),
            };
          }
          if (tick <= 1) {
            return {
              success: true,
              content: JSON.stringify({
                state: 'running', stage: 'downloading', phase: 'download',
                loaded: 200000000, got: 200000000, total: 475000000, speed: 13000000, pct: 42,
              }),
            };
          }
          if (tick <= 3) {
            return {
              success: true,
              content: JSON.stringify({
                state: 'running', stage: 'downloading', phase: 'download',
                loaded: 412000000, got: 412000000, total: 475000000, speed: 12400000, pct: 87,
              }),
            };
          }
          if (tick === 4) {
            return {
              success: true,
              content: JSON.stringify({
                state: 'running', stage: 'extracting', phase: 'extract', got: 2, total: 10, pct: 20,
              }),
            };
          }
          if (tick >= 5) {
            return {
              success: true,
              content: JSON.stringify({ state: 'done', stage: 'done', done: true, pct: 100, size: 475000000 }),
            };
          }
        }
        if (vfs[p] !== undefined) return { success: true, content: vfs[p] };
        return { success: false, error: 'not found' };
      }
      if (method === 'shell.spawn') {
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        const outIdx = args.findIndex((a) => a.endsWith('.json') && a.includes('/r'));
        const outPath = outIdx >= 0 ? args[outIdx] : '';
        if (args.includes('--version')) return { success: true, exitCode: 0, stdout: 'Python 3.12.0' };
        if (outPath && args.includes('resolve_input')) {
          vfs[outPath] = JSON.stringify({
            ok: true, kind: 'gdrive', norm: '9129-7766',
            link: 'https://drive.google.com/file/d/1w8c9lfoZTsRpOfK0IZ3rj3B4zEwcVlF/view',
            host: 'drive.google.com', gdriveType: 'file', gdriveId: '1w8c9lfoZTsRpOfK0IZ3rj3B4zEwcVlF',
            resourceKey: '', note: 'Test Archive.zip',
          });
        } else if (outPath && args.includes('gdlist')) {
          if (state.gdlistN++ === 0) {
            vfs[outPath] = JSON.stringify({
              ok: true, pending: true, kind: 'gdrive', gdriveType: 'file',
              gdriveId: '1w8c9lfoZTsRpOfK0IZ3rj3B4zEwcVlF', title: 'Test Archive.zip',
              archivePath: '/tmp/amv-downcode-cache/gdrive-1w8c/archive.zip',
              extractDir: '/tmp/amv-downcode-cache/gdrive-1w8c/extract',
              archiveExt: 'zip', archiveSize: 475000000,
            });
          } else {
            vfs[outPath] = JSON.stringify({
              ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: '1w8c9lfoZTsRpOfK0IZ3rj3B4zEwcVlF',
              title: 'Test Archive.zip', total: 1, nodes: gdriveNodes,
            });
          }
        } else if (args.includes('gdprepare')) {
          const st = args.find((a) => String(a).endsWith('.status'));
          if (st) {
            state.archStatus = true;
            state.archTick = 0;
          }
        }
        return { success: true, exitCode: 0 };
      }
      return { success: true };
    },
    on() { return () => {}; },
  };
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.removedNodes) {
        if (n && n.id === 'dcArchiveCard') state.cardRemovals++;
      }
    }
  });
  window.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('dcMsg');
    if (root) obs.observe(root, { childList: true, subtree: true });
  });
}

const staticHtml = readFileSync(htmlPath, 'utf8');
ok(staticHtml.includes('dcArchCard'), 'built html includes archive card styles');
ok(staticHtml.includes('dcArchiveCardEnsure'), 'built html includes archive card logic');

async function run() {
  const srv = await new Promise((resolve) => {
    const s = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1);
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404); res.end();
      }
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await launchChrome();
  const context = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  await context.addInitScript(archMockInit);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const t = msg.text();
    if (/Failed to load resource/i.test(t)) return;
    consoleErrors.push(t);
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="dc"]')?.click());
  await page.waitForTimeout(200);

  // Happy path: progress card + in-place updates + completion
  await page.fill('#dcCode', '9129-7766');
  await page.click('#dcSubmit');
  await page.waitForTimeout(1200);
  const snap1 = await page.evaluate(() => {
    const card = document.getElementById('dcArchiveCard');
    if (!card) return null;
    return {
      bar: (card.querySelector('.dcArchBarFill') || {}).style.width || '',
      meta: (card.querySelector('.dcArchMeta') || {}).textContent || '',
      stage: (card.querySelector('.dcArchStage') || {}).textContent || '',
      pct: (card.querySelector('.dcArchPct') || {}).textContent || '',
      cancel: !!(card.querySelector('.dcArchCancel') && card.querySelector('.dcArchCancel').offsetParent !== null),
    };
  });
  ok(!!snap1, 'archive card visible during download');
  ok(snap1 && /%/.test(snap1.pct), 'shows percentage', snap1 && snap1.pct);
  ok(snap1 && snap1.bar && snap1.bar !== '0%', 'progress bar has width', snap1 && snap1.bar);
  ok(snap1 && /MB/.test(snap1.meta) && snap1.meta.includes('/'), 'meta shows MB / MB', snap1 && snap1.meta);
  ok(snap1 && /MB\/s|KB\/s/.test(snap1.meta), 'meta shows speed', snap1 && snap1.meta);
  ok(snap1 && snap1.cancel, 'cancel button visible while active');

  await page.evaluate(() => { window.__archMock.cardRemovals = 0; });
  await page.waitForTimeout(1100);
  const inPlace = await page.evaluate(() => ({
    removals: window.__archMock.cardRemovals,
    sameCard: !!document.getElementById('dcArchiveCard'),
    pct: (document.querySelector('#dcArchiveCard .dcArchPct') || {}).textContent || '',
  }));
  ok(inPlace.removals === 0, 'zero archive card DOM removals between poll ticks');
  ok(inPlace.sameCard, 'same card node kept between ticks');
  ok(/87%|42%|\d+%/.test(inPlace.pct), 'percentage updated in place', inPlace.pct);

  await page.waitForTimeout(2600);
  const snap2 = await page.evaluate(() => {
    const card = document.getElementById('dcArchiveCard');
    const item = document.getElementById('dcItemView');
    return {
      card: !!card,
      item: item && item.classList.contains('show'),
    };
  });
  ok(!snap2.card && snap2.item, 'card cleared and album view shown after completion');

  // Stall path
  await page.evaluate(() => {
    const s = window.__archMock;
    s.gdlistN = 0; s.archTick = 0; s.archStatus = false; s.archMode = 'stall'; s.cardRemovals = 0;
  });
  await page.fill('#dcCode', '9129-7766');
  await page.click('#dcSubmit');
  await page.waitForTimeout(2600);
  const stallUi = await page.evaluate(() => {
    const card = document.getElementById('dcArchiveCard');
    if (!card) return null;
    return {
      stalled: card.classList.contains('stalled'),
      warn: (card.querySelector('.dcArchWarn') || {}).classList.contains('show'),
      retry: !!(card.querySelector('.dcArchRetry') && card.querySelector('.dcArchRetry').offsetParent !== null),
    };
  });
  ok(stallUi && stallUi.stalled && stallUi.warn && stallUi.retry, 'stall shows warning + retry');

  // Cancel path
  await page.evaluate(() => {
    const s = window.__archMock;
    s.gdlistN = 0; s.archTick = 0; s.archStatus = true; s.archMode = 'progress'; s.cardRemovals = 0;
  });
  await page.fill('#dcCode', '9129-7766');
  await page.click('#dcSubmit');
  await page.waitForTimeout(700);
  await page.click('#dcArchiveCard .dcArchCancel');
  await page.waitForTimeout(400);
  const cancelUi = await page.evaluate(() => ({
    foot: (document.getElementById('dcFootMsg') || {}).textContent || '',
    card: !!document.getElementById('dcArchiveCard'),
    item: document.getElementById('dcItemView').classList.contains('show'),
  }));
  ok(/dừng|Stopped/i.test(cancelUi.foot), 'cancel updates footer', cancelUi.foot);
  ok(cancelUi.card && !cancelUi.item, 'cancel keeps msg view with card, no album');

  // Error path
  await page.evaluate(() => {
    const s = window.__archMock;
    s.gdlistN = 0; s.archTick = 0; s.archStatus = true; s.archMode = 'error'; s.cardRemovals = 0;
  });
  await page.fill('#dcCode', '9129-7766');
  await page.click('#dcSubmit');
  await page.waitForTimeout(1600);
  const errUi = await page.evaluate(() => {
    const card = document.getElementById('dcArchiveCard');
    if (!card) return null;
    return {
      error: card.classList.contains('error'),
      retry: !!(card.querySelector('.dcArchRetry') && card.querySelector('.dcArchRetry').offsetParent !== null),
      warn: (card.querySelector('.dcArchWarn') || {}).textContent || '',
    };
  });
  ok(errUi && errUi.error && errUi.retry && errUi.warn, 'error state shows retry + message');

  ok(pageErrors.length === 0, 'zero pageerror (' + pageErrors.join('; ') + ')');
  ok(consoleErrors.length === 0, 'zero console.error (' + consoleErrors.join('; ') + ')');

  await context.close();
  await browser.close();
  srv.close();
  console.log('\nRESULT:', pass, 'passed,', fail, 'failed');
  if (fail) process.exit(1);
}

// Build must run before static checks on source-only commit; load built html if missing snippets
if (!staticHtml.includes('dcArchiveCardEnsure')) {
  console.log('WARN: run node scripts/build-skin.mjs before this test (using live build expected)');
}

run().catch((e) => { console.error(e); process.exit(1); });