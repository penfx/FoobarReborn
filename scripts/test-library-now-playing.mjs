#!/usr/bin/env node
/**
 * NB-73: Library shell + independent Now Playing queue.
 */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNb82Checks } from './nb82-playlist-search.helper.mjs';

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
  'id="libNav"',
  'id="libPlayerBar"',
  'id="npShell"',
  'id="npQueuePanel"',
  'id="npQueueToggleBtn"',
  'data-shell-mode',
  'translate3d(0, 100%, 0)',
  'cubic-bezier(0.22, 1, 0.36, 1)',
  'prefers-reduced-motion',
  'window.__amvShell',
  'paintNavDownloads',
  'data-lib-dl-ch="archive"',
  'libNavDlBar',
  'libNav-dl-active',
  'replaceQueue',
  '__amvUserQueue',
  'gf/queue.add',
  'ui:mode',
  'queue:changed',
]) {
  ok(html.includes(s), 'static: ' + s);
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(join(__dirname, '..', 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    try {
      chromium = (await import('playwright-core')).chromium;
    } catch (e) {
      console.log('SKIP playwright (playwright-core not installed); static checks only');
      return null;
    }
  }
  const exePaths = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of exePaths) {
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    } catch { /* */ }
  }
  try {
    return await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  } catch (e) {
    console.log('SKIP playwright launch:', String(e.message || e));
    return null;
  }
}

function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title) => ({ path: p, absolutePath: p, subsong: 0, title, artist: 'A', album: 'Al', duration: 180, trackNumber: 1, totalTracks: 1, bitrate: 320 });
  const playlists = [{ guid: 'g1', name: 'Chill', tracks: [mk('/music/a.mp3', 'Local A'), mk('/music/b.mp3', 'Local B')] }];
  const state = { playlists, current: playlists[0].tracks[0], playState: 'playing', calls: [], listeners: {} };
  window.__mock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 12, duration: 180 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (method === 'playlist.getAll') return { success: true, playlists: playlists.map((p) => ({ guid: p.guid, name: p.name })) };
      if (method === 'playlist.create') return { success: true, guid: 'np' };
      if (method === 'playlist.clear' || method === 'playlist.setActive' || method === 'playlist.playTrack') return { success: true };
      if (method === 'playlist.addPaths') return { success: true, addedCount: (params.paths || []).length };
      if (method === 'playlist.getTracks') {
        const pl = playlists.find((p) => p.guid === params.playlistGuid) || playlists[0];
        const tracks = (pl.tracks || []).map((t) => ({ path: t.path }));
        return { success: true, tracks, total: tracks.length };
      }
      if (method === 'titleformat.eval') return { success: true, result: 'x' };
      return { success: true };
    },
    on() {},
  };
}

