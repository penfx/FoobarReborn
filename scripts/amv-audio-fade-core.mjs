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
  let owned = false;      // we faded to 0 % (== -100 dB, which foobar2000 reports as muted)
  let lastGood = null;    // last volume > 0 seen while no fade was active
  let watch = null;
  const FALLBACK_MS = deps.fallbackMs ?? 700;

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
      safetyTimer = null;
      if (!owned && !phase && !pendingFadeIn) return;
      gen += 1;
      phase = '';
      pendingFadeIn = false;
      volHold = false;
      clearWatch();
      restoreNow().catch(() => {});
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

  function clearWatch() {
    if (watch) {
      clearTimeout(watch);
      watch = null;
    }
  }
  function armWatch(ms) {
    clearWatch();
    watch = setTimeout(() => {
      watch = null;
      watchdog().catch(() => {});
    }, ms);
  }
  function targetVol() {
    if (baseline !== null && baseline > 0) return baseline;
    if (lastGood !== null && lastGood > 0) return lastGood;
    return null;
  }
  async function watchdog() {
    if (phase === 'in') return;
    if (!owned && !pendingFadeIn) return;
    if (userCancelled) return;
    const st = await readState();
    if (phase === 'in') return;
    if (st && st.state === 'playing') {
      pendingFadeIn = false;
      if (owned) {
        gen += 1;
        await trackFadeIn(FADE_IN_MS);
      }
      eotDone = false;
      return;
    }
    armWatch(500);
  }

  async function cancelInternal(opts) {
    const restore = !opts || opts.restore !== false;
    const needRestore = restore && (owned || (baseline !== null && phase));
    clearWatch();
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
    const b = owned || baseline !== null ? targetVol() : null;
    baseline = null;
    if (b === null || !(b > 0)) {
      owned = false;
      return;
    }
    try {
      await setVol(b);
    } catch (e) {}
    owned = false;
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
    owned = true;
    lastGood = from;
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
    clearWatch();
    if (baseline === null || !(baseline > 0)) baseline = targetVol();
    if (shouldSkip() || baseline === null || !(baseline > 0)) {
      volHold = false;
      if (owned && !shouldSkip()) await restoreNow();
      else if (!owned) baseline = null;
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
    if (myGen !== gen || userCancelled) {
      if (owned && !userCancelled && !phase) {
        baseline = to;
        await restoreNow();
      }
      volHold = false;
      return;
    }
    await setVol(to);
    phase = '';
    volHold = false;
    baseline = null;
    owned = false;
    clearSafety();
    if (typeof hooks.onFadeInDone === 'function') hooks.onFadeInDone(to);
  }

  async function beforeManualChange() {
    await cancelInternal({ restore: true });
    if (shouldSkip()) return;
    const st = await readState();
    if (st && st.state === 'playing') {
      const v = await readVolume();
      if (v && !(v.volume > 0)) {
        const b = targetVol();
        if (b !== null && b > 0) {
          baseline = b;
          owned = true;
          pendingFadeIn = true;
          armSafety(FADE_OUT_MS + 1500);
        }
      } else {
        pendingFadeIn = true;
        await trackFadeOut(FADE_OUT_MS);
      }
    }
    if ((owned || pendingFadeIn) && !watch) armWatch(FALLBACK_MS + 300);
  }

  async function beforeCdSwap() {
    return beforeManualChange();
  }

  async function onTrackChanged() {
    if (!pendingFadeIn && !owned) return;
    if (shouldSkip()) {
      pendingFadeIn = false;
      eotDone = false;
      clearWatch();
      if (owned && !shouldSkipExternal()) await restoreNow();
      return;
    }
    if (phase === 'in') return;
    const st = await readState();
    if (!st || st.state !== 'playing') {
      pendingFadeIn = true;
      armWatch(FALLBACK_MS);
      return;
    }
    pendingFadeIn = false;
    if (!owned) {
      const v = await readVolume();
      if (v && (v.muted || v.isMuted)) {
        baseline = null;
        eotDone = false;
        clearWatch();
        return;
      }
    }
    clearWatch();
    await trackFadeIn(FADE_IN_MS);
    eotDone = false;
  }

  async function onStateChanged() {
    if (!pendingFadeIn || phase === 'in') return;
    const st = await readState();
    if (st && st.state === 'playing') await onTrackChanged();
  }

  function observeVolume(v) {
    if (!v || owned || volHold || phase) return;
    if (typeof v.volume === 'number' && v.volume > 0 && !(v.muted || v.isMuted)) lastGood = v.volume;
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
      return { enabled, phase, volHold, baseline, pendingFadeIn, eotDone, gen, owned, lastGood };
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
    onStateChanged,
    observeVolume,
    tickEndOfTrack,
    noteUserVolume,
    noteUserMute,
    runWithTrackFade,
  };
}