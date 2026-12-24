  // Now Playing queue panel (stage left).
  (function () {
    'use strict';
    const listEl = document.getElementById('npQueueList');
    const panel = document.getElementById('npQueuePanel');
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
      return s.replace(/\.(flac|mp3|m4a|wav|aac|ogg|opus|aiff?|dsf|dff|dsd|iso)$/i, '');
    }

    function isUglyPathLabel(s) {
      if (!s) return true;
      if (/^\/tmp\//i.test(s) || /^amv-do/i.test(s)) return true;
      if (/%[0-9A-Fa-f]{2}/.test(s)) return true;
      if (s.length > 48 && s.includes('...')) return true;
      if (/^[0-9a-f]{16}$/i.test(s) || /^[0-9a-f]{8}-[0-9a-f]{6,8}$/i.test(s)) return true;
      return false;
    }

    function displayTrack(t) {
      if (!t) return t;
      const path = t.local || t.path || t.url || '';
      let d = null;
      try {
        if (typeof window.__amvTrackDisplay === 'function') d = window.__amvTrackDisplay(path, t.title, t.artist || t.albumArtist, t.album);
      } catch (e) {}
      if (!d) return t;
      const title = d.title || t.title || '';
      const artist = t.artist || d.artist || '';
      const album = t.album || d.album || '';
      const coverUrl = t.coverUrl || t.cover || d.coverUrl || '';
      const identifier = t.identifier || d.identifier || '';
      const format = t.format || t.codec || d.format || '';
      if (title === (t.title || '') && artist === (t.artist || '') && album === (t.album || '') && coverUrl === (t.coverUrl || t.cover || '') && identifier === (t.identifier || '') && format === (t.format || t.codec || '')) return t;
      return Object.assign({}, t, { title, artist, album, coverUrl, identifier, format });
    }

    function rowTitle(t) {
      const shown = displayTrack(t) || t;
      const ti = decodeDisplayText((shown && shown.title) || '').trim();
      if (ti && !isUglyPathLabel(ti)) return ti;
      const fromPath = basenameFromPath((shown && (shown.local || shown.path || shown.url)) || '');
      if (fromPath && !isUglyPathLabel(fromPath)) return fromPath;
      return ti || fromPath || '—';
    }

    function rowArtist(t) {
      const shown = displayTrack(t) || t;
      const ar = decodeDisplayText((shown && (shown.artist || shown.albumArtist)) || '').trim();
      return isUglyPathLabel(ar) ? '' : ar;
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
      if (t && window.__amvSongRow && typeof window.__amvSongRow.statusUrl === 'function') {
        const u = window.__amvSongRow.statusUrl(t);
        if (u) return u;
      }
      const primary = t.url || t.local || t.path || '';
      if (typeof getOriginalUrl === 'function') {
        const ou = getOriginalUrl(primary);
        if (ou && /^https?:\/\//i.test(ou)) return ou;
      }
      return primary;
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

    function paintThumb(thumb, url, track) {
      if (!thumb) return;
      if (track && window.__amvSongRow && typeof window.__amvSongRow.paintThumb === 'function') {
        window.__amvSongRow.paintThumb(thumb, track, 'npQThumbPh');
        return;
      }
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
      if (window.__amvArtCache && typeof window.__amvArtCache.applyToImg === 'function' &&
        window.__amvArtCache.isCacheable(url)) {
        window.__amvArtCache.applyToImg(img, url);
      } else img.src = url;
      thumb.appendChild(img);
    }

    function formatLabel(t) {
      if (window.__amvSongRow && typeof window.__amvSongRow.formatOf === 'function') return window.__amvSongRow.formatOf(t);
      const raw = String((t && (t.format || t.codec)) || '').trim().toUpperCase();
      if (!raw) return '';
      const token = raw.split(/[\s/·-]+/)[0].replace(/[^A-Z0-9]/g, '');
      if (/\bISO\b/.test(raw)) return 'ISO';
      if ((token === 'WAVE' || token === 'WAV')) return 'WAV';
      if (token === 'AIFF' || token === 'AIF') return 'AIFF';
      if (token === 'DSDIFF' || token === 'DFF') return 'DFF';
      if (token === 'SACD') return 'DSD';
      return token.length >= 2 && token.length <= 5 ? token : '';
    }

    function setPillClass(pill, cls) {
      if (pill.className !== cls) pill.className = cls;
    }

    function paintQueuePill(pill, url, fmt, track) {
      if (!pill) return;
      if (track && window.__amvSongRow && typeof window.__amvSongRow.paintStatus === 'function') {
        window.__amvSongRow.paintStatus(pill, track);
        const idle = pill.style.display === 'none';
        pill.classList.toggle('npQSyncIdle', idle);
        pill.classList.toggle('npQSyncFmt', !idle && !(pill.classList.contains('buf-loading') || pill.classList.contains('buf-ready')));
        return;
      }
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
      if (panel.classList.contains('open') !== open) panel.classList.toggle('open', open);
      const ext = document.getElementById('npQueueToggleBtn');
      const badge = document.getElementById('npQueueBadge');
      if (ext) {
        ext.setAttribute('aria-expanded', open ? 'true' : 'false');
        const label = T('shell.queueToggle');
        ext.setAttribute('aria-label', label);
        ext.setAttribute('title', label);
      }
      if (badge && panel) badge.dataset.empty = badge.textContent === '0' ? '1' : '0';
      requestAnimationFrame(() => { try { window.dispatchEvent(new Event('resize')); } catch (e) {} });
    }

    const OPEN_KEY = 'amv.npQueueOpen';
    const NARROW_PX = 960;
    const isNarrow = () => window.innerWidth < NARROW_PX;

    function toggleQueue() {
      if (!panel) return;
      const open = !panel.classList.contains('open');
      setQueueOpen(open);
      if (!isNarrow()) { try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch (e) {} }
    }
    function applyEntryState() {
      let saved = '';
      try { saved = localStorage.getItem(OPEN_KEY) || ''; } catch (e) {}
      setQueueOpen(!isNarrow() && saved !== '0');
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

    const LATER_CAP = 200;
    let drag = null, suppressClick = false;

    function uq() { return window.__amvUserQueue || null; }
    function isShuffle() {
      const btn = document.getElementById('btnShuffle');
      return !!(btn && btn.classList.contains('on'));
    }
    function liveSnap() { return window.__amvLive || { state: 'stopped', track: null }; }
    function isSomethingLoaded() {
      const live = liveSnap();
      if (live.state && live.state !== 'stopped') return true;
      return !!(window.__amvState && typeof window.__amvState.restored === 'function' && window.__amvState.restored());
    }

    function buildRow(t, opts) {
      const el = document.createElement('div');
      el.className = 'npQRow' + (opts.cls ? ' ' + opts.cls : '');
      el.tabIndex = 0;
      el.setAttribute('role', 'listitem');
      el._track = t;
      el._opts = opts;
      const num = document.createElement('span');
      num.className = 'npQIdx';
      num.innerHTML = '<span class="npQNum"></span><span class="eq"><i></i><i></i><i></i></span>';
      num.firstChild.textContent = opts.num;
      const thumb = document.createElement('div');
      thumb.className = 'npQThumb';
      paintThumb(thumb, opts.cover, t);
      const body = document.createElement('div');
      body.className = 'npQBody';
      body.innerHTML = '<div class="npQTt"></div><div class="npQAr"></div>';
      body.querySelector('.npQTt').textContent = rowTitle(t);
      body.querySelector('.npQAr').textContent = rowArtist(t);
      const pill = document.createElement('span');
      pill.className = 'iaFmt bufPill npQSyncPill npQSyncIdle';
      const dur = document.createElement('span');
      dur.className = 'npQDur';
      dur.textContent = fmtDur(t.duration);
      const tail = document.createElement('div');
      tail.className = 'npQTail';
      tail.append(pill, dur);
      if (opts.onRemove) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'npQDel';
        del.textContent = '×';
        del.title = T('pl.ctx.remove');
        del.setAttribute('aria-label', del.title);
        del.addEventListener('click', (ev) => { ev.stopPropagation(); if (el._opts && el._opts.onRemove) el._opts.onRemove(); });
        tail.appendChild(del);
      }
      el.append(num, thumb, body, tail);
      paintQueuePill(pill, rowUrl(t), formatLabel(t), t);
      el.addEventListener('click', (ev) => {
        if (suppressClick || ev.target.closest('.npQDel')) return;
        for (const row of listEl.querySelectorAll('.npQRow.selected')) if (row !== el) row.classList.remove('selected');
        el.classList.add('selected');
      });
      el.addEventListener('dblclick', (ev) => {
        if (suppressClick || ev.target.closest('.npQDel') || !el._opts || !el._opts.onPlay) return;
        ev.preventDefault();
        el._opts.onPlay();
      });
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target === el && el._opts && el._opts.onPlay) el._opts.onPlay(); });
      return el;
    }

    function addSection(title, note, onClear) {
      const head = document.createElement('div');
      head.className = 'npQSec';
      const name = document.createElement('span');
      name.textContent = title;
      head.appendChild(name);
      if (note) {
        const extra = document.createElement('span');
        extra.className = 'npQSecNote';
        extra.textContent = note;
        head.appendChild(extra);
      }
      if (onClear) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'npQueueClear';
        btn.textContent = T('common.clear');
        btn.addEventListener('click', onClear);
        head.appendChild(btn);
      }
      listEl.appendChild(head);
    }

    function addEmpty(key, vars) {
      const el = document.createElement('div');
      el.className = 'npQEmpty';
      el.textContent = T(key, vars);
      listEl.appendChild(el);
    }

    function pathKey(p) {
      return String(p || '').replace(/\|subsong:\d+$/i, '').replace(/\\/g, '/').toLowerCase();
    }
    function baseName(p) {
      const s = pathKey(p);
      const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
      return i >= 0 ? s.slice(i + 1) : s;
    }
    let seenLivePath = '';
    function liveIndex(tracks, fallback) {
      const live = liveSnap().track;
      if (!live || !tracks.length) return fallback;
      const livePath = pathKey(live.absolutePath || live.path || live.handle || live.local || '');
      if (!livePath || livePath === seenLivePath) return fallback;
      seenLivePath = livePath;
      const paths = [live.absolutePath, live.path, live.handle, live.local].filter(Boolean).map(pathKey);
      if (!paths.length) return fallback;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const keys = [t.path, t.local, t.url].filter(Boolean).map(pathKey);
        if (keys.some((k) => paths.indexOf(k) >= 0)) return i;
      }
      const bases = paths.map(baseName).filter((b) => b.length > 3);
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const keys = [t.path, t.local, t.url].filter(Boolean).map(baseName);
        if (keys.some((k) => bases.indexOf(k) >= 0)) return i;
      }
      return fallback;
    }

    function slotNode(slot, make) {
      const hit = listEl.querySelector('[data-slot="' + slot + '"]');
      if (hit) return hit;
      const el = make();
      el.dataset.slot = slot;
      return el;
    }

    function syncBuiltRow(el, t, opts) {
      el._track = t;
      el._opts = opts;
      const selected = el.classList.contains('selected');
      el.className = 'npQRow' + (opts.cls ? ' ' + opts.cls : '') + (selected ? ' selected' : '');
      const num = el.querySelector('.npQNum');
      if (num && num.textContent !== String(opts.num || '')) num.textContent = opts.num || '';
      const tt = el.querySelector('.npQTt');
      const ar = el.querySelector('.npQAr');
      const title = rowTitle(t);
      const artist = rowArtist(t);
      if (tt && tt.textContent !== title) tt.textContent = title;
      if (ar && ar.textContent !== artist) ar.textContent = artist;
      const dur = el.querySelector('.npQDur');
      const durTxt = fmtDur(t.duration);
      if (dur && dur.textContent !== durTxt) dur.textContent = durTxt;
      const thumb = el.querySelector('.npQThumb');
      if (thumb) paintThumb(thumb, opts.cover, t);
      const pill = el.querySelector('.npQSyncPill');
      if (pill) paintQueuePill(pill, rowUrl(t), formatLabel(t), t);
    }

    function place(nodes) {
      const scroll = listEl.scrollTop;
      const keep = new Set(nodes);
      for (const child of [...listEl.children]) if (!keep.has(child)) child.remove();
      nodes.forEach((node, i) => {
        if (listEl.children[i] !== node) listEl.insertBefore(node, listEl.children[i] || null);
      });
      listEl.scrollTop = scroll;
    }

    function render() {
      if (drag && drag.active) return;
      const q = window.__amvNowPlaying.getQueue();
      const tracks = q.tracks || [];
      let idx = q.index || 0;
      const src = (q.sourceMeta && q.sourceMeta.title) || T('shell.queueToggle');
      const userQueue = uq();
      const user = userQueue ? userQueue.items() : [];
      const isQueuedPlaying = !!(userQueue && userQueue.isPlayingQueued());
      if (!isQueuedPlaying) idx = liveIndex(tracks, idx);
      const live = liveSnap().track;
      const current = isSomethingLoaded() ? (isQueuedPlaying ? live : tracks[idx]) : null;
      const liveSrc = liveArtSrc();
      updateQueueBadge(user.length);
      const nodes = [];
      const section = (slot, title, note, onClear) => {
        const head = slotNode(slot, () => {
          const el = document.createElement('div');
          el.className = 'npQSec';
          el.appendChild(document.createElement('span'));
          return el;
        });
        const name = head.querySelector('span');
        if (name.textContent !== title) name.textContent = title;
        let extra = head.querySelector('.npQSecNote');
        if (note) {
          if (!extra) { extra = document.createElement('span'); extra.className = 'npQSecNote'; head.appendChild(extra); }
          if (extra.textContent !== note) extra.textContent = note;
        } else if (extra) extra.remove();
        let btn = head.querySelector('.npQueueClear');
        if (onClear) {
          if (!btn) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'npQueueClear';
            btn.textContent = T('common.clear');
            head.appendChild(btn);
          }
          btn.onclick = onClear;
        } else if (btn) btn.remove();
        nodes.push(head);
      };
      const empty = (slot, key, vars) => {
        const el = slotNode(slot, () => {
          const node = document.createElement('div');
          node.className = 'npQEmpty';
          return node;
        });
        const txt = T(key, vars);
        if (el.textContent !== txt) el.textContent = txt;
        nodes.push(el);
      };
      const row = (slot, t, opts) => {
        const el = slotNode(slot, () => buildRow(t, opts));
        syncBuiltRow(el, t, opts);
        if (opts.i != null) el.dataset.i = String(opts.i);
        else delete el.dataset.i;
        if (opts.u != null) el.dataset.u = String(opts.u);
        else delete el.dataset.u;
        nodes.push(el);
      };

      if (!current && !tracks.length && !user.length) {
        empty('empty', 'queue.empty');
        place(nodes);
        return;
      }
      if (current) {
        section('sec-current', T('queue.current'));
        const cover = isQueuedPlaying ? (liveSrc || derivedCoverUrl(current)) : resolveRowCover(current, idx, idx, tracks, liveSrc);
        row('current', current, { cls: 'playing', num: '', cover, i: isQueuedPlaying ? null : idx });
      }
      if (!tracks.length) {
        if (userQueue && userQueue.supported()) {
          section('sec-next', T('queue.next'), '', user.length ? () => userQueue.clear() : null);
          if (!user.length) empty('empty-next', 'queue.emptyNext');
          user.forEach((t, u) => row('user-' + u, t, { cls: 'npQUser', num: '≡', cover: derivedCoverUrl(t), u, onPlay: () => userQueue.play(u), onRemove: () => userQueue.remove(u) }));
        }
        place(nodes);
        return;
      }
      const shuffled = isShuffle();
      let rest = tracks.map((t, i) => i);
      if (current && !shuffled) rest = rest.slice(idx + 1);
      if (userQueue && userQueue.supported()) {
        section('sec-next', T('queue.next'), '', user.length ? () => userQueue.clear() : null);
        if (!user.length) empty('empty-next', 'queue.emptyNext');
        user.forEach((t, u) => row('user-' + u, t, { cls: 'npQUser', num: '≡', cover: derivedCoverUrl(t), u, onPlay: () => userQueue.play(u), onRemove: () => userQueue.remove(u) }));
      }
      section('sec-later', T(shuffled ? 'queue.inList' : 'queue.later', { src }), shuffled ? T('queue.shuffle') : '');
      if (!rest.length) empty('empty-later', 'queue.emptyLater');
      for (const i of rest.slice(0, LATER_CAP)) {
        const t = tracks[i];
        const listPlaying = !!(shuffled && current && !isQueuedPlaying && i === idx);
        row('later-' + i, t, { cls: listPlaying ? 'playing' : '', num: String(i + 1), cover: resolveRowCover(t, i, idx, tracks, liveSrc), i, onPlay: () => window.__amvNowPlaying.playQueueIndex(i, t) });
      }
      if (rest.length > LATER_CAP) empty('empty-more', 'queue.more', { n: rest.length - LATER_CAP });
      place(nodes);
    }

    const userRows = () => [...listEl.querySelectorAll('.npQRow.npQUser')];
    listEl.addEventListener('pointerdown', (ev) => {
      const row = ev.target.closest('.npQRow.npQUser');
      if (!row || ev.button !== 0 || ev.target.closest('.npQDel')) return;
      drag = { row, from: Number(row.dataset.u), y: ev.clientY, active: false };
    });
    window.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      if (!drag.active && Math.abs(ev.clientY - drag.y) < 5) return;
      drag.active = true;
      drag.row.classList.add('dragging');
      const others = userRows().filter((r) => r !== drag.row);
      if (!others.length) return;
      const before = others.find((r) => ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
      if (before) listEl.insertBefore(drag.row, before);
      else others[others.length - 1].after(drag.row);
    });
    function endDrag() {
      if (!drag) return;
      const done = drag;
      drag = null;
      if (!done.active) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      uq().move(done.from, userRows().indexOf(done.row)).then(render);
    }
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    listEl.addEventListener('keydown', (ev) => {
      const row = ev.target.closest('.npQRow.npQUser');
      if (!row) return;
      const u = Number(row.dataset.u);
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); uq().remove(u); return; }
      if (!ev.altKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
      ev.preventDefault();
      const to = u + (ev.key === 'ArrowUp' ? -1 : 1);
      uq().move(u, to).then((moved) => { if (moved) userRows()[to].focus(); });
    });

    function paintAll() {
      for (const pill of listEl.querySelectorAll('.npQSyncPill')) {
        const u = pill._bufUrl || '';
        const row = pill.closest('.npQRow');
        paintQueuePill(pill, u, pill._fmt, row && row._track);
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
        if (thumb) paintThumb(thumb, live, t);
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

    const extToggle = document.getElementById('npQueueToggleBtn');
    if (extToggle && panel) extToggle.addEventListener('click', toggleQueue);

    if (window.__amvBus && typeof window.__amvBus.on === 'function') {
      window.__amvBus.on('queue:changed', () => { render(); paintAll(); });
      window.__amvBus.on('userqueue:changed', render);
      window.__amvBus.on('np:synced', render);
      window.__amvBus.on('sync:status', paintAll);
      window.__amvBus.on('sync:complete', paintAll);
      window.__amvBus.on('playback:trackChanged', scheduleLiveThumbRefresh);
    }
    const shuffleBtn = document.getElementById('btnShuffle');
    if (shuffleBtn) new MutationObserver(render).observe(shuffleBtn, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('amv-lang-change', render);
    if (window.__amvBus) window.__amvBus.on('ui:mode', (e) => { if (e && e.mode === 'stage') applyEntryState(); });
    document.addEventListener('pointerdown', (ev) => {
      if (!isNarrow() || !panel.classList.contains('open')) return;
      if (ev.target.closest('#npQueuePanel, .npStageToolbar, #rowCtxMenu, #libPlayerBar')) return;
      setQueueOpen(false);
    });
    observeLiveArt();
    render();
    setQueueOpen(panel && panel.classList.contains('open'));
    if (window.__amvNowPlaying) {
      window.__amvNowPlaying.renderQueuePanel = render;
      window.__amvNowPlaying.toggleQueuePanel = toggleQueue;
      window.__amvNowPlaying.setQueuePanelOpen = setQueueOpen;
    }
  })();