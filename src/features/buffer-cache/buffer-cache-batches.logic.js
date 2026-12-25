  // ======================= Rolling FLAC batches (whole album, batches of 10) =======================
  function bufAlbumKeyOfRow(r, fallback) {
    if (!r) return fallback || '';
    const id = r.identifier || (isRemotePath(r.url) ? archiveIdFromUrl(r.url) : '') || '';
    if (id) return 'ia:' + String(id).toLowerCase();
    const alb = String(r.album || '').trim().toLowerCase();
    if (alb) return 'album:' + alb;
    return fallback || '';
  }

  function bufBuildAlbumOrder(curIdx) {
    const rows = bufAlbum.rows || [];
    const L = rows.length;
    const out = [];
    if (L <= 1) { bufAlbum.order = out; return; }
    for (let k = 1; k < L; k++) {
      const idx = curIdx >= 0 ? (curIdx + k) % L : (k - 1);
      const r = rows[idx];
      if (!r || r.key === bufAlbum.curKey) continue;
      out.push({ url: r.url, key: r.key, meta: r.meta, lane: 'flac', sig: bufAlbum.sig, albumKey: bufAlbum.albumKey, order: k });
    }
    bufAlbum.order = out;
  }

  function bufAlbumEnsureQueued() {
    if (!bufAlbum.sig) return;
    for (const m of bufAlbum.batch || []) {
      if (bufAlbum.done.has(m.key) || bufAlbum.failed.has(m.key)) continue;
      if (m.key === bufPriorityKey) continue;
      if (typeof dlMgrIsBufPaused === 'function' && dlMgrIsBufPaused(m.key)) continue;
      if (bufRunning.has(m.key)) continue;
      if (bufQueued.some((q) => q.key === m.key)) continue;
      const job = { url: m.url, key: m.key, meta: m.meta, lane: 'flac', sig: bufAlbum.sig, albumKey: bufAlbum.albumKey, order: m.order, batchId: m.batchId };
      bufQueued.push(job);
      if (typeof dlMgrRegisterBufQueued === 'function') { try { dlMgrRegisterBufQueued(job); } catch (e) {} }
    }
  }

  function bufAlbumEnsureBatch() {
    if (!bufAlbum.sig) return;
    const batch = bufAlbum.batch || [];
    if (batch.length) {
      const unresolved = batch.filter((m) => !bufAlbum.done.has(m.key) && !bufAlbum.failed.has(m.key));
      if (unresolved.length) { bufAlbumEnsureQueued(); return; }
      bufAlbum.batch = [];
    }
    const pending = (bufAlbum.order || []).filter((j) => !bufAlbum.done.has(j.key) && !bufAlbum.failed.has(j.key) && j.key !== bufAlbum.curKey && j.key !== bufPriorityKey);
    if (!pending.length) return;
    const next = pending.slice(0, BUF_BATCH_SIZE).map((j) => ({
      url: j.url, key: j.key, meta: j.meta, lane: 'flac', sig: bufAlbum.sig, albumKey: bufAlbum.albumKey, order: j.order, batchId: bufAlbum.batchId + 1,
    }));
    bufAlbum.batchId++;
    bufAlbum.batch = next;
    bufAlbumEnsureQueued();
  }

  function bufAlbumMaybeAdvance() {
    if (!bufAlbum.sig) return;
    const batch = bufAlbum.batch || [];
    if (!batch.length) return;
    if (batch.some((m) => !bufAlbum.done.has(m.key) && !bufAlbum.failed.has(m.key))) return;
    bufAlbum.batch = [];
    bufAlbumEnsureBatch();
  }

  function bufNotifyJobDone(key, ok, job) {
    if (!key) return;
    const lane = job && job.lane;
    if (bufAlbum.sig && Array.isArray(bufAlbum.rows) && bufAlbum.rows.some((r) => r.key === key)) {
      if (ok) {
        bufAlbum.done.add(key);
        bufAlbum.failed.delete(key);
      } else if (lane === 'flac') {
        bufAlbum.failed.add(key);
        bufAlbum.done.delete(key);
      } else if (bufAlbum.batch.some((m) => m.key === key) && (!lane || lane === 'browse')) {
        bufAlbum.failed.add(key);
        bufAlbum.done.delete(key);
      }
      bufAlbumMaybeAdvance();
    }
    if (bufBrowse.id && bufBrowse.keys.has(key)) {
      const thisBrowse = !!(job && job.lane === 'browse' && job.browseId === bufBrowse.id);
      if (ok) { bufBrowse.done.add(key); bufBrowse.failed.delete(key); }
      else if (thisBrowse) { bufBrowse.failed.add(key); bufBrowse.done.delete(key); }
    }
  }

  function bufUpdateAlbumPlan(seq) {
    const rows = seq && Array.isArray(seq.rows) ? seq.rows : null;
    if (!rows || !rows.length) {
      bufCancelLane('flac', false);
      if (bufAlbum.sig || (bufAlbum.batch && bufAlbum.batch.length) || (bufAlbum.rows && bufAlbum.rows.length)) {
        bufAlbum = { sig: '', albumKey: '', rows: [], curKey: '', curTrack: '', order: [], done: new Set(), failed: new Set(), batch: [], batchId: bufAlbum.batchId + 1 };
      }
      return;
    }
    const fallbackKey = seq.albumKey ? String(seq.albumKey) : (seq.guid ? 'playlist:' + seq.guid : 'seq:all');
    let curRow = rows[seq.index] || null;
    const curRaw = track ? String(track.absolutePath || track.path || track.handle || '') : '';
    const curUrl = getOriginalUrl(curRaw);
    const curK0 = isRemotePath(curUrl) ? iaKey(curUrl) : '';
    if (!curRow && curK0) curRow = rows.find((r) => r && r.url && iaKey(r.url) === curK0) || null;
    if (!curRow || !curRow.url || !isRemotePath(curRow.url) || isBufPath(curRow.url)) {
      bufCancelLane('flac', false);
      if (bufAlbum.sig) {
        bufAlbum = { sig: '', albumKey: '', rows: [], curKey: '', curTrack: '', order: [], done: new Set(), failed: new Set(), batch: [], batchId: bufAlbum.batchId + 1 };
      }
      return;
    }
    const ak = bufAlbumKeyOfRow(curRow, fallbackKey);
    const viewKey = bufAlbumViewKey ? bufNormAlbumKey(bufAlbumViewKey) : '';
    if (viewKey && ak && bufNormAlbumKey(ak) !== viewKey) {
      // The user is viewing another album: never rebuild/resurrect rolling batches for the playing album.
      const keepView = bufPlayingProtectedKeys();
      for (let i = bufQueued.length - 1; i >= 0; i--) {
        const q = bufQueued[i];
        if (!q || q.lane !== 'flac' || keepView.has(q.key)) continue;
        const qak = bufJobAlbumKey(q);
        if (qak && qak === viewKey) continue;
        bufQueued.splice(i, 1);
        if (typeof dlMgrDropBufTask === 'function') { try { dlMgrDropBufTask(q.key, q); } catch (e) {} }
      }
      const planKey = bufAlbum.albumKey ? bufNormAlbumKey(bufAlbum.albumKey) : (bufAlbum.sig ? bufNormAlbumKey(String(bufAlbum.sig).split('|')[0]) : '');
      if (planKey !== viewKey && (planKey || bufAlbum.sig || (bufAlbum.batch && bufAlbum.batch.length))) {
        bufAlbum = { sig: '', albumKey: '', rows: [], curKey: '', curTrack: '', order: [], done: new Set(), failed: new Set(), batch: [], batchId: bufAlbum.batchId + 1 };
      }
      return;
    }
    let albumRowsRaw = rows.filter((r) => r && r.url && isRemotePath(r.url) && !isBufPath(r.url) && bufAlbumKeyOfRow(r, fallbackKey) === ak);
    if (!albumRowsRaw.length) albumRowsRaw = rows.filter((r) => r && r.url && isRemotePath(r.url) && !isBufPath(r.url));
    const seen = new Set();
    const albumRows = [];
    for (const r of albumRowsRaw) {
      const u = r.url;
      const k = iaKey(u);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      albumRows.push({ url: u, key: k, meta: bufMetaForUrl(u, r) });
    }
    const curKey = iaKey(curRow.url);
    let curIdx = albumRows.findIndex((x) => x.key === curKey);
    if (curIdx < 0) {
      const ck = iaKey(getOriginalUrl(curRow.url));
      curIdx = albumRows.findIndex((x) => x.key === ck);
    }
    const sig = ak + '|' + albumRows.map((x) => x.key).join('|');
    const curTrack = String(seq.index) + ':' + curKey;
    if (bufAlbum.sig !== sig) {
      bufCancelLane('flac', false);
      bufAlbum = {
        sig, albumKey: ak, rows: albumRows, curKey, curTrack,
        order: [], done: new Set(), failed: new Set(), batch: [], batchId: bufAlbum.batchId + 1,
      };
      bufBuildAlbumOrder(curIdx);
      bufAlbumEnsureBatch();
    } else if (bufAlbum.curTrack !== curTrack || bufAlbum.curKey !== curKey) {
      bufCancelLane('flac', false);
      bufAlbum.rows = albumRows;
      bufAlbum.curKey = curKey;
      bufAlbum.curTrack = curTrack;
      bufAlbum.batch = [];
      bufAlbum.batchId++;
      bufBuildAlbumOrder(curIdx);
      bufAlbumEnsureBatch();
    } else {
      bufAlbum.rows = albumRows;
    }
  }

