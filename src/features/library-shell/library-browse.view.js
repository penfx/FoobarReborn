  // ======================= Library browse UI (Albums / Artists) =======================
  (function () {
    'use strict';
    const app = document.getElementById('app');
    const libBrowse = document.getElementById('libBrowse');
    const libGlobalSearch = document.getElementById('libGlobalSearch');
    const libViewMeta = document.getElementById('libViewMeta');
    const libPlayAll = document.getElementById('libPlayAll');
    const libShuffleAll = document.getElementById('libShuffleAll');
    if (!libBrowse) return;

    const COVER_FALLBACK = "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="16" fill="#2a2a35"/><path d="M42 38h36v8H42zm0 18h28v8H42zm0 18h32v8H42z" fill="rgba(255,255,255,.22)"/></svg>'
    );
    const AVATAR_FALLBACK = COVER_FALLBACK;

    let mode = ''; // 'albums' | 'artists' | ''
    let index = { tracks: [], albums: [], artists: [] };
    let query = '';
    let detail = null; // { kind:'album'|'artist', key }
    let loadSeq = 0;
    let dirty = true;
    let refreshTimer = 0;
    let lastGridSig = '';
    let lastDetailSig = '';
    let browseSearchBound = false;

    function T(k, v) {
      try {
        return window.__amvLang && typeof window.__amvLang.t === 'function' ? window.__amvLang.t(k, v) : k;
      } catch (e) {
        return k;
      }
    }

    function esc(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    }

    function fmtDur(sec) {
      const s = Math.max(0, Math.round(Number(sec) || 0));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return m + ':' + String(r).padStart(2, '0');
    }

    function coverImg(url, fallback) {
      const u = String(url || '').trim();
      const fb = fallback || COVER_FALLBACK;
      return '<img class="libBrowseArtImg" alt="" draggable="false" decoding="async" src="' + esc(fb) + '"'
        + (u ? ' data-cover-src="' + esc(u) + '"' : '') + '>';
    }

    function hydrateCoverArt(root) {
      if (!root) return;
      const imgs = root.querySelectorAll('img[data-cover-src]');
      for (const img of imgs) {
        const url = img.getAttribute('data-cover-src') || '';
        img.removeAttribute('data-cover-src');
        if (!url) continue;
        img.addEventListener('error', () => {
          if (img.src !== COVER_FALLBACK) img.src = COVER_FALLBACK;
        }, { once: true });
        const cache = window.__amvArtCache;
        if (cache && typeof cache.applyToImg === 'function') cache.applyToImg(img, url);
        else img.src = url;
      }
    }

    function isVisible() {
      return !!mode && app && app.classList.contains('amv-browse-mode');
    }

    function markDirty() {
      dirty = true;
      scheduleRefresh();
    }

    function scheduleRefresh() {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = 0;
        if (!dirty) return;
        if (!isVisible()) return;
        refresh().catch((e) => console.error(e));
      }, 350);
    }

    async function refresh() {
      const seq = ++loadSeq;
      dirty = false;
      let data;
      try {
        if (window.__amvLibraryBrowseLogic && typeof window.__amvLibraryBrowseLogic.buildIndex === 'function') {
          data = await window.__amvLibraryBrowseLogic.buildIndex();
        } else {
          data = { tracks: [], albums: [], artists: [] };
        }
      } catch (e) {
        console.error(e);
        return;
      }
      if (seq !== loadSeq) return;
      index = data;
      render();
    }

    function findAlbum(key) {
      return index.albums.find((a) => a.key === key) || null;
    }

    function findArtist(key) {
      return index.artists.find((a) => a.key === key) || null;
    }

    function filteredAlbums() {
      const L = window.__amvLibraryBrowseLogic;
      return L ? L.filterAlbums(index.albums, query) : index.albums;
    }

    function filteredArtists() {
      const L = window.__amvLibraryBrowseLogic;
      return L ? L.filterArtists(index.artists, query) : index.artists;
    }

    function gridSig(items, kind) {
      return kind + '|' + query + '|' + items.map((x) => x.key + ':' + x.trackCount).join(',');
    }

    function renderGrid() {
      const host = libBrowse.querySelector('[data-browse-grid]');
      if (!host) return;
      const items = mode === 'albums' ? filteredAlbums() : filteredArtists();
      const sig = gridSig(items, mode);
      if (sig === lastGridSig && !detail) {
        host.classList.toggle('is-empty', !items.length);
        return;
      }
      lastGridSig = sig;
      if (detail) return;
      let html = '';
      if (!items.length) {
        html = '<div class="libBrowseEmpty" data-i18n="browse.empty">' + esc(T('browse.empty')) + '</div>';
      } else if (mode === 'albums') {
        for (const a of items) {
          html += '<button type="button" class="libBrowseCard libBrowseCardAlbum" data-album-key="' + esc(a.key) + '">'
            + '<span class="libBrowseCover">' + coverImg(a.coverUrl) + '</span>'
            + '<span class="libBrowseFmt">' + esc(a.format || '') + '</span>'
            + '<span class="libBrowseCardTitle">' + esc(a.album) + '</span>'
            + '<span class="libBrowseCardSub">' + esc(a.artist) + '</span>'
            + '<span class="libBrowseCardMeta">' + esc(T('browse.trackCount', { n: a.trackCount })) + '</span>'
            + '</button>';
        }
      } else {
        for (const ar of items) {
          html += '<button type="button" class="libBrowseCard libBrowseCardArtist" data-artist-key="' + esc(ar.key) + '">'
            + '<span class="libBrowseAvatar">' + coverImg(ar.coverUrl, AVATAR_FALLBACK) + '</span>'
            + '<span class="libBrowseCardTitle">' + esc(ar.artist) + '</span>'
            + '<span class="libBrowseCardMeta">' + esc(T('browse.artistMeta', { albums: ar.albumCount, tracks: ar.trackCount })) + '</span>'
            + '</button>';
        }
      }
      host.innerHTML = html;
      host.classList.toggle('is-empty', !items.length);
      hydrateCoverArt(host);
    }

    function renderDetail() {
      const panel = libBrowse.querySelector('[data-browse-detail]');
      const grid = libBrowse.querySelector('[data-browse-grid]');
      const toolbar = libBrowse.querySelector('[data-browse-toolbar]');
      if (!panel) return;
      if (!detail) {
        panel.hidden = true;
        panel.setAttribute('aria-hidden', 'true');
        if (grid) grid.hidden = false;
        if (toolbar) toolbar.hidden = false;
        lastDetailSig = '';
        return;
      }
      const ent = detail.kind === 'album' ? findAlbum(detail.key) : findArtist(detail.key);
      if (!ent) {
        detail = null;
        renderDetail();
        return;
      }
      const sig = detail.kind + '|' + detail.key + '|' + query + '|' + ent.trackCount;
      if (sig === lastDetailSig) return;
      lastDetailSig = sig;
      if (grid) grid.hidden = true;
      if (toolbar) toolbar.hidden = true;
      panel.hidden = false;
      panel.setAttribute('aria-hidden', 'false');
      let head = '';
      let rows = '';
      if (detail.kind === 'album') {
        const a = ent;
        head = '<p><a href="#" class="libBrowseBack" data-browse-back="albums">' + esc(T('browse.backAlbums')) + '</a></p>'
          + '<header class="libBrowseDetailHead">'
          + '<span class="libBrowseDetailArt">' + coverImg(a.coverUrl) + '</span>'
          + '<div class="libBrowseDetailInfo"><h2>' + esc(a.album) + '</h2><p class="libBrowseDetailSub">' + esc(a.artist) + '</p>'
          + '<p class="libBrowseDetailMeta">' + esc(T('browse.trackCount', { n: a.trackCount })) + ' · ' + esc(fmtDur(a.totalDuration)) + '</p>'
          + '<button type="button" class="libPillBtn primary libBrowsePlayBtn" data-play-album="' + esc(a.key) + '">' + esc(T('browse.playAlbum')) + '</button>'
          + '</div></header>';
        for (let i = 0; i < a.tracks.length; i++) {
          const tr = a.tracks[i];
          rows += '<button type="button" class="libBrowseTrackRow" data-track-guid="' + esc(tr.guid) + '" data-track-index="' + String(tr.index) + '">'
            + '<span class="libBrowseTrackIdx">' + String(tr.trackNumber || (i + 1)) + '</span>'
            + '<span class="libBrowseTrackTitle">' + esc(tr.title) + '</span>'
            + '<span class="libBrowseTrackDur">' + esc(fmtDur(tr.duration)) + '</span>'
            + '</button>';
        }
      } else {
        const ar = ent;
        head = '<p><a href="#" class="libBrowseBack" data-browse-back="artists">' + esc(T('browse.backArtists')) + '</a></p>'
          + '<header class="libBrowseDetailHead libBrowseDetailHeadArtist">'
          + '<span class="libBrowseDetailArt libBrowseDetailAvatar">' + coverImg(ar.coverUrl, AVATAR_FALLBACK) + '</span>'
          + '<div class="libBrowseDetailInfo"><h2>' + esc(ar.artist) + '</h2>'
          + '<p class="libBrowseDetailMeta">' + esc(T('browse.artistMeta', { albums: ar.albumCount, tracks: ar.trackCount })) + '</p>'
          + '<button type="button" class="libPillBtn primary libBrowsePlayBtn" data-play-artist="' + esc(ar.key) + '">' + esc(T('browse.playAll')) + '</button>'
          + '</div></header>';
        if (ar.albums && ar.albums.length) {
          head += '<h3 class="libBrowseSectionLbl">' + esc(T('browse.sectionAlbums')) + '</h3><div class="libBrowseMiniGrid">';
          for (const a of ar.albums) {
            head += '<button type="button" class="libBrowseMiniCard" data-album-key="' + esc(a.key) + '">'
              + '<span class="libBrowseCover">' + coverImg(a.coverUrl) + '</span>'
              + '<span class="libBrowseMiniTitle">' + esc(a.album) + '</span></button>';
          }
          head += '</div><h3 class="libBrowseSectionLbl">' + esc(T('browse.sectionTracks')) + '</h3>';
        }
        for (let i = 0; i < ar.tracks.length; i++) {
          const tr = ar.tracks[i];
          const alb = tr.album || tr._folder || '';
          rows += '<button type="button" class="libBrowseTrackRow" data-track-guid="' + esc(tr.guid) + '" data-track-index="' + String(tr.index) + '">'
            + '<span class="libBrowseTrackIdx">' + String(i + 1) + '</span>'
            + '<span class="libBrowseTrackMeta"><span class="libBrowseTrackTitle">' + esc(tr.title) + '</span>'
            + (alb ? '<span class="libBrowseTrackSub">' + esc(alb) + '</span>' : '') + '</span>'
            + '<span class="libBrowseTrackDur">' + esc(fmtDur(tr.duration)) + '</span>'
            + '</button>';
        }
      }
      panel.innerHTML = head + '<div class="libBrowseTrackList">' + rows + '</div>';
      hydrateCoverArt(panel);
    }

    function updateMeta() {
      if (!libViewMeta || !isVisible()) return;
      if (detail) {
        libViewMeta.textContent = '';
        return;
      }
      if (mode === 'albums') {
        const n = filteredAlbums().length;
        libViewMeta.textContent = T('browse.albumsMeta', { n, total: index.albums.length });
      } else if (mode === 'artists') {
        const n = filteredArtists().length;
        libViewMeta.textContent = T('browse.artistsMeta', { n, total: index.artists.length });
      }
    }

    function render() {
      if (!isVisible()) return;
      renderDetail();
      if (!detail) renderGrid();
      updateMeta();
      syncPlayButtons();
    }

    function syncPlayButtons() {
      if (!libPlayAll || !libShuffleAll) return;
      const showDetail = !!detail;
      libPlayAll.style.display = showDetail ? '' : 'none';
      libShuffleAll.style.display = 'none';
      if (!showDetail) return;
      libPlayAll.textContent = detail.kind === 'album' ? T('browse.playAlbum') : T('browse.playAll');
    }

    function ensureShell() {
      if (libBrowse.childElementCount) return;
      libBrowse.innerHTML = ''
        + '<div class="libBrowseToolbar" data-browse-toolbar>'
        + '<input type="search" class="libBrowseSearch" data-browse-search placeholder="' + esc(T('browse.searchPlaceholder')) + '" spellcheck="false" autocomplete="off" aria-label="' + esc(T('browse.searchAria')) + '">'
        + '</div>'
        + '<div class="libBrowseGrid" data-browse-grid role="list"></div>'
        + '<div class="libBrowseDetail" data-browse-detail hidden aria-hidden="true"></div>';
      const inp = libBrowse.querySelector('[data-browse-search]');
      if (inp) {
        inp.addEventListener('input', () => {
          query = inp.value || '';
          if (libGlobalSearch && document.activeElement !== libGlobalSearch) libGlobalSearch.value = query;
          lastGridSig = '';
          lastDetailSig = '';
          render();
        });
      }
    }

    function bindGlobalSearch() {
      if (browseSearchBound || !libGlobalSearch) return;
      browseSearchBound = true;
      libGlobalSearch.addEventListener('input', () => {
        if (!isVisible()) return;
        query = libGlobalSearch.value || '';
        const inp = libBrowse.querySelector('[data-browse-search]');
        if (inp && inp.value !== query) inp.value = query;
        lastGridSig = '';
        lastDetailSig = '';
        render();
      });
    }

    async function playTrackRef(guid, trackIndex) {
      const row = index.tracks.find((t) => t.guid === guid && t.index === trackIndex);
      if (row && typeof playRow === 'function') {
        await playRow(row);
        return;
      }
      if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
      try {
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.adoptPlaylist === 'function') {
          await window.__amvNowPlaying.adoptPlaylist(guid, trackIndex, undefined).catch(() => {});
        }
      } catch (e) {}
      try {
        const fb = window.fb2k;
        if (fb && typeof fb.invoke === 'function') await fb.invoke('playlist.playTrack', { playlistGuid: guid, index: trackIndex });
      } catch (e) {}
    }

    async function playFirst(tracks) {
      if (!tracks || !tracks.length) return;
      await playTrackRef(tracks[0].guid, tracks[0].index);
    }

    function openBrowse(nextMode) {
      const prevMode = mode;
      mode = nextMode === 'artists' ? 'artists' : 'albums';
      detail = null;
      lastDetailSig = '';
      if (prevMode !== mode) {
        query = '';
        if (libGlobalSearch) libGlobalSearch.value = '';
      }
      ensureShell();
      bindGlobalSearch();
      if (app) app.classList.add('amv-browse-mode');
      libBrowse.hidden = false;
      libBrowse.setAttribute('aria-hidden', 'false');
      if (!query && libGlobalSearch && libGlobalSearch.value) query = libGlobalSearch.value;
      const inp = libBrowse.querySelector('[data-browse-search]');
      if (inp) inp.value = query;
      dirty = true;
      lastGridSig = '';
      refresh().catch((e) => console.error(e));
    }

    function closeBrowse() {
      mode = '';
      detail = null;
      lastGridSig = '';
      lastDetailSig = '';
      if (app) app.classList.remove('amv-browse-mode');
      if (libBrowse) {
        libBrowse.hidden = true;
        libBrowse.setAttribute('aria-hidden', 'true');
      }
      if (libPlayAll) {
        libPlayAll.style.display = '';
        libPlayAll.textContent = T('shell.play');
      }
      if (libShuffleAll) libShuffleAll.style.display = '';
    }

    function setDetail(next) {
      detail = next;
      lastDetailSig = '';
      render();
    }

    libBrowse.addEventListener('click', (ev) => {
      const back = ev.target.closest('[data-browse-back]');
      if (back) {
        ev.preventDefault();
        setDetail(null);
        lastGridSig = '';
        renderGrid();
        updateMeta();
        return;
      }
      const alb = ev.target.closest('[data-album-key]');
      if (alb && alb.dataset.albumKey) {
        ev.preventDefault();
        setDetail({ kind: 'album', key: alb.dataset.albumKey });
        return;
      }
      const art = ev.target.closest('[data-artist-key]');
      if (art && art.dataset.artistKey) {
        ev.preventDefault();
        setDetail({ kind: 'artist', key: art.dataset.artistKey });
        return;
      }
      const playTr = ev.target.closest('[data-track-guid]');
      if (playTr && playTr.dataset.trackGuid) {
        ev.preventDefault();
        const guid = playTr.dataset.trackGuid;
        const idx = parseInt(playTr.dataset.trackIndex, 10);
        if (guid && Number.isFinite(idx)) playTrackRef(guid, idx).catch((e) => console.error(e));
        return;
      }
      const playAlb = ev.target.closest('[data-play-album]');
      if (playAlb && playAlb.dataset.playAlbum) {
        ev.preventDefault();
        const a = findAlbum(playAlb.dataset.playAlbum);
        if (a) playFirst(a.tracks).catch((e) => console.error(e));
        return;
      }
      const playAr = ev.target.closest('[data-play-artist]');
      if (playAr && playAr.dataset.playArtist) {
        ev.preventDefault();
        const ar = findArtist(playAr.dataset.playArtist);
        if (ar) playFirst(ar.tracks).catch((e) => console.error(e));
      }
    });

    if (libPlayAll) {
      libPlayAll.addEventListener('click', () => {
        if (!detail) return;
        if (detail.kind === 'album') {
          const a = findAlbum(detail.key);
          if (a) playFirst(a.tracks).catch((e) => console.error(e));
        } else {
          const ar = findArtist(detail.key);
          if (ar) playFirst(ar.tracks).catch((e) => console.error(e));
        }
      });
    }

    function wireLiveRefresh() {
      const bump = () => markDirty();
      const plEvents = [
        'playlist:itemsAdded', 'playlist:itemsRemoved', 'playlist:itemsReordered', 'playlist:itemsReplaced',
        'playlist:created', 'playlist:removed', 'playlist:renamed', 'playlist:reordered', 'playlist:activated',
        'playlist.changed',
      ];
      for (const ev of plEvents) on(ev, bump);
      window.addEventListener('focus', bump);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') bump();
      });
      try {
        if (window.__amvBus && typeof window.__amvBus.on === 'function') {
          window.__amvBus.on('sync:complete', bump);
        }
      } catch (e) {}
    }

    document.addEventListener('amv-lang-change', () => {
      if (!isVisible()) return;
      lastGridSig = '';
      lastDetailSig = '';
      render();
    });

    window.__amvLibraryBrowse = {
      open: openBrowse,
      close: closeBrowse,
      markDirty,
      getMode: () => mode,
      isOpen: () => isVisible(),
      refresh: () => refresh().catch((e) => console.error(e)),
    };

    wireLiveRefresh();
    window.addEventListener('load', () => {
      const onNav = document.getElementById('libNav');
      if (!onNav) return;
      onNav.addEventListener('click', (ev) => {
        const b = ev.target.closest('.libNavBtn');
        if (!b || !b.dataset.libNav) return;
        const nav = b.dataset.libNav;
        if (nav === 'lib-albums' || nav === 'lib-artists') return;
        closeBrowse();
      }, true);
    });
  })();
