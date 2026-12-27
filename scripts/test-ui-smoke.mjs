#!/usr/bin/env node
/**
 * NB-76: Comprehensive Chrome UI Smoke Test covering ALL screens & all 8 fixes.
 * Runs real Google Chrome (with Chromium fallback), mocks fb2k IPC (including
 * titleformat.eval, playlist.*, shell.spawn/file.read for Downcode G-Drive),
 * asserts layout/geometry/animation/artwork/badges/highlights across viewports,
 * and writes 4 verification screenshots when NB76_SHOT_DIR is set.
 */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNb82Checks } from './nb82-playlist-search.helper.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const SHOT_DIR = process.env.NB76_SHOT_DIR || '';
if (SHOT_DIR) mkdirSync(SHOT_DIR, { recursive: true });

let pass = 0;
let fail = 0;
const ok = (cond, msg, detail = '') => {
  if (cond) { pass++; console.log('PASS', msg); }
  else { fail++; console.log('FAIL', msg, detail ? '-> ' + detail : ''); }
};

const COVER_A = 'data:image/svg+xml;base64,' + Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient></defs><rect width="240" height="240" fill="url(#g)"/><circle cx="120" cy="120" r="70" fill="#0f172a" opacity="0.55"/><circle cx="120" cy="120" r="24" fill="#38bdf8"/></svg>'
).toString('base64');
const COVER_B = 'data:image/svg+xml;base64,' + Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f97316"/><stop offset="100%" stop-color="#9a3412"/></linearGradient></defs><rect width="240" height="240" fill="url(#g)"/><rect x="58" y="58" width="124" height="124" rx="28" fill="#fff" opacity="0.22"/></svg>'
).toString('base64');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function rectsOverlap(a, b, pad = 0) {
  return !(
    a.right + pad <= b.left ||
    b.right + pad <= a.left ||
    a.bottom + pad <= b.top ||
    b.bottom + pad <= a.top
  );
}

async function launchChrome() {
  let chromium;
  try {
    chromium = (await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    chromium = (await import('playwright-core')).chromium;
  }
  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Users/utninh/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const executablePath of candidates) {
    if (!existsSync(executablePath)) continue;
    try {
      const browser = await chromium.launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-gpu-sandbox', '--disable-dev-shm-usage'],
      });
      console.log('INFO launched browser:', executablePath);
      return browser;
    } catch (e) {
      console.log('WARN failed launching', executablePath, String(e.message || e));
    }
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

function mockInit(opts) {
  const coverA = opts && opts.coverA;
  const coverB = opts && opts.coverB;
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title, artist, album, dur, ext, br, sr, cover) => ({
    path: p, absolutePath: p, subsong: 0, title, artist, album,
    duration: dur, trackNumber: 1, totalTracks: 1,
    format: ext.toUpperCase(), codec: ext.toUpperCase(), bitrate: br, sampleRate: sr, samplerate: sr, bitDepth: 16, channels: 2,
    cover, art: cover,
  });
  const t1 = mk('/music/cao-thai-son/01.flac', 'Dieu Ngot Ngao Nhat', 'Cao Thai Son', 'Dieu Ngot Ngao Nhat', 295, 'flac', 941, 44100, coverA);
  const t2 = mk('/music/cao-thai-son/02.flac', 'Anh Se Khong Niu Keo', 'Cao Thai Son', 'Dieu Ngot Ngao Nhat', 313, 'flac', 962, 44100, coverA);
  const t3 = mk('/music/cao-thai-son/03.wav', 'Giac Mo Khong Co That', 'Cao Thai Son', 'Dieu Ngot Ngao Nhat', 338, 'wav', 1411, 44100, coverB);
  const t4 = mk('/music/quan/01.mp3', 'Coffee Morning', 'Acoustic Trio', 'Quan', 214, 'mp3', 320, 44100, coverB);
  const t5 = mk('/music/ia/01.flac', 'Autumn Leaves', 'Jazz Quartet', 'Live 1962', 310, 'flac', 890, 44100, coverA);
  const playlists = [
    { guid: 'pl-default', name: 'Default Playlist', tracks: [t1, t2, t3] },
    { guid: 'pl-archive', name: 'Danh sách Archive.org', tracks: [t5, t2] },
    { guid: 'pl-quan', name: 'Quán', tracks: [t4, t1] },
  ];
  if (opts && opts.manyPlaylists) {
    for (let i = 1; i <= opts.manyPlaylists; i++) {
      playlists.push({ guid: 'pl-many-' + i, name: 'Playlist ' + String(i).padStart(2, '0') + ' - Tuyển tập', tracks: [] });
    }
  }
  const vfs = {};
  const state = {
    playlists, activeGuid: 'pl-archive', current: t1, playState: 'playing',
    volume: 72, volumeDb: -4.2, muted: false, listeners: {}, calls: [],
    emit(ev, data) { for (const fn of (this.listeners[ev] || [])) { try { fn(data); } catch (e) {} } },
  };
  window.__mock = state;
  const gdriveNodes = [
    { t: 0, id: 'f1', h: 'f1', name: '01 - Xuan Nay Con Khong Ve - Huong Lan.flac', path: 'Asia 009 - Xuan/01 - Xuan Nay Con Khong Ve - Huong Lan.flac', size: 32000000, gdrive: { mode: 'file', id: 'f1' } },
    { t: 0, id: 'f2', h: 'f2', name: '02 - Ca Khuc Mung Xuan - Kieu Nga.wav', path: 'Asia 009 - Xuan/02 - Ca Khuc Mung Xuan - Kieu Nga.wav', size: 48000000, gdrive: { mode: 'file', id: 'f2' } },
    { t: 0, id: 'f3', h: 'f3', name: '03 - Chuc Tet - Tuong Si Tuong.mp3', path: 'Asia 009 - Xuan/03 - Chuc Tet - Tuong Si Tuong.mp3', size: 9500000, gdrive: { mode: 'file', id: 'f3' } },
    { t: 0, id: 'f4', h: 'f4', name: '04 - Tinh Xuan - Le Thu.alac', path: 'Asia 009 - Xuan/04 - Tinh Xuan - Le Thu.alac', size: 28000000, gdrive: { mode: 'file', id: 'f4' } },
    { t: 0, id: 'f5', h: 'f5', name: '05 - Tam Su Ngay Xuan - Thien Trang.dsf', path: 'Asia 009 - Xuan/05 - Tam Su Ngay Xuan - Thien Trang.dsf', size: 80000000, gdrive: { mode: 'file', id: 'f5' } },
  ];
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'titleformat.eval') {
        const pat = String(params.pattern || '');
        const cur = state.current;
        const map = {
          '[%title%]': cur.title,
          '[%artist%]': cur.artist,
          '[%album artist%]': cur.artist,
          '[%album%]': cur.album,
          '[%date%]': '2024',
          '[%codec%]': cur.codec,
          '[%bitrate%]': String(cur.bitrate),
          '[%samplerate%]': String(cur.sampleRate),
          '[%bitspersample%]': '16',
          '[$directory(%path%,1)]': cur.album,
        };
        return { success: true, result: map[pat] || '' };
      }
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 42, duration: state.current?.duration || 295 };
      if (method === 'playback.getVolume') return { success: true, volume: state.volume, volumeDb: state.volumeDb, muted: state.muted };
      if (method === 'playback.setVolume') {
        if (typeof params.volume === 'number') {
          state.volume = params.volume;
          state.volumeDb = Math.round(((params.volume / 100) * 60 - 60) * 10) / 10;
        }
        state.emit('volumeChanged', { volume: state.volume, volumeDb: state.volumeDb, muted: state.muted });
        return { success: true, volume: state.volume, volumeDb: state.volumeDb, muted: state.muted };
      }
      if (method === 'playback.setMuted') {
        state.muted = !!params.muted;
        state.emit('volumeChanged', { volume: state.volume, volumeDb: state.volumeDb, muted: state.muted });
        return { success: true, muted: state.muted };
      }
      if (method === 'playback.getArtwork') return { success: true, found: true, dataUrl: state.current?.cover || coverA };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [{ id: 'd1', name: 'USB DAC (Default)', active: true }, { id: 'd2', name: 'MacBook Speakers', active: false }], active: 'd1' };
      if (method === 'playback.getOrder') return { success: true, order: 0, shuffle: false, repeat: 'off' };
      if (method === 'playback.getPlaybackMode') return { success: true, mode: 'default' };
      if (method === 'playlist.getAll') return { success: true, playlists: state.playlists.map((p) => ({ guid: p.guid, name: p.name, trackCount: p.tracks.length, count: p.tracks.length, isActive: p.guid === state.activeGuid })) };
      if (method === 'playlist.getActive') {
        const p = state.playlists.find((x) => x.guid === state.activeGuid) || state.playlists[0];
        return { success: true, playlist: { guid: p.guid, name: p.name, trackCount: p.tracks.length, count: p.tracks.length }, guid: p.guid, name: p.name };
      }
      if (method === 'playlist.getItems' || method === 'playlist.getTracks') {
        const gid = params.playlistGuid || params.guid || state.activeGuid;
        const p = state.playlists.find((x) => x.guid === gid) || state.playlists[0];
        return { success: true, guid: p.guid, name: p.name, items: p.tracks, tracks: p.tracks, total: p.tracks.length };
      }
      if (method === 'playlist.setActive' || method === 'playlist.switch') {
        const gid = params.playlistGuid || params.guid;
        const p = state.playlists.find((x) => x.guid === gid || x.name === params.name);
        if (p) { state.activeGuid = p.guid; state.emit('playlistChanged', { guid: p.guid, name: p.name }); }
        return { success: true, guid: state.activeGuid };
      }
      if (method === 'playlist.getPlaying') return { success: true, guid: state.activeGuid, index: 0 };
      if (method === 'playlist.create') {
        const name = params.name || 'Playlist';
        let p = state.playlists.find((x) => x.name === name);
        if (!p) { p = { guid: 'pl-np-' + (state.playlists.length + 1), name, tracks: [] }; state.playlists.push(p); }
        return { success: true, guid: p.guid };
      }
      if (method === 'library.getStats') return { success: true, count: 5 };
      if (method === 'file.mkdir' || method === 'file.write') { if (params.path && typeof params.content === 'string') vfs[params.path] = params.content; return { success: true }; }
      if (method === 'file.delete') { if (params.path) delete vfs[params.path]; return { success: true }; }
      if (method === 'file.exists') return { success: true, exists: !!vfs[params.path] };
      if (method === 'file.read') {
        if (params.path && vfs[params.path] !== undefined) return { success: true, content: vfs[params.path] };
        return { success: false, error: 'not found' };
      }
      if (method === 'shell.spawn') {
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        if (args.includes('--version') || args.some((a) => /python3 --version/.test(a))) {
          return { success: true, exitCode: 0, stdout: 'Python 3.12.0' };
        }
        const outIdx = args.findIndex((a) => a.endsWith('.json') && a.includes('/r'));
        const outPath = outIdx >= 0 ? args[outIdx] : '';
        if (outPath && args.includes('resolve_input')) {
          vfs[outPath] = JSON.stringify({ ok: true, kind: 'gdrive', norm: '8537-4398', link: 'https://drive.google.com/drive/folders/asia009', host: 'drive.google.com', gdriveType: 'folder', gdriveId: 'asia009', resourceKey: '', note: 'Asia 009 - Xuân' });
        } else if (outPath && args.includes('gdlist')) {
          vfs[outPath] = JSON.stringify({ ok: true, kind: 'gdrive', gdriveType: 'folder', gdriveId: 'asia009', title: 'Asia 009 - Xuân', total: 5, cacheKey: 'gdrive-folder-asia009', nodes: gdriveNodes });
        }
        return { success: true, exitCode: 0, stdout: 'Python 3.12.0' };
      }
      if (method === 'http.get') {
        const u = String(params.url || '');
        if (u.includes('archive.org/metadata/arrival-ia')) {
          return { success: true, status: 200, body: JSON.stringify({
            metadata: { identifier: 'arrival-ia', title: 'Arrival', creator: 'ABBA', year: '1976', mediatype: 'audio' },
            files: [
              { name: '01 - Dancing Queen.mp3', source: 'original', format: 'VBR MP3', track: '1', length: '230', size: '4600000', title: 'Dancing Queen' },
              { name: 'cover.jpg', source: 'original', format: 'JPEG', size: '51000' },
            ],
          }) };
        }
        return { success: false, error: 'mock' };
      }
      return { success: true };
    },
    on(ev, cb) { if (!state.listeners[ev]) state.listeners[ev] = []; state.listeners[ev].push(cb); },
    off() {},
    addEventListener(ev, cb) { this.on(ev, cb); },
    removeEventListener() {},
  };
}

function queueClickMockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  try { localStorage.clear(); } catch (e) {}
  const mk = (path, title, artist, album, dur) => ({
    path, absolutePath: path, local: path, subsong: 0, title, artist, album,
    duration: dur || 200, trackNumber: 1, totalTracks: 1, bitrate: 320,
    codec: 'FLAC', format: 'FLAC', sampleRate: 44100,
  });
  const albums = ['Album One', 'Album Two', 'Album Three'];
  const tracks = [];
  for (let i = 0; i < 10; i++) {
    const a = i < 3 ? 0 : (i < 6 ? 1 : 2);
    tracks.push(mk('/music/album-' + (a + 1) + '/' + String(i + 1).padStart(2, '0') + '.flac', 'Track ' + String(i + 1).padStart(2, '0'), 'Artist ' + (a + 1), albums[a], 200 + i));
  }
  const playlists = [
    { guid: 'pl-main', name: 'Main Playlist', tracks: tracks.map((t) => Object.assign({}, t)) },
  ];
  const metaByPath = {};
  for (const p of playlists) for (const t of p.tracks) metaByPath[t.path] = Object.assign({}, t);
  const findPl = (guid) => playlists.find((p) => p.guid === guid) || null;
  const mkFromPath = (path) => metaByPath[path] ? Object.assign({}, metaByPath[path]) : mk(path, String(path).split('/').pop().replace(/\.[^.]+$/, ''), '', '', 0);
  const state = {
    playlists, activeGuid: 'pl-main', current: tracks[0], playState: 'paused',
    playingGuid: '', playingIndex: -1, calls: [], played: [], vfs: {}, listeners: {},
  };
  window.__qmock = state;
  state.emit = (ev, data) => { for (const fn of (state.listeners[ev] || [])) { try { fn(data); } catch (e) {} } };
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'titleformat.eval') {
        const pat = String(params.pattern || '');
        const cur = state.current || {};
        const map = {
          '[%title%]': cur.title || '', '[%artist%]': cur.artist || '', '[%album artist%]': cur.artist || '',
          '[%album%]': cur.album || '', '[%date%]': '2024', '[%codec%]': cur.codec || 'FLAC',
          '[%bitrate%]': String(cur.bitrate || 320), '[%samplerate%]': String(cur.sampleRate || 44100),
          '[%bitspersample%]': '16', '[$directory(%path%,1)]': cur.album || '',
        };
        return { success: true, result: map[pat] || '' };
      }
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return state.current ? { success: true, found: true, track: state.current } : { success: true, found: false };
      if (method === 'playback.getCurrentTrackIndex') {
        if (state.playingGuid) return { success: true, found: true, playlistGuid: state.playingGuid, index: state.playingIndex };
        return { success: true, found: false };
      }
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'playback.getOrder') return { success: true, order: 0, shuffle: false, repeat: 'off' };
      if (method === 'playback.getPlaybackMode') return { success: true, mode: 'default' };
      if (method === 'playlist.getAll') {
        return { success: true, playlists: playlists.map((p) => ({ guid: p.guid, name: p.name, trackCount: p.tracks.length, count: p.tracks.length, isActive: p.guid === state.activeGuid, isAutoplaylist: false, isLocked: false })) };
      }
      if (method === 'playlist.getActive') {
        const p = findPl(state.activeGuid) || playlists[0];
        return { success: true, playlist: { guid: p.guid, name: p.name, trackCount: p.tracks.length }, guid: p.guid, name: p.name };
      }
      if (method === 'playlist.create') {
        const name = params.name || 'Playlist';
        let p = playlists.find((x) => x.name === name);
        if (!p) { p = { guid: 'pl-np-' + (playlists.length + 1), name, tracks: [] }; playlists.push(p); }
        return { success: true, guid: p.guid };
      }
      if (method === 'playlist.clear') { const p = findPl(params.playlistGuid); if (p) p.tracks = []; return { success: true }; }
      if (method === 'playlist.setActive') { const p = findPl(params.playlistGuid); if (p) state.activeGuid = p.guid; return { success: true, guid: state.activeGuid }; }
      if (method === 'playlist.addPaths') {
        const p = findPl(params.playlistGuid) || findPl(state.activeGuid);
        if (!p) return { success: false };
        let added = 0;
        for (const raw of params.paths || []) {
          const path = String(raw || '');
          if (!path) continue;
          if (/\.m3u8?$/i.test(path) && state.vfs[path]) {
            const lines = String(state.vfs[path]).split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#'));
            for (const line of lines) { p.tracks.push(mkFromPath(line)); added++; }
          } else { p.tracks.push(mkFromPath(path)); added++; }
        }
        return { success: true, addedCount: added };
      }
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
        const p = findPl(params.playlistGuid || params.guid) || findPl(state.activeGuid) || playlists[0];
        const all = p.tracks.map((t) => Object.assign({}, t));
        const start = typeof params.start === 'number' ? params.start : 0;
        const count = typeof params.count === 'number' ? params.count : all.length;
        return { success: true, guid: p.guid, name: p.name, tracks: all.slice(start, start + count), items: all.slice(start, start + count), total: all.length };
      }
      if (method === 'playlist.playTrack') {
        const p = findPl(params.playlistGuid) || findPl(state.activeGuid) || playlists[0];
        const idx = params.index;
        const tr = p && p.tracks[idx];
        state.activeGuid = p ? p.guid : state.activeGuid;
        state.playingGuid = p ? p.guid : '';
        state.playingIndex = typeof idx === 'number' ? idx : -1;
        if (tr) {
          state.current = Object.assign({}, tr);
          state.played.push({ guid: p ? p.guid : '', index: idx, path: tr.path || tr.absolutePath || '' });
          state.emit('playback:trackChanged', { path: state.current.path });
        }
        return { success: true };
      }
      if (method === 'playlist.removeTracks') return { success: true };
      if (method === 'file.write') { if (params.path) state.vfs[params.path] = params.content; return { success: true }; }
      if (method === 'file.read') return state.vfs[params.path] !== undefined ? { success: true, content: state.vfs[params.path] } : { success: false, error: 'not found' };
      if (method === 'file.exists') return { success: true, exists: params.path === '/usr/bin/curl' || params.path === '/usr/bin/python3' || !!state.vfs[params.path] || /^\/music\//.test(String(params.path || '')) };
      if (method === 'file.getInfo') {
        const path = String(params.path || '');
        const exists = path === '/usr/bin/curl' || path === '/usr/bin/python3' || !!state.vfs[path] || /^\/music\//.test(path);
        return { success: true, exists, size: exists ? 4096 : 0 };
      }
      if (method === 'shell.spawn') return { success: false, exitCode: 1 };
      if (method === 'http.get') return { success: false, error: 'mock' };
      return { success: true };
    },
    on(ev, cb) { (state.listeners[ev] = state.listeners[ev] || []).push(cb); },
    off() {},
  };
}

function installFlickerObservers() {
  const state = window.__nb78Obs = {
    artSrc: [], coverSrc: [], bgSrc: [], libBar: [],
    rowAdds: 0, rowRemoves: 0, thumbAdds: 0, thumbRemoves: 0,
    imgAdds: 0, imgRemoves: 0, thumbMut: [], rowMut: [],
  };
  const watchSrc = (id, arr) => {
    const el = document.getElementById(id);
    if (!el) return;
    let last = el.getAttribute('src');
    new MutationObserver(() => {
      const v = el.getAttribute('src');
      if (v !== last) { last = v; arr.push(v); }
    }).observe(el, { attributes: true, attributeFilter: ['src'] });
  };
  watchSrc('art', state.artSrc);
  watchSrc('coverArt', state.coverSrc);
  watchSrc('bgArt', state.bgSrc);
  const lb = document.getElementById('libBarThumb');
  if (lb) {
    let lastBg = lb.style.backgroundImage;
    new MutationObserver(() => {
      const v = lb.style.backgroundImage;
      if (v !== lastBg) { lastBg = v; state.libBar.push(v); }
    }).observe(lb, { attributes: true, attributeFilter: ['style'] });
  }
  const addCounts = (n, sign) => {
    if (n.nodeType !== 1) return;
    if (n.classList.contains('npQRow')) state[sign === 1 ? 'rowAdds' : 'rowRemoves']++;
    if (n.classList.contains('npQThumb')) state[sign === 1 ? 'thumbAdds' : 'thumbRemoves']++;
    if (n.tagName === 'IMG' && n.closest && n.closest('.npQThumb')) state[sign === 1 ? 'imgAdds' : 'imgRemoves']++;
    if (n.querySelector) {
      state[sign === 1 ? 'rowAdds' : 'rowRemoves'] += n.querySelectorAll('.npQRow').length;
      state[sign === 1 ? 'thumbAdds' : 'thumbRemoves'] += n.querySelectorAll('.npQThumb').length;
      state[sign === 1 ? 'imgAdds' : 'imgRemoves'] += n.querySelectorAll('.npQThumb img').length;
    }
  };
  const list = document.getElementById('npQueueList');
  if (list) {
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'childList') {
          for (const n of m.addedNodes) addCounts(n, 1);
          for (const n of m.removedNodes) addCounts(n, -1);
        } else if (m.type === 'attributes') {
          const t = m.target;
          if (t.tagName === 'IMG' && t.closest && t.closest('.npQThumb')) state.thumbMut.push((m.attributeName || '') + ':' + (t.getAttribute('src') || ''));
          else if (t.classList && t.classList.contains('npQThumb')) state.thumbMut.push((m.attributeName || '') + ':' + t.className);
          else if (t.classList && t.classList.contains('npQRow')) state.rowMut.push((m.attributeName || '') + ':' + t.className);
        }
      }
    }).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'class', 'style'] });
  }
  window.__nb78Steady = () => {
    const s = window.__nb78Obs;
    return { rowAdds: s.rowAdds, rowRemoves: s.rowRemoves, thumbAdds: s.thumbAdds, thumbRemoves: s.thumbRemoves, imgAdds: s.imgAdds, imgRemoves: s.imgRemoves, thumbMut: s.thumbMut.length, rowMut: s.rowMut.length };
  };
  window.__nb78Report = () => {
    const s = window.__nb78Obs;
    return {
      artSrc: s.artSrc.slice(), coverSrc: s.coverSrc.slice(), bgSrc: s.bgSrc.slice(), libBar: s.libBar.slice(),
      rowAdds: s.rowAdds, rowRemoves: s.rowRemoves, thumbAdds: s.thumbAdds, thumbRemoves: s.thumbRemoves,
      imgAdds: s.imgAdds, imgRemoves: s.imgRemoves, thumbMut: s.thumbMut.slice(), rowMut: s.rowMut.slice(),
    };
  };
}

async function startSyncPoll(page, url) {
  await page.evaluate((u) => {
    if (window.__nb78Poll) clearInterval(window.__nb78Poll);
    window.__nb78Poll = setInterval(() => {
      try {
        if (window.__amvSyncStatus) window.__amvSyncStatus.report({ url: u }, { state: 'downloading', channel: 'archive', loaded: 1024, total: 8192, pct: 13 });
      } catch (e) {}
    }, 150);
  }, url);
}

async function stopSyncPoll(page) {
  await page.evaluate(() => { if (window.__nb78Poll) { clearInterval(window.__nb78Poll); window.__nb78Poll = 0; } });
}

