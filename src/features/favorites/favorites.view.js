  // ======================= Yêu thích (favorites) + Tải về (download) =======================
  const FAV_KEY = 'appleMusicCD_favorites_v1';
  const FAV_PL_NAME = 'Yêu thích';
  const HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ho" d="M12 20.3 4.6 13a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9A4.6 4.6 0 0 1 19.4 13z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path class="hf" d="M12 20.3 4.6 13a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9A4.6 4.6 0 0 1 19.4 13z" fill="currentColor"/></svg>';
  const DL_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.2-4.2M12 15l4.2-4.2M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ERR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5v7M12 17.2v.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 11.2A1.8 1.8 0 0 0 9.1 20h5.8a1.8 1.8 0 0 0 1.8-1.8L17.5 7M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ROW_PLAY_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4c0 .5.6.8 1 .5l6-4.2a.6.6 0 0 0 0-1L4 1.3c-.4-.3-1 0-1 .5z" fill="currentColor"/></svg>';

  let favorites = [];
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
    if (Array.isArray(v)) {
      favorites = v.filter((f) => f && f.key).map((f) => Object.assign({}, f, {
        title: decodeDisplayText(f.title || ''),
        artist: decodeDisplayText(f.artist || ''),
        album: decodeDisplayText(f.album || ''),
      }));
    }
  } catch (e) { favorites = []; }
  let favKeys = new Set(favorites.map((f) => f.key));
  let favMode = false;
  try { favMode = localStorage.getItem('amv.favMode') === '1'; } catch (e) {}
  let favQuery = '';

  function saveFavorites() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favorites)); } catch (e) {}
  }
  // Canonical local path for stable favorite identity: strips file://, decodes %HH, unifies /private/tmp with /tmp,
  // drops transient ".part" suffixes so legacy keys still match the final cached file.
  function favNormLocalPath(v) {
    let s = String(v || '');
    if (!s) return '';
    if (/^file:\/\//i.test(s)) {
      s = s.replace(/^file:\/\/(?:localhost)?/i, '');
      try { s = decodeURIComponent(s); } catch (e) {}
    } else {
      try { s = decodeURIComponent(s); } catch (e) {}
    }
    s = s.replace(/\\/g, '/');
    if (/^\/private\/tmp(?=\/|$)/.test(s)) s = s.slice(8);
    else if (/^\/private\/var(?=\/|$)/.test(s)) s = '/var' + s.slice(12);
    if (/\.part$/i.test(s)) s = s.slice(0, -5);
    return s;
  }
  function favLocalKey(normPath, sub) {
    if (!normPath) return '';
    return 'f:' + normPath + (sub ? '|subsong:' + sub : '');
  }
  function favRemoteTarget(url) {
    const raw = String(url || '');
    const k = typeof iaKey === 'function' ? iaKey(raw) : '';
    if (!k) {
      const n = favNormLocalPath(raw);
      return { key: favLocalKey(n, 0), path: n, remote: false, localPath: n };
    }
    return { key: 'u:' + k, path: raw, remote: true, rawRemote: raw };
  }
  // Cache path of a proxy stream URL (persisted strMap byCache plus legacy byOrig entry for the same stream).
  function favStreamCachePath(p) {
    const s = String(p || '');
    if (typeof isStrPath !== 'function' || !isStrPath(s)) return '';
    try {
      if (typeof strMap === 'undefined' || !strMap) return '';
      if (strMap.byCache) {
        if (strMap.byCache[s]) return String(strMap.byCache[s]);
        const sk0 = typeof strStreamKey === 'function' ? strStreamKey(s) : '';
        if (sk0 && strMap.byCache['id:' + sk0]) return String(strMap.byCache['id:' + sk0]);
      }
      const orig = typeof getOriginalUrl === 'function' ? getOriginalUrl(s) : '';
      const ok = orig && typeof iaKey === 'function' ? iaKey(orig) : '';
      const rec = ok && strMap.byOrig ? strMap.byOrig[ok] : null;
      if (rec && rec.cachePath && rec.streamUrl === s) return String(rec.cachePath);
    } catch (e) {}
    return '';
  }
  // Single source of truth for favorite identity + playable path.
  // - Downcode / G-Drive streams resolve to their deterministic cache path so streamed and cached plays share one key.
  // - Archive.org proxy streams and buffer-cache paths resolve to their original URL.
  // - Local files normalize path aliases (/private/tmp, file://, %HH, .part, backslashes).
  function favResolveTarget(path, absPath, subsong) {
    const sub = parseInt(subsong, 10) || 0;
    const cands = [];
    for (const v of [path, absPath]) { const s = String(v || ''); if (s) cands.push(s); }
    for (const s of cands) {
      if (typeof isStrPath === 'function' && isStrPath(s)) {
        const cp = favStreamCachePath(s);
        if (cp) {
          const ncp = favNormLocalPath(cp);
          if (!(typeof isBufPath === 'function' && isBufPath(ncp))) {
            return { key: favLocalKey(ncp, sub), path: ncp, remote: false, localPath: ncp };
          }
          try {
            const orig = getOriginalUrl(ncp);
            if (orig && /^https?:\/\//i.test(orig)) return favRemoteTarget(orig);
          } catch (e) {}
        }
        try {
          const orig = getOriginalUrl(s);
          if (orig && orig !== s && /^https?:\/\//i.test(orig)) return favRemoteTarget(orig);
        } catch (e) {}
        const sk = (typeof strStreamKey === 'function' && strStreamKey(s)) || s;
        return { key: 'u:stream:' + sk, path: s, remote: true, rawRemote: s };
      }
    }
    for (const s of cands) {
      if (typeof isBufPath === 'function' && isBufPath(s)) {
        const n = favNormLocalPath(s);
        try {
          let orig = getOriginalUrl(s);
          if (!(orig && /^https?:\/\//i.test(orig)) && n !== s) orig = getOriginalUrl(n);
          if (orig && /^https?:\/\//i.test(orig)) return favRemoteTarget(orig);
        } catch (e) {}
        return { key: favLocalKey(n, sub), path: n, remote: false, localPath: n };
      }
    }
    for (const s of cands) {
      if (/^https?:\/\//i.test(s)) {
        let u = s;
        try { const o = getOriginalUrl(s); if (o && /^https?:\/\//i.test(o)) u = o; } catch (e) {}
        return favRemoteTarget(u);
      }
    }
    const raw = String(absPath || path || '');
    if (!raw) return { key: '', path: '', remote: false, localPath: '' };
    const n = favNormLocalPath(raw);
    return { key: favLocalKey(n, sub), path: n, remote: false, localPath: n };
  }
  function favKeyOf(path, absPath, subsong) {
    return favResolveTarget(path, absPath, subsong).key;
  }
  function favCanonicalStoredKey(f) {
    if (!f) return '';
    const sub = parseInt(f.subsong, 10) || 0;
    const k = String(f.key || '');
    const fromRaw = (raw, subArg) => {
      const s = String(raw || '').trim();
      if (!s) return '';
      try { return favResolveTarget(s, s, subArg).key || ''; } catch (e) { return ''; }
    };
    if (k.indexOf('f:') === 0) {
      let rest = k.slice(2);
      let ks = 0;
      const m = /\|subsong:(\d+)$/.exec(rest);
      if (m) { ks = parseInt(m[1], 10) || 0; rest = rest.slice(0, m.index); }
      const key = fromRaw(rest, ks || sub);
      if (key) return key;
    } else if (k.indexOf('u:') === 0) {
      const rest = k.slice(2);
      if (/^stream:/.test(rest)) return k;
      if (rest && /^(?:https?:\/\/|file:\/\/|\/)/i.test(rest)) {
        const key = fromRaw(rest, sub);
        if (key && key !== 'u:') return key;
      }
      const kp = fromRaw(f.path || f.absolutePath, sub);
      if (kp) return kp;
      return k;
    } else if (/^(?:https?:|file:|\/)/i.test(k)) {
      const key = fromRaw(k, sub);
      if (key) return key;
    }
    const kp = fromRaw(f.path || f.absolutePath, sub);
    return kp || k;
  }
  // Migrate stored favorites (alias paths, legacy/cache keys, duplicates) once all lookup maps are loaded.
  function migrateFavorites() {
    let changed = false;
    const out = [];
    const byKey = new Map();
    for (const f of favorites) {
      if (!f) continue;
      const key = favCanonicalStoredKey(f);
      if (!key) continue;
      const rec = Object.assign({}, f, { key });
      if (key.indexOf('f:') === 0) {
        let p = String(rec.path || rec.absolutePath || '');
        const m = /\|subsong:(\d+)$/.exec(key);
        if (!p && m) p = key.slice(2, m.index);
        const np = favNormLocalPath(p);
        if (np && np !== rec.path) { rec.path = np; changed = true; }
      }
      if (key !== String(f.key || '')) changed = true;
      const prev = byKey.get(key);
      if (prev) {
        for (const fld of ['artist', 'album', 'coverUrl', 'archiveIdentifier', 'format']) {
          if (!prev[fld] && rec[fld]) prev[fld] = rec[fld];
        }
        if (!(prev.duration > 0) && rec.duration > 0) prev.duration = rec.duration;
        changed = true;
        continue;
      }
      byKey.set(key, rec);
      out.push(rec);
    }
    const removed = out.length !== favorites.length;
    favorites = out;
    favKeys = new Set(favorites.map((f) => f.key));
    if (changed || removed) saveFavorites();
  }
  function isFavKey(k) { return !!k && favKeys.has(k); }
  function currentKey() {
    if ((!track || state === 'stopped') && typeof lsRestoredShowing === 'function' && lsRestoredShowing()) {
      const lt = restoredLastTrack;
      if (!lt) return '';
      return favCanonicalStoredKey(lt) || lt.key || favKeyOf(lt.originalUrl || lt.path, lt.path, lt.subsong) || '';
    }
    if (!track || state === 'stopped') return '';
    return favKeyOf(track.path, track.absolutePath || track.handle, track.subsong);
  }
  function currentPath() {
    if ((!track || state === 'stopped') && typeof lsRestoredShowing === 'function' && lsRestoredShowing()) {
      const lt = restoredLastTrack;
      return lt ? (lt.originalUrl || lt.path || '') : '';
    }
    return track ? String(track.path || track.absolutePath || track.handle || '') : '';
  }

  // ---- toast ----
  const amvToast = $('amvToast'), toastMsg = $('toastMsg'), toastAct = $('toastAct');
  let toastTimer = 0, toastActFn = null;
  function showToast(msg, opts) {
    opts = opts || {};
    toastMsg.textContent = msg;
    toastMsg.title = msg;
    amvToast.classList.toggle('err', !!opts.err);
    toastActFn = typeof opts.action === 'function' ? opts.action : null;
    toastAct.style.display = toastActFn ? '' : 'none';
    toastAct.textContent = opts.actionLabel || '';
    amvToast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => amvToast.classList.remove('show'), opts.ms || 4200);
  }
  toastAct.addEventListener('click', () => { if (toastActFn) toastActFn(); amvToast.classList.remove('show'); });

  // ---- heart / download buttons ----
  function makeFavBtn() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rowAct favBtn'; b.innerHTML = HEART_SVG;
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const e = b._entry; if (!e) return;
      const added = toggleFavorite(e);
      if (added) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    });
    b.addEventListener('dblclick', (ev) => ev.stopPropagation());
    return b;
  }
  function makeDlBtn() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rowAct dlBtn'; b.innerHTML = DL_SVG; b.title = T('player.dlTitle'); b.setAttribute('data-i18n-title', 'player.dlTitle');
    b.addEventListener('click', (ev) => { ev.stopPropagation(); if (b._dl) startDownload(b._dl); });
    b.addEventListener('dblclick', (ev) => ev.stopPropagation());
    return b;
  }
  function makeDelBtn() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rowAct delBtn'; b.innerHTML = TRASH_SVG; b.title = T('pl.ctx.remove'); b.setAttribute('data-i18n-title', 'pl.ctx.remove');
    b.addEventListener('click', (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      if (b._busy || typeof b._onDel !== 'function') return;
      const out = b._onDel();
      if (out && typeof out.then === 'function') { b._busy = true; out.finally(() => { b._busy = false; }); }
    });
    b.addEventListener('dblclick', (ev) => ev.stopPropagation());
    return b;
  }
  function paintFavBtn(b, key) {
    const on = isFavKey(key);
    b.classList.toggle('on', on);
    b.title = on ? T('fav.remove') : T('fav.add'); b.setAttribute('data-i18n-title', on ? 'fav.remove' : 'fav.add');
    b.style.display = key ? '' : 'none';
  }
  const dlJobs = new Map(); // key -> { state: 'busy'|'done'|'err', got, total }
  function paintDlBtn(b, info) {
    const key = info && info.url ? ('u:' + iaKey(info.url)) : '';
    b._dl = info; b._dlKey = key;
    b.style.display = key ? '' : 'none';
    b.dataset.lbl = T('card.dl');
    const job = key ? dlJobs.get(key) : null;
    const st = job ? job.state : '';
    b.classList.toggle('busy', st === 'busy');
    b.classList.toggle('done', st === 'done');
    b.classList.toggle('err', st === 'err');
    const want = st === 'busy' ? 'busy' : st === 'done' ? 'done' : st === 'err' ? 'err' : 'idle';
    if (b._ico !== want) {
      b._ico = want;
      b.innerHTML = want === 'busy' ? '<span class="dlSpin"></span>' : want === 'done' ? CHECK_SVG : want === 'err' ? ERR_SVG : DL_SVG;
    }
    b.removeAttribute('data-i18n-title');
    if (want === 'busy') {
      const pct = job.total > 0 ? Math.min(99, Math.round(job.got / job.total * 100)) : 0;
      b.title = T('player.dlBusy', { extra: (job.total > 0 ? ' ' + pct + '%' : '...') });
    } else if (want === 'done') b.title = T('player.dlDoneTitle', { rel: (job && job.rel ? '/' + job.rel : '') });
    else if (want === 'err') b.title = T('player.dlErr');
    else { b.title = T('player.dlTitle'); b.setAttribute('data-i18n-title', 'player.dlTitle'); }
  }
  function repaintDlButtons() {
    for (const b of document.querySelectorAll('.dlBtn')) if (b._dl) paintDlBtn(b, b._dl);
  }

  // Playlist rows (virtualized pool): heart always, download for online streams, delete
  function ensurePlRowBufPill(el) {
    if (el._bufFmt) return;
    const br = el.querySelector('.br');
    const fm = document.createElement('span');
    fm.className = 'iaFmt';
    const fmFill = document.createElement('i'); fmFill.className = 'bufFill'; fm.appendChild(fmFill);
    const fmLbl = document.createElement('span'); fmLbl.className = 'iaFmtLbl'; fm.appendChild(fmLbl);
    fm.style.display = 'none';
    el._bufFmt = fm;
    if (br) el.insertBefore(fm, br);
    else el.appendChild(fm);
  }
  function paintPlRowBufFmt(el, r) {
    if (!el || !r) return;
    ensurePlRowBufPill(el);
    const br = el.querySelector('.br');
    const statusUrl = String(r._statusUrl || r._remoteUrl || '');
    let u = getOriginalUrl(String(r.absolutePath || r.path || ''));
    if (!isRemotePath(u) && statusUrl && isRemotePath(statusUrl)) u = statusUrl;
    const pill = el._bufFmt;
    if (pill) pill.classList.toggle('plDlPill', !!r._staged);
    const remote = isRemotePath(u);
    let lbl = '';
    if (remote) {
      el._bufUrl = u;
      let fn = '';
      try { fn = iaDecode(u.split('?')[0].split('/').pop()); } catch (e) { fn = ''; }
      const am = archiveMetaFor(u);
      lbl = (r._staged && r.format) || iaFmtLabel({ name: fn || u, format: (am && am.format) || r.format || '' });
      if (pill) pill._size = (am && am.size) || r.size || 0;
    } else {
      el._bufUrl = statusUrl || r.absolutePath || r.path || '';
      lbl = r.format || r.codec || '';
      if (!lbl && window.__amvSongRow && typeof window.__amvSongRow.formatOf === 'function') {
        try { lbl = window.__amvSongRow.formatOf(r) || ''; } catch (e) {}
      }
      if (pill) pill._size = r.size || 0;
    }
    if (!pill) return;
    const subject = Object.assign({}, r, {
      url: remote ? u : '',
      remoteUrl: remote ? u : '',
      localPath: r.absolutePath || r.path || r.localPath || '',
      format: lbl || r.format || '',
      dcXh: r.dcXh != null ? r.dcXh : (r._dcAlbum && r._dcAlbum.xh != null ? r._dcAlbum.xh : undefined),
      dcH: r.dcH != null ? r.dcH : (r._dcTrack && r._dcTrack.h != null ? r._dcTrack.h : undefined),
      dcKey: r.dcKey != null ? r.dcKey : (r._dcTrack && r._dcTrack.key != null ? r._dcTrack.key : undefined),
    });
    if (window.__amvSongRow && typeof window.__amvSongRow.paintStatus === 'function') {
      window.__amvSongRow.paintStatus(pill, subject);
    } else if (typeof syncStatusPaintPill === 'function') {
      syncStatusPaintPill(pill, subject);
    } else {
      pill.style.display = lbl ? '' : 'none';
      const fmLbl = pill.querySelector('.iaFmtLbl');
      if (fmLbl && lbl) fmLbl.textContent = lbl;
    }
    if (br) br.classList.toggle('hasBufFmt', pill.style.display !== 'none');
  }
  function ensureRowActs(el) {
    if (el._favBtn) return;
    el._favBtn = makeFavBtn(); el._dlBtn = makeDlBtn(); el._delBtn = makeDelBtn(); el._addBtn = makeAddBtn();
    const br = el.querySelector('.br');
    el.insertBefore(el._delBtn, br);
    el.insertBefore(el._dlBtn, el._delBtn);
    el.insertBefore(el._favBtn, el._dlBtn);
    el.insertBefore(el._addBtn, el._favBtn);
    ensurePlRowBufPill(el);
  }
  ensureRowActs(plFloatRow);

  // ---- favorites data ----
  function favEntryFromLibRow(r) {
    const tgt = favResolveTarget(r.path, r.absolutePath, r.subsong);
    const remote = tgt.remote;
    const am = remote ? archiveMetaFor(tgt.path || r.path) : null;
    return {
      key: tgt.key,
      path: remote ? (getOriginalUrl(tgt.path || r.path) || tgt.path || r.path) : (tgt.localPath || tgt.path || r.path),
      subsong: r.subsong || 0,
      title: decodeDisplayText(r.title || ''), artist: decodeDisplayText(r.artist || ''), album: decodeDisplayText(r.album || (am ? am.album : '') || ''),
      duration: r.duration || 0,
      format: remote ? ((am && am.format) || '') : (r.bitrate > 0 ? r.bitrate + ' kbps' : ''),
      source: remote ? 'archive' : 'local',
      coverUrl: am ? (am.coverUrl || '') : '',
      archiveIdentifier: am ? (am.identifier || '') : '',
      addedAt: Date.now(),
    };
  }
  function favEntryFromIaTrack(it, t) {
    return {
      key: favKeyOf(t.url, '', 0),
      path: t.url, subsong: 0,
      title: decodeDisplayText(t.title || ''), artist: decodeDisplayText(t.artist || it.creator || ''), album: decodeDisplayText(t.album || it.guessAlbum || it.title || ''),
      duration: t.duration || 0, format: t.fmt || '', size: t.size || 0,
      source: 'archive', coverUrl: it.coverUrl || iaThumbUrl(it.id), archiveIdentifier: it.id,
      fileName: t.name || '', addedAt: Date.now(),
    };
  }
  function favEntryFromDcTrack(album, t) {
    const lp = favNormLocalPath((t && (t.localPath || t.path)) || '');
    const fmt = (t && (t.fmt || (t.ext ? String(t.ext).toUpperCase() : ''))) || '';
    return {
      key: lp ? favKeyOf(lp, lp, 0) : '', path: lp, subsong: 0,
      title: decodeDisplayText((t && t.title) || ''),
      artist: decodeDisplayText((t && t.artist) || ''),
      album: decodeDisplayText((album && album.title) || ''),
      duration: (t && t.duration) || 0,
      format: decodeDisplayText(fmt),
      source: 'local', coverUrl: '', archiveIdentifier: '', addedAt: Date.now(),
    };
  }
  async function favEntryFromCurrent() {
    const restored = (!track || state === 'stopped') && typeof lsRestoredShowing === 'function' && lsRestoredShowing();
    const lt = restored ? restoredLastTrack : null;
    const p = currentPath();
    if (!p) return null;
    const tgt = favResolveTarget(p, restored ? (lt && (lt.path || lt.originalUrl)) || '' : (track && (track.absolutePath || track.handle)) || '', restored ? (lt && lt.subsong) : (track && track.subsong));
    const remote = tgt.remote;
    const am = remote ? archiveMetaFor(tgt.path || p) : null;
    const vals = await Promise.all([tf('[%title%]'), tf('[%artist%]'), tf('[%album artist%]'), tf('[%album%]'), tf('[%codec%]')]);
    let [title, artist, albumArtist, album, codec] = vals;
    title = decodeDisplayText(title);
    artist = decodeDisplayText(artist);
    albumArtist = decodeDisplayText(albumArtist);
    album = decodeDisplayText(album);
    const rawTrackTitle = decodeDisplayText((track && track.title) || (lt && lt.title) || '');
    if (remote) {
      const d = iaDisplayFor(tgt.path || p, title || rawTrackTitle, artist || albumArtist, album);
      if (d) { title = d.title; if (!artist && !albumArtist) artist = d.artist; album = d.album; }
      if (!title || /^https?:\/\//i.test(title)) title = fileTitle(getOriginalUrl(tgt.path || p) || tgt.path || p);
    }
    const outPath = remote ? (getOriginalUrl(tgt.path || p) || tgt.path || p) : (tgt.localPath || tgt.path || p);
    const subOut = restored ? ((lt && lt.subsong) || 0) : ((track && track.subsong) || 0);
    const dur = track && typeof track.duration === 'number' ? track.duration
      : (restored && lt && typeof lt.duration === 'number' ? lt.duration : (time.dur || 0));
    const badgeFmt = (restored && lt && Array.isArray(lt.badges) && lt.badges[0] && lt.badges[0].t && !/^ARCHIVE\.ORG$/i.test(lt.badges[0].t)) ? lt.badges[0].t : '';
    const rawFmt = String(codec || badgeFmt || '').trim();
    let favFmt = rawFmt.toUpperCase();
    if (rawFmt && typeof iaFmtLabel === 'function') {
      try { favFmt = String(iaFmtLabel({ name: outPath || 'x', format: rawFmt }) || favFmt).toUpperCase(); } catch (e) {}
    }
    return {
      key: currentKey(), path: outPath, subsong: subOut,
      title: decodeDisplayText(title || rawTrackTitle || ''), artist: decodeDisplayText(artist || albumArtist || ''), album: decodeDisplayText(album || ''),
      duration: dur,
      format: favFmt,
      source: remote ? 'archive' : 'local',
      coverUrl: am ? (am.coverUrl || '') : '', archiveIdentifier: am ? (am.identifier || '') : '',
      addedAt: Date.now(),
    };
  }

  function toggleFavorite(entry) {
    if (!entry || !entry.key) return false;
    const key = favCanonicalStoredKey(entry) || entry.key;
    const i = favorites.findIndex((f) => f.key === key);
    let added;
    if (i >= 0) { favorites.splice(i, 1); added = false; }
    else { entry = Object.assign({}, entry, { key }); favorites.push(entry); added = true; }
    favKeys = new Set(favorites.map((f) => f.key));
    saveFavorites();
    try { refreshFavUI(); } catch (err) { try { console.error(err); } catch (e) {} try { updateCardActs(); } catch (e) {} }
    showToast(added ? T('fav.toast.added', { title: decodeDisplayText(entry.title || '') }) : T('fav.toast.removed', { title: decodeDisplayText(entry.title || '') }), { ms: 2200 });
    try { scheduleFavPlaylistSync(); } catch (e) {}
    return added;
  }

  // ---- native foobar2000 playlist "Yêu thích" mirror ----
  let favSyncTimer = 0, favSyncing = false, favSyncAgain = false;
  function scheduleFavPlaylistSync() {
    if (favSyncTimer) clearTimeout(favSyncTimer);
    favSyncTimer = setTimeout(() => { favSyncTimer = 0; syncFavPlaylist().catch(() => {}); }, 350);
  }
  async function findFavPlaylist(create) {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === FAV_PL_NAME && !x.isAutoplaylist && !x.isLocked);
    if (found) return found.guid;
    if (!create) return '';
    const c = await call('playlist.create', { name: FAV_PL_NAME });
    return c && c.guid ? c.guid : '';
  }
  function favPlayablePath(f) {
    if (f.source === 'archive' || isRemotePath(f.path)) return f.path;
    let p = String(f.path || '');
    if (f.subsong) p += '|subsong:' + f.subsong;
    return p;
  }
  async function syncFavPlaylist(create) {
    if (favSyncing) { favSyncAgain = true; return ''; }
    favSyncing = true;
    try {
      const guid = await findFavPlaylist(create !== false);
      if (!guid) return '';
      await call('playlist.clear', { playlistGuid: guid });
      const items = [];
      if (typeof pruneMissingFavorites === 'function') await pruneMissingFavorites();
      for (const f of favorites) {
        const pth = favPlayablePath(f);
        if (!pth) continue;
        if (f.source === 'archive' || isRemotePath(pth)) {
          if (await bufIsReady(pth)) { const cp = bufCachePathFor(pth); bufRemember(pth, cp, bufMetaForUrl(pth)); items.push({ path: bufNormPath(cp) }); }
          continue;
        }
        items.push({ path: pth, duration: f.duration, title: f.title });
      }
      if (items.length) await call('playlist.addPathsSequential', { playlistGuid: guid, paths: items.map((x) => x.path) });
      return guid;
    } finally {
      favSyncing = false;
      if (favSyncAgain) { favSyncAgain = false; scheduleFavPlaylistSync(); }
    }
  }

  // ---- favorites view (inside the Playlist tab, chosen from the playlist dropdown) ----
  const favPanel = $('favPanel'), favList = $('favList'), favEmpty = $('favEmpty');
  const favPlayAll = $('favPlayAll'), favFootL = $('favFootL'), favFootR = $('favFootR'), favToolsL = $('favToolsL');
  const favClearBtn = $('favClearAll');
  function setFavMode(on, persist) {
    try {
      if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.close === 'function') window.__amvLibraryBrowse.close();
    } catch (e) {}
    favMode = !!on;
    if (favMode) {
      pl.allMode = false;
      pl.source = 'all';
    }
    if (plClearCtl) plClearCtl.reset();
    if (favClearCtl) favClearCtl.reset();
    sideEl.classList.toggle('favMode', favMode && ia.tab === 'lib');
    if (persist !== false) { try { localStorage.setItem('amv.favMode', favMode ? '1' : '0'); } catch (e) {} }
    searchInput.placeholder = favMode ? T('search.favPlaceholder') : T('search.placeholder');
    if (favMode) { searchInput.value = ''; searchClear.classList.remove('show'); syncGlobalSearchMirror(); }
    else { pl.query = searchInput.value || ''; }
    updatePickerLabel();
    renderPlaylistMenu();
    if (favMode) renderFavList();
    else applyFilter();
  }
  function sourceFilterScopeSuffix() {
    const s = pl.source;
    if (!s || s === 'all' || s === 'fav') return '';
    const key = s === 'archive' ? 'filter.archive' : s === 'downcode' ? 'filter.downcode' : s === 'local' ? 'filter.local' : '';
    return key ? (' · ' + T(key)) : '';
  }
  function pickerVisibleTrackCount() {
    if (favMode) {
      let n = 0;
      for (const f of favorites) if (favPassesSourceFilter(f)) n++;
      return n;
    }
    if (pl.source === 'all') return pl.rows.length;
    let n = 0;
    for (const r of pl.rows) if (rowPassesSourceFilter(r)) n++;
    return n;
  }
  function updatePickerLabel() {
    const suffix = sourceFilterScopeSuffix();
    const vis = pickerVisibleTrackCount();
    if (favMode) {
      plPickName.innerHTML = '';
      const h = document.createElement('span'); h.innerHTML = HEART_SVG; h.style.cssText = 'display:inline-flex;vertical-align:-2px;margin-right:6px;color:#ff375f';
      h.querySelector('svg').setAttribute('width', '13'); h.querySelector('svg').setAttribute('height', '13');
      plPickName.appendChild(h);
      plPickName.appendChild(document.createTextNode(T('plmenu.fav') + suffix));
      plPickName.classList.add('favName');
      plPickCount.textContent = T('playlist.count', { n: vis });
    } else if (pl.allMode) {
      plPickName.classList.remove('favName');
      plPickName.textContent = T('plmenu.all') + suffix;
      plPickCount.textContent = T('playlist.count', { n: (vis || 0) });
    } else {
      plPickName.classList.remove('favName');
      plPickName.textContent = (pl.name || 'Playlist') + suffix;
      plPickCount.textContent = T('playlist.count', { n: (vis || 0) });
    }
  }
  function favMatches(f, terms) {
    if (!terms.length) return true;
    const rawKey = [f.title || '', f.artist || '', f.album || '', f.path || ''].join('\u0001');
    if (f._searchKey !== rawKey) {
      f._searchKey = rawKey;
      const p = String(f.path || '');
      f._search = foldText([
        decodeDisplayText(f.title || fileTitle(p)),
        decodeDisplayText(f.artist || ''),
        decodeDisplayText(f.album || ''),
        searchFileName(p),
        fileTitle(p),
      ].join(' '));
    }
    const s = f._search;
    return terms.every((t) => s.indexOf(t) >= 0);
  }
  function favThumb(thumbEl, f) {
    if (window.__amvSongRow && typeof window.__amvSongRow.paintThumb === 'function') {
      window.__amvSongRow.paintThumb(thumbEl, f, 'ph');
      const eq = document.createElement('span'); eq.className = 'eq'; eq.innerHTML = '<i></i><i></i><i></i>';
      thumbEl.appendChild(eq);
      thumbEl._k = f.key;
      return;
    }
    const key = f.key;
    thumbEl.innerHTML = '';
    const ph = document.createElement('span'); ph.className = 'ph'; ph.innerHTML = '&#9835;';
    thumbEl.appendChild(ph);
    const eq = document.createElement('span'); eq.className = 'eq'; eq.innerHTML = '<i></i><i></i><i></i>';
    thumbEl.appendChild(eq);
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async';
    img.onload = () => { if (ph.parentNode) ph.remove(); };
    const tryCover = () => {
      const cu = f.coverUrl || (f.archiveIdentifier ? iaThumbUrl(f.archiveIdentifier) : '');
      if (!cu) { img.remove(); return; }
      iaCoverDataUrl(cu).then((d) => {
        if (d && img.parentNode) img.src = d;
        else if (f.archiveIdentifier && cu !== iaThumbUrl(f.archiveIdentifier)) return iaCoverDataUrl(iaThumbUrl(f.archiveIdentifier)).then((d2) => { if (d2 && img.parentNode) img.src = d2; else img.remove(); });
        else img.remove();
      });
    };
    img.onerror = () => { img.onerror = () => img.remove(); tryCover(); };
    thumbEl.appendChild(img);
    if (f.source === 'archive' && f.coverUrl) { img.onerror = () => img.remove(); tryCover(); }
    else img.src = '/~art/track?path=' + encodeURIComponent(f.path) + '&type=front&maxSize=96' + (f.subsong ? '&subsong=' + encodeURIComponent(f.subsong) : '');
    thumbEl._k = key;
  }
  function renderFavList() {
    const terms = foldText(favMode ? (searchInput.value || '') : favQuery).trim().split(/\s+/).filter(Boolean);
    const view = favorites.filter((f) => favPassesSourceFilter(f) && favMatches(f, terms));
    const cur = currentKey();
    favList.innerHTML = '';
    favList.appendChild(favEmpty);
    for (const f of view) {
      const el = document.createElement('div');
      el.className = 'favRow';
      el._fav = f;
      const playing = !!cur && f.key === cur;
      if (f.source === 'archive' || isRemotePath(f.path)) el._bufUrl = f.path;
      el.classList.toggle('playing', playing);
      el.classList.toggle('run', playing && state === 'playing');
      const th = document.createElement('div'); th.className = 'thumb';
      favThumb(th, f);
      const meta = document.createElement('div'); meta.className = 'meta';
      const ft = decodeDisplayText(f.title || fileTitle(f.path || ''));
      const fa = decodeDisplayText(f.artist || '');
      const falb = decodeDisplayText(f.album || '');
      const tt = document.createElement('div'); tt.className = 'tt'; tt.textContent = ft || decodeDisplayText(String(f.path || '').split('/').pop());
      const ar = document.createElement('div'); ar.className = 'ar';
      const badge = document.createElement('span'); badge.className = 'srcBadge' + (f.source === 'archive' ? ' arc' : '');
      badge.textContent = f.source === 'archive' ? 'Archive' : 'Local';
      const arTxt = document.createElement('span'); arTxt.className = 'arTxt'; arTxt.textContent = fa || falb;
      ar.appendChild(badge); ar.appendChild(arTxt);
      meta.appendChild(tt); meta.appendChild(ar);
      const fm = document.createElement('div'); fm.className = 'fm';
      const fmt = f.format || (window.__amvSongRow ? window.__amvSongRow.formatOf(f) : '');
      fm.textContent = [fmt, fmtLen(f.duration)].filter(Boolean).join(' · ');
      el.appendChild(th); el.appendChild(meta); el.appendChild(fm);
      const addb = makeAddBtn();
      addb._onAdd = () => {
        const item = addItemFromFav(f);
        if (!item) { showToast(T('pl.toast.noItems'), { err: true, ms: 2400 }); return null; }
        return openAddToPlaylist([item], addb);
      };
      el.appendChild(addb);
      if (f.source === 'archive' || isRemotePath(f.path)) {
        const dl = makeDlBtn();
        paintDlBtn(dl, dlInfoForFav(f));
        el.appendChild(dl);
      }
      const hb = makeFavBtn(); hb._entry = f; paintFavBtn(hb, f.key);
      el.appendChild(hb);
      const db = makeDelBtn(); db.title = T('fav.remove'); db.setAttribute('data-i18n-title', 'fav.remove'); db._onDel = () => removeFavorite(f);
      el.appendChild(db);
      el.title = ft + (fa ? ' — ' + fa : '');
      el.addEventListener('dblclick', (ev) => { ev.preventDefault(); playFavorite(f); });
      el.addEventListener('click', () => playFavorite(f));
      el.addEventListener('contextmenu', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        openRowCtxMenu(ev, [
          { label: T('pl.ctx.play'), icon: ROW_PLAY_SVG, action: () => playFavorite(f) },
          ...uqMenuItems([{ path: f.path, subsong: f.subsong || 0 }]),
          { label: T('fav.remove'), icon: TRASH_SVG, danger: true, action: () => removeFavorite(f) },
        ]);
      });
      favList.appendChild(el);
    }
    const none = view.length === 0;
    favEmpty.classList.toggle('show', none);
    favEmpty.innerHTML = '';
    if (none) {
      if (favorites.length) {
        const t = document.createElement('div'); t.textContent = T('fav.noMatch'); favEmpty.appendChild(t);
      } else {
        const h = document.createElement('div'); h.className = 'bigHeart'; h.innerHTML = HEART_SVG; favEmpty.appendChild(h);
        const t = document.createElement('div'); t.textContent = T('fav.hint'); favEmpty.appendChild(t);
      }
    }
    favPlayAll.disabled = !favorites.length;
    favToolsL.querySelector('.cnt').textContent = T('playlist.count', { n: favorites.length });
    const srcFiltered = !(pl.source === 'all' || pl.source === 'fav');
    const filtered = terms.length || srcFiltered;
    let total = 0; for (const f of (filtered ? view : favorites)) total += f.duration || 0;
    const mins = Math.round(total / 60);
    favFootL.classList.remove('err');
    favFootL.textContent = filtered ? T('playlist.foot', { shown: view.length, total: favorites.length }) : T('playlist.count', { n: favorites.length });
    favFootR.textContent = mins > 0 ? (mins >= 60 ? T('common.durHours', { h: Math.floor(mins / 60), m: (mins % 60) }) : T('common.durMins', { m: mins })) : '';
    if (favClearCtl) favClearCtl.setEnabled(favorites.length);
    updatePickerLabel();
    if (typeof syncStatusHydrate === 'function') syncStatusHydrate();
  }

  function canReorderFavoritesNow() {
    if (!favMode) return false;
    if (typeof sideEl !== 'undefined' && !sideEl.classList.contains('favMode')) return false;
    if (pl.source !== 'all') return false;
    if (favorites.length < 2) return false;
    if (foldText(searchInput.value || '').trim()) return false;
    if (favList.querySelectorAll('.favRow').length !== favorites.length) return false;
    return true;
  }

  function commitFavoriteReorder(fromPos, toPos) {
    if (fromPos === toPos || fromPos < 0 || toPos < 0 || fromPos >= favorites.length || toPos >= favorites.length) return;
    const moved = favorites.splice(fromPos, 1)[0];
    favorites.splice(toPos, 0, moved);
    favKeys = new Set(favorites.map((f) => f.key));
    saveFavorites();
    renderFavList();
    scheduleFavPlaylistSync();
    showToast(T('fav.toast.reordered'), { ms: 1800 });
  }

  createPointerReorder({
    container: favList,
    rowSelector: '.favRow',
    actionSelector: '.rowAct, button, input, select, textarea, a',
    canStart: canReorderFavoritesNow,
    getPosition: (rowEl) => {
      const f = rowEl._fav;
      return f ? favorites.indexOf(f) : -1;
    },
    computeTarget: ({ pointerY, fromPos }) => {
      const rows = favList.querySelectorAll('.favRow');
      const n = rows.length;
      if (!n || n !== favorites.length) return null;
      const rects = [];
      let k = 0;
      for (let i = 0; i < n; i++) {
        const r = rows[i].getBoundingClientRect();
        rects.push(r);
        if (pointerY > r.top + r.height / 2) k = i + 1;
      }
      let to = k > fromPos ? k - 1 : k;
      if (to < 0) to = 0; else if (to > n - 1) to = n - 1;
      if (to === fromPos) return { to, lineTop: null };
      const lineTop = k < n ? rects[k].top : rects[n - 1].bottom;
      const listRect = favList.getBoundingClientRect();
      return { to, lineTop, lineLeft: listRect.left + 6, lineWidth: Math.max(0, listRect.width - 12) };
    },
    ghostClass: 'favRow plDragGhost',
    onDragStart: (fromPos, rowEl) => { rowEl.classList.add('dragging'); },
    onDragEnd: () => {
      for (const el of favList.querySelectorAll('.favRow.dragging')) el.classList.remove('dragging');
    },
    onDrop: commitFavoriteReorder,
  });

  function dlInfoForFav(f) {
    let fileName = f.fileName || '';
    if (!fileName) { try { fileName = iaDecode(String(f.path || '').split('?')[0].split('/').pop()); } catch (e) { fileName = ''; } }
    return { url: f.path, album: decodeDisplayText(f.album || f.archiveIdentifier || 'Archive.org'), fileName, size: f.size || 0, title: decodeDisplayText(f.title || fileName) };
  }

  let favPlayBusy = false;
  async function playFavorite(f) {
    if (!f) return;
    const remote = f.source === 'archive' || isRemotePath(f.path);
    if (remote) {
      const k = iaKey(f.path);
      if (!archiveMetaFor(f.path)) {
        archiveMetaByUrl[k] = { title: decodeDisplayText(f.title || ''), artist: decodeDisplayText(f.artist || ''), album: decodeDisplayText(f.album || ''), year: '', coverUrl: f.coverUrl || (f.archiveIdentifier ? iaThumbUrl(f.archiveIdentifier) : ''), identifier: f.archiveIdentifier || '', format: f.format || '', at: Date.now() };
        saveArchiveMeta();
      }
    }
    const idx = favorites.indexOf(f);
    aqSetQueue(favorites.map(aqItemFromFav), Math.max(0, idx), 'Yêu thích');
    await aqPlayIndex(Math.max(0, idx));
  }
  favPlayAll.addEventListener('click', async () => {
    if (!favorites.length) return;
    const terms = foldText(searchInput.value || '').trim().split(/\s+/).filter(Boolean);
    const first = favorites.find((f) => favPassesSourceFilter(f) && favMatches(f, terms)) || favorites.find((f) => favPassesSourceFilter(f)) || favorites[0];
    await playFavorite(first);
  });

  // ---- player card buttons ----
  const cardActs = $('cardActs'), addNowBtn = $('addNowBtn'), favNowBtn = $('favNowBtn'), dlNowBtn = $('dlNowBtn');
  function updateCardActs() {
    const k = currentKey();
    cardActs.classList.add('show');
    infoEl.classList.toggle('hasActs', !!k);
    const on = isFavKey(k);
    favNowBtn.classList.toggle('on', on);
    favNowBtn.title = on ? T('fav.remove') : T('fav.add');
    favNowBtn.setAttribute('data-i18n-title', on ? 'fav.remove' : 'fav.add');
    const p = getOriginalUrl(currentPath());
    if (k && isRemotePath(p)) {
      const am = archiveMetaFor(p);
      let fileName = ''; try { fileName = iaDecode(p.split('?')[0].split('/').pop()); } catch (e) {}
      const album = (am && (am.album || am.identifier)) || (titleEl.textContent ? '' : '') || 'Online';
      dlNowBtn.classList.add('show');
      paintDlBtn(dlNowBtn, { url: p, album: album || 'Online', fileName, size: 0, title: titleEl.textContent || fileName });
    } else {
      dlNowBtn.classList.remove('show');
      dlNowBtn._dl = null;
    }
  }
  favNowBtn.addEventListener('click', async () => {
    const k = currentKey();
    if (!k) return;
    let entry = favorites.find((f) => f.key === k);
    if (!entry) { entry = await favEntryFromCurrent(); if (!entry || currentKey() !== k) return; }
    const added = toggleFavorite(entry);
    if (added) { favNowBtn.classList.remove('pop'); void favNowBtn.offsetWidth; favNowBtn.classList.add('pop'); }
  });
  addNowBtn.addEventListener('click', (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const items = addItemsFromCurrent();
    if (!items.length) { showToast(T('fav.toast.noPlaying'), { err: true, ms: 2200 }); return; }
    openAddToPlaylist(items, addNowBtn);
  });
  dlNowBtn.addEventListener('click', () => { if (dlNowBtn._dl) startDownload(dlNowBtn._dl); });

  // ---- remove favorite / clear favorites ----
  function removeFavorite(f) {
    if (!f) return;
    const i = favorites.findIndex((x) => x.key === f.key);
    if (i < 0) return;
    favorites.splice(i, 1);
    favKeys = new Set(favorites.map((x) => x.key));
    saveFavorites();
    refreshFavUI();
    showToast(T('fav.toast.deleted', { title: (f.title ? ': ' + decodeDisplayText(f.title) : '') }), { ms: 2200 });
    scheduleFavPlaylistSync();
  }
  function clearFavorites() {
    if (!favorites.length) return;
    const n = favorites.length;
    favorites.length = 0;
    favKeys = new Set();
    saveFavorites();
    refreshFavUI();
    scheduleFavPlaylistSync();
    showToast(T('fav.toast.cleared', { n: n }), { ms: 2400 });
  }

  // ---- inline 2-step confirmation for "Xóa hết" ----
  const CLEAR_CONFIRM_MS = 3000;
  function makeClearControl(btn, onConfirm, idleKey) {
    const key = idleKey || 'playlist.clearAll';
    let armed = false, timer = 0;
    function reset() {
      armed = false;
      if (timer) { clearTimeout(timer); timer = 0; }
      btn.textContent = T(key);
      btn.classList.remove('armed');
    }
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (btn.disabled) return;
      if (!armed) {
        armed = true;
        btn.textContent = T('common.confirmClear');
        btn.classList.add('armed');
        timer = setTimeout(reset, CLEAR_CONFIRM_MS);
        return;
      }
      reset();
      onConfirm();
    });
    return {
      reset,
      setEnabled(n) {
        const empty = !(n > 0);
        btn.disabled = empty;
        btn.classList.toggle('hide', empty);
        if (empty) reset();
      },
    };
  }
  plClearCtl = makeClearControl(plClearBtn, () => { clearPlaylistTracks(); }, 'playlist.clearAll');
  favClearCtl = makeClearControl(favClearBtn, () => { clearFavorites(); }, 'fav.clearAll');

  // ---- lightweight row context menu ----
  const rowCtxMenu = $('rowCtxMenu');
  function closeRowCtxMenu() {
    if (!rowCtxMenu.classList.contains('open')) return;
    rowCtxMenu.classList.remove('open');
    rowCtxMenu.setAttribute('aria-hidden', 'true');
    rowCtxMenu.innerHTML = '';
  }
  function openRowCtxMenu(ev, items) {
    rowCtxMenu.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctxItem' + (it.danger ? ' danger' : '');
      b.setAttribute('role', 'menuitem');
      if (it.icon) {
        const ic = document.createElement('span'); ic.className = 'ctxIco'; ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = it.icon;
        b.appendChild(ic);
      }
      const tx = document.createElement('span'); tx.textContent = it.label; b.appendChild(tx);
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        closeRowCtxMenu();
        try {
          const out = typeof it.action === 'function' ? it.action() : null;
          if (out && typeof out.catch === 'function') out.catch((err) => console.error(err));
        } catch (err) { console.error(err); }
      });
      rowCtxMenu.appendChild(b);
    }
    rowCtxMenu.classList.add('open');
    rowCtxMenu.setAttribute('aria-hidden', 'false');
    rowCtxMenu.style.left = '0px'; rowCtxMenu.style.top = '0px';
    const rect = rowCtxMenu.getBoundingClientRect();
    const vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    const x = Math.max(6, Math.min(ev.clientX || 0, Math.max(6, vw - rect.width - 6)));
    const y = Math.max(6, Math.min(ev.clientY || 0, Math.max(6, vh - rect.height - 6)));
    rowCtxMenu.style.left = x + 'px'; rowCtxMenu.style.top = y + 'px';
  }
  document.addEventListener('pointerdown', (ev) => {
    if (rowCtxMenu.classList.contains('open') && !rowCtxMenu.contains(ev.target)) closeRowCtxMenu();
  }, true);
  document.addEventListener('click', (ev) => {
    if (rowCtxMenu.classList.contains('open') && !rowCtxMenu.contains(ev.target)) closeRowCtxMenu();
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (rowCtxMenu.classList.contains('open') && (ev.key === 'Escape' || ev.key === 'Esc')) {
      ev.preventDefault(); ev.stopPropagation(); closeRowCtxMenu();
    }
  }, true);
  window.addEventListener('blur', closeRowCtxMenu);
  favList.addEventListener('scroll', closeRowCtxMenu);

  window.__amvRowActions = {
    makeFavBtn,
    makeAddBtn,
    paintFavBtn,
    favKeyOf,
    favEntryFromLibRow,
    showToast,
    addItemFromPlaylistRow,
    openAddToPlaylist,
  };

  function refreshFavUI() {
    try {
      if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.refreshFavMarks === 'function') window.__amvLibraryBrowse.refreshFavMarks();
    } catch (e) {}
    if (favMode) renderFavList();
    else applyFilter();
    updateIaFavMarks();
    updateDcFavMarks();
    updateCardActs();
    renderPlaylistMenu();
    updatePickerLabel();
  }
  function updateIaFavMarks() {
    if (!ia.item) return;
    for (const el of iaTracks.querySelectorAll('.iaTrk')) {
      const t = ia.item.tracks[parseInt(el.dataset.i, 10)];
      if (!t || !el._favBtn) continue;
      el._favBtn._entry = favEntryFromIaTrack(ia.item, t);
      paintFavBtn(el._favBtn, favKeyOf(t.url, '', 0));
      if (el._dlBtn) paintDlBtn(el._dlBtn, { url: t.url, album: decodeDisplayText(t.album || ia.item.guessAlbum || ia.item.title || ia.item.id), fileName: String(t.name || '').split('/').pop(), size: t.size || 0, title: decodeDisplayText(t.title) });
    }
  }
  function updateDcFavMarks() {
    if (typeof dc === 'undefined' || !dc || !dc.album || !dc.album.tracks) return;
    const wrap = typeof dcTracks !== 'undefined' && dcTracks ? dcTracks : $('dcTracks');
    if (!wrap) return;
    for (const el of wrap.querySelectorAll('.iaTrk')) {
      const t = dc.album.tracks[parseInt(el.dataset.i, 10)];
      if (!t || !el._favBtn) continue;
      const entry = favEntryFromDcTrack(dc.album, t);
      el._favBtn._entry = entry;
      paintFavBtn(el._favBtn, entry.key);
    }
  }

  // ---- download via macOS curl (shell.spawn), saved to ~/Music/Archive.org/<Album>/ ----
  function safeFsName(s, fallback) {
    let x = String(s || '').replace(/[\/:\\\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
    if (x.length > 120) x = x.slice(0, 120).trim();
    return x || fallback;
  }
  const DL_SCRIPT = [
    'album="$1"; name="$2"; url="$3"; tok="$4"',
    'base="$HOME/Music/Archive.org"; dir="$base/$album"; sd="$base/.amv-status"',
    'mkdir -p "$dir" "$sd" || { echo "fail:mkdir" > "$sd/$tok"; exit 0; }',
    'out="$dir/$name"; part="$sd/$tok.part"',
    'if [ -s "$out" ]; then echo "exists" > "$sd/$tok"; exit 0; fi',
    'echo running > "$sd/$tok"',
    '/usr/bin/curl -L --fail --silent --show-error --retry 2 --connect-timeout 25 -A "AppleMusicVinyl/1.0 (foobar2000)" -o "$part" "$url"',
    'code=$?',
    'if [ "$code" -eq 0 ] && [ -s "$part" ]; then mv -f "$part" "$out" && echo ok > "$sd/$tok"; else rm -f "$part"; echo "fail:$code" > "$sd/$tok"; fi',
  ].join('\n');
  let dlSeq = 0;
  async function openInBrowser(url, why) {
    const r = await call('shell.openExternal', { url });
    showToast((why ? why + ' — ' : '') + T('dl.openedInBrowser'), { ms: 6000 });
  }
  async function startDownload(info) {
    if (info && info.url && typeof getOriginalUrl === 'function') info = Object.assign({}, info, { url: getOriginalUrl(info.url) });
    if (!info || !info.url || !isRemotePath(info.url)) return;
    const key = 'u:' + iaKey(info.url);
    const cur = dlJobs.get(key);
    if (cur && cur.state === 'busy') return;
    const album = safeFsName(info.album, 'Archive.org');
    let fileName = safeFsName(info.fileName, '');
    if (!fileName) { try { fileName = safeFsName(iaDecode(info.url.split('?')[0].split('/').pop()), 'track'); } catch (e) { fileName = 'track'; } }
    // Already pre-buffered? copy locally instead of downloading again.
    if (typeof bufIsReady === 'function' && await bufIsReady(info.url)) {
      const cp = bufCachePathFor(info.url);
      const script = 'album="$1"; name="$2"; src="$3"\ndir="$HOME/Music/Archive.org/$album"\nmkdir -p "$dir" || exit 1\nif [ -s "$dir/$name" ]; then exit 0; fi\ncp -f "$src" "$dir/$name.part" && mv -f "$dir/$name.part" "$dir/$name"';
      const cpRes = await call('shell.spawn', { executable: '/bin/sh', args: ['-c', script, 'amvcp', album, fileName, bufNormPath(cp)], waitForExitMs: 20000 });
      const chk = await call('file.getInfo', { path: '~/Music/Archive.org/' + album + '/' + fileName });
      if (cpRes && chk && chk.exists && chk.size > 0) {
        dlJobs.set(key, { state: 'done', rel: album + '/' + fileName }); repaintDlButtons();
        const full = '~/Music/Archive.org/' + album + '/' + fileName;
        showToast(T('dl.savedFromBuf', { path: full }), { ms: 8000, actionLabel: T('dl.showInFinder'), action: () => { call('gf/shell.showFile', { path: full }); } });
        setTimeout(() => { dlJobs.delete(key); repaintDlButtons(); }, 6000);
        return;
      }
    }
    const tok = 'dl-' + Date.now() + '-' + (++dlSeq);
    const job = { state: 'busy', got: 0, total: info.size || 0, rel: album + '/' + fileName, tok };
    dlJobs.set(key, job);
    repaintDlButtons();
    showToast(T('dl.downloading', { title: (info.title || fileName) }), { ms: 2500 });
    const sp = await call('shell.spawn', { executable: '/bin/sh', args: ['-c', DL_SCRIPT, 'amvdl', album, fileName, info.url, tok] });
    if (!sp) {
      dlJobs.delete(key); repaintDlButtons();
      await openInBrowser(info.url, T('dl.notDirect'));
      return;
    }
    const stPath = '~/Music/Archive.org/.amv-status/' + tok;
    const partPath = stPath + '.part';
    const started = Date.now();
    let seen = false;
    const poll = async () => {
      const st = await call('file.read', { path: stPath });
      const txt = st && typeof st.content === 'string' ? st.content.trim() : '';
      if (txt) seen = true;
      if (txt === 'ok' || txt === 'exists') {
        job.state = 'done'; repaintDlButtons();
        const full = '~/Music/Archive.org/' + album + '/' + fileName;
        showToast((txt === 'exists' ? T('dl.alreadyExists', { path: '~/Music/Archive.org/' + album + '/' + fileName }) : T('dl.downloaded', { path: '~/Music/Archive.org/' + album + '/' + fileName })), {
          ms: 8000, actionLabel: T('dl.showInFinder'),
          action: () => { call('gf/shell.showFile', { path: full }); },
        });
        setTimeout(() => { if (dlJobs.get(key) === job) { dlJobs.delete(key); repaintDlButtons(); } }, 6000);
        return;
      }
      if (/^fail/.test(txt)) {
        job.state = 'err'; repaintDlButtons();
        await openInBrowser(info.url, T('dl.directFail'));
        return;
      }
      if (!seen && Date.now() - started > 15000) {
        dlJobs.delete(key); repaintDlButtons();
        await openInBrowser(info.url, T('dl.writeFail'));
        return;
      }
      const pi = await call('file.getInfo', { path: partPath });
      if (pi && pi.exists && typeof pi.size === 'number') job.got = pi.size;
      repaintDlButtons();
      setTimeout(poll, 700);
    };
    setTimeout(poll, 500);
  }

