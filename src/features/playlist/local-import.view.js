  // ======================= NB-100: local file/folder import picker =======================
  const AMV_LOCAL_WALK_PY = ''; // injected by scripts/build-skin.mjs from scripts/amv_local_walk.py
  const AMV_LOCAL_WIN_PS1 = String.raw`param(
  [string]$Mode = 'files',
  [string]$OutPath = '',
  [string]$Prompt = ''
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$audioExt = @('.flac','.wav','.wave','.mp3','.m4a','.aac','.ogg','.oga','.opus','.aif','.aiff','.aifc','.alac','.wma','.ape','.wv','.shn','.dsf','.dff','.dsd','.iso')
function Write-Result($obj) {
  $pathsJson = '[' + ((@($obj.paths) | Where-Object { $_ -ne $null } | ForEach-Object { ConvertTo-Json -InputObject ([string]$_) -Compress }) -join ',') + ']'
  if ($obj.ContainsKey('error')) {
    $json = '{"ok":false,"error":' + (ConvertTo-Json -InputObject ([string]$obj.error) -Compress) + '}'
  } elseif ($obj.cancelled) {
    $json = '{"ok":true,"cancelled":true,"paths":[]}'
  } else {
    $json = '{"ok":true,"paths":' + $pathsJson + '}'
  }
  $dir = Split-Path -Parent $OutPath
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [System.IO.File]::WriteAllText($OutPath, $json, (New-Object System.Text.UTF8Encoding($false)))
}
function Get-NaturalKey([string]$text) {
  $s = $text.ToLowerInvariant()
  return [regex]::Replace($s, '\d+', { param($m) $m.Value.PadLeft(16, '0') })
}
function Test-SkipDir([System.IO.DirectoryInfo]$d) {
  if ($d.Name.StartsWith('.')) { return $true }
  if (($d.Attributes -band [System.IO.FileAttributes]::Hidden) -ne 0) { return $true }
  if (($d.Attributes -band [System.IO.FileAttributes]::System) -ne 0) { return $true }
  return $false
}
function Collect-Audio([string]$root) {
  $rootFull = [System.IO.Path]::GetFullPath($root).TrimEnd([char[]]@('\','/'))
  $out = New-Object System.Collections.ArrayList
  $stack = New-Object System.Collections.Stack
  $stack.Push($rootFull)
  while ($stack.Count -gt 0) {
    $dir = [string]$stack.Pop()
    try { $di = New-Object System.IO.DirectoryInfo($dir) } catch { continue }
    foreach ($sub in $di.GetDirectories()) {
      if (Test-SkipDir $sub) { continue }
      $stack.Push($sub.FullName)
    }
    foreach ($f in $di.GetFiles()) {
      if ($f.Name.StartsWith('.') -or $f.Name.StartsWith('._')) { continue }
      if (($f.Attributes -band [System.IO.FileAttributes]::Hidden) -ne 0) { continue }
      if ($audioExt -notcontains $f.Extension.ToLowerInvariant()) { continue }
      $rel = $f.FullName.Substring($rootFull.Length).TrimStart([char[]]@('\','/'))
      [void]$out.Add([pscustomobject]@{ key = (Get-NaturalKey $rel); full = $f.FullName })
    }
  }
  return @($out | Sort-Object key | ForEach-Object { $_.full })
}
try {
  if ($Mode -eq 'folder') {
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = $Prompt
    $dlg.ShowNewFolderButton = $true
    $res = $dlg.ShowDialog()
    if ($res -ne [System.Windows.Forms.DialogResult]::OK) { Write-Result @{ ok = $true; cancelled = $true; paths = @() }; exit 0 }
    $files = @(Collect-Audio $dlg.SelectedPath)
    Write-Result @{ ok = $true; paths = $files }
  } else {
    $dlg = New-Object System.Windows.Forms.OpenFileDialog
    $dlg.Title = $Prompt
    $dlg.Multiselect = $true
    $dlg.CheckFileExists = $true
    $dlg.Filter = 'Audio files|*.flac;*.wav;*.wave;*.mp3;*.m4a;*.aac;*.ogg;*.oga;*.opus;*.aif;*.aiff;*.aifc;*.alac;*.wma;*.ape;*.wv;*.shn;*.dsf;*.dff;*.dsd;*.iso|All files|*.*'
    $res = $dlg.ShowDialog()
    if ($res -ne [System.Windows.Forms.DialogResult]::OK) { Write-Result @{ ok = $true; cancelled = $true; paths = @() }; exit 0 }
    $files = @($dlg.FileNames)
    Write-Result @{ ok = $true; paths = $files }
  }
} catch {
  $err = $_.Exception.Message
  try { Write-Result @{ ok = $false; error = $err } } catch {}
  exit 1
}`;
  const plLocalBtn = document.getElementById('plAddLocalBtn');
  const plLocalMenu = document.getElementById('plAddLocalMenu');
  const plLocalWrap = document.getElementById('plAddLocalWrap');
  let plLocalOpen = false;
  let plLocalBusy = false;

  function plLocalIsWin() {
    try { if (typeof amvIsWindowsPlatform === 'function') return !!amvIsWindowsPlatform(); } catch (e) {}
    try {
      const pf = String(navigator.platform || '') + ' ' + String(navigator.userAgent || '');
      if (/Win/i.test(pf)) return true;
      const cls = (document.documentElement && document.documentElement.className) || '';
      return /(^|\s)platform-windows(\s|$)/.test(cls);
    } catch (e) { return false; }
  }
  function plLocalJoin(base, name) {
    try {
      if (typeof amvJoinPath === 'function') return amvJoinPath(base, name);
    } catch (e) {}
    const sep = plLocalIsWin() ? '\\' : '/';
    return String(base || '').replace(/[/\\]+$/, '') + sep + String(name || '');
  }
  async function plLocalStatusRoot() {
    try {
      if (typeof amvWinResolveTempStatusRoot === 'function') {
        const r = await amvWinResolveTempStatusRoot();
        if (r) return r;
      }
    } catch (e) {}
    try { if (typeof amvDcStatusRoot === 'function') return amvDcStatusRoot(); } catch (e) {}
    return plLocalIsWin() ? '%profile%\\amv-downcode-status' : '/tmp/amv-downcode-status';
  }
  function plLocalFold(s) {
    let t = String(s == null ? '' : s).trim().toLowerCase();
    try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return t.replace(/đ/g, 'd');
  }
  const PL_LOCAL_INTERNAL_NAMES = [
    'archive.org', 'danh sach archive.org', 'downcode — dang phat', 'downcode - dang phat',
    'danh sach downcode', 'now playing', 'yeu thich', 'favorites', 'tat ca',
  ];
  function plLocalIsInternalName(name) {
    const n = plLocalFold(name);
    if (!n) return true;
    return PL_LOCAL_INTERNAL_NAMES.indexOf(n) >= 0;
  }
  function plLocalNormKey(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (/^file:\/\//i.test(s)) {
      try { s = decodeURIComponent(s.replace(/^file:\/\//i, '')); } catch (e) { s = s.replace(/^file:\/\//i, ''); }
    }
    try { if (typeof bufNormPath === 'function') s = bufNormPath(s); } catch (e) {}
    s = s.replace(/\\/g, '/').replace(/\/+$/, '');
    if (plLocalIsWin()) s = s.toLowerCase();
    return s.replace(/^\/private\/tmp\//, '/tmp/');
  }
  function plLocalNormalizePaths(raw) {
    const out = [];
    const seen = new Set();
    const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : []);
    for (const item of arr) {
      if (typeof item !== 'string') continue;
      let p = item.replace(/\r?\n$/, '').trim();
      if (!p) continue;
      if (/^file:\/\//i.test(p)) {
        try { p = decodeURIComponent(p.replace(/^file:\/\//i, '')); } catch (e) { p = p.replace(/^file:\/\//i, ''); }
      }
      if (p.indexOf('\0') >= 0) continue;
      const key = plLocalNormKey(p);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    return out;
  }
  async function plLocalTargetPlaylist() {
    try {
      if (typeof favMode === 'undefined' || !favMode) {
        if (typeof pl !== 'undefined' && pl && !pl.allMode && pl.guid && !plLocalIsInternalName(pl.name)) {
          return { guid: String(pl.guid), name: String(pl.name || 'Playlist') };
        }
      }
    } catch (e) {}
    let lists = [];
    let allOk = false;
    try {
      const all = await call('playlist.getAll');
      if (all && Array.isArray(all.playlists)) { lists = all.playlists; allOk = true; }
    } catch (e) {}
    if (!allOk) {
      try { if (typeof pl !== 'undefined' && pl && Array.isArray(pl.lists)) lists = pl.lists; } catch (e) {}
    }
    const usable = lists.filter((x) => x && x.guid);
    const def = usable.find((x) => String(x.name || '').trim().toLowerCase() === 'default playlist');
    if (def) return { guid: String(def.guid), name: String(def.name || 'Default Playlist') };
    const first = usable.find((x) => !plLocalIsInternalName(x.name) && !x.isLocked && !x.isAutoplaylist);
    if (first) return { guid: String(first.guid), name: String(first.name || 'Playlist') };
    try {
      const res = await callResult('playlist.create', { name: 'Default Playlist' });
      if (res && res.ok) {
        let guid = typeof plExtractGuid === 'function' ? plExtractGuid(res.data) : ((res.data && res.data.guid) || '');
        if (!guid && typeof plFindCreatedGuid === 'function') guid = await plFindCreatedGuid('Default Playlist', '');
        if (guid) return { guid: String(guid), name: 'Default Playlist' };
      }
    } catch (e) {}
    return null;
  }
  async function plLocalExistingKeys(guid) {
    const set = new Set();
    let start = 0;
    for (let guard = 0; guard < 200; guard++) {
      const r = await call('playlist.getTracks', {
        playlistGuid: guid, start, count: 500,
        fields: ['path', 'absolutePath', 'subsong'],
      });
      if (!r || !Array.isArray(r.tracks) || !r.tracks.length) break;
      for (const t of r.tracks) {
        if (!t) continue;
        if (t.path) { const k = plLocalNormKey(t.path); if (k) set.add(k); }
        if (t.absolutePath) { const k = plLocalNormKey(t.absolutePath); if (k) set.add(k); }
      }
      start += r.tracks.length;
      if (r.tracks.length < 500 || (typeof r.total === 'number' && start >= r.total)) break;
    }
    return set;
  }
  async function plLocalImportPaths(rawPaths) {
    const paths = plLocalNormalizePaths(rawPaths);
    if (!paths.length) return;
    const target = await plLocalTargetPlaylist();
    if (!target || !target.guid) {
      showToast(T('localImport.noPlaylist'), { err: true, ms: 3200 });
      return;
    }
    const seen = await plLocalExistingKeys(target.guid);
    const fresh = [];
    for (const p of paths) {
      const key = plLocalNormKey(p);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      fresh.push(p);
    }
    if (!fresh.length) {
      showToast(T('localImport.already', { name: target.name }), { ms: 2600 });
      return;
    }
    let added = 0;
    let errored = false;
    const CHUNK = 500;
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const chunk = fresh.slice(i, i + CHUNK);
      const res = await callResult('playlist.addPaths', { playlistGuid: target.guid, paths: chunk });
      if (!res || !res.ok) {
        showToast(T('localImport.addError', { err: String((res && res.error) || '') }), { err: true, ms: 3600 });
        errored = true;
        break;
      }
      const d = res.data;
      added += d && typeof d.addedCount === 'number' ? d.addedCount : chunk.length;
    }
    if (!errored) {
      if (added > 0) showToast(T('localImport.added', { n: added, name: target.name }), { ms: 2600 });
      else showToast(T('localImport.already', { name: target.name }), { ms: 2600 });
    }
    try { if (typeof refreshPlaylistList === 'function') await refreshPlaylistList(); } catch (e) {}
    try { if (window.__amvShell && typeof window.__amvShell.refreshPlaylists === 'function') window.__amvShell.refreshPlaylists(); } catch (e) {}
    try {
      const inFav = (typeof favMode !== 'undefined' && favMode);
      if (!inFav && typeof loadPlaylistRows === 'function') await loadPlaylistRows();
    } catch (e) {}
    try {
      if (window.__amvLibraryBrowse) {
        if (typeof window.__amvLibraryBrowse.markDirty === 'function') window.__amvLibraryBrowse.markDirty();
        if (typeof window.__amvLibraryBrowse.refresh === 'function') window.__amvLibraryBrowse.refresh();
      }
    } catch (e) {}
  }
  async function plLocalReadResult(outPath) {
    let text = '';
    try { if (typeof amvReadFileText === 'function') text = await amvReadFileText(outPath); } catch (e) { text = ''; }
    if (!text) return null;
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === 'object') return obj;
    } catch (e) {}
    return null;
  }
  async function plLocalPollResult(outPath, sr, timeoutMs) {
    const first = await plLocalReadResult(outPath);
    if (first) return first;
    if (!sr || !sr.ok) return null;
    const d = sr.data;
    const rawExit = d && d.exitCode;
    const exitCode = typeof rawExit === 'number' ? rawExit : parseInt(String(rawExit), 10);
    if (Number.isFinite(exitCode) && exitCode !== 0) return null;
    const deadline = Date.now() + (typeof timeoutMs === 'number' ? timeoutMs : 125000);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
      const r = await plLocalReadResult(outPath);
      if (r) return r;
    }
    return null;
  }
  async function plLocalRunDialog(mode) {
    if (plLocalBusy) return;
    plLocalBusy = true;
    if (plLocalBtn) { plLocalBtn.classList.add('busy'); plLocalBtn.disabled = true; }
    try {
      const win = plLocalIsWin();
      const root = await plLocalStatusRoot();
      if (win && (!root || /%[A-Za-z_]+%/.test(String(root)))) {
        const detail = typeof amvWinStatusRootDiagText === 'function'
          ? amvWinStatusRootDiagText(root)
          : String(root || '');
        showToast(T('localImport.error', { err: detail }), { err: true, ms: 5200 });
        return;
      }
      const outPath = plLocalJoin(root, 'amv-local-pick.json');
      const prompt = T(mode === 'folder' ? 'localImport.folderPrompt' : 'localImport.filesPrompt');
      try { await call('file.mkdir', { path: root }); } catch (e) {}
      try { await call('file.delete', { path: outPath }); } catch (e) {}
      try { await call('file.write', { path: outPath, content: '' }); } catch (e) {}
      let spawnParams;
      if (win) {
        const scriptPath = plLocalJoin(root, 'amv-local-pick.ps1');
        await call('file.write', { path: scriptPath, content: AMV_LOCAL_WIN_PS1 });
        spawnParams = {
          executable: 'powershell.exe',
          args: ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath, '-Mode', mode, '-OutPath', outPath, '-Prompt', prompt],
          waitForExitMs: 120000,
        };
      } else {
        const scriptPath = plLocalJoin(root, 'amv-local-walk.py');
        await call('file.write', { path: scriptPath, content: AMV_LOCAL_WALK_PY });
        spawnParams = {
          executable: '/usr/bin/python3',
          args: [scriptPath, mode === 'folder' ? 'pick-folder' : 'pick-files', outPath, prompt],
          waitForExitMs: 120000,
        };
      }
      const sr = await callResult('shell.spawn', spawnParams);
      const result = await plLocalPollResult(outPath, sr, 125000);
      if (!result) {
        const err = String((sr && sr.error) || '');
        showToast(T('localImport.error', { err: err }), { err: true, ms: 4200 });
        return;
      }
      if (result.cancelled) return;
      if (result.ok === false || result.error) {
        showToast(T('localImport.error', { err: String(result.error || (sr && sr.error) || '') }), { err: true, ms: 4200 });
        return;
      }
      const paths = plLocalNormalizePaths(result.paths);
      if (!paths.length) {
        showToast(T(mode === 'folder' ? 'localImport.noAudio' : 'localImport.noFiles'), { ms: 3200 });
        return;
      }
      await plLocalImportPaths(paths);
    } catch (e) {
      console.error(e);
      showToast(T('localImport.addFail'), { err: true, ms: 3600 });
    } finally {
      plLocalBusy = false;
      if (plLocalBtn) { plLocalBtn.classList.remove('busy'); plLocalBtn.disabled = false; }
    }
  }
  function plLocalCloseMenu(focusBtn) {
    if (!plLocalOpen) return;
    plLocalOpen = false;
    if (plLocalMenu) {
      plLocalMenu.classList.remove('open');
      plLocalMenu.setAttribute('aria-hidden', 'true');
    }
    if (plLocalBtn) {
      plLocalBtn.setAttribute('aria-expanded', 'false');
      if (focusBtn) { try { plLocalBtn.focus(); } catch (e) {} }
    }
  }
  function plLocalOpenMenu() {
    if (plLocalOpen || !plLocalMenu) return;
    plLocalOpen = true;
    plLocalMenu.classList.add('open');
    plLocalMenu.setAttribute('aria-hidden', 'false');
    if (plLocalBtn) plLocalBtn.setAttribute('aria-expanded', 'true');
  }
  if (plLocalBtn && plLocalMenu && plLocalWrap) {
    plLocalBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (plLocalBusy) return;
      if (plLocalOpen) plLocalCloseMenu();
      else plLocalOpenMenu();
    });
    plLocalMenu.addEventListener('click', (ev) => { ev.stopPropagation(); });
    for (const item of plLocalMenu.querySelectorAll('[data-local-import]')) {
      item.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (plLocalBusy) return;
        const mode = item.getAttribute('data-local-import') === 'folder' ? 'folder' : 'files';
        plLocalCloseMenu();
        plLocalRunDialog(mode).catch((e) => {
          console.error(e);
          showToast(T('localImport.addFail'), { err: true, ms: 3600 });
        });
      });
    }
    document.addEventListener('pointerdown', (ev) => {
      if (!plLocalOpen) return;
      if (plLocalWrap.contains(ev.target) || plLocalBtn.contains(ev.target)) return;
      plLocalCloseMenu();
    }, true);
    document.addEventListener('click', (ev) => {
      if (!plLocalOpen) return;
      if (plLocalWrap.contains(ev.target)) return;
      plLocalCloseMenu();
    }, true);
    document.addEventListener('keydown', (ev) => {
      if (!plLocalOpen) return;
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault();
        ev.stopPropagation();
        plLocalCloseMenu(true);
      }
    }, true);
  }
  window.__amvLocalImport = {
    importPaths: plLocalImportPaths,
    runDialog: plLocalRunDialog,
    normalizePaths: plLocalNormalizePaths,
    resolveTarget: plLocalTargetPlaylist,
  };
