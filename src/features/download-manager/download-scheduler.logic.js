  // ======================= NB-110: Global download scheduler (strict 2-slot cap) =======================
  // One scheduler gates every real network transfer: Archive.org buffer-cache / browse prefetch /
  // playback foreground / playlist downloads / quality upgrades and Downcode (G-Drive, transfer.it).
  // Background subsystems keep their own waiting lists and call dlSchedTryAcquire(); playback and
  // playlist jobs can await dlSchedAcquire() (priority jobs jump to the front of the waiting queue).
  const DL_GLOBAL_MAX_CONCURRENT = 2;
  const dlSchedState = {
    max: DL_GLOBAL_MAX_CONCURRENT,
    active: new Map(),     // taskId -> { id, kind, priority, seq, startedAt }
    wait: [],              // [{ id, kind, priority, seq, cancelled, done, resolve, promise }]
    seq: 0,
    pumpCbs: new Set(),
    listeners: new Set(),
  };

  function dlSchedNormId(id) { return id == null ? '' : String(id); }
  function dlSchedSortWait() {
    dlSchedState.wait.sort((a, b) => {
      if (!!a.priority !== !!b.priority) return a.priority ? -1 : 1;
      return a.seq - b.seq;
    });
  }
  function dlSchedNotifyListeners() {
    for (const fn of [...dlSchedState.listeners]) {
      try { fn(); } catch (e) {}
    }
  }
  function dlSchedRunPumpCbs() {
    for (const fn of [...dlSchedState.pumpCbs]) {
      try { fn(); } catch (e) {}
    }
  }
  function dlSchedPump() {
    const st = dlSchedState;
    st.wait = st.wait.filter((w) => w && !w.cancelled && !w.done);
    dlSchedSortWait();
    let granted = false;
    while (st.active.size < st.max && st.wait.length) {
      const req = st.wait.shift();
      if (!req || req.cancelled || req.done) continue;
      if (st.active.has(req.id)) {
        req.done = true;
        try { req.resolve(null); } catch (e) {}
        continue;
      }
      const ticket = {
        id: req.id, kind: req.kind || '', priority: !!req.priority,
        seq: req.seq, startedAt: Date.now(),
      };
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        const cur = st.active.get(ticket.id);
        if (cur === ticket) st.active.delete(ticket.id);
        dlSchedPump();
        dlSchedNotifyListeners();
      };
      ticket.release = release;
      st.active.set(ticket.id, ticket);
      req.done = true;
      granted = true;
      try { req.resolve(release); } catch (e) {}
    }
    if (granted) {
      dlSchedRunPumpCbs();
      dlSchedNotifyListeners();
    }
  }
  function dlSchedTryAcquire(id, opts) {
    const st = dlSchedState;
    const tid = dlSchedNormId(id);
    if (!tid) return null;
    if (st.active.has(tid)) return null;
    if (st.active.size >= st.max) return null;
    if (st.wait.some((w) => w && !w.cancelled && !w.done)) return null;
    const ticket = { id: tid, kind: (opts && opts.kind) || '', priority: !!(opts && opts.priority), seq: ++st.seq, startedAt: Date.now() };
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const cur = st.active.get(ticket.id);
      if (cur === ticket) st.active.delete(ticket.id);
      dlSchedPump();
      dlSchedNotifyListeners();
    };
    ticket.release = release;
    st.active.set(tid, ticket);
    dlSchedNotifyListeners();
    return release;
  }
  function dlSchedAcquire(id, opts) {
    const st = dlSchedState;
    const tid = dlSchedNormId(id);
    if (!tid) return Promise.resolve(null);
    if (st.active.has(tid)) return Promise.resolve(null);
    const existing = st.wait.find((w) => w && !w.cancelled && !w.done && w.id === tid);
    if (existing) {
      if (opts && opts.priority && !existing.priority) { existing.priority = true; dlSchedSortWait(); dlSchedPump(); }
      return existing.promise;
    }
    const req = {
      id: tid, kind: (opts && opts.kind) || '', priority: !!(opts && opts.priority),
      seq: ++st.seq, cancelled: false, done: false,
    };
    req.promise = new Promise((resolve) => { req.resolve = resolve; });
    st.wait.push(req);
    dlSchedSortWait();
    dlSchedPump();
    return req.promise;
  }
  function dlSchedCancelWait(id) {
    const st = dlSchedState;
    const tid = dlSchedNormId(id);
    let hit = false;
    for (const w of st.wait) {
      if (!w || w.cancelled || w.done || w.id !== tid) continue;
      w.cancelled = true;
      hit = true;
      try { w.resolve(null); } catch (e) {}
    }
    if (hit) {
      st.wait = st.wait.filter((w) => w && !w.cancelled && !w.done);
      dlSchedPump();
      dlSchedNotifyListeners();
    }
    return hit;
  }
  function dlSchedBoostPriority(id) {
    const st = dlSchedState;
    const tid = dlSchedNormId(id);
    for (const w of st.wait) {
      if (!w || w.cancelled || w.done || w.id !== tid) continue;
      if (!w.priority) {
        w.priority = true;
        dlSchedSortWait();
        dlSchedPump();
        return true;
      }
      return true;
    }
    return false;
  }
  function dlSchedRelease(id) {
    const st = dlSchedState;
    const tid = dlSchedNormId(id);
    const ticket = st.active.get(tid);
    if (!ticket) return false;
    try { ticket.release(); } catch (e) { st.active.delete(tid); dlSchedPump(); }
    return true;
  }
  function dlSchedIsActive(id) { return dlSchedState.active.has(dlSchedNormId(id)); }
  function dlSchedActiveCount() { return dlSchedState.active.size; }
  function dlSchedWaitingCount() { return dlSchedState.wait.filter((w) => w && !w.cancelled && !w.done).length; }
  function dlSchedOnPump(fn) {
    if (typeof fn !== 'function') return () => {};
    dlSchedState.pumpCbs.add(fn);
    return () => dlSchedState.pumpCbs.delete(fn);
  }
  function dlSchedOnChange(fn) {
    if (typeof fn !== 'function') return () => {};
    dlSchedState.listeners.add(fn);
    return () => dlSchedState.listeners.delete(fn);
  }
  function dlSchedSnapshot() {
    const st = dlSchedState;
    return {
      max: st.max,
      activeCount: st.active.size,
      waitingCount: dlSchedWaitingCount(),
      active: [...st.active.keys()],
      waiting: st.wait.filter((w) => w && !w.cancelled && !w.done).map((w) => w.id),
    };
  }
  try {
    window.__amvDlSched = {
      max: DL_GLOBAL_MAX_CONCURRENT,
      snapshot: dlSchedSnapshot,
      activeCount: dlSchedActiveCount,
      waitingCount: dlSchedWaitingCount,
      isActive: dlSchedIsActive,
      acquire: (id, opts) => dlSchedAcquire(id, opts),
      tryAcquire: (id, opts) => dlSchedTryAcquire(id, opts),
      release: (id) => dlSchedRelease(id),
      cancelWait: (id) => dlSchedCancelWait(id),
      boostPriority: (id) => dlSchedBoostPriority(id),
      onPump: dlSchedOnPump,
      onChange: dlSchedOnChange,
    };
  } catch (e) {}
