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
    let detailRows = [];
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

    function detailOriginalUrl(p) {
      try {
        if (window.__amvBuf && typeof window.__amvBuf.orig === 'function') {
          const u = window.__amvBuf.orig(String(p || ''));
          if (u) return String(u);
        }
      } catch (e) {}
      return String(p || '');
    }

    function detailStatusSubject(tr) {
      const p = tr.absolutePath || tr.path || '';
      const orig = detailOriginalUrl(p);
      const remote = /^https?:\/\//i.test(String(orig || ''));
      const subj = Object.assign({}, tr, {
        url: remote ? orig : '',
        remoteUrl: remote ? orig : '',
        localPath: p,
        path: remote ? orig : (tr.path || p),
      });
      if (!subj.format) subj.format = tr.format || tr.codec || '';
      if (!subj.codec) subj.codec = tr.codec || tr.format || '';
      return subj;
    }

    function paintDetailRowStatus(el) {
      if (!el || !el._row) return;
      const pill = el.querySelector('.iaFmt');
      if (!pill) return;
      const subj = detailStatusSubject(el._row);
      try {
        if (window.__amvSongRow && typeof window.__amvSongRow.paintStatus === 'function') {
          window.__amvSongRow.paintStatus(pill, subj);
        } else if (window.__amvSyncStatus && typeof window.__amvSyncStatus.paintPill === 'function') {
          window.__amvSyncStatus.paintPill(pill, subj);
        } else if (typeof syncStatusPaintPill === 'function') {
          syncStatusPaintPill(pill, subj);
        }
      } catch (e) {}
    }

    function paintAllDetailStatus() {
      for (const el of detailRows) paintDetailRowStatus(el);
    }

    function paintDetailRowThumb(thumb, tr) {
      if (!thumb) return;
      try {
        if (window.__amvSongRow && typeof window.__amvSongRow.paintThumb === 'function') {
          window.__amvSongRow.paintThumb(thumb, tr, 'ph');
          return;
        }
      } catch (e) {}
      const ph = document.createElement('span');
      ph.className = 'ph';
      ph.textContent = '♪';
      thumb.appendChild(ph);
    }

    function libBrowseNormPlayingPath(p) {
      let s = String(p || '').trim();
      if (!s) return '';
      if (/^file:\/\//i.test(s)) {
        try { s = decodeURIComponent(s.replace(/^file:\/\//i, '')); } catch (e) { s = s.replace(/^file:\/\//i, ''); }
      }
      s = s.replace(/^\/private\/tmp\//, '/tmp/').replace(/\\/g, '/');
      return s;
    }

    function detailRowMatchesTrack(row, tr) {
      if (!row || !tr) return false;
      const rowPaths = [row.absolutePath, row.path].filter(Boolean);
      const trPaths = [tr.absolutePath, tr.path, tr.handle].filter(Boolean);
      for (const a of rowPaths) {
        const na = libBrowseNormPlayingPath(a);
        const oa = libBrowseNormPlayingPath(detailOriginalUrl(a));
        for (const b of trPaths) {
          const nb = libBrowseNormPlayingPath(b);
          if (na && nb && na === nb) return true;
          const ob = libBrowseNormPlayingPath(detailOriginalUrl(b));
          if (oa && ob && /^https?:\/\//i.test(oa) && oa === ob) return true;
        }
      }
      return false;
    }

    function currentPlayback() {
      const live = window.__amvLive;
      if (live && live.track) return { state: live.state || 'stopped', track: live.track };
      return { state: 'stopped', track: null };
    }

    function syncDetailPlaying() {
      const live = currentPlayback();
      const active = !!(live.track && live.state !== 'stopped');
      for (const el of detailRows) {
        const playing = active && detailRowMatchesTrack(el._row, live.track);
        el.classList.toggle('playing', playing);
        el.classList.toggle('run', playing && live.state === 'playing');
      }
    }

    function refreshFavMarks() {
      const RA = window.__amvRowActions || {};
      for (const el of detailRows) {
        const btn = el._favBtn;
        const row = el._row;
        if (!btn || !row) continue;
        try {
          if (typeof RA.favEntryFromLibRow === 'function') btn._entry = RA.favEntryFromLibRow(row);
          if (typeof RA.paintFavBtn === 'function' && typeof RA.favKeyOf === 'function') {
            RA.paintFavBtn(btn, RA.favKeyOf(row.path, row.absolutePath, row.subsong));
          }
        } catch (e) {}
      }
    }

    function buildDetailRow(tr, shownIndex) {
      const el = document.createElement('div');
      el.className = 'libBrowseTrackRow';
      el.setAttribute('role', 'button');
      el.tabIndex = 0;
      el.dataset.trackGuid = tr.guid || '';
      el.dataset.trackIndex = String(tr.index != null ? tr.index : 0);
      el._row = tr;
      const idx = document.createElement('div');
      idx.className = 'idx';
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = String(shownIndex);
      const eq = document.createElement('span');
      eq.className = 'eq';
      eq.innerHTML = '<i></i><i></i><i></i>';
      const mini = document.createElement('span');
      mini.className = 'playMini';
      mini.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4c0 .5.6.8 1 .5l6-4.2a.6.6 0 0 0 0-1L4 1.3c-.4-.3-1 0-1 .5z" fill="currentColor"/></svg>';
      idx.appendChild(num);
      idx.appendChild(eq);
      idx.appendChild(mini);
      const thumb = document.createElement('div');
      thumb.className = 'thumb';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const tt = document.createElement('div');
      tt.className = 'tt';
      tt.textContent = tr.title || '';
      const ar = document.createElement('div');
      ar.className = 'ar';
      ar.textContent = tr.artist || tr.albumArtist || '';
      meta.appendChild(tt);
      meta.appendChild(ar);
      const pill = document.createElement('span');
      pill.className = 'iaFmt';
      const fill = document.createElement('i');
      fill.className = 'bufFill';
      pill.appendChild(fill);
      const lbl = document.createElement('span');
      lbl.className = 'iaFmtLbl';
      pill.appendChild(lbl);
      pill.style.display = 'none';
      const ln = document.createElement('div');
      ln.className = 'ln';
      ln.textContent = fmtDur(tr.duration);
      el.appendChild(idx);
      el.appendChild(thumb);
      el.appendChild(meta);
      const RA = window.__amvRowActions || {};
      if (typeof RA.makeAddBtn === 'function') {
        const addBtn = RA.makeAddBtn();
        addBtn._onAdd = () => {
          const item = typeof RA.addItemFromPlaylistRow === 'function' ? RA.addItemFromPlaylistRow(tr) : null;
          if (!item) {
            if (typeof RA.showToast === 'function') RA.showToast(T('pl.toast.noItems'), { err: true, ms: 2400 });
            return null;
          }
          return typeof RA.openAddToPlaylist === 'function' ? RA.openAddToPlaylist([item], addBtn) : null;
        };
        el.appendChild(addBtn);
      }
      if (typeof RA.makeFavBtn === 'function') {
        const favBtn = RA.makeFavBtn();
        el._favBtn = favBtn;
        try {
          if (typeof RA.favEntryFromLibRow === 'function') favBtn._entry = RA.favEntryFromLibRow(tr);
          if (typeof RA.paintFavBtn === 'function' && typeof RA.favKeyOf === 'function') {
            RA.paintFavBtn(favBtn, RA.favKeyOf(tr.path, tr.absolutePath, tr.subsong));
          }
        } catch (e) {}
        el.appendChild(favBtn);
      }
      el.appendChild(pill);
      el.appendChild(ln);
      el.title = (tr.title || '') + (tr.artist ? ' — ' + tr.artist : '');
      paintDetailRowThumb(thumb, tr);
      paintDetailRowStatus(el);
      return el;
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
        detailRows = [];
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
      let headHtml = '';
      if (detail.kind === 'album') {
        const a = ent;
        head = '<p><a href="#" class="libBrowseBack" data-browse-back="albums">' + esc(T('browse.backAlbums')) + '</a></p>'
          + '<header class="libBrowseDetailHead">'
          + '<span class="libBrowseDetailArt">' + coverImg(a.coverUrl) + '</span>'
          + '<div class="libBrowseDetailInfo"><h2>' + esc(a.album) + '</h2><p class="libBrowseDetailSub">' + esc(a.artist) + '</p>'
          + '<p class="libBrowseDetailMeta">' + esc(T('browse.trackCount', { n: a.trackCount })) + ' · ' + esc(fmtDur(a.totalDuration)) + '</p>'
          + '<button type="button" class="libPillBtn primary libBrowsePlayBtn" data-play-album="' + esc(a.key) + '">' + esc(T('browse.playAlbum')) + '</button>'
          + '</div></header>';
        headHtml = head;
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
        headHtml = head;
      }
      panel.innerHTML = headHtml + '<div class="libBrowseTrackList" data-browse-tracks></div>';
      hydrateCoverArt(panel);
      const list = panel.querySelector('[data-browse-tracks]');
      detailRows = [];
      const tracks = (ent.tracks || []).slice();
      if (list) {
        for (let i = 0; i < tracks.length; i++) {
          const tr = tracks[i];
          const shownIndex = detail.kind === 'album' ? (tr.trackNumber || (i + 1)) : (i + 1);
          const rowEl = buildDetailRow(tr, shownIndex);
          list.appendChild(rowEl);
          detailRows.push(rowEl);
        }
      }
      syncDetailPlaying();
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
          await window.__amvNowPlaying.adoptPlaylist(guid, trackIndex, undefined, { deferPrune: true, targetIndex: true }).catch(() => {});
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
      if (ev.target.closest('.rowAct')) return;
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
          window.__amvBus.on('sync:status', () => { try { paintAllDetailStatus(); } catch (e) {} });
          window.__amvBus.on('sync:complete', () => { try { paintAllDetailStatus(); } catch (e) {} });
          window.__amvBus.on('sync:error', () => { try { paintAllDetailStatus(); } catch (e) {} });
          window.__amvBus.on('np:synced', () => { try { syncDetailPlaying(); } catch (e) {} });
        }
      } catch (e) {}
      const repaintPlaying = () => {
        try { syncDetailPlaying(); } catch (e) {}
        setTimeout(() => { try { syncDetailPlaying(); } catch (e) {} }, 80);
      };
      on('playback:trackChanged', repaintPlaying);
      on('playback:stateChanged', repaintPlaying);
      on('playback:paused', repaintPlaying);
      on('playback:stopped', repaintPlaying);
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
      refreshFavMarks,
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
