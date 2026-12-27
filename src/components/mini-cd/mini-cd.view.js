  // ======================= Mini buffering CD (selected track buffering → dock into main CD) =======================
  const miniCdEl = document.getElementById('miniCd');
  const mini = { state: 'hidden', owner: 0, artSeq: 0, artKey: '', hideTimer: 0, dockResolve: null, swapResolve: null, C: 2 * Math.PI * 46.4 };
  function miniPlace() {
    if (!miniCdEl) return;
    const srcEl = (artMode === 'cover' && coverWrap) ? coverWrap : discWrap;
    const dl = parseFloat(srcEl.style.left) || 0, dt = parseFloat(srcEl.style.top) || 0;
    const D = parseFloat(srcEl.style.width) || srcEl.offsetWidth || 300;
    const S = Math.round(Math.max(50, Math.min(70, D * 0.19)));
    miniCdEl.style.width = S + 'px';
    miniCdEl.style.height = S + 'px';
    // upper-left corner of the main artwork, slightly overlapping its rim; kept inside the stage
    let left = dl - S * 0.34;
    let top = dt - S * 0.30;
    left = Math.max(2, left);
    if (artMode === 'cover') top = Math.max(top, stageHeaderBottom + 2);
    const maxTop = (stageEl.clientHeight || 600) - S - 2;
    top = Math.min(Math.max(2, top), maxTop);
    miniCdEl.style.left = Math.round(left) + 'px';
    miniCdEl.style.top = Math.round(top) + 'px';
    const fb = miniCdEl.querySelector('.miniFallback');
    if (fb) fb.style.fontSize = Math.round(S * 0.3) + 'px';
  }
  function miniSetArt(src) {
    const img = miniCdEl.querySelector('.miniArt'), fb = miniCdEl.querySelector('.miniFallback');
    if (src) { img.src = src; img.style.display = 'block'; fb.style.display = 'none'; }
    else { img.style.display = 'none'; img.removeAttribute('src'); fb.style.display = 'flex'; }
  }
  async function miniLoadArt(item) {
    const seq = ++mini.artSeq;
    const key = (item.coverUrl || '') + '|' + (item.identifier || '');
    if (key === mini.artKey && mini.state !== 'hidden') return;
    mini.artKey = key;
    // current main art is for the old track; start from the fallback disc, then swap in the incoming cover
    miniSetArt(null);
    let src = null;
    try {
      if (item.coverUrl) src = await iaCoverDataUrl(item.coverUrl);
      if (!src && item.identifier) src = await iaCoverDataUrl(iaThumbUrl(item.identifier));
    } catch (e) { src = null; }
    if (seq !== mini.artSeq || !src) return;
    const img = miniCdEl.querySelector('.miniArt');
    img.style.opacity = '0';
    miniSetArt(src);
    requestAnimationFrame(() => { img.style.opacity = '1'; });
  }
  function miniProgress(frac) {
    const prg = miniCdEl.querySelector('.prg'), pct = miniCdEl.querySelector('.miniPct');
    // SVG presentation attributes (not CSS px styles) so WKWebView honours the dash lengths
    const C = prg.getTotalLength() || mini.C;
    prg.style.removeProperty('stroke-dasharray'); prg.style.removeProperty('stroke-dashoffset');
    prg.setAttribute('stroke-dasharray', C.toFixed(2) + ' ' + C.toFixed(2));
    if (frac == null || !isFinite(frac) || frac < 0) {
      miniCdEl.classList.add('indet');
      pct.textContent = '';
      return;
    }
    miniCdEl.classList.remove('indet');
    const f = Math.max(0, Math.min(1, frac));
    prg.setAttribute('stroke-dashoffset', (C * (1 - f)).toFixed(2));
    pct.textContent = Math.round(f * 100) + '%';
  }
  const discEl = document.getElementById('disc');
  const SWAP_ARM_MS = 240, SWAP_EJECT_MS = 300, SWAP_FLY_MS = 580;
  function swapResetStage() {
    // restore the main disc + tonearm/spin control to a clean state (abort or finish)
    if (discEl) { discEl.style.transition = 'none'; discEl.style.transform = ''; discEl.style.opacity = ''; requestAnimationFrame(() => { if (discEl) discEl.style.transition = ''; }); }
    discArtHoldRelease();
    bgHoldRelease();
  }
  function swapAbort() {
    if (!swapCtl.active && !mini.swapResolve) return;
    swapCtl.gen++;
    swapCtl.active = false;
    swapCtl.armHold = false;
    swapCtl.spinHold = false;
    swapCtl.phase = '';
    swapCtl.expectPath = '';
    swapResetStage();
    if (miniCdEl) {
      miniCdEl.style.visibility = '';
      miniCdEl.style.transform = '';
      miniCdEl.classList.remove('dock');
      const ring = miniCdEl.querySelector('.miniRing'), pct = miniCdEl.querySelector('.miniPct');
      ring.style.transition = ''; ring.style.opacity = '';
      pct.style.transition = ''; pct.style.opacity = '';
    }
    if (mini.swapResolve) { const r = mini.swapResolve; mini.swapResolve = null; r(false); }
  }
  // Called every frame: once the NEW track is really playing, release the tonearm + spin holds.
  function swapReleaseCheck(now) {
    if (!swapCtl.spinHold || swapCtl.active) return;
    const p = track ? bufNormSafe(track.absolutePath || track.path || '') : '';
    const onNew = !!swapCtl.expectPath && !!p && p === swapCtl.expectPath;
    if ((onNew && (state === 'playing' || state === 'paused')) || now - swapCtl.awaitSince > 6000) {
      swapCtl.spinHold = false;
      swapCtl.armHold = false;
      swapCtl.expectPath = '';
    }
  }
  function swapTween(ms, gen, fn) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const step = (now) => {
        if (gen !== swapCtl.gen) { resolve(false); return; }
        const t = Math.max(0, Math.min(1, (now - t0) / ms));
        fn(t);
        if (t >= 1) { resolve(true); return; }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  function miniShow(item, reqId) {
    if (!miniCdEl) return;
    clearTimeout(mini.hideTimer);
    if (mini.state === 'swapping' || mini.state === 'docking') swapAbort();
    const wasVisible = mini.state === 'buffering';
    mini.owner = reqId;
    mini.state = 'buffering';
    miniCdEl.classList.remove('dock', 'out');
    miniCdEl.style.transition = '';
    miniCdEl.style.transform = '';
    miniCdEl.style.visibility = '';
    miniPlace();
    miniCdEl.classList.add('on');
    if (!wasVisible) {
      // restart the entrance from the small spring state
      const pop = miniCdEl.querySelector('.miniPop');
      miniCdEl.classList.remove('show');
      void pop.offsetWidth;
    }
    miniProgress(null);
    requestAnimationFrame(() => { if (mini.state === 'buffering') miniCdEl.classList.add('show'); });
    miniLoadArt(item);
  }
  function miniHide(reqId) {
    if (!miniCdEl || mini.state === 'hidden') return;
    if (reqId !== undefined && reqId !== mini.owner) return;
    if (mini.state === 'swapping' || mini.state === 'docking') {
      swapAbort();
      mini.state = 'hidden';
      mini.artKey = '';
      miniCdEl.classList.remove('on', 'show', 'dock', 'out', 'indet');
      return;
    }
    mini.state = 'hiding';
    mini.artSeq++;
    miniCdEl.classList.remove('show');
    miniCdEl.classList.add('out');
    clearTimeout(mini.hideTimer);
    mini.hideTimer = setTimeout(() => {
      if (mini.state !== 'hiding') return;
      mini.state = 'hidden';
      mini.artKey = '';
      miniCdEl.classList.remove('on', 'out', 'indet');
    }, 300);
  }
  // Turntable disc swap, then playback starts (caller plays only after this resolves):
  //  1) tonearm lifts to its parked rest  2) current main disc slides right and fades out
  //  3) the stationary mini CD flies along a parabolic arc into the centre  4) hand-off to the main disc (still)
  // The target rect (discWrap = main disc slot) is re-read every frame so layout shifts stay pixel-exact.
  function miniDock(reqId) {
    return new Promise((resolve) => {
      if (!miniCdEl || mini.state !== 'buffering' || reqId !== mini.owner) { resolve(false); return; }
      if (mini.swapResolve) { const r = mini.swapResolve; mini.swapResolve = null; r(false); }
      mini.swapResolve = resolve;
      mini.state = 'swapping';
      miniProgress(1);
      const gen = ++swapCtl.gen;
      swapCtl.active = true;
      swapCtl.phase = 'arm';
      swapCtl.armHold = true;
      swapCtl.spinHold = true;
      swapCtl.expectPath = '';
      discArtHoldStart();
      bgHoldStart();
      const ring = miniCdEl.querySelector('.miniRing'), pct = miniCdEl.querySelector('.miniPct');
      const alive = () => gen === swapCtl.gen && (mini.state === 'swapping' || mini.state === 'docking');
      const finishResolve = (ok) => { if (mini.swapResolve) { const r = mini.swapResolve; mini.swapResolve = null; r(ok); } };
      (async () => {
        // ---- Phase 1: park the tonearm ----
        const armFrom = armAngle;
        let ok = await swapTween(SWAP_ARM_MS, gen, (t) => {
          armAngle = armFrom + (ARM_PARK - armFrom) * easeInOut(t);
          const armT = 'rotate(' + armAngle.toFixed(2) + 'deg)';
          armGroupEl._armT = armT;
          armGroupEl._armA = armAngle;
          armGroupEl.style.transform = armT;
        });
        if (!ok || !alive()) return;
        armAngle = ARM_PARK;
        // ---- Phase 2: eject the current main disc to the right ----
        swapCtl.phase = 'eject';
        const hadDisc = !!(track && state !== 'stopped') || artEl.style.display !== 'none' || fallbackEl.style.display !== 'none';
        if (hadDisc && discEl && artMode !== 'cover') {
          const wr = discWrap.getBoundingClientRect();
          const dx = Math.round(Math.max(wr.width * 1.15, window.innerWidth - wr.left + 24));
          discEl.style.transition = 'none';
          ok = await swapTween(SWAP_EJECT_MS, gen, (t) => {
            const e = t * t * (3 - 2 * t);
            discEl.style.transform = 'translateX(' + (dx * e).toFixed(2) + 'px)';
            discEl.style.opacity = (1 - Math.pow(e, 1.4)).toFixed(3);
          });
          if (!ok || !alive()) return;
          discEl.style.opacity = '0';
        }
        // outgoing disc is gone: the new cover may now be applied to the (invisible) main disc
        discArtHoldRelease();
        // ---- Phase 3: parabolic flight of the stationary mini CD ----
        swapCtl.phase = 'fly';
        mini.state = 'docking';
        miniCdEl.classList.add('dock');
        ring.style.transition = 'none'; ring.style.opacity = '0';
        pct.style.transition = 'none'; pct.style.opacity = '0';
        const S0 = miniCdEl.offsetWidth || 70;
        const stageLeft = () => stageEl.getBoundingClientRect().left, stageTop = () => stageEl.getBoundingClientRect().top;
        const ease = (t) => 1 - Math.pow(1 - t, 3.2);
        ok = await new Promise((res) => {
          const t0 = performance.now();
          const step = (now) => {
            if (gen !== swapCtl.gen || mini.state !== 'docking') { res(false); return; }
            const t = Math.max(0, Math.min(1, (now - t0) / SWAP_FLY_MS));
            const e = ease(t);
            const d = artTargetRect();
            const tx = d.left - stageLeft() - miniCdEl.offsetLeft, ty = d.top - stageTop() - miniCdEl.offsetTop;
            const sc = d.width / S0;
            const dist = Math.hypot(tx, ty);
            // centre-to-centre travel (the mini CD grows while flying, so its centre travels much farther than its corner)
            const cdist = Math.hypot(tx + (d.width - S0) / 2, ty + (d.width - S0) / 2);
            const arc = Math.max(50, Math.min(96, cdist * 0.34));
            // prefer bowing upward; the mini CD sits near the top edge, so whatever upward bow does not fit
            // is redirected sideways (away from the disc centre) to keep an unmistakable parabolic curve
            const miniTopVp = stageEl.getBoundingClientRect().top + miniCdEl.offsetTop;
            const room = miniTopVp + ty * 0.5 - 6;
            const arcY = Math.max(0, Math.min(arc, room));
            const rest = Math.sqrt(Math.max(0, arc * arc - arcY * arcY));
            const miniLeftVp = stageEl.getBoundingClientRect().left + miniCdEl.offsetLeft;
            let arcX = tx > 0 ? -rest : rest;   // bulge to the left when flying rightwards
            if (arcX < 0) arcX = -Math.min(rest, Math.max(0, miniLeftVp + tx * 0.5 - 4));
            const bow = 4 * e * (1 - e);
            const x = tx * e + arcX * bow, y = ty * e - arcY * bow, sc2 = 1 + (sc - 1) * e;
            miniCdEl.style.transform = 'translate(' + x.toFixed(2) + 'px, ' + y.toFixed(2) + 'px) scale(' + sc2.toFixed(4) + ')';
            if (t >= 1) { res(true); return; }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
        if (!ok || !alive()) return;
        // ---- Phase 4: settle onto the spindle, still, until the new track plays ----
        swapCtl.phase = 'landed';
        const miniArt = miniCdEl.querySelector('.miniArt');
        const adopt = miniArt && miniArt.getAttribute('src') && miniArt.style.display !== 'none' ? miniArt.src : '';
        if (discEl) {
          // bring the main disc back under the landed mini CD; adopt the mini cover if the new art is not loaded yet
          if (!artHold.pending && adopt && artEl.getAttribute('src') !== adopt) discArtApply(adopt);
          discArtHoldRelease();
          discEl.style.transition = 'none';
          discEl.style.transform = '';
          discEl.style.opacity = '';
        }
        miniCdEl.style.visibility = 'hidden';
        miniCdEl.classList.remove('on', 'show', 'dock', 'indet');
        miniCdEl.style.transform = '';
        mini.state = 'hidden';
        mini.artKey = '';
        swapCtl.active = false;
        swapCtl.awaitSince = performance.now();
        bgHoldRelease();   // new ambient colour expands from the disc centre as the new CD lands
        requestAnimationFrame(() => {
          miniCdEl.style.visibility = '';
          ring.style.transition = ''; ring.style.opacity = '';
          pct.style.transition = ''; pct.style.opacity = '';
          if (discEl) discEl.style.transition = '';
        });
        finishResolve(true);
      })().catch((e) => { console.error(e); swapAbort(); finishResolve(false); });
    });
  }
  function miniProgressFor(reqId, frac) { if (mini.state === 'buffering' && mini.owner === reqId) miniProgress(frac); }
  window.__amvMini = { state: () => mini.state, owner: () => mini.owner, el: miniCdEl, swap: () => ({ active: swapCtl.active, phase: swapCtl.phase, armHold: swapCtl.armHold, spinHold: swapCtl.spinHold, expect: swapCtl.expectPath }), arm: () => armAngle, album: () => albumTrackPos(), mounted: () => mountedAlbumKey };

  window.__amvQueue = { queue: () => activeArchiveQueue, play: aqPlayIndex, reqId: () => playRequestId };
  window.__amvNb65 = { flags: () => ({ proxy: AMV_STREAM_PROXY_ENABLED, prefetch: AMV_PREFETCH_CACHE_ENABLED, upgrade: AMV_PROGRESSIVE_QUALITY_UPGRADE_ENABLED }), ready: (u) => bufIsReady(u), fileOk: (p) => bufFileOk(p), cachePathFor: (u) => bufCachePathFor(u), register: (it) => iaRegisterVariants(it), setQueue: (items, i, n) => aqSetQueue(items, i, n), openStream: (u) => strOpenStream({ sourceType: 'http', url: u }, u, {}, 0), ensureProxy: () => strEnsureProxy(), plan: (u) => aqPlanStart(u), resolve: (it, ov) => aqResolveItemPath(it, 0, ov), dcResolve: (a, t, ov) => dcResolveTrackPath(a, t, 0, ov), priority: () => bufPriorityKey, browse: (it) => bufBrowseAlbum(it), invalidateNp: () => nowPlayingInvalidate(), isPlaylistQ: (q) => aqQueueIsPlaylist(q), playIndex: (i) => aqPlayIndex(i), npLoaded: () => Object.assign({}, nowPlayingLoaded) };
  Object.assign(window.__amvNb65, {
    dcDownload: (album, item, opts) => dcDownloadFile(album, item, opts),
    dcTrackStreamWatch: (album, item, stream) => dcTrackStreamWatch(album, item, stream),
    dcCancelDownloads: (album) => dcCancelAlbumDownloads(album),
    transferInfo: (album) => {
      const xh = dcTransferXh(album);
      const q = dc.transferQueue.get(xh) || { active: false, waiters: [] };
      return {
        pending: dc.transferPending.has(xh),
        streamActive: dcTransferStreamActive(album),
        active: !!q.active,
        waiters: q.waiters.length,
        watchKeys: [...dc.streamWatch.keys()],
      };
    },
  });
  window.__amvNowPlaying = {
    name: NOW_PLAYING_PL_NAME,
    loaded: () => nowPlayingLoaded,
    ensure: ensureNowPlayingPlaylist,
    activate: nowPlayingActivate,
    dropMissing: nowPlayingDropMissing,
    canLoad: pathCanStillLoad,
    prunePlaylist: prunePlaylistUnloadable,
    pruneAll: pruneAllUnloadablePlaylists,
    pruneFavorites: pruneMissingFavorites,
    dcPaths: dcBuildNowPlayingPaths,
    dcSig: dcAlbumSig,
    aqPaths: aqBuildNowPlayingPaths,
    aqSig: aqAlbumSig,
  };


