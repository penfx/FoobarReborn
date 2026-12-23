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

    function render() {
      const q = window.__amvNowPlaying.getQueue ? window.__amvNowPlaying.getQueue() : { tracks: [], index: 0, sourceMeta: {} };
      const tracks = q.tracks || [];
      const idx = q.index || 0;
      const src = q.sourceMeta && q.sourceMeta.title ? String(q.sourceMeta.title) : T('shell.nowPlayingQueue');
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
        const thumb = document.createElement('div');
        thumb.className = 'npQThumb';
        if (t.coverUrl) thumb.style.backgroundImage = 'url("' + String(t.coverUrl).replace(/"/g, '') + '")';
        const body = document.createElement('div');
        body.innerHTML = '<div class="npQTt"></div><div class="npQAr"></div>';
        body.querySelector('.npQTt').textContent = t.title || rowUrl(t) || '—';
        body.querySelector('.npQAr').textContent = t.artist || '';
        const pill = document.createElement('span');
        pill.className = 'iaFmt bufPill';
        pill.innerHTML = '<span class="bufFill"></span><span class="iaFmtLbl">…</span>';
        const u = rowUrl(t);
        pill._bufUrl = u;
        const dur = document.createElement('span');
        dur.className = 'npQDur';
        dur.textContent = fmtDur(t.duration);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'npQDel';
        del.textContent = '×';
        del.title = T('pl.ctx.remove');
        const num = document.createElement('span');
        num.className = 'npQIdx';
        num.textContent = String(i + 1);
        el.append(num, thumb, body, pill, dur, del);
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
        if (typeof syncStatusPaintPill === 'function') syncStatusPaintPill(pill, u);
      });
    }

    function paintAll() {
      if (typeof syncStatusPaintAll === 'function') syncStatusPaintAll();
      for (const pill of listEl.querySelectorAll('.iaFmt')) {
        const u = pill._bufUrl;
        if (u && typeof syncStatusPaintPill === 'function') syncStatusPaintPill(pill, u);
      }
    }

    if (toggleBtn && panel) {
      toggleBtn.addEventListener('click', () => panel.classList.toggle('open'));
    }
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
    if (window.__amvNowPlaying) window.__amvNowPlaying.renderQueuePanel = render;
  })();