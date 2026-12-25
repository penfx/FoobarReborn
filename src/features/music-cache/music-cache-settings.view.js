(function () {
  'use strict';
  const panel = document.getElementById('musicCachePanel');
  const btn = document.getElementById('libNavSettings');
  const pathEl = document.getElementById('musicCachePath');
  const usageEl = document.getElementById('musicCacheUsage');
  const errEl = document.getElementById('musicCacheErr');
  const customEl = document.getElementById('musicCacheCustom');
  if (!panel || !btn) return;
  const GB = 1024 * 1024 * 1024;
  const PICK_PY = [
    'import json, subprocess, sys',
    'out, prompt = sys.argv[1], sys.argv[2]',
    'script = "try\\nset d to choose folder with prompt " + json.dumps(prompt) + "\\nreturn POSIX path of d\\non error\\nreturn \\"\\"\\nend try"',
    'try:',
    '    folder = subprocess.check_output(["osascript", "-e", script], text=True).strip()',
    'except Exception:',
    '    folder = ""',
    'if not folder:',
    '    open(out, "w").write(json.dumps({"ok": True, "cancelled": True, "folder": "", "paths": []}))',
    'else:',
    '    open(out, "w").write(json.dumps({"ok": True, "cancelled": False, "folder": folder, "paths": [folder]}))',
    '',
  ].join('\n');
  const PICK_PS1 = [
    'param([string]$OutPath = \'\', [string]$Prompt = \'\')',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$dlg.Description = $Prompt',
    '$dlg.ShowNewFolderButton = $true',
    '$res = $dlg.ShowDialog()',
    'if ($res -ne [System.Windows.Forms.DialogResult]::OK) {',
    '  [System.IO.File]::WriteAllText($OutPath, \'{"ok":true,"cancelled":true,"folder":"","paths":[]}\')',
    '} else {',
    '  $folder = $dlg.SelectedPath',
    '  $json = @{ ok = $true; cancelled = $false; folder = $folder; paths = @($folder) } | ConvertTo-Json -Compress',
    '  [System.IO.File]::WriteAllText($OutPath, $json)',
    '}',
    '',
  ].join('\n');

  function T(k, v) {
    try { return window.__amvLang && typeof window.__amvLang.t === 'function' ? window.__amvLang.t(k, v) : k; }
    catch (e) { return k; }
  }
  function isWin() {
    try {
      const pf = String(navigator.platform || '') + ' ' + String(navigator.userAgent || '');
      return /Win/i.test(pf);
    } catch (e) { return false; }
  }
  function joinPath(base, name) {
    const sep = isWin() ? '\\' : '/';
    return String(base || '').replace(/[/\\]+$/, '') + sep + String(name || '');
  }
  async function call(method, params) {
    try {
      const fb = window.fb2k;
      if (!fb || typeof fb.invoke !== 'function') return null;
      const r = await fb.invoke(method, params || {});
      if (r && r.success === false) return null;
      return r || null;
    } catch (e) { return null; }
  }
  async function callResult(method, params) {
    try {
      const fb = window.fb2k;
      if (!fb || typeof fb.invoke !== 'function') return { ok: false };
      const r = await fb.invoke(method, params || {});
      if (!r || r.success === false) return { ok: false, error: (r && r.error) || '' };
      return { ok: true, data: r };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function fmtGb(bytes) {
    const n = Number(bytes) / GB;
    if (!Number.isFinite(n)) return '0';
    return (Math.round(n * 10) / 10).toString();
  }
  function showErr(key) {
    const msg = key ? T(key) : '';
    if (errEl) {
      errEl.hidden = !msg;
      errEl.textContent = msg;
    }
    if (msg) toast(msg, true);
  }
  function toast(msg, err) {
    const box = document.getElementById('amvToast');
    const text = document.getElementById('toastMsg');
    if (!box || !text) return;
    text.textContent = msg;
    box.classList.toggle('err', !!err);
    box.classList.add('show');
    setTimeout(() => box.classList.remove('show'), 4200);
  }
  async function paint() {
    const api = window.__amvMusicCache;
    if (!api) return;
    try { if (api.ready) await api.ready(); } catch (e) {}
    if (pathEl) pathEl.value = String(api.root() || '');
    let used = 0;
    try { used = (await api.usage()).bytes || 0; } catch (e) { used = 0; }
    const limit = api.limitBytes();
    if (usageEl) usageEl.textContent = fmtGb(used) + ' / ' + fmtGb(limit) + ' GB';
    const chips = [
      ['musicCacheLimit5', 5],
      ['musicCacheLimit10', 10],
      ['musicCacheLimit20', 20],
    ];
    for (const [id, gb] of chips) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('on', Math.abs(limit - gb * GB) < 1);
    }
  }
  function openPanel() {
    panel.hidden = false;
    panel.classList.add('open');
    showErr('');
    paint().catch(() => {});
  }
  function closePanel() {
    panel.classList.remove('open');
    panel.hidden = true;
  }
  async function applyLimitGb(gb) {
    const api = window.__amvMusicCache;
    const v = await api.validateLimitGb(gb);
    if (!v || !v.ok) { showErr((v && v.errorKey) || 'cache.limitMin'); return false; }
    api.setLimitBytes(v.limitBytes);
    try { await api.evict(); } catch (e) {}
    showErr('');
    await paint();
    return true;
  }
  async function statusRoot() {
    if (isWin()) {
      const fi = await call('file.getInfo', { path: '%profile%' });
      const api = window.__amvMusicCache;
      const prof = api && typeof api.absPath === 'function' ? api.absPath(fi) : (typeof amvMusicAbsPath === 'function' ? amvMusicAbsPath(fi) : (fi && (fi.path || fi.absolutePath)));
      if (prof) return joinPath(prof, 'amv-downcode-status');
    }
    return '/tmp/amv-downcode-status';
  }
  async function readJson(path) {
    const r = await call('file.read', { path });
    if (!r || !r.content) return null;
    try { return JSON.parse(r.content); } catch (e) { return null; }
  }
  async function pickFolder() {
    const root = await statusRoot();
    const outPath = joinPath(root, 'amv-cache-pick.json');
    const prompt = T('cache.pickPrompt');
    try { await call('file.mkdir', { path: root }); } catch (e) {}
    try { await call('file.write', { path: outPath, content: '' }); } catch (e) {}
    let spawnParams;
    if (isWin()) {
      const scriptPath = joinPath(root, 'amv-cache-pick.ps1');
      await call('file.write', { path: scriptPath, content: PICK_PS1 });
      spawnParams = {
        executable: 'powershell.exe',
        args: ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath, '-OutPath', outPath, '-Prompt', prompt],
        waitForExitMs: 120000,
      };
    } else {
      const scriptPath = joinPath(root, 'amv-cache-pick.py');
      await call('file.write', { path: scriptPath, content: PICK_PY });
      spawnParams = {
        executable: '/usr/bin/python3',
        args: [scriptPath, outPath, prompt],
        waitForExitMs: 120000,
      };
    }
    const sr = await callResult('shell.spawn', spawnParams);
    let result = await readJson(outPath);
    if (!result && sr.ok) {
      const deadline = Date.now() + 125000;
      while (!result && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150));
        result = await readJson(outPath);
      }
    }
    return result;
  }
  async function chooseFolder() {
    showErr('');
    const result = await pickFolder();
    if (!result) { showErr('cache.pickFail'); return; }
    if (result.cancelled) return;
    const folder = String(result.folder || (result.paths && result.paths[0]) || '').replace(/[/\\]+$/, '');
    if (!folder) return;
    const api = window.__amvMusicCache;
    const moved = await api.moveRoot(folder);
    if (!moved || !moved.ok) { showErr((moved && moved.errorKey) || 'cache.moveFail'); await paint(); return; }
    await paint();
  }
  async function resetDefault() {
    const api = window.__amvMusicCache;
    const fi = await call('file.getInfo', { path: '%profile%' });
    const prof = (api && typeof api.absPath === 'function' ? api.absPath(fi) : (typeof amvMusicAbsPath === 'function' ? amvMusicAbsPath(fi) : (fi && (fi.path || fi.absolutePath)))) || '';
    const def = prof ? joinPath(joinPath(prof, 'cache'), 'amv-music-cache') : '';
    const cur = String(api.root() || '').replace(/\\/g, '/').replace(/\/+$/, '');
    const want = String(def || '').replace(/\\/g, '/').replace(/\/+$/, '');
    if (want && cur.toLowerCase() !== want.toLowerCase()) {
      const moved = await api.moveRoot(def);
      if (!moved || !moved.ok) { showErr((moved && moved.errorKey) || 'cache.moveFail'); await paint(); return; }
    }
    await applyLimitGb(10);
  }

  btn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (panel.classList.contains('open')) closePanel();
    else openPanel();
  });
  const closeBtn = document.getElementById('musicCacheClose');
  if (closeBtn) closeBtn.addEventListener('click', (ev) => { ev.preventDefault(); closePanel(); });
  panel.addEventListener('click', (ev) => ev.stopPropagation());
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && panel.classList.contains('open')) closePanel();
  });
  const pickBtn = document.getElementById('musicCachePick');
  if (pickBtn) pickBtn.addEventListener('click', () => { chooseFolder().catch(() => showErr('cache.pickFail')); });
  for (const [id, gb] of [['musicCacheLimit5', 5], ['musicCacheLimit10', 10], ['musicCacheLimit20', 20]]) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => { applyLimitGb(gb).catch(() => {}); });
  }
  const applyBtn = document.getElementById('musicCacheApply');
  if (applyBtn) applyBtn.addEventListener('click', () => {
    const n = Number(String(customEl && customEl.value || '').replace(',', '.'));
    applyLimitGb(n).catch(() => {});
  });
  const resetBtn = document.getElementById('musicCacheReset');
  if (resetBtn) resetBtn.addEventListener('click', () => { resetDefault().catch(() => showErr('cache.moveFail')); });
  document.addEventListener('amv-lang-change', () => { if (panel.classList.contains('open')) paint().catch(() => {}); });
})();
