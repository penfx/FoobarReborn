  // ======================= Local-first Archive.org queue (no https:// ever passed to playlist.addPaths) =======================
  // Every Archive.org track is downloaded with curl into /tmp/amv-buffer-cache first; foobar2000 only
  // ever receives the local cached file, so its native "Processing Files" dialog is not triggered.
  let activeArchiveQueue = null;   // { items: [{ url, title, artist, album, duration, size, identifier, coverUrl, local }], index, name }
  let playRequestId = 0;
  let aqCurlOk = null;             // null unknown, true/false
  const aqJobs = new Map();        // urlKey -> { aborted, entry, promise }

  async function aqSpawnAvailable() {
    if (aqCurlOk !== null) return aqCurlOk;
    const r = await call('file.exists', { path: '/usr/bin/curl' });
    aqCurlOk = !!(r && (r.exists === true || r === true));
    return aqCurlOk;
  }

  function aqWakeRec(rec) {
    if (!rec) return;
    const ws = rec.wakeWaiters || [];
    rec.wakeWaiters = [];
    for (const fn of ws) { try { fn(); } catch (e) {} }
  }
  function aqWaitRec(rec) {
    return new Promise((resolve) => {
      if (!rec.wakeWaiters) rec.wakeWaiters = [];
      rec.wakeWaiters.push(resolve);
    });
  }

  // Download url into cache (deduplicated). onProgress(got, total).
  function aqDownload(url, expectedSize, onProgress, reqId, opts) {
    if (!amvCacheOn()) return Promise.resolve(null);
    const _dmKey = typeof iaKey === 'function' ? iaKey(url) : String(url || '');
    if (_dmKey && typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(_dmKey)) {
      let dmState = '';
      try { if (typeof dlMgrFindTask === 'function') { const t = dlMgrFindTask(_dmKey); if (t) dmState = t.state; } } catch (e) {}
      if (dmState === 'paused') {
        return new Promise((resolve) => {
          const check = () => {
            if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(_dmKey)) {
              let st = '';
              try { if (typeof dlMgrFindTask === 'function') { const t2 = dlMgrFindTask(_dmKey); if (t2) st = t2.state; } } catch (e) {}
              if (st === 'cancelled') { resolve(null); return; }
              setTimeout(check, 100); return;
            }
            resolve(aqDownload(url, expectedSize, onProgress, reqId, opts));
          };
          setTimeout(check, 100);
        });
      }
      return Promise.resolve(null);
    }
    if (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) {
      return new Promise((resolve) => {
        const iv = setInterval(() => {
          if (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) return;
          clearInterval(iv);
          resolve(aqDownload(url, expectedSize, onProgress, reqId, opts));
        }, 120);
      });
    }
    const k = iaKey(url);
    const playback = !(reqId === null || reqId === undefined);
    const existing = aqJobs.get(k);
    if (existing && !existing.aborted) {
      if (playback) {
        existing.priority = true;
        if (existing.reqId === null || existing.reqId === undefined) existing.reqId = reqId;
        if (typeof dlSchedBoostPriority === 'function') { try { dlSchedBoostPriority('buf:' + k); } catch (e) {} }
      }
      if (onProgress) aqWatchProgress(url, expectedSize, onProgress, reqId);
      return existing.promise;
    }
    let cp = bufCachePathFor(url);
    let name = bufBase(cp);
    const rec = {
      aborted: false, paused: false, entry: null, promise: null, key: k, url,
      expectedSize, onProgress, reqId, priority: playback, started: false, wakeWaiters: [],
      _dmCancelled: false,
    };
    rec.wake = () => aqWakeRec(rec);
    if (typeof dlMgrRegisterAq === 'function') { try { dlMgrRegisterAq(url, expectedSize, reqId, rec, onProgress); } catch (e) {} }
    const job = (async () => {
      let lastReason = 'download';
      try {
        while (true) {
          if (rec.paused) {
            rec.started = false;
            await aqWaitRec(rec);
            continue;
          }
          if (rec.aborted) return null;
          while (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) {
            if (rec.aborted) return null;
            if (rec.paused) break;
            await new Promise((r) => setTimeout(r, 120));
          }
          if (rec.paused || rec.aborted) continue;
          let release = null;
          try {
            release = await dlSchedAcquire('buf:' + k, { kind: 'archive', priority: rec.priority });
          } catch (e) { release = null; }
          if (!release) {
            if (rec.paused || rec.aborted) continue;
            await new Promise((r) => setTimeout(r, 30));
            continue;
          }
          if (rec.aborted || rec.paused) {
            try { release(); } catch (e) {}
            continue;
          }
          let released = false;
          const rel = () => { if (!released) { released = true; try { release(); } catch (e) {} } };
          const gen = ++bufGenSeq;
          const token = bufTokenFor(gen);
          const entry = { key: k, url, cachePath: cp, gen, token, aborted: false, source: 'foreground', spawnPromise: null, jobRec: rec, job: null };
          rec.entry = entry;
          rec.started = true;
          bufRunning.set(k, entry);
          if (typeof dlMgrMarkBufStarted === 'function') { try { dlMgrMarkBufStarted(k); } catch (e) {} }
          if (opts && typeof opts.onStart === 'function') { try { opts.onStart(); } catch (e) {} }
          bufPaintIndicators();
          try { if (typeof amvMusicCacheReady !== 'undefined') await amvMusicCacheReady; } catch (e) {}
          if (!bufIsLive(entry)) {
            if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
            continue;
          }
          cp = bufCachePathFor(url);
          name = bufBase(cp);
          entry.cachePath = cp;
          try {
            if (await bufIsReady(url)) {
              if (!bufIsLive(entry)) {
                if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
                continue;
              }
              bufRunning.delete(k);
              if (typeof bufReleasePriority === 'function' && bufPriorityKey === k) bufReleasePriority(k);
              if (typeof bufNotifyJobDone === 'function') bufNotifyJobDone(k, true, { lane: 'foreground' });
              if (typeof dlMgrMarkBufDone === 'function') { try { dlMgrMarkBufDone(k, url, cp, bufMetaForUrl(url)); } catch (e) {} }
              bufPump();
              return cp;
            }
            if (!bufIsLive(entry)) {
              if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
              continue;
            }
            while (bufAborting.has(k)) { try { await bufAborting.get(k); } catch (e) {} }
            if (!bufIsLive(entry)) continue;
            let sp = null;
            try {
              entry.spawnPromise = call('shell.spawn', { executable: '/bin/sh', args: ['-c', BUF_SCRIPT, 'amvbuf', bufDir(), name, url, token, String(bufExpectedSizeFor(url, null) || expectedSize || ''), BUF_VALIDATE_PY] });
              sp = await entry.spawnPromise;
            } catch (e) { sp = null; }
            if (!bufIsLive(entry)) {
              if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
              continue;
            }
            if (!sp) {
              if (bufRunning.get(k) === entry) bufRunning.delete(k);
              aqCurlOk = false;
              if (typeof dlMgrMarkBufError === 'function') { try { dlMgrMarkBufError(k, 'spawn'); } catch (e) {} }
              return null;
            }
            const started = Date.now();
            let lastSize = -1, lastChange = Date.now(), missingPid = 0;
            let finished = false, timedOut = false;
            while (Date.now() - started < 1800000) {
              await new Promise((r) => setTimeout(r, 200));
              if (!bufIsLive(entry) || rec.paused || rec.aborted) break;
              let okFile = false;
              try { okFile = await bufFileOk(cp); } catch (e) { okFile = false; }
              if (!bufIsLive(entry) || rec.paused || rec.aborted) break;
              if (okFile) {
                bufRunning.delete(k);
                bufReady.add(name);
                bufRemember(url, cp, bufMetaForUrl(url));
                if (typeof upgMarkTargetReady === 'function') upgMarkTargetReady(k);
                if (typeof bufReleasePriority === 'function' && bufPriorityKey === k) { bufReleasePriority(k); }
                if (typeof bufNotifyJobDone === 'function') bufNotifyJobDone(k, true, { lane: 'foreground' });
                if (typeof dlMgrMarkBufDone === 'function') { try { dlMgrMarkBufDone(k, url, cp, bufMetaForUrl(url)); } catch (e) {} }
                bufPaintIndicators();
                if (typeof reqId === 'number') aqMaybeAutoPlayCached(cp, url, reqId);
                finished = true;
                return cp;
              }
              let partExists = false;
              try {
                const pi = await call('file.getInfo', { path: cp + '.part' });
                if (!bufIsLive(entry) || rec.paused || rec.aborted) break;
                partExists = !!(pi && pi.exists);
                const sz = partExists ? pi.size : -1;
                if (sz !== lastSize) { lastSize = sz; lastChange = Date.now(); missingPid = 0; }
                if (!partExists) {
                  const pfi = await call('file.getInfo', { path: cp + '.pid' });
                  if (!bufIsLive(entry) || rec.paused || rec.aborted) break;
                  if (!(pfi && pfi.exists)) missingPid++;
                  else missingPid = 0;
                } else missingPid = 0;
              } catch (e) {}
              if (missingPid >= 5) { lastReason = 'missing'; break; }
              if (Date.now() - lastChange > 75000) { lastReason = 'timeout'; timedOut = true; break; }
            }
            if (!finished) {
              if (!timedOut && Date.now() - started >= 1800000) { lastReason = 'timeout'; timedOut = true; }
              if (bufRunning.get(k) === entry) bufRunning.delete(k);
              if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
              if (rec.paused) continue;
              if (rec.aborted || entry._dmCancelled || (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(k))) {
                if (typeof bufReleasePriority === 'function' && bufPriorityKey === k) bufReleasePriority(k);
                return null;
              }
              if (!entry.aborted) {
                try { bufAbortEntry(entry, { requeue: false }); if (entry.abortPromise) await entry.abortPromise; } catch (e) {}
              }
              if (typeof bufReleasePriority === 'function' && bufPriorityKey === k) bufReleasePriority(k);
              if (typeof dlMgrMarkBufError === 'function') { try { dlMgrMarkBufError(k, lastReason); } catch (e) {} }
              return null;
            }
          } finally {
            if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
            if (rec.entry === entry) rec.entry = null;
            rec.started = false;
            rel();
            bufPaintIndicators();
          }
        }
      } finally {
        if (aqJobs.get(k) === rec) aqJobs.delete(k);
        bufPump();
      }
    })();
    rec.promise = job;
    aqJobs.set(k, rec);
    if (onProgress) aqWatchProgress(url, expectedSize, onProgress, reqId);
    return job;
  }
  function aqItemMatchesUrl(it, url) {
    if (!it || !url || it.local) return false;
    const k = iaKey(getOriginalUrl(url));
    if (iaKey(getOriginalUrl(it.url)) === k) return true;
    const list = typeof iaVariantsOf === 'function' ? iaVariantsOf(it.url) : null;
    return !!(list && list.some((v) => iaKey(v.url) === k));
  }
  function aqMaybeAutoPlayCached(cp, url, reqId) {
    if (!cp || reqId !== playRequestId) return;
    const q = activeArchiveQueue;
    if (!q || !Array.isArray(q.items)) return;
    const it = q.items[q.index];
    if (!aqItemMatchesUrl(it, url)) return;
    const rid = reqId;
    setTimeout(() => {
      if (playRequestId !== rid || state !== 'stopped') return;
      aqPlayLocalFile(bufNormPath(cp), it, q.index).catch(() => {});
    }, 160);
  }
  function aqWatchProgress(url, expectedSize, onProgress, reqId) {
    const cp = bufCachePathFor(url);
    const tick = async () => {
      if (reqId !== undefined && reqId !== playRequestId) return;
      const key = iaKey(url);
      const rec = aqJobs.get(key);
      if (!rec) { if (await bufFileOk(cp)) { try { onProgress(1, 1); } catch (e) {} } return; }
      if (!rec.started || rec.paused || rec.aborted) { setTimeout(tick, 120); return; }
      if (await bufFileOk(cp)) { try { onProgress(1, 1); } catch (e) {} return; }
      if (aqJobs.has(key) && !rec.paused && !rec.aborted) {
        try {
          const pi = await call('file.getInfo', { path: cp + '.part' });
          onProgress(pi && pi.exists ? pi.size : 0, expectedSize || 0);
        } catch (e) {}
      }
      if (aqJobs.has(iaKey(url))) setTimeout(tick, 200);
    };
    setTimeout(tick, 120);
  }

  // ---- loading UI ----
  function aqPill() {
    let p = document.getElementById('aqPill');
    if (!p) {
      p = document.createElement('span');
      p.id = 'aqPill';
      p.className = 'badge aqPill';
      p.innerHTML = '<span class="aqTxt">' + T('buf.downloading') + '</span>';
    }
    return p;
  }
  function aqShowLoading(text, frac) {
    const p = aqPill();
    p.querySelector('.aqTxt').textContent = text;
    if (p.parentNode !== badgesEl) badgesEl.insertBefore(p, badgesEl.firstChild);
    if (typeof setBadgeFonts === 'function') setBadgeFonts();
    p.style.height = ''; p.style.lineHeight = '';
  }
  function aqHideLoading() { const p = document.getElementById('aqPill'); if (p) p.remove(); }
  function aqMarkPlRow(url, on) {
    const k = iaKey(url);
    if (!k) return;
    for (const el of rowPool) {
      if (!el._bufUrl || iaKey(el._bufUrl) !== k) continue;
      el.classList.toggle('aqLoading', !!on);
    }
  }
  function aqMarkRow(url, on) {
    for (const el of iaTracks.querySelectorAll('.iaTrk')) {
      const t = ia.item && ia.item.tracks[parseInt(el.dataset.i, 10)];
      const hit = on && t && (t.names || [t.name]).some((n) => iaKey(iaFileUrl(ia.item.id, n)) === iaKey(url)) ;
      el.classList.toggle('aqLoading', !!hit);
    }
    for (const el of favList.querySelectorAll('.favRow')) {
      el.classList.toggle('aqLoading', !!(on && el._bufUrl && iaKey(el._bufUrl) === iaKey(url)));
    }
    aqMarkPlRow(url, on);
  }

  // Choose: target if cached; otherwise smallest fast variant (or target) to download first.
  async function aqPlanStart(url) {
    const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(url) : null;
    const target = plan ? plan.target : { url, size: 0 };
    if (await bufIsReady(target.url)) return { url: target.url, target: target.url, cached: true, size: iaNum(target.size) };
    let start = target;
    if (plan && plan.list) {
      const fast = typeof bufFastStartVariant === 'function' ? bufFastStartVariant(url) : null;
      if (fast && fast.url && iaKey(fast.url) !== iaKey(target.url)) start = fast;
    }
    if (iaKey(start.url) !== iaKey(target.url) && await bufIsReady(start.url)) return { url: start.url, target: target.url, cached: true, size: iaNum(start.size), upgrade: true };
    return { url: start.url, target: target.url, cached: false, size: iaNum(start.size), upgrade: iaKey(start.url) !== iaKey(target.url) };
  }

  function aqAlbumSig(q) {
    if (!q || !q.items || !q.items.length) return 'aq:empty';
    const first = q.items[0] || {};
    const nm = q.name ? String(q.name) : '';
    return 'aq:' + nm + ':' + String(first.identifier || '') + ':' + q.items.length;
  }
  // NB-65: best playable path for an Archive.org queue item without the stream proxy:
  // verified HQ cache file -> verified fast-start (MP3) cache file -> direct https fast-start URL.
  async function aqBestPathNoProxy(url) {
    let plan = null;
    try { plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(url) : null; } catch (e) { plan = null; }
    const target = plan && plan.target && plan.target.url ? plan.target.url : url;
    if (amvCacheOn()) {
      try { if (await bufIsReady(target)) return bufNormPath(bufCachePathFor(target)); } catch (e) {}
    }
    let start = target;
    try { const fast = typeof bufFastStartVariant === 'function' ? bufFastStartVariant(url) : null; if (fast && fast.url) start = fast.url; } catch (e) {}
    if (amvCacheOn() && iaKey(start) !== iaKey(target)) {
      try { if (await bufIsReady(start)) return bufNormPath(bufCachePathFor(start)); } catch (e) {}
    }
    if (!amvUpgradeOn() && iaKey(start) !== iaKey(url)) start = url;
    return start;
  }
  async function aqLocalPlayPath(path, recoverMissing) {
    const lp = bufNormPath(path);
    if (typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(lp)) {
      if (recoverMissing !== false && typeof dcEnsurePlayablePath === 'function') return await dcEnsurePlayablePath(lp);
      if (typeof dcFileReady === 'function') return (await dcFileReady(lp)) ? lp : '';
      return '';
    }
    return lp;
  }
  async function aqResolveItemPath(item, reqId, overridePath, recoverMissing) {
    if (!amvStreamProxyOn()) {
      if (item && item.local) {
        const lp = bufNormPath(item.local);
        if (isBufPath(lp) && amvCacheOn()) {
          if (await bufFileOk(lp)) return lp;
          const ou = getOriginalUrl(lp);
          if (isRemotePath(ou)) return await aqBestPathNoProxy(ou);
          return '';
        }
        return await aqLocalPlayPath(lp, recoverMissing);
      }
      if (overridePath) {
        const ov = String(overridePath);
        if (isBufPath(ov)) {
          // a cached file is only handed to foobar2000 when it is verified; otherwise its original URL
          if (amvCacheOn() && await bufFileOk(bufNormPath(ov))) return bufNormPath(ov);
          const fb = amvDirectFallbackPath(ov);
          if (fb && isRemotePath(fb)) return await aqBestPathNoProxy(fb);
          return fb;
        }
        if (isStrPath(ov)) return amvDirectFallbackPath(ov);
        return await aqLocalPlayPath(ov, recoverMissing);
      }
      if (!item || !item.url) return '';
      if (!amvCacheOn()) return amvDirectFallbackPath(item.url);
      const u = amvDirectFallbackPath(item.url);
      if (!u || !/^https?:\/\//i.test(u)) return u;
      return await aqBestPathNoProxy(u);
    }
    if (!amvStreamBufferOn()) {
      if (item && item.local) return await aqLocalPlayPath(item.local, recoverMissing);
      const d = amvDirectFallbackPath(overridePath || (item && item.url) || '');
      return d;
    }
    if (overridePath) return await aqLocalPlayPath(overridePath, recoverMissing);
    if (item.local) return await aqLocalPlayPath(item.local, recoverMissing);
    const url = item.url;
    if (!url) return '';
    if (await bufIsReady(url)) return bufNormPath(bufCachePathFor(url));
    if (typeof strOpenStream === 'function') {
      try {
        const plan = await aqPlanStart(url);
        const hit = await strOpenStream(await strBuildDescHttp(plan.url, plan.size), url, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration, size: plan.size }, reqId);
        if (hit && hit.mode === 'cache') return bufNormPath(hit.path);
        if (hit && hit.mode === 'stream') return hit.url;
      } catch (e) {}
    }
    return url;
  }
  async function aqBuildNowPlayingPaths(q, reqId, overrides, recoverIndex) {
    const ov = overrides || {};
    const paths = [];
    for (let i = 0; i < (q.items || []).length; i++) {
      const recover = recoverIndex == null || i === recoverIndex;
      paths.push(await aqResolveItemPath(q.items[i], reqId, ov[i], recover));
    }
    return paths;
  }
  // Play from the local cache through the Now Playing playlist (full album queue when available).
  async function aqPlayLocalFile(cp, item, playIndex) {
    const q = activeArchiveQueue;
    const path = bufNormPath(cp);
    const idx = typeof playIndex === 'number' ? playIndex : (q ? q.index : 0);
    if (q && q.items && q.items.length) {
      const overrides = {};
      overrides[idx] = path;
      const paths = await aqBuildNowPlayingPaths(q, playRequestId, overrides, idx);
      if (paths.filter(Boolean).length) return nowPlayingActivate(aqAlbumSig(q), paths, idx);
    }
    return nowPlayingActivate('aq:single:' + path, [path], 0);
  }

  function aqQueueIsPlaylist(q) {
    const n = q && q.name ? String(q.name) : '';
    return n === 'Playlist' || n === 'Tất cả';
  }
  let aqNpAdopting = false;
  function aqSetQueue(items, index, name) {
    const prevName = activeArchiveQueue ? String(activeArchiveQueue.name || '') : '';
    const nm = name || 'Archive.org';
    activeArchiveQueue = {
      items: (items || []).map((x) => Object.assign({}, x, {
        title: decodeDisplayText(x && x.title || ''),
        artist: decodeDisplayText(x && x.artist || ''),
        album: decodeDisplayText(x && x.album || ''),
      })),
      index, name: nm,
    };
    // NB-74: mirror the active playback queue into the independent Now Playing panel (no replay).
    try {
      if (!aqNpAdopting && window.__amvNowPlaying && typeof window.__amvNowPlaying.adoptQueue === 'function') {
        window.__amvNowPlaying.adoptQueue(activeArchiveQueue.items, index, { title: nm });
      }
    } catch (e) {}
    if (prevName !== nm) {
      if (typeof syncStatusOnQueueSourceChange === 'function') syncStatusOnQueueSourceChange(prevName, nm);
      else nowPlayingInvalidate();
      if (aqQueueIsPlaylist(activeArchiveQueue) && !aqQueueIsPlaylist({ name: prevName })) {
        upg = null;
        if (typeof paintUpgBadge === 'function') paintUpgBadge();
        if (typeof bufCancelOtherAlbumDownloads === 'function') {
          try { bufCancelOtherAlbumDownloads(''); } catch (e) {}
        }
        if (typeof bufAlbumViewLeave === 'function') bufAlbumViewLeave();
      }
    }
  }
  function aqItemFromIa(t, it) {
    return { url: t.url, name: t.name || '', names: t.names || [], fmt: t.fmt || '', lossless: t.lossless === true, title: decodeDisplayText(t.title), explicitTitle: !!t.iaTitleExplicit, artist: decodeDisplayText(t.artist || it.creator || ''), album: decodeDisplayText(t.album || it.guessAlbum || it.title || ''), duration: t.duration || 0, size: t.size || 0, identifier: it.id, coverUrl: it.coverUrl || '' };
  }
  function aqItemFromFav(f) {
    const remote = f.source === 'archive' || isRemotePath(f.path);
    return { url: remote ? f.path : '', local: remote ? '' : favPlayablePath(f), title: decodeDisplayText(f.title || ''), artist: decodeDisplayText(f.artist || ''), album: decodeDisplayText(f.album || ''), duration: f.duration || 0, size: f.size || 0, identifier: f.archiveIdentifier || '', coverUrl: f.coverUrl || '' };
  }

  // Play queue item index through the local cache. Returns true if handled.
  async function aqPlayIndex(index, opts) {
    const q = activeArchiveQueue;
    if (!q || index < 0 || index >= q.items.length) return false;
    const itemSoon = q.items[index];
    if (itemSoon && itemSoon.local && typeof previewTrackArt === 'function') previewTrackArt(itemSoon);
    if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    const item = q.items[index];
    const targetAlbumKey = albumKeyForItem(item);
    q.index = index;
    const reqId = ++playRequestId;
    if (typeof bufBeginForeground === 'function') bufBeginForeground(reqId);
    try {
      if (item.local) {
        // local library file inside a mixed favourites queue
        if (isSameAlbumTarget(targetAlbumKey)) holdSameAlbum(targetAlbumKey);
        miniHide();
        const overrides = {};
        overrides[index] = bufNormPath(item.local);
        const paths = await aqBuildNowPlayingPaths(q, reqId, overrides, index);
        if (!paths[index]) {
          if (typeof showToast === 'function') showToast(T('dc.cacheMissing'), { err: true, ms: 3200 });
          return false;
        }
        return nowPlayingActivate(aqAlbumSig(q), paths, index);
      }
      let url = item.url;
      if (!amvStreamProxyOn() && amvCacheOn() && /^https?:\/\//i.test(amvDirectFallbackPath(url) || '')) {
        // NB-65: progressive quality without the stream proxy.
        //  1. HQ target verified on disk -> play the local HQ file now
        //  2. fast-start (MP3) variant verified on disk -> play it now, upgrade to HQ in the background
        //  3. otherwise -> play the direct https fast-start URL immediately (never 127.0.0.1),
        //     download the HQ target in the background and hot-swap when it is verified on disk
        //  + prefetch upcoming tracks of the album (scheduleBufWindow)
        url = amvDirectFallbackPath(url);
        miniHide();
        aqHideLoading();
        aqMarkRow(item.url, false);
        if (!archiveMetaFor(url)) {
          archiveMetaByUrl[iaKey(url)] = { title: item.title || '', artist: item.artist || '', album: item.album || '', year: '', coverUrl: item.coverUrl || (item.identifier ? iaThumbUrl(item.identifier) : ''), identifier: item.identifier || '', format: '', at: Date.now() };
          saveArchiveMeta();
        }
        const nplan = await aqPlanStart(url);
        if (reqId !== playRequestId) return true;
        const target = nplan.target || url;
        let startUrl = nplan.url || url;
        if (!amvUpgradeOn() && iaKey(startUrl) !== iaKey(url)) startUrl = url;
        let playPath = '';
        let playingLow = false;
        if (nplan.cached && await bufIsReady(nplan.url)) {
          playPath = bufNormPath(bufCachePathFor(nplan.url));
          playingLow = iaKey(nplan.url) !== iaKey(target);
          bufRemember(nplan.url, playPath, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
        } else {
          if (iaKey(startUrl) !== iaKey(target) && await bufIsReady(startUrl)) {
            playPath = bufNormPath(bufCachePathFor(startUrl));
            bufRemember(startUrl, playPath, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
          } else {
            playPath = startUrl;
          }
          playingLow = iaKey(startUrl) !== iaKey(target);
        }
        let localHit = null;
        if (!nplan.cached && typeof localMatchResolve === 'function') {
          try {
            const lmSubject = Object.assign({}, item, {
              url: target,
              name: item.name || localMatchFileName(target),
              duration: Number(item.duration) || 0,
              size: iaNum(nplan.target && nplan.target.size) || iaNum(item.size) || 0,
              lossless: item.lossless === true || (typeof iaIsLossless === 'function' && iaIsLossless({ name: target, format: (nplan.target && nplan.target.format) || '' })),
            });
            localHit = await localMatchResolve(lmSubject);
          } catch (e) { localHit = null; }
        }
        if (localHit && localHit.path) {
          playPath = localHit.path;
          playingLow = false;
          if (typeof localMatchReportReady === 'function') localMatchReportReady({ url: target, size: localHit.size || iaNum(item.size) }, localHit);
        }
        const playlistMode = aqQueueIsPlaylist(q);
        if (playlistMode && playPath && /^https?:\/\//i.test(playPath)) {
          if (await bufIsReady(playPath)) {
            const dlUrl = playPath;
            playPath = bufNormPath(bufCachePathFor(dlUrl));
            playingLow = iaKey(dlUrl) !== iaKey(target);
            bufRemember(dlUrl, playPath, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
          } else if (await aqSpawnAvailable()) {
            aqMarkRow(item.url, true);
            const dlUrl = playPath;
            const sz = iaNum(item.size) || iaNum(nplan.size) || bufExpectedSize(dlUrl, 0);
            const cp = await aqDownload(dlUrl, sz, (got, total) => {
              if (reqId !== playRequestId) return;
              if (typeof syncStatusReport === 'function') {
                syncStatusReport({ url: dlUrl }, { state: 'downloading', channel: 'archive', loaded: got, total: total || sz });
              }
              bufPaintIndicators();
              if (total > 0) miniProgressFor(reqId, got >= total ? 0.99 : Math.min(0.99, got / total));
            }, reqId);
            aqMarkRow(item.url, false);
            bufPaintIndicators();
            if (reqId !== playRequestId) return true;
            if (cp) {
              playPath = bufNormPath(cp);
              playingLow = iaKey(dlUrl) !== iaKey(target);
              bufRemember(dlUrl, playPath, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
            }
          }
        }
        if (reqId !== playRequestId) return true;
        if (isSameAlbumTarget(targetAlbumKey)) holdSameAlbum(targetAlbumKey);
        const nov = {};
        nov[index] = playPath;
        const npaths = await aqBuildNowPlayingPaths(q, reqId, nov, index);
        if (reqId !== playRequestId) return true;
        if (!npaths[index] || (isBufPath(npaths[index]) && !(await bufFileOk(bufNormPath(npaths[index]))))) npaths[index] = playPath;
        if (isStrPath(npaths[index])) npaths[index] = amvDirectFallbackPath(npaths[index]) || playPath;
        const nok = await nowPlayingActivate(aqAlbumSig(q), npaths, index);
        if (reqId !== playRequestId) return true;
        if (!nok) { showToast(T('buf.playFail'), { ms: 3000 }); return true; }
        upg = null;
        if (localHit && localHit.path) {
          // already local: no network upgrade needed for the playing track
        } else if (playingLow && amvUpgradeOn()) {
          upg = { targetUrl: target, lowUrl: startUrl, state: 'waiting', at: Date.now() };
          upgStartPriorityDownload(target);
        } else if (!playingLow && amvPrefetchOn() && !(await bufIsReady(target))) {
          // already on the target quality streamed directly: cache the verified HQ file for later plays
          upgStartPriorityDownload(target);
        }
        paintUpgBadge();
        if (amvPrefetchOn()) scheduleBufWindow(300);
        return true;
      }
      if (!amvStreamProxyOn()) {
        url = amvDirectFallbackPath(url);
        miniHide();
        aqHideLoading();
        aqMarkRow(item.url, false);
        if (!url) { showToast(T('buf.playFail'), { ms: 3000 }); return true; }
        if (!archiveMetaFor(url) && /^https?:\/\//i.test(url)) {
          archiveMetaByUrl[iaKey(url)] = { title: item.title || '', artist: item.artist || '', album: item.album || '', year: '', coverUrl: item.coverUrl || (item.identifier ? iaThumbUrl(item.identifier) : ''), identifier: item.identifier || '', format: '', at: Date.now() };
          saveArchiveMeta();
        }
        if (isSameAlbumTarget(targetAlbumKey)) holdSameAlbum(targetAlbumKey);
        const dov = {};
        dov[index] = url;
        const dpaths = await aqBuildNowPlayingPaths(q, reqId, dov, index);
        if (reqId !== playRequestId) return true;
        if (!dpaths[index]) dpaths[index] = url;
        const dok = await nowPlayingActivate(aqAlbumSig(q), dpaths, index);
        if (!dok) showToast(T('buf.playFail'), { ms: 3000 });
        return true;
      }
      if (!archiveMetaFor(url)) {
        archiveMetaByUrl[iaKey(url)] = { title: item.title || '', artist: item.artist || '', album: item.album || '', year: '', coverUrl: item.coverUrl || (item.identifier ? iaThumbUrl(item.identifier) : ''), identifier: item.identifier || '', format: '', at: Date.now() };
        saveArchiveMeta();
      }
      const plan = await aqPlanStart(url);
      if (reqId !== playRequestId) return true;
      let cp = null;
      let miniBuffered = false;
      if (plan.cached) {
        miniHide();   // instant switch: no mini buffering CD
        cp = bufCachePathFor(plan.url);
      } else {
        miniBuffered = true;
        miniShow(item, reqId);
        let streamHit = null;
        if (typeof strOpenStream === 'function') {
          try {
            streamHit = await strOpenStream(await strBuildDescHttp(plan.url, plan.size), url, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration, size: plan.size }, reqId);
          } catch (e) { streamHit = null; }
        }
        if (reqId !== playRequestId) return true;
        if (streamHit && streamHit.mode === 'cache') {
          cp = streamHit.path;
          aqHideLoading();
          strStopUiPoll();
        } else if (streamHit && streamHit.mode === 'stream') {
          aqMarkRow(url, true);
          aqShowLoading(T('buf.bufferingEllipsis'), 0);
          // same album check + CD swap animation, exactly like the local-file path below
          const sameAlbum = isSameAlbumTarget(targetAlbumKey);
          if (sameAlbum) holdSameAlbum(targetAlbumKey);
          let dockP = null;
          if (miniBuffered) {
            miniProgressFor(reqId, 1);
            if (sameAlbum) {
              // same album: no disc swap — fade out the mini CD and switch on the existing spinning disc
              miniHide(reqId);
            } else {
              // full disc swap first, then start the stream so the tonearm drops as the audio begins
              dockP = miniDock(reqId);
            }
          }
          if (dockP) {
            await dockP;
            if (reqId !== playRequestId) { aqMarkRow(url, false); return true; }
            swapCtl.expectPath = bufNormPath(streamHit.url);
            swapCtl.awaitSince = performance.now();
          }
          const okStream = await aqPlayStreamUrl(streamHit.url, index);
          aqMarkRow(url, false);
          if (reqId !== playRequestId) return true;
          if (okStream) {
            bufRemember(plan.url, streamHit.cachePath, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
            if (typeof scheduleBufWindow === 'function') scheduleBufWindow(300);
            return true;
          }
          // stream failed -> full-download fallback below re-runs the mini/swap sequence itself
          if (dockP) {
            swapCtl.expectPath = '';
            swapCtl.awaitSince = performance.now();
          }
          if (miniBuffered && sameAlbum) miniShow(item, reqId);
        }
        if (!(await aqSpawnAvailable())) { miniHide(reqId); return await aqFallbackRemote(item, reqId); }
        aqMarkRow(url, true);
        aqShowLoading(T('buf.downloading'), -1);
        cp = await aqDownload(plan.url, plan.size, (got, total) => {
          if (reqId !== playRequestId) return;
          if (total > 0 && got <= total) aqShowLoading(T('buf.downloading'), -1);
          else if (got > 0) aqShowLoading(T('buf.downloading'), -1);
          if (total > 0) miniProgressFor(reqId, got >= total ? 0.99 : Math.min(0.99, got / total));
          else miniProgressFor(reqId, null);
        }, reqId);
        aqMarkRow(url, false);
        if (reqId !== playRequestId) return true;
        aqHideLoading();
        strStopUiPoll();
        if (!cp) { miniHide(reqId); return await aqFallbackRemote(item, reqId); }
      }
      bufRemember(plan.url, cp, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
      const sameAlbum = isSameAlbumTarget(targetAlbumKey);
      if (sameAlbum) holdSameAlbum(targetAlbumKey);
      let dockP = null;
      if (miniBuffered) {
        miniProgressFor(reqId, 1);
        if (sameAlbum) {
          // same album: no disc swap — fade out the mini CD and switch on the existing spinning disc
          miniHide(reqId);
        } else {
          // full disc swap (arm parks → old disc slides right → new disc flies in on an arc) first,
          // then start playback so the tonearm drops and the disc spins right as the audio begins
          dockP = miniDock(reqId);
        }
      }
      if (dockP) {
        await dockP;
        if (reqId !== playRequestId) return true;
        swapCtl.expectPath = bufNormPath(cp);
        swapCtl.awaitSince = performance.now();
      }
      const ok = await aqPlayLocalFile(cp, item, index);
      if (reqId !== playRequestId) return true;
      if (!ok) { showToast(T('buf.playFail'), { ms: 3000 }); return true; }
      // started on a lighter variant -> upgrade to target first, then prefetch neighbours
      if (iaKey(plan.url) !== iaKey(plan.target)) {
        upg = { targetUrl: plan.target, lowUrl: plan.url, state: 'waiting', at: Date.now() };
        await upgStartPriorityDownload(plan.target);
      } else upg = null;
      paintUpgBadge();
      scheduleBufWindow(300);
      return true;
    } finally {
      if (typeof bufEndForeground === 'function') bufEndForeground(reqId);
    }
  }

  // Emergency fallback only when curl/spawn is unavailable or the download failed.
  async function aqFallbackRemote(item, reqId) {
    if (reqId !== playRequestId) return true;
    aqHideLoading();
    showToast(T('buf.fallbackRemote'), { ms: 4000 });
    const q = activeArchiveQueue;
    if (q && q.items && q.items.length) {
      const overrides = {};
      overrides[q.index] = item.url;
      const paths = await aqBuildNowPlayingPaths(q, reqId, overrides, q.index);
      if (!paths[q.index]) paths[q.index] = item.url;
      return nowPlayingActivate(aqAlbumSig(q), paths, q.index);
    }
    return nowPlayingActivate('aq:fallback:' + iaKey(item.url), [item.url], 0);
  }

  // endedTrack: called from playback:stopped(eof), where `state` may already be 'stopped'
  // and an Archive.org track streamed through the proxy is still `track`.
  function aqQueueActiveForCurrent(endedTrack) {
    if (!activeArchiveQueue || !track || (state === 'stopped' && !endedTrack)) return false;
    const cur = String(track.absolutePath || track.path || '');
    if (isBufPath(cur) || (endedTrack && isStrPath(cur))) {
      const u = getOriginalUrl(cur);
      const it = activeArchiveQueue.items[activeArchiveQueue.index];
      if (!it) return false;
      if (it.local) return false;
      const list = iaVariantsOf(it.url);
      if (iaKey(u) === iaKey(it.url)) return true;
      return !!(list && list.some((v) => iaKey(v.url) === iaKey(u)));
    }
    const it = activeArchiveQueue.items[activeArchiveQueue.index];
    if (it && it.local && bufNormPath(it.local).replace(/\|subsong:\d+$/, '') === bufNormPath(cur).replace(/^file:\/\//, '')) return true;
    // NB-65: a direct https Archive.org URL (fast-start variant) of the queue counts as the active queue,
    // so next/previous and end-of-track advance go through aqPlayIndex (upgrade + prefetch).
    if (!amvStreamProxyOn() && amvCacheOn() && /^https?:\/\//i.test(cur) && !isStrPath(cur)) {
      const k = iaKey(cur);
      for (let i = 0; i < activeArchiveQueue.items.length; i++) {
        const q = activeArchiveQueue.items[i];
        if (!q || q.local || !q.url) continue;
        let hit = iaKey(q.url) === k;
        if (!hit) { const list = iaVariantsOf(q.url); hit = !!(list && list.some((v) => iaKey(v.url) === k)); }
        if (hit) { if (i !== activeArchiveQueue.index && !aqIndexIsCurrent(k)) activeArchiveQueue.index = i; return true; }
      }
    }
    return false;
  }
  function aqIndexIsCurrent(k) {
    const it = activeArchiveQueue && activeArchiveQueue.items[activeArchiveQueue.index];
    if (!it || !it.url) return false;
    if (iaKey(it.url) === k) return true;
    const list = iaVariantsOf(it.url);
    return !!(list && list.some((v) => iaKey(v.url) === k));
  }

  async function aqStep(dir) {
    const q = activeArchiveQueue;
    if (!q) return false;
    let j = q.index + dir;
    if (/^(shuffle|random)/.test(order.name || '') && q.items.length > 1) j = Math.floor(Math.random() * q.items.length);
    if (j < 0 || j >= q.items.length) return false;
    await aqPlayIndex(j);
    return true;
  }

  // ±5 pre-buffer from the JS queue
  function aqBufSequence() {
    const q = activeArchiveQueue;
    if (!q || !aqQueueActiveForCurrent()) return null;
    const first = q.items[0] || {};
    return { guid: '', albumKey: first.identifier || q.name || '', index: q.index, rows: q.items.map((it, j) => ({ index: j, path: it.url || it.local, url: it.url || it.local, title: it.title, artist: it.artist, album: it.album, duration: it.duration, size: it.size, identifier: it.identifier, coverUrl: it.coverUrl })) };
  }


