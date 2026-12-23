  // Now Playing queue panel (stage left).
  (function () {
    'use strict';
    const listEl = document.getElementById('npQueueList');
    const metaEl = document.getElementById('npQMeta');
    const panel = document.getElementById('npQueuePanel');
    const toggleBtn = document.getElementById('npQueueToggle');
    const clearBtn = document.getElementById('npQueueClear');
    if (!listEl || !window.__amvNowPlaying) return;

    function T(k, v) {
      try {
        return window.__amvLang && typeof window.__amvLang.t === 'function' ? window.__amvLang.t(k, v) : k;
      } catch (e) {
        return k;
      }
    }

    function decodeDisplayText(v) {
      let s = String(v == null ? '' : v);
      if (!s || s.indexOf('%') < 0) return s;
      const decodeRun = (run) => {
        try { return decodeURIComponent(run); } catch (e) {}
        return run;
      };
      for (let pass = 0; pass < 2; pass++) {
        if (!/%[0-9A-Fa-f]{2}/.test(s)) break;
        const next = s.replace(/(?:%[0-9A-Fa-f]{2})+/g, decodeRun);
        if (next === s) break;
        s = next;
      }
      return s;
    }

    function basenameFromPath(path) {
      let s = decodeDisplayText(path).replace(/^file:\/\//i, '');
      const q = s.indexOf('?');
      if (q >= 0) s = s.slice(0, q);
      const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
      if (slash >= 0) s = s.slice(slash + 1);
      return s.replace(/\.(flac|mp3|m4a|wav|aac|ogg|opus|aiff?)$/i, '');
    }

    function isUglyPathLabel(s) {
      if (!s) return true;
      if (/^\/tmp\//i.test(s) || /^amv-do/i.test(s)) return true;
      if (/%[0-9A-Fa-f]{2}/.test(s)) return true;
      if (s.length > 48 && s.includes('...')) return true;
      return false;
    }

    function rowTitle(t) {
      const ti = decodeDisplayText(t.title || '').trim();
      if (ti && !isUglyPathLabel(ti)) return ti;
      const fromPath = basenameFromPath(t.local || t.path || t.url || '');
      if (fromPath && !isUglyPathLabel(fromPath)) return fromPath;
      return ti || fromPath || '—';
    }

    function rowArtist(t) {
      const ar = decodeDisplayText(t.artist || t.albumArtist || '').trim();
      return ar;
    }

    function fmtDur(sec) {
      const s = Math.max(0, Math.floor(sec || 0));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return m + ':' + String(r).padStart(2, '0');
    }

    function totalDur(tracks) {
      let t = 0;
      for (const x of tracks || []) t += x.duration || 0;
      return t;
    }

    function rowUrl(t) {
      return t.url || t.local || t.path || '';
    }

    function syncStatusState(url) {
      if (!url) return 'idle';
      try {
        if (window.__amvSyncStatus && typeof window.__amvSyncStatus.displayForUrl === 'function') {
          const st = window.__amvSyncStatus.displayForUrl(url);
          return (st && st.state) || 'idle';
        }
      } catch (e) {}
      return 'idle';
    }

    function cleanCoverUrl(v) {
      if (v && typeof v === 'object') v = v.url || v.src || '';
      const s = String(v == null ? '' : v).trim();
      if (!s || s.indexOf('[object ') === 0) return '';
      if (/^(?:javascript|vbscript):/i.test(s)) return '';
      return s;
    }

    function explicitCoverUrl(t) {
      if (!t) return '';
      return cleanCoverUrl(t.cover || t.art || t.artwork || t.thumb || t.coverUrl);
    }

    function derivedCoverUrl(t) {
      if (!t) return '';
      const id = t.identifier || '';
      if (id) {
        if (typeof iaThumbUrl === 'function') {
          try {
            const u = cleanCoverUrl(iaThumbUrl(id));
            if (u) return u;
          } catch (e) {}
        }
        return 'https://archive.org/services/img/' + encodeURIComponent(id);
      }
      const rawPath = String(t.local || t.path || '');
      if (!rawPath || /^https?:\/\//i.test(rawPath)) return '';
      const sm = /\|subsong:(\d+)$/i.exec(rawPath);
      const p = rawPath.replace(/\|subsong:\d+$/i, '');
      if (!p) return '';
      let url = '/~art/track?path=' + encodeURIComponent(p) + '&type=front&maxSize=96';
      if (sm) url += '&subsong=' + encodeURIComponent(sm[1]);
      return url;
    }

    function liveArtSrc() {
      for (const id of ['art', 'coverArt']) {
        const el = document.getElementById(id);
        if (el && el.getAttribute('src') && el.style.display !== 'none') return cleanCoverUrl(el.getAttribute('src'));
      }
      return '';
    }

    function normAlbum(v) {
      return String(v == null ? '' : v).trim().toLowerCase();
    }

    function sameAlbum(a, b) {
      if (!a || !b) return false;
      const aa = normAlbum(a.album);
      const ab = normAlbum(b.album);
      if (!aa || aa !== ab) return false;
      const arA = normAlbum(a.artist || a.albumArtist);
      const arB = normAlbum(b.artist || b.albumArtist);
      return !arA || !arB || arA === arB;
    }

    function resolveRowCover(t, i, idx, tracks, liveSrc) {
      const exp = explicitCoverUrl(t);
      if (exp) return exp;
      const derived = derivedCoverUrl(t);
      if (derived) return derived;
      const cur = tracks[idx];
      if (liveSrc && (i === idx || (cur && sameAlbum(t, cur)))) return liveSrc;
      return '';
    }

    const NOTE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.6V6.6l9-2v10.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="6.7" cy="17.7" rx="2.4" ry="1.8" fill="currentColor"/><ellipse cx="15.7" cy="15.2" rx="2.4" ry="1.8" fill="currentColor"/></svg>';

    function paintThumb(thumb, url) {
      if (!thumb) return;
      url = cleanCoverUrl(url);
      if (thumb._coverUrl === url && thumb._coverState) return;
      thumb._coverUrl = url;
      thumb.textContent = '';
      thumb.classList.remove('hasArt', 'noArt');
      if (!url) {
        thumb._coverState = 'fallback';
        thumb.classList.add('noArt');
        const ph = document.createElement('span');
        ph.className = 'npQThumbPh';
        ph.innerHTML = NOTE_SVG;
        thumb.appendChild(ph);
        return;
      }
      thumb._coverState = 'loading';
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.addEventListener('load', () => {
        thumb._coverState = 'ok';
        thumb.classList.add('hasArt');
        thumb.classList.remove('noArt');
      });
      img.addEventListener('error', () => {
        thumb._coverState = 'failed';
        thumb.textContent = '';
        thumb.classList.remove('hasArt');
        thumb.classList.add('noArt');
        const ph = document.createElement('span');
        ph.className = 'npQThumbPh';
        ph.innerHTML = NOTE_SVG;
        thumb.appendChild(ph);
      });
      img.src = url;
      thumb.appendChild(img);
    }

    function formatLabel(t) {
      const raw = String((t && (t.format || t.codec)) || '').trim().toUpperCase();
      if (!raw) return '';
      const token = raw.split(/[\s/·-]+/)[0].replace(/[^A-Z0-9]/g, '');
      if ((token === 'WAVE' || token === 'WAV')) return 'WAV';
      if (token === 'AIFF' || token === 'AIF') return 'AIFF';
      return token.length >= 2 && token.length <= 5 ? token : '';
    }

    function setPillClass(pill, cls) {
      if (pill.className !== cls) pill.className = cls;
    }

    function paintQueuePill(pill, url, fmt) {
      if (!pill) return;
      if (fmt !== undefined) pill._fmt = fmt || '';
      const format = pill._fmt || '';
      pill._bufUrl = url || '';
      const state = syncStatusState(url);
      const active = state && state !== 'idle';
      if (!active) {
        if (format) {
          setPillClass(pill, 'iaFmt npQSyncPill npQSyncFmt');
          if (pill.style.display === 'none') pill.style.display = '';
          pill._bufLabel = format;
          let lbl = pill.querySelector('.iaFmtLbl');
          if (!lbl || pill.children.length !== 1) {
            pill.textContent = '';
            lbl = document.createElement('span');
            lbl.className = 'iaFmtLbl';
            pill.appendChild(lbl);
          }
          if (lbl.textContent !== format) lbl.textContent = format;
          if (pill.title !== format) pill.title = format;
          return;
        }
        setPillClass(pill, 'iaFmt bufPill npQSyncPill npQSyncIdle');
        if (pill.style.display !== 'none') pill.style.display = 'none';
        if (pill.firstChild) pill.textContent = '';
        if (pill.hasAttribute('title')) pill.removeAttribute('title');
        return;
      }
      if (pill.classList.contains('npQSyncIdle')) pill.classList.remove('npQSyncIdle');
      if (pill.classList.contains('npQSyncFmt')) pill.classList.remove('npQSyncFmt');
      if (pill.style.display === 'none') pill.style.display = '';
      if (!pill.querySelector('.iaFmtLbl') || !pill.querySelector('.bufFill')) {
        setPillClass(pill, 'iaFmt bufPill npQSyncPill');
        pill.innerHTML = '<span class="bufFill"></span><span class="iaFmtLbl"></span>';
      }
      pill._bufLabel = format || '✓';
      if (typeof syncStatusPaintPill === 'function') syncStatusPaintPill(pill, url);
    }

    function setQueueOpen(open) {
      if (!panel) return;
      panel.classList.toggle('open', open);
      const ext = document.getElementById('npQueueToggleBtn');
      const badge = document.getElementById('npQueueBadge');
      if (ext) {
        ext.setAttribute('aria-expanded', open ? 'true' : 'false');
        const label = T('shell.queueToggle');
        ext.setAttribute('aria-label', label);
        ext.setAttribute('title', label);
      }
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (badge && panel) badge.dataset.empty = badge.textContent === '0' ? '1' : '0';
      requestAnimationFrame(() => { try { window.dispatchEvent(new Event('resize')); } catch (e) {} });
    }

    function toggleQueue() {
      if (!panel) return;
      setQueueOpen(!panel.classList.contains('open'));
    }

    function updateQueueBadge(n) {
      const badge = document.getElementById('npQueueBadge');
      if (!badge) return;
      const txt = String(n || 0);
      if (badge.textContent !== txt) badge.textContent = txt;
      const empty = !n ? '1' : '0';
      if (badge.dataset.empty !== empty) badge.dataset.empty = empty;
    }

    function rowKey(t) {
      if (!t) return '';
      return [t.url || '', t.local || '', t.path || '', t.subsong || 0, t.identifier || '', t.title || '', t.artist || '', t.album || '', t.duration || 0].join('\u0001');
    }

    function setText(el, sel, text) {
      const node = el.querySelector(sel);
      if (node && node.textContent !== text) node.textContent = text;
    }

    function syncRow(el, t, i, idx, tracks, liveSrc) {
      el._track = t;
      el._index = i;
      if (el.dataset.i !== String(i)) el.dataset.i = String(i);
      setText(el, '.npQNum', String(i + 1));
      setText(el, '.npQTt', rowTitle(t));
      setText(el, '.npQAr', rowArtist(t));
      setText(el, '.npQDur', fmtDur(t.duration));
      const playing = i === idx;
      if (el.classList.contains('playing') !== playing) el.classList.toggle('playing', playing);
      const thumb = el.querySelector('.npQThumb');
      if (thumb) paintThumb(thumb, resolveRowCover(t, i, idx, tracks, liveSrc));
      const pill = el.querySelector('.npQSyncPill');
      if (pill) paintQueuePill(pill, rowUrl(t), formatLabel(t));
    }

    function createRow(t, i, idx, tracks, liveSrc) {
      const el = document.createElement('div');
      el.className = 'npQRow' + (i === idx ? ' playing' : '');
      el.setAttribute('role', 'listitem');
      el._index = i;
      const num = document.createElement('span');
      num.className = 'npQIdx';
      num.innerHTML = '<span class="npQNum">' + (i + 1) + '</span><span class="eq"><i></i><i></i><i></i></span>';
      const thumb = document.createElement('div');
      thumb.className = 'npQThumb';
      const body = document.createElement('div');
      body.className = 'npQBody';
      body.innerHTML = '<div class="npQTt"></div><div class="npQAr"></div>';
      const pill = document.createElement('span');
      pill.className = 'iaFmt bufPill npQSyncPill npQSyncIdle';
      const dur = document.createElement('span');
      dur.className = 'npQDur';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'npQDel';
      del.textContent = '×';
      del.title = T('pl.ctx.remove');
      const tail = document.createElement('div');
      tail.className = 'npQTail';
      tail.append(pill, dur, del);
      el.append(num, thumb, body, tail);
      el.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest('.npQDel')) return;
        const t = el._track;
        const i = el._index;
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.playQueueIndex === 'function') window.__amvNowPlaying.playQueueIndex(i, t);
        else if (window.__amvNb65 && typeof window.__amvNb65.playIndex === 'function') window.__amvNb65.playIndex(i);
        else if (window.__amvNowPlaying.replaceQueue) {
          const q = window.__amvNowPlaying.getQueue ? window.__amvNowPlaying.getQueue() : { tracks: [], sourceMeta: {} };
          window.__amvNowPlaying.replaceQueue(q.tracks || [], i, q.sourceMeta);
        }
      });
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        window.__amvNowPlaying.removeFromQueue(el._index);
        render();
      });
      syncRow(el, t, i, idx, tracks, liveSrc);
      return el;
    }

    function render() {
      const q = window.__amvNowPlaying.getQueue ? window.__amvNowPlaying.getQueue() : { tracks: [], index: 0, sourceMeta: {} };
      const tracks = q.tracks || [];
      const idx = q.index || 0;
      const src = q.sourceMeta && q.sourceMeta.title ? String(q.sourceMeta.title) : T('shell.nowPlayingQueue');
      updateQueueBadge(tracks.length);
      if (metaEl) {
        const metaTxt = T('shell.queueMeta', {
          title: src,
          n: tracks.length,
          dur: fmtDur(totalDur(tracks)),
        });
        if (metaEl.textContent !== metaTxt) metaEl.textContent = metaTxt;
      }
      const liveSrc = liveArtSrc();
      // Reconcile rows in place: an index-only change (track switch) must not tear down
      // and re-create every row/thumbnail (which made art flash on every event/poll tick).
      const sig = tracks.map(rowKey).join('\u0002');
      const rows = listEl.children;
      if (listEl._rowSig === sig && rows.length === tracks.length) {
        for (let i = 0; i < tracks.length; i++) syncRow(rows[i], tracks[i], i, idx, tracks, liveSrc);
        return;
      }
      listEl.textContent = '';
      listEl._rowSig = sig;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < tracks.length; i++) frag.appendChild(createRow(tracks[i], i, idx, tracks, liveSrc));
      listEl.appendChild(frag);
    }

    function paintAll() {
      for (const pill of listEl.querySelectorAll('.npQSyncPill')) {
        const u = pill._bufUrl || '';
        paintQueuePill(pill, u, pill._fmt);
      }
      if (typeof syncStatusPaintAll === 'function') syncStatusPaintAll();
    }

    function refreshLiveThumbs() {
      const live = liveArtSrc();
      if (!live) return;
      const q = window.__amvNowPlaying && window.__amvNowPlaying.getQueue
        ? window.__amvNowPlaying.getQueue()
        : { tracks: [], index: 0 };
      const tracks = q.tracks || [];
      const idx = q.index || 0;
      const cur = tracks[idx];
      for (const row of listEl.querySelectorAll('.npQRow')) {
        const i = parseInt(row.dataset.i, 10);
        const t = tracks[i] || row._track;
        if (!t || explicitCoverUrl(t) || derivedCoverUrl(t)) continue;
        if (i !== idx && !(cur && sameAlbum(t, cur))) continue;
        const thumb = row.querySelector('.npQThumb');
        if (thumb) paintThumb(thumb, live);
      }
    }

    let liveThumbRaf = 0;
    function scheduleLiveThumbRefresh() {
      if (liveThumbRaf) return;
      liveThumbRaf = requestAnimationFrame(() => {
        liveThumbRaf = 0;
        try { refreshLiveThumbs(); } catch (e) {}
      });
    }

    function observeLiveArt() {
      if (typeof MutationObserver !== 'function') return;
      const mo = new MutationObserver(scheduleLiveThumbRefresh);
      for (const id of ['art', 'coverArt']) {
        const el = document.getElementById(id);
        if (el) mo.observe(el, { attributes: true, attributeFilter: ['src', 'style'] });
      }
      try {
        if (window.fb2k && typeof window.fb2k.on === 'function') {
          window.fb2k.on('playback:trackChanged', scheduleLiveThumbRefresh);
        }
      } catch (e) {}
    }

    if (toggleBtn && panel) toggleBtn.addEventListener('click', toggleQueue);
    const extToggle = document.getElementById('npQueueToggleBtn');
    if (extToggle && panel) extToggle.addEventListener('click', toggleQueue);
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (window.__amvNowPlaying.clearQueue) window.__amvNowPlaying.clearQueue();
        render();
      });
    }

    if (window.__amvBus && typeof window.__amvBus.on === 'function') {
      window.__amvBus.on('queue:changed', () => { render(); paintAll(); });
      window.__amvBus.on('sync:status', paintAll);
      window.__amvBus.on('sync:complete', paintAll);
      window.__amvBus.on('playback:trackChanged', scheduleLiveThumbRefresh);
    }
    document.addEventListener('amv-lang-change', render);
    observeLiveArt();
    render();
    setQueueOpen(panel && panel.classList.contains('open'));
    if (window.__amvNowPlaying) {
      window.__amvNowPlaying.renderQueuePanel = render;
      window.__amvNowPlaying.toggleQueuePanel = toggleQueue;
      window.__amvNowPlaying.setQueuePanelOpen = setQueueOpen;
    }
  })();