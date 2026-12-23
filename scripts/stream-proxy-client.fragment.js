  // ======================= Progressive stream proxy (127.0.0.1) =======================
  const STR_PROXY_PORT = 43821;
  const STR_PROXY_INFO = BUF_DIR + '/stream-proxy.json';
  const STR_PROXY_SCRIPT = BUF_DIR + '/amv-stream-proxy.py';
  const STR_MAP_KEY = 'appleMusicCD_strMap_v1';
  const STR_SPAWN_SCRIPT = [
    'tok="$1"; info="$2"; script="$3"; port="$4"; py="$5"',
    'AMV_STREAM_TOKEN="$tok" AMV_STREAM_INFO="$info" nohup "$py" -S "$script" --port "$port" --token "$tok" --idle 1800 >/dev/null 2>&1 &',
  ].join('\n');
  const STR_PY_SCRIPT = [
    'b64="$1"; out="$2"',
    'echo "$b64" | /usr/bin/base64 -D > "$out" 2>/dev/null || echo "$b64" | base64 -d > "$out"',
  ].join('\n');
  let strProxy = { port: STR_PROXY_PORT, token: '', ready: null, spawnBusy: false };
  let strMap = { byStream: {}, byOrig: {} };
  try {
    const v = JSON.parse(localStorage.getItem(STR_MAP_KEY) || 'null');
    if (v && typeof v === 'object') { strMap.byStream = v.byStream || {}; strMap.byOrig = v.byOrig || {}; }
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
  function pyExecutable() {
    if (amvIsWindows()) return 'python';
    return '/usr/bin/python3';
  }
  function isStrPath(p) {
    const s = String(p || '');
    return /^https?:\/\/127\.0\.0\.1:\d+\/stream\//i.test(s);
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
    if (typeof STREAM_PROXY_B64 !== 'string' || !STREAM_PROXY_B64) return false;
    try { await call('file.mkdir', { path: BUF_DIR }); } catch (e) {}
    try {
      await call('shell.spawn', {
        executable: '/bin/sh',
        args: ['-c', STR_PY_SCRIPT, 'amvstrw', STREAM_PROXY_B64, STR_PROXY_SCRIPT],
        waitForExitMs: 12000,
      });
    } catch (e) { return false; }
    const fi = await call('file.getInfo', { path: STR_PROXY_SCRIPT });
    return !!(fi && fi.exists && fi.size > 1000);
  }
  async function strHealth(port, token) {
    const url = 'http://127.0.0.1:' + port + '/health';
    let r = null;
    try { r = await call('http.get', { url, async: false, headers: { 'X-AMV-Token': token, 'User-Agent': 'AppleMusicVinyl/1.0' } }); } catch (e) { return false; }
    if (!(r && r.status === 200 && r.body && r.body.indexOf('"ok"') >= 0)) return false;
    // /health needs no token, so a foreign/stale proxy on this port would also answer 200.
    // Probe an authenticated endpoint: 403 means the proxy does not know our token -> not ours.
    try {
      const pr = await call('http.get', { url: 'http://127.0.0.1:' + port + '/ping', async: false, headers: { 'X-AMV-Token': token, 'User-Agent': 'AppleMusicVinyl/1.0' } });
      if (!(pr && pr.status === 200 && pr.body && pr.body.indexOf('stream-proxy') >= 0)) return false;
    } catch (e) { return false; }
    return true;
  }
  async function strLoadInfo() {
    try {
      const rr = await call('file.read', { path: STR_PROXY_INFO });
      const j = rr && rr.content ? JSON.parse(rr.content) : null;
      if (j && j.port) strProxy.port = j.port;
      if (j && j.token) strProxy.token = j.token;
    } catch (e) {}
  }
  async function strEnsureProxy() {
    if (strProxy.ready === true) {
      if (await strHealth(strProxy.port, strProxy.token)) return true;
      strProxy.ready = null;   // proxy died or was replaced: start again
    }
    // a previous failure is retried after a short cooldown instead of disabling streaming forever
    if (strProxy.ready === false && Date.now() - (strProxy.failedAt || 0) < 15000) return false;
    await strLoadInfo();
    const token = strProxy.token || ('amv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    strProxy.token = token;
    if (await strHealth(strProxy.port, token)) { strProxy.ready = true; return true; }
    if (strProxy.spawnBusy) {
      for (let i = 0; i < 50; i++) {
        await new Promise((res) => setTimeout(res, 120));
        await strLoadInfo();
        if (await strHealth(strProxy.port, strProxy.token)) { strProxy.ready = true; return true; }
      }
      return false;
    }
    strProxy.spawnBusy = true;
    try {
      if (!(await strWriteProxyScript())) { strProxy.ready = false; strProxy.failedAt = Date.now(); return false; }
      const py = pyExecutable();
      const port = String(STR_PROXY_PORT);
      await call('shell.spawn', {
        executable: '/bin/sh',
        args: ['-c', STR_SPAWN_SCRIPT, 'amvstrspawn', token, STR_PROXY_INFO, STR_PROXY_SCRIPT, port, py],
        waitForExitMs: 1500,
      });
      for (let i = 0; i < 60; i++) {
        await new Promise((res) => setTimeout(res, 120));
        await strLoadInfo();
        if (await strHealth(strProxy.port, strProxy.token)) { strProxy.ready = true; return true; }
        if (i % 5 === 4) {
          for (let p = STR_PROXY_PORT; p < STR_PROXY_PORT + 8; p++) {
            if (p !== strProxy.port && await strHealth(p, strProxy.token)) { strProxy.port = p; strProxy.ready = true; return true; }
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
  async function strRegister(desc) {
    if (!(await strEnsureProxy())) return null;
    const port = strProxy.port;
    const token = strProxy.token;
    const id = desc.id || ('reg' + Date.now().toString(36));
    const regPath = BUF_DIR + '/stream-reg-' + id + '.json';
    try { await call('file.mkdir', { path: BUF_DIR }); } catch (e) {}
    await call('file.write', { path: regPath, content: JSON.stringify(desc) });
    const url = 'http://127.0.0.1:' + port + '/register?path=' + encodeURIComponent(regPath);
    const r = await call('http.get', { url, async: false, headers: { 'X-AMV-Token': token, 'User-Agent': 'AppleMusicVinyl/1.0' } });
    if (!r || r.status !== 200 || !r.body) return null;
    try {
      const data = JSON.parse(r.body);
      if (!data || !data.ok) return null;
      return data;
    } catch (e) { return null; }
  }
  function strRemember(origUrl, streamUrl, cachePath, meta) {
    const k = iaKey(origUrl);
    if (!k || !streamUrl) return;
    const sk = strStreamKey(streamUrl);
    strMap.byStream[streamUrl] = origUrl;
    if (sk) strMap.byStream['id:' + sk] = origUrl;
    strMap.byOrig[k] = { streamUrl, cachePath, at: Date.now(), meta: meta || {} };
    saveStrMap();
    if (cachePath) bufRemember(origUrl, cachePath, meta);
  }
  function strOrigFromPath(p) {
    const s = String(p || '');
    if (!isStrPath(s)) return '';
    if (strMap.byStream[s]) return strMap.byStream[s];
    const sk = strStreamKey(s);
    return (sk && strMap.byStream['id:' + sk]) || '';
  }
  async function strStatus(streamId) {
    if (!(await strEnsureProxy())) return null;
    const url = 'http://127.0.0.1:' + strProxy.port + '/status?id=' + encodeURIComponent(streamId);
    const r = await call('http.get', { url, async: false, headers: { 'X-AMV-Token': strProxy.token } });
    if (!r || r.status !== 200 || !r.body) return null;
    try { return JSON.parse(r.body); } catch (e) { return null; }
  }
  let strUiTimer = 0;
  function strStopUiPoll() { if (strUiTimer) { clearInterval(strUiTimer); strUiTimer = 0; } }
  function strPollUi(streamId, reqId, onPct) {
    strStopUiPoll();
    strUiTimer = setInterval(async () => {
      if (reqId !== playRequestId && reqId !== dc.playReq) { strStopUiPoll(); return; }
      const st = await strStatus(streamId);
      if (!st || !st.ok) return;
      const pct = st.complete ? 100 : (st.percent || 0);
      if (onPct) onPct(pct, st.complete);
      if (st.complete) strStopUiPoll();
    }, 400);
  }
  async function strOpenStream(desc, origUrl, meta, reqId) {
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
        if (done) aqShowLoading('Đã cache', 1);
        else aqShowLoading('Đang đệm ' + pct + '%', pct / 100);
      }
    });
    return { mode: 'stream', url: res.streamUrl, id: res.id, cachePath: reg.cachePath };
  }
  async function strBuildDescHttp(url, size) {
    return { sourceType: 'http', url, headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)' }, contentLength: size || 0 };
  }
  async function strBuildDescDc(album, item) {
    const cp = item.localPath;
    const size = item.size || 0;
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
  async function aqPlayStreamUrl(streamUrl) {
    const guid = await ensureArchivePlaylist();
    if (!guid) return false;
    await call('playlist.clear', { playlistGuid: guid });
    const r = await call('playlist.addPaths', { playlistGuid: guid, paths: [streamUrl] });
    if (!r || !r.addedCount) return false;
    await call('playlist.setActive', { playlistGuid: guid });
    await call('playlist.playTrack', { playlistGuid: guid, index: 0 });
    return true;
  }