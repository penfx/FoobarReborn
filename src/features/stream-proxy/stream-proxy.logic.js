  // ======================= Progressive stream proxy (127.0.0.1) =======================
  const STR_PROXY_PORT = 43821;
  const STR_PROXY_VERSION = 2;
  function strProxyInfo() { return bufDir() + '/stream-proxy.json'; }
  function strProxyScript() { return bufDir() + '/amv-stream-proxy.py'; }
  const STR_MAP_KEY = 'appleMusicCD_strMap_v1';
  const STR_SPAWN_SCRIPT = [
    'tok="$1"; info="$2"; script="$3"; port="$4"; py="$5"',
    'AMV_STREAM_TOKEN="$tok" AMV_STREAM_INFO="$info" nohup "$py" -S "$script" --port "$port" --token "$tok" --idle 1800 >/dev/null 2>&1 &',
  ].join('\n');
  const STR_PY_SCRIPT = [
    'b64="$1"; out="$2"',
    'echo "$b64" | /usr/bin/base64 -D > "$out" 2>/dev/null || echo "$b64" | base64 -d > "$out"',
  ].join('\n');
  let strProxy = { port: STR_PROXY_PORT, token: '', ready: null, spawnBusy: false, infoPid: 0, infoPort: 0 };
  let strMap = { byStream: {}, byOrig: {}, byCache: {} };
  try {
    const v = JSON.parse(localStorage.getItem(STR_MAP_KEY) || 'null');
    if (v && typeof v === 'object') { strMap.byStream = v.byStream || {}; strMap.byOrig = v.byOrig || {}; strMap.byCache = v.byCache || {}; }
  } catch (e) {}
  function saveStrMap() { try { localStorage.setItem(STR_MAP_KEY, JSON.stringify(strMap)); } catch (e) {} }
  function amvIsWindows() {
    try {
      const pf = String(navigator.platform || '') + ' ' + String(navigator.userAgent || '');
      if (/Win/i.test(pf)) return true;
      const cls = (document.documentElement && document.documentElement.className) || '';
      return /(^|\s)platform-windows(\s|$)/.test(cls);
    } catch (e) { return false; }
  }
  async function pyExecutableAsync() {
    const py = await amvResolvePython3();
    if (!py) return 'python';
    return py.exe;
  }
  function pyExecutable() {
    if (amvIsWindows()) return 'python';
    return '/usr/bin/python3';
  }
  function isStrPath(p) {
    const s = String(p || '');
    return /^https?:\/\/127\.0\.0\.1:\d+\/stream\//i.test(s);
  }
  // Always use async native HTTP with a hard JS-side timeout so a slow/dead local proxy
  // can never block the WebView main thread.
  function strHttpGet(url, headers, timeoutMs) {
    const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : 4000;
    return new Promise((resolve) => {
      let done = false;
      let timer = 0;
      const finish = (v) => {
        if (done) return;
        done = true;
        if (timer) { try { clearTimeout(timer); } catch (e) {} timer = 0; }
        resolve(v || null);
      };
      try { timer = setTimeout(() => finish(null), ms); } catch (e) { timer = 0; }
      Promise.resolve(call('http.get', {
        url,
        async: true,
        timeout: ms,
        headers: headers || {},
      })).then(finish, () => finish(null));
    });
  }
  function strStreamKey(url) {
    const m = /\/stream\/([^/]+)\//i.exec(String(url || ''));
    return m ? m[1] : '';
  }
  function strSafeName(title, ext) {
    let base = String(title || 'track').replace(/[/\\?%*:|"<>]/g, '_').trim() || 'track';
    if (!/\.\w{2,5}$/i.test(base)) base += '.' + (ext || 'flac');
    return base;
  }
  async function strWriteProxyScript() {
    if (!amvStreamProxyOn() && !amvTransferStreamProxyOn()) return false;
    if (typeof STREAM_PROXY_B64 !== 'string' || !STREAM_PROXY_B64) return false;
    try { await call('file.mkdir', { path: bufDir() }); } catch (e) {}
    try {
      const b64 = STREAM_PROXY_B64;
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      let text = '';
      for (let i = 0; i < bin.length; i++) text += String.fromCharCode(bin[i]);
      await call('file.write', { path: strProxyScript(), content: text });
    } catch (e) { return false; }
    const fi = await call('file.getInfo', { path: strProxyScript() });
    return !!(fi && fi.exists && fi.size > 1000);
  }
  async function strProbePing(port, token) {
    try {
      const pr = await strHttpGet('http://127.0.0.1:' + port + '/ping', { 'X-AMV-Token': token, 'User-Agent': 'AppleMusicVinyl/1.0' }, 2500);
      if (!(pr && pr.status === 200 && pr.body && pr.body.indexOf('stream-proxy') >= 0)) return null;
      try {
        const j = JSON.parse(pr.body);
        if (j && j.amv === 'stream-proxy') return j;
      } catch (e) {}
      return { amv: 'stream-proxy' };
    } catch (e) { return null; }
  }
  async function strHealth(port, token) {
    const url = 'http://127.0.0.1:' + port + '/health';
    let r = null;
    try { r = await strHttpGet(url, { 'X-AMV-Token': token, 'User-Agent': 'AppleMusicVinyl/1.0' }, 2500); } catch (e) { return false; }
    if (!(r && r.status === 200 && r.body && r.body.indexOf('"ok"') >= 0)) return false;
    // /health needs no token, so a foreign/stale proxy on this port would also answer 200.
    // Probe an authenticated endpoint: 403 means the proxy does not know our token -> not ours.
    const j = await strProbePing(port, token);
    if (!j) return false;
    return Number(j.version) === STR_PROXY_VERSION;
  }
  async function strReadInfo() {
    try {
      const rr = await call('file.read', { path: strProxyInfo() });
      return rr && rr.content ? JSON.parse(rr.content) : null;
    } catch (e) { return null; }
  }
  async function strLoadInfo() {
    const j = await strReadInfo();
    if (j && j.port) strProxy.port = Number(j.port) || strProxy.port;
    if (j && j.token) strProxy.token = String(j.token);
    if (j) {
      strProxy.infoPid = Number(j.pid || 0);
      strProxy.infoPort = Number(j.port || 0);
    }
  }
  async function strKillPid(pid) {
    if (!(pid > 0)) return;
    try {
      if (amvIsWindows()) {
        await call('shell.spawn', { executable: 'taskkill', args: ['/PID', String(pid), '/F'], waitForExitMs: 0 });
      } else {
        await call('shell.spawn', { executable: '/bin/sh', args: ['-c', 'kill -TERM "$1" 2>/dev/null || true', 'amvkill', String(pid)], waitForExitMs: 0 });
      }
    } catch (e) {}
  }
  async function strKillStaleProxy(port, token) {
    const j = await strProbePing(port, token);
    if (!j) return;
    if (Number(j.version) === STR_PROXY_VERSION) return;
    const info = await strReadInfo();
    const pid = Number(info && info.pid || 0);
    const iport = Number(info && info.port || 0);
    if (!(pid > 0) || (iport && iport !== port)) return;
    await strKillPid(pid);
    for (let i = 0; i < 10; i++) {
      await new Promise((res) => setTimeout(res, 100));
      if (!(await strProbePing(port, token))) break;
    }
  }
  // Single-flight: concurrent callers (stream open + prefetch + retries) share one
  // in-progress ensure, so they can never spawn several proxy processes at once.
  let strEnsureProxyFlight = null;
  function strEnsureProxy(allowTransfer) {
    const allowed = amvStreamProxyOn() || (allowTransfer === true && amvTransferStreamProxyOn());
    if (!allowed) return Promise.resolve(false);
    if (strEnsureProxyFlight) return strEnsureProxyFlight;
    const flight = strEnsureProxyRun().finally(() => {
      if (strEnsureProxyFlight === flight) strEnsureProxyFlight = null;
    });
    strEnsureProxyFlight = flight;
    return flight;
  }
  async function strEnsureProxyRun() {
    if (strProxy.ready === true) {
      if (strProxy.healthAt && Date.now() - strProxy.healthAt < 1500) return true;
      if (await strHealth(strProxy.port, strProxy.token)) { strProxy.healthAt = Date.now(); return true; }
      strProxy.ready = null;   // proxy died, outdated or was replaced: start again
    }
    // a previous failure is retried after a short cooldown instead of disabling streaming forever
    if (strProxy.ready === false && Date.now() - (strProxy.failedAt || 0) < 15000) return false;
    await strLoadInfo();
    const token = strProxy.token || ('amv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    strProxy.token = token;
    if (!(await strHealth(strProxy.port, token))) {
      await strKillStaleProxy(strProxy.port, token);
    }
    if (await strHealth(strProxy.port, token)) { strProxy.ready = true; strProxy.healthAt = Date.now(); return true; }
    if (strProxy.spawnBusy) {
      for (let i = 0; i < 50; i++) {
        await new Promise((res) => setTimeout(res, 120));
        await strLoadInfo();
        if (await strHealth(strProxy.port, strProxy.token)) { strProxy.ready = true; strProxy.healthAt = Date.now(); return true; }
      }
      return false;
    }
    strProxy.spawnBusy = true;
    try {
      if (!(await strWriteProxyScript())) { strProxy.ready = false; strProxy.failedAt = Date.now(); return false; }
      // Another webview/page may have started a healthy proxy meanwhile: adopt it.
      await strLoadInfo();
      if (await strHealth(strProxy.port, strProxy.token || token)) { strProxy.ready = true; strProxy.healthAt = Date.now(); return true; }
      const py = await pyExecutableAsync();
      const port = Number(STR_PROXY_PORT);
      const spawnArgs = ['-S', strProxyScript(), '--port', String(port), '--token', token, '--idle', '1800', '--info', strProxyInfo()];
      // Detached launch: never wait for the proxy process to exit on the WebView bridge.
      await call('shell.spawn', {
        executable: py,
        args: spawnArgs,
        waitForExitMs: 0,
      });
      for (let i = 0; i < 60; i++) {
        await new Promise((res) => setTimeout(res, 120));
        await strLoadInfo();
        if (await strHealth(strProxy.port, strProxy.token)) { strProxy.ready = true; strProxy.healthAt = Date.now(); return true; }
        if (i % 5 === 4) {
          for (let p = STR_PROXY_PORT; p < STR_PROXY_PORT + 8; p++) {
            if (p !== strProxy.port && await strHealth(p, strProxy.token)) { strProxy.port = p; strProxy.ready = true; strProxy.healthAt = Date.now(); return true; }
          }
        }
      }
      strProxy.ready = false; strProxy.failedAt = Date.now();
      return false;
    } catch (e) {
      strProxy.ready = false; strProxy.failedAt = Date.now();
      return false;
    } finally {
      strProxy.spawnBusy = false;
    }
  }
  async function strRegister(desc, allowTransfer) {
    const allowT = allowTransfer === true || String((desc && desc.sourceType) || '') === 'transfer';
    if (!(await strEnsureProxy(allowT))) return null;
    const port = strProxy.port;
    const token = strProxy.token;
    const id = desc.id || ('reg' + Date.now().toString(36));
    const regPath = bufDir() + '/stream-reg-' + id + '.json';
    try { await call('file.mkdir', { path: bufDir() }); } catch (e) {}
    await call('file.write', { path: regPath, content: JSON.stringify(desc) });
    const url = 'http://127.0.0.1:' + port + '/register?path=' + encodeURIComponent(regPath);
    const r = await strHttpGet(url, { 'X-AMV-Token': token, 'User-Agent': 'AppleMusicVinyl/1.0' }, 4000);
    if (!r || r.status !== 200 || !r.body) return null;
    try {
      const data = JSON.parse(r.body);
      if (!data || !data.ok) return null;
      return data;
    } catch (e) { return null; }
  }
  function strRemember(origUrl, streamUrl, cachePath, meta, skipBuf) {
    if (!streamUrl) return;
    origUrl = String(origUrl || '');
    const sk = strStreamKey(streamUrl);
    if (!strMap.byCache) strMap.byCache = {};
    strMap.byStream[streamUrl] = origUrl;
    if (sk) strMap.byStream['id:' + sk] = origUrl;
    if (cachePath) {
      strMap.byCache[streamUrl] = cachePath;
      if (sk) strMap.byCache['id:' + sk] = cachePath;
    }
    const k = iaKey(origUrl);
    if (k) {
      strMap.byOrig[k] = { streamUrl, cachePath, at: Date.now(), meta: meta || {} };
      if (cachePath && !skipBuf) bufRemember(origUrl, cachePath, meta);
    }
    saveStrMap();
  }
  function strOrigFromPath(p) {
    const s = String(p || '');
    if (!isStrPath(s)) return '';
    if (strMap.byStream[s]) return strMap.byStream[s];
    const sk = strStreamKey(s);
    return (sk && strMap.byStream['id:' + sk]) || '';
  }
  async function strStatus(streamId, allowTransfer) {
    if (!(await strEnsureProxy(allowTransfer))) return null;
    const url = 'http://127.0.0.1:' + strProxy.port + '/status?id=' + encodeURIComponent(streamId);
    const r = await strHttpGet(url, { 'X-AMV-Token': strProxy.token }, 3000);
    if (!r || r.status !== 200 || !r.body) return null;
    try { return JSON.parse(r.body); } catch (e) { return null; }
  }
  async function strCancel(streamId, allowTransfer) {
    if (!(await strEnsureProxy(allowTransfer))) return false;
    const url = 'http://127.0.0.1:' + strProxy.port + '/cancel?id=' + encodeURIComponent(streamId);
    try {
      const r = await strHttpGet(url, { 'X-AMV-Token': strProxy.token }, 3000);
      return !!(r && r.status === 200);
    } catch (e) { return false; }
  }
  let strUiTimer = 0;
  function strStopUiPoll() { if (strUiTimer) { clearInterval(strUiTimer); strUiTimer = 0; } }
  function strPollUi(streamId, reqId, onPct, origUrl) {
    strStopUiPoll();
    strUiTimer = setInterval(async () => {
      if (document.hidden) return;
      if (reqId !== playRequestId && reqId !== dc.playReq) { strStopUiPoll(); return; }
      const st = await strStatus(streamId);
      if (!st || !st.ok) return;
      const pct = st.complete ? 100 : (st.percent || 0);
      if (typeof syncStatusReport === 'function' && origUrl) {
        const total = Number(st.total || 0);
        const loaded = Number(st.buffered || 0);
        syncStatusReport({ url: origUrl, streamId }, {
          state: st.complete ? 'cached' : 'downloading',
          channel: 'stream-proxy',
          loaded,
          total,
          pct,
          localPath: st.complete && st.cachePath ? st.cachePath : '',
        });
      }
      if (onPct) onPct(pct, st.complete);
      if (st.complete) strStopUiPoll();
    }, 400);
  }
  async function strOpenStream(desc, origUrl, meta, reqId) {
    const isTransfer = !!(desc && desc.sourceType === 'transfer');
    if (isTransfer) {
      if (!amvTransferStreamProxyOn()) return null;
      const ext = String((desc && desc.ext) || '').toLowerCase() || bufExtOf(origUrl);
      const cachePath = String(desc.cachePath || '');
      const total = Number(desc.contentLength || desc.size || (meta && meta.size) || 0) || 0;
      const id = 'tr' + bufHash('transfer|' + desc.xh + '|' + desc.handle + '|' + desc.key + '|' + cachePath).slice(0, 14);
      const reg = Object.assign({}, desc, {
        id,
        filename: strSafeName(meta && meta.title, ext),
        cachePath,
        contentLength: total,
      });
      if (cachePath) {
        try {
          if (await bufValidateFile(cachePath, total, false)) return { mode: 'cache', path: cachePath };
        } catch (e) {}
      }
      const res = await strRegister(reg);
      if (!res) return null;
      if (res.cached && res.cachePath) return { mode: 'cache', path: res.cachePath };
      if (!res.streamUrl) return null;
      const mapOrig = 'https://transfer.it/t/' + String(desc.xh || '') + '/' + String(desc.handle || '');
      strRemember(mapOrig, res.streamUrl, cachePath, meta, true);
      const pre = total > 0 ? Math.min(total, 2 * 1024 * 1024) : 2 * 1024 * 1024;
      let ready = false;
      let dead = false;
      let protoErr = false;
      const deadline = Date.now() + 45000;
      while (Date.now() < deadline) {
        const st = await strStatus(res.id, true);
        if (st && st.ok) {
          if (st.error) { dead = true; protoErr = true; break; }
          if (st.complete) { ready = true; break; }
          if (Number(st.buffered || 0) >= pre) { ready = true; break; }
        }
        if (reqId !== playRequestId && reqId !== dc.playReq) { dead = true; break; }
        await new Promise((r) => setTimeout(r, 120));
      }
      if (!ready) {
        if (!protoErr) {
          try { await strCancel(res.id, true); } catch (e) {}
        }
        return null;
      }
      const stt = await strStatus(res.id, true);
      if (stt && stt.ok && stt.complete && cachePath) {
        try {
          if (await bufValidateFile(cachePath, total, false)) return { mode: 'cache', path: cachePath };
        } catch (e) {}
      }
      return { mode: 'stream', url: res.streamUrl, id: res.id, cachePath, transfer: true };
    }
    if (!amvStreamProxyOn()) return null;
    const ext = bufExtOf(origUrl);
    const id = bufHash(origUrl + '|' + (desc.cachePath || '')).slice(0, 16);
    const reg = Object.assign({}, desc, {
      id,
      filename: strSafeName(meta && meta.title, ext),
      cachePath: desc.cachePath || bufCachePathFor(origUrl),
      contentLength: desc.contentLength || desc.size || (meta && meta.size) || 0,
    });
    if (await bufIsReady(origUrl)) {
      return { mode: 'cache', path: bufCachePathFor(origUrl) };
    }
    // A pre-buffer (curl) job for this track writes the same "<cache>.part" file. bufBeginForeground()
    // aborts it asynchronously and the abort deletes the .part file, so wait until that cleanup is
    // done; otherwise the proxy's partial file could be removed underneath the stream.
    try {
      const bk = iaKey(origUrl);
      if (bk) {
        const run = bufRunning.get(bk);
        if (run && typeof bufAbortEntry === 'function') bufAbortEntry(run, { requeue: false });
        const t0 = Date.now();
        while (bufAborting.has(bk) && Date.now() - t0 < 5000) { try { await bufAborting.get(bk); } catch (e) {} }
      }
    } catch (e) {}
    if (await bufIsReady(origUrl)) {
      return { mode: 'cache', path: bufCachePathFor(origUrl) };
    }
    const res = await strRegister(reg);
    if (!res) return null;
    if (res.cached && res.cachePath) return { mode: 'cache', path: res.cachePath };
    if (!res.streamUrl) return null;
    strRemember(origUrl, res.streamUrl, reg.cachePath, meta);
    strPollUi(res.id, reqId, (pct, done) => {
      if (reqId !== playRequestId && reqId !== dc.playReq) return;
      if (typeof aqShowLoading === 'function') {
        if (done) aqShowLoading(T('buf.cached'), 1);
        else aqShowLoading(T('buf.bufferingPct', { pct: pct }), pct / 100);
      }
    }, origUrl);
    return { mode: 'stream', url: res.streamUrl, id: res.id, cachePath: reg.cachePath };
  }
  async function strBuildDescHttp(url, size) {
    return { sourceType: 'http', url, headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)' }, contentLength: size || 0 };
  }
  async function strBuildDescDc(album, item) {
    const cp = item.localPath;
    const size = item.size || 0;
    if (album && album.source === 'transfer') {
      return {
        sourceType: 'transfer',
        xh: album.xh || '',
        handle: item.h || '',
        key: item.key || '',
        ext: item.ext || dcExt(item.name || item.localPath || ''),
        contentLength: size,
        size: size,
        cachePath: cp,
      };
    }
    if (item.gdrive && item.gdrive.mode === 'zip') {
      return {
        sourceType: 'gdrive_zip',
        gdriveId: album.gdriveId,
        resourceKey: album.resourceKey || '',
        archiveSize: album.archiveSize || 0,
        entryOffset: item.gdrive.offset || 0,
        compressedSize: item.gdrive.compSize || 0,
        uncompressedSize: size,
        compressType: item.gdrive.method || 0,
        cachePath: cp,
        contentLength: size,
      };
    }
    if (item.gdrive && item.gdrive.mode === 'file') {
      return {
        sourceType: 'gdrive',
        gdriveId: item.gdrive.id || album.gdriveId,
        resourceKey: item.gdrive.resourceKey != null ? item.gdrive.resourceKey : (album.resourceKey || ''),
        contentLength: size,
        cachePath: cp,
      };
    }
    return {
      sourceType: 'http',
      url: item.key,
      headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)' },
      contentLength: size,
      cachePath: cp,
    };
  }
  async function aqPlayStreamUrl(streamUrl, playIndex) {
    const q = activeArchiveQueue;
    const idx = typeof playIndex === 'number' ? playIndex : (q ? q.index : 0);
    if (q && q.items && q.items.length) {
      const overrides = {};
      overrides[idx] = streamUrl;
      const paths = await aqBuildNowPlayingPaths(q, playRequestId, overrides, idx);
      if (!paths[idx]) paths[idx] = streamUrl;
      return nowPlayingActivate(aqAlbumSig(q), paths, idx);
    }
    return nowPlayingActivate('aq:stream:' + streamUrl, [streamUrl], 0);
  }
  function bufCachePathFor(u) {
    const k = iaKey(u);
    const rec = k && bufMap.byUrl[k];
    if (rec && rec.cachePath) {
      const cp = String(rec.cachePath);
      const dir = String(bufDir() || '');
      if (/%[A-Za-z_]+%/.test(cp) && dir && !/%[A-Za-z_]+%/.test(dir)) {
        return dir.replace(/[/\\]+$/, '') + '/' + bufBase(cp);
      }
      return cp;
    }
    return bufDir() + '/' + bufHash(u) + '.' + bufExtOf(u);
  }
  const bufReady = new Set();     // cache file names verified on disk
  const bufRunning = new Map();   // urlKey -> { url, key, cachePath, gen, aborted, source }
  const bufQueued = [];           // [{ url, key, meta, order, priority }]
  const bufAborting = new Map();  // urlKey -> abort cleanup promise
  let bufGenSeq = 0;
  let bufPriorityKey = '';        // exclusive download target for the playing track
  let bufPriorityUrl = '';
  let bufForegroundReq = null;    // aqPlayIndex request currently starting: background prefetch held
  let bufWindowStale = true;      // album batch plan must refresh after a track switch before FLAC batches resume
  let bufWindowKeys = new Set();  // ui badge window keys ([-5..+5] + current)
  let bufCurrentKey = '';
  let bufAlbum = {
    sig: '', albumKey: '', rows: [], curKey: '', curTrack: '',
    order: [], done: new Set(), failed: new Set(), batch: [], batchId: 0,
  };
  let bufBrowseSeq = 0;
  let bufBrowse = { id: 0, albumKey: '', keys: new Set(), done: new Set(), failed: new Set(), jobs: [] };
  let bufTick = 0;
  let bufOpenedAlbumKey = '';   // last Archive.org album detail opened in the UI
  let bufAlbumViewKey = '';     // album detail currently on screen (empty outside item view)

  function bufNormAlbumKey(v) {
    let s = String(v || '').trim();
    if (!s) return '';
    if (/^ia:/i.test(s)) return 'ia:' + s.slice(3).trim().toLowerCase();
    if (/^(album|playlist|seq):/i.test(s)) return s.toLowerCase();
    if (typeof archiveIdFromUrl === 'function') {
      const aid = archiveIdFromUrl(s);
      if (aid) return 'ia:' + String(aid).toLowerCase();
    }
    if (!/^https?:/i.test(s) && !/[\/\\\s]/.test(s)) return 'ia:' + s.toLowerCase();
    return s.toLowerCase();
  }
  function bufAlbumKeyFromUrl(u) {
    const raw = String(u || '');
    if (!raw) return '';
    let orig = raw;
    try { orig = getOriginalUrl(raw); } catch (e) {}
    let aid = '';
    try { if (typeof archiveIdFromUrl === 'function') aid = archiveIdFromUrl(orig) || archiveIdFromUrl(raw); } catch (e) {}
    if (!aid) {
      try {
        const am = (typeof archiveMetaFor === 'function' ? archiveMetaFor(raw) : null) ||
          (typeof archiveMetaFor === 'function' ? archiveMetaFor(orig) : null);
        if (am && am.identifier) aid = am.identifier;
      } catch (e) {}
    }
    return aid ? bufNormAlbumKey(aid) : '';
  }
  function bufJobAlbumKey(job) {
    if (!job) return '';
    if (job.albumKey) { const k = bufNormAlbumKey(job.albumKey); if (k) return k; }
    if (job.sig) { const k = bufNormAlbumKey(String(job.sig).split('|')[0]); if (k) return k; }
    if (job.targetUrl) { const k = bufAlbumKeyFromUrl(job.targetUrl); if (k) return k; }
    if (job.url) { const k = bufAlbumKeyFromUrl(job.url); if (k) return k; }
    return '';
  }
  function bufPlayingAlbumKey() {
    const active = (typeof state === 'undefined' || state !== 'stopped') ||
      (typeof bufForegroundReq !== 'undefined' && bufForegroundReq !== null);
    if (active && typeof track !== 'undefined' && track) {
      try {
        const raw = String(track.absolutePath || track.path || track.handle || '');
        let k = bufAlbumKeyFromUrl(raw);
        if (!k && track.identifier) k = bufNormAlbumKey(track.identifier);
        if (k) return k;
      } catch (e) {}
    }
    try {
      if (typeof upg !== 'undefined' && upg) {
        const k = bufAlbumKeyFromUrl(upg.targetUrl || upg.lowUrl || '');
        if (k) return k;
      }
    } catch (e) {}
    if (active) {
      try {
        if (typeof activeArchiveQueue !== 'undefined' && activeArchiveQueue && Array.isArray(activeArchiveQueue.items)) {
          const it = activeArchiveQueue.items[activeArchiveQueue.index];
          if (it) {
            const k = bufAlbumKeyFromUrl(it.url || '') || (it.identifier ? bufNormAlbumKey(it.identifier) : '');
            if (k) return k;
          }
        }
      } catch (e) {}
    }
    if (typeof bufAlbum !== 'undefined' && bufAlbum && bufAlbum.albumKey) {
      const k = bufNormAlbumKey(bufAlbum.albumKey);
      if (k) return k;
    }
    if (typeof bufPriorityKey !== 'undefined' && bufPriorityKey) {
      const k = bufAlbumKeyFromUrl(bufPriorityKey);
      if (k) return k;
    }
    return '';
  }
  function bufPlayingProtectedKeys() {
    const set = new Set();
    const addUrl = (u) => {
      const s = String(u || '');
      if (!s) return;
      let orig = s;
      try { orig = getOriginalUrl(s); } catch (e) {}
      try { const k = iaKey(orig) || iaKey(s); if (k) set.add(k); } catch (e) {}
      try {
        const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(orig) : null;
        if (plan) {
          if (plan.target && plan.target.url) { const tk = iaKey(plan.target.url); if (tk) set.add(tk); }
          if (plan.low && plan.low.url) { const lk = iaKey(plan.low.url); if (lk) set.add(lk); }
          if (Array.isArray(plan.list)) for (const v of plan.list) { const vk = iaKey(v && v.url); if (vk) set.add(vk); }
        }
      } catch (e) {}
      try {
        const list = typeof iaVariantsOf === 'function' ? iaVariantsOf(orig) : null;
        if (list) for (const v of list) { const vk = iaKey(v && v.url); if (vk) set.add(vk); }
      } catch (e) {}
    };
    const active = (typeof state === 'undefined' || state !== 'stopped') ||
      (typeof bufForegroundReq !== 'undefined' && bufForegroundReq !== null);
    if (active && typeof track !== 'undefined' && track) {
      addUrl(String(track.absolutePath || track.path || track.handle || ''));
    }
    if (typeof bufPriorityKey !== 'undefined' && bufPriorityKey) set.add(bufPriorityKey);
    if (typeof bufPriorityUrl !== 'undefined' && bufPriorityUrl) addUrl(bufPriorityUrl);
    try {
      if (typeof upg !== 'undefined' && upg) {
        if (upg.targetUrl) addUrl(upg.targetUrl);
        if (upg.lowUrl) addUrl(upg.lowUrl);
      }
    } catch (e) {}
    if (active) {
      try {
        if (typeof activeArchiveQueue !== 'undefined' && activeArchiveQueue && Array.isArray(activeArchiveQueue.items)) {
          const it = activeArchiveQueue.items[activeArchiveQueue.index];
          if (it && it.url && !it.local) addUrl(it.url);
        }
      } catch (e) {}
    }
    return set;
  }
  function bufCancelOtherAlbumDownloads(newKey) {
    const keep = bufPlayingProtectedKeys();
    let releasePriority = false;
    for (const [k, entry] of [...bufRunning.entries()]) {
      if (!entry) continue;
      const ek = entry.key || k;
      if (keep.has(k) || keep.has(ek)) continue;
      const ak = bufJobAlbumKey(entry.job) || bufAlbumKeyFromUrl(entry.url);
      if (newKey && ak && ak === newKey) continue;
      if (typeof bufPriorityKey !== 'undefined' && bufPriorityKey && bufPriorityKey === ek) releasePriority = true;
      if (entry.jobRec) {
        try { if (typeof aqJobs !== 'undefined' && aqJobs.get(ek) === entry.jobRec) aqJobs.delete(ek); } catch (e) {}
      }
      bufAbortEntry(entry, { requeue: false });
      try { if (typeof aqMarkRow === 'function' && entry.url) aqMarkRow(entry.url, false); } catch (e) {}
    }
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const job = bufQueued[i];
      if (!job) { bufQueued.splice(i, 1); continue; }
      if (keep.has(job.key)) continue;
      const ak = bufJobAlbumKey(job);
      if (newKey && ak && ak === newKey) continue;
      if (typeof bufPriorityKey !== 'undefined' && bufPriorityKey && bufPriorityKey === job.key) releasePriority = true;
      bufQueued.splice(i, 1);
      if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(job.key, job); } catch (e) {} }
    }
    if (releasePriority) { try { bufReleasePriority(''); } catch (e) {} }
    const planKey = bufAlbum.albumKey ? bufNormAlbumKey(bufAlbum.albumKey) : (bufAlbum.sig ? bufNormAlbumKey(String(bufAlbum.sig).split('|')[0]) : '');
    const hasPlan = !!(bufAlbum.sig || (bufAlbum.rows && bufAlbum.rows.length) || (bufAlbum.order && bufAlbum.order.length) || (bufAlbum.batch && bufAlbum.batch.length) || bufAlbum.albumKey);
    if (hasPlan && planKey !== newKey) {
      bufAlbum = { sig: '', albumKey: '', rows: [], curKey: '', curTrack: '', order: [], done: new Set(), failed: new Set(), batch: [], batchId: bufAlbum.batchId + 1 };
    }
    const browseKey = bufBrowse && bufBrowse.albumKey ? bufNormAlbumKey(bufBrowse.albumKey) : '';
    if ((bufBrowse && (bufBrowse.id || browseKey)) && browseKey !== newKey) {
      bufBrowse = { id: 0, albumKey: '', keys: new Set(), done: new Set(), failed: new Set(), jobs: [] };
    }
    for (const k of [...bufProgress.keys()]) {
      if (keep.has(k)) continue;
      if (!bufRunning.has(k)) bufProgress.delete(k);
    }
    try {
      if (typeof document !== 'undefined') {
        for (const el of document.querySelectorAll('.aqLoading')) {
          const u = el._bufUrl || '';
          if (u && typeof iaKey === 'function' && keep.has(iaKey(u))) continue;
          el.classList.remove('aqLoading');
        }
      }
    } catch (e) {}
    bufPaintIndicators();
    bufPump();
  }
  function bufOpenAlbum(idKey) {
    const newKey = bufNormAlbumKey(idKey);
    if (!newKey) return false;
    const prevOpen = bufOpenedAlbumKey || (bufBrowse && bufBrowse.albumKey ? bufNormAlbumKey(bufBrowse.albumKey) : '');
    const playingKey = bufPlayingAlbumKey();
    bufAlbumViewKey = newKey;
    if (prevOpen && newKey === prevOpen) return false;
    if (!prevOpen && playingKey && newKey === playingKey) return false;
    bufOpenedAlbumKey = newKey;
    bufCancelOtherAlbumDownloads(newKey);
    if (playingKey && playingKey === newKey && typeof scheduleBufWindow === 'function') scheduleBufWindow(300);
    return true;
  }
  function bufAlbumViewLeave() { bufAlbumViewKey = ''; }

  // ---- NB-65: corrupted-file guard -------------------------------------------------------
  // A cache file is only "ready" when it is a complete download with valid audio magic bytes.
  // Old broken files (HTML quota/error pages, partial proxy chunks stored as .flac, MP3 bytes
  // under a .flac name, truncated downloads) are rejected and deleted automatically.
  // argv: <file> [expectedSize] [resultFile]; prints ok | bad-<reason> | missing
  const BUF_VALIDATE_PY = [
    'import sys, os',
    'p = sys.argv[1]',
    'res = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else ""',
    'exp = 0',
    'try:',
    '    exp = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] else 0',
    'except Exception:',
    '    exp = 0',
    'def done(msg):',
    '    if res:',
    '        try:',
    '            w = open(res, "w")',
    '            w.write(msg)',
    '            w.close()',
    '        except Exception:',
    '            pass',
    '    sys.stdout.write(msg)',
    'try:',
    '    sz = os.path.getsize(p)',
    '    f = open(p, "rb")',
    '    b = f.read(512)',
    '    try:',
    '        f.seek(0x8001)',
    '        iso_magic = f.read(5)',
    '        iso_ok = (iso_magic == b"CD001") if sz >= 0x8006 else True',
    '    except Exception:',
    '        iso_ok = True',
    '    f.close()',
    'except Exception:',
    '    done("missing")',
    '    sys.exit(0)',
    'def verdict():',
    '    if sz < 4096:',
    '        return "bad-small"',
    '    if exp > 0 and sz != exp:',
    '        return "bad-size"',
    '    try:',
    '        want = int(open(p + ".len", "r").read().strip() or "0")',
    '    except Exception:',
    '        want = 0',
    '    if want > 0 and sz != want:',
    '        return "bad-truncated"',
    '    h = b',
    '    if h[:3] == b"\\xef\\xbb\\xbf":',
    '        h = h[3:]',
    '    h = h.lstrip()',
    '    if h[:1] in (b"<", b"{", b"["):',
    '        return "bad-html"',
    '    if b"<html" in b.lower() or b"<!doctype" in b.lower():',
    '        return "bad-html"',
    '    ext = os.path.splitext(p)[1].lower().lstrip(".")',
    '    def mp3(x):',
    '        if x[:3] == b"ID3":',
    '            return True',
    '        return len(x) >= 2 and x[0] == 0xFF and (x[1] & 0xE0) == 0xE0 and (x[1] & 0x06) != 0',
    '    def flac(x):',
    '        return x[:4] == b"fLaC"',
    '    def wav(x):',
    '        return x[:4] in (b"RIFF", b"RF64") and x[8:12] == b"WAVE"',
    '    def ogg(x):',
    '        return x[:4] == b"OggS"',
    '    def mp4(x):',
    '        return len(x) >= 8 and x[4:8] == b"ftyp"',
    '    def aac(x):',
    '        return len(x) >= 2 and x[0] == 0xFF and (x[1] & 0xF6) == 0xF0',
    '    def aiff(x):',
    '        return x[:4] == b"FORM" and x[8:12] in (b"AIFF", b"AIFC")',
    '    def ape(x):',
    '        return x[:4] in (b"MAC ", b"wvpk")',
    '    def dsf(x):',
    '        return x[:4] == b"DSD "',
    '    def dff(x):',
    '        return x[:4] == b"FRM8" and x[12:16] == b"DSD "',
    '    if ext == "flac":',
    '        ok = flac(b)',
    '    elif ext in ("wav", "wave"):',
    '        ok = wav(b)',
    '    elif ext == "mp3":',
    '        ok = mp3(b)',
    '    elif ext in ("ogg", "oga", "opus"):',
    '        ok = ogg(b)',
    '    elif ext in ("m4a", "mp4"):',
    '        ok = mp4(b)',
    '    elif ext == "aac":',
    '        ok = aac(b) or mp3(b)',
    '    elif ext in ("aif", "aiff"):',
    '        ok = aiff(b)',
    '    elif ext == "dsf":',
    '        ok = dsf(b)',
    '    elif ext == "dff":',
    '        ok = dff(b)',
    '    elif ext == "dsd":',
    '        ok = True',
    '    elif ext == "iso":',
    '        ok = iso_ok',
    '    else:',
    '        ok = flac(b) or wav(b) or mp3(b) or ogg(b) or mp4(b) or aac(b) or aiff(b) or ape(b) or dsf(b) or dff(b)',
    '    return "ok" if ok else "bad-magic"',
    'done(verdict())',
  ].join('\n');
  const BUF_MIN_AUDIO_BYTES = 4096;
  const bufValidCache = new Map();   // norm path -> { size, modified, ok }
  // true = valid audio; false = missing/corrupt (corrupt files are deleted when deleteBad)
  async function bufValidateFile(path, expectedSize, deleteBad) {
    const p = bufNormPath(path);
    if (!p) return false;
    let gi = null;
    try { gi = await call('file.getInfo', { path: p }); } catch (e) { gi = null; }
    if (!(gi && gi.exists && gi.isFile !== false)) { bufValidCache.delete(p); return false; }
    const size = Number(gi.size) || 0;
    const modified = Number(gi.modified) || 0;
    const exp = Number(expectedSize) > 0 ? Math.floor(Number(expectedSize)) : 0;
    const hit = bufValidCache.get(p);
    if (!exp && hit && hit.size === size && hit.modified === modified) return hit.ok;
    let ok = null;
    if (size < BUF_MIN_AUDIO_BYTES) ok = false;
    else {
      const res = p + '.chk';
      let spawnDiag = false;
      try {
        const py = await pyExecutableAsync();
        await call('shell.spawn', { executable: py, args: ['-S', '-c', BUF_VALIDATE_PY, p, exp ? String(exp) : '', res], waitForExitMs: 0 })
          .then((sp) => { if (!sp) spawnDiag = true; }, () => { spawnDiag = true; });
      } catch (e) { spawnDiag = true; }
      let txt = '';
      const deadline = Date.now() + 8000;
      // Poll the verdict file asynchronously; the validator runs detached (waitForExitMs: 0).
      while (Date.now() < deadline) {
        try {
          const rr = await call('file.read', { path: res });
          if (rr && typeof rr.content === 'string' && rr.content.trim()) { txt = rr.content.trim(); break; }
        } catch (e) {}
        if (spawnDiag) break;
        await new Promise((r) => setTimeout(r, 60));
      }
      if (spawnDiag && !txt) {
        try {
          const rr = await call('file.read', { path: res });
          if (rr && typeof rr.content === 'string') txt = rr.content.trim();
        } catch (e) {}
      }
      try { await call('file.delete', { path: res, moveToTrash: false }); } catch (e) {}
      if (txt === 'ok') ok = true;
      else if (txt.indexOf('bad') === 0 || txt === 'missing') ok = false;
      else ok = null;   // validator could not run: not ready, but do not delete
    }
    if (ok === false && deleteBad !== false) {
      try { await call('file.delete', { path: p, moveToTrash: false }); } catch (e) {}
      try { await call('file.delete', { path: p + '.len', moveToTrash: false }); } catch (e) {}
      bufReady.delete(bufBase(p));
      bufValidCache.delete(p);
      return false;
    }
    if (ok !== null && !exp) bufValidCache.set(p, { size, modified, ok });
    return ok === true;
  }
  // Existing cache file is complete + valid audio (corrupt files are deleted).
  async function bufFileOk(path) {
    return (await bufValidateFile(path, 0, true)) === true;
  }
  async function bufIsReady(url) {
    if (!amvCacheOn()) return false;
    if (!isRemotePath(url) || isBufPath(url)) return false;
    const cp = bufCachePathFor(url);
    const ok = await bufFileOk(cp);
    const name = bufBase(cp);
    if (ok) bufReady.add(name); else bufReady.delete(name);
    return ok;
  }

  function bufRemember(url, cachePath, meta) {
    const k = iaKey(url);
    if (!k) return;
    const name = bufBase(cachePath);
    bufMap.byCache[name] = url;
    const prev = bufMap.byUrl[k] || {};
    bufMap.byUrl[k] = Object.assign({}, prev, meta || {}, { cachePath: bufDir() + '/' + name, cachedAt: Date.now() });
    saveBufMap();
    // make sure Archive.org metadata exists for display when playing the cached file
    if (!archiveMetaByUrl[k] && meta && (meta.title || meta.identifier)) {
      archiveMetaByUrl[k] = { title: meta.title || '', artist: meta.artist || '', album: meta.album || '', year: '', coverUrl: meta.coverUrl || (meta.identifier ? iaThumbUrl(meta.identifier) : ''), identifier: meta.identifier || '', format: meta.format || '', at: Date.now() };
      saveArchiveMeta();
    }
    iaTagEnrichFromBuffer(url, cachePath, meta);
    if (typeof localMatchRecordCacheDownload === 'function') {
      try { Promise.resolve(localMatchRecordCacheDownload(url, cachePath, meta)).catch(() => {}); } catch (e) {}
    }
  }

  // NB-65: download into a per-job ".part", verify curl success + HTTP 2xx + Content-Length + audio magic bytes,
  // and only then atomically rename to the final cache name. Invalid existing files are replaced.
  const BUF_SCRIPT = String.raw`
vld="$6"
dir="$1"; name="$2"; url="$3"; tok="$4"; exp="$5"
mkdir -p "$dir" || exit 0
out="$dir/$name"; part="$dir/$name.part"; pidf="$dir/$name.pid"; abf="$dir/$name.abort"; hdr="$dir/$name.$tok.hdr"
aborted() { [ -f "$abf" ] && grep -Eq "(^|:)$tok(:pause)?$" "$abf" 2>/dev/null; }
paused() { [ -f "$abf" ] && grep -qx "$tok:pause" "$abf" 2>/dev/null; }
PY=/usr/bin/python3; [ -x "$PY" ] || PY=$(command -v python3 2>/dev/null || command -v python 2>/dev/null || true)
# 0 = valid audio, 1 = invalid, 2 = validator unavailable
check() {
  [ -n "$PY" ] || return 2
  r=$("$PY" -S -c "$vld" "$1" "$2" 2>/dev/null)
  case "$r" in ok) return 0;; bad*|missing) return 1;; esac
  return 2
}
if [ -s "$out" ]; then
  check "$out" ""
  case $? in 0) exit 0;; 1) rm -f "$out" "$out.len";; *) exit 0;; esac
fi
if aborted; then exit 0; fi
rm -f "$part" "$hdr"
CURL=/usr/bin/curl; [ -x "$CURL" ] || CURL=curl
"$CURL" -fL --silent --show-error --retry 1 --retry-delay 2 --connect-timeout 15 --speed-limit 1024 --speed-time 30 -A "AppleMusicVinyl/1.0 (foobar2000)" -D "$hdr" -o "$part" -w "%{http_code}" "$url" > "$hdr.code" 2>/dev/null &
cpid=$!
echo "$tok $cpid" > "$pidf"
if aborted; then kill "$cpid" 2>/dev/null; fi
wait "$cpid"
code=$?
rm -f "$pidf"
http=$(tr -dc "0-9" < "$hdr.code" 2>/dev/null)
rm -f "$hdr.code"
ok=1
if aborted; then ok=0; fi
case "$http" in 2??) ;; *) ok=0;; esac
# Content-Length of the final response (after redirects), ignored when the body is encoded
clen=""
if [ -f "$hdr" ]; then
  clen=$(tr -d '\r' < "$hdr" | awk 'tolower($1) == "content-length:" { v = $2 } tolower($1) == "content-encoding:" || tolower($1) == "transfer-encoding:" { enc = 1 } /^HTTP\// { v = ""; enc = 0 } END { if (!enc) print v }')
fi
rm -f "$hdr"
sz=0; [ -f "$part" ] && sz=$(wc -c < "$part" | tr -d ' \t')
case "$clen" in ""|*[!0-9]*) clen="";; esac
if [ -n "$clen" ] && [ "$clen" -gt 0 ] && [ "$sz" != "$clen" ]; then ok=0; fi
case "$exp" in ""|*[!0-9]*) exp="";; esac
if [ -n "$exp" ] && [ "$exp" -gt 0 ] && [ -z "$clen" ] && [ "$sz" != "$exp" ]; then ok=0; fi
if [ "$code" -eq 0 ] && [ "$ok" -eq 1 ]; then
  check "$part" ""
  [ $? -eq 0 ] || ok=0
else
  ok=0
fi
if [ "$ok" -eq 1 ] && ! aborted && ! paused; then
  if [ -n "$clen" ] && [ "$clen" -gt 0 ]; then echo "$clen" > "$out.len.tmp" && mv -f "$out.len.tmp" "$out.len"; else rm -f "$out.len"; fi
  mv -f "$part" "$out"
else
  if ! paused; then rm -f "$part"; fi
fi
exit 0
`;
  const BUF_KILL_SCRIPT = [
    'dir="$1"; name="$2"; tok="$3"; keep="$4"',
    'out="$dir/$name"; part="$dir/$name.part"; pidf="$dir/$name.pid"; abf="$dir/$name.abort"',
    'if [ -s "$out" ]; then exit 0; fi',
    'if [ "$keep" = "1" ]; then echo "$tok:pause" >> "$abf"; else echo "$tok" >> "$abf"; fi',
    'i=0; while [ ! -f "$pidf" ] && [ "$i" -lt 20 ]; do sleep 0.05; i=$((i+1)); done',
    'if [ -f "$pidf" ]; then',
    '  ptok=""; pid=""',
    '  read -r ptok pid < "$pidf" 2>/dev/null || true',
    '  if [ "$ptok" = "$tok" ] && [ -n "$pid" ]; then',
    '    cmd=$(ps -p "$pid" -o comm= 2>/dev/null)',
    '    case "$cmd" in *curl*) kill "$pid" 2>/dev/null;; esac',
    '  fi',
    'fi',
    'if [ "$keep" != "1" ]; then rm -f "$part"; fi',
    'rm -f "$pidf"',
  ].join('\n');

  function bufIsLive(entry) {
    return !!(entry && !entry.aborted && bufRunning.get(entry.key) === entry && entry.gen > 0);
  }

  function bufTokenFor(gen) {
    return 'j' + gen + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 0x100000).toString(36);
  }

  async function bufKillFiles(entry, opts) {
    const cp = entry.cachePath || bufCachePathFor(entry.url);
    const name = bufBase(cp);
    const keepPart = !!(opts && opts.keepPart);
    const pidPath = bufDir() + '/' + name + '.pid';
    try {
      await call('shell.spawn', { executable: '/bin/sh', args: ['-c', BUF_KILL_SCRIPT, 'amvkill', bufDir(), name, entry.token || '', keepPart ? '1' : ''], waitForExitMs: 0 });
    } catch (e) {}
    // Wait asynchronously (max ~1.5s) for the kill helper to finish its pid cleanup.
    const killDeadline = Date.now() + 1500;
    while (Date.now() < killDeadline) {
      try {
        const fi = await call('file.getInfo', { path: pidPath });
        if (!fi || fi.exists === false) break;
      } catch (e) { break; }
      await new Promise((r) => setTimeout(r, 50));
    }
    // safety net: never leave a partial file behind, never touch a completed file
    if (!keepPart) {
      try { await call('file.delete', { path: bufDir() + '/' + name + '.part', moveToTrash: false }); } catch (e) {}
    }
    try { await call('file.delete', { path: pidPath, moveToTrash: false }); } catch (e) {}
  }

  function bufJobStillValid(job, keepKeys) {
    if (!job || !job.key || !job.url) return false;
    const keep = keepKeys || bufPlayingProtectedKeys();
    if (keep.has(job.key)) return true;
    if (job.lane === 'flac') {
      return !!(bufAlbum.sig && job.sig === bufAlbum.sig &&
        bufAlbum.batch.some((m) => m.key === job.key) &&
        !bufAlbum.done.has(job.key) && !bufAlbum.failed.has(job.key));
    }
    if (job.lane === 'browse') {
      return !!(bufBrowse.id && job.browseId === bufBrowse.id &&
        bufBrowse.keys.has(job.key) &&
        !bufBrowse.done.has(job.key) && !bufBrowse.failed.has(job.key));
    }
    if (job.lane === 'priority') return job.key === bufPriorityKey;
    // legacy window prefetch (kept for compatibility)
    return bufWindowKeys.has(job.key);
  }

  function bufRequeueJob(job) {
    if (!job || !job.key || !job.url || bufRunning.has(job.key)) return;
    if (bufQueued.some((q) => q.key === job.key && q.lane === job.lane)) return;
    if (!bufJobStillValid(job)) return;
    const copy = {
      url: job.url, key: job.key, meta: job.meta, order: job.order,
      lane: job.lane || 'legacy', sig: job.sig, browseId: job.browseId, albumKey: job.albumKey,
      targetUrl: job.targetUrl, priority: job.lane === 'priority' || job.priority,
    };
    if (copy.lane === 'priority' || copy.priority) { bufQueued.unshift(copy); return; }
    if (typeof copy.order === 'number') {
      let insertAt = bufQueued.length;
      for (let i = 0; i < bufQueued.length; i++) {
        const q = bufQueued[i];
        if ((q.lane || 'legacy') === copy.lane && typeof q.order === 'number' && q.order > copy.order) { insertAt = i; break; }
      }
      bufQueued.splice(insertAt, 0, copy);
      return;
    }
    bufQueued.push(copy);
  }

  function bufAbortEntry(entry, opts) {
    if (!entry || entry.aborted) return;
    entry.aborted = true;
    if (entry.jobRec) entry.jobRec.aborted = true;
    if (bufRunning.get(entry.key) === entry) bufRunning.delete(entry.key);
    bufProgress.delete(entry.key);
    const keepPart = !!(opts && opts.keepPart);
    const p = (async () => {
      if (entry.spawnPromise) { try { await entry.spawnPromise; } catch (e) {} }
      await bufKillFiles(entry, { keepPart });
    })().finally(() => { if (bufAborting.get(entry.key) === p) bufAborting.delete(entry.key); });
    bufAborting.set(entry.key, p);
    entry.abortPromise = p;
    if (opts && opts.requeue) {
      bufRequeueJob(entry.job);
      if (entry.job && entry.source !== 'foreground' && entry.job.lane !== 'foreground' && typeof dlMgrRegisterBufQueued === 'function') {
        try { dlMgrRegisterBufQueued(entry.job); } catch (e) {}
      }
    } else if (entry.job && entry.source !== 'foreground' && entry.job.lane !== 'priority' && entry.job.lane !== 'foreground') {
      if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(entry.key, entry.job); } catch (e) {} }
    }
    bufPaintIndicators();
  }

  // NB-108: pause keeps the partial .part file (resume re-enqueues cleanly).
  function bufPauseEntry(entry) {
    if (!entry || entry.aborted) return;
    entry.aborted = true;
    if (entry.jobRec) entry.jobRec.paused = true;
    if (bufRunning.get(entry.key) === entry) bufRunning.delete(entry.key);
    bufProgress.delete(entry.key);
    if (bufPriorityKey === entry.key) bufReleasePriority(entry.key);
    const p = (async () => {
      if (entry.spawnPromise) { try { await entry.spawnPromise; } catch (e) {} }
      await bufKillFiles(entry, { keepPart: true });
    })().finally(() => { if (bufAborting.get(entry.key) === p) bufAborting.delete(entry.key); });
    bufAborting.set(entry.key, p);
    entry.abortPromise = p;
    bufPaintIndicators();
  }

  function bufFindAqRec(key) {
    try {
      if (typeof aqJobs === 'undefined' || !aqJobs || !aqJobs.get) return null;
      const hit = aqJobs.get(key);
      if (hit && typeof hit === 'object') return hit;
      for (const [ak, rec] of aqJobs.entries()) {
        if (ak === key || (rec && rec.key === key)) return rec;
      }
    } catch (e) {}
    return null;
  }

  function bufPauseByKey(key) {
    const k = String(key || '');
    if (!k) return false;
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (q && (q.key === k || (typeof iaKey === 'function' && iaKey(q.url) === k))) bufQueued.splice(i, 1);
    }
    const rec = bufFindAqRec(k);
    if (rec) {
      rec.paused = true;
      if (typeof dlSchedCancelWait === 'function') dlSchedCancelWait('buf:' + (rec.key || k));
      if (rec.entry) {
        if (bufRunning.get(rec.entry.key) === rec.entry) bufPauseEntry(rec.entry);
        else rec.entry.aborted = true;
      }
      if (rec.key && rec.key !== k) {
        for (const [ek, entry] of [...bufRunning.entries()]) {
          if (entry && entry.jobRec === rec) bufPauseEntry(entry);
        }
      }
      if (typeof rec.wake === 'function') { try { rec.wake(); } catch (e) {} }
    }
    for (const [ek, entry] of [...bufRunning.entries()]) {
      if (!entry || (ek !== k && entry.key !== k)) continue;
      if (rec && entry.jobRec === rec) continue;
      bufPauseEntry(entry);
    }
    if (bufPriorityKey === k) bufReleasePriority(k);
    bufPump();
    bufPaintIndicators();
    return true;
  }

  function bufCancelByKey(key) {
    const k = String(key || '');
    if (!k) return false;
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (q && (q.key === k || (typeof iaKey === 'function' && iaKey(q.url) === k))) bufQueued.splice(i, 1);
    }
    const rec = bufFindAqRec(k);
    if (rec) {
      rec.aborted = true;
      rec.paused = false;
      if (typeof dlSchedCancelWait === 'function') dlSchedCancelWait('buf:' + (rec.key || k));
      if (rec.entry) {
        rec.entry._dmCancelled = true;
        if (bufRunning.get(rec.entry.key) === rec.entry) bufAbortEntry(rec.entry, { requeue: false });
        else rec.entry.aborted = true;
      }
      if (typeof rec.wake === 'function') { try { rec.wake(); } catch (e) {} }
    }
    for (const [ek, entry] of [...bufRunning.entries()]) {
      if (!entry || (ek !== k && entry.key !== k)) continue;
      if (rec && entry.jobRec === rec) continue;
      entry._dmCancelled = true;
      bufAbortEntry(entry, { requeue: false });
    }
    if (bufPriorityKey === k) bufReleasePriority(k);
    bufPump();
    bufPaintIndicators();
    return true;
  }

  function bufResumeByKey(key, jobHint) {
    const k = String(key || '');
    if (!k) return false;
    const rec = bufFindAqRec(k);
    if (rec) {
      rec.paused = false;
      if (rec.entry && typeof bufIsLive === 'function' && bufIsLive(rec.entry)) return true;
      if (typeof rec.wake === 'function') { try { rec.wake(); } catch (e) {} }
      return true;
    }
    const copy = jobHint && typeof jobHint === 'object' ? Object.assign({}, jobHint) : null;
    if (copy && copy.url) {
      copy.key = k;
      if (!bufRunning.has(k)) bufEnqueueJob(copy);
      else bufPump();
      return true;
    }
    try {
      if (typeof bufAlbum !== 'undefined' && bufAlbum && Array.isArray(bufAlbum.order)) {
        const hit = bufAlbum.order.find((j) => j && j.key === k);
        if (hit) { bufEnqueueJob(Object.assign({}, hit, { sig: bufAlbum.sig, albumKey: bufAlbum.albumKey, lane: 'flac' })); return true; }
      }
      if (typeof bufBrowse !== 'undefined' && bufBrowse && Array.isArray(bufBrowse.jobs)) {
        const hit = bufBrowse.jobs.find((j) => j && j.key === k);
        if (hit) { bufEnqueueJob(Object.assign({}, hit, { browseId: bufBrowse.id })); return true; }
      }
    } catch (e) {}
    return false;
  }

  function bufAbort(keyOrEntry, opts) {
    if (keyOrEntry && typeof keyOrEntry === 'object') {
      if (opts && opts.keepPart) { bufPauseEntry(keyOrEntry); return; }
      bufAbortEntry(keyOrEntry, opts);
      return;
    }
    if (opts && opts.keepPart) bufPauseByKey(keyOrEntry);
    else bufCancelByKey(keyOrEntry);
  }

  function bufAbortOthers(keepKey, opts) {
    const requeueBg = !(opts && opts.requeue === false);
    const includeForeground = !!(opts && opts.includeForeground);
    for (const [k, entry] of [...bufRunning.entries()]) {
      if (keepKey && k === keepKey) continue;
      // Never kill an active foreground aqDownload (playback/playlist) just to make room:
      // priority jobs only need to be ahead of the waiting queue (and preempt background prefetch).
      if (!includeForeground && entry && (entry.source === 'foreground' || entry.jobRec)) continue;
      const job = entry.job;
      const canRequeue = requeueBg && !!(job && (job.lane === 'flac' || job.lane === 'browse'));
      bufAbortEntry(entry, { requeue: canRequeue });
    }
  }

  function bufCancelLane(lane, requeue) {
    for (const [k, entry] of [...bufRunning.entries()]) {
      if (entry.job && entry.job.lane === lane) bufAbortEntry(entry, { requeue: !!requeue });
    }
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (q && q.lane === lane) {
        bufQueued.splice(i, 1);
        if (!requeue && typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
      }
    }
  }

  function bufReleasePriority(key) {
    if (key && bufPriorityKey && bufPriorityKey !== key) return false;
    const k = bufPriorityKey;
    bufPriorityKey = '';
    bufPriorityUrl = '';
    if (k) upgPriority.delete(k);
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (!q || !q.priority) continue;
      bufQueued.splice(i, 1);
      if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
    }
    if (k && typeof dlSchedCancelWait === 'function') { try { dlSchedCancelWait('buf:' + k); } catch (e) {} }
    return true;
  }

  function bufSetPriority(url) {
    const k = iaKey(url);
    if (!k) return;
    const aqRec = bufFindAqRec(k);
    if (aqRec && !aqRec.aborted) {
      // The track is already queued/downloading through aqDownload (playlist/playback):
      // boost that existing job instead of spawning a second competing worker for the same file.
      aqRec.priority = true;
      if (aqRec.reqId === null || aqRec.reqId === undefined) aqRec.reqId = playRequestId;
      if (typeof dlSchedBoostPriority === 'function') { try { dlSchedBoostPriority('buf:' + k); } catch (e) {} }
      bufPump();
      return;
    }
    bufPriorityKey = k;
    bufPriorityUrl = url;
    upgPriority.clear();
    upgPriority.add(k);
    if (bufRunning.has(k)) {
      const e = bufRunning.get(k);
      if (e && e.source !== 'priority') { e.source = 'priority'; if (e.job && e.job.lane !== 'priority') e.job = Object.assign({}, e.job, { lane: 'priority' }); }
    }
    bufAbortOthers(k);
    for (let i = bufQueued.length - 1; i >= 0; i--) if (bufQueued[i].key === k || bufQueued[i].priority) bufQueued.splice(i, 1);
    if (bufAlbum.sig && bufAlbum.batch && bufAlbum.batch.some((m) => m.key === k)) {
      bufAlbum.batch = bufAlbum.batch.filter((m) => m.key !== k);
    }
    if (!bufRunning.has(k) && !bufStarting.has(k)) {
      const pj = { url, key: k, meta: bufMetaForUrl(url), priority: true, lane: 'priority', albumKey: bufAlbumKeyFromUrl(url) };
      bufQueued.unshift(pj);
      if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(pj); } catch (e) {} }
    }
    if (typeof dlSchedBoostPriority === 'function') { try { dlSchedBoostPriority('buf:' + k); } catch (e) {} }
    bufPump();
  }

  function bufTrackSwitchPreempt() {
    bufWindowStale = true;
    bufReleasePriority('');
    for (let i = bufQueued.length - 1; i >= 0; i--) if (bufQueued[i].priority) bufQueued.splice(i, 1);
    bufAbortOthers('');
    bufPaintIndicators();
  }

  async function bufOnTrackChanged(newPath) {
    if (!newPath) return;
    // NB-65: a track that started outside aqPlayIndex (playlist auto-advance, double click on a row)
    // on a lighter variant still gets the background HQ upgrade + hot-swap.
    if (!amvStreamProxyOn() && amvUpgradeOn()) {
      try {
        const nu = getOriginalUrl(newPath);
        if (isRemotePath(nu) && !(upg && upg.targetUrl && iaSameTrackGroup(nu, upg))) {
          const pl = typeof iaQualityPlan === 'function' ? iaQualityPlan(nu) : null;
          if (pl && pl.target && pl.low && iaKey(nu) !== iaKey(pl.target.url)) {
            upg = { targetUrl: pl.target.url, lowUrl: nu, state: 'waiting', at: Date.now() };
            paintUpgBadge();
          } else if (upg && upg.state === 'waiting' && pl && pl.target && iaKey(nu) === iaKey(pl.target.url) && isBufPath(newPath)) {
            upg = null; paintUpgBadge();
          }
        }
      } catch (e) {}
    }
    const newUrl = getOriginalUrl(newPath);
    if (!isRemotePath(newUrl)) { bufTrackSwitchPreempt(); return; }
    // the upgrade flow already owns the priority job for this track (also ignore low -> FLAC handoff)
    if (upg && upg.targetUrl) {
      let same = false;
      try { same = iaSameTrackGroup(newUrl, upg); } catch (e) { same = false; }
      if (same) {
        // make sure the HQ download is running for this upgrade
        if (!amvStreamProxyOn() && upg.state === 'waiting' && !(await bufIsReady(upg.targetUrl)) && bufPriorityKey !== iaKey(upg.targetUrl)) {
          try { bufSetPriority(upg.targetUrl); } catch (e) {}
        }
        return;
      }
    }
    bufTrackSwitchPreempt();
    const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(newUrl) : null;
    if (!plan || !plan.target || !plan.target.url) return;
    const tk = iaKey(plan.target.url);
    if (!tk || tk === iaKey(newUrl)) return;
    let ready = false;
    try { ready = await bufIsReady(plan.target.url); } catch (e) { ready = false; }
    if (ready) return;
    const curRaw = track ? String(track.absolutePath || track.path || track.handle || '') : '';
    if (curRaw && bufNormPath(curRaw) !== bufNormPath(newPath)) return;
    bufSetPriority(plan.target.url);
  }

  function bufForegroundActive() { return bufForegroundReq !== null; }
  function bufBeginForeground(reqId) {
    bufWindowStale = true;
    bufForegroundReq = reqId;
    bufReleasePriority('');
    for (let i = bufQueued.length - 1; i >= 0; i--) if (bufQueued[i].priority) bufQueued.splice(i, 1);
    bufAbortOthers('');
    bufPaintIndicators();
  }
  function bufEndForeground(reqId) {
    if (bufForegroundReq !== reqId) return;
    bufForegroundReq = null;
    bufPump();
  }

