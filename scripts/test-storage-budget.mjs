#!/usr/bin/env node
// localStorage budget: WebKit caps an origin at ~5 MB and setItem then fails silently.
// Big maps must stay compact/capped, and YouTube titles must survive via youtube/<id>/<id>.json.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const html = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m, d); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const YT = '/prof/cache/amv-music-cache/youtube';
const GB = 1024 * 1024 * 1024;

function buildSeed() {
  const groups = {}, byUrl = {};
  for (let i = 0; i < 400; i++) {
    const list = ['flac', 'mp3', 'ogg'].map((ext) => ({
      url: 'https://archive.org/download/item' + i + '/t.' + ext, name: 't.' + ext, format: ext.toUpperCase(), size: 1000 + i, bitrate: 0, source: 'original',
    }));
    const gid = 'item' + i + '|t';
    groups[gid] = list.map((v) => v.url);
    for (const v of list) byUrl[v.url] = { gid, v, list };
  }
  const iaVar = JSON.stringify({ byUrl, groups });
  const meta = {};
  for (let i = 0; i < 2500; i++) {
    meta['https://archive.org/download/album' + i + '/song.flac'] = {
      title: 'Song ' + i, artist: 'Artist', album: 'Album ' + i, coverUrl: 'https://archive.org/download/album' + i + '/cover.jpg', identifier: 'album' + i, at: 1000 + i,
    };
  }
  const buf = { byCache: {}, byUrl: {} };
  for (let i = 0; i < 1500; i++) {
    const u = 'https://archive.org/download/buf' + i + '/song.flac';
    buf.byUrl[u] = { title: 'Buf ' + i, url: u, cachedAt: 1000 + i };
    if (i < 50) {
      buf.byCache['c' + String(i).padStart(15, '0') + '.flac'] = u;
      buf.byUrl[u].cachePath = '/prof/cache/amv-music-cache/buffer/c' + String(i).padStart(15, '0') + '.flac';
    }
  }
  const side = (id, title) => JSON.stringify({ id, title, artist: 'Side Artist', duration: 201, thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=' + id, ext: 'm4a' });
  const knownPath = YT + '/knownVid001/knownVid001.m4a';
  const ytCache = { knownVid001: { id: 'knownVid001', title: 'Known Title', artist: 'Known Artist', path: knownPath, ext: 'm4a', url: 'https://www.youtube.com/watch?v=knownVid001' } };
  const files = {
    [knownPath]: { content: 'audio', size: 4096, at: 5000 },
    [YT + '/sideVid0001/sideVid0001.m4a']: { content: 'audio', size: 4096, at: 5000 },
    [YT + '/sideVid0001/sideVid0001.json']: { content: side('sideVid0001', 'Sidecar Title'), at: 5000 },
    [YT + '/orphVid0001/orphVid0001.json']: { content: side('orphVid0001', 'Orphan Title'), at: 5000 },
    [YT + '/findVid0001/findVid0001.m4a']: { content: 'audio', size: 4096, at: 5000 },
    [YT + '/bigVid00001/bigVid00001.m4a']: { content: 'audio', size: 11 * GB, at: 1 },
    [YT + '/bigVid00001/bigVid00001.json']: { content: side('bigVid00001', 'Big Title'), at: 2 },
  };
  return {
    ls: { appleMusicCD_iaVariants_v1: iaVar, 'amv.archiveMetaByUrl': JSON.stringify(meta), appleMusicCD_bufMap_v1: JSON.stringify(buf), 'amv.ytCache.v1': JSON.stringify(ytCache) },
    files,
    iaVarLen: iaVar.length,
  };
}

function mockInit(seed) {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  if (!localStorage.getItem('test.seeded')) {
    localStorage.setItem('test.seeded', '1');
    for (const [k, v] of Object.entries(seed.ls)) localStorage.setItem(k, v);
  }
  const fs = new Map(Object.entries(seed.files));
  window.__fs = fs;
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const isDir = (p) => /\/amv-music-cache(\/(buffer|downcode|youtube))?$/.test(p) || [...fs.keys()].some((k) => k.startsWith(p + '/'));
  window.fb2k = {
    async invoke(m, p = {}) {
      const path = norm(p.path);
      const done = { success: true };
      if (m === 'file.getInfo') {
        if (path === '%profile%') return { success: true, exists: true, isFile: false, isDirectory: true, path: '/prof' };
        const f = fs.get(path);
        if (f) return { success: true, exists: true, isFile: true, size: f.size != null ? f.size : f.content.length, modified: f.at || 1, path };
        if (isDir(path)) return { success: true, exists: true, isFile: false, isDirectory: true, path };
        return { success: true, exists: false };
      }
      if (m === 'file.exists') return { success: true, exists: fs.has(path) || isDir(path) };
      if (m === 'file.read') { const f = fs.get(path); return f ? { success: true, content: f.content } : { success: false }; }
      if (m === 'file.write') { fs.set(path, { content: String(p.content || ''), at: Date.now() }); return done; }
      if (m === 'file.delete') { fs.delete(path); return done; }
      if (m === 'file.list') {
        const files = new Set(), dirs = new Set();
        for (const k of fs.keys()) {
          if (!k.startsWith(path + '/')) continue;
          const rest = k.slice(path.length + 1).split('/');
          (rest.length > 1 ? dirs : files).add(rest[0]);
        }
        return { success: true, files: [...files], directories: [...dirs] };
      }
      if (m === 'playback.getState') return { success: true, state: 'stopped' };
      if (m === 'playback.getCurrentTrack') return { success: true, found: false };
      if (m === 'playlist.getAll') return { success: true, playlists: [] };
      if (m === 'playlist.getTracks') return { success: true, tracks: [], total: 0 };
      if (m === 'titleformat.eval') return { success: true, result: '' };
      if (m === 'shell.spawn') return { success: false, error: 'no python in test' };
      return done;
    },
    on() {},
  };
}

const srv = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(html); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + srv.address().port + '/';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, headless: true });
const errors = [];
const seed = buildSeed();

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(mockInit, seed);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__amvYouTube && window.__amvUpg && window.__amvMusicCache);
  await page.evaluate(() => window.__amvMusicCache.ready());
  await page.waitForFunction(() => !!window.__amvYouTube.cacheEntry('sideVid0001'), null, { timeout: 5000 }).catch(() => {});
  await sleep(1200);

  const st = await page.evaluate(() => {
    const iaRaw = localStorage.getItem('appleMusicCD_iaVariants_v1') || '';
    const meta = JSON.parse(localStorage.getItem('amv.archiveMetaByUrl') || '{}');
    const buf = JSON.parse(localStorage.getItem('appleMusicCD_bufMap_v1') || '{}');
    const plan = window.__amvUpg.plan('https://archive.org/download/item399/t.mp3');
    return {
      iaLen: iaRaw.length,
      iaHasByUrl: /"byUrl"/.test(iaRaw),
      planList: plan && plan.list ? plan.list.map((v) => v.name) : null,
      metaCount: Object.keys(meta).length,
      metaNewest: !!meta['https://archive.org/download/album2499/song.flac'],
      metaOldest: !!meta['https://archive.org/download/album0/song.flac'],
      bufCount: Object.keys(buf.byUrl || {}).length,
      bufCachedKept: Object.values(buf.byCache || {}).every((u) => buf.byUrl[u]),
      bufNewest: !!(buf.byUrl || {})['https://archive.org/download/buf1499/song.flac'],
    };
  });
  ok(!st.iaHasByUrl && st.iaLen < seed.iaVarLen * 0.4, 'iaVariants: stored compactly (groups only, no repeated per-URL lists)', { len: st.iaLen, was: seed.iaVarLen });
  ok(st.planList && st.planList.length === 3, 'iaVariants: quality plan still resolves every variant after compacting', st.planList);
  ok(st.metaCount <= 1800 && st.metaNewest && !st.metaOldest, 'archiveMetaByUrl: capped to newest entries', st);
  ok(st.bufCount <= 1000 && st.bufNewest, 'bufMap.byUrl: capped to newest entries', st);
  ok(st.bufCachedKept, 'bufMap.byUrl: entries of still-cached buffer files are never pruned', st);

  const yt = await page.evaluate((root) => {
    const e = window.__amvYouTube.cacheEntry('sideVid0001');
    const d = window.__amvTrackDisplay ? window.__amvTrackDisplay(root + '/sideVid0001/sideVid0001.m4a', 'sideVid0001', '', '') : null;
    return {
      entry: e && { title: e.title, artist: e.artist, path: e.path, ext: e.ext },
      display: d && { title: d.title, artist: d.artist },
      orphan: !!window.__amvYouTube.cacheEntry('orphVid0001'),
    };
  }, YT);
  ok(yt.entry && yt.entry.title === 'Sidecar Title' && yt.entry.artist === 'Side Artist' && yt.entry.path === YT + '/sideVid0001/sideVid0001.m4a', 'youtube sidecar: cache entry restored from <id>.json when localStorage lost it', yt.entry);
  ok(yt.display && yt.display.title === 'Sidecar Title', 'youtube sidecar: player bar title resolves from restored entry', yt.display);
  ok(!yt.orphan, 'youtube sidecar: sidecar without its audio file is ignored', yt);
  // bufHash can yield a negative hex chunk, so stream ids may contain '-' (e.g. yt759d7cdd-7b9c0)
  const streamDisp = await page.evaluate(() => {
    const d = window.__amvTrackDisplay('http://127.0.0.1:43821/stream/yt759d7cdd-7b9c0/knownVid001.m4a', 'knownVid001', 'yt759d7cdd-7b9c0', '');
    return d && { title: d.title, artist: d.artist };
  });
  ok(streamDisp && streamDisp.title === 'Known Title' && streamDisp.artist === 'Known Artist', 'youtube stream: proxy URL whose stream id contains "-" resolves title/artist', streamDisp);

  await page.evaluate(() => window.__amvYouTube.findCached({ id: 'findVid0001', title: 'Found Title', artist: 'Found Artist', duration: 99 }));
  await sleep(200);
  const written = await page.evaluate((p) => { const f = window.__fs.get(p); try { return f ? JSON.parse(f.content) : null; } catch (e) { return null; } }, YT + '/findVid0001/findVid0001.json');
  const backfill = await page.evaluate((p) => { const f = window.__fs.get(p); try { return f ? JSON.parse(f.content) : null; } catch (e) { return null; } }, YT + '/knownVid001/knownVid001.json');
  ok(backfill && backfill.title === 'Known Title' && backfill.ext === 'm4a', 'youtube sidecar: boot backfills sidecars for entries cached before sidecars existed', backfill);
  ok(written && written.title === 'Found Title' && written.artist === 'Found Artist' && written.ext === 'm4a', 'youtube sidecar: caching a file writes youtube/<id>/<id>.json', written);

  const big = await page.evaluate((root) => ({
    audio: window.__fs.has(root + '/bigVid00001/bigVid00001.m4a'),
    side: window.__fs.has(root + '/bigVid00001/bigVid00001.json'),
  }), YT);
  ok(!big.audio && !big.side, 'youtube sidecar: evicting the audio file also removes its sidecar', big);

  // reload: compact iaVariants format must load back
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__amvUpg);
  const after = await page.evaluate(() => {
    const plan = window.__amvUpg.plan('https://archive.org/download/item5/t.flac');
    return plan && plan.list ? plan.list.length : 0;
  });
  ok(after === 3, 'iaVariants: compact format reloads into the variant index', after);
  ok(errors.length === 0, 'no page errors', errors.join('\n'));
  await ctx.close();
} finally {
  await browser.close();
  srv.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
