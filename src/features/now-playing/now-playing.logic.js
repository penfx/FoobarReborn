  // Independent Now Playing queue (persisted; decoupled from user playlists).
  (function () {
    'use strict';
    const store = { tracks: [], index: 0, sourceMeta: { title: 'Now Playing' } };
    try { localStorage.removeItem('amv.npQueue.v1'); } catch (e) {}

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

    function enrichFormat(nt) {
      if (!nt) return nt;
      const paths = [nt.url, nt.local, nt.path].filter(Boolean);
      let remote = '';
      for (const p of paths) {
        let u = String(p);
        if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u) || u;
        if (/^https?:\/\//i.test(u)) { remote = u; break; }
      }
      if (remote && typeof iaQualityPlan === 'function') {
        try {
          const plan = iaQualityPlan(remote);
          if (plan && plan.target) {
            const tf = typeof iaFmtLabel === 'function'
              ? iaFmtLabel({ name: plan.target.name || plan.target.url || '', format: plan.target.format || '' })
              : '';
            if (tf) {
              nt.targetFormat = tf;
              const cur = String(nt.format || nt.codec || '').toUpperCase();
              if (!cur || cur === 'MP3' || cur === 'MPEG' || cur === 'AAC') {
                nt.format = tf;
                nt.codec = tf;
              }
            }
            if (!nt.url && plan.target.url) nt.url = plan.target.url;
          }
        } catch (e) {}
      }
      if (typeof archiveMetaFor === 'function') {
        try {
          const am = archiveMetaFor(remote || nt.path || nt.url);
          if (am) {
            if (!nt.identifier && am.identifier) nt.identifier = am.identifier;
            if (!nt.coverUrl && am.coverUrl) nt.coverUrl = am.coverUrl;
          }
        } catch (e) {}
      }
      return nt;
    }

    function normTrack(t) {
      if (!t) return null;
      if (typeof t === 'string') return enrichFormat({ path: t, title: '', artist: '', album: '', duration: 0, url: '', local: t, subsong: 0, playlistGuid: '', index: -1 });
      const path = t.path || t.url || t.local || '';
      const remote = /^https?:\/\//i.test(path) || (t.url && /^https?:\/\//i.test(t.url));
      const rawLocal = t.local || (!remote && path ? path : '');
      const subsong = subsongOf(t, rawLocal) || subsongOf(t, path);
      const local = remote ? rawLocal : withSubsong(rawLocal, subsong);
      return enrichFormat({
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
        format: t.format || t.codec || t.targetFormat || '',
        codec: t.codec || t.format || '',
        targetFormat: t.targetFormat || '',
        source: t.source || '',
        subsong: subsong || 0,
        playlistGuid: t.playlistGuid || '',
        index: typeof t.index === 'number' ? t.index : (typeof t.playlistIndex === 'number' ? t.playlistIndex : -1),
        dcXh: t.dcXh != null ? t.dcXh : (t._dcAlbum && t._dcAlbum.xh != null ? t._dcAlbum.xh : undefined),
        dcH: t.dcH != null ? t.dcH : (t._dcTrack && t._dcTrack.h != null ? t._dcTrack.h : undefined),
        dcKey: t.dcKey != null ? t.dcKey : (t._dcTrack && t._dcTrack.key != null ? t._dcTrack.key : undefined),
        localPath: t.localPath || rawLocal || '',
      });
    }

    function archiveStemKey(t) {
      if (!t) return '';
      for (const p of trackPaths(t)) {
        let u = String(p);
        if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u) || u;
        if (!/^https?:\/\//i.test(u)) continue;
        const m = /archive\.org\/download\/([^/?#]+)\//i.exec(u);
        if (!m) continue;
        let id = m[1];
        try { id = decodeURIComponent(id); } catch (e) {}
        let file = u.split('/').pop().split('?')[0];
        try { file = decodeURIComponent(file); } catch (e) {}
        const stem = typeof iaQualityStem === 'function' ? iaQualityStem(file) : file.replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase();
        if (stem) return String(id).toLowerCase() + '|' + stem;
      }
      if (t.identifier) {
        const ti = foldText(t.title || '');
        if (ti) return String(t.identifier).toLowerCase() + '|' + ti;
      }
      return '';
    }

    function foldText(s) {
      return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function variantScore(t) {
      let score = 0;
      for (const p of trackPaths(t)) {
        let u = String(p);
        if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u) || u;
        if (/\.(dsf|dff|dsd|iso)(\?|$)/i.test(u) || /\.(dsf|dff|dsd|iso)(\?|$)/i.test(p)) score += 130;
        if (/\.flac(\?|$)/i.test(u) || /\.flac(\?|$)/i.test(p)) score += 120;
        if (/\.wav(e)?(\?|$)/i.test(u)) score += 110;
        if (/\.mp3(\?|$)/i.test(u)) score -= 15;
        if (typeof isBufPath === 'function' && isBufPath(p)) score += 60;
      }
      const fmt = String(t.targetFormat || t.format || t.codec || '').toUpperCase();
      if (fmt === 'DSF' || fmt === 'DFF' || fmt === 'DSD' || fmt === 'ISO') score += 130;
      if (fmt === 'FLAC' || fmt === 'WAV' || fmt === 'ALAC') score += 90;
      if (fmt === 'MP3') score -= 8;
      return score;
    }

    function preferVariant(a, b) {
      return variantScore(a) >= variantScore(b) ? a : b;
    }

    function dedupeVariantTracks(tracks) {
      const list = (tracks || []).slice();
      const out = [];
      const stemAt = new Map();
      for (const t of list) {
        const sk = archiveStemKey(t);
        if (!sk) { out.push(t); continue; }
        const prevIdx = stemAt.get(sk);
        if (prevIdx == null) {
          stemAt.set(sk, out.length);
          out.push(t);
          continue;
        }
        const merged = preferVariant(out[prevIdx], t);
        out[prevIdx] = merged;
      }
      return out;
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
    let pruningQueue = false;
    async function pruneNowPlayingQueue() {
      const canLoad = window.__amvNowPlaying && window.__amvNowPlaying.canLoad;
      if (pruningQueue || typeof canLoad !== 'function' || !store.tracks.length) return;
      pruningQueue = true;
      try {
        const current = store.tracks[store.index];
        const kept = [];
        for (let i = 0; i < store.tracks.length; i++) {
          const t = store.tracks[i];
          if (await canLoad(t.local || t.path, t.url)) kept.push(t);
        }
        if (kept.length === store.tracks.length) return;
        store.tracks = kept;
        const hit = current ? findInQueue(trackPaths(current)) : -1;
        store.index = hit >= 0 ? hit : clampIndex(store.index, kept.length);
        if (window.__amvNb65 && typeof window.__amvNb65.setQueue === 'function') {
          window.__amvNb65.setQueue(kept.map(toAqItem), store.index, queueName());
        }
        emit('queue:changed', getQueue());
      } finally {
        pruningQueue = false;
      }
    }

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
      await pruneNowPlayingQueue();
      if (track) {
        const hit = findInQueue(trackPaths(track));
        if (hit < 0) return false;
        idx = hit;
      } else idx = clampIndex(idx, store.tracks.length);
      if (!store.tracks.length) return false;
      store.index = idx;
      const chosen = store.tracks[idx];
      if (chosen && typeof window.__amvPreviewTrackArt === 'function') window.__amvPreviewTrackArt(chosen);
      return playActiveIndex();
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

    function getQueue() {
      return { tracks: store.tracks.slice(), index: store.index, sourceMeta: Object.assign({}, store.sourceMeta) };
    }


    // ---- NB-74: adopt queues without restarting playback + follow the live track ----
    function adoptQueue(tracks, index, sourceMeta) {
      const list = dedupeVariantTracks((tracks || []).map(normTrack).filter(Boolean));
      store.tracks = list;
      store.index = list.length ? clampIndex(index, list.length) : 0;
      const title = sourceMeta && sourceMeta.title ? String(sourceMeta.title) : '';
      store.sourceMeta = Object.assign({}, sourceMeta || {}, { title: title || 'Now Playing' });
      emit('queue:changed', getQueue());
      if (!pruningQueue) pruneNowPlayingQueue().catch(() => {});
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
    function iaKeysForPaths(paths) {
      const keys = new Set();
      if (typeof iaKey !== 'function') return keys;
      for (const p of paths.filter(Boolean)) {
        try {
          let u = String(p);
          if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u) || u;
          const k = iaKey(u);
          if (k) keys.add(k);
          if (typeof iaVariantsOf === 'function') {
            const list = iaVariantsOf(u);
            if (list) for (const v of list) {
              if (v && v.url) { const vk = iaKey(v.url); if (vk) keys.add(vk); }
            }
          }
        } catch (e) {}
      }
      return keys;
    }

    function findInQueue(paths) {
      const keys = paths.filter(Boolean).map(pathKey);
      if (!keys.length) return -1;
      for (let i = 0; i < store.tracks.length; i++) {
        const tp = trackPaths(store.tracks[i]).map(pathKey);
        if (tp.some((x) => keys.includes(x))) return i;
      }
      const iaKeys = iaKeysForPaths(paths);
      if (iaKeys.size) {
        for (let i = 0; i < store.tracks.length; i++) {
          const tk = iaKeysForPaths(trackPaths(store.tracks[i]));
          for (const k of tk) if (iaKeys.has(k)) return i;
        }
      }
      const stems = new Set();
      for (const p of paths.filter(Boolean)) {
        const sk = archiveStemKey({ path: p, url: p, local: p });
        if (sk) stems.add(sk);
      }
      if (stems.size) {
        for (let i = 0; i < store.tracks.length; i++) {
          const sk = archiveStemKey(store.tracks[i]);
          if (sk && stems.has(sk)) return i;
        }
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
          fields: ['path', 'absolutePath', 'subsong', 'title', 'artist', 'albumArtist', 'album', 'duration', 'codec', 'bitrate'],
        });
        if (!r || !Array.isArray(r.tracks)) break;
        for (let j = 0; j < r.tracks.length; j++) {
          const t = r.tracks[j];
          const p = String(t.absolutePath || t.path || '');
          const remote = /^https?:\/\//i.test(p);
          out.push({
            path: p, local: p, url: remote ? p : (t.url || ''), title: t.title || '', artist: t.artist || t.albumArtist || '', album: t.album || '',
            duration: typeof t.duration === 'number' ? t.duration : 0, subsong: t.subsong || 0,
            codec: t.codec || '', format: t.codec || t.format || '', bitrate: t.bitrate || 0,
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
      try {
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.prunePlaylist === 'function') await window.__amvNowPlaying.prunePlaylist(guid);
      } catch (e) {}
      let tracks = await readPlaylistTracks(guid);
      if (!tracks.length) return false;
      tracks = dedupeVariantTracks(tracks.map(normTrack).filter(Boolean));
      if (!tracks.length) return false;
      let idx = typeof index === 'number' && index >= 0 ? index : 0;
      const loc = await currentLocation();
      if (loc && loc.playlistGuid === guid && typeof loc.index === 'number') {
        const livePaths = await liveTrackPaths();
        const hit = findInQueue(livePaths);
        if (hit >= 0) idx = hit;
        else if (loc.index >= 0 && loc.index < tracks.length) {
          const raw = await readPlaylistTracks(guid);
          const rawRow = raw[loc.index];
          if (rawRow) {
            const nh = findInQueue(trackPaths(normTrack(rawRow)));
            if (nh >= 0) idx = nh;
          }
        }
      }
      adoptQueue(tracks, idx, { title: name || (await playlistName(guid)), playlistGuid: guid });
      return true;
    }

    function dedupeVariantTracksInStore() {
      const before = store.tracks.length;
      const idxPath = store.tracks[store.index];
      store.tracks = dedupeVariantTracks(store.tracks);
      if (idxPath) {
        const hit = findInQueue(trackPaths(idxPath));
        if (hit >= 0) store.index = hit;
      }
      if (store.tracks.length !== before) emit('queue:changed', getQueue());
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
        if (hit !== store.index) { store.index = hit; emit('queue:changed', getQueue()); }
        return;
      }
      // Playing something outside the queue (e.g. started from foobar2000 itself): show its playlist.
      const loc = await currentLocation();
      if (seq !== followSeq || !loc || !loc.playlistGuid) return;
      await adoptPlaylist(loc.playlistGuid, typeof loc.index === 'number' ? loc.index : 0);
    }

    // Startup: empty queue + foobar2000 already playing a playlist -> populate from it.
    async function startupPopulate() {
      try {
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.pruneAll === 'function') await window.__amvNowPlaying.pruneAll();
        else if (window.__amvNowPlaying && typeof window.__amvNowPlaying.dropMissing === 'function') await window.__amvNowPlaying.dropMissing();
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.pruneFavorites === 'function') await window.__amvNowPlaying.pruneFavorites();
        await pruneNowPlayingQueue();
      } catch (e) {}
      if (store.tracks.length) return;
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

    const api = {
      playQueueIndex,
      replaceQueue,
      getQueue,
      adoptQueue,
      adoptPlaylist,
      followLiveTrack,
      startupPopulate,
      dedupeVariantTracks: dedupeVariantTracksInStore,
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

    // Sync/download status is painted directly by now-playing.view's paintAll;
    // it must never emit queue:changed (which would re-render the queue DOM on every poll tick).
  })();