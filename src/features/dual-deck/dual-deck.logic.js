  const DD_PORT = 47890;
  const DD_FADE_MS = 5000;
  const DD_PREFETCH_SEC = 10;
  const DD_PL_NAME = 'Dual-Deck Live';
  const DD_BIN = '/Users/utninh/Working/FoobarReborn/dual-deck-sidecar/target/release/amv-dual-deck';
  const DD_MIX_PATH = '/tmp/amv-dual-deck-mix.wav';
  let ddMixSeq = 0;
  let ddMixFile = DD_MIX_PATH;

  function ddLiveUrl() {
    return 'http://127.0.0.1:' + DD_PORT + '/dual-deck/live.wav';
  }
  function ddMixPath() {
    return ddMixFile;
  }
  function ddNextMixPath() {
    ddMixSeq += 1;
    ddMixFile = '/tmp/amv-dual-deck-mix-' + ddMixSeq + '.wav';
    return ddMixFile;
  }
  function isDualDeckPath(p) {
    const s = String(p || '');
    if (/^https?:\/\/127\.0\.0\.1:\d+\/dual-deck\//i.test(s)) return true;
    return /(?:^|\/)amv-dual-deck-mix(?:-\d+)?\.wav$/i.test(s.replace(/^file:\/\//i, ''));
  }
  function ddFadeMs(remainingMs, reason) {
    const left = Math.max(0, Number(remainingMs) || 0);
    if (reason === 'eof') {
      // Poll is 250 ms, so the 5.0 s mark is usually crossed between ticks.
      if (left + 250 < DD_FADE_MS) return 0;
      return Math.min(DD_FADE_MS, Math.max(1, Math.round(left)));
    }
    if (reason === 'next') return Math.min(DD_FADE_MS, Math.round(left));
    return 0;
  }
  function ddShouldMix(ctx) {
    if (!ctx || !ctx.playing || ctx.paused || ctx.repeatTrack || !ctx.hasNext || !ctx.healthOk) return false;
    if (!ctx.outPath || !ctx.inPath) return false;
    if (ctx.reason === 'eof' && !(Number(ctx.durationSec) >= 5)) return false;
    return ddFadeMs(ctx.remainingMs, ctx.reason) > 0;
  }

  let ddActive = 'A';
  let ddHold = false;
  let ddLogical = null;
  let ddMixTimer = 0;
  let ddOutPath = '';
  let ddInPath = '';
  let ddInStartSec = 0;
  let ddFadeMsActive = 0;
  let ddMixStartedAt = 0;
  let ddOutPosAtMix = 0;
  let ddWs = null;
  let ddPrefetchKey = '';
  let ddNextLoc = null;
  let ddInTrack = null;
  let ddPoll = 0;
  let ddFinishSeek = false;
  let ddPromoted = false;
  let ddPrepared = null;
  let ddPreparing = false;
  let ddRenderBusy = false;
  let ddStarting = false;
  let ddRetryUntil = 0;
  let ddAnchorLoc = null;
  let ddLiveGuid = '';
  let ddWsChain = Promise.resolve();

  function ddHolding() { return ddHold; }
  function ddLogicalTrack() { return ddLogical; }
  function ddIdleDeck() { return ddActive === 'A' ? 'B' : 'A'; }
  function ddNextPath(item) {
    if (!item) return '';
    if (item.localCache) return String(item.localCache);
    if (item.local) return String(item.local);
    return String(item.url || item.path || '');
  }

  async function ddEnsure() {
    try {
      const r = await fetch('http://127.0.0.1:' + DD_PORT + '/health');
      if (r && r.ok) return true;
    } catch (e) {}
    try {
      if (typeof call === 'function') {
        await call('shell.spawn', { executable: DD_BIN, args: ['--port', String(DD_PORT)] });
      }
    } catch (e2) { return false; }
    try {
      const r2 = await fetch('http://127.0.0.1:' + DD_PORT + '/health');
      return !!(r2 && r2.ok);
    } catch (e3) { return false; }
  }

  function ddWsSendNow(obj) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (msg) => { if (!settled) { settled = true; resolve(msg); } };
      try {
        const attach = () => {
          const onMsg = (ev) => {
            let msg = null;
            try { msg = JSON.parse(String(ev.data || '')); } catch (e) { return; }
            if (!msg || msg.type === 'telemetry') return;
            ddWs.removeEventListener('message', onMsg);
            done(msg);
          };
          ddWs.addEventListener('message', onMsg);
          ddWs.send(JSON.stringify(obj));
        };
        if (!ddWs || ddWs.readyState > 1) ddWs = null;
        if (!ddWs) {
          ddWs = new WebSocket('ws://127.0.0.1:' + DD_PORT + '/ws');
          ddWs.addEventListener('open', attach);
          ddWs.addEventListener('error', () => done({ ok: false, error: 'ws' }));
        } else if (ddWs.readyState === 1) attach();
        else ddWs.addEventListener('open', attach);
        const waitMs = obj && obj.op === 'render' ? 20000 : 8000;
        setTimeout(() => done({ ok: false, error: 'timeout' }), waitMs);
      } catch (e) { done({ ok: false, error: String(e) }); }
    });
  }
  function ddWsSend(obj) {
    const run = ddWsChain.then(() => ddWsSendNow(obj), () => ddWsSendNow(obj));
    ddWsChain = run.then(() => {}, () => {});
    return run;
  }

  async function ddLoad(deck, path) {
    const ack = await ddWsSend({ op: 'load', deck, path });
    return !!(ack && ack.ok);
  }
  async function ddSeek(deck, positionSec) {
    const ack = await ddWsSend({ op: 'seek', deck, positionSec });
    return !!(ack && ack.ok);
  }

  async function ddCachedOrPath(raw) {
    let p = String(raw || '');
    if (!p) return '';
    if (typeof bufNormPath === 'function') p = bufNormPath(p);
    if (typeof isDualDeckPath === 'function' && isDualDeckPath(p)) return '';
    const url = (typeof getOriginalUrl === 'function') ? (getOriginalUrl(p) || p) : p;
    if (/^https?:\/\//i.test(url) && typeof bufIsReady === 'function' && typeof bufCachePathFor === 'function') {
      try {
        if (await bufIsReady(url)) return bufCachePathFor(url);
      } catch (e) {}
      return url;
    }
    return p;
  }

  async function ddResolveCurrentPath() {
    const cur = track ? String(track.absolutePath || track.path || '') : '';
    return ddCachedOrPath(cur);
  }

  async function ddResolveNextItem() {
    if (window.__amvUserQueue && window.__amvUserQueue.count() > 0) {
      const items = window.__amvUserQueue.items() || [];
      const it = items[0];
      if (!it) return null;
      const path = await ddCachedOrPath(it.absolutePath || it.path || '');
      return path ? { path, local: path, guid: '', index: -1, title: it.title || '', artist: it.artist || '', album: it.album || '', duration: it.duration || 0, absolutePath: path } : null;
    }
    if (typeof aqQueueActiveForCurrent === 'function' && aqQueueActiveForCurrent() && activeArchiveQueue) {
      const q = activeArchiveQueue;
      let j = q.index + 1;
      if (j >= q.items.length) {
        if (order && order.name === 'repeat-playlist') j = 0;
        else return null;
      }
      const it = q.items[j] || {};
      const path = await ddCachedOrPath(it.local || it.url || '');
      return path ? { path, local: it.local || '', url: it.url || '', guid: '', index: j, archive: true, title: it.title || '', artist: it.artist || '', album: it.album || '', duration: it.duration || 0, absolutePath: it.local || path } : null;
    }
    let loc = await call('playback.getCurrentTrackIndex');
    const livePath = await ddCurrentPlaybackPath();
    if (isDualDeckPath(livePath) || (ddLiveGuid && loc && loc.playlistGuid === ddLiveGuid)) {
      loc = ddAnchorLoc;
    } else if (loc && loc.found && loc.playlistGuid) {
      ddAnchorLoc = { found: true, playlistGuid: loc.playlistGuid, index: loc.index };
    }
    if (!loc || !loc.found || !loc.playlistGuid) return null;
    if (typeof readPlaylistPaths !== 'function') return null;
    const rows = await readPlaylistPaths(loc.playlistGuid);
    let j = loc.index + 1;
    if (j >= rows.length) {
      if (order && order.name === 'repeat-playlist') j = 0;
      else return null;
    }
    const path = await ddCachedOrPath(rows[j]);
    if (!path) return null;
    const meta = await call('playlist.getTracks', { playlistGuid: loc.playlistGuid, start: j, count: 1, fields: ['path', 'absolutePath', 'title', 'artist', 'album', 'duration'] });
    const row = meta && Array.isArray(meta.tracks) ? meta.tracks[0] : null;
    return {
      path,
      guid: loc.playlistGuid,
      index: j,
      title: row && row.title || '',
      artist: row && row.artist || '',
      album: row && row.album || '',
      duration: row && row.duration || 0,
      absolutePath: row && (row.absolutePath || row.path) || path,
    };
  }

  function ddTrackFromLoc(loc, path) {
    if (!loc) return { path, absolutePath: path, title: '', artist: '', album: '', duration: 0, playlistGuid: '', index: -1 };
    return {
      path: loc.absolutePath || path,
      absolutePath: loc.absolutePath || path,
      title: loc.title || '',
      artist: loc.artist || '',
      album: loc.album || '',
      duration: loc.duration || 0,
      playlistGuid: loc.guid || '',
      index: typeof loc.index === 'number' ? loc.index : -1,
    };
  }

  async function ddEnsurePlaylist() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === DD_PL_NAME && !x.isAutoplaylist && !x.isLocked);
    if (found) { ddLiveGuid = found.guid; return found.guid; }
    const c = await call('playlist.create', { name: DD_PL_NAME });
    ddLiveGuid = c && c.guid ? c.guid : '';
    return ddLiveGuid;
  }

  async function ddCurrentPlaybackPath() {
    const ct = await call('playback.getCurrentTrack');
    const t = ct && ct.found && ct.track ? ct.track : null;
    return t ? String(t.absolutePath || t.path || '') : '';
  }

  // Bridge has no playlist.playPath. Play one path from the hidden Dual-Deck Live playlist.
  async function ddPlayPath(path) {
    const guid = await ddEnsurePlaylist();
    if (!guid || !path) return false;
    const act = await call('playlist.getActive');
    const prev = act && (act.guid || act.playlistGuid) ? String(act.guid || act.playlistGuid) : '';
    const cleared = await callResult('playlist.clear', { playlistGuid: guid });
    if (!cleared.ok) return false;
    const added = await callResult('playlist.addPaths', { playlistGuid: guid, paths: [path] });
    if (!added.ok || (added.data && added.data.addedCount === 0)) return false;
    const listed = await call('playlist.getTracks', { playlistGuid: guid, start: 0, count: 4, fields: ['path', 'absolutePath'] });
    const rows = listed && Array.isArray(listed.tracks) ? listed.tracks : [];
    const only = rows.length === 1 ? String(rows[0].absolutePath || rows[0].path || '') : '';
    if (!isDualDeckPath(only) || only.indexOf(path.split('/').pop()) < 0) return false;
    await call('playlist.setActive', { playlistGuid: guid });
    await call('playlist.playTrack', { playlistGuid: guid, index: 0 });
    if (prev && prev !== guid) await call('playlist.setActive', { playlistGuid: prev });
    for (let i = 0; i < 25; i++) {
      if (isDualDeckPath(await ddCurrentPlaybackPath())) return true;
      await new Promise((r) => setTimeout(r, 40));
    }
    return false;
  }

  async function ddPrefetchNext() {
    if (!(await ddEnsure())) return false;
    const outPath = await ddResolveCurrentPath();
    const next = await ddResolveNextItem();
    const inPath = ddNextPath(next);
    if (!inPath || !outPath) return false;
    const key = outPath + '\0' + inPath;
    if (ddPrefetchKey === key && ddOutPath && ddInPath) return true;
    ddOutPath = outPath;
    ddInPath = inPath;
    ddNextLoc = next;
    ddInTrack = ddTrackFromLoc(next, inPath);
    if (!(await ddLoad(ddActive, outPath))) return false;
    if (!(await ddLoad(ddIdleDeck(), inPath))) return false;
    ddPrefetchKey = key;
    return true;
  }

  async function ddRenderTail(position, fadeMs) {
    if (ddRenderBusy) return '';
    ddRenderBusy = true;
    try {
      if (!(await ddSeek(ddActive, position))) return '';
      if (!(await ddSeek(ddIdleDeck(), 0))) return '';
      const path = ddNextMixPath();
      const rendered = await ddWsSend({ op: 'render', from: ddActive, to: ddIdleDeck(), ms: fadeMs, path, tail: true });
      if (!rendered || !rendered.ok) return '';
      return path;
    } finally {
      ddRenderBusy = false;
    }
  }

  async function ddPrepareEofMix() {
    if ((ddHold && !ddPromoted) || ddPrepared || ddPreparing) return;
    ddPreparing = true;
    try {
      await ddPrepareEofMixBody();
    } finally {
      ddPreparing = false;
    }
  }

  async function ddPrepareEofMixBody() {
    const pos = await call('playback.getPosition');
    const duration = (pos && pos.duration) || 0;
    if (!(duration >= 5)) return;
    if (!ddOutPath || !ddInPath) {
      try { await ddPrefetchNext(); } catch (e) {}
    }
    if (!ddOutPath || !ddInPath) return;
    const startAt = Math.max(0, duration - DD_FADE_MS / 1000);
    const path = await ddRenderTail(startAt, DD_FADE_MS);
    if (!path) return;
    ddPrepared = { path, position: startAt, fadeMs: DD_FADE_MS, key: ddPrefetchKey };
  }

  async function ddStartMix(reason) {
    if (ddHold && !ddPromoted) return true;
    if (Date.now() < ddRetryUntil) return false;
    const st = await call('playback.getState');
    const pos = await call('playback.getPosition');
    const duration = (pos && pos.duration) || 0;
    const position = (pos && pos.position) || 0;
    const remainingMs = Math.max(0, duration - position) * 1000;
    if (!ddOutPath || !ddInPath) {
      try { await ddPrefetchNext(); } catch (e) {}
    }
    if (!ddAnchorLoc) {
      const loc = await call('playback.getCurrentTrackIndex');
      if (loc && loc.found && loc.playlistGuid && loc.playlistGuid !== ddLiveGuid) {
        ddAnchorLoc = { found: true, playlistGuid: loc.playlistGuid, index: loc.index };
      }
    }
    const ctx = {
      playing: !!(st && st.state === 'playing'),
      paused: !!(st && st.state === 'paused'),
      repeatTrack: !!(typeof order !== 'undefined' && order && order.name === 'repeat-track'),
      hasNext: !!ddInPath,
      reason,
      durationSec: duration,
      remainingMs,
      healthOk: await ddEnsure(),
      outPath: ddOutPath,
      inPath: ddInPath,
    };
    if (!ddShouldMix(ctx)) return false;
    const fadeMs = ddFadeMs(remainingMs, reason);
    let path = '';
    let renderPos = position;
    if (reason === 'eof' && ddPrepared && ddPrepared.key === ddPrefetchKey && Math.abs(ddPrepared.position - position) < 0.35) {
      path = ddPrepared.path;
      renderPos = ddPrepared.position;
    } else {
      while (ddPreparing || ddRenderBusy) await new Promise((r) => setTimeout(r, 40));
      path = await ddRenderTail(position, fadeMs);
      renderPos = position;
    }
    ddPrepared = null;
    if (!path) {
      ddRetryUntil = Date.now() + 4000;
      return false;
    }
    const outgoing = ddPromoted && ddLogical ? ddLogical : track;
    ddHold = true;
    ddPromoted = false;
    ddLogical = outgoing;
    ddFadeMsActive = fadeMs;
    ddInStartSec = fadeMs / 1000;
    ddMixStartedAt = performance.now();
    ddOutPosAtMix = position;
    ddActive = ddIdleDeck();
    ddFinishSeek = true;
    ddStarting = true;
    const liveOk = await ddPlayPath(path);
    ddStarting = false;
    if (!liveOk) {
      ddHold = false;
      ddLogical = null;
      ddFinishSeek = false;
      ddRetryUntil = Date.now() + 4000;
      return false;
    }
    const after = await call('playback.getPosition');
    const livePos = after && typeof after.position === 'number' ? after.position : 0;
    const drift = Math.max(0, position - renderPos);
    if (drift > 0.04 && Math.abs(livePos - drift) > 0.03) {
      await call('playback.setPosition', { position: drift });
    }
    ddFinishSeek = false;
    if (ddMixTimer) clearTimeout(ddMixTimer);
    ddMixTimer = setTimeout(() => { ddFinishMix().catch(() => {}); }, fadeMs);
    return true;
  }

  async function ddFinishMix() {
    if (ddMixTimer) { clearTimeout(ddMixTimer); ddMixTimer = 0; }
    if (!ddInPath) {
      ddHold = false;
      ddPromoted = false;
      return false;
    }
    ddPromoted = true;
    ddLogical = ddInTrack || ddTrackFromLoc(ddNextLoc, ddInPath);
    if (ddLogical && ddLogical.playlistGuid && ddLogical.index >= 0) {
      ddAnchorLoc = { found: true, playlistGuid: ddLogical.playlistGuid, index: ddLogical.index };
    }
    ddPrefetchKey = '';
    ddOutPath = ddInPath;
    if (typeof syncAll === 'function') syncAll();
    return true;
  }

  async function ddPlayAfterIncoming() {
    const loc = ddNextLoc;
    ddHold = false;
    ddPromoted = false;
    ddLogical = null;
    if (loc && loc.archive && typeof aqPlayIndex === 'function') {
      const n = loc.index + 1;
      if (activeArchiveQueue && n < activeArchiveQueue.items.length) return aqPlayIndex(n);
      if (activeArchiveQueue && order && order.name === 'repeat-playlist') return aqPlayIndex(0);
      return false;
    }
    if (loc && loc.guid && loc.index >= 0) {
      const rows = typeof readPlaylistPaths === 'function' ? await readPlaylistPaths(loc.guid) : [];
      let j = loc.index + 1;
      if (j >= rows.length) {
        if (order && order.name === 'repeat-playlist') j = 0;
        else return false;
      }
      const played = await call('playlist.playTrack', { playlistGuid: loc.guid, index: j });
      return !!played || played === null;
    }
    await call('playback.next');
    return true;
  }

  async function ddOnHeldEof() {
    if (!ddHold) return;
    if (!ddPromoted) await ddFinishMix();
    await ddPlayAfterIncoming();
    if (typeof syncAll === 'function') syncAll();
  }

  async function ddCancelMixToOutgoing(seekSec) {
    if (ddMixTimer) { clearTimeout(ddMixTimer); ddMixTimer = 0; }
    ddHold = false;
    ddPromoted = false;
    const path = ddOutPath;
    ddLogical = null;
    if (!path) return;
    await ddPlayPath(path);
    if (typeof seekSec === 'number') await call('playback.setPosition', { position: Math.max(0, seekSec) });
  }

  function ddLogicalPosition() {
    if (!ddHold || ddPromoted) return null;
    const elapsed = Math.max(0, (performance.now() - ddMixStartedAt) / 1000);
    return ddOutPosAtMix + elapsed;
  }

  async function ddReleaseHoldIfLeftMix() {
    if (!ddHold || ddStarting) return;
    const path = await ddCurrentPlaybackPath();
    if (isDualDeckPath(path)) return;
    if (ddMixTimer) { clearTimeout(ddMixTimer); ddMixTimer = 0; }
    ddHold = false;
    ddPromoted = false;
    ddLogical = null;
    ddRetryUntil = Date.now() + 4000;
    if (typeof syncAll === 'function') syncAll();
  }

  async function ddPollTick() {
    if (ddHold) await ddReleaseHoldIfLeftMix();
    if (ddHold && !ddPromoted) return;
    if (Date.now() < ddRetryUntil) return;
    if (typeof state !== 'undefined' && state !== 'playing') return;
    const pos = await call('playback.getPosition');
    if (!pos || !(pos.duration > 0)) return;
    const remain = pos.duration - pos.position;
    if (remain <= DD_PREFETCH_SEC) {
      try { await ddPrefetchNext(); } catch (e) {}
    }
    if ((!ddHold || ddPromoted) && remain <= 8 && remain > (DD_FADE_MS + 250) / 1000) {
      try { await ddPrepareEofMix(); } catch (e) {}
    }
    if (remain <= (DD_FADE_MS + 250) / 1000 && remain > 0.05) {
      try { await ddStartMix('eof'); } catch (e) {}
    }
  }

  if (typeof on === 'function') {
    on('playback:paused', () => {
      if (!ddHold) return;
      ddWsSend({ op: 'pause' }).catch(() => {});
    });
    on('playback:starting', () => {
      if (!ddHold) return;
      ddWsSend({ op: 'play' }).catch(() => {});
    });
    on('playback:seeked', (e) => {
      if (!ddHold || ddFinishSeek || ddPromoted) return;
      const pos = e && typeof e.position === 'number' ? e.position : ddOutPosAtMix;
      ddCancelMixToOutgoing(pos).catch(() => {});
    });
    on('playback:trackChanged', () => {
      if (ddHold) return;
      ddPrefetchKey = '';
      ddPrepared = null;
    });
    ddPoll = setInterval(() => { ddPollTick().catch(() => {}); }, 250);
  }

  window.__amvDualDeck = {
    liveUrl: ddLiveUrl,
    holding: ddHolding,
    logicalTrack: ddLogicalTrack,
    logicalPosition: ddLogicalPosition,
    startMix: ddStartMix,
    prefetch: ddPrefetchNext,
    promoted: () => ddPromoted,
  };
