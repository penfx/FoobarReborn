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

  // ---- Secondary lighter-variant tag (.iaAltFmt) beside the primary .iaFmt pill ----
  // Shown only when a lossless track also has a lighter playable variant (MP3 / OGG / AAC / ...).
  function syncStatusIsLosslessLabel(fmt) {
    const f = String(fmt || '').trim().toUpperCase();
    return f === 'FLAC' || f === 'WAV' || f === 'AIFF' || f === 'ALAC' || f === 'APE' || f === 'WV' || f === 'SHN' || f === 'DSF' || f === 'DFF' || f === 'DSD' || f === 'ISO';
  }

  function syncStatusVariantIsLossless(v) {
    if (!v) return false;
    if (typeof iaIsLossless === 'function') {
      try { return !!iaIsLossless({ name: v.name || v.url || '', format: v.format || '' }); } catch (e) {}
    }
    const s = String((v.name || v.url || '') + ' ' + (v.format || ''));
    return /\.(?:flac|wav|wave|aif|aiff|aifc|alac|ape|wv|shn|dsf|dff|dsd|iso)(?:[?#\s]|$)/i.test(s) ||
      /\b(?:flac|alac|lossless|dsf|dff|dsd|sacd)\b/i.test(String(v.format || ''));
  }

  function syncStatusVariantIsLossyPlayable(v) {
    if (!v || syncStatusVariantIsLossless(v)) return false;
    const s = String((v.name || v.url || '') + ' ' + (v.format || ''));
    if (/\.(?:mp3|ogg|oga|opus|m4a|mp4|aac|wma)(?:[?#\s]|$)/i.test(s)) return true;
    return /\b(?:mp3|mpeg|ogg|vorbis|opus|aac|m4a|wma)\b/i.test(String(v.format || ''));
  }

  function syncStatusVariantLabel(v) {
    if (!v) return '';
    if (typeof iaFmtLabel === 'function') {
      try {
        const l = String(iaFmtLabel({ name: v.name || v.url || 'x', format: v.format || '' }) || '').trim();
        if (l) return l;
      } catch (e) {}
    }
    const m = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(v.name || v.url || ''));
    return m ? m[1].toUpperCase() : String(v.format || '').trim().toUpperCase();
  }

  function syncStatusSubjectUrl(subject) {
    if (!subject) return '';
    if (typeof subject === 'string') {
      let u = subject;
      if (typeof getOriginalUrl === 'function') { try { u = getOriginalUrl(u) || u; } catch (e) {} }
      return /^https?:\/\//i.test(u) ? u : '';
    }
    if (typeof subject !== 'object') return '';
    const meta = typeof syncStatusTrackMeta === 'function' ? syncStatusTrackMeta(subject) : null;
    let u = typeof syncStatusRemoteUrlFor === 'function' ? syncStatusRemoteUrlFor(subject, meta) : '';
    if (u && /^https?:\/\//i.test(u)) return u;
    for (const k of ['url', 'remoteUrl', '_remoteUrl', '_statusUrl', 'path', 'local', 'absolutePath']) {
      const v = subject[k];
      if (!v) continue;
      let s = String(v);
      if (typeof getOriginalUrl === 'function') { try { s = getOriginalUrl(s) || s; } catch (e) {} }
      if (/^https?:\/\//i.test(s)) return s;
    }
    return '';
  }

  function syncStatusAltInfo(subject, fmt) {
    const url = syncStatusSubjectUrl(subject);
    let list = null;
    if (url && typeof iaVariantsOf === 'function') {
      try { list = iaVariantsOf(url); } catch (e) { list = null; }
    }
    if ((!list || !list.length) && subject && typeof subject === 'object' && Array.isArray(subject.names) && subject.names.length) {
      const id = subject.identifier || (typeof archiveIdFromUrl === 'function' ? archiveIdFromUrl(url) : '');
      if (id && typeof iaFileUrl === 'function') {
        list = subject.names.map((n) => ({ url: iaFileUrl(id, n), name: n, format: '' }));
      }
    }
    let light = null, target = null, lightLabel = '', targetLabel = '';
    if (list && list.length) {
      const lossless = list.filter((v) => v && syncStatusVariantIsLossless(v));
      const lighter = list.filter((v) => v && syncStatusVariantIsLossyPlayable(v));
      if (!lossless.length || !lighter.length) return null;
      if (typeof iaPickVariant === 'function') {
        try { light = iaPickVariant(list, 'light'); } catch (e) { light = null; }
        try { target = iaPickVariant(list, 'lossless'); } catch (e) { target = null; }
      }
      if (!light || !syncStatusVariantIsLossyPlayable(light)) {
        light = lighter.slice().sort((a, b) => (Number(a.size) || Infinity) - (Number(b.size) || Infinity))[0];
      }
      if (!target || !syncStatusVariantIsLossless(target)) target = lossless[0];
      lightLabel = syncStatusVariantLabel(light);
      targetLabel = syncStatusVariantLabel(target);
    } else if (subject && typeof subject === 'object' && subject.targetFormat) {
      const tf = String(subject.targetFormat || '').trim().toUpperCase();
      const cur = String(subject.format || subject.codec || '').trim().toUpperCase();
      if (!syncStatusIsLosslessLabel(tf) || !cur || syncStatusIsLosslessLabel(cur)) return null;
      lightLabel = cur;
      targetLabel = tf;
      light = { url: url, name: '', format: cur };
      target = { url: url, name: '', format: tf };
    } else {
      return null;
    }
    if (!light || !lightLabel) return null;
    const primaryFmt = String(fmt || '').trim().toUpperCase();
    if (primaryFmt && !syncStatusIsLosslessLabel(primaryFmt)) return null;
    if (!primaryFmt && targetLabel && !syncStatusIsLosslessLabel(targetLabel)) return null;
    const lightUrl = String(light.url || url || '');
    const targetUrl = String((target && target.url) || url || '');
    return {
      label: lightLabel,
      targetLabel: targetLabel || 'FLAC',
      lightUrl,
      lightKey: typeof iaKey === 'function' ? iaKey(lightUrl) : '',
      targetUrl,
      targetKey: typeof iaKey === 'function' ? iaKey(targetUrl) : '',
      lightSize: Number(light.size) || 0,
    };
  }

  function syncStatusRecordForUrl(url) {
    const key = typeof iaKey === 'function' ? iaKey(url) : '';
    if (!key) return null;
    for (const alias of ['ia:' + key, key]) {
      let id = '';
      if (typeof syncStatusAliasToId !== 'undefined' && syncStatusAliasToId.get) id = syncStatusAliasToId.get(alias) || '';
      if (!id && typeof syncStatusRecords !== 'undefined' && syncStatusRecords.has(alias)) id = alias;
      if (id) {
        const rec = syncStatusRecords.get(id);
        if (rec) return rec;
      }
    }
    return null;
  }

  function syncStatusLivePlayingKey() {
    let t = null;
    const live = window.__amvLive;
    if (live && live.state === 'playing' && live.track) t = live.track;
    else if (typeof state !== 'undefined' && state === 'playing' && typeof track !== 'undefined' && track) t = track;
    if (!t) return '';
    const raw = String(t.absolutePath || t.path || t.handle || t.local || '');
    if (!raw) return '';
    let u = raw;
    if (typeof getOriginalUrl === 'function') { try { u = getOriginalUrl(raw) || raw; } catch (e) {} }
    return typeof iaKey === 'function' ? iaKey(u) : '';
  }

  function syncStatusAltState(info) {
    const liveKey = syncStatusLivePlayingKey();
    const playingLight = !!(liveKey && info.lightKey && liveKey === info.lightKey);
    const upgWaiting = typeof upg !== 'undefined' && upg && upg.state === 'waiting' &&
      (!info.targetKey || (typeof iaKey === 'function' ? iaKey(upg.targetUrl) : '') === info.targetKey) &&
      (!upg.lowUrl || !info.lightKey || (typeof iaKey === 'function' ? iaKey(upg.lowUrl) : '') === info.lightKey);
    const sameKey = !!(info.targetKey && info.lightKey && info.targetKey === info.lightKey);
    const targetRec = syncStatusRecordForUrl(info.targetUrl);
    const targetRecKey = targetRec && targetRec.url && typeof iaKey === 'function' ? iaKey(targetRec.url) : '';
    const targetRunning = !sameKey && typeof bufRunning !== 'undefined' && bufRunning && info.targetKey && bufRunning.has(info.targetKey);
    const targetActive = !!(targetRec && (targetRec.state === 'downloading' || targetRec.state === 'queued'));
    const targetDownloading = !!(upgWaiting || targetRunning ||
      (targetActive && (targetRec.channel === 'quality-upgrade' || (!sameKey && (!targetRecKey || targetRecKey === info.targetKey)))));
    if (playingLight && targetDownloading) {
      return {
        state: 'playing',
        cls: 'alt-playing',
        label: info.label,
        title: T('ia.alt.playing', { fmt: info.label, target: info.targetLabel }),
      };
    }
    const lightRec = syncStatusRecordForUrl(info.lightUrl);
    const lightRecKey = lightRec && lightRec.url && typeof iaKey === 'function' ? iaKey(lightRec.url) : '';
    const lightRunning = typeof bufRunning !== 'undefined' && bufRunning && info.lightKey && bufRunning.has(info.lightKey);
    const lightActive = !!(lightRec && (lightRec.state === 'downloading' || lightRec.state === 'queued') &&
      lightRec.channel !== 'quality-upgrade' && (!lightRecKey || lightRecKey === info.lightKey));
    if (lightRunning || lightActive) {
      let pct = null;
      if (typeof bufProgressPct === 'function' && info.lightUrl) {
        try { pct = bufProgressPct(info.lightUrl, info.lightSize); } catch (e) { pct = null; }
      }
      if (pct === null && lightRec && lightRec.state === 'downloading') {
        pct = lightRec.pct;
        if (pct === undefined || pct === null) pct = typeof syncStatusPct === 'function' ? syncStatusPct(lightRec.loaded, lightRec.total) : null;
      }
      const hasPct = pct !== null && pct !== undefined && Number.isFinite(Number(pct));
      const pctN = hasPct ? Math.max(0, Math.min(99, Math.floor(Number(pct)))) : null;
      return {
        state: 'downloading',
        cls: 'alt-downloading',
        label: pctN !== null ? info.label + ' ' + pctN + '%' : info.label,
        title: pctN !== null
          ? T('ia.alt.downloading', { fmt: info.label, pct: pctN })
          : T('ia.alt.downloadingIndet', { fmt: info.label }),
      };
    }
    return {
      state: 'available',
      cls: '',
      label: info.label,
      title: T('ia.alt.available', { fmt: info.label }),
    };
  }

  function syncStatusPaintAlt(pill, subject, fmt, show) {
    if (!pill) return;
    let alt = pill._altFmtEl;
    if (alt && !alt.isConnected) alt = null;
    if (!alt) {
      const sib = pill.nextElementSibling;
      if (sib && sib.classList && sib.classList.contains('iaAltFmt')) alt = sib;
    }
    const info = show ? syncStatusAltInfo(subject, fmt) : null;
    if (!info) {
      if (alt) {
        if (alt.style.display !== 'none') alt.style.display = 'none';
        syncStatusToggleCls(alt, 'alt-playing', false);
        syncStatusToggleCls(alt, 'alt-downloading', false);
      }
      return;
    }
    if (!alt) {
      alt = document.createElement('span');
      alt.className = 'iaAltFmt';
      if (pill.parentNode) pill.parentNode.insertBefore(alt, pill.nextSibling);
      pill._altFmtEl = alt;
    }
    const st = syncStatusAltState(info);
    if (alt.style.display !== '') alt.style.display = '';
    syncStatusToggleCls(alt, 'alt-playing', st.cls === 'alt-playing');
    syncStatusToggleCls(alt, 'alt-downloading', st.cls === 'alt-downloading');
    syncStatusSetText(alt, st.label);
    if (alt.title !== st.title) alt.title = st.title;
    alt._altState = st.state;
    alt._altFmt = info.label;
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
      // NB-110: queued track pills that have not transferred bytes keep their format label (Bug8);
      // staged playlist download pills (plDlPill) keep the explicit "Chờ" queued badge.
      const npQ = pill.classList.contains('npQSyncPill');
      const waitLabel = plDl ? T('pl.dl.queued') : (waiting && fmt && !npQ ? fmt : '…');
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
    syncStatusPaintAlt(pill, subj, fmt, show);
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
          lossless: t.lossless, names: t.names, variants: t.variants,
          identifier: ia.item && ia.item.id,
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
