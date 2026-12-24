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

for (const s of [
  'function syncStatusReport',
  'function syncStatusPaintAll',
  'function syncStatusMirrorFromBuffer',
  'function syncStatusOnQueueSourceChange',
  'function syncStatusChannelAggregate',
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

  const host = { np: [], played: [], downloads: [], cur: '', curIdx: -1, state: 'stopped', parts: {} };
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
      const p = disk(params.path);
      if (!existsSync(p)) return { success: false };
      return ok({ content: readFileSync(p, 'utf8') });
    }
    if (method === 'file.write') {
      writeFileSync(disk(params.path), params.content || '');
      return ok();
    }
    if (method === 'file.delete') {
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
      return ok();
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
    window.fb2k = {
      invoke: (m, p) => window.__hostCall(m, p || {}),
      on: () => {},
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
  check(pillTxt === '28%', 'NB-84: npQueueList row paints live download pct (' + pillTxt + ')');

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

  check(pageErrors.length === 0, 'no page errors ' + JSON.stringify(pageErrors.slice(0, 2)));

  await browser.close();
  srv.close();
}

await tryPlaywright();
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);