function nb78AssertFlicker(ok, arg) {
  const { label, rep, steadyDelta, expectedPath, playedPath, playingRow } = arg;
  const uniq = (a) => [...new Set(a.filter((x) => x != null && x !== ''))];
  ok(playedPath === expectedPath, label + ': clicked track actually plays (' + playedPath + ')');
  ok(playingRow === arg.expectedRow, label + ': .playing highlight lands on clicked row (' + playingRow + ')');
  ok(rep.artSrc.length <= 1 && uniq(rep.artSrc).length <= 1, label + ': #art src mutates at most once (' + JSON.stringify(rep.artSrc) + ')');
  ok(rep.coverSrc.length <= 1 && uniq(rep.coverSrc).length <= 1, label + ': #coverArt src mutates at most once (' + JSON.stringify(rep.coverSrc) + ')');
  ok(rep.bgSrc.length <= 1 && uniq(rep.bgSrc).length <= 1, label + ': #bgArt src mutates at most once (' + JSON.stringify(rep.bgSrc) + ')');
  ok(rep.libBar.length <= 1 && uniq(rep.libBar).length <= 1, label + ': #libBarThumb background mutates at most once (' + JSON.stringify(rep.libBar) + ')');
  ok(rep.artSrc.length >= 1 && decodeURIComponent(rep.artSrc[rep.artSrc.length - 1] || '').includes(expectedPath), label + ': main art settled on clicked track cover (' + rep.artSrc[rep.artSrc.length - 1] + ')');
  // The three-section panel drops rows that are no longer current or later, so a track
  // switch may rebuild the list once. Poll ticks after that must leave it untouched.
  const zero = steadyDelta.rowAdds === 0 && steadyDelta.rowRemoves === 0 && steadyDelta.thumbAdds === 0 && steadyDelta.thumbRemoves === 0 && steadyDelta.imgAdds === 0 && steadyDelta.imgRemoves === 0 && steadyDelta.thumbMut === 0 && steadyDelta.rowMut === 0;
  ok(zero, label + ': ZERO queue/thumbnail mutations across polling ticks (' + JSON.stringify(steadyDelta) + ')');
}

