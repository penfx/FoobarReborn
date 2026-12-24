  // Cross-screen UI: format pills (.iaFmt / .bufFill) driven by the unified sync-status store.
  function syncStatusDisplayForUrl(url) {
    const raw = url ? String(url) : '';
    const u = raw ? (typeof getOriginalUrl === 'function' ? getOriginalUrl(raw) : raw) : '';
    let rec = typeof syncStatusGet === 'function' ? syncStatusGet({ url: u }) : null;
    if ((!rec || !rec.state || rec.state === 'idle') && typeof syncStatusGet === 'function') {
      const local = [raw, u].find((x) => x && !/^https?:\/\//i.test(x));
      if (local) rec = syncStatusGet({ path: local, localPath: local, url: local });
    }
    if (rec && rec.state && rec.state !== 'idle') return rec;
    if (typeof bufStateForUrl === 'function') {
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
    return { state: 'idle' };
  }

  function syncStatusPaintPill(pill, url) {
    if (!pill) return;
    const st = url ? syncStatusDisplayForUrl(url) : { state: 'idle' };
    const state = st.state || 'idle';
    const plDl = pill.classList.contains('plDlPill');
    pill.classList.toggle('buf-ready', state === 'cached');
    pill.classList.toggle('buf-loading', state === 'downloading' || state === 'queued');
    pill.classList.toggle('buf-error', state === 'error');
    const lbl = pill.querySelector('.iaFmtLbl');
    let base = pill._bufLabel || pill.dataset.bufLabel || '';
    if (!base) {
      const cur = lbl ? String(lbl.textContent || '').trim() : '';
      if (cur && cur !== '…' && cur !== '...' && !/^\d+%$/.test(cur)) {
        base = cur;
        pill._bufLabel = base;
        pill.dataset.bufLabel = base;
      }
    }
    if (state === 'error') {
      const label = T('pl.dl.error');
      if (lbl && lbl.textContent !== label) lbl.textContent = label;
      pill.classList.remove('buf-indet');
      pill.style.setProperty('--buf-pct', '100%');
      const title = st.message || T('pl.dl.errorTitle');
      if (pill.title !== title) pill.title = title;
      return;
    }
    if (state === 'cached') {
      const title = plDl ? T('pl.dl.downloadedTitle') : T('buf.bufferedTitle');
      if (pill.title !== title) pill.title = title;
    }
    else if (state === 'downloading' || state === 'queued') {
      let pct = st.pct;
      if (pct === undefined || pct === null) {
        pct = typeof syncStatusPct === 'function' ? syncStatusPct(st.loaded, st.total) : null;
        if (pct === null && typeof bufProgressPct === 'function') pct = bufProgressPct(url, pill._size || 0);
      }
      const waiting = state === 'queued' && !(Number(st.loaded) > 0);
      const waitLabel = plDl ? T('pl.dl.queued') : '…';
      const label = waiting || pct === null ? waitLabel : pct + '%';
      if (lbl && lbl.textContent !== label) lbl.textContent = label;
      const pctVal = (pct === null ? 0 : pct) + '%';
      if (pill.style.getPropertyValue('--buf-pct') !== pctVal) pill.style.setProperty('--buf-pct', pctVal);
      pill.classList.toggle('buf-indet', waiting || pct === null);
      const title = waiting || pct === null
        ? T('buf.loadingEllipsis')
        : (typeof T === 'function' ? T('buf.downloadingPct', { pct: pct }) : 'Downloading ' + label);
      if (pill.title !== title) pill.title = title;
      if (state === 'downloading' && typeof bufEnsureProgressPoll === 'function') bufEnsureProgressPoll();
      return;
    }
    else if (pill.dataset.bufTitle !== undefined) {
      if (pill.dataset.bufTitle) {
        if (pill.title !== pill.dataset.bufTitle) pill.title = pill.dataset.bufTitle;
      }
      else if (pill.hasAttribute('title')) pill.removeAttribute('title');
    }
    const displayBase = base || (plDl ? T('pl.dl.downloaded') : '');
    if (lbl && lbl.textContent !== displayBase) lbl.textContent = displayBase;
    if (pill.style.getPropertyValue('--buf-pct')) pill.style.removeProperty('--buf-pct');
    if (pill.classList.contains('buf-indet')) pill.classList.remove('buf-indet');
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
        syncStatusPaintPill(el.querySelector('.iaFmt'), t.url);
      }
    }
    if (typeof favList !== 'undefined' && favList) {
      for (const el of favList.querySelectorAll('.favRow')) {
        const pill = el.querySelector('.iaFmt');
        if (!pill) continue;
        syncStatusPaintPill(pill, el._bufUrl || '');
      }
    }
    for (const el of rowPool) {
      const pill = el._bufFmt || el.querySelector('.iaFmt');
      if (!pill) continue;
      const r = el._row;
      const u = (r && (r._statusUrl || r._remoteUrl)) || el._bufUrl || (r ? getOriginalUrl(r.absolutePath || r.path || '') : '');
      const st = u ? syncStatusDisplayForUrl(u) : { state: 'idle' };
      const active = st && st.state && st.state !== 'idle';
      if (!active && !(r && r._staged) && !pill.classList.contains('plDlPill')) continue;
      syncStatusPaintPill(pill, u || '');
    }
    if (typeof dc !== 'undefined' && dc && dc.album && Array.isArray(dc.album.tracks)) {
      for (const t of dc.album.tracks) {
        if (!t.fmEl) continue;
        syncStatusPaintPill(t.fmEl, t.key || t.localPath || '');
        const fmt = t.fmEl._bufLabel || t.fmt || '';
        const lbl = t.fmEl.querySelector('.iaFmtLbl');
        if (lbl && fmt && lbl.textContent !== fmt) lbl.textContent = fmt;
      }
    }
    if (typeof updateBufBadge === 'function') updateBufBadge();
  }

  function syncStatusPaintPlRowBufFmt(el, r) {
    if (typeof paintPlRowBufFmt === 'function') paintPlRowBufFmt(el, r);
    else if (el && r) {
      const u = getOriginalUrl(String(r.absolutePath || r.path || ''));
      if (el._bufFmt && isRemotePath(u)) syncStatusPaintPill(el._bufFmt, u);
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
    Object.assign(window.__amvSyncStatus, { paintAll: syncStatusPaintAll, paintPill: syncStatusPaintPill, displayForUrl: syncStatusDisplayForUrl });
  }