  // Library shell: vertical nav, bottom player bar, stage mode transitions.
  (function () {
    'use strict';
    const app = document.getElementById('app');
    const libNav = document.getElementById('libNav');
    const libGlobalSearch = document.getElementById('libGlobalSearch');
    const searchInput = document.getElementById('searchInput');
    const libBarTransport = document.getElementById('libBarTransport');
    const volMount = document.getElementById('libBarVolMount');
    const npShell = document.getElementById('npShell');
    if (!app) return;
    let barTimer = 0;

    function T(k, v) {
      try {
        return window.__amvLang && typeof window.__amvLang.t === 'function' ? window.__amvLang.t(k, v) : k;
      } catch (e) {
        return k;
      }
    }

    function emitMode(mode) {
      if (window.__amvBus && typeof window.__amvBus.emit === 'function') window.__amvBus.emit('ui:mode', { mode: mode });
    }

    function isStage() {
      return app.classList.contains('amv-stage-mode');
    }

    function syncShellAttr() {
      app.setAttribute('data-shell-mode', isStage() ? 'stage' : 'library');
    }

    function openNowPlaying() {
      void app.offsetWidth;
      app.classList.remove('amv-lib-mode');
      app.classList.add('amv-stage-mode');
      syncShellAttr();
      if (npShell) npShell.setAttribute('aria-hidden', 'false');
      if (barTimer) { clearInterval(barTimer); barTimer = 0; }
      emitMode('stage');
      try { window.dispatchEvent(new Event('amv-shell-mode')); } catch (e) {}
    }

    function closeNowPlaying() {
      void app.offsetWidth;
      app.classList.add('amv-lib-mode');
      app.classList.remove('amv-stage-mode');
      syncShellAttr();
      if (npShell) npShell.setAttribute('aria-hidden', 'true');
      emitMode('library');
      try { window.dispatchEvent(new Event('amv-shell-mode')); } catch (e) {}
      try { syncBarMeta(); } catch (e) {}
      syncBarTimer();
    }

    function toggleNowPlaying() {
      if (isStage()) closeNowPlaying();
      else openNowPlaying();
    }

    function focusSearch() {
      const onIa = typeof ia !== 'undefined' && ia && ia.tab === 'ia';
      const onDc = typeof ia !== 'undefined' && ia && ia.tab === 'dc';
      const onYt = typeof ia !== 'undefined' && ia && ia.tab === 'yt';
      let el = searchInput;
      if (onIa) el = document.getElementById('iaSearch');
      else if (onDc) el = document.getElementById('dcCode');
      else if (onYt) el = document.getElementById('ytSearch');
      if (libGlobalSearch && document.activeElement !== libGlobalSearch) {
        libGlobalSearch.focus();
        libGlobalSearch.select();
      }
      if (el) {
        if (libGlobalSearch && libGlobalSearch.value) el.value = libGlobalSearch.value;
        el.focus();
      }
    }

    function syncGlobalSearchFromSide() {
      if (!libGlobalSearch || !searchInput) return;
      if (document.activeElement !== libGlobalSearch) libGlobalSearch.value = searchInput.value || '';
    }

    if (libGlobalSearch && searchInput) {
      libGlobalSearch.addEventListener('input', () => {
        searchInput.value = libGlobalSearch.value;
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      searchInput.addEventListener('input', syncGlobalSearchFromSide);
    }

    function closeBrowseView() {
      try {
        if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.close === 'function') window.__amvLibraryBrowse.close();
      } catch (e) {}
    }

    let libNavActive = '';
    function setLibNavActive(nav) {
      libNavActive = nav || '';
      if (nav !== 'lib-albums' && nav !== 'lib-artists') closeBrowseView();
      if (!libNav) return;
      for (const b of libNav.querySelectorAll('.libNavBtn')) b.classList.toggle('on', !!nav && b.dataset.libNav === nav);
    }

    function deriveModeNav() {
      const side = document.getElementById('side');
      if (side) {
        if (side.classList.contains('iaMode')) return 'online-ia';
        if (side.classList.contains('dcMode')) return 'online-dc';
        if (side.classList.contains('ytMode')) return 'online-yt';
      }
      try {
        if (typeof pl !== 'undefined' && pl && pl.source === 'local') return 'lib-local';
      } catch (e) {}
      if (side && side.classList.contains('favMode')) return 'smart-fav';
      try {
        if (typeof favMode !== 'undefined' && favMode) return 'smart-fav';
      } catch (e) {}
      try {
        const activeMenuPl = document.querySelector('#plMenu .plItem.active[data-guid]');
        if (activeMenuPl && activeMenuPl.dataset.guid) return 'pl-' + activeMenuPl.dataset.guid;
      } catch (e) {}
      try {
        if (typeof pl !== 'undefined' && pl && !pl.allMode && pl.guid) return 'pl-' + pl.guid;
      } catch (e) {}
      return '';
    }

    function syncLibNavFromState() {
      let want = deriveModeNav();
      if (want && want.startsWith('pl-')) {
        const host = document.getElementById('libNavPlaylists');
        const has = host && Array.from(host.querySelectorAll('.libNavBtn')).some((b) => b.dataset.libNav === want);
        if (!has) want = host && host.querySelector('.libNavBtn') ? 'lib-all' : '';
      }
      if (!want) {
        const cur = libNavActive;
        const allActive = !!document.querySelector('#plMenu .plItem.allEntry.active');
        if (!allActive && cur && cur.startsWith('pl-')) {
          const host = document.getElementById('libNavPlaylists');
          if (host && Array.from(host.querySelectorAll('.libNavBtn')).some((b) => b.dataset.libNav === cur)) want = cur;
        }
        if (!want) {
          if (!cur || cur.startsWith('pl-') || cur === 'online-ia' || cur === 'online-dc' || cur === 'online-yt' || cur === 'smart-fav') want = 'lib-all';
          else want = cur;
        }
      }
      setLibNavActive(want);
    }

    function clickTab(tab) {
      closeBrowseView();
      const b = document.querySelector('#sideTabs .seg[data-tab="' + tab + '"]');
      if (b) b.click();
    }

    const LIB_VIEW_ICONS = {
      'lib-all': '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.5h12M4 10h12M4 14.5h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      'online-ia': '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 10h12M10 4c2 2 2 10 0 12" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
      'online-dc': '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 5 3 10l3 5M14 5l3 5-3 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      'online-yt': '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.2 7.6v4.8l4.2-2.4z" fill="currentColor"/></svg>',
    };

    function syncLibTopChrome() {
      const side = document.getElementById('side');
      const icon = document.getElementById('libViewIcon');
      const meta = document.getElementById('libViewMeta');
      if (!side) return;
      const onIa = side.classList.contains('iaMode');
      const onDc = side.classList.contains('dcMode');
      const onYt = side.classList.contains('ytMode');
      if (icon) {
        const navOn = libNav && libNav.querySelector('.libNavBtn.on');
        const nav = navOn ? navOn.dataset.libNav : '';
        const svg = LIB_VIEW_ICONS[nav] || '';
        if (onIa || onDc || onYt) {
          icon.classList.add('hasIco');
          icon.innerHTML = LIB_VIEW_ICONS[onIa ? 'online-ia' : onYt ? 'online-yt' : 'online-dc'] || '';
        } else if (svg) {
          icon.classList.add('hasIco');
          icon.innerHTML = svg;
        } else {
          icon.classList.remove('hasIco');
          icon.innerHTML = '';
        }
      }
      if (meta) {
        if (onIa || onDc || onYt) meta.textContent = '';
        else if (!meta.textContent) meta.textContent = '';
      }
    }

    const NAV_SVG = {
      'lib-all': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.5h12M4 10h12M4 14.5h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      'lib-albums': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="10" r="2.2" fill="currentColor"/></svg>',
      'lib-artists': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="7" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4.5 16.5c.8-3 2.8-4.5 5.5-4.5s4.7 1.5 5.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
      'lib-local': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5 10 4l5 3.5V15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
      'smart-history': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 6.5v4l2.5 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
      'smart-top': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M6 8l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      'smart-fav': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16.2 4.4 9.8a4 4 0 0 1 5.6-5.7l.1.1.1-.1a4 4 0 0 1 5.6 5.7z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
      'smart-new': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
      'online-ia': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 10h12M10 4c2 2 2 10 0 12" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
      'online-dc': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 5 3 10l3 5M14 5l3 5-3 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      'online-yt': '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.2 7.6v4.8l4.2-2.4z" fill="currentColor"/></svg>',
      playlist: '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="15" cy="14" r="2.2" fill="currentColor"/></svg>',
      settings: '<svg class="libNavIco" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 3.2v2.1M10 14.7v2.1M3.2 10h2.1M14.7 10h2.1M5.2 5.2l1.5 1.5M13.3 13.3l1.5 1.5M14.8 5.2l-1.5 1.5M6.7 13.3l-1.5 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    };
    const LIB_PL_EDIT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5l.9-4.1L15.8 5a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.6 18.6zM14 6.8l3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const LIB_PL_TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 11.2A1.8 1.8 0 0 0 9.1 20h5.8a1.8 1.8 0 0 0 1.8-1.8L17.5 7M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    function cpApi() {
      return window.__amvCustomPlaylists || null;
    }

    const libPlModalEl = document.getElementById('libPlModal');
    const libPlModalBackdrop = document.getElementById('libPlModalBackdrop');
    const libPlModalTitle = document.getElementById('libPlModalTitle');
    const libPlModalMsg = document.getElementById('libPlModalMsg');
    const libPlModalInput = document.getElementById('libPlModalInput');
    const libPlModalErr = document.getElementById('libPlModalErr');
    const libPlModalCancel = document.getElementById('libPlModalCancel');
    const libPlModalOk = document.getElementById('libPlModalOk');
    let libPlModalState = null;
    let libPlModalBusy = false;

    function setLibPlModalErr(msg) {
      if (!libPlModalErr) return;
      const on = !!msg;
      libPlModalErr.textContent = msg || '';
      libPlModalErr.classList.toggle('show', on);
    }

    function paintLibPlModal() {
      const st = libPlModalState;
      if (!st || !libPlModalTitle || !libPlModalOk || !libPlModalCancel || !libPlModalInput || !libPlModalMsg) return;
      libPlModalCancel.textContent = T('shell.plModal.cancel');
      if (st.mode === 'create') {
        libPlModalTitle.textContent = T('shell.plModal.createTitle');
        libPlModalMsg.hidden = true;
        libPlModalInput.hidden = false;
        libPlModalInput.placeholder = T('shell.plModal.namePlaceholder');
        libPlModalInput.value = st.value || '';
        libPlModalOk.textContent = T('common.create');
        libPlModalOk.classList.remove('danger');
        libPlModalOk.classList.add('primary');
      } else if (st.mode === 'rename') {
        libPlModalTitle.textContent = T('shell.plModal.renameTitle');
        libPlModalMsg.hidden = true;
        libPlModalInput.hidden = false;
        libPlModalInput.placeholder = T('shell.plModal.namePlaceholder');
        libPlModalInput.value = st.value || '';
        libPlModalOk.textContent = T('common.save');
        libPlModalOk.classList.remove('danger');
        libPlModalOk.classList.add('primary');
      } else {
        libPlModalTitle.textContent = T('shell.plModal.deleteConfirm', { name: st.name || '' });
        libPlModalMsg.hidden = true;
        libPlModalInput.hidden = true;
        libPlModalOk.textContent = T('shell.plModal.delete');
        libPlModalOk.classList.remove('primary');
        libPlModalOk.classList.add('danger');
      }
      setLibPlModalErr('');
      libPlModalOk.disabled = !!libPlModalBusy;
    }

    function closeLibPlModal() {
      libPlModalState = null;
      libPlModalBusy = false;
      if (libPlModalEl) {
        libPlModalEl.classList.remove('open');
        libPlModalEl.setAttribute('aria-hidden', 'true');
      }
      setLibPlModalErr('');
    }

    function openLibPlModal(mode, ctx) {
      if (!libPlModalEl) return;
      const c = ctx || {};
      libPlModalState = {
        mode: mode || 'create',
        guid: c.guid || '',
        name: c.name || '',
        value: mode === 'rename' ? (c.name || '') : '',
      };
      libPlModalBusy = false;
      paintLibPlModal();
      libPlModalEl.classList.add('open');
      libPlModalEl.setAttribute('aria-hidden', 'false');
      if (mode !== 'delete' && libPlModalInput) {
        setTimeout(() => {
          if (!libPlModalState || libPlModalState.mode !== mode) return;
          libPlModalInput.focus();
          if (mode === 'rename') libPlModalInput.select();
        }, 0);
      } else if (libPlModalOk) {
        setTimeout(() => { if (libPlModalState && libPlModalState.mode === 'delete') libPlModalOk.focus(); }, 0);
      }
    }

    async function submitLibPlModal() {
      if (!libPlModalState || libPlModalBusy) return;
      const api = cpApi();
      if (!api) return;
      const st = libPlModalState;
      if (st.mode === 'delete') {
        const x = api.findByGuid(st.guid) || { guid: st.guid, name: st.name };
        libPlModalBusy = true;
        paintLibPlModal();
        try {
          await api.deletePlaylistByGuid(x);
          closeLibPlModal();
          refreshLibPlaylists();
          const vt = document.getElementById('libViewTitle');
          if (vt && libNavActive && libNavActive.startsWith('pl-') && libNavActive === 'pl-' + st.guid) {
            vt.textContent = T('shell.allTracks');
          }
          syncLibNavFromState();
        } finally {
          libPlModalBusy = false;
        }
        return;
      }
      const raw = libPlModalInput ? libPlModalInput.value : (st.value || '');
      if (st.mode === 'create') {
        libPlModalBusy = true;
        paintLibPlModal();
        const res = await api.createPlaylistByName(raw);
        libPlModalBusy = false;
        if (!res || !res.ok) {
          setLibPlModalErr((res && res.error) || T('plerr.createFail'));
          paintLibPlModal();
          if (libPlModalInput) libPlModalInput.focus();
          return;
        }
        closeLibPlModal();
        refreshLibPlaylists();
        const nav = 'pl-' + res.guid;
        setLibNavActive(nav);
        const vt = document.getElementById('libViewTitle');
        if (vt) vt.textContent = res.name || st.name || '';
        syncLibTopChrome();
        return;
      }
      if (st.mode === 'rename') {
        const x = api.findByGuid(st.guid);
        if (!x) { setLibPlModalErr(T('plerr.renameFail')); return; }
        libPlModalBusy = true;
        paintLibPlModal();
        const res = await api.renamePlaylistEntry(x, raw);
        libPlModalBusy = false;
        if (!res || !res.ok) {
          setLibPlModalErr((res && res.error) || T('plerr.renameFail'));
          paintLibPlModal();
          if (libPlModalInput) libPlModalInput.focus();
          return;
        }
        closeLibPlModal();
        refreshLibPlaylists();
        if (libNavActive === 'pl-' + st.guid) {
          const vt = document.getElementById('libViewTitle');
          if (vt && res.name) vt.textContent = res.name;
        }
        syncLibTopChrome();
      }
    }

    if (libPlModalBackdrop) {
      libPlModalBackdrop.addEventListener('click', (ev) => {
        ev.preventDefault();
        if (!libPlModalBusy) closeLibPlModal();
      });
    }
    if (libPlModalCancel) {
      libPlModalCancel.addEventListener('click', (ev) => {
        ev.preventDefault();
        if (!libPlModalBusy) closeLibPlModal();
      });
    }
    if (libPlModalOk) {
      libPlModalOk.addEventListener('click', (ev) => {
        ev.preventDefault();
        submitLibPlModal().catch((e) => console.error(e));
      });
    }
    if (libPlModalInput) {
      libPlModalInput.addEventListener('input', () => {
        if (libPlModalState) libPlModalState.value = libPlModalInput.value;
        setLibPlModalErr('');
      });
      libPlModalInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); submitLibPlModal().catch((e) => console.error(e)); }
        else if (ev.key === 'Escape' || ev.key === 'Esc') { ev.preventDefault(); ev.stopPropagation(); if (!libPlModalBusy) closeLibPlModal(); }
      });
    }
    document.addEventListener('keydown', (ev) => {
      if (!libPlModalEl || !libPlModalEl.classList.contains('open')) return;
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        if (libPlModalBusy) return;
        ev.preventDefault();
        ev.stopPropagation();
        closeLibPlModal();
      }
    }, true);
    document.addEventListener('amv-lang-change', () => {
      if (libPlModalEl && libPlModalEl.classList.contains('open')) paintLibPlModal();
    });

    const libNavDlState = new Map();

    function libNavDlChannels(btn) {
      const raw = btn && btn.dataset.libDlCh ? String(btn.dataset.libDlCh) : '';
      if (raw) return raw.split(',').map((s) => s.trim()).filter(Boolean);
      const nav = btn && btn.dataset.libNav;
      if (nav === 'online-ia') return ['archive'];
      if (nav === 'online-dc') return ['downcode', 'gdrive', 'transfer.it'];
      if (nav === 'online-yt') return ['youtube'];
      return [];
    }

    function aggregateForNavBtn(btn) {
      const ch = libNavDlChannels(btn);
      if (!ch.length) return { active: false, pct: 0, badge: '' };
      if (typeof syncStatusChannelAggregate === 'function') return syncStatusChannelAggregate(ch);
      try {
        if (window.__amvSyncStatus && typeof window.__amvSyncStatus.channelAggregate === 'function') {
          return window.__amvSyncStatus.channelAggregate(ch);
        }
      } catch (e) {}
      return { active: false, pct: 0, badge: '' };
    }

    function paintLibNavDownload(btn, agg) {
      if (!btn) return;
      const st = agg && agg.active ? agg : { active: false, pct: 0, badge: '' };
      const key = btn.dataset.libNav || '';
      const prev = libNavDlState.get(key);
      if (prev && prev.active === st.active && prev.pct === st.pct && prev.badge === st.badge) return;
      libNavDlState.set(key, { active: !!st.active, pct: st.pct || 0, badge: st.badge || '' });
      btn.classList.toggle('libNav-dl-active', !!st.active);
      const bar = btn.querySelector('.libNavDlBar > i');
      const pct = st.active ? Math.max(0, Math.min(100, Number(st.pct) || 0)) : 0;
      const width = pct + '%';
      if (bar && bar.style.width !== width) bar.style.width = width;
      const badge = btn.querySelector('.libNavDlPct');
      const txt = st.active ? String(st.badge || pct + '%') : '';
      if (badge && badge.textContent !== txt) badge.textContent = txt;
    }

    function paintLibNavDownloads() {
      if (!libNav) return;
      for (const btn of libNav.querySelectorAll('.libNavBtn[data-lib-dl-ch], .libNavBtn[data-lib-nav="online-ia"], .libNavBtn[data-lib-nav="online-dc"], .libNavBtn[data-lib-nav="online-yt"]')) {
        paintLibNavDownload(btn, aggregateForNavBtn(btn));
      }
    }

    function decorateNavButtons() {
      if (!libNav) return;
      const settingsBtn = document.getElementById('libNavSettings');
      const btns = settingsBtn ? [...libNav.querySelectorAll('.libNavBtn[data-lib-nav]'), settingsBtn] : libNav.querySelectorAll('.libNavBtn[data-lib-nav]');
      for (const b of btns) {
        if (b.querySelector('.libNavIco')) continue;
        const key = b === settingsBtn ? 'settings' : String(b.dataset.libNav || '');
        const svg = NAV_SVG[key.startsWith('pl-') ? 'playlist' : key] || NAV_SVG.playlist;
        b.insertAdjacentHTML('afterbegin', svg);
      }
    }

    async function selectPlaylistByGuid(guid) {
      if (!guid) return false;
      const esc = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(guid) : String(guid).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const item = document.querySelector('#plMenu .plItem[data-guid="' + esc + '"]');
      if (item) { item.click(); return true; }
      return false;
    }

    async function handleNav(nav) {
      setLibNavActive(nav);
      const titleEl = document.getElementById('libViewTitle');
      const metaEl = document.getElementById('libViewMeta');
      if (nav !== 'lib-albums' && nav !== 'lib-artists') {
        try {
          if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.close === 'function') window.__amvLibraryBrowse.close();
        } catch (e) {}
      }
      try {
        if (nav && nav.startsWith('pl-')) {
          clickTab('lib');
          const guid = nav.slice(3);
          await selectPlaylistByGuid(guid);
          syncLibTopChrome();
          return;
        }
        if (nav === 'lib-all' || nav === 'smart-new') {
          clickTab('lib');
          const ae = document.querySelector('#plMenu .allEntry');
          if (ae) ae.click();
          if (titleEl) titleEl.textContent = T('shell.allTracks');
          if (metaEl) metaEl.textContent = T(nav === 'smart-new' ? 'shell.recentlyAdded' : '');
        } else if (nav === 'lib-local') {
          clickTab('lib');
          if (window.__amvPlaylist && typeof window.__amvPlaylist.activateSource === 'function') {
            await window.__amvPlaylist.activateSource('local');
          }
          setLibNavActive('lib-local');
          if (titleEl) titleEl.textContent = T('shell.localFiles');
          if (metaEl) metaEl.textContent = '';
        } else if (nav === 'lib-albums' || nav === 'lib-artists') {
          clickTab('lib');
          try {
            if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.open === 'function') {
              window.__amvLibraryBrowse.open(nav === 'lib-artists' ? 'artists' : 'albums');
            }
          } catch (e) { console.error(e); }
          if (titleEl) titleEl.textContent = nav === 'lib-albums' ? T('shell.albums') : T('shell.artists');
          if (metaEl) metaEl.textContent = '';
        } else if (nav === 'smart-fav') {
          clickTab('lib');
          const fe = document.querySelector('#plMenu .favEntry');
          if (fe) fe.click();
          if (titleEl) titleEl.textContent = T('shell.favorites');
          if (metaEl) metaEl.textContent = '';
        } else if (nav === 'smart-history' || nav === 'smart-top') {
          clickTab('lib');
          const ae = document.querySelector('#plMenu .allEntry');
          if (ae) ae.click();
          if (titleEl) titleEl.textContent = nav === 'smart-history' ? T('shell.recentlyPlayed') : T('shell.mostPlayed');
          if (metaEl) metaEl.textContent = T('shell.smartListHint');
        } else if (nav === 'online-ia') {
          clickTab('ia');
          if (titleEl) titleEl.textContent = T('tabs.archive');
          if (metaEl) metaEl.textContent = '';
        } else if (nav === 'online-dc') {
          clickTab('dc');
          if (titleEl) titleEl.textContent = T('tabs.downcode');
          if (metaEl) metaEl.textContent = '';
        } else if (nav === 'online-yt') {
          clickTab('yt');
          if (titleEl) titleEl.textContent = T('tabs.youtube');
          if (metaEl) metaEl.textContent = '';
        }
        syncLibTopChrome();
      } catch (e) {
        console.error(e);
      }
    }

    if (libNav) {
      libNav.addEventListener('click', (ev) => {
        const b = ev.target.closest('.libNavBtn');
        if (b && b.dataset.libNav) handleNav(b.dataset.libNav);
      });
    }
    const plNew = document.getElementById('libNavPlNew');
    if (plNew) {
      plNew.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openLibPlModal('create');
      });
    }

    // ---- bottom player bar: live mirror of the stage (#info / #seekRow / transport) ----
    const clonedRoots = [];
    function uniquifyClone(root) {
      for (const el of root.querySelectorAll('[id]')) el.id = 'libClone_' + el.id;
      if (root.id) root.id = 'libClone_' + root.id;
    }

    function cloneControls() {
      const ctlSrc = document.querySelector('#info .ctlGroup');
      if (libBarTransport && ctlSrc && !libBarTransport.childElementCount) {
        const clone = ctlSrc.cloneNode(true);
        for (const srcBtn of ctlSrc.querySelectorAll('button[id]')) {
          const cBtn = clone.querySelector('#' + srcBtn.id);
          if (cBtn) cBtn.addEventListener('click', (ev) => { ev.preventDefault(); srcBtn.click(); });
        }
        uniquifyClone(clone);
        libBarTransport.appendChild(clone);
        clonedRoots.push(clone);
      }
      const volSrc = document.querySelector('#info .volGroup');
      if (volMount && volSrc && !volMount.childElementCount) {
        const vClone = volSrc.cloneNode(true);
        const muteSrc = volSrc.querySelector('#btnMute');
        const muteC = vClone.querySelector('#btnMute');
        if (muteSrc && muteC) muteC.addEventListener('click', (ev) => { ev.preventDefault(); muteSrc.click(); });
        const trackC = vClone.querySelector('#volTrack');
        uniquifyClone(vClone);
        volMount.appendChild(vClone);
        clonedRoots.push(vClone);
        if (trackC) wireCloneVolume(trackC);
      }
    }

    function bridgeInvoke(method, params) {
      try {
        if (window.fb2k && typeof window.fb2k.invoke === 'function') return window.fb2k.invoke(method, params || {}).catch(() => null);
      } catch (e) {}
      return Promise.resolve(null);
    }

    function wireCloneVolume(trackC) {
      let dragging = false;
      const fillC = () => document.getElementById('libClone_volFill');
      const thumbC = () => document.getElementById('libClone_volThumb');
      const dbC = () => document.getElementById('libClone_volDb');
      const pctFrom = (ev) => {
        const rect = trackC.getBoundingClientRect();
        if (!rect.width) return 0;
        return Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
      };
      const paint = (pct) => {
        const f = fillC(), th = thumbC(), db = dbC();
        if (f) f.style.width = pct.toFixed(1) + '%';
        if (th) th.style.left = pct.toFixed(1) + '%';
        if (db) {
          if (pct <= 0) db.textContent = '-\u221e dB';
          else db.textContent = (20 * Math.log10(pct / 100)).toFixed(1) + ' dB';
        }
      };
      let lastSent = 0;
      const send = (pct) => {
        lastSent = performance.now();
        paint(pct);
        bridgeInvoke('playback.setVolume', { volume: Math.round(pct * 10) / 10 });
      };
      trackC.addEventListener('pointerdown', (ev) => {
        dragging = true;
        trackC.classList.add('dragging');
        try { trackC.setPointerCapture(ev.pointerId); } catch (e) {}
        send(pctFrom(ev));
        ev.preventDefault();
      });
      trackC.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        const pct = pctFrom(ev);
        paint(pct);
        if (performance.now() - lastSent > 30) send(pct);
      });
      const end = (ev) => {
        if (!dragging) return;
        dragging = false;
        trackC.classList.remove('dragging');
        send(pctFrom(ev));
        setTimeout(syncBarMeta, 160);
      };
      trackC.addEventListener('pointerup', end);
      trackC.addEventListener('pointercancel', () => {
        dragging = false;
        trackC.classList.remove('dragging');
      });
      trackC.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        const f = fillC();
        const cur = f ? parseFloat(f.style.width) || 0 : 0;
        send(Math.max(0, Math.min(100, cur + (ev.deltaY < 0 ? 3 : -3))));
      }, { passive: false });
      trackC._dragging = () => dragging;
      return paint;
    }

    function wireBarSeek() {
      const tr = document.getElementById('libBarSeekTrack');
      if (!tr) return;
      let dragging = false;
      const ratio = (ev) => {
        const rect = tr.getBoundingClientRect();
        if (!rect.width) return 0;
        return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      };
      const paint = (r) => {
        const f = document.getElementById('libBarSeekFill'), th = document.getElementById('libBarSeekThumb');
        if (f) f.style.width = (r * 100).toFixed(2) + '%';
        if (th) th.style.left = (r * 100).toFixed(2) + '%';
      };
      tr.addEventListener('pointerdown', (ev) => {
        if (!(barDur > 0)) return;
        dragging = true;
        try { tr.setPointerCapture(ev.pointerId); } catch (e) {}
        paint(ratio(ev));
        ev.preventDefault();
      });
      tr.addEventListener('pointermove', (ev) => { if (dragging) paint(ratio(ev)); });
      tr.addEventListener('pointerup', (ev) => {
        if (!dragging) return;
        dragging = false;
        if (barDur > 0) bridgeInvoke('playback.setPosition', { position: ratio(ev) * barDur });
        setTimeout(syncBarMeta, 120);
      });
      tr.addEventListener('pointercancel', () => { dragging = false; });
      tr._dragging = () => dragging;
    }
    let barDur = 0;

    function wireBarButtons() {
      const map = [
        ['libBarArtBtn', openNowPlaying],
        ['libBarStageBtn', openNowPlaying],
        ['npCollapseBtn', closeNowPlaying],
      ];
      for (const [id, fn] of map) {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', (ev) => { ev.preventDefault(); fn(); });
      }
      const meta = document.querySelector('.libBarMeta');
      if (meta) meta.addEventListener('click', (ev) => {
        if (ev.target.closest('#libBarSeekTrack')) return;
        openNowPlaying();
      });
      const lyr = document.getElementById('libBarLyrics');
      if (lyr) lyr.addEventListener('click', () => { const b = document.getElementById('lyricsBtn'); if (b) b.click(); });
      const q = document.getElementById('libBarQueue');
      if (q) q.addEventListener('click', () => {
        openNowPlaying();
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.setQueuePanelOpen === 'function') window.__amvNowPlaying.setQueuePanelOpen(true);
        else { const p = document.getElementById('npQueuePanel'); if (p) p.classList.add('open'); }
      });
      const fav = document.getElementById('libBarFav');
      if (fav) fav.addEventListener('click', () => { const b = document.getElementById('favNowBtn'); if (b) b.click(); setTimeout(syncBarMeta, 250); });
      const out = document.getElementById('libBarOutDev');
      if (out) out.addEventListener('click', () => { const b = document.getElementById('outDevBtn'); if (b) b.click(); });
    }

    function liveArtSrc() {
      for (const id of ['art', 'coverArt']) {
        const el = document.getElementById(id);
        if (el && el.getAttribute('src') && el.style.display !== 'none') return el.getAttribute('src');
      }
      return '';
    }

    function badgeText() {
      const badges = document.getElementById('badges');
      if (!badges) return '';
      const parts = [];
      for (const b of badges.children) {
        if (/bufBadge|upgBadge|aqPill/.test(b.id || '')) continue;
        const t = (b.textContent || '').trim();
        if (t) parts.push(t);
      }
      if (!parts.length) {
        const t = (badges.textContent || '').trim();
        return t;
      }
      return parts.join(' \u00b7 ');
    }

    function mirrorAttrs(src, dst) {
      if (!src || !dst) return;
      if (dst.className !== src.className) dst.className = src.className;
      for (const a of ['title', 'aria-pressed', 'aria-label', 'disabled']) {
        const v = src.getAttribute(a);
        if (v == null) { if (dst.hasAttribute(a)) dst.removeAttribute(a); }
        else if (dst.getAttribute(a) !== v) dst.setAttribute(a, v);
      }
    }

    function mirrorStyles(srcRoot, cloneRoot) {
      // mirror inline display of svg icons + inline width/left of fills/thumbs + text of readouts
      const srcIds = srcRoot.querySelectorAll('[id]');
      for (const s of srcIds) {
        const c = cloneRoot.querySelector('#libClone_' + s.id);
        if (!c) continue;
        if (c.style.display !== s.style.display) c.style.display = s.style.display;
        if (c.style.width !== s.style.width) c.style.width = s.style.width;
        if (c.style.left !== s.style.left) c.style.left = s.style.left;
        if (s.children.length === 0 && c.textContent !== s.textContent) c.textContent = s.textContent;
        const sc = s.getAttribute('class') || '', cc = c.getAttribute('class') || '';
        if (cc !== sc && s.tagName !== 'BUTTON') { if (sc) c.setAttribute('class', sc); else c.removeAttribute('class'); }
      }
      for (const s of srcRoot.querySelectorAll('button[id]')) {
        const c = cloneRoot.querySelector('#libClone_' + s.id);
        mirrorAttrs(s, c);
      }
      if (srcRoot.tagName === 'BUTTON') {
        // n/a
      }
    }

    function syncBarMeta() {
      const t = document.getElementById('title');
      const sub = document.getElementById('sub');
      const bt = document.getElementById('libBarTitle');
      const ba = document.getElementById('libBarArtist');
      const thumb = document.getElementById('libBarThumb');
      const fmt = document.getElementById('libBarFmt');
      const outName = document.getElementById('libBarOutName');
      const od = document.getElementById('outDevName');
      if (bt && t && bt.textContent !== (t.textContent || '\u2014')) bt.textContent = t.textContent || '\u2014';
      if (ba && sub && ba.textContent !== (sub.textContent || '')) ba.textContent = sub.textContent || '';
      if (thumb) {
        const src = liveArtSrc();
        if ((thumb.dataset.artSrc || '') !== src) {
          thumb.dataset.artSrc = src;
          thumb.classList.toggle('hasArt', !!src);
          const applyBg = (u) => {
            thumb.style.backgroundImage = u ? 'url("' + String(u).replace(/"/g, '%22') + '")' : '';
          };
          if (src && window.__amvArtCache && typeof window.__amvArtCache.resolve === 'function' &&
            window.__amvArtCache.isCacheable(src)) {
            const pending = src;
            window.__amvArtCache.resolve(src).then((u) => {
              if (thumb.dataset.artSrc !== pending) return;
              applyBg(u || pending);
            }).catch(() => applyBg(src));
          } else applyBg(src);
        }
      }
      if (fmt) {
        const txt = badgeText();
        if (fmt.textContent !== txt) fmt.textContent = txt;
        fmt.style.display = txt ? '' : 'none';
      }
      if (outName && od) {
        const nm = (od.textContent || '').trim();
        if (outName.textContent !== nm) outName.textContent = nm;
        const ob = document.getElementById('outDevBtn'), lb = document.getElementById('libBarOutDev');
        if (ob && lb && ob.title && lb.title !== ob.title) lb.title = ob.title;
      }
      const fav = document.getElementById('libBarFav'), favSrc = document.getElementById('favNowBtn');
      if (fav && favSrc) {
        const on = favSrc.classList.contains('on');
        fav.classList.toggle('on', on);
        const glyph = on ? '\u2665' : '\u2661';
        if (fav.textContent !== glyph) fav.textContent = glyph;
        fav.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (favSrc.title && fav.title !== favSrc.title) fav.title = favSrc.title;
      }
      const ctlSrc = document.querySelector('#info .ctlGroup');
      const volSrc = document.querySelector('#info .volGroup');
      if (libBarTransport && ctlSrc && libBarTransport.firstElementChild) mirrorStyles(ctlSrc, libBarTransport.firstElementChild);
      const volTrackC = document.getElementById('libClone_volTrack');
      const volDragging = !!(volTrackC && volTrackC._dragging && volTrackC._dragging());
      if (volMount && volSrc && volMount.firstElementChild && !volDragging) mirrorStyles(volSrc, volMount.firstElementChild);
      // seek / time
      const tr = document.getElementById('libBarSeekTrack');
      const dragging = tr && tr._dragging ? tr._dragging() : false;
      const sf = document.getElementById('seekFill');
      const tc = document.getElementById('tCur'), td = document.getElementById('tDur');
      const pct = sf ? (parseFloat(sf.style.width) || 0) : 0;
      if (!dragging) {
        const f = document.getElementById('libBarSeekFill'), th = document.getElementById('libBarSeekThumb');
        const pctStr = pct.toFixed(2) + '%';
        if (f && f.style.width !== pctStr) f.style.width = pctStr;
        if (th && th.style.left !== pctStr) th.style.left = pctStr;
      }
      const bc = document.getElementById('libBarCur'), bd = document.getElementById('libBarDur');
      if (bc && tc && bc.textContent !== tc.textContent) bc.textContent = tc.textContent;
      if (bd && td) {
        if (bd.textContent !== td.textContent) bd.textContent = td.textContent;
        barDur = parseTime(td.textContent);
      }
    }

    function parseTime(s) {
      const parts = String(s || '').trim().split(':').map((x) => parseInt(x, 10));
      if (!parts.length || parts.some((x) => !Number.isFinite(x))) return 0;
      return parts.reduce((a, x) => a * 60 + x, 0);
    }

    let syncQueued = false;
    function scheduleSync() {
      if (syncQueued || document.hidden || isStage()) return;
      syncQueued = true;
      requestAnimationFrame(() => { syncQueued = false; try { syncBarMeta(); } catch (e) { console.error(e); } });
    }

    function barWanted() {
      if (document.hidden || isStage()) return false;
      const live = window.__amvLive;
      return !!(live && live.state === 'playing');
    }
    function syncBarTimer() {
      if (barWanted()) {
        if (!barTimer) {
          barTimer = setInterval(() => {
            if (!barWanted()) {
              if (barTimer) { clearInterval(barTimer); barTimer = 0; }
              scheduleSync();
              return;
            }
            scheduleSync();
          }, 500);
        }
      } else if (barTimer) {
        clearInterval(barTimer);
        barTimer = 0;
      }
    }

    function observeStage() {
      if (typeof MutationObserver !== 'function') return;
      const mo = new MutationObserver((records) => {
        for (const r of records) {
          const t = r.target;
          // seekFill/seekThumb style writes happen at up to 10 Hz during playback; the
          // library bar is mirrored on a timer, so ignore those per-frame noise records.
          if (t && (t.id === 'seekFill' || t.id === 'seekThumb')) continue;
          scheduleSync();
          return;
        }
      });
      const opts = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'src', 'title', 'aria-pressed'] };
      for (const id of ['info', 'seekRow', 'art', 'coverArt', 'outDevBtn']) {
        const el = document.getElementById(id);
        if (el) mo.observe(el, id === 'art' || id === 'coverArt' ? { attributes: true, attributeFilter: ['style', 'src'] } : opts);
      }
    }

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && isStage()) {
        if (ev.defaultPrevented) return;
        ev.preventDefault();
        const sleepPop = document.getElementById('sleepPop');
        if (sleepPop && sleepPop.classList.contains('open')) { sleepPop.classList.remove('open'); return; }
        const panel = document.getElementById('npQueuePanel');
        if (window.innerWidth < 960 && panel && panel.classList.contains('open')) { window.__amvNowPlaying.setQueuePanelOpen(false); return; }
        closeNowPlaying();
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && (ev.key === 'k' || ev.key === 'K')) {
        ev.preventDefault();
        focusSearch();
      }
    });

    window.__amvShell = {
      openNowPlaying,
      closeNowPlaying,
      toggleNowPlaying,
      mode: () => (isStage() ? 'stage' : 'library'),
      focusSearch,
      setLibNav: handleNav,
      refreshPlaylists: refreshLibPlaylists,
      syncTopChrome: syncLibTopChrome,
      paintNavDownloads: paintLibNavDownloads,
      barTimerActive: () => !!barTimer,
    };

    if (window.__amvNowPlaying) {
      Object.assign(window.__amvNowPlaying, { openNowPlaying, closeNowPlaying, toggleNowPlaying });
    }

    try {
      const onSync = () => { try { paintLibNavDownloads(); } catch (e) {} };
      if (window.__amvBus && typeof window.__amvBus.on === 'function') {
        window.__amvBus.on('sync:status', onSync);
        window.__amvBus.on('sync:complete', onSync);
        window.__amvBus.on('sync:error', onSync);
      } else if (window.__amvSyncStatus && typeof window.__amvSyncStatus.on === 'function') {
        window.__amvSyncStatus.on('sync:status', onSync);
        window.__amvSyncStatus.on('sync:complete', onSync);
        window.__amvSyncStatus.on('sync:error', onSync);
      }
    } catch (e) {}

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleSync();
      syncBarTimer();
    });
    try {
      if (window.__amvBus && typeof window.__amvBus.on === 'function') {
        window.__amvBus.on('np:synced', () => { scheduleSync(); syncBarTimer(); });
      }
    } catch (e) {}

    window.addEventListener('load', () => {
      syncShellAttr();
      decorateNavButtons();
      paintLibNavDownloads();
      cloneControls();
      wireBarButtons();
      wireBarSeek();
      syncBarMeta();
      observeStage();
      syncBarTimer();
      refreshLibPlaylists();
      syncLibTopChrome();
      const side = document.getElementById('side');
      if (side && typeof MutationObserver === 'function') {
        const tabMo = new MutationObserver(() => { syncLibNavFromState(); syncLibTopChrome(); });
        tabMo.observe(side, { attributes: true, attributeFilter: ['class'] });
      }
      document.addEventListener('amv-lang-change', decorateNavButtons);
    });

    function playlistSidebarSelect(guid, label, libNav) {
      return async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeBrowseView();
        clickTab('lib');
        if (guid) await selectPlaylistByGuid(guid);
        setLibNavActive(libNav);
        const vt = document.getElementById('libViewTitle');
        if (vt) vt.textContent = label;
        syncLibTopChrome();
      };
    }

    function appendSidebarPlaylistRow(host, x, fallbackItem) {
      const guid = (x && x.guid) || (fallbackItem && fallbackItem.dataset.guid) || '';
      const name = (x && x.name) || ((fallbackItem && fallbackItem.querySelector('.nm')) ? fallbackItem.querySelector('.nm').textContent : '') || 'Playlist';
      const libNav = 'pl-' + (guid || name);
      const row = document.createElement('div');
      row.className = 'libNavPlRow';
      if (guid) row.dataset.guid = guid;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'libNavBtn';
      btn.dataset.libNav = libNav;
      const lbl = document.createElement('span');
      lbl.className = 'libNavLblTxt';
      lbl.textContent = name;
      btn.appendChild(lbl);
      btn.addEventListener('click', playlistSidebarSelect(guid, name, libNav));
      row.appendChild(btn);
      const api = cpApi();
      const canManage = x ? api && api.canManagePlaylist(x) : !!(fallbackItem && fallbackItem.querySelector('.plRenameBtn'));
      if (canManage && guid) {
        const acts = document.createElement('span');
        acts.className = 'libNavPlActs';
        const ren = document.createElement('button');
        ren.type = 'button';
        ren.className = 'libNavPlAct libNavPlRen';
        ren.title = T('plmenu.renameTitle');
        ren.setAttribute('data-i18n-title', 'plmenu.renameTitle');
        ren.innerHTML = LIB_PL_EDIT_SVG;
        ren.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          openLibPlModal('rename', { guid, name });
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'libNavPlAct libNavPlDel';
        del.title = T('plmenu.deleteTitle');
        del.setAttribute('data-i18n-title', 'plmenu.deleteTitle');
        del.innerHTML = LIB_PL_TRASH_SVG;
        del.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          openLibPlModal('delete', { guid, name });
        });
        acts.appendChild(ren);
        acts.appendChild(del);
        row.appendChild(acts);
      }
      host.appendChild(row);
    }

    function refreshLibPlaylists() {
      const host = document.getElementById('libNavPlaylists');
      const menu = document.getElementById('plMenu');
      if (!host) return;
      host.textContent = '';
      const api = cpApi();
      const lists = api ? (api.getLists() || []).filter((x) => x && x.guid && x.name !== 'Yêu thích') : [];
      if (lists.length) {
        for (const x of lists) appendSidebarPlaylistRow(host, x, null);
      } else if (menu) {
        for (const item of menu.querySelectorAll('.plItem:not(.allEntry):not(.favEntry):not(.editing)')) {
          if (item.classList.contains('plCreateWrap') || !item.querySelector('.nm')) continue;
          appendSidebarPlaylistRow(host, null, item);
        }
      }
      decorateNavButtons();
      syncLibNavFromState();
    }
    const pickBtn = document.getElementById('plPickBtn');
    if (pickBtn) pickBtn.addEventListener('click', () => setTimeout(refreshLibPlaylists, 400));

    const libPlay = document.getElementById('libPlayAll');
    const libShuf = document.getElementById('libShuffleAll');
    if (libPlay) libPlay.addEventListener('click', () => { const b = document.getElementById('btnPlay'); if (b) b.click(); });
    if (libShuf) libShuf.addEventListener('click', () => { const b = document.getElementById('btnShuffle'); if (b) b.click(); });
  })();