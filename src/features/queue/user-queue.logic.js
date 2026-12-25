  // foobar2000's own playback queue ("Play next" / "Add to queue"); it plays before the playlist.
  // Items are added by file path (gf/queue.add) so they keep no playlist position, and playback
  // resumes where it was once the queue is empty.
  const UQ_ADVANCE_WINDOW_MS = 500;
  let uqItems = [];
  let uqSupported = false;
  let uqChain = Promise.resolve();
  let uqAdvancedAt = 0, uqChangedAt = 0, uqPlaying = false;

  async function uqRefresh() {
    const r = await callResult('queue.get');
    if (!r.ok) { if (r.code === 'METHOD_NOT_FOUND') uqSupported = false; return uqItems; }
    uqSupported = true;
    uqItems = (Array.isArray(r.data.items) ? r.data.items : []).map((t) => Object.assign({}, t, { path: t.absolutePath || t.path || '' }));
    if (window.__amvBus) window.__amvBus.emit('userqueue:changed');
    return uqItems;
  }
  // Writes run one at a time: "add next" is an add followed by a reorder.
  function uqRun(job) {
    const next = uqChain.then(job).catch(() => false);
    uqChain = next;
    return next;
  }
  async function uqWrite(method, params) {
    const r = await callResult(method, params);
    if (!r.ok && r.code === 'METHOD_NOT_FOUND') uqSupported = false;
    return r.ok;
  }
  function uqCanQueue(path) {
    const p = String(path || '');
    return !!p && !/^https?:\/\//i.test(p) && !isStrPath(p) && !isBufPath(p);
  }
  function uqAdd(tracks, atFront) {
    return uqRun(async () => {
      const before = (await uqRefresh()).length;
      const refs = tracks.map((t) => ({ path: String(t.path || ''), subsong: t.subsong || 0 }));
      if (!(await uqWrite('gf/queue.add', { tracks: refs }))) return false;
      const total = (await uqRefresh()).length;
      if (total <= before) return false;
      if (!atFront || !before) return true;
      const perm = [...Array(total).keys()];
      perm.unshift(...perm.splice(before));
      const moved = await uqWrite('gf/queue.reorder', { order: perm });
      await uqRefresh();
      return moved;
    });
  }
  function uqMove(from, to) {
    return uqRun(async () => {
      const n = (await uqRefresh()).length;
      if (from < 0 || from >= n || to < 0 || to >= n || from === to) return false;
      const perm = [...Array(n).keys()];
      perm.splice(to, 0, perm.splice(from, 1)[0]);
      const moved = await uqWrite('gf/queue.reorder', { order: perm });
      await uqRefresh();
      return moved;
    });
  }
  function uqRemove(i) {
    return uqRun(async () => {
      const removed = await uqWrite('gf/queue.remove', { indexes: [i] });
      await uqRefresh();
      return removed;
    });
  }
  function uqClear() {
    return uqRun(async () => {
      const cleared = await uqWrite('queue.clear');
      await uqRefresh();
      return cleared;
    });
  }
  // Play a queued item now: move it to the front, then let foobar2000 advance.
  async function uqPlay(i) {
    if (i > 0 && !(await uqMove(i, 0))) return false;
    if (typeof ddStartMix === 'function' && await ddStartMix('next')) return true;
    if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
    return uqWrite('playback.next');
  }
  function uqMenuItems(tracks) {
    if (!uqSupported || !tracks.every((t) => uqCanQueue(t.path))) return [];
    const add = async (atFront) => {
      const done = await uqAdd(tracks, atFront);
      showToast(T(done ? 'queue.added' : 'queue.addFail'), { ms: 2200, err: !done });
    };
    return [
      { label: T('queue.addNext'), action: () => add(true) },
      { label: T('queue.addLast'), action: () => add(false) },
    ];
  }
  // A track change that comes with a "playback_advance" (either order) is a queued item playing.
  on('playback:queueChanged', (e) => {
    if (e && e.origin === 'playback_advance') {
      uqAdvancedAt = Date.now();
      if (uqAdvancedAt - uqChangedAt < UQ_ADVANCE_WINDOW_MS) uqPlaying = true;
    }
    uqRefresh();
  });
  on('playback:trackChanged', () => {
    uqChangedAt = Date.now();
    uqPlaying = uqChangedAt - uqAdvancedAt < UQ_ADVANCE_WINDOW_MS;
    uqRefresh();
  });
  window.__amvUserQueue = {
    supported: () => uqSupported, items: () => uqItems.slice(), count: () => uqItems.length,
    isPlayingQueued: () => uqPlaying, refresh: uqRefresh, canQueue: uqCanQueue,
    addNext: (tracks) => uqAdd(tracks, true), addLast: (tracks) => uqAdd(tracks, false),
    move: uqMove, remove: uqRemove, clear: uqClear, play: uqPlay,
  };
  uqRefresh();
