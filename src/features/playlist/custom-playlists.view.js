  // ======================= Custom playlists + "Thêm vào playlist" picker =======================
  const PL_ADD_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8.3v7.4M8.3 12h7.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const PL_EDIT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5l.9-4.1L15.8 5a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.6 18.6zM14 6.8l3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const PL_TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 11.2A1.8 1.8 0 0 0 9.1 20h5.8a1.8 1.8 0 0 0 1.8-1.8L17.5 7M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const PL_INTERNAL_NAMES = ['Archive.org', 'Danh sách Archive.org', 'Downcode — Đang phát', 'Danh sách Downcode', 'Now Playing'];
  let plMenuCreating = false, plMenuRenamingGuid = '';

  function closeLibraryBrowse() {
    try {
      if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.close === 'function') window.__amvLibraryBrowse.close();
    } catch (e) {}
  }

  function plNameNorm(s) { return foldText(String(s == null ? '' : s).trim()); }
  function isLiveNowPlayingName(name) {
    const n = plNameNorm(name);
    if (!n) return false;
    let np = 'now playing';
    try {
      if (window.__amvNowPlaying && window.__amvNowPlaying.name) np = plNameNorm(window.__amvNowPlaying.name);
    } catch (e) {}
    return n === np || n === 'now playing';
  }
  function isLiveNowPlayingInfo(x) { return !!(x && isLiveNowPlayingName(x.name)); }
  function isLiveNowPlayingSelected() {
    if (!pl || pl.allMode || !pl.guid) return false;
    let favOn = false;
    try { if (typeof favMode !== 'undefined') favOn = !!favMode; } catch (e) {}
    return !favOn && isLiveNowPlayingName(pl.name);
  }
  function isReservedPlaylistName(name) {
    const n = plNameNorm(name);
    if (!n) return false;
    if (n === 'tat ca' || n === 'yeu thich') return true;
    return PL_INTERNAL_NAMES.some((x) => plNameNorm(x) === n);
  }
  function validateNewPlaylistName(raw) {
    const name = String(raw == null ? '' : raw).trim();
    if (!name) return { ok: false, error: T('plerr.nameRequired') };
    if (isReservedPlaylistName(name)) return { ok: false, error: T('plerr.nameReserved') };
    if (name.length > 120) return { ok: false, error: T('plerr.nameTooLong') };
    return { ok: true, name };
  }
  function findPlaylistByName(name, lists) {
    const n = plNameNorm(name);
    if (!n) return null;
    return (lists || pl.lists || []).find((x) => x && plNameNorm(x.name) === n) || null;
  }
  function canManagePlaylist(x) {
    if (!x || !x.guid) return false;
    if (x.isLocked || x.isAutoplaylist) return false;
    if (!x.name || x.name === FAV_PL_NAME) return false;
    return PL_INTERNAL_NAMES.indexOf(x.name) < 0;
  }
  function resetPlMenuFormState() { plMenuCreating = false; plMenuRenamingGuid = ''; }

  // ---- reusable "Thêm vào playlist" picker ----
  const addPlPickerEl = $('addPlPicker');
  let addPlState = null, addPlOpenSeq = 0;
  const PL_MAX_CONCURRENT = 2;
  const plStagedBatches = new Map(); // guid -> [{ guid, name, entries }]
  let plStagedSeq = 0;
  let plFlushChain = Promise.resolve();

  function pickerEligiblePlaylists(lists) {
    return (lists || []).filter((x) => x && x.guid && x.name &&
      x.name !== FAV_PL_NAME && x.name !== 'Yêu thích' &&
      x.name !== 'Archive.org' && x.name !== 'Downcode — Đang phát' && x.name !== 'Now Playing' &&
      !x.isLocked && !x.isAutoplaylist);
  }
  function addItemFromPath(path, title, duration, extra) {
    let p = String(path || '');
    if (!p) return null;
    try {
      if (isBufPath(p)) p = getOriginalUrl(p);
      else if (isRemotePath(p)) p = getOriginalUrl(p);
    } catch (e) {}
    return Object.assign({ path: p, title: title || '', duration: duration || 0 }, extra || {});
  }
  function addItemFromPlaylistRow(r) {
    if (!r) return null;
    return addItemFromPath(r.path || r.absolutePath || '', r.title || '', r.duration || 0);
  }
  function addItemFromFav(f) {
    if (!f) return null;
    return addItemFromPath(f.path || '', f.title || '', f.duration || 0);
  }
  function addItemsFromCurrent() {
    let raw = '';
    try { raw = currentPath(); } catch (e) { raw = ''; }
    if (!raw && track) raw = String(track.absolutePath || track.path || track.handle || '');
    if (!raw) return [];
    let title = '';
    try { if (titleEl && titleEl.textContent && titleEl.textContent !== T('player.notPlaying')) title = titleEl.textContent; } catch (e) {}
    if (!title && track) title = track.title || '';
    let dur = 0;
    try { dur = (time && time.dur) || 0; } catch (e) {}
    const item = addItemFromPath(raw, title, dur);
    return item ? [item] : [];
  }

  function positionAddPicker(anchor) {
    if (!addPlPickerEl || !addPlState) return;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const m = 8;
    const w = addPlPickerEl.offsetWidth || 286;
    const h = addPlPickerEl.offsetHeight || 200;
    let left = m, top = m;
    const rect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    if (rect && (rect.width || rect.height)) {
      left = (rect.left + rect.width / 2 > vw * 0.62) ? (rect.left - w - 8) : (rect.right + 8);
      if (left < m || left + w > vw - m) {
        left = rect.left;
        top = rect.bottom + 6;
        if (top + h > vh - m) top = rect.top - h - 6;
      } else {
        top = rect.top - 2;
        if (top + h > vh - m) top = vh - h - m;
      }
    }
    left = Math.max(m, Math.min(left, vw - w - m));
    top = Math.max(m, Math.min(top, vh - h - m));
    addPlPickerEl.style.left = Math.round(left) + 'px';
    addPlPickerEl.style.top = Math.round(top) + 'px';
  }
  function closeAddPicker() {
    addPlOpenSeq++;
    addPlState = null;
    if (addPlPickerEl) {
      addPlPickerEl.classList.remove('open');
      addPlPickerEl.setAttribute('aria-hidden', 'true');
    }
  }
  function apShowError(msg) {
    const e = document.getElementById('apErr');
    if (e) { e.textContent = msg || ''; e.classList.toggle('show', !!msg); }
  }
  function renderAddPicker() {
    if (!addPlPickerEl || !addPlState) return;
    const state = addPlState;
    const keepValue = String(state.inputValue || '');
    addPlPickerEl.innerHTML = '';
    const head = document.createElement('div'); head.className = 'apHead';
    const title = document.createElement('div'); title.className = 'apTitle'; title.textContent = T('ap.title');
    const close = document.createElement('button'); close.type = 'button'; close.className = 'apClose'; close.title = T('common.close'); close.setAttribute('aria-label', T('common.close')); close.innerHTML = '&#215;';
    close.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (addPlState && addPlState.busy) return; closeAddPicker(); });
    head.appendChild(title); head.appendChild(close);
    addPlPickerEl.appendChild(head);

    const list = document.createElement('div'); list.className = 'apList'; list.id = 'apList';
    if (state.loading) {
      const em = document.createElement('div'); em.className = 'apEmpty'; em.textContent = T('ap.loading'); list.appendChild(em);
    } else if (!state.playlists || !state.playlists.length) {
      const em = document.createElement('div'); em.className = 'apEmpty'; em.textContent = T('ap.empty'); list.appendChild(em);
    } else {
      for (const p of state.playlists) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'apItem'; b.dataset.guid = p.guid;
        const ic = document.createElement('span'); ic.className = 'apIco'; ic.innerHTML = PL_ADD_SVG;
        const nm = document.createElement('span'); nm.className = 'apNm'; nm.textContent = p.name || 'Playlist';
        const ct = document.createElement('span'); ct.className = 'apCt'; ct.textContent = T('common.tracks', { n: (typeof p.trackCount === 'number' ? p.trackCount : 0) });
        b.appendChild(ic); b.appendChild(nm); b.appendChild(ct);
        b.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (!addPlState || addPlState.busy) return;
          chooseAddPickerTarget(p.guid, p.name || 'Playlist');
        });
        list.appendChild(b);
      }
    }
    addPlPickerEl.appendChild(list);

    const row = document.createElement('div'); row.className = 'apCreateRow';
    const inp = document.createElement('input'); inp.type = 'text'; inp.id = 'apNewInput'; inp.className = 'apNewInput';
    inp.placeholder = T('ap.newPlaceholder'); inp.spellcheck = false; inp.autocomplete = 'off'; inp.maxLength = 120;
    inp.value = keepValue;
    const ok = document.createElement('button'); ok.type = 'button'; ok.id = 'apNewOk'; ok.className = 'apNewOk'; ok.textContent = T('common.create');
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); submitAddPickerCreate(); }
      else if (ev.key === 'Escape' || ev.key === 'Esc') { ev.preventDefault(); ev.stopPropagation(); if (addPlState && addPlState.busy) return; closeAddPicker(); }
    });
    inp.addEventListener('input', () => { if (addPlState) addPlState.inputValue = inp.value; apShowError(''); });
    ok.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); submitAddPickerCreate(); });
    row.appendChild(inp); row.appendChild(ok);
    addPlPickerEl.appendChild(row);
    const err = document.createElement('div'); err.className = 'apErr'; err.id = 'apErr';
    addPlPickerEl.appendChild(err);
  }
  async function openAddToPlaylist(source, anchor, opts) {
    if (!addPlPickerEl) return;
    addPlOpenSeq++;
    const state = { source, anchor, opts: opts || {}, playlists: [], allLists: [], loading: true, busy: false, inputValue: '' };
    addPlState = state;
    addPlPickerEl.classList.add('open');
    addPlPickerEl.setAttribute('aria-hidden', 'false');
    renderAddPicker();
    positionAddPicker(anchor);
    state.loadPromise = (async () => {
      const all = await call('playlist.getAll');
      if (addPlState !== state) return;
      const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
      state.allLists = lists;
      state.playlists = pickerEligiblePlaylists(lists);
      state.loading = false;
      if (!state.busy && addPlState === state) {
        renderAddPicker();
        positionAddPicker(anchor);
      }
    })();
  }
  function plExtractGuid(data) {
    if (!data) return '';
    const cand = data.guid || data.playlistGuid ||
      (data.playlist && (data.playlist.guid || data.playlist.playlistGuid)) ||
      (data.result && (data.result.guid || data.result.playlistGuid)) || '';
    return cand ? String(cand) : '';
  }
  async function plFindCreatedGuid(name, preferred) {
    if (preferred) return preferred;
    try {
      const all = await call('playlist.getAll');
      const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
      const hit = findPlaylistByName(name, lists);
      if (hit && hit.guid) return String(hit.guid);
    } catch (e) {}
    return '';
  }
  function chooseAddPickerTarget(guid, name, stateOverride) {
    const state = stateOverride || addPlState;
    if (!state || !guid) return;
    state.busy = true;
    const source = state.source, opts = state.opts || {};
    if (addPlState === state) closeAddPicker();
    runAddToPlaylist(guid, name, source, opts).catch((e) => console.error(e));
  }
  async function submitAddPickerCreate() {
    const state = addPlState;
    if (!state || state.busy) return;
    const inp = document.getElementById('apNewInput');
    const raw = inp ? inp.value : (state.inputValue || '');
    state.inputValue = raw;
    const v = validateNewPlaylistName(raw);
    if (!v.ok) { apShowError(v.error); if (inp) inp.focus(); return; }
    if (state.loading && state.loadPromise) { try { await state.loadPromise; } catch (e) {} }
    if (addPlState !== state) return;
    const dup = findPlaylistByName(v.name, state.allLists || []);
    if (dup) {
      if (dup.guid && pickerEligiblePlaylists([dup]).length) { chooseAddPickerTarget(dup.guid, dup.name || v.name, state); return; }
      apShowError(T('plerr.nameExists')); if (inp) inp.focus(); return;
    }
    state.busy = true;
    apShowError('');
    const okBtn = document.getElementById('apNewOk');
    if (okBtn) okBtn.disabled = true;
    const res = await callResult('playlist.create', { name: v.name });
    let guid = res.ok ? plExtractGuid(res.data) : '';
    if (!guid) {
      // Bridge contract variants / duplicate responses: resolve the created playlist by name.
      guid = await plFindCreatedGuid(v.name, '');
      if (!guid) {
        if (addPlState === state) {
          state.busy = false;
          if (okBtn) okBtn.disabled = false;
          apShowError(T('plerr.createFail'));
          if (inp) inp.focus();
        }
        return;
      }
    }
    if (addPlState === state) {
      const created = { guid, name: v.name, index: res.ok && res.data && typeof res.data.index === 'number' ? res.data.index : (state.allLists || []).length, trackCount: 0, isActive: false, isLocked: false, isAutoplaylist: false };
      state.playlists = (state.playlists || []).concat([created]);
      state.allLists = (state.allLists || []).concat([created]);
    }
    chooseAddPickerTarget(guid, v.name, state);
  }

  // ---- staged playlist rows + live sync-status badges ----
  function plPathKey(p) {
    let s = String(p || '');
    try { if (typeof bufNormPath === 'function') s = bufNormPath(s); } catch (e) {}
    return s.replace(/^\/private\/tmp\//, '/tmp/');
  }
  function plStagedBatchesFor(guid) {
    return (guid && plStagedBatches.get(guid)) || [];
  }
  function plStagedPendingCount(guid) {
    let n = 0;
    for (const b of plStagedBatchesFor(guid)) {
      for (const e of b.entries) if (!e.flushed && e.adding !== true && e.state !== 'error') n++;
    }
    return n;
  }
  function plUpdateDownloadSummary() {
    const el = document.getElementById('plDlSummary');
    if (!el) return;
    let batches = [];
    try {
      if (typeof favMode !== 'undefined' && !favMode && typeof pl !== 'undefined' && !pl.allMode && pl.guid) {
        batches = plStagedBatchesFor(pl.guid);
      }
    } catch (e) { batches = []; }
    const entries = [];
    for (const b of batches) for (const e of b.entries) entries.push(e);
    if (!entries.length) {
      el.classList.remove('show', 'err');
      el.textContent = '';
      el.style.removeProperty('--pl-dl-pct');
      el.setAttribute('aria-hidden', 'true');
      return;
    }
    const total = entries.length;
    const ready = entries.filter((e) => e.state === 'ready').length;
    const errs = entries.filter((e) => e.state === 'error').length;
    const cancelled = entries.filter((e) => e.state === 'cancelled').length;
    const doneCount = ready + errs + cancelled;
    const active = entries.some((e) => e.state === 'queued' || e.state === 'downloading');
    let text = (active || doneCount < total)
      ? T('pl.dl.summary', { done: Math.min(total, doneCount), total })
      : T('pl.dl.summaryDone', { done: ready, total });
    if (errs) text += ' · ' + T('pl.dl.summaryErr', { n: errs });
    el.textContent = text;
    el.classList.add('show');
    el.classList.toggle('err', errs > 0 && !active && ready === 0);
    el.style.setProperty('--pl-dl-pct', Math.round((doneCount / total) * 100) + '%');
    el.setAttribute('aria-hidden', 'false');
  }
  function plArchiveCachePathFor(url) {
    let u = String(url || '');
    try { if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u); } catch (e) {}
    try {
      const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(u) : null;
      if (plan && plan.target && plan.target.url) u = plan.target.url;
    } catch (e) {}
    try { if (typeof bufCachePathFor === 'function') return bufCachePathFor(u); } catch (e) {}
    return u;
  }
  function plReportEntryQueued(item, entry) {
    try {
      if (item._dcAlbum && item._dcTrack && typeof syncStatusReportDowncodeTrack === 'function') {
        const state = entry.state === 'ready' ? 'ready' : 'queued';
        syncStatusReportDowncodeTrack(item._dcAlbum, Object.assign({}, item._dcTrack, { state }));
      } else if (entry.statusUrl && typeof syncStatusReport === 'function') {
        syncStatusReport({ url: entry.statusUrl }, { state: entry.state === 'ready' ? 'cached' : 'queued', channel: 'archive', total: item.size || 0 });
      }
    } catch (e) {}
  }
  function plStageAddItems(guid, name, items) {
    const entries = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || !item.path) continue;
      const isDc = !!item._dcAlbum;
      let displayPath = String(item._displayPath || item.path || '');
      let statusUrl = String(item._statusUrl || '');
      let remoteUrl = String(item._remoteUrl || '');
      if (isDc) {
        statusUrl = statusUrl || displayPath;
      } else {
        let p = String(item.path || '');
        let u = p;
        try { if (typeof isBufPath === 'function' && isBufPath(p)) u = getOriginalUrl(p); } catch (e) {}
        if (typeof isRemotePath === 'function' && isRemotePath(u)) {
          remoteUrl = remoteUrl || u;
          statusUrl = statusUrl || u;
          displayPath = plArchiveCachePathFor(u);
        }
      }
      const am = (!isDc && remoteUrl && typeof archiveMetaFor === 'function') ? archiveMetaFor(remoteUrl) : null;
      const folder = parentFolder(remoteUrl || displayPath);
      const title = decodeDisplayText(item.title || (am && am.title) || fileTitle(remoteUrl || displayPath));
      const artist = decodeDisplayText(item.artist || (am && am.artist) || '');
      const album = decodeDisplayText(item.album || (am && am.album) || '');
      let fmt = String(item.format || (am && am.format) || '').trim().toUpperCase();
      if (!fmt && typeof iaFmtLabel === 'function') {
        try { fmt = iaFmtLabel({ name: displayPath || remoteUrl || item.path, format: '' }) || ''; } catch (e) {}
      }
      const row = {
        guid, playlistName: name || '', index: 0, path: displayPath, absolutePath: displayPath,
        subsong: 0, title, artist: artist || decodeDisplayText(folder || ''),
        album, bitrate: 0, codec: fmt, format: fmt, duration: item.duration || 0, size: item.size || 0,
        _folder: decodeDisplayText(folder || ''),
        _staged: true, _statusUrl: statusUrl || remoteUrl || displayPath,
        _dcAlbum: item._dcAlbum || null, _dcTrack: item._dcTrack || null,
      };
      row.src = classifyTrackSource({ path: displayPath, absolutePath: displayPath, playlistName: name || '' });
      row.search = foldText(title + ' ' + row.artist + ' ' + album + ' ' + row._folder);
      const entry = {
        id: ++plStagedSeq, guid, batch: null, item, row,
        statusUrl: row._statusUrl, remoteUrl, localPath: '',
        state: item._initialReady ? 'ready' : 'queued',
        flushed: false, adding: false, error: '',
      };
      row._stagedId = entry.id;
      item._stageEntry = entry;
      entries.push(entry);
    }
    if (!entries.length) return null;
    const batch = { guid, name: name || '', entries };
    for (const e of entries) e.batch = batch;
    const arr = plStagedBatches.get(guid) || [];
    arr.push(batch);
    plStagedBatches.set(guid, arr);
    for (const e of entries) plReportEntryQueued(e.item, e);
    plUpdateDownloadSummary();
    return batch;
  }
  function plMergeStagedRows(guid, actual) {
    const batches = plStagedBatchesFor(guid);
    if (!batches.length) return actual;
    const present = new Set();
    for (const r of actual) {
      if (!r) continue;
      present.add(plPathKey(r.path));
      if (r.absolutePath) present.add(plPathKey(r.absolutePath));
    }
    const extras = [];
    for (const b of batches) {
      for (const e of b.entries) {
        const key = plPathKey(e.row.path);
        if (present.has(key)) continue;
        e.row.guid = guid;
        e.row.playlistName = b.name || '';
        e.row.index = actual.length + extras.length;
        e.row._staged = true;
        extras.push(e.row);
      }
    }
    return extras.length ? actual.concat(extras) : actual;
  }
  function plQueueStagedFlush(guid, skipErrors) {
    plFlushChain = plFlushChain.then(() => plFlushStaged(guid, skipErrors)).catch((e) => { console.error(e); });
    return plFlushChain;
  }
  async function plFlushStaged(guid, skipErrors) {
    const batches = plStagedBatchesFor(guid);
    if (!batches.length) return;
    let changed = false;
    for (const batch of batches) {
      const toAdd = [];
      for (const e of batch.entries) {
        if (e.flushed) continue;
        if (e.state === 'ready') { toAdd.push(e); continue; }
        if (e.state === 'error') { if (skipErrors) continue; break; }
        break;
      }
      if (!toAdd.length) continue;
      const items = [];
      for (const e of toAdd) {
        const local = e.localPath || e.row.path;
        if (!local) continue;
        items.push({ path: local, title: e.row.title || '', duration: e.row.duration || 0 });
      }
      if (!items.length) continue;
      for (const e of toAdd) e.adding = true;
      let added = 0;
      try {
        const res = await addTracksSmart(guid, items, true);
        added = res ? (typeof res.addedCount === 'number' ? res.addedCount : items.length) : 0;
      } catch (e) { added = 0; }
      for (const e of toAdd) {
        e.adding = false;
        if (added > 0) e.flushed = true;
      }
      changed = true;
      try {
        if (typeof favMode !== 'undefined' && !favMode && pl.guid === guid) await loadPlaylistRows();
      } catch (e) {}
    }
    if (changed) {
      plUpdateDownloadSummary();
    }
  }
  async function plFinalizeStaged(guid, batch) {
    await plQueueStagedFlush(guid, true);
    if (!batch) return 0;
    let added = 0;
    const remaining = [];
    for (const e of batch.entries) {
      if (e.state === 'ready' && e.flushed) { added++; continue; }
      if (e.state === 'error') remaining.push(e);
    }
    batch.entries = remaining;
    const arr = (plStagedBatches.get(guid) || []).filter((b) => b.entries && b.entries.length);
    if (arr.length) plStagedBatches.set(guid, arr); else plStagedBatches.delete(guid);
    try {
      if (typeof favMode !== 'undefined' && !favMode && pl.guid === guid) await loadPlaylistRows();
    } catch (e) {}
    plUpdateDownloadSummary();
    return added;
  }
  function plSelectStagedTarget(guid, name) {
    try {
      if (typeof favMode !== 'undefined' && favMode && typeof setFavMode === 'function') setFavMode(false);
      pl.allMode = false;
      pl.guid = guid;
      pl.name = name || pl.name || 'Playlist';
      pl.index = -1;
      pl.trackCount = 0;
      const x = (pl.lists || []).find((p) => p && p.guid === guid);
      if (x) { pl.index = x.index; pl.name = x.name || pl.name; pl.trackCount = x.trackCount || 0; }
      pl.selected = null;
      pl.source = 'all';
      try { localStorage.setItem(SRC_FILTER_KEY, 'all'); } catch (e) {}
      if (typeof searchInput !== 'undefined' && searchInput) { searchInput.value = ''; pl.query = ''; }
      try { if (typeof searchClear !== 'undefined' && searchClear) searchClear.classList.remove('show'); } catch (e) {}
      if (typeof plList !== 'undefined' && plList) plList.scrollTop = 0;
      try { if (typeof plClearCtl !== 'undefined' && plClearCtl) plClearCtl.reset(); } catch (e) {}
      resetPlMenuFormState();
      if (typeof setSideTab === 'function') setSideTab('lib');
    } catch (e) {}
  }

  function plDmTaskStateForUrl(u) {
    try {
      if (!u || typeof dlMgrFindTask !== 'function') return '';
      const t = dlMgrFindTask(u);
      return t && t.state ? String(t.state) : '';
    } catch (e) { return ''; }
  }
  function plDmTaskStateForItem(item) {
    try {
      if (!item) return '';
      if (item._dcTrack && item._dcTrack._dmCancelled) return 'cancelled';
      if (item._dcTrack && item._dcTrack._dmPaused) return 'paused';
      if (item._dcTrack && item._dcAlbum) return plDmTaskStateForUrl('dc:' + String(item._dcAlbum.xh || '') + ':' + String(item._dcTrack.h || ''));
      if (item._statusUrl || item._remoteUrl || item.path) return plDmTaskStateForUrl(item._statusUrl || item._remoteUrl || item.path);
    } catch (e) {}
    return '';
  }
  async function localPlaylistPath(item) {
    let p = String((item && item.path) || '');
    if (!p) return '';
    if (typeof item._downloadLocal === 'function') {
      try {
        const cp = await item._downloadLocal();
        return cp ? bufNormPath(cp) : '';
      } catch (e) {
        try {
          if (item._dcAlbum && item._dcTrack && typeof syncStatusReportDowncodeTrack === 'function') {
            syncStatusReportDowncodeTrack(item._dcAlbum, Object.assign({}, item._dcTrack, { state: 'error', err: (e && e.message) || '' }));
          } else if (typeof syncStatusReport === 'function' && (item._statusUrl || item._remoteUrl || item.path)) {
            syncStatusReport({ url: item._statusUrl || item._remoteUrl || item.path }, { state: 'error', channel: 'archive', message: (e && e.message) || '' });
          }
        } catch (e2) {}
        return '';
      }
    }
    if (typeof isBufPath === 'function' && isBufPath(p)) {
      if (typeof bufFileOk === 'function' && await bufFileOk(p)) return bufNormPath(p);
      p = typeof getOriginalUrl === 'function' ? getOriginalUrl(p) : p;
    }
    const remote = typeof isRemotePath === 'function' ? isRemotePath(p) : /^https?:\/\//i.test(p);
    if (!remote) return p;
    let url = typeof getOriginalUrl === 'function' ? getOriginalUrl(p) : p;
    const originalUrl = url;
    const statusUrl = (item && (item._statusUrl || item._remoteUrl)) || originalUrl;
    try {
      const plan = typeof iaQualityPlan === 'function' ? iaQualityPlan(url) : null;
      if (plan && plan.target && plan.target.url) url = plan.target.url;
    } catch (e) {}
    const expected = Number((item && item.size) || 0) || (typeof bufExpectedSize === 'function' ? (bufExpectedSize(url, 0) || 0) : 0);
    const reportArchive = (patch) => {
      try { if (typeof syncStatusReport === 'function') syncStatusReport({ url: statusUrl }, Object.assign({ channel: 'archive' }, patch)); } catch (e) {}
    };
    if (typeof bufIsReady === 'function' && await bufIsReady(url)) {
      const cp = bufNormPath(bufCachePathFor(url));
      reportArchive({ state: 'cached', localPath: cp, loaded: expected || 0, total: expected || 0 });
      return cp;
    }
    if (typeof localMatchResolve === 'function') {
      try {
        const am = typeof archiveMetaFor === 'function' ? archiveMetaFor(url) : null;
        const lmSubject = {
          url,
          name: (item && item.name) || (typeof localMatchFileName === 'function' ? localMatchFileName(url) : ''),
          title: (item && item.title) || (am && am.title) || '',
          artist: (item && item.artist) || (am && am.artist) || '',
          album: (item && item.album) || (am && am.album) || '',
          duration: Number((item && item.duration) || 0) || 0,
          size: expected || Number((item && item.size) || 0) || 0,
          identifier: (am && am.identifier) || '',
        };
        const hit = await localMatchResolve(lmSubject);
        if (hit && hit.path) {
          reportArchive({ state: 'cached', localPath: hit.path, loaded: expected || hit.size || 0, total: expected || hit.size || 0 });
          return hit.path;
        }
      } catch (e) {}
    }
    if (typeof aqDownload !== 'function') return '';
    reportArchive({ state: 'queued', loaded: 0, total: expected });
    let started = false;
    const cp = await aqDownload(url, expected, (got, total) => {
      if (!started) return;
      const tot = Number(total) || expected;
      reportArchive({ state: 'downloading', loaded: got, total: tot, pct: tot > 0 ? Math.max(0, Math.min(99, Math.floor((got / tot) * 100))) : 0 });
    }, null, {
      onStart: () => {
        started = true;
        reportArchive({ state: 'downloading', loaded: 0, total: expected });
      },
    });
    if (!cp) {
      const st = plDmTaskStateForUrl(statusUrl);
      if (st === 'cancelled') { reportArchive({ state: 'cancelled' }); return ''; }
      if (st === 'paused') { reportArchive({ state: 'paused' }); return ''; }
      reportArchive({ state: 'error', message: T('pl.toast.downloadFail') });
      return '';
    }
    if (typeof bufFileOk === 'function' && !(await bufFileOk(cp))) {
      reportArchive({ state: 'error', message: T('pl.toast.downloadFail') });
      return '';
    }
    const local = bufNormPath(cp);
    reportArchive({ state: 'cached', localPath: local, loaded: expected || 0, total: expected || 0 });
    return local;
  }
  async function ensureDownloadedPlaylistItems(items) {
    const list = (items || []).filter((x) => x && x.path);
    const needs = list.some((x) => {
      if (x._downloadLocal || x._dcAlbum) return true;
      const p = String(x.path || '');
      return (typeof isRemotePath === 'function' && isRemotePath(p)) || (typeof isBufPath === 'function' && isBufPath(p) && /^https?:\/\//i.test(typeof getOriginalUrl === 'function' ? getOriginalUrl(p) : ''));
    });
    if (needs) showToast(T('pl.toast.downloading', { n: list.length }), { ms: 2400 });
    const out = new Array(list.length);
    let done = 0;
    const isDcBatch = list.some((x) => x && x._dcAlbum);
    if (isDcBatch && typeof dc !== 'undefined') dc.poolDepth = (dc.poolDepth || 0) + 1;
    let lastProgressAt = 0;
    const runItem = async (item, i) => {
      const e = item._stageEntry;
      if (e && e.state !== 'ready') {
        if (e.state !== 'downloading') e.state = 'queued';
        plUpdateDownloadSummary();
      }
      let local = '';
      try { local = await localPlaylistPath(item); } catch (err) { local = ''; }
      done++;
      if (needs && list.length > 1) {
        const now = Date.now();
        if (now - lastProgressAt > 300 || done >= list.length) {
          lastProgressAt = now;
          try { showToast(T('pl.toast.downloadProgress', { done, total: list.length }), { ms: 1400 }); } catch (err) {}
        }
      }
      if (!local || /^https?:\/\//i.test(local)) {
        const st = plDmTaskStateForItem(item);
        if (e) {
          if (st === 'cancelled') { e.state = 'cancelled'; e.error = ''; }
          else { e.state = 'error'; e.error = 'download failed'; }
          plUpdateDownloadSummary();
        }
        out[i] = null;
        return;
      }
      const readyItem = { path: local, title: item.title || '', duration: item.duration || 0, size: item.size || 0 };
      out[i] = readyItem;
      if (e) {
        e.localPath = local;
        e.row.path = local;
        e.row.absolutePath = local;
        e.state = 'ready';
        plUpdateDownloadSummary();
        plQueueStagedFlush(e.guid, false);
      }
    };
    try {
      // Every item is queued into the global 2-slot scheduler at once; waiting items stay "queued"
      // (never styled/spawned as downloading) until a slot is actually granted.
      await Promise.all(list.map((item, i) => runItem(item, i)));
    } finally {
      if (isDcBatch && typeof dc !== 'undefined') {
        dc.poolDepth = Math.max(0, (dc.poolDepth || 1) - 1);
        if (!dc.poolDepth && typeof dcPump === 'function') { try { dcPump(); } catch (e) {} }
      }
    }
    return out.filter(Boolean);
  }
  async function runAddToPlaylist(guid, name, source, opts) {
    try {
      let items = typeof source === 'function' ? await source() : source;
      if (!Array.isArray(items)) items = items && items.path ? [items] : [];
      items = items.filter((x) => x && x.path);
      if (!items.length) { showToast(T('pl.toast.noItems'), { err: true, ms: 2600 }); return false; }
      const online = items.some((x) => x && (x._downloadLocal || x._dcAlbum || (typeof isRemotePath === 'function' && isRemotePath(x.path))));
      let batch = null;
      if (online) {
        batch = plStageAddItems(guid, name, items);
        if (batch) {
          plSelectStagedTarget(guid, name);
          // Playlist album downloads get the 10 slots before background browse prefetch;
          // playback/priority jobs remain protected by the buffer-cache lane rules.
          try {
            if (typeof bufBrowseCancel === 'function' && items.some((x) => !x._dcAlbum)) bufBrowseCancel();
          } catch (e) {}
          // Cancelling browse prefetch can drop a queued prefetch task for the same URL and
          // reset its sync status to idle; re-seed staged rows as queued before the first paint.
          for (const e of batch.entries) {
            if (e && e.state !== 'ready') { try { plReportEntryQueued(e.item, e); } catch (err) {} }
          }
          try { await refreshPlaylistList(); } catch (e) {}
          try { await loadPlaylistRows(); } catch (e) {}
          plUpdateDownloadSummary();
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      items = await ensureDownloadedPlaylistItems(items);
      if (batch) {
        await plFinalizeStaged(guid, batch);
        if (!items.length) { showToast(T('pl.toast.downloadFail'), { err: true, ms: 3600 }); return false; }
        const added = items.length;
        showToast(T('pl.toast.added', { n: added, name: name }), { ms: 2600 });
        try {
          await refreshPlaylistList();
          if (typeof favMode !== 'undefined' && !favMode && (pl.allMode || pl.guid === guid)) await loadPlaylistRows();
        } catch (e) {}
        return true;
      }
      if (!items.length) { showToast(T('pl.toast.downloadFail'), { err: true, ms: 3600 }); return false; }
      const res = await addTracksSmart(guid, items, true);
      const added = res ? (typeof res.addedCount === 'number' ? res.addedCount : items.length) : 0;
      if (!res || added <= 0) { showToast(T('pl.toast.addFail'), { err: true, ms: 3600 }); return false; }
      showToast(T('pl.toast.added', { n: added, name: name }), { ms: 2600 });
      try {
        await refreshPlaylistList();
        if (typeof favMode !== 'undefined' && !favMode && (pl.allMode || pl.guid === guid)) await loadPlaylistRows();
      } catch (e) {}
      return true;
    } catch (e) {
      showToast(T('pl.toast.addError', { err: ((e && e.message) || e || '') }), { err: true, ms: 4200 });
      return false;
    }
  }

  function makeAddBtn() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rowAct addBtn'; b.innerHTML = PL_ADD_SVG; b.title = T('ap.addButton'); b.setAttribute('data-i18n-title', 'ap.addButton');
    b.addEventListener('click', (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      if (typeof b._onAdd !== 'function') return;
      try { const out = b._onAdd(); if (out && typeof out.catch === 'function') out.catch((err) => console.error(err)); } catch (err) { console.error(err); }
    });
    b.addEventListener('dblclick', (ev) => ev.stopPropagation());
    return b;
  }
  document.addEventListener('pointerdown', (ev) => {
    if (!addPlState || !addPlPickerEl || !addPlPickerEl.classList.contains('open')) return;
    if (addPlState.busy) return;
    if (ev.target && ev.target.isConnected === false) return;
    if (addPlPickerEl.contains(ev.target)) return;
    if (addPlState.anchor && addPlState.anchor.contains && addPlState.anchor.contains(ev.target)) return;
    closeAddPicker();
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (!addPlState || !addPlPickerEl || !addPlPickerEl.classList.contains('open')) return;
    if (addPlState.busy) return;
    if (ev.key === 'Escape' || ev.key === 'Esc') { ev.preventDefault(); ev.stopPropagation(); closeAddPicker(); }
  }, true);
  window.addEventListener('resize', () => { if (addPlState) positionAddPicker(addPlState.anchor); });

  async function refreshPlaylistList() {
    const all = await call('playlist.getAll');
    const listsOk = !!(all && Array.isArray(all.playlists));
    const lists = listsOk ? all.playlists : [];
    if (listsOk && pl.guid && plStagedBatches.has(pl.guid) && !lists.some((x) => x && x.guid === pl.guid)) {
      lists.push({ guid: pl.guid, name: pl.name || 'Playlist', index: lists.length, trackCount: 0, isActive: false, isLocked: false, isAutoplaylist: false });
    }
    for (const x of lists) {
      if (!x || !x.guid) continue;
      const pending = plStagedPendingCount(x.guid);
      if (pending) x.trackCount = (typeof x.trackCount === 'number' ? x.trackCount : 0) + pending;
    }
    pl.lists = lists;
    let cur = lists.find((x) => x && x.guid === pl.guid);
    if (!cur) {
      cur = lists.find((x) => x && x.isActive) || lists[0] || null;
      if (cur && cur.guid !== pl.guid) {
        pl.guid = cur.guid; pl.index = cur.index;
      }
    }
    if (cur) {
      pl.index = cur.index;
      pl.name = cur.name || 'Playlist';
      pl.trackCount = typeof cur.trackCount === 'number' ? cur.trackCount : 0;
      pl.locked = !!(cur.isLocked || cur.isAutoplaylist);
    } else {
      pl.guid = ''; pl.name = 'Playlist'; pl.trackCount = 0;
      pl.locked = false;
    }
    updatePickerLabel();
    renderPlaylistMenu();
    plUpdateDownloadSummary();
  }

  async function selectAllMode() {
    closeLibraryBrowse();
    pl.allMode = true;
    pl.source = 'all';
    resetPlMenuFormState();
    if (favMode) setFavMode(false);
    pl.selected = null;
    if (plClearCtl) plClearCtl.reset();
    plList.scrollTop = 0;
    updatePickerLabel();
    renderPlaylistMenu();
    await refreshPlaylistList();
    await loadPlaylistRows();
    await syncPlayingLocation(false);
  }

  async function selectPlaylist(x) {
    if (!x || !x.guid) return;
    closeLibraryBrowse();
    pl.source = 'all';
    pl.allMode = false;
    resetPlMenuFormState();
    pl.guid = x.guid; pl.index = x.index; pl.selected = null;
    pl.name = x.name || 'Playlist';
    pl.trackCount = typeof x.trackCount === 'number' ? x.trackCount : 0;
    if (favMode) setFavMode(false);
    if (plClearCtl) plClearCtl.reset();
    updatePickerLabel();
    if (!isLiveNowPlayingInfo(x)) await call('playlist.setActive', { playlistGuid: x.guid });
    plList.scrollTop = 0;
    await refreshPlaylistList();
    await loadPlaylistRows();
    await syncPlayingLocation(false);
  }

  async function submitPlMenuCreate() {
    const inp = document.getElementById('plCreateInput');
    const errEl = document.getElementById('plCreateErr');
    const showErr = (m) => { if (errEl) { errEl.textContent = m; errEl.classList.add('show'); } };
    const v = validateNewPlaylistName(inp ? inp.value : '');
    if (!v.ok) { showErr(v.error); if (inp) inp.focus(); return; }
    const dup = findPlaylistByName(v.name, pl.lists);
    if (dup) {
      if (dup.guid && !dup.isLocked && !dup.isAutoplaylist) {
        resetPlMenuFormState(); plPicker.classList.remove('open');
        showToast(T('pl.toast.exists', { name: (dup.name || v.name) }), { ms: 2400 });
        await selectPlaylist(dup);
      } else showErr(T('plerr.nameExists'));
      return;
    }
    const okBtn = document.getElementById('plCreateOk');
    if (okBtn) okBtn.disabled = true;
    const res = await callResult('playlist.create', { name: v.name });
    if (!res.ok || !res.data || !res.data.guid) {
      if (okBtn) okBtn.disabled = false;
      showErr(T('plerr.createFail'));
      return;
    }
    resetPlMenuFormState();
    plPicker.classList.remove('open');
    await refreshPlaylistList();
    const nx = pl.lists.find((x) => x && x.guid === res.data.guid) || { guid: res.data.guid, index: typeof res.data.index === 'number' ? res.data.index : 0, name: v.name, trackCount: 0 };
    await selectPlaylist(nx);
    showToast(T('pl.toast.created', { name: v.name }), { ms: 2400 });
  }

  async function submitPlMenuRename(x) {
    const inp = document.getElementById('plRenameInput');
    const errEl = document.getElementById('plRenameErr');
    const showErr = (m) => { if (errEl) { errEl.textContent = m; errEl.classList.add('show'); } };
    const v = validateNewPlaylistName(inp ? inp.value : '');
    if (!v.ok) { showErr(v.error); if (inp) inp.focus(); return; }
    if (v.name === String(x.name || '').trim()) { plMenuRenamingGuid = ''; renderPlaylistMenu(); return; }
    const dup = findPlaylistByName(v.name, pl.lists);
    if (dup && dup.guid !== x.guid) { showErr(T('plerr.nameExists')); return; }
    const res = await callResult('playlist.rename', { playlistGuid: x.guid, name: v.name });
    if (!res.ok) { showErr(res.code === 'LOCKED' ? T('plerr.locked') : T('plerr.renameFail')); return; }
    plMenuRenamingGuid = '';
    await refreshPlaylistList();
    if (pl.allMode && !favMode) await loadPlaylistRows();
    showToast(T('pl.toast.renamed', { name: v.name }), { ms: 2400 });
  }

  async function createPlaylistByName(rawName) {
    const v = validateNewPlaylistName(rawName);
    if (!v.ok) return { ok: false, error: v.error };
    const dup = findPlaylistByName(v.name, pl.lists);
    if (dup) {
      if (dup.guid && !dup.isLocked && !dup.isAutoplaylist) {
        resetPlMenuFormState();
        plPicker.classList.remove('open');
        showToast(T('pl.toast.exists', { name: (dup.name || v.name) }), { ms: 2400 });
        await selectPlaylist(dup);
        return { ok: true, duplicate: true, guid: dup.guid, name: dup.name || v.name };
      }
      return { ok: false, error: T('plerr.nameExists') };
    }
    const res = await callResult('playlist.create', { name: v.name });
    let guid = res.ok ? plExtractGuid(res.data) : '';
    if (!guid && res.ok) guid = await plFindCreatedGuid(v.name, '');
    if (!guid) return { ok: false, error: T('plerr.createFail') };
    resetPlMenuFormState();
    plPicker.classList.remove('open');
    await refreshPlaylistList();
    const nx = pl.lists.find((x) => x && x.guid === guid) || { guid, index: typeof res.data.index === 'number' ? res.data.index : 0, name: v.name, trackCount: 0 };
    await selectPlaylist(nx);
    showToast(T('pl.toast.created', { name: v.name }), { ms: 2400 });
    return { ok: true, guid, name: v.name };
  }

  async function renamePlaylistEntry(x, rawName) {
    if (!x || !x.guid) return { ok: false, error: T('plerr.renameFail') };
    const v = validateNewPlaylistName(rawName);
    if (!v.ok) return { ok: false, error: v.error };
    if (v.name === String(x.name || '').trim()) return { ok: true, unchanged: true, name: v.name };
    const dup = findPlaylistByName(v.name, pl.lists);
    if (dup && dup.guid !== x.guid) return { ok: false, error: T('plerr.nameExists') };
    const res = await callResult('playlist.rename', { playlistGuid: x.guid, name: v.name });
    if (!res.ok) return { ok: false, error: res.code === 'LOCKED' ? T('plerr.locked') : T('plerr.renameFail') };
    await refreshPlaylistList();
    if (pl.allMode && !favMode) await loadPlaylistRows();
    showToast(T('pl.toast.renamed', { name: v.name }), { ms: 2400 });
    return { ok: true, name: v.name };
  }

  async function deletePlaylistByGuid(x) {
    if (!x || !x.guid) return;
    const res = await callResult('playlist.remove', { playlistGuid: x.guid });
    if (!res.ok) { showToast(T('plerr.deleteFail'), { err: true }); return; }
    const wasViewing = !favMode && !pl.allMode && pl.guid === x.guid;
    resetPlMenuFormState();
    showToast(T('pl.toast.deleted', { name: (x.name || '') }), { ms: 2400 });
    if (wasViewing) {
      await selectAllMode();
    } else {
      await refreshPlaylistList();
      if (pl.allMode && !favMode) await loadPlaylistRows();
    }
  }

  function renderPlaylistMenu() {
    plMenu.innerHTML = '';
    {
      const ae = document.createElement('div');
      ae.className = 'plItem allEntry' + (pl.allMode && !favMode ? ' active' : '');
      const an = document.createElement('span'); an.className = 'nm'; an.textContent = T('plmenu.all');
      const ac = document.createElement('span'); ac.className = 'ct';
      ac.textContent = T('playlist.count', { n: (pl.allMode ? pl.rows.length : (pl.allCount || 0)) });
      ae.appendChild(an); ae.appendChild(ac);
      ae.title = T('plmenu.allTitle');
      ae.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        closeLibraryBrowse();
        resetPlMenuFormState();
        plPicker.classList.remove('open');
        if (pl.allMode && !favMode) {
          if (pl.source !== 'all') setSourceFilter('all');
          return;
        }
        await selectAllMode();
      });
      plMenu.appendChild(ae);
    }
    {
      const fe = document.createElement('div');
      fe.className = 'plItem favEntry' + (favMode ? ' active' : '');
      const fn = document.createElement('span'); fn.className = 'nm';
      fn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3 4.6 13a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9A4.6 4.6 0 0 1 19.4 13z" fill="currentColor"/></svg>';
      fn.appendChild(document.createTextNode(T('plmenu.fav')));
      const fc = document.createElement('span'); fc.className = 'ct'; fc.textContent = T('playlist.count', { n: favorites.length });
      fe.appendChild(fn); fe.appendChild(fc);
      fe.title = T('plmenu.favTitle');
      fe.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeLibraryBrowse();
        resetPlMenuFormState();
        plPicker.classList.remove('open');
        setFavMode(true);
      });
      plMenu.appendChild(fe);
    }
    for (const x of pl.lists) {
      if (x && x.name === FAV_PL_NAME) continue; // mirrored native playlist: represented by the pinned ♥ entry
      const active = !favMode && !pl.allMode && x.guid === pl.guid;
      const it = document.createElement('div');
      it.className = 'plItem' + (active ? ' active' : '');
      if (x.guid) it.dataset.guid = x.guid;
      if (plMenuRenamingGuid === x.guid && canManagePlaylist(x)) {
        it.classList.add('editing');
        const inp = document.createElement('input');
        inp.type = 'text'; inp.id = 'plRenameInput'; inp.className = 'plRenameInput';
        inp.value = x.name || ''; inp.maxLength = 120; inp.spellcheck = false; inp.autocomplete = 'off';
        const save = document.createElement('button');
        save.type = 'button'; save.id = 'plRenameOk'; save.className = 'plActBtn plRenameSave'; save.textContent = T('common.save');
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); submitPlMenuRename(x); }
          else if (ev.key === 'Escape' || ev.key === 'Esc') { ev.preventDefault(); ev.stopPropagation(); plMenuRenamingGuid = ''; renderPlaylistMenu(); }
        });
        inp.addEventListener('input', () => { const er = document.getElementById('plRenameErr'); if (er) { er.textContent = ''; er.classList.remove('show'); } });
        save.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); submitPlMenuRename(x); });
        it.appendChild(inp); it.appendChild(save);
        plMenu.appendChild(it);
        const er = document.createElement('div'); er.className = 'plFormErr'; er.id = 'plRenameErr';
        plMenu.appendChild(er);
        setTimeout(() => { const i = document.getElementById('plRenameInput'); if (i) { i.focus(); i.select(); } }, 0);
        continue;
      }
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = x.name || ('Playlist ' + (x.index + 1));
      const ct = document.createElement('span'); ct.className = 'ct'; ct.textContent = T('playlist.count', { n: (x.trackCount || 0) });
      it.appendChild(nm); it.appendChild(ct);
      const acts = document.createElement('span');
      acts.className = 'plRowActs';
      if (canManagePlaylist(x)) {
        const ren = document.createElement('button');
        ren.type = 'button'; ren.className = 'plActBtn plRenameBtn'; ren.title = T('plmenu.renameTitle'); ren.innerHTML = PL_EDIT_SVG;
        ren.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          plMenuRenamingGuid = x.guid; plMenuCreating = false; renderPlaylistMenu();
        });
        ren.addEventListener('dblclick', (ev) => ev.stopPropagation());
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'plActBtn plDelBtn'; del.title = T('plmenu.deleteTitle'); del.innerHTML = PL_TRASH_SVG;
        let armed = false, armTimer = 0;
        const armReset = () => {
          armed = false;
          if (armTimer) { clearTimeout(armTimer); armTimer = 0; }
          del.classList.remove('armed');
          del.innerHTML = PL_TRASH_SVG;
          del.title = T('plmenu.deleteTitle');
        };
        del.addEventListener('click', async (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (!armed) {
            armed = true; del.classList.add('armed'); del.textContent = T('plmenu.deleteArm'); del.title = T('plmenu.deleteArmTitle');
            armTimer = setTimeout(armReset, 3000);
            return;
          }
          armReset();
          await deletePlaylistByGuid(x);
        });
        del.addEventListener('dblclick', (ev) => ev.stopPropagation());
        acts.appendChild(ren); acts.appendChild(del);
      }
      if (acts.childNodes.length) it.appendChild(acts);
      it.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        closeLibraryBrowse();
        resetPlMenuFormState();
        plPicker.classList.remove('open');
        if (active) {
          if (pl.source !== 'all') setSourceFilter('all');
          return;
        }
        await selectPlaylist(x);
      });
      plMenu.appendChild(it);
    }
    const createWrap = document.createElement('div');
    createWrap.className = 'plCreateWrap';
    if (!plMenuCreating) {
      const nb = document.createElement('button');
      nb.type = 'button'; nb.id = 'plNewBtn'; nb.className = 'plNewBtn'; nb.textContent = T('plmenu.new');
      nb.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        plMenuCreating = true; plMenuRenamingGuid = '';
        renderPlaylistMenu();
      });
      createWrap.appendChild(nb);
    } else {
      const lbl = document.createElement('div'); lbl.className = 'plCreateLbl'; lbl.textContent = T('plmenu.new');
      const row = document.createElement('div'); row.className = 'plCreateRow';
      const inp = document.createElement('input');
      inp.type = 'text'; inp.id = 'plCreateInput'; inp.className = 'plCreateInput';
      inp.placeholder = T('plmenu.createPlaceholder'); inp.maxLength = 120; inp.spellcheck = false; inp.autocomplete = 'off';
      const ok = document.createElement('button');
      ok.type = 'button'; ok.id = 'plCreateOk'; ok.className = 'plCreateOk'; ok.textContent = T('common.create');
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); submitPlMenuCreate(); }
        else if (ev.key === 'Escape' || ev.key === 'Esc') { ev.preventDefault(); ev.stopPropagation(); plMenuCreating = false; renderPlaylistMenu(); }
      });
      inp.addEventListener('input', () => { const er = document.getElementById('plCreateErr'); if (er) { er.textContent = ''; er.classList.remove('show'); } });
      ok.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); submitPlMenuCreate(); });
      row.appendChild(inp); row.appendChild(ok);
      const er = document.createElement('div'); er.className = 'plFormErr'; er.id = 'plCreateErr';
      createWrap.appendChild(lbl); createWrap.appendChild(row); createWrap.appendChild(er);
      setTimeout(() => { const i = document.getElementById('plCreateInput'); if (i) i.focus(); }, 0);
    }
    plMenu.appendChild(createWrap);
    try {
      if (window.__amvShell && typeof window.__amvShell.refreshPlaylists === 'function') window.__amvShell.refreshPlaylists();
    } catch (e) {}
  }
  plPickBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const willOpen = !plPicker.classList.contains('open');
    if (!willOpen) {
      resetPlMenuFormState();
      plPicker.classList.remove('open');
      renderPlaylistMenu();
      return;
    }
    plPicker.classList.add('open');
    refreshPlaylistList();
  });
  document.addEventListener('click', (ev) => {
    if (!plPicker.contains(ev.target)) {
      const wasOpen = plPicker.classList.contains('open');
      plPicker.classList.remove('open');
      if (wasOpen && (plMenuCreating || plMenuRenamingGuid)) {
        resetPlMenuFormState();
        renderPlaylistMenu();
      }
    }
  });

  function makePlaylistRow(t, fallbackIndex, plInfo) {
    const path = t.path || t.absolutePath || '';
    const rawFolder = (t.formats && t.formats.folder && t.formats.folder !== '?') ? t.formats.folder : parentFolder(t.absolutePath || path);
    const folder = decodeDisplayText(rawFolder);
    let title = decodeDisplayText(t.title || fileTitle(t.absolutePath || path));
    let artist = decodeDisplayText(t.artist || t.albumArtist || '');
    let album = decodeDisplayText(t.album || '');
    const shown = typeof iaDisplayFor === 'function' ? iaDisplayFor(path, title, artist, album) : null;
    if (shown) {
      if (shown.title) title = decodeDisplayText(shown.title);
      if (!artist && shown.artist) artist = decodeDisplayText(shown.artist);
      if (!album && shown.album) album = decodeDisplayText(shown.album);
    }
    if (!artist) artist = folder || '';
    const row = {
      guid: plInfo.guid, playlistName: plInfo.name,
      index: typeof t.index === 'number' ? t.index : fallbackIndex,
      path, absolutePath: t.absolutePath || '', subsong: t.subsong || 0,
      title, artist, album,
      bitrate: typeof t.bitrate === 'number' ? t.bitrate : parseInt(t.bitrate, 10) || 0,
      codec: t.codec || '', format: t.codec || t.format || '',
      duration: typeof t.duration === 'number' ? t.duration : 0,
      _folder: folder,
    };
    row.src = classifyTrackSource({ path, absolutePath: row.absolutePath, playlistName: row.playlistName });
    row.search = foldText([title, artist, album, folder, searchFileName(path), fileTitle(path)].join(' '));
    return row;
  }

  function makeLiveNowPlayingRow(t, i) {
    const raw = t || {};
    const path = String(raw.path || raw.local || raw.url || '');
    const abs = String(raw.path || raw.local || raw.url || path);
    const row = makePlaylistRow({
      path,
      absolutePath: abs,
      subsong: raw.subsong || 0,
      title: raw.title || '',
      artist: raw.artist || raw.albumArtist || '',
      album: raw.album || '',
      duration: raw.duration || 0,
      bitrate: raw.bitrate || 0,
      codec: raw.codec || '',
      format: raw.format || '',
      trackNumber: raw.trackNumber || 0,
    }, i, { guid: pl.guid, name: pl.name || 'Now Playing' });
    row.guid = pl.guid;
    row.index = i;
    row.path = path;
    row.absolutePath = abs;
    row._liveNp = true;
    row._liveTrack = raw;
    row._liveIndex = i;
    return row;
  }

  function liveNowPlayingRows() {
    if (!window.__amvNowPlaying || typeof window.__amvNowPlaying.getQueue !== 'function') return [];
    let q = null;
    try { q = window.__amvNowPlaying.getQueue(); } catch (e) { q = null; }
    const tracks = q && Array.isArray(q.tracks) ? q.tracks : [];
    return tracks.map(makeLiveNowPlayingRow);
  }

  function loadLiveNowPlayingRows() {
    pl.rows = liveNowPlayingRows();
    pl.trackCount = pl.rows.length;
    pl.selected = null;
    applyFilter();
  }

  async function loadPlaylistRows() {
    const seq = ++pl.loadSeq;
    if (pl.allMode) {
      const out = [];
      const seen = new Set();
      for (const x of pl.lists) {
        if (!x || !x.guid) continue;
        if (x.name === FAV_PL_NAME) continue; // mirrored native favorites: represented by ♥ Yêu thích
        const info = { guid: x.guid, name: x.name || ('Playlist ' + ((x.index || 0) + 1)) };
        let start = 0;
        for (let guard = 0; guard < 200; guard++) {
          const r = await call('playlist.getTracks', {
            playlistGuid: info.guid, start, count: 500,
            fields: ['path', 'absolutePath', 'subsong', 'title', 'artist', 'albumArtist', 'album', 'bitrate', 'codec', 'duration', 'trackNumber', 'totalTracks'],
            formats: { folder: '[$directory(%path%,1)]' },
          });
          if (seq !== pl.loadSeq) return;
          if (!r || !Array.isArray(r.tracks)) break;
          for (let i = 0; i < r.tracks.length; i++) {
            const row = makePlaylistRow(r.tracks[i], start + i, info);
            const key = rowIdentityKey(row);
            if (key && seen.has(key)) continue;
            if (key) seen.add(key);
            row._allOrd = out.length + 1;
            out.push(row);
          }
          start += r.tracks.length;
          if (!r.tracks.length || start >= (r.total || 0)) break;
        }
      }
      if (seq !== pl.loadSeq) return;
      pl.rows = out;
      pl.allCount = out.length;
      applyFilter();
      return;
    }
    const guid = pl.guid;
    if (!guid) { pl.rows = []; applyFilter(); return; }
    if (isLiveNowPlayingInfo({ guid, name: pl.name })) { loadLiveNowPlayingRows(); return; }
    const info = { guid, name: pl.name || 'Playlist' };
    const out = [];
    let start = 0;
    for (let guard = 0; guard < 200; guard++) {
      const r = await call('playlist.getTracks', {
        playlistGuid: guid, start, count: 500,
        fields: ['path', 'absolutePath', 'subsong', 'title', 'artist', 'albumArtist', 'album', 'bitrate', 'codec', 'duration', 'trackNumber', 'totalTracks'],
        formats: { folder: '[$directory(%path%,1)]' },
      });
      if (seq !== pl.loadSeq) return;
      if (!r || !Array.isArray(r.tracks)) break;
      for (let i = 0; i < r.tracks.length; i++) {
        out.push(makePlaylistRow(r.tracks[i], start + i, info));
      }
      start += r.tracks.length;
      if (!r.tracks.length || start >= (r.total || 0)) break;
    }
    if (seq !== pl.loadSeq) return;
    pl.rows = plMergeStagedRows(guid, out);
    applyFilter();
  }

  function applyFilter() {
    const q = foldText(pl.query).trim();
    const terms = q ? q.split(/\s+/) : null;
    pl.view = [];
    pl.rows.forEach((r, i) => {
      if (!rowPassesSourceFilter(r)) return;
      if (terms && !terms.every((t) => r.search.indexOf(t) >= 0)) return;
      pl.view.push(i);
    });
    plSpacer.style.height = (pl.view.length * ROW_H) + 'px';
    if (!pl.rows.length) plEmpty.textContent = pl.allMode ? T('empty.noTracks') : T('empty.playlist');
    else if (!terms && pl.source !== 'all') plEmpty.textContent = T('empty.noSource');
    else plEmpty.textContent = T('empty.noMatch');
    plEmpty.classList.toggle('show', pl.view.length === 0);
    renderRows(true);
    updateFoot();
    updateJump();
    plUpdateDownloadSummary();
  }

  function updateFoot() {
    const filtered = !!pl.query || pl.source !== 'all';
    let total = 0;
    if (filtered) { for (const vi of pl.view) total += pl.rows[vi].duration || 0; }
    else { for (const r of pl.rows) total += r.duration || 0; }
    const mins = Math.round(total / 60);
    plFootL.textContent = filtered ? T('playlist.foot', { shown: pl.view.length, total: pl.rows.length }) : T('playlist.count', { n: pl.rows.length });
    plFootR.textContent = mins > 0 ? (mins >= 60 ? T('common.durHours', { h: Math.floor(mins / 60), m: (mins % 60) }) : T('common.durMins', { m: mins })) : '';
    if (plClearCtl) plClearCtl.setEnabled(!pl.allMode && pl.rows.length && !isLiveNowPlayingSelected());
    updatePickerLabel();
  }

  const thumbCache = new Map(); // key -> url | null (no art)
  function thumbKey(r) { return r.path + '|' + r.subsong; }
  function attachThumb(thumbEl, r) {
    if (window.__amvSongRow && typeof window.__amvSongRow.paintThumb === 'function') {
      window.__amvSongRow.paintThumb(thumbEl, r, 'ph');
      return;
    }
    const key = thumbKey(r);
    thumbEl.innerHTML = '';
    const ph = document.createElement('span'); ph.className = 'ph'; ph.innerHTML = '&#9835;';
    thumbEl.appendChild(ph);
    if (!r.path) return;
    if (thumbCache.get(key) === null) return;
    let url = thumbCache.get(key);
    if (!url) {
      url = '/~art/track?path=' + encodeURIComponent(r.path) + '&type=front&maxSize=96';
      if (r.subsong) url += '&subsong=' + encodeURIComponent(r.subsong);
    }
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async';
    img.onload = () => { thumbCache.set(key, img.src); if (ph.parentNode) ph.remove(); };
    img.onerror = () => { thumbCache.set(key, null); img.remove(); };
    img.src = url;
    thumbEl.appendChild(img);
  }

  let renderedRange = '';
  const rowPool = [];
  let plDragActiveFrom = -1;
  function plNormPlayPath(p) {
    const s = String(p || '').trim();
    if (!s) return '';
    return bufNormPath(s).replace(/\|subsong:\d+$/i, '');
  }
  function plAddPathAlias(set, raw) {
    const s = String(raw || '').trim();
    if (!s) return;
    set.add(plNormPlayPath(s));
    try {
      if (typeof getOriginalUrl === 'function') {
        const ou = getOriginalUrl(s);
        if (ou && ou !== s) set.add(plNormPlayPath(ou));
      }
    } catch (e) {}
    try {
      if (typeof amvDirectFallbackPath === 'function') {
        const fb = amvDirectFallbackPath(s);
        if (fb) set.add(plNormPlayPath(fb));
      }
    } catch (e) {}
    try {
      if (typeof favStreamCachePath === 'function' && typeof isStrPath === 'function' && isStrPath(s)) {
        const cp = favStreamCachePath(s);
        if (cp) set.add(plNormPlayPath(cp));
      }
    } catch (e) {}
  }
  let plPlaybackAliasCacheKey = '';
  let plPlaybackAliasCache = null;
  function plCurrentPlaybackAliases() {
    const cacheKey = (state || '') + '|' + String((track && (track.path || track.absolutePath || track.handle)) || '');
    if (cacheKey === plPlaybackAliasCacheKey && plPlaybackAliasCache) return plPlaybackAliasCache;
    plPlaybackAliasCacheKey = cacheKey;
    const set = new Set();
    if (!track || state === 'stopped') {
      plPlaybackAliasCache = set;
      return set;
    }
    plAddPathAlias(set, track.path);
    plAddPathAlias(set, track.absolutePath || track.handle);
    if (typeof favResolveTarget === 'function') {
      try {
        const t = favResolveTarget(track.path, track.absolutePath || track.handle, track.subsong);
        plAddPathAlias(set, t.localPath);
        plAddPathAlias(set, t.path);
        plAddPathAlias(set, t.rawRemote);
      } catch (e) {}
    }
    try {
      if (typeof aqQueueActiveForCurrent === 'function' && aqQueueActiveForCurrent() && activeArchiveQueue) {
        const it = activeArchiveQueue.items[activeArchiveQueue.index];
        if (it) { plAddPathAlias(set, it.url); plAddPathAlias(set, it.local); }
      }
    } catch (e) {}
    try {
      if (typeof dcQueueActive === 'function' && dcQueueActive() && dc.queue && dc.queue.album) {
        const it = dc.queue.album.tracks[dc.queue.index];
        if (it) plAddPathAlias(set, it.localPath);
      }
    } catch (e) {}
    plPlaybackAliasCache = set;
    return set;
  }
  function plRowAliasPaths(r) {
    const set = new Set();
    if (!r) return set;
    plAddPathAlias(set, r.path);
    plAddPathAlias(set, r.absolutePath);
    return set;
  }
  function plAliasPathsOverlap(rowPaths, playPaths) {
    for (const p of rowPaths) if (playPaths.has(p)) return true;
    if (typeof iaKey === 'function') {
      const keys = new Set();
      for (const p of playPaths) {
        try { const k = iaKey(p); if (k) keys.add(k); } catch (e) {}
      }
      for (const p of rowPaths) {
        try { const k = iaKey(p); if (k && keys.has(k)) return true; } catch (e) {}
      }
    }
    return false;
  }
  function plRowMatchesActiveQueueUrl(r) {
    if (!r || !track || state === 'stopped' || typeof iaKey !== 'function') return false;
    const rowUrls = [r.path, r.absolutePath, typeof getOriginalUrl === 'function' ? getOriginalUrl(r.path) : ''].filter(Boolean);
    const rowKeys = new Set();
    for (const u of rowUrls) {
      try { const k = iaKey(u); if (k) rowKeys.add(k); } catch (e) {}
    }
    if (!rowKeys.size) return false;
    try {
      if (typeof aqQueueActiveForCurrent === 'function' && aqQueueActiveForCurrent() && activeArchiveQueue) {
        const it = activeArchiveQueue.items[activeArchiveQueue.index];
        if (it && it.url && rowKeys.has(iaKey(it.url))) return true;
        const list = it && it.url && typeof iaVariantsOf === 'function' ? iaVariantsOf(it.url) : null;
        if (list && list.some((v) => v && v.url && rowKeys.has(iaKey(v.url)))) return true;
      }
    } catch (e) {}
    try {
      if (typeof dcQueueActive === 'function' && dcQueueActive() && dc.queue && dc.queue.album) {
        const it = dc.queue.album.tracks[dc.queue.index];
        const cur = plNormPlayPath(track.absolutePath || track.path || track.handle);
        if (!it || !it.localPath || plNormPlayPath(it.localPath) !== cur) return false;
        const trTitle = foldText(track.title || it.title || '');
        const rowTitle = foldText(r.title || '');
        if (trTitle && rowTitle && trTitle === rowTitle) return true;
      }
    } catch (e) {}
    return false;
  }
  function rowPlayPath(r) {
    if (!r) return '';
    return plNormPlayPath(r.absolutePath || r.path || '');
  }
  function currentPlayingPath() {
    if (!track || state === 'stopped') return '';
    return plNormPlayPath(track.absolutePath || track.path || track.handle || '');
  }
  function plPlayingFollowKey() {
    const cur = currentPlayingPath();
    if (cur) return 'p:' + cur;
    if (typeof favKeyOf === 'function' && track) {
      const k = favKeyOf(track.path, track.absolutePath || track.handle, track.subsong);
      if (k) return 'k:' + k;
    }
    return (pl.playingGuid || '') + '|' + pl.playingIndex;
  }
  function isPlayingRow(r) {
    if (r && r._liveNp && window.__amvNowPlaying && typeof window.__amvNowPlaying.getQueue === 'function') {
      let q = null;
      try { q = window.__amvNowPlaying.getQueue(); } catch (e) { q = null; }
      const tracks = (q && q.tracks) || [];
      const live = track && state !== 'stopped' ? track : null;
      if (live) {
        const livePaths = [live.absolutePath, live.path, live.handle, live.local].filter(Boolean).map(plNormPlayPath);
        if (livePaths.length) {
          for (let i = 0; i < tracks.length; i++) {
            const keys = [tracks[i].path, tracks[i].local, tracks[i].url].filter(Boolean).map(plNormPlayPath);
            if (keys.some((k) => livePaths.includes(k))) return i === r.index;
          }
        }
      }
      return r.index === ((q && typeof q.index === 'number') ? q.index : 0);
    }
    if (pl.playingIndex >= 0 && rowGuid(r) === pl.playingGuid && r.index === pl.playingIndex) return true;
    if (!track || state === 'stopped') return false;
    if (typeof favKeyOf === 'function') {
      try {
        const rk = favKeyOf(r.path, r.absolutePath, r.subsong);
        const tk = favKeyOf(track.path, track.absolutePath || track.handle, track.subsong);
        if (rk && tk && rk === tk) return true;
      } catch (e) {}
    }
    const playPaths = plCurrentPlaybackAliases();
    if (plAliasPathsOverlap(plRowAliasPaths(r), playPaths)) return true;
    if (plRowMatchesActiveQueueUrl(r)) return true;
    return false;
  }
  function wireRowActs(el, r) {
    el._favBtn._entry = favEntryFromLibRow(r);
    paintFavBtn(el._favBtn, favKeyOf(r.path, r.absolutePath, r.subsong));
    el._addBtn._onAdd = () => {
      const item = addItemFromPlaylistRow(r);
      if (!item) { showToast(T('pl.toast.noItems'), { err: true, ms: 2400 }); return null; }
      return openAddToPlaylist([item], el._addBtn);
    };
    el._delBtn.title = pl.allMode && r.playlistName ? T('pl.ctx.removeFrom', { name: r.playlistName }) : T('pl.ctx.remove');
    el._delBtn._onDel = () => deletePlaylistTrack(r);
    if (isRemotePath(r.path)) {
      const am = archiveMetaFor(r.path);
      const op = getOriginalUrl(r.path);
      let fn = ''; try { fn = iaDecode(op.split('?')[0].split('/').pop()); } catch (e) {}
      paintDlBtn(el._dlBtn, { url: op, album: (am && (am.album || am.identifier)) || 'Online', fileName: fn, size: 0, title: r.title });
    } else paintDlBtn(el._dlBtn, null);
  }
  function renderRows(force) {
    const st = plList.scrollTop, vh = plList.clientHeight || 400;
    const first = Math.max(0, Math.floor(st / ROW_H) - 4);
    const last = Math.min(pl.view.length, Math.ceil((st + vh) / ROW_H) + 4);
    const selKey = pl.selected ? (rowGuid(pl.selected) + ':' + pl.selected.index) : '';
    const sig = first + ':' + last + ':' + pl.view.length + ':' + pl.playingGuid + ':' + pl.playingIndex + ':' + plPlayingFollowKey() + ':' + pl.guid + ':' + (pl.allMode ? 'A' : 'P') + ':' + pl.source + ':' + state + ':' + selKey + ':' + plDragActiveFrom;
    if (!force && sig === renderedRange) return;
    renderedRange = sig;
    plPlaybackAliasCacheKey = '';
    const need = Math.max(0, last - first);
    while (rowPool.length < need) {
      const el = document.createElement('div');
      el.className = 'plRow';
      el.innerHTML = '<div class="idx"><span class="num"></span><span class="eq"><i></i><i></i><i></i></span><span class="playMini"><svg viewBox="0 0 12 12"><path d="M3 1.8v8.4c0 .5.6.8 1 .5l6-4.2a.6.6 0 0 0 0-1L4 1.3c-.4-.3-1 0-1 .5z" fill="currentColor"/></svg></span></div>'
        + '<div class="thumb"></div><div class="meta"><div class="tt"></div><div class="ar"></div></div><div class="br"></div><div class="ln"></div>';
      el._thumbKey = '';
      ensureRowActs(el);
      el.addEventListener('click', () => {
        if (el._row) { pl.selected = el._row; renderRows(true); }
      });
      el.addEventListener('dblclick', (ev) => {
        ev.preventDefault();
        if (el._row) playRow(el._row);
      });
      el.querySelector('.playMini').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (el._row) playRow(el._row);
      });
      el.querySelector('.playMini').addEventListener('dblclick', (ev) => ev.stopPropagation());
      el.addEventListener('contextmenu', (ev) => {
        const row = el._row;
        if (!row) return;
        ev.preventDefault(); ev.stopPropagation();
        const delLbl = pl.allMode && row.playlistName ? T('pl.ctx.removeFrom', { name: row.playlistName }) : T('pl.ctx.remove');
        openRowCtxMenu(ev, [
          { label: T('pl.ctx.play'), icon: ROW_PLAY_SVG, action: () => playRow(row) },
          ...uqMenuItems([{ path: row.absolutePath || row.path, subsong: row.subsong || 0 }]),
          { label: delLbl, icon: TRASH_SVG, danger: true, action: () => deletePlaylistTrack(row) },
        ]);
      });
      plSpacer.appendChild(el);
      rowPool.push(el);
    }
    if (force) updateJump();
    for (let k = 0; k < rowPool.length; k++) {
      const el = rowPool[k];
      if (k >= need) { el.style.display = 'none'; el._rowIndex = -1; el._vi = -1; el._row = null; el.classList.remove('dragging'); continue; }
      const vi = first + k;
      const r = pl.rows[pl.view[vi]];
      if (!r) { el.style.display = 'none'; el._row = null; el._vi = -1; el.classList.remove('dragging'); continue; }
      el.style.display = 'flex';
      el.style.top = (vi * ROW_H + 2) + 'px';
      el._rowIndex = r.index;
      el._vi = vi;
      el._row = r;
      el.dataset.guid = rowGuid(r);
      el.dataset.index = String(r.index);
      el.dataset.src = rowSource(r);
      el.classList.toggle('dragging', plDragActiveFrom === vi);
      el.classList.toggle('plStaged', !!r._staged);
      const playing = isPlayingRow(r);
      el.classList.toggle('playing', playing);
      el.classList.toggle('run', playing && state === 'playing');
      el.classList.toggle('selected', !playing && pl.selected === r);
      el.querySelector('.num').textContent = String(pl.allMode ? (r._allOrd || (vi + 1)) : (r.index + 1));
      el.querySelector('.tt').textContent = r.title;
      el.querySelector('.ar').textContent = r.artist;
      el.querySelector('.br').textContent = r.bitrate > 0 ? r.bitrate + ' kbps' : '';
      el.querySelector('.ln').textContent = fmtLen(r.duration);
      el.title = r.title + (r.artist ? ' — ' + r.artist : '') + (pl.allMode && r.playlistName ? ' · ' + r.playlistName : '');
      wireRowActs(el, r);
      paintPlRowBufFmt(el, r);
      const tk = thumbKey(r);
      if (el._thumbKey !== tk) { el._thumbKey = tk; attachThumb(el.querySelector('.thumb'), r); }
    }
  }
  plList.addEventListener('scroll', () => { renderRows(false); updateJump(); closeRowCtxMenu(); });
  function onPlaylistLayout() { renderRows(true); updateJump(); }

  // ---------- drag-and-drop reorder (pointer based; works with WKWebView + Finder drops) ----------
  const REORDER_THRESHOLD = 6;
  function createPointerReorder(opts) {
    const el = opts.container;
    const scrollEl = opts.scrollEl || el;
    let drag = null, ghost = null, line = null, raf = 0;
    let fromPos = -1, toPos = -1;
    let pointerX = 0, pointerY = 0, startX = 0, startY = 0;
    let grabOffset = 0, rowLeft = 0, rowWidth = 0, rowHeight = 0;
    let suppressClick = false, suppressTimer = 0;

    function ensureLine() {
      if (!line) {
        line = document.getElementById('plDragLine');
        if (!line) {
          line = document.createElement('div');
          line.id = 'plDragLine';
          document.body.appendChild(line);
        }
      }
      return line;
    }
    function hideLine() { if (line) line.classList.remove('show'); }
    function armSuppressClick() {
      suppressClick = true;
      if (suppressTimer) clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressClick = false; suppressTimer = 0; }, 60);
    }
    function removeWindowListeners() {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onKey, true);
    }
    function cleanup() {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (ghost) { ghost.remove(); ghost = null; }
      hideLine();
      document.body.classList.remove('plReordering');
      removeWindowListeners();
      const wasActive = !!(drag && drag.active);
      drag = null;
      fromPos = -1; toPos = -1;
      if (wasActive && opts.onDragEnd) opts.onDragEnd();
    }
    function update() {
      if (!drag || !drag.active) return;
      if (ghost) ghost.style.top = (pointerY - grabOffset) + 'px';
      const res = opts.computeTarget ? opts.computeTarget({ pointerX, pointerY, fromPos, rowLeft, rowWidth }) : null;
      toPos = res && typeof res.to === 'number' ? res.to : fromPos;
      if (!res || res.lineTop == null || toPos === fromPos) { hideLine(); return; }
      const ln = ensureLine();
      ln.style.left = (res.lineLeft != null ? res.lineLeft : rowLeft) + 'px';
      ln.style.width = Math.max(0, res.lineWidth != null ? res.lineWidth : rowWidth) + 'px';
      ln.style.top = (res.lineTop - 1) + 'px';
      ln.classList.add('show');
    }
    function startDrag(ev) {
      const rowEl = drag.rowEl;
      pointerX = ev.clientX; pointerY = ev.clientY;
      drag.active = true;
      if (opts.onDragStart) opts.onDragStart(fromPos, rowEl);
      if (typeof closeRowCtxMenu === 'function') closeRowCtxMenu();
      ensureLine();
      const g = rowEl.cloneNode(true);
      g.className = opts.ghostClass + (rowEl.classList.contains('playing') ? ' playing' : '');
      g.removeAttribute('style');
      g.style.left = rowLeft + 'px';
      g.style.top = (pointerY - grabOffset) + 'px';
      g.style.width = rowWidth + 'px';
      g.style.height = rowHeight + 'px';
      g.style.display = 'flex';
      document.body.appendChild(g);
      ghost = g;
      document.body.classList.add('plReordering');
      update();
      raf = requestAnimationFrame(autoScrollStep);
    }
    function autoScrollStep() {
      raf = 0;
      if (!drag || !drag.active) return;
      const r = scrollEl.getBoundingClientRect();
      const edge = 44;
      let dy = 0;
      if (pointerY < r.top + edge) {
        const t = Math.min(1, Math.max(0, (r.top + edge - pointerY) / edge));
        dy = -Math.max(2, Math.ceil(16 * t));
      } else if (pointerY > r.bottom - edge) {
        const t = Math.min(1, Math.max(0, (pointerY - (r.bottom - edge)) / edge));
        dy = Math.max(2, Math.ceil(16 * t));
      }
      if (dy) {
        const max = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        const before = scrollEl.scrollTop;
        scrollEl.scrollTop = Math.max(0, Math.min(max, before + dy));
        if (scrollEl.scrollTop !== before) {
          if (opts.onScroll) opts.onScroll();
          update();
        }
      }
      if (drag && drag.active) raf = requestAnimationFrame(autoScrollStep);
    }
    function onMove(ev) {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      if (!drag.active) {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        if (dx * dx + dy * dy < REORDER_THRESHOLD * REORDER_THRESHOLD) return;
        startDrag(ev);
      }
      if (!drag || !drag.active) return;
      ev.preventDefault();
      pointerX = ev.clientX; pointerY = ev.clientY;
      update();
    }
    function onUp(ev) {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      if (!drag.active) { cleanup(); return; }
      ev.preventDefault();
      pointerX = ev.clientX; pointerY = ev.clientY;
      update();
      const from = fromPos, to = toPos;
      cleanup();
      armSuppressClick();
      if (to >= 0 && to !== from && opts.onDrop) {
        try { const out = opts.onDrop(from, to); if (out && out.catch) out.catch(console.error); } catch (e) { console.error(e); }
      }
    }
    function onCancel(ev) {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      const wasActive = !!drag.active;
      cleanup();
      if (wasActive) armSuppressClick();
    }
    function onKey(ev) {
      if (ev.key !== 'Escape') return;
      ev.preventDefault(); ev.stopPropagation();
      const wasActive = !!(drag && drag.active);
      cleanup();
      if (wasActive) armSuppressClick();
    }

    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || ev.isPrimary === false) return;
      if (drag) return;
      if (!opts.canStart()) return;
      const target = ev.target;
      if (!target || !target.closest) return;
      const rowEl = target.closest(opts.rowSelector);
      if (!rowEl || !el.contains(rowEl)) return;
      if (target.closest(opts.actionSelector || '.rowAct, button, .playMini, input, select, textarea, a')) return;
      const pos = opts.getPosition(rowEl);
      if (!(pos >= 0)) return;
      const rr = rowEl.getBoundingClientRect();
      drag = { pointerId: ev.pointerId, rowEl, active: false };
      fromPos = pos; toPos = pos;
      startX = ev.clientX; startY = ev.clientY;
      pointerX = ev.clientX; pointerY = ev.clientY;
      grabOffset = ev.clientY - rr.top;
      rowLeft = rr.left; rowWidth = rr.width; rowHeight = rr.height;
      window.addEventListener('pointermove', onMove, { capture: true, passive: false });
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onCancel, true);
      window.addEventListener('keydown', onKey, true);
    });
    el.addEventListener('click', (ev) => {
      if (!suppressClick) return;
      suppressClick = false;
      ev.preventDefault(); ev.stopPropagation();
    }, true);
    el.addEventListener('dblclick', (ev) => {
      if (!suppressClick) return;
      suppressClick = false;
      ev.preventDefault(); ev.stopPropagation();
    }, true);
  }

  function canReorderPlaylistNow() {
    if (favMode) return false;
    if (pl.allMode) return false;
    if (isLiveNowPlayingSelected()) return false;
    if (pl.source !== 'all') return false;
    if (typeof sideEl !== 'undefined' && (sideEl.classList.contains('iaMode') || sideEl.classList.contains('dcMode') || sideEl.classList.contains('ytMode'))) return false;
    if (!pl.guid || pl.rows.length < 2 || pl.reorderBusy) return false;
    if (pl.rows.some((r) => r && r._staged)) return false;
    if (String(pl.query || '').trim() || pl.view.length !== pl.rows.length) return false;
    if (pl.locked) return false;
    return true;
  }

  async function commitPlaylistReorder(fromPos, toPos) {
    if (!canReorderPlaylistNow()) return;
    if (fromPos === toPos || fromPos < 0 || toPos < 0 || fromPos >= pl.rows.length || toPos >= pl.rows.length) return;
    const guid = pl.guid;
    const beforeRows = pl.rows.slice();
    const movedRow = beforeRows[fromPos];
    const newRows = beforeRows.slice();
    newRows.splice(fromPos, 1);
    newRows.splice(toPos, 0, movedRow);
    const newOrder = newRows.map((r) => r.index);
    const playingRow = (pl.playingGuid === guid && pl.playingIndex >= 0) ? beforeRows.find((r) => r.index === pl.playingIndex) : null;
    const selectedRow = pl.selected && beforeRows.indexOf(pl.selected) >= 0 ? pl.selected : null;
    for (let i = 0; i < newRows.length; i++) newRows[i].index = i;
    pl.rows = newRows;
    if (playingRow) { const ni = newRows.indexOf(playingRow); pl.playingIndex = ni >= 0 ? ni : -1; }
    pl.selected = selectedRow;
    pl.reorderBusy = true;
    applyFilter();
    try {
      const res = await call('playlist.reorder', { playlistGuid: guid, newOrder });
      if (!res) {
        if (pl.guid === guid) {
          await loadPlaylistRows();
          await syncPlayingLocation(false);
        }
        showToast(T('pl.toast.reorderFail'), { err: true });
      }
    } finally {
      pl.reorderBusy = false;
    }
  }

  createPointerReorder({
    container: plListWrap,
    scrollEl: plList,
    rowSelector: '.plRow',
    actionSelector: '.rowAct, .playMini, button, input, select, textarea, a',
    canStart: canReorderPlaylistNow,
    getPosition: (rowEl) => {
      const vi = rowEl._vi;
      return (typeof vi === 'number' && vi >= 0 && vi < pl.rows.length) ? vi : -1;
    },
    computeTarget: ({ pointerY, fromPos, rowLeft, rowWidth }) => {
      const n = pl.rows.length;
      if (!n) return null;
      const rect = plList.getBoundingClientRect();
      const contentY = pointerY - rect.top + plList.scrollTop;
      let k = Math.round(contentY / ROW_H);
      if (k < 0) k = 0; else if (k > n) k = n;
      let to = k > fromPos ? k - 1 : k;
      if (to < 0) to = 0; else if (to > n - 1) to = n - 1;
      if (to === fromPos) return { to, lineTop: null };
      const spacerRect = plSpacer.getBoundingClientRect();
      return { to, lineTop: spacerRect.top + k * ROW_H, lineLeft: rowLeft, lineWidth: rowWidth };
    },
    ghostClass: 'plRow plDragGhost',
    onDragStart: (fromPos) => {
      plDragActiveFrom = fromPos;
      renderRows(true);
    },
    onDragEnd: () => {
      plDragActiveFrom = -1;
      for (const el of rowPool) el.classList.remove('dragging');
      renderRows(true);
    },
    onScroll: () => { renderRows(false); },
    onDrop: commitPlaylistReorder,
  });

  async function playRow(rowOrIndex) {
    let row = (rowOrIndex && typeof rowOrIndex === 'object') ? rowOrIndex : null;
    if (!row && typeof rowOrIndex === 'number') row = pl.rows.find((r) => r.index === rowOrIndex) || null;
    if (!row) return;
    if (row._staged) { showToast(T('pl.toast.pendingPlay'), { ms: 1800 }); return; }
    if (row._liveNp) {
      if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
      if (window.__amvNowPlaying && typeof window.__amvNowPlaying.playQueueIndex === 'function') {
        await window.__amvNowPlaying.playQueueIndex(typeof row.index === 'number' ? row.index : row._liveIndex, row._liveTrack || row);
      }
      return;
    }
    const guid = rowGuid(row);
    const idx = typeof row.index === 'number' ? row.index : -1;
    if (!guid || idx < 0) return;
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    const rp = String(row.absolutePath || row.path || '');
    if (rp && !isBufPath(rp) && !/^https?:\/\//i.test(rp) && typeof previewTrackArt === 'function') previewTrackArt(row);
    if (isBufPath(rp) || /^https?:\/\//i.test(rp)) {
      const items = pl.rows.map((r) => {
        const p = String(r.absolutePath || r.path || '');
        const u = getOriginalUrl(p);
        if (isRemotePath(u)) {
          const am = archiveMetaFor(u) || {};
          return {
            url: u, title: r.title, artist: r.artist, album: r.album || am.album || '', duration: r.duration || 0,
            size: r.size || (am && am.size) || 0,
            identifier: r.identifier || am.identifier || archiveIdFromUrl(u) || '', coverUrl: r.coverUrl || am.coverUrl || '',
          };
        }
        return { url: '', local: p + (r.subsong ? '|subsong:' + r.subsong : ''), title: r.title, artist: r.artist, album: r.album, duration: r.duration || 0 };
      });
      const qIdx = Math.max(0, pl.rows.indexOf(row));
      aqSetQueue(items, qIdx, pl.allMode ? 'Tất cả' : 'Playlist');
      await aqPlayIndex(qIdx);
      return;
    }
    if (typeof bufPlayPlaylistRow === 'function') { await bufPlayPlaylistRow(guid, idx); return; }
    if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
    if (state === 'playing') amvFadePendingIn = true;
    // NB-74: the clicked playlist becomes the Now Playing queue before playback starts.
    try {
      if (window.__amvNowPlaying && typeof window.__amvNowPlaying.adoptPlaylist === 'function') {
        await window.__amvNowPlaying.adoptPlaylist(guid, idx, pl.allMode ? undefined : (pl.name || undefined), { deferPrune: true, targetIndex: true }).catch(() => {});
      }
    } catch (e) {}
    await call('playlist.playTrack', { playlistGuid: guid, index: idx });
  }

  async function deletePlaylistTrack(rowOrIndex, maybeRow) {
    const row = (rowOrIndex && typeof rowOrIndex === 'object') ? rowOrIndex : maybeRow;
    if (!row) return;
    if (row._liveNp) return;
    if (row._staged) { showToast(T('pl.toast.pendingPlay'), { ms: 1800 }); return; }
    const guid = rowGuid(row);
    const index = typeof row.index === 'number' ? row.index : (typeof rowOrIndex === 'number' ? rowOrIndex : -1);
    if (!guid || index < 0) return;
    const title = row.title || '';
    const r = await call('playlist.removeTracks', { playlistGuid: guid, items: [index] });
    if (!r) { showToast(T('pl.toast.removeFail'), { err: true }); return; }
    if (pl.selected === row) pl.selected = null;
    await refreshPlaylistList();
    await loadPlaylistRows();
    syncPlayingLocation(false);
    const where = pl.allMode && row.playlistName ? ' “' + row.playlistName + '”' : '';
    showToast(T('pl.toast.removed', { where: where, title: (title ? ': ' + title : '') }), { ms: 2200 });
  }

  async function clearPlaylistTracks() {
    if (pl.allMode || !pl.guid) return;
    const n = pl.rows.length;
    if (!n) return;
    const r = await call('playlist.clear', { playlistGuid: pl.guid });
    if (!r) { showToast(T('plerr.deleteFail'), { err: true }); return; }
    const removed = typeof r.clearedCount === 'number' ? r.clearedCount : n;
    pl.selected = null;
    plList.scrollTop = 0;
    await refreshPlaylistList();
    await loadPlaylistRows();
    syncPlayingLocation(false);
    showToast(T('pl.toast.cleared', { n: removed }), { ms: 2400 });
  }

  function playingViewPos() {
    if (pl.playingIndex >= 0 && pl.playingGuid) {
      for (let i = 0; i < pl.view.length; i++) {
        const r = pl.rows[pl.view[i]];
        if (rowGuid(r) === pl.playingGuid && r.index === pl.playingIndex) return i;
      }
    }
    for (let i = 0; i < pl.view.length; i++) {
      const r = pl.rows[pl.view[i]];
      if (isPlayingRow(r)) return i;
    }
    return -1;
  }
  function scrollToPlaying(smooth) {
    const vi = playingViewPos();
    if (vi < 0) return;
    const top = vi * ROW_H;
    const vh = plList.clientHeight;
    const target = Math.max(0, top - vh / 2 + ROW_H / 2);
    plList.scrollTo({ top: target, behavior: smooth ? 'smooth' : 'auto' });
  }
  function updateFloatRow(r, posMode) {
    if (!r || !posMode) {
      plFloatRow.classList.remove('float-top', 'float-bottom', 'run', 'dragging');
      plFloatRow._row = null;
      plFloatRow._vi = -1;
      plList.classList.remove('float-active');
      return;
    }
    const listCS = getComputedStyle(plList);
    const padL = parseFloat(listCS.paddingLeft) || 0;
    const padR = parseFloat(listCS.paddingRight) || 0;
    const sb = Math.max(0, plList.offsetWidth - plList.clientWidth);
    plFloatRow.style.left = padL + 'px';
    plFloatRow.style.right = (padR + sb) + 'px';
    plFloatRow.style.height = (ROW_H - 4) + 'px';
    plFloatRow.classList.toggle('float-top', posMode === 'top');
    plFloatRow.classList.toggle('float-bottom', posMode === 'bottom');
    plFloatRow.classList.toggle('run', state === 'playing');
    plFloatRow.classList.toggle('dragging', plDragActiveFrom === plFloatRow._vi);
    plFloatRow._row = r;
    plList.classList.add('float-active');
    plFloatRow.querySelector('.tt').textContent = r.title;
    plFloatRow.querySelector('.ar').textContent = r.artist;
    plFloatRow.querySelector('.br').textContent = r.bitrate > 0 ? r.bitrate + ' kbps' : '';
    plFloatRow.querySelector('.ln').textContent = fmtLen(r.duration);
    const tk = thumbKey(r);
    if (plFloatRow._thumbKey !== tk) {
      plFloatRow._thumbKey = tk;
      attachThumb(plFloatRow.querySelector('.thumb'), r);
    }
    wireRowActs(plFloatRow, r);
  }
  function updateJump() {
    const vi = playingViewPos();
    if (vi < 0) {
      jumpNow.classList.remove('show');
      plFloatRow._vi = -1;
      updateFloatRow(null, '');
      return;
    }
    const r = pl.rows[pl.view[vi]];
    const top = vi * ROW_H, st = plList.scrollTop, vh = plList.clientHeight;
    let mode = '';
    if (top < st + 2) mode = 'top';
    else if (top + ROW_H > st + vh - 2) mode = 'bottom';
    jumpNow.classList.toggle('show', !!mode);
    plFloatRow._vi = mode ? vi : -1;
    updateFloatRow(r, mode);
  }
  jumpNow.addEventListener('click', () => scrollToPlaying(true));
  plFloatRow.addEventListener('click', () => scrollToPlaying(true));
  plFloatRow.querySelector('.playMini').addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    call('playback.playOrPause');
  });
  plFloatRow.addEventListener('contextmenu', (ev) => {
    const row = plFloatRow._row;
    if (!row) return;
    ev.preventDefault(); ev.stopPropagation();
    const delLbl = pl.allMode && row.playlistName ? T('pl.ctx.removeFrom', { name: row.playlistName }) : T('pl.ctx.remove');
    openRowCtxMenu(ev, [
      { label: T('pl.ctx.play'), icon: ROW_PLAY_SVG, action: () => playRow(row) },
      ...uqMenuItems([{ path: row.absolutePath || row.path, subsong: row.subsong || 0 }]),
      { label: delLbl, icon: TRASH_SVG, danger: true, action: () => deletePlaylistTrack(row) },
    ]);
  });

  let lastFollowKey = '';
  async function syncPlayingLocation(follow) {
    const loc = await call('playback.getCurrentTrackIndex');
    if (loc && loc.found) {
      pl.playingGuid = loc.playlistGuid || '';
      pl.playingIndex = typeof loc.index === 'number' ? loc.index : -1;
    } else {
      pl.playingGuid = ''; pl.playingIndex = -1;
    }
    renderRows(true);
    const key = plPlayingFollowKey();
    const vi = playingViewPos();
    if (follow && key !== lastFollowKey && vi >= 0) scrollToPlaying(true);
    if (vi >= 0 || key !== '|') lastFollowKey = key;
    updateJump();
  }

  searchInput.addEventListener('input', () => {
    if (favMode) { favClearSearchBtn(); renderFavList(); return; }
    pl.query = searchInput.value || '';
    searchClear.classList.toggle('show', !!pl.query);
    plList.scrollTop = 0;
    applyFilter();
  });
  searchInput.addEventListener('keydown', (ev) => {
    if (favMode) {
      if (ev.key === 'Escape') { searchInput.value = ''; searchClear.classList.remove('show'); syncGlobalSearchMirror(); renderFavList(); searchInput.blur(); }
      if (ev.key === 'Enter') {
        const terms = foldText(searchInput.value || '').trim().split(/\s+/).filter(Boolean);
        const f = favorites.find((x) => favPassesSourceFilter(x) && favMatches(x, terms));
        if (f) playFavorite(f);
        searchInput.blur();
      }
      ev.stopPropagation();
      return;
    }
    if (ev.key === 'Escape') { searchInput.value = ''; pl.query = ''; searchClear.classList.remove('show'); syncGlobalSearchMirror(); applyFilter(); searchInput.blur(); }
    if (ev.key === 'Enter' && pl.view.length) { playRow(pl.rows[pl.view[0]]); searchInput.blur(); }
    ev.stopPropagation();
  });
  function favClearSearchBtn() { searchClear.classList.toggle('show', !!(searchInput.value || '')); }
  searchClear.addEventListener('click', () => {
    if (favMode) { searchInput.value = ''; searchClear.classList.remove('show'); syncGlobalSearchMirror(); renderFavList(); return; }
    searchInput.value = ''; pl.query = ''; searchClear.classList.remove('show'); syncGlobalSearchMirror(); applyFilter(); });

  let plReloadTimer = 0;
  function schedulePlaylistReload(e, listsToo) {
    if (plReloadTimer) clearTimeout(plReloadTimer);
    plReloadTimer = setTimeout(async () => {
      plReloadTimer = 0;
      await refreshPlaylistList();
      const needLoad = pl.allMode ? true : (!e || !e.playlistGuid || e.playlistGuid === pl.guid || listsToo);
      if (needLoad && !favMode) await loadPlaylistRows();
      syncPlayingLocation(false);
    }, 120);
  }
  on('playlist:itemsAdded', (e) => schedulePlaylistReload(e));
  on('playlist:itemsRemoved', (e) => schedulePlaylistReload(e));
  on('playlist:itemsReordered', (e) => schedulePlaylistReload(e));
  on('playlist:itemsReplaced', (e) => schedulePlaylistReload(e));
  on('playlist:created', () => schedulePlaylistReload(null, true));
  on('playlist:removed', () => schedulePlaylistReload(null, true));
  on('playlist:renamed', () => schedulePlaylistReload(null, true));
  on('playlist:reordered', () => schedulePlaylistReload(null, true));
  on('playlist:activated', (e) => {
    // Follow the active playlist when it is switched from foobar2000 itself
    if (pl.allMode) {
      if (e && e.newGuid) pl.guid = e.newGuid;
      schedulePlaylistReload(null, true);
      return;
    }
    if (e && e.newGuid && e.newGuid !== pl.guid) {
      pl.guid = e.newGuid; pl.selected = null; plList.scrollTop = 0;
      if (plClearCtl) plClearCtl.reset();
      const nx = pl.lists.find((x) => x && x.guid === e.newGuid);
      if (nx && typeof setFavMode === 'function') {
        setFavMode(nx.name === FAV_PL_NAME);
      }
      schedulePlaylistReload(null, true);
    } else schedulePlaylistReload(null, true);
  });
  on('playlist.changed', () => schedulePlaylistReload(null, true));

  // ---------- files/folders dropped from Finder / desktop ----------
  function externalDropPaths(raw) {
    const paths = [];
    const seen = new Set();
    if (!Array.isArray(raw)) raw = [];
    for (const item of raw) {
      let p = typeof item === 'string' ? item : (item && (item.path || item.url)) || '';
      if (typeof p !== 'string') continue;
      p = p.trim();
      if (/^file:\/\//i.test(p)) { try { p = decodeURIComponent(p.replace(/^file:\/\//i, '')); } catch (e) { p = p.replace(/^file:\/\//i, ''); } }
      if (!p || p.charAt(0) !== '/' || p.indexOf('\0') >= 0) continue;
      const base = p.split('/').pop() || '';
      if (base === '.DS_Store' || base.indexOf('._') === 0) continue;
      if (seen.has(p)) continue;
      seen.add(p); paths.push(p);
    }
    return paths;
  }
  function externalDropDataPaths(data) {
    const raw = Array.isArray(data) ? data : (data && Array.isArray(data.paths) ? data.paths : (data && data.path ? [data.path] : []));
    return externalDropPaths(raw);
  }
  function externalDropDndPaths(dnd) {
    if (!dnd || !Array.isArray(dnd.paths)) return [];
    const resolved = Array.isArray(dnd.resolvedPaths) ? dnd.resolvedPaths : [];
    return externalDropPaths(dnd.paths.map((p, i) => {
      const r = resolved[i];
      return typeof r === 'string' && r ? r : p;
    }));
  }
  function externalDropHtmlPaths(dt) {
    const raw = [];
    if (!dt) return raw;
    try {
      const files = dt.files;
      if (files) for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (f && typeof f.path === 'string' && f.path) raw.push(f.path);
      }
    } catch (e) {}
    try {
      const items = dt.items;
      if (items) for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it || typeof it.getAsFile !== 'function') continue;
        const f = it.getAsFile();
        if (f && typeof f.path === 'string' && f.path) raw.push(f.path);
      }
    } catch (e) {}
    try {
      const uri = dt.getData('text/uri-list') || '';
      for (const line of uri.split(/\r?\n/)) {
        const s = line.trim();
        if (s && /^file:\/\//i.test(s)) raw.push(s);
      }
    } catch (e) {}
    return externalDropPaths(raw);
  }
  function externalDropHasFiles(e) {
    const types = e && e.dataTransfer && e.dataTransfer.types;
    if (!types) return false;
    if (typeof types.includes === 'function') return types.includes('Files');
    if (typeof types.contains === 'function') return types.contains('Files');
    for (let i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
    return false;
  }
  let externalDropSession = '';
  let externalDropSig = '';
  let externalDropAt = 0;
  function claimExternalDrop(sessionId, paths) {
    const now = Date.now();
    const sig = paths.join('\n');
    if (sessionId) {
      if (sessionId === externalDropSession) return false;
      externalDropSession = sessionId;
      externalDropSig = sig;
      externalDropAt = now;
      return true;
    }
    if (sig && sig === externalDropSig && now - externalDropAt < 1500) return false;
    externalDropSig = sig;
    externalDropAt = now;
    return true;
  }
  async function handleExternalFilesDropped(data, htmlPaths) {
    let dnd = null;
    try { dnd = await call('dnd.getPathsAsync'); } catch (e) {}
    const sessionId = dnd && typeof dnd.sessionId === 'string' ? dnd.sessionId : '';
    let paths = externalDropDndPaths(dnd);
    if (!paths.length) paths = externalDropDataPaths(data);
    if (!paths.length && Array.isArray(htmlPaths)) paths = externalDropPaths(htmlPaths);
    if (!paths.length) return;
    if (!claimExternalDrop(sessionId, paths)) return;
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const active = lists.find((x) => x && x.isActive);
    const guid = (active && active.guid) || pl.guid;
    if (!guid) { showToast(T('pl.toast.noPlaylist'), { err: true }); return; }
    const r = await call('playlist.addPaths', { playlistGuid: guid, paths });
    const added = r && typeof r.addedCount === 'number' ? r.addedCount : (r ? paths.length : 0);
    if (!r || added <= 0) { showToast(T('pl.toast.addFileFail'), { err: true }); return; }
    showToast(T('pl.toast.addedItems', { n: added }), { ms: 2600 });
    if (pl.allMode || guid === pl.guid || !pl.guid) schedulePlaylistReload({ playlistGuid: guid }, pl.allMode || !pl.guid);
  }
  function runExternalDrop(data, htmlPaths) {
    handleExternalFilesDropped(data, htmlPaths).catch((e) => {
      console.error(e);
      showToast(T('pl.toast.addFileError'), { err: true });
    });
  }
  on('window.filesDropped', (data) => { runExternalDrop(data); });
  function onFileDragOver(e) {
    if (!externalDropHasFiles(e)) return;
    e.preventDefault();
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
  }
  window.addEventListener('dragenter', onFileDragOver, true);
  window.addEventListener('dragover', onFileDragOver, true);
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!e.dataTransfer) return;
    const htmlPaths = externalDropHtmlPaths(e.dataTransfer);
    runExternalDrop(null, htmlPaths);
  }, true);

  async function initPlaylist() {
    await refreshPlaylistList();
    await loadPlaylistRows();
    await syncPlayingLocation(false);
    scrollToPlaying(false);
  }

  if (window.__amvBus && typeof window.__amvBus.on === 'function') {
    const onLiveQueueChanged = () => {
      try {
        if (!isLiveNowPlayingSelected()) return;
        loadLiveNowPlayingRows();
        syncPlayingLocation(false).catch(() => {});
      } catch (e) {}
    };
    window.__amvBus.on('queue:changed', onLiveQueueChanged);
    window.__amvBus.on('queue:active', onLiveQueueChanged);
  }

  window.__amvCustomPlaylists = {
    validateNewPlaylistName,
    validateCustomPlaylistName: validateNewPlaylistName,
    isReservedPlaylistName,
    canManagePlaylist,
    findPlaylistByName,
    plExtractGuid,
    getLists: () => pl.lists || [],
    findByGuid: (guid) => (pl.lists || []).find((x) => x && x.guid === guid) || null,
    refreshPlaylistList,
    selectPlaylist,
    selectAllMode,
    createPlaylistByName,
    renamePlaylistEntry,
    deletePlaylistByGuid,
  };

