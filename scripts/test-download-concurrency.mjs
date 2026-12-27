#!/usr/bin/env node
/**
 * NB-110: Global download concurrency cap (2), accurate queued/downloading states,
 * pause/resume/cancel/retry, playback priority and stall recovery.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
const check = (c, m, d) => {
  if (c) { pass++; console.log('PASS', m); }
  else { fail++; console.log('FAIL', m, d === undefined ? '' : ('-> ' + (typeof d === 'string' ? d : JSON.stringify(d)))); }
};

// ---------------- static checks ----------------
for (const s of [
  'const DL_GLOBAL_MAX_CONCURRENT = 2',
  'const BUF_MAX_CONCURRENT = 2',
  'const PL_MAX_CONCURRENT = 2',
  'const DC_MAX_PARALLEL = 2',
  '--connect-timeout 15',
  '--speed-limit 1024',
  '--speed-time 30',
  '--retry 1',
  '--retry-delay 2',
  '-fL',
  '-A "AppleMusicVinyl/1.0 (foobar2000)"',
  'function dlSchedAcquire',
  'function dlSchedTryAcquire',
]) {
  check(html.includes(s), 'static: ' + s);
}

async function launchBrowser() {
  const { chromium } = await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'));
  const exe = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
  return chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
}

function makeArchiveMeta(id, count = 12) {
  const files = [];
  for (let i = 1; i <= count; i++) {
    const n = String(i).padStart(2, '0');
    files.push({ name: `Track ${n}.flac`, format: 'Flac', size: '50000', length: '200', track: String(i), title: `Track ${n}`, source: 'original' });
    files.push({ name: `Track ${n}.mp3`, format: 'VBR MP3', size: '8000', length: '200', track: String(i), title: `Track ${n}`, source: 'derivative' });
  }
  return {
    metadata: { identifier: id, title: 'Conc Album', creator: 'Tester', year: '2024', mediatype: 'audio' },
    files,
  };
}

async function openScenario(browser, name, cfg = {}) {
  const FS = `/tmp/nb110-conc-${name}`;
  rmSync(FS, { recursive: true, force: true });
  mkdirSync(FS + '/tmp/amv-buffer-cache', { recursive: true });
  mkdirSync(FS + '/tmp/amv-downcode-cache', { recursive: true });
  mkdirSync(FS + '/tmp/amv-test-profile', { recursive: true });
  const disk = (p) => FS + String(p || '');
  const host = {
    archiveJobs: new Map(), archiveActive: 0, archivePeak: 0, archiveSpawns: [],
    dcJobs: new Map(), dcActive: 0, dcSpawns: [],
    globalActive: 0, globalPeak: 0,
    stallUrls: new Set(cfg.stallUrls || []),
    failUrls: new Set(cfg.failUrls || []),
    autoFinishMs: cfg.autoFinishMs || 0,
    autoFinishDcMs: cfg.autoFinishDcMs || 0,
    killLog: [],
  };
  const decActive = (job) => {
    if (!job || !job.active) return;
    job.active = false;
    if (job.kind === 'archive') host.archiveActive = Math.max(0, host.archiveActive - 1);
    else host.dcActive = Math.max(0, host.dcActive - 1);
    host.globalActive = Math.max(0, host.globalActive - 1);
  };
  const finishArchiveJob = (job) => {
    if (!job || !job.active) return;
    for (const t of job.timers) clearTimeout(t);
    job.timers.length = 0;
    try {
      const buf = Buffer.alloc(job.expected, 1);
      buf.write('fLaC', 0, 'ascii');
      writeFileSync(job.out, buf);
      try { unlinkSync(job.part); } catch (e) {}
      job.finished = true;
    } catch (e) {}
    decActive(job);
  };
  const killArchiveJob = (name, keep) => {
    const job = host.archiveJobs.get(name);
    if (!job) return;
    for (const t of job.timers) clearTimeout(t);
    job.timers.length = 0;
    host.killLog.push({ name, keep: keep === '1', url: job.url, at: Date.now() });
    if (keep !== '1') { try { unlinkSync(job.part); } catch (e) {} try { unlinkSync(job.out); } catch (e) {} }
    decActive(job);
  };
  const finishDcJob = (job) => {
    if (!job || !job.active) return;
    for (const t of job.timers) clearTimeout(t);
    job.timers.length = 0;
    try {
      mkdirSync(dirname(disk(job.outPath)), { recursive: true });
      const buf = Buffer.alloc(job.size, 2);
      buf.write('fLaC', 0, 'ascii');
      writeFileSync(disk(job.outPath), buf);
      writeFileSync(disk(job.statusPath), JSON.stringify({ state: 'done', size: job.size }));
    } catch (e) {}
    job.finished = true;
    decActive(job);
  };
  const signalDcJob = (job, state) => {
    if (!job || !job.active) return;
    for (const t of job.timers) clearTimeout(t);
    job.timers.length = 0;
    try { writeFileSync(disk(job.statusPath), JSON.stringify({ state })); } catch (e) {}
    decActive(job);
  };
  host.onWrite = (p) => {
    const s = String(p || '');
    for (const [sp, job] of host.dcJobs) {
      if (!job || !job.active) continue;
      if (s === sp + '.pause') signalDcJob(job, 'paused');
      else if (s === sp + '.abort') signalDcJob(job, 'cancelled');
    }
  };
  host.finishActiveArchive = (limit = 99) => {
    let n = 0;
    for (const j of host.archiveJobs.values()) {
      if (n >= limit) break;
      if (j && j.active && !j.stalled) { finishArchiveJob(j); n++; }
    }
    return n;
  };
  host.finishActiveDc = (limit = 99) => {
    let n = 0;
    for (const j of host.dcJobs.values()) {
      if (n >= limit) break;
      if (j && j.active) { finishDcJob(j); n++; }
    }
    return n;
  };
  host.drainArchive = async (maxMs = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      host.finishActiveArchive();
      await sleep(55);
    }
  };

  const context = await browser.newContext({ viewport: { width: 1320, height: 860 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const ok = (o) => Object.assign({ success: true }, o || {});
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
      try { host.onWrite(params.path); } catch (e) {}
      return ok();
    }
    if (method === 'file.delete') { try { rmSync(disk(params.path), { force: true }); } catch (e) {} return ok(); }
    if (method === 'file.mkdir') { try { mkdirSync(disk(params.path), { recursive: true }); } catch (e) {} return ok(); }
    if (method === 'file.list') return ok({ files: [], directories: [] });
    if (method === 'shell.spawn') {
      const args = (params.args || []).map(String);
      const exe = String(params.executable || '');
      const last = args[args.length - 1] || '';
      if (last.endsWith('.chk')) {
        mkdirSync(dirname(disk(last)), { recursive: true });
        writeFileSync(disk(last), 'ok');
        return ok({ exitCode: 0 });
      }
      if (args[2] === 'amvbuf') {
        const nameArg = args[4], url = args[5];
        const expected = parseInt(args[7], 10) || 50000;
        if (host.failUrls.has(url) || host.failUrls.has(decodeURIComponent(url))) return { success: false, error: 'mock spawn fail', code: 'SPAWN_FAIL' };
        const out = disk(String(args[3] || '/tmp/amv-buffer-cache') + '/' + nameArg);
        const part = out + '.part';
        mkdirSync(dirname(out), { recursive: true });
        const stalled = [...host.stallUrls].some((s) => url.includes(s) || decodeURIComponent(url).includes(s));
        const job = { kind: 'archive', name: nameArg, url, out, part, expected, active: true, timers: [], stalled };
        host.archiveJobs.set(nameArg, job);
        host.archiveActive++; host.globalActive++;
        host.archivePeak = Math.max(host.archivePeak, host.archiveActive);
        host.globalPeak = Math.max(host.globalPeak, host.globalActive);
        host.archiveSpawns.push({ url, name: nameArg, at: Date.now() });
        if (!stalled) {
          job.timers.push(setTimeout(() => {
            if (!job.active) return;
            try { writeFileSync(part, Buffer.alloc(Math.max(4096, Math.floor(expected * 0.21)), 0)); } catch (e) {}
          }, 50));
          if (host.autoFinishMs > 0) job.timers.push(setTimeout(() => finishArchiveJob(job), host.autoFinishMs));
        }
        return ok();
      }
      if (args[2] === 'amvkill') {
        killArchiveJob(args[4], args[6]);
        return ok();
      }
      const cmdIdx = args.findIndex((a) => ['gdget', 'gdlist', 'list', 'resolve_input'].includes(a));
      if (cmdIdx >= 0) {
        const cmd = args[cmdIdx];
        if (cmd === 'gdget' && args[cmdIdx + 1] === 'file') {
          const outPath = args[cmdIdx + 4];
          const statusPath = args[cmdIdx + 5];
          const size = parseInt(args[cmdIdx + 6], 10) || 50000;
          mkdirSync(dirname(disk(statusPath)), { recursive: true });
          const job = { kind: 'dc', outPath, statusPath, size, active: true, timers: [] };
          host.dcJobs.set(statusPath, job);
          host.dcActive++; host.globalActive++;
          host.globalPeak = Math.max(host.globalPeak, host.globalActive);
          host.dcSpawns.push({ outPath, statusPath, at: Date.now() });
          try { writeFileSync(disk(statusPath), JSON.stringify({ state: 'running', got: Math.floor(size * 0.2), total: size, size })); } catch (e) {}
          if (host.autoFinishDcMs > 0) job.timers.push(setTimeout(() => finishDcJob(job), host.autoFinishDcMs));
          return ok({ exitCode: 0 });
        }
        return ok({ exitCode: 0 });
      }
      return ok({ exitCode: 0 });
    }
    if (method === 'http.get') return { success: false, status: 404, body: '' };
    return ok();
  });

  const archiveMetas = cfg.archiveMetas || { 'conc-archive': makeArchiveMeta('conc-archive', 12) };
  await page.addInitScript((cfg) => {
    try { localStorage.clear(); } catch (e) {}
    window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
    window.__AMV_OTA_APPLY_DELAY_MS = 600000;
    window.__archiveMetas = cfg.archiveMetas || {};
    const mk = (p, title, extra) => Object.assign({
      path: p, absolutePath: p, subsong: 0, title, artist: 'Artist', album: 'Album',
      duration: 200, trackNumber: 1, totalTracks: 1, bitrate: 320, format: 'FLAC', codec: 'FLAC', formats: {},
    }, extra || {});
    const playlists = (cfg.playlists || []).map((p) => ({
      guid: p.guid, name: p.name, tracks: (p.tracks || []).map((t) => mk(t.path, t.title, t)),
    }));
    if (!playlists.length) playlists.push({ guid: 'g-chill', name: 'Chill', tracks: [] });
    const state = {
      playlists, activeGuid: playlists[0].guid, current: mk('/music/current.flac', 'Current'),
      playState: 'stopped', calls: [], vfs: {}, listeners: {}, createSeq: 0, played: [],
    };
    window.__mock = state;
    const findPl = (guid) => state.playlists.find((p) => p && p.guid === guid) || null;
    const findByName = (name) => state.playlists.find((p) => p && p.name === name) || null;
    const fmtOf = (p) => { const m = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(String(p || '')); return m ? m[1].toUpperCase() : ''; };
    const titleOf = (p) => { const base = String(p || '').split('/').pop().split('?')[0].replace(/\.[^.]+$/, ''); return base || 'Track'; };
    const mkTrack = (p, title, duration) => mk(p, title || titleOf(p), { duration: duration || 200, format: fmtOf(p), codec: fmtOf(p), index: 0 });
    const pushTrack = (pl, p, title, duration) => { const t = mkTrack(p, title, duration); t.index = pl.tracks.length; pl.tracks.push(t); };
    window.fb2k = {
      async invoke(method, params) {
        params = params || {};
        state.calls.push({ method, params });
        if (method === 'playback.getState') return { success: true, state: state.playState };
        if (method === 'playback.getCurrentTrack') {
          if (!state.current) return { success: true, found: false };
          return { success: true, found: true, track: state.current };
        }
        if (method === 'playback.getCurrentTrackIndex') return { success: true, found: false };
        if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
        if (method === 'playback.getVolume') return { success: true, volume: 70, volumeDb: 0, muted: false };
        if (method === 'playback.getPlaybackOrder' || method === 'playback.getOrder') return { success: true, order: 'default', name: 'default', index: 0 };
        if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
        if (method === 'titleformat.eval') return { success: true, result: '' };
        if (method === 'lyrics.get') return { success: true, available: false };
        if (method === 'queue.get') return { success: true, items: [] };
        if (method === 'playlist.getAll') {
          return { success: true, playlists: state.playlists.map((p, i) => ({ index: i, guid: p.guid, name: p.name, trackCount: p.tracks.length, isActive: p.guid === state.activeGuid, isLocked: false, isAutoplaylist: false })) };
        }
        if (method === 'playlist.getActive') {
          const p = findPl(state.activeGuid) || state.playlists[0];
          return { success: true, playlist: { guid: p.guid, name: p.name, trackCount: p.tracks.length }, guid: p.guid, name: p.name };
        }
        if (method === 'playlist.create') {
          const name = String(params.name || '').trim();
          const ex = findByName(name);
          if (ex) return { success: true, guid: ex.guid, index: state.playlists.indexOf(ex) };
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
          for (const raw of params.paths || []) { const path = String(raw || ''); if (!path) continue; pushTrack(p, path, '', 0); added++; }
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
        if (method === 'playlist.clear') { const p = findPl(params.playlistGuid); if (p) p.tracks = []; return { success: true }; }
        if (method === 'playlist.setActive') { const p = findPl(params.playlistGuid); if (p) state.activeGuid = p.guid; return { success: true }; }
        if (method === 'playlist.playTrack') { state.played.push({ guid: params.playlistGuid, index: params.index }); return { success: true }; }
        if (method === 'http.get') {
          const u = String(params.url || '');
          if (/archive\.org\/metadata\//i.test(u)) {
            let id = '';
            try { id = decodeURIComponent(u.split('/metadata/')[1].split(/[?#]/)[0]); } catch (e) { id = u.split('/metadata/')[1] || ''; }
            const m = window.__archiveMetas[id] || window.__archiveMetas[Object.keys(window.__archiveMetas)[0]];
            if (m) return { success: true, status: 200, body: JSON.stringify(m) };
          }
          return { success: false, status: 404, body: '' };
        }
        if (method === 'file.write') { state.vfs[params.path] = params.content || ''; return window.__hostCall(method, params); }
        if (method === 'file.read') {
          if (params.path && state.vfs[params.path] !== undefined) return { success: true, content: state.vfs[params.path] };
          return window.__hostCall(method, params);
        }
        if (method === 'file.delete') { if (params.path) delete state.vfs[params.path]; return window.__hostCall(method, params); }
        if (['file.getInfo', 'file.exists', 'file.mkdir', 'file.list', 'shell.spawn'].includes(method)) return window.__hostCall(method, params);
        return { success: true };
      },
      on() { return () => {}; },
      off() {},
    };
  }, { archiveMetas, playlists: cfg.playlists || [] });

  const srv = await new Promise((resolve) => {
    const s = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
      if (path === 'favicon.ico') { res.writeHead(204); res.end(); return; }
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch { res.writeHead(404); res.end(); }
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.__amvNb65 && window.__amvSyncStatus && window.__amvLang && window.__amvDownloadManager), null, { timeout: 20000 });
  await sleep(500);
  return { host, page, context, errors, srv, FS };
}

async function openArchiveItem(page, id, count = 12) {
  await page.click('[data-lib-nav="online-ia"]').catch(() => {});
  await sleep(120);
  await page.fill('#iaSearch', `https://archive.org/details/${id}`);
  await page.press('#iaSearch', 'Enter');
  return page.waitForFunction((count) => document.querySelectorAll('#iaTracks .iaTrk').length === count, count, { timeout: 8000 }).then(() => true).catch(() => false);
}
async function chooseExistingPlaylist(page, name) {
  await page.waitForFunction(() => document.querySelectorAll('#addPlPicker .apItem').length > 0, null, { timeout: 5000 });
  return page.evaluate((name) => {
    const items = [...document.querySelectorAll('#addPlPicker .apItem')];
    const b = items.find((el) => (el.querySelector('.apNm') || {}).textContent === name);
    if (!b) return false;
    b.click();
    return true;
  }, name);
}
async function startAlbumToPlaylist(page, id = 'conc-archive', name = 'Chill', count = 12) {
  await openArchiveItem(page, id, count);
  await page.evaluate(() => { const b = document.getElementById('iaAddAll'); if (b) b.click(); });
  await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
  await chooseExistingPlaylist(page, name);
  return page.waitForFunction((count) => {
    const rows = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row && el._row._staged);
    return rows.length === count;
  }, count, { timeout: 5000 }).then(() => true).catch(() => false);
}
async function dmList(page) {
  return page.evaluate(() => {
    const mgr = window.__amvDownloadManager;
    const tasks = mgr.list();
    const count = (s) => tasks.filter((t) => t.state === s).length;
    return {
      tasks,
      total: tasks.length,
      downloading: count('downloading'),
      queued: count('queued'),
      paused: count('paused'),
      cached: count('cached'),
      error: count('error'),
      cancelled: count('cancelled'),
      header: (document.getElementById('dlMgrSummary').textContent || '').trim(),
    };
  });
}
async function waitDm(page, fn, timeout = 8000, arg = null) {
  return page.waitForFunction(fn, arg, { timeout }).then(() => true).catch(() => false);
}
async function playlistTracks(page, guid = 'g-chill') {
  return page.evaluate((guid) => {
    const p = window.__mock.playlists.find((x) => x.guid === guid);
    return p ? p.tracks.map((t) => t.path) : [];
  }, guid);
}

async function scenarioDrain(browser) {
  console.log('\n[Drain 12-track album: 2 at a time, 10 queued, header never > 2 downloading]');
  const { host, page, context, errors, srv } = await openScenario(browser, 'drain', { archiveMetas: { 'conc-archive': makeArchiveMeta('conc-archive', 12) }, playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }] });
  await page.evaluate(() => {
    window.__nb110Watch = { maxDl: 0, maxHeaderDl: 0, samples: [] };
    window.__nb110Iv = setInterval(() => {
      const mgr = window.__amvDownloadManager;
      if (!mgr) return;
      const tasks = mgr.list();
      const dl = tasks.filter((t) => t.state === 'downloading').length;
      const hdr = (document.getElementById('dlMgrSummary').textContent || '').trim();
      const m = /^(\d+)\s+đang tải/.exec(hdr);
      const h = m ? parseInt(m[1], 10) : 0;
      if (dl > window.__nb110Watch.maxDl) window.__nb110Watch.maxDl = dl;
      if (h > window.__nb110Watch.maxHeaderDl) window.__nb110Watch.maxHeaderDl = h;
      if (window.__nb110Watch.samples.length < 200) window.__nb110Watch.samples.push({ dl, h, hdr });
    }, 25);
  });
  check(await startAlbumToPlaylist(page), 'album: 12 staged playlist rows appear');
  const gotInitial = await waitDm(page, () => {
    const mgr = window.__amvDownloadManager;
    const t = mgr.list();
    return t.length === 12 && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 10;
  }, 5000);
  const init = await dmList(page);
  check(gotInitial, 'album: starts with exactly 2 downloading + 10 queued', { total: init.total, dl: init.downloading, q: init.queued, header: init.header, states: init.tasks.map((t) => t.state) });
  check(/^2 đang tải · 10 đang chờ/.test(init.header), 'header: "2 đang tải · 10 đang chờ" (no 17/12 downloading)', init.header);
  check(init.tasks.every((t) => t.state === 'downloading' || t.state === 'queued'), 'all 12 rows are downloading/queued (never >2 downloading)');
  const pills0 = await page.evaluate(() => [...document.querySelectorAll('#plList .plRow')]
    .filter((el) => el.style.display !== 'none' && el._row)
    .map((el) => ((el.querySelector('.iaFmt') || {}).textContent || '').trim()));
  const pillPattern = pills0.every((x) => /^\(\d+%\) - FLAC$/.test(x));
  const zeroPills = pills0.filter((x) => x === '(0%) - FLAC').length;
  check(pillPattern && zeroPills >= 10, 'pills: downloading/queued rows show "(x%) - FLAC" (0% while queued)', pills0);
  check(host.archiveSpawns.filter((s) => /\.flac$/i.test(decodeURIComponent(s.url))).length === 2, 'spawns: only 2 FLAC children started initially', host.archiveSpawns.map((s) => s.url));
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    host.finishActiveArchive();
    if ((await playlistTracks(page)).filter((p) => /amv-music-cache.*buffer/.test(p)).length === 12) break;
    await sleep(50);
  }
  const done = await waitDm(page, () => window.__amvDownloadManager.list().filter((t) => t.state === 'cached').length === 12, 6000);
  const tracks = await playlistTracks(page);
  const watch = await page.evaluate(() => { clearInterval(window.__nb110Iv); return window.__nb110Watch; });
  check(done && tracks.length === 12, 'drain: all 12 tracks complete 2 at a time and land in playlist', { done, count: tracks.length, dm: (await dmList(page)).header });
  check(host.archivePeak === 2 && host.globalPeak === 2, 'drain: host peak concurrent spawns === 2', { archivePeak: host.archivePeak, globalPeak: host.globalPeak });
  check(watch.maxDl <= 2 && watch.maxHeaderDl <= 2 && watch.maxDl === 2, 'drain: DM downloading count and header never exceed 2', watch);
  const flacSpawns = host.archiveSpawns.filter((s) => /\.flac$/i.test(decodeURIComponent(s.url))).length;
  check(flacSpawns === 12, 'drain: exactly 12 FLAC download spawns for 12 tracks', flacSpawns);
  check(errors.length === 0, 'drain: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync(`/tmp/nb110-conc-drain`, { recursive: true, force: true });
}

async function scenarioPauseResume(browser) {
  console.log('\n[Pause all / Resume all: kills active children, 0 downloading, resume at most 2]');
  const { host, page, context, errors, srv } = await openScenario(browser, 'pauseresume', { archiveMetas: { 'conc-archive': makeArchiveMeta('conc-archive', 12) }, playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }] });
  check(await startAlbumToPlaylist(page), 'pause: 12 staged rows');
  const gotInit = await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.length === 12 && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 10;
  }, 5000);
  check(gotInit, 'pause: initial 2 active + 10 queued');
  await sleep(180);
  check(host.archiveActive === 2, 'pause: 2 mock download processes running before pause', host.archiveActive);
  const spawnsBefore = host.archiveSpawns.length;
  await page.evaluate(() => { document.getElementById('dlMgrPauseAll').click(); });
  const allPaused = await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.length === 12 && t.every((x) => x.state === 'paused');
  }, 5000);
  const stPaused = await dmList(page);
  check(allPaused && stPaused.paused === 12 && stPaused.downloading === 0 && stPaused.queued === 0, 'pause all: every active + queued task becomes paused, 0 downloading', { dl: stPaused.downloading, q: stPaused.queued, p: stPaused.paused });
  check(/^0 đang tải/.test(stPaused.header) && stPaused.header.includes('12 tạm dừng'), 'pause all: header shows 0 đang tải', stPaused.header);
  for (let i = 0; i < 30 && host.archiveActive > 0; i++) await sleep(50);
  check(host.archiveActive === 0, 'pause all: active child processes were killed', { active: host.archiveActive, kills: host.killLog.length });
  const flacKills = host.killLog.filter((k) => /\.flac$/i.test(decodeURIComponent(k.url)));
  check(flacKills.length >= 2 && flacKills.every((k) => k.keep === true), 'pause all: kill script used keep-partial pause mode', host.killLog.slice(0, 4));
  await sleep(450);
  check(host.archiveSpawns.length === spawnsBefore, 'pause all: scheduler does not restart paused tasks', { before: spawnsBefore, after: host.archiveSpawns.length });
  await page.evaluate(() => { document.getElementById('dlMgrResumeAll').click(); });
  const resumed = await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 10;
  }, 5000);
  const stResumed = await dmList(page);
  await sleep(350);
  check(resumed && stResumed.downloading === 2 && stResumed.queued === 10, 'resume all: only 2 downloading + 10 queued (never all 12 at once)', { dl: stResumed.downloading, q: stResumed.queued });
  check(/^2 đang tải · 10 đang chờ/.test(stResumed.header), 'resume all: header shows 2 đang tải · 10 đang chờ', stResumed.header);
  check(host.archiveActive === 2 && host.archivePeak <= 2, 'resume all: host active stays at 2 (peak <= 2)', { active: host.archiveActive, peak: host.archivePeak });
  const spawnedAfterResume = host.archiveSpawns.length - spawnsBefore;
  check(spawnedAfterResume === 2, 'resume all: only 2 new child processes spawned after resume (rest queued)', spawnedAfterResume);
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    host.finishActiveArchive();
    if ((await playlistTracks(page)).filter((p) => /amv-music-cache.*buffer/.test(p)).length === 12) break;
    await sleep(50);
  }
  const tracks = await playlistTracks(page);
  check(tracks.length === 12, 'resume all: queue drains to 12 completed tracks', tracks.length);
  check(host.globalPeak === 2, 'resume all: global host peak remains 2', host.globalPeak);
  check(errors.length === 0, 'pause/resume: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync('/tmp/nb110-conc-pauseresume', { recursive: true, force: true });
}

async function scenarioPauseCancelRetry(browser) {
  console.log('\n[Pause/cancel one active promotes next; retry respects the cap]');
  const { host, page, context, errors, srv } = await openScenario(browser, 'pcancel', { archiveMetas: { 'conc-archive': makeArchiveMeta('conc-archive', 12) }, playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }] });
  check(await startAlbumToPlaylist(page), 'cancel: 12 staged rows');
  await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.length === 12 && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 10;
  }, 5000);
  await sleep(200);
  const firstActive = (await dmList(page)).tasks.find((t) => t.state === 'downloading');
  const flacSpawnsBefore = host.archiveSpawns.filter((s) => /\.flac$/i.test(decodeURIComponent(s.url))).length;
  const pauseRes = await page.evaluate((id) => window.__amvDownloadManager.pause(id).then(() => true), firstActive.id);
  const promotedAfterPause = await waitDm(page, (id) => {
    const t = window.__amvDownloadManager.list();
    const p = t.find((x) => x.id === id);
    return !!p && p.state === 'paused' && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 9;
  }, 5000, firstActive.id);
  const st1 = await dmList(page);
  check(pauseRes && promotedAfterPause && st1.downloading === 2 && st1.queued === 9 && st1.paused === 1, 'pause one active: next queued promoted immediately, still 2 downloading', { dl: st1.downloading, q: st1.queued, p: st1.paused });
  check(host.archiveActive === 2 && host.archivePeak <= 2, 'pause one active: host active stays <= 2', { active: host.archiveActive, peak: host.archivePeak });
  const spawnsAfterPause = host.archiveSpawns.filter((s) => /\.flac$/i.test(decodeURIComponent(s.url))).length;
  check(spawnsAfterPause === flacSpawnsBefore + 1, 'pause one active: exactly one promoted child spawned', { before: flacSpawnsBefore, after: spawnsAfterPause });

  const secondActive = (await dmList(page)).tasks.find((t) => t.state === 'downloading' && t.id !== firstActive.id);
  const cancelTask = (await dmList(page)).tasks.find((t) => t.state === 'downloading');
  const cancelling = cancelTask || secondActive;
  const jobBefore = [...host.archiveJobs.values()].find((j) => j.active && j.url === cancelling.url);
  await page.evaluate((id) => window.__amvDownloadManager.cancel(id), cancelling.id);
  const promotedAfterCancel = await waitDm(page, (id) => {
    const t = window.__amvDownloadManager.list();
    const c = t.find((x) => x.id === id);
    return !!c && c.state === 'cancelled' && t.filter((x) => x.state === 'downloading').length === 2;
  }, 5000, cancelling.id);
  const st2 = await dmList(page);
  check(promotedAfterCancel && st2.cancelled >= 1 && st2.downloading === 2, 'cancel one active: cancelled + next queued promoted, active stays 2', { dl: st2.downloading, q: st2.queued, c: st2.cancelled, e: st2.error });
  await sleep(150);
  check(host.archiveActive === 2 && host.globalPeak <= 2, 'cancel one active: host active stays <= 2 after kill+promote', { active: host.archiveActive, peak: host.globalPeak });
  check(jobBefore && !jobBefore.active && !existsSync(jobBefore.part), 'cancel one active: child killed and partial .part removed', jobBefore && { active: jobBefore.active, part: existsSync(jobBefore.part) });

  const retryId = cancelling.id;
  const dlBeforeRetry = st2.downloading;
  await page.evaluate((id) => window.__amvDownloadManager.retry(id), retryId);
  await sleep(200);
  const st3 = await dmList(page);
  const retriedTask = st3.tasks.find((t) => t.id === retryId);
  check(retriedTask && (retriedTask.state === 'queued' || retriedTask.state === 'downloading') && st3.downloading === 2, 'retry cancelled: re-queued respecting the 2-slot cap', { state: retriedTask && retriedTask.state, dl: st3.downloading, q: st3.queued, dlBeforeRetry });
  let retriedSpawned = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    host.finishActiveArchive();
    await sleep(60);
    const now = await dmList(page);
    const rt = now.tasks.find((t) => t.id === retryId);
    if (rt && rt.state === 'cached') { retriedSpawned = true; break; }
    if (now.downloading > 2) break;
  }
  const stEnd = await dmList(page);
  const retriedFinal = stEnd.tasks.find((t) => t.id === retryId);
  check(retriedFinal && retriedFinal.state === 'cached' && stEnd.downloading <= 2, 'retry: eventually downloads after slots free; downloading never > 2', { state: retriedFinal && retriedFinal.state, dl: stEnd.downloading, err: stEnd.error });
  check(host.archivePeak <= 2 && host.globalPeak <= 2, 'pause/cancel/retry: host peak never exceeded 2', { ap: host.archivePeak, gp: host.globalPeak });
  check(errors.length === 0, 'pause/cancel/retry: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync('/tmp/nb110-conc-pcancel', { recursive: true, force: true });
}

async function scenarioPriority(browser) {
  console.log('\n[Playback priority: clicked track goes to front of waiting queue]');
  const { host, page, context, errors, srv } = await openScenario(browser, 'priority', { archiveMetas: { 'conc-archive': makeArchiveMeta('conc-archive', 12) }, playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }] });
  check(await startAlbumToPlaylist(page), 'priority: 12 staged rows');
  await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.length === 12 && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 10;
  }, 5000);
  await sleep(200);
  const spawnsBefore = host.archiveSpawns.length;
  const items = Array.from({ length: 12 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return { url: `https://archive.org/download/conc-archive/Track ${n}.flac`, title: `Track ${n}`, artist: 'Tester', album: 'Conc Album', identifier: 'conc-archive', size: 50000, duration: 200 };
  });
  await page.evaluate((items) => {
    window.__amvNb65.setQueue(items, 11, 'Conc Album');
    window.__amvQueue.play(11).catch(() => {});
  }, items);
  await waitDm(page, () => {
    const s = window.__amvDlSched.snapshot();
    return s.waiting.some((id) => /Track 12\.flac/i.test(decodeURIComponent(id)));
  }, 4000);
  await waitDm(page, () => {
    const s = window.__amvDlSched.snapshot();
    return !!(s.waiting[0] && /Track 12\.flac/i.test(decodeURIComponent(s.waiting[0])));
  }, 4000);
  const waitSnap = await page.evaluate(() => window.__amvDlSched.snapshot());
  const firstWaiting = waitSnap.waiting[0] || '';
  check(/Track 12\.flac/i.test(decodeURIComponent(firstWaiting)), 'priority: playlist Track 12 is boosted to the front of the waiting queue', waitSnap);
  const flacBefore = host.archiveSpawns.filter((s) => /\.flac$/i.test(decodeURIComponent(s.url))).length;
  host.finishActiveArchive(1);
  let promotedUrl = '';
  for (let i = 0; i < 80; i++) {
    await sleep(50);
    const newFlac = host.archiveSpawns.filter((s) => /\.flac$/i.test(decodeURIComponent(s.url)));
    if (newFlac.length > flacBefore) { promotedUrl = decodeURIComponent(newFlac[flacBefore].url); break; }
  }
  check(/Track 12\.flac$/i.test(promotedUrl), 'priority: after one slot frees, Track 12 is the very next spawn before queued album tracks', { promotedUrl, spawns: host.archiveSpawns.slice(spawnsBefore).map((s) => decodeURIComponent(s.url)) });
  const snapAfter = await page.evaluate(() => window.__amvDlSched.snapshot());
  check(snapAfter.activeCount <= 2 && snapAfter.max === 2, 'priority: still respects the 2-slot cap', snapAfter);
  check(host.globalPeak <= 2, 'priority: host peak <= 2', host.globalPeak);
  check(errors.length === 0, 'priority: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync('/tmp/nb110-conc-priority', { recursive: true, force: true });
}

async function scenarioGlobalMix(browser) {
  console.log('\n[Global cap across Archive.org + Downcode]');
  const { host, page, context, errors, srv } = await openScenario(browser, 'mix', { archiveMetas: { 'conc-archive': makeArchiveMeta('conc-archive', 4) }, playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }] });
  check(await startAlbumToPlaylist(page, 'conc-archive', 'Chill', 4), 'mix: 4 archive tracks staged');
  await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.filter((x) => x.state === 'downloading').length === 2;
  }, 5000);
  await sleep(200);
  const archiveSpawnsBefore = host.archiveSpawns.length;
  await page.evaluate(() => {
    const mk = (h) => ({ kind: 'track', h, key: 'k_' + h, size: 50000, localPath: '/tmp/amv-downcode-cache/mix/' + h + '.flac', state: 'idle', progress: 0, err: '', title: h, gdrive: { mode: 'file', id: 'fid_' + h, resourceKey: '' } });
    const album = { xh: 'mix', gdriveId: 'mix', source: 'gdrive', title: 'Mix', tracks: ['d1', 'd2', 'd3', 'd4'].map(mk), cover: null };
    window.__mixRes = [];
    for (const t of album.tracks) window.__amvNb65.dcDownload(album, t).then((cp) => window.__mixRes.push({ h: t.h, cp }));
  });
  await sleep(450);
  check(host.dcSpawns.length === 0, 'mix: Downcode jobs wait while 2 Archive downloads occupy both slots', { dc: host.dcSpawns.length, archActive: host.archiveActive });
  const mixDm = await dmList(page);
  const dcQueued = mixDm.tasks.filter((t) => t.source === 'gdrive' || t.source === 'downcode').length;
  check(dcQueued === 4 && mixDm.downloading <= 2, 'mix: 4 Downcode rows are queued and DM downloading stays <= 2', { dcQueued, dl: mixDm.downloading, header: mixDm.header });
  // Let Archive finish first; Downcode must start only after slots free.
  const t0 = Date.now();
  while (Date.now() - t0 < 10000) {
    host.finishActiveArchive();
    await sleep(50);
    if (host.dcSpawns.length > 0) break;
  }
  await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    const dcDl = t.filter((x) => (x.source === 'gdrive' || x.source === 'downcode') && x.state === 'downloading').length;
    return dcDl >= 1;
  }, 4000);
  for (let i = 0; i < 30 && host.dcSpawns.length < 2; i++) await sleep(50);
  check(host.dcSpawns.length === 2 && host.globalPeak === 2, 'mix: after Archive slots free, exactly 2 Downcode jobs start; global peak 2', { dcSpawns: host.dcSpawns.length, globalPeak: host.globalPeak, archivePeak: host.archivePeak });
  const t1 = Date.now();
  while (Date.now() - t1 < 10000) {
    host.finishActiveDc();
    await sleep(50);
    const res = await page.evaluate(() => (window.__mixRes || []).length);
    if (res === 4) break;
  }
  const mixRes = await page.evaluate(() => window.__mixRes.slice());
  check(mixRes.length === 4 && mixRes.every((r) => r.cp), 'mix: all 4 Downcode downloads complete', mixRes);
  check(host.globalPeak === 2 && host.archivePeak <= 2 && host.dcSpawns.length === 4, 'mix: global concurrency cap held across both engines (peak 2)', { globalPeak: host.globalPeak, archivePeak: host.archivePeak, dc: host.dcSpawns.length });
  check(errors.length === 0, 'mix: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync('/tmp/nb110-conc-mix', { recursive: true, force: true });
}

async function scenarioStall(browser) {
  console.log('\n[Stalled Archive.org connection does not wedge a slot]');
  const meta = makeArchiveMeta('conc-stall', 4);
  const { host, page, context, errors, srv } = await openScenario(browser, 'stall', {
    archiveMetas: { 'conc-stall': meta },
    playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }],
    stallUrls: ['Track 01.flac'],
  });
  check(await startAlbumToPlaylist(page, 'conc-stall', 'Chill', 4), 'stall: 4 tracks staged');
  await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.length === 4 && t.filter((x) => x.state === 'downloading').length === 2;
  }, 5000);
  // Stalled Track 01 never writes .part/.pid -> missing watchdog must error it and free the slot.
  const gotError = await waitDm(page, () => {
    const t = window.__amvDownloadManager.list();
    return t.some((x) => x.state === 'error');
  }, 5000);
  const st = await dmList(page);
  const errTask = st.tasks.find((t) => t.state === 'error');
  check(gotError && errTask, 'stall: stalled job reports error instead of hanging forever', st.tasks.map((t) => ({ title: t.title, state: t.state, error: t.error })));
  const t0 = Date.now();
  while (Date.now() - t0 < 10000) {
    host.finishActiveArchive();
    if ((await playlistTracks(page)).length === 3) break;
    await sleep(50);
  }
  const tracks = await playlistTracks(page);
  check(tracks.length === 3, 'stall: slot freed and remaining 3 tracks complete (playlist has 3)', tracks.length);
  check(host.archivePeak <= 2 && host.globalPeak <= 2, 'stall: peak concurrency stays <= 2', { ap: host.archivePeak, gp: host.globalPeak });
  check(host.killLog.some((k) => k.keep === false && /Track%2001\.flac|Track 01\.flac/i.test(k.url)), 'stall: stalled child was killed/cleaned up', host.killLog.slice(0, 4));
  check(errors.length === 0, 'stall: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync('/tmp/nb110-conc-stall', { recursive: true, force: true });
}


async function scenarioDowncodePauseCancel(browser) {
  console.log('\n[Downcode pause/resume/cancel respects global cap and promotes queued]');
  const { host, page, context, errors, srv } = await openScenario(browser, 'dcpc', { archiveMetas: { 'conc-archive': makeArchiveMeta('conc-archive', 2) }, playlists: [{ guid: 'g-chill', name: 'Chill', tracks: [] }] });
  await page.evaluate(() => {
    const mk = (h) => ({ kind: 'track', h, key: 'k_' + h, size: 50000, localPath: '/tmp/amv-downcode-cache/dcp/' + h + '.flac', state: 'idle', progress: 0, err: '', title: h, gdrive: { mode: 'file', id: 'fid_' + h, resourceKey: '' } });
    const album = { xh: 'dcp', gdriveId: 'dcp', source: 'gdrive', title: 'DCP', tracks: ['d1', 'd2', 'd3', 'd4'].map(mk), cover: null };
    window.__dcpRes = [];
    for (const t of album.tracks) window.__amvNb65.dcDownload(album, t).then((cp) => window.__dcpRes.push({ h: t.h, cp }));
  });
  const gotInit = await waitDm(page, () => {
    const t = window.__amvDownloadManager.list().filter((x) => /^dc:/.test(x.id));
    return t.length === 4 && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 2;
  }, 5000);
  for (let i = 0; i < 30 && host.dcSpawns.length < 2; i++) await sleep(50);
  check(gotInit && host.dcSpawns.length === 2, 'dc: 4 tracks start with 2 downloading + 2 queued', { dm: (await dmList(page)).tasks.map((t) => [t.id, t.state]), spawns: host.dcSpawns.length });
  const act1 = (await dmList(page)).tasks.find((t) => t.state === 'downloading');
  const queuedBefore = (await dmList(page)).tasks.filter((t) => t.state === 'queued').length;
  await page.evaluate((id) => window.__amvDownloadManager.pause(id), act1.id);
  const pausedPromoted = await waitDm(page, (id) => {
    const t = window.__amvDownloadManager.list().filter((x) => /^dc:/.test(x.id));
    return t.find((x) => x.id === id)?.state === 'paused' && t.filter((x) => x.state === 'downloading').length === 2 && t.filter((x) => x.state === 'queued').length === 1;
  }, 5000, act1.id);
  for (let i = 0; i < 30 && (host.dcSpawns.length < 3 || host.dcActive < 2); i++) await sleep(50);
  check(pausedPromoted && host.dcSpawns.length === 3 && host.globalPeak <= 2 && host.dcActive === 2, 'dc pause: active child paused, next queued promoted, cap stays 2', { spawns: host.dcSpawns.length, peak: host.globalPeak, active: host.dcActive });
  const act2 = (await dmList(page)).tasks.find((t) => t.state === 'downloading' && t.id !== act1.id);
  await page.evaluate((id) => window.__amvDownloadManager.cancel(id), act2.id);
  const cancelledPromoted = await waitDm(page, (id) => {
    const t = window.__amvDownloadManager.list().filter((x) => /^dc:/.test(x.id));
    return t.find((x) => x.id === id)?.state === 'cancelled' && t.filter((x) => x.state === 'downloading').length === 2;
  }, 5000, act2.id);
  for (let i = 0; i < 30 && (host.dcSpawns.length < 4 || host.dcActive < 2); i++) await sleep(50);
  check(cancelledPromoted && host.dcSpawns.length === 4 && host.globalPeak <= 2 && host.dcActive === 2, 'dc cancel: active child cancelled, next queued promoted, cap stays 2', { spawns: host.dcSpawns.length, peak: host.globalPeak, active: host.dcActive });
  await page.evaluate((id) => window.__amvDownloadManager.resume(id), act1.id);
  await sleep(180);
  const stResume = await dmList(page);
  const t1 = stResume.tasks.find((t) => t.id === act1.id);
  check(t1 && (t1.state === 'queued' || t1.state === 'downloading') && stResume.downloading <= 2 && host.globalPeak <= 2, 'dc resume: paused task re-queues respecting the 2-slot cap', { state: t1 && t1.state, dl: stResume.downloading, peak: host.globalPeak });
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    host.finishActiveDc();
    await sleep(50);
    const doneNow = await page.evaluate(() => window.__amvDownloadManager.list().filter((x) => /^dc:/.test(x.id) && x.state === 'cached').length);
    if (doneNow >= 3) break;
  }
  const finalDm = await dmList(page);
  const dcT = finalDm.tasks.filter((x) => /^dc:/.test(x.id));
  check(dcT.filter((x) => x.state === 'cached').length === 3 && dcT.filter((x) => x.state === 'cancelled').length === 1 && host.globalPeak <= 2,
    'dc: resumed + active tracks complete, cancelled stays cancelled, peak <= 2', dcT.map((x) => [x.id, x.state]));
  check(errors.length === 0, 'dc pause/cancel: no page errors ' + JSON.stringify(errors.slice(0, 2)));
  await context.close(); srv.close();
  rmSync('/tmp/nb110-conc-dcpc', { recursive: true, force: true });
}

const browser = await launchBrowser();
try {
  await scenarioDrain(browser);
  await scenarioPauseResume(browser);
  await scenarioPauseCancelRetry(browser);
  await scenarioPriority(browser);
  await scenarioGlobalMix(browser);
  await scenarioDowncodePauseCancel(browser);
  await scenarioStall(browser);
} catch (e) {
  fail++;
  console.error('FATAL', e && e.stack || e);
}
await browser.close();
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
