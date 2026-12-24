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

  function syncStatusAliasesFor(meta) {
    const aliases = new Set();
    const m = meta && typeof meta === 'object' ? meta : { url: meta };
    const url = m.url || m.remoteUrl || '';
    const path = m.path || m.localPath || m.absolutePath || '';
    const extraUrls = [m.mp3Url, m.flacUrl, m.upgradeUrl, m.altUrl].filter(Boolean);
    for (const eu of extraUrls) {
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
    if (m.dcXh != null && m.dcH != null) aliases.add('dc:' + String(m.dcXh) + ':' + String(m.dcH));
    if (m.dcKey) aliases.add('dckey:' + String(m.dcKey));
    if (m.streamId) aliases.add('str:' + String(m.streamId));
    if (m.trackKey) aliases.add('trk:' + String(m.trackKey));
    return [...aliases];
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
    return { state: 'idle', channel: '', pct: 0, loaded: 0, total: 0, localPath: '', message: '', at: 0, aliases: [] };
  }

  function syncStatusResolveId(meta) {
    if (typeof meta === 'string') return syncStatusAliasToId.get(meta) || meta;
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
    const aliases = syncStatusRegisterAliases(id, syncStatusAliasesFor(meta), prev);
    const next = Object.assign({}, prev, patch || {}, { aliases, at: Date.now() });
    if (next.state === 'downloading') {
      const p = syncStatusPct(next.loaded, next.total);
      next.pct = p === null ? (next.pct || 0) : p;
    } else if (next.state === 'queued') {
      next.pct = 0;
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
    const meta = { url: t.key || '', localPath: t.localPath, dcXh: album && album.xh, dcH: t.h, dcKey: t.key };
    if (t.state === 'ready') {
      syncStatusReport(meta, { state: 'cached', channel, localPath: syncStatusNormPath(t.localPath), loaded: t.size || 0, total: t.size || 0 });
    } else if (t.state === 'queued') {
      syncStatusReport(meta, { state: 'queued', channel, total: t.size || 0 });
    } else if (t.state === 'downloading') {
      const total = Number(t.size || 0);
      const loaded = total > 0 ? Math.floor((t.progress || 0) * total) : 0;
      syncStatusReport(meta, { state: 'downloading', channel, loaded, total, pct: Math.round((t.progress || 0) * 100) });
    } else if (t.state === 'error') {
      syncStatusReport(meta, { state: 'error', channel, message: t.err || '' });
    } else {
      syncStatusReport(meta, { state: 'idle', channel });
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
      syncStatusReport({ url }, { state: 'downloading', channel: ch, loaded, total });
    }
    for (const name of bufReady) {
      try {
        const cp = typeof BUF_DIR !== 'undefined' ? (BUF_DIR + '/' + name) : '';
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
      if (rec.state === 'cached' && (rec.at || 0) < anchor - windowMs) continue;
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
    linkAlias: syncStatusLinkAlias,
    mirrorBuffer: syncStatusMirrorFromBuffer,
    hydrate: syncStatusHydrate,
    channelAggregate: syncStatusChannelAggregate,
    aliasesFor: syncStatusAliasesFor,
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