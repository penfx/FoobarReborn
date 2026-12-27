#!/usr/bin/env node
/**
 * NB-81: online album/track download → custom playlist.
 * Verifies:
 *  1. Playlist downloads run through the global 2-slot scheduler (Archive.org + Downcode).
 *  2. Pending rows appear immediately with live sync-status pills and a download summary,
 *     updating in place (no row/img DOM removals), preserving album order, no duplicates.
 *  3. "Add to playlist" → Create / Enter creates the playlist and immediately adds + downloads
 *     into it (single-track + and full album, Archive.org and Downcode), including duplicate names.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const REPO = join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
const check = (cond, msg, detail) => {
  if (cond) {
    pass++;
    console.log('PASS', msg);
  } else {
    fail++;
    console.log('FAIL', msg, detail === undefined ? '' : ('-> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
  }
};

async function launchBrowser() {
  let chromium;
  try {
    const mod = await import(join(REPO, 'node_modules', 'playwright-core', 'index.mjs'));
    chromium = mod.chromium;
  } catch {
    const mod = await import('playwright-core');
    chromium = mod.chromium;
  }
  const exe = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Users/utninh/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find((p) => p && existsSync(p));
  for (const executablePath of exe ? [exe] : []) {
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
    } catch (e) {}
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

const server = createServer((req, res) => {
  const u = (req.url || '').split('?')[0];
  if (u === '/' || u === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(readFileSync(join(ROOT, 'index.html')));
    return;
  }
  if (u.startsWith('/~art/')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#1f6feb"/></svg>');
    return;
  }
  res.writeHead(404);
  res.end('');
});
const srv = await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server)); });
const BASE = `http://127.0.0.1:${srv.address().port}/index.html`;
const browser = await launchBrowser();

function sleepMsFromUrl(url) {
  let decoded = String(url || '');
  try { decoded = decodeURIComponent(decoded); } catch (e) {}
  const m = /Track (\d+)/i.exec(decoded);
  const i = m ? parseInt(m[1], 10) - 1 : 0;
  // Deliberately out-of-order completion: the album order must still be preserved.
  const delays = [450, 1900, 1600, 1300, 1400, 1700, 1500, 1800, 1350, 1750, 1100, 1850];
  return delays[i % delays.length];
}

function makeEnv(name) {
  const fsRoot = `/tmp/nb81-pldl-${name}`;
  rmSync(fsRoot, { recursive: true, force: true });
  mkdirSync(fsRoot + '/tmp/amv-buffer-cache', { recursive: true });
  mkdirSync(fsRoot + '/tmp/amv-downcode-cache', { recursive: true });
  const disk = (p) => fsRoot + String(p || '');
  const env = {
    fsRoot,
    disk,
    host: {
      archiveActive: 0,
      archivePeak: 0,
      archiveSpawns: [],
      dcActive: 0,
      dcPeak: 0,
      dcSpawns: [],
      activeTimers: new Set(),
      archiveJobs: new Map(),
      dcNodes: [],
      dcResolve: null,
    },
  };
  return env;
}

async function openScenario(browser, name, cfg = {}) {
  const env = makeEnv(name);
  const host = env.host;
  if (cfg.dcNodes) host.dcNodes = cfg.dcNodes;
  const context = await browser.newContext({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const ok = (o) => Object.assign({ success: true }, o || {});
    const disk = env.disk;
    if (method === 'file.getInfo') {
      if (String(params.path || '') === '%profile%') return ok({ exists: true, isFile: false, isDirectory: true, path: '/tmp/amv-test-profile' });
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
      mkdirSync(disk(params.path), { recursive: true });
      return ok();
    }
    if (method === 'file.list') return ok({ files: [] });
    if (method === 'shell.spawn') {
      const args = (params.args || []).map(String);
      const exe = String(params.executable || '');
      // BUF_VALIDATE_PY writes its verdict to the last argument (*.chk)
      const last = args[args.length - 1] || '';
      if (last.endsWith('.chk')) {
        mkdirSync(dirname(disk(last)), { recursive: true });
        writeFileSync(disk(last), 'ok');
        return ok({ exitCode: 0 });
      }
      if (args[2] === 'amvbuf') {
        const nameArg = args[4];
        const url = args[5];
        const expected = parseInt(args[7], 10) || 100000;
        const out = disk(String(args[3] || '/tmp/amv-buffer-cache') + '/' + nameArg);
        const part = out + '.part';
        host.archiveActive++;
        host.archivePeak = Math.max(host.archivePeak, host.archiveActive);
        host.archiveSpawns.push({ url, at: Date.now() });
        mkdirSync(dirname(out), { recursive: true });
        const total = expected;
        const job = { name: nameArg, out, part, active: true, timers: [] };
        const finish = () => {
          if (!job.active) return;
          job.active = false;
          try {
            const buf = Buffer.alloc(total, 1);
            buf.write('fLaC', 0, 'ascii');
            writeFileSync(out, buf);
            try { unlinkSync(part); } catch (e) {}
          } catch (e) {}
          host.archiveActive = Math.max(0, host.archiveActive - 1);
        };
        job.timers.push(setTimeout(() => {
          if (!job.active) return;
          try { writeFileSync(part, Buffer.alloc(Math.max(4096, Math.min(total - 1, Math.floor(total * 0.21))), 0)); } catch (e) {}
        }, 60));
        job.timers.push(setTimeout(() => {
          if (!job.active) return;
          try { writeFileSync(part, Buffer.alloc(Math.max(4096, Math.min(total - 1, Math.floor(total * 0.63))), 0)); } catch (e) {}
        }, 260));
        job.timers.push(setTimeout(finish, sleepMsFromUrl(url)));
        host.archiveJobs.set(nameArg, job);
        for (const t of job.timers) host.activeTimers.add(t);
        return ok();
      }
      if (args[2] === 'amvkill') {
        const nameArg = args[4];
        const job = host.archiveJobs.get(nameArg);
        if (job && job.active) {
          job.active = false;
          for (const t of job.timers) clearTimeout(t);
          host.archiveActive = Math.max(0, host.archiveActive - 1);
          try { unlinkSync(job.part); } catch (e) {}
          try { rmSync(job.out, { force: true }); } catch (e) {}
        }
        return ok();
      }
      const cmdIdx = args.findIndex((a) => ['resolve_input', 'gdlist', 'gdget', 'gdprobe', 'list'].includes(a));
      if (cmdIdx >= 0) {
        const cmd = args[cmdIdx];
        if (cmd === 'resolve_input') {
          const out = args[cmdIdx + 2];
          const res = host.dcResolve || {
            ok: true, kind: 'gdrive', norm: args[cmdIdx + 1] || 'code',
            link: 'https://drive.google.com/drive/folders/folder-nb81', host: 'drive.google.com',
            gdriveType: 'folder', gdriveId: 'folder-nb81', resourceKey: '', note: 'NB81 Album',
          };
          mkdirSync(dirname(disk(out)), { recursive: true });
          writeFileSync(disk(out), JSON.stringify(res));
          return ok({ exitCode: 0 });
        }
        if (cmd === 'gdlist') {
          const out = args[cmdIdx + 4];
          const payload = {
            ok: true, kind: 'gdrive', gdriveType: 'folder', gdriveId: 'folder-nb81',
            title: 'NB81 Album', total: host.dcNodes.length, cacheKey: 'gdrive-folder-folder-nb81', nodes: host.dcNodes,
          };
          mkdirSync(dirname(disk(out)), { recursive: true });
          writeFileSync(disk(out), JSON.stringify(payload));
          return ok({ exitCode: 0 });
        }
        if (cmd === 'gdget') {
          if (args[cmdIdx + 1] === 'file') {
            const fid = args[cmdIdx + 2];
            const outPath = args[cmdIdx + 4];
            const statusPath = args[cmdIdx + 5];
            const size = parseInt(args[cmdIdx + 6], 10) || 100000;
            const node = host.dcNodes.find((n) => n && (n.id === fid || n.h === fid)) || { name: fid + '.flac' };
            const idxMatch = /Track (\d+)/i.exec(String(node.name || ''));
            const idx = idxMatch ? parseInt(idxMatch[1], 10) - 1 : 0;
            const dcDelays = [1000, 2800, 1800, 2200, 2600, 2000, 2400, 3000, 2100, 2700, 1500, 1900];
            const dcDelay = dcDelays[idx % dcDelays.length];
            host.dcActive++;
            host.dcPeak = Math.max(host.dcPeak, host.dcActive);
            host.dcSpawns.push({ fid, outPath, idx, at: Date.now() });
            mkdirSync(dirname(disk(statusPath)), { recursive: true });
            mkdirSync(dirname(disk(outPath)), { recursive: true });
            const writeStatus = (o) => { try { writeFileSync(disk(statusPath), JSON.stringify(o)); } catch (e) {} };
            writeStatus({ state: 'running', got: Math.floor(size * 0.21), total: size, size });
            const t1 = setTimeout(() => writeStatus({ state: 'running', got: Math.floor(size * 0.58), total: size, size }), 300);
            const t2 = setTimeout(() => {
              try {
                const buf = Buffer.alloc(size, 2);
                buf.write('fLaC', 0, 'ascii');
                writeFileSync(disk(outPath), buf);
                writeStatus({ state: 'done', size });
              } catch (e) {}
              host.dcActive = Math.max(0, host.dcActive - 1);
            }, dcDelay);
            host.activeTimers.add(t1); host.activeTimers.add(t2);
            return ok({ exitCode: 0 });
          }
          return ok({ exitCode: 0 });
        }
        if (cmd === 'list') {
          const out = args[args.length - 1];
          mkdirSync(dirname(disk(out)), { recursive: true });
          writeFileSync(disk(out), JSON.stringify({ ok: false, error: 'unused' }));
          return ok({ exitCode: 0 });
        }
      }
      return ok({ exitCode: 0 });
    }
    if (method === 'gf/audio.openStream') return { success: true };
    if (method === 'http.get') return { success: false, status: 404, body: '' };
    return ok();
  });

  await page.addInitScript((cfg) => {
    try { localStorage.clear(); } catch (e) {}
    window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
    window.__AMV_OTA_APPLY_DELAY_MS = 600000;
    window.__archiveMetas = cfg.archiveMetas || {};
    const mk = (p, title, extra) => Object.assign({
      path: p, absolutePath: p, subsong: 0, title, artist: 'Artist', album: 'Album',
      duration: 200, trackNumber: 1, totalTracks: 1, bitrate: 320,
      format: 'FLAC', codec: 'FLAC', formats: {},
    }, extra || {});
    const playlists = (cfg.playlists || []).map((p) => ({
      guid: p.guid, name: p.name,
      tracks: (p.tracks || []).map((t) => mk(t.path, t.title, t)),
    }));
    if (!playlists.length) {
      playlists.push({ guid: 'g-chill', name: 'Chill', tracks: [] });
    }
    const state = {
      playlists, activeGuid: playlists[0].guid, current: mk('/music/current.flac', 'Current'),
      playState: 'stopped', calls: [], vfs: {}, listeners: {}, createSeq: 0,
    };
    window.__mock = state;
    const findPl = (guid) => state.playlists.find((p) => p && p.guid === guid) || null;
    const findByName = (name) => state.playlists.find((p) => p && p.name === name) || null;
    const fmtOf = (p) => {
      const m = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(String(p || ''));
      return m ? m[1].toUpperCase() : '';
    };
    const titleOf = (p) => {
      const base = String(p || '').split('/').pop().split('?')[0].replace(/\.[^.]+$/, '');
      return base || 'Track';
    };
    const mkTrack = (p, title, duration) => mk(p, title || titleOf(p), {
      duration: duration || 200, format: fmtOf(p), codec: fmtOf(p), index: 0,
    });
    const pushTrack = (pl, p, title, duration) => {
      const t = mkTrack(p, title, duration);
      t.index = pl.tracks.length;
      pl.tracks.push(t);
    };
    const expandM3u = (path, content) => {
      const out = [];
      const lines = String(content || '').split(/\r?\n/);
      let title = '';
      let duration = 0;
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#EXTINF:')) {
          const body = line.slice(8);
          const comma = body.indexOf(',');
          duration = parseFloat(body.slice(0, comma)) || 0;
          title = comma >= 0 ? body.slice(comma + 1).trim() : '';
          continue;
        }
        if (line.startsWith('#')) continue;
        out.push({ path: line, title, duration });
        title = ''; duration = 0;
      }
      return out;
    };
    window.fb2k = {
      async invoke(method, params) {
        params = params || {};
        state.calls.push({ method, params });
        if (method === 'playback.getState') return { success: true, state: state.playState };
        if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
        if (method === 'playback.getCurrentTrackIndex') return { success: true, found: false };
        if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
        if (method === 'playback.getVolume') return { success: true, volume: 70, volumeDb: 0, muted: false };
        if (method === 'playback.getPlaybackOrder' || method === 'playback.getOrder') return { success: true, order: 'default', name: 'default', index: 0 };
        if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
        if (method === 'titleformat.eval') return { success: true, result: '' };
        if (method === 'lyrics.get') return { success: true, available: false };
        if (method === 'queue.get') return { success: true, items: [] };
        if (method === 'playlist.getAll') {
          return {
            success: true,
            playlists: state.playlists.map((p, i) => ({
              index: i, guid: p.guid, name: p.name, trackCount: p.tracks.length,
              isActive: p.guid === state.activeGuid, isLocked: false, isAutoplaylist: false,
            })),
          };
        }
        if (method === 'playlist.getActive') {
          const p = findPl(state.activeGuid) || state.playlists[0];
          return { success: true, playlist: { guid: p.guid, name: p.name, trackCount: p.tracks.length }, guid: p.guid, name: p.name };
        }
        if (method === 'playlist.create') {
          const name = String(params.name || '').trim();
          if (cfg.duplicateCreateReturnsNull && findByName(name)) return { success: false, code: 'EXISTS', error: 'exists' };
          state.createSeq++;
          const p = { guid: 'pl-new-' + state.createSeq, name, tracks: [] };
          state.playlists.push(p);
          return { success: true, guid: p.guid, index: state.playlists.length - 1 };
        }
        if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
          const p = findPl(params.playlistGuid || params.guid) || findPl(state.activeGuid) || state.playlists[0];
          const start = typeof params.start === 'number' ? params.start : 0;
          const count = typeof params.count === 'number' ? params.count : 500;
          return { success: true, tracks: p.tracks.slice(start, start + count).map((t, i) => Object.assign({}, t, { index: start + i, formats: {} })), total: p.tracks.length };
        }
        if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') {
          const p = findPl(params.playlistGuid);
          if (!p) return { success: false, code: 'NO_PLAYLIST' };
          let added = 0;
          for (const raw of params.paths || []) {
            const path = String(raw || '');
            if (!path) continue;
            if (/\.m3u8?$/i.test(path) && state.vfs[path] !== undefined) {
              for (const e of expandM3u(path, state.vfs[path])) { pushTrack(p, e.path, e.title, e.duration); added++; }
            } else {
              pushTrack(p, path, '', 0);
              added++;
            }
          }
          return { success: true, addedCount: added };
        }
        if (method === 'playlist.removeTracks') {
          const p = findPl(params.playlistGuid);
          if (p) {
            const set = new Set((params.items || []).map(Number));
            p.tracks = p.tracks.filter((t, i) => !set.has(i));
          }
          return { success: true };
        }
        if (method === 'playlist.clear') {
          const p = findPl(params.playlistGuid);
          if (p) p.tracks = [];
          return { success: true };
        }
        if (method === 'playlist.setActive') { const p = findPl(params.playlistGuid); if (p) state.activeGuid = p.guid; return { success: true }; }
        if (method === 'playlist.playTrack') return { success: true };
        if (method === 'http.get') {
          const u = String(params.url || '');
          if (window.__archiveMetas && /archive\.org\/metadata\//i.test(u)) {
            let id = '';
            try { id = decodeURIComponent(u.split('/metadata/')[1].split(/[?#]/)[0]); } catch (e) { id = u.split('/metadata/')[1] || ''; }
            const m = window.__archiveMetas[id] || window.__archiveMetas[Object.keys(window.__archiveMetas)[0]];
            if (m) return { success: true, status: 200, body: JSON.stringify(m) };
          }
          return { success: false, status: 404, body: '' };
        }
        if (method === 'file.write') {
          state.vfs[params.path] = params.content || '';
          return window.__hostCall(method, params);
        }
        if (method === 'file.read') {
          if (params.path && state.vfs[params.path] !== undefined) return { success: true, content: state.vfs[params.path] };
          return window.__hostCall(method, params);
        }
        if (method === 'file.delete') {
          if (params.path) delete state.vfs[params.path];
          return window.__hostCall(method, params);
        }
        if (['file.getInfo', 'file.exists', 'file.mkdir', 'file.list'].includes(method)) {
          return window.__hostCall(method, params);
        }
        if (method === 'shell.spawn') return window.__hostCall(method, params);
        return { success: true };
      },
      on() { return () => {}; },
      off() {},
    };
  }, cfg);

  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.__amvNb65 && window.__amvSyncStatus && window.__amvLang), null, { timeout: 20000 });
  await sleep(700);
  return { env, host, context, page, errors };
}

function makeArchiveMeta(id, count = 12) {
  const files = [];
  for (let i = 1; i <= count; i++) {
    const n = String(i).padStart(2, '0');
    files.push({ name: `Track ${n}.flac`, format: 'Flac', size: '100000', length: '200', track: String(i), title: `Track ${n}`, source: 'original' });
    files.push({ name: `Track ${n}.mp3`, format: 'VBR MP3', size: '12000', length: '200', track: String(i), title: `Track ${n}`, source: 'derivative' });
  }
  return {
    metadata: { identifier: id, title: 'Online Album', creator: 'Archive Artist', year: '2024', mediatype: 'audio' },
    files,
  };
}

async function openArchiveItem(page, id, count = 12) {
  await page.click('[data-lib-nav="online-ia"]').catch(() => {});
  await sleep(150);
  await page.fill('#iaSearch', `https://archive.org/details/${id}`);
  await page.press('#iaSearch', 'Enter');
  const ok = await page.waitForFunction((count) => document.querySelectorAll('#iaTracks .iaTrk').length === count, count, { timeout: 6000 }).then(() => true).catch(() => false);
  return ok;
}

async function chooseExistingPlaylist(page, name) {
  await page.waitForFunction(() => document.querySelectorAll('#addPlPicker .apItem').length > 0, null, { timeout: 5000 });
  const clicked = await page.evaluate((name) => {
    const items = [...document.querySelectorAll('#addPlPicker .apItem')];
    const b = items.find((el) => (el.querySelector('.apNm') || {}).textContent === name);
    if (!b) return false;
    b.click();
    return true;
  }, name);
  return clicked;
}

async function readPlaylistRows(page) {
  return page.evaluate(() => [...document.querySelectorAll('#plList .plRow')]
    .filter((el) => el.style.display !== 'none' && el._row)
    .map((el) => ({
      title: (el.querySelector('.tt') || {}).textContent || '',
      index: el._row.index,
      staged: !!el._row._staged,
      pill: ((el.querySelector('.iaFmt') || {}).textContent || '').trim(),
      pillClass: (el.querySelector('.iaFmt') || {}).className || '',
      pillShown: !!(el.querySelector('.iaFmt') && getComputedStyle(el.querySelector('.iaFmt')).display !== 'none'),
    })));
}

async function installRowObserver(page) {
  await page.evaluate(() => {
    const list = document.getElementById('plList');
    const obs = window.__nb81Obs = {
      rowRemoves: 0, imgRemoves: 0, rowAdds: 0, imgAdds: 0, records: 0,
      active: true,
      mo: null,
    };
    const countNodes = (nodes, kind) => {
      for (const n of nodes || []) {
        if (!(n && n.nodeType === 1)) continue;
        if (kind === 'row') {
          if (n.matches && n.matches('.plRow')) obs.rowRemoves++;
          const rows = n.querySelectorAll ? n.querySelectorAll('.plRow') : [];
          obs.rowRemoves += rows.length;
        } else {
          if (n.matches && n.matches('img')) obs.imgRemoves++;
          const imgs = n.querySelectorAll ? n.querySelectorAll('img') : [];
          obs.imgRemoves += imgs.length;
        }
      }
    };
    const addedCount = (nodes, sel) => {
      let c = 0;
      for (const n of nodes || []) {
        if (!(n && n.nodeType === 1)) continue;
        if (n.matches && n.matches(sel)) c++;
        if (n.querySelectorAll) c += n.querySelectorAll(sel).length;
      }
      return c;
    };
    obs.mo = new MutationObserver((muts) => {
      obs.records += muts.length;
      for (const m of muts) {
        if (m.type === 'childList') {
          countNodes(m.removedNodes, 'row');
          countNodes(m.removedNodes, 'img');
          obs.rowAdds += addedCount(m.addedNodes, '.plRow');
          obs.imgAdds += addedCount(m.addedNodes, 'img');
        }
      }
    });
    obs.mo.observe(list, { childList: true, subtree: true });
  });
}

async function readObserver(page) {
  return page.evaluate(() => {
    const o = window.__nb81Obs;
    return { rowRemoves: o.rowRemoves, imgRemoves: o.imgRemoves, rowAdds: o.rowAdds, imgAdds: o.imgAdds, records: o.records };
  });
}

async function waitStagedRows(page, count, timeout = 4000) {
  return page.waitForFunction(
    (count) => {
      const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row && el._row._staged);
      return rows.length === count;
    },
    count,
    { timeout },
  ).then(() => true).catch(() => false);
}

async function waitPlaylistTracks(page, guid, count, timeout = 15000) {
  return page.waitForFunction(
    ({ guid, count }) => {
      const p = window.__mock.playlists.find((x) => x.guid === guid);
      return !!(p && p.tracks.length === count);
    },
    { guid, count },
    { timeout },
  ).then(() => true).catch(() => false);
}

async function waitStagedDone(page, timeout = 15000) {
  return page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row);
    const staged = rows.filter((el) => el._row._staged);
    const sum = document.getElementById('plDlSummary');
    const sumShown = !!(sum && getComputedStyle(sum).display !== 'none' && sum.classList.contains('show'));
    return staged.length === 0 && !sumShown;
  }, null, { timeout }).then(() => true).catch(() => false);
}

// ---------------------------------------------------------------------------
// Scenario 1: Archive.org album → existing playlist, 12 tracks, 2-slot global cap, live status, no flicker
// ---------------------------------------------------------------------------
async function scenarioArchiveAlbum(browser) {
  console.log('\n[Archive.org album → playlist: 2-slot cap + live status + no flicker]');
  const metas = { 'nb81-archive': makeArchiveMeta('nb81-archive', 12) };
  const { env, host, context, page, errors } = await openScenario(browser, 'archive-album', {
    playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }],
    archiveMetas: metas,
  });
  check(await openArchiveItem(page, 'nb81-archive', 12), 'IA album: item opens with 12 tracks');
  // Open real Add-to-playlist picker via the Archive.org "+ Add to playlist..." button
  await page.evaluate(() => { const btn = document.getElementById('iaAddAll'); if (btn) btn.click(); });
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  check(await page.evaluate(() => document.getElementById('addPlPicker').classList.contains('open')), 'IA album picker opens from + Add to playlist...');
  const picked = await chooseExistingPlaylist(page, 'Chill');
  check(picked, 'IA album picker lists existing playlist Chill');
  const stagedShown = await waitStagedRows(page, 12, 3500);
  check(stagedShown, 'IA album: 12 pending rows appear immediately before download finishes');
  const initialRows = await readPlaylistRows(page);
  check(initialRows.length === 12, 'IA album: playlist shows all 12 album rows', initialRows.length);
  check(initialRows.every((r) => r.staged), 'IA album: rows are staged pending rows (not yet in foobar playlist)', initialRows.map((r) => r.staged));
  check(initialRows.some((r) => r.pillShown && /^\(\d+%\) - [A-Z0-9]+$/.test(r.pill)), 'IA album: pending rows show live status pills immediately', initialRows.map((r) => r.pill));
  const sum0 = await page.evaluate(() => {
    const el = document.getElementById('plDlSummary');
    return el ? { text: (el.textContent || '').trim(), shown: getComputedStyle(el).display !== 'none', cls: el.className } : null;
  });
  check(sum0 && sum0.shown && /(Đang tải|Downloading)\s+\d+\/12/.test(sum0.text), 'IA album: download summary starts at x/12', sum0);

  await installRowObserver(page);
  // Keep references to the first row pill to prove in-place updates (same DOM element, no re-creation).
  await page.evaluate(() => {
    const row = document.querySelector('#plList .plRow');
    window.__nb81Pill0 = row ? row.querySelector('.iaFmt') : null;
    window.__nb81PillTexts = [];
    const iv = window.__nb81PillIv = setInterval(() => {
      const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row);
      const seen = rows.map((el) => {
        const p = el.querySelector('.iaFmt');
        return p && getComputedStyle(p).display !== 'none' ? (p.textContent || '').trim() : '';
      });
      window.__nb81PillTexts.push(seen);
      const summary = document.getElementById('plDlSummary');
      if (summary && summary.classList.contains('show')) window.__nb81SummaryTexts = (window.__nb81SummaryTexts || []).concat([(summary.textContent || '').trim()]);
    }, 60);
  });
  // Wait until we have a mix of downloaded + downloading/queued rows for the screenshot.
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row);
    const labels = rows.map((el) => ((el.querySelector('.iaFmt') || {}).textContent || '').trim());
    const hasPct = labels.some((t) => /^\((?!0%)\d+%\) - [A-Z0-9]+$/.test(t));
    const hasReady = labels.some((t) => /^(FLAC|WAV|MP3|ALAC|Đã tải|Downloaded)$/.test(t));
    const hasWait = labels.some((t) => /^\(0%\) - [A-Z0-9]+$/.test(t));
    return hasPct && hasReady && hasWait;
  }, null, { timeout: 4500 }).catch(() => {});
  const beforeDone = await readPlaylistRows(page);
  await page.screenshot({ path: '/tmp/nb81-playlist-status.png' });
  const midPeak = host.archivePeak;
  check(beforeDone.some((r) => /^\((?!0%)\d+%\) - [A-Z0-9]+$/.test(r.pill)), 'IA album: downloading rows show live (x%) - FMT badges', beforeDone.map((r) => r.pill));
  check(beforeDone.some((r) => /^\(0%\) - [A-Z0-9]+$/.test(r.pill)), 'IA album: queued rows show (0%) - FMT badges when 12 tracks > 2 active slots', beforeDone.map((r) => r.pill));
  check(beforeDone.some((r) => /^(FLAC|WAV|MP3|ALAC|Đã tải|Downloaded)$/.test(r.pill)), 'IA album: finished rows show downloaded/format badges', beforeDone.map((r) => r.pill));

  const doneOk = await waitStagedDone(page, 18000);
  check(doneOk, 'IA album: all downloads finish and staged rows become normal rows');
  if (!doneOk) {
    // allow old build sequential downloads to finish for later checks
    await waitPlaylistTracks(page, 'g-chill', 12, 12000);
  }
  await page.evaluate(() => { if (window.__nb81PillIv) clearInterval(window.__nb81PillIv); });
  const obs = await readObserver(page);
  check(obs.rowRemoves === 0, 'IA album: zero .plRow DOM removals during live status updates (no flicker)', obs);
  check(obs.imgRemoves === 0, 'IA album: zero <img> DOM removals during live status updates (no flicker)', obs);
  const pillIdentity = await page.evaluate(() => ({
    same: window.__nb81Pill0 === (document.querySelector('#plList .plRow .iaFmt') || null) || !window.__nb81Pill0,
    connected: !window.__nb81Pill0 || window.__nb81Pill0.isConnected,
    texts: [...new Set((window.__nb81PillTexts || []).flat().filter(Boolean))].slice(0, 14),
    summaries: [...new Set(window.__nb81SummaryTexts || [])].slice(0, 6),
  }));
  check(pillIdentity.connected && pillIdentity.same, 'IA album: status pill DOM node updated in place (identity preserved)', pillIdentity);
  check(pillIdentity.texts.some((t) => /^\((?!0%)\d+%\) - [A-Z0-9]+$/.test(t)) && pillIdentity.texts.some((t) => /^(FLAC|Đã tải|Downloaded)$/.test(t)), 'IA album: badge text transitions live in place', pillIdentity.texts);
  check(pillIdentity.summaries.some((t) => /(Đang tải|Downloading)\s+\d+\/12/.test(t)), 'IA album: progress summary updates live x/12', pillIdentity.summaries);

  const finalMock = await page.evaluate(() => {
    const p = window.__mock.playlists.find((x) => x.guid === 'g-chill');
    return { count: p ? p.tracks.length : -1, paths: p ? p.tracks.map((t) => t.path) : [] };
  });
  check(finalMock.count === 12, 'IA album: foobar playlist receives 12 local files (no duplicates)', finalMock);
  check(finalMock.paths.every((p) => !/^https?:\/\//i.test(p)), 'IA album: only local cache paths inserted into playlist', finalMock.paths);
  const finalRows = await readPlaylistRows(page);
  check(finalRows.length === 12, 'IA album: playlist view has exactly 12 rows after completion (no duplicates)', finalRows.length);
  const order = finalRows.map((r) => r.title);
  const expected = Array.from({ length: 12 }, (_, i) => `Track ${String(i + 1).padStart(2, '0')}`);
  check(order.join('|') === expected.join('|'), 'IA album: album track order preserved regardless of completion order', order);
  check(finalRows.every((r) => !r.staged), 'IA album: all rows became normal playlist rows', finalRows);
  check(host.archivePeak === 2, 'IA album: peak concurrent downloads reaches exactly 2', host.archivePeak);
  check(host.archivePeak <= 2, 'IA album: concurrent downloads never exceeds 2', host.archivePeak);
  check((await page.evaluate(() => window.__mock.playlists.find((x) => x.guid === 'g-chill').tracks.length)) === 12, 'IA album: no duplicate entries after async flushes');
  check(errors.length === 0, 'IA album: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scenario 2: Archive.org single-track + → Create via Enter
// ---------------------------------------------------------------------------
async function scenarioArchiveSingleCreate(browser) {
  console.log('\n[Archive.org single-track + → Create/Enter new playlist]');
  const metas = { 'nb81-single': makeArchiveMeta('nb81-single', 1) };
  const { env, host, context, page, errors } = await openScenario(browser, 'archive-single', {
    playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }],
    archiveMetas: metas,
  });
  check(await openArchiveItem(page, 'nb81-single', 1), 'IA single: item opens with 1 track');
  await page.evaluate(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    const add = row && row.querySelector('.addBtn');
    if (add) add.click();
  });
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  check(await page.evaluate(() => document.getElementById('addPlPicker').classList.contains('open')), 'IA single: row + opens add-to-playlist picker');
  await page.fill('#apNewInput', 'Archive Single Mix');
  await page.screenshot({ path: '/tmp/nb81-create-dialog.png' });
  const createsBefore = await page.evaluate(() => window.__mock.playlists.length);
  // Press Enter in the new playlist input
  await page.press('#apNewInput', 'Enter');
  const created = await page.waitForFunction(
    () => window.__mock.playlists.some((p) => p.name === 'Archive Single Mix'),
    null,
    { timeout: 4000 },
  ).then(() => true).catch(() => false);
  check(created, 'IA single: Enter in "+ New playlist..." creates the playlist');
  const newGuid = await page.evaluate(() => (window.__mock.playlists.find((p) => p.name === 'Archive Single Mix') || {}).guid || '');
  check(await page.evaluate(() => !document.getElementById('addPlPicker').classList.contains('open')), 'IA single: popover closes after Create');
  check((await page.evaluate(() => window.__mock.playlists.length)) === createsBefore + 1, 'IA single: exactly one new playlist created');
  const stagedShown = await waitStagedRows(page, 1, 3000);
  check(stagedShown, 'IA single: new playlist immediately shows the pending track row');
  const label = await page.evaluate(() => ({
    name: (document.getElementById('plPickName') || {}).textContent || '',
    count: (document.getElementById('plPickCount') || {}).textContent || '',
    side: [...document.querySelectorAll('#plMenu .plItem')].map((e) => (e.textContent || '').trim()),
    summary: (document.getElementById('plDlSummary') || {}).textContent || '',
  }));
  check(label.name.includes('Archive Single Mix'), 'IA single: playlist view switches to the newly created playlist immediately', label.name);
  check(label.side.some((s) => s.includes('Archive Single Mix')), 'IA single: sidebar playlist list refreshes with the new playlist', label.side);
  check(/1/.test(label.count) && /1/.test(label.summary), 'IA single: track count + summary include the pending track', label);
  const doneOk = await waitPlaylistTracks(page, newGuid, 1, 8000);
  check(doneOk, 'IA single: download completes and track is added to the new playlist');
  const t = await page.evaluate((guid) => {
    const p = window.__mock.playlists.find((x) => x.guid === guid);
    return p ? p.tracks.map((x) => x.path) : [];
  }, newGuid);
  check(t.length === 1 && !/^https?:\/\//i.test(t[0]), 'IA single: new playlist holds local cached file', t);
  const finalRows = await readPlaylistRows(page);
  check(finalRows.length === 1 && !finalRows[0].staged, 'IA single: exactly one normal playlist row after completion (no duplicate)', finalRows);
  check(errors.length === 0, 'IA single: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scenario 3: Archive.org album → Create via button (click) + duplicate name handling
// ---------------------------------------------------------------------------
async function scenarioArchiveAlbumCreate(browser) {
  console.log('\n[Archive.org album → Create button + duplicate-name add]');
  const metas = {
    'nb81-album-create': makeArchiveMeta('nb81-album-create', 4),
    'nb81-dup': makeArchiveMeta('nb81-dup', 1),
  };
  const { env, host, context, page, errors } = await openScenario(browser, 'archive-create', {
    playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }],
    archiveMetas: metas,
  });
  check(await openArchiveItem(page, 'nb81-album-create', 4), 'IA album Create: item opens with 4 tracks');
  await page.evaluate(() => { const btn = document.getElementById('iaAddAll'); if (btn) btn.click(); });
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  await page.fill('#apNewInput', 'Archive Album Mix');
  await page.click('#apNewOk');
  const created = await page.waitForFunction(
    () => window.__mock.playlists.some((p) => p.name === 'Archive Album Mix'),
    null,
    { timeout: 4000 },
  ).then(() => true).catch(() => false);
  check(created, 'IA album Create button: creates the new playlist');
  const newGuid = await page.evaluate(() => (window.__mock.playlists.find((p) => p.name === 'Archive Album Mix') || {}).guid || '');
  const stagedShown = await waitStagedRows(page, 4, 3000);
  check(stagedShown, 'IA album Create: all 4 pending album rows appear immediately in the new playlist');
  check((await page.evaluate(() => document.getElementById('plPickName').textContent)).includes('Archive Album Mix'), 'IA album Create: view switches to the new playlist');
  const doneOk = await waitPlaylistTracks(page, newGuid, 4, 9000);
  check(doneOk, 'IA album Create: all 4 tracks download into the new playlist');
  const rows = await readPlaylistRows(page);
  check(rows.length === 4 && rows.map((r) => r.title).join('|') === ['Track 01', 'Track 02', 'Track 03', 'Track 04'].join('|'), 'IA album Create: album order + no duplicates', rows.map((r) => r.title));
  check(host.archivePeak <= 2, 'IA album Create: pool never exceeds 2 for 4 tracks', host.archivePeak);

  // Duplicate-name handling: typing an existing playlist name adds to it instead of creating a duplicate.
  check(await openArchiveItem(page, 'nb81-dup', 1), 'IA duplicate test: second item opens');
  await page.evaluate(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    const add = row && row.querySelector('.addBtn');
    if (add) add.click();
  });
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('#addPlPicker .apItem').length > 0, null, { timeout: 3000 }).catch(() => {});
  const countBefore = await page.evaluate(() => window.__mock.playlists.length);
  await page.fill('#apNewInput', 'Chill');
  await page.press('#apNewInput', 'Enter');
  await sleep(300);
  const dupState = await page.evaluate(() => ({
    count: window.__mock.playlists.length,
    names: window.__mock.playlists.map((p) => p.name),
    chill: (window.__mock.playlists.find((p) => p.name === 'Chill') || { tracks: [] }).tracks.length,
  }));
  check(dupState.count === countBefore && dupState.names.filter((n) => n === 'Chill').length === 1, 'Duplicate-name Enter: no duplicate playlist created', dupState);
  const dupDone = await waitPlaylistTracks(page, 'g-chill', 1, 6000);
  check(dupDone && dupState.chill >= 0, 'Duplicate-name Enter: downloads/adds into the existing playlist', dupState);
  check(errors.length === 0, 'IA album Create: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scenario 4: Downcode album → existing playlist, 12 tracks, 2-slot global cap, live status/no flicker
// ---------------------------------------------------------------------------
async function scenarioDowncodeAlbum(browser) {
  console.log('\n[Downcode album → playlist: 2-slot cap + live status + no flicker]');
  const nodes = [];
  for (let i = 1; i <= 12; i++) {
    const n = String(i).padStart(2, '0');
    nodes.push({
      t: 0, id: 'dcf' + n, h: 'dcf' + n, name: `Track ${n}.flac`, path: `NB81 Album/Track ${n}.flac`,
      size: 100000, ext: 'flac', gdrive: { mode: 'file', id: 'dcf' + n, resourceKey: '' },
    });
  }
  const { env, host, context, page, errors } = await openScenario(browser, 'downcode-album', {
    playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }],
    dcNodes: nodes,
  });
  await page.click('[data-lib-nav="online-dc"]').catch(() => {});
  await sleep(200);
  await page.evaluate(() => { document.getElementById('dcCode').value = '8537-4398'; document.getElementById('dcCode').dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#dcSubmit');
  const loaded = await page.waitForFunction(() => document.querySelectorAll('#dcTracks .dcTrk').length === 12, null, { timeout: 8000 }).then(() => true).catch(() => false);
  check(loaded, 'Downcode: album renders 12 track rows');
  // Click the real "+ Add to playlist..." button
  await page.click('#dcAddAll');
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  check(await chooseExistingPlaylist(page, 'Chill'), 'Downcode album picker lists existing playlist');
  const stagedShown = await waitStagedRows(page, 12, 3500);
  check(stagedShown, 'Downcode album: 12 pending rows appear immediately before download finishes');
  const initialRows = await readPlaylistRows(page);
  check(initialRows.length === 12 && initialRows.every((r) => r.staged), 'Downcode album: playlist immediately shows 12 staged rows', initialRows.length);
  check(initialRows.some((r) => r.pillShown && /^\(\d+%\) - [A-Z0-9]+$/.test(r.pill)), 'Downcode album: pending rows show live status pills', initialRows.map((r) => r.pill));
  const sum0 = await page.evaluate(() => {
    const el = document.getElementById('plDlSummary');
    return el ? { text: (el.textContent || '').trim(), shown: getComputedStyle(el).display !== 'none' } : null;
  });
  check(sum0 && sum0.shown && /(Đang tải|Downloading)\s+\d+\/12/.test(sum0.text), 'Downcode album: download summary starts at x/12', sum0);
  await installRowObserver(page);
  await page.evaluate(() => {
    const row = document.querySelector('#plList .plRow');
    window.__nb81Pill0 = row ? row.querySelector('.iaFmt') : null;
    window.__nb81PillTexts = [];
    window.__nb81PillIv = setInterval(() => {
      const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row);
      window.__nb81PillTexts.push(rows.map((el) => {
        const p = el.querySelector('.iaFmt');
        return p && getComputedStyle(p).display !== 'none' ? (p.textContent || '').trim() : '';
      }));
    }, 60);
  });
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row);
    const labels = rows.map((el) => ((el.querySelector('.iaFmt') || {}).textContent || '').trim());
    return labels.some((t) => /^\((?!0%)\d+%\) - [A-Z0-9]+$/.test(t)) && labels.some((t) => /^(FLAC|Đã tải|Downloaded)$/.test(t)) && labels.some((t) => /^\(0%\) - [A-Z0-9]+$/.test(t));
  }, null, { timeout: 4500 }).catch(() => {});
  const midRows = await readPlaylistRows(page);
  check(midRows.some((r) => /^\((?!0%)\d+%\) - [A-Z0-9]+$/.test(r.pill)), 'Downcode album: (x%) - FMT badges update live', midRows.map((r) => r.pill));
  check(midRows.some((r) => /^\(0%\) - [A-Z0-9]+$/.test(r.pill)), 'Downcode album: queued (0%) - FMT badges shown beyond 2 active slots', midRows.map((r) => r.pill));
  check(midRows.some((r) => /^(FLAC|Đã tải|Downloaded)$/.test(r.pill)), 'Downcode album: finished rows show format/downloaded badge', midRows.map((r) => r.pill));
  const doneOk = await waitStagedDone(page, 30000);
  check(doneOk, 'Downcode album: all downloads finish and staged rows become normal rows');
  if (!doneOk) await waitPlaylistTracks(page, 'g-chill', 12, 20000);
  await page.evaluate(() => { if (window.__nb81PillIv) clearInterval(window.__nb81PillIv); });
  const obs = await readObserver(page);
  check(obs.rowRemoves === 0, 'Downcode album: zero .plRow DOM removals during live status updates', obs);
  check(obs.imgRemoves === 0, 'Downcode album: zero <img> DOM removals during live status updates', obs);
  const identity = await page.evaluate(() => ({
    same: window.__nb81Pill0 === (document.querySelector('#plList .plRow .iaFmt') || null) || !window.__nb81Pill0,
    connected: !window.__nb81Pill0 || window.__nb81Pill0.isConnected,
    texts: [...new Set((window.__nb81PillTexts || []).flat().filter(Boolean))].slice(0, 14),
  }));
  check(identity.connected && identity.same, 'Downcode album: status pill DOM node updated in place', identity);
  check(identity.texts.some((t) => /^\((?!0%)\d+%\) - [A-Z0-9]+$/.test(t)) && identity.texts.some((t) => /^(FLAC|Đã tải|Downloaded)$/.test(t)), 'Downcode album: badge text transitions live', identity.texts);
  const finalMock = await page.evaluate(() => {
    const p = window.__mock.playlists.find((x) => x.guid === 'g-chill');
    return { count: p ? p.tracks.length : -1, paths: p ? p.tracks.map((t) => t.path) : [] };
  });
  check(finalMock.count === 12, 'Downcode album: playlist receives 12 local files (no duplicates)', finalMock.count);
  check(finalMock.paths.every((p) => /(?:amv-downcode-cache|amv-music-cache\/downcode)/.test(p)), 'Downcode album: only local Downcode cache paths inserted', finalMock.paths);
  const finalRows = await readPlaylistRows(page);
  const order = finalRows.map((r) => r.title);
  const expected = Array.from({ length: 12 }, (_, i) => `Track ${String(i + 1).padStart(2, '0')}`);
  check(finalRows.length === 12 && order.join('|') === expected.join('|'), 'Downcode album: album track order preserved regardless of completion order', order);
  check(host.dcPeak === 2, 'Downcode album: peak concurrent downloads reaches exactly 2', host.dcPeak);
  check(host.dcPeak <= 2, 'Downcode album: concurrent downloads never exceeds 2', host.dcPeak);
  check(errors.length === 0, 'Downcode album: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scenario 5: Downcode single-track + → Create via Enter
// ---------------------------------------------------------------------------
async function setupDowncodePage(browser, name, count) {
  const nodes = [];
  for (let i = 1; i <= count; i++) {
    const n = String(i).padStart(2, '0');
    nodes.push({
      t: 0, id: 'dcf' + n, h: 'dcf' + n, name: `Track ${n}.flac`, path: `NB81 Album/Track ${n}.flac`,
      size: 100000, ext: 'flac', gdrive: { mode: 'file', id: 'dcf' + n, resourceKey: '' },
    });
  }
  const opened = await openScenario(browser, name, {
    playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }],
    dcNodes: nodes,
  });
  const { page } = opened;
  await page.click('[data-lib-nav="online-dc"]').catch(() => {});
  await sleep(200);
  await page.evaluate(() => { document.getElementById('dcCode').value = '8537-4398'; document.getElementById('dcCode').dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#dcSubmit');
  await page.waitForFunction((n) => document.querySelectorAll('#dcTracks .dcTrk').length === n, count, { timeout: 8000 }).catch(() => {});
  return opened;
}

async function scenarioDowncodeSingleCreate(browser) {
  console.log('\n[Downcode single-track + → Create/Enter new playlist]');
  const { env, host, context, page, errors } = await setupDowncodePage(browser, 'downcode-single', 2);
  check((await page.evaluate(() => document.querySelectorAll('#dcTracks .dcTrk').length)) === 2, 'Downcode single: album rows ready');
  await page.evaluate(() => {
    const row = document.querySelector('#dcTracks .dcTrk');
    const add = row && row.querySelector('.addBtn');
    if (add) add.click();
  });
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  check(await page.evaluate(() => document.getElementById('addPlPicker').classList.contains('open')), 'Downcode single: row + opens picker');
  await page.fill('#apNewInput', 'Downcode Single Mix');
  await page.press('#apNewInput', 'Enter');
  const created = await page.waitForFunction(() => window.__mock.playlists.some((p) => p.name === 'Downcode Single Mix'), null, { timeout: 4000 }).then(() => true).catch(() => false);
  check(created, 'Downcode single: Enter creates the new playlist');
  const newGuid = await page.evaluate(() => (window.__mock.playlists.find((p) => p.name === 'Downcode Single Mix') || {}).guid || '');
  check((await page.evaluate(() => document.getElementById('plPickName').textContent)).includes('Downcode Single Mix'), 'Downcode single: view switches to new playlist immediately');
  const stagedShown = await waitStagedRows(page, 1, 3000);
  check(stagedShown, 'Downcode single: pending row appears immediately');
  const doneOk = await waitPlaylistTracks(page, newGuid, 1, 8000);
  check(doneOk, 'Downcode single: track downloads into new playlist');
  const t = await page.evaluate((guid) => {
    const p = window.__mock.playlists.find((x) => x.guid === guid);
    return p ? p.tracks.map((x) => x.path) : [];
  }, newGuid);
  check(t.length === 1 && /(?:amv-downcode-cache|amv-music-cache\/downcode)/.test(t[0]), 'Downcode single: new playlist holds local Downcode file', t);
  const rows = await readPlaylistRows(page);
  check(rows.length === 1 && !rows[0].staged, 'Downcode single: exactly one normal row after completion', rows);
  check(errors.length === 0, 'Downcode single: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scenario 6: Downcode album → Create via button
// ---------------------------------------------------------------------------
async function scenarioDowncodeAlbumCreate(browser) {
  console.log('\n[Downcode album → Create button]');
  const { env, host, context, page, errors } = await setupDowncodePage(browser, 'downcode-create', 4);
  await page.click('#dcAddAll');
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  await page.fill('#apNewInput', 'Downcode Album Mix');
  await page.click('#apNewOk');
  const created = await page.waitForFunction(() => window.__mock.playlists.some((p) => p.name === 'Downcode Album Mix'), null, { timeout: 4000 }).then(() => true).catch(() => false);
  check(created, 'Downcode album Create: creates the new playlist');
  const newGuid = await page.evaluate(() => (window.__mock.playlists.find((p) => p.name === 'Downcode Album Mix') || {}).guid || '');
  const stagedShown = await waitStagedRows(page, 4, 3000);
  check(stagedShown, 'Downcode album Create: 4 pending rows appear immediately');
  check((await page.evaluate(() => document.getElementById('plPickName').textContent)).includes('Downcode Album Mix'), 'Downcode album Create: view switches to new playlist');
  const doneOk = await waitPlaylistTracks(page, newGuid, 4, 9000);
  check(doneOk, 'Downcode album Create: all 4 tracks download into new playlist');
  const rows = await readPlaylistRows(page);
  check(rows.length === 4 && rows.map((r) => r.title).join('|') === ['Track 01', 'Track 02', 'Track 03', 'Track 04'].join('|'), 'Downcode album Create: order + no duplicates', rows.map((r) => r.title));
  const t = await page.evaluate((guid) => {
    const p = window.__mock.playlists.find((x) => x.guid === guid);
    return p ? p.tracks.map((x) => x.path) : [];
  }, newGuid);
  check(t.length === 4 && t.every((p) => /(?:amv-downcode-cache|amv-music-cache\/downcode)/.test(p)), 'Downcode album Create: local Downcode paths added', t);
  check(host.dcPeak <= 2, 'Downcode album Create: pool never exceeds 2 for 4 tracks', host.dcPeak);
  check(errors.length === 0, 'Downcode album Create: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close();
}

async function run() {
  await scenarioArchiveAlbum(browser);
  await scenarioArchiveSingleCreate(browser);
  await scenarioArchiveAlbumCreate(browser);
  await scenarioDowncodeAlbum(browser);
  await scenarioDowncodeSingleCreate(browser);
  await scenarioDowncodeAlbumCreate(browser);
}

try {
  await run();
} catch (e) {
  fail++;
  console.error('FATAL', e && e.stack || e);
}
await browser.close();
srv.close();
rmSync('/tmp/nb81-pldl-archive-album', { recursive: true, force: true });
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
