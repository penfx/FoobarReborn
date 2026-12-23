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

    function paintQueuePill(pill, url) {
      if (!pill) return;
      const state = syncStatusState(url);
      const active = state && state !== 'idle';
      pill.classList.toggle('npQSyncIdle', !active);
      if (!active) {
        pill.style.display = 'none';
        pill.innerHTML = '';
        return;
      }
      pill.style.display = '';
      if (!pill.querySelector('.iaFmtLbl')) {
        pill.className = 'iaFmt bufPill npQSyncPill';
        pill.innerHTML = '<span class="bufFill"></span><span class="iaFmtLbl">…</span>';
      }
      pill._bufUrl = url;
      if (typeof syncStatusPaintPill === 'function') syncStatusPaintPill(pill, url);
    }

    function setQueueOpen(open) {
      if (!panel) return;
      panel.classList.toggle('open', open);
      const ext = document.getElementById('npQueueToggleBtn');
      const badge = document.getElementById('npQueueBadge');
      if (ext) ext.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (badge && panel) badge.dataset.empty = badge.textContent === '0' ? '1' : '0';
    }

    function toggleQueue() {
      if (!panel) return;
      setQueueOpen(!panel.classList.contains('open'));
    }

    function updateQueueBadge(n) {
      const badge = document.getElementById('npQueueBadge');
      if (!badge) return;
      badge.textContent = String(n || 0);
      badge.dataset.empty = !n ? '1' : '0';
    }

    function render() {
      const q = window.__amvNowPlaying.getQueue ? window.__amvNowPlaying.getQueue() : { tracks: [], index: 0, sourceMeta: {} };
      const tracks = q.tracks || [];
      const idx = q.index || 0;
      const src = q.sourceMeta && q.sourceMeta.title ? String(q.sourceMeta.title) : T('shell.nowPlayingQueue');
      updateQueueBadge(tracks.length);
      if (metaEl) {
        metaEl.textContent = T('shell.queueMeta', {
          title: src,
          n: tracks.length,
          dur: fmtDur(totalDur(tracks)),
        });
      }
      listEl.textContent = '';
      tracks.forEach((t, i) => {
        const el = document.createElement('div');
        el.className = 'npQRow' + (i === idx ? ' playing' : '');
        el.dataset.i = String(i);
        el.setAttribute('role', 'listitem');
        const num = document.createElement('span');
        num.className = 'npQIdx';
        num.innerHTML = '<span class="npQNum">' + (i + 1) + '</span><span class="eq"><i></i><i></i><i></i></span>';
        const thumb = document.createElement('div');
        thumb.className = 'npQThumb';
        if (t.coverUrl) thumb.style.backgroundImage = 'url("' + String(t.coverUrl).replace(/"/g, '') + '")';
        const body = document.createElement('div');
        body.className = 'npQBody';
        body.innerHTML = '<div class="npQTt"></div><div class="npQAr"></div>';
        body.querySelector('.npQTt').textContent = rowTitle(t);
        body.querySelector('.npQAr').textContent = rowArtist(t);
        const pill = document.createElement('span');
        pill.className = 'iaFmt bufPill npQSyncPill npQSyncIdle';
        const u = rowUrl(t);
        const dur = document.createElement('span');
        dur.className = 'npQDur';
        dur.textContent = fmtDur(t.duration);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'npQDel';
        del.textContent = '×';
        del.title = T('pl.ctx.remove');
        const tail = document.createElement('div');
        tail.className = 'npQTail';
        tail.append(pill, dur, del);
        el.append(num, thumb, body, tail);
        paintQueuePill(pill, u);
        el.addEventListener('click', (ev) => {
          if (ev.target === del) return;
          if (window.__amvNb65 && typeof window.__amvNb65.playIndex === 'function') window.__amvNb65.playIndex(i);
          else if (window.__amvNowPlaying.replaceQueue) window.__amvNowPlaying.replaceQueue(tracks, i, q.sourceMeta);
        });
        del.addEventListener('click', (ev) => {
          ev.stopPropagation();
          window.__amvNowPlaying.removeFromQueue(i);
          render();
        });
        listEl.appendChild(el);
      });
    }

    function paintAll() {
      for (const pill of listEl.querySelectorAll('.npQSyncPill')) {
        const u = pill._bufUrl || '';
        paintQueuePill(pill, u);
      }
      if (typeof syncStatusPaintAll === 'function') syncStatusPaintAll();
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
    }
    document.addEventListener('amv-lang-change', render);
    render();
    setQueueOpen(panel && panel.classList.contains('open'));
    if (window.__amvNowPlaying) {
      window.__amvNowPlaying.renderQueuePanel = render;
      window.__amvNowPlaying.toggleQueuePanel = toggleQueue;
      window.__amvNowPlaying.setQueuePanelOpen = setQueueOpen;
    }
  })();