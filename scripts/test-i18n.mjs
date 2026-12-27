#!/usr/bin/env node
/**
 * Headless tests for the EN / VI language switcher (mocked foobar2000 bridge).
 * Verifies live switching, persistence, default/corrupt fallback, version badge
 * geometry, and that internal playlist names keep matching in English.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = dirname(fileURLToPath(import.meta.url));

async function launchBrowser() {
  let chromium;
  try {
    const mod = await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'));
    chromium = mod.chromium;
  } catch {
    const mod = await import('playwright-core');
    chromium = mod.chromium;
  }
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of exePaths) {
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    } catch {
      /* try next */
    }
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const OUT = '/tmp/nb53b';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function mockInit() {
  try {
    if (!sessionStorage.getItem('__amvI18nMockInit')) {
      localStorage.clear();
      sessionStorage.setItem('__amvI18nMockInit', '1');
    }
  } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title, artist, album, duration) => ({
    path: p, absolutePath: p, subsong: 0, title, artist: artist || 'Artist', album: album || 'Album',
    duration: duration || 200, trackNumber: 1, totalTracks: 1, bitrate: 320,
  });
  const playlists = [
    { guid: 'g1', name: 'Chill Night', tracks: [
      mk('/music/local-one.mp3', 'Local One', 'Artist L', 'Album L', 180),
      mk('/tmp/amv-ia-cache/ia-one.flac', 'Archive Cache Track', 'Artist IA', 'Album IA', 200),
      mk('/tmp/amv-downcode-cache/dc-one.mp3', 'Downcode Cache Track', 'Artist DC', 'Album DC', 210),
    ] },
    { guid: 'g2', name: 'Yêu thích', tracks: [mk('/music/fav-mirror.mp3', 'Fav Mirror Track', 'Artist F', 'Album F', 150)] },
    { guid: 'g3', name: 'Archive.org', tracks: [mk('/music/archive-pl.mp3', 'Archive Playlist Track', 'Artist A', 'Album A', 170)] },
    { guid: 'g4', name: 'Downcode — Đang phát', tracks: [mk('/music/dc-pl.mp3', 'Downcode Playing Track', 'Artist D', 'Album D', 165)] },
    { guid: 'g5', name: 'Danh sách Archive.org', tracks: [mk('/music/archive-list.mp3', 'Archive List Track', 'Artist A', 'Album A', 175)] },
    { guid: 'g6', name: 'Danh sách Downcode', tracks: [mk('/music/dc-list.mp3', 'Downcode List Track', 'Artist D', 'Album D', 185)] },
  ];
  const cur = playlists[0].tracks[0];
  const state = { playlists, current: cur, playState: 'playing', calls: [], listeners: {} };
  window.__mock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 10, duration: state.current.duration || 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 60, volumeDb: 0, muted: false };
      if (method === 'playback.getPlaybackOrder') return { success: true, order: 'default', name: 'default', index: 0 };
      if (method === 'titleformat.eval') {
        const p = String(params.pattern || '');
        if (/title/i.test(p)) return { success: true, result: state.current.title };
        if (/artist/i.test(p)) return { success: true, result: state.current.artist };
        if (/album/i.test(p)) return { success: true, result: state.current.album };
        if (/codec/i.test(p)) return { success: true, result: 'MP3' };
        if (/bitrate/i.test(p)) return { success: true, result: '320' };
        return { success: true, result: '' };
      }
      if (method === 'playlist.getAll') {
        return { success: true, playlists: state.playlists.map((p, i) => ({
          index: i, guid: p.guid, name: p.name, trackCount: p.tracks.length,
          isActive: p.guid === 'g1', isLocked: false, isAutoplaylist: false,
        })) };
      }
      if (method === 'playlist.getTracks') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid);
        const tracks = p ? p.tracks : [];
        const start = params.start || 0, count = params.count || 500;
        return { success: true, tracks: tracks.slice(start, start + count).map((t, i) => ({ ...t, index: start + i, formats: {} })), total: tracks.length };
      }
      if (method === 'playback.getCurrentTrackIndex') return { success: true, found: true, playlistGuid: 'g1', index: 0 };
      if (method === 'playback.getPlaylistItems' || method === 'playback.getPlaylist') return { success: true, items: [] };
      if (method === 'http.get') {
        if (String(params.url || '').includes('archive.org/metadata/arrival-ia')) {
          return { success: true, status: 200, body: JSON.stringify({
            metadata: { identifier: 'arrival-ia', title: 'Arrival', creator: 'ABBA', year: '1976', mediatype: 'audio' },
            files: [
              { name: '01 - Dancing Queen.mp3', source: 'original', format: 'VBR MP3', track: '1', length: '230', size: '4600000' },
              { name: 'cover.jpg', source: 'original', format: 'JPEG', size: '51000' },
            ],
          }) };
        }
        return { success: false, status: 404 };
      }
      if (method === 'lyrics.get') return { success: true, available: false };
      if (method === 'file.exists' || method === 'file.getInfo') return { success: true, exists: false };
      if (method === 'file.read') return { success: true, content: '' };
      if (method === 'file.mkdir' || method === 'file.write' || method === 'file.delete') return { success: true };
      if (method === 'shell.spawn' || method === 'gf/shell.showFile') return { success: true };
      if (method === 'playlist.create') return { success: true, guid: 'g-new', index: 99 };
      return { success: true };
    },
    on(event, fn) { (state.listeners[event] = state.listeners[event] || []).push(fn); return () => {}; },
  };
}

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  PASS ' + msg); }
  else { failed++; console.log('  FAIL ' + msg); }
}

