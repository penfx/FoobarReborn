#!/usr/bin/env node
// NB-124 benchmark: baseline (a05f08c) vs current built skin.
// Measures CDP Performance metrics over a fixed window in idle / paused / playing / hidden states.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const ROOT = new URL('..', import.meta.url).pathname;
const BASE_COMMIT = 'a05f08c';
const secondsArg = process.argv.find((a) => a.startsWith('--seconds='));
const WINDOW_MS = secondsArg ? Math.max(1, Number(secondsArg.split('=')[1]) || 10) * 1000 : 10000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const oldHtml = execFileSync('git', ['show', `${BASE_COMMIT}:webview-ui/AppleMusicVinyl/index.html`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
const newHtml = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url));

function pcmBase64(amp) {
  const frames = 2205, ch = 2;
  const a = new Float32Array(frames * ch);
  for (let i = 0; i < frames; i++) {
    const s = Math.sin((2 * Math.PI * 440 * i) / 44100) * amp;
    a[i * ch] = s;
    a[i * ch + 1] = s * 0.92;
  }
  return Buffer.from(a.buffer).toString('base64');
}
const audioFrames = [0.12, 0.55, 0.28, 0.82].map(pcmBase64);

function mockInit({ frames }) {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (i) => ({ path: '/m/t' + i + '.flac', absolutePath: '/m/t' + i + '.flac', subsong: 0, title: 'Benchmark Track ' + i, artist: 'Benchmark Artist', album: 'Benchmark Album', duration: 200 });
  const tracks = [mk(0), mk(1), mk(2)];
  const L = {};
  const M = { st: 'stopped', cur: 0 };
  const fire = (ev, a) => (L[ev] || []).forEach((f) => f(a));
  let feedTimer = 0, fi = 0;
  function startFeed() {
    if (feedTimer) return;
    feedTimer = setInterval(() => {
      fire('__gfstream', { data: frames[fi++ % frames.length], channels: 2, sampleRate: 44100 });
    }, 50);
  }
  function stopFeed() { if (feedTimer) { clearInterval(feedTimer); feedTimer = 0; } fi = 0; }
  window.__m = M;
  window.__fire = fire;
  window.__benchSet = (st) => {
    M.st = st;
    M.cur = 0;
    if (st === 'playing') startFeed(); else stopFeed();
    if (st === 'stopped') fire('playback:stopped', { reason: 'bench' });
    else if (st === 'paused') fire('playback:paused', {});
    else fire('playback:stateChanged', {});
  };
  window.__setHidden = (hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.fb2k = {
    async invoke(m, p = {}) {
      const done = { success: true };
      if (m === 'playback.getState') return { success: true, state: M.st };
      if (m === 'playback.getCurrentTrack') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, track: tracks[M.cur] };
      if (m === 'playback.getCurrentTrackIndex') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, playlistGuid: 'g1', index: M.cur };
      if (m === 'playback.getPosition') return { success: true, position: M.st === 'stopped' ? 0 : 60, duration: 200 };
      if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (m === 'playback.getPlaybackOrder') return { success: true, orderName: 'default', orderIndex: 0 };
      if (m === 'playlist.getAll') return { success: true, playlists: [{ guid: 'g1', name: 'Main', trackCount: tracks.length }] };
      if (m === 'playlist.getActive') return { success: true, guid: 'g1' };
      if (m === 'playlist.getTracks') return { success: true, tracks: tracks.slice(p.start || 0), total: tracks.length };
      if (m === 'playlist.getPlaying') return { success: true, guid: 'g1', index: M.cur };
      if (m === 'titleformat.eval') return { success: true, result: '' };
      if (m === 'file.getInfo') return { success: true, exists: true, size: 1000 };
      if (m === 'file.exists') return { success: true, exists: true };
      if (m === 'file.write') return done;
      return done;
    },
    on(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
  };
}

