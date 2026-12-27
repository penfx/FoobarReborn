  // ---------- marquee: scroll song titles that do not fit ----------
  (function () {
    'use strict';
    const PAUSE_MS = 2000;
    const SPEED_PX_PER_S = 40;
    const ACTIVE_ROW = '.playing, :hover, :focus-within';
    const MOTION = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    function timing(overflowPx) {
      const scrollMs = Math.round((overflowPx / SPEED_PX_PER_S) * 1000);
      const duration = PAUSE_MS * 2 + scrollMs;
      const end = 'translateX(-' + overflowPx + 'px)';
      return {
        duration: duration,
        keyframes: [
          { transform: 'translateX(0px)', offset: 0 },
          { transform: 'translateX(0px)', offset: PAUSE_MS / duration },
          { transform: end, offset: (PAUSE_MS + scrollMs) / duration },
          { transform: end, offset: 1 },
        ],
      };
    }

    // Other code writes titles with textContent, which drops the span; wrap again.
    function wrap(el) {
      const first = el.firstChild;
      if (el.childNodes.length === 1 && first.nodeType === 1 && first.classList.contains('mqText')) return first;
      const span = document.createElement('span');
      span.className = 'mqText';
      while (el.firstChild) span.appendChild(el.firstChild);
      el.appendChild(span);
      return span;
    }

    const activeEls = new Set();
    // classList.remove records a mutation even when the class is absent, so guard it
    // or the MutationObserver below would loop forever.
    function stop(el) {
      activeEls.delete(el);
      if (el._mqAnim) { el._mqAnim.cancel(); el._mqAnim = null; }
      el._mqKey = '';
      if (el.classList.contains('mqRun')) el.classList.remove('mqRun');
    }

    function setTooltip(el, text) {
      if (text) {
        if (el.title !== text) el.title = text;
        el._mqTitled = true;
      } else if (el._mqTitled) {
        el.removeAttribute('title');
        el._mqTitled = false;
      }
    }

    function isVisible(el) {
      if (document.hidden) return false;
      if (typeof el.getClientRects === 'function' && !el.getClientRects().length) return false;
      const app = typeof document.getElementById === 'function' ? document.getElementById('app') : null;
      if (app) {
        const stage = app.classList.contains('amv-stage-mode');
        const lib = app.classList.contains('amv-lib-mode');
        if (stage && !el.closest('#npShell')) return false;
        if (lib && el.closest('#npShell')) return false;
      }
      return true;
    }

    function sync(el, rowSelector) {
      const span = wrap(el);
      const overflow = Math.ceil(span.offsetWidth - el.clientWidth);
      const text = span.textContent;
      setTooltip(el, overflow > 1 ? text : '');
      const row = rowSelector ? el.closest(rowSelector) : null;
      const isActive = !rowSelector || !!(row && row.matches(ACTIVE_ROW));
      if (overflow <= 1 || !isActive || !isVisible(el) || (MOTION && MOTION.matches)) { stop(el); return; }
      const key = overflow + '|' + text;
      if (el._mqKey === key && el._mqSpan === span) return;
      stop(el);
      el._mqKey = key;
      el._mqSpan = span;
      el.classList.add('mqRun');
      const t = timing(overflow);
      el._mqAnim = span.animate(t.keyframes, { duration: t.duration, iterations: Infinity });
      activeEls.add(el);
    }

    // rowSelector null: always scroll (pause on hover). Otherwise only the playing,
    // hovered or focused row scrolls.
    const watchers = [];
    function watch(root, titleSelector, rowSelector) {
      if (!root) return;
      let queued = false;
      const run = () => {
        queued = false;
        for (const el of root.querySelectorAll(titleSelector)) sync(el, rowSelector);
      };
      const schedule = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(run);
      };
      watchers.push({ schedule });
      new MutationObserver(schedule).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
      if (window.ResizeObserver) new ResizeObserver(schedule).observe(root);
      if (MOTION && MOTION.addEventListener) MOTION.addEventListener('change', schedule);
      if (rowSelector) {
        for (const name of ['pointerover', 'pointerout', 'focusin', 'focusout']) root.addEventListener(name, schedule);
      } else {
        const setPaused = (isPaused) => {
          for (const el of root.querySelectorAll(titleSelector)) {
            if (el._mqAnim) el._mqAnim[isPaused ? 'pause' : 'play']();
          }
        };
        root.addEventListener('pointerenter', () => setPaused(true));
        root.addEventListener('pointerleave', () => setPaused(false));
      }
      schedule();
    }

    const refreshAll = () => { for (const w of watchers) w.schedule(); };
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { for (const el of [...activeEls]) stop(el); }
        else refreshAll();
      });
    }
    if (window.__amvBus && typeof window.__amvBus.on === 'function') window.__amvBus.on('ui:mode', refreshAll);

    window.__amvMarquee = { timing: timing, watch: watch };

    const byId = (id) => document.getElementById(id);
    const barTitle = byId('libBarTitle');
    const stageTitle = byId('title');
    watch(barTitle && barTitle.parentNode, '#libBarTitle', null);
    watch(stageTitle && stageTitle.parentNode, '#title', null);
    watch(byId('plListWrap'), '.tt', '.plRow');
    watch(byId('favList'), '.tt', '.favRow');
    watch(byId('iaTracks'), '.tt', '.iaTrk');
    watch(byId('dcTracks'), '.tt', '.iaTrk');
    watch(byId('npQueueList'), '.npQTt', '.npQRow');
  })();