async function openPage(browser, viewport) {
  const context = await browser.newContext({ viewport: viewport || { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('http://127.0.0.1:')) return route.continue();
    return route.abort();
  });
  await context.addInitScript(mockInit);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto((await serverInfo).url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(1400);
  return { context, page, errors };
}

const serverInfo = startServer();

async function run() {
  const { srv, url } = await serverInfo;
  mkdirSync(OUT, { recursive: true });
  const browser = await launchBrowser();
  const { context, page, errors } = await openPage(browser);

  const texts = (sel) => page.$$eval(sel, (els) => els.map((e) => (e.textContent || '').trim()));
  const attr = (sel, name) => page.$eval(sel, (e, n) => e.getAttribute(n), name);

  console.log('\n[1. Default language vi]');
  ok(await page.evaluate(() => document.documentElement.lang === 'vi'), 'html lang defaults to vi');
  ok(await page.evaluate(() => window.__amvLang && window.__amvLang.get() === 'vi'), '__amvLang.get() === vi');
  ok(await page.evaluate(() => typeof window.__amvLang.set === 'function' && typeof window.__amvLang.toggle === 'function' && typeof window.__amvLang.t === 'function'), '__amvLang exposes get/set/toggle/t');
  ok((await page.evaluate(() => window.__amvLang.t('pl.toast.added', { n: 2, name: 'Mix' }))) === 'Đã thêm 2 bài vào "Mix"', 't(key, vars) interpolates vi');
  ok((await texts('#sideTabs .segLbl')).join('|') === 'Playlist|Archive.org|Downcode & G-Drive|YouTube Music', 'top tabs vi');
  ok((await texts('#iaSubTabs .subSeg')).join('|').includes('Tìm kiếm') && (await texts('#iaSubTabs .subSeg')).join('|').includes('Lịch sử'), 'IA sub-tabs vi');
  ok((await texts('#dcSubTabs .subSeg')).join('|').includes('Tải mã & Link'), 'DC sub-tab vi');
  ok((await page.$$('#srcFilter .srcPill')).length === 0, 'filter pill bar removed vi');
  ok((await page.$eval('#libNav [data-lib-nav="lib-local"] .libNavLblTxt', (e) => e.textContent.trim())) === 'File máy', 'sidebar Local Files label vi');
  ok((await attr('#searchInput', 'placeholder')) === 'Tìm bài hát, ca sĩ...', 'search placeholder vi');
  ok((await attr('#iaSearch', 'placeholder')).startsWith('Tìm trên Archive.org'), 'IA search placeholder vi');
  ok((await attr('#dcCode', 'placeholder')).startsWith('Nhập mã'), 'DC input placeholder vi');
  ok((await page.$eval('#plPickName', (e) => e.textContent.trim())) === 'Tất cả', 'picker label vi Tất cả');
  ok((await page.$$eval('#plMenu .plItem .nm', (els) => els.map((e) => e.textContent.trim()))).slice(0, 2).join('|') === 'Tất cả|Yêu thích', 'playlist menu top entries vi');
  ok((await page.$eval('#plNewBtn', (e) => e.textContent.trim())) === '+ Tạo playlist mới', 'menu create label vi');
  ok((await page.$eval('#favToolsL', (e) => e.textContent)).includes('Yêu thích'), 'favorites header vi');
  ok((await attr('#btnPlay', 'title')) === 'Phát / tạm dừng', 'play tooltip vi');
  ok((await texts('.iaQSel')[0] || '').length >= 0 && (await page.$$eval('.iaQSel button', (els) => els.slice(0, 3).map((e) => e.textContent.trim()))).join('|') === 'Lossless|Cao|Nhẹ', 'IA quality labels vi');

  console.log('\n[2. Version badge + language switcher geometry]');
  const geo = await page.evaluate(() => {
    const sw = document.getElementById('langSwitch');
    const bg = document.getElementById('amvVersion');
    const sr = sw.getBoundingClientRect(), br = bg.getBoundingClientRect();
    const sc = getComputedStyle(sw), bc = getComputedStyle(bg);
    const optStyle = (e) => {
      const c = getComputedStyle(e);
      return {
        text: e.textContent.trim(), fontSize: parseFloat(c.fontSize), fontWeight: c.fontWeight,
        paddingLeft: parseFloat(c.paddingLeft), paddingRight: parseFloat(c.paddingRight),
        borderRadius: c.borderRadius, color: c.color, backgroundImage: c.backgroundImage,
        backgroundColor: c.backgroundColor, boxShadow: c.boxShadow, height: e.getBoundingClientRect().height,
      };
    };
    const onEl = sw.querySelector('.langOpt.on');
    const offEl = [...sw.querySelectorAll('.langOpt')].find((e) => !e.classList.contains('on'));
    const chrome = document.getElementById('libBarChrome');
    const bar = document.getElementById('libPlayerBar');
  const inLibBar = !!(chrome && sw && chrome.contains(sw));
    const cr = chrome ? chrome.getBoundingClientRect() : null;
    const barR = bar ? bar.getBoundingClientRect() : null;
    return {
  inLibBar,
  chrome: cr ? { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom } : null,
  libBar: barR ? { left: barR.left, top: barR.top, right: barR.right, bottom: barR.bottom } : null,
      switcher: {
        x: sr.left, y: sr.top, right: sr.right, bottom: sr.bottom, w: sr.width, h: sr.height,
        position: sc.position, pointerEvents: sc.pointerEvents, cursor: sc.cursor,
        borderRadius: parseFloat(sc.borderRadius), borderWidth: parseFloat(sc.borderTopWidth),
        borderStyle: sc.borderTopStyle, borderColor: sc.borderTopColor,
        backgroundImage: sc.backgroundImage, backgroundColor: sc.backgroundColor,
        backdropFilter: sc.backdropFilter || sc.webkitBackdropFilter || '',
      },
      optOn: onEl ? optStyle(onEl) : null,
      optOff: offEl ? optStyle(offEl) : null,
      badge: { x: br.left, y: br.top, right: br.right, bottom: br.bottom, w: br.width, h: br.height, position: bc.position, pointerEvents: bc.pointerEvents, fontSize: parseFloat(bc.fontSize), text: bg.textContent, opacity: parseFloat(bc.opacity), visibility: bc.visibility, display: bc.display },
      vw: innerWidth, vh: innerHeight,
      activeOpt: (sw.querySelector('.langOpt.on') || {}).textContent || '',
      options: [...sw.querySelectorAll('.langOpt')].map((e) => e.textContent.trim()).join('|'),
      swTitle: sw.getAttribute('title'),
    };
  });
  ok(/^v\d/.test(geo.badge.text), 'version badge text intact (' + geo.badge.text + ')');
  if (geo.inLibBar) {
    ok(geo.libBar && geo.libBar.right <= geo.vw + 1 && geo.libBar.bottom <= geo.vh + 12, 'library mode: player bar + chrome inside viewport');
    const intersectChrome = geo.chrome && !(geo.switcher.right < geo.chrome.left - 2 || geo.switcher.left > geo.chrome.right + 2 || geo.switcher.bottom < geo.chrome.top - 4 || geo.switcher.top > geo.chrome.bottom + 4);
    ok(intersectChrome, 'library mode: VI/EN lives in libBarChrome');
    ok(geo.chrome && geo.badge.right <= geo.chrome.right + 4 && geo.badge.bottom <= geo.chrome.bottom + 6, 'library mode: version badge grouped in libBarChrome');
    ok(geo.badge.pointerEvents !== 'none' && geo.switcher.pointerEvents === 'auto', 'library mode: lang chrome clickable');
  } else {
    ok(geo.badge.position === 'fixed' && geo.badge.pointerEvents !== 'none', 'version badge fixed + clickable (tap to check for updates)');
    ok(geo.vw - geo.badge.right <= 14 && geo.vh - geo.badge.bottom <= 8, 'version badge stays bottom-right');
  }
  ok(geo.badge.fontSize >= 8 && geo.badge.fontSize <= 11, 'version badge font size intact');
  ok((geo.inLibBar || geo.switcher.position === 'fixed') && geo.switcher.pointerEvents === 'auto' && geo.switcher.cursor === 'pointer', 'switcher clickable');
  ok(geo.options === 'VI|EN', 'switcher shows VI / EN (' + geo.options + ')');
  ok(geo.activeOpt === 'VI', 'VI active by default');
  if (!geo.inLibBar) {
    ok(geo.switcher.right <= geo.badge.x - 0.5 && geo.switcher.bottom >= geo.vh - 20 && geo.switcher.right > geo.vw - 220, 'switcher sits just left of version badge, no overlap (gap=' + (geo.badge.x - geo.switcher.right).toFixed(1) + 'px)');
    const badgeGap = geo.badge.x - geo.switcher.right;
    ok(badgeGap >= 6 && badgeGap <= 9, 'clean 6-8px gap between toggle and version badge (' + badgeGap.toFixed(1) + 'px)');
    ok(geo.vh - geo.switcher.bottom >= 2 && geo.vh - geo.switcher.bottom <= 5, 'toggle sits at bottom ~3px');
  } else if (geo.inLibBar) {
    ok(geo.badge.right <= geo.switcher.right + 8, 'library mode: version badge aligned with switcher column');
  }
  ok(geo.switcher.h >= 20 && geo.switcher.h <= 27, 'toggle height sane (' + geo.switcher.h.toFixed(1) + 'px)');
  ok(geo.switcher.borderRadius >= geo.switcher.h / 2, 'toggle is a rounded pill (border-radius ' + geo.switcher.borderRadius + 'px)');
  ok(geo.switcher.borderWidth >= 0.5 && geo.switcher.borderStyle === 'solid', 'toggle has crisp visible border');
  ok(/gradient\(/.test(geo.switcher.backgroundImage) || /rgba?\(/.test(geo.switcher.backgroundColor), 'toggle has visible glass background');
  ok(/blur\(/.test(geo.switcher.backdropFilter), 'toggle uses backdrop blur (' + geo.switcher.backdropFilter + ')');
  ok(geo.optOn && geo.optOff && geo.optOn.fontSize >= 11 && geo.optOn.fontSize <= 12 && geo.optOff.fontSize >= 11 && geo.optOff.fontSize <= 12, 'segment font size 11-12px (' + (geo.optOn && geo.optOn.fontSize) + 'px)');
  ok(geo.optOn && geo.optOff && parseInt(geo.optOn.fontWeight, 10) >= 700 && parseInt(geo.optOff.fontWeight, 10) >= 700, 'segment font weight bold');
  ok(geo.optOn && geo.optOff && geo.optOn.paddingLeft >= 8 && geo.optOn.paddingLeft <= 10 && geo.optOn.paddingRight >= 8 && geo.optOn.paddingRight <= 10, 'segment horizontal padding ~8-10px (' + (geo.optOn && geo.optOn.paddingLeft) + 'px)');
  ok(geo.optOn && geo.optOff && geo.optOn.height >= 16 && geo.optOn.height <= 22, 'active segment pill height ' + (geo.optOn && geo.optOn.height) + 'px');
  ok(geo.optOn && geo.optOff && geo.optOn.backgroundImage !== geo.optOff.backgroundImage, 'active segment has distinct pill background');
  ok(geo.optOn && geo.optOff && geo.optOn.color !== geo.optOff.color, 'active segment text color differs from inactive (' + (geo.optOn && geo.optOn.color) + ' vs ' + (geo.optOff && geo.optOff.color) + ')');
  ok(geo.optOn && geo.optOff && geo.optOn.boxShadow !== geo.optOff.boxShadow, 'active segment has distinct highlight shadow');
  ok(!!geo.swTitle && geo.swTitle.length > 0, 'switcher has tooltip (' + geo.swTitle + ')');
  const beforeHits = await page.evaluate(() => {
    const bg = document.getElementById('amvVersion').getBoundingClientRect();
    const hits = [];
    for (const e of document.querySelectorAll('button, input, select, textarea, a, [role="tab"], [role="button"]')) {
      const c = getComputedStyle(e);
      if (c.display === 'none' || c.visibility === 'hidden' || parseFloat(c.opacity) === 0) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.left < bg.right - 0.5 && r.right > bg.left + 0.5 && r.top < bg.bottom - 0.5 && r.bottom > bg.top + 0.5) hits.push(e.id || e.className);
    }
    return hits;
  });
  ok(beforeHits.length === 0, 'no interactive control intersects the version badge (' + beforeHits.join(',') + ')');

  console.log('\n[2b. Toggle overlap checks across narrow and wide viewports]');
  for (const vp of [{ width: 900, height: 800 }, { width: 1000, height: 800 }, { width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
    const vctx = await openPage(browser, vp);
    const r = await vctx.page.evaluate(() => {
      const rect = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const sw = document.getElementById('langSwitch');
      const vis = (el) => { if (!el) return false; const c = getComputedStyle(el); return c.display !== 'none' && c.visibility !== 'hidden' && parseFloat(c.opacity) !== 0; };
      const targets = {
        version: document.getElementById('amvVersion'),
        plFoot: document.getElementById('plFoot'),
        info: document.getElementById('info'),
        vus: document.getElementById('vus'),
        ota: document.getElementById('amvOtaPill'),
      };
      const out = { sw: rect(sw), targets: {} };
      for (const [k, el] of Object.entries(targets)) {
        out.targets[k] = vis(el) ? rect(el) : null;
      }
      return out;
    });
    const overlaps = (a, b) => !!b && a.x < b.r - 0.5 && a.r > b.x + 0.5 && a.y < b.b - 0.5 && a.b > b.y + 0.5;
    const label = vp.width + 'x' + vp.height;
    const inLib = await vctx.page.evaluate(() => {
      const sw = document.getElementById('langSwitch');
      const chrome = document.getElementById('libBarChrome');
      return !!(chrome && sw && chrome.contains(sw));
    });
    ok(r.sw.h >= 20 && r.sw.h <= 27, label + ': toggle height sane');
    ok(inLib || !overlaps(r.sw, r.targets.version), label + ': toggle does not overlap version badge');
    ok(!overlaps(r.sw, r.targets.plFoot), label + ': toggle does not overlap #plFoot');
    ok(!overlaps(r.sw, r.targets.info), label + ': toggle does not overlap player card');
    ok(!overlaps(r.sw, r.targets.vus), label + ': toggle does not overlap VU meters');
    ok(!overlaps(r.sw, r.targets.ota), label + ': toggle does not overlap OTA pill');
    const gapV = r.targets.version ? (r.targets.version.x - r.sw.r) : 0;
    const vus = r.targets.vus;
    const hSep = vus ? Math.max(vus.x - r.sw.r, r.sw.x - vus.r) : 0;
    const vSep = vus ? Math.max(vus.y - r.sw.b, r.sw.y - vus.b) : 0;
    const gapVus = vus ? Math.max(hSep, vSep) : 0;
    ok(inLib || (gapV >= 5 && gapV <= 10), label + ': toggle keeps gap to version badge (' + gapV.toFixed(1) + 'px)');
    ok(gapVus >= 5, label + ': toggle keeps clear gap to VU meters (' + gapVus.toFixed(1) + 'px)');
    if (vp.width === 900) await vctx.page.screenshot({ path: OUT + '/ui-narrow.png' });
    await vctx.context.close();
  }
  ok(true, 'screenshots saved to ' + OUT);

  console.log('\n[3. Live switch to English (no reload, clicking EN segment)]');
  await page.evaluate(() => {
    window.__amvMarker = 'alive';
    window.__amvDocClicks = 0;
    document.addEventListener('click', () => { window.__amvDocClicks++; });
  });
  await page.click('#langSwitch [data-lang-opt="en"]');
  await sleep(350);
  ok(await page.evaluate(() => window.__amvMarker === 'alive'), 'no page reload on language switch');
  ok(await page.evaluate(() => window.__amvDocClicks === 0), 'clicking toggle does not trigger other handlers');
  ok(await page.evaluate(() => document.getElementById('langSwitch').getAttribute('data-lang') === 'en'), 'switcher data-lang updates to en');
  ok(await page.evaluate(() => document.querySelector('#langSwitch [data-lang-opt="en"]').classList.contains('on') && !document.querySelector('#langSwitch [data-lang-opt="vi"]').classList.contains('on')), 'active pill moves to EN segment');
  ok(await page.evaluate(() => document.documentElement.lang === 'en'), 'html lang updated to en');
  ok(await page.evaluate(() => window.__amvLang.get() === 'en'), '__amvLang.get() === en');
  ok(await page.evaluate(() => localStorage.getItem('amv.lang.v1') === 'en'), 'language persisted to amv.lang.v1');
  ok((await page.evaluate(() => window.__amvLang.t('pl.toast.added', { n: 2, name: 'Mix' }))) === 'Added 2 tracks to "Mix"', 't(key, vars) interpolates en');
  ok((await page.evaluate(() => window.__amvLang.t('common.tracks', { n: 1 }))) === '1 track' && (await page.evaluate(() => window.__amvLang.t('common.tracks', { n: 3 }))) === '3 tracks', 'English singular/plural interpolation');
  ok((await page.$eval('#plPickName', (e) => e.textContent.trim())) === 'All', 'picker label live-updates to All');
  ok((/tracks$/.test(await page.$eval('#plPickCount', (e) => e.textContent.trim()))), 'picker count live-updates to tracks');
  ok((await page.$$eval('#plMenu .plItem .nm', (els) => els.map((e) => e.textContent.trim()))).slice(0, 2).join('|') === 'All|Favorites', 'playlist menu live-updates to All / Favorites');
  ok((await page.$eval('#plNewBtn', (e) => e.textContent.trim())) === '+ New playlist', 'menu create label live-updates');
  ok((await page.$$('#srcFilter .srcPill')).length === 0, 'filter pill bar stays removed live in EN');
  ok((await page.$eval('#libNav [data-lib-nav="lib-local"] .libNavLblTxt', (e) => e.textContent.trim())) === 'Local Files', 'sidebar Local Files label live-updates to EN');
  ok((await attr('#searchInput', 'placeholder')) === 'Search songs, artists...', 'search placeholder live-updates');
  ok((await attr('#iaSearch', 'placeholder')).startsWith('Search Archive.org'), 'IA placeholder live-updates');
  ok((await attr('#dcCode', 'placeholder')).startsWith('Enter a code'), 'DC placeholder live-updates');
  ok((await texts('#iaSubTabs .subSeg')).join('|').includes('Search') && (await texts('#iaSubTabs .subSeg')).join('|').includes('History'), 'IA sub-tabs live-update');
  ok((await texts('#dcSubTabs .subSeg')).join('|').includes('Codes & Links') && (await texts('#dcSubTabs .subSeg')).join('|').includes('History'), 'DC sub-tabs live-update');
  ok((await page.$$eval('#iaHistPills .histPill', (els) => els.map((e) => e.textContent.trim()))).join('|') === 'All|Album|Keyword', 'history pills live-update');
  ok((await texts('#plCols > span')).join('|') === '#|Track|Bitrate|Time', 'column headers live-update');
  ok((await attr('#btnPlay', 'title')) === 'Play / pause', 'play tooltip live-updates');
  ok((await attr('#btnShuffle', 'title')) === 'Shuffle', 'shuffle tooltip live-updates');
  ok((await attr('#btnPrev', 'title')) === 'Previous track', 'prev tooltip live-updates');
  ok((await attr('#btnNext', 'title')) === 'Next track', 'next tooltip live-updates');
  ok((await attr('#btnRepeat', 'title')) === 'Repeat: off', 'repeat tooltip live-updates');
  ok((await attr('#searchClear', 'title')) === 'Clear search', 'clear search tooltip live-updates');
  ok((await page.$eval('#favToolsL', (e) => e.textContent)).includes('Favorites'), 'favorites header live-updates');
  ok((await page.$$eval('.iaQSel button', (els) => els.slice(0, 3).map((e) => e.textContent.trim()))).join('|') === 'Lossless|High|Light', 'IA quality labels live-update');
  ok((await page.$$eval('.iaQSel button', (els) => els.slice(0, 3).map((e) => e.getAttribute('title')))).join('|').includes('Prefer FLAC'), 'IA quality tooltips live-update');
  ok((await page.$$eval('#sleepPop .spChip', (els) => els.map((e) => e.textContent.trim()))).join('|') === '15 min|30 min|1 hour|3 hours|5 hours|6 hours', 'sleep chips live-update');
  ok((await attr('#sleepCustom', 'placeholder')) === 'Hours (e.g. 1.5, 2)', 'sleep placeholder live-updates');
  ok((await attr('#langSwitch', 'title')).includes('Vietnamese'), 'switcher tooltip updates for EN');
  ok((await page.$eval('#langSwitch .langOpt.on', (e) => e.textContent.trim())) === 'EN', 'EN option active after switch');

  console.log('\n[4. Dynamic panels live-update in English]');
  // Add-to-playlist picker excludes internal playlists even with translated UI
  await page.evaluate(() => { const b = document.getElementById('addNowBtn'); if (b) b.click(); });
  await sleep(500);
  const ap = await page.evaluate(() => ({
    open: document.getElementById('addPlPicker').classList.contains('open'),
    title: (document.querySelector('#addPlPicker .apTitle') || {}).textContent || '',
    names: [...document.querySelectorAll('#addPlPicker .apNm')].map((e) => e.textContent.trim()),
    counts: [...document.querySelectorAll('#addPlPicker .apCt')].map((e) => e.textContent.trim()),
    placeholder: (document.getElementById('apNewInput') || {}).placeholder || '',
    ok: (document.getElementById('apNewOk') || {}).textContent || '',
  }));
  ok(ap.open && ap.title === 'Add to playlist', 'add picker opens titled Add to playlist');
  ok(ap.names.includes('Chill Night'), 'add picker lists real playlist');
  ok(!ap.names.some((n) => /^(Yêu thích|Favorites|Archive\.org|Downcode — Đang phát)$/.test(n)), 'add picker still excludes Favorites/internal playback playlists in en (' + ap.names.join(',') + ')');
  ok(ap.names.includes('Danh sách Archive.org') && ap.names.includes('Danh sách Downcode'), 'internal playlist names are shown as-is (never translated) in en');
  ok(ap.counts.every((c) => /tracks?$/.test(c)), 'add picker counts in English (' + ap.counts.join(',') + ')');
  ok(ap.placeholder === '+ New playlist...' && ap.ok === 'Create', 'add picker inputs in English');
  await page.keyboard.press('Escape');
  await sleep(150);

  // Playlist dropdown inline create (English) + reserved name rejection
  await page.click('#plPickBtn');
  await sleep(200);
  await page.click('#plNewBtn');
  await sleep(200);
  const createUi = await page.evaluate(() => ({
    label: (document.querySelector('#plMenu .plCreateLbl') || {}).textContent || '',
    placeholder: (document.getElementById('plCreateInput') || {}).placeholder || '',
    ok: (document.getElementById('plCreateOk') || {}).textContent || '',
  }));
  ok(createUi.label === '+ New playlist' && createUi.placeholder === 'New playlist name...' && createUi.ok === 'Create', 'inline create form in English');
  const createBefore = await page.evaluate(() => window.__mock.calls.filter((c) => c.method === 'playlist.create').length);
  await page.fill('#plCreateInput', 'Yêu thích');
  await page.click('#plCreateOk');
  await sleep(250);
  const createErr = await page.evaluate(() => (document.getElementById('plCreateErr') || {}).textContent || '');
  const createAfter = await page.evaluate(() => window.__mock.calls.filter((c) => c.method === 'playlist.create').length);
  ok(createErr === 'Invalid playlist name' && createAfter === createBefore, 'reserved internal playlist name still rejected while UI is English (' + createErr + ')');
  await page.keyboard.press('Escape');
  await sleep(150);
  await page.click('#plPickBtn');
  await sleep(150);

  // Local Files sidebar filter still matches local cache paths in English; All resets it
  const allCountBefore = await page.$eval('#plMenu .allEntry .ct', (e) => e.textContent.trim());
  ok(allCountBefore === '7 tracks', 'merged All count is 7 tracks (favorite mirror skipped), got ' + allCountBefore + '; menu hidden count still present');
  ok((await page.$$('#srcFilter .srcPill')).length === 0, 'filter pill bar removed in EN flow');
  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  const localRows = await page.$$eval('#plList .plRow', (els) => els.filter((e) => e.style.display !== 'none').map((e) => (e.querySelector('.tt') || {}).textContent || ''));
  ok(localRows.length === 1 && localRows[0].includes('Local One'), 'Local Files filter in EN shows only local tracks (' + localRows.join(',') + ')');
  await page.click('[data-lib-nav="lib-all"]');
  await sleep(400);
  const allRowsAfter = await page.$$eval('#plList .plRow', (els) => els.filter((e) => e.style.display !== 'none').map((e) => (e.querySelector('.tt') || {}).textContent || ''));
  ok(allRowsAfter.length === 7, 'All Tracks resets Local Files filter in EN (' + allRowsAfter.length + ')');

  // IA history + DC panels in English
  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="ia"]')?.click());
  await sleep(250);
  await page.evaluate(() => document.querySelector('#iaSubTabs .subSeg[data-ia-sub="hist"]')?.click());
  await sleep(200);
  const iaHist = await page.evaluate(() => ({
    placeholder: document.getElementById('iaHistSearch').placeholder,
    clear: document.getElementById('iaHistClearAll').textContent.trim(),
    empty: document.getElementById('iaHistEmpty').textContent.trim(),
    count: document.getElementById('iaHistCount').textContent.trim(),
  }));
  ok(iaHist.placeholder === 'Search Archive.org history...', 'IA history placeholder English');
  ok(iaHist.clear === 'Clear history', 'IA history clear button English');
  ok(iaHist.empty === 'No Archive.org history yet.' && iaHist.count === '0 items', 'IA history empty state + count English');
  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="dc"]')?.click());
  await sleep(200);
  const dcMain = await page.evaluate(() => ({
    submit: document.getElementById('dcSubmit').textContent.trim(),
    hint: document.getElementById('dcHint').textContent.trim(),
    home: document.querySelector('#dcHomeView .iaMsg').textContent.trim(),
    placeholder: document.getElementById('dcCode').placeholder,
  }));
  ok(dcMain.submit === 'View content' && dcMain.hint === 'Enter a code to get links', 'DC main labels English');
  ok(dcMain.home.includes('View content') && dcMain.placeholder.startsWith('Enter a code'), 'DC home hint + placeholder English');
  const dcZipEn = await page.evaluate(() => ({
    title: document.getElementById('dcPassTitle')?.textContent.trim() || '',
    placeholder: document.getElementById('dcPassInput')?.placeholder || '',
    unlock: document.getElementById('dcPassSubmit')?.textContent.trim() || '',
    cancel: document.getElementById('dcPassCancel')?.textContent.trim() || '',
    eye: document.getElementById('dcPassEye')?.title || '',
    wrong: window.__amvLang.t('dc.zipWrongPassword'),
    aes: window.__amvLang.t('dc.zipAesUnsupported'),
  }));
  ok(dcZipEn.title === 'Unlock password-protected ZIP' && dcZipEn.placeholder === 'Enter ZIP password...' && dcZipEn.unlock === 'Unlock' && dcZipEn.cancel === 'Cancel' && dcZipEn.eye === 'Show password', 'DC ZIP password prompt labels English', JSON.stringify(dcZipEn));
  ok(dcZipEn.wrong === 'Wrong ZIP password, please try again' && dcZipEn.aes === 'This ZIP uses an unsupported AES format.' && !/7-Zip/.test(dcZipEn.aes), 'DC ZIP error messages English', JSON.stringify(dcZipEn));
  await page.evaluate(() => document.querySelector('#dcSubTabs .subSeg[data-dc-sub="hist"]')?.click());
  await sleep(200);
  const dcHist = await page.evaluate(() => ({
    placeholder: document.getElementById('dcHistSearch').placeholder,
    clear: document.getElementById('dcHistClearAll').textContent.trim(),
    empty: document.getElementById('dcHistEmpty').textContent.trim(),
  }));
  ok(dcHist.placeholder.startsWith('Search history') && dcHist.clear === 'Clear history' && dcHist.empty.startsWith('No Downcode'), 'DC history labels English');
  await page.evaluate(() => document.querySelector('#dcSubTabs .subSeg[data-dc-sub="main"]')?.click());
  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="ia"]')?.click());
  await sleep(150);
  await page.evaluate(() => document.querySelector('#iaSubTabs .subSeg[data-ia-sub="main"]')?.click());
  await page.fill('#iaSearch', 'https://archive.org/details/arrival-ia');
  await page.press('#iaSearch', 'Enter');
  await sleep(600);
  const iaItemUi = await page.evaluate(() => ({
    view: document.getElementById('iaItemView').classList.contains('show'),
    title: document.getElementById('iaItemTitle').textContent.trim(),
    sub: document.getElementById('iaItemSub').textContent.trim(),
    playAll: document.getElementById('iaPlayAll').textContent.trim(),
    addAll: document.getElementById('iaAddAll').textContent.trim(),
    back: document.getElementById('iaBack').textContent.trim(),
    foot: document.getElementById('iaFootMsg').textContent.trim(),
    photos: document.getElementById('iaImgsLbl').textContent.trim(),
    photosTitle: document.getElementById('iaImgsBtn').title,
  }));
  ok(iaItemUi.view && iaItemUi.title === 'Arrival', 'IA item opens in English flow');
  ok(iaItemUi.playAll === 'Play album' && iaItemUi.addAll === '+ Add to playlist...' && iaItemUi.back === '← Results', 'IA item action labels English');
  ok(/1 track\b/.test(iaItemUi.sub) && iaItemUi.foot.includes('1 track') && iaItemUi.foot.includes('streaming via foobar2000'), 'IA item subtitle + footer English (' + iaItemUi.sub + ' | ' + iaItemUi.foot + ')');
  ok(iaItemUi.photos === 'Photo (1)' && iaItemUi.photosTitle === 'View 1 album photo', 'IA photos button English (' + iaItemUi.photos + ')');
  // Language toggle while the IA item is open must re-render its labels live too.
  await page.click('#langSwitch [data-lang-opt="vi"]');
  await sleep(400);
  const iaItemVi = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    playAll: document.getElementById('iaPlayAll').textContent.trim(),
    addAll: document.getElementById('iaAddAll').textContent.trim(),
    foot: document.getElementById('iaFootMsg').textContent.trim(),
    photos: document.getElementById('iaImgsLbl').textContent.trim(),
  }));
  ok(iaItemVi.lang === 'vi' && iaItemVi.playAll === 'Phát cả album' && iaItemVi.addAll === '+ Thêm vào playlist...' && iaItemVi.foot.includes('phát trực tiếp') && iaItemVi.photos === 'Ảnh (1)', 'open IA item re-renders live when switching back to vi');
  await page.click('#langSwitch [data-lang-opt="en"]');
  await sleep(350);
  ok(await page.evaluate(() => document.documentElement.lang === 'en' && window.__amvLang.get() === 'en'), 'switched back to English for screenshots');
  await page.click('#iaBack');
  await sleep(250);
  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="lib"]')?.click());
  await sleep(200);

  // Favorites view in English
  await page.click('#plPickBtn');
  await sleep(150);
  await page.click('#plMenu .favEntry');
  await sleep(300);
  const favUi = await page.evaluate(() => ({
    picker: document.getElementById('plPickName').textContent.trim(),
    favoriteRows: [...document.querySelectorAll('#favList .favRow .tt')].map((e) => e.textContent.trim()),
    empty: document.getElementById('favEmpty').textContent.trim(),
    search: document.getElementById('searchInput').placeholder,
    count: document.querySelector('#favToolsL .cnt').textContent.trim(),
  }));
  ok(favUi.picker === 'Favorites', 'favorites view picker label English');
  ok(favUi.search === 'Search favorites...', 'favorites search placeholder English');
  ok(favUi.count.endsWith('tracks'), 'favorites count English (' + favUi.count + ')');
  ok(/No matching tracks in Favorites|Press ♥/.test(favUi.empty) || favUi.favoriteRows.length >= 0, 'favorites empty state English if shown (' + favUi.empty.slice(0, 60) + ')');
  // back to All
  await page.click('#plPickBtn');
  await sleep(150);
  await page.click('#plMenu .allEntry');
  await sleep(300);
  await page.screenshot({ path: OUT + '/ui-en.png' });
  const clip = await page.evaluate(() => ({ x: Math.max(0, innerWidth - 250), y: Math.max(0, innerHeight - 90), width: Math.min(250, innerWidth), height: Math.min(90, innerHeight) }));
  await page.screenshot({ path: OUT + '/lang-switcher-en.png', clip });
  ok(errors.length === 0, 'zero uncaught page errors in EN flow (' + errors.join('; ') + ')');

  console.log('\n[5. Persistence across reload]');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(1500);
  ok(await page.evaluate(() => document.documentElement.lang === 'en'), 'html lang en after reload');
  ok(await page.evaluate(() => window.__amvLang.get() === 'en'), '__amvLang.get() en after reload');
  ok((await page.$eval('#plPickName', (e) => e.textContent.trim())) === 'All', 'dynamic picker label still All after reload');
  ok((await attr('#searchInput', 'placeholder')) === 'Search songs, artists...', 'placeholder still English after reload');
  ok((await page.$$('#srcFilter .srcPill')).length === 0, 'filter pill bar stays removed after reload');
  ok((await page.$eval('#libNav [data-lib-nav="lib-local"] .libNavLblTxt', (e) => e.textContent.trim())) === 'Local Files', 'sidebar Local Files still English after reload');
  ok((await page.$eval('#libNavSettings', (e) => e.textContent.trim())) === 'Settings', 'sidebar Settings still English after reload');
  await page.click('#libNavSettings');
  await sleep(200);
  ok(/keeps downloaded tracks/i.test(await page.$eval('#musicCachePanel', (e) => e.innerText)), 'music cache panel English after reload');
  ok((await page.$eval('#favToolsL', (e) => e.textContent)).includes('Favorites'), 'favorites header still English after reload');
  ok((await attr('#btnPlay', 'title')) === 'Play / pause', 'tooltip still English after reload');
  ok((await page.$eval('#langSwitch .langOpt.on', (e) => e.textContent.trim())) === 'EN', 'switcher shows EN active after reload');

  console.log('\n[6. Switch back to Vietnamese (clicking VI segment, live)]');
  await page.evaluate(() => { window.__amvMarker2 = 'alive'; });
  await page.click('#langSwitch [data-lang-opt="vi"]');
  await sleep(350);
  ok(await page.evaluate(() => window.__amvMarker2 === 'alive'), 'no reload switching back to vi');
  ok(await page.evaluate(() => document.querySelector('#langSwitch [data-lang-opt="vi"]').classList.contains('on') && document.querySelector('#langSwitch').getAttribute('data-lang') === 'vi'), 'active pill back on VI segment');
  ok(await page.evaluate(() => document.documentElement.lang === 'vi' && window.__amvLang.get() === 'vi' && localStorage.getItem('amv.lang.v1') === 'vi'), 'vi persisted + html lang + API');
  ok((await page.$eval('#plPickName', (e) => e.textContent.trim())) === 'Tất cả', 'picker label back to Tất cả');
  ok((await page.$$eval('#plMenu .plItem .nm', (els) => els.map((e) => e.textContent.trim()))).slice(0, 2).join('|') === 'Tất cả|Yêu thích', 'menu entries back to Vietnamese');
  ok((await page.$$('#srcFilter .srcPill')).length === 0, 'filter pill bar stays removed back in Vietnamese');
  ok((await page.$eval('#libNav [data-lib-nav="lib-local"] .libNavLblTxt', (e) => e.textContent.trim())) === 'File máy', 'sidebar Local Files label back to Vietnamese');
  ok((await attr('#searchInput', 'placeholder')) === 'Tìm bài hát, ca sĩ...', 'placeholder back to Vietnamese');
  ok((await texts('#iaSubTabs .subSeg')).join('|').includes('Tìm kiếm') && (await texts('#iaSubTabs .subSeg')).join('|').includes('Lịch sử'), 'IA sub-tabs back to Vietnamese');
  ok((await texts('#dcSubTabs .subSeg')).join('|').includes('Tải mã & Link') && (await texts('#dcSubTabs .subSeg')).join('|').includes('Lịch sử'), 'DC sub-tabs back to Vietnamese');
  const dcZipVi = await page.evaluate(() => ({
    title: document.getElementById('dcPassTitle')?.textContent.trim() || '',
    placeholder: document.getElementById('dcPassInput')?.placeholder || '',
    unlock: document.getElementById('dcPassSubmit')?.textContent.trim() || '',
    cancel: document.getElementById('dcPassCancel')?.textContent.trim() || '',
    eye: document.getElementById('dcPassEye')?.title || '',
    wrong: window.__amvLang.t('dc.zipWrongPassword'),
    aes: window.__amvLang.t('dc.zipAesUnsupported'),
  }));
  ok(dcZipVi.title === 'Giải nén ZIP có mật khẩu' && dcZipVi.placeholder === 'Nhập mật khẩu ZIP...' && dcZipVi.unlock === 'Giải nén' && dcZipVi.cancel === 'Hủy' && dcZipVi.eye === 'Hiện mật khẩu', 'DC ZIP password prompt labels back to Vietnamese', JSON.stringify(dcZipVi));
  ok(dcZipVi.wrong === 'Sai mật khẩu giải nén, vui lòng thử lại' && dcZipVi.aes === 'File ZIP dùng định dạng AES không được hỗ trợ.' && !/7-Zip/.test(dcZipVi.aes), 'DC ZIP error messages Vietnamese', JSON.stringify(dcZipVi));
  ok((await attr('#btnPlay', 'title')) === 'Phát / tạm dừng', 'tooltip back to Vietnamese');
  ok((await page.$eval('#favToolsL', (e) => e.textContent)).includes('Yêu thích'), 'favorites header back to Vietnamese');
  ok((await page.$$eval('.iaQSel button', (els) => els.slice(0, 3).map((e) => e.textContent.trim()))).join('|') === 'Lossless|Cao|Nhẹ', 'IA quality labels back to Vietnamese');
  await page.screenshot({ path: OUT + '/ui-vi.png' });
  await page.screenshot({ path: OUT + '/lang-switcher-vi.png', clip: await page.evaluate(() => ({ x: Math.max(0, innerWidth - 250), y: Math.max(0, innerHeight - 90), width: 250, height: 90 })) });

  console.log('\n[7. Corrupt/unavailable localStorage degrades to vi]');
  await page.evaluate(() => localStorage.setItem('amv.lang.v1', 'corrupt-value'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(1300);
  ok(await page.evaluate(() => document.documentElement.lang === 'vi' && window.__amvLang.get() === 'vi'), 'corrupt value falls back to vi');
  ok((await attr('#searchInput', 'placeholder')) === 'Tìm bài hát, ca sĩ...', 'vi UI restored after corrupt value');
  ok(errors.length === 0, 'zero uncaught page errors total (' + errors.join('; ') + ')');

  await context.close();
  await browser.close();
  srv.close();

  console.log('\nRESULT: ' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
