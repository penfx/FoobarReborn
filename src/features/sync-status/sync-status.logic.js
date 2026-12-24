  // ======================= Unified cross-screen sync / download status hub =======================
  const syncStatusRecords = new Map(); // canonicalId -> record
  const syncStatusAliasToId = new Map(); // alias -> canonicalId

  function syncStatusNormPath(p) {
    if (typeof bufNormPath === 'function') return bufNormPath(p);
    return String(p || '');
  }

  function syncStatusAliasesFor(meta) {
    const aliases = new Set();
    const m = meta && typeof meta === 'object' ? meta : { url: meta };
    const url = m.url || m.remoteUrl || '';
    const path = m.path || m.localPath || m.absolutePath || '';
    if (url && typeof iaKey === 'function') {
      const k = iaKey(url);
      if (k) aliases.add('ia:' + k);
    }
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
    return [...aliases];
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

  window.__amvSyncStatus = {
    get: syncStatusGet,
    report: syncStatusReport,
    mirrorBuffer: syncStatusMirrorFromBuffer,
    hydrate: syncStatusHydrate,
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