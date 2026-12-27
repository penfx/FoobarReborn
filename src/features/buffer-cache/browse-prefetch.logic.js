  // ======================= Browse album low-quality (MP3) prefetch =======================
  const bufStarting = new Set();
  function bufBrowseCancel() {
    const keep = bufPlayingProtectedKeys();
    for (const [k, entry] of [...bufRunning.entries()]) {
      if (entry.job && entry.job.lane === 'browse' && !keep.has(k)) bufAbortEntry(entry, { requeue: false });
    }
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (q && q.lane === 'browse' && !keep.has(q.key)) {
        bufQueued.splice(i, 1);
        if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
      }
    }
    bufBrowse = { id: 0, albumKey: '', keys: new Set(), done: new Set(), failed: new Set(), jobs: [] };
    bufAlbumEnsureQueued();
    bufPump();
    bufPaintIndicators();
  }

  // Same fast-start (light) choice used by playback (aqPlanStart) and browse MP3 prefetch.
  function bufFastStartVariant(url) {
    const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(url) : null;
    if (!plan) return null;
    const target = plan.target || { url };
    let start = target;
    if (plan.list && typeof iaPickVariant === 'function') {
      const small = iaPickVariant(plan.list, 'light');
      const ts = parseInt(target.size, 10) || 0;
      const cs = small ? (parseInt(small.size, 10) || 0) : 0;
      if (small && small.url && iaKey(small.url) !== iaKey(target.url) && (!ts || !cs || cs < ts)) start = small;
    }
    return start;
  }

  function bufBrowseAlbum(it) {
    if (!amvPrefetchOn()) return;
    const tracks = it && Array.isArray(it.tracks) ? it.tracks : [];
    const aid = String((it && (it.id || it.key || it.identifier)) || '');
    const aidKey = bufNormAlbumKey(aid);
    if (aidKey) bufOpenAlbum(aidKey);
    if (!tracks.length) { bufBrowseCancel(); return; }
    // exact same album already planned/prefetching: never abort or restart it
    if (bufBrowse.id && aidKey && bufNormAlbumKey(bufBrowse.albumKey) === aidKey) {
      bufAlbumEnsureQueued();
      bufPump();
      return;
    }
    // cancel any previous album's browse prefetch (never the protected playing track)
    const keep = bufPlayingProtectedKeys();
    for (const [k, entry] of [...bufRunning.entries()]) {
      if (entry.job && entry.job.lane === 'browse' && !keep.has(k)) bufAbortEntry(entry, { requeue: false });
    }
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (q && q.lane === 'browse' && !keep.has(q.key)) {
        bufQueued.splice(i, 1);
        if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
      }
    }
    bufAlbumEnsureQueued();
    const id = ++bufBrowseSeq;
    const jobs = [];
    const keys = new Set();
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (!t) continue;
      let targetUrl = t.url || '';
      if (!targetUrl && it && it.id && t.name && typeof iaFileUrl === 'function') targetUrl = iaFileUrl(it.id, t.name);
      if (!targetUrl || !isRemotePath(targetUrl)) continue;
      const fast = bufFastStartVariant(targetUrl);
      const startUrl = (fast && fast.url) ? fast.url : targetUrl;
      const k = iaKey(startUrl);
      if (!k || keys.has(k)) continue;
      keys.add(k);
      jobs.push({
        url: startUrl, key: k, meta: bufMetaForUrl(targetUrl, t),
        lane: 'browse', browseId: id, albumKey: aidKey, order: i, targetUrl,
        albumTitle: it.title || '', creator: it.creator || '',
      });
    }
    bufBrowse = { id, albumKey: aidKey, keys, done: new Set(), failed: new Set(), jobs };
    for (const job of jobs) {
      if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(job.key)) continue;
      if (bufRunning.has(job.key) || bufQueued.some((q) => q.key === job.key)) continue;
      bufQueued.push(job);
      if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(job); } catch (e) {} }
    }
    bufPump();
  }

  function bufPickNextBackgroundJob() {
    const keep = bufPlayingProtectedKeys();
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const job = bufQueued[i];
      if (job.lane === 'priority') continue;
      if (!bufJobStillValid(job, keep) || bufRunning.has(job.key)
        || (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(job.key))) bufQueued.splice(i, 1);
    }
    const flacQ = [];
    const browseQ = [];
    for (const job of bufQueued) {
      if (job.lane === 'flac' && !bufWindowStale) flacQ.push(job);
      else if (job.lane === 'browse') browseQ.push(job);
      else if (!job.lane && bufWindowKeys.has(job.key)) flacQ.push(job);
    }
    if (!flacQ.length && !browseQ.length) return null;
    let runFlac = 0, runBrowse = 0;
    for (const entry of bufRunning.values()) {
      const lane = entry.job && entry.job.lane;
      if (lane === 'flac') runFlac++;
      else if (lane === 'browse') runBrowse++;
    }
    if (flacQ.length && browseQ.length) {
      if (runFlac > runBrowse) return browseQ[0];
      return flacQ[0];
    }
    return flacQ.length ? flacQ[0] : browseQ[0];
  }

  function bufEnqueueJob(job) {
    if (!job || !job.key || !job.url) return false;
    const key = job.key;
    if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(key)) return false;
    if (bufRunning.has(key) || bufStarting.has(key)) return false;
    if (bufQueued.some((q) => q && q.key === key)) return false;
    const copy = Object.assign({}, job, { key, url: job.url });
    if (copy.lane === 'priority' || copy.priority || key === bufPriorityKey) bufQueued.unshift(copy);
    else bufQueued.push(copy);
    if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(copy); } catch (e) {} }
    bufPump();
    return true;
  }

  async function bufStartPriorityWait(job) {
    if (!job || !job.key || !job.url) return false;
    const key = job.key;
    if (bufRunning.has(key) || bufStarting.has(key)) return false;
    if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(key)) return false;
    bufStarting.add(key);
    if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(job); } catch (e) {} }
    let release = null;
    try {
      release = await dlSchedAcquire('buf:' + key, { kind: 'archive', priority: true });
    } finally {
      bufStarting.delete(key);
    }
    if (!release) return false;
    if ((typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(key)) || bufRunning.has(key)) { try { release(); } catch (e) {} return false; }
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      if (bufQueued[i] && bufQueued[i].key === key) bufQueued.splice(i, 1);
    }
    if (job.lane === 'priority' || job.priority || key === bufPriorityKey) {
      const ok = await bufStart(job, { release });
      return ok;
    }
    try { release(); } catch (e) {}
    return bufEnqueueJob(job);
  }

  function bufPump() {
    if (!amvCacheOn()) { bufQueued.length = 0; return; }
    if (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) return;
    if (!amvPrefetchOn()) {
      // prefetch off: only the playing track's HQ upgrade download may run
      for (let i = bufQueued.length - 1; i >= 0; i--) {
        const q = bufQueued[i];
        if (q && !(q.lane === 'priority' || q.priority)) {
          bufQueued.splice(i, 1);
          if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
        }
      }
    }
    const keep = bufPlayingProtectedKeys();
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      const q = bufQueued[i];
      if (!q) { bufQueued.splice(i, 1); continue; }
      if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(q.key)) {
        if (q.key === bufPriorityKey) bufReleasePriority(q.key);
        bufQueued.splice(i, 1);
        continue;
      }
      if (q.lane !== 'priority' && !q.priority && !bufJobStillValid(q, keep)) {
        bufQueued.splice(i, 1);
        if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
      }
    }
    if (bufForegroundActive()) { bufPaintIndicators(); return; }
    if (bufPriorityKey) {
      const k = bufPriorityKey;
      if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(k)) { bufReleasePriority(k); bufPaintIndicators(); }
      if (!bufPriorityKey) { bufPump(); return; }
      let qi = bufQueued.findIndex((q) => q && q.key === k);
      if (qi < 0 && !bufRunning.has(k) && !bufStarting.has(k) && bufPriorityUrl) {
        const pj = { url: bufPriorityUrl, key: k, meta: bufMetaForUrl(bufPriorityUrl), priority: true, lane: 'priority', albumKey: bufAlbumKeyFromUrl(bufPriorityUrl) };
        bufQueued.unshift(pj);
        if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(pj); } catch (e) {} }
        qi = 0;
      } else if (qi > 0) {
        const pj = bufQueued.splice(qi, 1)[0];
        bufQueued.unshift(pj);
        qi = 0;
      }
      if (qi === 0 && !bufRunning.has(k) && !bufStarting.has(k)) {
        const job = bufQueued[0];
        if (job) {
          const release = dlSchedTryAcquire('buf:' + k, { kind: 'archive', priority: true });
          if (release) bufStart(job, { release });
          else bufStartPriorityWait(job);
        }
      }
      bufPaintIndicators();
      return;
    }
    while (true) {
      const job = bufPickNextBackgroundJob();
      if (!job) break;
      bufStart(job);
      if (!bufRunning.has(job.key)) break;
    }
    bufPaintIndicators();
  }

  async function bufStart(job, opts) {
    if (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) {
      if (job && job.key && !bufQueued.some((q) => q && q.key === job.key)) bufQueued.push(job);
      return false;
    }
    if (!amvCacheOn()) return false;
    if (!amvPrefetchOn() && !(job && (job.lane === 'priority' || job.priority))) return false;
    if (!job || !job.key || !job.url || bufRunning.has(job.key)) return false;
    if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(job.key)) return false;
    const key = job.key;
    let release = opts && typeof opts.release === 'function' ? opts.release : null;
    if (!release) {
      release = dlSchedTryAcquire('buf:' + key, { kind: 'archive', priority: !!(job.lane === 'priority' || job.priority) });
      if (!release) {
        if (!bufQueued.some((q) => q && q.key === key)) {
          const copy = Object.assign({}, job, { key, url: job.url });
          if (copy.lane === 'priority' || copy.priority || key === bufPriorityKey) bufQueued.unshift(copy);
          else bufQueued.push(copy);
        }
        if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(job); } catch (e) {} }
        return false;
      }
    }
    for (let i = bufQueued.length - 1; i >= 0; i--) {
      if (bufQueued[i] && bufQueued[i].key === key) bufQueued.splice(i, 1);
    }
    let cp = bufCachePathFor(job.url);
    let name = bufBase(cp);
    const gen = ++bufGenSeq;
    const token = bufTokenFor(gen);
    const entry = {
      key, url: job.url, cachePath: cp, gen, token, aborted: false,
      source: job.lane === 'priority' || job.priority ? 'priority' : (job.lane || 'prefetch'),
      job, spawnPromise: null,
    };
    bufRunning.set(key, entry);
    if (typeof dlMgrRegisterBuf === 'function') { try { dlMgrRegisterBuf(Object.assign({}, job, { key, url: job.url }), 'downloading'); dlMgrMarkBufStarted(key); } catch (e) {} }
    bufPaintIndicators();
    let released = false;
    const rel = () => { if (!released) { released = true; try { release(); } catch (e) {} } };
    try { if (typeof amvMusicCacheReady !== 'undefined') await amvMusicCacheReady; } catch (e) {}
    if (!bufIsLive(entry)) {
      if (bufRunning.get(key) === entry) bufRunning.delete(key);
      rel();
      return false;
    }
    cp = bufCachePathFor(job.url);
    name = bufBase(cp);
    entry.cachePath = cp;
    try {
      try {
        if (await bufIsReady(job.url)) {
          if (!bufIsLive(entry)) return false;
          bufRunning.delete(key);
          bufReady.add(name);
          bufRemember(job.url, cp, job.meta);
          if (bufPriorityKey === key) bufReleasePriority(key);
          bufNotifyJobDone(key, true, entry.job || job);
          if (typeof dlMgrMarkBufDone === 'function') { try { dlMgrMarkBufDone(key, job.url, cp, job.meta); } catch (e) {} }
          bufPump();
          return true;
        }
      } catch (e) {}
      if (!bufIsLive(entry)) { if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} } return false; }
      try {
        if (typeof localMatchResolvePrefetchJob === 'function') {
          const lm = await localMatchResolvePrefetchJob(job);
          if (lm && lm.path) {
            if (!bufIsLive(entry)) { if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} } return false; }
            if (bufRunning.get(key) === entry) bufRunning.delete(key);
            if (bufPriorityKey === key) bufReleasePriority(key);
            if (typeof localMatchReportPrefetchReady === 'function') localMatchReportPrefetchReady(job, lm);
            if (typeof bufNotifyJobDone === 'function') bufNotifyJobDone(key, true, entry.job || job);
            return true;
          }
        }
      } catch (e) {}
      while (bufAborting.has(key)) { try { await bufAborting.get(key); } catch (e) {} }
      if (bufPriorityKey === key) {
        const pend = [...bufAborting.entries()].filter(([ak]) => ak !== key).map(([, p]) => p);
        for (const p of pend) { try { await p; } catch (e) {} }
      }
      if (!bufIsLive(entry)) { if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} } return false; }
      let sp = null;
      try {
        entry.spawnPromise = call('shell.spawn', { executable: '/bin/sh', args: ['-c', BUF_SCRIPT, 'amvbuf', bufDir(), name, job.url, token, String(bufExpectedSizeFor(job.url, job.meta) || ''), BUF_VALIDATE_PY] });
        sp = await entry.spawnPromise;
      } catch (e) { sp = null; }
      if (entry.aborted || !bufIsLive(entry)) {
        if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
        if (bufRunning.get(key) === entry) bufRunning.delete(key);
        return false;
      }
      if (!sp) {
        if (bufRunning.get(key) === entry) bufRunning.delete(key);
        if (bufPriorityKey === key) bufReleasePriority(key);
        bufNotifyJobDone(key, false, entry.job || job);
        if (typeof dlMgrMarkBufError === 'function') { try { dlMgrMarkBufError(key, 'spawn'); } catch (e) {} }
        return false;
      }
      const started = Date.now();
      let lastSize = -1, lastChange = Date.now(), missingPid = 0;
      while (true) {
        await new Promise((res) => setTimeout(res, 600));
        if (!bufIsLive(entry)) break;
        let isOk = false;
        try { isOk = await bufFileOk(cp); } catch (e) { isOk = false; }
        if (!bufIsLive(entry)) break;
        if (isOk) {
          bufRunning.delete(key);
          bufReady.add(name);
          bufRemember(job.url, cp, job.meta);
          if (typeof upgMarkTargetReady === 'function') upgMarkTargetReady(key);
          if (bufPriorityKey === key) bufReleasePriority(key);
          bufNotifyJobDone(key, true, entry.job || job);
          if (typeof dlMgrMarkBufDone === 'function') { try { dlMgrMarkBufDone(key, job.url, cp, job.meta); } catch (e) {} }
          bufScheduleSubstitute();
          bufEvict().catch(() => {});
          return true;
        }
        let sz = -1;
        try {
          const pi = await call('file.getInfo', { path: cp + '.part' });
          if (!bufIsLive(entry)) break;
          sz = pi && pi.exists ? pi.size : -1;
          if (sz !== lastSize) { lastSize = sz; lastChange = Date.now(); missingPid = 0; }
          if (!(pi && pi.exists)) {
            const pfi = await call('file.getInfo', { path: cp + '.pid' });
            if (!bufIsLive(entry)) break;
            if (!(pfi && pfi.exists)) missingPid++;
            else missingPid = 0;
          } else missingPid = 0;
        } catch (e) {}
        if (missingPid >= 2) {
          if (typeof dlMgrMarkBufError === 'function') { try { dlMgrMarkBufError(key, 'missing'); } catch (e) {} }
          // make sure any child is gone and the partial file is removed
          try { bufAbortEntry(entry, { requeue: false }); if (entry.abortPromise) await entry.abortPromise; } catch (e) {}
          bufNotifyJobDone(key, false, entry.job || job);
          return false;
        }
        if (Date.now() - lastChange > 75000 || Date.now() - started > 1800000) {
          if (typeof dlMgrMarkBufError === 'function') { try { dlMgrMarkBufError(key, 'timeout'); } catch (e) {} }
          try { bufAbortEntry(entry, { requeue: false }); if (entry.abortPromise) await entry.abortPromise; } catch (e) {}
          bufNotifyJobDone(key, false, entry.job || job);
          return false;
        }
      }
      if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
      if (entry._dmCancelled || (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(key))) return false;
      return false;
    } finally {
      if (entry.abortPromise) { try { await entry.abortPromise; } catch (e) {} }
      if (bufRunning.get(key) === entry) bufRunning.delete(key);
      rel();
      bufPaintIndicators();
    }
  }

  function bufExpectedSizeFor(url, meta) {
    const m = Number(meta && meta.size) || 0;
    if (m > 0) return Math.floor(m);
    try {
      const list = typeof iaVariantsOf === 'function' ? iaVariantsOf(url) : null;
      if (list) { const v = list.find((x) => x && iaKey(x.url) === iaKey(url)); const n = v ? (parseInt(v.size, 10) || 0) : 0; if (n > 0) return n; }
    } catch (e) {}
    return 0;
  }

  function bufMetaForUrl(url, hint) {
    const am = archiveMetaFor(url) || {};
    const h = hint || {};
    return {
      title: decodeDisplayText(h.title || am.title || ''), artist: decodeDisplayText(h.artist || am.artist || ''), album: decodeDisplayText(h.album || am.album || ''),
      coverUrl: h.coverUrl || am.coverUrl || '', identifier: h.identifier || am.identifier || archiveIdFromUrl(url) || '',
      duration: h.duration || 0, size: h.size || 0, format: h.format || am.format || '',
    };
  }

  // Ordered list around the playing track: [{ path, url, index, title, ... }]
  async function bufSequence() {
    if (!track || state === 'stopped') return null;
    if (typeof aqBufSequence === 'function') { const qs = aqBufSequence(); if (qs) return qs; }
    const curRaw = String(track.absolutePath || track.path || track.handle || '');
    const curUrl = getOriginalUrl(curRaw);
    const curK = isRemotePath(curUrl) ? iaKey(curUrl) : '';
    const loc = await call('playback.getCurrentTrackIndex');
    if (loc && loc.found && loc.playlistGuid) {
      const r = await call('playlist.getTracks', { playlistGuid: loc.playlistGuid, start: 0, count: 5000, fields: ['path', 'absolutePath', 'title', 'artist', 'album', 'duration'] });
      const rows = r && Array.isArray(r.tracks) ? r.tracks : [];
      let idx = typeof loc.index === 'number' ? loc.index : -1;
      const same = (t) => {
        const p = String(t.absolutePath || t.path || '');
        if (bufNormPath(p) === bufNormPath(curRaw)) return true;
        return !!(curK && iaKey(getOriginalUrl(p)) === curK);
      };
      if (idx < 0 || idx >= rows.length || !same(rows[idx])) idx = rows.findIndex(same);
      if (idx >= 0) {
        return { guid: loc.playlistGuid, index: idx, rows: rows.map((t, i) => {
          const p = String(t.absolutePath || t.path || '');
          return { index: i, path: p, url: getOriginalUrl(p), title: decodeDisplayText(t.title || ''), artist: decodeDisplayText(t.artist || ''), album: decodeDisplayText(t.album || ''), duration: t.duration || 0 };
        }) };
      }
    }
    // fallback: loaded Archive.org album
    if (curK && ia.item && Array.isArray(ia.item.tracks)) {
      const i = ia.item.tracks.findIndex((t) => iaKey(t.url) === curK || (t.names || []).some((n) => iaKey(iaFileUrl(ia.item.id, n)) === curK));
      if (i >= 0) return { guid: '', index: i, rows: ia.item.tracks.map((t, j) => ({ index: j, path: t.url, url: t.url, title: t.title, artist: t.artist || ia.item.creator, album: ia.item.title, duration: t.duration, size: t.size, identifier: ia.item.id, coverUrl: ia.item.coverUrl })) };
    }
    // fallback: favorites
    if (curK && favorites.length) {
      const i = favorites.findIndex((f) => f.key === 'u:' + curK);
      if (i >= 0) return { guid: '', index: i, rows: favorites.map((f, j) => ({ index: j, path: f.path, url: f.path, title: f.title, artist: f.artist, album: f.album, duration: f.duration, identifier: f.archiveIdentifier, coverUrl: f.coverUrl })) };
    }
    return null;
  }

  const BUF_ORDER = [1, 2, -1, 3, -2, 4, -3, 5, -4, -5];
  let bufSeqToken = 0;
  let bufLastSeq = null;
  async function bufUpdateWindow() {
    const token = ++bufSeqToken;
    const seq = await bufSequence();
    if (token !== bufSeqToken) return;
    bufLastSeq = seq;
    const curRaw = track ? String(track.absolutePath || track.path || track.handle || '') : '';
    const curUrl = getOriginalUrl(curRaw);
    bufCurrentKey = isRemotePath(curUrl) ? iaKey(curUrl) : '';
    // badge window (kept for the BUFFER x/y indicator and eviction guard)
    const win = new Set();
    if (bufCurrentKey) win.add(bufCurrentKey);
    const playingArchive = !!bufCurrentKey || (seq && seq.rows.some((r) => isRemotePath(r.url)));
    if (seq && playingArchive) {
      for (const off of BUF_ORDER) {
        const j = seq.index + off;
        if (j < 0 || j >= seq.rows.length) continue;
        const r = seq.rows[j];
        if (!isRemotePath(r.url) || isBufPath(r.url)) continue;
        const k = iaKey(r.url);
        if (k) win.add(k);
      }
    }
    bufWindowKeys = win;
    // plan rolling batches of 10 through the whole current album
    bufUpdateAlbumPlan(seq);
    bufWindowStale = false;
    bufPump();
    bufScheduleSubstitute();
    bufEvict().catch(() => {});
    updateBufBadge();
  }
  let bufWinTimer = 0;
  function scheduleBufWindow(delay) {
    if (!amvPrefetchOn()) return;
    if (bufWinTimer) clearTimeout(bufWinTimer);
    bufWinTimer = setTimeout(() => { bufWinTimer = 0; bufUpdateWindow().catch(() => {}); }, delay || 400);
  }

  // ---- substitute cached files into the playing playlist (never the currently playing row) ----
  let bufSubTimer = 0, bufSubBusy = false;
  function bufScheduleSubstitute() {
    if (bufSubTimer) clearTimeout(bufSubTimer);
    bufSubTimer = setTimeout(() => { bufSubTimer = 0; bufSubstitute().catch(() => {}); }, 250);
  }
  async function bufReplaceRow(guid, i, newPath) {
    const before = await readPlaylistPaths(guid);
    const n = before.length;
    if (i < 0 || i >= n) return false;
    const r = await call('playlist.addPaths', { playlistGuid: guid, paths: [newPath] });
    if (!r || !r.addedCount) return false;
    const after = await readPlaylistPaths(guid);
    if (after.length !== n + 1) return false;
    const order = [];
    for (let j = 0; j < i; j++) order.push(j);
    order.push(n);
    for (let j = i; j < n; j++) order.push(j);
    const ro = await call('playlist.reorder', { playlistGuid: guid, newOrder: order });
    if (!ro) return false;
    await call('playlist.removeTracks', { playlistGuid: guid, items: [i + 1] });
    return true;
  }
  async function bufSubstitute() {
    return; // local-first queue handles playback; do not rewrite playlists
    if (bufSubBusy) return;
    bufSubBusy = true;
    try {
      const loc = await call('playback.getCurrentTrackIndex');
      if (!loc || !loc.found || !loc.playlistGuid) return;
      const guid = loc.playlistGuid;
      const rows = await readPlaylistPaths(guid);
      const playingIdx = typeof loc.index === 'number' ? loc.index : -1;
      // work from the end so indices of earlier rows stay valid
      for (let i = rows.length - 1; i >= 0; i--) {
        if (i === playingIdx) continue;
        const p = rows[i];
        if (isBufPath(p)) {
          const orig = getOriginalUrl(p);
          if (!isRemotePath(orig)) continue;
          const k = iaKey(orig);
          const gone = !(await bufFileOk(bufNormPath(p)));
          if (gone) {
            // never re-add the remote URL (would trigger Processing Files); drop nothing, just leave it
          }
          continue;
        }
        if (!isRemotePath(p)) continue;
        const k = iaKey(p);
        if (!bufWindowKeys.has(k)) continue;
        if (await bufIsReady(p)) {
          const cp = bufCachePathFor(p);
          bufRemember(p, cp, bufMetaForUrl(p));
          await bufReplaceRow(guid, i, cp);
        }
      }
    } finally { bufSubBusy = false; }
    bufPaintIndicators();
  }

  // ---- eviction: keep cache <= 5 GB, least-recently used first, never current / window / running ----
  function bufNormEntries(ls) {
    if (!ls) return [];
    if (Array.isArray(ls.entries)) return ls.entries.filter((e) => e && !e.dir).map((e) => ({ name: String(e.path || e.name || '').split('/').pop(), size: e.size, modified: e.modified }));
    // foo_js_panel file.list returns { files: [names], directories, items }
    const arr = Array.isArray(ls.files) ? ls.files : (Array.isArray(ls.items) ? ls.items : []);
    return arr.map((x) => (typeof x === 'string' ? { name: x.split('/').pop() } : { name: String((x && (x.path || x.name)) || '').split('/').pop(), size: x && x.size, modified: x && x.modified, dir: x && x.dir })).filter((e) => e.name && !e.dir);
  }
  async function bufFileStat(nm, e) {
    let size = Number(e && e.size), modified = Number(e && e.modified) || 0;
    if (!(Number.isFinite(size) && size > 0) || !modified) {
      const gi = await call('file.getInfo', { path: bufDir() + '/' + nm });
      if (gi && gi.exists) {
        if (!(Number.isFinite(size) && size > 0)) size = Number(gi.size);
        if (!modified) modified = Number(gi.modified) || 0;
      }
    }
    return { size: Number.isFinite(size) && size > 0 ? size : 0, modified };
  }
  let bufEvictBusy = false;
  async function bufEvict() {
    if (bufEvictBusy) return;
    bufEvictBusy = true;
    try {
      const ls = await call('file.list', { path: bufDir() });
      const entries = bufNormEntries(ls);
      const files = [];
      // stale .part / .pid files older than 1 hour
      for (const e of entries) {
        const nm = e.name;
        if (/\.(part|pid|abort)$/i.test(nm)) {
          const st = await bufFileStat(nm, e);
          if (st.modified && Date.now() - st.modified > 3600000) await call('file.delete', { path: bufDir() + '/' + nm, moveToTrash: false });
          continue;
        }
        const st = await bufFileStat(nm, e);
        const url = bufMap.byCache[nm] || '';
        const k = url ? iaKey(url) : '';
        const rec = k ? bufMap.byUrl[k] : null;
        let size = st.size;
        if (!(size > 0) && rec && Number(rec.size) > 0) size = Number(rec.size);
        files.push({ nm, k, size, at: (rec && rec.cachedAt) || st.modified || 0 });
      }
      let totalBytes = files.reduce((a, f) => a + f.size, 0);
      const maxBytes = (typeof bufMaxBytes === 'function') ? bufMaxBytes() : (5 * 1024 * 1024 * 1024);
      const curRaw = track ? String(track.absolutePath || track.path || '') : '';
      const curName = isBufPath(curRaw) ? bufBase(curRaw) : '';
      // protect the playing track, the current FLAC batch, the opened album's browse prefetch and all running/queued jobs
      const protectedKeys = new Set();
      if (bufCurrentKey) protectedKeys.add(bufCurrentKey);
      if (bufAlbum.sig) {
        if (bufAlbum.curKey) protectedKeys.add(bufAlbum.curKey);
        for (const m of bufAlbum.batch || []) protectedKeys.add(m.key);
      }
      if (bufBrowse.id) for (const k of bufBrowse.keys) protectedKeys.add(k);
      for (const q of bufQueued) if (q && q.key) protectedKeys.add(q.key);
      for (const r of bufRunning.values()) if (r && r.key) protectedKeys.add(r.key);
      const runSharedEvict = async () => {
        if (typeof amvMusicCacheEvict !== 'function') return;
        const runningPaths = [...bufRunning.values()].map((r) => r && r.cachePath).filter(Boolean);
        const windowPaths = [];
        try {
          for (const k of bufWindowKeys) {
            const url = bufMap.byUrl[k] && bufMap.byUrl[k].url;
            const cp = (bufMap.byUrl[k] && bufMap.byUrl[k].cachePath) || (url && typeof bufCachePathFor === 'function' ? bufCachePathFor(url) : '');
            if (cp) windowPaths.push(cp);
          }
        } catch (e) {}
        await amvMusicCacheEvict({ playingPath: curRaw, runningPaths, windowPaths });
      };
      if (totalBytes <= maxBytes) {
        await runSharedEvict();
        return;
      }
      const cand = files.filter((c) => c.nm !== curName && !(c.k && (bufWindowKeys.has(c.k) || protectedKeys.has(c.k))) && ![...bufRunning.values()].some((r) => bufBase(r.cachePath) === c.nm));
      cand.sort((a, b) => a.at - b.at);
      const victims = [];
      for (const c of cand) {
        if (totalBytes <= maxBytes) break;
        victims.push(c);
        totalBytes -= c.size;
      }
      if (!victims.length) {
        await runSharedEvict();
        return;
      }
      const names = new Set(victims.map((v) => v.nm));
      const all = await call('playlist.getAll');
      const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
      const loc = await call('playback.getCurrentTrackIndex');
      for (const l of lists) {
        const rows = await readPlaylistPaths(l.guid);
        for (let i = rows.length - 1; i >= 0; i--) {
          if (!isBufPath(rows[i]) || !names.has(bufBase(rows[i]))) continue;
          if (loc && loc.found && loc.playlistGuid === l.guid && loc.index === i) continue;
          const orig = getOriginalUrl(rows[i]);
          if (isRemotePath(orig)) await bufReplaceRow(l.guid, i, orig);
        }
      }
      for (const v of victims) {
        await call('file.delete', { path: bufDir() + '/' + v.nm, moveToTrash: false });
        bufReady.delete(v.nm);
        const url = bufMap.byCache[v.nm];
        delete bufMap.byCache[v.nm];
        if (url) { const k = iaKey(url); if (bufMap.byUrl[k]) delete bufMap.byUrl[k].cachePath; }
      }
      saveBufMap();
      bufPaintIndicators();
      await runSharedEvict();
    } finally { bufEvictBusy = false; }
  }
  // LRU touch: a cached file that is played is marked as recently used
  function bufTouchCurrent() {
    if (!track || state === 'stopped') return;
    const raw = String(track.absolutePath || track.path || '');
    let nm = '';
    if (isBufPath(raw)) nm = bufBase(raw);
    else {
      const u = getOriginalUrl(raw);
      if (!isRemotePath(u)) return;
      const rec = bufMap.byUrl[iaKey(u)];
      if (rec && rec.cachePath) nm = bufBase(rec.cachePath);
    }
    const url = nm && bufMap.byCache[nm];
    if (!url) return;
    const k = iaKey(url);
    if (bufMap.byUrl[k]) { bufMap.byUrl[k].cachedAt = Date.now(); saveBufMap(); }
  }

  // ---- play a specific playlist row, preferring the cached copy ----
  async function bufPlayPlaylistRow(guid, index) {
    try {
      if (window.__amvNowPlaying && typeof window.__amvNowPlaying.adoptPlaylist === 'function') {
        await window.__amvNowPlaying.adoptPlaylist(guid, index, undefined, { deferPrune: true, targetIndex: true }).catch(() => {});
      }
    } catch (e) {}
    if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
    if (typeof upgPrepareRow === 'function') { try { await upgPrepareRow(guid, index); } catch (e) {} }
    const rows = await readPlaylistPaths(guid);
    const p = rows[index];
    if (p && isRemotePath(p) && !isBufPath(p) && await bufIsReady(p)) {
      const cp = bufCachePathFor(p);
      bufRemember(p, cp, bufMetaForUrl(p));
      if (await bufReplaceRow(guid, index, cp)) {
        await call('playlist.playTrack', { playlistGuid: guid, index });
        return true;
      }
    }
    await call('playlist.playTrack', { playlistGuid: guid, index });
    return false;
  }

  async function bufStep(dir) {
    try {
      const sh = /^(shuffle|random)/.test(order.name || '');
      const loc = await call('playback.getCurrentTrackIndex');
      if (sh || !loc || !loc.found || !loc.playlistGuid) throw new Error('native');
      const guid = loc.playlistGuid;
      const rows = await readPlaylistPaths(guid);
      let j = loc.index + dir;
      if (j < 0 || j >= rows.length) throw new Error('native');
      const p = rows[j];
      const u = getOriginalUrl(p);
      if (!isRemotePath(u)) throw new Error('native');
      await bufPlayPlaylistRow(guid, j);
    } catch (e) {
      if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
      await call(dir > 0 ? 'playback.next' : 'playback.previous');
    }
  }

  // ---- indicators ----
  function bufStateForUrl(url) {
    const u = getOriginalUrl(url);
    if (!isRemotePath(u)) return '';
    const k = iaKey(u);
    if (bufReady.has(bufBase(bufCachePathFor(u)))) return 'ready';
    if (bufRunning.has(k)) return 'loading';
    // a different variant of the same track (e.g. fast-start MP3) is downloading
    const list = typeof iaVariantsOf === 'function' ? iaVariantsOf(u) : null;
    if (list && list.some((v) => bufRunning.has(iaKey(v.url)))) return 'loading';
    return '';
  }
  function bufRunningKeyFor(url) {
    const u = getOriginalUrl(url);
    const k = iaKey(u);
    if (bufRunning.has(k)) return k;
    const list = typeof iaVariantsOf === 'function' ? iaVariantsOf(u) : null;
    const v = list && list.find((x) => bufRunning.has(iaKey(x.url)));
    return v ? iaKey(v.url) : k;
  }
  function bufRunningUrlFor(url) {
    const rk = bufRunningKeyFor(url);
    const job = bufRunning.get(rk);
    return job ? job.url : getOriginalUrl(url);
  }
  // ---- live progress of background pre-buffer downloads (.part size / expected size) ----
  const bufProgress = new Map(); // urlKey -> bytes downloaded so far
  function bufExpectedSize(url, hint) {
    if (hint > 0) return hint;
    const k = iaKey(url);
    if (ia.item && Array.isArray(ia.item.tracks)) {
      const t = ia.item.tracks.find((x) => iaKey(x.url) === k);
      if (t && t.size > 0) return t.size;
    }
    const list = typeof iaVariantsOf === 'function' ? iaVariantsOf(url) : null;
    const v = list && list.find((x) => iaKey(x.url) === k);
    if (v && v.size > 0) return v.size;
    if (activeArchiveQueue && Array.isArray(activeArchiveQueue.items)) {
      const q = activeArchiveQueue.items.find((x) => x.url && iaKey(x.url) === k);
      if (q && q.size > 0) return q.size;
    }
    const rec = bufMap.byUrl[k];
    if (rec && rec.size > 0) return rec.size;
    return 0;
  }
  function bufProgressPct(url, hint) {
    const k = iaKey(getOriginalUrl(url));
    const total = bufExpectedSize(getOriginalUrl(url), hint);
    const got = bufProgress.get(k);
    if (!(total > 0) || got === undefined) return null;
    return Math.max(0, Math.min(99, Math.floor((got / total) * 100)));
  }
  let bufProgTimer = 0;
  function bufEnsureProgressPoll() {
    if (bufProgTimer || document.hidden) return;
    bufProgTimer = setInterval(async () => {
      if (document.hidden) return;
      if (!bufRunning.size) { clearInterval(bufProgTimer); bufProgTimer = 0; bufProgress.clear(); return; }
      for (const [k, job] of [...bufRunning.entries()]) {
        const pi = await call('file.getInfo', { path: job.cachePath + '.part' });
        if (pi && pi.exists && typeof pi.size === 'number') bufProgress.set(k, pi.size);
      }
      bufPaintIndicators();
    }, 280);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (bufProgTimer) { clearInterval(bufProgTimer); bufProgTimer = 0; }
    } else if (bufRunning.size) {
      bufEnsureProgressPoll();
    }
  });
  function updateBufBadge() {
    let b = document.getElementById('bufBadge');
    if (!amvCacheOn()) { if (b) b.remove(); return; }
    const curRaw = track && state !== 'stopped' ? String(track.absolutePath || track.path || '') : '';
    const u = getOriginalUrl(curRaw);
    if (!curRaw || !isRemotePath(u)) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.id = 'bufBadge'; b.className = 'badge bufBadge'; }
    let ready = 0, total = 0;
    for (const k of bufWindowKeys) {
      if (k === bufCurrentKey) continue;
      total++;
      const rec = bufMap.byUrl[k];
      if (rec && rec.cachePath && bufReady.has(bufBase(rec.cachePath))) ready++;
    }
    if (isBufPath(curRaw)) {
      const ou = getOriginalUrl(curRaw);
      const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(ou) : null;
      const isTarget = !plan || iaKey(plan.target.url) === iaKey(ou);
      if (isTarget && iaQuality !== 'light' && iaIsLossless({ name: ou.split('?')[0], format: '' }) && iaQuality === 'lossless') { b.textContent = '⚡ LOSSLESS'; b.title = T('buf.losslessTitle'); }
      else if (isTarget && iaQuality === 'high') { b.textContent = '⚡ ' + iaFmtLabel({ name: ou.split('?')[0], format: '' }); b.title = T('buf.highTitle'); }
      else { b.textContent = '⚡ BUFFERED'; b.title = T('buf.localTitle'); }
    }
    else if (typeof isStrPath === 'function' && isStrPath(curRaw)) {
      // stream proxy disabled: never show the STREAM badge
      if (amvStreamProxyOn()) { b.textContent = '⚡ STREAM'; b.title = T('buf.streamTitle'); }
      else { b.textContent = 'BUFFER ' + ready + '/' + total; b.title = T('buf.preCountTitle', { ready: ready, total: total }); }
    }
    else { b.textContent = 'BUFFER ' + ready + '/' + total; b.title = T('buf.preCountTitle', { ready: ready, total: total }); }
    const first = badgesEl.firstChild;
    if (b.parentNode !== badgesEl) badgesEl.insertBefore(b, first);
    if (typeof setBadgeFonts === 'function') setBadgeFonts();
  }
  try { if (typeof dlSchedOnPump === 'function') dlSchedOnPump(bufPump); } catch (e) {}
