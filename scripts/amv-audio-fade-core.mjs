/**
 * Track-change audio fade engine (foo_js_panel playback.getVolume / setVolume).
 * Used by scripts/test-audio-fade.mjs; keep in sync with webview-ui/AppleMusicVinyl/index.html.
 */
export function createAudioFadeController(deps) {
  const call = deps.call;
  const hooks = deps.hooks || {};
  const FADE_OUT_MS = deps.fadeOutMs ?? 350;
  const FADE_IN_MS = deps.fadeInMs ?? 450;
  const EOT_REMAIN_S = deps.eotRemainS ?? 0.55;
  const EOT_MIN_DUR_S = deps.eotMinDurS ?? 5;

  let enabled = deps.enabled !== false;
  let baseline = null;
  let gen = 0;
  let phase = '';
  let volHold = false;
  let pendingFadeIn = false;
  let eotTrackKey = '';
  let eotDone = false;
  let safetyTimer = null;
  let userCancelled = false;

  function easeOut(t) {
    const x = Math.max(0, Math.min(1, t));
    return 1 - (1 - x) * (1 - x);
  }
  function easeInOut(t) {
    const x = Math.max(0, Math.min(1, t));
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }
  function roundVol(v) {
    return Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
  }
  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function shouldSkipExternal() {
    if (typeof hooks.shouldSkip === 'function' && hooks.shouldSkip()) return true;
    return false;
  }
  function shouldSkip() {
    if (!enabled) return true;
    return shouldSkipExternal();
  }

  function clearSafety() {
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
  }
  function armSafety(ms) {
    clearSafety();
    safetyTimer = setTimeout(() => {
      restoreNow().catch(() => {});
      cancelInternal({ restore: false });
    }, ms + 600);
  }

  function captureBaselineFrom(vol) {
    if (baseline !== null && phase) return baseline;
    if (!vol || vol.muted || vol.isMuted) return null;
    if (typeof vol.volume !== 'number' || !Number.isFinite(vol.volume)) return null;
    baseline = vol.volume;
    return baseline;
  }

  async function readVolume() {
    return call('playback.getVolume');
  }
  async function readState() {
    return call('playback.getState');
  }
  async function setVol(v) {
    await call('playback.setVolume', { volume: roundVol(v) });
  }

  async function cancelInternal(opts) {
    const restore = !opts || opts.restore !== false;
    const needRestore = restore && baseline !== null && phase;
    gen += 1;
    phase = '';
    pendingFadeIn = false;
    eotDone = false;
    volHold = false;
    userCancelled = false;
    clearSafety();
    if (needRestore) await restoreNow();
  }

  function cancelUser() {
    userCancelled = true;
    gen += 1;
    phase = '';
    volHold = false;
    clearSafety();
    return restoreNow();
  }

  async function restoreNow() {
    if (baseline === null) return;
    const b = baseline;
    try {
      await setVol(b);
    } catch (e) {}
    baseline = null;
    if (typeof hooks.onRestored === 'function') hooks.onRestored(b);
  }

  async function trackFadeOut(ms, opts) {
    if (shouldSkip()) return false;
    const st = await readState();
    if (!st || st.state !== 'playing') return false;
    const v = await readVolume();
    if (!v || v.muted || v.isMuted) return false;
    if (!(v.volume > 0)) return false;
    const from = captureBaselineFrom(v);
    if (from === null) return false;

    const myGen = ++gen;
    phase = opts && opts.eot ? 'eot-out' : 'out';
    volHold = true;
    armSafety(ms);
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (myGen !== gen || userCancelled) break;
      const t = (performance.now() - t0) / ms;
      await setVol(from * (1 - easeOut(t)));
      await sleep(16);
    }
    if (myGen === gen && !userCancelled) await setVol(0);
    if (myGen !== gen || userCancelled) {
      volHold = false;
      return false;
    }
    return true;
  }

  async function trackFadeIn(ms) {
    if (shouldSkip() || baseline === null) {
      volHold = false;
      return;
    }
    const myGen = gen;
    const to = baseline;
    phase = 'in';
    volHold = true;
    armSafety(ms);
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (myGen !== gen || userCancelled) break;
      const t = (performance.now() - t0) / ms;
      await setVol(to * easeInOut(t));
      await sleep(16);
    }
    if (myGen === gen && !userCancelled) await setVol(to);
    phase = '';
    volHold = false;
    baseline = null;
    clearSafety();
    if (typeof hooks.onFadeInDone === 'function') hooks.onFadeInDone(to);
  }

  async function beforeManualChange() {
    await cancelInternal({ restore: true });
    if (shouldSkip()) return;
    const st = await readState();
    if (st && st.state === 'playing') {
      pendingFadeIn = true;
      await trackFadeOut(FADE_OUT_MS);
    }
  }

  async function beforeCdSwap() {
    return beforeManualChange();
  }

  async function onTrackChanged() {
    if (shouldSkip()) {
      pendingFadeIn = false;
      eotDone = false;
      return;
    }
    const needIn = pendingFadeIn;
    pendingFadeIn = false;
    if (!needIn) return;
    if (shouldSkipExternal()) return;
    const st = await readState();
    if (!st || st.state !== 'playing') return;
    const v = await readVolume();
    if (v && (v.muted || v.isMuted)) {
      baseline = null;
      eotDone = false;
      return;
    }
    if (baseline === null && v && typeof v.volume === 'number') baseline = v.volume;
    await trackFadeIn(FADE_IN_MS);
    eotDone = false;
  }

  function tickEndOfTrack(pos, dur, trackKey) {
    if (shouldSkip() || phase === 'out') return;
    if (!(dur > EOT_MIN_DUR_S)) return;
    const key = String(trackKey || '');
    if (eotTrackKey !== key) {
      eotTrackKey = key;
      eotDone = false;
    }
    const rem = dur - pos;
    if (rem > EOT_REMAIN_S + 0.15) {
      if (phase === 'eot-out' && eotDone) cancelEotSeekBack();
      return;
    }
    if (rem <= EOT_REMAIN_S && !eotDone && phase !== 'eot-out' && phase !== 'in') {
      eotDone = true;
      pendingFadeIn = true;
      trackFadeOut(FADE_OUT_MS, { eot: true });
    }
  }

  function cancelEotSeekBack() {
    gen += 1;
    phase = '';
    eotDone = false;
    volHold = false;
    clearSafety();
    restoreNow();
  }

  function noteUserVolume(pct) {
    if (!volHold && phase === '') return;
    userCancelled = true;
    baseline = typeof pct === 'number' && Number.isFinite(pct) ? pct : baseline;
    return cancelUser();
  }

  function noteUserMute() {
    return noteUserVolume(baseline);
  }

  async function runWithTrackFade(fn) {
    await beforeManualChange();
    try {
      return await fn();
    } finally {
      /* fade-in via onTrackChanged */
    }
  }

  return {
    get isEnabled() {
      return enabled;
    },
    setEnabled(v) {
      enabled = !!v;
      if (!enabled) cancelInternal({ restore: true });
    },
    get state() {
      return { enabled, phase, volHold, baseline, pendingFadeIn, eotDone, gen };
    },
    get volHold() {
      return volHold;
    },
    fadeOut: (ms) => trackFadeOut(ms ?? FADE_OUT_MS),
    fadeIn: (ms) => trackFadeIn(ms ?? FADE_IN_MS),
    restore: () => restoreNow(),
    cancel: (opts) => cancelInternal(opts),
    beforeManualChange,
    beforeCdSwap,
    onTrackChanged,
    tickEndOfTrack,
    noteUserVolume,
    noteUserMute,
    runWithTrackFade,
  };
}