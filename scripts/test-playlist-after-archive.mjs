#!/usr/bin/env node
/**
 * Playlist ↔ Archive.org: after switching back to a playlist, mixed cached/remote IA rows
 * download with row progress and play from verified cache (no stale buf paths / NP reuse).
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname as pathDirname } from 'node:path';
import { join, dirname } from 'node:path';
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
  'function aqQueueIsPlaylist',
  'function nowPlayingInvalidate',
  'function paintPlRowBufFmt',
  'function aqMarkPlRow',
  'playlistMode && playPath',
]) {
  check(html.includes(s), 'static: ' + s);
}
check(
  readFileSync(join(__dirname, '..', 'AppleMusicCD', 'webview-ui', 'AppleMusicVinyl', 'index.html'), 'utf8') === html,
  'AppleMusicCD index.html byte-identical to webview-ui',
);
check(html.includes('async function ensureDownloadedPlaylistItems'), 'add to playlist waits for local files');
check(html.includes('items = await ensureDownloadedPlaylistItems(items)'), 'playlist add downloads before insert');
check(!/addIaAlbumToPlaylist[\s\S]{0,900}path: t\.url/.test(html), 'archive album add does not insert remote urls');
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

  const FS = '/tmp/amv-pl-arch-mockfs';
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
      const py = args.find((a) => /python/i.test(a)) || (args[0] && /python/i.test(args[0]) ? args[0] : '');
      if (py || args.includes('-S')) {
        const res = args[args.length - 1];
      if (typeof res === 'string' && res.endsWith('.chk')) {
        const rp = disk(res);
        mkdirSync(pathDirname(rp), { recursive: true });
        writeFileSync(rp, 'ok');
        return ok({ exitCode: 0 });
      }
      }
      if (args[2] === 'amvbuf') {
        const url = args[5];
        const out = disk('/tmp/amv-buffer-cache/' + args[4]);
        host.downloads.push(url);
        const part = out + '.part';
        host.parts[part] = 0;
        const grow = async () => {
          if (!host.parts[part] && host.parts[part] !== 0) return;
          const hdr = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
          const body = Buffer.alloc(600000, 0);
          writeFileSync(out, Buffer.concat([hdr, body]));
          rmSync(part, { force: true });
          delete host.parts[part];
        };
        setTimeout(grow, 400);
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
    if (method === 'playlist.removeTracks') {
      const drop = new Set((params.items || []).map(Number));
      for (let i = host.np.length - 1; i >= 0; i--) if (drop.has(i)) host.np.splice(i, 1);
      return ok();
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
  await page.waitForFunction(() => !!window.__amvNb65, null, { timeout: 20000 });

  const ID = 'pl-arch-album';
  const flac = (n) => `https://archive.org/download/${ID}/${n}.flac`;
  const mp3 = (n) => `https://archive.org/download/${ID}/${n}.mp3`;
  await page.evaluate(({ ID }) => {
    const files = [];
    for (const n of ['01-a', '02-b', '03-c']) {
      files.push({ name: n + '.flac', format: 'Flac', size: 30000000 });
      files.push({ name: n + '.mp3', format: 'VBR MP3', size: 6000000 });
    }
    window.__amvNb65.register({ id: ID, files });
  }, { ID });

  const archItems = ['01-a', '02-b', '03-c'].map((n) => ({
    url: flac(n),
    title: n,
    artist: 'A',
    album: 'PL',
    identifier: ID,
    size: 30000000,
  }));

  // Simulate Archive.org tab playback
  host.downloads.length = 0;
  host.played.length = 0;
  await page.evaluate(
    async (archItems) => {
      window.__amvNb65.setQueue(archItems, 0, 'Yiruma');
      await window.__amvQueue.play(0);
    },
    archItems,
  );
  await new Promise((r) => setTimeout(r, 800));
  const archPlayed = host.played.map((p) => p.path);
  check(archPlayed.some((p) => /^https?:\/\//.test(p)), 'archive tab: starts on direct https when uncached');

  // Switch to playlist queue (mixed cached + remote)
  const mp2 = await page.evaluate((u) => window.__amvNb65.cachePathFor(u), mp3('02-b'));
  writeFileSync(disk(mp2), Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(12000, 0)]));
  const readyMp2 = await page.evaluate(async (u) => window.__amvNb65.ready(u), mp3('02-b'));
  check(readyMp2 === true, 'seeded MP3 cache passes bufIsReady before playlist play');
  const plItems = [
    { url: flac('01-a'), title: '01-a', artist: 'A', album: 'PL', identifier: ID, size: 30000000 },
    { url: flac('02-b'), title: '02-b', artist: 'A', album: 'PL', identifier: ID, size: 30000000 },
    { url: flac('03-c'), title: '03-c', artist: 'A', album: 'PL', identifier: ID, size: 30000000 },
  ];
  host.downloads.length = 0;
  host.played.length = 0;
  const npBefore = await page.evaluate(() => window.__amvNb65.npLoaded());

  await page.evaluate(
    async (plItems) => {
      window.__amvNb65.setQueue(plItems, 1, 'Playlist');
      await window.__amvNb65.playIndex(1);
    },
    plItems,
  );
  await new Promise((r) => setTimeout(r, 3500));

  const npAfter = await page.evaluate(() => window.__amvNb65.npLoaded());
  check(npAfter.sig !== npBefore.sig || npAfter.pathsKey !== npBefore.pathsKey, 'playlist play invalidates/rebuilds Now Playing cache');

  const plPlayed = host.played.map((p) => p.path);
  check(plPlayed.some((p) => p === mp2 || p === disk(mp2) || (String(p).startsWith('/tmp/amv-buffer-cache/') && !/^https?:/i.test(p))), 'playlist row plays verified local cache (not raw https)');
  check(host.downloads.length >= 1, 'uncached playlist row triggers foreground download');
  check(!plPlayed.some((p) => /127\.0\.0\.1/.test(p)), 'no stream proxy URL in playlist playback');

  check(html.includes('function paintPlRowBufFmt') && html.includes('function ensurePlRowBufPill'), 'playlist row buf pill helpers present');

  // Switching track mid-download should not hijack the new request
  host.downloads.length = 0;
  host.played.length = 0;
  await page.evaluate(
    async (plItems) => {
      window.__amvNb65.setQueue(plItems, 2, 'Playlist');
      const p1 = window.__amvNb65.playIndex(2);
      await new Promise((r) => setTimeout(r, 50));
      const p2 = window.__amvNb65.playIndex(0);
      await Promise.all([p1, p2]);
    },
    plItems,
  );
  await new Promise((r) => setTimeout(r, 2400));
  check(host.played.length >= 1, 'track switch mid-download still completes a play');
  const last = host.played[host.played.length - 1];
  check(last && last.index === 0, 'last play targets the newly selected row index');

  check(pageErrors.length === 0, 'no page errors ' + JSON.stringify(pageErrors.slice(0, 2)));

  await browser.close();
  srv.close();
}

await tryPlaywright();
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);