function mockQueueInit() {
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
  const other = [
    mk('/music/other/01.flac', 'Other One', 'Other Artist', 'Other Album', 190),
    mk('/music/other/02.flac', 'Other Two', 'Other Artist', 'Other Album', 195),
  ];
  const playlists = [
    { guid: 'pl-main', name: 'Main Playlist', tracks: tracks.map((t) => Object.assign({}, t)) },
    { guid: 'pl-other', name: 'Other Playlist', tracks: other.map((t) => Object.assign({}, t)) },
  ];
  const metaByPath = {};
  for (const p of playlists) for (const t of p.tracks) metaByPath[t.path] = Object.assign({}, t);
  const findPl = (guid) => playlists.find((p) => p.guid === guid) || null;
  const mkFromPath = (path) => metaByPath[path] ? Object.assign({}, metaByPath[path]) : mk(path, String(path).split('/').pop().replace(/\.[^.]+$/, ''), '', '', 0);
  const state = {
    playlists, activeGuid: 'pl-main', current: tracks[0], playState: 'paused',
    playingGuid: '', playingIndex: -1, calls: [], played: [], vfs: {}, listeners: {},
  };
  window.__qm = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method, params });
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
      if (method === 'titleformat.eval') return { success: true, result: '' };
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
      if (method === 'playlist.clear') {
        const p = findPl(params.playlistGuid);
        if (p) p.tracks = [];
        return { success: true };
      }
      if (method === 'playlist.setActive') {
        const p = findPl(params.playlistGuid);
        if (p) state.activeGuid = p.guid;
        return { success: true, guid: state.activeGuid };
      }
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
          } else {
            p.tracks.push(mkFromPath(path)); added++;
          }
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
        }
        return { success: true };
      }
      if (method === 'playlist.removeTracks') return { success: true };
      if (method === 'file.write') { if (params.path) state.vfs[params.path] = params.content; return { success: true }; }
      if (method === 'file.read') return state.vfs[params.path] !== undefined ? { success: true, content: state.vfs[params.path] } : { success: false, error: 'not found' };
      if (method === 'file.exists') {
        return { success: true, exists: params.path === '/usr/bin/curl' || params.path === '/usr/bin/python3' || !!state.vfs[params.path] || /^\/music\//.test(String(params.path || '')) };
      }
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

// NB-105: source-switch mock with two playlists sharing one track, a stale native
// "Now Playing" playlist (as left by an earlier Archive.org session), and favorites.
function mockSwitchInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  try {
    localStorage.clear();
    localStorage.setItem('appleMusicCD_favorites_v1', JSON.stringify([
      { key: 'f:/music/switch/fav1.flac', path: '/music/switch/fav1.flac', subsong: 0, title: 'Fav Song 1', artist: 'Fav Artist', album: 'Fav Album', duration: 180, source: 'local' },
      { key: 'f:/music/switch/shared.flac', path: '/music/switch/shared.flac', subsong: 0, title: 'Shared Song', artist: 'Same Artist', album: 'Shared Album', duration: 210, source: 'local' },
    ]));
  } catch (e) {}
  const mk = (path, title, artist, album, dur) => ({
    path, absolutePath: path, local: path, subsong: 0, title, artist, album,
    duration: dur || 200, trackNumber: 1, totalTracks: 1, bitrate: 320,
    codec: 'FLAC', format: 'FLAC', sampleRate: 44100,
  });
  const shared = '/music/switch/shared.flac';
  const aTracks = [
    mk(shared, 'Shared Song', 'Same Artist', 'Shared Album', 210),
    mk('/music/switch/a2.flac', 'A Song 2', 'Artist A', 'Album A', 200),
    mk('/music/switch/a3.flac', 'A Song 3', 'Artist A', 'Album A', 205),
  ];
  const bTracks = [
    mk('/music/switch/b1.flac', 'B Song 1', 'Artist B', 'Album B', 200),
    mk('/music/switch/b2.flac', 'B Song 2', 'Artist B', 'Album B', 202),
    mk(shared, 'Shared Song', 'Same Artist', 'Shared Album', 210),
    mk('/music/switch/b4.flac', 'B Song 4', 'Artist B', 'Album B', 204),
  ];
  const stale = [
    mk('/tmp/old-np/01.flac', 'Stale Archive 1', 'Old Artist', 'Old Album', 180),
    mk('/tmp/old-np/02.flac', 'Stale Archive 2', 'Old Artist', 'Old Album', 181),
  ];
  const playlists = [
    { guid: 'pl-a', name: 'Playlist A', isActive: false, tracks: aTracks },
    { guid: 'pl-b', name: 'Playlist B', isActive: false, tracks: bTracks },
    { guid: 'g-np', name: 'Now Playing', isActive: false, tracks: [] },
  ];
  const metaByPath = {};
  for (const t of [...aTracks, ...bTracks, ...stale]) metaByPath[t.path] = Object.assign({}, t);
  metaByPath['/music/switch/fav1.flac'] = mk('/music/switch/fav1.flac', 'Fav Song 1', 'Fav Artist', 'Fav Album', 180);
  const mkFromPath = (path) => metaByPath[path]
    ? Object.assign({}, metaByPath[path])
    : mk(path, String(path).split('/').pop().replace(/\.[^.]+$/, ''), '', '', 0);
  const state = {
    playlists, np: stale.map((t) => Object.assign({}, t)),
    activeGuid: 'pl-a', current: stale[0], playState: 'playing',
    playingGuid: 'g-np', playingIndex: 0, calls: [], played: [], listeners: {},
  };
  state.emit = (ev, data) => { for (const fn of (state.listeners[ev] || [])) { try { fn(data); } catch (e) {} } };
  window.__sw = state;
  const findPl = (guid) => playlists.find((p) => p.guid === guid) || null;
  const listFor = (guid) => (guid === 'g-np' ? state.np : (findPl(guid) ? findPl(guid).tracks : null));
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
          '[%bitrate%]': String(cur.bitrate || 320), '[%samplerate%]': String(cur.samplerate || 44100),
          '[%bitspersample%]': '16', '[$directory(%path%,1)]': cur.album || '',
        };
        return { success: true, result: map[pat] || '' };
      }
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return state.playState === 'stopped' || !state.current ? { success: true, found: false } : { success: true, found: true, track: state.current };
      if (method === 'playback.getCurrentTrackIndex') return state.playingGuid ? { success: true, found: true, playlistGuid: state.playingGuid, index: state.playingIndex } : { success: true, found: false };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -6, muted: false };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'playback.getPlaybackOrder' || method === 'playback.getOrder') return { success: true, orderName: 'default', orderIndex: 0 };
      if (method === 'playback.getPlaybackMode') return { success: true, mode: 'default' };
      if (method === 'playlist.getAll') {
        return { success: true, playlists: playlists.map((p) => ({
          guid: p.guid, name: p.name, trackCount: listFor(p.guid).length, count: listFor(p.guid).length,
          isActive: p.guid === state.activeGuid, isAutoplaylist: false, isLocked: p.guid === 'pl-a',
        })) };
      }
      if (method === 'playlist.getActive') {
        const p = findPl(state.activeGuid) || playlists[0];
        return { success: true, playlist: { guid: p.guid, name: p.name, trackCount: listFor(p.guid).length }, guid: p.guid, name: p.name };
      }
      if (method === 'playlist.create') {
        const name = params.name || 'Playlist';
        let p = playlists.find((x) => x.name === name);
        if (!p) { p = { guid: 'pl-new-' + (playlists.length + 1), name, isActive: false, tracks: [] }; playlists.push(p); }
        return { success: true, guid: p.guid };
      }
      if (method === 'playlist.clear') {
        if (params.playlistGuid === 'g-np') state.np = [];
        else { const p = findPl(params.playlistGuid); if (p) p.tracks = []; }
        return { success: true };
      }
      if (method === 'playlist.setActive') {
        if (findPl(params.playlistGuid)) state.activeGuid = params.playlistGuid;
        return { success: true, guid: params.playlistGuid };
      }
      if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') {
        const guid = params.playlistGuid || state.activeGuid;
        const target = guid === 'g-np' ? state.np : (findPl(guid) ? findPl(guid).tracks : null);
        if (!target) return { success: false };
        let added = 0;
        for (const raw of params.paths || []) {
          const path = String(raw || '');
          if (!path) continue;
          target.push(mkFromPath(path));
          added++;
        }
        return { success: true, addedCount: added };
      }
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
        const guid = params.playlistGuid || params.guid || state.activeGuid;
        const all = (listFor(guid) || listFor('pl-a') || []).map((t) => Object.assign({}, t));
        const start = typeof params.start === 'number' ? params.start : 0;
        const count = typeof params.count === 'number' ? params.count : all.length;
        const slice = all.slice(start, start + count).map((t, i) => Object.assign(t, { index: start + i }));
        return { success: true, guid, tracks: slice, items: slice, total: all.length };
      }
      if (method === 'playlist.removeTracks') {
        const list = listFor(params.playlistGuid);
        if (Array.isArray(list)) {
          const drop = new Set(params.items || []);
          const kept = list.filter((_, i) => !drop.has(i));
          if (params.playlistGuid === 'g-np') state.np = kept;
          else { const p = findPl(params.playlistGuid); if (p) p.tracks = kept; }
        }
        return { success: true };
      }
      if (method === 'playlist.playTrack') {
        const p = findPl(params.playlistGuid);
        const list = listFor(params.playlistGuid) || [];
        const idx = params.index;
        const tr = list[idx];
        state.activeGuid = params.playlistGuid || state.activeGuid;
        state.playingGuid = params.playlistGuid || '';
        state.playingIndex = typeof idx === 'number' ? idx : -1;
        if (tr) {
          state.current = Object.assign({}, tr);
          state.played.push({ guid: params.playlistGuid, index: idx, path: tr.path || tr.absolutePath || '', title: tr.title || '' });
          state.playState = 'playing';
          state.emit('playback:trackChanged', state.current);
        }
        return { success: true };
      }
      if (method === 'file.getInfo') {
        const path = String(params.path || '');
        const exists = /^\/music\//.test(path) || /^\/tmp\/old-np\//.test(path) || /^\/tmp\/amv-downcode-cache\//.test(path);
        return { success: true, exists, size: exists ? 4096 : 0 };
      }
      if (method === 'file.exists') {
        const path = String(params.path || '');
        return { success: true, exists: path === '/usr/bin/curl' || path === '/usr/bin/python3' || /^\/music\//.test(path) || /^\/tmp\/old-np\//.test(path) || /^\/tmp\/amv-downcode-cache\//.test(path) };
      }
      if (method === 'shell.spawn') return { success: false, exitCode: 1 };
      if (method === 'http.get') return { success: false, error: 'mock' };
      return { success: true };
    },
    on(ev, cb) { (state.listeners[ev] = state.listeners[ev] || []).push(cb); },
    off() {},
  };
}

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      try {
        const pathname = (req.url || '').split('?')[0];
        if (pathname === '/~art/track') {
          const p = new URL(req.url, 'http://x').searchParams.get('path') || '';
          const color = /album-1\//.test(p) ? '#0284c7' : /album-2\//.test(p) ? '#dc2626' : /album-3\//.test(p) ? '#16a34a' : '#9333ea';
          res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
          res.end('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="' + color + '"/></svg>');
          return;
        }
        const body = readFileSync(join(ROOT, 'index.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
      } catch {
        res.writeHead(404); res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/index.html' }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

// ---- NB-105: Now Playing queue immediately follows source switches (with overlapping songs) + sidebar Now Playing mirrors it ----
async function runNb105SyncChecks(browser, url, ok) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(mockSwitchInit);
  const p = await ctx.newPage();
  const errs = [], conErrs = [];
  p.on('pageerror', (e) => errs.push(String(e.message || e)));
  p.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const t = msg.text();
    if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404|Failed to load resource/i.test(t)) conErrs.push(t);
  });
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__sw), null, { timeout: 30000 });
  await sleep(2600);

  ok(await p.evaluate(() => document.querySelectorAll('#libNavPlaylists .libNavPlRow').length >= 3), 'NB-105: sidebar lists Playlist A, Playlist B and Now Playing');

  const queueSnap = () => p.evaluate(() => {
    const q = window.__amvNowPlaying.getQueue();
    const rows = [...document.querySelectorAll('#npQueueList .npQRow')];
    const playing = rows.find((r) => r.classList.contains('playing'));
    return {
      titles: q.tracks.map((t) => t.title || ''),
      paths: q.tracks.map((t) => t.path || t.local || ''),
      index: q.index,
      source: (q.sourceMeta && q.sourceMeta.title) || '',
      domTitles: rows.map((r) => ((r.querySelector('.npQTt') || {}).textContent || '').trim()),
      playingTitle: playing ? ((playing.querySelector('.npQTt') || {}).textContent || '').trim() : '',
      playingI: playing ? String(playing.dataset.i || '') : '',
    };
  });
  const npLibrarySnap = () => p.evaluate(() => {
    const rows = [...document.querySelectorAll('#plList .plRow')].filter((r) => r._row && r.style.display !== 'none').map((r) => ({
      title: r._row.title || '',
      index: r._row.index,
      playing: r.classList.contains('playing'),
      guid: r.dataset.guid || '',
    }));
    return { pick: ((document.getElementById('plPickName') || {}).textContent || '').trim(), rows };
  });
  const openSidebarPlaylist = async (name) => {
    const clicked = await p.evaluate((name) => {
      const row = [...document.querySelectorAll('#libNavPlaylists .libNavPlRow')]
        .find((r) => (((r.querySelector('.libNavLblTxt') || {}).textContent || '').trim() === name));
      if (!row) return false;
      row.querySelector('.libNavBtn').click();
      return true;
    }, name);
    if (!clicked) throw new Error('NB-105 missing sidebar playlist ' + name);
    await sleep(450);
  };
  const waitListTitle = async (title) => {
    await p.waitForFunction((title) => [...document.querySelectorAll('#plList .plRow')]
      .some((r) => r._row && r.style.display !== 'none' && r._row.title === title), title, { timeout: 8000 });
  };
  const playListTitle = async (title) => {
    const clicked = await p.evaluate((title) => {
      const row = [...document.querySelectorAll('#plList .plRow')]
        .find((r) => r._row && r.style.display !== 'none' && r._row.title === title);
      if (!row) return false;
      const btn = row.querySelector('.playMini');
      if (!btn) return false;
      btn.click();
      return true;
    }, title);
    if (!clicked) throw new Error('NB-105 missing playlist row ' + title);
  };
  const waitQueueFirstPath = async (path, timeout) => {
    try {
      await p.waitForFunction((path) => {
        const q = window.__amvNowPlaying.getQueue();
        const t = q.tracks[0];
        return !!(t && (t.path || t.local) === path);
      }, path, { timeout: timeout || 5000 });
      return true;
    } catch (e) { return false; }
  };

  // 1) Play from Playlist A -> queue is Playlist A.
  await openSidebarPlaylist('Playlist A');
  await waitListTitle('A Song 2');
  await playListTitle('A Song 2');
  ok(await waitQueueFirstPath('/music/switch/shared.flac'), 'NB-105: Playlist A adoption updates queue');
  await sleep(350);
  let qs = await queueSnap();
  ok(qs.titles.join('|') === 'Shared Song|A Song 2|A Song 3', 'NB-105: Playlist A queue has exact tracks (' + qs.titles.join('|') + ')');
  ok(qs.index === 1 && qs.playingTitle === 'A Song 2' && qs.playingI === '1', 'NB-105: Playlist A highlights clicked row 1 (' + qs.index + '/' + qs.playingTitle + '/' + qs.playingI + ')');

  // 2) Switch A -> B playing the overlapping song (plain index 2 in B; plain index 0 in A).
  await openSidebarPlaylist('Playlist B');
  await waitListTitle('Shared Song');
  await playListTitle('Shared Song');
  ok(await waitQueueFirstPath('/music/switch/b1.flac'), 'NB-105: Playlist B adoption replaces queue tracks');
  await sleep(450);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'B Song 1|B Song 2|Shared Song|B Song 4', 'NB-105: Playlist B queue has no stale Playlist A tracks (' + qs.titles.join('|') + ')');
  ok(!qs.titles.includes('A Song 2') && !qs.titles.includes('A Song 3'), 'NB-105: Playlist B queue excludes A-only tracks');
  ok(qs.index === 2, 'NB-105: overlapping Playlist B track keeps its real queue index 2 (' + qs.index + ')');
  ok(qs.playingTitle === 'Shared Song' && qs.playingI === '2', 'NB-105: queue panel highlights Shared Song at index 2 (' + qs.playingTitle + '/' + qs.playingI + ')');

  // 3) Sidebar "Now Playing" shows the live queue, not the stale native staging playlist.
  await openSidebarPlaylist('Now Playing');
  await sleep(450);
  let np = await npLibrarySnap();
  ok(np.pick.includes('Now Playing'), 'NB-105: sidebar Now Playing opens its view (' + np.pick + ')');
  ok(np.rows.map((r) => r.title).join('|') === 'B Song 1|B Song 2|Shared Song|B Song 4', 'NB-105: sidebar Now Playing mirrors live queue tracks/order (' + np.rows.map((r) => r.title).join('|') + ')');
  const npPlaying = np.rows.find((r) => r.playing);
  ok(npPlaying && npPlaying.title === 'Shared Song' && npPlaying.index === 2, 'NB-105: sidebar Now Playing highlights exact playing queue track (' + JSON.stringify(npPlaying || null) + ')');
  ok(!np.rows.some((r) => /Stale Archive/.test(r.title) || /^A Song/.test(r.title)), 'NB-105: sidebar Now Playing has no stale archive / Playlist A rows');

  // 4) Sidebar Now Playing stays in sync as the queue changes while it is open.
  await p.evaluate(() => {
    const s = window.__sw;
    const b = s.playlists.find((x) => x.guid === 'pl-b').tracks.filter((t) => t.path !== '/music/switch/shared.flac');
    window.__amvNowPlaying.adoptQueue(b.map((t) => ({
      path: t.path, local: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration,
    })), 1, { title: 'Playlist B (queue)' });
  });
  await sleep(350);
  np = await npLibrarySnap();
  ok(np.rows.map((r) => r.title).join('|') === 'B Song 1|B Song 2|B Song 4', 'NB-105: sidebar Now Playing updates when queue changes (' + np.rows.map((r) => r.title).join('|') + ')');
  const npPlaying2 = np.rows.find((r) => r.playing);
  ok(npPlaying2 && npPlaying2.title === 'B Song 2' && npPlaying2.index === 1, 'NB-105: sidebar Now Playing highlight follows queue index change (' + JSON.stringify(npPlaying2 || null) + ')');

  // 5) External/foobar playlist switch to an overlapping track: followLiveTrack must adopt B, not keep A.
  await p.evaluate(async () => {
    const s = window.__sw;
    const a = s.playlists.find((x) => x.guid === 'pl-a').tracks;
    s.playingGuid = 'pl-a'; s.playingIndex = 0; s.activeGuid = 'pl-a';
    s.current = Object.assign({}, a[0]); s.playState = 'playing';
    await window.__amvNowPlaying.adoptPlaylist('pl-a', 0, 'Playlist A');
  });
  await sleep(250);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'Shared Song|A Song 2|A Song 3', 'NB-105: pre-switch queue restored to Playlist A (' + qs.titles.join('|') + ')');
  // direct adoption while playback already sits on B's overlapping song (old queue is A)
  await p.evaluate(async () => {
    const s = window.__sw;
    const b = s.playlists.find((x) => x.guid === 'pl-b').tracks;
    s.playingGuid = 'pl-b'; s.playingIndex = 2; s.activeGuid = 'pl-b';
    s.current = Object.assign({}, b[2]); s.playState = 'playing';
    await window.__amvNowPlaying.adoptPlaylist('pl-b', 2, 'Playlist B');
  });
  await sleep(200);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'B Song 1|B Song 2|Shared Song|B Song 4', 'NB-105: direct adoption replaces old Playlist A queue (' + qs.titles.join('|') + ')');
  ok(qs.index === 2 && qs.playingTitle === 'Shared Song' && qs.playingI === '2', 'NB-105: direct adoption maps overlapping song to its index in the new playlist, not the old queue (' + qs.index + '/' + qs.playingTitle + '/' + qs.playingI + ')');
  // reset queue/source to Playlist A before external follow check
  await p.evaluate(async () => {
    const s = window.__sw;
    const a = s.playlists.find((x) => x.guid === 'pl-a').tracks;
    s.playingGuid = 'pl-a'; s.playingIndex = 0; s.activeGuid = 'pl-a';
    s.current = Object.assign({}, a[0]); s.playState = 'playing';
    await window.__amvNowPlaying.adoptPlaylist('pl-a', 0, 'Playlist A');
  });
  await sleep(200);
  await p.evaluate(() => {
    const s = window.__sw;
    const b = s.playlists.find((x) => x.guid === 'pl-b').tracks;
    s.playingGuid = 'pl-b'; s.playingIndex = 2; s.activeGuid = 'pl-b';
    s.current = Object.assign({}, b[2]); s.playState = 'playing';
    s.emit('playback:trackChanged', s.current);
  });
  await sleep(900);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'B Song 1|B Song 2|Shared Song|B Song 4', 'NB-105: live track change adopts source playlist B despite overlapping song (' + qs.titles.join('|') + ')');
  ok(qs.index === 2 && qs.playingTitle === 'Shared Song' && qs.playingI === '2', 'NB-105: live track change highlights overlapping Shared Song at index 2 (' + qs.index + '/' + qs.playingTitle + '/' + qs.playingI + ')');

  // 6) Archive/Downcode-style queue sources replace stale playlist queues immediately.
  await p.evaluate(() => {
    window.__amvNb65.setQueue([
      { url: 'https://archive.org/download/ia-album/01.flac', title: 'Arch 1', artist: 'IA', album: 'IA Album', duration: 200, identifier: 'ia-album' },
      { url: 'https://archive.org/download/ia-album/02.flac', title: 'Arch 2', artist: 'IA', album: 'IA Album', duration: 201, identifier: 'ia-album' },
    ], 1, 'Archive Album');
  });
  await sleep(200);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'Arch 1|Arch 2' && qs.index === 1, 'NB-105: Archive queue replaces playlist queue immediately (' + qs.titles.join('|') + '@' + qs.index + ')');
  await p.evaluate(() => {
    window.__amvNowPlaying.adoptQueue([
      { path: '/tmp/amv-downcode-cache/dc/01.flac', local: '/tmp/amv-downcode-cache/dc/01.flac', title: 'DC 1', artist: 'DC', album: 'DC Album', duration: 190 },
      { path: '/tmp/amv-downcode-cache/dc/02.flac', local: '/tmp/amv-downcode-cache/dc/02.flac', title: 'DC 2', artist: 'DC', album: 'DC Album', duration: 191 },
    ], 0, { title: 'Downcode Album' });
  });
  await sleep(200);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'DC 1|DC 2' && qs.index === 0 && !qs.titles.some((t) => /^Arch/.test(t)), 'NB-105: Downcode queue replaces Archive queue without stale rows (' + qs.titles.join('|') + ')');

  // 7) All Tracks / Local Files / Albums / Favorites playback all sync the queue.
  await p.click('#libNav [data-lib-nav="lib-all"]');
  await sleep(450);
  await waitListTitle('A Song 3');
  await playListTitle('A Song 3');
  ok(await waitQueueFirstPath('/music/switch/shared.flac'), 'NB-105: All Tracks row click adopts source playlist');
  await sleep(350);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'Shared Song|A Song 2|A Song 3' && qs.index === 2 && qs.playingTitle === 'A Song 3', 'NB-105: All Tracks playing A Song 3 shows Playlist A queue at index 2 (' + qs.titles.join('|') + '@' + qs.index + ')');

  await p.click('#libNav [data-lib-nav="lib-local"]');
  await sleep(400);
  await waitListTitle('B Song 4');
  await playListTitle('B Song 4');
  ok(await waitQueueFirstPath('/music/switch/b1.flac'), 'NB-105: Local Files row click adopts source playlist');
  await sleep(350);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'B Song 1|B Song 2|Shared Song|B Song 4' && qs.index === 3 && qs.playingTitle === 'B Song 4', 'NB-105: Local Files playing B Song 4 shows Playlist B queue at index 3 (' + qs.titles.join('|') + '@' + qs.index + ')');

  // Albums / Artists library browse
  await p.click('#libNav [data-lib-nav="lib-albums"]');
  await p.waitForFunction(() => document.querySelectorAll('#libBrowse .libBrowseCardAlbum').length > 0, null, { timeout: 10000 });
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('#libBrowse .libBrowseCardAlbum')].find((c) => /Album B/.test(c.textContent || ''));
    if (card) card.click();
  });
  await p.waitForFunction(() => document.querySelectorAll('#libBrowse .libBrowseTrackRow').length > 0, null, { timeout: 10000 });
  await p.evaluate(() => {
    const row = [...document.querySelectorAll('#libBrowse .libBrowseTrackRow')]
      .find((r) => (((r.querySelector('.tt') || {}).textContent || '').trim() === 'B Song 4'));
    if (row) row.click();
  });
  ok(await waitQueueFirstPath('/music/switch/b1.flac'), 'NB-105: Album row click keeps Playlist B queue');
  await sleep(450);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'B Song 1|B Song 2|Shared Song|B Song 4' && qs.index === 3 && qs.playingTitle === 'B Song 4', 'NB-105: Album detail playing B Song 4 highlights queue index 3 (' + qs.titles.join('|') + '@' + qs.index + ')');

  // Favorites
  await p.click('#libNav [data-lib-nav="smart-fav"]');
  await p.waitForFunction(() => document.querySelectorAll('#favList .favRow').length >= 2, null, { timeout: 8000 });
  await p.evaluate(() => {
    const row = [...document.querySelectorAll('#favList .favRow')]
      .find((r) => (((r.querySelector('.tt') || {}).textContent || '').trim() === 'Shared Song'));
    if (row) row.click();
  });
  await sleep(650);
  qs = await queueSnap();
  ok(qs.titles.join('|') === 'Fav Song 1|Shared Song', 'NB-105: Favorites playback replaces playlist queue (' + qs.titles.join('|') + ')');
  ok(qs.index === 1 && qs.playingTitle === 'Shared Song' && qs.playingI === '1', 'NB-105: Favorites highlights clicked favorite at index 1 (' + qs.index + '/' + qs.playingTitle + '/' + qs.playingI + ')');

  // Sidebar Now Playing also matches Favorites queue + excludes stale/A tracks.
  await openSidebarPlaylist('Now Playing');
  await sleep(400);
  np = await npLibrarySnap();
  ok(np.rows.map((r) => r.title).join('|') === 'Fav Song 1|Shared Song', 'NB-105: sidebar Now Playing mirrors Favorites queue (' + np.rows.map((r) => r.title).join('|') + ')');
  const favPlaying = np.rows.find((r) => r.playing);
  ok(favPlaying && favPlaying.title === 'Shared Song' && favPlaying.index === 1, 'NB-105: sidebar Now Playing highlight matches Favorites row 1');

  ok(errs.length === 0, 'NB-105: zero page errors (' + errs.join(' | ') + ')');
  ok(conErrs.length === 0, 'NB-105: zero console errors (' + conErrs.join(' | ') + ')');
  await ctx.close();
}

