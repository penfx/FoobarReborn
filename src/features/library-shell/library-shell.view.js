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

    function openNowPlaying() {
      app.classList.remove('amv-lib-mode');
      app.classList.add('amv-stage-mode');
      if (npShell) npShell.setAttribute('aria-hidden', 'false');
      emitMode('stage');
    }

    function closeNowPlaying() {
      app.classList.add('amv-lib-mode');
      app.classList.remove('amv-stage-mode');
      if (npShell) npShell.setAttribute('aria-hidden', 'true');
      emitMode('library');
    }

    function toggleNowPlaying() {
      if (isStage()) closeNowPlaying();
      else openNowPlaying();
    }

    function focusSearch() {
      const onIa = typeof ia !== 'undefined' && ia && ia.tab === 'ia';
      const onDc = typeof ia !== 'undefined' && ia && ia.tab === 'dc';
      let el = searchInput;
      if (onIa) el = document.getElementById('iaSearch');
      else if (onDc) el = document.getElementById('dcCode');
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

    function setLibNavActive(nav) {
      if (!libNav) return;
      for (const b of libNav.querySelectorAll('.libNavBtn')) b.classList.toggle('on', b.dataset.libNav === nav);
    }

    async function handleNav(nav) {
      setLibNavActive(nav);
      const titleEl = document.getElementById('libViewTitle');
      try {
        function clickTab(tab) {
          const b = document.querySelector('#sideTabs .seg[data-tab="' + tab + '"]');
          if (b) b.click();
        }
        if (nav === 'lib-all' || nav === 'smart-new') {
          clickTab('lib');
          const ae = document.querySelector('#plMenu .allEntry');
          if (ae) ae.click();
          if (titleEl) titleEl.textContent = T('shell.allTracks');
        } else if (nav === 'lib-local') {
          clickTab('lib');
          const pill = document.querySelector('#srcFilter .srcPill[data-src="local"]');
          if (pill) pill.click();
          if (titleEl) titleEl.textContent = T('shell.localFiles');
        } else if (nav === 'lib-albums' || nav === 'lib-artists') {
          clickTab('lib');
          if (titleEl) titleEl.textContent = nav === 'lib-albums' ? T('shell.albums') : T('shell.artists');
        } else if (nav === 'smart-fav') {
          clickTab('lib');
          const fe = document.querySelector('#plMenu .favEntry');
          if (fe) fe.click();
          if (titleEl) titleEl.textContent = T('shell.favorites');
        } else if (nav === 'smart-history' || nav === 'smart-top') {
          clickTab('lib');
          if (titleEl) titleEl.textContent = nav === 'smart-history' ? T('shell.recentlyPlayed') : T('shell.mostPlayed');
        } else if (nav === 'online-ia') {
          clickTab('ia');
          if (titleEl) titleEl.textContent = T('tabs.archive');
        } else if (nav === 'online-dc') {
          clickTab('dc');
          if (titleEl) titleEl.textContent = T('tabs.downcode');
        }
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
      plNew.addEventListener('click', () => {
        const btn = document.getElementById('plNewBtn');
        if (btn) btn.click();
      });
    }

    function cloneControls() {
      const ctlSrc = document.querySelector('#info .ctlGroup');
      if (libBarTransport && ctlSrc && !libBarTransport.childElementCount) {
        const clone = ctlSrc.cloneNode(true);
        for (const srcBtn of ctlSrc.querySelectorAll('button[id]')) {
          const cBtn = clone.querySelector('#' + srcBtn.id);
          if (cBtn) {
            cBtn.id = 'libClone_' + srcBtn.id;
            cBtn.addEventListener('click', (ev) => { ev.preventDefault(); srcBtn.click(); });
          }
        }
        libBarTransport.appendChild(clone);
      }
      const volSrc = document.querySelector('#info .volGroup');
      if (volMount && volSrc && !volMount.childElementCount) {
        const vClone = volSrc.cloneNode(true);
        const mapIds = ['btnMute', 'volTrack', 'volFill', 'volThumb', 'volDb'];
        for (const id of mapIds) {
          const s = volSrc.querySelector('#' + id);
          const c = vClone.querySelector('#' + id);
          if (s && c) {
            c.id = 'libClone_' + id;
            if (id === 'btnMute') c.addEventListener('click', (ev) => { ev.preventDefault(); s.click(); });
          }
        }
        volMount.appendChild(vClone);
      }
    }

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
      const lyr = document.getElementById('libBarLyrics');
      if (lyr) lyr.addEventListener('click', () => { const b = document.getElementById('lyricsBtn'); if (b) b.click(); });
      const q = document.getElementById('libBarQueue');
      if (q) q.addEventListener('click', () => { openNowPlaying(); const p = document.getElementById('npQueuePanel'); if (p) p.classList.add('open'); });
      const fav = document.getElementById('libBarFav');
      if (fav) fav.addEventListener('click', () => { const b = document.getElementById('favNowBtn'); if (b) b.click(); });
      const out = document.getElementById('libBarOutDev');
      if (out) out.addEventListener('click', () => { const b = document.getElementById('outDevBtn'); if (b) b.click(); });
    }

    function syncBarMeta() {
      const t = document.getElementById('title');
      const sub = document.getElementById('sub');
      const art = document.getElementById('coverArt');
      const bt = document.getElementById('libBarTitle');
      const ba = document.getElementById('libBarArtist');
      const thumb = document.getElementById('libBarThumb');
      const fmt = document.getElementById('libBarFmt');
      const outName = document.getElementById('libBarOutName');
      const od = document.getElementById('outDevName');
      if (bt && t) bt.textContent = t.textContent || '—';
      if (ba && sub) ba.textContent = sub.textContent || '';
      if (thumb && art && art.getAttribute('src')) thumb.style.backgroundImage = 'url("' + art.getAttribute('src') + '")';
      const badges = document.getElementById('badges');
      if (fmt && badges) fmt.textContent = badges.textContent.trim().slice(0, 24);
      if (outName && od) outName.textContent = od.textContent || '';
    }

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && isStage()) {
        ev.preventDefault();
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
    };

    if (window.__amvNowPlaying) {
      Object.assign(window.__amvNowPlaying, { openNowPlaying, closeNowPlaying, toggleNowPlaying });
    }

    window.addEventListener('load', () => {
      cloneControls();
      wireBarButtons();
      syncBarMeta();
      setInterval(syncBarMeta, 1200);
      refreshLibPlaylists();
    });

    function refreshLibPlaylists() {
      const host = document.getElementById('libNavPlaylists');
      const menu = document.getElementById('plMenu');
      if (!host || !menu) return;
      host.textContent = '';
      for (const item of menu.querySelectorAll('.plItem:not(.allEntry):not(.favEntry)')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'libNavBtn';
        btn.dataset.libNav = 'pl-' + (item.dataset.guid || item.textContent);
        const nm = item.querySelector('.nm');
        btn.textContent = nm ? nm.textContent : item.textContent;
        btn.addEventListener('click', () => {
          item.click();
          setLibNavActive(btn.dataset.libNav);
        });
        host.appendChild(btn);
      }
    }
    const pickBtn = document.getElementById('plPickBtn');
    if (pickBtn) pickBtn.addEventListener('click', () => setTimeout(refreshLibPlaylists, 400));

    const libPlay = document.getElementById('libPlayAll');
    const libShuf = document.getElementById('libShuffleAll');
    if (libPlay) libPlay.addEventListener('click', () => { const b = document.getElementById('btnPlay'); if (b) b.click(); });
    if (libShuf) libShuf.addEventListener('click', () => { const b = document.getElementById('btnShuffle'); if (b) b.click(); });
  })();