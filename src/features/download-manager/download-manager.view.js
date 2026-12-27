  // ======================= NB-108: Download Manager view (sidebar entry + panel) =======================
  (function () {
    'use strict';

    function T(k, v) {
      try {
        if (window.__amvLang && typeof window.__amvLang.t === 'function') return window.__amvLang.t(k, v);
      } catch (e) {}
      return k;
    }

    function manager() { return window.__amvDownloadManager || null; }

    const btn = document.getElementById('libNavDownloadsBtn');
    const badge = document.getElementById('libNavDlMgrBadge');
    const modal = document.getElementById('dlMgrModal');
    const backdrop = document.getElementById('dlMgrBackdrop');
    const closeBtn = document.getElementById('dlMgrClose');
    const listEl = document.getElementById('dlMgrList');
    const emptyEl = document.getElementById('dlMgrEmpty');
    const summaryEl = document.getElementById('dlMgrSummary');
    const pauseAllBtn = document.getElementById('dlMgrPauseAll');
    const resumeAllBtn = document.getElementById('dlMgrResumeAll');
    const clearDoneBtn = document.getElementById('dlMgrClearDone');
    if (!btn || !modal || !listEl) return;

    const ACTIVE_STATES = { downloading: true, queued: true, paused: true, resolving: true };
    const rows = new Map(); // task id -> { el, parts, lastState }
    const sourceKeys = {
      archive: 'dlmgr.source.archive',
      downcode: 'dlmgr.source.downcode',
      gdrive: 'dlmgr.source.gdrive',
      transfer: 'dlmgr.source.transfer',
      'transfer.it': 'dlmgr.source.transfer',
      youtube: 'dlmgr.source.youtube',
    };

    function setText(el, text) {
      if (!el) return;
      const s = text == null ? '' : String(text);
      if (el.textContent !== s) el.textContent = s;
    }
    function setStyleWidth(el, pct) {
      if (!el) return;
      const w = Math.max(0, Math.min(100, Number(pct) || 0)) + '%';
      if (el.style.width !== w) el.style.width = w;
    }
    function fmtMb(bytes) {
      const mb = Math.max(0, Number(bytes) || 0) / (1024 * 1024);
      return mb.toFixed(1);
    }
    function sourceLabel(source) {
      const key = sourceKeys[source] || '';
      return key ? T(key) : String(source || '');
    }
    function stateLabel(task) {
      const state = task && typeof task === 'object' ? task.state : task;
      if (task && typeof task === 'object' && task.jobKind === 'linkjob') {
        const phase = String(task.phase || (state === 'cached' ? 'ready' : state) || 'resolving');
        if (phase === 'resolving' || state === 'resolving') return T('dlmgr.phase.resolving');
        if (phase === 'downloading') return T('dlmgr.phase.downloading');
        if (phase === 'extracting') return T('dlmgr.phase.extracting');
        if (phase === 'ready' || state === 'cached') return T('dlmgr.phase.ready');
        if (phase === 'error' || state === 'error') return T('dlmgr.phase.error');
        if (phase === 'cancelled' || state === 'cancelled') return T('dlmgr.phase.cancelled');
      }
      return T('dlmgr.state.' + (state || 'downloading'));
    }
    function stateMeta(task) {
      const bits = [];
      if (task.artist) bits.push(task.artist);
      if (task.album) bits.push(task.album);
      if (task.source) bits.push(sourceLabel(task.source));
      return bits.join(' · ');
    }
    function taskPct(task) {
      if (task.state === 'cached') return 100;
      let p = Number(task.pct);
      if (!Number.isFinite(p)) {
        const tot = Number(task.total) || 0;
        p = tot > 0 ? Math.floor((Number(task.loaded || 0) / tot) * 100) : 0;
      }
      return Math.max(0, Math.min(100, Math.round(p)));
    }

    function isDriveFailure(task) {
      if (!task) return false;
      const s = String(task.source || '').toLowerCase();
      if (task.diag) return true;
      if (s === 'gdrive' || s === 'downcode' || s === 'transfer') return true;
      return /drive\.google\.com|googleusercontent/i.test(String(task.url || ''));
    }

    function actionButtonsFor(task) {
      const st = task.state;
      if (task && task.jobKind === 'linkjob') {
        if (st === 'error') return isDriveFailure(task) ? ['details', 'retry', 'cancel'] : ['retry', 'cancel'];
        if (st === 'cancelled') return ['retry'];
        if (st === 'cached') return ['open'];
        return ['cancel'];
      }
      if (task && (task.source === 'youtube' || task.jobKind === 'youtube')) {
        if (st === 'error') return ['retry', 'cancel'];
        if (st === 'cancelled') return ['retry'];
        if (st === 'cached') return ['open'];
        if (st === 'downloading' || st === 'queued' || st === 'resolving') return ['cancel'];
        return [];
      }
      if (st === 'downloading' || st === 'queued') return ['pause', 'cancel'];
      if (st === 'paused') return ['resume', 'cancel'];
      if (st === 'error') return isDriveFailure(task) ? ['details', 'retry', 'cancel'] : ['retry', 'cancel'];
      if (st === 'cancelled') return ['retry'];
      return [];
    }

    function detailsForTask(task) {
      if (!task) return null;
      if (task.diag && typeof task.diag === 'object') return task.diag;
      const link = /^https?:\/\//i.test(String(task.url || '')) ? String(task.url) : '';
      return {
        source: /gdrive/i.test(String(task.source || '')) ? 'gdrive' : 'downcode',
        operation: 'download', stage: 'download', code: 'download_error', category: 'DOWNLOAD_FAILED',
        reasonKey: 'download_failed', httpStatus: 0, url: link, finalUrl: link, contentType: '',
        headers: {}, body: '', link, error: task.error || '',
      };
    }

    function createRow(task) {
      const el = document.createElement('div');
      el.className = 'dlMgrRow';
      el.dataset.id = task.id;
      el.setAttribute('role', 'listitem');
      const top = document.createElement('div');
      top.className = 'dlMgrRowTop';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'dlMgrTitleWrap';
      const title = document.createElement('div');
      title.className = 'dlMgrRowTitle';
      const meta = document.createElement('div');
      meta.className = 'dlMgrRowMeta';
      titleWrap.appendChild(title);
      titleWrap.appendChild(meta);
      const badges = document.createElement('div');
      badges.className = 'dlMgrBadges';
      const fmt = document.createElement('span');
      fmt.className = 'dlMgrFmt';
      const state = document.createElement('span');
      state.className = 'dlMgrState';
      badges.appendChild(fmt);
      badges.appendChild(state);
      top.appendChild(titleWrap);
      top.appendChild(badges);
      const progress = document.createElement('div');
      progress.className = 'dlMgrProgress';
      const fill = document.createElement('i');
      fill.className = 'dlMgrProgressFill';
      progress.appendChild(fill);
      const bottom = document.createElement('div');
      bottom.className = 'dlMgrRowBottom';
      const bytes = document.createElement('span');
      bytes.className = 'dlMgrBytes';
      const pct = document.createElement('span');
      pct.className = 'dlMgrPct';
      const acts = document.createElement('span');
      acts.className = 'dlMgrActs';
      bottom.appendChild(bytes);
      bottom.appendChild(pct);
      bottom.appendChild(acts);
      el.appendChild(top);
      el.appendChild(progress);
      el.appendChild(bottom);
      const parts = { title, meta, fmt, state, fill, bytes, pct, acts };
      const row = { el, parts, actSig: '' };
      updateRow(row, task, true);
      return row;
    }

    function updateRow(row, task, force) {
      const { el, parts } = row;
      const isLink = !!task && task.jobKind === 'linkjob';
      const phase = isLink ? String(task.phase || '') : '';
      if (el.dataset.state !== task.state) el.dataset.state = task.state || 'downloading';
      if (el.dataset.phase !== phase) el.dataset.phase = phase;
      if (el.dataset.job !== (isLink ? 'linkjob' : '')) el.dataset.job = isLink ? 'linkjob' : '';
      setText(parts.title, task.title || '—');
      setText(parts.meta, stateMeta(task));
      setText(parts.fmt, task.format || '');
      setText(parts.state, stateLabel(task));
      const pct = taskPct(task);
      if (isLink && (task.phase === 'resolving' || task.state === 'resolving')) {
        setStyleWidth(parts.fill, 38);
        setText(parts.bytes, T('dlmgr.phase.resolving'));
        setText(parts.pct, '…');
      } else if (isLink && task.state === 'cached') {
        setStyleWidth(parts.fill, 100);
        setText(parts.bytes, T('dlmgr.phase.ready'));
        setText(parts.pct, '100%');
      } else if (isLink && task.state === 'error') {
        setStyleWidth(parts.fill, 100);
        setText(parts.bytes, task.error || T('dlmgr.phase.error'));
        setText(parts.pct, '!');
      } else if (isLink && task.state === 'cancelled') {
        setStyleWidth(parts.fill, pct);
        setText(parts.bytes, T('dlmgr.phase.cancelled'));
        setText(parts.pct, '—');
      } else if (isLink && task.state === 'queued' && task.phase === 'extracting') {
        setStyleWidth(parts.fill, pct);
        setText(parts.bytes, T('dlmgr.phase.extracting'));
        setText(parts.pct, pct + '%');
      } else {
        setStyleWidth(parts.fill, pct);
        setText(parts.bytes, T('dlmgr.bytes', { loaded: fmtMb(task.loaded), total: fmtMb(task.total) }));
        setText(parts.pct, pct + '%');
      }
      const acts = actionButtonsFor(task);
      const sig = acts.join(',');
      const labelSig = sig + '|' + acts.map((a) => T('dlmgr.' + a)).join(',');
      if (force || row.actSig !== labelSig) {
        row.actSig = labelSig;
        parts.acts.textContent = '';
        for (const act of acts) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'dlMgrAct';
          b.dataset.act = act;
          const lbl = T('dlmgr.' + act);
          b.textContent = lbl;
          b.title = lbl;
          b.setAttribute('aria-label', lbl);
          parts.acts.appendChild(b);
        }
      }
      const tip = [task.title || '', task.artist || '', task.album || '', task.error || ''].filter(Boolean).join(' — ');
      if (el.title !== tip) el.title = tip;
    }

    function paintSidebar(tasks, agg) {
      if (!btn) return;
      let active = 0;
      for (const t of tasks || []) if (ACTIVE_STATES[t.state]) active++;
      if (badge) {
        const show = active > 0;
        if (badge.hidden === show) badge.hidden = !show;
        setText(badge, show ? String(active) : '');
      }
      btn.classList.toggle('libNav-dl-active', active > 0);
      const barFill = btn.querySelector('.libNavDlBar > i');
      const pct = active > 0 && agg ? Math.max(0, Math.min(100, Number(agg.pct) || 0)) : 0;
      setStyleWidth(barFill, pct);
      btn.title = T('dlmgr.title');
    }

    function paintPanel(tasks) {
      if (!listEl) return;
      const seen = new Set();
      for (const task of tasks || []) {
        seen.add(task.id);
        let row = rows.get(task.id);
        if (!row) {
          row = createRow(task);
          rows.set(task.id, row);
          listEl.appendChild(row.el);
        } else {
          updateRow(row, task, false);
        }
      }
      for (const [id, row] of [...rows.entries()]) {
        if (seen.has(id)) continue;
        if (row.el.parentNode) row.el.parentNode.removeChild(row.el);
        rows.delete(id);
      }
      if (emptyEl) emptyEl.hidden = (tasks && tasks.length > 0);
      if (summaryEl) {
        let downloading = 0, queued = 0, paused = 0, resolving = 0;
        for (const t of tasks || []) {
          if (t.state === 'downloading') downloading++;
          else if (t.state === 'queued') queued++;
          else if (t.state === 'paused') paused++;
          else if (t.state === 'resolving') resolving++;
        }
        const activeNow = downloading + queued + resolving;
        let txt = (activeNow || paused)
          ? T('dlmgr.summaryActive', { active: downloading + resolving, queued: queued, paused: paused })
          : T('dlmgr.summaryIdle');
        if (paused > 0 && activeNow >= 0) txt += T('dlmgr.summaryPaused', { paused: paused });
        setText(summaryEl, txt);
      }
      if (pauseAllBtn) pauseAllBtn.disabled = !(tasks || []).some((t) => (t.state === 'downloading' || t.state === 'queued') && t.jobKind !== 'linkjob' && t.source !== 'youtube');
      if (resumeAllBtn) resumeAllBtn.disabled = !(tasks || []).some((t) => t.state === 'paused');
      if (clearDoneBtn) clearDoneBtn.disabled = !(tasks || []).some((t) => !ACTIVE_STATES[t.state]);
    }

    function paint(detail) {
      const mgr = manager();
      if (!mgr) return;
      const tasks = detail && Array.isArray(detail.tasks) ? detail.tasks : (mgr.list ? mgr.list() : []);
      const agg = detail && detail.aggregate ? detail.aggregate : (mgr.aggregate ? mgr.aggregate() : null);
      paintSidebar(tasks, agg);
      paintPanel(tasks);
      btn.classList.toggle('open', modal.classList.contains('open'));
      btn.setAttribute('aria-expanded', modal.classList.contains('open') ? 'true' : 'false');
    }

    function openPanel() {
      const mgr = manager();
      if (mgr && typeof mgr.sync === 'function') { try { mgr.sync(); } catch (e) {} }
      modal.classList.add('open');
      modal.setAttribute('aria-hidden', 'false');
      btn.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
      paint();
      setTimeout(() => { try { if (closeBtn) closeBtn.focus(); } catch (e) {} }, 0);
    }
    function closePanel() {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      btn.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
    function togglePanel() {
      if (modal.classList.contains('open')) closePanel();
      else openPanel();
    }

    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      togglePanel();
    });
    if (closeBtn) closeBtn.addEventListener('click', (ev) => { ev.preventDefault(); closePanel(); });
    if (backdrop) backdrop.addEventListener('click', (ev) => { ev.preventDefault(); closePanel(); });
    if (modal) {
      modal.addEventListener('click', (ev) => { if (ev.target === modal) closePanel(); });
    }
    document.addEventListener('keydown', (ev) => {
      if ((ev.key === 'Escape' || ev.key === 'Esc') && modal.classList.contains('open')) {
        ev.preventDefault();
        ev.stopPropagation();
        closePanel();
      }
    }, true);

    if (pauseAllBtn) pauseAllBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      const mgr = manager();
      if (mgr && typeof mgr.pauseAll === 'function') mgr.pauseAll();
    });
    if (resumeAllBtn) resumeAllBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      const mgr = manager();
      if (mgr && typeof mgr.resumeAll === 'function') mgr.resumeAll();
    });
    if (clearDoneBtn) clearDoneBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      const mgr = manager();
      if (mgr && typeof mgr.clearCompleted === 'function') { mgr.clearCompleted(); paint(); }
    });
    function openLinkJob(id) {
      const api = window.__amvDowncodeJobs;
      if (!api) return false;
      const fn = typeof api.open === 'function' ? api.open : api.openTask;
      if (typeof fn !== 'function') return false;
      let ok = true;
      try { ok = fn.call(api, id) !== false; } catch (e) { ok = false; }
      try {
        const ui = window.__amvDownloadManagerUI;
        if (ui && typeof ui.close === 'function') ui.close();
      } catch (e) {}
      return ok;
    }
    function openYoutubeTask(id) {
      const api = window.__amvYouTube;
      if (!api || typeof api.playTask !== 'function') return false;
      let ok = false;
      try { ok = api.playTask(id) !== false; } catch (e) { ok = false; }
      if (ok) {
        try {
          const ui = window.__amvDownloadManagerUI;
          if (ui && typeof ui.close === 'function') ui.close();
        } catch (e) {}
      }
      return ok;
    }

    listEl.addEventListener('click', (ev) => {
      const mgr = manager();
      if (!mgr) return;
      const b = ev.target && ev.target.closest ? ev.target.closest('.dlMgrAct') : null;
      const rowEl = ev.target && ev.target.closest ? ev.target.closest('.dlMgrRow') : null;
      const id = rowEl && rowEl.dataset ? rowEl.dataset.id : '';
      if (!id) return;
      const task = typeof mgr.get === 'function' ? mgr.get(id) : (mgr.list ? mgr.list().find((t) => String(t.id) === String(id)) : null);
      if (!b) {
        if (task && task.jobKind === 'linkjob' && task.state === 'cached') {
          ev.preventDefault();
          openLinkJob(id);
        } else if (task && task.source === 'youtube' && task.state === 'cached') {
          ev.preventDefault();
          openYoutubeTask(id);
        }
        return;
      }
      const act = b.dataset ? b.dataset.act : '';
      if (!act) return;
      ev.preventDefault();
      if (act === 'details') {
        const det = detailsForTask(task);
        if (det && window.__amvDriveDetails && typeof window.__amvDriveDetails.open === 'function') {
          window.__amvDriveDetails.open(det, { link: det.link || (task && task.url) || '' });
        }
        return;
      }
      if (act === 'open') {
        if (task && task.source === 'youtube') openYoutubeTask(id);
        else openLinkJob(id);
        return;
      }
      const fn = mgr[act];
      if (typeof fn === 'function') fn.call(mgr, id);
    });

    document.addEventListener('dlmgr:update', (ev) => {
      try { paint(ev && ev.detail); } catch (e) {}
    });
    document.addEventListener('amv-lang-change', () => {
      try { paint(); } catch (e) {}
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { try { paint(); } catch (e) {} });
    window.addEventListener('load', () => { try { paint(); } catch (e) {} });

    window.__amvDownloadManagerUI = {
      open: openPanel,
      close: closePanel,
      toggle: togglePanel,
      paint: () => paint(),
      isOpen: () => modal.classList.contains('open'),
    };

    try { paint(); } catch (e) {}
  })();
