  // Independent Now Playing queue (persisted; decoupled from user playlists).
  (function () {
    'use strict';
    const LS_KEY = 'amv.npQueue.v1';
    const store = { tracks: [], index: 0, sourceMeta: { title: 'Now Playing' } };

    function T(k, v) {
      try {
        return window.__amvLang && typeof window.__amvLang.t === 'function' ? window.__amvLang.t(k, v) : k;
      } catch (e) {
        return k;
      }
    }

    function emit(type, detail) {
      if (window.__amvBus && typeof window.__amvBus.emit === 'function') window.__amvBus.emit(type, detail);
    }

    function decodeLoose(v) {
      let s = String(v == null ? '' : v);
      if (!s || s.indexOf('%') < 0) return s;
      try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; }
    }

    function subsongOf(t, p) {
      const sub = parseInt(t && t.subsong, 10) || 0;
      if (sub) return sub;
      const m = /\|subsong:(\d+)$/i.exec(String(p || ''));
      return m ? (parseInt(m[1], 10) || 0) : 0;
    }

    function withSubsong(p, subsong) {
      const s = String(p || '');
      const sub = parseInt(subsong, 10) || 0;
      if (!s || !sub || /\|subsong:\d+$/i.test(s)) return s;
      return s + '|subsong:' + sub;
    }

    function normTrack(t) {
      if (!t) return null;
      if (typeof t === 'string') return { path: t, title: '', artist: '', album: '', duration: 0, url: '', local: t, subsong: 0, playlistGuid: '', index: -1 };
      const path = t.path || t.url || t.local || '';
      const remote = /^https?:\/\//i.test(path) || (t.url && /^https?:\/\//i.test(t.url));
      const rawLocal = t.local || (!remote && path ? path : '');
      const subsong = subsongOf(t, rawLocal) || subsongOf(t, path);
      const local = remote ? rawLocal : withSubsong(rawLocal, subsong);
      return {
        path,
        url: t.url || (remote ? path : ''),
        local,
        title: decodeLoose(t.title || ''),
        artist: decodeLoose(t.artist || t.albumArtist || ''),
        album: decodeLoose(t.album || ''),
        duration: t.duration || 0,
        size: t.size || 0,
        identifier: t.identifier || '',
        coverUrl: t.coverUrl || '',
        cover: t.cover || '',
        art: t.art || '',
        artwork: t.artwork || '',
        thumb: t.thumb || '',
        format: t.format || t.codec || '',
        codec: t.codec || '',
        source: t.source || '',
        subsong: subsong || 0,
        playlistGuid: t.playlistGuid || '',
        index: typeof t.index === 'number' ? t.index : (typeof t.playlistIndex === 'number' ? t.playlistIndex : -1),
      };
    }

    function toAqItem(t) {
      const remote = t.url && /^https?:\/\//i.test(t.url);
      const local = t.local || (!remote ? t.path : '');
      return {
        url: remote ? t.url : '',
        local: remote ? local : withSubsong(local, t.subsong),
        title: t.title,
        artist: t.artist,
        album: t.album,
        duration: t.duration,
        size: t.size,
        identifier: t.identifier,
        coverUrl: t.coverUrl,
        subsong: t.subsong || 0,
        playlistGuid: t.playlistGuid || '',
        index: typeof t.index === 'number' ? t.index : -1,
      };
    }

    function persist() {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({ tracks: store.tracks, index: store.index, sourceMeta: store.sourceMeta }));
      } catch (e) {}
    }

    function loadPersisted() {
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return;
        const j = JSON.parse(raw);
        if (!j || !Array.isArray(j.tracks)) return;
        store.tracks = j.tracks.map(normTrack).filter(Boolean);
        store.index = Math.max(0, Math.min(j.index || 0, Math.max(0, store.tracks.length - 1)));
        store.sourceMeta = j.sourceMeta || store.sourceMeta;
      } catch (e) {}
    }

    function queueName() {
      const t = store.sourceMeta && store.sourceMeta.title;
      return t ? String(t) : T('shell.nowPlayingQueue');
    }

    function applyToActiveQueue(playIndex) {
      const items = store.tracks.map(toAqItem);
      const idx = playIndex == null ? store.index : playIndex;
      store.index = Math.max(0, Math.min(idx, Math.max(0, items.length - 1)));
      if (window.__amvNb65 && typeof window.__amvNb65.setQueue === 'function') {
        window.__amvNb65.setQueue(items, store.index, queueName());
      }
      emit('queue:changed', { tracks: store.tracks.slice(), index: store.index, sourceMeta: Object.assign({}, store.sourceMeta) });
      persist();
    }

    async function playActiveIndex() {
      applyToActiveQueue(store.index);
      if (window.__amvNb65 && typeof window.__amvNb65.playIndex === 'function') {
        return window.__amvNb65.playIndex(store.index);
      }
      if (window.__amvQueue && typeof window.__amvQueue.play === 'function') return window.__amvQueue.play(store.index);
      return false;
    }

    // NB-77: play the queue row the user clicked. The panel queue can differ from the
    // activeArchiveQueue (adopted playlists / album-scoped queues), so sync the exact
    // panel queue into the playback queue first, then play this row's index/path.
    async function playQueueIndex(i, track) {
      if (!store.tracks.length) return false;
      let idx = clampIndex(i, store.tracks.length);
      if (track) {
        const cur = store.tracks[idx];
        const keys = trackPaths(track).map(pathKey).filter(Boolean);
        const curKeys = cur ? trackPaths(cur).map(pathKey).filter(Boolean) : [];
        const same = !keys.length || curKeys.some((k) => keys.includes(k));
        if (!same) {
          const hit = findInQueue(trackPaths(track));
          if (hit >= 0) idx = hit;
        }
      }
      store.index = idx;
      return playActiveIndex();
    }

    async function replaceQueue(tracks, startIndex, sourceMeta) {
      const list = (tracks || []).map(normTrack).filter(Boolean);
      store.tracks = list;
      store.index = list.length ? clampIndex(startIndex, list.length) : 0;
      userCleared = false;
      store.sourceMeta = Object.assign({ title: queueName() }, sourceMeta || {});
      applyToActiveQueue(store.index);
      emit('queue:active', { tracks: store.tracks.slice(), index: store.index, sourceMeta: store.sourceMeta });
      if (!list.length) return { ok: true, empty: true };
      const ok = await playActiveIndex();
      return { ok: !!ok };
    }

    function clampIndex(i, len) {
      if (!len) return 0;
      return Math.max(0, Math.min(i == null ? 0 : i, len - 1));
    }

    function asArray(trackOrTracks) {
      return Array.isArray(trackOrTracks) ? trackOrTracks : trackOrTracks ? [trackOrTracks] : [];
    }

    async function playNext(trackOrTracks) {
      const add = asArray(trackOrTracks).map(normTrack).filter(Boolean);
      const ins = store.index + 1;
      if (add.length) store.tracks.splice(ins, 0, ...add);
      else if (store.index < store.tracks.length - 1) {
        store.index += 1;
        applyToActiveQueue(store.index);
        return playActiveIndex();
      }
      applyToActiveQueue(store.index);
      if (add.length === 1 && ins === store.index + 1) {
        store.index = ins;
        applyToActiveQueue(store.index);
        return playActiveIndex();
      }
      return { ok: true };
    }

    async function addToQueue(trackOrTracks) {
      const add = asArray(trackOrTracks).map(normTrack).filter(Boolean);
      if (!add.length) return { ok: false };
      store.tracks.push(...add);
      if (store.tracks.length === add.length) store.index = 0;
      applyToActiveQueue(store.index);
      return { ok: true };
    }

    function removeFromQueue(index) {
      if (index < 0 || index >= store.tracks.length) return false;
      store.tracks.splice(index, 1);
      if (store.index >= store.tracks.length) store.index = Math.max(0, store.tracks.length - 1);
      else if (index < store.index) store.index -= 1;
      applyToActiveQueue(store.index);
      return true;
    }

    function moveQueueItem(fromIndex, toIndex) {
      if (fromIndex < 0 || fromIndex >= store.tracks.length) return false;
      const t = toIndex == null ? fromIndex : Math.max(0, Math.min(toIndex, store.tracks.length - 1));
      const item = store.tracks.splice(fromIndex, 1)[0];
      store.tracks.splice(t, 0, item);
      if (fromIndex === store.index) store.index = t;
      else if (fromIndex < store.index && t >= store.index) store.index -= 1;
      else if (fromIndex > store.index && t <= store.index) store.index += 1;
      applyToActiveQueue(store.index);
      return true;
    }

    function clearQueue() {
      userCleared = true;
      store.tracks = [];
      store.index = 0;
      applyToActiveQueue(0);
      emit('queue:active', { tracks: [], index: 0, sourceMeta: store.sourceMeta });
    }

    function getQueue() {
      return { tracks: store.tracks.slice(), index: store.index, sourceMeta: Object.assign({}, store.sourceMeta) };
    }


    // ---- NB-74: adopt queues without restarting playback + follow the live track ----
    let userCleared = false;
    function adoptQueue(tracks, index, sourceMeta) {
      const list = (tracks || []).map(normTrack).filter(Boolean);
      store.tracks = list;
      store.index = list.length ? clampIndex(index, list.length) : 0;
      const title = sourceMeta && sourceMeta.title ? String(sourceMeta.title) : '';
      store.sourceMeta = Object.assign({}, sourceMeta || {}, { title: title || 'Now Playing' });
      if (list.length) userCleared = false;
      persist();
      emit('queue:changed', getQueue());
      return getQueue();
    }

    async function fbInvoke(method, params) {
      try {
        const fb = window.fb2k;
        if (!fb || typeof fb.invoke !== 'function') return null;
        const r = await fb.invoke(method, params || {});
        if (r && r.success === false) return null;
        return r || null;
      } catch (e) { return null; }
    }

    function pathKey(p) {
      let s = String(p || '');
      try { s = decodeURI(s); } catch (e) {}
      return s.replace(/^file:\/\//i, '').toLowerCase();
    }
    function baseName(p) {
      const s = pathKey(p).split('?')[0];
      return s.slice(Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1);
    }
    function trackPaths(t) {
      return [t.path, t.url, t.local].filter(Boolean).map((x) => String(x).replace(/\|subsong:\d+$/, ''));
    }
    function findInQueue(paths) {
      const keys = paths.filter(Boolean).map(pathKey);
      if (!keys.length) return -1;
      for (let i = 0; i < store.tracks.length; i++) {
        const tp = trackPaths(store.tracks[i]).map(pathKey);
        if (tp.some((x) => keys.includes(x))) return i;
      }
      // cached buffer copies / proxy URLs: fall back to identical file names
      const bases = paths.filter(Boolean).map(baseName).filter((b) => b.length > 3);
      for (let i = 0; i < store.tracks.length; i++) {
        const tb = trackPaths(store.tracks[i]).map(baseName);
        if (tb.some((x) => bases.includes(x))) return i;
      }
      return -1;
    }

    async function readPlaylistTracks(guid) {
      const out = [];
      let start = 0;
      for (let guard = 0; guard < 100; guard++) {
        const r = await fbInvoke('playlist.getTracks', {
          playlistGuid: guid, start, count: 500,
          fields: ['path', 'absolutePath', 'subsong', 'title', 'artist', 'albumArtist', 'album', 'duration'],
        });
        if (!r || !Array.isArray(r.tracks)) break;
        for (let j = 0; j < r.tracks.length; j++) {
          const t = r.tracks[j];
          const p = String(t.absolutePath || t.path || '');
          out.push({
            path: p, local: p, title: t.title || '', artist: t.artist || t.albumArtist || '', album: t.album || '',
            duration: typeof t.duration === 'number' ? t.duration : 0, subsong: t.subsong || 0,
            playlistGuid: guid, index: start + j,
          });
        }
        start += r.tracks.length;
        if (!r.tracks.length || start >= (r.total || 0)) break;
      }
      return out;
    }

    async function playlistName(guid) {
      const r = await fbInvoke('playlist.getAll', {});
      const list = r && Array.isArray(r.playlists) ? r.playlists : [];
      const hit = list.find((x) => x && x.guid === guid);
      return hit && hit.name ? String(hit.name) : 'Playlist';
    }

    // Adopt a foobar2000 playlist as the Now Playing queue (does not start playback).
    async function adoptPlaylist(guid, index, name) {
      if (!guid) return false;
      const tracks = await readPlaylistTracks(guid);
      if (!tracks.length) return false;
      let idx = typeof index === 'number' && index >= 0 ? index : 0;
      adoptQueue(tracks, idx, { title: name || (await playlistName(guid)), playlistGuid: guid });
      return true;
    }

    async function currentLocation() {
      const loc = await fbInvoke('playback.getCurrentTrackIndex', {});
      return loc && loc.found ? loc : null;
    }

    async function liveTrackPaths() {
      const ct = await fbInvoke('playback.getCurrentTrack', {});
      const t = ct && ct.found && ct.track ? ct.track : null;
      if (!t) return [];
      return [t.absolutePath, t.path, t.handle].filter(Boolean).map(String);
    }

    let followSeq = 0;
    async function followLiveTrack() {
      if (window.__amvUserQueue && window.__amvUserQueue.isPlayingQueued()) return;
      const seq = ++followSeq;
      const paths = await liveTrackPaths();
      if (seq !== followSeq || !paths.length) return;
      const hit = findInQueue(paths);
      if (hit >= 0) {
        if (hit !== store.index) { store.index = hit; persist(); emit('queue:changed', getQueue()); }
        return;
      }
      // Playing something outside the queue (e.g. started from foobar2000 itself): show its playlist.
      const loc = await currentLocation();
      if (seq !== followSeq || !loc || !loc.playlistGuid) return;
      await adoptPlaylist(loc.playlistGuid, typeof loc.index === 'number' ? loc.index : 0);
    }

    // Startup: empty queue + foobar2000 already playing a playlist -> populate from it.
    async function startupPopulate() {
      if (store.tracks.length || userCleared) return;
      const loc = await currentLocation();
      if (store.tracks.length) return;
      if (loc && loc.playlistGuid) {
        await adoptPlaylist(loc.playlistGuid, typeof loc.index === 'number' ? loc.index : 0);
        return;
      }
      // stopped: fall back to the active playlist so the panel is not empty
      const act = await fbInvoke('playlist.getActive', {});
      const guid = act && (act.guid || act.playlistGuid);
      if (guid && !store.tracks.length) await adoptPlaylist(guid, 0);
    }

    loadPersisted();

    const api = {
      playQueueIndex,
      replaceQueue,
      playNext,
      addToQueue,
      removeFromQueue,
      moveQueueItem,
      clearQueue,
      getQueue,
      reload: loadPersisted,
      adoptQueue,
      adoptPlaylist,
      followLiveTrack,
      startupPopulate,
      _store: () => store,
    };

    if (window.__amvNowPlaying) Object.assign(window.__amvNowPlaying, api);
    else window.__amvNowPlaying = api;

    try {
      const fb = window.fb2k;
      if (fb && typeof fb.on === 'function') {
        fb.on('playback:trackChanged', () => { setTimeout(() => { followLiveTrack().catch(() => {}); }, 150); });
      }
    } catch (e) {}
    const startupTimer = () => { setTimeout(() => { startupPopulate().catch(() => {}); }, 1800); };
    if (document.readyState === 'complete') startupTimer();
    else window.addEventListener('load', startupTimer);

    if (window.__amvBus && typeof window.__amvBus.on === 'function') {
      window.__amvBus.on('sync:status', () => emit('queue:changed', getQueue()));
      window.__amvBus.on('sync:complete', () => emit('queue:changed', getQueue()));
    }
  })();