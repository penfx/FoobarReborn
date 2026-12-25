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
  const amvMusicCacheReady = amvMusicCacheBoot();
  window.__amvMusicCache = {
    root: () => amvMusicCfg.root,
    bufDir: amvMusicBufDir,
    dcDir: amvMusicDcDir,
    limitBytes: amvMusicCacheLimitBytes,
    ready: () => amvMusicCacheReady,
  };