async function run() {
  ok(!html.includes('id="libBarLyrics"'), 'static: mystery #libBarLyrics (🎵) button removed from body.html');
  ok(html.includes('#libBarVolMount #libClone_volTrack'), 'static: cloned volume slider CSS rule present');
  ok(html.includes('dcTrackFmt'), 'static: Downcode dcTrackFmt helper present');
  ok(html.includes('fm._bufLabel = fmtLabel'), 'static: Downcode sets fm._bufLabel');
  ok(html.includes('const PL_MAX_CONCURRENT = 2'), 'NB-110 static: playlist download pool cap is 2');
  ok(html.includes('const DC_MAX_PARALLEL = 2'), 'NB-110 static: Downcode download pool cap is 2');
  ok(html.includes('const BUF_MAX_CONCURRENT = 2') && html.includes('const BUF_BATCH_SIZE = 10'), 'NB-110 static: Archive.org prefetch/cache concurrency is 2');
  ok(html.includes('const DL_GLOBAL_MAX_CONCURRENT = 2'), 'NB-110 static: global download scheduler cap is 2');
  ok(html.includes('id="plDlSummary"') && html.includes('function plUpdateDownloadSummary'), 'NB-81 static: playlist download summary UI present');
  ok(html.includes('function plStageAddItems') && html.includes('function plFlushStaged'), 'NB-81 static: staged pending playlist rows present');
  ok(html.includes('id="dcPassBox"') && html.includes('id="dcPassInput"') && /\bid="dcPassInput"[^>]*\btype="password"/.test(html), 'NB-85 static: inline ZIP password prompt markup (#dcPassBox + password input)');
  ok(html.includes('id="dcPassEye"') && html.includes('id="dcPassSubmit"') && html.includes('id="dcPassCancel"') && html.includes('id="dcPassErr"'), 'NB-85 static: ZIP prompt eye toggle, Unlock, Cancel and error slot present');
  ok(html.includes('id="dcArchives"') && html.includes('dcZipRow') && html.includes('dcOpenGdriveZip'), 'NB-85 static: Drive folder ZIP rows + opener present');
  ok(html.includes("'dc.zipWrongPassword'") && html.includes("'dc.zipAesUnsupported'") && html.includes("'dc.zipPasswordTitle'") && html.includes("'dc.zipUnlock'"), 'NB-85 static: VI/EN ZIP password i18n keys present');
  ok(!html.includes('requires 7-Zip') && !html.includes('cần cài 7-Zip (7z) để giải nén'), 'NB-85 static: no 7-Zip requirement message for ZIP AES');
  ok(html.includes('needPassword') && html.includes('badPassword') && html.includes('zip_aes_unsupported'), 'NB-85 static: ZIP password status protocol wired in helper + UI');
  ok(html.includes('position: fixed;'), 'static: #npShell fixed full-viewport sheet');

  const srv = createServer((req, res) => {
    const u = (req.url || '').split('?')[0];
    if (u === '/' || u === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return; }
    if (u === '/~art/track') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#0284c7"/></svg>'); return; }
    res.writeHead(404); res.end('');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const baseUrl = 'http://127.0.0.1:' + srv.address().port + '/';

  const browser = await launchChrome();
  const pageErrors = [];
  const consoleErrors = [];

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const t = msg.text();
        if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) consoleErrors.push(t);
      }
    });
    await page.addInitScript(mockInit, { coverA: COVER_A, coverB: COVER_B });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await sleep(950);
    await page.evaluate(() => { if (window.__amvShell && window.__amvShell.closeNowPlaying) window.__amvShell.closeNowPlaying(); });
    await sleep(450);

    // SECTION 1: Library mode, Duplicate header, Bottom player bar
    const libInit = await page.evaluate(() => {
      const app = document.getElementById('app');
      const bar = document.getElementById('libTopBar');
      const lyricsBtn = document.getElementById('libBarLyrics');
      const volTrack = document.getElementById('libClone_volTrack');
      const volBg = document.getElementById('libClone_volBg');
      const volDb = document.getElementById('libClone_volDb');
      const lang = document.getElementById('langSwitch');
      const fmt = document.getElementById('libBarFmt');
      const title = document.getElementById('libBarTitle');
      return {
        isLibMode: app.classList.contains('amv-lib-mode'),
        topBarDisplay: bar ? getComputedStyle(bar).display : 'missing',
        topBarH: bar ? bar.getBoundingClientRect().height : 0,
        hasLibBarLyrics: !!lyricsBtn,
        volTrackRect: volTrack ? volTrack.getBoundingClientRect() : null,
        volBgRect: volBg ? volBg.getBoundingClientRect() : null,
        volBgColor: volBg ? getComputedStyle(volBg).backgroundColor : '',
        volDbText: volDb ? volDb.textContent.trim() : '',
        langRect: lang ? lang.getBoundingClientRect() : null,
        vh: window.innerHeight, vw: window.innerWidth,
        title: title ? title.textContent.trim() : '',
        fmt: fmt ? fmt.textContent.trim() : '',
      };
    });

    ok(libInit.isLibMode, 'lib: starts in amv-lib-mode');
    const libBg = await page.evaluate(() => {
      const b = window.__amvBg;
      if (!b || typeof b.request !== 'function') return null;
      b.state.inited = true;
      b.request({ src: '', visible: false, c: ['200, 10, 10', '10, 200, 10', '10, 10, 200'] });
      const all = document.querySelectorAll('.bgReveal');
      const el = all[all.length - 1];
      return el ? { clip: el.style.clipPath, transition: el.style.transition } : { none: true };
    });
    ok(libBg && !/circle/.test(libBg.clip || '') && /opacity/.test(libBg.transition || ''), 'bg: library view crossfades the ambient colour (no hard-edged circle wipe)', JSON.stringify(libBg));
    ok(libInit.topBarDisplay === 'none' || libInit.topBarH === 0, 'Bug5: #libTopBar hidden on Playlist view', JSON.stringify({ d: libInit.topBarDisplay, h: libInit.topBarH }));
    ok(!libInit.hasLibBarLyrics, 'Bug7: no mystery #libBarLyrics (🎵) button in #libPlayerBar');
    ok(libInit.volTrackRect && libInit.volTrackRect.width >= 60 && libInit.volTrackRect.height >= 14, 'Bug7: #libClone_volTrack visible (>=60px wide)', JSON.stringify(libInit.volTrackRect));
    ok(libInit.volBgRect && libInit.volBgRect.width >= 60 && libInit.volBgRect.height >= 3 && !/rgba?\(0,\s*0,\s*0,\s*0\)/.test(libInit.volBgColor), 'Bug7: #libClone_volBg track bar visible (>=60x3)', JSON.stringify({ r: libInit.volBgRect, bg: libInit.volBgColor }));
    ok(libInit.langRect && libInit.langRect.bottom <= libInit.vh + 1 && libInit.langRect.right <= libInit.vw + 1, 'bar: VI/EN pill inside viewport', JSON.stringify(libInit.langRect));
    ok(libInit.title && libInit.title !== '—', 'bar: live track title rendered', libInit.title);
    ok(libInit.fmt.includes(' · '), 'bar: live format badge uses dot separator', libInit.fmt);

    for (const nav of ['lib-all', 'lib-albums', 'lib-artists', 'lib-local', 'smart-history', 'smart-fav', 'online-ia', 'online-dc']) {
      await page.click('[data-lib-nav="' + nav + '"]');
      await sleep(220);
      const st = await page.evaluate((target) => {
        const active = [...document.querySelectorAll('#libNav .libNavBtn.on')];
        const bar = document.getElementById('libTopBar');
        const btn = document.querySelector('[data-lib-nav="' + target + '"]');
        return {
          activeCount: active.length,
          targetOn: !!(btn && btn.classList.contains('on')),
          bg: btn ? getComputedStyle(btn).backgroundColor : '',
          topBarHidden: !bar || getComputedStyle(bar).display === 'none' || bar.getBoundingClientRect().height === 0,
        };
      }, nav);
      ok(st.targetOn && st.activeCount === 1, 'Bug6: sidebar nav ' + nav + ' uniquely highlighted', JSON.stringify(st));
      ok(!/rgba?\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(st.bg), 'Bug6: sidebar nav ' + nav + ' has visible highlight bg', st.bg);
      ok(st.topBarHidden, 'Bug5: #libTopBar hidden on ' + nav + ' view');
    }

    const plNames = await page.evaluate(() => [...document.querySelectorAll('#libNav .libNavPlList .libNavBtn')].map((b) => b.textContent.trim()));
    ok(plNames.length >= 2, 'sidebar: dynamic PLAYLISTS populated', JSON.stringify(plNames));
    for (const target of ['Quán', 'Danh sách Archive.org']) {
      const clicked = await page.evaluate((name) => {
        const b = [...document.querySelectorAll('#libNav .libNavPlList .libNavBtn')].find((x) => x.textContent.trim() === name);
        if (b) { b.click(); return true; }
        return false;
      }, target);
      await sleep(260);
      const st = await page.evaluate(() => {
        const on = [...document.querySelectorAll('#libNav .libNavBtn.on')];
        const bar = document.getElementById('libTopBar');
        return {
          onCount: on.length,
          onText: on[0] ? on[0].textContent.trim() : '',
          onBg: on[0] ? getComputedStyle(on[0]).backgroundColor : '',
          topBarHidden: !bar || getComputedStyle(bar).display === 'none' || bar.getBoundingClientRect().height === 0,
        };
      });
      ok(clicked && st.onCount === 1 && st.onText === target, 'Bug6: playlist ' + target + ' highlighted uniquely on click', JSON.stringify(st));
      ok(st.topBarHidden, 'Bug5: #libTopBar hidden on playlist ' + target);
    }

    const barEmojis = await page.evaluate(() => document.getElementById('libPlayerBar').textContent);
    ok(!barEmojis.includes('🎵') && !barEmojis.includes('🎶'), 'Bug7: no 🎵 emoji anywhere inside #libPlayerBar');

    if (SHOT_DIR) {
      await page.screenshot({ path: join(SHOT_DIR, 'nb76-playlist-sidebar.png') });
      console.log('SHOT nb76-playlist-sidebar.png');
    }

    // SECTION 2: Bug 8 — Real Downcode G-Drive flow (#dcCode + #dcSubmit)
    await page.click('[data-lib-nav="online-dc"]');
    await sleep(260);
    await page.fill('#dcCode', '8537-4398');
    await page.click('#dcSubmit');
    await sleep(600);
    const dcCheck = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#dcTracks .dcTrk')];
      const labels = rows.map((r) => (r.querySelector('.iaFmtLbl')?.textContent || '').trim());
      const title = (document.getElementById('dcTitle')?.textContent || '').trim();
      return { rowCount: rows.length, labels, title };
    });
    ok(dcCheck.rowCount === 5, 'Bug8: Downcode G-Drive album renders 5 track rows', JSON.stringify(dcCheck));
    ok(dcCheck.labels.length === 5 && dcCheck.labels.every((x) => x.length > 0), 'Bug8: ALL 5 Downcode rows show non-empty format badge', JSON.stringify(dcCheck.labels));
    ok(dcCheck.labels[0] === '(0%) - FLAC' && dcCheck.labels[1] === '(0%) - WAV' && dcCheck.labels[2] === '(0%) - MP3' && dcCheck.labels[3] === '(0%) - ALAC' && dcCheck.labels[4] === '(0%) - DSF', 'Bug8: exact labels (0%) - FLAC, WAV, MP3, ALAC, DSF', JSON.stringify(dcCheck.labels));
    const dcPassUi = await page.evaluate(() => {
      const box = document.getElementById('dcPassBox');
      const inp = document.getElementById('dcPassInput');
      return {
        exists: !!box, hidden: !!(box && box.hidden), type: inp ? inp.type : '',
        eye: !!document.getElementById('dcPassEye'), submit: !!document.getElementById('dcPassSubmit'), cancel: !!document.getElementById('dcPassCancel'),
        archives: !!document.getElementById('dcArchives'),
      };
    });
    ok(dcPassUi.exists && dcPassUi.hidden && dcPassUi.type === 'password' && dcPassUi.eye && dcPassUi.submit && dcPassUi.cancel, 'NB-85 UI: ZIP password prompt hidden by default with password input + controls', JSON.stringify(dcPassUi));
    ok(dcPassUi.archives, 'NB-85 UI: Downcode folder archive container present');

    if (SHOT_DIR) {
      await page.screenshot({ path: join(SHOT_DIR, 'nb76-downcode-fmt.png') });
      console.log('SHOT nb76-downcode-fmt.png');
    }

    // SECTION 3: Bug 4 — Smooth slide-up / slide-down animation
    await page.evaluate(() => { if (window.__amvShell && window.__amvShell.replaceQueue) window.__amvShell.replaceQueue([], 0); });
    await page.evaluate(({ coverA, coverB }) => {
      if (window.__amvShell && window.__amvShell.replaceQueue) {
        window.__amvShell.replaceQueue([
          { path: '/music/cao-thai-son/01.flac', title: 'Dieu Ngot Ngao Nhat', artist: 'Cao Thai Son', duration: 295, cover: coverA },
          { path: '/music/cao-thai-son/02.flac', title: 'Anh Se Khong Niu Keo', artist: 'Cao Thai Son', duration: 313, cover: coverA },
          { path: '/music/cao-thai-son/03.wav', title: 'Giac Mo Khong Co That', artist: 'Cao Thai Son', duration: 338, cover: coverB },
          { path: '/music/cao-thai-son/04.flac', title: 'Anh Sai Roi', artist: 'Cao Thai Son', duration: 299, cover: coverA },
        ], 0, { source: 'test-album' });
      }
    }, { coverA: COVER_A, coverB: COVER_B });
    await sleep(150);

    const closedSheet = await page.evaluate(() => {
      const np = document.getElementById('npShell');
      const cs = getComputedStyle(np);
      const r = np.getBoundingClientRect();
      return { position: cs.position, transitionProperty: cs.transitionProperty, transitionDuration: cs.transitionDuration, top: Math.round(r.top), rawTop: r.top, vh: window.innerHeight };
    });
    ok(closedSheet.position === 'fixed', 'Bug4: #npShell is position: fixed', closedSheet.position);
    ok(closedSheet.transitionProperty.includes('transform'), 'Bug4: #npShell transition-property includes transform', closedSheet.transitionProperty);
    ok(parseFloat(closedSheet.transitionDuration) > 0, 'Bug4: #npShell transition-duration > 0', closedSheet.transitionDuration);
    ok(closedSheet.top >= closedSheet.vh - 2, 'Bug4: closed #npShell off-screen at bottom', JSON.stringify(closedSheet));

    await page.click('#libBarStageBtn');
    await sleep(280);
    const midUp = await page.evaluate(() => document.getElementById('npShell').getBoundingClientRect().top);
    await sleep(1000);
    const openSheet = await page.evaluate(() => {
      const r = document.getElementById('npShell').getBoundingClientRect();
      return {
        top: Math.round(r.top),
        rawTop: r.top,
        stageMode: document.getElementById('app').classList.contains('amv-stage-mode'),
      };
    });
    ok(openSheet.stageMode && openSheet.top === 0, 'Bug4: opened #npShell slides to top === 0', JSON.stringify(openSheet));
    const stageBg = await page.evaluate(() => {
      const b = window.__amvBg;
      if (!b || typeof b.request !== 'function') return null;
      b.request({ src: '', visible: false, c: ['10, 120, 200', '200, 120, 10', '120, 10, 200'] });
      const all = document.querySelectorAll('.bgReveal');
      const el = all[all.length - 1];
      return el ? { clip: el.style.clipPath, transition: el.style.transition } : { none: true };
    });
    ok(stageBg && /circle/.test(stageBg.clip || '') && /clip-path/.test(stageBg.transition || ''), 'bg: Now Playing stage keeps the radial reveal from the disc', JSON.stringify(stageBg));
    ok(midUp > openSheet.rawTop && midUp < closedSheet.rawTop, 'Bug4: slide-UP animates smoothly through mid-viewport', 'midUp=' + midUp + ' start=' + closedSheet.rawTop + ' end=' + openSheet.rawTop);

    // SECTION 4: Bug 1, 2, 3 — Now Playing Queue open/closed, Artwork, No idle '...', No overlap
    await sleep(250);
    const qOpenCheck = await page.evaluate(() => {
      const panel = document.getElementById('npQueuePanel');
      const stage = document.getElementById('stage');
      const art = document.getElementById('artModeSwitch');
      const lyr = document.getElementById('lyricsBtn');
      const tb = document.querySelector('.npStageToolbar');
      const rows = [...document.querySelectorAll('#npQueueList .npQRow')];
      const thumbs = rows.map((r) => {
        const img = r.querySelector('.npQThumb img');
        return { hasImg: !!img, natW: img ? img.naturalWidth : 0, visible: img ? getComputedStyle(img).display !== 'none' : false };
      });
      const visibleIdleEllipsis = rows.filter((r) => {
        const p = r.querySelector('.npQSyncPill');
        if (!p) return false;
        const st = getComputedStyle(p);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
        const t = p.textContent.trim();
        return t === '…' || t === '...' || t === '';
      }).length;
      const titles = rows.map((r) => (r.querySelector('.npQTt')?.textContent || '').trim());
      return {
        panelOpen: panel.classList.contains('open'),
        stageRect: stage.getBoundingClientRect(),
        artRect: art ? art.getBoundingClientRect() : null,
        lyrRect: lyr ? lyr.getBoundingClientRect() : null,
        tbRect: tb ? tb.getBoundingClientRect() : null,
        vh: window.innerHeight, rowCount: rows.length, thumbs, visibleIdleEllipsis, titles,
      };
    });

    ok(qOpenCheck.panelOpen, 'queue: #npQueuePanel starts open');
    ok(qOpenCheck.rowCount >= 2, 'queue: renders queue rows', String(qOpenCheck.rowCount));
    ok(qOpenCheck.thumbs.every((t) => t.hasImg && t.visible && t.natW > 0), 'Bug1: every .npQThumb renders real loaded album art <img>', JSON.stringify(qOpenCheck.thumbs));
    ok(qOpenCheck.visibleIdleEllipsis === 0, 'Bug1: ZERO idle ellipsis/empty pills in queue rows', String(qOpenCheck.visibleIdleEllipsis));
    const eqInRow = await page.evaluate(() => { const eq = document.querySelector('#npQueueList .npQRow.playing .eq'); if (!eq) return { ok: true, none: true }; const r = eq.getBoundingClientRect(); const row = eq.closest('.npQRow').getBoundingClientRect(); return { ok: r.top >= row.top - 2 && r.bottom <= row.bottom + 2, eqTop: Math.round(r.top), rowTop: Math.round(row.top) }; });
    ok(eqInRow.ok, 'Bug1: playing equalizer stays inside its .npQRow (never floats onto header)', JSON.stringify(eqInRow));
    ok(qOpenCheck.titles.every((t) => !t.includes('/tmp/') && !t.includes('%20')), 'Bug1: clean decoded titles in queue', JSON.stringify(qOpenCheck.titles));
    ok(Math.abs(qOpenCheck.stageRect.top) <= 16 && qOpenCheck.stageRect.height >= qOpenCheck.vh - 40, 'Bug2: #stage fills viewport height from top with queue open', JSON.stringify(qOpenCheck.stageRect));
    ok(qOpenCheck.artRect && qOpenCheck.tbRect && !rectsOverlap(qOpenCheck.artRect, qOpenCheck.tbRect, 2), 'Bug3: #artModeSwitch clears .npStageToolbar (queue open)', JSON.stringify({ art: qOpenCheck.artRect, tb: qOpenCheck.tbRect }));

    if (SHOT_DIR) {
      await page.screenshot({ path: join(SHOT_DIR, 'nb76-stage-queue-open.png') });
      console.log('SHOT nb76-stage-queue-open.png');
    }

    await page.click('#npQueueToggleBtn');
    await sleep(1000);
    const qClosedCheck = await page.evaluate(() => {
      const panel = document.getElementById('npQueuePanel');
      const stage = document.getElementById('stage');
      const art = document.getElementById('artModeSwitch');
      const lyr = document.getElementById('lyricsBtn');
      const tb = document.querySelector('.npStageToolbar');
      const btn = document.getElementById('npQueueToggleBtn');
      return {
        panelOpen: panel.classList.contains('open'),
        ariaExpanded: btn ? btn.getAttribute('aria-expanded') : '',
        stageRect: stage.getBoundingClientRect(),
        artRect: art ? art.getBoundingClientRect() : null,
        lyrRect: lyr ? lyr.getBoundingClientRect() : null,
        tbRect: tb ? tb.getBoundingClientRect() : null,
        vh: window.innerHeight,
      };
    });
    ok(!qClosedCheck.panelOpen && qClosedCheck.ariaExpanded === 'false', 'Bug2: clicking #npQueueToggleBtn closes queue panel');
    ok(Math.abs(qClosedCheck.stageRect.top) <= 16 && qClosedCheck.stageRect.height >= qClosedCheck.vh - 40, 'Bug2: #stage stays locked at top & full height when queue CLOSED', JSON.stringify(qClosedCheck.stageRect));
    ok(qClosedCheck.artRect && qClosedCheck.tbRect && !rectsOverlap(qClosedCheck.artRect, qClosedCheck.tbRect, 2), 'Bug3: #artModeSwitch clears .npStageToolbar (queue closed)', JSON.stringify({ art: qClosedCheck.artRect, tb: qClosedCheck.tbRect }));

    if (SHOT_DIR) {
      await page.screenshot({ path: join(SHOT_DIR, 'nb76-stage-queue-closed.png') });
      console.log('SHOT nb76-stage-queue-closed.png');
    }

    for (const vw of [900, 1440]) {
      await page.setViewportSize({ width: vw, height: 760 });
      await sleep(150);
      for (const open of [false, true]) {
        await page.evaluate((wantOpen) => {
          const p = document.getElementById('npQueuePanel');
          if (p.classList.contains('open') !== wantOpen) document.getElementById('npQueueToggleBtn').click();
        }, open);
        await sleep(1000);
        const geo = await page.evaluate(() => ({
          stageTop: Math.round(document.getElementById('stage').getBoundingClientRect().top),
          art: document.getElementById('artModeSwitch').getBoundingClientRect(),
          lyr: document.getElementById('lyricsBtn').getBoundingClientRect(),
          tb: document.querySelector('.npStageToolbar').getBoundingClientRect(),
        }));
        ok(Math.abs(geo.stageTop) <= 16, 'responsive ' + vw + 'px (queue=' + open + '): #stage pinned near top', String(geo.stageTop));
        ok(!rectsOverlap(geo.art, geo.tb, 1), 'responsive ' + vw + 'px (queue=' + open + '): artModeSwitch clears toolbar');
      }
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await sleep(100);
    await page.click('#npCollapseBtn');
    await sleep(280);
    const midDown = await page.evaluate(() => document.getElementById('npShell').getBoundingClientRect().top);
    await sleep(1000);
    const afterDown = await page.evaluate(() => {
      const r = document.getElementById('npShell').getBoundingClientRect();
      return {
        libMode: document.getElementById('app').classList.contains('amv-lib-mode'),
        top: Math.round(r.top),
        rawTop: r.top,
        vh: window.innerHeight,
      };
    });
    ok(midDown > openSheet.rawTop && midDown < afterDown.rawTop, 'Bug4: slide-DOWN animates smoothly through mid-viewport', 'midDown=' + midDown + ' start=' + openSheet.rawTop + ' end=' + afterDown.rawTop);
    ok(afterDown.libMode && afterDown.top >= afterDown.vh - 2, 'Bug4: collapse returns to amv-lib-mode with #npShell off-screen', JSON.stringify(afterDown));

    // SECTION 4b: NB-87 choreographed Library <-> Now Playing transition
    {
      const shotDir87 = process.env.NB87_SHOT_DIR || '';
      await page.evaluate(() => { window.__amvShell.closeNowPlaying(); });
      await sleep(1100);
      const r87 = () => page.evaluate(() => {
        const rect = (id) => {
          const el = document.getElementById(id);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { x: b.left, y: b.top, w: b.width, h: b.height, right: b.right, bottom: b.bottom };
        };
        const op = (id) => { const el = document.getElementById(id); return el ? parseFloat(getComputedStyle(el).opacity) : -1; };
        const st = document.getElementById('stage');
        const sb = st ? st.getBoundingClientRect() : null;
        return {
          nav: rect('libNav'), main: rect('libMain'), bar: rect('libPlayerBar'), np: rect('npShell'),
          navOp: op('libNav'), mainOp: op('libMain'), barOp: op('libPlayerBar'), npOp: op('npShell'),
          stage: sb ? { top: sb.top, height: sb.height } : null,
          vw: window.innerWidth, vh: window.innerHeight,
          scrollW: document.documentElement.scrollWidth,
        };
      });
      const base87 = await r87();
      ok(base87.np && base87.np.y >= base87.vh - 2, 'NB-87: starts with #npShell parked below viewport', JSON.stringify(base87.np));

      await page.click('#libBarArtBtn');
      await sleep(280);
      const midOpen = await r87();
      if (shotDir87) await page.screenshot({ path: join(shotDir87, 'nb87-mid-open.png') });
      ok(midOpen.nav && midOpen.nav.x < 0, 'NB-87: mid-open #libNav slides out left (x < 0)', JSON.stringify(midOpen.nav));
      ok(midOpen.main && midOpen.main.x > base87.main.x + base87.main.w * 0.04, 'NB-87: mid-open #libMain slides out right', JSON.stringify({ base: base87.main, mid: midOpen.main }));
      ok(midOpen.np && midOpen.np.y > 0 && midOpen.np.y < midOpen.vh, 'NB-87: mid-open #npShell rises from bottom', JSON.stringify(midOpen.np));
      ok(midOpen.bar && midOpen.bar.y > base87.bar.y + 0.5 && midOpen.barOp < 1, 'NB-87: mid-open #libPlayerBar slides down + fades', JSON.stringify({ base: base87.bar, mid: midOpen.bar, op: midOpen.barOp }));
      ok(midOpen.navOp < 1 && midOpen.mainOp < 1 && midOpen.npOp > 0, 'NB-87: mid-open parts fade while sheet fades in', JSON.stringify({ nav: midOpen.navOp, main: midOpen.mainOp, np: midOpen.npOp }));

      await sleep(1100);
      const openDone = await r87();
      if (shotDir87) await page.screenshot({ path: join(shotDir87, 'nb87-open-done.png') });
      ok(Math.round(openDone.np.y) === 0, 'NB-87: opened #npShell rests at top 0', JSON.stringify(openDone.np));
      ok(openDone.stage && Math.abs(openDone.stage.top) <= 16 && openDone.stage.height >= openDone.vh - 40, 'NB-87: opened #stage locked at top and full height', JSON.stringify(openDone.stage));
      ok(openDone.scrollW <= openDone.vw, 'NB-87: opened has no horizontal overflow (' + openDone.scrollW + ' <= ' + openDone.vw + ')');

      await page.click('#npCollapseBtn');
      await sleep(280);
      const midClose = await r87();
      if (shotDir87) await page.screenshot({ path: join(shotDir87, 'nb87-mid-close.png') });
      ok(midClose.np && midClose.np.y > 0 && midClose.np.y < midClose.vh, 'NB-87: mid-close #npShell slides down', JSON.stringify(midClose.np));
      ok(midClose.nav && midClose.nav.x < base87.nav.x && midClose.nav.x < 0, 'NB-87: mid-close #libNav returns from left', JSON.stringify(midClose.nav));
      ok(midClose.main && midClose.main.x > base87.main.x + base87.main.w * 0.04, 'NB-87: mid-close #libMain returns from right', JSON.stringify({ base: base87.main, mid: midClose.main }));
      ok(midClose.bar && midClose.bar.y > base87.bar.y && midClose.barOp < 1, 'NB-87: mid-close #libPlayerBar returns upward', JSON.stringify({ base: base87.bar, mid: midClose.bar, op: midClose.barOp }));

      await sleep(1100);
      const closeDone = await page.evaluate(() => {
        const rect = (id) => {
          const el = document.getElementById(id);
          const b = el.getBoundingClientRect();
          return { x: b.left, y: b.top, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2 };
        };
        const ids = ['libNav', 'libMain', 'libPlayerBar'];
        const out = { vw: window.innerWidth, scrollW: document.documentElement.scrollWidth, parts: {} };
        for (const id of ids) {
          const el = document.getElementById(id);
          const r = rect(id);
          const h = document.elementFromPoint(r.cx, r.cy);
          out.parts[id] = { x: r.x, y: r.y, w: r.w, h: r.h, op: parseFloat(getComputedStyle(el).opacity), hit: !!(h && (el === h || el.contains(h))) };
        }
        return out;
      });
      const basePart = (id) => (id === 'libNav' ? base87.nav : id === 'libMain' ? base87.main : base87.bar);
      for (const id of ['libNav', 'libMain', 'libPlayerBar']) {
        const a = closeDone.parts[id], b0 = basePart(id);
        ok(Math.abs(a.x - b0.x) <= 1 && Math.abs(a.y - b0.y) <= 1 && Math.abs(a.w - b0.w) <= 1 && Math.abs(a.h - b0.h) <= 1, 'NB-87: close restores #' + id + ' geometry', JSON.stringify({ base: b0, done: a }));
        ok(a.op === 1, 'NB-87: close restores #' + id + ' opacity 1 (' + a.op + ')');
        ok(a.hit, 'NB-87: close leaves #' + id + ' clickable (elementFromPoint)');
      }
      ok(closeDone.scrollW <= closeDone.vw, 'NB-87: closed library has no horizontal overflow (' + closeDone.scrollW + ' <= ' + closeDone.vw + ')');

      // Rapid toggle: interrupt CSS transitions repeatedly; UI must settle cleanly without errors.
      const errStart = pageErrors.length + consoleErrors.length;
      await page.evaluate(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const s = window.__amvShell;
        s.openNowPlaying(); await wait(45);
        s.closeNowPlaying(); await wait(45);
        s.openNowPlaying(); await wait(45);
        s.closeNowPlaying(); await wait(45);
        s.openNowPlaying();
      });
      await sleep(1200);
      const rapidStage = await r87();
      ok(Math.abs(rapidStage.np.y) <= 1 && Math.abs(rapidStage.stage.top) <= 16 && rapidStage.stage.height >= rapidStage.vh - 40, 'NB-87: rapid toggle settles cleanly on Player', JSON.stringify({ np: rapidStage.np, stage: rapidStage.stage }));
      ok(rapidStage.navOp === 0 && rapidStage.mainOp === 0 && rapidStage.barOp === 0 && rapidStage.npOp === 1, 'NB-87: rapid toggle Player parts fully offscreen/faded', JSON.stringify({ nav: rapidStage.navOp, main: rapidStage.mainOp, bar: rapidStage.barOp, np: rapidStage.npOp }));
      await page.evaluate(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const s = window.__amvShell;
        s.closeNowPlaying(); await wait(45);
        s.openNowPlaying(); await wait(45);
        s.closeNowPlaying(); await wait(45);
        s.openNowPlaying(); await wait(45);
        s.closeNowPlaying();
      });
      await sleep(1200);
      const rapidLib = await page.evaluate(() => {
        const parts = ['libNav', 'libMain', 'libPlayerBar'].map((id) => {
          const el = document.getElementById(id), b = el.getBoundingClientRect();
          const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return { id, x: b.left, y: b.top, op: parseFloat(getComputedStyle(el).opacity), hit: !!(h && (el === h || el.contains(h))) };
        });
        const np = document.getElementById('npShell');
        return { parts, npTop: Math.round(np.getBoundingClientRect().top), vh: window.innerHeight, lib: document.getElementById('app').classList.contains('amv-lib-mode') };
      });
      ok(rapidLib.lib && rapidLib.npTop >= rapidLib.vh - 2 && rapidLib.parts.every((p) => p.op === 1 && p.hit), 'NB-87: rapid toggle settles cleanly back on Library', JSON.stringify(rapidLib));
      ok(pageErrors.length + consoleErrors.length === errStart, 'NB-87: rapid toggle has zero pageerror/console.error');
    }

    // SECTION 5: NB-77 Chrome E2E — clicking an offset Now Playing queue row plays the exact displayed track
    {
      const ctxQ = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctxQ.addInitScript(queueClickMockInit);
      const pq = await ctxQ.newPage();
      pq.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
      pq.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const t = msg.text();
        if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) consoleErrors.push(t);
      });
      await pq.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await pq.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
      await sleep(2400);

      const expectTrack = await pq.evaluate(() => {
        const s = window.__qmock;
        const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
        const mkItem = (t, extra) => Object.assign({ path: t.path, local: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration }, extra || {});
        // Playback queue holds the full 10-track active playlist (3 albums) ...
        window.__amvNb65.setQueue(main.map((t) => mkItem(t)), 0, 'Main Playlist');
        // ... while the Now Playing panel shows an album-scoped subset offset to playlist indices [5,6,7].
        window.__amvNowPlaying.adoptQueue([5, 6, 7].map((idx) => mkItem(main[idx], { playlistGuid: 'pl-main', index: idx })), 0, { title: 'Album Scoped', playlistGuid: 'pl-main' });
        window.__amvShell.openNowPlaying();
        return { expected: main[6].path, row0: main[5].path, wrongIndex1: main[1].path, wrongIndex2: main[2].path };
      });
      await sleep(600);
      await pq.evaluate(() => {
        const p = document.getElementById('npQueuePanel');
        if (p && !p.classList.contains('open')) document.getElementById('npQueueToggleBtn').click();
      });
      await sleep(450);

      const before = await pq.evaluate(() => {
        const rows = [...document.querySelectorAll('#npQueueList .npQRow')];
        return {
          count: rows.length,
          titles: rows.map((r) => (r.querySelector('.npQTt')?.textContent || '').trim()),
          dataI: rows.map((r) => r.dataset.i),
          playing: rows.findIndex((r) => r.classList.contains('playing')),
          activePlaylistTracks: window.__qmock.playlists.find((p) => p.guid === 'pl-main').tracks.length,
        };
      });
      ok(before.count === 3 && before.activePlaylistTracks === 10, 'NB-77 E2E: 10-track multi-album playlist, 3-row offset queue rendered', JSON.stringify(before));
      ok(before.titles.includes('Track 06') && before.titles.includes('Track 07') && before.titles.includes('Track 08'), 'NB-77 E2E: queue rows display the offset subset tracks', JSON.stringify(before.titles));

      await pq.evaluate(() => { window.__qmock.played.length = 0; });
      await pq.dblclick('#npQueueList .npQRow[data-i="1"]');
      await pq.waitForFunction(() => window.__qmock.played.length > 0, null, { timeout: 6000 });
      await sleep(150);
      const e2e = await pq.evaluate(() => {
        const played = window.__qmock.played.slice();
        const last = played[played.length - 1];
        const rows = [...document.querySelectorAll('#npQueueList .npQRow')];
        return {
          last,
          qIndex: window.__amvNowPlaying.getQueue().index,
          aqIndex: window.__amvQueue.queue() ? window.__amvQueue.queue().index : -1,
          playingRow: Number(document.querySelector('#npQueueList .npQRow.playing')?.dataset.i),
          currentPath: window.__qmock.current ? window.__qmock.current.path : '',
          titles: rows.map((r) => (r.querySelector('.npQTt')?.textContent || '').trim()),
        };
      });
      ok(e2e.last.path === expectTrack.expected, 'NB-77 E2E: playback request targets exact displayed track path ' + expectTrack.expected + ' (got ' + e2e.last.path + ')');
      ok(e2e.last.path !== expectTrack.wrongIndex1 && e2e.last.path !== expectTrack.wrongIndex2 && e2e.last.path !== expectTrack.row0, 'NB-77 E2E: row 1 never plays playlist index 1/2 or another queue row');
      ok(e2e.last.index === 1 && e2e.currentPath === expectTrack.expected, 'NB-77 E2E: playback request index 1 carries displayed track', JSON.stringify(e2e.last));
      ok(e2e.qIndex === 1 && e2e.aqIndex === 1, 'NB-77 E2E: panel + playback queue index move to row 1 (' + e2e.qIndex + '/' + e2e.aqIndex + ')');
      ok(e2e.playingRow === 1, 'NB-77 E2E: .playing highlight moves to clicked row 1 (' + e2e.playingRow + ')');
      const queueTitles = await pq.evaluate(() => window.__amvNowPlaying.getQueue().tracks.map((t) => t.title).join('|'));
      ok(queueTitles === 'Track 06|Track 07|Track 08', 'NB-77 E2E: queue contents stay intact (not re-seeded to a wrong song)', queueTitles);

      await ctxQ.close();
    }

    // SECTION 6: marquee titles
    const LONG = 'Lien Khuc Xuan Nay Con Khong Ve va Ngay Xuan Vui Cuoi Remastered Live 1962 '.repeat(3).trim();
    const barState = () => page.evaluate(() => {
      const el = document.getElementById('libBarTitle');
      const span = el.firstElementChild;
      return { run: el.classList.contains('mqRun'), anims: span ? span.getAnimations().length : 0, title: el.title, ws: getComputedStyle(el).whiteSpace };
    });
    await page.click('[data-lib-nav="lib-all"]');
    await page.evaluate((t) => { document.getElementById('title').textContent = t; }, LONG);
    await sleep(800);
    let mq = await barState();
    ok(mq.run && mq.anims === 1, 'marquee: long bar title scrolls', JSON.stringify(mq));
    ok(mq.title === LONG, 'marquee: long bar title has full tooltip', mq.title);

    const mutations = await page.evaluate(() => new Promise((resolve) => {
      let n = 0;
      const mo = new MutationObserver((list) => { n += list.length; });
      mo.observe(document.getElementById('libBarTitle'), { subtree: true, childList: true, attributes: true, characterData: true });
      setTimeout(() => { mo.disconnect(); resolve(n); }, 1200);
    }));
    ok(mutations === 0, 'marquee: settles without mutation loop', String(mutations));

    await page.evaluate(() => { document.getElementById('title').textContent = 'Short'; });
    await sleep(800);
    mq = await barState();
    ok(!mq.run && mq.anims === 0 && !mq.title, 'marquee: short title stays still', JSON.stringify(mq));

    const ROW = '#plList .plRow:not(.playing)';
    await page.mouse.move(0, 0);
    await page.evaluate(({ sel, text }) => { document.querySelector(sel + ' .tt').textContent = text; }, { sel: ROW, text: LONG });
    await sleep(300);
    const rowRun = () => page.evaluate((sel) => document.querySelector(sel + ' .tt').classList.contains('mqRun'), ROW);
    ok(!(await rowRun()), 'marquee: idle row does not scroll');
    await page.hover(ROW);
    await sleep(300);
    ok(await rowRun(), 'marquee: hovered row scrolls');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate((t) => { document.getElementById('title').textContent = t; }, LONG);
    await sleep(800);
    mq = await barState();
    ok(!mq.run && mq.anims === 0 && mq.ws === 'normal', 'marquee: reduced motion wraps instead of scrolling', JSON.stringify(mq));
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // SECTION 7: NB-78 Chrome E2E — no cover-art flicker / thumbnail DOM thrash on track switch + polling
    {
      const ctx78 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      await ctx78.addInitScript(queueClickMockInit);
      const p78 = await ctx78.newPage();
      const errs78 = [], conErr78 = [];
      p78.on('pageerror', (e) => errs78.push(String(e.message || e)));
      p78.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const t = msg.text();
        if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErr78.push(t);
      });
      await p78.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await p78.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
      await sleep(2400);
      await p78.evaluate(() => {
        const s = window.__qmock;
        const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
        const mkItem = (t) => ({ path: t.path, local: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration });
        window.__amvNb65.setQueue(main.map(mkItem), 0, 'Main Playlist');
        window.__amvNowPlaying.adoptQueue(main.map(mkItem), 0, { title: 'Main Playlist' });
        window.__amvShell.openNowPlaying();
        const p = document.getElementById('npQueuePanel');
        if (p && !p.classList.contains('open')) document.getElementById('npQueueToggleBtn').click();
      });
      await sleep(900);
      await p78.waitForFunction(() => {
        const imgs = [...document.querySelectorAll('#npQueueList .npQThumb img')];
        return imgs.length >= 10 && imgs.every((i) => i.complete && i.naturalWidth > 0);
      }, null, { timeout: 10000 });
      await p78.evaluate(installFlickerObservers);
      await startSyncPoll(p78, '/music/album-2/04.flac');
      await sleep(350);
      await p78.evaluate(() => {
        window.__qmock.played.length = 0;
        document.querySelector('#npQueueList .npQRow[data-i="3"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      await p78.waitForFunction(() => window.__qmock.played.length > 0, null, { timeout: 6000 });
      await sleep(900);
      const s0q = await p78.evaluate(() => window.__nb78Steady());
      await sleep(2200);
      const s1q = await p78.evaluate(() => window.__nb78Steady());
      const repq = await p78.evaluate(() => window.__nb78Report());
      const infq = await p78.evaluate(() => ({
        playedPath: ((window.__qmock.played.slice(-1)[0]) || {}).path || '',
        playingRow: Number((document.querySelector('#npQueueList .npQRow.playing') || { dataset: {} }).dataset.i),
        qIndex: window.__amvNowPlaying.getQueue().index,
        rowTitles: [...document.querySelectorAll('#npQueueList .npQRow .npQTt')].map((x) => x.textContent),
        queueLen: window.__amvNowPlaying.getQueue().tracks.length,
        thumbsLoaded: (() => { const imgs = [...document.querySelectorAll('#npQueueList .npQThumb img')]; return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0); })(),
      }));
      const dq = {};
      for (const k of Object.keys(s1q)) dq[k] = s1q[k] - s0q[k];
      nb78AssertFlicker(ok, {
        label: 'NB-78 E2E queue click', rep: repq, steadyDelta: dq,
        expectedPath: '/music/album-2/04.flac', expectedRow: 3,
        playedPath: infq.playedPath, playingRow: infq.playingRow,
      });
      ok(infq.qIndex === 3, 'NB-78 E2E queue click: queue index follows clicked row 3 (' + infq.qIndex + ')');
      ok(infq.rowTitles[0] === 'Track 04' && infq.queueLen === 10, 'NB-78 E2E queue click: queue rows stay intact');
      ok(infq.thumbsLoaded, 'NB-78 E2E queue click: every thumbnail still loaded after polling ticks');
      ok(errs78.length === 0, 'NB-78 E2E queue click: zero uncaught pageerrors (' + errs78.join(' | ') + ')');
      ok(conErr78.length === 0, 'NB-78 E2E queue click: zero console.errors (' + conErr78.join(' | ') + ')');
      await stopSyncPoll(p78);
      await ctx78.close();
    }
    {
      const ctx79 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      await ctx79.addInitScript(queueClickMockInit);
      const p79 = await ctx79.newPage();
      const errs79 = [], conErr79 = [];
      p79.on('pageerror', (e) => errs79.push(String(e.message || e)));
      p79.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const t = msg.text();
        if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErr79.push(t);
      });
      await p79.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await p79.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
      await sleep(2400);
      await p79.waitForFunction(() => {
        const row = document.querySelector('#plList .plRow[data-index="4"]');
        return !!(row && row.style.display !== 'none' && row.querySelector('.playMini'));
      }, null, { timeout: 8000 });
      await p79.evaluate(installFlickerObservers);
      await startSyncPoll(p79, '/music/album-2/05.flac');
      await sleep(350);
      await p79.evaluate(() => {
        window.__qmock.played.length = 0;
        const row = document.querySelector('#plList .plRow[data-index="4"]');
        if (!row) throw new Error('missing playlist row 4');
        row.querySelector('.playMini').click();
      });
      await p79.waitForFunction(() => window.__qmock.played.length > 0, null, { timeout: 6000 });
      await sleep(900);
      const s0p = await p79.evaluate(() => window.__nb78Steady());
      await sleep(2200);
      const s1p = await p79.evaluate(() => window.__nb78Steady());
      const repp = await p79.evaluate(() => window.__nb78Report());
      const infop = await p79.evaluate(() => ({
        playedPath: ((window.__qmock.played.slice(-1)[0]) || {}).path || '',
        playingRow: Number((document.querySelector('#npQueueList .npQRow.playing') || { dataset: {} }).dataset.i),
        qIndex: window.__amvNowPlaying.getQueue().index,
      }));
      const dp = {};
      for (const k of Object.keys(s1p)) dp[k] = s1p[k] - s0p[k];
      nb78AssertFlicker(ok, {
        label: 'NB-78 E2E playlist click', rep: repp, steadyDelta: dp,
        expectedPath: '/music/album-2/05.flac', expectedRow: 4,
        playedPath: infop.playedPath, playingRow: infop.playingRow,
      });
      ok(infop.qIndex === 4, 'NB-78 E2E playlist click: queue follows playlist row 4 (' + infop.qIndex + ')');
      ok(errs79.length === 0, 'NB-78 E2E playlist click: zero uncaught pageerrors (' + errs79.join(' | ') + ')');
      ok(conErr79.length === 0, 'NB-78 E2E playlist click: zero console.errors (' + conErr79.join(' | ') + ')');
      await stopSyncPoll(p79);
      await ctx79.close();
    }

    // SECTION 8: NB-80 — Library player bar sleep timer (Hẹn giờ tắt nhạc)
    {
      const ctxS = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctxS.addInitScript(queueClickMockInit);
      const ps = await ctxS.newPage();
      const errsS = [], conErrS = [];
      ps.on('pageerror', (e) => errsS.push(String(e.message || e)));
      ps.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const t = msg.text();
        if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErrS.push(t);
      });
      await ps.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await ps.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
      await sleep(2300);

      const hasTxt = (s) => typeof s === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(s);
      const snapSleep = () => ps.evaluate(() => {
        const g = (id) => document.getElementById(id);
        const txt = (id) => (g(id) ? String(g(id).textContent || '').trim() : '');
        return {
          barExists: !!g('libBarSleepBtn'),
          barInBar: !!(g('libBarSleepBtn') && g('libBarSleepBtn').closest('#libPlayerBar')),
          barVisible: !!(g('libBarSleepBtn') && g('libBarSleepBtn').offsetParent !== null && g('libBarSleepBtn').getBoundingClientRect().width > 0),
          barOn: !!(g('libBarSleepBtn') && g('libBarSleepBtn').classList.contains('on')),
          barTxt: txt('libBarSleepTxt'),
          stageOn: !!(g('sleepBtn') && g('sleepBtn').classList.contains('on')),
          stageTxt: txt('sleepTxt'),
          libPopOpen: !!(g('libBarSleepPop') && g('libBarSleepPop').classList.contains('open')),
          stagePopOpen: !!(g('sleepPop') && g('sleepPop').classList.contains('open')),
          stored: (() => { try { return parseInt(localStorage.getItem('sleepTimerEndTs') || '0', 10) || 0; } catch (e) { return 0; } })(),
        };
      });
      const clickId = (id) => ps.evaluate((x) => { const b = document.getElementById(x); if (b) b.click(); }, id);
      const clickSel = (sel) => ps.evaluate((s) => { const b = document.querySelector(s); if (b) b.click(); }, sel);

      const s0 = await snapSleep();
      ok(s0.barExists && s0.barInBar && s0.barVisible, 'NB-80: sleep timer button visible in #libPlayerBar');

      for (const vw of [900, 1280, 1440]) {
        await ps.setViewportSize({ width: vw, height: 800 });
        await sleep(220);
        const geoV = await ps.evaluate(() => {
          const r = (id) => { const el = document.getElementById(id); if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
          const bar = document.getElementById('libPlayerBar');
          const kids = bar ? [...bar.children].map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0) : [];
          let overlap = false;
          for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
            const a = kids[i], b = kids[j];
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap = true;
          }
          const meta = document.querySelector('.libBarMeta');
          return { lang: r('langSwitch'), ver: r('amvVersion'), btn: r('libBarSleepBtn'), bar: r('libPlayerBar'), vw: window.innerWidth, vh: window.innerHeight, overlap, metaW: meta ? meta.getBoundingClientRect().width : 0 };
        });
        ok(geoV.lang && geoV.lang.l >= -0.5 && geoV.lang.r <= geoV.vw + 0.5 && geoV.lang.t >= -0.5 && geoV.lang.b <= geoV.vh + 0.5, 'NB-80 ' + vw + 'px: VI/EN switch fully inside viewport', JSON.stringify(geoV.lang));
        ok(geoV.ver && geoV.ver.l >= -0.5 && geoV.ver.r <= geoV.vw + 0.5 && geoV.ver.b <= geoV.vh + 0.5, 'NB-80 ' + vw + 'px: version badge inside viewport', JSON.stringify(geoV.ver));
        ok(geoV.btn && geoV.btn.w > 0 && geoV.btn.r <= geoV.vw + 0.5 && geoV.btn.b <= geoV.vh + 0.5, 'NB-80 ' + vw + 'px: bar sleep button visible inside viewport', JSON.stringify(geoV.btn));
        ok(!geoV.overlap && geoV.metaW >= 120, 'NB-80 ' + vw + 'px: bar controls do not overlap and track meta stays readable', JSON.stringify({ overlap: geoV.overlap, metaW: geoV.metaW }));
      }
      await ps.setViewportSize({ width: 1280, height: 800 });
      await sleep(150);

      await clickId('libBarSleepBtn');
      await sleep(200);
      const popGeo = await ps.evaluate(() => {
        const pop = document.getElementById('libBarSleepPop');
        const bar = document.getElementById('libPlayerBar');
        if (!pop || !bar) return { missing: true };
        const r = pop.getBoundingClientRect();
        const br = bar.getBoundingClientRect();
        const items = [...pop.querySelectorAll('.spChip, #libBarSleepCustom, #libBarSleepSet')];
        const hits = items.map((el) => {
          const b = el.getBoundingClientRect();
          if (!(b.width > 0 && b.height > 0)) return false;
          const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return !!(top && pop.contains(top));
        });
        const cs = getComputedStyle(pop);
        return {
          open: pop.classList.contains('open'),
          rect: { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height },
          barTop: br.top, vw: window.innerWidth, vh: window.innerHeight,
          hits, chipCount: pop.querySelectorAll('.spChip').length,
          hasCustom: !!pop.querySelector('#libBarSleepCustom'),
          hasSet: !!pop.querySelector('#libBarSleepSet'),
          pos: cs.position, z: parseInt(cs.zIndex, 10) || 0,
          shellZ: parseInt(getComputedStyle(document.getElementById('libShell')).zIndex, 10) || 0,
        };
      });
      ok(popGeo.open && !popGeo.missing, 'NB-80: clicking bar sleep button opens popover');
      ok(popGeo.rect && popGeo.rect.l >= -0.5 && popGeo.rect.t >= -0.5 && popGeo.rect.r <= popGeo.vw + 0.5 && popGeo.rect.b <= popGeo.vh + 0.5, 'NB-80: popover fully inside viewport', JSON.stringify(popGeo.rect));
      ok(popGeo.rect && popGeo.rect.b <= popGeo.barTop + 1, 'NB-80: popover opens upward above #libPlayerBar', JSON.stringify({ popBottom: popGeo.rect && popGeo.rect.b, barTop: popGeo.barTop }));
      ok(Array.isArray(popGeo.hits) && popGeo.hits.length === 8 && popGeo.hits.every(Boolean), 'NB-80: popover items hit-test unclipped (elementFromPoint)', JSON.stringify(popGeo.hits));
      ok(popGeo.chipCount === 6 && popGeo.hasCustom && popGeo.hasSet, 'NB-80: popover has same 6 presets + custom input + Set');
      ok(popGeo.pos === 'fixed' && popGeo.z > popGeo.shellZ, 'NB-80: popover z-index above #libShell', JSON.stringify({ pos: popGeo.pos, z: popGeo.z, shellZ: popGeo.shellZ }));

      await clickSel('#libBarSleepPop .spChip[data-min="15"]');
      await sleep(350);
      const s1 = await snapSleep();
      ok(s1.barOn && hasTxt(s1.barTxt), 'NB-80: selecting 15 min activates bar sleep timer countdown (' + s1.barTxt + ')');
      ok(s1.stageOn && hasTxt(s1.stageTxt), 'NB-80: bar selection immediately updates stage sleep button (' + s1.stageTxt + ')');
      ok(!s1.libPopOpen && s1.stored > Date.now(), 'NB-80: selecting preset persists timer and closes popover');

      await sleep(1100);
      const s1b = await snapSleep();
      ok(s1b.barOn && hasTxt(s1b.barTxt) && hasTxt(s1b.stageTxt) && s1b.stored === s1.stored, 'NB-80: countdown keeps ticking on both surfaces (' + s1b.barTxt + ' / ' + s1b.stageTxt + ')');

      await clickId('libBarSleepBtn');
      await sleep(160);
      const cancelVisible = await ps.evaluate(() => {
        const c = document.getElementById('libBarSleepCancel');
        if (!c) return false;
        const b = c.getBoundingClientRect();
        return getComputedStyle(c).display !== 'none' && b.width > 0 && b.height > 0;
      });
      ok(cancelVisible, 'NB-80: cancel action visible in bar menu while timer active');
      await clickId('libBarSleepCancel');
      await sleep(220);
      const s2 = await snapSleep();
      ok(!s2.barOn && s2.barTxt === '' && !s2.stageOn && s2.stageTxt === '' && s2.stored === 0, 'NB-80: cancelling from bar clears bar + stage timers', JSON.stringify(s2));

      // custom input validation + setting from bar menu
      await clickId('libBarSleepBtn');
      await sleep(140);
      await ps.evaluate(() => { const i = document.getElementById('libBarSleepCustom'); if (i) i.value = 'abc'; });
      await clickId('libBarSleepSet');
      await sleep(140);
      const badCustom = await ps.evaluate(() => !!(document.getElementById('libBarSleepErr') && document.getElementById('libBarSleepErr').classList.contains('show')));
      ok(badCustom, 'NB-80: invalid custom hours shows validation error');
      await ps.evaluate(() => { const i = document.getElementById('libBarSleepCustom'); if (i) i.value = '1.5'; });
      await clickId('libBarSleepSet');
      await sleep(280);
      const sCustom = await snapSleep();
      ok(sCustom.barOn && hasTxt(sCustom.barTxt) && !sCustom.libPopOpen, 'NB-80: custom hours from bar menu sets timer (' + sCustom.barTxt + ')');
      await clickId('libBarSleepBtn');
      await sleep(120);
      await clickId('libBarSleepCancel');
      await sleep(200);

      // i18n: English labels + data-i18n switching
      await clickId('libBarSleepBtn');
      await sleep(140);
      await ps.evaluate(() => { if (window.__amvLang && window.__amvLang.set) window.__amvLang.set('en'); });
      await sleep(140);
      const enTxt = await ps.evaluate(() => ({
        title: (document.querySelector('#libBarSleepPop .spTitle span') || {}).textContent || '',
        first: (document.querySelector('#libBarSleepPop .spChip') || {}).textContent || '',
        cancel: (document.getElementById('libBarSleepCancel') || {}).textContent || '',
        btnTitle: (document.getElementById('libBarSleepBtn') || {}).title || '',
      }));
      ok(/Sleep timer/i.test(enTxt.title) && /15 min/i.test(enTxt.first) && /Cancel timer/i.test(enTxt.cancel) && /Sleep timer/i.test(enTxt.btnTitle), 'NB-80: bar sleep menu + button localized in English', JSON.stringify(enTxt));
      await ps.evaluate(() => { if (window.__amvLang && window.__amvLang.set) window.__amvLang.set('vi'); });
      await sleep(120);
      await clickId('libBarSleepBtn');
      await sleep(140);

      // reverse direction: start/cancel from stage updates the bar
      await ps.evaluate(() => window.__amvShell.openNowPlaying());
      await sleep(700);
      await clickId('sleepBtn');
      await sleep(160);
      await clickSel('#sleepPop .spChip[data-min="30"]');
      await sleep(350);
      const s3 = await snapSleep();
      ok(s3.stageOn && hasTxt(s3.stageTxt) && s3.barOn && hasTxt(s3.barTxt), 'NB-80: starting from #stage updates bar sleep button + countdown (' + s3.barTxt + ')');
      ok(!s3.stagePopOpen && !s3.libPopOpen, 'NB-80: starting from stage closes menus');
      await clickId('sleepBtn');
      await sleep(150);
      await clickId('sleepCancel');
      await sleep(220);
      const s4 = await snapSleep();
      ok(!s4.stageOn && s4.stageTxt === '' && !s4.barOn && s4.barTxt === '' && s4.stored === 0, 'NB-80: cancelling from #stage clears bar + stage timers', JSON.stringify(s4));

      await ps.evaluate(() => window.__amvShell.closeNowPlaying());
      await sleep(700);

      // opening one sleep menu closes the other
      await clickId('libBarSleepBtn');
      await sleep(150);
      await clickId('sleepBtn');
      await sleep(200);
      const sEx = await snapSleep();
      ok(!sEx.libPopOpen && sEx.stagePopOpen, 'NB-80: opening stage sleep menu closes bar sleep menu');
      await ps.keyboard.press('Escape');
      await sleep(160);
      const sEscStage = await snapSleep();
      ok(!sEscStage.stagePopOpen && !sEscStage.libPopOpen, 'NB-80: Escape closes open sleep menu');
      await clickId('sleepBtn');
      await sleep(100);
      await clickId('sleepBtn');
      await sleep(100);

      // outside click closes bar menu
      await clickId('libBarSleepBtn');
      await sleep(160);
      const outOpen = (await snapSleep()).libPopOpen;
      await ps.mouse.click(120, 120);
      await sleep(180);
      const outClosed = await snapSleep();
      ok(outOpen && !outClosed.libPopOpen, 'NB-80: outside click closes bar sleep menu');

      // Escape closes bar menu
      await clickId('libBarSleepBtn');
      await sleep(160);
      const escOpen = (await snapSleep()).libPopOpen;
      await ps.keyboard.press('Escape');
      await sleep(180);
      const escClosed = await snapSleep();
      ok(escOpen && !escClosed.libPopOpen, 'NB-80: Escape closes bar sleep menu');

      // persisted timer renders on bar at load (re-seed after the mock init clears localStorage)
      await ctxS.addInitScript(() => {
        try { localStorage.setItem('sleepTimerEndTs', String(Date.now() + 15 * 60000)); } catch (e) {}
      });
      await ps.reload({ waitUntil: 'domcontentloaded' });
      await ps.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
      await sleep(1900);
      const s5 = await snapSleep();
      ok(s5.barOn && hasTxt(s5.barTxt) && s5.stageOn && hasTxt(s5.stageTxt), 'NB-80: persisted sleep timer renders on bar + stage at load (' + s5.barTxt + ')');
      await ps.evaluate(() => { try { localStorage.removeItem('sleepTimerEndTs'); } catch (e) {} });

      ok(errsS.length === 0, 'NB-80: zero pageerrors (' + errsS.join(' | ') + ')');
      ok(conErrS.length === 0, 'NB-80: zero console.errors (' + conErrS.join(' | ') + ')');
      await ctxS.close();
    }

    // SECTION 7: NB-81 Add to playlist → Create immediately shows pending row + status + summary
    await page.click('[data-lib-nav="online-ia"]');
    await sleep(220);
    await page.fill('#iaSearch', 'https://archive.org/details/arrival-ia');
    await page.press('#iaSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#iaTracks .iaTrk').length >= 1, null, { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => { const b = document.getElementById('iaAddAll'); if (b) b.click(); });
    await page.waitForFunction(() => document.getElementById('addPlPicker').classList.contains('open'), null, { timeout: 4000 }).catch(() => {});
    await page.fill('#apNewInput', 'Smoke Mix');
    await page.click('#apNewOk');
    await page.waitForFunction(() => {
      const row = document.querySelector('#plList .plRow');
      return !!(row && row.style.display !== 'none' && row._row && row._row._staged);
    }, null, { timeout: 4000 }).catch(() => {});
    const smokeDl = await page.evaluate(() => {
      const visible = [...document.querySelectorAll('#plList .plRow')].filter((el) => el.style.display !== 'none' && el._row);
      const row = visible[0] || null;
      const pill = row ? row.querySelector('.iaFmt') : null;
      const summary = document.getElementById('plDlSummary');
      return {
        pickerClosed: !document.getElementById('addPlPicker').classList.contains('open'),
        created: window.__mock.playlists.some((p) => p.name === 'Smoke Mix'),
        rows: visible.length,
        staged: !!(row && row._row && row._row._staged),
        pill: pill ? (pill.textContent || '').trim() : '',
        pillShown: !!(pill && getComputedStyle(pill).display !== 'none'),
        summary: summary ? (summary.textContent || '').trim() : '',
        summaryShown: !!(summary && getComputedStyle(summary).display !== 'none'),
        viewName: (document.getElementById('plPickName') || {}).textContent || '',
        err: (document.getElementById('apErr') || {}).textContent || '',
      };
    });
    ok(smokeDl.pickerClosed && smokeDl.created, 'NB-81 smoke: Create closes popover and creates playlist', JSON.stringify(smokeDl));
    ok(smokeDl.staged && smokeDl.rows === 1, 'NB-81 smoke: new playlist immediately shows staged album track row', JSON.stringify(smokeDl));
    ok(smokeDl.pillShown && smokeDl.pill.length > 0 && /(Chờ|Queued|…|%|Lỗi|Error|FLAC)/.test(smokeDl.pill), 'NB-81 smoke: staged row shows live download status pill', JSON.stringify(smokeDl));
    ok(smokeDl.summaryShown && /(Đang tải|Đã tải|Downloading|Downloaded)/.test(smokeDl.summary), 'NB-81 smoke: playlist download summary visible', JSON.stringify(smokeDl));
    ok(smokeDl.viewName.includes('Smoke Mix'), 'NB-81 smoke: playlist view switches to created playlist', smokeDl.viewName);

    // SECTION 8: NB-106 — sidebar Settings footer must never overlap playlist rows
    {
      const ctxPl = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      await ctxPl.addInitScript(mockInit, { coverA: COVER_A, coverB: COVER_B, manyPlaylists: 14 });
      const pPl = await ctxPl.newPage();
      const errsPl = [], conErrPl = [];
      pPl.on('pageerror', (e) => errsPl.push(String(e.message || e)));
      pPl.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const t = msg.text();
        if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErrPl.push(t);
      });
      await pPl.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await pPl.waitForFunction(() => !!(window.__amvShell && document.querySelectorAll('#libNavPlaylists .libNavPlRow').length >= 12), null, { timeout: 30000 });
      await sleep(700);

      const measureSidebar = () => pPl.evaluate(() => {
        const btn = document.getElementById('libNavSettings');
        const ico = btn ? btn.querySelector('.libNavIco') : null;
        const lbl = btn ? btn.querySelector('.libNavLblTxt') : null;
        const scroller = document.querySelector('#libNav .libNavScroll');
        const br = btn ? btn.getBoundingClientRect() : null;
        const ir = ico ? ico.getBoundingClientRect() : null;
        const sr = scroller ? scroller.getBoundingClientRect() : null;
        const ics = ico ? getComputedStyle(ico) : null;
        const rows = [...document.querySelectorAll('#libNavPlaylists .libNavPlRow')];
        const visibleRects = [];
        for (const row of rows) {
          const r = row.getBoundingClientRect();
          const cs = getComputedStyle(row);
          if (cs.display === 'none' || cs.visibility === 'hidden' || r.width <= 0 || r.height <= 0) continue;
          if (sr) {
            const clipped = {
              left: Math.max(r.left, sr.left), right: Math.min(r.right, sr.right),
              top: Math.max(r.top, sr.top), bottom: Math.min(r.bottom, sr.bottom),
            };
            if (clipped.right <= clipped.left || clipped.bottom <= clipped.top) continue;
            visibleRects.push({ name: (row.querySelector('.libNavLblTxt') || {}).textContent || '', rect: clipped });
          } else if (r.bottom > 0 && r.top < innerHeight) {
            visibleRects.push({ name: (row.querySelector('.libNavLblTxt') || {}).textContent || '', rect: r });
          }
        }
        const overlaps = br ? visibleRects.filter((x) => {
          const r = x.rect;
          return !(br.right <= r.left || r.right <= br.left || br.bottom <= r.top || r.bottom <= br.top);
        }).map((x) => x.name) : [];
        const hit = br ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) : null;
        return {
          rowCount: rows.length, visibleRowCount: visibleRects.length,
          btn: br ? { left: br.left, top: br.top, right: br.right, bottom: br.bottom, width: br.width, height: br.height } : null,
          overlaps,
          hitIsBtn: !!(hit && btn && (hit === btn || btn.contains(hit))),
          hasScroller: !!scroller,
          scrollTop: scroller ? scroller.scrollTop : -1,
          maxScroll: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
          ico: ico ? { w: ir.width, h: ir.height, visibility: ics.visibility, display: ics.display, opacity: parseFloat(ics.opacity) } : null,
          label: lbl ? lbl.textContent.trim() : (btn ? btn.textContent.trim() : ''),
          btnText: btn ? btn.textContent.trim() : '',
        };
      });

      const setScroll = (pos) => pPl.evaluate((where) => {
        const scroller = document.querySelector('#libNav .libNavScroll') || document.getElementById('libNav');
        if (!scroller) return { scrollTop: -1, maxScroll: -1 };
        scroller.scrollTop = where === 'bottom' ? scroller.scrollHeight : 0;
        return { scrollTop: scroller.scrollTop, maxScroll: scroller.scrollHeight - scroller.clientHeight };
      }, pos);

      for (const vp of [{ width: 1280, height: 720 }, { width: 1280, height: 800 }]) {
        await pPl.setViewportSize(vp);
        await sleep(180);
        for (const where of ['top', 'bottom']) {
          const sc = await setScroll(where);
          await sleep(120);
          const m = await measureSidebar();
          const tag = 'NB-106 ' + vp.width + 'x' + vp.height + ' ' + where;
          ok(m.hasScroller, tag + ': sidebar has dedicated scroll container', JSON.stringify(m));
          ok(m.maxScroll > 0, tag + ': playlist list overflows and scrolls', JSON.stringify({ max: m.maxScroll, top: m.scrollTop }));
          if (where === 'bottom') ok(sc.scrollTop > 0 && Math.abs(sc.scrollTop - sc.maxScroll) <= 1, tag + ': scrolled to bottom', JSON.stringify(sc));
          else ok(m.scrollTop === 0, tag + ': scrolled to top', String(m.scrollTop));
          ok(m.rowCount >= 12 && m.visibleRowCount >= 1, tag + ': 12+ playlist rows rendered with visible rows', JSON.stringify({ rows: m.rowCount, visible: m.visibleRowCount }));
          ok(m.overlaps.length === 0, tag + ': Settings button overlaps ZERO visible playlist rows', JSON.stringify({ btn: m.btn, overlaps: m.overlaps }));
          ok(m.ico && m.ico.w >= 12 && m.ico.h >= 12 && m.ico.display !== 'none' && m.ico.visibility !== 'hidden' && m.ico.opacity > 0, tag + ': Settings has visible gear .libNavIco', JSON.stringify(m.ico));
          ok((m.label === 'Cài đặt' || m.label === 'Settings') && m.btnText === m.label, tag + ': Settings shows gear + label', JSON.stringify({ label: m.label, text: m.btnText }));
          ok(m.hitIsBtn, tag + ': Settings button center is topmost hit target');
          if (vp.height === 800) {
            await pPl.screenshot({ path: where === 'bottom' ? '/tmp/nb106-after-bottom.png' : '/tmp/nb106-after.png' });
          }
        }
      }

      await pPl.setViewportSize({ width: 1280, height: 800 });
      await sleep(100);
      await pPl.evaluate(() => window.__amvLang && window.__amvLang.set('en'));
      await sleep(120);
      const enState = await measureSidebar();
      ok(enState.ico && enState.ico.w >= 12 && enState.ico.h >= 12 && enState.label === 'Settings' && enState.btnText === 'Settings', 'NB-106 i18n: EN relabel keeps gear icon', JSON.stringify({ ico: enState.ico, label: enState.label, text: enState.btnText }));
      await pPl.evaluate(() => window.__amvLang && window.__amvLang.set('vi'));
      await sleep(120);

      await pPl.click('#libNavSettings');
      await sleep(350);
      const settingsOpen = await pPl.evaluate(() => {
        const panel = document.getElementById('musicCachePanel');
        if (!panel) return { exists: false, openClass: false, visible: false };
        const cs = getComputedStyle(panel);
        const r = panel.getBoundingClientRect();
        return { exists: true, openClass: panel.classList.contains('open'), visible: cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0 };
      });
      ok(settingsOpen.exists && settingsOpen.openClass && settingsOpen.visible, 'NB-106: clicking Settings opens Settings view', JSON.stringify(settingsOpen));
      ok(errsPl.length === 0, 'NB-106: zero pageerrors in many-playlists sidebar', errsPl.join(' | '));
      ok(conErrPl.length === 0, 'NB-106: zero console.errors in many-playlists sidebar', conErrPl.join(' | '));
      await ctxPl.close();
    }

    // SECTION 9: NB-82 — removed filter pill bar, scoped search, sidebar nav incl. Local Files
    await runNb82Checks(browser, baseUrl, ok, { shotPath: process.env.NB82_SHOT || '' });

    await ctx.close();
  } finally {
    await browser.close();
    srv.close();
  }

  ok(pageErrors.length === 0, 'zero uncaught pageerrors', pageErrors.join(' | '));
  ok(consoleErrors.length === 0, 'zero console.errors', consoleErrors.join(' | '));
  console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
  if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
