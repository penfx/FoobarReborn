#!/usr/bin/env node
/**
 * Sidebar PLAYLISTS: create (+), rename, delete via glass modal (#libPlModal).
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
  'id="libNavPlNew"',
  'id="libPlModal"',
  'libPlModalCard',
  'openLibPlModal',
  'createPlaylistByName',
  'renamePlaylistEntry',
  '__amvCustomPlaylists',
]) {
  ok(html.includes(s), 'static: ' + s);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mockInit() {
  try {
    if (!sessionStorage.getItem('__amvPlCrudMock')) {
      localStorage.clear();
      sessionStorage.setItem('__amvPlCrudMock', '1');
    }
  } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title) => ({
    path: p, absolutePath: p, subsong: 0, title, artist: 'A', album: 'Al', duration: 180,
    trackNumber: 1, totalTracks: 1, bitrate: 320,
  });
  const playlists = [
    { guid: 'g-default', name: 'Default Playlist', isActive: true, isLocked: true, isAutoplaylist: false, tracks: [mk('/m/a.mp3', 'A')] },
    { guid: 'g-chill', name: 'Chill', isActive: false, isLocked: false, isAutoplaylist: false, tracks: [mk('/m/c.mp3', 'C')] },
    { guid: 'g-np', name: 'Now Playing', isActive: false, isLocked: false, isAutoplaylist: true, tracks: [] },
    { guid: 'g-ia', name: 'Archive.org', isActive: false, isLocked: false, isAutoplaylist: false, tracks: [] },
  ];
  const state = { playlists, calls: [] };
  window.__plCrudMock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return { success: true, state: 'paused' };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: playlists[0].tracks[0] };
      if (method === 'playback.getCurrentTrackIndex') return { success: true, found: true, playlistGuid: 'g-default', index: 0 };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 180 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: 0, muted: false };
      if (method === 'playback.getPlaybackOrder') return { success: true, order: 'default', name: 'default', index: 0 };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'titleformat.eval') return { success: true, result: '' };
      if (method === 'lyrics.get') return { success: true, available: false };
      if (method === 'playlist.getAll') {
        return {
          success: true,
          playlists: state.playlists.map((p, i) => ({
            index: i,
            guid: p.guid,
            name: p.name,
            trackCount: (p.tracks || []).length,
            isActive: !!p.isActive,
            isLocked: !!p.isLocked,
            isAutoplaylist: !!p.isAutoplaylist,
          })),
        };
      }
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid) || state.playlists[0];
        const tracks = (p.tracks || []).map((t, i) => ({ ...t, index: i, formats: {} }));
        return { success: true, guid: p.guid, name: p.name, tracks, items: tracks, total: tracks.length };
      }
      if (method === 'playlist.create') {
        const name = String(params.name || '').trim();
        const guid = 'g-new-' + state.playlists.length;
        state.playlists.push({ guid, name, isActive: false, isLocked: false, isAutoplaylist: false, tracks: [] });
        return { success: true, guid, index: state.playlists.length - 1 };
      }
      if (method === 'playlist.rename') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid);
        if (p) p.name = String(params.name || p.name);
        return { success: true };
      }
      if (method === 'playlist.remove') {
        const i = state.playlists.findIndex((x) => x.guid === params.playlistGuid);
        if (i >= 0) {
          const wasActive = state.playlists[i].isActive;
          state.playlists.splice(i, 1);
          if (wasActive && state.playlists[0]) state.playlists[0].isActive = true;
        }
        return { success: true };
      }
      if (method === 'playlist.setActive') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid);
        if (p) state.playlists.forEach((x) => { x.isActive = x === p; });
        return { success: true, guid: p ? p.guid : '' };
      }
      if (method === 'playlist.playTrack') return { success: true };
      if (method === 'playlist.clear' || method === 'playlist.removeTracks' || method === 'playlist.addPaths') return { success: true, addedCount: 0 };
      if (method === 'file.exists') return { success: true, exists: true, size: 4096 };
      return { success: true };
    },
    on() { return () => {}; },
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
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] }); } catch { /* */ }
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch { return null; }
}

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1);
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404); res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/index.html` }));
  });
}

async function runPlaywright(url) {
  const browser = await launchBrowser();
  if (!browser) {
    console.log('SKIP playwright (no browser)');
    return;
  }
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(mockInit);
  const page = await context.newPage();
  const errs = [];
  const conErrs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const t = msg.text();
    if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404|Failed to load resource/i.test(t)) conErrs.push(t);
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.__amvShell && window.__amvCustomPlaylists), null, { timeout: 30000 });
  await sleep(2200);
  await page.waitForSelector('#libNavPlaylists .libNavPlRow', { timeout: 8000 });

  await page.click('#libNavPlNew');
  await page.waitForSelector('#libPlModal.open', { timeout: 3000 });
  await page.waitForFunction(
    () => document.activeElement && document.activeElement.id === 'libPlModalInput',
    null,
    { timeout: 3000 },
  );
  ok(true, 'create: modal open with focused input');

  await page.fill('#libPlModalInput', 'Jazz Break');
  await page.click('#libPlModalOk');
  await page.waitForFunction(() => !document.getElementById('libPlModal').classList.contains('open'), null, { timeout: 5000 });
  await sleep(400);

  const afterCreate = await page.evaluate(() => {
    const names = [...document.querySelectorAll('#libNavPlaylists .libNavLblTxt')].map((n) => n.textContent.trim());
    const active = document.querySelector('#libNavPlaylists .libNavBtn.on');
    const calls = (window.__plCrudMock && window.__plCrudMock.calls) || [];
    return {
      names,
      active: active ? active.textContent.trim() : '',
      created: calls.some((c) => c.method === 'playlist.create' && c.params && c.params.name === 'Jazz Break'),
    };
  });
  ok(afterCreate.created, 'create: playlist.create called');
  ok(afterCreate.names.includes('Jazz Break'), 'create: Jazz Break in sidebar (' + afterCreate.names.join(', ') + ')');
  ok(afterCreate.active.includes('Jazz Break'), 'create: new playlist selected');

  await page.evaluate(() => {
    const row = [...document.querySelectorAll('#libNavPlaylists .libNavPlRow')].find((r) => (r.querySelector('.libNavLblTxt') || {}).textContent.trim() === 'Jazz Break');
  if (!row) throw new Error('missing Jazz row');
    row.querySelector('.libNavPlRen').click();
  });
  await page.waitForSelector('#libPlModal.open', { timeout: 3000 });
  const renamePrefill = await page.inputValue('#libPlModalInput');
  ok(renamePrefill === 'Jazz Break', 'rename: prefilled name');
  await page.fill('#libPlModalInput', 'Jazz Lounge');
  await page.click('#libPlModalOk');
  await sleep(500);
  const afterRename = await page.evaluate(() => ({
    names: [...document.querySelectorAll('#libNavPlaylists .libNavLblTxt')].map((n) => n.textContent.trim()),
    renamed: (window.__plCrudMock.calls || []).some((c) => c.method === 'playlist.rename' && c.params && c.params.name === 'Jazz Lounge'),
  }));
  ok(afterRename.renamed, 'rename: playlist.rename called');
  ok(afterRename.names.includes('Jazz Lounge') && !afterRename.names.includes('Jazz Break'), 'rename: sidebar label updated');

  await page.evaluate(() => {
    const row = [...document.querySelectorAll('#libNavPlaylists .libNavPlRow')].find((r) => (r.querySelector('.libNavLblTxt') || {}).textContent.trim() === 'Jazz Lounge');
    if (!row) throw new Error('missing Jazz Lounge row');
    row.querySelector('.libNavPlDel').click();
  });
  await page.waitForSelector('#libPlModal.open', { timeout: 3000 });
  await page.click('#libPlModalOk.primary, #libPlModalOk.danger, #libPlModalOk');
  await sleep(500);
  const afterDel = await page.evaluate(() => ({
    names: [...document.querySelectorAll('#libNavPlaylists .libNavLblTxt')].map((n) => n.textContent.trim()),
    removed: (window.__plCrudMock.calls || []).some((c) => c.method === 'playlist.remove'),
  }));
  ok(afterDel.removed, 'delete: playlist.remove called');
  ok(!afterDel.names.includes('Jazz Lounge'), 'delete: removed from sidebar');

  const systemActs = await page.evaluate(() => {
    const out = {};
    for (const label of ['Default Playlist', 'Now Playing', 'Archive.org']) {
      const row = [...document.querySelectorAll('#libNavPlaylists .libNavPlRow')].find((r) => (r.querySelector('.libNavLblTxt') || {}).textContent.trim() === label);
      out[label] = row ? row.querySelectorAll('.libNavPlAct').length : -1;
    }
    return out;
  });
  ok(systemActs['Default Playlist'] === 0, 'system: no actions on Default Playlist');
  ok(systemActs['Now Playing'] === 0, 'system: no actions on Now Playing');
  ok(systemActs['Archive.org'] === 0, 'system: no actions on Archive.org');

  ok(errs.length === 0, 'zero pageerror (' + errs.join('; ') + ')');
  ok(conErrs.length === 0, 'zero console.error (' + conErrs.join('; ') + ')');

  await browser.close();
}

const { srv, url } = await startServer();
try {
  await runPlaywright(url);
} finally {
  srv.close();
}

console.log('\nResults:', pass, 'passed,', fail, 'failed');
process.exit(fail ? 1 : 0);