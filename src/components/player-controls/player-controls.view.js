  // ======================= Player card controls + volume =======================
  const btnShuffle = $('btnShuffle'), btnPrev = $('btnPrev'), btnPlay = $('btnPlay'), btnNext = $('btnNext'), btnRepeat = $('btnRepeat');
  const icoPlay = $('icoPlay'), icoPause = $('icoPause');
  const btnMute = $('btnMute'), icoVol = $('icoVol'), icoMuted = $('icoMuted');
  const volTrack = $('volTrack'), volFill = $('volFill'), volThumb = $('volThumb'), volDb = $('volDb');
  const order = { name: 'default', index: 0, beforeShuffle: 'default' };

  function renderTransport() {
    const playing = state === 'playing';
    syncCoverLight();
    icoPlay.style.display = playing ? 'none' : 'block';
    icoPause.style.display = playing ? 'block' : 'none';
    const sh = /^shuffle|^random/.test(order.name);
    btnShuffle.classList.toggle('on', sh);
    const rep = order.name === 'repeat-playlist' || order.name === 'repeat-track';
    btnRepeat.classList.toggle('on', rep);
    btnRepeat.classList.toggle('one', order.name === 'repeat-track');
    btnRepeat.title = order.name === 'repeat-track' ? T('player.repeatTrack') : (order.name === 'repeat-playlist' ? T('player.repeatPlaylist') : T('player.repeatOff'));
  }
  async function syncOrder() {
    const r = await call('playback.getPlaybackOrder');
    if (r && typeof r.orderName === 'string') {
      order.name = r.orderName;
      order.index = typeof r.orderIndex === 'number' ? r.orderIndex : 0;
      if (!/^shuffle|^random/.test(order.name)) order.beforeShuffle = order.name;
    }
    renderTransport();
  }
  on('playback:orderChanged', () => syncOrder());

  btnPlay.addEventListener('click', () => {
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    if (state === 'stopped' && typeof lsRestoredShowing === 'function' && lsRestoredShowing()) { lsResumeRestored(); return; }
    call('playback.playOrPause');
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.code !== 'Space' && ev.key !== ' ') return;
    const t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (state === 'stopped' && typeof lsRestoredShowing === 'function' && lsRestoredShowing()) { ev.preventDefault(); lsResumeRestored(); }
  });
  btnPrev.addEventListener('click', async () => {
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    if (typeof lsRestoredShowing === 'function' && lsRestoredShowing() && activeArchiveQueue) { restoredLastTrack = null; await aqPlayIndex(Math.max(0, activeArchiveQueue.index - 1)); return; }
    if (typeof aqQueueActiveForCurrent === 'function' && aqQueueActiveForCurrent()) { if (!(await aqStep(-1))) { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.previous'); } return; }
    if (typeof dcQueueActive === 'function' && dcQueueActive()) { if (!(await dcStep(-1))) { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.previous'); } return; }
    if (typeof bufStep === 'function') bufStep(-1); else { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.previous'); }
  });
  btnNext.addEventListener('click', async () => {
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    if (typeof ddStartMix === 'function' && await ddStartMix('next')) return;
    if (typeof lsRestoredShowing === 'function' && lsRestoredShowing() && activeArchiveQueue) { restoredLastTrack = null; await aqPlayIndex(Math.min(activeArchiveQueue.items.length - 1, activeArchiveQueue.index + 1)); return; }
    if (window.__amvUserQueue && window.__amvUserQueue.count() > 0) { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.next'); return; }
    if (typeof aqQueueActiveForCurrent === 'function' && aqQueueActiveForCurrent()) { if (!(await aqStep(1))) { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.next'); } return; }
    if (typeof dcQueueActive === 'function' && dcQueueActive()) { if (!(await dcStep(1))) { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.next'); } return; }
    if (typeof bufStep === 'function') bufStep(1); else { if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange(); call('playback.next'); }
  });
  btnShuffle.addEventListener('click', async () => {
    const sh = /^shuffle|^random/.test(order.name);
    const target = sh ? (order.beforeShuffle && !/^shuffle|^random/.test(order.beforeShuffle) ? order.beforeShuffle : 'default') : 'shuffle-tracks';
    await call('playback.setPlaybackOrder', { name: target });
    syncOrder();
  });
  btnRepeat.addEventListener('click', async () => {
    let target = 'repeat-playlist';
    if (order.name === 'repeat-playlist') target = 'repeat-track';
    else if (order.name === 'repeat-track') target = 'default';
    await call('playback.setPlaybackOrder', { name: target });
    syncOrder();
  });

  // Volume: playback.getVolume -> { volume (0..100 %), volumeDb, muted }
  const volUI = { pct: 100, db: 0, muted: false, dragging: false, dragPct: 100, lastSent: 0 };
  function renderVolume() {
    const pct = volUI.dragging ? volUI.dragPct : volUI.pct;
    volFill.style.width = pct.toFixed(1) + '%';
    volThumb.style.left = pct.toFixed(1) + '%';
    volTrack.classList.toggle('muted', volUI.muted);
    btnMute.classList.toggle('muted', volUI.muted);
    icoVol.style.display = volUI.muted ? 'none' : 'block';
    icoMuted.style.display = volUI.muted ? 'block' : 'none';
    if (volUI.muted) volDb.textContent = T('player.muted');
    else if (volUI.dragging) {
      const db = volUI.dragPct <= 0 ? -100 : 20 * Math.log10(volUI.dragPct / 100);
      volDb.textContent = (volUI.dragPct <= 0 ? '-∞' : db.toFixed(1)) + ' dB';
    } else volDb.textContent = (volUI.pct <= 0 || volUI.db <= -100 ? '-∞' : volUI.db.toFixed(1)) + ' dB';
  }
  function applyVolumeUI(v) {
    if (!v || typeof v !== 'object') return;
    volUI.muted = !!(v.muted || v.isMuted);
    if (typeof v.volumeDb === 'number' && Number.isFinite(v.volumeDb)) volUI.db = v.volumeDb;
    if (typeof v.volume === 'number' && Number.isFinite(v.volume) && !volUI.muted) volUI.pct = Math.max(0, Math.min(100, v.volume));
    else if (!volUI.muted) volUI.pct = Math.max(0, Math.min(100, Math.pow(10, volUI.db / 20) * 100));
    renderVolume();
  }
  on('playback:volumeChanged', (v) => {
    if (!(typeof upgVolHold !== 'undefined' && upgVolHold) && !(typeof amvFadeVolHold === 'function' && amvFadeVolHold())) applyVolumeUI(v);
  });
  async function syncVolumeUI() { applyVolumeUI(await call('playback.getVolume')); }

  function volRatio(ev) {
    const rect = volTrack.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
  }
  function sendVolume(pct) {
    if (typeof amvFadeNoteUserVolume === 'function') amvFadeNoteUserVolume(pct);
    if (typeof upgNoteUserVolume === 'function') upgNoteUserVolume(pct);
    volUI.lastSent = performance.now();
    call('playback.setVolume', { volume: Math.round(pct * 10) / 10 });
  }
  volTrack.addEventListener('pointerdown', (ev) => {
    volUI.dragging = true;
    volTrack.classList.add('dragging');
    try { volTrack.setPointerCapture(ev.pointerId); } catch (e) {}
    volUI.dragPct = volRatio(ev);
    sendVolume(volUI.dragPct);
    renderVolume();
    ev.preventDefault();
  });
  volTrack.addEventListener('pointermove', (ev) => {
    if (!volUI.dragging) return;
    volUI.dragPct = volRatio(ev);
    if (performance.now() - volUI.lastSent > 30) sendVolume(volUI.dragPct);
    renderVolume();
  });
  function endVol(ev) {
    if (!volUI.dragging) return;
    volUI.dragPct = volRatio(ev);
    volUI.dragging = false;
    volTrack.classList.remove('dragging');
    volUI.pct = volUI.dragPct;
    sendVolume(volUI.dragPct);
    renderVolume();
    setTimeout(syncVolumeUI, 150);
  }
  volTrack.addEventListener('pointerup', endVol);
  volTrack.addEventListener('pointercancel', () => { volUI.dragging = false; volTrack.classList.remove('dragging'); renderVolume(); });
  volTrack.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const cur = volUI.muted ? 0 : volUI.pct;
    const next = Math.max(0, Math.min(100, cur + (ev.deltaY < 0 ? 3 : -3)));
    volUI.pct = next;
    sendVolume(next);
    renderVolume();
  }, { passive: false });
  btnMute.addEventListener('click', async () => {
    if (typeof amvFadeNoteUserVolume === 'function') amvFadeNoteUserVolume(volUI.pct);
    if (typeof upgNoteUserAction === 'function') upgNoteUserAction('user');
    await call('playback.toggleMute');
    syncVolumeUI();
  });

  // ---- track-change audio fade (localStorage: amv.audioFade.v1) ----
  const AMV_FADE_LS = 'amv.audioFade.v1';
  const AMV_FADE_OUT_MS = 350;
  const AMV_FADE_IN_MS = 450;
  let amvFadeEnabled = true;
  let amvFadeBaseline = null;
  let amvFadeGen = 0;
  let amvFadePhase = '';
  let amvFadeHolding = false;
  let amvFadePendingIn = false;
  let amvFadeEotKey = '';
  let amvFadeEotDone = false;
  let amvFadeSafety = 0;
  let amvFadeUserCancel = false;
  let amvFadeOwned = false;        // we faded the volume down to 0 (foobar reports volume 0 % as "muted": is_muted() == (volume == -100 dB))
  let amvFadeLastGood = null;      // last user volume > 0 seen while no fade was active
  let amvFadeWatch = 0;            // fallback: never leave the volume at 0 after a track change
  let amvFadeWaitSince = 0;        // trackChanged arrived while the new track was not 'playing' yet
  const AMV_FADE_BASE_LS = 'amv.audioFade.base.v1';   // baseline persisted while we hold the volume at 0 (survives panel reload)
  const AMV_FADE_FALLBACK_MS = 700;
  try { amvFadeEnabled = localStorage.getItem(AMV_FADE_LS) !== '0'; } catch (e) {}
  function amvFadeMuted(v) {
    if (!v) return false;
    if (v.muted || v.isMuted) return true;
    return typeof v.volumeDb === 'number' && v.volumeDb <= -100;
  }
  function amvFadeSaveBase(b) { try { if (b > 0) localStorage.setItem(AMV_FADE_BASE_LS, String(b)); } catch (e) {} }
  function amvFadeLoadBase() { try { const b = parseFloat(localStorage.getItem(AMV_FADE_BASE_LS)); return Number.isFinite(b) && b > 0 ? b : null; } catch (e) { return null; } }
  function amvFadeClearBase() { try { localStorage.removeItem(AMV_FADE_BASE_LS); } catch (e) {} }
  function amvFadeClearWatch() { if (amvFadeWatch) { clearTimeout(amvFadeWatch); amvFadeWatch = 0; } }
  // The volume the user actually wants: never 0 while one of our fades holds the volume down.
  function amvFadeTargetVol() {
    if (amvFadeBaseline !== null && amvFadeBaseline > 0) return amvFadeBaseline;
    if (amvFadeLastGood !== null && amvFadeLastGood > 0) return amvFadeLastGood;
    return amvFadeLoadBase();
  }
  function amvFadeEaseOut(t) { const x = Math.max(0, Math.min(1, t)); return 1 - (1 - x) * (1 - x); }
  function amvFadeEaseInOut(t) { const x = Math.max(0, Math.min(1, t)); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
  function amvFadeRound(v) { return Math.round(Math.max(0, Math.min(100, v)) * 10) / 10; }
  function amvFadeSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function amvFadeExternalSkip() {
    if (typeof sleepFiring !== 'undefined' && sleepFiring) return true;
    if (typeof upgSwapping !== 'undefined' && upgSwapping) return true;
    if (typeof upgVolHold !== 'undefined' && upgVolHold) return true;
    if (typeof upgHolding === 'function' && upgHolding()) return true;
    if (typeof ddHolding === 'function' && ddHolding()) return true;
    return false;
  }
  function amvFadeSkip() { return !amvFadeEnabled || amvFadeExternalSkip(); }
  function amvFadeClearSafety() { if (amvFadeSafety) { clearTimeout(amvFadeSafety); amvFadeSafety = 0; } }
  function amvFadeArmSafety(ms) {
    amvFadeClearSafety();
    amvFadeSafety = setTimeout(() => {
      amvFadeSafety = 0;
      if (!amvFadeOwned && !amvFadePhase && !amvFadePendingIn) return;
      amvFadeGen += 1;
      amvFadePhase = '';
      amvFadePendingIn = false;
      amvFadeHolding = false;
      amvFadeClearWatch();
      amvFadeRestoreNow().catch(() => {});
    }, ms + 600);
  }
  function amvFadeCaptureBaseline(v) {
    if (amvFadeBaseline !== null && amvFadePhase) return amvFadeBaseline;
    if (!v || v.muted || v.isMuted) return null;
    if (typeof v.volume !== 'number' || !Number.isFinite(v.volume)) return null;
    amvFadeBaseline = v.volume;
    return amvFadeBaseline;
  }
  async function amvFadeRestoreNow() {
    const b = amvFadeOwned || amvFadeBaseline !== null ? amvFadeTargetVol() : null;
    amvFadeBaseline = null;
    if (b === null || !(b > 0)) { amvFadeOwned = false; amvFadeClearBase(); return; }
    try { await call('playback.setVolume', { volume: amvFadeRound(b) }); } catch (e) {}
    amvFadeOwned = false;
    amvFadeClearBase();
    try { syncVolumeUI(); } catch (e) {}
  }
  async function amvFadeCancel(opts) {
    const restore = !opts || opts.restore !== false;
    const needRestore = restore && (amvFadeOwned || (amvFadeBaseline !== null && !!amvFadePhase));
    amvFadeClearWatch();
    amvFadeGen += 1;
    amvFadePhase = '';
    amvFadePendingIn = false;
    amvFadeEotDone = false;
    amvFadeHolding = false;
    amvFadeUserCancel = false;
    amvFadeClearSafety();
    if (needRestore) await amvFadeRestoreNow();
  }
  async function amvTrackFadeOut(ms, opts) {
    if (amvFadeSkip()) return false;
    const st = await call('playback.getState');
    if (!st || st.state !== 'playing') return false;
    const v = await call('playback.getVolume');
    if (!v || v.muted || v.isMuted || !(v.volume > 0)) return false;
    const from = amvFadeCaptureBaseline(v);
    if (from === null) return false;
    const myGen = ++amvFadeGen;
    amvFadePhase = opts && opts.eot ? 'eot-out' : 'out';
    amvFadeHolding = true;
    amvFadeOwned = true;
    amvFadeLastGood = from;
    amvFadeSaveBase(from);
    amvFadeArmSafety(ms);
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (myGen !== amvFadeGen || amvFadeUserCancel) break;
      const t = (performance.now() - t0) / ms;
      try { await call('playback.setVolume', { volume: amvFadeRound(from * (1 - amvFadeEaseOut(t))) }); } catch (e) {}
      await amvFadeSleep(16);
    }
    if (myGen === amvFadeGen && !amvFadeUserCancel) { try { await call('playback.setVolume', { volume: 0 }); } catch (e) {} }
    if (myGen !== amvFadeGen || amvFadeUserCancel) { amvFadeHolding = false; return false; }
    return true;
  }
  async function amvTrackFadeIn(ms) {
    amvFadeClearWatch();
    if (amvFadeBaseline === null || !(amvFadeBaseline > 0)) amvFadeBaseline = amvFadeTargetVol();
    if (amvFadeSkip() || amvFadeBaseline === null || !(amvFadeBaseline > 0)) {
      amvFadeHolding = false;
      if (amvFadeOwned && !amvFadeSkip()) await amvFadeRestoreNow();
      else if (!amvFadeOwned) amvFadeBaseline = null;
      return;
    }
    const myGen = amvFadeGen;
    const to = amvFadeBaseline;
    amvFadePhase = 'in';
    amvFadeHolding = true;
    amvFadeArmSafety(ms);
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (myGen !== amvFadeGen || amvFadeUserCancel) break;
      const t = (performance.now() - t0) / ms;
      try { await call('playback.setVolume', { volume: amvFadeRound(to * amvFadeEaseInOut(t)) }); } catch (e) {}
      await amvFadeSleep(16);
    }
    if (myGen !== amvFadeGen || amvFadeUserCancel) {
      // interrupted: whoever interrupted decides the volume, except a stale safety/cancel that left it at 0
      if (amvFadeOwned && !amvFadeUserCancel && !amvFadePhase) { amvFadeBaseline = to; await amvFadeRestoreNow(); }
      amvFadeHolding = false;
      return;
    }
    try { await call('playback.setVolume', { volume: amvFadeRound(to) }); } catch (e) {}
    amvFadePhase = '';
    amvFadeHolding = false;
    amvFadeBaseline = null;
    amvFadeOwned = false;
    amvFadeClearBase();
    amvFadeClearSafety();
    try { syncVolumeUI(); } catch (e) {}
  }
  // Fallback: if the new track has not started fading in shortly after the switch, restore the volume.
  function amvFadeArmWatch(ms) {
    amvFadeClearWatch();
    amvFadeWatch = setTimeout(() => {
      amvFadeWatch = 0;
      amvFadeWatchdog().catch(() => {});
    }, ms);
  }
  async function amvFadeWatchdog() {
    if (amvFadePhase === 'in') return;
    if (!amvFadeOwned && !amvFadePendingIn) return;
    if (amvFadeUserCancel) return;
    const st = await call('playback.getState');
    if (amvFadePhase === 'in') return;
    if (st && st.state === 'playing') {
      amvFadePendingIn = false;
      amvFadeWaitSince = 0;
      if (amvFadeOwned) { amvFadeGen += 1; await amvTrackFadeIn(AMV_FADE_IN_MS); }
      amvFadeEotDone = false;
      return;
    }
    // still buffering / stopped: keep waiting a bit, but never forever
    if (amvFadeWaitSince && performance.now() - amvFadeWaitSince > 8000) {
      amvFadePendingIn = false;
      amvFadeWaitSince = 0;
      amvFadeGen += 1;
      amvFadePhase = '';
      amvFadeClearSafety();
      await amvFadeRestoreNow();
      return;
    }
    if (!amvFadeWaitSince) amvFadeWaitSince = performance.now();
    amvFadeArmWatch(500);
  }
  async function amvFadeBeforeManualChange() {
    await amvFadeCancel({ restore: true });
    if (amvFadeSkip()) return;
    const st = await call('playback.getState');
    if (st && st.state === 'playing') {
      const v = await call('playback.getVolume');
      if (v && !(v.volume > 0)) {
        // volume already at 0 (e.g. left silent by an earlier fade): fade back in on the next track
        const b = amvFadeTargetVol();
        if (b !== null && b > 0) {
          amvFadeBaseline = b;
          amvFadeOwned = true;
          amvFadeSaveBase(b);
          amvFadePendingIn = true;
          amvFadeArmSafety(AMV_FADE_OUT_MS + 1500);
        }
      } else {
        amvFadePendingIn = true;
        await amvTrackFadeOut(AMV_FADE_OUT_MS);
      }
    }
    // fallback timer: if nothing faded the sound back in soon, do it ourselves
    if ((amvFadeOwned || amvFadePendingIn) && !amvFadeWatch) amvFadeArmWatch(AMV_FADE_FALLBACK_MS + 300);
  }
  // Called after the switch action returned: make sure the fade-in (or a restore) happens soon.
  function amvFadeAfterSwitch() {
    if (!amvFadeOwned && !amvFadePendingIn) return;
    if (amvFadePhase === 'in') return;
    amvFadeWaitSince = 0;
    amvFadeArmWatch(AMV_FADE_FALLBACK_MS);
  }
  async function amvFadeOnTrackChanged() {
    if (!amvFadePendingIn && !amvFadeOwned) return;
    if (amvFadeSkip()) {
      amvFadePendingIn = false;
      amvFadeEotDone = false;
      amvFadeClearWatch();
      if (amvFadeOwned && !amvFadeExternalSkip()) await amvFadeRestoreNow();
      return;
    }
    const need = amvFadePendingIn || amvFadeOwned;
    if (!need) return;
    if (amvFadePhase === 'in') return;
    const st = await call('playback.getState');
    if (!st || st.state !== 'playing') {
      // keep waiting: stateChanged -> playing (or the fallback) will fade in
      amvFadePendingIn = true;
      if (!amvFadeWaitSince) amvFadeWaitSince = performance.now();
      amvFadeArmWatch(AMV_FADE_FALLBACK_MS);
      return;
    }
    amvFadePendingIn = false;
    amvFadeWaitSince = 0;
    // NOTE: after our own fade-out the volume is 0 % == -100 dB, which foobar2000 reports as muted.
    // That is NOT a user mute, so only respect a mute when we did not silence the audio ourselves.
    if (!amvFadeOwned) {
      const v = await call('playback.getVolume');
      if (v && amvFadeMuted(v)) { amvFadeBaseline = null; amvFadeEotDone = false; amvFadeClearWatch(); return; }
    }
    amvFadeClearWatch();
    await amvTrackFadeIn(AMV_FADE_IN_MS);
    amvFadeEotDone = false;
  }
  async function amvFadeOnStateChanged() {
    if (!amvFadePendingIn || amvFadePhase === 'in') return;
    const st = await call('playback.getState');
    if (st && st.state === 'playing') await amvFadeOnTrackChanged();
  }
  // Remember the user's volume while no fade is active.
  function amvFadeObserveVolume(v) {
    if (!v || amvFadeOwned || amvFadeHolding || amvFadePhase) return;
    if (typeof v.volume === 'number' && v.volume > 0 && !amvFadeMuted(v)) amvFadeLastGood = v.volume;
  }
  // Startup: if a previous panel instance was reloaded while it held the volume at 0, restore it.
  async function amvFadeRecoverOnLoad() {
    const saved = amvFadeLoadBase();
    if (saved === null) return;
    const v = await call('playback.getVolume');
    if (v && !(v.volume > 0) && !amvFadeOwned) {
      try { await call('playback.setVolume', { volume: amvFadeRound(saved) }); } catch (e) {}
      try { syncVolumeUI(); } catch (e) {}
    }
    if (!amvFadeOwned) amvFadeClearBase();
  }
  function amvFadeTickEot(pos, dur) {
    if (amvFadeSkip() || amvFadePhase === 'out') return;
    if (!(dur > 5)) return;
    const key = track ? String(track.absolutePath || track.path || track.handle || '') : '';
    if (amvFadeEotKey !== key) { amvFadeEotKey = key; amvFadeEotDone = false; }
    const rem = dur - pos;
    if (rem > 0.7) {
      if (amvFadePhase === 'eot-out' && amvFadeEotDone) {
        amvFadeGen += 1;
        amvFadePhase = '';
        amvFadeHolding = false;
        amvFadePendingIn = false;
        amvFadeClearSafety();
        amvFadeRestoreNow();
        amvFadeEotDone = false;
      }
      return;
    }
    if (rem <= 0.55 && !amvFadeEotDone && amvFadePhase !== 'eot-out' && amvFadePhase !== 'in') {
      amvFadeEotDone = true;
      amvFadePendingIn = true;
      amvTrackFadeOut(AMV_FADE_OUT_MS, { eot: true }).then((ok) => {
        // give the auto-advance a bit more time than a manual switch before the fallback kicks in
        if (ok && amvFadePendingIn) amvFadeArmWatch(2500);
      }).catch(() => {});
    }
  }
  function amvFadeNoteUserVolume(pct) {
    if (typeof pct === 'number' && Number.isFinite(pct) && pct > 0) amvFadeLastGood = pct;
    if (!amvFadeHolding && !amvFadePhase && !amvFadeOwned && !amvFadePendingIn) return;
    amvFadeUserCancel = true;
    amvFadeOwned = false;
    amvFadeClearBase();
    amvFadeClearWatch();
    amvFadeWaitSince = 0;
    amvFadeGen += 1;
    amvFadePhase = '';
    amvFadeHolding = false;
    amvFadeClearSafety();
    amvFadePendingIn = false;
    amvFadeEotDone = false;
  }
  function paintFadeBtnTitle() {
    const fb = $('fadeBtn');
    if (!fb) return;
    fb.title = amvFadeEnabled ? T('player.fadeOn') : T('player.fadeOff');
    const lbl = fb.querySelector('.caLbl');
    if (lbl) lbl.textContent = T(amvFadeEnabled ? 'card.fadeOn' : 'card.fadeOff');
  }
  document.addEventListener('amv-lang-change', paintFadeBtnTitle);
  function amvFadeSetEnabled(on) {
    amvFadeEnabled = !!on;
    try { localStorage.setItem(AMV_FADE_LS, amvFadeEnabled ? '1' : '0'); } catch (e) {}
    if (!amvFadeEnabled) amvFadeCancel({ restore: true });
    const fb = $('fadeBtn');
    if (fb) fb.classList.toggle('on', amvFadeEnabled);
    paintFadeBtnTitle();
  }
  function amvFadeVolHold() { return amvFadeHolding; }
  window.amvFadeBeforeManualChange = amvFadeBeforeManualChange;
  window.amvFadeBeforeCdSwap = amvFadeBeforeManualChange;
  window.amvFadeOnTrackChanged = amvFadeOnTrackChanged;
  window.amvFadeTickEot = amvFadeTickEot;
  window.amvFadeNoteUserVolume = amvFadeNoteUserVolume;
  window.amvFadeAfterSwitch = amvFadeAfterSwitch;
  window.__amvFade = {
    isEnabled: () => amvFadeEnabled,
    setEnabled: amvFadeSetEnabled,
    state: () => ({ enabled: amvFadeEnabled, phase: amvFadePhase, volHold: amvFadeHolding, baseline: amvFadeBaseline, pendingFadeIn: amvFadePendingIn, eotDone: amvFadeEotDone, owned: amvFadeOwned, lastGood: amvFadeLastGood }),
    fadeOut: () => amvTrackFadeOut(AMV_FADE_OUT_MS),
    fadeIn: () => amvTrackFadeIn(AMV_FADE_IN_MS),
    restore: () => amvFadeRestoreNow(),
    cancel: (opts) => amvFadeCancel(opts),
  };
  const amvFadeBtn = $('fadeBtn');
  if (amvFadeBtn) {
    amvFadeBtn.addEventListener('click', () => {
      amvFadeSetEnabled(!amvFadeEnabled);
      showToast(amvFadeEnabled ? T('player.fadeOnToast') : T('player.fadeOffToast'), { ms: 2200 });
    });
  }
  amvFadeSetEnabled(amvFadeEnabled);
  on('playback:stateChanged', () => { amvFadeOnStateChanged().catch(() => {}); });
  on('playback:volumeChanged', (v) => { try { amvFadeObserveVolume(v); } catch (e) {} });
  setTimeout(() => { amvFadeRecoverOnLoad().catch(() => {}); }, 300);
  call('playback.getVolume').then((v) => amvFadeObserveVolume(v)).catch(() => {});


