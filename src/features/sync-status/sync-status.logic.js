  // ======================= Unified cross-screen sync / download status hub =======================
  const syncStatusRecords = new Map(); // canonicalId -> record
  const syncStatusAliasToId = new Map(); // alias -> canonicalId

  function syncStatusNormPath(p) {
    if (typeof bufNormPath === 'function') return bufNormPath(p);
    return String(p || '');
  }

  function syncStatusArchiveStemAlias(url) {
    let u = String(url || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) return '';
    if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u) || u;
    const m = /archive\.org\/download\/([^/?#]+)\/([^?#]+)/i.exec(u);
    if (!m) return '';
    let id = m[1];
    let file = m[2];
    try { id = decodeURIComponent(id); } catch (e) {}
    try { file = decodeURIComponent(file); } catch (e) {}
    const stem = typeof iaQualityStem === 'function' ? iaQualityStem(file) : String(file || '').replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase();
    if (!stem) return '';
    return 'iastem:' + String(id).toLowerCase() + '/' + stem;
  }

  function syncStatusLinkVariants(url) {
    const aliases = new Set();
    const u = url ? String(url) : '';
    if (!u || typeof iaVariantsOf !== 'function') return aliases;
    let list;
    try { list = iaVariantsOf(u); } catch (e) { list = null; }
    if (!list || !list.length) return aliases;
    for (const v of list) {
      if (!v || !v.url) continue;
      const vu = String(v.url);
      if (typeof iaKey === 'function') {
        const k = iaKey(vu);
        if (k) aliases.add('ia:' + k);
      }
      const sa = syncStatusArchiveStemAlias(vu);
      if (sa) aliases.add(sa);
    }
    return aliases;
  }

  const SYNC_DIRECT_ALIAS_RE = /^(?:dc|dckey|iastem|path|ia|archive|str|trk|buf|raw):/i;

  function syncStatusAddDirectAlias(set, v) {
    if (v == null) return;
    const s = String(v).trim();
    if (!s) return;
    if (SYNC_DIRECT_ALIAS_RE.test(s)) set.add(s);
  }

  // Canonical key resolver: one track-like shape -> one meta accepted by the alias store.
  // Accepts { url / remoteUrl }, { dcXh + dcH (+ dcKey) }, transfer.it keys (dckey),
  // localPath / path, iastem:/dc:/dckey: aliases, playlist rows with _dcAlbum/_dcTrack.
  function syncStatusTrackMeta(subject) {
    if (subject == null) return null;
    if (typeof subject === 'string') {
      const s = subject.trim();
      if (!s) return null;
      if (SYNC_DIRECT_ALIAS_RE.test(s)) return { directKey: s };
      if (/^https?:\/\//i.test(s)) return { url: s };
      return { localPath: s };
    }
    if (typeof subject !== 'object') return null;
    const t = subject;
    const meta = {};
    const dcAlbum = t._dcAlbum || t.dcAlbum || null;
    const dcTrack = t._dcTrack || t.dcTrack || null;
    const hasDcFields = t.dcXh != null || dcAlbum != null || t.dcH != null || t.h != null || t.kind === 'track';
    const dcXh = t.dcXh != null ? t.dcXh : (t.xh != null && (t.dcH != null || t.h != null) ? t.xh : (dcAlbum && dcAlbum.xh != null ? dcAlbum.xh : null));
    const dcH = t.dcH != null ? t.dcH : (dcTrack && dcTrack.h != null ? dcTrack.h : (dcXh != null && t.h != null ? t.h : null));
    const rawKey = t.dcKey != null ? t.dcKey : (dcTrack && dcTrack.key != null ? dcTrack.key : (hasDcFields && t.key != null && !/^https?:\/\//i.test(String(t.key)) ? t.key : ''));
    if (dcXh != null && dcH != null) { meta.dcXh = dcXh; meta.dcH = dcH; }
    if (rawKey) meta.dcKey = rawKey;
    if (t.streamId) meta.streamId = t.streamId;
    if (t.trackKey) meta.trackKey = t.trackKey;
    if (t.identifier && t.file) { meta.identifier = t.identifier; meta.file = t.file; }

    const directList = [];
    const pushDirect = (v) => {
      if (v == null) return;
      if (Array.isArray(v)) { for (const x of v) pushDirect(x); return; }
      const s = String(v).trim();
      if (s && SYNC_DIRECT_ALIAS_RE.test(s)) directList.push(s);
    };
    if (t.directKey) pushDirect(t.directKey);
    if (t.canonicalKey) pushDirect(t.canonicalKey);
    if (t.canonicalId) pushDirect(t.canonicalId);
    if (t.statusKey) pushDirect(t.statusKey);
    if (t.iastem) pushDirect(/^iastem:/i.test(String(t.iastem)) ? t.iastem : 'iastem:' + t.iastem);
    if (Array.isArray(t.aliases)) for (const a of t.aliases) {
      if (typeof a === 'string' && SYNC_DIRECT_ALIAS_RE.test(a.trim())) directList.push(a.trim());
    }
    if (t.key != null && SYNC_DIRECT_ALIAS_RE.test(String(t.key).trim())) directList.push(String(t.key).trim());
    if (typeof t.id === 'string' && SYNC_DIRECT_ALIAS_RE.test(t.id.trim())) directList.push(t.id.trim());
    if (directList.length) meta.aliases = directList;

    const urlCandidates = [t.url, t.remoteUrl, t._remoteUrl, t._statusUrl, t.mp3Url, t.flacUrl, t.upgradeUrl, t.altUrl]
      .filter((x) => x && /^https?:\/\//i.test(String(x)));
    if (urlCandidates.length) meta.url = String(urlCandidates[0]);
    const extra = [];
    for (const x of urlCandidates.slice(1)) extra.push(String(x));
    const pathCandidates = [t.localPath, t.absolutePath, t.local].filter(Boolean);
    let localPath = pathCandidates.length ? String(pathCandidates[0]) : '';
    if (!localPath && t.path && !/^https?:\/\//i.test(String(t.path))) localPath = String(t.path);
    if (localPath) meta.localPath = localPath;
    if (t.path && /^https?:\/\//i.test(String(t.path)) && !meta.url) meta.url = String(t.path);
    if (extra.length) meta.extraUrls = extra;
    return meta;
  }

  function syncStatusAliasesFor(meta) {
    const aliases = new Set();
    const m = meta && typeof meta === 'object' ? meta : { url: meta };
    if (Array.isArray(m.aliases)) {
      for (const a of m.aliases) {
        const s = a == null ? '' : String(a).trim();
        if (!s) continue;
        if (SYNC_DIRECT_ALIAS_RE.test(s)) aliases.add(s);
        else if (/^https?:\/\//i.test(s)) aliases.add(s);
        else { const lp = syncStatusNormPath(s); if (lp) aliases.add('path:' + lp); }
      }
    }
    if (m.directKey) syncStatusAddDirectAlias(aliases, m.directKey);
    const url = m.url || m.remoteUrl || m._remoteUrl || '';
    if (url) syncStatusAddDirectAlias(aliases, url);
    const path = m.path || m.localPath || m._localPath || m.absolutePath || m.local || '';
    const extraSource = [m.mp3Url, m.flacUrl, m.upgradeUrl, m.altUrl, m._remoteUrl, m._statusUrl]
      .concat(Array.isArray(m.extraUrls) ? m.extraUrls : []);
    const extraUrls = extraSource.filter(Boolean);
    for (const eu of extraUrls) {
      syncStatusAddDirectAlias(aliases, eu);
      if (typeof iaKey === 'function') {
        const ek = iaKey(eu);
        if (ek) aliases.add('ia:' + ek);
      }
      const esa = syncStatusArchiveStemAlias(eu);
      if (esa) aliases.add(esa);
      for (const va of syncStatusLinkVariants(eu)) aliases.add(va);
    }
    if (url && typeof iaKey === 'function') {
      const k = iaKey(url);
      if (k) aliases.add('ia:' + k);
    }
    const stemUrl = url || (typeof getOriginalUrl === 'function' ? getOriginalUrl(path) : '');
    const stemA = syncStatusArchiveStemAlias(stemUrl);
    if (stemA) aliases.add(stemA);
    for (const va of syncStatusLinkVariants(stemUrl)) aliases.add(va);
    if (path) {
      const ou = typeof getOriginalUrl === 'function' ? getOriginalUrl(path) : path;
      if (ou && typeof iaKey === 'function') {
        const k2 = iaKey(ou);
        if (k2) aliases.add('ia:' + k2);
      }
      if (typeof isBufPath === 'function' && isBufPath(path) && typeof iaKey === 'function') {
        const k3 = iaKey(ou || path);
        if (k3) aliases.add('buf:' + k3);
      }
      const lp = syncStatusNormPath(path);
      if (lp) aliases.add('path:' + lp);
    }
    if (m.identifier && m.file) aliases.add('archive:' + String(m.identifier) + '/' + String(m.file));
    const dcAlbum = m._dcAlbum || m.dcAlbum || null;
    const dcTrack = m._dcTrack || m.dcTrack || null;
    const hasDcFields = m.dcXh != null || dcAlbum != null || m.dcH != null || m.h != null;
    const dcXh = m.dcXh != null ? m.dcXh : (m.xh != null && (m.dcH != null || m.h != null) ? m.xh : (dcAlbum && dcAlbum.xh != null ? dcAlbum.xh : null));
    const dcH = m.dcH != null ? m.dcH : (dcTrack && dcTrack.h != null ? dcTrack.h : (dcXh != null && m.h != null ? m.h : null));
    const dcKey = m.dcKey != null ? m.dcKey : (dcTrack && dcTrack.key != null ? dcTrack.key : (hasDcFields && m.key != null && !/^https?:\/\//i.test(String(m.key)) ? m.key : ''));
    if (dcXh != null && dcH != null) aliases.add('dc:' + String(dcXh) + ':' + String(dcH));
    if (dcKey) aliases.add('dckey:' + String(dcKey));
    if (m.streamId) aliases.add('str:' + String(m.streamId));
    if (m.trackKey) aliases.add('trk:' + String(m.trackKey));
    return [...aliases];
  }

  function syncStatusTrackAliases(subject) {
    return syncStatusAliasesFor(syncStatusTrackMeta(subject));
  }

  function syncStatusTrackKey(subject) {
    const aliases = syncStatusTrackAliases(subject);
    for (const a of aliases) {
      const id = syncStatusAliasToId.get(a);
      if (id) return id;
    }
    return aliases[0] || '';
  }

  function syncStatusRemoteUrlFor(subject, meta) {
    if (meta && meta.url && /^https?:\/\//i.test(String(meta.url))) return String(meta.url);
    if (typeof subject === 'string' && /^https?:\/\//i.test(subject)) return subject;
    if (subject && typeof subject === 'object') {
      for (const k of ['url', 'remoteUrl', '_remoteUrl', '_statusUrl', 'path', 'localPath', 'local', 'absolutePath']) {
        const v = subject[k];
        if (!v) continue;
        const s = String(v);
        if (/^https?:\/\//i.test(s)) return s;
        if (typeof getOriginalUrl === 'function') {
          const ou = getOriginalUrl(s);
          if (ou && /^https?:\/\//i.test(ou)) return ou;
        }
      }
    }
    if (meta) {
      const p = meta.path || meta.localPath || meta.url || '';
      if (p) {
        const s = String(p);
        if (/^https?:\/\//i.test(s)) return s;
        if (typeof getOriginalUrl === 'function') {
          const ou = getOriginalUrl(s);
          if (ou && /^https?:\/\//i.test(ou)) return ou;
        }
      }
    }
    return '';
  }

  function syncStatusBatchFromMeta(meta) {
    const m = meta && typeof meta === 'object' ? meta : {};
    if (m.batch) return String(m.batch);
    if (m.dcXh != null) return 'dc:' + String(m.dcXh);
    for (const u of [m.url, m.remoteUrl, m._remoteUrl, m.mp3Url, m.flacUrl]) {
      if (!u || !/^https?:\/\//i.test(String(u))) continue;
      const mm = /archive\.org\/(?:download|details)\/([^/?#]+)/i.exec(String(u));
      if (mm && mm[1]) {
        try { return 'archive:' + decodeURIComponent(mm[1]).toLowerCase(); } catch (e) { return 'archive:' + String(mm[1]).toLowerCase(); }
      }
    }
    return '';
  }

  function syncStatusLinkAlias(fromMeta, toMeta) {
    const toId = syncStatusCanonicalId(toMeta);
    const fromAliases = syncStatusAliasesFor(fromMeta);
    const prev = syncStatusRecords.get(toId) || syncStatusEmpty();
    syncStatusRegisterAliases(toId, fromAliases, prev);
    if (syncStatusRecords.has(toId)) {
      const rec = syncStatusRecords.get(toId);
      rec.aliases = syncStatusRegisterAliases(toId, fromAliases, rec);
      syncStatusRecords.set(toId, rec);
    }
    return toId;
  }

  function syncStatusCanonicalId(meta) {
    const aliases = syncStatusAliasesFor(meta);
    for (const a of aliases) {
      const id = syncStatusAliasToId.get(a);
      if (id) return id;
    }
    if (aliases.length) return aliases[0];
    const u = meta && meta.url ? String(meta.url) : String(meta || '');
    return u ? 'raw:' + u : 'raw:empty';
  }

  function syncStatusRegisterAliases(id, aliases, prev) {
    if (prev && prev.aliases) {
      for (const a of prev.aliases) {
        if (syncStatusAliasToId.get(a) === id) syncStatusAliasToId.delete(a);
      }
    }
    const merged = new Set(aliases || []);
    if (prev && prev.aliases) for (const a of prev.aliases) merged.add(a);
    const list = [...merged];
    for (const a of list) syncStatusAliasToId.set(a, id);
    return list;
  }

  function syncStatusEmpty() {
    return { state: 'idle', channel: '', pct: 0, loaded: 0, total: 0, localPath: '', message: '', at: 0, aliases: [], batch: '', url: '' };
  }

  function syncStatusResolveId(meta) {
    if (typeof meta === 'string') {
      const direct = syncStatusAliasToId.get(meta);
      if (direct) return direct;
      const list = syncStatusAliasesFor(syncStatusTrackMeta(meta));
      for (const a of list) {
        const id = syncStatusAliasToId.get(a);
        if (id) return id;
      }
      return list[0] || meta;
    }
    const aliases = syncStatusAliasesFor(meta);
    for (const a of aliases) {
      const id = syncStatusAliasToId.get(a);
      if (id) return id;
    }
    return aliases[0] || 'raw:empty';
  }

  function syncStatusGet(meta) {
    const id = syncStatusResolveId(meta);
    const rec = syncStatusRecords.get(id);
    return rec ? Object.assign({}, rec) : syncStatusEmpty();
  }

  function syncStatusPct(loaded, total) {
    if (!(total > 0) || loaded === undefined || loaded === null) return null;
    return Math.max(0, Math.min(99, Math.floor((Number(loaded) / Number(total)) * 100)));
  }

  function syncStatusEmit(type, detail) {
    try {
      if (typeof AMVBus !== 'undefined' && AMVBus && AMVBus.emit) AMVBus.emit(type, detail);
      else if (typeof window !== 'undefined' && window.__amvBus) window.__amvBus.emit(type, detail);
    } catch (e) {}
  }

  function syncStatusReport(meta, patch) {
    const id = syncStatusCanonicalId(meta);
    const prev = syncStatusRecords.get(syncStatusAliasToId.get(id) || id) || syncStatusEmpty();
    const metaObj = meta && typeof meta === 'object' ? meta : { url: meta };
    const aliases = syncStatusRegisterAliases(id, syncStatusAliasesFor(meta), prev);
    const batch = String((patch && patch.batch) || metaObj.batch || syncStatusBatchFromMeta(metaObj) || prev.batch || '');
    const next = Object.assign({}, prev, patch || {}, { aliases, at: Date.now(), batch });
    const reportUrl = metaObj.url || metaObj.remoteUrl || '';
    if (reportUrl) next.url = String(reportUrl);
    if (next.state === 'downloading') {
      const p = syncStatusPct(next.loaded, next.total);
      next.pct = p === null ? (next.pct || 0) : p;
    } else if (next.state === 'queued') {
      next.pct = 0;
    } else if (next.state === 'paused' || next.state === 'cancelled') {
      if (next.pct === undefined || next.pct === null) next.pct = prev.pct || 0;
    } else if (next.state === 'cached') next.pct = 100;
    else if (next.state === 'idle') {
      next.pct = 0; next.loaded = 0; next.total = 0; next.localPath = ''; next.message = '';
    }
    syncStatusRecords.set(id, next);
    const detail = { id, meta, record: Object.assign({}, next) };
    syncStatusEmit('sync:status', detail);
    if (next.state === 'cached') syncStatusEmit('sync:complete', detail);
    if (next.state === 'error') syncStatusEmit('sync:error', detail);
    return id;
  }

  function syncStatusReportDowncodeTrack(album, t) {
    if (!t || t.kind === 'cover') return;
    const channel = (album && album.source === 'gdrive') ? 'gdrive' : (album && album.source === 'transfer') ? 'transfer.it' : 'downcode';
    const meta = {
      url: (t.url && /^https?:\/\//i.test(String(t.url))) ? String(t.url) : '',
      localPath: t.localPath,
      dcXh: album && album.xh,
      dcH: t.h,
      dcKey: t.key,
      batch: (album && album.xh != null) ? ('dc:' + String(album.xh)) : '',
    };
    const extra = {
      title: t.title || t.name || '',
      artist: (album && (album.artist || album.creator)) || '',
      album: (album && (album.title || album.name)) || '',
      format: t.fmt || t.format || String(t.ext || '').toUpperCase() || '',
    };
    if (t.state === 'ready') {
      syncStatusReport(meta, Object.assign({ state: 'cached', channel, localPath: syncStatusNormPath(t.localPath), loaded: t.size || 0, total: t.size || 0 }, extra));
    } else if (t.state === 'queued') {
      syncStatusReport(meta, Object.assign({ state: 'queued', channel, total: t.size || 0 }, extra));
    } else if (t.state === 'downloading') {
      const total = Number(t.size || 0);
      const loaded = total > 0 ? Math.floor((t.progress || 0) * total) : 0;
      syncStatusReport(meta, Object.assign({ state: 'downloading', channel, loaded, total, pct: Math.round((t.progress || 0) * 100) }, extra));
    } else if (t.state === 'paused' || t.state === 'cancelled') {
      syncStatusReport(meta, Object.assign({ state: t.state, channel }, extra));
    } else if (t.state === 'error') {
      syncStatusReport(meta, Object.assign({ state: 'error', channel, message: t.err || '' }, extra));
    } else {
      syncStatusReport(meta, Object.assign({ state: 'idle', channel }, extra));
    }
  }

  function syncStatusMirrorFromBuffer() {
    if (typeof bufRunning === 'undefined' || typeof bufReady === 'undefined') return;
    const active = new Set();
    for (const [k, job] of bufRunning.entries()) {
      active.add(k);
      const url = job && job.url ? job.url : '';
      if (!url) continue;
      const total = typeof bufExpectedSize === 'function' ? bufExpectedSize(url, 0) : 0;
      const loaded = typeof bufProgress !== 'undefined' && bufProgress.get ? (bufProgress.get(k) || 0) : 0;
      const ch = job.source === 'foreground' ? 'archive' : 'buffer-cache';
      let extra = {};
      try {
        const meta = (job && job.meta) || (typeof bufMetaForUrl === 'function' ? bufMetaForUrl(url) : {});
        if (meta) extra = { title: meta.title || '', artist: meta.artist || '', album: meta.album || '', format: meta.format || '' };
      } catch (e) { extra = {}; }
      syncStatusReport({ url }, Object.assign({ state: 'downloading', channel: ch, loaded, total }, extra));
    }
    for (const name of bufReady) {
      try {
        const cp = typeof bufDir === 'function' ? (bufDir() + '/' + name) : '';
        let url = '';
        if (typeof bufMap !== 'undefined' && bufMap.byCache) url = bufMap.byCache[name] || '';
        if (url) {
          active.add(typeof iaKey === 'function' ? iaKey(url) : url);
          syncStatusReport({ url, localPath: cp }, { state: 'cached', channel: 'buffer-cache', localPath: syncStatusNormPath(cp) });
        }
      } catch (e) {}
    }
  }

  function syncStatusOnQueueSourceChange(prevName, nextName) {
    const pn = String(prevName || '');
    const nn = String(nextName || '');
    if (pn === nn) return;
    if (typeof nowPlayingInvalidate === 'function') nowPlayingInvalidate();
    syncStatusEmit('sync:context', { from: pn, to: nn });
  }

  function syncStatusHydrate() {
    if (typeof syncStatusMirrorFromBuffer === 'function') syncStatusMirrorFromBuffer();
    if (typeof syncStatusPaintAll === 'function') syncStatusPaintAll();
  }

  /** Aggregate byte progress for sidebar / channel pills (matches per-track sync store). */
  function syncStatusChannelAggregate(channels) {
    const chSet = new Set((channels || []).map((c) => String(c)));
    const activeRows = [];
    for (const rec of syncStatusRecords.values()) {
      if (!chSet.has(rec.channel)) continue;
      if (rec.state === 'downloading' || rec.state === 'queued') activeRows.push(rec);
    }
    if (!activeRows.length) return { active: false, pct: 0, badge: '', done: 0, total: 0 };
    const anchor = Math.max(...activeRows.map((r) => r.at || 0));
    const windowMs = 30 * 60 * 1000;
    const activeBatches = new Set();
    for (const r of activeRows) if (r.batch) activeBatches.add(String(r.batch));
    let loaded = 0;
    let total = 0;
    let done = 0;
    let n = 0;
    let pctSum = 0;
    let pctCnt = 0;
    for (const rec of syncStatusRecords.values()) {
      if (!chSet.has(rec.channel)) continue;
      if (rec.state === 'idle' || rec.state === 'error') continue;
      if (rec.state !== 'cached' && rec.state !== 'downloading' && rec.state !== 'queued') continue;
      if (rec.state === 'cached') {
        if (activeBatches.size) {
          if (!rec.batch || !activeBatches.has(String(rec.batch))) continue;
        } else if ((rec.at || 0) < anchor - windowMs) continue;
      }
      const t = Math.max(0, Number(rec.total) || 0);
      n++;
      if (t > 0) {
        if (rec.state === 'cached') {
          loaded += t;
          total += t;
          done++;
        } else if (rec.state === 'downloading') {
          loaded += Math.max(0, Math.min(Number(rec.loaded) || 0, t));
          total += t;
        } else {
          total += t;
        }
      } else if (rec.state === 'downloading') {
        const p = rec.pct === undefined || rec.pct === null ? syncStatusPct(rec.loaded, rec.total) : Number(rec.pct);
        if (p !== null && Number.isFinite(p)) { pctSum += p; pctCnt++; }
      }
    }
    let pct = 0;
    if (total > 0) pct = Math.max(0, Math.min(99, Math.floor((loaded / total) * 100)));
    else if (pctCnt > 0) pct = Math.max(0, Math.min(99, Math.floor(pctSum / pctCnt)));
    const badge = n > 1 && done < n ? done + '/' + n : pct + '%';
    return { active: true, pct, badge, done, total: n };
  }

  window.__amvSyncStatus = {
    get: syncStatusGet,
    report: syncStatusReport,
    reportDowncodeTrack: syncStatusReportDowncodeTrack,
    linkAlias: syncStatusLinkAlias,
    mirrorBuffer: syncStatusMirrorFromBuffer,
    hydrate: syncStatusHydrate,
    channelAggregate: syncStatusChannelAggregate,
    aliasesFor: syncStatusAliasesFor,
    trackMeta: syncStatusTrackMeta,
    trackKey: syncStatusTrackKey,
    keysFor: syncStatusTrackAliases,
    store: () => {
      const out = {};
      for (const [id, rec] of syncStatusRecords.entries()) out[id] = Object.assign({}, rec);
      return out;
    },
    on: (type, fn) => {
      try {
        if (typeof AMVBus !== 'undefined' && AMVBus.on) return AMVBus.on(type, fn);
        if (window.__amvBus) return window.__amvBus.on(type, fn);
      } catch (e) {}
      return () => {};
    },
  };