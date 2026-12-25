  // ======================= Music cache root, folders, and size limit =======================
  const AMV_MUSIC_CACHE_KEY = 'amv.musicCache.v1';
  const AMV_MUSIC_CACHE_DEFAULT_GB = 10;
  const AMV_MUSIC_CACHE_MIN_GB = 1;
  const AMV_MUSIC_GB = 1024 * 1024 * 1024;
  function amvMusicCacheDefaultRoot() {
    return (typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform())
      ? '%profile%\\cache\\amv-music-cache'
      : '%profile%/cache/amv-music-cache';
  }
  function amvMusicJoin(base, name) {
    return typeof amvJoinPath === 'function' ? amvJoinPath(base, name) : (String(base).replace(/[/\\]+$/, '') + '/' + name);
  }
  let amvMusicCfg = { root: '', limitBytes: AMV_MUSIC_CACHE_DEFAULT_GB * AMV_MUSIC_GB };
  function amvMusicCacheLoad() {
    let root = amvMusicCacheDefaultRoot();
    let limitBytes = AMV_MUSIC_CACHE_DEFAULT_GB * AMV_MUSIC_GB;
    try {
      const v = JSON.parse(localStorage.getItem(AMV_MUSIC_CACHE_KEY) || 'null');
      if (v && typeof v.root === 'string' && v.root.trim()) root = v.root.trim();
      if (v && Number(v.limitBytes) >= AMV_MUSIC_CACHE_MIN_GB * AMV_MUSIC_GB) limitBytes = Number(v.limitBytes);
    } catch (e) {}
    amvMusicCfg = { root, limitBytes };
    return { root, limitBytes };
  }
  function amvMusicCacheSave(cfg) {
    amvMusicCfg = { root: String(cfg.root), limitBytes: Number(cfg.limitBytes) };
    try { localStorage.setItem(AMV_MUSIC_CACHE_KEY, JSON.stringify(amvMusicCfg)); } catch (e) {}
  }
  function amvMusicBufDir() { return amvMusicJoin(amvMusicCfg.root || amvMusicCacheDefaultRoot(), 'buffer'); }
  function amvMusicDcDir() { return amvMusicJoin(amvMusicCfg.root || amvMusicCacheDefaultRoot(), 'downcode'); }
  function amvMusicCacheLimitBytes() { return amvMusicCfg.limitBytes; }
  function amvMusicAbsPath(fi) {
    const p = fi && (fi.path || fi.absolutePath || fi.fullPath || fi.realPath);
    return (p && !/%[A-Za-z_]+%/.test(p)) ? String(p).replace(/[/\\]+$/, '') : '';
  }
  async function amvMusicResolveRoot(raw) {
    let src = String(raw || '').trim();
    if (/%profile%/i.test(src)) {
      const fi = await call('file.getInfo', { path: '%profile%' });
      const prof = amvMusicAbsPath(fi);
      if (prof) src = src.replace(/%profile%/ig, prof);
    }
    const fi = await call('file.getInfo', { path: src });
    const p = amvMusicAbsPath(fi);
    if (p) return p;
    return src.replace(/[/\\]+$/, '');
  }
  async function amvMusicCacheBoot() {
    const loaded = amvMusicCacheLoad();
    const root = await amvMusicResolveRoot(loaded.root);
    amvMusicCfg.root = root;
    try { await call('file.mkdir', { path: root }); } catch (e) {}
    try { await call('file.mkdir', { path: amvMusicBufDir() }); } catch (e) {}
    try { await call('file.mkdir', { path: amvMusicDcDir() }); } catch (e) {}
  }
  function amvMusicNormPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  }
  function amvMusicSamePath(a, b) {
    const x = amvMusicNormPath(a).toLowerCase();
    const y = amvMusicNormPath(b).toLowerCase();
    return !!(x && y && x === y);
  }
  function amvMusicListEntries(ls) {
    if (!ls) return { files: [], dirs: [] };
    const files = [];
    const dirs = [];
    const seenF = new Set();
    const seenD = new Set();
    const addFile = (name, path, size, modified) => {
      const n = String(name || '').split(/[/\\]/).pop();
      if (!n || seenF.has(n)) return;
      seenF.add(n);
      files.push({ name: n, path: path || '', size, modified });
    };
    const addDir = (name) => {
      const n = String(name || '').split(/[/\\]/).pop();
      if (!n || seenD.has(n)) return;
      seenD.add(n);
      dirs.push(n);
    };
    if (Array.isArray(ls.files)) {
      for (const x of ls.files) {
        if (typeof x === 'string') addFile(x, '', 0, 0);
        else if (x && !x.dir) addFile(x.name || x.path, x.path, x.size, x.modified);
      }
    }
    if (Array.isArray(ls.directories)) {
      for (const x of ls.directories) addDir(typeof x === 'string' ? x : (x && (x.name || x.path)));
    }
    if (Array.isArray(ls.items)) {
      for (const x of ls.items) {
        if (!x) continue;
        if (typeof x === 'string') addFile(x, '', 0, 0);
        else if (x.dir || x.isDirectory) addDir(x.name || x.path);
        else addFile(x.name || x.path, x.path, x.size, x.modified);
      }
    }
    if (Array.isArray(ls.entries)) {
      for (const x of ls.entries) {
        if (!x) continue;
        if (x.dir || x.isDirectory) addDir(x.name || x.path);
        else addFile(x.name || x.path, x.path, x.size, x.modified);
      }
    }
    return { files, dirs };
  }
  async function amvMusicFileStat(path, hint) {
    let size = Number(hint && hint.size);
    let modified = Number(hint && hint.modified) || 0;
    if (!(Number.isFinite(size) && size >= 0) || !modified) {
      const gi = await call('file.getInfo', { path });
      if (gi && gi.exists) {
        if (!(Number.isFinite(size) && size >= 0)) size = Number(gi.size);
        if (!modified) modified = Number(gi.modified) || 0;
      }
    }
    return { size: Number.isFinite(size) && size > 0 ? size : 0, modified: modified || 0 };
  }
  async function amvMusicListFiles(dir, kind, out) {
    const ls = await call('file.list', { path: dir });
    const { files, dirs } = amvMusicListEntries(ls);
    for (const e of files) {
      const path = e.path || amvMusicJoin(dir, e.name);
      const st = await amvMusicFileStat(path, e);
      if (/\.(part|pid|abort)$/i.test(e.name)) {
        if (st.modified && Date.now() - st.modified > 3600000) {
          try { await call('file.delete', { path, moveToTrash: false }); } catch (err) {}
        }
        continue;
      }
      out.push({ path, size: st.size, at: st.modified || 0, kind });
    }
    for (const name of dirs) {
      await amvMusicListFiles(amvMusicJoin(dir, name), kind, out);
    }
  }
  async function amvMusicCacheUsage() {
    try { await amvMusicCacheReady; } catch (e) {}
    const files = [];
    try { await amvMusicListFiles(amvMusicBufDir(), 'buffer', files); } catch (e) {}
    try { await amvMusicListFiles(amvMusicDcDir(), 'downcode', files); } catch (e) {}
    const bytes = files.reduce((a, f) => a + (Number(f.size) || 0), 0);
    return { bytes, files };
  }
  async function amvMusicFreeBytes(root) {
    const target = String(root || amvMusicCfg.root || '');
    try {
      if (typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform()) {
        const lit = target.replace(/'/g, "''");
        const sr = await call('shell.spawn', {
          executable: 'powershell.exe',
          args: ['-NoProfile', '-Command', "(Get-Item -LiteralPath '" + lit + "').PSDrive.Free"],
          waitForExitMs: 8000,
        });
        const n = Number(String((sr && sr.stdout) || '').trim());
        if (Number.isFinite(n) && n >= 0) return n;
      } else {
        const sr = await call('shell.spawn', { executable: '/bin/df', args: ['-kP', target], waitForExitMs: 8000 });
        const lines = String((sr && sr.stdout) || '').trim().split(/\n/);
        const last = lines[lines.length - 1] || '';
        const cols = last.trim().split(/\s+/);
        const kb = Number(cols[3]);
        if (Number.isFinite(kb) && kb >= 0) return kb * 1024;
      }
    } catch (e) {}
    return 0;
  }
  async function amvMusicCacheCapBytes() {
    const usage = await amvMusicCacheUsage();
    const free = await amvMusicFreeBytes(amvMusicCfg.root);
    return free + usage.bytes;
  }
  async function amvMusicCacheValidateLimitGb(gb) {
    const n = Number(gb);
    if (!Number.isFinite(n) || n < AMV_MUSIC_CACHE_MIN_GB) return { ok: false, errorKey: 'cache.limitMin' };
    const cap = await amvMusicCacheCapBytes();
    const bytes = Math.round(n * AMV_MUSIC_GB);
    if (bytes > cap) return { ok: false, errorKey: 'cache.limitMax' };
    return { ok: true, limitBytes: bytes };
  }
  function amvMusicCacheSetLimitBytes(n) {
    const bytes = Number(n);
    if (!Number.isFinite(bytes) || bytes < AMV_MUSIC_CACHE_MIN_GB * AMV_MUSIC_GB) return false;
    amvMusicCfg.limitBytes = bytes;
    amvMusicCacheSave(amvMusicCfg);
    return true;
  }
  function amvMusicProtectSet(protect) {
    const set = new Set();
    const add = (p) => { const n = amvMusicNormPath(p).toLowerCase(); if (n) set.add(n); };
    const pr = protect || {};
    add(pr.playingPath);
    for (const p of pr.runningPaths || []) add(p);
    for (const p of pr.windowPaths || []) add(p);
    return set;
  }
  async function amvMusicRestoreBufRow(path) {
    if (typeof bufReplaceRow !== 'function') return;
    if (typeof isBufPath === 'function' && !isBufPath(path)) return;
    try {
      const all = await call('playlist.getAll');
      const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
      const loc = await call('playback.getCurrentTrackIndex');
      if (typeof readPlaylistPaths !== 'function') return;
      for (const l of lists) {
        const rows = await readPlaylistPaths(l.guid);
        for (let i = rows.length - 1; i >= 0; i--) {
          if (!amvMusicSamePath(rows[i], path)) continue;
          if (loc && loc.found && loc.playlistGuid === l.guid && loc.index === i) continue;
          const orig = typeof getOriginalUrl === 'function' ? getOriginalUrl(rows[i]) : rows[i];
          const remote = typeof isRemotePath === 'function' ? isRemotePath(orig) : /^https?:\/\//i.test(String(orig || ''));
          if (remote) await bufReplaceRow(l.guid, i, orig);
        }
      }
    } catch (e) {}
  }
  async function amvMusicCacheEvict(protect) {
    const deleted = [];
    const usage = await amvMusicCacheUsage();
    let total = usage.bytes;
    const limit = amvMusicCacheLimitBytes();
    if (total <= limit) return { deleted };
    const keep = amvMusicProtectSet(protect);
    const cand = usage.files.filter((f) => !keep.has(amvMusicNormPath(f.path).toLowerCase()));
    cand.sort((a, b) => (a.at || 0) - (b.at || 0));
    for (const f of cand) {
      if (total <= limit) break;
      if (f.kind === 'buffer') await amvMusicRestoreBufRow(f.path);
      try { await call('file.delete', { path: f.path, moveToTrash: false }); } catch (e) { continue; }
      deleted.push(f.path);
      total -= Number(f.size) || 0;
    }
    return { deleted };
  }
  const amvMusicCacheReady = amvMusicCacheBoot();
  window.__amvMusicCache = {
    root: () => amvMusicCfg.root,
    bufDir: amvMusicBufDir,
    dcDir: amvMusicDcDir,
    limitBytes: amvMusicCacheLimitBytes,
    ready: () => amvMusicCacheReady,
    usage: amvMusicCacheUsage,
    capBytes: amvMusicCacheCapBytes,
    validateLimitGb: amvMusicCacheValidateLimitGb,
    setLimitBytes: amvMusicCacheSetLimitBytes,
    evict: amvMusicCacheEvict,
    cachePathFor: (u) => (typeof bufCachePathFor === 'function' ? bufCachePathFor(u) : ''),
    dcRoot: () => (typeof amvDcCacheRoot === 'function' ? amvDcCacheRoot() : amvMusicDcDir()),
    isBufPath: (p) => (typeof isBufPath === 'function' ? isBufPath(p) : false),
  };
