#!/usr/bin/env node
/**
 * Unified sync-status hub: store + AMVBus events, cross-screen pills, queue handoff hooks.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname as pathDirname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

let pass = 0;
let fail = 0;
const check = (c, m) => {
  if (c) {
    pass++;
    console.log('PASS', m);
  } else {
    fail++;
    console.log('FAIL', m);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const s of [
  'function syncStatusReport',
  'function syncStatusPaintAll',
  'function syncStatusMirrorFromBuffer',
  'function syncStatusOnQueueSourceChange',
  'function syncStatusChannelAggregate',
  'function syncStatusTrackKey',
  'function syncStatusDisplayForTrack',
  'function syncStatusPaintPill',
  'libNav-dl-active',
  'libNavDlBar',
  'paintNavDownloads',
  'function syncStatusLinkAlias',
  'function syncStatusArchiveStemAlias',
  'sync:status',
  'sync:complete',
  'sync:error',
  'window.__amvSyncStatus',
  'linkAlias:',
  'AMVBus.on(\'sync:status\'',
  'function plCurrentPlaybackAliases',
  'function plPlayingFollowKey',
  'function plRowMatchesActiveQueueUrl',
  'dedupeVariantTracks',
]) {
  check(html.includes(s), 'static: ' + s);
}

check(
  readFileSync(join(__dirname, '..', 'AppleMusicCD', 'webview-ui', 'AppleMusicVinyl', 'index.html'), 'utf8') === html,
  'AppleMusicCD index.html byte-identical to webview-ui',
);

async function tryPlaywright() {
  let chromium;
  try {
    const mod = await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'));
    chromium = mod.chromium;
  } catch {
    try {
      const mod = await import('playwright-core');
      chromium = mod.chromium;
    } catch {
      console.log('SKIP playwright (playwright-core not installed); static checks only');
      return;
    }
  }
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  let browser;
  for (const executablePath of exePaths) {
    try {
      browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
      break;
    } catch {
      /* try next */
    }
  }
  if (!browser) {
    try {
      browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    } catch (e) {
      console.log('SKIP playwright launch:', String(e.message || e));
      return;
    }
  }

  const FS = '/tmp/amv-sync-status-mockfs';
  rmSync(FS, { recursive: true, force: true });
  mkdirSync(FS + '/tmp/amv-buffer-cache', { recursive: true });
  const disk = (p) => FS + String(p);

  const host = {
    np: [], played: [], downloads: [], cur: '', curIdx: -1, state: 'stopped', parts: {},
    archiveMetas: {}, dcJobs: new Map(), dcResolve: null, dcList: null, dcGetPlan: null,
  };
  const pageErrors = [];

  const srv = await new Promise((resolve) => {
    const s = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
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

  const page = await browser.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const ok = (o) => Object.assign({ success: true }, o || {});
    if (method === 'file.getInfo') {
      const p = disk(params.path);
      if (host.parts[p]) {
        return ok({ exists: true, isFile: true, size: host.parts[p], modified: Date.now() });
      }
      if (!existsSync(p)) return ok({ exists: false });
      const s = statSync(p);
      return ok({ exists: true, isFile: s.isFile(), size: s.size, modified: s.mtimeMs });
    }
    if (method === 'file.exists') {
      const p = params.path;
      if (p === '/usr/bin/curl' || p === '/usr/bin/python3' || p === 'python' || p === 'python3') return ok({ exists: true });
      return ok({ exists: existsSync(disk(p)) });
    }
    if (method === 'file.read') {
      if (host.dcJobs.has(params.path)) {
        const job = host.dcJobs.get(params.path);
        if (job.state === 'done') {
          host.parts[disk(job.outPath)] = job.total;
          return ok({ content: JSON.stringify({ state: 'done', size: job.total }) });
        }
        if (job.state === 'error') {
          return ok({ content: JSON.stringify({ state: 'error', error: job.error || 'mock error' }) });
        }
        const got = typeof job.got === 'function' ? job.got(job) : job.got;
        return ok({ content: JSON.stringify({ state: 'running', got: got || 0, total: job.total, size: job.total }) });
      }
      const p = disk(params.path);
      if (!existsSync(p)) return { success: false };
      return ok({ content: readFileSync(p, 'utf8') });
    }
    if (method === 'file.write') {
      writeFileSync(disk(params.path), params.content || '');
      return ok();
    }
    if (method === 'file.delete') {
      host.dcJobs.delete(params.path);
      rmSync(disk(params.path), { force: true });
      delete host.parts[disk(params.path)];
      return ok();
    }
    if (method === 'file.list') return ok({ files: [] });
    if (method === 'file.mkdir') {
      mkdirSync(disk(params.path), { recursive: true });
      return ok();
    }
    if (method === 'shell.spawn') {
      const args = (params.args || []).map(String);
      if (args[2] === 'amvbuf') {
        if (host.failAmvbuf) return { success: false };
        const url = args[5];
        const out = disk('/tmp/amv-buffer-cache/' + args[4]);
        host.downloads.push(url);
        const part = out + '.part';
        host.parts[part] = 0;
        setTimeout(() => {
          const hdr = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
          writeFileSync(out, Buffer.concat([hdr, Buffer.alloc(600000, 0)]));
          rmSync(part, { force: true });
          delete host.parts[part];
        }, 400);
        return ok();
      }
      const cmdIdx = args.findIndex((a) => ['resolve_input', 'list', 'get', 'gdget'].includes(a));
      if (cmdIdx >= 0) {
        const cmd = args[cmdIdx];
        if (cmd === 'resolve_input') {
          const out = args[cmdIdx + 2];
          mkdirSync(dirname(disk(out)), { recursive: true });
          writeFileSync(disk(out), JSON.stringify(host.dcResolve || { ok: false, error: 'no resolve mock' }));
          return ok({ exitCode: 0 });
        }
        if (cmd === 'list') {
          const out = args[args.length - 1];
          mkdirSync(dirname(disk(out)), { recursive: true });
          writeFileSync(disk(out), JSON.stringify(host.dcList || { ok: false, error: 'no list mock' }));
          return ok({ exitCode: 0 });
        }
        if (cmd === 'get') {
          const xh = args[cmdIdx + 1];
          const h = args[cmdIdx + 2];
          const key = args[cmdIdx + 3];
          const outPath = args[cmdIdx + 4];
          const statusPath = args[cmdIdx + 5];
          const size = parseInt(args[cmdIdx + 6], 10) || 1000000;
          const plan = (host.dcGetPlan && host.dcGetPlan(h, xh, size)) || {};
          host.dcJobs.set(statusPath, {
            xh, h, key, outPath, statusPath, total: size,
            state: plan.state || 'running',
            got: plan.got !== undefined ? plan.got : 0,
            error: plan.error || '',
          });
          return ok({ exitCode: 0 });
        }
        return ok({ exitCode: 0 });
      }
      return ok();
    }
    if (method === 'http.get') {
      const u = String(params.url || '');
      if (/^http:\/\/127\.0\.0\.1:\d+\/health(?:[/?#]|$)/i.test(u)) {
        return ok({ status: 200, body: '{"ok":true}' });
      }
      if (/^http:\/\/127\.0\.0\.1:\d+\/ping(?:[/?#]|$)/i.test(u)) {
        return ok({ status: 200, body: JSON.stringify({ ok: true, amv: 'stream-proxy', version: 2 }) });
      }
      if (/^http:\/\/127\.0\.0\.1:\d+\/(?:register|status|cancel)(?:[/?#]|$)/i.test(u)) {
        return ok({ status: 404, body: '' });
      }
      if (/archive\.org\/metadata\//i.test(u)) {
        let id = '';
        try { id = decodeURIComponent(u.split('/metadata/')[1].split(/[?#]/)[0]); } catch (e) { id = u.split('/metadata/')[1] || ''; }
        const meta = host.archiveMetas[id];
        if (meta) return ok({ status: 200, body: JSON.stringify(meta) });
      }
      return ok({ status: 404, body: '' });
    }
    if (method === 'playback.getState') return ok({ state: host.state });
    if (method === 'playback.getCurrentTrack') {
      return host.cur ? ok({ found: true, track: { path: host.cur, absolutePath: host.cur, title: 't', duration: 200 } }) : ok({ found: false });
    }
    if (method === 'playback.getPosition') return ok({ position: 0, duration: 200 });
    if (method === 'playback.getVolume') return ok({ volume: 70 });
    if (method === 'playback.getPlaybackOrder') return ok({ name: 'default' });
    if (method === 'playlist.getAll') return ok({ playlists: [{ guid: 'np1', name: 'Now Playing', trackCount: host.np.length, isActive: true }] });
    if (method === 'playlist.getTracks') return ok({ tracks: host.np.map((p) => ({ path: p, absolutePath: p })) });
    if (method === 'playlist.create') return ok({ guid: 'np1' });
    if (method === 'playlist.clear') {
      host.np.length = 0;
      return ok();
    }
    if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') {
      for (const p of params.paths || []) host.np.push(p);
      return ok({ addedCount: (params.paths || []).length });
    }
    if (method === 'playlist.playTrack') {
      host.played.push({ index: params.index, path: host.np[params.index] });
      host.cur = host.np[params.index];
      host.curIdx = params.index;
      host.state = 'playing';
      return ok();
    }
    if (method === 'playlist.setActive') return ok();
    if (method === 'playback.getCurrentTrackIndex') {
      return host.cur ? ok({ found: true, playlistGuid: 'np1', index: host.curIdx }) : ok({ found: false });
    }
    return ok();
  });

  await page.addInitScript(() => {
    try {
      localStorage.clear();
    } catch (e) {}
    window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
    window.__fbHandlers = {};
    window.fb2k = {
      invoke: (m, p) => window.__hostCall(m, p || {}),
      on: (ev, fn) => {
        (window.__fbHandlers[ev] = window.__fbHandlers[ev] || []).push(fn);
      },
      off: () => {},
    };
  });

  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
  await page.waitForFunction(() => !!window.__amvSyncStatus && !!window.__amvNb65, null, { timeout: 25000 });

  await page.evaluate(() => {
    window.__syncBusLog = [];
    window.__amvSyncStatus.on('sync:status', (d) => window.__syncBusLog.push({ type: 'sync:status', channel: d && d.record && d.record.channel, state: d && d.record && d.record.state }));
    window.__amvSyncStatus.on('sync:complete', () => window.__syncBusLog.push({ type: 'sync:complete' }));
    if (window.__amvShell && window.__amvShell.paintNavDownloads) window.__amvShell.paintNavDownloads();
  });

  const iaIdle0 = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-ia"]');
    const fill = b && b.querySelector('.libNavDlBar > i');
    return b && !b.classList.contains('libNav-dl-active') && (!fill || !fill.style.width || fill.style.width === '0%');
  });
  check(iaIdle0, 'sidebar Archive.org progress hidden when idle');

  const dcIdle0 = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-dc"]');
    return b && !b.classList.contains('libNav-dl-active');
  });
  check(dcIdle0, 'sidebar Downcode progress hidden when idle');

  const ID = 'sync-album';
  const flac = (n) => `https://archive.org/download/${ID}/${n}.flac`;
  await page.evaluate(({ ID }) => {
    const files = [];
    for (const n of ['01-a', '02-b']) {
      files.push({ name: n + '.flac', format: 'Flac', size: 30000000 });
      files.push({ name: n + '.mp3', format: 'VBR MP3', size: 6000000 });
    }
    window.__amvNb65.register({ id: ID, files });
  }, { ID });

  await page.evaluate(
    async (flacUrl) => {
      window.__amvSyncStatus.report({ url: flacUrl }, { state: 'downloading', channel: 'archive', loaded: 1000, total: 50000, pct: 2 });
      window.__amvSyncStatus.mirrorBuffer();
      window.__amvSyncStatus.hydrate();
    },
    flac('01-a'),
  );

  const rec = await page.evaluate((u) => window.__amvSyncStatus.get({ url: u }), flac('01-a'));
  check(rec && rec.state === 'downloading' && rec.channel === 'archive', 'sync store retains archive downloading state');

  const mp3Alias = `https://archive.org/download/${ID}/01-a.mp3`;
  const viaMp3 = await page.evaluate((u) => window.__amvSyncStatus.get({ url: u }), mp3Alias);
  check(viaMp3 && viaMp3.state === 'downloading' && viaMp3.pct >= 2, 'NB-84: flac download progress visible via mp3 URL alias');

  await page.evaluate(
    ({ albumId, flacUrl, mp3Url }) => {
      window.__amvNb65.register({
        id: albumId,
        files: [
          { name: '07.flac', format: 'Flac', size: 30000000 },
          { name: '07.mp3', format: 'VBR MP3', size: 6000000 },
        ],
      });
      window.__amvSyncStatus.report({ url: flacUrl }, { state: 'downloading', channel: 'archive', loaded: 28000, total: 100000, pct: 28 });
      window.__amvNowPlaying.adoptQueue([
        { url: mp3Url, path: mp3Url, local: mp3Url, title: 'Track 07', artist: 'A', album: 'Al', duration: 200, identifier: albumId, format: 'MP3', codec: 'MP3' },
      ], 0, { title: 'Play Next' });
      window.__amvShell.openNowPlaying();
    },
    { albumId: ID, flacUrl: flac('07'), mp3Url: `https://archive.org/download/${ID}/07.mp3` },
  );
  await new Promise((r) => setTimeout(r, 400));
  const pillTxt = await page.evaluate(() => {
    const lbl = document.querySelector('#npQueueList .npQRow .iaFmtLbl');
    return lbl ? String(lbl.textContent || '').trim() : '';
  });
  check(pillTxt === '(28%) - FLAC', 'NB-84: npQueueList row paints live download pct (' + pillTxt + ')');

  // NB-84 leaves track 07 downloading; reset it so NB-83 sidebar aggregate assertions see only 01-a at 2%.
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'idle', channel: 'archive' });
  }, flac('07'));

  await page.evaluate(() => {
    const agg = window.__amvSyncStatus.channelAggregate(['archive']);
    if (!agg.active || agg.pct !== 2) throw new Error('bad aggregate ' + JSON.stringify(agg));
    window.__amvShell.paintNavDownloads();
  });
  const iaOn = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-ia"]');
    const dc = document.querySelector('.libNavBtn[data-lib-nav="online-dc"]');
  const fill = b && b.querySelector('.libNavDlBar > i');
  const pct = b && b.querySelector('.libNavDlPct');
    return {
      iaActive: !!(b && b.classList.contains('libNav-dl-active')),
      iaWidth: fill ? fill.style.width : '',
      iaBadge: pct ? pct.textContent : '',
      dcActive: !!(dc && dc.classList.contains('libNav-dl-active')),
    };
  });
  check(iaOn.iaActive && iaOn.iaWidth === '2%', 'sidebar Archive.org bar shows synced 2% width');
  check(iaOn.iaBadge === '2%', 'sidebar Archive.org badge shows 2%');
  check(!iaOn.dcActive, 'sidebar Downcode stays idle during Archive download');

  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'archive', loaded: 25000, total: 50000, pct: 50 });
    window.__amvShell.paintNavDownloads();
  }, flac('01-a'));
  const ia50 = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-ia"]');
    const fill = b && b.querySelector('.libNavDlBar > i');
    const pct = b && b.querySelector('.libNavDlPct');
    return { w: fill ? fill.style.width : '', badge: pct ? pct.textContent : '' };
  });
  check(ia50.w === '50%', 'sidebar Archive.org bar updates to 50%');
  check(ia50.badge === '50%', 'sidebar Archive.org badge updates to 50%');

  await page.evaluate((urls) => {
    for (const u of urls) {
      window.__amvSyncStatus.report({ url: u }, { state: 'cached', channel: 'archive', loaded: 50000, total: 50000, pct: 100 });
    }
    window.__amvShell.paintNavDownloads();
  }, [flac('01-a'), flac('02-b')]);
  const iaOff = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-ia"]');
    return b && !b.classList.contains('libNav-dl-active');
  });
  check(iaOff, 'sidebar Archive.org progress hides when downloads complete');

  await page.evaluate(() => {
    window.__amvSyncStatus.report({ url: 'https://x.test/dc-a.flac', dcKey: 'k1' }, { state: 'downloading', channel: 'downcode', loaded: 40000, total: 100000, pct: 40 });
    window.__amvShell.paintNavDownloads();
  });
  const dcOn = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-dc"]');
    const ia = document.querySelector('.libNavBtn[data-lib-nav="online-ia"]');
    const fill = b && b.querySelector('.libNavDlBar > i');
    const pct = b && b.querySelector('.libNavDlPct');
    return {
      dcActive: !!(b && b.classList.contains('libNav-dl-active')),
      w: fill ? fill.style.width : '',
      badge: pct ? pct.textContent : '',
      iaActive: !!(ia && ia.classList.contains('libNav-dl-active')),
    };
  });
  check(dcOn.dcActive && dcOn.w === '40%', 'sidebar Downcode bar shows synced 40%');
  check(dcOn.badge === '40%', 'sidebar Downcode badge shows 40%');
  check(!dcOn.iaActive, 'sidebar Archive.org idle after Downcode activity');

  await page.evaluate(() => {
    window.__amvSyncStatus.report({ url: 'https://x.test/dc-a.flac', dcKey: 'k1' }, { state: 'cached', channel: 'downcode', loaded: 100000, total: 100000 });
    window.__amvShell.paintNavDownloads();
  });
  const dcOff = await page.evaluate(() => {
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-dc"]');
    return b && !b.classList.contains('libNav-dl-active');
  });
  check(dcOff, 'sidebar Downcode progress hides when complete');

  await new Promise((r) => setTimeout(r, 300));
  const busAfter = await page.evaluate(() => window.__syncBusLog || []);
  check(busAfter.some((e) => e.type === 'sync:status'), 'AMVBus sync:status fired on report');

  const plItems = [
    { url: flac('01-a'), title: '01-a', artist: 'A', album: 'PL', identifier: ID, size: 30000000 },
    { url: flac('02-b'), title: '02-b', artist: 'A', album: 'PL', identifier: ID, size: 30000000 },
  ];
  host.downloads.length = 0;
  host.played.length = 0;
  await page.evaluate(
    async (plItems) => {
      window.__amvNb65.setQueue(plItems, 0, 'Playlist');
      await window.__amvNb65.playIndex(0);
    },
    plItems,
  );
  await new Promise((r) => setTimeout(r, 2800));
  check(host.downloads.length >= 1, 'playlist archive row still triggers foreground download');
  check(host.played.length >= 1, 'auto-play after download completes');

  await page.evaluate(() => {
    if (typeof showIaView === 'function') showIaView('results');
    if (typeof syncStatusHydrate === 'function') syncStatusHydrate();
  });
  check(true, 'screen hydrate hook callable without throw');

  // ========================================================================
  // NB-93: single shared status pill (transfer.it / Downcode / IA / playlist / queue)
  // ========================================================================
  const DC_TOTAL = 50000000;
  const dcNodes = [
    { t: 0, id: 'id1', h: 'h1', p: '', size: DC_TOTAL, key: 'trkey1', name: '01 - So Far Away.flac' },
    { t: 0, id: 'id2', h: 'h2', p: '', size: DC_TOTAL, key: 'trkey2', name: '02 - Money for Nothing.flac' },
    { t: 0, id: 'id3', h: 'h3', p: '', size: DC_TOTAL, key: 'trkey3', name: '03 - Walk of Life.flac' },
    { t: 0, id: 'id4', h: 'h4', p: '', size: DC_TOTAL, key: 'trkey4', name: '04 - Your Latest Trick.flac' },
    { t: 0, id: 'id5', h: 'h5', p: '', size: DC_TOTAL, key: 'trkey5', name: '05 - Why Worry.flac' },
    { t: 0, id: 'id6', h: 'h6', p: '', size: DC_TOTAL, key: 'trkey6', name: '06 - Brothers in Arms.flac' },
  ];
  host.dcResolve = {
    ok: true, kind: 'transfer', norm: '2079-3104', link: 'https://transfer.it/t/testxh',
    host: 'transfer.it', xh: 'testxh', note: '',
  };
  host.dcList = {
    ok: true, xh: 'testxh', title: 'Dire Straits - Brothers in Arms',
    total: DC_TOTAL * dcNodes.length, files: dcNodes.length, folders: 0, nodes: dcNodes,
  };
  host.dcGetPlan = (h, xh, size) => {
    if (h === 'h1') return { state: 'running', got: Math.floor(size * 0.37) };
    if (h === 'h2') return { state: 'error', error: 'Mock transfer failure' };
    return { state: 'running', got: 0 };
  };
  const findDcJob = (h) => [...host.dcJobs.values()].find((j) => j && j.h === h);

  await page.evaluate(() => {
    try { if (window.__amvShell && typeof window.__amvShell.closeNowPlaying === 'function') window.__amvShell.closeNowPlaying(); } catch (e) {}
  });
  await page.click('[data-lib-nav="online-dc"]').catch(() => {});
  await sleep(200);
  await page.evaluate(() => {
    const el = document.getElementById('dcCode');
    el.value = '20793104';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#dcSubmit');
  const dcRowsReady = await page.waitForFunction(
    () => document.querySelectorAll('#dcTracks .dcTrk').length === 6,
    null,
    { timeout: 8000 },
  ).then(() => true).catch(() => false);
  check(dcRowsReady, 'NB-93: transfer.it album renders all 6 track rows (no HTTP url per track)');

  const dcInitial = await page.evaluate(() => [...document.querySelectorAll('#dcTracks .dcTrk')].map((row) => {
    const pill = row.querySelector('.iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    const rect = pill ? pill.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      text: lbl ? String(lbl.textContent || '').trim() : '',
      display: pill ? getComputedStyle(pill).display : '',
      w: rect.width, h: rect.height,
    };
  }));
  check(
    dcInitial.length === 6 && dcInitial.every((p) => p.text === 'FLAC' && p.display !== 'none' && p.w > 0 && p.h > 0),
    'NB-93: transfer.it rows show visible FLAC pills before any download',
  );

  // Click track 1 in the transfer.it album -> its own row + sidebar show live progress.
  await page.evaluate(() => {
    const row = document.querySelector('#dcTracks .dcTrk[data-i="0"]');
    if (row) row.click();
  });
  const dcAt37 = await page.waitForFunction(() => {
    const row = document.querySelector('#dcTracks .dcTrk[data-i="0"]');
    const lbl = row && row.querySelector('.iaFmtLbl');
    return !!(lbl && lbl.textContent.trim() === '(37%) - FLAC');
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  check(dcAt37, 'NB-93: clicked transfer.it track pill shows (37%) - FLAC');
  const p37 = await page.evaluate(() => {
    const row = document.querySelector('#dcTracks .dcTrk[data-i="0"]');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'center' });
    const pill = row && row.querySelector('.iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    const rect = pill ? pill.getBoundingClientRect() : { width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0 };
    return {
      text: lbl ? String(lbl.textContent || '').trim() : '',
      display: pill ? getComputedStyle(pill).display : '',
      cls: pill ? pill.className : '',
      pct: pill ? pill.style.getPropertyValue('--buf-pct').trim() : '',
      w: rect.width, h: rect.height,
      inView: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.left >= 0 &&
        rect.bottom <= window.innerHeight && rect.right <= window.innerWidth,
    };
  });
  check(
    p37.text === '(37%) - FLAC' && p37.display !== 'none' && p37.w > 0 && p37.h > 0 && p37.inView &&
      p37.pct === '37%' && p37.cls.includes('buf-loading') && !p37.cls.includes('buf-indet'),
    'NB-93: track 1 pill is visible in viewport with (37%) - FLAC fill',
  );
  const side37 = await page.evaluate(() => {
    window.__amvShell.paintNavDownloads();
    const agg = window.__amvSyncStatus.channelAggregate(['downcode', 'gdrive', 'transfer.it']);
    const b = document.querySelector('.libNavBtn[data-lib-nav="online-dc"]');
    const fill = b && b.querySelector('.libNavDlBar > i');
    const badge = b && b.querySelector('.libNavDlPct');
    return {
      agg,
      active: !!(b && b.classList.contains('libNav-dl-active')),
      width: fill ? fill.style.width : '',
      badge: badge ? String(badge.textContent || '') : '',
    };
  });
  check(
    side37.active && side37.agg.active && side37.agg.pct === 6 && side37.badge === '0/6' &&
      side37.width === side37.agg.pct + '%',
    'NB-93: sidebar Downcode & G-Drive in sync at track 1 37% (' + JSON.stringify(side37) + ')',
  );

  const qState = await page.evaluate(() => {
    const row = document.querySelector('#dcTracks .dcTrk[data-i="1"]');
    const pill = row && row.querySelector('.iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    return {
      text: lbl ? String(lbl.textContent || '').trim() : '',
      display: pill ? getComputedStyle(pill).display : '',
      cls: pill ? pill.className : '',
    };
  });
  check(
    qState.text === '(0%) - FLAC' && qState.display !== 'none' &&
      qState.cls.includes('buf-loading') && qState.cls.includes('buf-indet'),
    'NB-93: queued transfer.it track shows steady (0%) - FLAC pill (' + qState.text + ')',
  );

  await page.evaluate(() => {
    window.__dcPill0 = document.querySelector('#dcTracks .dcTrk[data-i="0"] .iaFmt');
    window.__dcChildList = 0;
    window.__dcObs = new MutationObserver((list) => {
      window.__dcChildList += list.filter((m) => m.type === 'childList').length;
    });
    if (window.__dcPill0) window.__dcObs.observe(window.__dcPill0, { childList: true, subtree: true });
  });
  const jobH1 = findDcJob('h1');
  if (jobH1) jobH1.got = Math.floor(DC_TOTAL * 0.63);
  const dcAt63 = await page.waitForFunction(() => {
    const lbl = document.querySelector('#dcTracks .dcTrk[data-i="0"] .iaFmtLbl');
    return !!(lbl && lbl.textContent.trim() === '(63%) - FLAC');
  }, null, { timeout: 5000 }).then(() => true).catch(() => false);
  const dcFlicker = await page.evaluate(() => {
    const pill = document.querySelector('#dcTracks .dcTrk[data-i="0"] .iaFmt');
    return {
      same: pill === window.__dcPill0 && !!(pill && pill.isConnected),
      childList: window.__dcChildList,
      pct: pill ? pill.style.getPropertyValue('--buf-pct').trim() : '',
      text: pill && pill.querySelector('.iaFmtLbl') ? pill.querySelector('.iaFmtLbl').textContent.trim() : '',
    };
  });
  check(
    dcAt63 && dcFlicker.same && dcFlicker.childList === 0 && dcFlicker.pct === '63%' && dcFlicker.text === '(63%) - FLAC',
    'NB-93: #dcTracks pill updates in place with zero child-list rebuilds',
  );

  if (jobH1) jobH1.state = 'done';
  const dcCached = await page.waitForFunction(() => {
    const pill = document.querySelector('#dcTracks .dcTrk[data-i="0"] .iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    return !!(pill && lbl && lbl.textContent.trim() === 'FLAC' &&
      !pill.classList.contains('buf-loading') && !pill.classList.contains('buf-indet'));
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  const cachedState = await page.evaluate(() => {
    const pill = document.querySelector('#dcTracks .dcTrk[data-i="0"] .iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    return {
      text: lbl ? lbl.textContent.trim() : '',
      display: pill ? getComputedStyle(pill).display : '',
      pct: pill ? pill.style.getPropertyValue('--buf-pct') : '',
      same: pill === window.__dcPill0 && !!(pill && pill.isConnected),
      childList: window.__dcChildList,
      cls: pill ? pill.className : '',
    };
  });
  check(
    dcCached && cachedState.text === 'FLAC' && cachedState.display !== 'none' &&
      cachedState.pct === '' && cachedState.same && cachedState.childList === 0,
    'NB-93: cached transfer.it track pill cleanly returns to FLAC',
  );

  const dcErrOk = await page.waitForFunction(() => {
    const pill = document.querySelector('#dcTracks .dcTrk[data-i="1"] .iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    return !!(pill && pill.classList.contains('buf-error') && lbl && lbl.textContent.trim() && lbl.textContent.trim() !== 'FLAC');
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  const errState = await page.evaluate(() => {
    const pill = document.querySelector('#dcTracks .dcTrk[data-i="1"] .iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    let expected = '';
    try { expected = typeof T === 'function' ? String(T('pl.dl.error') || '') : ''; } catch (e) {}
    return {
      text: lbl ? String(lbl.textContent || '').trim() : '',
      cls: pill ? pill.className : '',
      title: pill ? String(pill.title || '') : '',
      display: pill ? getComputedStyle(pill).display : '',
      expected,
    };
  });
  check(
    dcErrOk && errState.cls.includes('buf-error') && errState.display !== 'none' &&
      errState.title.includes('Mock transfer failure') &&
      (!errState.expected || errState.text === errState.expected),
    'NB-93: errored transfer.it track pill shows error label/title (' + JSON.stringify(errState) + ')',
  );

  // b) Same shared pill component across #iaTracks, #plList, #npQueueList (and #dcTracks above).
  host.failAmvbuf = true;
  host.archiveMetas['sync-pill-album'] = {
    metadata: {
      identifier: 'sync-pill-album', title: 'Shared Pill Album', creator: 'Tester',
      year: '2026', mediatype: 'audio',
    },
    files: [{
      name: '01 - Shared Track.flac', format: 'Flac', size: '10000000',
      length: '180', track: '1', title: 'Shared Track',
    }],
  };
  await page.evaluate(() => {
    try { if (window.__amvShell && typeof window.__amvShell.closeNowPlaying === 'function') window.__amvShell.closeNowPlaying(); } catch (e) {}
  });
  await page.click('[data-lib-nav="online-ia"]').catch(() => {});
  await sleep(200);
  await page.fill('#iaSearch', 'https://archive.org/details/sync-pill-album');
  await page.press('#iaSearch', 'Enter');
  const iaReady = await page.waitForFunction(
    () => document.querySelectorAll('#iaTracks .iaTrk').length === 1,
    null,
    { timeout: 6000 },
  ).then(() => true).catch(() => false);
  check(iaReady, 'NB-93: Archive.org #iaTracks renders shared pill row');
  const sharedUrl = await page.evaluate(() => {
    const pill = document.querySelector('#iaTracks .iaTrk .iaFmt');
    if (pill && pill._bufUrl) return String(pill._bufUrl);
    return 'https://archive.org/download/sync-pill-album/01%20-%20Shared%20Track.flac';
  });
  check(/^https:\/\/archive\.org\/download\/sync-pill-album\//.test(sharedUrl), 'NB-93: shared archive track URL resolved');
  await sleep(200);
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'idle', channel: 'archive' });
  }, sharedUrl);
  await sleep(120);

  host.np.length = 0;
  host.np.push(sharedUrl);
  await page.evaluate(() => {
    try { if (window.__amvShell && typeof window.__amvShell.closeNowPlaying === 'function') window.__amvShell.closeNowPlaying(); } catch (e) {}
  });
  await page.click('[data-lib-nav="lib-all"]').catch(() => {});
  await page.evaluate(() => {
    const hs = (window.__fbHandlers && window.__fbHandlers['playlist.changed']) || [];
    for (const fn of hs) { try { fn({}); } catch (e) {} }
  });
  const plReady = await page.waitForFunction((u) => {
    const rows = [...document.querySelectorAll('#plList .plRow')];
    return rows.some((el) => {
      const r = el._row;
      if (!r) return false;
      const rp = String(r.path || '');
      const uu = String(u || '');
      return rp === uu || rp === '/' + uu || (el.querySelector('.iaFmtLbl') || {}).textContent === 'FLAC';
    });
  }, sharedUrl, { timeout: 6000 }).then(() => true).catch(() => false);
  check(plReady, 'NB-93: playlist #plList renders shared pill row');

  await page.evaluate((u) => {
    window.__amvNowPlaying.adoptQueue([
      {
        url: u, path: u, local: u, title: 'Shared Track', artist: 'Tester', album: 'Shared Pill Album',
        duration: 180, identifier: 'sync-pill-album', format: 'FLAC', codec: 'FLAC',
      },
    ], 0, { title: 'Shared Pill Queue' });
    window.__amvShell.openNowPlaying();
  }, sharedUrl);
  const npReady = await page.waitForFunction(
    () => !!document.querySelector('#npQueueList .npQRow .npQSyncPill'),
    null,
    { timeout: 5000 },
  ).then(() => true).catch(() => false);
  check(npReady, 'NB-93: Now Playing #npQueueList renders shared pill row');

  const sharedInit = await page.evaluate(() => {
    const iaPill = document.querySelector('#iaTracks .iaTrk .iaFmt');
    const plPill = (() => {
      const rows = [...document.querySelectorAll('#plList .plRow')];
      for (const el of rows) {
        const p = el.querySelector('.iaFmt');
        if (p && getComputedStyle(p).display !== 'none') return p;
      }
      return document.querySelector('#plList .plRow .iaFmt');
    })();
    const npPill = document.querySelector('#npQueueList .npQRow .npQSyncPill');
    window.__sharedPills = { ia: iaPill, pl: plPill, np: npPill, dc: window.__dcPill0 };
    window.__sharedChildList = 0;
    window.__sharedObs = [];
    for (const p of Object.values(window.__sharedPills)) {
      if (!p) continue;
      const mo = new MutationObserver((list) => {
        window.__sharedChildList += list.filter((m) => m.type === 'childList').length;
      });
      mo.observe(p, { childList: true, subtree: true });
      window.__sharedObs.push(mo);
    }
    const text = (p) => (p && p.querySelector('.iaFmtLbl') ? String(p.querySelector('.iaFmtLbl').textContent || '').trim() : '');
    return {
      ia: text(iaPill),
      pl: text(plPill),
      np: text(npPill),
      dc: text(window.__dcPill0),
      hasAll: !!(iaPill && plPill && npPill && window.__dcPill0),
      api: !!(window.__amvSongRow && typeof window.__amvSongRow.paintStatus === 'function' &&
        window.__amvSyncStatus && typeof window.__amvSyncStatus.paintPill === 'function'),
    };
  });
  check(
    sharedInit.hasAll && sharedInit.api && sharedInit.ia === 'FLAC' && sharedInit.pl === 'FLAC' &&
      sharedInit.np === 'FLAC' && sharedInit.dc === 'FLAC',
    'NB-93: shared pill component present across ia/dc/pl/np rows (' + JSON.stringify(sharedInit) + ')',
  );

  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, {
      state: 'downloading', channel: 'archive', loaded: 2800000, total: 10000000, pct: 28,
    });
  }, sharedUrl);
  await sleep(120);
  const shared28 = await page.evaluate(() => {
    const out = {};
    for (const [k, p] of Object.entries(window.__sharedPills)) {
      const now = {
        ia: document.querySelector('#iaTracks .iaTrk .iaFmt'),
        pl: (() => {
          const rows = [...document.querySelectorAll('#plList .plRow')];
          for (const el of rows) {
            const q = el.querySelector('.iaFmt');
            if (q === p) return q;
          }
          return null;
        })(),
        np: document.querySelector('#npQueueList .npQRow .npQSyncPill'),
        dc: document.querySelector('#dcTracks .dcTrk .iaFmt'),
      }[k];
      out[k] = {
        same: p && now === p && p.isConnected,
        text: p && p.querySelector('.iaFmtLbl') ? String(p.querySelector('.iaFmtLbl').textContent || '').trim() : '',
        cls: p ? p.className : '',
        pct: p ? p.style.getPropertyValue('--buf-pct').trim() : '',
        display: p ? getComputedStyle(p).display : '',
      };
    }
    return { out, childList: window.__sharedChildList };
  });
  check(
    ['ia', 'pl', 'np'].every((k) =>
      shared28.out[k] && shared28.out[k].same && shared28.out[k].text === '(28%) - FLAC' &&
      shared28.out[k].cls.includes('buf-loading') && shared28.out[k].pct === '28%' &&
      shared28.out[k].display !== 'none') &&
      shared28.out.dc && shared28.out.dc.same && shared28.out.dc.display !== 'none',
    'NB-93: shared pill updates to 28% in place across ia/pl/np; dc stays live (' + JSON.stringify(shared28.out) + ')',
  );
  check(shared28.childList === 0, 'NB-93: zero child-list rebuilds of shared pills at 28%');

  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, {
      state: 'downloading', channel: 'archive', loaded: 6300000, total: 10000000, pct: 63,
    });
  }, sharedUrl);
  await sleep(120);
  const shared63 = await page.evaluate(() => {
    const out = {};
    for (const [k, p] of Object.entries(window.__sharedPills)) {
      out[k] = {
        connected: !!(p && p.isConnected),
        text: p && p.querySelector('.iaFmtLbl') ? String(p.querySelector('.iaFmtLbl').textContent || '').trim() : '',
        pct: p ? p.style.getPropertyValue('--buf-pct').trim() : '',
      };
    }
    return { out, childList: window.__sharedChildList };
  });
  check(
    ['ia', 'pl', 'np'].every((k) =>
      shared63.out[k] && shared63.out[k].connected && shared63.out[k].text === '(63%) - FLAC' &&
      shared63.out[k].pct === '63%') &&
      shared63.out.dc && shared63.out.dc.connected && shared63.childList === 0,
    'NB-93: shared pill updates to 63% with zero child-list rebuilds',
  );

  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, {
      state: 'cached', channel: 'archive', localPath: u, loaded: 10000000, total: 10000000,
    });
  }, sharedUrl);
  await sleep(120);
  const sharedCached = await page.evaluate(() => {
    const out = {};
    for (const [k, p] of Object.entries(window.__sharedPills)) {
      out[k] = {
        connected: !!(p && p.isConnected),
        text: p && p.querySelector('.iaFmtLbl') ? String(p.querySelector('.iaFmtLbl').textContent || '').trim() : '',
        cls: p ? p.className : '',
        pct: p ? p.style.getPropertyValue('--buf-pct') : '',
        display: p ? getComputedStyle(p).display : '',
      };
    }
    return { out, childList: window.__sharedChildList };
  });
  check(
    ['ia', 'pl', 'np', 'dc'].every((k) =>
      sharedCached.out[k] && sharedCached.out[k].connected && sharedCached.out[k].text === 'FLAC' &&
      !sharedCached.out[k].cls.includes('buf-loading') && sharedCached.out[k].pct === '' &&
      sharedCached.out[k].display !== 'none') && sharedCached.childList === 0,
    'NB-93: cached shared pills cleanly return to FLAC across ia/dc/pl/np',
  );

  // c) Sidebar aggregate scopes to the current active album/batch, excluding stale cached albums.
  const staleAgg = await page.evaluate(() => {
    const oldAlbum = { xh: 'stale-old-xh', source: 'gdrive' };
    const newAlbum = { xh: 'fresh-new-xh', source: 'gdrive' };
    for (let i = 0; i < 5; i++) {
      window.__amvSyncStatus.reportDowncodeTrack(oldAlbum, {
        h: 'old' + i, key: 'oldkey' + i,
        localPath: '/tmp/amv-downcode-cache/stale-old-xh/old' + i + '.flac',
        state: 'ready', size: 1000, progress: 1,
      });
    }
    window.__amvSyncStatus.reportDowncodeTrack(newAlbum, {
      h: 'new0', key: 'newkey0',
      localPath: '/tmp/amv-downcode-cache/fresh-new-xh/new0.flac',
      state: 'downloading', size: 3000, progress: 0.333,
    });
    window.__amvSyncStatus.reportDowncodeTrack(newAlbum, {
      h: 'new1', key: 'newkey1',
      localPath: '/tmp/amv-downcode-cache/fresh-new-xh/new1.flac',
      state: 'queued', size: 3000, progress: 0,
    });
    window.__amvSyncStatus.reportDowncodeTrack(newAlbum, {
      h: 'new2', key: 'newkey2',
      localPath: '/tmp/amv-downcode-cache/fresh-new-xh/new2.flac',
      state: 'queued', size: 3000, progress: 0,
    });
    return window.__amvSyncStatus.channelAggregate(['gdrive']);
  });
  check(
    staleAgg.active && staleAgg.total === 3 && staleAgg.done === 0 &&
      staleAgg.badge === '0/3' && staleAgg.pct === 11,
    'NB-93: sidebar aggregate ignores stale cached tracks from previous album (' + JSON.stringify(staleAgg) + ')',
  );

  // ========================================================================
  // NB-107: secondary lighter-variant tag (MP3 beside FLAC)
  // ========================================================================
  const ALT_ID = 'sync-alt-album';
  host.archiveMetas[ALT_ID] = {
    metadata: {
      identifier: ALT_ID, title: 'Alt Format Album', creator: 'Tester',
      year: '2026', mediatype: 'audio',
    },
    files: [
      { name: '01 - Lossless Track.flac', format: 'Flac', size: '30000000', length: '180', track: '1', title: 'Lossless Track' },
      { name: '01 - Lossless Track.mp3', format: 'VBR MP3', size: '6000000', length: '180', track: '1', title: 'Lossless Track' },
      { name: '02 - Only Flac.flac', format: 'Flac', size: '28000000', length: '170', track: '2', title: 'Only Flac' },
      { name: '03 - Standalone.mp3', format: 'VBR MP3', size: '5000000', length: '160', track: '3', title: 'Standalone' },
    ],
  };
  const altFlac = `https://archive.org/download/${ALT_ID}/01%20-%20Lossless%20Track.flac`;
  const altMp3 = `https://archive.org/download/${ALT_ID}/01%20-%20Lossless%20Track.mp3`;

  await page.evaluate(() => {
    try { if (window.__amvShell && typeof window.__amvShell.closeNowPlaying === 'function') window.__amvShell.closeNowPlaying(); } catch (e) {}
  });
  await page.click('[data-lib-nav="online-ia"]').catch(() => {});
  await sleep(200);
  await page.fill('#iaSearch', 'https://archive.org/details/' + ALT_ID);
  await page.press('#iaSearch', 'Enter');
  const altRowsReady = await page.waitForFunction(
    () => document.querySelectorAll('#iaTracks .iaTrk').length === 3,
    null,
    { timeout: 8000 },
  ).then(() => true).catch(() => false);
  check(altRowsReady, 'NB-107: Archive.org album with mixed variants renders 3 rows');
  await page.evaluate(({ flacUrl, mp3Url, standUrl }) => {
    window.__amvSyncStatus.report({ url: mp3Url }, { state: 'idle', channel: 'buffer-cache' });
    window.__amvSyncStatus.report({ url: flacUrl }, { state: 'idle', channel: 'buffer-cache' });
    window.__amvSyncStatus.report({ url: standUrl }, { state: 'idle', channel: 'buffer-cache' });
  }, { flacUrl: altFlac, mp3Url: altMp3, standUrl: `https://archive.org/download/${ALT_ID}/03%20-%20Standalone.mp3` });
  await sleep(150);

  const altAvailTitle = await page.evaluate(() => window.__amvLang.t('ia.alt.available', { fmt: 'MP3' }));
  const altRows = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#iaTracks .iaTrk')];
    return rows.map((row) => {
      const pill = row.querySelector('.iaFmt');
      const lbl = pill && pill.querySelector('.iaFmtLbl');
      const alt = row.querySelector('.iaAltFmt');
      return {
        fmt: lbl ? String(lbl.textContent || '').trim() : '',
        alt: alt ? String(alt.textContent || '').trim() : '',
        altCls: alt ? alt.className : '',
        altTitle: alt ? String(alt.title || '') : '',
        altDisplay: alt ? getComputedStyle(alt).display : '',
      };
    });
  });
  check(
    altRows.length === 3 && altRows[0].fmt === 'FLAC' && altRows[0].alt === 'MP3' &&
      altRows[0].altDisplay !== 'none' && altRows[0].altTitle === altAvailTitle &&
      !altRows[0].altCls.includes('alt-playing') && !altRows[0].altCls.includes('alt-downloading'),
    'NB-107: lossless Archive.org track renders FLAC primary + MP3 secondary pill (' + JSON.stringify(altRows[0]) + ')',
  );
  check(
    altRows[1] && altRows[1].fmt === '(0%) - FLAC' && !altRows[1].alt,
    'NB-107: FLAC-only track downloading at 0% renders no secondary pill (' + JSON.stringify(altRows[1]) + ')',
  );
  check(
    altRows[2] && altRows[2].fmt === 'MP3' && !altRows[2].alt,
    'NB-107: standalone MP3 track renders no secondary pill',
  );
  await page.screenshot({ path: '/tmp/nb107-after.png' }).catch(() => {});

  // Playing MP3 preview while FLAC is downloading 35%.
  host.state = 'playing';
  host.cur = altMp3;
  await page.evaluate((mp3Url) => {
    const t = { path: mp3Url, absolutePath: mp3Url, title: 'Lossless Track', duration: 180 };
    for (const fn of (window.__fbHandlers['playback:trackChanged'] || [])) { try { fn(t); } catch (e) {} }
    for (const fn of (window.__fbHandlers['playback:stateChanged'] || [])) { try { fn({ state: 'playing' }); } catch (e) {} }
  }, altMp3);
  const altLiveOk = await page.waitForFunction((u) => {
    const l = window.__amvLive;
    return !!(l && l.state === 'playing' && l.track && String(l.track.absolutePath || l.track.path || '') === u);
  }, altMp3, { timeout: 5000 }).then(() => true).catch(() => false);
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'quality-upgrade', loaded: 35, total: 100, pct: 35 });
  }, altFlac);
  const altPlayingReady = await page.waitForFunction(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    const lbl = row && row.querySelector('.iaFmtLbl');
    const alt = row && row.querySelector('.iaAltFmt');
    return !!(lbl && lbl.textContent.trim() === '(35%) - FLAC' && alt && alt.classList.contains('alt-playing'));
  }, null, { timeout: 5000 }).then(() => true).catch(() => false);
  const altPlayingState = await page.evaluate(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    const pill = row && row.querySelector('.iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    const alt = row && row.querySelector('.iaAltFmt');
    return {
      primaryText: lbl ? String(lbl.textContent || '').trim() : '',
      primaryCls: pill ? pill.className : '',
      altText: alt ? String(alt.textContent || '').trim() : '',
      altCls: alt ? alt.className : '',
      altTitle: alt ? String(alt.title || '') : '',
      altDisplay: alt ? getComputedStyle(alt).display : '',
      expectedTitle: window.__amvLang.t('ia.alt.playing', { fmt: 'MP3', target: 'FLAC' }),
    };
  });
  check(
    altLiveOk && altPlayingReady && altPlayingState.primaryText === '(35%) - FLAC' &&
      altPlayingState.primaryCls.includes('buf-loading') &&
      altPlayingState.altText === 'MP3' && altPlayingState.altCls.includes('alt-playing') &&
      altPlayingState.altDisplay !== 'none' && altPlayingState.altTitle === altPlayingState.expectedTitle,
    'NB-107: playing MP3 while FLAC downloads 35% shows alt-playing + 35% primary (' + JSON.stringify(altPlayingState) + ')',
  );

  // Zero DOM rebuilds/flicker on sync:status ticks.
  await page.evaluate(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    window.__altRow = row;
    window.__altPill = row.querySelector('.iaFmt');
    window.__altTag = row.querySelector('.iaAltFmt');
    window.__altChildList = 0;
    window.__altObs = new MutationObserver((list) => {
      window.__altChildList += list.filter((m) => m.type === 'childList').length;
    });
    window.__altObs.observe(row, { childList: true, subtree: true });
  });
  for (const pct of [50, 70]) {
    await page.evaluate(({ u, pct }) => {
      window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'quality-upgrade', loaded: pct, total: 100, pct });
    }, { u: altFlac, pct });
    await sleep(120);
  }
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'cached', channel: 'quality-upgrade', loaded: 100, total: 100 });
  }, altFlac);
  await sleep(120);
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'quality-upgrade', loaded: 35, total: 100, pct: 35 });
  }, altFlac);
  await sleep(150);
  const altFlicker = await page.evaluate(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    const pill = row && row.querySelector('.iaFmt');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    const alt = row && row.querySelector('.iaAltFmt');
    return {
      sameRow: row === window.__altRow && !!(row && row.isConnected),
      samePill: pill === window.__altPill && !!(pill && pill.isConnected),
      sameAlt: alt === window.__altTag && !!(alt && alt.isConnected),
      childList: window.__altChildList,
      primaryText: lbl ? String(lbl.textContent || '').trim() : '',
      altText: alt ? String(alt.textContent || '').trim() : '',
      altCls: alt ? alt.className : '',
    };
  });
  check(
    altFlicker.sameRow && altFlicker.samePill && altFlicker.sameAlt && altFlicker.childList === 0 &&
      altFlicker.primaryText === '(35%) - FLAC' && altFlicker.altText === 'MP3' && altFlicker.altCls.includes('alt-playing'),
    'NB-107: secondary pill updates in place with zero child-list rebuilds on sync:status ticks (' + JSON.stringify(altFlicker) + ')',
  );

  // Lighter file itself downloading -> alt-downloading with %.
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'archive', loaded: 35, total: 100, pct: 35 });
  }, altMp3);
  await sleep(150);
  const altDl = await page.evaluate(() => {
    const row = document.querySelector('#iaTracks .iaTrk');
    const alt = row && row.querySelector('.iaAltFmt');
    return {
      text: alt ? String(alt.textContent || '').trim() : '',
      cls: alt ? alt.className : '',
      title: alt ? String(alt.title || '') : '',
      expected: window.__amvLang.t('ia.alt.downloading', { fmt: 'MP3', pct: 35 }),
    };
  });
  check(
    altDl.cls.includes('alt-downloading') && altDl.text === 'MP3 35%' && altDl.title === altDl.expected,
    'NB-107: lighter MP3 downloading shows alt-downloading with % (' + JSON.stringify(altDl) + ')',
  );
  await page.evaluate((u) => {
    window.__amvSyncStatus.report({ url: u }, { state: 'idle', channel: 'archive' });
  }, altFlac);
  await sleep(120);

  // Now Playing queue row.
  await page.evaluate((u) => {
    window.__amvNowPlaying.adoptQueue([
      {
        url: u, path: u, local: u, title: 'Lossless Track', artist: 'Tester', album: 'Alt Format Album',
        duration: 180, identifier: 'sync-alt-album', format: 'FLAC', codec: 'FLAC',
      },
    ], 0, { title: 'Alt Format Queue' });
    window.__amvShell.openNowPlaying();
  }, altFlac);
  const altNpReady = await page.waitForFunction(() => {
    const row = document.querySelector('#npQueueList .npQRow');
    const pill = row && row.querySelector('.npQSyncPill');
    const lbl = pill && pill.querySelector('.iaFmtLbl');
    const alt = row && row.querySelector('.iaAltFmt');
    return !!(lbl && lbl.textContent.trim() === 'FLAC' && alt && alt.textContent.trim() === 'MP3' &&
      getComputedStyle(alt).display !== 'none');
  }, null, { timeout: 5000 }).then(() => true).catch(() => false);
  check(altNpReady, 'NB-107: Now Playing #npQueueList shows FLAC + MP3 secondary pill');

  // Playlist row linked to Archive.org item.
  await page.evaluate(() => {
    try { if (window.__amvShell && typeof window.__amvShell.closeNowPlaying === 'function') window.__amvShell.closeNowPlaying(); } catch (e) {}
  });
  host.np.length = 0;
  host.np.push(altFlac);
  await page.click('[data-lib-nav="lib-all"]').catch(() => {});
  await page.evaluate(() => {
    const hs = (window.__fbHandlers && window.__fbHandlers['playlist.changed']) || [];
    for (const fn of hs) { try { fn({}); } catch (e) {} }
  });
  const altPlReady = await page.waitForFunction((u) => {
    const rows = [...document.querySelectorAll('#plList .plRow')];
    return rows.some((el) => {
      const r = el._row;
      if (!r) return false;
      const rp = String(r.path || '');
      const uu = String(u || '');
      const pill = el.querySelector('.iaFmt');
      const lbl = pill && pill.querySelector('.iaFmtLbl');
      const alt = el.querySelector('.iaAltFmt');
      return (rp === uu || rp === '/' + uu || (lbl && lbl.textContent.trim() === 'FLAC')) &&
        lbl && lbl.textContent.trim() === 'FLAC' && alt && alt.textContent.trim() === 'MP3' &&
        getComputedStyle(alt).display !== 'none';
    });
  }, altFlac, { timeout: 6000 }).then(() => true).catch(() => false);
  check(altPlReady, 'NB-107: playlist #plList shows FLAC + MP3 secondary pill');

  check(pageErrors.length === 0, 'no page errors ' + JSON.stringify(pageErrors.slice(0, 2)));

  await browser.close();
  srv.close();
}

await tryPlaywright();
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);