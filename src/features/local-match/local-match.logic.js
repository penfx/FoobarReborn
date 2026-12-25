  // ======================= 2-tier local file matching (online track -> existing local file) =======================
  // Tier 1: exact source map (Archive.org / G-Drive / transfer.it -> local path) + normalized filename & exact byte size
  //         across ~/Music/Downcode.
  // Tier 2: metadata match (title+album, fallback title+artist) against local tracks in foobar2000 playlists,
  //         with <= 3s duration tolerance and a strict lossless/lossy quality guard.
  const LM_SOURCE_MAP_KEY = 'amv_local_source_map_v1';
  const LM_SOURCE_MAP_MAX = 1200;
  const LM_LOCAL_DURATION_TOLERANCE = 3;
  const LM_AUDIO_EXT = ['flac', 'wav', 'wave', 'aiff', 'aif', 'aifc', 'alac', 'ape', 'wv', 'shn', 'dsf', 'dff', 'dsd', 'iso', 'tak', 'tta', 'mp3', 'aac', 'ogg', 'oga', 'opus', 'wma', 'm4a', 'mp4'];
  const LM_LOSSLESS_EXT = ['flac', 'wav', 'wave', 'aif', 'aiff', 'aifc', 'alac', 'ape', 'wv', 'shn', 'dsf', 'dff', 'dsd', 'iso', 'tak', 'tta'];
  const LM_LOSSY_EXT = ['mp3', 'aac', 'ogg', 'oga', 'opus', 'wma', 'm4a', 'mp4'];
  const LM_CACHE_PATH_RE = /(?:^|[\\/])(?:amv-buffer-cache|amv-downcode-cache|amv-ia-cache|amv-music-cache)(?:[\\/]|$)/i;

  function lmDecodeText(v) {
    const s = String(v == null ? '' : v);
    try { if (typeof decodeDisplayText === 'function') return decodeDisplayText(s); } catch (e) {}
    if (s.indexOf('%') < 0) return s;
    try { return decodeURIComponent(s); } catch (e) {
      return s.replace(/%([0-9a-f]{2})/gi, (m) => { try { return decodeURIComponent(m); } catch (e2) { return m; } });
    }
  }

  function lmFoldText(v) {
    let s = lmDecodeText(v).toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    s = s.replace(/đ/g, 'd');
    try {
      s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
    } catch (e) {
      s = s.replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ');
    }
    return s.replace(/\s+/g, ' ').trim();
  }

  // Metadata text: lowercase, diacritics folded (Vietnamese đ/Đ -> d), track-number prefix stripped, punctuation/space collapsed.
  function localMatchNormalizeText(v) {
    let s = lmDecodeText(v).toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    s = s.replace(/đ/g, 'd');
    const prefixRe = /^\s*(?:\d{1,3}\s*-\s*\d{1,3}[\s._-]+|\d{1,3}\s*(?:[-–—.)]+|_)\s*)/;
    for (let i = 0; i < 3 && prefixRe.test(s); i++) s = s.replace(prefixRe, '').replace(/\s+/g, ' ').trim();
    return lmFoldText(s);
  }

  // Filename without extension, folded/punctuated-collapsed (case + diacritics insensitive). Track numbers kept significant.
  function localMatchNormalizeFilename(v) {
    let s = lmDecodeText(v).split(/[?#]/)[0].replace(/\\/g, '/');
    s = s.split('/').pop() || '';
    s = s.replace(/\.[a-z0-9]{1,5}$/i, '');
    return lmFoldText(s);
  }

  function localMatchFileName(v) {
    let s = lmDecodeText(v).split(/[?#]/)[0].replace(/\\/g, '/');
    return s.split('/').pop() || '';
  }

  function localMatchExt(x) {
    let s = '';
    if (x && typeof x === 'object') {
      s = x.path || x.localPath || x.name || x.file || x.url || x.remoteUrl || x.absolutePath || '';
      if (!s && (x.ext || x.format)) {
        const e = String(x.ext || x.format || '').replace(/^\./, '').toLowerCase();
        return e === 'mpeg' ? 'mp3' : e;
      }
    } else {
      s = String(x || '');
    }
    s = String(s || '').split(/[?#]/)[0];
    const m = /\.([a-z0-9]{1,5})$/i.exec(s);
    if (!m) return '';
    const e = m[1].toLowerCase();
    if (e === 'wave') return 'wav';
    if (e === 'aifc') return 'aiff';
    if (e === 'oga') return 'ogg';
    if (e === 'mp4') return 'm4a';
    return e;
  }

  function localMatchFormat(x) {
    if (x && typeof x === 'object') {
      const f = String(x.format || x.fmt || x.codec || x.mimeType || '').trim();
      const e = localMatchExt(x);
      if (/alac/i.test(f)) return 'ALAC';
      if (e) {
        const map = { flac: 'FLAC', wav: 'WAV', aiff: 'AIFF', aif: 'AIFF', alac: 'ALAC', ape: 'APE', wv: 'WV', dsf: 'DSF', dff: 'DFF', dsd: 'DSD', iso: 'ISO', mp3: 'MP3', aac: 'AAC', ogg: 'OGG', opus: 'OPUS', wma: 'WMA', m4a: 'M4A', tak: 'TAK', tta: 'TTA' };
        if (map[e]) return map[e];
      }
      return f.toUpperCase();
    }
    return (localMatchExt(x) || '').toUpperCase();
  }

  function localMatchIsLossless(x) {
    if (x && typeof x === 'object' && x.lossless === true) return true;
    const ext = localMatchExt(x);
    const fmtRaw = x && typeof x === 'object' ? String(x.format || x.fmt || x.codec || x.mimeType || '') : '';
    const fmt = fmtRaw.toLowerCase();
    if (ext === 'alac') return true;
    if (ext === 'm4a' || ext === 'aac') return /\balac\b|lossless/.test(fmt);
    if (LM_LOSSLESS_EXT.includes(ext)) return true;
    if (/\balac\b/.test(fmt)) return true;
    if (!ext && /\b(?:flac|wav|aiff|aif|alac|ape|wv|dsf|dff|dsd|iso|tak|tta)\b/.test(fmt)) return true;
    return false;
  }

  function localMatchIsLossy(x) {
    if (x && typeof x === 'object' && x.lossless === false) {
      const ext = localMatchExt(x);
      if (!LM_LOSSLESS_EXT.includes(ext)) return true;
    }
    if (localMatchIsLossless(x)) return false;
    const ext = localMatchExt(x);
    return LM_LOSSY_EXT.includes(ext) || !ext;
  }

  function localMatchQualityAllows(requested, local) {
    if (!localMatchIsLossless(requested)) return true;
    return localMatchIsLossless(local);
  }

  // ---- source keys ----
  function localMatchArchiveKey(identifier, filename) {
    const id = lmDecodeText(identifier || '').trim();
    const norm = localMatchNormalizeFilename(filename || '');
    if (!id || !norm) return '';
    return 'archive:' + id.toLowerCase() + '/' + norm;
  }

  function localMatchGdriveKey(fileId, opts) {
    const id = String(fileId || '').trim();
    if (!id) return '';
    if (opts && opts.name && opts.composite) return 'gdrive:' + id + '/' + localMatchNormalizeFilename(opts.name);
    return 'gdrive:' + id;
  }

  function localMatchTransferKey(xh, handleOrName) {
    const code = String(xh || '').trim();
    const h = String(handleOrName || '').trim();
    if (!code || !h) return '';
    const isHandle = !/\.[a-z0-9]{1,5}$/i.test(h);
    return 'transferit:' + code + '/' + (isHandle ? h : localMatchNormalizeFilename(h));
  }

  function localMatchSourceKeys(subject) {
    const keys = [];
    const seen = new Set();
    const add = (k) => { if (k && !seen.has(k)) { seen.add(k); keys.push(k); } };
    const s = typeof subject === 'string' ? { url: subject } : (subject || {});
    if (Array.isArray(s.sourceKeys)) for (const k of s.sourceKeys) add(String(k || '').trim());
    if (s.sourceKey) add(String(s.sourceKey).trim());
    const urls = [s.url, s.remoteUrl, s._remoteUrl, s._statusUrl, s.path].filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
    for (const u of urls) {
      const m = /archive\.org\/(?:download|details|metadata|embed|stream)\/([^/?#]+)\/([^?#]+)/i.exec(u);
      if (m) {
        let id = m[1], file = m[2];
        try { id = decodeURIComponent(id); } catch (e) {}
        try { file = decodeURIComponent(file); } catch (e) {}
        add(localMatchArchiveKey(id, file));
      }
      const tm = /transfer\.it\/t\/([^/?#]+)\/([^/?#]+)/i.exec(u);
      if (tm) {
        let code = tm[1], h = tm[2];
        try { code = decodeURIComponent(code); h = decodeURIComponent(h); } catch (e) {}
        add(localMatchTransferKey(code, h));
      }
    }
    if (s.identifier) {
      const names = [];
      if (s.name) names.push(s.name);
      if (s.file) names.push(s.file);
      if (Array.isArray(s.names)) for (const n of s.names) names.push(n);
      for (const n of names) add(localMatchArchiveKey(s.identifier, n));
    }
    const gd = s.gdrive && typeof s.gdrive === 'object' ? s.gdrive : null;
    let gdId = '';
    if (gd && gd.id) gdId = gd.id;
    else if (s.gdriveId) gdId = s.gdriveId;
    else if (s.source === 'gdrive' && (s.id || s.fileId)) gdId = s.id || s.fileId;
    if (gdId) {
      const composite = !!(gd && gd.mode === 'zip' && !gd.id) || (s.source === 'gdrive' && !gd);
      add(localMatchGdriveKey(gdId, composite && s.name ? { name: s.name, composite: true } : null));
    }
    const isTransfer = s.source === 'transfer' || s.transferit === true || !!s.xh || !!s.dcXh;
    if (isTransfer) {
      const code = s.xh || s.dcXh || s.transferCode || '';
      const h = s.h || s.handle || s.name || s.file || '';
      if (code) add(localMatchTransferKey(code, h));
    }
    return keys;
  }

  // ---- source map (localStorage, bounded LRU) ----
  let lmSourceMap = null;
  function localMatchSourceMapLoad() {
    if (lmSourceMap) return lmSourceMap;
    let map = {};
    try {
      const raw = localStorage.getItem(LM_SOURCE_MAP_KEY);
      if (raw) {
        const v = JSON.parse(raw);
        if (v && typeof v === 'object' && !Array.isArray(v)) map = v;
      }
    } catch (e) { map = {}; }
    lmSourceMap = map;
    return lmSourceMap;
  }
  function localMatchSourceMapSave(map) {
    const keys = Object.keys(map);
    if (keys.length > LM_SOURCE_MAP_MAX) {
      keys.sort((a, b) => (Number(map[a] && map[a].updatedAt) || 0) - (Number(map[b] && map[b].updatedAt) || 0));
      for (const k of keys.slice(0, keys.length - LM_SOURCE_MAP_MAX)) delete map[k];
    }
    lmSourceMap = map;
    try { localStorage.setItem(LM_SOURCE_MAP_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function localMatchSourceMapGet(key) {
    if (!key) return null;
    const map = localMatchSourceMapLoad();
    const rec = map[key];
    return rec && typeof rec === 'object' ? rec : null;
  }
  function localMatchSourceMapSet(key, rec) {
    if (!key || !rec || !rec.path) return false;
    const map = localMatchSourceMapLoad();
    map[key] = {
      path: String(rec.path),
      size: Number(rec.size) || 0,
      format: String(rec.format || ''),
      updatedAt: rec.updatedAt != null && Number.isFinite(Number(rec.updatedAt)) ? Number(rec.updatedAt) : Date.now(),
    };
    localMatchSourceMapSave(map);
    return true;
  }
  function localMatchSourceMapDelete(key) {
    if (!key) return false;
    const map = localMatchSourceMapLoad();
    if (!(key in map)) return false;
    delete map[key];
    localMatchSourceMapSave(map);
    return true;
  }
  function localMatchSourceMapClear() {
    lmSourceMap = {};
    try { localStorage.removeItem(LM_SOURCE_MAP_KEY); } catch (e) {}
  }
  function localMatchSourceMapReload() { lmSourceMap = null; return localMatchSourceMapLoad(); }
  function localMatchSourceMapEntries() {
    const map = localMatchSourceMapLoad();
    return Object.keys(map).map((key) => ({ key, entry: Object.assign({}, map[key]) }));
  }

  // ---- file probing ----
  async function localMatchProbeFile(path) {
    if (!path) return { exists: false, size: 0 };
    try {
      const fi = await call('file.getInfo', { path: String(path) });
      if (!fi) return { exists: false, size: 0, unknown: true };
      if (fi.exists !== true || fi.isFile === false) return { exists: false, size: 0 };
      const size = Number(fi.size) || 0;
      if (!(size > 0)) return { exists: false, size: 0, empty: true };
      return { exists: true, size, modified: Number(fi.modified) || 0 };
    } catch (e) {
      return { exists: false, size: 0, unknown: true };
    }
  }

  // ---- ~/Music/Downcode scan (for Tier 1 filename + exact size) ----
  let lmDowncodeCache = { loadedAt: 0, entries: [], promise: null };
  const LM_DOWNCODE_TTL_MS = 5000;
  function localMatchDowncodeRoots() {
    const win = typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform();
    const list = [];
    const add = (p) => { if (p && !list.some((x) => x.toLowerCase() === p.toLowerCase())) list.push(p); };
    if (win) {
      add('~\\Music\\Downcode');
      add('~/Music/Downcode');
      add('%USERPROFILE%\\Music\\Downcode');
    } else {
      add('~/Music/Downcode');
    }
    return list;
  }
  function localMatchJoinPath(base, name) {
    const b = String(base || '').replace(/[/\\]+$/, '');
    const n = String(name || '').replace(/^[/\\]+/, '');
    const sep = /\\/.test(b) ? '\\' : '/';
    return b ? b + sep + n : n;
  }
  function localMatchDowncodeSavedPath(albumDir, fileName) {
    const album = String(albumDir || 'Downcode').replace(/[/\\]+/g, '_');
    const file = String(fileName || 'track').replace(/[/\\]+/g, '_');
    return '~/Music/Downcode/' + album + '/' + file;
  }
  function localMatchInvalidateDowncodeScan() {
    lmDowncodeCache.loadedAt = 0;
  }
  function lmParseListEntries(ls) {
    if (!ls) return { files: [], dirs: [] };
    if (typeof amvMusicListEntries === 'function') {
      try { return amvMusicListEntries(ls); } catch (e) {}
    }
    const files = [], dirs = [];
    const addF = (x) => {
      if (!x) return;
      const name = String((x && (x.name || x.path)) || x || '').split(/[/\\]/).pop();
      if (!name || (x && (x.dir || x.isDirectory))) return;
      files.push({ name, path: (x && x.path) || '', size: x && x.size, modified: x && x.modified });
    };
    const addD = (x) => {
      if (!x) return;
      const name = String((x && (x.name || x.path)) || x || '').split(/[/\\]/).pop();
      if (name) dirs.push(name);
    };
    if (Array.isArray(ls.files)) for (const x of ls.files) addF(x);
    if (Array.isArray(ls.directories)) for (const x of ls.directories) addD(x);
    if (Array.isArray(ls.items)) for (const x of ls.items) { if (x && (x.dir || x.isDirectory)) addD(x); else addF(x); }
    if (Array.isArray(ls.entries)) for (const x of ls.entries) { if (x && (x.dir || x.isDirectory)) addD(x); else addF(x); }
    return { files, dirs };
  }
  async function lmWalkDowncodeDir(dir, out, depth, seen) {
    if (depth > 6 || out.length >= 4000) return;
    const dk = String(dir || '').toLowerCase();
    if (!dk || seen.has(dk)) return;
    seen.add(dk);
    let ls = null;
    try { ls = await call('file.list', { path: dir }); } catch (e) { return; }
    const parsed = lmParseListEntries(ls);
    for (const f of parsed.files) {
      const name = f.name || localMatchFileName(f.path);
      const ext = localMatchExt(name);
      if (!LM_AUDIO_EXT.includes(ext)) continue;
      const full = f.path && /[/\\]/.test(f.path) ? f.path : localMatchJoinPath(dir, name);
      out.push({
        path: full,
        name,
        size: Number(f.size) || 0,
        modified: Number(f.modified) || 0,
        ext,
        format: localMatchFormat(name),
        lossless: localMatchIsLossless({ path: full, name }),
      });
      if (out.length >= 4000) return;
    }
    for (const name of parsed.dirs) {
      if (!name || /^\./.test(name)) continue;
      await lmWalkDowncodeDir(localMatchJoinPath(dir, name), out, depth + 1, seen);
    }
  }
  async function localMatchScanDowncode(force) {
    const now = Date.now();
    if (!force && lmDowncodeCache.loadedAt) {
      if (now - lmDowncodeCache.loadedAt >= LM_DOWNCODE_TTL_MS && !lmDowncodeCache.promise) {
        localMatchScanDowncode(true).catch(() => {});
      }
      return lmDowncodeCache.entries;
    }
    if (lmDowncodeCache.promise) return lmDowncodeCache.promise;
    lmDowncodeCache.promise = (async () => {
      const out = [];
      const seen = new Set();
      for (const root of localMatchDowncodeRoots()) {
        try { await lmWalkDowncodeDir(root, out, 0, seen); } catch (e) {}
      }
      lmDowncodeCache.entries = out;
      lmDowncodeCache.loadedAt = Date.now();
      return out;
    })().finally(() => { lmDowncodeCache.promise = null; });
    return lmDowncodeCache.promise;
  }

  // ---- local playlist index (Tier 2) ----
  let lmIndex = { entries: [], byTitle: new Map(), loadedAt: 0, promise: null, dirty: false };
  let lmIndexTimer = 0;
  function lmIsCachePath(p) {
    const s = String(p || '').replace(/\\/g, '/');
    if (!s || /^https?:\/\//i.test(s)) return true;
    if (LM_CACHE_PATH_RE.test(s)) return true;
    try { if (typeof isBufPath === 'function' && isBufPath(s)) return true; } catch (e) {}
    try { if (typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(s)) return true; } catch (e) {}
    return false;
  }
  async function lmFallbackLoadTracks() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const out = [];
    for (const l of lists) {
      if (!l || !l.guid) continue;
      let start = 0;
      for (let guard = 0; guard < 200; guard++) {
        const r = await call('playlist.getTracks', {
          playlistGuid: l.guid, start, count: 500,
          fields: ['path', 'absolutePath', 'subsong', 'title', 'artist', 'albumArtist', 'album', 'duration', 'codec', 'format'],
        });
        const batch = r && (Array.isArray(r.tracks) ? r.tracks : (Array.isArray(r.items) ? r.items : null));
        if (!batch) break;
        for (const t of batch) out.push(t);
        start += batch.length;
        if (!batch.length || start >= (r.total || batch.length + start)) break;
      }
    }
    return out;
  }
  async function localMatchBuildIndex() {
    let rows = null;
    try {
      if (typeof libBrowseLoadAllTracks === 'function') rows = await libBrowseLoadAllTracks();
    } catch (e) { rows = null; }
    if (!Array.isArray(rows)) rows = await lmFallbackLoadTracks();
    const entries = [];
    const byTitle = new Map();
    const seen = new Set();
    for (const r of rows || []) {
      if (!r) continue;
      const p = String(r.absolutePath || r.path || '').replace(/^file:\/\//i, '');
      if (!p || lmIsCachePath(p)) continue;
      const ext = localMatchExt(p);
      if (!LM_AUDIO_EXT.includes(ext)) continue;
      const key = p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const titleN = localMatchNormalizeText(r.title || localMatchFileName(p));
      if (!titleN) continue;
      const albumN = localMatchNormalizeText(r.album || '');
      const artistN = localMatchNormalizeText(r.artist || r.albumArtist || '');
      const duration = Number(r.duration) || 0;
      const lossless = localMatchIsLossless({ path: p, format: r.format || r.codec || '', codec: r.codec || '' });
      const ent = {
        path: p,
        titleN,
        albumN,
        artistN,
        duration,
        ext,
        lossless,
        format: localMatchFormat({ path: p, format: r.format || r.codec || '' }),
      };
      entries.push(ent);
      let arr = byTitle.get(titleN);
      if (!arr) { arr = []; byTitle.set(titleN, arr); }
      arr.push(ent);
    }
    return { entries, byTitle };
  }
  function localMatchRefreshIndex() {
    if (lmIndex.promise) return lmIndex.promise;
    lmIndex.dirty = false;
    lmIndex.promise = (async () => {
      try {
        const built = await localMatchBuildIndex();
        lmIndex.entries = built.entries;
        lmIndex.byTitle = built.byTitle;
      } catch (e) {
        lmIndex.entries = lmIndex.entries || [];
        lmIndex.byTitle = lmIndex.byTitle || new Map();
      } finally {
        lmIndex.loadedAt = Date.now();
        lmIndex.promise = null;
      }
      if (lmIndex.dirty) localMatchScheduleIndexRefresh(60);
      return lmIndex;
    })();
    return lmIndex.promise;
  }
  function localMatchScheduleIndexRefresh(delay) {
    lmIndex.dirty = true;
    if (lmIndexTimer) clearTimeout(lmIndexTimer);
    lmIndexTimer = setTimeout(() => {
      lmIndexTimer = 0;
      if (lmIndex.promise) { localMatchScheduleIndexRefresh(80); return; }
      localMatchRefreshIndex().catch(() => {});
    }, typeof delay === 'number' ? delay : 140);
  }
  async function localMatchEnsureIndex() {
    if (lmIndex.loadedAt) return lmIndex;
    if (lmIndex.promise) { try { await lmIndex.promise; } catch (e) {} return lmIndex; }
    return await localMatchRefreshIndex();
  }

  // ---- Tier 1: source map ----
  async function localMatchTier1SourceMap(track) {
    const keys = localMatchSourceKeys(track);
    if (!keys.length) return null;
    const map = localMatchSourceMapLoad();
    for (const key of keys) {
      const rec = map[key];
      if (!rec || !rec.path) continue;
      const fi = await localMatchProbeFile(rec.path);
      if (!fi.exists) {
        if (fi.unknown) continue;
        localMatchSourceMapDelete(key);
        continue;
      }
      const localObj = { path: rec.path, format: rec.format || localMatchExt(rec.path) };
      if (!localMatchQualityAllows(track, localObj)) continue;
      rec.updatedAt = Date.now();
      localMatchSourceMapSave(map);
      return {
        path: String(rec.path),
        size: fi.size,
        format: localMatchFormat(localObj),
        lossless: localMatchIsLossless(localObj),
        tier: 'source-map',
        sourceKey: key,
      };
    }
    return null;
  }

  function lmOnlineFileName(track) {
    if (!track || typeof track !== 'object') return '';
    const cand = [track.name, track.file, track.filename, track.path, track.url, track.remoteUrl, track._remoteUrl].filter(Boolean);
    for (const c of cand) {
      const s = String(c);
      if (/^https?:\/\//i.test(s) || /[/\\]/.test(s) || /\.[a-z0-9]{1,5}(?:[?#]|$)/i.test(s)) {
        const base = localMatchFileName(s);
        if (base && /\.[a-z0-9]{1,5}$/i.test(base)) return base;
      }
    }
    for (const c of cand) {
      const b = localMatchFileName(c);
      if (b) return b;
    }
    return '';
  }

  // ---- Tier 1: normalized filename + exact byte size (Downcode scan) ----
  async function localMatchTier1FilenameSize(track) {
    const onlineName = lmOnlineFileName(track);
    const onlineSize = Number(track && track.size) || 0;
    if (!onlineName || !(onlineSize > 0)) return null;
    const norm = localMatchNormalizeFilename(onlineName);
    if (!norm) return null;
    const entries = await localMatchScanDowncode(false);
    const hits = [];
    for (const e of entries) {
      if (localMatchNormalizeFilename(e.name) !== norm) continue;
      let sz = Number(e.size) || 0;
      if (!(sz > 0)) {
        const pfi = await localMatchProbeFile(e.path);
        if (pfi.exists) { sz = pfi.size; e.size = sz; }
      }
      if (sz !== onlineSize) continue;
      const localObj = { path: e.path, format: e.format || e.ext || '' };
      if (!localMatchQualityAllows(track, localObj)) continue;
      const fi = await localMatchProbeFile(e.path);
      if (!fi.exists || fi.size !== onlineSize) continue;
      hits.push({
        path: e.path,
        size: fi.size,
        format: e.format || localMatchFormat(localObj),
        lossless: localMatchIsLossless(localObj),
        tier: 'filename-size',
      });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => (Number(b.lossless) - Number(a.lossless)) || String(a.path).localeCompare(String(b.path)));
    return hits[0];
  }

  // ---- Tier 2: metadata match against local playlist tracks ----
  async function localMatchTier2Metadata(track) {
    if (!track || typeof track !== 'object') return null;
    const titleN = localMatchNormalizeText(track.title || '');
    if (!titleN) return null;
    const albumN = localMatchNormalizeText(track.album || '');
    const artistN = localMatchNormalizeText(track.artist || '');
    const dur = Number(track.duration) || 0;
    await localMatchEnsureIndex();
    const list = (lmIndex.byTitle && lmIndex.byTitle.get(titleN)) || [];
    if (!list.length) return null;
    const reqLossless = localMatchIsLossless(track);
    const hits = [];
    for (const c of list) {
      const albumMatch = !!(albumN && c.albumN && albumN === c.albumN);
      let fallbackArtist = false;
      if (!albumMatch) {
        if (albumN && c.albumN) continue;
        if (!(artistN && c.artistN && artistN === c.artistN)) continue;
        fallbackArtist = true;
      }
      if (dur > 0 && c.duration > 0 && Math.abs(c.duration - dur) > LM_LOCAL_DURATION_TOLERANCE) continue;
      if (reqLossless && !c.lossless) continue;
      const fi = await localMatchProbeFile(c.path);
      if (!fi.exists) continue;
      hits.push({
        path: c.path,
        size: fi.size,
        format: c.format || localMatchFormat({ path: c.path }),
        lossless: c.lossless,
        tier: 'metadata',
        albumMatch,
        fallbackArtist,
        durationDiff: (dur > 0 && c.duration > 0) ? Math.abs(c.duration - dur) : 0,
      });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => {
      if (!!b.lossless !== !!a.lossless) return Number(!!b.lossless) - Number(!!a.lossless);
      if (!!b.albumMatch !== !!a.albumMatch) return Number(!!b.albumMatch) - Number(!!a.albumMatch);
      if (a.durationDiff !== b.durationDiff) return a.durationDiff - b.durationDiff;
      return String(a.path).localeCompare(String(b.path));
    });
    return hits[0];
  }

  async function localMatchResolve(track, opts) {
    try {
      if (!track) return null;
      const subject = typeof track === 'string' ? { url: track } : track;
      const o = opts || {};
      let hit = null;
      if (!o.skipSourceMap) {
        hit = await localMatchTier1SourceMap(subject);
        if (hit) return hit;
      }
      if (!o.skipDowncode) {
        hit = await localMatchTier1FilenameSize(subject);
        if (hit) return hit;
      }
      if (!o.skipMetadata) {
        hit = await localMatchTier2Metadata(subject);
        if (hit) return hit;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  // ---- recording mappings ----
  async function localMatchRecordSource(subject, path, opts) {
    try {
      if (!subject || !path) return false;
      const keys = localMatchSourceKeys(subject);
      if (!keys.length) return false;
      const o = opts || {};
      const fi = await localMatchProbeFile(path);
      if (!fi.exists) return false;
      const size = fi.size;
      if (!(size > 0)) return false;
      const format = String(o.format || localMatchFormat({ path })).toLowerCase();
      const at = Date.now();
      let ok = false;
      for (const key of keys) {
        if (localMatchSourceMapSet(key, { path: String(path), size, format, updatedAt: at })) ok = true;
      }
      if (ok) localMatchInvalidateDowncodeScan();
      return ok;
    } catch (e) {
      return false;
    }
  }

  function localMatchRecordCacheDownload(url, cachePath, meta) {
    const m = meta || {};
    const subject = {
      url,
      name: m.name || localMatchFileName(url),
      identifier: m.identifier || '',
      title: m.title || '',
      artist: m.artist || '',
      album: m.album || '',
      format: m.format || '',
    };
    return localMatchRecordSource(subject, cachePath, { size: m.size || 0, format: m.format || localMatchFormat({ path: cachePath }) }).catch(() => false);
  }

  function localMatchDowncodeSubject(album, item) {
    const t = item || {};
    const subject = Object.assign({}, t);
    if (album) {
      subject.album = album.title || album.name || '';
      subject.source = t.source || album.source || '';
      if (album.source === 'transfer' || t.source === 'transfer') {
        subject.source = 'transfer';
        subject.xh = album.xh || t.xh || '';
        subject.h = t.h || t.handle || '';
      }
      if (album.source === 'gdrive' || t.source === 'gdrive' || t.gdrive) {
        subject.gdriveId = album.gdriveId || t.gdriveId || '';
        if (!subject.gdrive && t.gdrive) subject.gdrive = t.gdrive;
        else if (!subject.gdrive && subject.gdriveId) subject.gdrive = { mode: 'file', id: subject.gdriveId };
      }
    }
    if (!subject.url && t.key && /^https?:\/\//i.test(String(t.key))) subject.url = t.key;
    if (!subject.name) subject.name = t.name || localMatchFileName(t.path || '');
    return subject;
  }

  async function localMatchResolveDowncode(album, item, opts) {
    if (!album || !item || item.kind === 'cover') return null;
    try {
      return await localMatchResolve(localMatchDowncodeSubject(album, item), opts);
    } catch (e) { return null; }
  }

  function localMatchRecordDowncodeSource(album, item, path) {
    if (!album || !item || !path) return Promise.resolve(false);
    const subject = localMatchDowncodeSubject(album, item);
    return localMatchRecordSource(subject, path, { size: item.size || 0, format: item.fmt || item.ext || '' }).catch(() => false);
  }

  async function localMatchRecordDowncodeSaved(album, albumDir, entries) {
    const out = [];
    for (const ent of entries || []) {
      if (!ent || !ent.track || !ent.fileName) continue;
      const savedPath = ent.path || localMatchDowncodeSavedPath(albumDir, ent.fileName);
      const subject = localMatchDowncodeSubject(album, ent.track);
      const ok = await localMatchRecordSource(subject, savedPath, { size: ent.track.size || 0, format: ent.track.fmt || ent.track.ext || '' });
      if (ok) out.push(savedPath);
    }
    localMatchInvalidateDowncodeScan();
    return out;
  }

  // ---- runtime / UI state helpers ----
  function localMatchReportReady(subject, hit) {
    if (!hit || !hit.path || typeof syncStatusReport !== 'function') return;
    try {
      let payload = subject;
      if (typeof subject === 'object' && subject) {
        payload = { url: subject.url || subject.remoteUrl || '', localPath: hit.path, loaded: hit.size || 0, total: hit.size || subject.size || 0 };
      } else {
        payload = { url: String(subject || ''), localPath: hit.path };
      }
      if (!payload.url) return;
      syncStatusReport(payload, {
        state: 'cached',
        channel: 'local-match',
        localPath: typeof syncStatusNormPath === 'function' ? syncStatusNormPath(hit.path) : hit.path,
        loaded: hit.size || 0,
        total: hit.size || (subject && subject.size) || 0,
        message: '',
      });
    } catch (e) {}
  }

  function localMatchApplyDowncodeHit(album, item, hit) {
    if (!item || !hit || !hit.path) return;
    item.localPath = hit.path;
    item.state = 'ready';
    item.progress = 1;
    item.err = '';
    item._localMatch = true;
    item._localMatchTier = hit.tier || '';
    try { if (typeof dcReportTrackStatus === 'function') dcReportTrackStatus(item); } catch (e) {}
    try {
      if (typeof dcUpdateTrackRow === 'function') {
        const isCurrent = typeof dc === 'undefined' || !dc || dc.album === album || (dc.queue && dc.queue.album === album);
        if (isCurrent) dcUpdateTrackRow(item);
        else if (item.fmEl && typeof dcPaintTrackPill === 'function') dcPaintTrackPill(item);
      }
    } catch (e) {}
    try { if (typeof dcUpdatePlayingMarks === 'function' && typeof dc !== 'undefined' && dc && dc.album === album) dcUpdatePlayingMarks(); } catch (e) {}
  }

  async function localMatchHydrateArchiveItem(item) {
    if (!item || !Array.isArray(item.tracks)) return [];
    const hits = [];
    const run = async (t) => {
      if (!t || !t.url) return;
      const subject = {
        url: t.url, name: t.name, identifier: item.id,
        title: t.title || '', artist: t.artist || item.creator || '',
        album: t.album || item.guessAlbum || item.title || '',
        duration: Number(t.duration) || 0, size: Number(t.size) || 0,
        fmt: t.fmt || '', lossless: t.lossless === true,
      };
      const hit = await localMatchResolve(subject);
      if (!hit || !hit.path) return;
      t._localMatchPath = hit.path;
      t._localMatchTier = hit.tier || '';
      localMatchReportReady(subject, hit);
      hits.push({ track: t, hit });
    };
    try { await Promise.all(item.tracks.map((t) => run(t).catch(() => {}))); } catch (e) {}
    return hits;
  }

  async function localMatchHydrateDowncodeAlbum(album) {
    if (!album || !Array.isArray(album.tracks)) return [];
    const hits = [];
    const run = async (t) => {
      if (!t || t.kind === 'cover') return;
      if (t.state === 'ready' && t.localPath) return;
      if (t._localMatchBusy) return;
      t._localMatchBusy = true;
      try {
        if (t.localPath && typeof dcFileReady === 'function') {
          try { if (await dcFileReady(t.localPath)) return; } catch (e) {}
        }
        const currentAlbum = typeof dc !== 'undefined' && dc && (dc.album === album || (dc.queue && dc.queue.album === album));
        if (!currentAlbum && typeof dc !== 'undefined') return;
        const hit = await localMatchResolveDowncode(album, t);
        if (!hit || !hit.path) return;
        localMatchApplyDowncodeHit(album, t, hit);
        hits.push({ track: t, hit });
      } finally {
        t._localMatchBusy = false;
      }
    };
    try { await Promise.all(album.tracks.map((t) => run(t).catch(() => {}))); } catch (e) {}
    return hits;
  }

  function localMatchJobSubject(job) {
    const meta = (job && job.meta) || {};
    let u = (job && (job.targetUrl || job.url)) || '';
    if (typeof getOriginalUrl === 'function') { try { u = getOriginalUrl(u) || u; } catch (e) {} }
    const subject = {
      url: u,
      path: u,
      name: (job && job.fileName) || localMatchFileName(u),
      identifier: meta.identifier || (job && job.albumTitle ? '' : ''),
      title: meta.title || '',
      artist: meta.artist || (job && job.creator) || '',
      album: meta.album || (job && job.albumTitle) || '',
      duration: Number(meta.duration) || 0,
      size: Number(meta.size) || 0,
      format: meta.format || '',
    };
    return subject;
  }

  async function localMatchResolvePrefetchJob(job) {
    if (!job) return null;
    return localMatchResolve(localMatchJobSubject(job));
  }

  function localMatchReportPrefetchReady(job, hit) {
    const subject = localMatchJobSubject(job);
    localMatchReportReady(subject, hit);
    if (job && job.url && job.url !== subject.url) {
      localMatchReportReady({ url: job.url }, hit);
    }
  }

  // ---- init hooks ----
  let lmHooksInstalled = false;
  function localMatchInstallHooks() {
    if (lmHooksInstalled) return;
    lmHooksInstalled = true;
    try {
      const bus = (typeof AMVBus !== 'undefined' && AMVBus) || window.__amvBus;
      if (bus && typeof bus.on === 'function') {
        for (const ev of ['playlist:itemsAdded', 'playlist:itemsRemoved', 'playlist:itemsReplaced', 'playlist:created', 'playlist:removed', 'playlist:renamed', 'playlist:reordered', 'playlist.changed', 'sync:complete']) {
          bus.on(ev, () => { localMatchScheduleIndexRefresh(180); });
        }
      }
    } catch (e) {}
    try {
      if (typeof on === 'function') {
        for (const ev of ['playlist:itemsAdded', 'playlist:itemsRemoved', 'playlist:itemsReplaced', 'playlist:created', 'playlist:removed', 'playlist.changed']) {
          on(ev, () => { localMatchScheduleIndexRefresh(180); });
        }
      }
    } catch (e) {}
    localMatchScheduleIndexRefresh(150);
  }
  localMatchInstallHooks();

  window.__amvLocalMatch = {
    SOURCE_MAP_KEY: LM_SOURCE_MAP_KEY,
    SOURCE_MAP_MAX: LM_SOURCE_MAP_MAX,
    DURATION_TOLERANCE: LM_LOCAL_DURATION_TOLERANCE,
    normalizeText: localMatchNormalizeText,
    normalizeFilename: localMatchNormalizeFilename,
    fileName: localMatchFileName,
    ext: localMatchExt,
    formatOf: localMatchFormat,
    isLossless: localMatchIsLossless,
    isLossy: localMatchIsLossy,
    qualityAllows: localMatchQualityAllows,
    archiveKey: localMatchArchiveKey,
    gdriveKey: localMatchGdriveKey,
    transferitKey: localMatchTransferKey,
    sourceKeys: localMatchSourceKeys,
    sourceMap: {
      load: localMatchSourceMapLoad,
      reload: localMatchSourceMapReload,
      entries: localMatchSourceMapEntries,
      get: localMatchSourceMapGet,
      set: localMatchSourceMapSet,
      delete: localMatchSourceMapDelete,
      clear: localMatchSourceMapClear,
    },
    downcodeRoots: localMatchDowncodeRoots,
    downcodeSavedPath: localMatchDowncodeSavedPath,
    scanDowncode: localMatchScanDowncode,
    invalidateDowncodeScan: localMatchInvalidateDowncodeScan,
    refreshIndex: localMatchRefreshIndex,
    scheduleIndexRefresh: localMatchScheduleIndexRefresh,
    index: () => lmIndex.entries.map((x) => Object.assign({}, x)),
    resolve: localMatchResolve,
    resolveDowncode: localMatchResolveDowncode,
    resolvePrefetchJob: localMatchResolvePrefetchJob,
    reportReady: localMatchReportReady,
    reportPrefetchReady: localMatchReportPrefetchReady,
    applyDowncodeHit: localMatchApplyDowncodeHit,
    hydrateArchiveItem: localMatchHydrateArchiveItem,
    hydrateDowncodeAlbum: localMatchHydrateDowncodeAlbum,
    recordSource: localMatchRecordSource,
    recordCacheDownload: localMatchRecordCacheDownload,
    recordDowncodeSource: localMatchRecordDowncodeSource,
    recordDowncodeSaved: localMatchRecordDowncodeSaved,
  };
