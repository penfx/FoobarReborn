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
  function amvMusicYtDir() { return amvMusicJoin(amvMusicCfg.root || amvMusicCacheDefaultRoot(), 'youtube'); }
  function amvMusicCacheLimitBytes() { return amvMusicCfg.limitBytes; }
  function amvMusicAbsPath(fi) {
    if (!fi) return '';
    let p = fi.path || fi.absolutePath || fi.fullPath || fi.realPath || fi.nativePath || '';
    if (!p && fi.parent && fi.name) p = amvMusicJoin(fi.parent, fi.name);
    p = String(p || '');
    return (p && !/%[A-Za-z_]+%/.test(p)) ? p.replace(/[/\\]+$/, '') : '';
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
  const AMV_MUSIC_MOVE_PY = [
    'import os, sys, shutil',
    'src, dst = sys.argv[1], sys.argv[2]',
    'os.makedirs(dst, exist_ok=True)',
    'if not os.path.isdir(src):',
    '    raise SystemExit(0)',
    'for name in os.listdir(src):',
    '    s, d = os.path.join(src, name), os.path.join(dst, name)',
    '    if os.path.exists(d):',
    '        continue',
    '    shutil.move(s, d)',
    'if not os.listdir(src):',
    '    os.rmdir(src)',
    '',
  ].join('\n');
  function amvMusicRewritePath(path, src, dst) {
    const n = amvMusicNormPath(path);
    const s = amvMusicNormPath(src);
    const d = String(dst || '').replace(/[/\\]+$/, '');
    if (!n || !s) return path;
    const nl = n.toLowerCase();
    const sl = s.toLowerCase();
    if (nl === sl) return d;
    if (nl.indexOf(sl + '/') === 0) return d + n.slice(s.length);
    return path;
  }
  async function amvMusicSourceHasFiles(dir) {
    try {
      const ls = await call('file.list', { path: dir });
      const { files, dirs } = amvMusicListEntries(ls);
      if (files.length || dirs.length) return true;
    } catch (e) {}
    try {
      const fi = await call('file.getInfo', { path: dir });
      return !!(fi && fi.exists);
    } catch (e) { return false; }
  }
  async function amvMusicMoveTree(src, dst) {
    const fi = await call('file.getInfo', { path: src });
    if (!fi || !fi.exists) return true;
    try { await call('file.mkdir', { path: dst }); } catch (e) {}
    let py = null;
    try { if (typeof amvResolvePython3 === 'function') py = await amvResolvePython3(); } catch (e) { py = null; }
    if (!py || !py.exe) return false;
    const script = amvMusicJoin(typeof amvDcStatusRoot === 'function' ? amvDcStatusRoot() : '/tmp/amv-downcode-status', 'amv-music-cache-move.py');
    try { await call('file.mkdir', { path: typeof amvDcStatusRoot === 'function' ? amvDcStatusRoot() : '/tmp/amv-downcode-status' }); } catch (e) {}
    try { await call('file.write', { path: script, content: AMV_MUSIC_MOVE_PY }); } catch (e) { return false; }
    const sr = await callResult('shell.spawn', {
      executable: py.exe,
      args: (py.args || []).concat(['-S', script, src, dst]),
      waitForExitMs: 120000,
    });
    if (!sr || sr.ok === false) return false;
    const exitCode = sr.data && sr.data.exitCode;
    if (exitCode != null && Number(exitCode) !== 0) return false;
    return !(await amvMusicDirHasEntries(src));
  }
  async function amvMusicDirHasEntries(dir) {
    try {
      const ls = await call('file.list', { path: dir });
      if (!ls) return false;
      const { files, dirs } = amvMusicListEntries(ls);
      return files.length > 0 || dirs.length > 0;
    } catch (e) { return false; }
  }
  async function amvMusicRewriteStoredPaths(src, dst) {
    try {
      const all = await call('playlist.getAll');
      const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
      for (const l of lists) {
        if (typeof readPlaylistPaths !== 'function') break;
        const rows = await readPlaylistPaths(l.guid);
        for (let i = 0; i < rows.length; i++) {
          const next = amvMusicRewritePath(rows[i], src, dst);
          if (next === rows[i]) continue;
          if (typeof bufReplaceRow === 'function') await bufReplaceRow(l.guid, i, next);
        }
      }
    } catch (e) {}
    try {
      if (typeof bufMap !== 'undefined' && bufMap) {
        for (const k of Object.keys(bufMap.byUrl || {})) {
          const rec = bufMap.byUrl[k];
          if (rec && rec.cachePath) rec.cachePath = amvMusicRewritePath(rec.cachePath, src, dst);
        }
        if (typeof saveBufMap === 'function') saveBufMap();
      }
    } catch (e) {}
    try {
      const q = await call('queue.get');
      const items = q && Array.isArray(q.items) ? q.items : [];
      let changed = false;
      const next = items.map((it) => {
        const p = it && (it.path || it.absolutePath) || '';
        const np = amvMusicRewritePath(p, src, dst);
        if (np !== p) changed = true;
        return { path: np, subsong: (it && it.subsong) || 0 };
      });
      if (changed && next.length) {
        await call('queue.clear');
        await call('gf/queue.add', { tracks: next });
      }
    } catch (e) {}
  }
  async function amvMusicLegacySources() {
    const out = [
      { src: '/tmp/amv-buffer-cache', dstKind: 'buffer' },
      { src: '/tmp/amv-downcode-cache', dstKind: 'downcode' },
    ];
    if (typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform()) {
      let temp = '%TEMP%';
      try {
        const fi = await call('file.getInfo', { path: '%TEMP%' });
        const p = amvMusicAbsPath(fi);
        if (p) temp = p;
      } catch (e) {}
      out.push({ src: amvMusicJoin(temp, 'amv-downcode-cache'), dstKind: 'downcode' });
      try {
        if (typeof amvDcCacheRoot === 'function') {
          const cur = amvDcCacheRoot();
          // legacy windows downcode may still sit beside the old status root
        }
      } catch (e) {}
    }
    return out;
  }
  async function amvMusicCacheMigrateLegacy() {
    const sources = await amvMusicLegacySources();
    for (const item of sources) {
      const src = item.src;
      const dst = item.dstKind === 'buffer' ? amvMusicBufDir() : amvMusicDcDir();
      if (amvMusicNormPath(src).toLowerCase() === amvMusicNormPath(dst).toLowerCase()) continue;
      const fi = await call('file.getInfo', { path: src });
      if (!fi || !fi.exists) continue;
      const moved = await amvMusicMoveTree(src, dst);
      if (!moved) continue;
      await amvMusicRewriteStoredPaths(src, dst);
    }
  }
  async function amvMusicCacheBoot() {
    const loaded = amvMusicCacheLoad();
    const unresolved = loaded.root;
    const root = await amvMusicResolveRoot(loaded.root);
    amvMusicCfg.root = root;
    try { await call('file.mkdir', { path: root }); } catch (e) {}
    try { await call('file.mkdir', { path: amvMusicBufDir() }); } catch (e) {}
    try { await call('file.mkdir', { path: amvMusicDcDir() }); } catch (e) {}
    try { await call('file.mkdir', { path: amvMusicYtDir() }); } catch (e) {}
    if (/%[A-Za-z_]+%/.test(String(unresolved || '')) && root && !/%[A-Za-z_]+%/.test(root)) {
      try { await amvMusicRewriteStoredPaths(amvMusicJoin(unresolved, 'buffer'), amvMusicBufDir()); } catch (e) {}
      try { await amvMusicRewriteStoredPaths(amvMusicJoin(unresolved, 'downcode'), amvMusicDcDir()); } catch (e) {}
      try { await amvMusicRewriteStoredPaths(amvMusicJoin(unresolved, 'youtube'), amvMusicYtDir()); } catch (e) {}
    }
    try { await amvMusicCacheMigrateLegacy(); } catch (e) {}
    try { await amvMusicCacheEvict(); } catch (e) {}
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
    // Live file.list returns bare names, so a 0 size means the size is still unknown.
    if (!(Number.isFinite(size) && size > 0) || !modified) {
      const gi = await call('file.getInfo', { path });
      if (gi && gi.exists) {
        if (!(Number.isFinite(size) && size > 0)) size = Number(gi.size);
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
    const files = [];
    try { await amvMusicListFiles(amvMusicBufDir(), 'buffer', files); } catch (e) {}
    try { await amvMusicListFiles(amvMusicDcDir(), 'downcode', files); } catch (e) {}
    try { await amvMusicListFiles(amvMusicYtDir(), 'youtube', files); } catch (e) {}
    const bytes = files.reduce((a, f) => a + (Number(f.size) || 0), 0);
    return { bytes, files };
  }
  async function amvMusicFreeOutPath() {
    let dir = (typeof amvDcStatusRoot === 'function') ? amvDcStatusRoot() : '/tmp/amv-downcode-status';
    try { await call('file.mkdir', { path: dir }); } catch (e) {}
    if (/%[A-Za-z_]+%/.test(dir)) {
      const abs = amvMusicAbsPath(await call('file.getInfo', { path: dir }));
      if (abs) dir = abs;
    }
    return amvMusicJoin(dir, 'amv-cache-free.txt');
  }
  function amvMusicSpawnText(sr) {
    if (!sr) return '';
    return String(sr.stdout || sr.output || sr.message || sr.text || sr.body || '');
  }
  function amvMusicParseDfBytes(text) {
    const lines = String(text || '').trim().split(/\n/);
    const last = lines[lines.length - 1] || '';
    const cols = last.trim().split(/\s+/);
    const kb = Number(cols[3]);
    return (Number.isFinite(kb) && kb >= 0) ? kb * 1024 : null;
  }
  async function amvMusicFreeBytes(root) {
    const target = String(root || amvMusicCfg.root || '');
    if (!target || /%[A-Za-z_]+%/.test(target)) return 0;
    try {
      const outPath = await amvMusicFreeOutPath();
      try { await call('file.write', { path: outPath, content: '' }); } catch (e) {}
      let text = '';
      if (typeof amvIsWindowsPlatform === 'function' && amvIsWindowsPlatform()) {
        const lit = target.replace(/'/g, "''");
        const outLit = String(outPath).replace(/'/g, "''");
        const sr = await call('shell.spawn', {
          executable: 'powershell.exe',
          args: ['-NoProfile', '-Command', "(Get-Item -LiteralPath '" + lit + "').PSDrive.Free | Set-Content -LiteralPath '" + outLit + "' -Encoding ascii"],
          waitForExitMs: 8000,
        });
        const rd = await call('file.read', { path: outPath });
        text = (rd && rd.content) || amvMusicSpawnText(sr);
        const n = Number(String(text).trim().split(/\s+/)[0]);
        if (Number.isFinite(n) && n >= 0) return n;
      } else {
        const sr = await call('shell.spawn', {
          executable: '/bin/sh',
          args: ['-c', 'df -kP "$1" > "$2"', 'amvdf', target, outPath],
          waitForExitMs: 8000,
        });
        const rd = await call('file.read', { path: outPath });
        text = (rd && rd.content) || amvMusicSpawnText(sr);
        const bytes = amvMusicParseDfBytes(text);
        if (bytes != null) return bytes;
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
      if (f.kind === 'youtube' && typeof amvYtForgetPath === 'function') {
        try { amvYtForgetPath(f.path); } catch (e) {}
      }
      deleted.push(f.path);
      total -= Number(f.size) || 0;
    }
    return { deleted };
  }
  const amvMusicCacheReady = amvMusicCacheBoot();
  let amvMusicCachePaused = false;
  function amvMusicCacheIsPaused() { return amvMusicCachePaused; }
  async function amvMusicDirHasLiveParts(dir) {
    try {
      const ls = await call('file.list', { path: dir });
      const { files, dirs } = amvMusicListEntries(ls);
      if (files.some((e) => /\.(part|pid)$/i.test(e.name))) return true;
      for (const name of dirs) {
        if (await amvMusicDirHasLiveParts(amvMusicJoin(dir, name))) return true;
      }
    } catch (e) {}
    return false;
  }
  async function amvMusicWaitPlayingCacheIdle() {
    for (;;) {
      let p = '';
      try {
        const cur = await call('playback.getCurrentTrack');
        if (cur && cur.found && cur.track) p = String(cur.track.absolutePath || cur.track.path || '');
      } catch (e) { p = ''; }
      let cached = false;
      try { if (p && typeof isBufPath === 'function' && isBufPath(p)) cached = true; } catch (e) {}
      try { if (p && typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(p)) cached = true; } catch (e) {}
      let downloading = false;
      try { if (typeof bufRunning !== 'undefined' && bufRunning && bufRunning.size) downloading = true; } catch (e) {}
      try { if (typeof dc !== 'undefined' && dc && dc.jobs && dc.jobs.size) downloading = true; } catch (e) {}
      try { if (!downloading && await amvMusicDirHasLiveParts(amvMusicBufDir())) downloading = true; } catch (e) {}
      try { if (!downloading && await amvMusicDirHasLiveParts(amvMusicDcDir())) downloading = true; } catch (e) {}
      try { if (!downloading && await amvMusicDirHasLiveParts(amvMusicYtDir())) downloading = true; } catch (e) {}
      try {
        if (window.__amvYouTube && typeof window.__amvYouTube.snapshot === 'function') {
          const ys = window.__amvYouTube.snapshot();
          const jobs = Array.isArray(ys && ys.jobs) ? ys.jobs : [];
          if (jobs.some((j) => j && (j.state === 'queued' || j.state === 'downloading'))) downloading = true;
        }
      } catch (e) {}
      if (!cached && !downloading) return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  window.__amvMusicCache = {
    root: () => amvMusicCfg.root,
    bufDir: amvMusicBufDir,
    dcDir: amvMusicDcDir,
    ytDir: amvMusicYtDir,
    limitBytes: amvMusicCacheLimitBytes,
    ready: () => amvMusicCacheReady,
    usage: amvMusicCacheUsage,
    capBytes: amvMusicCacheCapBytes,
    validateLimitGb: amvMusicCacheValidateLimitGb,
    setLimitBytes: amvMusicCacheSetLimitBytes,
    evict: amvMusicCacheEvict,
    cachePathFor: (u) => (typeof bufCachePathFor === 'function' ? bufCachePathFor(u) : ''),
    absPath: amvMusicAbsPath,
    dcRoot: () => (typeof amvDcCacheRoot === 'function' ? amvDcCacheRoot() : amvMusicDcDir()),
    isBufPath: (p) => (typeof isBufPath === 'function' ? isBufPath(p) : false),
    moveRoot: (next) => amvMusicCacheMoveRoot(next),
    paused: () => amvMusicCachePaused,
  };
  async function amvMusicCacheMoveRoot(nextRoot) {
    try { await amvMusicCacheReady; } catch (e) {}
    const curRoot = amvMusicNormPath(amvMusicCfg.root);
    const curInfo = await call('file.getInfo', { path: amvMusicCfg.root });
    if (!curInfo || !curInfo.exists) return { ok: false, errorKey: 'cache.driveMissing' };
    const resolved = await amvMusicResolveRoot(nextRoot);
    const next = amvMusicNormPath(resolved || nextRoot);
    if (!next) return { ok: false, errorKey: 'cache.writeFail' };
    if (next.toLowerCase() === curRoot.toLowerCase()) return { ok: false, errorKey: 'cache.sameRoot' };
    const probe = amvMusicJoin(next, '.amv-write-test');
    try { await call('file.mkdir', { path: next }); } catch (e) {}
    const wr = await call('file.write', { path: probe, content: 'ok' });
    if (!wr) return { ok: false, errorKey: 'cache.writeFail' };
    try { await call('file.delete', { path: probe, moveToTrash: false }); } catch (e) {}
    const free = await amvMusicFreeBytes(next);
    if (free < AMV_MUSIC_GB) return { ok: false, errorKey: 'cache.freeLow' };
    amvMusicCachePaused = true;
    try {
      await amvMusicWaitPlayingCacheIdle();
      const oldBuf = amvMusicBufDir();
      const oldDc = amvMusicDcDir();
      const oldYt = amvMusicYtDir();
      const newBuf = amvMusicJoin(next, 'buffer');
      const newDc = amvMusicJoin(next, 'downcode');
      const newYt = amvMusicJoin(next, 'youtube');
      const movedBuf = await amvMusicMoveTree(oldBuf, newBuf);
      const movedDc = await amvMusicMoveTree(oldDc, newDc);
      const movedYt = await amvMusicMoveTree(oldYt, newYt);
      if (!movedBuf || !movedDc || !movedYt) return { ok: false, errorKey: 'cache.moveFail' };
      await amvMusicRewriteStoredPaths(oldBuf, newBuf);
      await amvMusicRewriteStoredPaths(oldDc, newDc);
      await amvMusicRewriteStoredPaths(oldYt, newYt);
      try { if (typeof amvYtRewriteCachePaths === 'function') amvYtRewriteCachePaths(oldYt, newYt); } catch (e) {}
      try { await call('file.delete', { path: amvMusicCfg.root, moveToTrash: false }); } catch (e) {}
      amvMusicCacheSave({ root: next, limitBytes: amvMusicCfg.limitBytes });
      try { await call('file.mkdir', { path: amvMusicBufDir() }); } catch (e) {}
      try { await call('file.mkdir', { path: amvMusicDcDir() }); } catch (e) {}
      try { await call('file.mkdir', { path: amvMusicYtDir() }); } catch (e) {}
      try { await amvMusicCacheEvict(); } catch (e) {}
      return { ok: true };
    } finally {
      amvMusicCachePaused = false;
      try { if (typeof bufPump === 'function') bufPump(); } catch (e) {}
    }
  }
