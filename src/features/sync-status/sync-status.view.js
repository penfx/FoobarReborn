  // Cross-screen UI: shared format/status pill painter (.iaFmt / .bufFill / .iaFmtLbl).
  // ONE component paints every online track list (Archive.org, Downcode/Transfer.it/G-Drive,
  // playlist rows, Now Playing queue) from the unified sync-status store.
  function syncStatusDisplayForTrack(subject) {
    const meta = typeof syncStatusTrackMeta === 'function' ? syncStatusTrackMeta(subject) : null;
    const aliases = typeof syncStatusAliasesFor === 'function' ? syncStatusAliasesFor(meta) : [];
    let rec = null;
    for (const a of aliases) {
      if (typeof syncStatusAliasToId === 'undefined') break;
      const id = syncStatusAliasToId.get(a);
      if (id && syncStatusRecords.has(id)) {
        rec = syncStatusRecords.get(id);
        break;
      }
    }
    if (rec && rec.state && rec.state !== 'idle') return Object.assign({}, rec);
    const u = typeof syncStatusRemoteUrlFor === 'function' ? syncStatusRemoteUrlFor(subject, meta) : '';
    if (u && typeof bufStateForUrl === 'function') {
      const st = bufStateForUrl(u);
      if (st === 'ready') return { state: 'cached', channel: 'buffer-cache', pct: 100 };
      if (st === 'loading') {
        const ru = typeof bufRunningUrlFor === 'function' ? bufRunningUrlFor(u) : u;
        const rk = typeof iaKey === 'function' ? iaKey(ru) : '';
        const total = typeof bufExpectedSize === 'function' ? bufExpectedSize(u, 0) : 0;
        const loaded = typeof bufProgress !== 'undefined' && bufProgress.get && rk ? (bufProgress.get(rk) || 0) : 0;
        const pct = typeof syncStatusPct === 'function' ? syncStatusPct(loaded, total) : null;
        return { state: 'downloading', channel: 'buffer-cache', loaded, total, pct: pct === null ? 0 : pct };
      }
    }
    return rec ? Object.assign({}, rec) : { state: 'idle' };
  }

  function syncStatusDisplayForUrl(url) {
    return syncStatusDisplayForTrack(url);
  }

  function syncStatusSetText(node, text) {
    if (!node) return;
    const s = String(text == null ? '' : text);
    const first = node.firstChild;
    if (first && first.nodeType === 3 && node.childNodes.length === 1) {
      if (first.nodeValue !== s) first.nodeValue = s;
      return;
    }
    if (!first) {
      if (s) node.appendChild(document.createTextNode(s));
      return;
    }
    node.textContent = s;
  }

  function syncStatusToggleCls(el, cls, on) {
    if (!el) return;
    const has = el.classList.contains(cls);
    if (has !== !!on) el.classList.toggle(cls, !!on);
  }

  function syncStatusEnsurePillParts(pill) {
    let fill = pill.querySelector('.bufFill');
    let lbl = pill.querySelector('.iaFmtLbl');
    if (!lbl) {
      if (!fill) {
        for (const n of [...pill.childNodes]) {
          if (n.nodeType === 3) pill.removeChild(n);
        }
        fill = document.createElement('i');
        fill.className = 'bufFill';
        pill.insertBefore(fill, pill.firstChild || null);
      }
      lbl = document.createElement('span');
      lbl.className = 'iaFmtLbl';
      pill.appendChild(lbl);
    } else if (!fill) {
      fill = document.createElement('i');
      fill.className = 'bufFill';
      pill.insertBefore(fill, lbl);
    }
    return { fill, lbl };
  }

  function syncStatusPillBaseFmt(pill, subject, opts) {
    let fmt = opts && opts.fmt != null ? String(opts.fmt || '').trim() : '';
    if (!fmt && subject && typeof subject === 'object') {
      if (typeof window !== 'undefined' && window.__amvSongRow && typeof window.__amvSongRow.formatOf === 'function') {
        try { fmt = String(window.__amvSongRow.formatOf(subject) || '').trim(); } catch (e) {}
      }
      if (!fmt) fmt = String(subject.format || subject.fmt || '').trim();
    }
    if (!fmt) {
      fmt = String(pill._bufLabel || pill.dataset.bufLabel || '').trim();
      if (!fmt) {
        const lbl = pill.querySelector('.iaFmtLbl');
        const cur = lbl ? String(lbl.textContent || '').trim() : '';
        if (cur && cur !== '…' && cur !== '...' && !/^\d+%$/.test(cur)) fmt = cur;
      }
    }
    return fmt;
  }

  // Shared paint: ONLY updates text/classes/styles/title when changed; never rebuilds innerHTML.
  function syncStatusPaintPill(pill, subject, opts) {
    if (!pill) return 'idle';
    let subj = subject;
    if (subj == null) subj = pill._bufUrl || '';
    const fmt = syncStatusPillBaseFmt(pill, subj, opts);
    if (fmt) {
      pill._bufLabel = fmt;
      if (pill.dataset.bufLabel !== fmt) pill.dataset.bufLabel = fmt;
    }
    pill._fmt = fmt;
    const meta = typeof syncStatusTrackMeta === 'function' ? syncStatusTrackMeta(subj) : null;
    const remote = typeof syncStatusRemoteUrlFor === 'function' ? syncStatusRemoteUrlFor(subj, meta) : '';
    const lookupUrl = remote || (meta && (meta.localPath || meta.url)) || (typeof subj === 'string' ? subj : '') || '';
    pill._bufUrl = lookupUrl;

    const st = (remote || (meta && (meta.localPath || meta.url || (meta.aliases && meta.aliases.length) || meta.directKey || meta.dcXh != null)))
      ? syncStatusDisplayForTrack(subj)
      : { state: 'idle' };
    const state = (st && st.state) || 'idle';
    const active = state !== 'idle';
    const show = !!fmt || active;
    const wantDisplay = show ? '' : 'none';
    if (pill.style.display !== wantDisplay) pill.style.display = wantDisplay;

    const parts = syncStatusEnsurePillParts(pill);
    const lbl = parts.lbl;
    const plDl = pill.classList.contains('plDlPill');

    let label = '';
    let title = '';
    let pctStr = '';
    let indet = false;
    let ready = false;
    let loading = false;
    let error = false;

    if (state === 'error') {
      error = true;
      label = T('pl.dl.error');
      pctStr = '100%';
      title = st.message || T('pl.dl.errorTitle');
    } else if (state === 'cached') {
      ready = true;
      title = plDl ? T('pl.dl.downloadedTitle') : T('buf.bufferedTitle');
      label = fmt || (plDl ? T('pl.dl.downloaded') : '');
      pctStr = '';
    } else if (state === 'downloading' || state === 'queued') {
      loading = true;
      let pct = st.pct;
      if (pct === undefined || pct === null) {
        pct = typeof syncStatusPct === 'function' ? syncStatusPct(st.loaded, st.total) : null;
        if (pct === null && typeof bufProgressPct === 'function') pct = bufProgressPct(remote || pill._bufUrl || '', pill._size || 0);
      }
      const waiting = state === 'queued' && !(Number(st.loaded) > 0);
      const waitLabel = plDl ? T('pl.dl.queued') : '…';
      // Downloading but no bytes yet (0%): keep the format label (FLAC/WAV/...) instead of "0%"; staged playlist plDlPill keeps its live 0% status.
      const notStarted = state === 'downloading' && !!fmt && !plDl && !(Number(pct) > 0) && !(Number(st.loaded) > 0);
      label = waiting || pct === null ? waitLabel : notStarted ? fmt : pct + '%';
      pctStr = (pct === null ? 0 : pct) + '%';
      indet = waiting || pct === null || notStarted;
      title = waiting || pct === null
        ? T('buf.loadingEllipsis')
        : (typeof T === 'function' ? T('buf.downloadingPct', { pct: pct }) : 'Downloading ' + label);
      if (state === 'downloading' && typeof bufEnsureProgressPoll === 'function') bufEnsureProgressPoll();
    } else {
      label = fmt;
      title = label;
      pctStr = '';
    }

    syncStatusToggleCls(pill, 'buf-ready', ready);
    syncStatusToggleCls(pill, 'buf-loading', loading);
    syncStatusToggleCls(pill, 'buf-error', error);
    syncStatusToggleCls(pill, 'buf-indet', indet);
    syncStatusSetText(lbl, label);
    if (pctStr) {
      if (pill.style.getPropertyValue('--buf-pct') !== pctStr) pill.style.setProperty('--buf-pct', pctStr);
    } else if (pill.style.getPropertyValue('--buf-pct')) {
      pill.style.removeProperty('--buf-pct');
    }
    if (title) {
      if (pill.title !== title) pill.title = title;
    } else if (pill.hasAttribute && pill.hasAttribute('title')) {
      pill.removeAttribute('title');
    }

    if (pill.classList.contains('npQSyncPill')) {
      syncStatusToggleCls(pill, 'npQSyncIdle', !show);
      syncStatusToggleCls(pill, 'npQSyncFmt', show && !active);
    }
    pill._bufState = state;
    return state;
  }

  function syncStatusMarkAqLoading(url, on) {
    const k = typeof iaKey === 'function' ? iaKey(url) : '';
    if (!k) return;
    for (const el of rowPool) {
      if (!el._bufUrl || iaKey(el._bufUrl) !== k) continue;
      el.classList.toggle('aqLoading', !!on);
    }
    if (typeof iaTracks !== 'undefined' && iaTracks) {
      for (const el of iaTracks.querySelectorAll('.iaTrk')) {
        const t = ia.item && ia.item.tracks[parseInt(el.dataset.i, 10)];
        const hit = on && t && (t.names || [t.name]).some((n) => iaKey(iaFileUrl(ia.item.id, n)) === k);
        el.classList.toggle('aqLoading', !!hit);
      }
    }
    if (typeof favList !== 'undefined' && favList) {
      for (const el of favList.querySelectorAll('.favRow')) {
        el.classList.toggle('aqLoading', !!(on && el._bufUrl && iaKey(el._bufUrl) === k));
      }
    }
  }

  function syncStatusPaintAll() {
    for (const d of document.querySelectorAll('.bufDot')) d.remove();
    if (typeof iaTracks !== 'undefined' && iaTracks) {
      for (const el of iaTracks.querySelectorAll('.iaTrk')) {
        const t = ia.item && ia.item.tracks[parseInt(el.dataset.i, 10)];
        if (!t) continue;
        syncStatusPaintPill(el.querySelector('.iaFmt'), {
          url: t.url, path: t.url, format: t.fmt, name: t.name, size: t.size || 0,
        });
      }
    }
    if (typeof favList !== 'undefined' && favList) {
      for (const el of favList.querySelectorAll('.favRow')) {
        const pill = el.querySelector('.iaFmt');
        if (!pill) continue;
        syncStatusPaintPill(pill, el._fav || el._bufUrl || '');
      }
    }
    for (const el of rowPool) {
      const r = el._row;
      if (!r) continue;
      if (typeof paintPlRowBufFmt === 'function') paintPlRowBufFmt(el, r);
      else {
        const pill = el._bufFmt || el.querySelector('.iaFmt');
        if (pill) syncStatusPaintPill(pill, r);
      }
    }
    if (typeof dc !== 'undefined' && dc && dc.album && Array.isArray(dc.album.tracks)) {
      for (const t of dc.album.tracks) {
        if (!t.fmEl) continue;
        syncStatusPaintPill(t.fmEl, Object.assign({}, t, {
          dcXh: t.dcXh != null ? t.dcXh : dc.album.xh,
          dcH: t.h,
          dcKey: t.key || '',
          localPath: t.localPath || '',
          format: t.fmt || '',
        }));
      }
    }
    if (typeof updateBufBadge === 'function') updateBufBadge();
  }

  function syncStatusPaintPlRowBufFmt(el, r) {
    if (typeof paintPlRowBufFmt === 'function') paintPlRowBufFmt(el, r);
    else if (el && r) {
      const pill = el._bufFmt || el.querySelector('.iaFmt');
      if (pill) syncStatusPaintPill(pill, r);
    }
  }

  try {
    if (typeof AMVBus !== 'undefined' && AMVBus && AMVBus.on) {
      AMVBus.on('sync:status', () => { try { syncStatusPaintAll(); } catch (e) {} });
      AMVBus.on('sync:complete', () => { try { syncStatusPaintAll(); } catch (e) {} });
      AMVBus.on('sync:error', () => { try { syncStatusPaintAll(); } catch (e) {} });
    }
  } catch (e) {}

  function bufPaintIndicators() {
    if (typeof syncStatusMirrorFromBuffer === 'function') syncStatusMirrorFromBuffer();
    syncStatusPaintAll();
  }
  function paintBufPill(pill, url) { syncStatusPaintPill(pill, url); }

  if (typeof window !== 'undefined' && window.__amvSyncStatus) {
    Object.assign(window.__amvSyncStatus, {
      paintAll: syncStatusPaintAll,
      paintPill: syncStatusPaintPill,
      displayForUrl: syncStatusDisplayForUrl,
      displayForTrack: syncStatusDisplayForTrack,
    });
  }
