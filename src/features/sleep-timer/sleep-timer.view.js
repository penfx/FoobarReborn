  // ======================= Hẹn giờ tắt nhạc (sleep timer) =======================
  const SLEEP_KEY = 'sleepTimerEndTs';
  const sleepBtn = $('sleepBtn'), sleepTxt = $('sleepTxt'), sleepPop = $('sleepPop');
  const sleepRemain = $('sleepRemain'), sleepCustom = $('sleepCustom'), sleepErr = $('sleepErr');
  const libSleepBtn = $('libBarSleepBtn'), libSleepTxt = $('libBarSleepTxt'), libSleepPop = $('libBarSleepPop');
  const libSleepRemain = $('libBarSleepRemain'), libSleepCustom = $('libBarSleepCustom'), libSleepErr = $('libBarSleepErr');
  let sleepEnd = 0, sleepTick = 0, sleepFiring = false;
  try { sleepEnd = parseInt(localStorage.getItem(SLEEP_KEY) || '0', 10) || 0; } catch (e) { sleepEnd = 0; }
  function fmtRemain(ms) {
    let s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    const p2 = (n) => String(n).padStart(2, '0');
    return h > 0 ? (h + ':' + p2(m) + ':' + p2(ss)) : (m + ':' + p2(ss));
  }
  function closeSleepPops() {
    if (sleepPop) sleepPop.classList.remove('open');
    if (libSleepPop) libSleepPop.classList.remove('open');
    if (libSleepBtn) libSleepBtn.setAttribute('aria-expanded', 'false');
  }
  function renderSleep() {
    const active = sleepEnd > Date.now();
    const txt = active ? fmtRemain(sleepEnd - Date.now()) : '';
    const title = active ? T('sleep.titleRemain', { t: txt }) : T('sleep.title');
    const remain = active ? T('sleep.remain', { t: txt }) : '';
    sleepBtn.classList.toggle('on', active);
    sleepPop.classList.toggle('active', active);
    infoEl.classList.toggle('hasSleep', true);
    infoEl.classList.toggle('sleepWide', active);
    sleepTxt.textContent = txt;
    sleepRemain.textContent = remain;
    sleepBtn.title = title;
    if (libSleepBtn) {
      libSleepBtn.classList.toggle('on', active);
      libSleepBtn.title = title;
      libSleepBtn.setAttribute('aria-label', title);
    }
    if (libSleepTxt) libSleepTxt.textContent = txt;
    if (libSleepPop) libSleepPop.classList.toggle('active', active);
    if (libSleepRemain) libSleepRemain.textContent = remain;
  }
  function setSleep(minutes) {
    if (!(minutes > 0) || !Number.isFinite(minutes)) return;
    sleepEnd = Date.now() + Math.round(minutes * 60000);
    try { localStorage.setItem(SLEEP_KEY, String(sleepEnd)); } catch (e) {}
    sleepErr.classList.remove('show');
    if (libSleepErr) libSleepErr.classList.remove('show');
    renderSleep();
    if (sleepTick) clearInterval(sleepTick);
    sleepTick = setInterval(sleepStep, 500);
    showToast(T('sleep.setToast', { t: (minutes >= 60 ? T('sleep.hours', { n: (Math.round(minutes / 60 * 100) / 100) }) : T('sleep.mins', { n: minutes })) }), { ms: 2500 });
  }
  function clearSleep() {
    sleepEnd = 0;
    try { localStorage.removeItem(SLEEP_KEY); } catch (e) {}
    if (sleepTick) { clearInterval(sleepTick); sleepTick = 0; }
    renderSleep();
  }
  async function sleepStep() {
    if (!sleepEnd) return;
    if (Date.now() < sleepEnd) { renderSleep(); return; }
    if (sleepFiring) return;
    sleepFiring = true;
    clearSleep();
    try {
      if (state === 'playing') {
        const v = await call('playback.getVolume');
        const orig = v && typeof v.volume === 'number' ? v.volume : null;
        if (orig !== null && orig > 0) {
          const steps = 10;
          for (let i = 1; i <= steps; i++) {
            await call('playback.setVolume', { volume: Math.round(orig * (1 - i / steps) * 10) / 10 });
            await new Promise((res) => setTimeout(res, 200));
          }
        }
        await call('playback.stop');
        if (orig !== null) await call('playback.setVolume', { volume: orig });
      } else {
        await call('playback.stop');
      }
    } finally {
      sleepFiring = false;
      showToast(T('sleep.firedToast'), { ms: 5000 });
    }
  }
  function positionSleepPop(btn, pop) {
    const br = btn.getBoundingClientRect();
    // The library bar menu must clear the whole player bar, not just its trigger button.
    const bar = pop === libSleepPop ? $('libPlayerBar') : null;
    const anchorTop = bar ? Math.min(br.top, bar.getBoundingClientRect().top) : br.top;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.top = Math.max(8, Math.round(anchorTop - h - 8)) + 'px';
    pop.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, br.left))) + 'px';
    pop.style.right = 'auto';
  }
  function openSleepPop(pop, btn) {
    if (!pop || !btn) return;
    const open = !pop.classList.contains('open');
    closeSleepPops();
    if (!open) return;
    renderSleep();
    pop.classList.add('open');
    positionSleepPop(btn, pop);
    if (btn === libSleepBtn) btn.setAttribute('aria-expanded', 'true');
  }
  sleepBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openSleepPop(sleepPop, sleepBtn);
  });
  if (libSleepBtn) libSleepBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openSleepPop(libSleepPop, libSleepBtn);
  });
  sleepPop.addEventListener('click', (ev) => ev.stopPropagation());
  if (libSleepPop) libSleepPop.addEventListener('click', (ev) => ev.stopPropagation());
  document.addEventListener('click', () => closeSleepPops());
  function wireSleepPopover(pop, customEl, errEl, setEl, cancelEl) {
    if (!pop || !customEl || !errEl || !setEl || !cancelEl) return;
    const closePop = () => {
      pop.classList.remove('open');
      if (pop === libSleepPop) libSleepBtn.setAttribute('aria-expanded', 'false');
    };
    pop.querySelector('.spChips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.spChip');
      if (!b) return;
      setSleep(parseInt(b.dataset.min, 10));
      closePop();
    });
    function submitCustom() {
      const raw = String(customEl.value || '').trim().replace(',', '.');
      const h = parseFloat(raw);
      if (!/^\d*\.?\d+$/.test(raw) || !(h > 0) || h > 24) { errEl.classList.add('show'); return; }
      setSleep(h * 60);
      customEl.value = '';
      closePop();
    }
    setEl.addEventListener('click', submitCustom);
    customEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') submitCustom();
      if (ev.key === 'Escape') closePop();
      ev.stopPropagation();
    });
    cancelEl.addEventListener('click', () => { clearSleep(); closePop(); showToast(T('sleep.clearToast'), { ms: 2000 }); });
  }
  wireSleepPopover(sleepPop, sleepCustom, sleepErr, $('sleepSet'), $('sleepCancel'));
  wireSleepPopover(libSleepPop, libSleepCustom, libSleepErr, $('libBarSleepSet'), $('libBarSleepCancel'));
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    const stageOpen = sleepPop && sleepPop.classList.contains('open');
    const libOpen = libSleepPop && libSleepPop.classList.contains('open');
    if (!stageOpen && !libOpen) return;
    closeSleepPops();
    ev.preventDefault();
    ev.stopImmediatePropagation();
  });
  // card actions are visible even when stopped so the timer can be set anytime
  cardActs.classList.add('show');
  infoEl.classList.add('hasSleep');
  if (sleepEnd && sleepEnd <= Date.now()) {
    const late = Date.now() - sleepEnd;
    clearSleep();
    if (late < 60000) setTimeout(() => { sleepEnd = 1; sleepStep(); }, 800);
  } else if (sleepEnd) {
    sleepTick = setInterval(sleepStep, 500);
  }
  renderSleep();
  document.addEventListener('amv-lang-change', renderSleep);

  // (Title/action cluster is a flex header row now; the title's min-width:0 + ellipsis keeps it clear of the buttons.)
