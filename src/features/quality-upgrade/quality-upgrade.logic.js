  // ======================= Adaptive instant-start → smooth quality upgrade =======================
  // Remembers every Archive.org variant of a track (FLAC / MP3 / 64kb ...) so playback can
  // start on a small variant and upgrade to the selected quality once it is buffered.
  const IA_VAR_KEY = 'appleMusicCD_iaVariants_v1';
  let iaVarStore = { byUrl: {}, groups: {} };
  let iaVarSaveTimer = 0;
  // Persisted as { lists: { gid: [variant] } }. The old { byUrl, groups } shape repeated each
  // group's list once per URL and filled most of the ~5 MB WebKit localStorage quota.
  function saveIaVariants() {
    if (iaVarSaveTimer) return;
    iaVarSaveTimer = setTimeout(() => {
      iaVarSaveTimer = 0;
      try {
        const ids = Object.keys(iaVarStore.groups);
        if (ids.length > 400) for (const id of ids.slice(0, ids.length - 400)) { for (const u of iaVarStore.groups[id]) delete iaVarStore.byUrl[u]; delete iaVarStore.groups[id]; }
        const lists = {};
        for (const id of Object.keys(iaVarStore.groups)) {
          const e = iaVarStore.byUrl[iaVarStore.groups[id][0]];
          if (e && Array.isArray(e.list)) lists[id] = e.list;
        }
        localStorage.setItem(IA_VAR_KEY, JSON.stringify({ lists }));
      } catch (e) {}
    }, 800);
  }
  function iaIndexVariants(gid, list) {
    iaVarStore.groups[gid] = list.map((v) => iaKey(v.url));
    for (const v of list) iaVarStore.byUrl[iaKey(v.url)] = { gid, v, list };
  }
  try {
    const v = JSON.parse(localStorage.getItem(IA_VAR_KEY) || 'null');
    if (v && v.lists && typeof v.lists === 'object') {
      for (const gid of Object.keys(v.lists)) if (Array.isArray(v.lists[gid])) iaIndexVariants(gid, v.lists[gid]);
    } else if (v && v.byUrl && v.groups) {
      iaVarStore = v;
      saveIaVariants();
    }
  } catch (e) {}
  function iaRegisterVariants(it) {
    if (!it || !Array.isArray(it.files)) return;
    const audio = it.files.filter((f) => iaAudioFileAllowed(f, it.files, it.meta || it));
    const groups = new Map();
    for (const f of audio) {
      const sk = iaQualityStem(f.original || f.name);
      if (!groups.has(sk)) groups.set(sk, []);
      groups.get(sk).push(f);
    }
    for (const [sk, arr] of groups) {
      const gid = it.id + '|' + sk;
      const list = arr.map((f) => ({ url: iaFileUrl(it.id, f.name), name: f.name, format: f.format || '', size: iaNum(f.size), bitrate: iaNum(f.bitrate), source: f.source || '' }));
      iaIndexVariants(gid, list);
    }
    saveIaVariants();
  }
  function iaVariantsOf(url) {
    const k = iaKey(getOriginalUrl(url));
    const e = k && iaVarStore.byUrl[k];
    return e ? e.list : null;
  }
  // target = selected quality; low = smallest fast-start variant (only when quality is Lossless/Cao)
  function iaQualityPlan(url) {
    const list = iaVariantsOf(url);
    if (!list || !list.length) return null;
    const target = iaPickVariant(list, iaQuality);
    if (!target) return null;
    let low = null;
    if (iaQuality !== 'light') {
      const cand = iaPickVariant(list, 'light');
      if (cand && iaKey(cand.url) !== iaKey(target.url)) {
        const ts = iaNum(target.size), cs = iaNum(cand.size);
        if (!ts || !cs || cs < ts * 0.8) low = cand;
      }
    }
    return { target, low, list };
  }

  let upg = null;          // { targetUrl, lowUrl, gid, state: 'waiting'|'swapping'|'done' }
  let upgSwapping = false;
  const upgPriority = new Set();

  function upgBadgeText() {
    if (!upg || upg.state === 'done') return '';
    return T('buf.loadingQuality', { q: iaQualityLabel(iaQuality) });
  }
  function paintUpgBadge() {
    let b = document.getElementById('upgBadge');
    const txt = upgBadgeText();
    const cur = track && state !== 'stopped' ? getOriginalUrl(String(track.absolutePath || track.path || '')) : '';
    const on = txt && cur && upg && iaSameTrackGroup(cur, upg);
    if (!on) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.id = 'upgBadge'; b.className = 'badge upgBadge'; }
    b.textContent = txt;
    b.title = T('buf.lightFirstTitle', { q: iaQualityLabel(iaQuality) });
    if (b.parentNode !== badgesEl) badgesEl.insertBefore(b, badgesEl.firstChild);
    if (typeof setBadgeFonts === 'function') setBadgeFonts();
  }
  function iaSameTrackGroup(url, u) {
    const list = iaVariantsOf(url);
    if (!list || !u) return false;
    const tk = iaKey(u.targetUrl);
    return list.some((v) => iaKey(v.url) === tk);
  }

  function upgStartPriorityDownload(url) {
    const k = iaKey(url);
    if (!k) return Promise.resolve(true);
    if (typeof syncStatusReport === 'function') {
      syncStatusReport({ url }, { state: 'downloading', channel: 'quality-upgrade', loaded: 0, total: 0 });
    }
    // switch to the playing track's target immediately and exclusively
    bufSetPriority(url);
    return (async () => {
      let ready = false;
      try { ready = await bufIsReady(url); } catch (e) { ready = false; }
      if (!ready) return false;
      if (bufPriorityKey === k) {
        bufReleasePriority(k);
        bufPump();
      }
      return true;
    })();
  }

  // Called by play paths. Returns the playlist row path to play (may be low variant), after substitution.
  async function upgPrepareRow(guid, index) {
    const rows = await readPlaylistPaths(guid);
    let p = rows[index];
    if (!p) return;
    if (isBufPath(p) && amvCacheOn() && !(await bufFileOk(bufNormPath(p)))) {
      const orig = getOriginalUrl(p);
      if (isRemotePath(orig)) await bufReplaceRow(guid, index, orig);
      p = (await readPlaylistPaths(guid))[index];
      if (!p) return;
    }
    if (typeof bufTrackSwitchPreempt === 'function') bufTrackSwitchPreempt();
    const u = getOriginalUrl(p);
    if (!isRemotePath(u)) { upg = null; paintUpgBadge(); return; }
    const plan = iaQualityPlan(u);
    if (!plan) { upg = null; paintUpgBadge(); return; }
    const targetUrl = plan.target.url;
    if (await bufIsReady(targetUrl)) {
      // target cached: make sure the row plays the cached target
      upg = null; paintUpgBadge();
      const cp = bufCachePathFor(targetUrl);
      if (bufNormPath(p) !== bufNormPath(cp)) {
        bufRemember(targetUrl, cp, bufMetaForUrl(targetUrl));
        await bufReplaceRow(guid, index, cp);
      }
      return;
    }
    if (plan.low) {
      const lowUrl = plan.low.url;
      let playPath = lowUrl;
      if (await bufIsReady(lowUrl)) { playPath = bufCachePathFor(lowUrl); bufRemember(lowUrl, playPath, bufMetaForUrl(lowUrl)); }
      if (iaKey(u) !== iaKey(lowUrl) || (isBufPath(p) && bufNormPath(p) !== bufNormPath(playPath))) await bufReplaceRow(guid, index, playPath);
      upg = { targetUrl, lowUrl, state: 'waiting', at: Date.now() };
      upgStartPriorityDownload(targetUrl);
      paintUpgBadge();
      return;
    }
    // no smaller variant: play target (stream or cached handled by caller)
    upg = null; paintUpgBadge();
    if (iaKey(u) !== iaKey(targetUrl)) await bufReplaceRow(guid, index, targetUrl);
  }

  async function upgCheckReady() {
    if (!upg || upg.state !== 'waiting' || upgSwapping) return;
    if (!(await bufIsReady(upg.targetUrl))) return;
    if (typeof bufReleasePriority === 'function') { bufReleasePriority(iaKey(upg.targetUrl)); bufPump(); }
    else upgPriority.delete(iaKey(upg.targetUrl));
    await upgSmoothSwap();
  }

  // ---- NB-19: imperceptible low → high quality handoff ----
  // 1) pre-stage the cached Lossless file as an extra playlist row while the light variant keeps playing at full volume
  // 2) scan 1..12 s ahead of the local FLAC for the quietest ~140 ms window (python3 + ffmpeg slice, <300 ms)
  // 3) at that quiet point: dB-domain micro-fade (~30 ms) → playTrack + immediate calibrated seek → micro-fade up (~30 ms)
  // 4) old-row removal + metadata/badge refresh happen only after the new track is audible, so the UI never flashes 0:00
  var upgUiHold = false;          // suppress "new track" UI resets while the handoff runs muted
  var upgHoldSince = 0;
  var upgVolHold = false;         // keep the volume slider from dancing during the micro-fades
  let upgPlan = null;             // cancellable scheduled switch { cancel(reason) }
  let upgSwappingPhase = '';      // '' | 'waiting' | 'pre' | 'switching'
  let upgUserAction = '';         // user action seen while a swap is in progress
  let upgOwnSeek = false;         // ignore the seeked event from our own calibrated seek
  let upgUserVol = false;         // user moved the volume slider during the handoff
  let upgUserVolIntent = null;
  let upgVolWaitCb = null;        // tracks host volume changes while waiting for the quiet window
  let upgScanSeq = 0;
  function upgHolding() { return upgUiHold && performance.now() - upgHoldSince < 6000; }
  function upgSamePath(a, b) {
    const n = (x) => bufNormPath(x).replace(/\|subsong:\d+$/, '');
    return !!a && !!b && n(a) === n(b);
  }
  function upgTrackPath(ct) { return ct && ct.found && ct.track ? String(ct.track.absolutePath || ct.track.path || '') : ''; }

  const UPG_DOWN_MS = 30;         // micro fade-out to silence (dB-linear, 5 steps)
  const UPG_UP_MS = 30;           // micro fade-in back to original volume (dB-linear, 5 steps)
  const UPG_CUT_LEAD_MS = 22;     // start the mute this much before the quiet-window centre (host switch latency)
  const UPG_SCAN_MIN_AHEAD = 1.0; // seconds ahead of current position
  const UPG_SCAN_MAX_AHEAD = 12.0;
  const UPG_SCHED_HORIZON_S = 10.0; // if the quietest window is further away than this, switch immediately

  const UPG_SCAN_SCRIPT = String.raw`import sys, os, json, array, math, subprocess
path = sys.argv[1]
start_old = float(sys.argv[2])
len_old = float(sys.argv[3])
low_dur = float(sys.argv[4])
out = sys.argv[5]
win_s = 0.14
hop_s = 0.02
sr = 8000

def finish(res):
    try:
        with open(out, 'w') as w:
            json.dump(res, w)
    except Exception:
        pass

def flac_duration(p):
    try:
        with open(p, 'rb') as f:
            if f.read(4) != b'fLaC':
                return 0.0
            hh = f.read(4)
            if len(hh) < 4:
                return 0.0
            n = (hh[1] << 16) | (hh[2] << 8) | hh[3]
            typ = hh[0] & 0x7f
            if typ == 0 and n >= 18:
                d = f.read(34)
                if len(d) >= 18:
                    v = int.from_bytes(d[10:18], 'big')
                    rate = (v >> 44) & 0xFFFFF
                    total = v & ((1 << 36) - 1)
                    if rate > 0 and total > 0:
                        return total / float(rate)
    except Exception:
        pass
    return 0.0

try:
    fdur = flac_duration(path)
    rat = 1.0
    if low_dur > 0 and fdur > 0:
        diff = fdur - low_dur
        if abs(diff) > 0.005 and abs(diff) / low_dur < 0.01:
            rat = fdur / low_dur
    ff = ''
    for cand in ('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'):
        if os.path.isfile(cand):
            ff = cand
            break
    if not ff:
        finish({'ok': False, 'why': 'no ffmpeg'})
        sys.exit(0)
    start = max(0.0, start_old * rat)
    length = max(0.0, len_old * rat)
    if fdur > 0:
        length = min(length, max(0.0, fdur - start - 0.05))
    if length < win_s:
        finish({'ok': False, 'why': 'short', 'fdur': round(fdur, 5), 'ratio': round(rat, 6)})
        sys.exit(0)
    p = subprocess.run([ff, '-v', 'error', '-nostdin', '-ss', '%.3f' % start, '-t', '%.3f' % length, '-i', path, '-vn', '-ac', '1', '-ar', str(sr), '-f', 's16le', '-'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    raw = p.stdout
    a = array.array('h')
    a.frombytes(raw[:len(raw) & ~1])
    n = len(a)
    ws = int(win_s * sr)
    hs = int(hop_s * sr)
    pref = [0.0] * (n + 1)
    s = 0.0
    for i in range(n):
        x = float(a[i])
        s += x * x
        pref[i + 1] = s
    best_i = -1
    best_rms = -1.0
    if n >= ws:
        for i in range(0, n - ws + 1, hs):
            rms = math.sqrt((pref[i + ws] - pref[i]) / ws)
            if best_i < 0 or rms < best_rms - 1e-9:
                best_i = i
                best_rms = rms
    if best_i < 0:
        finish({'ok': False, 'why': 'empty', 'fdur': round(fdur, 5), 'ratio': round(rat, 6)})
    else:
        center = start + best_i / float(sr) + win_s / 2.0
        finish({'ok': True, 't': round(center, 4), 'w': win_s, 'rms': round(best_rms, 1), 'fdur': round(fdur, 5), 'ratio': round(rat, 6)})
except Exception:
    finish({'ok': False, 'why': 'err'})
`;

  async function upgFindQuietWindow(flacPath, startOld, lenOld, lowDur) {
    const out = '/tmp/amv-qscan-' + Date.now().toString(36) + '-' + (++upgScanSeq) + '.json';
    try {
      const sp = await call('shell.spawn', { executable: '/usr/bin/python3', args: ['-S', '-c', UPG_SCAN_SCRIPT, bufNormPath(flacPath), Number(startOld).toFixed(3), Number(lenOld).toFixed(3), Number(lowDur || 0).toFixed(3), out], waitForExitMs: 2500 });
      if (!sp) return null;
      const r = await call('file.read', { path: out });
      const txt = r && typeof r.content === 'string' ? r.content.trim() : '';
      if (!txt) return null;
      const j = JSON.parse(txt);
      if (!j || !j.ok || typeof j.t !== 'number' || !Number.isFinite(j.t)) return null;
      return j;
    } catch (e) { return null; }
    finally { try { await call('file.delete', { path: out, moveToTrash: false }); } catch (e) {} }
  }

  function upgWithTimeout(promise, ms) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v === undefined ? null : v);
      };
      const timer = setTimeout(() => done(null), Math.max(0, Number(ms) || 0));
      Promise.resolve(promise).then((v) => done(v), () => done(null));
    });
  }

  function upgMarkTargetReady(key) {
    try {
      if (upg && upg.state === 'waiting' && key && key === iaKey(upg.targetUrl) && !upg.readyAt) upg.readyAt = Date.now();
    } catch (e) {}
  }
  function upgCancelPlanned(reason) {
    return !!(upgPlan && typeof upgPlan.cancel === 'function' && upgPlan.cancel(reason));
  }
  function upgNoteUserAction(kind) {
    if (upgCancelPlanned(kind)) return;
    if (upgSwapping && (upgSwappingPhase === 'waiting' || upgSwappingPhase === 'pre') && !upgUserAction) upgUserAction = kind || 'user';
  }
  function upgNoteUserSeek() { return upgNoteUserAction('seek'); }
  function upgNoteUserVolume(pct) {
    if (!upgVolHold) return;
    const p = Number(pct);
    if (!Number.isFinite(p)) return;
    upgUserVol = true;
    upgUserVolIntent = Math.max(0, Math.min(100, p));
  }
  on('playback:paused', () => { if (!(upgSwapping && upgSwappingPhase === 'switching')) upgNoteUserAction('paused'); });
  on('playback:stopped', (e) => { if (e && e.reason === 'starting_another') return; if (!(upgSwapping && upgSwappingPhase === 'switching')) upgNoteUserAction('stopped'); });
  on('playback:seeked', () => { if (!upgOwnSeek && !(upgSwapping && upgSwappingPhase === 'switching')) upgNoteUserAction('seek'); });
  // Only a genuinely different track cancels a pending upgrade: our own initial start / staged switch
  // emits trackChanged for a variant in the same track group. Playlist edits (staging/cleanup, buffer
  // maintenance, Archive.org scratch playlist clear) are revalidated before switching, never treated
  // as a user cancel.
  on('playback:trackChanged', (t) => {
    if (!(upgSwapping && (upgSwappingPhase === 'waiting' || upgSwappingPhase === 'pre'))) return;
    if (!t || typeof t !== 'object') return;
    const p = upgTrackPath({ found: true, track: t });
    if (!p || (upg && iaSameTrackGroup(getOriginalUrl(p), upg))) return;
    upgNoteUserAction('track');
  });
  on('playback:volumeChanged', (v) => { if (upgVolWaitCb) { try { upgVolWaitCb(v); } catch (e) {} } });

  async function upgSmoothSwap() {
    if (!upg || upgSwapping) return;
    upgSwapping = true;
    upgSwappingPhase = 'waiting';
    upgUserAction = '';
    upgUserVol = false;
    upgUserVolIntent = null;
    upgVolWaitCb = null;
    upgOwnSeek = false;
    upgPlan = null;
    const target = upg;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const reqId0 = playRequestId;
    let origVol = null, touchedVol = false, lastSet = null, userVol = false, needFade = false, wasMuted = false;
    let guid = '', oldIdx = -1, oldPath = '', cp = '', stagedIdx = -1, stagedAdded = false, switched = false;
    let basePos = 0, baseAt = 0, ratio = 1, ratioActive = false, fdur = 0;
    let aborted = false, retryLater = false;
    const volNow = async () => { const v = await call('playback.getVolume'); return v && typeof v.volume === 'number' ? v.volume : null; };
    const checkUserVol = async () => {
      if (upgUserVol && upgUserVolIntent !== null) { userVol = true; return true; }
      if (userVol || lastSet === null) return userVol;
      const v = await volNow();
      if (v !== null && Math.abs(v - lastSet) > 1.5) userVol = true;
      return userVol;
    };
    const setVol = async (v, raw) => {
      const rv = raw ? Math.max(0, Math.min(100, v)) : Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
      lastSet = rv; touchedVol = true;
      await call('playback.setVolume', { volume: rv });
    };
    // equal-dB micro fade to silence (5 steps over ~30 ms)
    const fadeDown = async (orig, ms) => {
      const db0 = 20 * Math.log10(orig / 100);
      const steps = 5;
      const t0 = performance.now();
      for (let i = 1; i <= steps; i++) {
        const due = t0 + ms * i / steps;
        const d = due - performance.now();
        if (d > 0) await sleep(d);
        if (upgUserAction || upgUserVol || upgUserVolIntent !== null) { if (upgUserVolIntent !== null) upgUserVol = true; return false; }
        if (i === steps) await setVol(0, false);
        else await setVol(100 * Math.pow(10, (db0 - 36 * (i / steps)) / 20), false);
      }
      return true;
    };
    // equal-dB micro fade from silence back to the exact original volume (5 steps over ~30 ms)
    const fadeUp = async (orig, ms) => {
      const db0 = 20 * Math.log10(orig / 100);
      const steps = 5;
      const t0 = performance.now();
      for (let i = 0; i < steps; i++) {
        const due = t0 + ms * i / (steps - 1);
        const d = due - performance.now();
        if (d > 0) await sleep(d);
        if (upgUserVol || upgUserVolIntent !== null) { if (upgUserVolIntent !== null) upgUserVol = true; return false; }
        if (i === steps - 1) await setVol(orig, true);
        else await setVol(100 * Math.pow(10, (db0 - 36 * (1 - i / (steps - 1))) / 20), false);
      }
      return true;
    };
    const userSwitched = () => playRequestId !== reqId0;
    const curPath = async () => upgTrackPath(await call('playback.getCurrentTrack'));
    const removeRowByPath = async (path, keepPath) => {
      if (!guid) return;
      const rows = await readPlaylistPaths(guid);
      const keep = [];
      for (let i = 0; i < rows.length; i++) if (upgSamePath(rows[i], keepPath)) keep.push(i);
      for (let i = rows.length - 1; i >= 0; i--) {
        if (!upgSamePath(rows[i], path)) continue;
        if (keep.includes(i)) continue;
        const loc = await call('playback.getCurrentTrackIndex');
        if (loc && loc.found && loc.playlistGuid === guid && loc.index === i) continue;   // never remove the playing row
        await call('playlist.removeTracks', { playlistGuid: guid, items: [i] });
      }
    };
    const waitCancellable = (ms) => new Promise((resolve) => {
      const plan = { cancelled: false, reason: '', executing: false, timer: 0 };
      plan.cancel = (reason) => {
        if (plan.cancelled || plan.executing) return false;
        plan.cancelled = true; plan.reason = reason || 'cancel';
        clearTimeout(plan.timer);
        if (upgPlan === plan) upgPlan = null;
        resolve(plan);
        return true;
      };
      upgPlan = plan;
      plan.timer = setTimeout(() => {
        if (plan.cancelled) return;
        plan.executing = true;
        if (upgPlan === plan) upgPlan = null;
        resolve(plan);
      }, Math.max(0, ms));
    });
    const noteCancelAction = (ua) => {
      if (!ua) return false;
      if (ua === 'paused' || ua === 'user') { aborted = true; if (ua === 'paused') retryLater = true; return true; }
      if (ua === 'track' || ua === 'stopped') { aborted = true; return true; }
      return false;   // seek: fall back to immediate micro-switch if still playing
    };

    try {
      let st = await call('playback.getState');
      if (!st || st.state === 'stopped') { if (st && st.state === 'stopped') upg = null; return; }
      if (st.state !== 'playing') { retryLater = true; return; }          // paused: wait until the user plays again, never unpause
      const curRaw = await curPath();
      if (!curRaw || !iaSameTrackGroup(getOriginalUrl(curRaw), target)) { upg = null; return; }
      if (typeof restoredPendingSeek !== 'undefined' && restoredPendingSeek) { await lsApplyPendingSeek(); }
      const posR = await call('playback.getPosition');
      const pos0 = posR && typeof posR.position === 'number' ? posR.position : 0;
      let dur = posR && typeof posR.duration === 'number' && posR.duration > 0 ? posR.duration : 0;
      if (dur > 0 && dur - pos0 < 1.5) { upg = null; return; }
      // Upgrade needs a seek; if the host cannot seek this stream, keep playing the low variant.
      if (st.canSeek === false) { target.state = 'noseek'; upg = null; return; }
      const loc = await call('playback.getCurrentTrackIndex');
      if (!loc || !loc.found || !loc.playlistGuid || typeof loc.index !== 'number') { upg = null; return; }
      guid = loc.playlistGuid; oldIdx = loc.index;
      cp = bufNormPath(bufCachePathFor(target.targetUrl));
      bufRemember(target.targetUrl, cp, bufMetaForUrl(target.targetUrl));

      // ---- 1) pre-stage the Lossless row while the light variant is still playing at full volume ----
      let rows = await readPlaylistPaths(guid);
      oldPath = rows[oldIdx] || curRaw;
      if (upgSamePath(oldPath, cp)) { target.state = 'done'; upg = target; return; }   // already on target
      stagedIdx = rows.findIndex((p, i) => i !== oldIdx && upgSamePath(p, cp));
      if (stagedIdx < 0) {
        const n = rows.length;
        const r = await call('playlist.addPaths', { playlistGuid: guid, paths: [cp] });
        if (!r || !r.addedCount) { retryLater = true; return; }
        stagedAdded = true;
        for (let k = 0; k < 25; k++) {
          rows = await readPlaylistPaths(guid);
          stagedIdx = rows.findIndex((p, i) => i >= n && upgSamePath(p, cp));
          if (stagedIdx < 0) stagedIdx = rows.findIndex((p, i) => i !== oldIdx && upgSamePath(p, cp));
          if (stagedIdx >= 0) break;
          await sleep(20);
        }
        if (stagedIdx < 0) { retryLater = true; return; }
      }
      upgSwappingPhase = 'waiting';
      if (upgUserAction) { if (noteCancelAction(upgUserAction)) return; upgUserAction = ''; }

      const st1 = await call('playback.getState');
      if (!st1 || st1.state === 'stopped') { aborted = true; return; }
      if (st1.state !== 'playing') { aborted = true; retryLater = true; return; }
      if (userSwitched()) { aborted = true; return; }
      const cur1 = await curPath();
      if (!cur1 || !iaSameTrackGroup(getOriginalUrl(cur1), target)) { aborted = true; return; }
      // the staged row index may have moved if the playlist changed meanwhile
      rows = await readPlaylistPaths(guid);
      if (!rows[stagedIdx] || !upgSamePath(rows[stagedIdx], cp)) {
        stagedIdx = rows.findIndex((p, i) => i !== oldIdx && upgSamePath(p, cp));
        if (stagedIdx < 0) { retryLater = true; return; }
      }

      // ---- 2) plan the quiet-window switch point on the local FLAC ----
      let prP = await call('playback.getPosition');
      let pos = prP && typeof prP.position === 'number' ? prP.position : pos0;
      dur = prP && typeof prP.duration === 'number' && prP.duration > 0 ? prP.duration : dur;
      if (dur > 0 && dur - pos < 1.5) { upg = null; return; }
      const applyFlacDur = (d) => {
        if (!(d > 0) || !(dur > 0)) return;
        const diff = d - dur;
        if (Math.abs(diff) > 0.005 && Math.abs(diff) / dur < 0.01) { ratio = d / dur; ratioActive = true; fdur = d; }
        else { ratio = 1; ratioActive = false; }
      };
      const mapOldToNew = (p) => ratioActive ? p * ratio : p;
      const mapNewToOld = (q) => ratioActive ? q / ratio : q;
      const earlyReady = !!(upg && upg.readyAt && upg.at && (upg.readyAt - upg.at) <= 1000);
      let immediate = earlyReady || pos < 1.0;
      let scheduledT = 0;
      let scanOk = false;
      if (!immediate) {
        const startOld = pos + UPG_SCAN_MIN_AHEAD;
        const endOld = dur > 0 ? Math.min(pos + UPG_SCAN_MAX_AHEAD, dur - 1.5) : (pos + UPG_SCAN_MAX_AHEAD);
        const lenOld = endOld - startOld;
        if (lenOld < 0.25) immediate = true;
        else {
          const q = await upgWithTimeout(upgFindQuietWindow(cp, startOld, lenOld, dur), 10000);
          if (upgUserAction) { const ua = upgUserAction; upgUserAction = ''; if (noteCancelAction(ua)) return; immediate = true; }
          if (!immediate && q && q.ok && typeof q.t === 'number') {
            if (q.fdur > 0) applyFlacDur(q.fdur);
            scheduledT = mapNewToOld(q.t);
            scanOk = true;
          } else if (!immediate) immediate = true;
        }
      }
      let anchored = false;
      if (scanOk && !immediate) {
        // Validate state/track and take a fresh wall-clock + volume anchor BEFORE arming the timer.
        const a0 = await Promise.all([call('playback.getPosition'), call('playback.getVolume'), call('playback.getState'), call('playback.getCurrentTrack')]);
        baseAt = performance.now();
        const pA = a0[0], vA = a0[1], sA = a0[2], cA = a0[3];
        if (!sA || sA.state !== 'playing') {
          aborted = true; retryLater = !!(sA && sA.state === 'paused');
          if (sA && sA.state === 'stopped' && upg === target) upg = null;
          return;
        }
        const cPathA = upgTrackPath(cA);
        if (userSwitched() || (cPathA && !upgSamePath(cPathA, oldPath) && !iaSameTrackGroup(getOriginalUrl(cPathA), target))) { aborted = true; return; }
        if (upgUserAction) {
          const ua = upgUserAction; upgUserAction = '';
          if (ua === 'seek') immediate = true;
          else if (noteCancelAction(ua)) return;
        }
        basePos = pA && typeof pA.position === 'number' ? pA.position : pos;
        dur = pA && typeof pA.duration === 'number' && pA.duration > 0 ? pA.duration : dur;
        origVol = vA && typeof vA.volume === 'number' ? vA.volume : null;
        wasMuted = !!(vA && (vA.muted || vA.isMuted));
        needFade = origVol !== null && origVol > 0 && !wasMuted;
        const ahead = scheduledT - basePos;
        if (immediate || ahead < -0.05 || ahead > UPG_SCHED_HORIZON_S) {
          immediate = true;   // outside horizon, already past, or user seek -> immediate micro-switch
        } else {
          const waitMs = ahead * 1000 - (UPG_DOWN_MS + UPG_CUT_LEAD_MS);
          if (waitMs > 0) {
            let curVol = origVol, curMuted = wasMuted;
            upgVolWaitCb = (v) => {
              if (!v || typeof v !== 'object') return;
              if (typeof v.volume === 'number' && Number.isFinite(v.volume)) curVol = v.volume;
              curMuted = !!(v.muted || v.isMuted);
            };
            const planRes = await waitCancellable(waitMs);
            upgVolWaitCb = null;
            if (planRes.cancelled) {
              const r = planRes.reason || 'cancel';
              if (r === 'paused') { aborted = true; retryLater = true; return; }
              if (r === 'track' || r === 'stopped' || r === 'user') {
                aborted = true;
                const stU = await call('playback.getState');
                retryLater = !!(stU && stU.state === 'paused');
                if (stU && stU.state === 'stopped' && upg === target) upg = null;
                return;
              }
              immediate = true;   // user seek: fall back to an immediate micro-switch
            } else {
              // Timer fired: if the user acted just as it fired, honour it, otherwise go straight to the fade.
              if (userSwitched()) { aborted = true; return; }
              if (upgUserAction) {
                const ua = upgUserAction; upgUserAction = '';
                if (ua === 'paused' || ua === 'track' || ua === 'stopped' || ua === 'user') { aborted = true; retryLater = (ua === 'paused'); return; }
                immediate = true;
              } else {
                origVol = curVol; wasMuted = curMuted;
                needFade = origVol !== null && origVol > 0 && !wasMuted;
                anchored = true;
              }
            }
          } else {
            anchored = true;   // quiet window already at hand
          }
        }
      }
      if (immediate || !anchored) {
        if (userSwitched()) { aborted = true; return; }
        if (upgUserAction) { const ua = upgUserAction; upgUserAction = ''; if (noteCancelAction(ua)) return; }
        const aI = await Promise.all([call('playback.getPosition'), call('playback.getVolume'), call('playback.getState'), call('playback.getCurrentTrack')]);
        baseAt = performance.now();
        const prI = aI[0], vI = aI[1], stI = aI[2], ctI = aI[3];
        if (!stI || stI.state !== 'playing') {
          aborted = true; retryLater = !!(stI && stI.state === 'paused');
          if (stI && stI.state === 'stopped' && upg === target) upg = null;
          return;
        }
        const curI = upgTrackPath(ctI);
        if (curI && !upgSamePath(curI, oldPath) && !iaSameTrackGroup(getOriginalUrl(curI), target)) { aborted = true; return; }
        basePos = prI && typeof prI.position === 'number' ? prI.position : basePos;
        dur = prI && typeof prI.duration === 'number' && prI.duration > 0 ? prI.duration : dur;
        origVol = vI && typeof vI.volume === 'number' ? vI.volume : null;
        wasMuted = !!(vI && (vI.muted || vI.isMuted));
        needFade = origVol !== null && origVol > 0 && !wasMuted;
        if (dur > 0 && dur - basePos < 0.8) { upg = null; return; }
        anchored = true;
      }
      if (aborted) return;

      // Re-find the staged row immediately before switching: our own staging/cleanup or buffer
      // maintenance may have shifted its index while waiting for the quiet window.
      const rowsNow = await readPlaylistPaths(guid);
      stagedIdx = rowsNow.findIndex((p) => upgSamePath(p, cp) && !upgSamePath(p, oldPath));
      if (stagedIdx < 0) { aborted = true; retryLater = true; return; }

      // ---- 3) ultra-short dB micro-duck, then playTrack + immediate calibrated seek ----
      if (needFade) upgVolHold = true;

      if (needFade) {
        const fout = await fadeDown(origVol, UPG_DOWN_MS);
        if (!fout) {
          aborted = true;
          if (upgUserAction === 'paused') retryLater = true;
          return;
        }
      }
      if (userSwitched() || upgUserAction) {
        aborted = true;
        if (upgUserAction === 'paused') retryLater = true;
        return;
      }
      const t0 = performance.now();
      upgUiHold = true; upgHoldSince = t0;
      upgSwappingPhase = 'switching';
      upgUserAction = '';
      switched = true;
      await call('playlist.playTrack', { playlistGuid: guid, index: stagedIdx });
      let tSet = performance.now();
      let targetPos = mapOldToNew(basePos + (tSet - baseAt) / 1000);
      const targetDur = ratioActive && fdur > 0 ? fdur : dur;
      if (targetDur > 0) targetPos = Math.min(targetPos, Math.max(0, targetDur - 0.1));
      targetPos = Math.max(0, targetPos);
      tSet = performance.now();
      upgOwnSeek = true;
      await call('playback.setPosition', { position: targetPos });
      upgOwnSeek = false;

      // ---- 4) restore as soon as the seek has landed (tight poll, no artificial sleeps) ----
      let onTarget = false, settled = false, posNow = targetPos, durNow = targetDur;
      const deadline = performance.now() + 600;
      while (performance.now() < deadline) {
        if (!onTarget) {
          const pth = await curPath();
          if (upgSamePath(pth, cp)) {
            onTarget = true;
            // if the host took a while to switch, re-align the seek to the old wall clock
            const age = performance.now() - tSet;
            if (age > 35) {
              let tp = mapOldToNew(basePos + (performance.now() - baseAt) / 1000);
              if (targetDur > 0) tp = Math.min(tp, Math.max(0, targetDur - 0.1));
              tSet = performance.now();
              upgOwnSeek = true;
              await call('playback.setPosition', { position: Math.max(0, tp) });
              upgOwnSeek = false;
              targetPos = Math.max(0, tp);
            }
          } else {
            if (pth && !(upgSamePath(pth, oldPath) || iaSameTrackGroup(getOriginalUrl(pth), target))) { aborted = true; break; }
            await sleep(2);
            continue;
          }
        }
        const pr = await call('playback.getPosition');
        const p = pr && typeof pr.position === 'number' ? pr.position : -1;
        if (pr && typeof pr.duration === 'number' && pr.duration > 0) durNow = pr.duration;
        const expect = targetPos + (performance.now() - tSet) / 1000;
        if (p >= 0 && Math.abs(p - expect) <= 0.30 && !(targetPos > 1.0 && p < 0.5)) {
          settled = true; posNow = p; break;
        }
        await sleep(2);
      }
      if (!settled && !aborted && onTarget && !userSwitched()) {
        // one last aligned seek attempt; still muted
        let tp = mapOldToNew(basePos + (performance.now() - baseAt) / 1000);
        if (targetDur > 0) tp = Math.min(tp, Math.max(0, targetDur - 0.1));
        tp = Math.max(0, tp);
        tSet = performance.now();
        upgOwnSeek = true;
        await call('playback.setPosition', { position: tp });
        upgOwnSeek = false;
        await sleep(40);
        const pr = await call('playback.getPosition');
        const p = pr && typeof pr.position === 'number' ? pr.position : -1;
        if (pr && typeof pr.duration === 'number' && pr.duration > 0) durNow = pr.duration;
        if (p >= 0 && Math.abs(p - (tp + (performance.now() - tSet) / 1000)) <= 0.40) { settled = true; posNow = p; targetPos = tp; }
      }
      if (aborted) return;
      if (userSwitched()) { aborted = true; return; }
      if (!settled) { aborted = true; return; }
      target.state = 'done';
      time.pos = Math.max(0, posNow);
      time.at = performance.now();
      if (durNow > 0) time.dur = durNow;

      // ---- 5) dB micro-fade back up while still inside the quiet window ----
      if (needFade && !(await checkUserVol())) {
        await fadeUp(origVol, UPG_UP_MS);
      }

      // release UI hold only after the seekbar/time are already at the new position
      upgUiHold = false;
      upg = target;
      if (needFade) upgVolHold = false;

      // ---- 6) post-switch cleanup only after the audio is restored (never during the muted gap) ----
      try { await removeRowByPath(oldPath, cp); } catch (e) {}
    } catch (e) {
      aborted = true;
    } finally {
      upgOwnSeek = false;
      upgSwappingPhase = '';
      try {
        if (aborted && switched) {
          const p = await curPath();
          if (upgSamePath(p, cp) && target.state !== 'done' && !userSwitched()) {
            const pr = await call('playback.getPosition');
            if (pr && typeof pr.position === 'number' && pr.position < 1 && time.pos > 2) {
              await call('playback.setPosition', { position: mapOldToNew(currentPos(performance.now())) });
            }
          }
          if (upgSamePath(p, cp) && !userSwitched()) await removeRowByPath(oldPath, cp);
        }
        if (aborted && stagedAdded && !userSwitched()) {
          const p = await curPath();
          if (!upgSamePath(p, cp)) await removeRowByPath(cp, oldPath);
        }
      } catch (e) {}
      upgUiHold = false;
      if (upgUserVolIntent !== null) {
        userVol = true;
        const uv = Math.round(Math.max(0, Math.min(100, upgUserVolIntent)) * 10) / 10;
        try { await call('playback.setVolume', { volume: uv }); } catch (e) {}
        lastSet = uv;
      } else if (touchedVol && origVol !== null && !(await checkUserVol())) {
        if (lastSet === null || Math.abs(lastSet - origVol) > 0.05) {
          try { await call('playback.setVolume', { volume: Math.max(0, Math.min(100, origVol)) }); } catch (e) {}
        }
      }
      upgVolHold = false;
      upgPlan = null;
      upgVolWaitCb = null;
      upgUserAction = '';
      upgUserVol = false;
      upgUserVolIntent = null;
      try { syncVolumeUI().catch(() => {}); } catch (e) {}
      upgSwapping = false;
      if (aborted && retryLater && upg === target && target.state === 'waiting') { /* keep waiting */ }
      // refresh badges/artwork key for the new file without reloading the disc artwork
      try {
        const ct = await call('playback.getCurrentTrack');
        if (ct && ct.found && ct.track) {
          track = ct.track;
          const p = track.path || track.handle || '';
          if (p) artKey = p + '|' + (track.subsong || 0);
        }
        if (aborted && !retryLater && upg === target && target.state === 'waiting') {
          const pp = upgTrackPath(ct);
          if (pp && !iaSameTrackGroup(getOriginalUrl(pp), target)) upg = null;
        }
      } catch (e) {}
      refreshInfo();
      paintUpgBadge();
      if (typeof updateBufBadge === 'function') updateBufBadge();
      try {
        if (window.__amvNowPlaying && typeof window.__amvNowPlaying.dedupeVariantTracks === 'function') {
          window.__amvNowPlaying.dedupeVariantTracks();
        }
      } catch (e) {}
    }
  }
  setInterval(() => { if (document.hidden) return; upgCheckReady().catch(() => {}); }, 700);






