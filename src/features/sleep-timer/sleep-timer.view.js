  // ======================= Hẹn giờ tắt nhạc (sleep timer) =======================
  const SLEEP_KEY = 'sleepTimerEndTs';
  const sleepBtn = $('sleepBtn'), sleepTxt = $('sleepTxt'), sleepPop = $('sleepPop');
  const sleepRemain = $('sleepRemain'), sleepCustom = $('sleepCustom'), sleepErr = $('sleepErr');
  let sleepEnd = 0, sleepTick = 0, sleepFiring = false;
  try { sleepEnd = parseInt(localStorage.getItem(SLEEP_KEY) || '0', 10) || 0; } catch (e) { sleepEnd = 0; }
  function fmtRemain(ms) {
    let s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    const p2 = (n) => String(n).padStart(2, '0');
    return h > 0 ? (h + ':' + p2(m) + ':' + p2(ss)) : (m + ':' + p2(ss));
  }
  function renderSleep() {
    const active = sleepEnd > Date.now();
    sleepBtn.classList.toggle('on', active);
    sleepPop.classList.toggle('active', active);
    infoEl.classList.toggle('hasSleep', true);
    infoEl.classList.toggle('sleepWide', active);
    const txt = active ? fmtRemain(sleepEnd - Date.now()) : '';
    sleepTxt.textContent = txt;
    sleepRemain.textContent = active ? T('sleep.remain', { t: txt }) : '';
    sleepBtn.title = active ? T('sleep.titleRemain', { t: txt }) : T('sleep.title');
  }
  function setSleep(minutes) {
    if (!(minutes > 0) || !Number.isFinite(minutes)) return;
    sleepEnd = Date.now() + Math.round(minutes * 60000);
    try { localStorage.setItem(SLEEP_KEY, String(sleepEnd)); } catch (e) {}
    sleepErr.classList.remove('show');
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
  function positionSleepPop() {
    const br = sleepBtn.getBoundingClientRect();
    const w = sleepPop.offsetWidth, h = sleepPop.offsetHeight;
    sleepPop.style.top = Math.max(8, Math.round(br.top - h - 8)) + 'px';
    sleepPop.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, br.left))) + 'px';
    sleepPop.style.right = 'auto';
  }
  sleepBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const open = !sleepPop.classList.contains('open');
    sleepPop.classList.toggle('open', open);
    if (open) { renderSleep(); positionSleepPop(); }
  });
  sleepPop.addEventListener('click', (ev) => ev.stopPropagation());
  document.addEventListener('click', () => sleepPop.classList.remove('open'));
  sleepPop.querySelector('.spChips').addEventListener('click', (ev) => {
    const b = ev.target.closest('.spChip');
    if (!b) return;
    setSleep(parseInt(b.dataset.min, 10));
    sleepPop.classList.remove('open');
  });
  function submitCustomSleep() {
    const raw = String(sleepCustom.value || '').trim().replace(',', '.');
    const h = parseFloat(raw);
    if (!/^\d*\.?\d+$/.test(raw) || !(h > 0) || h > 24) { sleepErr.classList.add('show'); return; }
    setSleep(h * 60);
    sleepCustom.value = '';
    sleepPop.classList.remove('open');
  }
  $('sleepSet').addEventListener('click', submitCustomSleep);
  sleepCustom.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') submitCustomSleep();
    if (ev.key === 'Escape') sleepPop.classList.remove('open');
    ev.stopPropagation();
  });
  $('sleepCancel').addEventListener('click', () => { clearSleep(); sleepPop.classList.remove('open'); showToast(T('sleep.clearToast'), { ms: 2000 }); });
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

  // (Title/action cluster is a flex header row now; the title's min-width:0 + ellipsis keeps it clear of the buttons.)

