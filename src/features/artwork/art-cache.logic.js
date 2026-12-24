  // ======================= AMV persistent album-art cache (RAM + disk + in-flight dedupe) =======================
  (function () {
    const INDEX_NAME = 'index.json';
    const _testCfg = (typeof window !== 'undefined' && window.__AMV_ART_CACHE_TEST) || null;
    let MAX_FILES = (_testCfg && _testCfg.maxFiles) || 1000;
    let MAX_TOTAL_BYTES = (_testCfg && _testCfg.maxTotalBytes) || (80 * 1024 * 1024);
    const MAX_IMAGE_BYTES = (_testCfg && _testCfg.maxImageBytes) || (2 * 1024 * 1024);

    const ram = new Map(); // normUrl -> { objUrl, mime }
    const inflight = new Map(); // normUrl -> Promise<string>
    let index = { v: 1, entries: {} };
    let indexDirty = false;
    let indexLoaded = false;
    let indexLoadPromise = null;
    let rootPath = '';
    let rootReady = null;
    let evictTimer = null;

    const stats = { ramHits: 0, diskHits: 0, netFetches: 0, misses: 0, evictions: 0 };

    function normUrl(url) {
      let s = String(url || '').trim();
      if (!s || /^(?:javascript|vbscript|data|blob):/i.test(s)) return '';
      try { s = s.replace(/#.*$/, ''); } catch (e) {}
      return s;
    }

    function isCacheable(url) {
      const u = normUrl(url);
      return !!u && /^https?:\/\//i.test(u);
    }

    function cacheKeyForUrl(s) {
      const t = normUrl(s) || String(s || '');
      if (typeof amvHashStr === 'function') return amvHashStr(t);
      if (typeof bufHash === 'function') return bufHash(t);
      return String(t.length) + '_' + (typeof amvFnvHash32 === 'function' ? amvFnvHash32(t) : '0');
    }

    function imgPathForKey(key) {
      return amvJoinPath(rootPath, key + '.img');
    }

    function indexPath() {
      return amvJoinPath(rootPath, INDEX_NAME);
    }

    async function ensureRoot() {
      if (rootReady) return rootReady;
      rootReady = (async () => {
        let root = typeof amvArtCacheRoot === 'function' ? amvArtCacheRoot() : '';
        if (!root) root = amvIsWindowsPlatform() ? '%profile%\\cache\\amv-art-cache' : '%profile%/cache/amv-art-cache';
        if (amvIsWindowsPlatform() && typeof amvWinExpandEnvInPath === 'function') {
          try { root = await amvWinExpandEnvInPath(root); } catch (e) {}
        }
        rootPath = root;
        try { await call('file.mkdir', { path: rootPath }); } catch (e) {}
      })();
      return rootReady;
    }

    async function loadIndex() {
      if (indexLoaded) return;
      if (indexLoadPromise) return indexLoadPromise;
      indexLoadPromise = (async () => {
        await ensureRoot();
        indexLoaded = true;
        try {
          const fr = await callResult('file.read', { path: indexPath() });
          if (fr.ok && fr.data && fr.data.content) {
            const j = JSON.parse(String(fr.data.content));
            if (j && typeof j === 'object' && j.entries && typeof j.entries === 'object') {
              index = { v: 1, entries: j.entries };
            }
          }
        } catch (e) {}
      })();
      return indexLoadPromise;
    }

    function scheduleSaveIndex() {
      indexDirty = true;
      clearTimeout(scheduleSaveIndex._t);
      scheduleSaveIndex._t = setTimeout(() => { flushIndex().catch(() => {}); }, 400);
    }

    async function flushIndex() {
      if (!indexDirty) return;
      await ensureRoot();
      indexDirty = false;
      try {
        await callResult('file.write', {
          path: indexPath(),
          content: JSON.stringify(index),
          atomic: true,
        });
      } catch (e) {}
    }

    function b64ToBytes(b64) {
      const s = String(b64 || '').replace(/\s+/g, '');
      const bin = atob(s);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }

    function bytesToB64(bytes) {
      let s = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(s);
    }

    function sniffMime(bytes) {
      if (!bytes || bytes.length < 12) return '';
      if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
      if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
      if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
          bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
      return '';
    }

    function isValidImageBytes(bytes) {
      if (!bytes || !bytes.length || bytes.length > MAX_IMAGE_BYTES) return false;
      return !!sniffMime(bytes);
    }

    function putRam(url, bytes, mime) {
      const m = mime || sniffMime(bytes) || 'image/jpeg';
      const prev = ram.get(url);
      if (prev && prev.objUrl) {
        try { URL.revokeObjectURL(prev.objUrl); } catch (e) {}
      }
      const blob = new Blob([bytes], { type: m });
      const objUrl = URL.createObjectURL(blob);
      ram.set(url, { objUrl, mime: m });
      return objUrl;
    }

    async function readDisk(key) {
      const ent = index.entries[key];
      if (!ent) return null;
      const path = imgPathForKey(key);
      const fr = await callResult('file.read', { path, encoding: 'binary' });
      if (!fr.ok || !fr.data || typeof fr.data.content !== 'string') return null;
      try {
        let b64 = String(fr.data.content);
        if (/^base64:/i.test(b64)) b64 = b64.slice(7);
        b64 = b64.replace(/\s+/g, '');
        const bytes = b64ToBytes(b64);
        if (!isValidImageBytes(bytes)) return null;
        ent.lastUsedAt = Date.now();
        ent.size = bytes.length;
        if (!ent.mime) ent.mime = sniffMime(bytes);
        scheduleSaveIndex();
        return { bytes, mime: ent.mime || sniffMime(bytes) };
      } catch (e) {
        return null;
      }
    }

    async function writeDisk(key, url, bytes, mime) {
      await ensureRoot();
      const m = mime || sniffMime(bytes) || 'image/jpeg';
      const b64 = bytesToB64(bytes);
      const path = imgPathForKey(key);
      const wr = await callResult('file.write', {
        path,
        content: 'base64:' + b64,
        encoding: 'binary',
        atomic: true,
      });
      if (!wr.ok) return false;
      const now = Date.now();
      index.entries[key] = { key, url, mime: m, size: bytes.length, lastUsedAt: now };
      scheduleSaveIndex();
      scheduleEvict();
      return true;
    }

    function scheduleEvict() {
      clearTimeout(evictTimer);
      evictTimer = setTimeout(() => { evictIfNeeded().catch(() => {}); }, 1200);
    }

    async function evictIfNeeded() {
      await loadIndex();
      const ents = Object.values(index.entries || {});
      let total = 0;
      for (const e of ents) total += e.size || 0;
      if (ents.length <= MAX_FILES && total <= MAX_TOTAL_BYTES) return;
      ents.sort((a, b) => (a.lastUsedAt || 0) - (b.lastUsedAt || 0));
      while (ents.length > MAX_FILES || total > MAX_TOTAL_BYTES) {
        const victim = ents.shift();
        if (!victim) break;
        delete index.entries[victim.key];
        total -= victim.size || 0;
        stats.evictions++;
        try { await callResult('file.delete', { path: imgPathForKey(victim.key), moveToTrash: false }); } catch (e) {}
        for (const [u, hit] of ram.entries()) {
          if (cacheKeyForUrl(u) === victim.key) {
            try { URL.revokeObjectURL(hit.objUrl); } catch (e2) {}
            ram.delete(u);
          }
        }
      }
      scheduleSaveIndex();
    }

    async function fetchBytes(url) {
      let mime = '';
      const bridgeGet = async () => {
        const r = await call('http.get', {
          url,
          async: false,
          responseType: 'base64',
          headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)' },
        });
        if (r && r.status === 200 && r.body) {
          const ct = (r.headers && (r.headers['content-type'] || r.headers['Content-Type'] || '')) || '';
          const m = /^image\//i.test(ct) ? String(ct).split(';')[0].trim() : '';
          const bytes = b64ToBytes(r.body);
          if (isValidImageBytes(bytes)) {
            stats.netFetches++;
            return { bytes, mime: m || sniffMime(bytes) };
          }
        }
        return null;
      };
      const bridge = typeof window !== 'undefined' ? window.fb2k : null;
      if (bridge && typeof bridge.invoke === 'function') {
        const got = await bridgeGet();
        if (got) return got;
        // Host bridge answered but returned no valid image: don't retry via browser
        // fetch (CORS-blocked on archive.org and logs a console error); fall back to URL.
        return null;
      }
      try {
        if (typeof fetch === 'function') {
          const res = await fetch(url, { credentials: 'omit', mode: 'cors' });
          if (res && res.ok) {
            const ab = await res.arrayBuffer();
            const bytes = new Uint8Array(ab);
            if (isValidImageBytes(bytes)) {
              stats.netFetches++;
              const ct = (res.headers && res.headers.get('content-type')) || '';
              mime = /^image\//i.test(ct) ? ct.split(';')[0].trim() : sniffMime(bytes);
              return { bytes, mime };
            }
          }
        }
      } catch (e) {}
      if (!bridge || typeof bridge.invoke !== 'function') {
        const got = await bridgeGet();
        if (got) return got;
      }
      return null;
    }

    async function resolveInner(url) {
      const n = normUrl(url);
      if (!n) return '';
      if (!isCacheable(n)) return n;

      const ramHit = ram.get(n);
      if (ramHit && ramHit.objUrl) {
        stats.ramHits++;
        return ramHit.objUrl;
      }

      await loadIndex();
      const key = cacheKeyForUrl(n);
      const disk = await readDisk(key);
      if (disk) {
        stats.diskHits++;
        return putRam(n, disk.bytes, disk.mime);
      }

      const got = await fetchBytes(n);
      if (!got) {
        stats.misses++;
        return n;
      }

      const canDisk = !!(typeof call === 'function' && typeof callResult === 'function');
      if (canDisk) {
        try {
          await writeDisk(key, n, got.bytes, got.mime);
        } catch (e) {}
      }
      return putRam(n, got.bytes, got.mime);
    }

    function resolve(url) {
      const n = normUrl(url);
      if (!n) return Promise.resolve('');
      if (!isCacheable(n)) return Promise.resolve(n);
      const ramHit = ram.get(n);
      if (ramHit && ramHit.objUrl) {
        stats.ramHits++;
        return Promise.resolve(ramHit.objUrl);
      }
      if (inflight.has(n)) return inflight.get(n);
      const p = resolveInner(n).finally(() => { inflight.delete(n); });
      inflight.set(n, p);
      return p;
    }

    function applyToImg(imgEl, url, opts) {
      opts = opts || {};
      const n = normUrl(url);
      if (!imgEl || !n) return;
      try { imgEl.dataset.artCacheUrl = n; } catch (e) {}

      if (!isCacheable(n)) {
        if (imgEl.getAttribute('src') !== n) imgEl.src = n;
        return;
      }

      const ramHit = ram.get(n);
      if (ramHit && ramHit.objUrl) {
        stats.ramHits++;
        if (imgEl.src !== ramHit.objUrl) imgEl.src = ramHit.objUrl;
        return;
      }

      const placeholder = opts.placeholder ? normUrl(opts.placeholder) : '';
      if (placeholder && imgEl.getAttribute('src') !== placeholder) imgEl.src = placeholder;
      else if (opts.fallback && !imgEl.getAttribute('src')) imgEl.src = normUrl(opts.fallback);

      resolve(n).then((src) => {
        if (!src || !imgEl.isConnected) return;
        if (imgEl.dataset.artCacheUrl !== n) return;
        if (imgEl.src === src) return;
        const cur = imgEl.getAttribute('src') || '';
        if (ram.has(n) && cur === ram.get(n).objUrl) return;
        imgEl.src = src;
      }).catch(() => {});
    }

    function prefetch(url) {
      const n = normUrl(url);
      if (!isCacheable(n)) return Promise.resolve('');
      return resolve(n);
    }

    async function clear(opts) {
      opts = opts || {};
      for (const hit of ram.values()) {
        try { URL.revokeObjectURL(hit.objUrl); } catch (e) {}
      }
      ram.clear();
      inflight.clear();
      if (opts.disk) {
        await loadIndex();
        const keys = Object.keys(index.entries || {});
        for (const k of keys) {
          try { await callResult('file.delete', { path: imgPathForKey(k), moveToTrash: false }); } catch (e) {}
        }
        index = { v: 1, entries: {} };
        await flushIndex();
      }
    }

    function getStats() {
      return Object.assign({ ramSize: ram.size, inflight: inflight.size, files: Object.keys(index.entries || {}).length }, stats);
    }

    const api = {
      resolve,
      applyToImg,
      prefetch,
      clear,
      stats: getStats,
      isCacheable,
      normUrl,
    };
    if (_testCfg) {
      api.configure = (cfg) => {
        if (cfg && cfg.maxFiles != null) MAX_FILES = cfg.maxFiles;
        if (cfg && cfg.maxTotalBytes != null) MAX_TOTAL_BYTES = cfg.maxTotalBytes;
      };
      api._evictNow = () => evictIfNeeded();
      api._cacheRoot = () => rootPath;
    }
    window.__amvArtCache = api;
  })();