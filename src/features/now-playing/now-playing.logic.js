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

    function normTrack(t) {
      if (!t) return null;
      if (typeof t === 'string') return { path: t, title: '', artist: '', album: '', duration: 0, url: '', local: t };
      const path = t.path || t.url || t.local || '';
      const remote = /^https?:\/\//i.test(path) || (t.url && /^https?:\/\//i.test(t.url));
      return {
        path,
        url: t.url || (remote ? path : ''),
        local: t.local || (!remote && path ? path : ''),
        title: t.title || '',
        artist: t.artist || '',
        album: t.album || '',
        duration: t.duration || 0,
        size: t.size || 0,
        identifier: t.identifier || '',
        coverUrl: t.coverUrl || '',
        source: t.source || '',
      };
    }

    function toAqItem(t) {
      const remote = t.url && /^https?:\/\//i.test(t.url);
      return {
        url: remote ? t.url : '',
        local: t.local || (!remote ? t.path : ''),
        title: t.title,
        artist: t.artist,
        album: t.album,
        duration: t.duration,
        size: t.size,
        identifier: t.identifier,
        coverUrl: t.coverUrl,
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

    async function replaceQueue(tracks, startIndex, sourceMeta) {
      const list = (tracks || []).map(normTrack).filter(Boolean);
      store.tracks = list;
      store.index = list.length ? clampIndex(startIndex, list.length) : 0;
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
      store.tracks = [];
      store.index = 0;
      applyToActiveQueue(0);
      emit('queue:active', { tracks: [], index: 0, sourceMeta: store.sourceMeta });
    }

    function getQueue() {
      return { tracks: store.tracks.slice(), index: store.index, sourceMeta: Object.assign({}, store.sourceMeta) };
    }

    loadPersisted();

    const api = {
      replaceQueue,
      playNext,
      addToQueue,
      removeFromQueue,
      moveQueueItem,
      clearQueue,
      getQueue,
      reload: loadPersisted,
      _store: () => store,
    };

    if (window.__amvNowPlaying) Object.assign(window.__amvNowPlaying, api);
    else window.__amvNowPlaying = api;

    if (window.__amvBus && typeof window.__amvBus.on === 'function') {
      window.__amvBus.on('sync:status', () => emit('queue:changed', getQueue()));
      window.__amvBus.on('sync:complete', () => emit('queue:changed', getQueue()));
    }
  })();