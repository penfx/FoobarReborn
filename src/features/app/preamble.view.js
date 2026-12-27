'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const T = (k, v) => {
    try {
      if (window.__amvLang && typeof window.__amvLang.t === 'function') return window.__amvLang.t(k, v);
    } catch (e) {}
    return k;
  };
  const amvVersionEl = $('amvVersion');
  const amvVersionStr = (typeof AMV_VERSION === 'string') ? AMV_VERSION.trim() : '';
  if (amvVersionEl) {
    if (amvVersionStr) amvVersionEl.textContent = /^v/i.test(amvVersionStr) ? amvVersionStr : ('v' + amvVersionStr);
    else amvVersionEl.style.display = 'none';
  }
  const discWrap = $('discWrap'), artEl = $('art'), fallbackEl = $('fallback'), infoEl = $('info');
  const bgArtEl = $('bgArt'), rootStyle = document.documentElement.style;
  const titleEl = $('title'), subEl = $('sub'), badgesEl = $('badges'), stateEl = $('state'), vusEl = $('vus');
  const outDevBtn = $('outDevBtn'), outDevName = $('outDevName'), outDevMenu = $('outDevMenu'), outDevList = $('outDevList'), outDevRefresh = $('outDevRefresh');
  const tonearmEl = $('tonearm'), armGroupEl = $('armGroup');
  const seekTrack = $('seekTrack'), seekFill = $('seekFill'), seekThumb = $('seekThumb');
  const tCurEl = $('tCur'), tDurEl = $('tDur');
  const lyricsBtn = $('lyricsBtn'), lyricsOverlay = $('lyricsOverlay'), lyricsScroll = $('lyricsScroll');
  const lyricsFoot = $('lyricsFoot'), lyricsSrc = $('lyricsSrc'), saveLyricsBtn = $('saveLyricsBtn');
  const coverWrap = $('coverWrap'), coverEl = $('cover'), coverArtEl = $('coverArt'), coverFallbackEl = $('coverFallback');
  const modeSwitchEl = $('artModeSwitch'), artModeBtns = Array.from(modeSwitchEl.querySelectorAll('[data-art-mode]'));
  let artMode = document.documentElement.getAttribute('data-art-mode') === 'cover' ? 'cover' : 'vinyl';
  let lyricsOpen = false;
  let stageHeaderBottom = 38;
  function syncCoverLight() {
    if (coverWrap) coverWrap.classList.toggle('lit', artMode === 'cover' && state === 'playing');
  }
  function syncArtModeUI() {
    document.documentElement.setAttribute('data-art-mode', artMode);
    for (const b of artModeBtns) {
      const on = !lyricsOpen && b.getAttribute('data-art-mode') === artMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    lyricsBtn.classList.toggle('on', lyricsOpen);
    lyricsBtn.setAttribute('aria-selected', lyricsOpen ? 'true' : 'false');
    coverWrap.setAttribute('aria-hidden', artMode === 'cover' ? 'false' : 'true');
    syncCoverLight();
  }
  function setArtMode(mode, persist) {
    const prev = artMode;
    artMode = mode === 'cover' ? 'cover' : 'vinyl';
    syncArtModeUI();
    if (persist) { try { localStorage.setItem('amv.artMode', artMode); } catch (e) {} }
    layout();
    if (persist && prev === 'cover' && artMode === 'vinyl' && typeof lyricsOpen !== 'undefined' && !lyricsOpen) {
      for (const el of [discWrap, tonearmEl]) {
        el.classList.remove('modeIn');
        void el.offsetWidth;
        el.classList.add('modeIn');
        clearTimeout(el._modeInT);
        el._modeInT = setTimeout(() => el.classList.remove('modeIn'), 280);
      }
    }
  }
  for (const b of artModeBtns) {
    b.addEventListener('click', () => {
      setLyricsOpen(false);
      const m = b.getAttribute('data-art-mode');
      if (m && m !== artMode) setArtMode(m, true);
    });
  }
  modeSwitchEl.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    const tabs = [...modeSwitchEl.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus(); next.click();
  });

  // Safely decode percent-encoded fallback names (e.g. foobar2000 returning "Nang%20len%20..."
  // for an HTTP stream without tags): at most two passes, complete %HH runs only, never '+' -> space.
  function decodeDisplayText(v) {
    let s = String(v == null ? '' : v);
    if (!s || s.indexOf('%') < 0) return s;
    const decodeRun = (run) => {
      try { return decodeURIComponent(run); } catch (e) {}
      let out = '', i = 0;
      while (i < run.length) {
        let done = false;
        for (let n = 1; n <= 4 && i + n * 3 <= run.length; n++) {
          try {
            out += decodeURIComponent(run.slice(i, i + n * 3));
            i += n * 3;
            done = true;
            break;
          } catch (e2) {}
        }
        if (!done) { out += run.slice(i, i + 3); i += 3; }
      }
      return out;
    };
    for (let pass = 0; pass < 2; pass++) {
      if (!/%[0-9A-Fa-f]{2}/.test(s)) break;
      const next = s.replace(/(?:%[0-9A-Fa-f]{2})+/g, decodeRun);
      if (next === s) break;
      s = next;
    }
    return s;
  }

  // ---------- state ----------
  let state = 'stopped';          // playing | paused | stopped
  let track = null;               // current track json
  let artKey = '';

  // ---------- playback time + seekbar ----------
  const time = { pos: 0, dur: 0, at: 0, dragging: false, dragPos: 0 };
  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '0:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const rs = r < 10 ? '0' + r : '' + r;
    if (h > 0) return h + ':' + (m < 10 ? '0' + m : m) + ':' + rs;
    return m + ':' + rs;
  }
  function currentPos(now) {
    if (time.dragging) return time.dragPos;
    if (state === 'stopped') return (typeof lsRestoredShowing === 'function' && lsRestoredShowing()) ? (restoredLastTrack.position || 0) : 0;
    let p = time.pos;
    if (state === 'playing' && time.at > 0) p += (now - time.at) / 1000;
    if (time.dur > 0) p = Math.min(time.dur, p);
    return Math.max(0, p);
  }
  function applyPosition(r) {
    if (!r || typeof r !== 'object') return;
    if (typeof r.position === 'number' && Number.isFinite(r.position)) {
      time.pos = Math.max(0, r.position);
      time.at = performance.now();
    }
    if (typeof r.duration === 'number' && Number.isFinite(r.duration) && r.duration >= 0) {
      time.dur = r.duration;
    }
  }
  async function syncPosition() {
    applyPosition(await call('playback.getPosition'));
  }
  on('playback:time', (e) => {
    if (typeof upgHolding === 'function' && upgHolding() && e && typeof e.position === 'number' && e.position < 0.5 && time.pos > 1.5) return;   // no 0:00 flash during handoff
    if (e && typeof e.position === 'number') {
      time.pos = Math.max(0, e.position);
      time.at = performance.now();
      wakeFrame();
    }
  });
  on('playback:seeked', (e) => {
    if (typeof upgHolding === 'function' && upgHolding() && e && typeof e.position === 'number' && e.position < 0.5 && time.pos > 1.5) return;   // no 0:00 flash during handoff
    if (e && typeof e.position === 'number') {
      time.pos = Math.max(0, e.position);
      time.at = performance.now();
      seekDirty = true;
      wakeFrame();
    }
  });

  function seekRatioFromEvent(ev) {
    const rect = seekTrack.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  }
  function commitSeek(sec) {
    if (state === 'stopped' || time.dur <= 0) return;
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('seek');
    const target = Math.max(0, Math.min(time.dur, sec));
    time.pos = target;
    time.at = performance.now();
    call('playback.setPosition', { position: target });
  }
  seekTrack.addEventListener('pointerdown', (ev) => {
    if (state === 'stopped' || time.dur <= 0) return;
    time.dragging = true;
    seekTrack.classList.add('dragging');
    try { seekTrack.setPointerCapture(ev.pointerId); } catch (e) {}
    time.dragPos = seekRatioFromEvent(ev) * time.dur;
    seekDirty = true;
    wakeFrame();
  });
  seekTrack.addEventListener('pointermove', (ev) => {
    if (!time.dragging) return;
    time.dragPos = seekRatioFromEvent(ev) * time.dur;
    seekDirty = true;
    wakeFrame();
  });
  function endDrag(ev) {
    if (!time.dragging) return;
    const target = seekRatioFromEvent(ev) * time.dur;
    time.dragging = false;
    seekTrack.classList.remove('dragging');
    seekDirty = true;
    commitSeek(target);
    wakeFrame();
  }
  seekTrack.addEventListener('pointerup', endDrag);
  seekTrack.addEventListener('pointercancel', () => {
    time.dragging = false;
    seekTrack.classList.remove('dragging');
    seekDirty = true;
    wakeFrame();
  });

  let lastCurStr = '', lastDurStr = '', lastSeekCss = '', lastSeekWrite = -1, seekDirty = true;
  function updateSeekUI(now) {
    const pos = currentPos(now);
    const dur = state === 'stopped' ? ((typeof lsRestoredShowing === 'function' && lsRestoredShowing()) ? (restoredLastTrack.duration || 0) : 0) : time.dur;
    const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
    // 10 Hz max for the bar fill/thumb; writing every rAF forces style invalidation + repaints.
    if (seekDirty || time.dragging || now - lastSeekWrite >= 100) {
      const css = pct.toFixed(2) + '%';
      if (css !== lastSeekCss) {
        seekFill.style.width = css;
        seekThumb.style.left = css;
        lastSeekCss = css;
      }
      lastSeekWrite = now;
      seekDirty = false;
    }
    const cs = fmtTime(pos), ds = fmtTime(dur);
    if (cs !== lastCurStr) { tCurEl.textContent = cs; lastCurStr = cs; }
    if (ds !== lastDurStr) { tDurEl.textContent = ds; lastDurStr = ds; }
    return { pos, dur, progress: dur > 0 ? pos / dur : 0 };
  }

  // ---------- tonearm animation ----------
  let armAngle = -2;   // parked outside vinyl rim
  // playing: album-proportional tracking, ~4.6deg (stylus on the outer grooves, r≈0.46R) → ~29.4deg (just outside the centre label, r≈0.19R)
  const ARM_PARK = -2, ARM_OUTER = 4.6, ARM_INNER = 29.4;
  const swapCtl = { active: false, armHold: false, spinHold: false, phase: '', gen: 0, expectPath: '', awaitSince: 0 };
  function normAlbumName(a) { return String(a || '').trim().toLowerCase(); }
  // album identity of the disc currently mounted on the platter ('' = empty platter / first playback)
  let mountedAlbumKey = '';
  let sameAlbumHoldKey = '', sameAlbumHoldUntil = 0;
  function sameAlbumHoldActive() { return !!sameAlbumHoldKey && performance.now() < sameAlbumHoldUntil; }
  function holdSameAlbum(key) { sameAlbumHoldKey = key || ''; sameAlbumHoldUntil = key ? performance.now() + 2500 : 0; }
  function albumKeyForRemote(raw, metaHint) {
    const rawS = String(raw || '');
    const orig = getOriginalUrl(rawS);
    const am = archiveMetaFor(rawS) || archiveMetaFor(orig) || null;
    const m = metaHint || {};
    const id = m.identifier || m.albumId || (am && (am.identifier || am.albumId)) || archiveIdFromUrl(orig) || archiveIdFromUrl(rawS) || '';
    if (id) return 'ia:' + String(id).trim().toLowerCase();
    // no identifier: fall back to the same album name + cover art
    const album = normAlbumName(m.album || (am && am.album) || '');
    const cover = String(m.coverUrl || (am && am.coverUrl) || '').trim();
    return (album || cover) ? ('ia-album:' + album + '|' + cover) : '';
  }
  function albumKeyForCurrentTrack(t) {
    if (!t) return '';
    const raw = String(t.absolutePath || t.path || t.handle || '');
    const orig = getOriginalUrl(raw);
    if (isRemotePath(raw) || isRemotePath(orig)) {
      const k = albumKeyForRemote(raw, null);
      if (k) return k;
    }
    const alb = normAlbumName(t.album);
    if (alb) return 'local:' + alb;
    const dir = normAlbumName(parentFolder(raw));
    return dir ? 'local-dir:' + dir : '';
  }
  function albumKeyForItem(item) {
    if (!item) return '';
    if (item.local) {
      const alb = normAlbumName(item.album);
      if (alb) return 'local:' + alb;
      const dir = normAlbumName(parentFolder(String(item.local).replace(/\|subsong:\d+$/, '')));
      return dir ? 'local-dir:' + dir : '';
    }
    const k = albumKeyForRemote(item.url, item);
    if (k) return k;
    const alb = normAlbumName(item.album);
    return alb ? 'local:' + alb : '';
  }
  function isSameAlbumTarget(key) {
    return !!(key && mountedAlbumKey && track && state !== 'stopped' && key === mountedAlbumKey);
  }
  // → { idx0, total } of the current track inside its album, or null when unknown
  function albumTrackPos() {
    try {
      if (typeof activeArchiveQueue !== 'undefined' && activeArchiveQueue && activeArchiveQueue.items && activeArchiveQueue.items.length
          && typeof aqQueueActiveForCurrent === 'function' && aqQueueActiveForCurrent()) {
        return { idx0: Math.max(0, activeArchiveQueue.index | 0), total: activeArchiveQueue.items.length };
      }
    } catch (e) {}
    if (!track) return null;
    const tn = parseInt(track.trackNumber, 10), tt = parseInt(track.totalTracks, 10);
    if (tn >= 1 && tt >= 1 && tn <= tt) return { idx0: tn - 1, total: tt };
    try {
      if (typeof pl !== 'undefined' && pl.rows && pl.rows.length > 1) {
        const alb = normAlbumName(track.album);
        if (!alb) return null;
        const cur = bufNormSafe(track.absolutePath || track.path || '');
        const same = [];
        let idx0 = -1;
        for (const r of pl.rows) {
          if (normAlbumName(r.album) !== alb) continue;
          const rp = bufNormSafe(r.absolutePath || r.path || '');
          if (idx0 < 0 && (rp === cur || (typeof rowGuid === 'function' && rowGuid(r) === pl.playingGuid && r.index === pl.playingIndex))) idx0 = same.length;
          same.push(r);
        }
        if (same.length > 1 && idx0 >= 0) return { idx0, total: same.length };
      }
    } catch (e) {}
    return null;
  }
  function bufNormSafe(p) { try { return bufNormPath(p); } catch (e) { return String(p || ''); } }
  function albumArmFrac(progress) {
    const tp = Math.max(0, Math.min(1, progress || 0));
    const ap = albumTrackPos();
    if (!ap || ap.total <= 1) return tp;
    return Math.max(0, Math.min(1, (ap.idx0 + tp) / ap.total));
  }
  function setArmTransform(ang) {
    const last = armGroupEl._armA;
    if (last !== undefined && Math.abs(ang - last) < 0.02) return;
    const t = 'rotate(' + ang.toFixed(2) + 'deg)';
    armGroupEl._armA = ang;
    if (armGroupEl._armT === t) return;
    armGroupEl._armT = t;
    armGroupEl.style.transform = t;
  }
  function tonearmStep(dt, progress) {
    if (swapCtl.armHold) {   // disc swap in progress: arm stays parked off the disc
      setArmTransform(armAngle);
      return;
    }
    let target = ARM_PARK;
    if (state === 'playing') target = ARM_OUTER + albumArmFrac(progress) * (ARM_INNER - ARM_OUTER);
    const tau = state === 'playing' ? 0.32 : 0.34;
    armAngle += (target - armAngle) * (1 - Math.exp(-dt / tau));
    if (state !== 'playing' && Math.abs(target - armAngle) < 0.1) armAngle = target;
    setArmTransform(armAngle);
  }

  // ---------- lyrics (local tags/.lrc + automatic online LRCLIB fallback) ----------
  let lyricsKey = '';
  let lyricsLines = [];     // [{ time, text, el }] when synced
  let lyricsSynced = false;
  let activeLyricIdx = -1;
  let currentLyricsRaw = null; // { path, lyrics, synced, source }
  const lyricsCache = new Map();

  function parseLrc(raw) {
    const out = [];
    const lines = String(raw || '').split(/\r?\n/);
    const tagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    for (const line of lines) {
      let m;
      const times = [];
      tagRe.lastIndex = 0;
      while ((m = tagRe.exec(line)) !== null) {
        const min = parseInt(m[1], 10);
        const sec = parseInt(m[2], 10);
        const fracStr = m[3] || '0';
        const frac = parseInt(fracStr, 10) / Math.pow(10, fracStr.length);
        times.push(min * 60 + sec + frac);
      }
      if (!times.length) continue;
      const text = line.replace(tagRe, '').trim();
      if (!text) continue;
      for (const t of times) out.push({ time: t, text });
    }
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  function cleanTitle(t) {
    return String(t || '')
      .replace(/^\s*\d{1,3}\s*[.\-_)]\s*/, '')      // leading "01. " or "08 - "
      .replace(/\s*[(\[](?:feat\.?|ft\.?|live|remaster|bonus|version|acoustic|b)[^)\]]*[)\]]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function renderLyricsEmpty(msg, sub) {
    lyricsScroll.innerHTML = '';
    lyricsFoot.classList.remove('show');
    saveLyricsBtn.classList.remove('show');
    const d = document.createElement('div');
    d.className = 'lyric-empty';
    d.textContent = msg;
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      d.appendChild(s);
    }
    lyricsScroll.appendChild(d);
  }

  function renderLyrics(data) {
    lyricsLines = [];
    lyricsSynced = false;
    activeLyricIdx = -1;
    currentLyricsRaw = null;
    if (!data || !data.available || !data.lyrics) {
      lyricsBtn.classList.remove('has-lyrics');
      renderLyricsEmpty(T('lyrics.empty'), T('lyrics.emptySub'));
      return;
    }
    currentLyricsRaw = data;
    lyricsBtn.classList.add('has-lyrics');
    const parsed = data.synced ? parseLrc(data.lyrics) : [];
    lyricsScroll.innerHTML = '';
    if (parsed.length > 0) {
      lyricsSynced = true;
      lyricsLines = parsed;
      parsed.forEach((item) => {
        const el = document.createElement('div');
        el.className = 'lyric-line synced';
        el.textContent = item.text;
        el.addEventListener('click', () => commitSeek(item.time));
        lyricsScroll.appendChild(el);
        item.el = el;
      });
    } else {
      const el = document.createElement('div');
      el.className = 'lyric-plain';
      el.textContent = data.lyrics.trim();
      lyricsScroll.appendChild(el);
    }
    lyricsScroll.scrollTop = 0;

    // Footer source label + Save .lrc button when fetched online
    const isOnline = data.source === 'lrclib';
    lyricsSrc.textContent = isOnline
      ? (lyricsSynced ? T('lyrics.srcSynced') : T('lyrics.srcPlain'))
      : (data.source === 'file' ? T('lyrics.srcFile') : T('lyrics.srcTag'));
    lyricsFoot.classList.add('show');
    if (isOnline && data.path) {
      saveLyricsBtn.textContent = lyricsSynced ? T('lyrics.saveLrc') : T('lyrics.saveTxt');
      saveLyricsBtn.disabled = false;
      saveLyricsBtn.classList.add('show');
    } else {
      saveLyricsBtn.classList.remove('show');
    }
  }

  saveLyricsBtn.addEventListener('click', async () => {
    if (!currentLyricsRaw || !currentLyricsRaw.path || !currentLyricsRaw.lyrics) return;
    saveLyricsBtn.disabled = true;
    saveLyricsBtn.textContent = T('lyrics.saving');
    const r = await call('lyrics.save', {
      path: currentLyricsRaw.path,
      lyrics: currentLyricsRaw.lyrics,
      target: 'file',
      format: currentLyricsRaw.synced ? 'lrc' : 'txt',
    });
    if (r) {
      saveLyricsBtn.textContent = T('lyrics.saved');
      currentLyricsRaw.source = 'file';
      lyricsSrc.textContent = T('lyrics.savedFile');
      setTimeout(() => saveLyricsBtn.classList.remove('show'), 1400);
    } else {
      saveLyricsBtn.textContent = T('lyrics.saveErr');
      saveLyricsBtn.disabled = false;
    }
  });

  async function httpJson(url) {
    const r = await call('http.get', {
      url,
      async: false,
      headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)' },
    });
    if (!r || r.status !== 200 || !r.body) return null;
    try { return JSON.parse(r.body); } catch (e) { return null; }
  }

  function pickBestLrc(list, dur) {
    if (!Array.isArray(list) || !list.length) return null;
    const valid = list.filter((x) => x && !x.instrumental && (x.syncedLyrics || x.plainLyrics));
    if (!valid.length) return null;
    valid.sort((a, b) => {
      const sa = a.syncedLyrics ? 0 : 1, sb = b.syncedLyrics ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const da = Math.abs((parseFloat(a.duration) || 0) - (dur || 0));
      const db = Math.abs((parseFloat(b.duration) || 0) - (dur || 0));
      return da - db;
    });
    const best = valid[0];
    if (best.syncedLyrics) return { available: true, source: 'lrclib', synced: true, lyrics: best.syncedLyrics };
    if (best.plainLyrics) return { available: true, source: 'lrclib', synced: false, lyrics: best.plainLyrics };
    return null;
  }

  async function fetchOnlineLyrics(path, title, artist, dur) {
    const rawTitle = (title || '').trim();
    const rawArtist = (artist || '').trim();
    let t = cleanTitle(rawTitle);
    let a = rawArtist;
    // Handle filenames/titles shaped like "Quang Dũng - Cô Đơn"
    if (t.includes(' - ')) {
      const parts = t.split(' - ');
      if (!a) a = parts[0].trim();
      t = parts.slice(1).join(' - ').trim();
    }
    if (!t) return null;

    // 1. Exact LRCLIB /api/get when we have artist + duration
    if (a && dur > 0) {
      const u1 = 'https://lrclib.net/api/get?track_name=' + encodeURIComponent(t)
        + '&artist_name=' + encodeURIComponent(a)
        + '&duration=' + Math.round(dur);
      const exact = await httpJson(u1);
      if (exact && !exact.instrumental && (exact.syncedLyrics || exact.plainLyrics)) {
        return {
          available: true, path, source: 'lrclib',
          synced: !!exact.syncedLyrics,
          lyrics: exact.syncedLyrics || exact.plainLyrics,
        };
      }
    }

    // 2. LRCLIB /api/search with track_name + artist_name
    const u2 = 'https://lrclib.net/api/search?track_name=' + encodeURIComponent(t)
      + (a ? '&artist_name=' + encodeURIComponent(a) : '');
    const list2 = await httpJson(u2);
    const hit2 = pickBestLrc(list2, dur);
    if (hit2) { hit2.path = path; return hit2; }

    // 3. Broader free-text /api/search?q=
    const q = (t + (a ? ' ' + a : '')).trim();
    const list3 = await httpJson('https://lrclib.net/api/search?q=' + encodeURIComponent(q));
    const hit3 = pickBestLrc(list3, dur);
    if (hit3) { hit3.path = path; return hit3; }

    return null;
  }

  async function refreshLyrics(force) {
    if (state === 'stopped' || !track) {
      lyricsKey = '';
      lyricsBtn.classList.remove('has-lyrics');
      renderLyricsEmpty(T('lyrics.notPlaying'), '');
      return;
    }
    const p = track.path || track.handle || '';
    const key = p + '|' + (track.subsong || 0);
    if (!force && key === lyricsKey) return;
    lyricsKey = key;

    if (!force && lyricsCache.has(key)) {
      renderLyrics(lyricsCache.get(key));
      return;
    }

    lyricsBtn.classList.remove('has-lyrics');
    renderLyricsEmpty(T('lyrics.searching'), '');

    // 1. Check local embedded tags and .lrc / .txt sidecar files first
    const local = await call('lyrics.get', p ? { path: p } : {});
    if (key !== lyricsKey) return;
    if (local && local.available && local.lyrics) {
      lyricsCache.set(key, local);
      renderLyrics(local);
      return;
    }

    // 2. Fallback to online LRCLIB
    const [tTitle, tArtist, tAlbumArtist] = await Promise.all([
      tf('[%title%]'), tf('[%artist%]'), tf('[%album artist%]'),
    ]);
    if (key !== lyricsKey) return;
    let lyTitle = decodeDisplayText(tTitle || (track && track.title) || '');
    let lyArtist = decodeDisplayText(tArtist || tAlbumArtist || (track && track.artist) || '');
    const lyD = iaDisplayFor(p, lyTitle, lyArtist, '');
    if (lyD) { lyTitle = lyD.title || lyTitle; lyArtist = lyArtist || lyD.artist; }
    const online = await fetchOnlineLyrics(
      p,
      lyTitle,
      lyArtist,
      (track && track.duration) || time.dur || 0
    );
    if (key !== lyricsKey) return;
    const finalRes = online || { available: false, path: p };
    lyricsCache.set(key, finalRes);
    renderLyrics(finalRes);
  }

  function updateLyricsSync(pos) {
    if (!lyricsSynced || !lyricsLines.length) return;
    let idx = -1;
    for (let i = 0; i < lyricsLines.length; i++) {
      if (pos + 0.15 >= lyricsLines[i].time) idx = i;
      else break;
    }
    if (idx === activeLyricIdx) return;
    activeLyricIdx = idx;
    for (let i = 0; i < lyricsLines.length; i++) {
      const el = lyricsLines[i].el;
      el.classList.toggle('active', i === idx);
      el.classList.toggle('past', i < idx);
    }
    if (lyricsOpen && idx >= 0 && lyricsLines[idx].el) {
      const el = lyricsLines[idx].el;
      const targetTop = el.offsetTop - lyricsScroll.clientHeight * 0.42 + el.clientHeight * 0.5;
      lyricsScroll.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }

  function setLyricsOpen(open) {
    lyricsOpen = !!open;
    lyricsBtn.classList.toggle('active', lyricsOpen);
    lyricsOverlay.classList.toggle('open', lyricsOpen);
    discWrap.classList.toggle('dimmed', lyricsOpen);
    coverWrap.classList.toggle('dimmed', lyricsOpen);
    if (lyricsOpen && lyricsSynced && activeLyricIdx >= 0 && lyricsLines[activeLyricIdx].el) {
      const el = lyricsLines[activeLyricIdx].el;
      const targetTop = el.offsetTop - lyricsScroll.clientHeight * 0.42 + el.clientHeight * 0.5;
      lyricsScroll.scrollTop = Math.max(0, targetTop);
    }
    syncArtModeUI();
    layout();
  }
  lyricsBtn.addEventListener('click', () => setLyricsOpen(true));

  // ---------- layout ----------
  // ---------- unified 2-column layout geometry ----------
  const appEl = $('app'), sideEl = $('side'), stageEl = $('stage'), splitterEl = $('splitter');
  const MARGIN = 14, GAP = 12;
  let sideW = 0;
  try { sideW = parseInt(localStorage.getItem('amv.sideW') || '0', 10) || 0; } catch (e) { sideW = 0; }
  function sideBounds() {
    const avail = Math.max(400, window.innerWidth - MARGIN * 2 - GAP);
    const maxW = Math.max(240, Math.min(460, avail - 360));
    const minW = Math.min(280, maxW);
    return { minW, maxW };
  }
  function computeSideW() {
    const avail = Math.max(400, window.innerWidth - MARGIN * 2 - GAP);
    const b = sideBounds();
    const want = sideW > 0 ? sideW : Math.round(avail * 0.38);
    return Math.round(Math.max(b.minW, Math.min(b.maxW, want)));
  }
  // Stage rectangle (right column) in window coordinates
  const stageRect = { left: 0, top: 0, w: 0, h: 0 };

  let W = 0, H = 0, dpr = 1;
  const vu = [
    { canvas: $('vuL'), label: 'L', value: -24, peak: false, peakHold: 0, w: 0, h: 0, staticCv: null },
    { canvas: $('vuR'), label: 'R', value: -24, peak: false, peakHold: 0, w: 0, h: 0, staticCv: null },
  ];
  function uiScale() { return Math.max(0.72, Math.min(1.12, (W || 740) / 740)); }
  function codecBadgeLabel(codec) {
    const s = String(codec || '').trim().toUpperCase();
    if (!s) return '';
    if (/\bISO\b/.test(s)) return 'ISO';
    if (/\bDSDIFF\b|^DFF\b/.test(s)) return 'DFF';
    if (/^DSF\b/.test(s)) return 'DSF';
    if (/^(?:DSD\d*|SACD)\b/.test(s)) return 'DSD';
    return s;
  }
  function setBadgeFonts() {
    const s = Math.min(1.08, uiScale() + 0.04);
    let lossless = false;
    for (const b of badgesEl.children) {
      b.style.fontSize = (Math.round(10.5 * s * 10) / 10) + 'px';
      b.style.height = ''; b.style.lineHeight = ''; b.style.padding = '';
      if (/^(FLAC|ALAC|WAV|WAVE|APE|AIFF?|AIFC|WV|SHN|TTA|DSF|DFF|DSD|ISO)$/i.test((b.textContent || '').trim())) lossless = true;
    }
    badgesEl.classList.toggle('ll', lossless);
  }
  let infoCardH = 0;
  function layout() {
    const sw = computeSideW();
    sideEl.style.width = sw + 'px';
    W = stageEl.clientWidth; H = stageEl.clientHeight; dpr = window.devicePixelRatio || 1;
    stageRect.left = stageEl.offsetLeft; stageRect.top = stageEl.offsetTop; stageRect.w = W; stageRect.h = H;

    const narrow = W < 520;
    const volTrackEl = $('volTrack');
    volTrackEl.style.width = (narrow ? 64 : 96) + 'px';

    const cardW = Math.min(760, Math.max(200, W - 8));
    infoEl.style.width = cardW + 'px';
    const s = uiScale();
    titleEl.style.fontSize = Math.round(20 * s) + 'px';
    titleEl.style.lineHeight = Math.round(27 * s) + 'px';
    subEl.style.fontSize = Math.round(13.5 * s) + 'px';
    subEl.style.lineHeight = Math.round(19 * s) + 'px';
    setBadgeFonts();
    infoCardH = infoEl.offsetHeight || Math.round(250 * s);

    // Leave a bottom-right strip clear for the fixed language toggle pill on narrower stages.
    const bottomPad = W < 860 ? 24 : 2;
    const infoTop = H - bottomPad - infoCardH;
    stageHeaderBottom = modeSwitchEl.offsetHeight || 34;
    const cdTop = stageHeaderBottom + 12;
    const cdBottom = infoTop - 12;
    const cdArea = Math.max(80, cdBottom - cdTop);
    // Room for two VU meters is reserved from the disc size; 0.66 keeps the tonearm inside the stage.
    const VU_MIN = 96, VU_GAP = 12;
    const hasVuRoom = H >= 680 && cardW >= 2 * (VU_MIN + VU_GAP) + 280;
    const D = Math.max(80, Math.min(Math.round(W * 0.66), cdArea, hasVuRoom ? cardW - 2 * (VU_MIN + VU_GAP) : cdArea));
    const cx = Math.round(W / 2);
    const cy = cdTop + Math.round(cdArea / 2);

    const discLeft = cx - D / 2, discTop = cy - D / 2;
    discWrap.style.left = discLeft + 'px';
    discWrap.style.top = discTop + 'px';
    discWrap.style.width = D + 'px';
    discWrap.style.height = D + 'px';
    fallbackEl.firstChild.style.fontSize = Math.round(D * 0.22) + 'px';

    // Position tonearm SVG cleanly at upper-right of disc (sibling of #discWrap in #stage).
    // viewBox is "-80 0 240 280": L=80 extra width on the left keeps the swung-in headshell unclipped;
    // subtract L*scale from left so the pivot (116,48) stays at the exact same screen position.
    const armH = Math.round(D * 0.86);
    const armScale = armH / 280;
    const armLeft = Math.round(D * 0.72);
    const armTop = Math.round(-D * 0.03);
    tonearmEl.style.width = (240 * armScale) + 'px';
    tonearmEl.style.height = armH + 'px';
    tonearmEl.style.left = (discLeft + armLeft - 80 * armScale) + 'px';
    tonearmEl.style.top = (discTop + armTop) + 'px';
    tonearmEl.style.transformOrigin = ((D / 2 - armLeft + 80 * armScale) + 'px ' + (D / 2 - armTop) + 'px');

    const cardLeft = Math.round((W - cardW) / 2);
    lyricsOverlay.style.left = cardLeft + 'px';
    lyricsOverlay.style.right = cardLeft + 'px';
    lyricsOverlay.style.top = cdTop + 'px';
    lyricsOverlay.style.height = cdArea + 'px';

    const C = Math.max(40, Math.min(cdArea - 8, Math.round(W * 0.78), W - 16));
    coverWrap.style.left = Math.round((W - C) / 2) + 'px';
    coverWrap.style.top = Math.round(cdTop + (cdArea - C) / 2) + 'px';
    coverWrap.style.width = C + 'px';
    coverWrap.style.height = C + 'px';
    coverFallbackEl.firstChild.style.fontSize = Math.round(C * 0.24) + 'px';

    infoEl.style.top = infoTop + 'px';
    stateEl.style.left = cardLeft + 'px';
    stateEl.style.top = (infoTop - 16) + 'px'; stateEl.style.fontSize = '10.5px';

    // Two VU meters flank the disc, outer edges on the card edges; hidden on lyrics, short or narrow stages.
    const vuSide = Math.min(180, Math.floor((cardW - D) / 2) - VU_GAP);
    const showVu = hasVuRoom && !lyricsOpen && vuSide >= VU_MIN;
    const vuW = Math.max(VU_MIN, vuSide), vuH = Math.round(vuW / 1.68);
    vusEl.style.display = showVu ? 'flex' : 'none';
    vusEl.style.left = cardLeft + 'px';
    vusEl.style.width = cardW + 'px';
    vusEl.style.top = Math.round(cy + D / 2 - vuH) + 'px';
    if (outDevMenu.classList.contains('open')) positionOutDevMenu();
    for (const m of vu) {
      m.canvas.style.width = vuW + 'px'; m.canvas.style.height = vuH + 'px';
      m.canvas.width = Math.round(vuW * dpr); m.canvas.height = Math.round(vuH * dpr);
      m.w = vuW; m.h = vuH;
      m.staticCv = null; m._vuKey = '';
    }
    drawVUs();
    if (typeof miniPlace === 'function') miniPlace();
    if (typeof onPlaylistLayout === 'function') onPlaylistLayout();
    if (typeof wakeFrame === 'function') wakeFrame();
  }
  window.addEventListener('resize', layout);

  // Splitter: drag to resize the playlist column (remembered)
  let splitDrag = null;
  splitterEl.addEventListener('pointerdown', (ev) => {
    splitDrag = { x: ev.clientX, w: sideEl.getBoundingClientRect().width };
    splitterEl.classList.add('drag');
    try { splitterEl.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });
  splitterEl.addEventListener('pointermove', (ev) => {
    if (!splitDrag) return;
    const b = sideBounds();
    sideW = Math.round(Math.max(b.minW, Math.min(b.maxW, splitDrag.w + ev.clientX - splitDrag.x)));
    layout();
  });
  function endSplit() {
    if (!splitDrag) return;
    splitDrag = null;
    splitterEl.classList.remove('drag');
    try { localStorage.setItem('amv.sideW', String(sideW)); } catch (e) {}
  }
  splitterEl.addEventListener('pointerup', endSplit);
  splitterEl.addEventListener('pointercancel', endSplit);
  splitterEl.addEventListener('dblclick', () => { sideW = 0; try { localStorage.removeItem('amv.sideW'); } catch (e) {} layout(); });

  // ---------- track info ----------
  function khz(hz) {
    const n = parseInt(hz, 10);
    if (!n) return '';
    return (Math.round(n / 100) / 10) + ' kHz';
  }
  function badge(text, hot) {
    if (!text) return;
    const b = document.createElement('span');
    b.className = 'badge' + (hot ? ' hot' : '');
    b.textContent = text;
    badgesEl.appendChild(b);
  }
  let infoSeq = 0;
  async function refreshInfo() {
    const seq = ++infoSeq;
    if (state === 'stopped' && typeof lsRestoredShowing === 'function' && lsRestoredShowing()) { lsRenderRestoredCard(); return; }
    if (state === 'stopped') {
      subEl.classList.remove('iaLink'); subEl.removeAttribute('title');
      titleEl.textContent = T('player.notPlaying');
      titleEl.style.color = '#aaaab2';
      subEl.textContent = '';
      badgesEl.innerHTML = '';
      stateEl.textContent = '';
      return;
    }
    titleEl.style.color = '#f5f5f7';
    const vals = await Promise.all([
      tf('[%title%]'), tf('[%artist%]'), tf('[%album artist%]'), tf('[$directory(%path%,1)]'), tf('[%album%]'), tf('[%date%]'),
      tf('[%codec%]'), tf('[%bitrate%]'), tf('[%samplerate%]'), tf('[%bitspersample%]'),
    ]);
    if (seq !== infoSeq || state === 'stopped') return;
    let [title, artist, albumArtist, folder, album, date, codec, bitrate, sr, bits] = vals;
    title = decodeDisplayText(title);
    artist = decodeDisplayText(artist);
    albumArtist = decodeDisplayText(albumArtist);
    folder = decodeDisplayText(folder);
    album = decodeDisplayText(album);
    date = decodeDisplayText(date);
    const curPath = track ? (track.path || track.handle || '') : '';
    const trackTitle = decodeDisplayText((track && track.title) || '');
    const iaD = iaDisplayFor(curPath, title || trackTitle, artist || albumArtist, album);
    if (iaD) {
      title = iaD.title;
      if (!artist && !albumArtist) artist = iaD.artist;
      album = iaD.album;
      if (!date) date = iaD.year;
      folder = '';
    }
    titleEl.textContent = title || trackTitle || '';
    const who = artist || albumArtist || folder;
    const alb = album ? album + (date ? ' (' + date + ')' : '') : '';
    subEl.textContent = who + (who && alb ? '  —  ' : '') + alb;
    stateEl.textContent = '';
    badgesEl.innerHTML = '';
    if (iaD) badge(iaD.source === 'youtube' ? 'YOUTUBE MUSIC' : 'ARCHIVE.ORG');
    badge(codecBadgeLabel(codec));
    if (bitrate) badge(bitrate + ' kbps', true);
    badge(khz(sr));
    if (bits) badge(bits + '-bit');
    setBadgeFonts();
    if (typeof updateArchiveLinkUI === 'function') updateArchiveLinkUI();
    if (typeof updateBufBadge === 'function') updateBufBadge();
    if (typeof paintUpgBadge === 'function') paintUpgBadge();
  }

  // ---------- artwork + dynamic album-color ambient palette ----------
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      Math.round(hue2rgb(p, q, h) * 255),
      Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    ];
  }
  // ---------- radial background reveal: the new CD's ambient colour expands from the disc centre ----------
  const bgLayerEl = $('bgLayer');
  const BG_DEFAULT = { src: '', visible: false, c: ['42, 34, 54', '24, 30, 44', '68, 28, 42'] };
  const bgState = { cur: { src: '', visible: false, c: BG_DEFAULT.c.slice() }, pending: null, hold: false, layers: [], seq: 0, inited: false };
  function bgSame(a, b) { return !!a && !!b && a.src === b.src && a.visible === b.visible && a.c.join('|') === b.c.join('|'); }
  function bgPaint(layer, img, st) {
    layer.style.setProperty('--bgc1', st.c[0]); layer.style.setProperty('--bgc2', st.c[1]); layer.style.setProperty('--bgc3', st.c[2]);
    const npShell = document.getElementById('npShell');
    if (npShell) { npShell.style.setProperty('--bgc1', st.c[0]); npShell.style.setProperty('--bgc2', st.c[1]); npShell.style.setProperty('--bgc3', st.c[2]); }
    if (st.src) { if (img.getAttribute('src') !== st.src) img.src = st.src; } else img.removeAttribute('src');
    img.classList.toggle('visible', !!st.visible);
  }
  function artTargetRect() {
    const el = (artMode === 'cover' && coverWrap) ? coverWrap : discWrap;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
    return discWrap.getBoundingClientRect();
  }
  function bgCentre() {
    const r = artTargetRect();
    if (r.width > 0) return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    return { cx: window.innerWidth / 2, cy: window.innerHeight / 2 };
  }
  function bgClearLayers() {
    for (const L of bgState.layers) { clearTimeout(L.timer); L.el.remove(); }
    bgState.layers = [];
  }
  function bgRevealTo(next) {
    const top = bgState.layers.length ? bgState.layers[bgState.layers.length - 1].st : bgState.cur;
    if (bgSame(top, next)) return;
    if (!bgState.inited) {   // very first paint: nothing to reveal over
      bgState.inited = true;
      bgState.cur = next; bgPaint(bgLayerEl, bgArtEl, next);
      return;
    }
    const el = document.createElement('div');
    el.className = 'bgReveal'; el.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img'); img.alt = ''; img.className = 'rvArt';
    const mesh = document.createElement('div'); mesh.className = 'rvMesh';
    el.appendChild(img); el.appendChild(mesh);
    bgPaint(el, img, next);
    // The disc is only on screen in the Now Playing stage; elsewhere a hard-edged circle reads as a popup.
    const radial = shellIsStage();
    let cx = 0, cy = 0, maxR = 0;
    if (radial) {
      ({ cx, cy } = bgCentre());
      const vw = window.innerWidth, vh = window.innerHeight;
      maxR = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy)) + 40;
      el.style.clipPath = 'circle(0px at ' + cx.toFixed(1) + 'px ' + cy.toFixed(1) + 'px)';
    } else el.style.opacity = '0';
    // stack: base, older overlays, newest on top
    let anchor = bgLayerEl;
    for (const L of bgState.layers) anchor = L.el;
    anchor.parentNode.insertBefore(el, anchor.nextSibling);
    const L = { el, st: next, timer: 0 };
    bgState.layers.push(L);
    void el.offsetWidth;
    const prop = radial ? 'clip-path' : 'opacity';
    el.style.transition = radial ? 'clip-path 500ms cubic-bezier(0.22, 1, 0.36, 1)' : 'opacity 500ms ease-out';
    requestAnimationFrame(() => {
      if (radial) el.style.clipPath = 'circle(' + maxR.toFixed(1) + 'px at ' + cx.toFixed(1) + 'px ' + cy.toFixed(1) + 'px)';
      else el.style.opacity = '1';
    });
    const finish = () => {
      if (!bgState.layers.includes(L)) return;
      if (bgState.layers[bgState.layers.length - 1] !== L) return;   // superseded by a newer reveal on top
      bgState.cur = L.st;
      bgPaint(bgLayerEl, bgArtEl, bgState.cur);
      bgClearLayers();
    };
    el.addEventListener('transitionend', (e) => { if (e.propertyName === prop) finish(); });
    L.timer = setTimeout(finish, 650);
  }
  function bgRequest(next) {
    next = { src: next.src || '', visible: !!next.visible && !!next.src, c: next.c.slice() };
    if (bgState.hold) { bgState.pending = next; return; }
    bgRevealTo(next);
  }
  function bgHoldStart() { bgState.hold = true; bgState.pending = null; }
  function bgHoldRelease() {
    if (!bgState.hold) return;
    bgState.hold = false;
    const p = bgState.pending; bgState.pending = null;
    if (p) bgRevealTo(p);
  }
  window.__amvBg = { state: bgState, cur: () => bgState.cur, request: bgRequest };

  // ---------- disc artwork: held back while the outgoing disc slides away during a swap ----------
  const artHold = { on: false, pending: null };
  function coverArtApply(src) {
    if (src) { coverArtEl.src = src; coverArtEl.style.display = 'block'; coverFallbackEl.style.display = 'none'; }
    else { coverArtEl.style.display = 'none'; coverArtEl.removeAttribute('src'); coverFallbackEl.style.display = 'flex'; }
  }
  function discArtApply(src) {
    if (src) { artEl.src = src; artEl.style.display = 'block'; fallbackEl.style.display = 'none'; }
    else { artEl.style.display = 'none'; fallbackEl.style.display = 'flex'; artEl.removeAttribute('src'); }
    coverArtApply(src || '');
  }
  function discArtSet(src) {
    if (artHold.on) { artHold.pending = { src: src || '' }; return; }
    discArtApply(src);
  }
  function discArtHoldStart() { artHold.on = true; artHold.pending = null; }
  function discArtHoldRelease(adoptSrc) {
    if (!artHold.on) return;
    artHold.on = false;
    const p = artHold.pending; artHold.pending = null;
    if (p) discArtApply(p.src);
    else if (adoptSrc) discArtApply(adoptSrc);
  }

  function resetPalette() {
    bgRequest({ src: '', visible: false, c: BG_DEFAULT.c.slice() });
    rootStyle.setProperty('--c1', '42, 34, 54');
    rootStyle.setProperty('--c2', '24, 30, 44');
    rootStyle.setProperty('--c3', '68, 28, 42');
    rootStyle.setProperty('--accent', '#fa465f');
    rootStyle.setProperty('--accent2', '#ff7a90');
    rootStyle.setProperty('--accent-rgb', '250, 70, 95');
  }
  function extractPalette(img) {
    try {
      const c = document.createElement('canvas');
      c.width = 24; c.height = 24;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 24, 24);
      const data = ctx.getImageData(0, 0, 24, 24).data;
      // Quantize into 12 hue buckets to find vibrant dominant album colors
      const buckets = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));
      let tr = 0, tg = 0, tb = 0, tw = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const [h, s, l] = rgbToHsl(r, g, b);
        if (l < 0.06 || l > 0.94) continue;
        const w = 0.25 + s * 2.2 * (1 - Math.abs(l - 0.5));
        const bi = Math.floor(h * 12) % 12;
        buckets[bi].r += r * w; buckets[bi].g += g * w; buckets[bi].b += b * w; buckets[bi].w += w;
        tr += r; tg += g; tb += b; tw += 1;
      }
      buckets.sort((a, b) => b.w - a.w);
      const pick = (idx, fallback) => {
        const bk = buckets[idx];
        if (!bk || bk.w <= 0.1) return fallback;
        const [h, s, l] = rgbToHsl(bk.r / bk.w, bk.g / bk.w, bk.b / bk.w);
        return hslToRgb(h, Math.min(0.88, Math.max(0.28, s * 1.15)), Math.min(0.46, Math.max(0.18, l * 0.82)));
      };
      const avg = tw ? [Math.round(tr / tw), Math.round(tg / tw), Math.round(tb / tw)] : [42, 34, 54];
      const c1 = pick(0, avg);
      const c2 = pick(1, c1);
      const c3 = pick(2, c2);
      rootStyle.setProperty('--c1', c1.join(', '));
      rootStyle.setProperty('--c2', c2.join(', '));
      rootStyle.setProperty('--c3', c3.join(', '));
      bgRequest({ src: img.src, visible: true, c: [c1.join(', '), c2.join(', '), c3.join(', ')] });

      // Luminous accent for seekbar & active lyrics
      const [ah, as] = rgbToHsl(c1[0], c1[1], c1[2]);
      const acc = hslToRgb(ah, Math.min(0.92, Math.max(0.55, as * 1.25)), 0.60);
      const acc2 = hslToRgb(ah, Math.min(0.95, Math.max(0.55, as * 1.2)), 0.74);
      rootStyle.setProperty('--accent', 'rgb(' + acc.join(',') + ')');
      rootStyle.setProperty('--accent2', 'rgb(' + acc2.join(',') + ')');
      rootStyle.setProperty('--accent-rgb', acc.join(', '));
    } catch (e) {}
  }

  function showFallback() {
    discArtSet('');
    resetPalette();
  }
  function loadArt(force) {
    if (state === 'stopped' || !track) {
      if (!force && sameAlbumHoldActive() && mountedAlbumKey === sameAlbumHoldKey) return;   // keep the current disc/ambient during a same-album switch
      if (typeof lsRestoredShowing === 'function' && lsRestoredShowing()) { lsRenderRestoredArt(restoredLastTrack); return; }
      artKey = ''; showFallback(); return;
    }
    const p = track.path || track.handle || '';
    if (!p) { showFallback(); return; }
    const key = p + '|' + (track.subsong || 0);
    if (!force && key === artKey) return;
    const curAlbumKey = albumKeyForCurrentTrack(track);
    if (!force && (isSameAlbumTarget(curAlbumKey) || (sameAlbumHoldActive() && sameAlbumHoldKey === curAlbumKey))) {
      // same album: keep the disc cover and ambient palette (no radial background wipe)
      artKey = key;
      return;
    }
    artKey = key;
    let url = '/~art/track?path=' + encodeURIComponent(p) + '&type=front&maxSize=1400';
    if (track.subsong) url += '&subsong=' + encodeURIComponent(track.subsong);
    const img = new Image();
    img.onload = () => {
      if (key !== artKey) return;
      discArtSet(img.src);
      extractPalette(img);
    };
    img.onerror = () => {
      if (key !== artKey) return;
      const ym = typeof ytMetaForPath === 'function' ? ytMetaForPath(p) : null;
      if (ym && ym.thumbnail) { iaFallbackArt(key, { coverUrl: ym.thumbnail, identifier: '' }); return; }
      const am = isRemotePath(p) ? archiveMetaFor(p) : null;
      if (am) iaFallbackArt(key, am); else showFallback();
    };
    img.src = url + (force ? '&t=' + Date.now() : '');
  }
  // Show the chosen song's cover on the disc immediately. Playback can still be opening the file.
  function previewTrackArt(t) {
    if (!t || artHold.on) return;
    const raw = String(t.absolutePath || t.path || t.local || t.handle || '');
    const p = raw.replace(/\|subsong:\d+$/i, '');
    if (!p || /^https?:\/\//i.test(p)) return;
    const sub = t.subsong || 0;
    const key = p + '|' + sub;
    if (key === artKey) return;
    const albumKey = albumKeyForCurrentTrack({ album: t.album, path: p, absolutePath: p });
    if (isSameAlbumTarget(albumKey) || (sameAlbumHoldActive() && sameAlbumHoldKey === albumKey)) return;
    artKey = key;
    let url = '/~art/track?path=' + encodeURIComponent(p) + '&type=front&maxSize=1400';
    if (sub) url += '&subsong=' + encodeURIComponent(sub);
    const img = new Image();
    img.onload = () => {
      if (key !== artKey) return;
      discArtSet(img.src);
      extractPalette(img);
    };
    img.src = url;
  }
  window.__amvPreviewTrackArt = previewTrackArt;

  async function syncAll(forceArt) {
    const st = await call('playback.getState');
    state = st && st.state ? st.state : 'stopped';
    const ct = await call('playback.getCurrentTrack');
    track = ct && ct.found && ct.track ? ct.track : null;
    if (!track) state = 'stopped';
    if (track && typeof track.duration === 'number' && track.duration > 0) time.dur = track.duration;
    iaCapturePlaybackTag(track);
    refreshInfo();
    loadArt(forceArt);
    if (track && state !== 'stopped') {
      mountedAlbumKey = albumKeyForCurrentTrack(track);
      if (sameAlbumHoldKey === mountedAlbumKey) { sameAlbumHoldKey = ''; sameAlbumHoldUntil = 0; }
    }
    else if (!(sameAlbumHoldActive() && mountedAlbumKey === sameAlbumHoldKey)) mountedAlbumKey = '';
    refreshLyrics(forceArt);
    syncPosition();
    ensureStream();
    renderTransport();
    syncPlayingLocation(true);
    updateIaPlayingMarks();
    updateIaFavMarks();
    if (typeof dcUpdatePlayingMarks === 'function') dcUpdatePlayingMarks();
    updateCardActs();
    if (favMode) renderFavList();
    layout();
    window.__amvLive = { state, track };
    if (window.__amvBus) window.__amvBus.emit('np:synced');
    wakeFrame();
  }

  on('playback:trackChanged', (t) => {
    // a foreign track change while the turntable swap is running (and before we start the new track) aborts it cleanly
    try { if (typeof swapCtl !== 'undefined' && swapCtl.active && typeof swapAbort === 'function') { swapAbort(); if (mini.state === 'swapping' || mini.state === 'docking') { mini.state = 'hidden'; mini.artKey = ''; miniCdEl.classList.remove('on', 'show', 'dock', 'out', 'indet'); miniCdEl.style.transform = ''; } } } catch (e) {}
    if (typeof bufTouchCurrent === 'function') setTimeout(() => { try { bufTouchCurrent(); } catch (e) {} }, 200);
    if (typeof bufOnTrackChanged === 'function' && t && typeof t === 'object') {
      const oldP = track ? String(track.absolutePath || track.path || track.handle || '') : '';
      const newP = String(t.absolutePath || t.path || t.handle || '');
      if (oldP && newP && bufNormPath(oldP) !== bufNormPath(newP)) { try { bufOnTrackChanged(newP); } catch (e) {} }
    }
    if (typeof scheduleBufWindow === 'function') scheduleBufWindow(500);
    if (t && typeof t === 'object') track = t;
    if (typeof upgHolding === 'function' && upgHolding()) { track = t || track; iaCapturePlaybackTag(track); return; }   // quality handoff: no 0:00 flash / artwork reload
    time.pos = 0; time.at = performance.now();
    resetAutoRef();
    syncAll();
    if (!(typeof upgHolding === 'function' && upgHolding())) {
      setTimeout(() => { if (typeof amvFadeOnTrackChanged === 'function') amvFadeOnTrackChanged().catch(() => {}); }, 0);
    }
  });
  on('playback:stateChanged', () => { if (typeof upgHolding === 'function' && upgHolding()) return; syncAll(); });
  on('playback:paused', () => { if (typeof upgHolding === 'function' && upgHolding()) return; syncAll(); });
  on('playback:stopped', (e) => {
    if (e && e.reason === 'starting_another') return;
    if (typeof upgHolding === 'function' && upgHolding()) return;   // quality handoff in progress
    if (e && e.reason === 'eof' && !(window.__amvUserQueue && window.__amvUserQueue.count() > 0) && typeof aqQueueActiveForCurrent === 'function' && activeArchiveQueue && activeArchiveQueue.index < activeArchiveQueue.items.length - 1 && aqQueueActiveForCurrent(true)) {
      const qi = activeArchiveQueue.index;
      setTimeout(() => { if (activeArchiveQueue && activeArchiveQueue.index === qi && state === 'stopped') aqStep(1); }, 50);
    }
    syncAll();
  });
  on('playback:starting', () => { if (typeof upgHolding === 'function' && upgHolding()) return; syncAll(); });
  on('playback:edited', () => syncAll(true));

  // ---------- rotation (requestAnimationFrame, display refresh rate / 60 fps) ----------
  const SPIN_DEG_PER_S = 36;
  let angle = 0, spin = 0, lastFrame = performance.now();
  function spinStep(dt) {
    const want = (state === 'playing' && !swapCtl.spinHold) ? SPIN_DEG_PER_S : 0;
    const tau = want > spin ? 0.45 : 0.9;
    spin += (want - spin) * (1 - Math.exp(-dt / tau));
    if (want === 0 && spin < 2) spin = 0;
    if (spin > 0) {
      angle = (angle + spin * dt) % 360;
      const t = 'rotate(' + angle.toFixed(3) + 'deg)';
      const target = artEl.style.display === 'none' ? fallbackEl : artEl;
      if (target._spinT !== t) {
        target._spinT = t;
        target.style.transform = t;
      }
    }
  }

  // ---------- live audio levels (real-time PCM stream + foobar2000 output volume) ----------
  const live = { l: -100, r: -100, pl: -100, pr: -100, at: 0, opened: false };
  const vol = { db: 0, muted: false };
  function applyVolume(v) {
    if (!v || typeof v !== 'object') return;
    vol.muted = !!(v.muted || v.isMuted);
    if (typeof v.volumeDb === 'number' && Number.isFinite(v.volumeDb)) vol.db = v.volumeDb;
  }
  async function syncVolume() {
    applyVolume(await call('playback.getVolume'));
  }
  on('playback:volumeChanged', applyVolume);

  function ensureStream() {
    if (live.opened) return;
    live.opened = true;
    call('gf/audio.openStream', { tag: 'vu', seconds: 0.25 }).catch(() => { live.opened = false; });
  }

  on('__gfstream', (msg) => {
    if (!msg || !msg.data || !msg.channels) return;
    try {
      const raw = atob(msg.data);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const samples = new Float32Array(bytes.buffer);
      const ch = Math.max(1, msg.channels | 0);
      const frames = Math.floor(samples.length / ch);
      if (frames <= 0) return;
      const sr = msg.sampleRate || 44100;
      const win = Math.min(frames, Math.max(64, Math.round(sr * 0.05)));
      const start = frames - win;
      let sl = 0, srSum = 0, pl = 0, pr = 0;
      const rightOff = ch > 1 ? 1 : 0;
      for (let i = start; i < frames; i++) {
        const l = samples[i * ch];
        const r = samples[i * ch + rightOff];
        sl += l * l;
        srSum += r * r;
        const al = l < 0 ? -l : l;
        const ar = r < 0 ? -r : r;
        if (al > pl) pl = al;
        if (ar > pr) pr = ar;
      }
      live.l = sl > 0 ? 10 * Math.log10(sl / win) : -100;
      live.r = srSum > 0 ? 10 * Math.log10(srSum / win) : -100;
      live.pl = pl > 0 ? 20 * Math.log10(pl) : -100;
      live.pr = pr > 0 ? 20 * Math.log10(pr) : -100;
      live.at = performance.now();
    } catch (e) {}
  });

  let trackAvgDb = -13;
  let vuRef = -10;
  function resetAutoRef() {
    trackAvgDb = -13;
    vuRef = -10;
  }

  function readLevels(dt) {
    if (state !== 'playing' || vol.muted) return [-100, -100, -100, -100];
    if (!live.opened) ensureStream();
    if (performance.now() - live.at > 400) return [-100, -100, -100, -100];
    const preAvg = (live.l + live.r) * 0.5;
    if (preAvg > -42) {
      const k = 1 - Math.exp(-dt / 3.5);
      trackAvgDb += (preAvg - trackAvgDb) * k;
      vuRef = Math.max(-16, Math.min(-5, trackAvgDb + 3.0));
    }
    const g = vol.db;
    return [live.l + g, live.r + g, live.pl + g, live.pr + g];
  }

  // ---------- VU meters ----------
  const VU_TICKS = [[-20,'20',0],[-10,'10',0],[-7,'7',0],[-5,'5',0],[-3,'3',0],[-2,'2',0],[-1,'1',0],[0,'0',0],[1,'1',1],[2,'2',1],[3,'3',1]];
  const VU_START = Math.PI * 1.24, VU_SPAN = Math.PI * 0.52;
  function vuAngle(db) {
    const c = Math.max(-20, Math.min(3, db));
    const norm = (Math.pow(10, c / 20) - 0.1) / (Math.pow(10, 3 / 20) - 0.1);
    return VU_START + Math.max(0, Math.min(1, norm)) * VU_SPAN;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  // Static VU artwork (glass, arc, ticks, labels) is cached once per canvas size;
  // per-frame redraws only paint the needle, peak LED and pivot.
  function paintVUStatic(m) {
    const w = m.w, h = m.h; if (w <= 0 || h <= 0) return;
    const cv = document.createElement('canvas');
    cv.width = m.canvas.width; cv.height = m.canvas.height;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();

    const pad = 4, iw = w - pad * 2, ih = h - pad * 2;
    roundRect(ctx, pad, pad, iw, ih, 14);
    ctx.save();
    ctx.clip();

    // Soft top specular glass sheen
    const sheen = ctx.createLinearGradient(0, pad, 0, pad + ih * 0.55);
    sheen.addColorStop(0, 'rgba(255,255,255,.16)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,.04)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(pad, pad, iw, ih);

    // Subtle radial bloom behind scale
    const bloom = ctx.createRadialGradient(w * 0.5, pad + ih * 0.18, 2, w * 0.5, pad + ih * 0.18, iw * 0.58);
    bloom.addColorStop(0, 'rgba(255,255,255,.12)');
    bloom.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(pad, pad, iw, ih);

    const px = w / 2, py = pad + ih + Math.round(ih * 0.28);
    const rad = Math.min(iw * 0.52, py - pad - Math.max(22, ih * 0.24));
    const a0 = vuAngle(0), aEnd = VU_START + VU_SPAN;

    // Frosted glass scale arc (-20..0 VU)
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath(); ctx.arc(px, py, rad, VU_START, a0); ctx.stroke();

    // Luminous red overload zone (0..+3 VU)
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ff4d67';
    ctx.shadowColor = 'rgba(255,77,103,.65)';
    ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(px, py, rad, a0, aEnd); ctx.stroke();
    ctx.shadowBlur = 0;

    // Ticks & numbers
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fontSz = Math.max(8, Math.round(ih * 0.088));
    ctx.font = '600 ' + fontSz + 'px -apple-system, "SF Pro Text", "Segoe UI", sans-serif';
    for (const tk of VU_TICKS) {
      const a = vuAngle(tk[0]), red = tk[2];
      const r1 = rad - 5, r2 = rad + (tk[0] === 0 ? 5.5 : 3);
      ctx.lineWidth = tk[0] === 0 ? 1.8 : 1.1;
      ctx.strokeStyle = red ? '#ff5c75' : 'rgba(255,255,255,.68)';
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * r1, py + Math.sin(a) * r1);
      ctx.lineTo(px + Math.cos(a) * r2, py + Math.sin(a) * r2);
      ctx.stroke();
      const lr = rad + Math.max(11, ih * 0.115);
      ctx.fillStyle = red ? '#ff6b81' : 'rgba(255,255,255,.82)';
      ctx.fillText(tk[1], px + Math.cos(a) * lr, py + Math.sin(a) * lr);
    }

    // Center "VU" watermark & L/R channel label
    ctx.fillStyle = 'rgba(255,255,255,.46)';
    ctx.font = '700 ' + Math.max(11, Math.round(ih * 0.13)) + 'px -apple-system, "SF Pro Display", sans-serif';
    ctx.fillText('VU', w / 2, pad + ih * 0.56);

    ctx.font = '700 ' + Math.max(10, Math.round(ih * 0.11)) + 'px -apple-system, "SF Pro Text", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,.64)';
    ctx.fillText(m.label, 12, h - 13);

    ctx.restore(); // inner clip
    ctx.restore(); // outer
    m.staticCv = cv;
  }
  function drawVU(m) {
    const w = m.w, h = m.h; if (w <= 0 || h <= 0) return;
    if (!m.staticCv || m.staticCv.width !== m.canvas.width || m.staticCv.height !== m.canvas.height) paintVUStatic(m);
    if (!m.staticCv) return;
    const ctx = m.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, m.canvas.width, m.canvas.height);
    ctx.drawImage(m.staticCv, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pad = 4, iw = w - pad * 2, ih = h - pad * 2;
    const px = w / 2, py = pad + ih + Math.round(ih * 0.28);
    const rad = Math.min(iw * 0.52, py - pad - Math.max(22, ih * 0.24));
    ctx.save();
    roundRect(ctx, pad, pad, iw, ih, 14);
    ctx.clip();

    // Glass Peak LED
    ctx.beginPath(); ctx.arc(w - 15, h - 13, 3.6, 0, Math.PI * 2);
    if (m.peak) {
      ctx.fillStyle = '#ff3b5c';
      ctx.shadowColor = '#ff3b5c';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.fill();
    }

    // Luminous Liquid-Glass Needle
    const a = vuAngle(m.value);
    const nx = px + Math.cos(a) * (rad + 2.5), ny = py + Math.sin(a) * (rad + 2.5);
    const hot = m.value > 0;

    // Soft needle shadow
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.32)';
    ctx.beginPath(); ctx.moveTo(px + 1.5, py + 2); ctx.lineTo(nx + 1.5, ny + 2); ctx.stroke();

    // Glowing needle body
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = hot ? '#ff5c75' : 'rgba(255,255,255,.95)';
    ctx.shadowColor = hot ? 'rgba(255,77,103,.85)' : 'rgba(255,255,255,.55)';
    ctx.shadowBlur = hot ? 10 : 6;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
    ctx.shadowBlur = 0;

    // Frosted chrome pivot dome
    const dome = ctx.createRadialGradient(px - 2, py - 3, 1, px, py, 7);
    dome.addColorStop(0, 'rgba(255,255,255,.85)');
    dome.addColorStop(1, 'rgba(255,255,255,.22)');
    ctx.fillStyle = dome;
    ctx.beginPath(); ctx.arc(px, py, 6, Math.PI, 0); ctx.fill();

    ctx.restore();
  }
  let vuDrawCount = 0;
  function drawVUs(force) {
    if (!shellIsStage() || vusEl.style.display === 'none') return;
    for (const m of vu) {
      const key = vuAngle(m.value).toFixed(3) + '|' + (m.peak ? 1 : 0) + '|' + (m.value > 0 ? 1 : 0);
      if (!force && m._vuKey === key && m.staticCv) continue;
      m._vuKey = key;
      drawVU(m);
      vuDrawCount++;
    }
  }

  function vuStep(dt, now) {
    const lv = readLevels(dt);
    const tg = [Math.max(-60, lv[0] - vuRef), Math.max(-60, lv[1] - vuRef)];
    const pk = [lv[2] > -1, lv[3] > -1];
    const k = Math.min(1, dt / 0.12);
    vu.forEach((m, i) => {
      m.value += (tg[i] - m.value) * k;
      if (state === 'playing' && pk[i]) { m.peak = true; m.peakHold = now + 400; }
      else if (now > m.peakHold) m.peak = false;
      if (state !== 'playing') m.peak = false;
    });
  }

  // ---------- main loop (event-driven / lifecycle gated) ----------
  let frameRaf = 0, libTimer = 0, frameDirty = true;
  let lastVuDraw = 0, frameRuns = 0;
  function shellIsStage() {
    const app = document.getElementById('app');
    return !!(app && app.classList.contains('amv-stage-mode'));
  }
  function needsFullFrame() {
    if (document.hidden || !shellIsStage()) return false;
    if (frameDirty || state === 'playing' || swapCtl.active || swapCtl.spinHold) return true;
    if (spin > 0.05) return true;
    if (artMode !== 'cover' && Math.abs(armAngle - ARM_PARK) > 0.05) return true;
    return vu.some((m) => m.peak || Math.abs(m.value + 60) > 0.05);
  }
  function libTick() {
    libTimer = 0;
    if (document.hidden || shellIsStage()) return;
    try {
      const now = performance.now();
      const tInfo = updateSeekUI(now);
      if (typeof amvFadeTickEot === 'function') amvFadeTickEot(tInfo.pos, tInfo.dur);
    } catch (e) { console.error(e); }
    if (state === 'playing' && !document.hidden && !shellIsStage()) libTimer = setTimeout(libTick, 250);
  }
  function wakeFrame() {
    frameDirty = true;
    if (document.hidden) return;
    if (!shellIsStage()) {
      if (frameRaf) { cancelAnimationFrame(frameRaf); frameRaf = 0; }
      if (libTimer) { clearTimeout(libTimer); libTimer = 0; }
      libTick();
      return;
    }
    if (libTimer) { clearTimeout(libTimer); libTimer = 0; }
    if (!frameRaf) {
      lastFrame = performance.now();
      frameRaf = requestAnimationFrame(frame);
    }
  }
  function frame(now) {
    frameRaf = 0;
    if (document.hidden) return;
    if (!shellIsStage()) { wakeFrame(); return; }
    // Cap the render loop at ~30 fps: the vinyl turns at 36 deg/s, the tonearm moves
    // ~0.12 deg/s and the VU meters already redraw at 30 fps, so 60 fps only burns GPU.
    if (!frameDirty && now - lastFrame < 30) { frameRaf = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    frameRuns++;
    try {
      swapReleaseCheck(now);
      const tInfo = updateSeekUI(now);
      if (typeof amvFadeTickEot === 'function') amvFadeTickEot(tInfo.pos, tInfo.dur);
      if (artMode !== 'cover') {
        spinStep(dt);
        tonearmStep(dt, tInfo.progress);
      }
      updateLyricsSync(tInfo.pos);
      vuStep(dt, now);
      if (frameDirty || now - lastVuDraw >= 30) {
        drawVUs(false);
        lastVuDraw = now;
      }
    } catch (e) { console.error(e); }
    frameDirty = false;
    if (needsFullFrame()) frameRaf = requestAnimationFrame(frame);
  }

  function applyDocVisibility() {
    const hidden = !!document.hidden;
    document.documentElement.classList.toggle('amv-hidden', hidden);
    if (hidden) {
      if (frameRaf) { cancelAnimationFrame(frameRaf); frameRaf = 0; }
      if (libTimer) { clearTimeout(libTimer); libTimer = 0; }
    } else {
      lastFrame = performance.now();
      lastVuDraw = 0;
      frameDirty = true;
      wakeFrame();
    }
  }
  document.addEventListener('visibilitychange', applyDocVisibility);
  window.addEventListener('amv-shell-mode', () => {
    if (libTimer) { clearTimeout(libTimer); libTimer = 0; }
    frameDirty = true;
    lastVuDraw = 0;
    wakeFrame();
  });
  window.__amvPerf = {
    frameRaf: () => frameRaf !== 0,
    libTimer: () => libTimer !== 0,
    loopActive: () => frameRaf !== 0 || libTimer !== 0,
    frameRuns: () => frameRuns,
    vuDraws: () => vuDrawCount,
    state: () => state,
    wake: wakeFrame,
  };