async function run() {
  const { srv, url } = await startServer();
  mkdirSync('/tmp/nb73-lib-np', { recursive: true });
  const browser = await launchBrowser();
  if (!browser) {
    srv.close();
    console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed (playwright skipped)');
    if (fail > 0) process.exit(1);
    return;
  }
  const context = await browser.newContext();
  await context.addInitScript(mockInit);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__amvShell && window.__amvNowPlaying && window.__amvNowPlaying.replaceQueue, null, { timeout: 30000 });
  await sleep(1500);

  ok(await page.evaluate(() => document.getElementById('app').classList.contains('amv-lib-mode')), 'default library mode');
  ok((await page.$$('#libNav .libNavBtn')).length >= 8, 'lib nav sections');

  await page.click('[data-lib-nav="online-ia"]');
  await sleep(200);
  ok(await page.evaluate(() => document.getElementById('side').classList.contains('iaMode')), 'nav opens Archive.org');

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(200);

  await page.keyboard.press('Control+K');
  await sleep(100);
  ok(await page.evaluate(() => document.activeElement && (document.activeElement.id === 'libGlobalSearch' || document.activeElement.id === 'searchInput')), 'Ctrl+K focuses search');

  await page.evaluate(() => window.__amvShell.openNowPlaying());
  await sleep(200);
  ok(await page.evaluate(() => document.getElementById('app').classList.contains('amv-stage-mode')), 'open stage');
  ok(await page.evaluate(() => window.__amvShell.mode() === 'stage'), 'shell mode stage');

  await page.evaluate(() => window.__amvShell.closeNowPlaying());
  await sleep(150);
  ok(await page.evaluate(() => window.__amvShell.mode() === 'library'), 'collapse to library');

  await page.evaluate(async () => {
    const iaTr = { url: 'https://archive.org/download/x/a.flac', title: 'Archive Track', artist: 'IA', album: 'Al', duration: 200 };
    await window.__amvNowPlaying.replaceQueue([iaTr], 0, { title: 'Mixed Queue' });
  });

  await page.evaluate(() => {
    if (window.__amvSyncStatus) {
      window.__amvSyncStatus.report({ url: 'https://archive.org/download/x/a.flac' }, { state: 'downloading', channel: 'archive', loaded: 500, total: 5000, pct: 10 });
    }
  });
  await sleep(100);
  ok(await page.evaluate(() => {
    window.__amvShell.openNowPlaying();
    const row = document.querySelector('#npQueueList .npQRow .iaFmt');
    return !!(row && (row.classList.contains('buf-loading') || row.querySelector('.bufFill')));
  }), 'sync pill on np queue row');


  // ---- NB-74: live playback sync (stage + bottom bar), badge separators, queue auto-populate ----
  {
    const ctx2 = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    await ctx2.addInitScript(() => {
      window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
      window.__AMV_OTA_APPLY_DELAY_MS = 60000;
      const L = {};
      window.__L = L;
      const mk = (i) => ({ path: '/m/t' + i + '.flac', absolutePath: '/m/t' + i + '.flac', subsong: 0, title: 'Track ' + i, artist: 'Artist ' + i, album: 'Al', duration: 200 + i });
      const M = { st: 'stopped', cur: 0, pos: 0, tracks: [mk(1), mk(2), mk(3)] };
      window.__m = M;
      window.fb2k = {
        async invoke(m, params) {
          params = params || {};
          if (m === 'playback.getState') return { success: true, state: M.st };
          if (m === 'playback.getCurrentTrack') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, track: M.tracks[M.cur] };
          if (m === 'playback.getCurrentTrackIndex') return M.st === 'stopped' ? { success: true, found: false } : { success: true, found: true, playlistGuid: 'g1', index: M.cur };
          if (m === 'playback.getPosition') return { success: true, position: M.pos, duration: 203 };
          if (m === 'playback.getVolume') return { success: true, volume: 50, volumeDb: -1.2, muted: false };
          if (m === 'titleformat.eval') {
            const t = M.tracks[M.cur];
            const pt = String(params.pattern || '');
            if (pt.includes('codec')) return { success: true, result: 'FLAC' };
            if (pt.includes('bitrate')) return { success: true, result: '941' };
            if (pt.includes('samplerate')) return { success: true, result: '44100' };
            if (pt.includes('artist')) return { success: true, result: t.artist };
            if (pt.includes('title')) return { success: true, result: t.title };
            return { success: true, result: '' };
          }
          if (m === 'config.getOutputDevices') return { success: true, devices: [{ name: 'Default', id: 'd0', isCurrent: false }, { name: 'FOSTEX HP-A3', id: 'd1', isCurrent: true }] };
          if (m === 'playlist.getAll') return { success: true, playlists: [{ guid: 'g1', name: 'Quan' }] };
          if (m === 'playlist.getTracks') return { success: true, tracks: M.tracks, total: M.tracks.length };
          if (m === 'playlist.getActive') return { success: true, guid: 'g1' };
          return { success: true };
        },
        on(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
      };
    });
    const p2 = await ctx2.newPage();
    const errs = [];
    p2.on('pageerror', (e) => errs.push(String(e)));
    await p2.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p2.waitForFunction(() => window.__amvShell && window.__amvNowPlaying, null, { timeout: 30000 });
    await sleep(2600);

    const snap = () => p2.evaluate(() => {
      const g = (id) => document.getElementById(id);
      const t = (id) => (g(id) ? g(id).textContent : null);
      const rect = (id) => { const b = g(id).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const ids = {};
      for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
      return {
        title: t('title'), tCur: t('tCur'), tDur: t('tDur'),
        stagePause: g('icoPause').style.display, clonePause: g('libClone_icoPause') ? g('libClone_icoPause').style.display : null,
        barTitle: t('libBarTitle'), barArtist: t('libBarArtist'), fmt: t('libBarFmt'),
        barCur: t('libBarCur'), barDur: t('libBarDur'), barOut: t('libBarOutName'), outDev: t('outDevName'),
        shuffleOn: g('btnShuffle').classList.contains('on'), cloneShuffleOn: g('libClone_btnShuffle') ? g('libClone_btnShuffle').classList.contains('on') : null,
        npRows: document.querySelectorAll('#npQueueList .npQRow').length,
        npPlaying: (document.querySelector('#npQueueList .npQRow.playing') || {}).dataset ? document.querySelector('#npQueueList .npQRow.playing').dataset.i : '',
        dups: Object.values(ids).filter((n) => n > 1).length,
        bar: rect('libPlayerBar'), lang: rect('langSwitch'), ver: rect('amvVersion'),
      };
    });
    const fire = (ev, arg) => p2.evaluate(([ev, arg]) => { for (const f of window.__L[ev] || []) f(arg); }, [ev, arg]);

    ok((await p2.evaluate(() => (window.__L['playback:trackChanged'] || []).length)) >= 4, 'NB-74: preamble playback listeners registered (bridge before preamble)');
    ok((await p2.evaluate(() => (window.__L['playback:time'] || []).length)) >= 1, 'NB-74: playback:time listener registered');

    let s0 = await snap();
    ok(s0.npRows === 3, 'NB-74: empty Now Playing queue auto-populates from active playlist on startup (' + s0.npRows + ')');
    ok(s0.dups === 0, 'NB-74: bottom bar clones have no duplicate DOM ids');

    await p2.evaluate(() => { window.__m.st = 'playing'; window.__m.pos = 42; });
    await fire('playback:trackChanged', null);
    await fire('playback:time', { position: 42 });
    await sleep(1600);
    let s1 = await snap();
    ok(s1.title === 'Track 1', 'NB-74: stage title follows live track (' + s1.title + ')');
    ok(s1.stagePause === 'block', 'NB-74: stage shows Pause while playing');
    ok(s1.clonePause === 'block', 'NB-74: bottom bar shows Pause while playing');
    ok(s1.barTitle === 'Track 1' && /Artist 1/.test(s1.barArtist || ''), 'NB-74: bottom bar title/artist follow live track');
    ok(s1.tDur !== '0:00' && s1.barDur === s1.tDur && s1.barCur === s1.tCur, 'NB-74: bottom bar time mirrors stage (' + s1.barCur + '/' + s1.barDur + ')');
    ok(s1.fmt === 'FLAC \u00b7 941 kbps \u00b7 44.1 kHz', 'NB-74: format badge joined with " \u00b7 " (' + s1.fmt + ')');
    ok(!/FLAC\d/.test(s1.fmt || ''), 'NB-74: format badge never glued');
    ok(s1.outDev === 'FOSTEX HP-A3' && s1.barOut === 'FOSTEX HP-A3', 'NB-74: output device live on stage + bottom bar (' + s1.barOut + ')');
    ok(s1.lang.b <= (await p2.evaluate(() => window.innerHeight)) - 2 && s1.bar.b <= (await p2.evaluate(() => window.innerHeight)) - 2, 'NB-74: VI/EN + player bar inside viewport (bar ' + Math.round(s1.bar.b) + ', lang ' + Math.round(s1.lang.b) + ')');

    await p2.evaluate(() => { window.__m.cur = 1; });
    await fire('playback:trackChanged', null);
    await sleep(1200);
    let s2 = await snap();
    ok(s2.title === 'Track 2' && s2.barTitle === 'Track 2', 'NB-74: track change updates stage + bottom bar');
    ok(s2.npPlaying === '1', 'NB-74: Now Playing queue highlights live track (' + s2.npPlaying + ')');

    await p2.evaluate(() => { window.__m.st = 'paused'; });
    await fire('playback:paused', null);
    await fire('playback:stateChanged', null);
    await sleep(900);
    let s3 = await snap();
    ok(s3.stagePause === 'none' && s3.clonePause === 'none', 'NB-74: paused shows Play on stage + bottom bar');

    // artwork mirror
    await p2.evaluate(() => {
      const px = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      for (const id of ['art', 'coverArt']) { const e = document.getElementById(id); e.src = px; e.style.display = 'block'; }
    });
    await sleep(700);
    ok(await p2.evaluate(() => /data:image/.test(document.getElementById('libBarThumb').style.backgroundImage)), 'NB-74: bottom bar artwork mirrors live art');

    // favorite heart mirror
    await p2.evaluate(() => { document.getElementById('favNowBtn').classList.add('on'); });
    await sleep(700);
    ok(await p2.evaluate(() => document.getElementById('libBarFav').classList.contains('on')), 'NB-74: bottom bar heart mirrors favorite state');

    // shuffle mirror
    await p2.evaluate(() => { document.getElementById('btnShuffle').classList.add('on'); });
    await sleep(700);
    ok(await p2.evaluate(() => document.getElementById('libClone_btnShuffle').classList.contains('on')), 'NB-74: bottom bar shuffle mirrors stage');

    // collapse button vs art mode switch in stage
    await p2.evaluate(() => window.__amvShell.openNowPlaying());
    await sleep(700);
    const ov = await p2.evaluate(() => {
      const a = document.getElementById('npCollapseBtn').getBoundingClientRect();
      const b = document.getElementById('artModeSwitch').getBoundingClientRect();
      const lang = document.getElementById('langSwitch').getBoundingClientRect();
      return { overlap: !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top), langRight: lang.right, vw: innerWidth };
    });
    ok(!ov.overlap, 'NB-74: collapse button does not overlap Vinyl/Square switch');
    ok(ov.langRight <= ov.vw, 'NB-74: VI/EN pill fully inside viewport on stage');
    ok(errs.length === 0, 'NB-74: no page errors (' + errs.join(' | ') + ')');

    // ---- NB-75: queue toolbar toggle, row layout, sheet CSS, sidebar playlists, chrome hide ----
    await p2.evaluate(() => {
      window.__amvShell.closeNowPlaying();
      localStorage.setItem('amv.npQueueOpen', '0');
      window.__amvShell.openNowPlaying();
    });
    await sleep(400);
  ok(await p2.evaluate(() => {
    const btn = document.getElementById('npQueueToggleBtn');
    const p = document.getElementById('npQueuePanel');
    return !!(btn && btn.offsetParent !== null && p && !p.classList.contains('open'));
  }), 'NB-75: queue toggle visible when panel collapsed');
    await p2.evaluate(() => {
      const b = document.getElementById('npQueueToggleBtn');
      if (b) b.click();
    });
    await sleep(250);
    ok(await p2.evaluate(() => document.getElementById('npQueuePanel').classList.contains('open')), 'NB-75: queue toggle opens panel');

    const rowChk = await p2.evaluate(() => {
      const row = document.querySelector('#npQueueList .npQRow');
      if (!row) return { ok: false, why: 'no row' };
      const pill = row.querySelector('.npQSyncPill');
      const fmt = pill ? String(pill.textContent || '').trim() : '';
      const fmtPill = !!(pill && pill.style.display !== 'none' && fmt && !pill.classList.contains('npQSyncIdle'));
      const tail = row.querySelector('.npQTail');
      const title = row.querySelector('.npQTt')?.textContent || '';
      const badTitle = /\/tmp\/|%(20|2F)/i.test(title);
      return { ok: !!tail && fmtPill && !badTitle, fmt, title };
    });
    ok(rowChk.ok, 'NB-75: single-line npQRow, format pill, clean title (' + JSON.stringify(rowChk) + ')');

    ok(await p2.evaluate(() => {
      const sh = document.getElementById('npShell');
      const st = sh && getComputedStyle(sh);
      return !!(st && /matrix|translate/.test(st.transform) && st.transitionDuration && st.transitionDuration !== '0s');
    }), 'NB-75: npShell slide transition CSS');

    await p2.evaluate(() => window.__amvShell.closeNowPlaying());
    await sleep(350);
    ok(await p2.evaluate(() => document.getElementById('app').getAttribute('data-shell-mode') === 'library'), 'NB-75: data-shell-mode library after collapse');

    await p2.waitForFunction(() => document.querySelectorAll('#plMenu .plItem[data-guid]').length > 0, null, { timeout: 8000 });
    await p2.evaluate(() => {
      if (window.__amvShell.refreshPlaylists) window.__amvShell.refreshPlaylists();
    });
    await p2.waitForFunction(() => document.querySelectorAll('#libNavPlaylists .libNavBtn').length > 0, null, { timeout: 5000 });
    await p2.click('#libNavPlaylists .libNavBtn');
    await sleep(700);
    ok(await p2.evaluate(() => {
      const side = document.getElementById('side');
      const activeNav = document.querySelector('#libNavPlaylists .libNavBtn.on');
      const plActive = document.querySelector('#plMenu .plItem.active:not(.allEntry):not(.favEntry)');
      const pick = (document.getElementById('plPickName') || {}).textContent || '';
      return !!(side && !side.classList.contains('iaMode') && activeNav && plActive && /Chill|Quan/i.test(pick));
    }), 'NB-75: sidebar playlist click selects playlist in library');

    await p2.click('[data-lib-nav="online-ia"]');
    await sleep(300);
    ok(await p2.evaluate(() => {
      const bar = document.getElementById('libTopBar');
      const side = document.getElementById('side');
      return side.classList.contains('iaMode') && bar && getComputedStyle(bar).display === 'none';
    }), 'NB-75: libTopBar hidden on Archive.org');

    await p2.click('[data-lib-nav="online-dc"]');
    await sleep(300);
    ok(await p2.evaluate(() => {
      const bar = document.getElementById('libTopBar');
      return document.getElementById('side').classList.contains('dcMode') && bar && getComputedStyle(bar).display === 'none';
    }), 'NB-75: libTopBar hidden on Downcode');

    await p2.evaluate(() => window.__amvShell.closeNowPlaying());
    await sleep(200);
    const foot = await snap();
    ok(foot.lang.b <= (await p2.evaluate(() => window.innerHeight)) - 2, 'NB-75: VI/EN pill inside viewport, not clipped');

    await ctx2.close();
  }

  // ---- NB-77: clicking a Now Playing queue row plays the exact displayed track ----
  {
    const ctx3 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx3.addInitScript(mockQueueInit);
    const p3 = await ctx3.newPage();
    const errs3 = [];
    p3.on('pageerror', (e) => errs3.push(String(e)));
    await p3.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p3.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
    await sleep(2200);
    await p3.evaluate(() => {
      window.__npMk = (t, extra) => Object.assign({ path: t.path, local: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration }, extra || {});
    });

    const clickRowAndSnap = async (row) => {
      await p3.evaluate((row) => {
        window.__qm.played.length = 0;
        const el = document.querySelector('#npQueueList .npQRow[data-i="' + row + '"]');
        if (!el) throw new Error('missing queue row ' + row);
        el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      }, row);
      await p3.waitForFunction(() => window.__qm.played.length > 0, null, { timeout: 6000 });
      await sleep(80);
      return p3.evaluate(() => {
        const played = window.__qm.played.slice();
        const q = window.__amvNowPlaying.getQueue();
        const aq = window.__amvQueue.queue();
        return {
          last: played[played.length - 1],
          qIndex: q.index,
          aqIndex: aq ? aq.index : -1,
          aqLen: aq && aq.items ? aq.items.length : -1,
          playingRow: Number((document.querySelector('#npQueueList .npQRow.playing') || { dataset: {} }).dataset.i),
          titles: [...document.querySelectorAll('#npQueueList .npQRow .npQTt')].map((x) => x.textContent),
        };
      });
    };

    const mkItem = (t, extra) => Object.assign({ path: t.path, local: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration }, extra || {});

    // 1) active playlist has 10 tracks / 3 albums; album queue is offset [5,6,7]
    const s1Expect = await p3.evaluate(() => {
      const mkItem = window.__npMk;
      const s = window.__qm;
      const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
      window.__amvNb65.setQueue(main.map((t) => mkItem(t)), 0, 'Main Playlist');
      window.__amvNowPlaying.adoptQueue([5, 6, 7].map((idx) => mkItem(main[idx], { playlistGuid: 'pl-main', index: idx })), 0, { title: 'Album Scoped', playlistGuid: 'pl-main' });
      return { displayed: main[6].path, wrong: main[1].path };
    });
    let snap1 = await clickRowAndSnap(1);
    ok(snap1.last.path === s1Expect.displayed, 'NB-77: album-scoped queue row 1 plays displayed track at playlist index 6 (' + snap1.last.path + ')');
    ok(snap1.last.path !== s1Expect.wrong, 'NB-77: queue row 1 never plays playlist index 1 track');
    ok(snap1.last.index === 1 && snap1.qIndex === 1 && snap1.aqIndex === 1, 'NB-77: queueIndex/highlight index moves to queue row 1 (play ' + snap1.last.index + ', panel ' + snap1.qIndex + ', aq ' + snap1.aqIndex + ')');
    ok(snap1.aqLen === 3, 'NB-77: playback queue synced to the 3-row panel queue');
    ok(snap1.playingRow === 1, 'NB-77: playing highlight moves to row 1 (' + snap1.playingRow + ')');

    // 2) stale cached playlist index after the source playlist reordered
    const s2Expect = await p3.evaluate(() => {
      const mkItem = window.__npMk;
      const s = window.__qm;
      const pl = s.playlists.find((x) => x.guid === 'pl-main');
      const orig = pl.tracks.slice();
      window.__qmOrigMain = orig;
      window.__amvNb65.setQueue(orig.slice(0, 3).map((t) => mkItem(t)), 0, 'Earlier Local Queue');
      const moved = pl.tracks.splice(6, 1)[0];
      pl.tracks.unshift(moved); // cached index 6 now points to a different track
      window.__amvNowPlaying.adoptQueue([5, 6, 7].map((idx) => mkItem(orig[idx], { playlistGuid: 'pl-main', index: idx })), 0, { title: 'Stale Index Queue', playlistGuid: 'pl-main' });
      return { displayed: orig[6].path, staleAtIndex6: pl.tracks[6].path };
    });
    let snap2 = await clickRowAndSnap(1);
    ok(snap2.last.path === s2Expect.displayed, 'NB-77: stale cached playlist index resolves by path and plays displayed track (' + snap2.last.path + ')');
    ok(snap2.last.path !== s2Expect.staleAtIndex6, 'NB-77: stale cached index does not play the shifted playlist slot');
    ok(snap2.last.index === 1 && snap2.qIndex === 1 && snap2.playingRow === 1, 'NB-77: stale-index queue row 1 highlight follows displayed row');
    await p3.evaluate(() => {
      const pl = window.__qm.playlists.find((x) => x.guid === 'pl-main');
      pl.tracks.splice(0, pl.tracks.length, ...window.__qmOrigMain);
    });

    // 3) queue item belongs to a non-active playlist (guid pl-other)
    const s3Expect = await p3.evaluate(() => {
      const mkItem = window.__npMk;
      const s = window.__qm;
      const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
      const other = s.playlists.find((x) => x.guid === 'pl-other').tracks;
      s.activeGuid = 'pl-main';
      window.__amvNb65.setQueue(main.slice(0, 3).map((t) => mkItem(t)), 0, 'Main Playlist');
      return { displayed: other[1].path, wrong: main[1].path };
    });
    await p3.evaluate(() => window.__amvNowPlaying.adoptPlaylist('pl-other', 0, 'Other Playlist'));
    await sleep(100);
    let snap3 = await clickRowAndSnap(1);
    ok(snap3.last.path === s3Expect.displayed, 'NB-77: non-active playlist queue row plays pl-other displayed track (' + snap3.last.path + ')');
    ok(snap3.last.path !== s3Expect.wrong, 'NB-77: non-active playlist queue row does not play index 1 of the active playlist');
    ok(snap3.last.index === 1 && snap3.qIndex === 1 && snap3.playingRow === 1, 'NB-77: non-active playlist queue row highlight moves to row 1');

    // 4) queue rows with Archive.org / Downcode remote URLs
    const s4Expect = await p3.evaluate(() => {
      const mkItem = window.__npMk;
      const s = window.__qm;
      const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
      window.__amvNb65.setQueue(main.slice(0, 3).map((t) => mkItem(t)), 0, 'Local Queue');
      const archUrl = 'https://archive.org/download/ia-test/02.flac';
      const dcUrl = 'https://drive.example.com/dc/03.flac';
      window.__amvNowPlaying.adoptQueue([
        mkItem(main[3]),
        { url: archUrl, title: 'IA Remote', artist: 'IA Artist', album: 'IA Album', duration: 225, identifier: 'ia-test' },
        { url: dcUrl, title: 'DC Remote', artist: 'DC Artist', album: 'DC Album', duration: 230 },
      ], 0, { title: 'Mixed Remote Queue' });
      return { archUrl, dcUrl, wrong: main[1].path };
    });
    let snap4a = await clickRowAndSnap(1);
    ok(snap4a.last.path === s4Expect.archUrl, 'NB-77: Archive.org queue row plays its URL (' + snap4a.last.path + ')');
    ok(snap4a.last.path !== s4Expect.wrong, 'NB-77: Archive.org queue row does not play a random local playlist index');
    ok(snap4a.last.index === 1 && snap4a.qIndex === 1 && snap4a.playingRow === 1, 'NB-77: Archive.org queue row highlight moves to row 1');
    let snap4b = await clickRowAndSnap(2);
    ok(snap4b.last.path === s4Expect.dcUrl, 'NB-77: Downcode/stream URL queue row plays its URL (' + snap4b.last.path + ')');
    ok(snap4b.last.path !== s4Expect.wrong, 'NB-77: Downcode/stream URL queue row does not play a random local playlist index');
    ok(snap4b.last.index === 2 && snap4b.qIndex === 2 && snap4b.playingRow === 2, 'NB-77: Downcode/stream URL queue row highlight moves to row 2');

    // 5) panel adopted a playlist while activeArchiveQueue still holds an earlier Archive album
    const s5Expect = await p3.evaluate(() => {
      const mkItem = window.__npMk;
      const s = window.__qm;
      const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
      window.__amvNb65.setQueue([
        { url: 'https://archive.org/download/arch-album/01.flac', title: 'Arch 1', artist: 'AA', album: 'Arch Album', duration: 210, identifier: 'arch-album' },
        { url: 'https://archive.org/download/arch-album/02.flac', title: 'Arch 2', artist: 'AA', album: 'Arch Album', duration: 211, identifier: 'arch-album' },
        { url: 'https://archive.org/download/arch-album/03.flac', title: 'Arch 3', artist: 'AA', album: 'Arch Album', duration: 212, identifier: 'arch-album' },
      ], 0, 'Archive Album');
      return { displayed: main[1].path, wrong: 'https://archive.org/download/arch-album/02.flac' };
    });
    await p3.evaluate(() => window.__amvNowPlaying.adoptPlaylist('pl-main', 0, 'Main Playlist'));
    await sleep(100);
    let snap5 = await clickRowAndSnap(1);
    ok(snap5.last.path === s5Expect.displayed, 'NB-77: panel playlist differs from activeArchiveQueue -> panel row plays its own track (' + snap5.last.path + ')');
    ok(snap5.last.path !== s5Expect.wrong, 'NB-77: panel playlist row does not play earlier Archive album item');
    ok(snap5.last.index === 1 && snap5.qIndex === 1 && snap5.playingRow === 1, 'NB-77: panel playlist click moves highlight to row 1');

    ok(errs3.length === 0, 'NB-77: no page errors (' + errs3.join(' | ') + ')');
    await ctx3.close();
  }

  // ---- NB-78: track switch must not flicker/reload art or thrash queue thumbnails on poll ticks ----
  {
    const ctx4 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx4.addInitScript(mockQueueInit);
    const p4 = await ctx4.newPage();
    const errs4 = [], conErr4 = [];
    p4.on('pageerror', (e) => errs4.push(String(e.message || e)));
    p4.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const t = msg.text();
      if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErr4.push(t);
    });
    await p4.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p4.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
    await sleep(2300);
    await p4.evaluate(() => {
      const s = window.__qm;
      const main = s.playlists.find((x) => x.guid === 'pl-main').tracks;
      const mkItem = (t) => ({ path: t.path, local: t.path, title: t.title, artist: t.artist, album: t.album, duration: t.duration });
      window.__amvNb65.setQueue(main.map(mkItem), 0, 'Main Playlist');
      window.__amvNowPlaying.adoptQueue(main.map(mkItem), 0, { title: 'Main Playlist' });
      window.__amvShell.openNowPlaying();
      const p = document.getElementById('npQueuePanel');
      if (p && !p.classList.contains('open')) document.getElementById('npQueueToggleBtn').click();
    });
    await sleep(900);
    await p4.waitForFunction(() => {
      const imgs = [...document.querySelectorAll('#npQueueList .npQThumb img')];
      return imgs.length >= 10 && imgs.every((i) => i.complete && i.naturalWidth > 0);
    }, null, { timeout: 10000 });
    await p4.evaluate(installFlickerObservers);
    await startSyncPoll(p4, '/music/album-2/04.flac');
    await sleep(350);
    await p4.evaluate(() => {
      window.__qm.played.length = 0;
      document.querySelector('#npQueueList .npQRow[data-i="3"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    await p4.waitForFunction(() => window.__qm.played.length > 0, null, { timeout: 6000 });
    await p4.evaluate(() => {
      const cbs = (window.__qm.listeners && window.__qm.listeners['playback:trackChanged']) || [];
      for (const fn of cbs) { try { fn({ path: window.__qm.current.path }); } catch (e) {} }
    });
    await sleep(900);
    const s0q = await p4.evaluate(() => window.__nb78Steady());
    await sleep(2200);
    const s1q = await p4.evaluate(() => window.__nb78Steady());
    const repq = await p4.evaluate(() => window.__nb78Report());
    const infq = await p4.evaluate(() => ({
      playedPath: ((window.__qm.played.slice(-1)[0]) || {}).path || '',
      playingRow: Number((document.querySelector('#npQueueList .npQRow.playing') || { dataset: {} }).dataset.i),
      qIndex: window.__amvNowPlaying.getQueue().index,
      rowTitles: [...document.querySelectorAll('#npQueueList .npQRow .npQTt')].map((x) => x.textContent),
      queueLen: window.__amvNowPlaying.getQueue().tracks.length,
      thumbsLoaded: (() => { const imgs = [...document.querySelectorAll('#npQueueList .npQThumb img')]; return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0); })(),
    }));
    const dq = {};
    for (const k of Object.keys(s1q)) dq[k] = s1q[k] - s0q[k];
    nb78AssertFlicker(ok, {
      label: 'NB-78 queue click', rep: repq, steadyDelta: dq,
      expectedPath: '/music/album-2/04.flac', expectedRow: 3,
      playedPath: infq.playedPath, playingRow: infq.playingRow,
    });
    ok(infq.qIndex === 3, 'NB-78 queue click: queue index follows clicked row 3 (' + infq.qIndex + ')');
    ok(infq.rowTitles[0] === 'Track 04' && infq.queueLen === 10, 'NB-78 queue click: queue rows stay intact (' + JSON.stringify(infq.rowTitles.slice(0, 5)) + ')');
    ok(infq.thumbsLoaded, 'NB-78 queue click: every thumbnail still loaded after polling ticks');
    ok(errs4.length === 0, 'NB-78 queue click: zero uncaught pageerrors (' + errs4.join(' | ') + ')');
    ok(conErr4.length === 0, 'NB-78 queue click: zero console.errors (' + conErr4.join(' | ') + ')');
    await stopSyncPoll(p4);
    await ctx4.close();
  }
  {
    const ctx5 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx5.addInitScript(mockQueueInit);
    const p5 = await ctx5.newPage();
    const errs5 = [], conErr5 = [];
    p5.on('pageerror', (e) => errs5.push(String(e.message || e)));
    p5.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const t = msg.text();
      if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErr5.push(t);
    });
    await p5.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p5.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
    await sleep(2300);
    await p5.waitForFunction(() => {
      const row = document.querySelector('#plList .plRow[data-index="4"]');
      return !!(row && row.style.display !== 'none' && row.querySelector('.playMini'));
    }, null, { timeout: 8000 });
    await p5.evaluate(installFlickerObservers);
    await startSyncPoll(p5, '/music/album-2/05.flac');
    await sleep(350);
    await p5.evaluate(() => {
      window.__qm.played.length = 0;
      const row = document.querySelector('#plList .plRow[data-index="4"]');
      if (!row) throw new Error('missing playlist row 4');
      row.querySelector('.playMini').click();
    });
    await p5.waitForFunction(() => window.__qm.played.length > 0, null, { timeout: 6000 });
    await p5.evaluate(() => {
      const cbs = (window.__qm.listeners && window.__qm.listeners['playback:trackChanged']) || [];
      for (const fn of cbs) { try { fn({ path: window.__qm.current.path }); } catch (e) {} }
    });
    await sleep(900);
    const s0p = await p5.evaluate(() => window.__nb78Steady());
    await sleep(2200);
    const s1p = await p5.evaluate(() => window.__nb78Steady());
    const repp = await p5.evaluate(() => window.__nb78Report());
    const infop = await p5.evaluate(() => ({
      playedPath: ((window.__qm.played.slice(-1)[0]) || {}).path || '',
      playingRow: Number((document.querySelector('#npQueueList .npQRow.playing') || { dataset: {} }).dataset.i),
      qIndex: window.__amvNowPlaying.getQueue().index,
    }));
    const dp = {};
    for (const k of Object.keys(s1p)) dp[k] = s1p[k] - s0p[k];
    nb78AssertFlicker(ok, {
      label: 'NB-78 playlist click', rep: repp, steadyDelta: dp,
      expectedPath: '/music/album-2/05.flac', expectedRow: 4,
      playedPath: infop.playedPath, playingRow: infop.playingRow,
    });
    ok(infop.qIndex === 4, 'NB-78 playlist click: queue follows playlist row 4 (' + infop.qIndex + ')');
    ok(errs5.length === 0, 'NB-78 playlist click: zero uncaught pageerrors (' + errs5.join(' | ') + ')');
    ok(conErr5.length === 0, 'NB-78 playlist click: zero console.errors (' + conErr5.join(' | ') + ')');
    await stopSyncPoll(p5);
    await ctx5.close();
  }

  // ---- NB-84: format badge + download progress sync across Library queue and Now Playing ----
  {
    const ctx84 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx84.addInitScript(mockQueueInit);
    const p84 = await ctx84.newPage();
    await p84.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p84.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvSyncStatus), null, { timeout: 30000 });
    await sleep(2000);

    const ALB = 'nb84-album';
    const flac07 = `https://archive.org/download/${ALB}/07.flac`;
    const mp307 = `https://archive.org/download/${ALB}/07.mp3`;
    const mp301 = `https://archive.org/download/${ALB}/01.mp3`;
    const flac01 = `https://archive.org/download/${ALB}/01.flac`;

    await p84.evaluate(({ ALB, flac07, mp307, mp301, flac01 }) => {
      window.__amvNb65.register({
        id: ALB,
        files: [
          { name: '01.flac', format: 'Flac', size: 30000000 },
          { name: '01.mp3', format: 'VBR MP3', size: 6000000 },
          { name: '07.flac', format: 'Flac', size: 30000000 },
          { name: '07.mp3', format: 'VBR MP3', size: 6000000 },
        ],
      });
      window.__amvSyncStatus.report({ url: flac07 }, { state: 'downloading', channel: 'archive', loaded: 28000, total: 100000, pct: 28 });
      window.__amvNowPlaying.adoptQueue([
        { url: mp307, path: mp307, local: mp307, title: 'Track 07', artist: 'AA', album: 'Al', duration: 200, identifier: ALB, format: 'MP3', codec: 'MP3' },
        { url: mp301, path: mp301, local: mp301, title: 'Track 01', artist: 'AA', album: 'Al', duration: 200, identifier: ALB, format: 'MP3', codec: 'MP3' },
        { url: flac01, path: flac01, local: flac01, title: 'Track 01 FLAC', artist: 'AA', album: 'Al', duration: 200, identifier: ALB, format: 'FLAC', codec: 'FLAC' },
      ], 0, { title: 'Play Next' });
      window.__amvShell.openNowPlaying();
    }, { ALB, flac07, mp307, mp301, flac01 });
    await sleep(500);

    const row07Pct = await p84.evaluate(() => {
      const rows = [...document.querySelectorAll('#npQueueList .npQRow')];
      const r = rows.find((x) => (x.querySelector('.npQTt') || {}).textContent === 'Track 07');
      const lbl = r && r.querySelector('.iaFmtLbl');
      return lbl ? String(lbl.textContent || '').trim() : '';
    });
    ok(row07Pct === '(28%) - FLAC', 'NB-84: Play Next row shows (28%) - FLAC while FLAC downloads (' + row07Pct + ')');

    const fmt01 = await p84.evaluate(() => {
      const rows = [...document.querySelectorAll('#npQueueList .npQRow')];
      const r = rows.find((x) => /^Track 01/.test((x.querySelector('.npQTt') || {}).textContent || ''));
      const lbl = r && r.querySelector('.iaFmtLbl');
      return lbl ? String(lbl.textContent || '').trim() : '';
    });
    ok(fmt01 === 'FLAC', 'NB-84: MP3 queue row shows FLAC target badge (' + fmt01 + ')');

    const qlen = await p84.evaluate(() => window.__amvNowPlaying.getQueue().tracks.length);
    ok(qlen === 2, 'NB-84: mp3+flac duplicate stem deduped in queue (' + qlen + ' rows)');

    await p84.evaluate(installFlickerObservers);
    const s0 = await p84.evaluate(() => window.__nb78Steady());
    for (let tick = 0; tick < 8; tick++) {
      await p84.evaluate(({ flac07, pct, loaded }) => {
        window.__amvSyncStatus.report({ url: flac07 }, { state: 'downloading', channel: 'archive', loaded, total: 100000, pct });
      }, { flac07, pct: 28 + tick, loaded: 28000 + tick * 100 });
      await sleep(120);
    }
    const s1 = await p84.evaluate(() => window.__nb78Steady());
    const dq = {};
    for (const k of Object.keys(s1)) dq[k] = s1[k] - s0[k];
    ok(dq.rowAdds === 0 && dq.rowRemoves === 0 && dq.thumbAdds === 0 && dq.thumbRemoves === 0, 'NB-84: zero queue DOM thrash on sync:status ticks (' + JSON.stringify(dq) + ')');

    await ctx84.close();
  }

  // ---- NB-80: Library player bar sleep timer (Hẹn giờ tắt nhạc) ----
  {
    const ctxS = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctxS.addInitScript(mockQueueInit);
    const ps = await ctxS.newPage();
    const errsS = [], conErrS = [];
    ps.on('pageerror', (e) => errsS.push(String(e.message || e)));
    ps.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const t = msg.text();
      if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErrS.push(t);
    });
    await ps.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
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
    await ps.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await ps.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
    await sleep(1900);
    const s5 = await snapSleep();
    ok(s5.barOn && hasTxt(s5.barTxt) && s5.stageOn && hasTxt(s5.stageTxt), 'NB-80: persisted sleep timer renders on bar + stage at load (' + s5.barTxt + ')');
    await ps.evaluate(() => { try { localStorage.removeItem('sleepTimerEndTs'); } catch (e) {} });

    ok(errsS.length === 0, 'NB-80: zero pageerrors (' + errsS.join(' | ') + ')');
    ok(conErrS.length === 0, 'NB-80: zero console.errors (' + conErrS.join(' | ') + ')');
    await ctxS.close();
  }

  // ---- NB-82: filter pill bar removed, scoped search, sidebar nav incl. Local Files ----
  await runNb82Checks(browser, url, ok);
  // ---- NB-87: choreographed Library <-> Now Playing transition ----
  {
    const ctx87 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx87.addInitScript(mockQueueInit);
    const p87 = await ctx87.newPage();
    const errs87 = [], conErr87 = [];
    p87.on('pageerror', (e) => errs87.push(String(e.message || e)));
    p87.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const t = msg.text();
      if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404/i.test(t)) conErr87.push(t);
    });
    await p87.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p87.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
    await sleep(2200);

    const snap87 = () => p87.evaluate(() => {
      const rect = (id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      };
      const op = (id) => { const el = document.getElementById(id); return el ? parseFloat(getComputedStyle(el).opacity) : -1; };
      const st = document.getElementById('stage');
      const sb = st ? st.getBoundingClientRect() : null;
      return {
        nav: rect('libNav'), main: rect('libMain'), bar: rect('libPlayerBar'), np: rect('npShell'),
        navOp: op('libNav'), mainOp: op('libMain'), barOp: op('libPlayerBar'), npOp: op('npShell'),
        stage: sb ? { top: sb.top, height: sb.height } : null,
        vw: window.innerWidth, vh: window.innerHeight, scrollW: document.documentElement.scrollWidth,
      };
    });

    const base87 = await snap87();
    ok(base87.np && base87.np.y >= base87.vh - 2, 'NB-87: #npShell starts parked below viewport', JSON.stringify(base87.np));

    await p87.click('#libBarStageBtn');
    await sleep(280);
    const midOpen87 = await snap87();
    ok(midOpen87.nav && midOpen87.nav.x < 0, 'NB-87: mid-open #libNav slides out left (x < 0)', JSON.stringify(midOpen87.nav));
    ok(midOpen87.main && midOpen87.main.x > base87.main.x + base87.main.w * 0.04, 'NB-87: mid-open #libMain slides out right', JSON.stringify({ base: base87.main, mid: midOpen87.main }));
    ok(midOpen87.np && midOpen87.np.y > 0 && midOpen87.np.y < midOpen87.vh, 'NB-87: mid-open #npShell rises from bottom', JSON.stringify(midOpen87.np));
    ok(midOpen87.bar && midOpen87.bar.y > base87.bar.y + 0.5 && midOpen87.barOp < 1, 'NB-87: mid-open #libPlayerBar slides down + fades', JSON.stringify({ base: base87.bar, mid: midOpen87.bar, op: midOpen87.barOp }));

    await sleep(1100);
    const openDone87 = await snap87();
    ok(Math.round(openDone87.np.y) === 0, 'NB-87: opened #npShell rests at top 0', JSON.stringify(openDone87.np));
    ok(openDone87.stage && Math.abs(openDone87.stage.top) <= 16 && openDone87.stage.height >= openDone87.vh - 40, 'NB-87: opened #stage locked at top and full height', JSON.stringify(openDone87.stage));
    ok(openDone87.scrollW <= openDone87.vw, 'NB-87: opened has no horizontal overflow (' + openDone87.scrollW + ' <= ' + openDone87.vw + ')');

    await p87.keyboard.press('Escape');
    await sleep(280);
    const midClose87 = await snap87();
    ok(midClose87.np && midClose87.np.y > 0 && midClose87.np.y < midClose87.vh, 'NB-87: mid-close #npShell slides down', JSON.stringify(midClose87.np));
    ok(midClose87.nav && midClose87.nav.x < base87.nav.x && midClose87.nav.x < 0, 'NB-87: mid-close #libNav returns from left', JSON.stringify(midClose87.nav));
    ok(midClose87.main && midClose87.main.x > base87.main.x + base87.main.w * 0.04, 'NB-87: mid-close #libMain returns from right', JSON.stringify({ base: base87.main, mid: midClose87.main }));
    ok(midClose87.bar && midClose87.bar.y > base87.bar.y && midClose87.barOp < 1, 'NB-87: mid-close #libPlayerBar returns upward', JSON.stringify({ base: base87.bar, mid: midClose87.bar, op: midClose87.barOp }));

    await sleep(1100);
    const closeDone87 = await p87.evaluate(() => {
      const rect = (id) => {
        const el = document.getElementById(id);
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2 };
      };
      const out = { vw: window.innerWidth, scrollW: document.documentElement.scrollWidth, parts: {} };
      for (const id of ['libNav', 'libMain', 'libPlayerBar']) {
        const el = document.getElementById(id);
        const r = rect(id);
        const h = document.elementFromPoint(r.cx, r.cy);
        out.parts[id] = { x: r.x, y: r.y, w: r.w, h: r.h, op: parseFloat(getComputedStyle(el).opacity), hit: !!(h && (el === h || el.contains(h))) };
      }
      return out;
    });
    const basePart87 = (id) => (id === 'libNav' ? base87.nav : id === 'libMain' ? base87.main : base87.bar);
    for (const id of ['libNav', 'libMain', 'libPlayerBar']) {
      const a = closeDone87.parts[id], b0 = basePart87(id);
      ok(Math.abs(a.x - b0.x) <= 1 && Math.abs(a.y - b0.y) <= 1 && Math.abs(a.w - b0.w) <= 1 && Math.abs(a.h - b0.h) <= 1, 'NB-87: Escape close restores #' + id + ' geometry', JSON.stringify({ base: b0, done: a }));
      ok(a.op === 1, 'NB-87: Escape close restores #' + id + ' opacity 1 (' + a.op + ')');
      ok(a.hit, 'NB-87: Escape close leaves #' + id + ' clickable (elementFromPoint)');
    }
    ok(closeDone87.scrollW <= closeDone87.vw, 'NB-87: closed library has no horizontal overflow (' + closeDone87.scrollW + ' <= ' + closeDone87.vw + ')');

    await p87.evaluate(async () => {
      const wait = (ms) => new Promise((res) => setTimeout(res, ms));
      const s = window.__amvShell;
      s.openNowPlaying(); await wait(45);
      s.closeNowPlaying(); await wait(45);
      s.openNowPlaying(); await wait(45);
      s.closeNowPlaying(); await wait(45);
      s.openNowPlaying();
    });
    await sleep(1200);
    const rapidStage87 = await snap87();
    ok(Math.abs(rapidStage87.np.y) <= 1 && Math.abs(rapidStage87.stage.top) <= 16 && rapidStage87.stage.height >= rapidStage87.vh - 40, 'NB-87: rapid toggle settles cleanly on Player', JSON.stringify({ np: rapidStage87.np, stage: rapidStage87.stage }));
    ok(rapidStage87.navOp === 0 && rapidStage87.mainOp === 0 && rapidStage87.barOp === 0 && rapidStage87.npOp === 1, 'NB-87: rapid toggle Player parts fully offscreen/faded', JSON.stringify({ nav: rapidStage87.navOp, main: rapidStage87.mainOp, bar: rapidStage87.barOp, np: rapidStage87.npOp }));
    await p87.evaluate(async () => {
      const wait = (ms) => new Promise((res) => setTimeout(res, ms));
      const s = window.__amvShell;
      s.closeNowPlaying(); await wait(45);
      s.openNowPlaying(); await wait(45);
      s.closeNowPlaying(); await wait(45);
      s.openNowPlaying(); await wait(45);
      s.closeNowPlaying();
    });
    await sleep(1200);
    const rapidLib87 = await p87.evaluate(() => {
      const parts = ['libNav', 'libMain', 'libPlayerBar'].map((id) => {
        const el = document.getElementById(id), b = el.getBoundingClientRect();
        const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { id, x: b.left, y: b.top, op: parseFloat(getComputedStyle(el).opacity), hit: !!(h && (el === h || el.contains(h))) };
      });
      const np = document.getElementById('npShell');
      return { parts, npTop: Math.round(np.getBoundingClientRect().top), vh: window.innerHeight, lib: document.getElementById('app').classList.contains('amv-lib-mode') };
    });
    ok(rapidLib87.lib && rapidLib87.npTop >= rapidLib87.vh - 2 && rapidLib87.parts.every((p) => p.op === 1 && p.hit), 'NB-87: rapid toggle settles cleanly back on Library', JSON.stringify(rapidLib87));
    ok(errs87.length === 0, 'NB-87: zero pageerrors (' + errs87.join(' | ') + ')');
    ok(conErr87.length === 0, 'NB-87: zero console.errors (' + conErr87.join(' | ') + ')');
    await ctx87.close();
  }

  // ---- NB-92: iOS-style 800ms transition must still animate under reduced motion + title click opens Player ----
  {
    const ctx92 = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    await ctx92.addInitScript(mockQueueInit);
    const p92 = await ctx92.newPage();
    const errs92 = [];
    p92.on('pageerror', (e) => errs92.push(String(e.message || e)));
    await p92.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p92.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvNb65 && window.__amvQueue), null, { timeout: 30000 });
    await sleep(2200);

    ok(await p92.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), 'NB-92: context prefers reduced motion');

    const readT92 = () => p92.evaluate(() => {
      const info = (id) => {
        const el = document.getElementById(id);
        const cs = getComputedStyle(el);
        const tf = cs.transform && cs.transform !== 'none' ? cs.transform : 'matrix(1,0,0,1,0,0)';
        const m = new DOMMatrixReadOnly(tf);
        const r = el.getBoundingClientRect();
        return {
          tx: m.m41, ty: m.m42, op: parseFloat(cs.opacity),
          dur: cs.transitionDuration, ease: cs.transitionTimingFunction, delay: cs.transitionDelay,
          x: r.left, y: r.top, w: r.width, h: r.height,
        };
      };
      const bar = document.getElementById('libTopBar');
      return {
        nav: info('libNav'), main: info('libMain'), bar: info('libPlayerBar'), np: info('npShell'),
        mode: document.getElementById('app').classList.contains('amv-stage-mode') ? 'stage' : 'library',
        libTopBarDisplay: bar ? getComputedStyle(bar).display : '',
        metaCursor: getComputedStyle(document.querySelector('.libBarMeta')).cursor,
        vh: window.innerHeight,
      };
    });

    const base92 = await readT92();
    const allDur08 = (e) => {
      const parts = String(e.dur || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.length > 0 && parts.every((v) => v === '0.8s');
    };
    const easeOk = (e) => {
      const tokens = String(e.ease || '').match(/cubic-bezier\([^)]*\)|ease(?:-in|-out|-in-out)?|linear/g) || [];
      return tokens.length > 0 && tokens.every((s) => /^cubic-bezier\(0\.4,\s*0,\s*0\.15,\s*1\)$/.test(s.trim()));
    };
    for (const k of ['nav', 'main', 'bar', 'np']) {
      ok(allDur08(base92[k]), 'NB-92: ' + k + ' transition-duration is 0.8s under reduced motion (' + base92[k].dur + ')');
      ok(easeOk(base92[k]), 'NB-92: ' + k + ' easing is cubic-bezier(0.4, 0, 0.15, 1) (' + base92[k].ease + ')');
    }
    ok(base92.metaCursor === 'pointer', 'NB-92: bottom bar meta area has pointer cursor (' + base92.metaCursor + ')');
    ok(base92.libTopBarDisplay === 'none', 'NB-92: #libTopBar stays display:none in library mode (' + base92.libTopBarDisplay + ')');
    ok(base92.np.ty >= base92.vh - 2, 'NB-92: #npShell parked below viewport (' + base92.np.ty + ')');

    // Seeking must not open the Player via the meta click handler.
    await p92.click('#libBarSeekTrack');
    await sleep(220);
    ok((await readT92()).mode === 'library', 'NB-92: clicking seek track does not open Player');

    // Open by clicking the song title in the bottom bar.
    await p92.click('#libBarTitle');
    await sleep(260);
    const midOpen92a = await readT92();
    await sleep(150);
    const midOpen92b = await readT92();
    ok(midOpen92a.mode === 'stage', 'NB-92: clicking #libBarTitle opens Player mode');
    ok(midOpen92a.nav.tx < -1 && midOpen92a.nav.tx > -1.1 * base92.nav.w * 0.95, 'NB-92: mid-open #libNav tx between start and end, moving left (' + midOpen92a.nav.tx + ')');
    ok(midOpen92a.main.tx > 1 && midOpen92a.main.tx < 1.1 * base92.main.w * 0.95, 'NB-92: mid-open #libMain tx between start and end, moving right (' + midOpen92a.main.tx + ')');
    ok(midOpen92a.np.ty > 1 && midOpen92a.np.ty < base92.np.ty * 0.95, 'NB-92: mid-open #npShell still below final position, rising (' + midOpen92a.np.ty + ')');
    ok(midOpen92a.bar.ty > 0.5 && midOpen92a.bar.op < 1, 'NB-92: mid-open #libPlayerBar slides down + fades (' + midOpen92a.bar.ty + ', op ' + midOpen92a.bar.op + ')');
    ok(midOpen92a.nav.op < 1 && midOpen92a.main.op < 1 && midOpen92a.np.op > 0 && midOpen92a.np.op < 1, 'NB-92: mid-open parts fade while sheet rises');
    ok(midOpen92b.nav.tx < midOpen92a.nav.tx - 0.5, 'NB-92: #libNav continues moving left (' + midOpen92a.nav.tx + ' -> ' + midOpen92b.nav.tx + ')');
    ok(midOpen92b.main.tx > midOpen92a.main.tx + 0.5, 'NB-92: #libMain continues moving right (' + midOpen92a.main.tx + ' -> ' + midOpen92b.main.tx + ')');
    ok(midOpen92b.np.ty < midOpen92a.np.ty - 0.5, 'NB-92: #npShell continues rising (' + midOpen92a.np.ty + ' -> ' + midOpen92b.np.ty + ')');

    await sleep(1100);
    const openDone92 = await readT92();
    ok(openDone92.mode === 'stage' && Math.abs(openDone92.np.ty) <= 1, 'NB-92: opened #npShell rests at ty 0 (' + openDone92.np.ty + ')');
    ok(openDone92.nav.tx <= -1.1 * base92.nav.w * 0.98 && openDone92.main.tx >= 1.1 * base92.main.w * 0.98 && openDone92.bar.op === 0, 'NB-92: opened library parts settle offscreen/faded');
    ok(openDone92.libTopBarDisplay === 'none', 'NB-92: #libTopBar stays display:none in stage mode (' + openDone92.libTopBarDisplay + ')');

    // Close: reverse choreography (sheet down first, library parts return with delayed start).
    await p92.click('#npCollapseBtn');
    await sleep(260);
    const midClose92a = await readT92();
    await sleep(150);
    const midClose92b = await readT92();
    ok(midClose92a.mode === 'library', 'NB-92: collapsing returns to library mode');
    ok(midClose92a.np.ty > 1 && midClose92a.np.ty < base92.np.ty * 0.95, 'NB-92: mid-close #npShell slides down (' + midClose92a.np.ty + ')');
    ok(midClose92b.np.ty > midClose92a.np.ty + 0.5, 'NB-92: #npShell continues sliding down (' + midClose92a.np.ty + ' -> ' + midClose92b.np.ty + ')');
    ok(midClose92a.nav.tx < -1 && midClose92a.nav.tx > openDone92.nav.tx, 'NB-92: mid-close #libNav returns from left (' + midClose92a.nav.tx + ')');
    ok(midClose92a.main.tx > 1 && midClose92a.main.tx < openDone92.main.tx, 'NB-92: mid-close #libMain returns from right (' + midClose92a.main.tx + ')');
    ok(midClose92a.bar.ty > 0.5 && midClose92a.bar.op < 1, 'NB-92: mid-close #libPlayerBar returns upward (' + midClose92a.bar.ty + ', op ' + midClose92a.bar.op + ')');
    ok(midClose92b.nav.tx > midClose92a.nav.tx + 0.5, 'NB-92: #libNav continues returning from left (' + midClose92a.nav.tx + ' -> ' + midClose92b.nav.tx + ')');
    ok(midClose92b.main.tx < midClose92a.main.tx - 0.5, 'NB-92: #libMain continues returning from right (' + midClose92a.main.tx + ' -> ' + midClose92b.main.tx + ')');
    ok(midClose92b.bar.ty < midClose92a.bar.ty - 0.5, 'NB-92: #libPlayerBar continues returning upward (' + midClose92a.bar.ty + ' -> ' + midClose92b.bar.ty + ')');

    await sleep(1100);
    const closeDone92 = await readT92();
    ok(closeDone92.mode === 'library' && closeDone92.np.ty >= base92.vh - 2, 'NB-92: closed #npShell parks below viewport again (' + closeDone92.np.ty + ')');
    ok(Math.abs(closeDone92.nav.tx) <= 1 && Math.abs(closeDone92.main.tx) <= 1 && Math.abs(closeDone92.bar.ty) <= 1 && closeDone92.nav.op === 1 && closeDone92.main.op === 1 && closeDone92.bar.op === 1, 'NB-92: closed library parts restore geometry + opacity 1');

    // Clicking the artist/sub area also opens Player.
    await p92.evaluate(() => { const a = document.getElementById('libBarArtist'); if (a) a.click(); });
    await sleep(120);
    ok((await readT92()).mode === 'stage', 'NB-92: clicking artist area opens Player');
    await p92.click('#npCollapseBtn');
    await sleep(1100);

    // Rapid open/close under reduced motion must settle cleanly (no stale timers / stuck states).
    await p92.evaluate(async () => {
      const wait = (ms) => new Promise((res) => setTimeout(res, ms));
      const s = window.__amvShell;
      s.openNowPlaying(); await wait(45);
      s.closeNowPlaying(); await wait(45);
      s.openNowPlaying(); await wait(45);
      s.closeNowPlaying(); await wait(45);
      s.openNowPlaying();
    });
    await sleep(1200);
    const rapid92 = await readT92();
    ok(rapid92.mode === 'stage' && Math.abs(rapid92.np.ty) <= 1 && rapid92.nav.op === 0 && rapid92.main.op === 0 && rapid92.bar.op === 0, 'NB-92: rapid toggle settles on Player under reduced motion');
    await p92.evaluate(() => window.__amvShell.closeNowPlaying());
    await sleep(1100);
    const rapidBack92 = await readT92();
    ok(rapidBack92.mode === 'library' && rapidBack92.np.ty >= base92.vh - 2 && Math.abs(rapidBack92.nav.tx) <= 1 && Math.abs(rapidBack92.main.tx) <= 1 && rapidBack92.nav.op === 1, 'NB-92: rapid toggle settles back on Library under reduced motion');
    ok(errs92.length === 0, 'NB-92: zero pageerrors (' + errs92.join(' | ') + ')');
    await ctx92.close();
  }

  // ---- NB-105: source switch sync (overlapping songs) + sidebar Now Playing mirrors queue ----
  await runNb105SyncChecks(browser, url, ok);

  await context.close();
  await browser.close();
  srv.close();
  console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
  if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });