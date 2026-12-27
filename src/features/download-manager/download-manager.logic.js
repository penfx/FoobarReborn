  // ======================= NB-108: Unified Download Manager engine =======================
  // Registry of live + recent online downloads (Archive.org buffer/queue + Downcode/G-Drive/transfer.it)
  // with real pause/resume/cancel/retry hooks and a safe sync-status fallback.
  const DL_MGR_ACTIVE = new Set(['downloading', 'queued', 'paused', 'resolving']);
  const dlMgrTasks = new Map();     // id -> task (internal)
  const dlMgrOrder = [];            // insertion order ids
  const dlMgrPausedKeys = new Set();
  const dlMgrCancelledKeys = new Set();
  const dlMgrSeenSync = new Set();
  const dlMgrDismissedSync = new Set();
  let dlMgrSeq = 0;

  function dlMgrStr(v) { return v == null ? '' : String(v); }
  function dlMgrClampPct(v) { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0; }

  function dlMgrBufKeyForUrl(url) {
    const s = dlMgrStr(url);
    if (!s) return '';
    try { if (typeof iaKey === 'function') { const k = iaKey(s); if (k) return k; } } catch (e) {}
    return s;
  }

  function dlMgrNormState(s) {
    const v = dlMgrStr(s).toLowerCase();
    if (v === 'downloading' || v === 'queued' || v === 'paused' || v === 'resolving' || v === 'cached' || v === 'error' || v === 'cancelled') return v;
    if (v === 'complete' || v === 'done' || v === 'ready') return 'cached';
    if (v === 'pending' || v === 'waiting') return 'queued';
    if (v === 'failed' || v === 'fail') return 'error';
    return 'downloading';
  }

  function dlMgrPctFor(task) {
    if (!task) return 0;
    const st = task.state;
    if (st === 'cached') return 100;
    const total = Number(task.total) || 0;
    const loaded = Number(task.loaded) || 0;
    if (total > 0) {
      const p = Math.floor((loaded / total) * 100);
      return Math.max(0, Math.min(st === 'downloading' || st === 'queued' || st === 'paused' ? 99 : 100, Number.isFinite(p) ? p : 0));
    }
    return dlMgrClampPct(task.pct);
  }

  function dlMgrTaskAliases(task) {
    const out = new Set();
    const add = (v) => { if (v == null) return; const s = dlMgrStr(v).trim(); if (s) out.add(s); };
    if (!task) return out;
    add(task.id); add(task.key); add(task._bufKey); add(task._dcKey); add(task._syncId);
    if (task.url) { add(task.url); const bk = dlMgrBufKeyForUrl(task.url); add(bk); add('buf:' + bk); add('ia:' + bk); }
    if (task._dcKey) add('dc:' + task._dcKey);
    if (task._bufKey) { add('buf:' + task._bufKey); add('ia:' + task._bufKey); }
    if (task._dcAlbum && task._dcItem) {
      try {
        if (typeof syncStatusAliasesFor === 'function') {
          for (const a of syncStatusAliasesFor({ dcXh: task._dcAlbum.xh, dcH: task._dcItem.h, dcKey: task._dcItem.key || '', url: task.url || '' })) add(a);
        }
      } catch (e) {}
    }
    if (Array.isArray(task.aliases)) for (const a of task.aliases) add(a);
    if (task._syncAliases) for (const a of task._syncAliases) add(a);
    return out;
  }

  function dlMgrAddTaskKeys(set, task) {
    if (!task) return;
    for (const k of dlMgrTaskAliases(task)) set.add(k);
    if (task._bufKey) set.add('buf:' + task._bufKey);
    if (task._dcKey) set.add('dc:' + task._dcKey);
  }
  function dlMgrRemoveTaskKeys(set, task) {
    if (!task) return;
    for (const k of dlMgrTaskAliases(task)) set.delete(k);
    if (task._bufKey) set.delete('buf:' + task._bufKey);
    if (task._dcKey) set.delete('dc:' + task._dcKey);
  }

  function dlMgrIsBufPaused(key) {
    const k = dlMgrStr(key).trim();
    if (!k) return false;
    return dlMgrPausedKeys.has(k) || dlMgrCancelledKeys.has(k)
      || dlMgrPausedKeys.has('buf:' + k) || dlMgrCancelledKeys.has('buf:' + k);
  }
  function dlMgrIsDcPaused(key) {
    const k = dlMgrStr(key).trim();
    if (!k) return false;
    return dlMgrPausedKeys.has(k) || dlMgrCancelledKeys.has(k)
      || dlMgrPausedKeys.has('dc:' + k) || dlMgrCancelledKeys.has('dc:' + k);
  }

  function dlMgrFormatFromUrl(url, name) {
    const s = dlMgrStr(url || name).split('?')[0].split('#')[0];
    const m = /\.([a-z0-9]{2,5})$/i.exec(s);
    return m ? m[1].toUpperCase() : '';
  }
  function dlMgrTitleFromUrl(url) {
    let s = dlMgrStr(url).split('?')[0].split('#')[0];
    try { s = decodeURIComponent(s); } catch (e) {}
    s = s.split('/').pop() || s;
    if (typeof decodeDisplayText === 'function') { try { s = decodeDisplayText(s); } catch (e) {} }
    return s.replace(/\.[a-z0-9]{2,5}$/i, '') || s || '—';
  }

  function dlMgrMetaForUrl(url, hint) {
    const u = dlMgrStr(url);
    let m = hint && typeof hint === 'object' ? hint : {};
    try { if (typeof archiveMetaFor === 'function') { const am = archiveMetaFor(u); if (am) m = Object.assign({}, am, m); } } catch (e) {}
    try {
      if (typeof bufMetaForUrl === 'function') { const bm = bufMetaForUrl(u, m); m = Object.assign({}, bm, m); }
    } catch (e) {}
    try {
      const k = dlMgrBufKeyForUrl(u);
      if (typeof bufMap !== 'undefined' && bufMap && bufMap.byUrl && bufMap.byUrl[k]) m = Object.assign({}, bufMap.byUrl[k], m);
    } catch (e) {}
    const title = dlMgrStr(m.title || m.name || '') || dlMgrTitleFromUrl(u);
    const fmt = dlMgrStr(m.format || m.fmt || '') || dlMgrFormatFromUrl(u, m.name || m.path || '');
    const dec = (v) => { try { return typeof decodeDisplayText === 'function' ? decodeDisplayText(v) : dlMgrStr(v); } catch (e) { return dlMgrStr(v); } };
    return {
      title: dec(title),
      artist: dec(m.artist || m.creator || ''),
      album: dec(m.album || ''),
      format: fmt,
      size: Number(m.size || 0) || 0,
      coverUrl: m.coverUrl || '',
      identifier: m.identifier || '',
      duration: Number(m.duration || 0) || 0,
    };
  }

  function dlMgrSourceForChannel(channel, url) {
    const ch = dlMgrStr(channel).toLowerCase();
    const u = dlMgrStr(url);
    if (ch === 'downcode') return 'downcode';
    if (ch === 'gdrive' || /drive\.google\.com|googleusercontent/i.test(u)) return 'gdrive';
    if (ch === 'youtube' || ch === 'yt' || /youtube\.com|youtu\.be/i.test(u)) return 'youtube';
    if (ch === 'transfer.it' || ch === 'transfer' || /transfer\.it/i.test(u)) return 'transfer';
    if (ch === 'archive' || ch === 'quality-upgrade' || ch === 'buffer-cache' || /archive\.org/i.test(u)) return 'archive';
    return ch || 'archive';
  }
  function dlMgrChannelForSource(task) {
    if (task && task._channel) return task._channel;
    const s = task && task.source;
    if (s === 'archive') return 'archive';
    if (s === 'gdrive') return 'gdrive';
    if (s === 'transfer') return 'transfer.it';
    if (s === 'downcode') return 'downcode';
    if (s === 'youtube') return 'youtube';
    return s || 'archive';
  }

  function dlMgrSyncMetaForTask(task) {
    if (!task) return null;
    if (task._kind === 'linkjob' || task.jobKind === 'linkjob') return null;
    if (task._kind === 'youtube' || task.source === 'youtube') return null;
    if (task._syncMeta) return task._syncMeta;
    if (task._dcAlbum && task._dcItem) {
      return {
        url: task.url || '',
        localPath: task._dcItem.localPath || '',
        dcXh: task._dcAlbum.xh, dcH: task._dcItem.h, dcKey: task._dcItem.key || '',
        batch: task._dcAlbum.xh != null ? ('dc:' + String(task._dcAlbum.xh)) : '',
      };
    }
    if (task.url) return { url: task.url };
    return null;
  }

  function dlMgrReportTask(task, patch) {
    if (!task || typeof syncStatusReport !== 'function') return;
    const meta = dlMgrSyncMetaForTask(task);
    if (!meta) return;
    const p = Object.assign({
      channel: dlMgrChannelForSource(task),
      title: task.title || '',
      artist: task.artist || '',
      album: task.album || '',
      format: task.format || '',
    }, patch || {});
    try { syncStatusReport(meta, p); } catch (e) {}
  }

  function dlMgrNotify() {
    const detail = { tasks: dlMgrList(), active: dlMgrActiveCount(), aggregate: dlMgrAggregate(), paused: dlMgrCountByState('paused') };
    try {
      if (typeof AMVBus !== 'undefined' && AMVBus && typeof AMVBus.emit === 'function') AMVBus.emit('dlmgr:update', detail);
      else if (window.__amvBus && typeof window.__amvBus.emit === 'function') window.__amvBus.emit('dlmgr:update', detail);
    } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('dlmgr:update', { detail })); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('amv-dl-update', { detail })); } catch (e) {}
  }

  function dlMgrCountByState(state) {
    let n = 0;
    for (const t of dlMgrTasks.values()) if (t.state === state) n++;
    return n;
  }
  function dlMgrActiveCount() {
    let n = 0;
    for (const t of dlMgrTasks.values()) if (DL_MGR_ACTIVE.has(t.state)) n++;
    return n;
  }
  function dlMgrAggregate() {
    let loaded = 0, total = 0, pctSum = 0, pctN = 0, active = 0, paused = 0;
    const states = { downloading: 0, queued: 0, paused: 0, resolving: 0, cached: 0, error: 0, cancelled: 0 };
    for (const t of dlMgrTasks.values()) {
      if (states[t.state] !== undefined) states[t.state]++;
      if (!DL_MGR_ACTIVE.has(t.state)) continue;
      active++;
      if (t.state === 'paused') paused++;
      const tot = Number(t.total) || 0;
      const lod = Number(t.loaded) || 0;
      if (tot > 0) { total += tot; loaded += Math.max(0, Math.min(lod, tot)); }
      pctSum += dlMgrPctFor(t); pctN++;
    }
    let pct = 0;
    if (total > 0) pct = Math.max(0, Math.min(99, Math.floor((loaded / total) * 100)));
    else if (pctN > 0) pct = Math.max(0, Math.min(99, Math.floor(pctSum / pctN)));
    return { active, paused, pct, loaded, total, states };
  }

  function dlMgrSnapshot(task) {
    if (!task) return null;
    const pct = dlMgrPctFor(task);
    const out = {
      id: task.id, key: task.key || task.id,
      title: task.title || '', artist: task.artist || '', album: task.album || '',
      source: task.source || 'archive', format: task.format || '',
      state: task.state || 'downloading',
      loaded: Number(task.loaded) || 0, total: Number(task.total) || 0,
      pct, error: task.error || '',
      url: task.url || '', localPath: task.localPath || '',
      diag: task.diag || null,
      phase: task.phase || '',
      jobKind: task.jobKind || task._kind || '',
    };
    const isLinkJob = task._kind === 'linkjob' || task.jobKind === 'linkjob';
    const isYt = task._kind === 'youtube' || task.source === 'youtube';
    out.canPause = !isLinkJob && !isYt && (out.state === 'downloading' || out.state === 'queued');
    out.canResume = !isLinkJob && !isYt && out.state === 'paused';
    out.canCancel = out.state === 'downloading' || out.state === 'queued' || out.state === 'paused' || out.state === 'error';
    out.canRetry = out.state === 'error' || out.state === 'cancelled' || out.state === 'paused';
    out.pause = () => dlMgrPause(task.id);
    out.resume = () => dlMgrResume(task.id);
    out.cancel = () => dlMgrCancel(task.id);
    out.retry = () => dlMgrRetry(task.id);
    return out;
  }

  function dlMgrList() {
    const out = [];
    for (const id of dlMgrOrder) {
      const t = dlMgrTasks.get(id);
      if (t) out.push(dlMgrSnapshot(t));
    }
    return out;
  }

  function dlMgrTaskChanged(task, patch) {
    let changed = false;
    const keys = Object.keys(patch || {});
    for (const k of keys) {
      const v = patch[k];
      if (v === undefined) continue;
      if (k === 'state') {
        const ns = dlMgrNormState(v);
        if (task.state !== ns) {
          task.state = ns;
          changed = true;
          if (ns === 'paused') {
            dlMgrAddTaskKeys(dlMgrPausedKeys, task);
            dlMgrRemoveTaskKeys(dlMgrCancelledKeys, task);
          } else if (ns === 'cancelled') {
            dlMgrAddTaskKeys(dlMgrCancelledKeys, task);
            dlMgrRemoveTaskKeys(dlMgrPausedKeys, task);
          } else if (ns === 'downloading' || ns === 'queued' || ns === 'resolving' || ns === 'cached') {
            dlMgrRemoveTaskKeys(dlMgrPausedKeys, task);
            dlMgrRemoveTaskKeys(dlMgrCancelledKeys, task);
          }
        }
      } else if (k === 'pct') {
        const np = dlMgrClampPct(v);
        if (task.pct !== np) { task.pct = np; changed = true; }
      } else if (k === 'source') {
        const ns = dlMgrSourceForChannel(v, task.url || '');
        if (task.source !== ns) { task.source = ns; changed = true; }
      } else if (task[k] !== v) {
        task[k] = v; changed = true;
      }
    }
    return changed;
  }

  function dlMgrUpdateRaw(idOrTask, patch) {
    const t = typeof idOrTask === 'string' ? dlMgrTasks.get(idOrTask) : idOrTask;
    if (!t) return false;
    const changed = dlMgrTaskChanged(t, patch || {});
    const pctNow = dlMgrPctFor(t);
    if (t.pct !== pctNow) { t.pct = pctNow; return true; }
    return changed;
  }

  function dlMgrIsGenericTask(t) {
    return !!(t && !t._kind && !t._dcAlbum && !t._dcItem);
  }
  function dlMgrDownloadingCount() {
    let n = 0;
    for (const t of dlMgrTasks.values()) if (t.state === 'downloading') n++;
    return n;
  }
  function dlMgrPromoteGeneric() {
    let cap = 2;
    try { if (typeof DL_GLOBAL_MAX_CONCURRENT === 'number' && DL_GLOBAL_MAX_CONCURRENT > 0) cap = DL_GLOBAL_MAX_CONCURRENT; } catch (e) {}
    let downloading = dlMgrDownloadingCount();
    let changed = false;
    for (const id of dlMgrOrder) {
      if (downloading >= cap) break;
      const t = dlMgrTasks.get(id);
      if (!t || !dlMgrIsGenericTask(t) || t.state !== 'queued') continue;
      if (dlMgrIsBufPaused(t.key) || dlMgrIsDcPaused(t.key)) continue;
      t.state = 'downloading';
      t.error = '';
      dlMgrReportTask(t, { state: 'downloading', loaded: Number(t.loaded) || 0, total: Number(t.total) || 0 });
      downloading++;
      changed = true;
    }
    if (changed) dlMgrNotify();
    return changed;
  }
  function dlMgrRegister(input) {
    if (!input || typeof input !== 'object') return null;
    let id = dlMgrStr(input.id || input.key).trim();
    if (!id) id = 'task:' + (++dlMgrSeq);
    let t = dlMgrTasks.get(id);
    if (!t) {
      // Merge a worker task into an existing sync-derived snapshot instead of creating a duplicate row.
      const probes = new Set();
      const addProbe = (v) => { if (v != null) { const s = dlMgrStr(v).trim(); if (s) probes.add(s); } };
      addProbe(id);
      if (input.key != null) addProbe(input.key);
      if (input.url) {
        addProbe(input.url);
        const bk = dlMgrBufKeyForUrl(input.url);
        if (bk) { addProbe(bk); addProbe('buf:' + bk); addProbe('ia:' + bk); }
      }
      if (input._bufKey) { addProbe(input._bufKey); addProbe('buf:' + input._bufKey); addProbe('ia:' + input._bufKey); }
      if (input._dcKey) { addProbe(input._dcKey); addProbe('dc:' + input._dcKey); }
      if (input._dcAlbum && input._dcItem) {
        const dk = dlMgrStr(input._dcAlbum.xh || '') + ':' + dlMgrStr(input._dcItem.h || '');
        addProbe(dk); addProbe('dc:' + dk);
      }
      const isLinkProbe = input._kind === 'linkjob' || input.jobKind === 'linkjob';
      if (probes.size && !isLinkProbe) {
        for (const x of dlMgrTasks.values()) {
          if (!x) continue;
          if (x._kind === 'linkjob' || x.jobKind === 'linkjob') continue;
          const al = dlMgrTaskAliases(x);
          let hit = false;
          for (const p of probes) { if (al.has(p)) { hit = true; break; } }
          if (hit) { t = x; break; }
        }
      }
    }
    if (!t) {
      t = {
        id, key: dlMgrStr(input.key || id), title: '', artist: '', album: '',
        source: 'archive', format: '', state: 'downloading',
        loaded: 0, total: 0, pct: 0, error: '', url: '', localPath: '',
      };
      dlMgrTasks.set(id, t);
      dlMgrOrder.push(id);
    } else {
      id = t.id;
    }
    const patch = {};
    for (const k of Object.keys(input)) {
      if (k === 'pause' || k === 'resume' || k === 'cancel' || k === 'retry' || k === 'id') continue;
      if (typeof input[k] === 'function') continue;
      if (k === 'state') patch.state = input.state;
      else if (k === 'key') patch.key = dlMgrStr(input.key || id);
      else patch[k] = input[k];
    }
    for (const fn of ['pause', 'resume', 'cancel', 'retry']) {
      if (typeof input[fn] === 'function') t['_hook_' + fn] = input[fn];
    }
    if (!patch.key) patch.key = t.key || id;
    if (!patch.source) patch.source = t.source || dlMgrSourceForChannel(input.channel || '', input.url || '');
    let wantState = patch.state ? dlMgrNormState(patch.state) : '';
    if (!wantState) wantState = t.state || 'downloading';
    const realWorker = !!(input._kind || input._dcAlbum || input._dcItem);
    if (wantState === 'downloading' && !realWorker) {
      let others = 0;
      for (const x of dlMgrTasks.values()) if (x !== t && x.state === 'downloading') others++;
      let cap = 2;
      try { if (typeof DL_GLOBAL_MAX_CONCURRENT === 'number' && DL_GLOBAL_MAX_CONCURRENT > 0) cap = DL_GLOBAL_MAX_CONCURRENT; } catch (e) {}
      if (others >= cap) patch.state = 'queued';
    }
    if (input._kind) { t._kind = input._kind; t._derived = false; }
    if (input._dcAlbum || input._dcItem) t._derived = false;
    if (input._dcAlbum) t._dcAlbum = input._dcAlbum;
    if (input._dcItem) t._dcItem = input._dcItem;
    dlMgrUpdateRaw(t, patch);
    if (t.state === 'paused') dlMgrAddTaskKeys(dlMgrPausedKeys, t);
    else if (t.state === 'cancelled') dlMgrAddTaskKeys(dlMgrCancelledKeys, t);
    dlMgrNotify();
    return dlMgrSnapshot(t);
  }

  function dlMgrUpdate(idOrKey, patch) {
    if (idOrKey && typeof idOrKey === 'object') {
      const id = dlMgrStr(idOrKey.id || idOrKey.key);
      const t = dlMgrFindTask(id);
      if (!t) return dlMgrRegister(idOrKey);
      const p = {};
      for (const k of Object.keys(idOrKey)) {
        if (typeof idOrKey[k] === 'function') { t['_hook_' + k] = idOrKey[k]; continue; }
        if (k === 'id') continue;
        p[k] = idOrKey[k];
      }
      if (dlMgrUpdateRaw(t, p)) dlMgrNotify();
      return dlMgrSnapshot(t);
    }
    const t = dlMgrFindTask(dlMgrStr(idOrKey));
    if (!t) return null;
    if (dlMgrUpdateRaw(t, patch || {})) dlMgrNotify();
    return dlMgrSnapshot(t);
  }

  function dlMgrUnregister(idOrKey) {
    const id = dlMgrStr(idOrKey);
    let t = dlMgrTasks.get(id);
    if (!t) {
      for (const x of dlMgrTasks.values()) {
        if (dlMgrTaskAliases(x).has(id)) { t = x; break; }
      }
    }
    if (!t) return false;
    dlMgrTasks.delete(t.id);
    const i = dlMgrOrder.indexOf(t.id);
    if (i >= 0) dlMgrOrder.splice(i, 1);
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
    dlMgrRemoveTaskKeys(dlMgrCancelledKeys, t);
    dlMgrNotify();
    return true;
  }

  function dlMgrFindTask(idOrKey) {
    const id = dlMgrStr(idOrKey);
    const direct = dlMgrTasks.get(id);
    if (direct) return direct;
    for (const t of dlMgrTasks.values()) if (dlMgrTaskAliases(t).has(id)) return t;
    return null;
  }

  function dlMgrGet(idOrKey) { return dlMgrSnapshot(dlMgrFindTask(idOrKey)); }

  function dlMgrInvokeHook(t, action) {
    if (!t) return Promise.resolve(false);
    let hook = t['_hook_' + action];
    if (typeof hook !== 'function') {
      try { hook = dlMgrDefaultHook(action, t); } catch (e) { hook = null; }
    }
    if (typeof hook !== 'function') return Promise.resolve(false);
    let res;
    try { res = hook(dlMgrSnapshot(t)); } catch (e) { res = false; }
    return Promise.resolve(res).then(() => true, () => false);
  }

  function dlMgrDefaultHook(action, t) {
    if (!t) return null;
    const isDc = t._kind === 'dc' || t._dcAlbum || ['downcode', 'gdrive', 'transfer'].includes(t.source);
    const bk = t._bufKey || (t.url ? dlMgrBufKeyForUrl(t.url) : (t._kind === 'buf' || !isDc ? t.key : ''));
    const dk = t._dcKey || (isDc ? t.key : '');
    if (isDc) {
      return function () {
        if (action === 'pause') { if (typeof dcPauseByKey === 'function') return dcPauseByKey(dk); }
        else if (action === 'resume' || action === 'retry') { if (typeof dcResumeByKey === 'function') return dcResumeByKey(dk); }
        else if (action === 'cancel') { if (typeof dcCancelByKey === 'function') return dcCancelByKey(dk); }
        return false;
      };
    }
    return function () {
      if (action === 'pause') { if (typeof bufPauseByKey === 'function') return bufPauseByKey(bk); }
      else if (action === 'cancel') { if (typeof bufCancelByKey === 'function') return bufCancelByKey(bk); }
      else if (action === 'resume' || action === 'retry') {
        const job = t._bufJob;
        if (t._kind === 'aq' || !job) {
          if (typeof aqDownload === 'function' && (t.url || (job && job.url))) {
            try { aqDownload(t.url || job.url, Number(t.total || t._expectedSize || 0), null, null).catch(() => {}); return true; } catch (e) {}
          }
        }
        if (job && typeof bufStart === 'function') {
          try { bufStart(Object.assign({}, job)); return true; } catch (e) {}
        }
        return false;
      }
    };
  }

  function dlMgrPause(idOrKey) {
    const t = dlMgrFindTask(idOrKey);
    if (!t) return Promise.resolve(false);
    if (t._kind === 'linkjob' || t.jobKind === 'linkjob') return Promise.resolve(false);
    if (t._kind === 'youtube' || t.source === 'youtube') return Promise.resolve(false);
    if (t.state === 'cached' || t.state === 'cancelled') return Promise.resolve(false);
    if (t.state === 'paused') return Promise.resolve(true);
    t._prevState = t.state;
    dlMgrAddTaskKeys(dlMgrPausedKeys, t);
    dlMgrUpdateRaw(t, { state: 'paused' });
    dlMgrReportTask(t, { state: 'paused', loaded: t.loaded, total: t.total });
    dlMgrNotify();
    try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    return dlMgrInvokeHook(t, 'pause');
  }

  function dlMgrResume(idOrKey) {
    const t = dlMgrFindTask(idOrKey);
    if (!t) return Promise.resolve(false);
    if (t.state !== 'paused' && t.state !== 'error' && t.state !== 'cancelled') return Promise.resolve(true);
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
    dlMgrRemoveTaskKeys(dlMgrCancelledKeys, t);
    t._prevState = '';
    dlMgrUpdateRaw(t, { state: 'queued', error: '' });
    dlMgrReportTask(t, { state: 'queued', loaded: 0, total: Number(t.total) || 0, message: '' });
    dlMgrNotify();
    const p = dlMgrInvokeHook(t, 'resume');
    try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    return p;
  }

  function dlMgrCancel(idOrKey) {
    const t = dlMgrFindTask(idOrKey);
    if (!t) return Promise.resolve(false);
    if (t.state === 'cancelled') return Promise.resolve(true);
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
    dlMgrAddTaskKeys(dlMgrCancelledKeys, t);
    t._prevState = '';
    dlMgrUpdateRaw(t, { state: 'cancelled' });
    dlMgrReportTask(t, { state: 'cancelled', loaded: t.loaded, total: t.total });
    dlMgrNotify();
    try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    return dlMgrInvokeHook(t, 'cancel');
  }

  function dlMgrRetry(idOrKey) {
    const t = dlMgrFindTask(idOrKey);
    if (!t) return Promise.resolve(false);
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
    dlMgrRemoveTaskKeys(dlMgrCancelledKeys, t);
    if (t._syncId) dlMgrDismissedSync.delete(t._syncId);
    t._prevState = '';
    dlMgrUpdateRaw(t, { state: 'queued', loaded: 0, pct: 0, error: '', diag: null });
    dlMgrReportTask(t, { state: 'queued', loaded: 0, total: Number(t.total) || 0, message: '' });
    dlMgrNotify();
    const p = dlMgrInvokeHook(t, 'retry');
    try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    return p;
  }

  function dlMgrPauseAll() {
    const list = [...dlMgrTasks.values()].filter((t) => (t.state === 'downloading' || t.state === 'queued') && t._kind !== 'linkjob' && t.jobKind !== 'linkjob' && t._kind !== 'youtube' && t.source !== 'youtube');
    return Promise.all(list.map((t) => dlMgrPause(t.id))).then(() => true);
  }
  function dlMgrResumeAll() {
    const list = [...dlMgrTasks.values()].filter((t) => t.state === 'paused');
    return Promise.all(list.map((t) => dlMgrResume(t.id))).then(() => true);
  }
  function dlMgrClearCompleted() {
    let removed = 0;
    for (const id of [...dlMgrOrder]) {
      const t = dlMgrTasks.get(id);
      if (!t || DL_MGR_ACTIVE.has(t.state)) continue;
      if (t._syncId) dlMgrDismissedSync.add(t._syncId);
      for (const a of dlMgrTaskAliases(t)) dlMgrDismissedSync.add(a);
      dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
      dlMgrRemoveTaskKeys(dlMgrCancelledKeys, t);
      dlMgrTasks.delete(id);
      removed++;
    }
    if (removed) {
      const keep = dlMgrOrder.filter((id) => dlMgrTasks.has(id));
      dlMgrOrder.length = 0;
      for (const id of keep) dlMgrOrder.push(id);
      dlMgrNotify();
    }
    return removed;
  }

  // --- sync-status fallback (only for records not already backed by worker tasks) ---
  function dlMgrSyncInfo(rec, recId) {
    let url = '';
    if (Array.isArray(rec.aliases)) {
      for (const a of rec.aliases) {
        if (/^https?:\/\//i.test(String(a || ''))) { url = String(a); break; }
      }
    }
    if (!url && /^https?:\/\//i.test(recId)) url = recId;
    const meta = url ? dlMgrMetaForUrl(url, rec) : {};
    const channel = rec.channel || '';
    let title = dlMgrStr(rec.title || meta.title || '');
    const artist = dlMgrStr(rec.artist || meta.artist || '');
    const album = dlMgrStr(rec.album || meta.album || '');
    let format = dlMgrStr(rec.format || meta.format || '');
    if (!title && recId && !/^https?:\/\//i.test(recId)) {
      const m = /^dckey:(.+)$/i.exec(recId) || /^dc:[^:]+:(.+)$/i.exec(recId);
      if (m) title = m[1];
    }
    if (!title) title = dlMgrTitleFromUrl(url || recId);
    return {
      title: title || '—', artist, album, format: format || dlMgrFormatFromUrl(url || title),
      source: dlMgrSourceForChannel(channel, url || recId),
      url, meta,
    };
  }

  function dlMgrRegisterDerivedSync(rec, recId) {
    const info = dlMgrSyncInfo(rec, recId);
    let dcKey = '';
    if (Array.isArray(rec.aliases)) {
      for (const a of rec.aliases) {
        const m = /^dc:([^:]+):(.+)$/i.exec(String(a || ''));
        if (m) { dcKey = m[1] + ':' + m[2]; break; }
      }
    }
    const id = 'sync:' + recId;
    const base = {
      id, key: recId, title: info.title, artist: info.artist, album: info.album,
      source: info.source, format: info.format,
      state: dlMgrNormState(rec.state), loaded: Number(rec.loaded) || 0,
      total: Number(rec.total) || 0, pct: rec.pct, error: rec.message || '',
      url: info.url, localPath: rec.localPath || '', _syncId: recId, _derived: true,
      _syncAliases: Array.isArray(rec.aliases) ? rec.aliases.slice() : [],
      _channel: rec.channel || '', _bufKey: info.url ? dlMgrBufKeyForUrl(info.url) : '', _dcKey: dcKey,
    };
    const existing = dlMgrTasks.get(id);
    if (existing) {
      if (existing.state === 'paused' || existing.state === 'cancelled') return existing;
      const patch = {
        title: base.title, artist: base.artist, album: base.album, format: base.format,
        state: base.state, loaded: base.loaded, total: base.total, pct: base.pct, error: base.error,
        url: base.url || existing.url, localPath: base.localPath || existing.localPath,
        _syncAliases: base._syncAliases, _bufKey: base._bufKey || existing._bufKey, _dcKey: base._dcKey || existing._dcKey,
      };
      if (dlMgrUpdateRaw(existing, patch)) dlMgrNotify();
      return existing;
    }
    const hooks = {
      pause: () => dlMgrPauseDerived(base),
      resume: () => dlMgrResumeDerived(base),
      cancel: () => dlMgrCancelDerived(base),
      retry: () => dlMgrRetryDerived(base),
    };
    dlMgrRegister(Object.assign({}, base, hooks));
    return dlMgrTasks.get(id) || null;
  }
  function dlMgrPauseDerived(task) {
    const bk = task._bufKey || (task.url ? dlMgrBufKeyForUrl(task.url) : '');
    if (bk && typeof bufPauseByKey === 'function') { try { bufPauseByKey(bk); } catch (e) {} }
    if (task._dcKey && typeof dcPauseByKey === 'function') { try { dcPauseByKey(task._dcKey); } catch (e) {} }
    return true;
  }
  function dlMgrResumeDerived(task) {
    const bk = task._bufKey || (task.url ? dlMgrBufKeyForUrl(task.url) : '');
    if (task._dcKey && typeof dcResumeByKey === 'function') { try { dcResumeByKey(task._dcKey); } catch (e) {} }
    if (task.url && typeof aqDownload === 'function') { try { aqDownload(task.url, Number(task.total) || 0, null, null).catch(() => {}); } catch (e) {} }
    if (bk && typeof bufResumeByKey === 'function') { try { bufResumeByKey(bk, null); } catch (e) {} }
    return true;
  }
  function dlMgrCancelDerived(task) {
    const bk = task._bufKey || (task.url ? dlMgrBufKeyForUrl(task.url) : '');
    if (bk && typeof bufCancelByKey === 'function') { try { bufCancelByKey(bk); } catch (e) {} }
    if (task._dcKey && typeof dcCancelByKey === 'function') { try { dcCancelByKey(task._dcKey); } catch (e) {} }
    return true;
  }
  function dlMgrRetryDerived(task) {
    dlMgrResumeDerived(task);
    return true;
  }

  function dlMgrSyncFromStatus() {
    const api = window.__amvSyncStatus;
    if (!api || typeof api.store !== 'function') return;
    const store = api.store() || {};
    let changed = false;
    for (const recId of Object.keys(store)) {
      const rec = store[recId];
      if (!rec) continue;
      const state = dlMgrStr(rec.state).toLowerCase();
      if (!state || state === 'idle') continue;
      if (state === 'cached' && !dlMgrSeenSync.has(recId)) continue;
      if (state === 'downloading' || state === 'queued' || state === 'paused') {
        dlMgrSeenSync.add(recId);
        dlMgrDismissedSync.delete(recId);
      } else if (state === 'error' || state === 'cancelled') {
        dlMgrSeenSync.add(recId);
      }
      let existing = null;
      const recAliases = new Set([recId].concat(Array.isArray(rec.aliases) ? rec.aliases : []));
      for (const t of dlMgrTasks.values()) {
        if (t._syncId && recAliases.has(t._syncId)) { existing = t; break; }
      }
      if (!existing) {
        for (const t of dlMgrTasks.values()) {
          if (!t || t._kind === 'linkjob' || t.jobKind === 'linkjob') continue;
          const al = dlMgrTaskAliases(t);
          for (const a of recAliases) { if (al.has(a)) { existing = t; break; } }
          if (existing) break;
        }
      }
      if (existing) {
        if (existing._kind === 'linkjob' || existing.jobKind === 'linkjob') continue;
        if (existing.state === 'paused' || existing.state === 'cancelled') continue;
        const ns = dlMgrNormState(state);
        if (ns === 'cached' || ns === 'error' || ns === 'downloading' || ns === 'queued') {
          const patch = {
            state: ns,
            loaded: Number(rec.loaded != null ? rec.loaded : existing.loaded) || 0,
            total: Number(rec.total != null ? rec.total : existing.total) || 0,
            error: ns === 'error' ? (rec.message || existing.error || '') : '',
          };
          if (rec.pct != null && !(patch.total > 0)) patch.pct = rec.pct;
          if (rec.localPath) patch.localPath = rec.localPath;
          if (existing._derived || !existing.title || existing.title === '—') {
            const info = dlMgrSyncInfo(rec, recId);
            if (info.title && (!existing.title || existing.title === '—')) patch.title = info.title;
            if (!existing.artist && info.artist) patch.artist = info.artist;
            if (!existing.album && info.album) patch.album = info.album;
            if (!existing.format && info.format) patch.format = info.format;
          }
          if (dlMgrUpdateRaw(existing, patch)) changed = true;
        }
        continue;
      }
      if (dlMgrDismissedSync.has(recId)) continue;
      if (!['downloading', 'queued', 'error', 'cancelled', 'cached'].includes(state)) continue;
      if (state === 'cached' && !dlMgrSeenSync.has(recId)) continue;
      const t = dlMgrRegisterDerivedSync(rec, recId);
      if (t) changed = true;
    }
    if (changed) dlMgrNotify();
  }

  // --- worker registration helpers ---
  function dlMgrBufTaskHooks(key, jobHint) {
    return {
      pause: () => { if (typeof bufPauseByKey === 'function') return bufPauseByKey(key); return false; },
      cancel: () => { if (typeof bufCancelByKey === 'function') return bufCancelByKey(key); return false; },
      resume: () => {
        const t = dlMgrTasks.get('buf:' + key) || dlMgrFindTask('buf:' + key);
        const job = (t && t._bufJob) || jobHint;
        if (typeof bufResumeByKey === 'function') {
          try { if (bufResumeByKey(key, job)) return true; } catch (e) {}
        }
        if (t && t._kind === 'aq') {
          const url = t.url || (job && job.url) || '';
          if (url && typeof aqDownload === 'function') { try { aqDownload(url, Number(t.total || t._expectedSize || 0), null, null).catch(() => {}); return true; } catch (e) {} }
        }
        if (job && typeof bufEnqueueJob === 'function') { try { bufEnqueueJob(Object.assign({}, job)); return true; } catch (e) {} }
        return false;
      },
      retry: () => {
        if (typeof bufCancelByKey === 'function') { try { bufCancelByKey(key); } catch (e) {} }
        const t = dlMgrTasks.get('buf:' + key) || dlMgrFindTask('buf:' + key);
        const job = (t && t._bufJob) || jobHint;
        if (t && t._kind === 'aq') {
          const url = t.url || (job && job.url) || '';
          if (url && typeof aqDownload === 'function') { try { aqDownload(url, Number(t.total || t._expectedSize || 0), null, null).catch(() => {}); return true; } catch (e) {} }
        }
        if (job && typeof bufEnqueueJob === 'function') { try { bufEnqueueJob(Object.assign({}, job)); return true; } catch (e) {} }
        return false;
      },
    };
  }

  function dlMgrRegisterBuf(job, state) {
    if (!job || !job.url) return null;
    const key = dlMgrStr(job.key || dlMgrBufKeyForUrl(job.url));
    if (!key) return null;
    const id = 'buf:' + key;
    const existing = dlMgrTasks.get(id) || dlMgrFindTask(id);
    if (existing && (existing.state === 'paused' || existing.state === 'cancelled')) return existing;
    const meta = dlMgrMetaForUrl(job.url, job.meta || {});
    const total = Number((job.meta && job.meta.size) || meta.size || 0)
      || (typeof bufExpectedSize === 'function' ? Number(bufExpectedSize(job.url, 0) || 0) : 0);
    const loaded = (typeof bufProgress !== 'undefined' && bufProgress && bufProgress.get) ? Number(bufProgress.get(key) || 0) : 0;
    const jobCopy = Object.assign({}, job, { key, url: job.url, meta: job.meta || meta });
    const channel = job.source === 'foreground' ? 'archive' : 'buffer-cache';
    const hooks = dlMgrBufTaskHooks(key, jobCopy);
    const t = existing;
    if (t) {
      t._bufJob = jobCopy;
      t._bufKey = key;
      t._kind = 'buf';
      t._channel = channel;
    }
    const wantedState = state || 'downloading';
    const res = dlMgrRegister(Object.assign({
      id: t ? t.id : id, key, title: meta.title, artist: meta.artist, album: meta.album,
      source: 'archive', format: meta.format, state: wantedState,
      loaded: wantedState === 'queued' ? 0 : loaded, total, pct: total > 0 && wantedState !== 'queued' ? Math.floor((loaded / total) * 100) : 0,
      url: job.url, _bufJob: jobCopy, _bufKey: key, _kind: 'buf', _channel: channel,
      _syncMeta: { url: job.url },
    }, hooks));
    const task = dlMgrFindTask(id) || (res && res.id ? dlMgrTasks.get(res.id) : null);
    if (task && (task.state === 'queued' || task.state === 'downloading')) {
      dlMgrReportTask(task, {
        state: task.state,
        loaded: task.state === 'queued' ? 0 : Number(task.loaded) || 0,
        total: Number(task.total) || 0,
      });
    }
    try { if (typeof bufEnsureProgressPoll === 'function' && task && task.state === 'downloading') bufEnsureProgressPoll(); } catch (e) {}
    return res;
  }
  function dlMgrRegisterBufQueued(job) { return dlMgrRegisterBuf(job, 'queued'); }
  function dlMgrDropBufTask(key, job) {
    const id = 'buf:' + dlMgrStr(key);
    let t = dlMgrTasks.get(id) || dlMgrFindTask(id);
    if (!t && job && job.url) t = dlMgrFindTask('buf:' + dlMgrBufKeyForUrl(job.url));
    if (!t) return false;
    if (t._kind && t._kind !== 'buf') return false;
    if (t.state !== 'queued' && t.state !== 'downloading') return false;
    const url = t.url || (job && job.url) || '';
    dlMgrTasks.delete(t.id);
    const i = dlMgrOrder.indexOf(t.id);
    if (i >= 0) dlMgrOrder.splice(i, 1);
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
    dlMgrRemoveTaskKeys(dlMgrCancelledKeys, t);
    if (url) {
      try { syncStatusReport({ url }, { state: 'idle', channel: 'buffer-cache' }); } catch (e) {}
    }
    dlMgrNotify();
    return true;
  }
  function dlMgrMarkBufStarted(key) {
    const t = dlMgrFindTask('buf:' + key) || dlMgrFindTask(key);
    if (t && (t.state === 'queued' || t.state === 'downloading')) {
      const changed = dlMgrUpdateRaw(t, { state: 'downloading', error: '' });
      dlMgrReportTask(t, { state: 'downloading', loaded: Number(t.loaded) || 0, total: Number(t.total) || 0 });
      if (changed) dlMgrNotify();
    }
  }
  function dlMgrMarkBufDone(keyOrUrl, url, cachePath, meta) {
    const key = dlMgrStr(keyOrUrl);
    const task = dlMgrFindTask('buf:' + key) || dlMgrFindTask(key) || (url ? dlMgrFindTask('buf:' + dlMgrBufKeyForUrl(url)) : null);
    if (!task) return;
    if (task.state === 'paused' || task.state === 'cancelled') return;
    const total = Number(task.total) || Number(meta && meta.size) || 0;
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, task);
    dlMgrRemoveTaskKeys(dlMgrCancelledKeys, task);
    if (dlMgrUpdateRaw(task, { state: 'cached', loaded: total || task.loaded, total, localPath: cachePath || task.localPath, error: '' })) {
      dlMgrReportTask(task, { state: 'cached', loaded: total || task.loaded, total, localPath: cachePath || '', pct: 100 });
      dlMgrNotify();
      try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    }
  }
  function dlMgrMarkBufError(keyOrUrl, message) {
    const key = dlMgrStr(keyOrUrl);
    const task = dlMgrFindTask('buf:' + key) || dlMgrFindTask(key);
    if (!task) return;
    if (task.state === 'paused' || task.state === 'cancelled' || dlMgrIsBufPaused(key)) return;
    // Buffer-cache failures never painted the track pill as an error before the
    // Download Manager existed; keep the error inside the manager only so the
    // pill keeps showing its format label (NB-107 checks rely on this).
    if (dlMgrUpdateRaw(task, { state: 'error', error: dlMgrStr(message || '') })) {
      dlMgrNotify();
      try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    }
  }

  function dlMgrRegisterAq(url, expectedSize, reqId, rec, onProgress) {
    const key = dlMgrBufKeyForUrl(url);
    if (!key) return null;
    const id = 'buf:' + key;
    const existing = dlMgrTasks.get(id) || dlMgrFindTask(id);
    if (existing && (existing.state === 'paused' || existing.state === 'cancelled')) return existing;
    try { if (typeof bufEnsureProgressPoll === 'function') bufEnsureProgressPoll(); } catch (e) {}
    const meta = dlMgrMetaForUrl(url, {});
    const total = Number(expectedSize) || Number(meta.size) || 0;
    const jobCopy = { url, key, meta, lane: 'foreground', source: 'foreground' };
    const t = existing;
    if (t) {
      t._bufJob = jobCopy;
      t._bufKey = key;
      t._kind = 'aq';
      t._reqId = reqId;
      t._expectedSize = expectedSize || 0;
      t._channel = 'archive';
    }
    const hooks = dlMgrBufTaskHooks(key, jobCopy);
    const res = dlMgrRegister(Object.assign({
      id: t ? t.id : id, key, title: meta.title, artist: meta.artist, album: meta.album,
      source: 'archive', format: meta.format,
      state: 'queued',
      loaded: 0, total, url, _bufJob: jobCopy, _bufKey: key, _kind: 'aq',
      _reqId: reqId, _expectedSize: expectedSize || 0, _channel: 'archive',
      _syncMeta: { url },
    }, hooks));
    const task = t || dlMgrFindTask(id) || (res && res.id ? dlMgrTasks.get(res.id) : null);
    if (task && task.state === 'queued') dlMgrReportTask(task, { state: 'queued', loaded: 0, total: Number(task.total) || 0 });
    return res;
  }

  function dlMgrDcFormat(album, item) {
    try { if (typeof dcTrackFmt === 'function') { const f = dcTrackFmt(item); if (f) return f; } } catch (e) {}
    const ext = dlMgrStr(item && (item.ext || item.name || item.path || '')).split('?')[0].split('.').pop();
    return (ext || '').toUpperCase();
  }
  function dlMgrRegisterDc(album, item, job) {
    if (!album || !item || !item.h) return null;
    const jk = dlMgrStr(album.xh || '') + ':' + dlMgrStr(item.h || '');
    const id = 'dc:' + jk;
    const existing = dlMgrTasks.get(id) || dlMgrFindTask(id);
    if (existing && (existing.state === 'paused' || existing.state === 'cancelled')) return existing;
    const source = album.source === 'transfer' ? 'transfer' : (item.gdrive || album.source === 'gdrive' ? 'gdrive' : 'downcode');
    const dec = (v) => { try { return typeof decodeDisplayText === 'function' ? decodeDisplayText(v) : dlMgrStr(v); } catch (e) { return dlMgrStr(v); } };
    const title = dec(item.title || item.name || '') || '—';
    const artist = dec(album.artist || album.creator || '');
    const albumTitle = dec(album.title || album.name || '');
    const total = Number(item.size) || 0;
    let state = 'queued';
    if (item.state === 'ready') state = 'cached';
    else if (item._dmPaused) state = 'paused';
    else if (item.state === 'downloading' || job) state = 'downloading';
    else if (item.state === 'queued') state = 'queued';
    const loaded = state === 'cached' ? total : (state === 'downloading' ? Math.floor((Number(item.progress) || 0) * total) : 0);
    const hooks = dlMgrDcHooks(album, item);
    let itemUrl = item.url || '';
    if (!itemUrl && source === 'gdrive') {
      try {
        const gid = (item.gdrive && item.gdrive.id) || album.gdriveId || '';
        const grk = (item.gdrive && item.gdrive.resourceKey) || album.resourceKey || '';
        if (typeof dcDriveLinkFor === 'function') itemUrl = dcDriveLinkFor(gid, 'file', grk) || '';
      } catch (e) {}
    }
    const t = existing;
    if (t) {
      t._dcAlbum = album; t._dcItem = item; t._dcKey = jk; t._kind = 'dc';
    }
    if (job) item._dmJob = job;
    const res = dlMgrRegister(Object.assign({
      id: t ? t.id : id, key: jk, title, artist, album: albumTitle, source,
      format: dlMgrDcFormat(album, item), state, loaded, total,
      url: itemUrl, localPath: item.localPath || '',
      diag: item.diag || null,
      _dcAlbum: album, _dcItem: item, _dcKey: jk, _kind: 'dc',
      _channel: source === 'gdrive' ? 'gdrive' : source === 'transfer' ? 'transfer.it' : 'downcode',
    }, hooks));
    const task = t || dlMgrFindTask(id) || (res && res.id ? dlMgrTasks.get(res.id) : null);
    if (task && (task.state === 'queued' || task.state === 'downloading')) {
      dlMgrReportTask(task, {
        state: task.state,
        loaded: task.state === 'queued' ? 0 : Number(task.loaded) || 0,
        total: Number(task.total) || 0,
      });
    }
    try {
      if (typeof dc !== 'undefined' && dc) {
        if (!dc._dmRefs) dc._dmRefs = new Map();
        dc._dmRefs.set(jk, { album, item });
      }
    } catch (e) {}
    return res;
  }
  function dlMgrDcHooks(album, item) {
    const jk = dlMgrStr(album && album.xh || '') + ':' + dlMgrStr(item && item.h || '');
    return {
      pause: () => { try { if (typeof dcPauseTask === 'function') return dcPauseTask(album, item); } catch (e) {} if (typeof dcPauseByKey === 'function') return dcPauseByKey(jk); return false; },
      resume: () => { try { if (typeof dcResumeTask === 'function') return dcResumeTask(album, item); } catch (e) {} if (typeof dcResumeByKey === 'function') return dcResumeByKey(jk); return false; },
      cancel: () => { try { if (typeof dcCancelTask === 'function') return dcCancelTask(album, item); } catch (e) {} if (typeof dcCancelByKey === 'function') return dcCancelByKey(jk); return false; },
      retry: () => { try { if (typeof dcRetryTask === 'function') return dcRetryTask(album, item); } catch (e) {} if (typeof dcResumeByKey === 'function') return dcResumeByKey(jk); return false; },
    };
  }
  function dlMgrRegisterDcStream(album, item) { return dlMgrRegisterDc(album, item, null); }
  function dlMgrMarkDcDone(album, item) {
    if (!album || !item || !item.h) return;
    const jk = dlMgrStr(album.xh || '') + ':' + dlMgrStr(item.h || '');
    const t = dlMgrFindTask('dc:' + jk);
    if (!t || t.state === 'paused' || t.state === 'cancelled') return;
    const total = Number(item.size || t.total || 0) || 0;
    dlMgrRemoveTaskKeys(dlMgrPausedKeys, t);
    dlMgrRemoveTaskKeys(dlMgrCancelledKeys, t);
    if (dlMgrUpdateRaw(t, { state: 'cached', loaded: total, total, localPath: item.localPath || t.localPath, error: '', diag: null })) {
      dlMgrReportTask(t, { state: 'cached', loaded: total, total, localPath: item.localPath || '', pct: 100 });
      dlMgrNotify();
      try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    }
  }
  function dlMgrMarkDcError(album, item, message) {
    if (!album || !item || !item.h) return;
    const jk = dlMgrStr(album.xh || '') + ':' + dlMgrStr(item.h || '');
    const t = dlMgrFindTask('dc:' + jk);
    if (!t || t.state === 'paused' || t.state === 'cancelled') return;
    let diag = item.diag || null;
    if (!diag && typeof dcSetItemDiag === 'function') {
      try { diag = dcSetItemDiag(album, item, null, 'network', 'download'); } catch (e) { diag = null; }
    }
    if (dlMgrUpdateRaw(t, { state: 'error', error: dlMgrStr(message || item.err || ''), diag: diag || null })) {
      dlMgrReportTask(t, { state: 'error', message: message || item.err || '' });
      dlMgrNotify();
      try { setTimeout(() => { try { dlMgrPromoteGeneric(); } catch (e) {} }, 0); } catch (e) {}
    }
  }

  // discover active work that bypassed explicit registration
  function dlMgrReconcileWorkers() {
    let changed = false;
    try {
      if (typeof bufRunning !== 'undefined' && bufRunning && bufRunning.entries) {
        for (const [k, entry] of bufRunning.entries()) {
          if (!entry || dlMgrIsBufPaused(k)) continue;
          if (!dlMgrFindTask('buf:' + k)) {
            const job = entry.job || { url: entry.url, key: k, meta: entry.job && entry.job.meta, lane: entry.job && entry.job.lane };
            const jobCopy = Object.assign({}, job, { key: k, url: entry.url || (job && job.url) });
            dlMgrRegisterBuf(jobCopy, 'downloading');
            changed = true;
          }
        }
      }
    } catch (e) {}
    try {
      if (typeof bufQueued !== 'undefined' && Array.isArray(bufQueued)) {
        for (const job of bufQueued) {
          if (!job || !job.key || dlMgrIsBufPaused(job.key)) continue;
          if (!dlMgrFindTask('buf:' + job.key)) {
            const copy = Object.assign({}, job);
            const t = dlMgrRegisterBuf(copy, 'queued');
            if (t) changed = true;
          }
        }
      }
    } catch (e) {}
    try {
      if (typeof dc !== 'undefined' && dc && dc.jobs && dc.jobs.values) {
        for (const j of dc.jobs.values()) {
          if (!j || !j.album || !j.item) continue;
          if (j.paused || j.item._dmPaused || j.item._dmCancelled) continue;
          const jk = dlMgrStr(j.album.xh || '') + ':' + dlMgrStr(j.item.h || '');
          if (!dlMgrFindTask('dc:' + jk)) { dlMgrRegisterDc(j.album, j.item, j); changed = true; }
        }
      }
    } catch (e) {}
    if (changed) dlMgrNotify();
  }

  dlMgrSyncFromStatus();
  dlMgrReconcileWorkers();
  try {
    const onSync = () => { try { dlMgrSyncFromStatus(); } catch (e) {} };
    if (typeof AMVBus !== 'undefined' && AMVBus && typeof AMVBus.on === 'function') {
      AMVBus.on('sync:status', onSync);
      AMVBus.on('sync:complete', onSync);
      AMVBus.on('sync:error', onSync);
    } else if (window.__amvSyncStatus && typeof window.__amvSyncStatus.on === 'function') {
      window.__amvSyncStatus.on('sync:status', onSync);
      window.__amvSyncStatus.on('sync:complete', onSync);
      window.__amvSyncStatus.on('sync:error', onSync);
    }
  } catch (e) {}
  try {
    setInterval(() => {
      if (document.hidden) return;
      try { dlMgrReconcileWorkers(); } catch (e) {}
    }, 650);
  } catch (e) {}

  window.__amvDownloadManager = {
    register: dlMgrRegister,
    update: dlMgrUpdate,
    unregister: dlMgrUnregister,
    remove: dlMgrUnregister,
    get: dlMgrGet,
    list: dlMgrList,
    all: dlMgrList,
    tasks: dlMgrList,
    pause: dlMgrPause,
    resume: dlMgrResume,
    cancel: dlMgrCancel,
    retry: dlMgrRetry,
    pauseAll: dlMgrPauseAll,
    resumeAll: dlMgrResumeAll,
    clearCompleted: dlMgrClearCompleted,
    activeCount: dlMgrActiveCount,
    aggregate: dlMgrAggregate,
    sync: dlMgrSyncFromStatus,
    reconcile: dlMgrReconcileWorkers,
    isPaused: (k) => dlMgrIsBufPaused(k) || dlMgrIsDcPaused(k),
    isCancelled: (k) => dlMgrCancelledKeys.has(dlMgrStr(k)),
    on: (type, fn) => {
      try {
        if (typeof AMVBus !== 'undefined' && AMVBus && typeof AMVBus.on === 'function') return AMVBus.on(type, fn);
        if (window.__amvBus && typeof window.__amvBus.on === 'function') return window.__amvBus.on(type, fn);
      } catch (e) {}
      return () => {};
    },
    emit: dlMgrNotify,
    dropBufTask: dlMgrDropBufTask,
  };

  // Worker-facing helpers (hoisted, used by earlier-loaded modules).
  function dmRegisterTask(task) { return dlMgrRegister(task); }
  function dmUpdateTask(id, patch) { return dlMgrUpdate(id, patch); }
  function dmRefresh() { dlMgrNotify(); }
