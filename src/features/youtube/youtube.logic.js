  // ======================= NB-115: YouTube / YouTube Music (Python + yt-dlp) =======================
  const AMV_YOUTUBE_PY = ''; // injected by scripts/build-skin.mjs from scripts/amv_youtube.py
  const YT_SCRIPT_HASH_KEY = 'amv.ytScriptHash.v1';
  const YT_RECENT_KEY = 'amv.ytRecent.v1';
  const YT_CACHE_KEY = 'amv.ytCache.v1';
  const YT_MAX_RECENT = 12;
  const YT_SOURCE = 'youtube';
  const YT_PROBE_WAIT_MS = 40000;
  const YT_SEARCH_WAIT_MS = 60000;
  const YT_RESOLVE_WAIT_MS = 80000;
  const YT_STREAM_WAIT_MS = 45000;
  const YT_STREAM_PREBUFFER = 64 * 1024;
  const YT_BG_POLL_MS = 100;
  const YT_BG_STATUS_MISSING_MS = 20000;
  const YT_BG_CLEANUP_DELAY_MS = 1500;
  const YT_DEFAULT_TOOLS_ARG = '@default-tools';
  const YT_SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));
  const YT_INSTALL_CODE_KEYS = {
    DOWNLOAD_FAILED: 'yt.installCode.DOWNLOAD_FAILED',
    VERIFY_FAILED: 'yt.installCode.VERIFY_FAILED',
    FS_ERROR: 'yt.installCode.FS_ERROR',
    MOVE_FAILED: 'yt.installCode.MOVE_FAILED',
    EMPTY_DOWNLOAD: 'yt.installCode.EMPTY_DOWNLOAD',
    NO_PYTHON: 'yt.installCode.NO_PYTHON',
    SPAWN_FAIL: 'yt.installCode.SPAWN_FAIL',
    TIMEOUT: 'yt.installCode.TIMEOUT',
    STATUS_MISSING: 'yt.installCode.STATUS_MISSING',
    EXCEPTION: 'yt.installCode.EXCEPTION',
    INSTALL_FAILED: 'yt.installCode.INSTALL_FAILED',
  };

  const ytState = {
    mode: 'home', // home | loading | results | playlist | error
    query: '',
    items: [],
    playlist: null,
    error: null,
    loadingKind: '',
    busy: false,
    seq: 0,
    ioSeq: 0,
    probe: null,
    probeAt: 0,
    probePromise: null,
    activeSearch: null,
    install: { state: 'idle', phase: '', got: 0, total: 0, pct: 0, error: null, version: '', path: '' },
    installPromise: null,
    updateSuggested: false,
    recent: [],
    cache: {},
    jobs: new Map(), // videoId -> job
    streams: new Map(), // videoId -> live buffer-stream progress
    streamMeta: new Map(), // videoId -> title/artist/thumbnail for its proxy stream URL
    streamWatchers: new Map(), // videoId -> true while completion watcher runs
    playPending: new Map(), // videoId -> in-flight play/prepare attempt (dedup + cancellation)
    playGen: 0, // monotonic play-request token; stale results are ignored
    probePromise: null,
    listeners: new Set(),
  };

  function ytT(k, v) {
    try {
      if (typeof T === 'function') return T(k, v);
      if (window.__amvLang && typeof window.__amvLang.t === 'function') return window.__amvLang.t(k, v);
    } catch (e) {}
    return k;
  }
  function ytToast(msg, opts) {
    try { if (typeof showToast === 'function') { showToast(msg, opts || {}); return; } } catch (e) {}
  }
  function ytNotify() {
    for (const fn of [...ytState.listeners]) {
      try { fn(ytState); } catch (e) {}
    }
  }
  function ytOnChange(fn) {
    if (typeof fn !== 'function') return () => {};
    ytState.listeners.add(fn);
    return () => ytState.listeners.delete(fn);
  }

  // ---- persisted recent searches ----
  function ytLoadRecent() {
    try {
      const v = JSON.parse(localStorage.getItem(YT_RECENT_KEY) || '[]');
      if (Array.isArray(v)) return v.map((x) => String(x || '').trim()).filter(Boolean).slice(0, YT_MAX_RECENT);
    } catch (e) {}
    return [];
  }
  function ytSaveRecent() {
    try { localStorage.setItem(YT_RECENT_KEY, JSON.stringify(ytState.recent || [])); } catch (e) {}
  }
  function ytAddRecent(raw) {
    const v = String(raw || '').trim();
    if (!v) return;
    const low = v.toLowerCase();
    ytState.recent = [v].concat((ytState.recent || []).filter((x) => String(x || '').toLowerCase() !== low)).slice(0, YT_MAX_RECENT);
    ytSaveRecent();
  }
  function ytClearRecent() {
    ytState.recent = [];
    ytSaveRecent();
    ytNotify();
  }
  ytState.recent = ytLoadRecent();

  // ---- persisted downloaded-file cache (id -> metadata + local path) ----
  function ytLoadCache() {
    try {
      const v = JSON.parse(localStorage.getItem(YT_CACHE_KEY) || '{}');
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch (e) {}
    return {};
  }
  function ytSaveCache() {
    try { localStorage.setItem(YT_CACHE_KEY, JSON.stringify(ytState.cache || {})); } catch (e) {}
  }
  function ytNormPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^file:\/\//i, '').replace(/\/+$/, '');
  }
  function ytCacheEntry(id) {
    const k = String(id || '');
    if (!k) return null;
    const e = ytState.cache && ytState.cache[k];
    return e && typeof e === 'object' && e.path ? e : null;
  }
  // youtube/<id>/<id>.json beside each cached file keeps its metadata when localStorage is full.
  function ytSidecarPath(path) {
    const n = ytNormPath(path);
    return /\/youtube\/[A-Za-z0-9_-]{6,}\/[^/]+\.[a-z0-9]{2,5}$/i.test(n) ? n.replace(/\.[a-z0-9]{2,5}$/i, '.json') : '';
  }
  function ytWriteSidecar(e) {
    const p = ytSidecarPath(e && e.path);
    if (!p || !e.title) return;
    const meta = {
      id: e.id, title: e.title, artist: e.artist || '', duration: Number(e.duration) || 0,
      thumbnail: e.thumbnail || '', url: e.url || '', ext: e.ext || '',
    };
    try { Promise.resolve(call('file.write', { path: p, content: JSON.stringify(meta) })).catch(() => {}); } catch (err) {}
  }
  async function ytReadSidecar(path) {
    const p = ytSidecarPath(path);
    if (!p) return null;
    try {
      const r = await call('file.read', { path: p });
      const v = r && JSON.parse(r.content || 'null');
      return v && typeof v === 'object' && v.title ? v : null;
    } catch (e) { return null; }
  }
  function ytCacheSet(entry) {
    if (!entry || !entry.id) return;
    const e = Object.assign({}, entry, { path: ytNormPath(entry.path), at: entry.at || Date.now() });
    ytState.cache[String(entry.id)] = e;
    ytSaveCache();
    ytWriteSidecar(e);
  }
  function ytCacheDel(id) {
    const k = String(id || '');
    if (!k || !ytState.cache[k]) return false;
    delete ytState.cache[k];
    ytSaveCache();
    return true;
  }
  ytState.cache = ytLoadCache();

  function ytMetaForPath(p) {
    const n = ytNormPath(p).toLowerCase();
    if (!n) return null;
    const cache = ytState.cache || {};
    for (const id of Object.keys(cache)) {
      const e = cache[id];
      if (!e || !e.path) continue;
      if (ytNormPath(e.path).toLowerCase() === n) {
        return {
          id: e.id || id, title: e.title || '', artist: e.artist || '', album: 'YouTube Music',
          duration: Number(e.duration) || 0, thumbnail: e.thumbnail || '', ext: e.ext || '', url: e.url || '',
          source: 'youtube',
        };
      }
    }
    const sm = /^https?:\/\/127\.0\.0\.1:\d+\/stream\/yt[0-9a-f-]+\/([A-Za-z0-9_-]{6,})\.[a-z0-9]{2,5}$/i.exec(String(p || ''));
    const live = sm && ytState.streamMeta.get(sm[1]);
    if (live) {
      return {
        id: sm[1], title: live.title || '', artist: live.artist || '', album: 'YouTube Music',
        duration: Number(live.duration) || 0, thumbnail: live.thumbnail || '', ext: live.ext || '', url: ytWatchUrl(sm[1]),
        source: 'youtube',
      };
    }
    const m = /(?:^|\/)youtube\/([A-Za-z0-9_-]{6,})\//i.exec(n) || sm;
    if (m && cache[m[1]]) {
      const e = cache[m[1]];
      return {
        id: m[1], title: e.title || '', artist: e.artist || '', album: 'YouTube Music',
        duration: Number(e.duration) || 0, thumbnail: e.thumbnail || '', ext: e.ext || '', url: e.url || '',
        source: 'youtube',
      };
    }
    return null;
  }
  function ytDisplayFor(p) {
    const m = ytMetaForPath(p);
    if (!m) return null;
    return {
      title: m.title || '',
      artist: m.artist || '',
      album: m.album || 'YouTube Music',
      year: '',
      meta: m,
      source: 'youtube',
    };
  }
  function amvYtRewriteCachePaths(oldRoot, newRoot) {
    const src = ytNormPath(oldRoot);
    const dst = ytNormPath(newRoot);
    if (!src || !dst) return 0;
    const sl = src.toLowerCase();
    let changed = 0;
    const cache = ytState.cache || {};
    for (const id of Object.keys(cache)) {
      const e = cache[id];
      if (!e || !e.path) continue;
      const n = ytNormPath(e.path);
      const nl = n.toLowerCase();
      if (nl === sl || nl.indexOf(sl + '/') === 0) {
        e.path = dst + n.slice(src.length);
        changed++;
      }
    }
    if (changed) ytSaveCache();
    return changed;
  }
  function amvYtForgetPath(path) {
    const n = ytNormPath(path).toLowerCase();
    if (!n) return false;
    let hit = false;
    for (const id of Object.keys(ytState.cache || {})) {
      const e = ytState.cache[id];
      if (e && e.path && ytNormPath(e.path).toLowerCase() === n) {
        delete ytState.cache[id];
        hit = true;
      }
    }
    if (hit) { ytSaveCache(); try { ytNotify(); } catch (e) {} }
    const side = ytSidecarPath(path);
    if (side && side.toLowerCase() !== n) {
      try { Promise.resolve(call('file.delete', { path: side, moveToTrash: false })).catch(() => {}); } catch (e) {}
    }
    return hit;
  }

  function ytCacheDir() {
    try { if (typeof amvMusicYtDir === 'function') return amvMusicYtDir(); } catch (e) {}
    return '/tmp/amv-music-cache/youtube';
  }

  async function ytFileOk(path) {
    const p = String(path || '');
    if (!p) return false;
    try {
      const r = await callResult('file.getInfo', { path: p });
      if (r.ok && r.data && r.data.exists && r.data.isFile !== false) {
        const size = Number(r.data.size);
        if (Number.isFinite(size) && size > 0) return true;
        if (!Number.isFinite(size)) return true;
        return false;
      }
    } catch (e) {}
    return false;
  }

  async function ytRefreshCache() {
    const cache = ytState.cache || {};
    let changed = false;
    for (const id of Object.keys(cache)) {
      const e = cache[id];
      if (!e || !e.path) { delete cache[id]; changed = true; continue; }
      if (!(await ytFileOk(e.path))) { delete cache[id]; changed = true; }
    }
    if (changed) { ytSaveCache(); ytNotify(); }
    return changed;
  }
  // Restores cache entries that localStorage lost (quota, cleared storage) from their sidecars.
  async function ytLoadSidecars() {
    const root = ytCacheDir();
    const ls = await call('file.list', { path: root });
    const dirs = typeof amvMusicListEntries === 'function' ? amvMusicListEntries(ls).dirs : [];
    let added = 0;
    for (const id of dirs) {
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) continue;
      const dir = amvJoinPath(root, id);
      const known = ytCacheEntry(id);
      if (known) {
        if (!(await ytFileOk(ytSidecarPath(known.path)))) ytWriteSidecar(known);
        continue;
      }
      const meta = await ytReadSidecar(amvJoinPath(dir, id + '.json'));
      const ext = String((meta && meta.ext) || '').toLowerCase();
      if (!/^[a-z0-9]{2,5}$/.test(ext) || ext === 'json') continue;
      const path = amvJoinPath(dir, id + '.' + ext);
      if (!(await ytFileOk(path))) continue;
      ytState.cache[id] = {
        id, title: meta.title, artist: meta.artist || '', duration: Number(meta.duration) || 0,
        thumbnail: meta.thumbnail || '', url: meta.url || ytWatchUrl(id), path: ytNormPath(path), ext,
        size: await ytPathSize(path), at: Date.now(),
      };
      added++;
    }
    if (added) { ytSaveCache(); ytNotify(); }
    return added;
  }

  // Resolve a cached local file for a track: persisted map first, then the deterministic
  // cache layout (youtube/<id>/<id>.<ext>) so existing downloads are reused even if the
  // metadata map was lost or the file was placed there by an earlier session.
  async function ytFindCached(item) {
    const id = String(item && item.id || '');
    if (!id) return null;
    const known = ytCacheEntry(id);
    if (known && await ytFileOk(known.path)) return known;
    if (known) ytCacheDel(id);
    const base = amvJoinPath(ytCacheDir(), id);
    const exts = ['m4a', 'mp3', 'opus', 'webm', 'ogg', 'aac', 'flac', 'wav'];
    for (const ext of exts) {
      const p = amvJoinPath(base, id + '.' + ext);
      if (await ytFileOk(p)) {
        const src = (item && item.title) ? item : ((await ytReadSidecar(p)) || item || {});
        const entry = {
          id, title: src.title || '', artist: src.artist || '',
          duration: Number(src.duration) || 0, thumbnail: src.thumbnail || '',
          url: src.url || ytWatchUrl(id), path: p, ext,
          size: await ytPathSize(p), at: Date.now(),
        };
        ytCacheSet(entry);
        ytNotify();
        return entry;
      }
    }
    return null;
  }

  // ---- yt-dlp helper spawning (mirrors Downcode Python flow on macOS + Windows) ----
  function ytScriptPath() { return amvJoinPath(amvDcStatusRoot(), 'amv-youtube.py'); }
  function ytFileInfoAbsPath(fi) {
    if (!fi || typeof fi !== 'object') return '';
    let p = String(fi.path || fi.absolutePath || fi.fullPath || fi.realPath || fi.nativePath || '').trim();
    if (!p && fi.parent && fi.name) {
      const base = String(fi.parent || '').trim();
      const name = String(fi.name || '').trim();
      if (base && name) {
        const sep = /^[A-Za-z]:/.test(base) || base.indexOf('\\') >= 0 ? '\\' : '/';
        p = base.replace(/[/\\]+$/, '') + sep + name.replace(/^[/\\]+/, '');
      }
    }
    return (p && !/%[A-Za-z_]+%/.test(p)) ? p.replace(/[/\\]+$/, '') : '';
  }
  function ytToolsArg(dir) { return String(dir || '').trim() || YT_DEFAULT_TOOLS_ARG; }
  async function ytResolveProfileDir() {
    try {
      const fi = await call('file.getInfo', { path: '%profile%' });
      const p = ytFileInfoAbsPath(fi);
      if (p) return p;
    } catch (e) {}
    try {
      if (typeof amvWinProfileDirFromLocation === 'function') {
        const lp = String(amvWinProfileDirFromLocation() || '').trim();
        if (lp && !/%[A-Za-z_]+%/.test(lp)) return lp.replace(/[/\\]+$/, '');
      }
    } catch (e) {}
    try {
      if (typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform()) {
        if (typeof amvWinResolveTempStatusRoot === 'function') {
          try { await amvWinResolveTempStatusRoot(); } catch (e) {}
        }
        const sr = typeof amvDcStatusRoot === 'function' ? String(amvDcStatusRoot() || '') : '';
        const m = /^([A-Za-z]:[\\/].+)[\\/]amv-downcode-status$/i.exec(sr);
        if (m && m[1] && !/^[A-Za-z]:[\\/]Users[\\/]Public$/i.test(m[1]) && !/%[A-Za-z_]+%/.test(m[1])) {
          return m[1].replace(/[/\\]+$/, '');
        }
      }
    } catch (e) {}
    return '';
  }
  async function ytToolsDir() {
    const prof = await ytResolveProfileDir();
    if (!prof) return '';
    return amvJoinPath(prof, 'amv-tools');
  }
  function ytInstallCodeLabel(code) {
    const key = YT_INSTALL_CODE_KEYS[String(code || '').toUpperCase()];
    return key ? ytT(key) : '';
  }
  function ytInstallReason(obj) {
    if (!obj) return '';
    const code = String(obj.code || obj.installCode || '').trim();
    const detail = String(obj.error || '').trim();
    if (!code && !detail) return '';
    const label = code ? ytInstallCodeLabel(code) : '';
    let out = code ? (label ? (label + ' [' + code + ']') : code) : '';
    if (detail && detail !== code && detail !== label) out = out ? (out + ' — ' + detail) : detail;
    return out;
  }
  async function ytStatusRootResolved() {
    let statusRoot = amvDcStatusRoot();
    if (typeof amvWinResolveTempStatusRoot === 'function') {
      try { await amvWinResolveTempStatusRoot(); statusRoot = amvDcStatusRoot(); } catch (e) {}
    }
    return statusRoot;
  }
  async function ytEnsureScript() {
    try { if (typeof amvMusicCacheReady !== 'undefined') await amvMusicCacheReady; } catch (e) {}
    if (typeof amvWinResolveTempStatusRoot === 'function') { try { await amvWinResolveTempStatusRoot(); } catch (e) {} }
    const scriptPath = ytScriptPath();
    const hash = amvFnvHash32(AMV_YOUTUBE_PY);
    let prev = '';
    try { prev = localStorage.getItem(YT_SCRIPT_HASH_KEY) || ''; } catch (e) {}
    let ready = false;
    if (prev === hash) {
      try {
        const fi = await call('file.getInfo', { path: scriptPath });
        if (fi && fi.exists && Number(fi.size || 0) > 1000) ready = true;
      } catch (e) {}
    }
    if (!ready) {
      try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
      await call('file.write', { path: scriptPath, content: AMV_YOUTUBE_PY });
      try { localStorage.setItem(YT_SCRIPT_HASH_KEY, hash); } catch (e) {}
    }
    return scriptPath;
  }

  // ---- NB-120: detached background helper (fire-and-forget spawn + poll status JSON) ----
  function ytCancelledResult() {
    return {
      ok: false, state: 'cancelled', code: 'CANCELLED',
      errorKey: 'yt.err.cancelled', error: ytT('yt.err.cancelled'),
    };
  }
  function ytScheduleCleanup(paths, delayMs) {
    const list = (paths || []).filter(Boolean);
    if (!list.length) return;
    const run = () => {
      for (const p of list) {
        try { Promise.resolve(call('file.delete', { path: p, moveToTrash: false })).catch(() => {}); } catch (e) {}
      }
    };
    try { setTimeout(run, delayMs == null ? YT_BG_CLEANUP_DELAY_MS : delayMs); } catch (e) { run(); }
  }
  function ytAbortBgJob(job) {
    if (!job || job.cancelled) return;
    job.cancelled = true;
    if (job.abortPath && !job.abortWritten) {
      job.abortWritten = true;
      try { Promise.resolve(call('file.write', { path: job.abortPath, content: '' })).catch(() => {}); } catch (e) {}
    }
  }
  async function ytRunBg(cmd, args, opts) {
    const options = opts || {};
    const started = Date.now();
    let statusRoot = amvDcStatusRoot();
    if (typeof amvWinResolveTempStatusRoot === 'function') {
      try { await amvWinResolveTempStatusRoot(); statusRoot = amvDcStatusRoot(); } catch (e) {}
    }
    try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
    const id = cmd + '-' + Date.now().toString(36) + '-' + (++ytState.ioSeq);
    const outPath = amvJoinPath(statusRoot, 'ytq-' + id + '.json');
    const abortPath = outPath + '.abort';
    const job = {
      id, cmd, outPath, abortPath, cancelled: false, abortWritten: false,
      spawnDiag: '', spawnSettled: false, startedAt: started,
      cancel: () => ytAbortBgJob(job),
    };
    try { await call('file.delete', { path: outPath, moveToTrash: false }); } catch (e) {}
    try { await call('file.delete', { path: abortPath, moveToTrash: false }); } catch (e) {}
    if (typeof options.onJob === 'function') { try { options.onJob(job); } catch (e) {} }
    const finishCancel = async () => {
      await ytCleanupStatus(outPath, abortPath);
      return ytCancelledResult();
    };
    if (job.cancelled) return finishCancel();
    const py = await amvResolvePython3().catch(() => null);
    if (!py || !py.exe) {
      return { ok: false, code: 'NO_PYTHON', errorKey: 'dc.pythonMissing', error: ytT('dc.pythonMissing') };
    }
    const script = await ytEnsureScript();
    const toolsDir = ytToolsArg(await ytToolsDir());
    if (job.cancelled) return finishCancel();
    let argv = (py.args || []).concat(['-S', script, cmd]).concat(args || []);
    argv = argv.concat([outPath]);
    if (cmd === 'search' || cmd === 'resolve') {
      argv = argv.concat(['--abort-file', abortPath, '--tools-dir', toolsDir]);
    } else if (cmd === 'probe') {
      argv = argv.concat(['--tools-dir', toolsDir]);
    }
    // Fire-and-forget detached spawn: never request a blocking exit wait so the host thread/UI never freezes.
    try {
      callResult('shell.spawn', { executable: py.exe, args: argv }).then((sr) => {
        job.spawnSettled = true;
        if (!sr || !sr.ok) {
          const d = (sr && sr.data) || {};
          job.spawnDiag = String(d.stderr || d.error || (sr && sr.error) || 'Could not start YouTube helper').trim();
        }
      }).catch((e) => {
        job.spawnSettled = true;
        job.spawnDiag = String((e && e.message) || e || 'Could not start YouTube helper').trim();
      });
    } catch (e) {
      job.spawnSettled = true;
      job.spawnDiag = String((e && e.message) || e || 'Could not start YouTube helper').trim();
    }
    const timeoutMs = Number(options.timeoutMs) || (cmd === 'probe' ? YT_PROBE_WAIT_MS : cmd === 'resolve' ? YT_RESOLVE_WAIT_MS : YT_SEARCH_WAIT_MS);
    const missingMs = Number(options.statusMissingMs) || YT_BG_STATUS_MISSING_MS;
    let seen = false;
    try {
      while (true) {
        if (job.cancelled) {
          ytScheduleCleanup([outPath, abortPath], YT_BG_CLEANUP_DELAY_MS);
          return ytCancelledResult();
        }
        if (!seen && job.spawnDiag && job.spawnSettled) {
          ytScheduleCleanup([outPath, abortPath], YT_BG_CLEANUP_DELAY_MS);
          return { ok: false, code: 'SPAWN_FAIL', errorKey: 'yt.err.failed', error: job.spawnDiag };
        }
        let txt = '';
        try {
          const rr = await call('file.read', { path: outPath });
          if (rr && typeof rr.content === 'string') txt = rr.content.trim();
        } catch (e) {}
        if (txt) {
          let data = null;
          try { data = JSON.parse(txt); } catch (e) {}
          if (data && typeof data === 'object') {
            if (data.state === 'running') {
              seen = true;
            } else if (data.state === 'cancelled' || data.code === 'CANCELLED') {
              await ytCleanupStatus(outPath, abortPath);
              return ytCancelledResult();
            } else if (data.state === 'done' || (data.state === undefined && data.ok === true)) {
              seen = true;
              await ytCleanupStatus(outPath, abortPath);
              return Object.assign({}, data, { ok: true, state: 'done' });
            } else if (data.state === 'error' || data.ok === false) {
              seen = true;
              await ytCleanupStatus(outPath, abortPath);
              return Object.assign({}, data, { ok: false });
            }
          }
        }
        if (!seen && Date.now() - started > missingMs) {
          if (!job.abortWritten && !job.cancelled) {
            job.abortWritten = true;
            try { await call('file.write', { path: abortPath, content: '' }); } catch (e) {}
          }
          ytScheduleCleanup([outPath, abortPath], YT_BG_CLEANUP_DELAY_MS);
          return { ok: false, code: 'STATUS_MISSING', errorKey: 'yt.err.failed', error: ytT('yt.err.failed') };
        }
        if (Date.now() - started > timeoutMs) {
          if (!job.abortWritten && !job.cancelled) {
            job.abortWritten = true;
            try { await call('file.write', { path: abortPath, content: '' }); } catch (e) {}
          }
          ytScheduleCleanup([outPath, abortPath], YT_BG_CLEANUP_DELAY_MS);
          return { ok: false, code: 'TIMEOUT', errorKey: 'yt.err.timeout', error: ytT('yt.err.timeout') };
        }
        await YT_SLEEP(YT_BG_POLL_MS);
      }
    } catch (e) {
      ytScheduleCleanup([outPath, abortPath], YT_BG_CLEANUP_DELAY_MS);
      return { ok: false, code: 'EXCEPTION', errorKey: 'yt.err.failed', error: String((e && e.message) || e) };
    } finally {
      if (typeof options.onDone === 'function') { try { options.onDone(job); } catch (e) {} }
    }
  }

  // Detached non-blocking helper run: `shell.spawn` returns immediately (waitForExitMs: 0)
  // and the atomic JSON result is polled with short async file.read calls.
  async function ytDetachedRunJson(cmd, args, opts) {
    opts = opts || {};
    let statusRoot = amvDcStatusRoot();
    if (typeof amvWinResolveTempStatusRoot === 'function') {
      try { await amvWinResolveTempStatusRoot(); statusRoot = amvDcStatusRoot(); } catch (e) {}
    }
    try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
    const out = opts.outPath || amvJoinPath(statusRoot, 'ytr' + Date.now().toString(36) + '-' + (++ytState.ioSeq) + '.json');
    const abortPath = opts.abortPath || '';
    const waitMs = Number(opts.waitMs) || YT_STREAM_WAIT_MS;
    const isCancelled = typeof opts.isCancelled === 'function' ? opts.isCancelled : () => false;
    try { await call('file.delete', { path: out, moveToTrash: false }); } catch (e) {}
    if (abortPath) { try { await call('file.delete', { path: abortPath, moveToTrash: false }); } catch (e) {} }
    if (isCancelled()) return { ok: false, code: 'CANCELLED', error: 'cancelled' };
    let py = null;
    try { py = await amvResolvePython3(); } catch (e) { py = null; }
    if (!py || !py.exe) return { ok: false, code: 'NO_PYTHON', errorKey: 'dc.pythonMissing', error: ytT('dc.pythonMissing') };
    let script = '';
    try { script = await ytEnsureScript(); } catch (e) { script = ''; }
    if (!script) return { ok: false, code: 'SPAWN_FAIL', errorKey: 'yt.err.failed', error: 'Could not write YouTube helper script' };
    if (isCancelled()) return { ok: false, code: 'CANCELLED', error: 'cancelled' };
    const toolsDir = ytToolsArg(await ytToolsDir());
    let argv = (py.args || []).concat(['-S', script, cmd]).concat(args || []).concat([out, toolsDir]);
    if (opts.passAbort && abortPath) argv = argv.concat(['--abort-file', abortPath]);
    let spawnDiag = '';
    let spawnSettled = false;
    callResult('shell.spawn', { executable: py.exe, args: argv, waitForExitMs: 0 }).then((sr) => {
      spawnSettled = true;
      if (!sr || !sr.ok) {
        const d = (sr && sr.data) || {};
        spawnDiag = String(d.stderr || d.error || (sr && sr.error) || 'Could not start YouTube helper').trim();
      }
    }).catch((e) => {
      spawnSettled = true;
      spawnDiag = String((e && e.message) || e);
    });
    const parseText = (text) => {
      const s = String(text || '').trim();
      if (!s) return null;
      try { return JSON.parse(s); } catch (e) {
        const i = s.indexOf('{');
        if (i > 0) { try { return JSON.parse(s.slice(i)); } catch (e2) {} }
      }
      return null;
    };
    const cleanupFiles = async () => {
      try { await call('file.delete', { path: out, moveToTrash: false }); } catch (e) {}
      if (abortPath) { try { await call('file.delete', { path: abortPath, moveToTrash: false }); } catch (e) {} }
    };
    const started = Date.now();
    while (true) {
      if (isCancelled()) {
        if (opts.passAbort && abortPath) {
          try { await call('file.write', { path: abortPath, content: '' }); } catch (e) {}
          await YT_SLEEP(120);
        }
        await cleanupFiles();
        return { ok: false, code: 'CANCELLED', error: 'cancelled' };
      }
      let text = '';
      try {
        const rr = await callResult('file.read', { path: out });
        if (rr.ok && rr.data && typeof rr.data.content === 'string') text = rr.data.content.trim();
      } catch (e) {}
      if (text) {
        const data = parseText(text);
        if (data && typeof data === 'object') {
          await cleanupFiles();
          return data;
        }
      }
      if (spawnSettled && spawnDiag) {
        await YT_SLEEP(80);
        try {
          const rr = await callResult('file.read', { path: out });
          if (rr.ok && rr.data && typeof rr.data.content === 'string') {
            const data = parseText(rr.data.content);
            if (data && typeof data === 'object') { await cleanupFiles(); return data; }
          }
        } catch (e) {}
        await cleanupFiles();
        return { ok: false, code: 'SPAWN_FAIL', errorKey: 'yt.err.failed', error: spawnDiag };
      }
      if (Date.now() - started > waitMs) {
        if (opts.passAbort && abortPath) {
          try { await call('file.write', { path: abortPath, content: '' }); } catch (e) {}
          await YT_SLEEP(120);
        }
        await cleanupFiles();
        return { ok: false, code: 'TIMEOUT', errorKey: 'yt.err.timeout', error: 'YouTube helper timed out' };
      }
      await YT_SLEEP(100);
    }
  }

  async function ytProbe(opts) {
    const now = Date.now();
    if (!(opts && opts.force) && ytState.probe && now - ytState.probeAt < 15000) return ytState.probe;
    if (ytState.probePromise && !(opts && opts.force)) return ytState.probePromise;
    const run = (async () => {
      const res = await ytRunBg('probe', [], { timeoutMs: YT_PROBE_WAIT_MS });
      ytState.probe = res;
      ytState.probeAt = Date.now();
      ytNotify();
      return res;
    })();
    ytState.probePromise = run;
    try { return await run; } finally { if (ytState.probePromise === run) ytState.probePromise = null; }
  }

  function ytInstallBusy() {
    const s = ytState.install && ytState.install.state;
    return s === 'starting' || s === 'downloading' || s === 'verifying';
  }
  function ytInstallSet(patch) {
    ytState.install = Object.assign({}, ytState.install || {}, patch || {});
    ytNotify();
  }
  async function ytInstallCleanup(statusPath) {
    if (!statusPath) return;
    try { await call('file.delete', { path: statusPath, moveToTrash: false }); } catch (e) {}
  }
  async function ytInstallRun(opts) {
    if (ytState.installPromise) return ytState.installPromise;
    const options = opts || {};
    ytState.installPromise = (async () => {
      const started = Date.now();
      const waitMs = Number(options.waitMs) || 180000;
      ytState.updateSuggested = false;
      ytInstallSet({ state: 'starting', phase: 'starting', got: 0, total: 0, pct: 0, error: null, version: '', path: '' });
      const py = await amvResolvePython3().catch(() => null);
      if (!py || !py.exe) {
        const err = { state: 'error', code: 'NO_PYTHON', errorKey: 'dc.pythonMissing', error: ytT('dc.pythonMissing') };
        ytInstallSet({ state: 'error', phase: 'error', error: err.error, code: err.code });
        return Object.assign({ ok: false }, err);
      }
      const script = await ytEnsureScript();
      const statusRoot = await ytStatusRootResolved();
      try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
      const statusPath = amvJoinPath(statusRoot, 'yt-install-' + Date.now().toString(36) + '-' + (++ytState.ioSeq) + '.status');
      try { await call('file.delete', { path: statusPath, moveToTrash: false }); } catch (e) {}
      const toolsDir = ytToolsArg(await ytToolsDir());
      const argv = (py.args || []).concat(['-S', script, 'install', toolsDir, statusPath]);
      let spawnDiag = '';
      let spawnSettled = false;
      callResult('shell.spawn', { executable: py.exe, args: argv, waitForExitMs: 0 }).then((sr) => {
        spawnSettled = true;
        if (!sr || !sr.ok) {
          const d = (sr && sr.data) || {};
          spawnDiag = String(d.stderr || d.error || (sr && sr.error) || 'Could not start yt-dlp installer').trim();
        }
      }).catch((e) => {
        spawnSettled = true;
        spawnDiag = String((e && e.message) || e);
      });
      ytInstallSet({ state: 'downloading', phase: 'downloading' });
      try {
        while (true) {
          if (Date.now() - started > waitMs) {
            await ytInstallCleanup(statusPath);
            const err = { state: 'error', code: 'TIMEOUT', errorKey: 'yt.err.timeout', error: ytT('yt.err.timeout') };
            ytInstallSet({ state: 'error', phase: 'error', error: err.error, code: err.code });
            return Object.assign({ ok: false }, err);
          }
          let txt = '';
          try {
            const rr = await call('file.read', { path: statusPath });
            if (rr && typeof rr.content === 'string') txt = rr.content.trim();
          } catch (e) {}
          if (txt) {
            let data = null;
            try { data = JSON.parse(txt); } catch (e) {}
            if (data) {
              if (data.state === 'running') {
                const phase = data.phase === 'verifying' ? 'verifying' : 'downloading';
                ytInstallSet({
                  state: phase, phase,
                  got: Number(data.got) || 0, total: Number(data.total) || 0,
                  pct: Math.max(0, Math.min(100, Math.round(Number(data.pct) || 0))),
                  error: null,
                });
              } else if (data.state === 'done') {
                await ytInstallCleanup(statusPath);
                ytInstallSet({
                  state: 'done', phase: 'done', pct: 100, got: Number(data.got) || 0,
                  total: Number(data.total) || Number(data.got) || 0,
                  version: String(data.version || ''), path: String(data.path || ''), error: null,
                });
                let pr = null;
                try { pr = await ytProbe({ force: true }); } catch (e) { pr = null; }
                return {
                  ok: true, state: 'done', version: (pr && pr.ok && pr.ytdlp && pr.ytdlp.version) || String(data.version || ''),
                  path: (pr && pr.ok && pr.ytdlp && pr.ytdlp.path) || String(data.path || ''),
                  probe: pr,
                };
              } else if (data.state === 'error') {
                await ytInstallCleanup(statusPath);
                const err = {
                  state: 'error', code: data.code || 'INSTALL_FAILED',
                  errorKey: data.errorKey || 'yt.err.installFailed',
                  error: String(data.error || ytT('yt.err.installFailed')),
                };
                ytInstallSet({ state: 'error', phase: 'error', error: err.error, code: err.code });
                return Object.assign({ ok: false }, err);
              }
            }
          } else if (spawnDiag && spawnSettled) {
            await ytInstallCleanup(statusPath);
            const err = { state: 'error', code: 'SPAWN_FAIL', errorKey: 'yt.err.installFailed', error: spawnDiag };
            ytInstallSet({ state: 'error', phase: 'error', error: err.error, code: err.code });
            return Object.assign({ ok: false }, err);
          }
          await YT_SLEEP(120);
        }
      } catch (e) {
        await ytInstallCleanup(statusPath);
        const err = { state: 'error', code: 'EXCEPTION', errorKey: 'yt.err.installFailed', error: String((e && e.message) || e) };
        ytInstallSet({ state: 'error', phase: 'error', error: err.error, code: err.code });
        return Object.assign({ ok: false }, err);
      }
    })().finally(() => { ytState.installPromise = null; });
    return ytState.installPromise;
  }
  async function ytEnsureYtdlp(opts) {
    const options = opts || {};
    const pr = await ytProbe({ force: !!options.forceProbe });
    if (pr && pr.ok) return { ok: true, probe: pr, installed: false };
    if (!options.allowInstall || (pr && pr.code && pr.code !== 'NO_YTDLP')) {
      return pr || { ok: false, code: 'NO_YTDLP' };
    }
    if (typeof options.onInstallStart === 'function') {
      try { options.onInstallStart(); } catch (e) {}
    }
    const inst = await ytInstallRun({ waitMs: options.waitMs });
    if (!inst || !inst.ok) {
      return {
        ok: false, code: 'INSTALL_FAILED', installCode: inst && inst.code,
        errorKey: 'yt.err.installFailed',
        error: (inst && inst.error) || ytT('yt.err.installFailed'),
      };
    }
    const pr2 = inst.probe || await ytProbe({ force: true });
    if (pr2 && pr2.ok) return { ok: true, probe: pr2, installed: true };
    return {
      ok: false, code: 'INSTALL_FAILED', errorKey: 'yt.err.installFailed',
      error: ytT('yt.err.installFailed'),
    };
  }
  async function ytUserInstall() {
    if (ytInstallBusy() && ytState.installPromise) return ytState.installPromise;
    const res = await ytInstallRun({});
    if (res && res.ok) {
      ytToast(ytT('yt.toast.installed', { version: res.version || '' }), { ms: 2600 });
    } else {
      ytToast(ytT('yt.toast.installFail'), { err: true, ms: 3200 });
    }
    return res;
  }

  // ---- search input parsing: text query or pasted YouTube / YouTube Music URL ----
  function ytParseInput(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return { type: 'empty' };
    const looksUrl = /^https?:\/\//i.test(s) || /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(s);
    if (!looksUrl) return { type: 'query', query: s };
    let url = null;
    try { url = new URL(/^https?:\/\//i.test(s) ? s : ('https://' + s)); } catch (e) { url = null; }
    if (!url) return { type: 'badurl' };
    const host = String(url.hostname || '').toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host !== 'youtube.com' && host !== 'music.youtube.com' && host !== 'youtu.be' && !/\.youtube\.com$/i.test(host)) {
      return { type: 'badurl' };
    }
    const full = /^https?:\/\//i.test(s) ? s : ('https://' + s);
    const parts = String(url.pathname || '').split('/').filter(Boolean);
    const list = String((url.searchParams && url.searchParams.get('list')) || '').trim();
    if (host === 'youtu.be') {
      const id = parts[0] || '';
      if (list) return { type: 'url', kind: 'playlist', id: list, url: full };
      if (/^[A-Za-z0-9_-]{6,}$/.test(id)) return { type: 'url', kind: 'video', id, url: full };
      return { type: 'badurl' };
    }
    if (parts[0] === 'playlist' && list) {
      return { type: 'url', kind: 'playlist', id: list, url: full };
    }
    if (parts[0] === 'watch') {
      const v = String((url.searchParams && url.searchParams.get('v')) || '').trim();
      if (list) return { type: 'url', kind: 'playlist', id: list, url: full };
      if (/^[A-Za-z0-9_-]{6,}$/.test(v)) return { type: 'url', kind: 'video', id: v, url: full };
      return { type: 'badurl' };
    }
    if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') && parts[1]) {
      const id = parts[1];
      if (/^[A-Za-z0-9_-]{6,}$/.test(id)) {
        if (list) return { type: 'url', kind: 'playlist', id: list, url: full };
        return { type: 'url', kind: 'video', id, url: full };
      }
    }
    return { type: 'badurl' };
  }
  function ytWatchUrl(id) {
    return 'https://www.youtube.com/watch?v=' + encodeURIComponent(String(id || ''));
  }

  function ytErrText(res) {
    if (!res) return ytT('yt.errTitle');
    if (res.code === 'NO_YTDLP') return ytT('yt.err.noYtdlpTitle');
    if (res.code === 'NO_PYTHON') return ytT('dc.pythonMissing');
    const key = res.errorKey || (res.code === 'TIMEOUT' ? 'yt.err.timeout' : 'yt.err.failed');
    let txt = ytT(key);
    if (res.code === 'INSTALL_FAILED') {
      const reason = ytInstallReason({ code: res.installCode || res.code, error: res.error });
      if (reason) txt += ' — ' + reason;
    } else if (res.code === 'YTDLP_FAILED' && res.error) txt += ' — ' + String(res.error);
    else if (res.code === 'BAD_URL' && res.errorKey) txt = ytT(res.errorKey);
    if (res.updateSuggested) txt += ' · ' + ytT('yt.updateSuggest');
    return txt;
  }
  function ytInstallHintText(res) {
    const hints = (res && res.hints) || {};
    const win = (typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform()) || /Win/i.test(String(navigator.platform || ''));
    const primary = win ? (hints.windows || 'pip install yt-dlp  (or: winget install yt-dlp.yt-dlp)') : (hints.macos || 'brew install yt-dlp');
    return primary;
  }

  async function ytSearch(query, opts) {
    const q = String(query || '').trim();
    if (!q) return { ok: false, code: 'EMPTY_QUERY', errorKey: 'yt.missingQuery' };
    return ytRunBg('search', [q], Object.assign({ timeoutMs: YT_SEARCH_WAIT_MS }, opts || {}));
  }
  async function ytResolve(url, opts) {
    const u = String(url || '').trim();
    if (!u) return { ok: false, code: 'BAD_URL', errorKey: 'yt.err.badUrl' };
    return ytRunBg('resolve', [u], Object.assign({ timeoutMs: YT_RESOLVE_WAIT_MS }, opts || {}));
  }
  function ytTabVisible() {
    try {
      const p = document.getElementById('ytPanel');
      if (!p) return false;
      const r = p.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) { return false; }
  }
  function ytCancelSearch() {
    const had = ytState.mode === 'loading' || !!ytState.busy || !!ytState.activeSearch;
    ytState.seq++;
    const job = ytState.activeSearch;
    ytState.activeSearch = null;
    if (job) { try { ytAbortBgJob(job); } catch (e) {} }
    if (had && (ytState.mode === 'loading' || ytState.busy)) {
      ytState.mode = 'home';
      ytState.busy = false;
      ytState.loadingKind = '';
      ytState.items = [];
      ytState.playlist = null;
      ytState.error = null;
      ytNotify();
    }
    return !!job || had;
  }

  async function ytSubmit(raw) {
    const input = String(raw == null ? '' : raw).trim();
    const seq = ++ytState.seq;
    const prevJob = ytState.activeSearch;
    ytState.activeSearch = null;
    if (prevJob) { try { ytAbortBgJob(prevJob); } catch (e) {} }
    if (!input) {
      ytState.mode = 'home';
      ytState.query = '';
      ytState.items = [];
      ytState.playlist = null;
      ytState.error = null;
      ytState.busy = false;
      ytState.loadingKind = '';
      ytNotify();
      return null;
    }
    const parsed = ytParseInput(input);
    ytState.query = input;
    ytState.error = null;
    ytState.playlist = null;
    ytState.items = [];
    ytState.updateSuggested = false;
    if (parsed.type === 'badurl') {
      ytState.mode = 'error';
      ytState.busy = false;
      ytState.loadingKind = '';
      ytState.error = { ok: false, code: 'BAD_URL', errorKey: 'yt.err.badUrl' };
      ytNotify();
      return ytState.error;
    }
    ytAddRecent(input);
    ytState.mode = 'loading';
    ytState.busy = true;
    ytState.loadingKind = parsed.type === 'query' ? 'search' : 'resolve';
    ytNotify();
    let res;
    try {
      const ensured = await ytEnsureYtdlp({
        allowInstall: true,
        onInstallStart: () => {
          if (seq !== ytState.seq) return;
          ytState.loadingKind = 'install';
          ytNotify();
        },
      });
      if (seq !== ytState.seq) return ensured;
      if (!ensured || !ensured.ok) {
        res = ensured || { ok: false, code: 'NO_YTDLP', errorKey: 'yt.err.noYtdlpTitle' };
        if (res.code === 'NO_YTDLP') { ytState.probe = res; ytState.probeAt = Date.now(); }
      } else {
        const bgOpts = {
          onJob: (job) => {
            if (seq !== ytState.seq) { try { ytAbortBgJob(job); } catch (e) {} return; }
            ytState.activeSearch = job;
          },
          onDone: (job) => {
            if (ytState.activeSearch === job) ytState.activeSearch = null;
          },
        };
        res = parsed.type === 'query' ? await ytSearch(parsed.query, bgOpts) : await ytResolve(parsed.url, bgOpts);
      }
    } catch (e) {
      res = { ok: false, code: 'EXCEPTION', errorKey: 'yt.err.failed', error: String((e && e.message) || e) };
    }
    if (seq !== ytState.seq) return res;
    ytState.activeSearch = null;
    ytState.busy = false;
    if (res && (res.code === 'CANCELLED' || res.state === 'cancelled')) {
      ytState.mode = 'home';
      ytState.loadingKind = '';
      ytState.error = null;
      ytState.items = [];
      ytState.playlist = null;
      ytNotify();
      return res;
    }
    if (!res || !res.ok) {
      ytState.mode = 'error';
      ytState.error = res || { ok: false, code: 'FAILED', errorKey: 'yt.err.failed' };
      if (res && res.code === 'NO_YTDLP') { ytState.probe = res; ytState.probeAt = Date.now(); }
      if (res && res.updateSuggested) ytState.updateSuggested = true;
      ytNotify();
      return res;
    }
    ytState.updateSuggested = false;
    if (res.kind === 'playlist') {
      ytState.mode = 'playlist';
      ytState.playlist = res;
      ytState.items = Array.isArray(res.items) ? res.items.slice() : [];
    } else {
      ytState.mode = 'results';
      ytState.playlist = null;
      ytState.items = Array.isArray(res.items) ? res.items.slice() : [];
    }
    const visible = ytTabVisible();
    ytNotify();
    if (!visible) {
      const n = ytState.items.length;
      try { ytToast(ytT('yt.toast.bgDone', { n }), { ms: 2200 }); } catch (e) {}
    }
    return res;
  }

  // ---- download queue: respects NB-110 global 2-concurrent scheduler, tracked in Download Manager ----
  function ytJobTaskId(id) { return 'yt:' + String(id || ''); }
  function ytTaskItem(item) {
    return {
      id: String(item && item.id || ''),
      title: String(item && item.title || 'YouTube track'),
      artist: String(item && item.artist || ''),
      duration: Number(item && item.duration) || 0,
      thumbnail: String(item && item.thumbnail || ''),
      url: String(item && item.url || (item && item.id ? ytWatchUrl(item.id) : '')),
    };
  }
  function ytCleanupStatus(statusPath, abortPath) {
    const jobs = [];
    if (statusPath) jobs.push(call('file.delete', { path: statusPath, moveToTrash: false }));
    if (abortPath) jobs.push(call('file.delete', { path: abortPath, moveToTrash: false }));
    return Promise.all(jobs.map((p) => Promise.resolve(p).catch(() => null)));
  }
  function ytDlErrorText(data) {
    if (!data) return ytT('yt.err.failed');
    if (data.code === 'NO_YTDLP') return ytT('yt.err.noYtdlpTitle') + ' — ' + ytInstallHintText(data);
    if (data.code === 'INSTALL_FAILED') {
      let s = ytT('yt.err.installFailed');
      const reason = ytInstallReason({ code: data.installCode || data.code, error: data.error });
      if (reason) s += ' — ' + reason;
      else if (data.error) s += ': ' + String(data.error);
      return s;
    }
    if (data.errorKey === 'yt.err.timeout' || data.code === 'TIMEOUT') return ytT('yt.err.timeout');
    if (data.errorKey === 'yt.err.noFile') return ytT('yt.err.noFile');
    const baseRaw = ytT(data.errorKey || 'yt.err.failed');
    const base = baseRaw.replace(/[.。]+$/g, '');
    const detail = String(data.error || '').trim();
    let out = (!detail || detail === baseRaw || detail === base) ? base : (base + ': ' + detail);
    if (data.updateSuggested) out += ' · ' + ytT('yt.updateSuggest');
    return out;
  }
  function ytFinishWaiters(job, entry, err) {
    const list = (job && job.waiters) ? job.waiters : [];
    job.waiters = [];
    for (const w of list) {
      try {
        if (entry && typeof w.onReady === 'function') Promise.resolve(w.onReady(entry)).catch(() => {});
        else if (!entry && typeof w.onError === 'function') Promise.resolve(w.onError(err)).catch(() => {});
      } catch (e) {}
    }
  }
  function ytJobSetState(job, state, extra) {
    const taskId = job.taskId;
    try { if (typeof dlMgrUpdate === 'function') dlMgrUpdate(taskId, Object.assign({ state }, extra || {})); } catch (e) {}
  }

  async function ytStartDownload(itemInput, opts) {
    const item = ytTaskItem(itemInput);
    const id = item.id;
    const options = opts || {};
    if (!id) return null;
    if (options.skipCacheCheck !== true) {
      const found = await ytFindCached(item);
      if (found) {
        const entry = Object.assign({}, found, item);
        if (typeof options.onReady === 'function') { try { options.onReady(entry); } catch (e) {} }
        return entry;
      }
    }
    const prev = ytState.jobs.get(id);
    if (prev && (prev.state === 'queued' || prev.state === 'downloading' || prev.state === 'resolving')) {
      if (typeof options.onReady === 'function' || typeof options.onError === 'function') {
        prev.waiters.push({ onReady: options.onReady, onError: options.onError });
      }
      return prev.promise;
    }
    if (prev) {
      // stale error/cancelled job: clean up then start fresh
      ytCleanupStatus(prev.statusPath, prev.abortPath).catch(() => {});
      prev.statusPath = '';
      prev.abortPath = '';
    }
    const taskId = ytJobTaskId(id);
    const job = {
      id, taskId, item, state: 'queued', cancelled: false,
      statusPath: '', abortPath: '', release: null, promise: null, gen: (prev ? prev.gen + 1 : 1),
      waiters: [], result: null, error: null, lastTotal: 0,
    };
    if (typeof options.onReady === 'function' || typeof options.onError === 'function') {
      job.waiters.push({ onReady: options.onReady, onError: options.onError });
    }
    ytState.jobs.set(id, job);
    try {
      if (typeof dlMgrRegister === 'function') {
        dlMgrRegister({
          id: taskId, key: taskId, _kind: 'youtube', source: YT_SOURCE, _channel: 'youtube',
          title: item.title, artist: item.artist, album: 'YouTube Music', format: '',
          state: 'queued', loaded: 0, total: 0, pct: 0, error: '', url: item.url || ytWatchUrl(id),
          localPath: '', diag: null,
          cancel: () => ytCancelJob(id),
          retry: () => ytRetryJob(id),
          pause: () => false,
          resume: () => ytRetryJob(id),
        });
      }
    } catch (e) {}
    ytNotify();
    job.promise = (async () => {
      let release = null;
      try {
        const ensured = await ytEnsureYtdlp({ allowInstall: true });
        if (job.cancelled) return null;
        if (!ensured || !ensured.ok) {
          ytFailJob(job, ensured || { code: 'NO_YTDLP', errorKey: 'yt.err.noYtdlpTitle' });
          return null;
        }
        if (typeof dlSchedAcquire !== 'function') {
          job.error = { code: 'NO_SCHEDULER', error: ytT('yt.err.failed') };
          ytFailJob(job, job.error);
          return null;
        }
        release = await dlSchedAcquire(taskId, { kind: 'youtube', priority: !!options.priority });
        job.release = release;
        if (!release) {
          ytCancelFinish(job, true);
          return null;
        }
        if (job.cancelled) {
          ytCancelFinish(job, true);
          return null;
        }
        if (ytState.jobs.get(id) !== job) return null;
        await ytExecuteJob(job);
        return job.result || null;
      } catch (e) {
        ytFailJob(job, { code: 'EXCEPTION', error: ytT('yt.err.failed') + ': ' + String((e && e.message) || e) });
        return null;
      } finally {
        if (release) { try { release(); } catch (e) {} }
        if (job.release === release) job.release = null;
      }
    })();
    return job.promise;
  }

  function ytFailJob(job, data) {
    if (!job) return;
    job.state = 'error';
    job.error = data || { error: ytT('yt.err.failed') };
    if (job.error && job.error.updateSuggested) {
      ytState.updateSuggested = true;
      ytNotify();
    }
    const msg = ytDlErrorText(job.error);
    ytJobSetState(job, 'error', { error: msg, loaded: 0, total: 0 });
    ytFinishWaiters(job, null, job.error);
    ytNotify();
  }
  function ytCancelFinish(job, alreadyUpdated) {
    if (!job) return;
    job.state = 'cancelled';
    if (!alreadyUpdated) ytJobSetState(job, 'cancelled');
    ytFinishWaiters(job, null, { code: 'CANCELLED', errorKey: 'yt.err.failed' });
    ytNotify();
  }
  function ytCompleteJob(job, entry) {
    job.state = 'done';
    job.result = entry;
    const size = Number(entry.size) || 0;
    ytJobSetState(job, 'cached', {
      loaded: size, total: size, pct: 100, localPath: entry.path,
      format: String(entry.ext || '').toUpperCase(), error: '', diag: null,
    });
    ytFinishWaiters(job, entry, null);
    try { ytState.jobs.delete(job.id); } catch (e) {}
    ytNotify();
  }

  async function ytExecuteJob(job) {
    const id = job.id;
    const item = job.item;
    const taskId = job.taskId;
    let py = null;
    try { py = await amvResolvePython3(); } catch (e) { py = null; }
    if (!py || !py.exe) {
      ytFailJob(job, { code: 'NO_PYTHON', error: ytT('dc.pythonMissing') });
      return;
    }
    if (job.cancelled) { ytCancelFinish(job); return; }
    let statusRoot = amvDcStatusRoot();
    try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
    const script = await ytEnsureScript();
    const statusPath = amvJoinPath(statusRoot, 'yt-' + id + '-' + Date.now().toString(36) + '.status');
    const abortPath = statusPath + '.abort';
    job.statusPath = statusPath;
    job.abortPath = abortPath;
    try { await call('file.delete', { path: abortPath, moveToTrash: false }); } catch (e) {}
    ytJobSetState(job, 'downloading', { loaded: 0, total: 0, pct: 0, error: '', diag: null });
    job.state = 'downloading';
    ytNotify();
    const outDir = ytCacheDir();
    const ytTools = ytToolsArg(await ytToolsDir());
    const argv = (py.args || []).concat(['-S', script, 'download', item.url || ytWatchUrl(id), id, outDir, statusPath, abortPath, ytTools]);
    let spawnDiag = '';
    let spawnSettled = false;
    const spawnPromise = callResult('shell.spawn', { executable: py.exe, args: argv, waitForExitMs: 0 }).then((sr) => {
      spawnSettled = true;
      if (!sr || !sr.ok) {
        spawnDiag = 'Không khởi động được tiến trình tải' + (sr && sr.code ? ' [' + sr.code + ']' : '') + (sr && sr.error ? ': ' + sr.error : '');
        return;
      }
      const d = sr.data || sr;
      if (d && d.exitCode != null && Number(d.exitCode) !== 0 && !/status/i.test(String(d.stderr || ''))) {
        // helper can exit non-zero after writing its own error status; keep polling status first
      }
    }).catch((e) => {
      spawnSettled = true;
      spawnDiag = 'Không khởi động được tiến trình tải: ' + String((e && e.message) || e);
    });
    const started = Date.now();
    let seen = false;
    try {
      while (true) {
        if (job.cancelled) {
          if (job.abortPath) { try { await call('file.write', { path: job.abortPath, content: '' }); } catch (e) {} }
          let sawCancel = false;
          for (let i = 0; i < 8; i++) {
            try {
              const rr = await call('file.read', { path: statusPath });
              const tt = rr && typeof rr.content === 'string' ? rr.content.trim() : '';
              if (tt && tt.indexOf('"cancelled"') >= 0) { sawCancel = true; break; }
            } catch (e) {}
            await YT_SLEEP(60);
          }
          await ytCleanupStatus(statusPath, abortPath);
          ytCancelFinish(job);
          return;
        }
        if (!seen && spawnDiag && spawnSettled) {
          await ytCleanupStatus(statusPath, abortPath);
          ytFailJob(job, { code: 'SPAWN_FAIL', error: spawnDiag });
          return;
        }
        let txt = '';
        try {
          const rr = await call('file.read', { path: statusPath });
          if (rr && typeof rr.content === 'string') txt = rr.content.trim();
        } catch (e) {}
        if (txt) {
          seen = true;
          let data = null;
          try { data = JSON.parse(txt); } catch (e) {}
          if (data) {
            if (data.state === 'running') {
              const total = Number(data.total) || Number(job.lastTotal) || 0;
              if (total > 0) job.lastTotal = total;
              const got = Number(data.got) || 0;
              const pct = Number.isFinite(Number(data.pct)) ? Number(data.pct) : (total > 0 ? Math.floor((got / total) * 100) : 0);
              ytJobSetState(job, 'downloading', {
                loaded: got, total: total, pct: Math.max(0, Math.min(99, Math.round(pct))),
              });
            } else if (data.state === 'done') {
              const path = ytNormPath(data.path || '');
              const size = Number(data.size) || 0;
              const ext = String(data.ext || (path.split('.').pop() || '')).toLowerCase();
              const okFile = path && await ytFileOk(path);
              if (!okFile) {
                await ytCleanupStatus(statusPath, abortPath);
                ytFailJob(job, { code: 'NO_FILE', errorKey: 'yt.err.noFile', error: ytT('yt.err.noFile') });
                return;
              }
              const entry = {
                id, title: item.title, artist: item.artist, duration: item.duration,
                thumbnail: item.thumbnail, url: item.url || ytWatchUrl(id),
                path, ext: ext || 'audio', size: size || (await ytPathSize(path)), at: Date.now(),
              };
              ytCacheSet(entry);
              await ytCleanupStatus(statusPath, abortPath);
              ytCompleteJob(job, entry);
              ytToast(ytT('yt.toast.ready', { title: item.title || id }), { ms: 2400 });
              return;
            } else if (data.state === 'error') {
              await ytCleanupStatus(statusPath, abortPath);
              ytFailJob(job, data);
              return;
            } else if (data.state === 'cancelled') {
              await ytCleanupStatus(statusPath, abortPath);
              ytCancelFinish(job);
              return;
            }
          }
        }
        if (!seen && Date.now() - started > 15000) {
          await ytCleanupStatus(statusPath, abortPath);
          ytFailJob(job, { code: 'STATUS_MISSING', errorKey: 'yt.err.failed', error: ytT('yt.err.failed') });
          return;
        }
        if (Date.now() - started > 1900000) {
          try { if (job.abortPath) await call('file.write', { path: job.abortPath, content: '' }); } catch (e) {}
          await ytCleanupStatus(statusPath, abortPath);
          ytFailJob(job, { code: 'TIMEOUT', errorKey: 'yt.err.timeout', error: ytT('yt.err.timeout') });
          return;
        }
        await YT_SLEEP(120);
      }
    } catch (e) {
      await ytCleanupStatus(statusPath, abortPath);
      ytFailJob(job, { code: 'EXCEPTION', errorKey: 'yt.err.failed', error: String((e && e.message) || e) });
    } finally {
      if (job.statusPath === statusPath) { job.statusPath = ''; job.abortPath = ''; }
    }
  }
  async function ytPathSize(path) {
    try {
      const r = await callResult('file.getInfo', { path });
      if (r.ok && r.data) return Number(r.data.size) || 0;
    } catch (e) {}
    return 0;
  }

  // ---- NB-119: buffer-stream playback through amv-stream-proxy + write-through cache commit ----
  function ytStreamPublicState(s) {
    if (!s) return null;
    return {
      state: String(s.state || 'buffering'),
      buffered: Number(s.buffered) || 0,
      total: Number(s.total) || 0,
      pct: Math.max(0, Math.min(100, Math.round(Number(s.pct) || 0))),
    };
  }
  function ytStreamState(id) {
    return ytStreamPublicState(ytState.streams.get(String(id || '')));
  }
  function ytStreamSnapshot() {
    const out = {};
    for (const [id, s] of ytState.streams.entries()) out[id] = ytStreamPublicState(s);
    return out;
  }
  function ytStreamClear(id) {
    const key = String(id || '');
    if (!key) return;
    const had = ytState.streams.delete(key);
    if (had) ytNotify();
  }
  function ytStreamSet(id, patch, force) {
    const key = String(id || '');
    if (!key) return;
    const prev = ytState.streams.get(key) || {};
    const next = Object.assign({}, prev, patch || {});
    const now = Date.now();
    const pct = Math.max(0, Math.min(100, Math.round(Number(next.pct) || 0)));
    next.pct = pct;
    const changed = force === true || prev.lastNotifyAt == null || next.state !== prev.state || pct !== prev.lastPctNotified || (now - prev.lastNotifyAt) >= 300;
    ytState.streams.set(key, next);
    if (changed) {
      next.lastNotifyAt = now;
      next.lastPctNotified = pct;
      ytNotify();
    }
  }
  async function ytDeleteStreamReg(streamId) {
    if (!streamId || typeof bufDir !== 'function') return;
    try { await call('file.delete', { path: amvJoinPath(bufDir(), 'stream-reg-' + streamId + '.json'), moveToTrash: false }); } catch (e) {}
  }
  async function ytStreamCleanup(streamId, cachePath) {
    try { if (typeof strCancel === 'function') await strCancel(streamId, true); } catch (e) {}
    try { if (cachePath) await call('file.delete', { path: cachePath + '.part', moveToTrash: false }); } catch (e) {}
    await ytDeleteStreamReg(streamId);
  }
  async function ytCommitStreamCache(item, cachePath, ext, meta, sizeHint) {
    const id = String((item && item.id) || (meta && meta.id) || '');
    if (!id || !cachePath) return null;
    if (!(await ytFileOk(cachePath))) return null;
    const src = meta || {};
    const rawExt = String(ext || '').replace(/^\./, '').toLowerCase();
    const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'm4a';
    const size = Number(sizeHint) || (await ytPathSize(cachePath));
    const entry = {
      id,
      title: String((item && item.title) || src.title || ''),
      artist: String((item && item.artist) || src.artist || ''),
      duration: Number((item && item.duration) || src.duration) || 0,
      thumbnail: String((item && item.thumbnail) || src.thumbnail || ''),
      url: String((item && item.url) || ytWatchUrl(id)),
      path: ytNormPath(cachePath),
      ext: safeExt,
      size: Number(size) || 0,
      at: Date.now(),
    };
    ytCacheSet(entry);
    ytNotify();
    return entry;
  }
  async function ytWatchStream(item, streamId, info) {
    const id = String(item && item.id || '');
    if (!id || !streamId || !info) return;
    if (ytState.streamWatchers.has(id)) return;
    ytState.streamWatchers.set(id, true);
    let misses = 0;
    try {
      while (true) {
        if (!ytState.streams.has(id)) return;
        const st = await strStatus(streamId, true);
        if (!ytState.streams.has(id)) return;
        if (!st || !st.ok) {
          misses++;
          if (misses >= 40) {
            await ytStreamCleanup(streamId, info.cachePath);
            ytStreamClear(id);
            if (!(await ytFindCached(item))) ytStartDownload(item, { priority: true }).catch(() => {});
            return;
          }
          await YT_SLEEP(250);
          continue;
        }
        misses = 0;
        if (st.error) {
          await ytStreamCleanup(streamId, info.cachePath);
          ytStreamClear(id);
          if (!(await ytFindCached(item))) ytStartDownload(item, { priority: true }).catch(() => {});
          return;
        }
        const got = Number(st.buffered) || 0;
        const tot = Number(st.total) || Number(info.total) || 0;
        if (st.complete) {
          const entry = await ytCommitStreamCache(item, info.cachePath, info.ext, info.meta, tot || got);
          if (entry) {
            ytStreamClear(id);
            return;
          }
          await ytStreamCleanup(streamId, info.cachePath);
          ytStreamClear(id);
          if (!(await ytFindCached(item))) ytStartDownload(item, { priority: true }).catch(() => {});
          return;
        }
        const pct = Number.isFinite(Number(st.percent)) ? Number(st.percent) : (tot > 0 ? Math.floor((got * 100) / tot) : 0);
        ytStreamSet(id, { state: 'playing', buffered: got, total: tot, pct, streamId, cachePath: info.cachePath }, false);
        await YT_SLEEP(250);
      }
    } finally {
      ytState.streamWatchers.delete(id);
    }
  }
  function ytPlayAttemptPath(id) {
    const root = amvDcStatusRoot();
    const safe = String(id || 'vid').replace(/[^A-Za-z0-9_-]/g, '_');
    const base = amvJoinPath(root, 'yts-' + safe + '-' + Date.now().toString(36) + '-' + (++ytState.ioSeq));
    return { outPath: base + '.json', abortPath: base + '.abort' };
  }
  function ytCancelPlayAttempt(entry) {
    if (!entry || entry.cancelled) return;
    entry.cancelled = true;
    if (entry.abortPath) {
      try { Promise.resolve(call('file.write', { path: entry.abortPath, content: '' })).catch(() => {}); } catch (e) {}
    }
  }
  function ytCancelOtherPlayAttempts(keepId) {
    const keep = String(keepId || '');
    for (const [id, entry] of [...ytState.playPending.entries()]) {
      if (keep && id === keep) continue;
      ytCancelPlayAttempt(entry);
      if (ytState.playPending.get(id) === entry) ytState.playPending.delete(id);
      ytStreamClear(id);
      if (entry && entry.streamId) {
        try { Promise.resolve(ytStreamCleanup(entry.streamId, entry.cachePath)).catch(() => {}); } catch (e) {}
      }
    }
  }
  async function ytPrepareStream(item, attempt) {
    const id = String(item && item.id || '');
    if (!id) return null;
    if (typeof strRegister !== 'function' || typeof strStatus !== 'function' || typeof strEnsureProxy !== 'function') return null;
    const cancelled = () => !!(attempt && attempt.cancelled);
    if (cancelled()) return null;
    let res = null;
    try {
      res = await ytDetachedRunJson('stream-url', [item.url || ytWatchUrl(id)], {
        outPath: attempt && attempt.outPath,
        abortPath: attempt && attempt.abortPath,
        passAbort: true,
        waitMs: YT_STREAM_WAIT_MS,
        isCancelled: cancelled,
      });
    } catch (e) { res = null; }
    if (cancelled()) return null;
    if (!res || !res.ok || res.streamable !== true || !res.url || !/^https?:\/\//i.test(String(res.url))) return null;
    let proxyOk = false;
    try { proxyOk = await strEnsureProxy(true); } catch (e) { proxyOk = false; }
    if (cancelled() || !proxyOk) return null;
    const rawExt = String(res.ext || '').replace(/^\./, '').toLowerCase();
    const ext = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'm4a';
    const cachePath = amvJoinPath(amvJoinPath(ytCacheDir(), id), id + '.' + ext);
    const headers = (res.http_headers && typeof res.http_headers === 'object' && !Array.isArray(res.http_headers)) ? res.http_headers : {};
    const total = Number(res.filesize) || 0;
    const streamId = 'yt' + bufHash('youtube|' + id + '|' + cachePath).slice(0, 14);
    if (attempt) { attempt.streamId = streamId; attempt.cachePath = cachePath; }
    const desc = {
      id: streamId,
      sourceType: 'http',
      url: String(res.url),
      headers,
      cachePath,
      filename: id + '.' + ext,
      contentLength: total,
      ext,
    };
    let reg = null;
    try { reg = await strRegister(desc, true); } catch (e) { reg = null; }
    await ytDeleteStreamReg(streamId);
    if (cancelled()) {
      try { await ytStreamCleanup(streamId, cachePath); } catch (e) {}
      return null;
    }
    if (!reg) return null;
    if (reg.cached && reg.cachePath) {
      const entry = await ytCommitStreamCache(item, reg.cachePath || cachePath, ext, res, 0);
      ytStreamClear(id);
      return entry ? { mode: 'cache', entry } : null;
    }
    if (!reg.streamUrl) return null;
    const meta = {
      id,
      title: String((item && item.title) || res.title || ''),
      artist: String((item && item.artist) || res.artist || ''),
      duration: Number((item && item.duration) || res.duration) || 0,
      thumbnail: String((item && item.thumbnail) || res.thumbnail || ''),
      ext,
    };
    ytState.streamMeta.set(id, meta);
    ytStreamSet(id, { state: 'buffering', buffered: 0, total, pct: 0, streamId, cachePath }, true);
    const deadline = Date.now() + 20000;
    let ready = false;
    let complete = false;
    let lastTotal = total;
    let lastBuffered = 0;
    let lastPct = 0;
    while (Date.now() < deadline) {
      if (cancelled()) {
        await ytStreamCleanup(streamId, cachePath);
        ytStreamClear(id);
        return null;
      }
      const st = await strStatus(streamId, true);
      if (cancelled()) {
        await ytStreamCleanup(streamId, cachePath);
        ytStreamClear(id);
        return null;
      }
      if (st && st.ok) {
        if (st.error) {
          await ytStreamCleanup(streamId, cachePath);
          ytStreamClear(id);
          return null;
        }
        const got = Number(st.buffered) || 0;
        const tot = Number(st.total) || lastTotal || 0;
        lastBuffered = got;
        lastTotal = tot || lastTotal;
        const pct = st.complete ? 100 : (Number.isFinite(Number(st.percent)) ? Number(st.percent) : (lastTotal > 0 ? Math.floor((got * 100) / lastTotal) : 0));
        lastPct = pct;
        ytStreamSet(id, { state: 'buffering', buffered: got, total: lastTotal, pct, streamId, cachePath }, false);
        if (st.complete) { complete = true; break; }
        const pre = lastTotal > 0 ? Math.min(lastTotal, YT_STREAM_PREBUFFER) : 1;
        if (got > 0 && got >= pre) { ready = true; break; }
      }
      await YT_SLEEP(100);
    }
    if (cancelled()) {
      await ytStreamCleanup(streamId, cachePath);
      ytStreamClear(id);
      return null;
    }
    if (complete) {
      const entry = await ytCommitStreamCache(item, cachePath, ext, res, lastBuffered || lastTotal);
      if (entry) {
        ytStreamClear(id);
        return { mode: 'cache', entry };
      }
      await ytStreamCleanup(streamId, cachePath);
      ytStreamClear(id);
      return null;
    }
    if (!ready) {
      await ytStreamCleanup(streamId, cachePath);
      ytStreamClear(id);
      return null;
    }
    return { mode: 'stream', id, streamId, url: String(reg.streamUrl), cachePath, ext, meta,
      total: lastTotal, buffered: lastBuffered, pct: lastPct };
  }
  async function ytStreamPlayAttempt(it, items, idx, title, attempt) {
    const id = String(it.id || '');
    const cached = await ytFindCached(it);
    if (attempt.cancelled) return 'cancelled';
    if (cached) {
      ytStreamClear(id);
      return await ytPlayItems(items, idx, title);
    }
    const ensured = await ytEnsureYtdlp({ allowInstall: true });
    if (attempt.cancelled) return 'cancelled';
    if (!ensured || !ensured.ok) return false;
    const prep = await ytPrepareStream(it, attempt);
    if (attempt.cancelled) {
      if (prep && prep.streamId) { try { await ytStreamCleanup(prep.streamId, prep.cachePath); } catch (e) {} }
      ytStreamClear(id);
      return 'cancelled';
    }
    if (!prep) { ytStreamClear(id); return false; }
    if (prep.mode === 'cache') { ytStreamClear(id); return await ytPlayItems(items, idx, title); }
    const override = {
      id: it.id,
      path: prep.url,
      title: prep.meta.title || it.title || '',
      artist: prep.meta.artist || it.artist || '',
      duration: prep.meta.duration || it.duration || 0,
      thumbnail: prep.meta.thumbnail || it.thumbnail || '',
      ext: prep.ext,
    };
    const ok = await ytPlayItems(items, idx, title, override);
    if (attempt.cancelled) {
      await ytStreamCleanup(prep.streamId, prep.cachePath);
      ytStreamClear(id);
      return 'cancelled';
    }
    if (!ok) {
      await ytStreamCleanup(prep.streamId, prep.cachePath);
      ytStreamClear(id);
      return false;
    }
    ytStreamSet(id, { state: 'playing', buffered: prep.buffered || 0, total: prep.total || 0, pct: prep.pct || 0, streamId: prep.streamId, cachePath: prep.cachePath }, false);
    ytWatchStream(it, prep.streamId, prep).catch(() => {});
    return true;
  }
  async function ytTryStreamPlayback(item, list, startIndex, sourceTitle, preToken) {
    const it = item || {};
    const id = String(it.id || '');
    if (!id) return false;
    const existing = ytState.playPending.get(id);
    if (existing && !existing.cancelled) return await existing.promise;
    const streaming = ytState.streams.get(id);
    if (streaming && (streaming.state === 'buffering' || streaming.state === 'playing')) return true;
    const token = (typeof preToken === 'number') ? preToken : (++ytState.playGen);
    if (token !== ytState.playGen) return 'cancelled';
    ytCancelOtherPlayAttempts(id);
    const items = (Array.isArray(list) && list.length) ? list : [it];
    const idx = Math.max(0, Number(startIndex) || 0);
    const title = sourceTitle || 'YouTube Music';
    const paths = ytPlayAttemptPath(id);
    const attempt = { id, token, cancelled: false, outPath: paths.outPath, abortPath: paths.abortPath, streamId: '', cachePath: '', promise: null };
    ytStreamSet(id, { state: 'connecting', buffered: 0, total: 0, pct: 0 }, true);
    attempt.promise = (async () => {
      let res = false;
      try {
        res = await ytStreamPlayAttempt(it, items, idx, title, attempt);
      } catch (e) {
        res = false;
      } finally {
        if (ytState.playPending.get(id) === attempt) ytState.playPending.delete(id);
      }
      if (attempt.cancelled || token !== ytState.playGen) return 'cancelled';
      if (!res) {
        const st = ytState.streams.get(id);
        if (st && st.state === 'connecting') ytStreamClear(id);
      }
      return res;
    })();
    ytState.playPending.set(id, attempt);
    return await attempt.promise;
  }

  function ytCancelJob(id) {
    const job = ytState.jobs.get(String(id || ''));
    if (!job) return Promise.resolve(false);
    if (job.state === 'done' || job.state === 'cancelled') return Promise.resolve(true);
    job.cancelled = true;
    const taskId = job.taskId;
    ytJobSetState(job, 'cancelled');
    if (!job.release && typeof dlSchedCancelWait === 'function') {
      try { dlSchedCancelWait(taskId); } catch (e) {}
    }
    if (job.abortPath) {
      try { Promise.resolve(call('file.write', { path: job.abortPath, content: '' })).catch(() => {}); } catch (e) {}
    }
    ytNotify();
    return Promise.resolve(true);
  }
  function ytRetryJob(id) {
    const key = String(id || '');
    const prev = ytState.jobs.get(key);
    if (!prev) return Promise.resolve(false);
    const item = prev.item;
    prev.cancelled = true;
    if (!prev.release && typeof dlSchedCancelWait === 'function') {
      try { dlSchedCancelWait(prev.taskId); } catch (e) {}
    }
    ytCleanupStatus(prev.statusPath, prev.abortPath).catch(() => {});
    prev.statusPath = '';
    prev.abortPath = '';
    const go = () => {
      if (ytState.jobs.get(key) === prev) ytState.jobs.delete(key);
      ytStartDownload(item, { force: true });
    };
    const wait = prev.promise && typeof prev.promise.then === 'function'
      ? Promise.resolve(prev.promise).catch(() => {}).then(go)
      : Promise.resolve().then(go);
    return wait.then(() => true);
  }

  // ---- playback / queue / download actions ----
  async function ytPlayItems(items, startIndex, sourceTitle, streamOverride) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    const start = Math.max(0, Math.min(Number(startIndex) || 0, Math.max(0, list.length - 1)));
    const so = streamOverride && streamOverride.id && streamOverride.path ? streamOverride : null;
    const paths = [];
    const npItems = [];
    let newIdx = -1;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (so && String(it.id || '') === String(so.id)) {
        if (i === start) newIdx = npItems.length;
        paths.push(so.path);
        npItems.push({
          path: so.path, local: '', localPath: '', url: so.path,
          title: it.title || so.title || '', artist: it.artist || so.artist || '',
          album: 'YouTube Music', duration: Number(it.duration || so.duration) || 0,
          format: String(so.ext || 'M4A').toUpperCase(), thumbnail: it.thumbnail || so.thumbnail || '',
          source: 'youtube',
        });
        continue;
      }
      const c = await ytFindCached(it);
      if (!c) continue;
      if (i === start) newIdx = npItems.length;
      paths.push(c.path);
      npItems.push({
        path: c.path, local: c.path, localPath: c.path, url: '',
        title: it.title || c.title || '', artist: it.artist || c.artist || '',
        album: 'YouTube Music', duration: Number(it.duration || c.duration) || 0,
        format: String(c.ext || '').toUpperCase(), thumbnail: it.thumbnail || c.thumbnail || '',
        source: 'youtube',
      });
    }
    if (!paths.length || newIdx < 0) return false;
    const sigId = so ? so.id : list.map((x) => x.id).join(',');
    if (window.__amvNowPlaying && typeof window.__amvNowPlaying.adoptQueue === 'function') {
      try { window.__amvNowPlaying.adoptQueue(npItems, newIdx, { title: sourceTitle || 'YouTube Music' }); } catch (e) {}
    }
    if (typeof nowPlayingActivate === 'function') {
      const sig = 'yt:' + sigId;
      let ok = false;
      try { ok = await nowPlayingActivate(sig, paths, newIdx); } catch (e) { ok = false; }
      if (ok) return true;
    }
    ytToast(ytT('yt.toast.playFail'), { err: true, ms: 2600 });
    return false;
  }
  async function ytQueueItems(items) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    const ready = [];
    for (const it of list) {
      const c = await ytFindCached(it);
      if (c) {
        ready.push({ path: c.path, title: it.title || c.title || '', duration: Number(it.duration || c.duration) || 0, id: it.id });
      }
    }
    if (!ready.length) {
      ytToast(ytT('yt.toast.queueFail'), { err: true, ms: 2600 });
      return false;
    }
    let ok = false;
    if (window.__amvUserQueue && typeof window.__amvUserQueue.addLast === 'function') {
      try { ok = await window.__amvUserQueue.addLast(ready.map((x) => ({ path: x.path }))); } catch (e) { ok = false; }
    }
    if (!ok && window.__amvNowPlaying && typeof window.__amvNowPlaying.getQueue === 'function' && typeof window.__amvNowPlaying.adoptQueue === 'function') {
      try {
        const q = window.__amvNowPlaying.getQueue();
        const tracks = Array.isArray(q.tracks) ? q.tracks.slice() : [];
        const insertAt = tracks.length;
        for (const x of ready) {
          tracks.push({
            path: x.path, local: x.path, localPath: x.path, url: '',
            title: x.title, artist: '', album: 'YouTube Music', duration: x.duration,
            format: '', source: 'youtube',
          });
        }
        window.__amvNowPlaying.adoptQueue(tracks, q.index || 0, q.sourceMeta || { title: 'YouTube Music' });
        ok = true;
      } catch (e) { ok = false; }
    }
    if (ok) {
      if (ready.length > 1) ytToast(ytT('yt.toast.queuedAll', { n: ready.length }), { ms: 2400 });
      else ytToast(ytT('yt.toast.queued', { title: ready[0].title || '' }), { ms: 2400 });
    } else {
      ytToast(ytT('yt.toast.queueFail'), { err: true, ms: 2600 });
    }
    return ok;
  }

  async function ytEnsureForAction(item, action) {
    const it = ytTaskItem(item);
    if (!it.id) return null;
    if (action === 'play') {
      const pend = ytState.playPending.get(it.id);
      if (pend && !pend.cancelled) return pend.promise;
      const token = ++ytState.playGen;
      ytCancelOtherPlayAttempts(it.id);
      // Immediate non-blocking UI feedback before any helper/file/network work starts.
      if (!ytCacheEntry(it.id) && !ytState.streams.has(it.id)) {
        ytStreamSet(it.id, { state: 'connecting', buffered: 0, total: 0, pct: 0 }, true);
      }
      const streamed = await ytTryStreamPlayback(it, [it], 0, 'YouTube Music', token);
      if (streamed === 'cancelled') return false;
      if (streamed) return true;
      if (token !== ytState.playGen) return false;
      ytToast(ytT('yt.toast.needDownload'), { ms: 2400 });
      await ytStartDownload(it, {
        priority: true,
        onReady: (entry) => ytPlayItems([it], 0, 'YouTube Music'),
        onError: () => { ytToast(ytT('yt.toast.playFail'), { err: true, ms: 3200 }); },
      });
      return false;
    }
    const cached = await ytFindCached(it);
    if (cached) {
      if (action === 'queue') return ytQueueItems([it]);
      return cached;
    }
    ytToast(ytT('yt.toast.needDownload'), { ms: 2400 });
    const r = await ytStartDownload(it, {
      priority: false,
      onReady: (entry) => ytQueueItems([it]),
      onError: () => { ytToast(ytT('yt.toast.queueFail'), { err: true, ms: 3200 }); },
    });
    return r;
  }
  function ytUserPlay(item) { return ytEnsureForAction(item, 'play'); }
  function ytUserQueue(item) { return ytEnsureForAction(item, 'queue'); }
  async function ytUserDownload(item) {
    const it = ytTaskItem(item);
    if (!it.id) return null;
    const cached = await ytFindCached(it);
    if (cached) return cached;
    if (ytState.streams.has(it.id)) return null;
    const prev = ytState.jobs.get(it.id);
    if (prev && (prev.state === 'queued' || prev.state === 'downloading')) return prev.promise;
    ytToast(ytT('yt.toast.dlStarted', { title: it.title || it.id }), { ms: 2200 });
    return ytStartDownload(it).catch(() => null);
  }
  function ytDownloadItems(items) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    let started = 0;
    for (const raw of list) {
      const it = ytTaskItem(raw);
      if (!it.id) continue;
      if (ytCacheEntry(it.id)) continue;
      if (ytState.streams.has(it.id)) continue;
      const prev = ytState.jobs.get(it.id);
      if (prev && (prev.state === 'queued' || prev.state === 'downloading')) continue;
      started++;
      ytStartDownload(it).catch(() => null);
    }
    if (started) ytToast(ytT('yt.toast.dlAllStarted', { n: started }), { ms: 2200 });
    else ytToast(ytT('yt.toast.alreadyReady'), { ms: 2000 });
    return started;
  }
  async function ytPlayAll(items) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    if (!list.length) return false;
    const title = (ytState.playlist && ytState.playlist.title) || 'YouTube Music';
    const first = list[0];
    const firstId = String(first.id || '');
    const token = ++ytState.playGen;
    ytCancelOtherPlayAttempts(firstId);
    if (firstId && !ytCacheEntry(firstId) && !ytState.streams.has(firstId)) {
      ytStreamSet(firstId, { state: 'connecting', buffered: 0, total: 0, pct: 0 }, true);
    }
    const cachedIds = new Set();
    for (const it of list) {
      if (await ytFindCached(it)) cachedIds.add(String(it.id || ''));
    }
    if (token !== ytState.playGen) return false;
    if (cachedIds.size === list.length) {
      ytStreamClear(firstId);
      return ytPlayItems(list, 0, title);
    }
    const firstCached = cachedIds.has(firstId);
    const laterMissing = list.slice(1).filter((it) => !cachedIds.has(String(it.id || '')));
    if (firstCached) {
      ytStreamClear(firstId);
      laterMissing.forEach((it) => { ytStartDownload(it, { priority: true }).catch(() => null); });
      return ytPlayItems(list, 0, title);
    }
    const firstItem = ytTaskItem(first);
    const streamed = await ytTryStreamPlayback(firstItem, list, 0, title, token);
    if (streamed === 'cancelled') return false;
    if (streamed) {
      laterMissing.forEach((it) => { ytStartDownload(it, { priority: true }).catch(() => null); });
      return true;
    }
    if (token !== ytState.playGen) return false;
    ytToast(ytT('yt.toast.needDownload'), { ms: 2400 });
    const missing = list.filter((it) => !cachedIds.has(String(it.id || '')));
    await Promise.all(missing.map((it) => ytStartDownload(it, { priority: true }).catch(() => null)));
    let firstReady = -1;
    for (let i = 0; i < list.length; i++) {
      const c = await ytFindCached(list[i]);
      if (c) { firstReady = i; break; }
    }
    if (firstReady < 0) {
      ytToast(ytT('yt.toast.playFail'), { err: true, ms: 2600 });
      return false;
    }
    return ytPlayItems(list, firstReady, title);
  }
  async function ytPlayTask(taskId) {
    const raw = String(taskId || '');
    const id = raw.indexOf('yt:') === 0 ? raw.slice(3) : raw;
    if (!id) return false;
    const job = ytState.jobs.get(id);
    const baseItem = job ? job.item : { id, title: '', artist: '', duration: 0, thumbnail: '', url: ytWatchUrl(id) };
    const cached = await ytFindCached(baseItem);
    if (cached) {
      ++ytState.playGen;
      ytCancelOtherPlayAttempts(id);
      const it = { id, title: cached.title || '', artist: cached.artist || '', duration: cached.duration || 0, thumbnail: cached.thumbnail || '' };
      return ytPlayItems([it], 0, 'YouTube Music');
    }
    if (job) return ytUserPlay(job.item);
    return false;
  }

  function ytJobSnapshot(job) {
    if (!job) return null;
    return {
      id: job.id, taskId: job.taskId, state: job.state, title: job.item.title,
      artist: job.item.artist, error: job.error || null, cancelled: !!job.cancelled,
    };
  }
  function ytSnapshot() {
    return {
      mode: ytState.mode,
      query: ytState.query,
      items: ytState.items.slice(),
      playlist: ytState.playlist,
      error: ytState.error,
      loadingKind: ytState.loadingKind,
      busy: ytState.busy,
      probe: ytState.probe,
      install: Object.assign({ state: 'idle', pct: 0, phase: '', error: null }, ytState.install || {}),
      updateSuggested: !!ytState.updateSuggested,
      recent: ytState.recent.slice(),
      cache: Object.assign({}, ytState.cache),
      jobs: [...ytState.jobs.values()].map(ytJobSnapshot),
      streams: ytStreamSnapshot(),
      searchJob: ytState.activeSearch ? {
        id: ytState.activeSearch.id, cmd: ytState.activeSearch.cmd,
        outPath: ytState.activeSearch.outPath, abortPath: ytState.activeSearch.abortPath,
        cancelled: !!ytState.activeSearch.cancelled,
      } : null,
    };
  }

  let ytViewReady = false;
  function ytOnShow() {
    if (!ytViewReady) return;
    ytProbe().catch(() => {});
    ytRefreshCache().catch(() => {});
  }
  function ytOnLangChange() {
    if (!ytViewReady) return;
    ytNotify();
  }
  Promise.resolve(typeof amvMusicCacheReady !== 'undefined' ? amvMusicCacheReady : null)
    .then(() => ytLoadSidecars()).catch(() => {});

  window.__amvYouTube = {
    isReady: () => ytViewReady,
    markViewReady: () => { ytViewReady = true; },
    onShow: ytOnShow,
    onLangChange: ytOnLangChange,
    onChange: ytOnChange,
    probe: ytProbe,
    ensureYtdlp: ytEnsureYtdlp,
    installYtdlp: ytUserInstall,
    toolsDir: ytToolsDir,
    parseInput: ytParseInput,
    search: ytSearch,
    resolve: ytResolve,
    submit: ytSubmit,
    cancelSearch: ytCancelSearch,
    playItem: ytUserPlay,
    queueItem: ytUserQueue,
    downloadItem: ytUserDownload,
    downloadAll: ytDownloadItems,
    playAll: ytPlayAll,
    playTask: ytPlayTask,
    playItems: ytPlayItems,
    queueItems: ytQueueItems,
    startDownload: ytStartDownload,
    cancelDownload: ytCancelJob,
    retryDownload: ytRetryJob,
    cacheEntry: ytCacheEntry,
    findCached: ytFindCached,
    refreshCache: ytRefreshCache,
    clearRecent: ytClearRecent,
    peekCache: () => Object.assign({}, ytState.cache),
    getJob: (id) => ytJobSnapshot(ytState.jobs.get(String(id || ''))),
    streamState: ytStreamState,
    snapshot: ytSnapshot,
    cacheDir: ytCacheDir,
    errorText: ytErrText,
    installHintText: ytInstallHintText,
    installReason: ytInstallReason,
    watchUrl: ytWatchUrl,
  };
