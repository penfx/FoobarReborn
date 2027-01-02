  // ======================= NB-115: YouTube / YouTube Music view =======================
  (function () {
    'use strict';
    const panel = document.getElementById('ytPanel');
    if (!panel) return;
    const input = document.getElementById('ytSearch');
    const clearBtn = document.getElementById('ytClear');
    const submitBtn = document.getElementById('ytSubmit');
    const cancelBtn = document.getElementById('ytCancel');
    const hintEl = document.getElementById('ytHint');
    const recentEl = document.getElementById('ytRecent');
    const bodyEl = document.getElementById('ytBody');
    const resView = document.getElementById('ytResView');
    const resEl = document.getElementById('ytRes');
    const plView = document.getElementById('ytPlView');
    const tracksEl = document.getElementById('ytTracks');
    const backBtn = document.getElementById('ytBack');
    const plCover = document.getElementById('ytPlCover');
    const plTitle = document.getElementById('ytPlTitle');
    const plSub = document.getElementById('ytPlSub');
    const plMeta = document.getElementById('ytPlMeta');
    const playAllBtn = document.getElementById('ytPlayAll');
    const downloadAllBtn = document.getElementById('ytDownloadAll');
    const footMsg = document.getElementById('ytFootMsg');
    const footR = document.getElementById('ytFootR');
    const toolStatus = document.getElementById('ytToolStatus');
    const toolBtn = document.getElementById('ytToolBtn');
    const updateBanner = document.getElementById('ytUpdateBanner');
    const updateMsg = document.getElementById('ytUpdateMsg');
    const updateNow = document.getElementById('ytUpdateNow');

    function api() { return window.__amvYouTube || null; }
    function txt(k, v) {
      try {
        if (window.__amvLang && typeof window.__amvLang.t === 'function') return window.__amvLang.t(k, v);
      } catch (e) {}
      return k;
    }
    function fmtDuration(sec) {
      const n = Number(sec) || 0;
      if (n <= 0) return '';
      try { if (typeof fmtTime === 'function') return fmtTime(n); } catch (e) {}
      const s = Math.floor(n);
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
      const rs = r < 10 ? '0' + r : '' + r;
      return h > 0 ? (h + ':' + (m < 10 ? '0' + m : m) + ':' + rs) : (m + ':' + rs);
    }
    function validThumb(url) {
      const s = String(url || '');
      return /^https?:\/\//i.test(s) ? s : '';
    }
    function coverInto(el, url) {
      if (!el) return;
      el.textContent = '';
      const ph = document.createElement('span');
      ph.className = 'ph';
      ph.textContent = '♫';
      el.appendChild(ph);
      const src = validThumb(url);
      if (!src) return;
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => { if (ph.parentNode) ph.remove(); };
      img.onerror = () => { try { img.remove(); } catch (e) {} };
      img.src = src;
      el.appendChild(img);
    }
    function showView(which) {
      if (resView) resView.classList.toggle('show', which === 'res');
      if (plView) plView.classList.toggle('show', which === 'pl');
    }
    function setFoot(msg, err, right) {
      if (footMsg) {
        footMsg.textContent = msg == null ? txt('yt.foot') : String(msg);
        footMsg.classList.toggle('err', !!err);
      }
      if (footR) footR.textContent = right == null ? '' : String(right);
    }
    function makeMsg(title, desc, spin) {
      const box = document.createElement('div');
      box.className = 'ytMsg ytCenter';
      if (spin) {
        const sp = document.createElement('span');
        sp.className = 'ytSpin';
        box.appendChild(sp);
      }
      if (title) box.appendChild(document.createTextNode(String(title)));
      if (desc) {
        const d = document.createElement('div');
        d.className = 'ytMsgDesc';
        d.textContent = String(desc);
        box.appendChild(d);
      }
      return box;
    }
    function ytInstallBusyState(inst) {
      const s = inst && inst.state;
      return s === 'starting' || s === 'downloading' || s === 'verifying';
    }
    function buildInstallCard(res) {
      const card = document.createElement('div');
      card.className = 'ytInstallCard';
      card.id = 'ytInstallCard';
      const installFailed = res && res.code === 'INSTALL_FAILED';
      const title = document.createElement('div');
      title.className = 'ytInstallTitle';
      title.textContent = '⚠ ' + txt(installFailed ? 'yt.installFailedTitle' : 'yt.err.noYtdlpTitle');
      card.appendChild(title);
      const desc = document.createElement('div');
      desc.className = 'ytInstallDesc';
      let descText = txt(installFailed ? 'yt.err.installFailed' : 'yt.err.noYtdlpDesc');
      if (installFailed && res) {
        const a = api();
        const reason = a && typeof a.installReason === 'function'
          ? a.installReason({ code: res.installCode || res.code, error: res.error })
          : '';
        if (reason) descText += ' — ' + reason;
        else if (res.error && String(res.error) !== descText) descText += ' — ' + String(res.error);
      }
      desc.textContent = descText;
      card.appendChild(desc);
      const hints = (res && res.hints) || {};
      const lines = [];
      const mac = hints.macos ? ('macOS: ' + hints.macos) : txt('yt.installMac');
      const win = hints.windows ? ('Windows: ' + hints.windows) : txt('yt.installWin');
      lines.push(mac, win);
      for (const line of lines) {
        const h = document.createElement('div');
        h.className = 'ytInstallHint';
        h.textContent = line;
        card.appendChild(h);
      }
      const act = document.createElement('button');
      act.type = 'button';
      act.className = 'ytInstallAct';
      act.id = 'ytInstallGet';
      const snap = api() ? api().snapshot() : null;
      const inst = snap && snap.install;
      const probeOk = !!(snap && snap.probe && snap.probe.ok);
      act.disabled = ytInstallBusyState(inst);
      act.textContent = act.disabled
        ? (inst && inst.state === 'verifying' ? txt('yt.verifying') : txt('yt.installing'))
        : txt(probeOk ? 'yt.updateBtn' : 'yt.installBtn');
      act.addEventListener('click', async (ev) => {
        ev.preventDefault();
        const a = api();
        if (!a) return;
        act.disabled = true;
        const r = await a.installYtdlp();
        if (r && r.ok) {
          const q = String(input.value || '').trim();
          if (q) a.submit(q);
          else render();
        } else {
          render();
        }
      });
      card.appendChild(act);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ytInstallAct ytInstallCheck';
      btn.id = 'ytInstallCheck';
      btn.textContent = txt('yt.installCheck');
      btn.addEventListener('click', async (ev) => {
        ev.preventDefault();
        const a = api();
        if (!a) return;
        btn.disabled = true;
        const pr = await a.probe({ force: true });
        if (pr && pr.ok) {
          const q = String(input.value || '').trim();
          if (q) a.submit(q);
          else render();
        } else {
          render();
        }
      });
      card.appendChild(btn);
      return card;
    }
    function renderToolBar(snap) {
      if (!toolStatus || !toolBtn) return;
      const inst = snap && snap.install;
      const probe = snap && snap.probe;
      const busy = ytInstallBusyState(inst);
      const probeOk = !!(probe && probe.ok);
      const ver = (probeOk && probe.ytdlp && probe.ytdlp.version) ? String(probe.ytdlp.version) : '';
      if (busy) {
        const pct = Number(inst.pct) || 0;
        toolStatus.textContent = inst.state === 'verifying'
          ? txt('yt.verifying')
          : (inst.state === 'downloading' && pct > 0 ? txt('yt.installingPct', { pct }) : txt('yt.installing'));
        toolBtn.disabled = true;
        toolBtn.textContent = inst.state === 'verifying' ? txt('yt.verifying') : txt('yt.installing');
        toolBtn.dataset.state = inst.state;
      } else if (inst && inst.state === 'error') {
        const a = api();
        const reason = a && typeof a.installReason === 'function'
          ? a.installReason({ code: inst.code, error: inst.error })
          : '';
        if (probeOk && ver) toolStatus.textContent = txt('yt.tool.ready', { version: ver }) + (reason ? ' · ' + reason : '');
        else toolStatus.textContent = txt('yt.err.installFailed') + (reason ? ' — ' + reason : '');
        toolBtn.disabled = false;
        toolBtn.textContent = txt(probeOk ? 'yt.updateBtn' : 'yt.installBtn');
        toolBtn.dataset.state = probeOk ? 'update' : 'install';
      } else if (probeOk) {
        toolStatus.textContent = txt('yt.tool.ready', { version: ver || '?' });
        toolBtn.disabled = false;
        toolBtn.textContent = txt('yt.updateBtn');
        toolBtn.dataset.state = 'update';
      } else {
        toolStatus.textContent = txt('yt.tool.missing');
        toolBtn.disabled = false;
        toolBtn.textContent = txt('yt.installBtn');
        toolBtn.dataset.state = 'install';
      }
      if (updateBanner) updateBanner.hidden = !(snap && snap.updateSuggested && !busy);
      if (updateMsg) updateMsg.textContent = txt('yt.updateSuggest');
      if (updateNow) {
        updateNow.disabled = busy;
        updateNow.textContent = busy
          ? (inst && inst.state === 'verifying' ? txt('yt.verifying') : txt('yt.installing'))
          : txt('yt.updateBtn');
      }
    }
    function renderHome(snap) {
      if (snap && snap.probe && snap.probe.ok === false && (snap.probe.code === 'NO_YTDLP' || snap.probe.code === 'NO_PYTHON')) {
        const resEl2 = resEl;
        resEl2.textContent = '';
        const inst = snap && snap.install;
        const failedInstall = !!(inst && inst.state === 'error');
        const cardRes = failedInstall
          ? Object.assign({}, snap.probe, { code: 'INSTALL_FAILED', installCode: inst.code || snap.probe.code, error: inst.error || '' })
          : snap.probe;
        resEl2.appendChild(buildInstallCard(cardRes));
        showView('res');
        setFoot(txt('yt.foot'), true, '');
        return;
      }
      resEl.textContent = '';
      resEl.appendChild(makeMsg(txt('yt.homeTitle'), txt('yt.homeDesc'), false));
      showView('res');
      setFoot(txt('yt.foot'), false, '');
    }
    function renderLoading() {
      resEl.textContent = '';
      const snap = api() ? api().snapshot() : null;
      const kind = snap && snap.loadingKind;
      const key = kind === 'install' ? 'yt.loadingInstall' : (kind === 'resolve' ? 'yt.loadingResolve' : 'yt.loadingSearch');
      resEl.appendChild(makeMsg(txt(key), txt('yt.bgHint'), true));
      showView('res');
      setFoot(txt(key), false, '');
    }
    function renderError(snap) {
      const res = snap && snap.error;
      if (res && (res.code === 'NO_YTDLP' || res.code === 'NO_PYTHON' || res.code === 'INSTALL_FAILED')) {
        resEl.textContent = '';
        resEl.appendChild(buildInstallCard(res));
        showView('res');
        setFoot(txt('yt.foot'), true, '');
        return;
      }
      const a = api();
      const msg = a ? a.errorText(res) : txt('yt.errTitle');
      resEl.textContent = '';
      resEl.appendChild(makeMsg(txt('yt.errTitle'), msg, false));
      showView('res');
      setFoot(msg, true, '');
    }
    function rowBadgeState(item) {
      const a = api();
      if (!a) return { kind: '', text: '' };
      const c = a.cacheEntry(item.id);
      if (c) return { kind: 'ready', text: txt('yt.cached') };
      const s = typeof a.streamState === 'function' ? a.streamState(item.id) : null;
      if (s) {
        if (s.state === 'connecting') return { kind: 'connecting', text: txt('yt.connecting') };
        return { kind: 'buffering', text: txt('yt.bufferingPct', { pct: Math.round(Number(s.pct) || 0) }) };
      }
      const j = a.getJob(item.id);
      if (j && j.state === 'downloading') return { kind: 'downloading', text: txt('yt.downloading') };
      if (j && j.state === 'queued') return { kind: 'queued', text: txt('yt.queued') };
      return { kind: '', text: '' };
    }
    function updateRowEl(row) {
      if (!row || !row._ytItem) return;
      const item = row._ytItem;
      const st = rowBadgeState(item);
      const badge = row.querySelector('.ytBadge');
      if (badge) {
        badge.className = 'ytBadge' + (st.kind ? (' show ' + st.kind) : '');
        badge.textContent = st.text || '';
      }
      const streamBusy = st.kind === 'connecting' || st.kind === 'buffering';
      const dlBtn = row.querySelector('[data-yt-act="download"]');
      if (dlBtn) {
        const busy = st.kind === 'ready' || st.kind === 'downloading' || st.kind === 'queued' || streamBusy;
        dlBtn.disabled = busy;
        dlBtn.textContent = st.kind === 'ready' ? txt('yt.cached') : st.kind === 'downloading' ? txt('yt.downloading') : st.kind === 'queued' ? txt('yt.queued') : txt('yt.download');
      }
      const playBtn = row.querySelector('[data-yt-act="play"]');
      if (playBtn) {
        // Connecting/buffering status + spinner lives in the row badge only; keep the button compact.
        playBtn.disabled = streamBusy;
        playBtn.classList.remove('busy');
        playBtn.textContent = txt('yt.play');
      }
      const qBtn = row.querySelector('[data-yt-act="queue"]');
      if (qBtn) {
        qBtn.textContent = txt('yt.queue');
        qBtn.title = txt('yt.queue');
      }
      row.dataset.state = st.kind || 'idle';
    }
    function updateAllRows() {
      for (const row of panel.querySelectorAll('.ytTrk')) updateRowEl(row);
    }
    function buildRow(item) {
      const row = document.createElement('div');
      row.className = 'ytTrk';
      row.dataset.ytId = String(item.id || '');
      row._ytItem = item;
      const cov = document.createElement('div');
      cov.className = 'ytCov';
      cov.title = item.title || '';
      coverInto(cov, item.thumbnail);
      const meta = document.createElement('div');
      meta.className = 'ytMeta';
      const t = document.createElement('div');
      t.className = 'ytTitle';
      t.textContent = item.title || '—';
      const sub = document.createElement('div');
      sub.className = 'ytSub';
      const bits = [];
      if (item.artist) bits.push(item.artist);
      const dur = fmtDuration(item.duration);
      if (dur) bits.push(dur);
      sub.textContent = bits.join(' · ');
      meta.appendChild(t);
      meta.appendChild(sub);
      const stateWrap = document.createElement('div');
      stateWrap.className = 'ytState';
      const badge = document.createElement('span');
      badge.className = 'ytBadge';
      stateWrap.appendChild(badge);
      const acts = document.createElement('div');
      acts.className = 'ytActs';
      const mkBtn = (act, cls) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ytAct' + (cls ? ' ' + cls : '');
        b.dataset.ytAct = act;
        acts.appendChild(b);
        return b;
      };
      mkBtn('play', 'primary');
      mkBtn('queue', 'ytActQueue');
      mkBtn('download');
      row.appendChild(cov);
      row.appendChild(meta);
      row.appendChild(stateWrap);
      row.appendChild(acts);
      updateRowEl(row);
      return row;
    }
    function renderRows(container, items) {
      if (!container) return;
      container.textContent = '';
      for (const item of items || []) {
        if (!item || !item.id) continue;
        container.appendChild(buildRow(item));
      }
    }
    function wireRowContainer(container) {
      if (!container) return;
      container.addEventListener('click', (ev) => {
        const a = api();
        if (!a) return;
        const row = ev.target && ev.target.closest ? ev.target.closest('.ytTrk') : null;
        if (!row || !row._ytItem) return;
        const item = row._ytItem;
        const b = ev.target.closest('[data-yt-act]');
        const act = b ? b.dataset.ytAct : 'play';
        if (b && b.disabled) return;
        ev.preventDefault();
        if (act === 'play') a.playItem(item).catch(() => {});
        else if (act === 'queue') a.queueItem(item).catch(() => {});
        else if (act === 'download') a.downloadItem(item).catch(() => {});
      });
    }
    function renderResults(snap) {
      const items = snap.items || [];
      showView('res');
      if (!items.length) {
        resEl.textContent = '';
        resEl.appendChild(makeMsg(txt('yt.emptyTitle'), txt('yt.emptyDesc'), false));
        setFoot(txt('yt.foot'), false, '');
        return;
      }
      renderRows(resEl, items);
      setFoot(txt('yt.foot'), false, txt('yt.resultCount', { n: items.length }));
    }
    function renderPlaylist(snap) {
      const pl = snap.playlist || {};
      const items = Array.isArray(pl.items) ? pl.items : (snap.items || []);
      showView('pl');
      if (plTitle) plTitle.textContent = pl.title || 'YouTube Playlist';
      if (plSub) plSub.textContent = [pl.artist || '', txt('yt.playlistMeta', { n: items.length })].filter(Boolean).join(' · ');
      if (plMeta) plMeta.textContent = txt('yt.playlistMeta', { n: items.length });
      coverInto(plCover, pl.thumbnail);
      if (playAllBtn) playAllBtn.disabled = !items.length;
      if (downloadAllBtn) downloadAllBtn.disabled = !items.length;
      if (!items.length) {
        tracksEl.textContent = '';
        tracksEl.appendChild(makeMsg(txt('yt.emptyTitle'), txt('yt.emptyDesc'), false));
      } else {
        renderRows(tracksEl, items);
      }
      setFoot(txt('yt.foot'), false, txt('yt.resultCount', { n: items.length }));
    }
    function renderRecent(snap) {
      if (!recentEl) return;
      recentEl.textContent = '';
      const list = (snap && snap.recent) || [];
      if (!list.length) return;
      const lbl = document.createElement('span');
      lbl.className = 'ytRecentLbl';
      lbl.textContent = txt('yt.recent');
      recentEl.appendChild(lbl);
      for (const q of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'iaChip ytRecentChip';
        b.title = q;
        b.textContent = q;
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          input.value = q;
          if (clearBtn) clearBtn.classList.toggle('show', !!q);
          runSubmit();
        });
        recentEl.appendChild(b);
      }
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'ytRecentClear';
      clr.textContent = txt('common.clearHistory');
      clr.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        if (a) a.clearRecent();
      });
      recentEl.appendChild(clr);
    }
    function render() {
      const a = api();
      if (!a) return;
      const snap = a.snapshot();
      renderRecent(snap);
      renderToolBar(snap);
      if (snap.mode === 'loading') renderLoading();
      else if (snap.mode === 'error') renderError(snap);
      else if (snap.mode === 'results') renderResults(snap);
      else if (snap.mode === 'playlist') renderPlaylist(snap);
      else renderHome(snap);
      if (hintEl) {
        // keep static hint text translated via i18n listener; do not overwrite with dynamic errors here.
      }
      if (submitBtn) submitBtn.disabled = false;
      if (cancelBtn) {
        const showCancel = snap.mode === 'loading';
        cancelBtn.hidden = !showCancel;
        cancelBtn.disabled = false;
        cancelBtn.textContent = txt('yt.cancel');
      }
    }
    function runSubmit() {
      const a = api();
      if (!a) return;
      const raw = String(input.value || '').trim();
      a.submit(raw).catch(() => {});
    }

    wireRowContainer(resEl);
    wireRowContainer(tracksEl);

    if (input) {
      input.addEventListener('input', () => {
        if (clearBtn) clearBtn.classList.toggle('show', !!String(input.value || '').trim());
      });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runSubmit(); }
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        input.value = '';
        clearBtn.classList.remove('show');
        const a = api();
        if (a) a.submit('').catch(() => {});
        try { input.focus(); } catch (e) {}
      });
    }
    if (cancelBtn) {
      cancelBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        if (a && typeof a.cancelSearch === 'function') {
          try { a.cancelSearch(); } catch (e) {}
        }
      });
    }
    if (submitBtn) {
      submitBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        runSubmit();
      });
    }
    if (backBtn) {
      backBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        if (a) {
          if (input) input.value = '';
          if (clearBtn) clearBtn.classList.remove('show');
          a.submit('').catch(() => {});
        }
        showView('res');
      });
    }
    if (playAllBtn) {
      playAllBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        const snap = a && a.snapshot();
        if (a && snap && snap.playlist) a.playAll(snap.playlist.items || []).catch(() => {});
      });
    }
    if (downloadAllBtn) {
      downloadAllBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        const snap = a && a.snapshot();
        if (a && snap && snap.playlist) a.downloadAll(snap.playlist.items || []);
      });
    }

    if (toolBtn) {
      toolBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        if (a && typeof a.installYtdlp === 'function') a.installYtdlp().catch(() => {});
      });
    }
    if (updateNow) {
      updateNow.addEventListener('click', (ev) => {
        ev.preventDefault();
        const a = api();
        if (a && typeof a.installYtdlp === 'function') a.installYtdlp().catch(() => {});
      });
    }
    document.addEventListener('dlmgr:update', () => { try { updateAllRows(); } catch (e) {} });
    document.addEventListener('amv-lang-change', () => {
      try { const a = api(); if (a && typeof a.onLangChange === 'function') a.onLangChange(); } catch (e) {}
    });
    if (api() && typeof api().onChange === 'function') api().onChange(() => { try { render(); } catch (e) {} });

    if (api() && typeof api().markViewReady === 'function') api().markViewReady();
    render();
    const side = document.getElementById('side');
    if (side && side.classList.contains('ytMode')) {
      try { const a = api(); if (a && typeof a.onShow === 'function') a.onShow(); } catch (e) {}
    }
  })();
