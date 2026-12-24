  // ======================= Session state persistence & restore =======================
  const LAST_STATE_KEY = 'appleMusicCD_lastState_v1';
  let restoredLastTrack = null;     // shown on the card while foobar2000 is stopped
  let restoredPendingSeek = null;   // { key, position }
  let lsSaveTimer = 0;
  let lsRestoring = true;
  let lsLastTrackCache = null;

  function lsRestoredShowing() { return !!restoredLastTrack && (state === 'stopped' || !track); }

  function lsTrimQueue() {
    const q = activeArchiveQueue;
    if (!q || !Array.isArray(q.items)) return null;
    return {
      index: q.index, sourceLabel: q.name || '',
      tracks: q.items.slice(0, 2000).map((it) => ({ url: it.url || '', local: it.local || '', title: it.title || '', explicitTitle: !!it.explicitTitle, artist: it.artist || '', album: it.album || '', duration: it.duration || 0, size: it.size || 0, identifier: it.identifier || '', coverUrl: it.coverUrl || '' })),
    };
  }
  function lsCaptureTrack() {
    if (!track || state === 'stopped') return lsLastTrackCache;
    const raw = String(track.absolutePath || track.path || track.handle || '');
    const tgt = favResolveTarget(track.path || raw, track.absolutePath || track.handle || raw, track.subsong);
    const remote = tgt.remote;
    const pth = remote ? (getOriginalUrl(tgt.path || raw) || tgt.path || raw) : (tgt.localPath || tgt.path || raw);
    const orig = remote ? pth : '';
    const am = remote ? archiveMetaFor(pth) : null;
    const pos = state === 'playing' ? time.pos + (time.at > 0 ? (performance.now() - time.at) / 1000 : 0) : time.pos;
    const lt = {
      key: tgt.key || favKeyOf(track.path, track.absolutePath || track.handle, track.subsong),
      originalUrl: remote ? orig : '', path: pth, subsong: track.subsong || 0,
      title: decodeDisplayText(titleEl.textContent || (track && track.title) || ''), artist: '', album: '',
      coverUrl: am ? (am.coverUrl || '') : '', identifier: am ? (am.identifier || '') : (remote ? archiveIdFromUrl(pth) : ''),
      subText: subEl.textContent || '',
      position: Math.max(0, Math.round((pos || 0) * 10) / 10), duration: time.dur || track.duration || 0,
      badges: [...badgesEl.children].filter((b) => !/bufBadge|upgBadge|aqPill/.test(b.id || '')).map((b) => ({ t: b.textContent, hot: b.classList.contains('hot') })),
      source: remote ? 'archive' : 'local',
      playlistGuid: '', trackIndex: -1, savedAt: Date.now(),
    };
    lsLastTrackCache = lt;
    lsFillLocation(lt);
    return lt;
  }
  async function lsFillLocation(lt) {
    try {
      const loc = await call('playback.getCurrentTrackIndex');
      if (loc && loc.found) { lt.playlistGuid = loc.playlistGuid || ''; lt.trackIndex = typeof loc.index === 'number' ? loc.index : -1; }
    } catch (e) {}
  }
  function lsSnapshot() {
    const iaAlbum = ia.view === 'item' ? (ia.item ? ia.item.id : ($('iaItemId').textContent || '')) : '';
    const last = lsRestoredShowing() ? restoredLastTrack : lsCaptureTrack();
    return {
      v: 1,
      activeTab: ia.tab === 'dc' ? 'dc' : (ia.tab === 'ia' ? 'ia' : 'lib'),
      dcCode: typeof dc !== 'undefined' ? (dc.album ? dc.album.code : (dc.savedCode || '')) : '',
      favMode: !!favMode,
      playlistGuid: pl.guid || '', playlistName: pl.name || '',
      plSearch: favMode ? '' : (searchInput.value || ''), plScrollTop: plList.scrollTop || 0,
      iaQuery: iaSearch.value || '', iaAlbumId: iaAlbum || '',
      iaScrollTop: (ia.view === 'item' ? iaTracks.scrollTop : iaResults.scrollTop) || 0,
      sideWidth: sideW || 0,
      lyricsOpen: !!lyricsOpen,
      archiveQueue: lsTrimQueue(),
      lastTrack: last || null,
      savedAt: Date.now(),
    };
  }
  function lsSaveNow() {
    if (lsRestoring) return;
    try { localStorage.setItem(LAST_STATE_KEY, JSON.stringify(lsSnapshot())); } catch (e) {}
  }
  function lsScheduleSave() {
    if (lsRestoring) return;
    if (lsSaveTimer) clearTimeout(lsSaveTimer);
    lsSaveTimer = setTimeout(() => { lsSaveTimer = 0; lsSaveNow(); }, 400);
  }
  document.addEventListener('click', () => lsScheduleSave(), true);
  document.addEventListener('input', () => lsScheduleSave(), true);
  document.addEventListener('dblclick', () => lsScheduleSave(), true);
  window.addEventListener('pagehide', () => lsSaveNow());
  window.addEventListener('beforeunload', () => lsSaveNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lsSaveNow(); });
  setInterval(() => { if (!lsRestoring && state === 'playing') lsSaveNow(); }, 3000);
  on('playback:trackChanged', () => setTimeout(() => { if (restoredLastTrack && state !== 'stopped') restoredLastTrack = null; lsScheduleSave(); }, 300));
  on('playback:stopped', () => setTimeout(() => lsScheduleSave(), 300));

  // ---- restored card rendering (only while stopped) ----
  function lsRenderRestoredCard() {
    const lt = restoredLastTrack;
    if (!lt || !lsRestoredShowing()) return;
    titleEl.textContent = decodeDisplayText(lt.title || '');
    titleEl.style.color = '#f5f5f7';
    subEl.textContent = decodeDisplayText(lt.subText || '');
    stateEl.textContent = '';
    badgesEl.innerHTML = '';
    for (const b of (lt.badges || [])) badge(b.t, b.hot);
    setBadgeFonts();
    if (typeof updateArchiveLinkUI === 'function') updateArchiveLinkUI();
    updateCardActs();
    lsRenderRestoredArt(lt);
    layout();
  }
  async function lsRenderRestoredArt(lt) {
    const key = 'restored|' + (lt.key || lt.path);
    artKey = key;
    if (lt.source === 'local' && lt.path) {
      let url = '/~art/track?path=' + encodeURIComponent(lt.path) + '&type=front&maxSize=1400';
      if (lt.subsong) url += '&subsong=' + encodeURIComponent(lt.subsong);
      const img = new Image();
      img.onload = () => { if (key !== artKey) return; discArtSet(img.src); extractPalette(img); };
      img.onerror = () => { if (key === artKey) showFallback(); };
      img.src = url;
      return;
    }
    const am = lt.originalUrl ? archiveMetaFor(lt.originalUrl) : null;
    let data = null;
    const cu = lt.coverUrl || (am && am.coverUrl) || '';
    if (cu) data = await iaCoverDataUrl(cu);
    if (!data && lt.identifier) data = await iaCoverDataUrl(iaThumbUrl(lt.identifier));
    if (key !== artKey) return;
    if (data) iaApplyArt(key, data); else showFallback();
  }

  async function lsLocalPathReady(path) {
    const p = bufNormPath(path);
    if (typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(p)) {
      return typeof dcFileReady === 'function' ? await dcFileReady(p) : false;
    }
    return true;
  }

  // ---- smart Play ----
  async function lsResumeRestored() {
    const lt = restoredLastTrack;
    if (!lt) return false;
    restoredLastTrack = null;
    const seekTo = lt.position > 1 ? lt.position : 0;
    if (lt.source === 'archive' && lt.originalUrl) {
      if (!activeArchiveQueue || !activeArchiveQueue.items.length) {
        aqSetQueue([{ url: lt.originalUrl, title: lt.title, artist: '', album: '', duration: lt.duration, identifier: lt.identifier, coverUrl: lt.coverUrl }], 0, 'Archive.org');
      }
      let idx = activeArchiveQueue.index;
      const cur = activeArchiveQueue.items[idx];
      const matches = (it) => it && it.url && (iaKey(it.url) === iaKey(lt.originalUrl) || ((iaVariantsOf(it.url) || []).some((v) => iaKey(v.url) === iaKey(lt.originalUrl))));
      if (!matches(cur)) { const j = activeArchiveQueue.items.findIndex(matches); if (j >= 0) idx = j; }
      restoredPendingSeek = seekTo ? { position: seekTo } : null;
      await aqPlayIndex(idx);
    } else {
      let done = false;
      if (lt.playlistGuid && lt.trackIndex >= 0) {
        const rows = await readPlaylistPaths(lt.playlistGuid);
        const p = rows[lt.trackIndex];
        if (p && bufNormPath(p).replace(/^file:\/\//, '') === bufNormPath(lt.path).replace(/^file:\/\//, '') && await lsLocalPathReady(p)) {
          await call('playlist.playTrack', { playlistGuid: lt.playlistGuid, index: lt.trackIndex });
          done = true;
        }
      }
      if (!done) {
        const all = await call('playlist.getAll');
        const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
        for (const l of lists) {
          const rows = await readPlaylistPaths(l.guid);
          const j = rows.findIndex((p) => bufNormPath(p).replace(/^file:\/\//, '') === bufNormPath(lt.path).replace(/^file:\/\//, ''));
          if (j >= 0 && await lsLocalPathReady(rows[j])) { await call('playlist.playTrack', { playlistGuid: l.guid, index: j }); done = true; break; }
        }
      }
      if (!done) {
        const guid = pl.guid || (lt.playlistGuid || '');
        if (guid && await lsLocalPathReady(lt.path)) {
          const before = (await readPlaylistPaths(guid)).length;
          await call('playlist.addPaths', { playlistGuid: guid, paths: [lt.path] });
          const after = await readPlaylistPaths(guid);
          if (after.length > before) { await call('playlist.playTrack', { playlistGuid: guid, index: after.length - 1 }); done = true; }
        }
      }
      if (!done) { restoredLastTrack = lt; return false; }
      if (seekTo) { await new Promise((r) => setTimeout(r, 350)); await call('playback.setPosition', { position: seekTo }); }
    }
    lsScheduleSave();
    return true;
  }
  async function lsApplyPendingSeek() {
    if (!restoredPendingSeek) return;
    const ps = restoredPendingSeek;
    restoredPendingSeek = null;
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const st = await call('playback.getState');
      if (st && (st.state === 'playing' || st.state === 'paused')) { await call('playback.setPosition', { position: ps.position }); return; }
    }
  }
  on('playback:trackChanged', () => { if (restoredPendingSeek) lsApplyPendingSeek(); });

  // ---- restore on startup ----
  async function lsRestore() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(LAST_STATE_KEY) || 'null'); } catch (e) { s = null; }
    try {
      if (!s || typeof s !== 'object') return;
      if (s.sideWidth > 0) { sideW = s.sideWidth; try { localStorage.setItem('amv.sideW', String(sideW)); } catch (e) {} layout(); }
      if (s.archiveQueue && Array.isArray(s.archiveQueue.tracks) && s.archiveQueue.tracks.length) {
        activeArchiveQueue = {
          items: s.archiveQueue.tracks.map((x) => Object.assign({}, x, {
            title: decodeDisplayText(x && x.title || ''),
            artist: decodeDisplayText(x && x.artist || ''),
            album: decodeDisplayText(x && x.album || ''),
          })),
          index: Math.max(0, Math.min(s.archiveQueue.tracks.length - 1, s.archiveQueue.index | 0)),
          name: s.archiveQueue.sourceLabel || '',
        };
      }
      if (s.favMode) setFavMode(true, false);
      else setFavMode(false, false);
      // Default Playlist view is "Tất cả" (merged across playlists); legacy saved playlistGuid is not forced.
      const savedPlSearch = typeof s.plSearch === 'string' ? s.plSearch : (typeof s.libSearch === 'string' ? s.libSearch : '');
      if (savedPlSearch) {
        pl.query = savedPlSearch;
        if (!favMode) {
          searchInput.value = savedPlSearch;
          searchClear.classList.toggle('show', true);
          applyFilter();
        }
      }
      const restoredTab = s.activeTab === 'dc' ? 'dc' : (s.activeTab === 'ia' ? 'ia' : 'lib');
      setSideTab(restoredTab, false);
      if (s.iaQuery) { iaSearch.value = s.iaQuery; iaClear.classList.add('show'); }
      if (s.iaAlbumId) {
        if (s.iaQuery && !/archive\.org\//i.test(s.iaQuery)) { try { await iaSearchResults(s.iaQuery, 1, '', { record: false }); } catch (e) {} }
        await openIaItem(s.iaAlbumId, '', { restore: true });
        setTimeout(() => { iaTracks.scrollTop = s.iaScrollTop || 0; }, 200);
      } else if (s.iaQuery) {
        await iaSearchResults(s.iaQuery, 1, '', { record: false });
        setTimeout(() => { iaResults.scrollTop = s.iaScrollTop || 0; }, 200);
      }
      if (s.activeTab === 'ia') setSideTab('ia', false);
      else if (s.activeTab === 'dc') {
        if (s.dcCode && typeof dcRestore === 'function') { try { await dcRestore(s.dcCode); } catch (e) {} }
        setSideTab('dc', false);
      }
      const savedPlScrollTop = typeof s.plScrollTop === 'number' ? s.plScrollTop : (typeof s.libScrollTop === 'number' ? s.libScrollTop : 0);
      setTimeout(() => { if (s.activeTab === 'lib') plList.scrollTop = savedPlScrollTop || 0; }, 400);

      const st = await call('playback.getState');
      const live = st && (st.state === 'playing' || st.state === 'paused');
      if (!live && s.lastTrack && (s.lastTrack.path || s.lastTrack.originalUrl)) {
        const ltKey = favCanonicalStoredKey(s.lastTrack) || s.lastTrack.key || favKeyOf(s.lastTrack.originalUrl || s.lastTrack.path, s.lastTrack.path, s.lastTrack.subsong);
        restoredLastTrack = Object.assign({}, s.lastTrack, {
          key: ltKey,
          title: decodeDisplayText(s.lastTrack.title || ''),
          subText: decodeDisplayText(s.lastTrack.subText || ''),
        });
        lsLastTrackCache = restoredLastTrack;
        await syncAll();
        lsRenderRestoredCard();
      } else if (s.lastTrack) {
        lsLastTrackCache = null;
      }
    } catch (e) {
      // restore is best-effort
    } finally {
      lsRestoring = false;
      lsScheduleSave();
    }
  }