const srv = createServer((q, r) => {
  const u = q.url || '';
  if (u.startsWith('/~art/track')) {
    r.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    r.end('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4ed8"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs><rect width="256" height="256" fill="url(#g)"/></svg>');
    return;
  }
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  r.end(u.startsWith('/old') ? oldHtml : newHtml);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const baseUrl = 'http://127.0.0.1:' + srv.address().port;

async function getMetrics(client) {
  const { metrics } = await client.send('Performance.getMetrics');
  const o = {};
  for (const m of metrics) o[m.name] = m.value;
  return o;
}

async function runVersion(browser, label, route) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(mockInit, { frames: audioFrames });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(baseUrl + route, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvLive), null, { timeout: 30000 });
  await sleep(1500);

  const client = await ctx.newCDPSession(page);
  await client.send('Performance.enable');
  let layerCount = null;
  try {
    await client.send('LayerTree.enable');
    client.on('LayerTree.layerTreeDidChange', (e) => { if (e.layers) layerCount = e.layers.length; });
  } catch (e) {}
  await sleep(300);

  const states = {};
  async function measure(name, setup) {
    await setup();
    await sleep(1000);
    const s = {};
    const m0 = await getMetrics(client);
    const t0 = Date.now();
    await sleep(WINDOW_MS);
    const m1 = await getMetrics(client);
    const elapsed = Date.now() - t0;
    const d = (k) => (m1[k] || 0) - (m0[k] || 0);
    s.windowMs = elapsed;
    s.TaskDurationMs = +(d('TaskDuration') * 1000).toFixed(2);
    s.ScriptDurationMs = +(d('ScriptDuration') * 1000).toFixed(2);
    s.LayoutDurationMs = +(d('LayoutDuration') * 1000).toFixed(2);
    s.RecalcStyleDurationMs = +(d('RecalcStyleDuration') * 1000).toFixed(2);
    s.LayoutCount = d('LayoutCount');
    s.RecalcStyleCount = d('RecalcStyleCount');
    s.JSHeapUsedMB_end = +((m1.JSHeapUsedSize || 0) / 1048576).toFixed(2);
    const info = await page.evaluate(() => {
      const all = [...document.querySelectorAll('*')];
      let backdrop = 0, willChange = 0;
      for (const el of all) {
        const cs = getComputedStyle(el);
        if ((cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none')) backdrop++;
        const wc = cs.willChange;
        if (wc && wc !== 'auto' && wc !== 'normal') willChange++;
      }
      const anims = document.getAnimations();
      return {
        animationsRunning: anims.filter((a) => a.playState === 'running').length,
        animationsTotal: anims.length,
        backdropFilterElements: backdrop,
        willChangeElements: willChange,
        perf: window.__amvPerf ? {
          raf: !!window.__amvPerf.frameRaf(),
          libTimer: !!window.__amvPerf.libTimer(),
          frameRuns: window.__amvPerf.frameRuns(),
          vuDraws: window.__amvPerf.vuDraws(),
        } : null,
      };
    });
    Object.assign(s, info);
    s.layerTreeLayers = layerCount;
    states[name] = s;
  }

  await measure('idle', () => page.evaluate(() => window.__benchSet('stopped')));
  await measure('paused', () => page.evaluate(() => window.__benchSet('paused')));
  await measure('playing', () => page.evaluate(() => window.__benchSet('playing')));
  await measure('playing_stage', () => page.evaluate(() => window.__amvShell.openNowPlaying()));
  await measure('hidden', () => page.evaluate(() => window.__setHidden(true)));
  await page.evaluate(() => window.__setHidden(false));
  await measure('hidden_library', async () => {
    await page.evaluate(() => { window.__amvShell.closeNowPlaying(); });
    await sleep(900);
    await page.evaluate(() => window.__setHidden(true));
  });
  await ctx.close();
  return { states, errors };
}

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, headless: true });
const baseline = await runVersion(browser, 'baseline', '/old');
const after = await runVersion(browser, 'after', '/new');
await browser.close();
srv.close();

const out = {
  generatedAt: new Date().toISOString(),
  baselineCommit: BASE_COMMIT,
  windowMs: WINDOW_MS,
  chrome: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || 'playwright-chromium',
  hiddenMethod: 'document.hidden/visibilityState override + visibilitychange event',
  baseline: baseline.states,
  after: after.states,
  errors: { baseline: baseline.errors, after: after.errors },
};
writeFileSync(new URL('../.nb124-bench.json', import.meta.url), JSON.stringify(out, null, 2));

const order = ['idle', 'paused', 'playing', 'playing_stage', 'hidden', 'hidden_library'];
console.log('NB-124 benchmark (' + (WINDOW_MS / 1000) + 's window) baseline=' + BASE_COMMIT + ' vs after');
const pad = (v, n) => String(v).padEnd(n);
console.log(pad('state', 15), pad('Task ms', 18), pad('Script ms', 16), pad('Layouts', 16), pad('Recalc', 16), pad('anims', 12), pad('backdrop', 10), 'layers');
for (const k of order) {
  for (const [ver, data] of [['base ', baseline.states[k]], ['after', after.states[k]]]) {
    if (!data) continue;
    console.log(
      pad((ver === 'base ' ? 'B ' : 'A ') + k, 15),
      pad(data.TaskDurationMs.toFixed(1) + '/' + data.ScriptDurationMs.toFixed(1), 18),
      pad(String(data.LayoutCount), 16),
      pad(data.RecalcStyleCount + '/' + data.RecalcStyleDurationMs.toFixed(1), 16),
      pad(String(data.animationsRunning), 12),
      pad(String(data.backdropFilterElements), 10),
      data.layerTreeLayers == null ? 'n/a' : data.layerTreeLayers
    );
  }
}
console.log('wrote .nb124-bench.json');
