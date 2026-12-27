  // ======================= AMV platform helpers (Python 3 / paths) =======================
  function amvIsWindowsPlatform() {
    try {
      if (typeof amvIsWindows === 'function') return amvIsWindows();
      const pf = String(navigator.platform || '') + ' ' + String(navigator.userAgent || '');
      if (/Win/i.test(pf)) return true;
      const cls = (document.documentElement && document.documentElement.className) || '';
      return /(^|\s)platform-windows(\s|$)/.test(cls);
    } catch (e) { return false; }
  }
  function amvPathSep() { return amvIsWindowsPlatform() ? '\\' : '/'; }
  function amvJoinPath(base, ...parts) {
    let p = String(base || '');
    const sep = amvPathSep();
    for (const part of parts) {
      const s = String(part || '').replace(/[/\\]+/g, sep);
      p = p ? (p.replace(/[/\\]+$/, '') + sep + s.replace(/^[/\\]+/, '')) : s;
    }
    return p;
  }
  let _amvWinStatusRoot = null;
  let _amvWinBootstrapPyExe = null;
  let _amvWinPubState = 'none';
  let _amvWinLocState = 'none';
  let _amvWinPsState = 'none';
  function amvDcCacheRoot() {
    try { if (typeof amvMusicDcDir === 'function') return amvMusicDcDir(); } catch (e) {}
    if (!amvIsWindowsPlatform()) return '/tmp/amv-downcode-cache';
    if (_amvWinStatusRoot) {
      return amvJoinPath(String(_amvWinStatusRoot).replace(/[\\/]amv-downcode-status$/i, ''), 'amv-downcode-cache');
    }
    return '%profile%\\amv-downcode-cache';
  }
  function amvDcStatusRoot() {
    if (!amvIsWindowsPlatform()) return '/tmp/amv-downcode-status';
    if (_amvWinStatusRoot) return _amvWinStatusRoot;
    return '%profile%\\amv-downcode-status';
  }
  function amvWinIsPublicPath(p) {
    return /(?:^|[\\/])Users[\\/]Public(?:[\\/]|$)/i.test(String(p || ''));
  }
  function amvWinProfileDirFromLocation() {
    let href = '';
    try {
      if (typeof window !== 'undefined' && window && window.location) href = String(window.location.href || '');
      else if (typeof location !== 'undefined' && location) href = String(location.href || '');
    } catch (e) {}
    if (!/^file:\/\/\//i.test(href)) return '';
    let locPath = href;
    try { locPath = decodeURI(href); } catch (e) {}
    locPath = locPath.replace(/^file:\/\/\//i, '').replace(/\//g, '\\');
    const marker = '\\webview-ui\\AppleMusicVinyl\\index.html';
    const idx = locPath.toLowerCase().lastIndexOf(marker.toLowerCase());
    if (idx < 0) return '';
    return locPath.slice(0, idx).replace(/\\(foo_ui_panels-skins|foo_ui_panels|AppleMusicCD)$/i, '');
  }
  async function amvResolveBundledPythonExe() {
    const profiles = [];
    const add = (p) => {
      const s = String(p || '').replace(/[\\/]+$/, '');
      if (!s || /%/.test(s) || !/^[A-Za-z]:[\\/]/.test(s) || amvWinIsPublicPath(s)) return;
      if (!profiles.some((x) => x.toLowerCase() === s.toLowerCase())) profiles.push(s);
    };
    add(amvWinProfileDirFromLocation());
    if (_amvWinStatusRoot) add(String(_amvWinStatusRoot).replace(/[\\/]amv-downcode-status$/i, ''));
    for (const profile of profiles) {
      const exe = amvJoinPath(profile, 'amv-python', 'python.exe');
      try {
        const fi = await call('file.getInfo', { path: exe });
        if (fi && fi.exists && fi.isFile !== false) return exe;
      } catch (e) {}
    }
    try {
      const fi = await call('file.getInfo', { path: amvJoinPath('%profile%', 'amv-python', 'python.exe') });
      if (fi && fi.exists && fi.isFile !== false && profiles.length) {
        return amvJoinPath(profiles[0], 'amv-python', 'python.exe');
      }
    } catch (e) {}
    return '';
  }
  function amvWinSetStatusRootFromPath(absPath) {
    const p = String(absPath || '').trim();
    if (!p || /%[A-Za-z_]+%/.test(p)) return;
    const norm = p.replace(/[/\\]+$/, '');
    if (/[\\/]amv-downcode-status$/i.test(norm) && /^[A-Za-z]:[\\/]/.test(norm)) _amvWinStatusRoot = norm;
  }
  let _amvPy3Diag = null;
  let _amvWinDirDiag = null;
  function amvDiagTrunc(s, max) {
    const t = String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    const n = max > 0 ? max : 64;
    if (t.length <= n) return t;
    return t.slice(0, Math.max(0, n - 1)) + '\u2026';
  }
  function amvDiagSafePath(p) {
    const s = amvDiagTrunc(p, 96);
    if (!s || /%[A-Za-z_]+%/.test(s)) return s || '?';
    return s.replace(/^([A-Za-z]:\\Users\\)[^\\]+/i, '$1*');
  }
  function amvSpawnErrLabel(sr) {
    if (!sr) return '?';
    const d = sr.data || sr;
    const raw = sr.error ?? sr.code ?? d.error ?? d.stderr ?? d.message ?? '';
    if (raw !== '' && raw != null) return amvDiagTrunc(raw, 28);
    if (d.exitCode != null) return 'exit' + d.exitCode;
    return sr.ok === false || sr.success === false ? 'fail' : '-';
  }
  function amvSpawnOk(sr) {
    if (!sr) return false;
    if (sr.ok === false || sr.success === false) return false;
    return true;
  }
  function amvBuildPy3Diag(parts) {
    const line = parts.filter(Boolean).join(' ');
    _amvPy3Diag = line.length > 360 ? line.slice(0, 359) + '\u2026' : line;
  }
  function amvProfileDiagFromGetInfo(fi) {
    if (!fi || typeof fi !== 'object') return 'prof=?';
    const keys = Object.keys(fi).slice(0, 8).join(',');
    const profPath = fi.path || fi.absolutePath || fi.fullPath || fi.realPath || fi.nativePath || '';
    return 'prof=' + amvDiagSafePath(profPath) + ' keys=' + amvDiagTrunc(keys, 40);
  }
  const AMV_WIN_PROBE_PY = [
    'import os, sys',
    'if sys.version_info[0] != 3:',
    '    raise SystemExit(8)',
    "e = sys.executable or ''",
    "if 'WindowsApps' in e.replace('/', '\\\\'):",
    '    raise SystemExit(9)',
    'd = os.path.dirname(os.path.abspath(__file__))',
    "open(os.path.join(d, 'amv-py-probe.out'), 'w', encoding='utf-8').write(e + '\\n' + d)",
    'print(e)',
    '',
  ].join('\n');
  function amvWinProbeFindCmdText() {
    return [
      '@echo off',
      'setlocal',
      'set "P=%~dp0amv-py-probe.py"',
      'set "O=%~dp0amv-py-probe.out"',
      'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      'py -3 -S "%P%" >nul 2>nul',
      'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      'python -S "%P%" >nul 2>nul',
      'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      'python3 -S "%P%" >nul 2>nul',
      'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      'call :scan "%LOCALAPPDATA%\\Programs\\Python"',
      'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      'call :scan "%ProgramFiles%"',
      'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      'call :scan "C:"',
      'exit /b 0',
      ':scan',
      'if "%~1"=="" exit /b 0',
      'for /f "delims=" %%D in (\'dir /b /ad /o-n "%~1\\Python3*" 2^>nul\') do (',
      '  if exist "%~1\\%%D\\python.exe" (',
      '    "%~1\\%%D\\python.exe" -S "%P%" >nul 2>nul',
      '    if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
      '  )',
      ')',
      'exit /b 0',
      '',
    ].join('\r\n');
  }
  function amvWinResolveDirCmdText() {
    return [
      '@echo off',
      '> "%~dp0amv-dir.out" echo %~dp0',
      '',
    ].join('\r\n');
  }
  function amvUtf16LeBase64(str) {
    const s = String(str ?? '');
    let bin = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      bin += String.fromCharCode(c & 0xff, (c >> 8) & 0xff);
    }
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(bin, 'binary').toString('base64');
    return '';
  }
  function amvWinEncodedFindScript(token) {
    const t = String(token || '').replace(/'/g, "''");
    return [
      "$ErrorActionPreference='SilentlyContinue'",
      "$t='" + t + "'",
      '$d=@()',
      "try{Get-Process foobar2000 -ErrorAction SilentlyContinue|ForEach-Object{$q=$_.Path;if($q){$e=Split-Path -Parent $q;if($e){$d+=$e;$d+=(Join-Path $e 'profile')}}}}catch{}",
      "if($env:APPDATA){$d+=(Join-Path $env:APPDATA 'foobar2000-v2');$d+=(Join-Path $env:APPDATA 'foobar2000')}",
      "if($env:LOCALAPPDATA){$d+=(Join-Path $env:LOCALAPPDATA 'foobar2000-v2')}",
      "if($PWD){$d+=$PWD.Path;$d+=(Join-Path $PWD.Path 'profile')}",
      "$fd=''",
      "foreach($x in $d){if(-not $x){continue};$s=Join-Path $x 'amv-downcode-status';$m=Join-Path $s 'amv-findme.tmp';if(Test-Path -LiteralPath $m){try{$v=[System.IO.File]::ReadAllText($m);if($v.Trim() -eq $t){$fd=$s;break}}catch{}}}",
      'if($fd){',
      "  [System.IO.File]::WriteAllText((Join-Path $fd 'amv-dir.out'),$fd,(New-Object System.Text.UTF8Encoding($false)))",
      "  $po=Join-Path $fd 'amv-py-probe.out'",
      "  $probe=Join-Path $fd 'amv-py-probe.py'",
      '  $c=@()',
      "  foreach($n in @('python','python3')){$g=Get-Command $n -ErrorAction SilentlyContinue;if($g){$sp=$g.Source;if(-not $sp){$sp=$g.Path};if($sp){$c+=$sp}}}",
      "  foreach($r in @((Join-Path $env:LOCALAPPDATA 'Programs\\Python'),$env:ProgramFiles,'C:\\')){if(-not $r){continue};Get-ChildItem -LiteralPath $r -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue|Sort-Object Name -Descending|ForEach-Object{$e=Join-Path $_.FullName 'python.exe';if(Test-Path -LiteralPath $e){$c+=$e}}}",
      "  foreach($k in @('HKCU:\\Software\\Python\\PythonCore\\*\\InstallPath','HKCU:\\Software\\Wow6432Node\\Python\\PythonCore\\*\\InstallPath','HKLM:\\Software\\Python\\PythonCore\\*\\InstallPath','HKLM:\\Software\\Wow6432Node\\Python\\PythonCore\\*\\InstallPath')){Get-Item -Path $k -ErrorAction SilentlyContinue|Sort-Object PSChildName -Descending|ForEach-Object{try{$v=(Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction Stop).'(default)';if($v){$v=$v.TrimEnd([char]'\\');$e=Join-Path $v 'python.exe';if(Test-Path -LiteralPath $e){$c+=$e}}}catch{}}}",
      '  $ok=$false',
      '  if(Test-Path -LiteralPath $probe){',
      '    $py=Get-Command py -ErrorAction SilentlyContinue',
      '    $pys=$null',
      '    if($py){$pys=$py.Source;if(-not $pys){$pys=$py.Path}}',
      "    if($pys -and ($pys -notmatch 'WindowsApps')){",
      '      Remove-Item -LiteralPath $po -Force -ErrorAction SilentlyContinue',
      '      & $pys -3 -S $probe 2>$null|Out-Null',
      '      if((Test-Path -LiteralPath $po) -and ((Get-Item -LiteralPath $po).Length -gt 0)){$ok=$true}',
      '    }',
      '    if(-not $ok){',
      '      foreach($e in $c){',
      "        if(-not $e -or ($e -match 'WindowsApps')){continue}",
      '        if(-not (Test-Path -LiteralPath $e)){continue}',
      '        Remove-Item -LiteralPath $po -Force -ErrorAction SilentlyContinue',
      '        & $e -S $probe 2>$null|Out-Null',
      '        if((Test-Path -LiteralPath $po) -and ((Get-Item -LiteralPath $po).Length -gt 0)){$ok=$true;break}',
      '      }',
      '    }',
      '  }',
      '}',
      '',
    ].join('\r\n');
  }
  function amvWinProbeBootstrapCommand() {
    const dirs = [
      '%APPDATA%\\foobar2000-v2\\amv-downcode-status',
      '%APPDATA%\\foobar2000\\amv-downcode-status',
      '%LOCALAPPDATA%\\foobar2000-v2\\amv-downcode-status',
      '%CD%\\profile\\amv-downcode-status',
      '%CD%\\amv-downcode-status',
    ];
    const parts = [];
    const earlierDirOuts = [];
    const earlierProbeOuts = [];
    for (const dir of dirs) {
      const resolveCmd = dir + '\\amv-resolve-dir.cmd';
      const dirOut = dir + '\\amv-dir.out';
      const cmdFile = dir + '\\amv-py-find.cmd';
      const outFile = dir + '\\amv-py-probe.out';
      const dirGuards = earlierDirOuts.map((o) => 'if not exist "' + o + '"').join(' ');
      parts.push((dirGuards ? dirGuards + ' ' : '') + 'if exist "' + resolveCmd + '" call "' + resolveCmd + '"');
      const probeGuards = earlierProbeOuts.map((o) => 'if not exist "' + o + '"').join(' ');
      parts.push((probeGuards ? probeGuards + ' ' : '') + 'if exist "' + cmdFile + '" call "' + cmdFile + '"');
      earlierDirOuts.push(dirOut);
      earlierProbeOuts.push(outFile);
    }
    return parts.join(' & ');
  }
  async function amvWinPrepareProbeBootstrap() {
    const dir = amvJoinPath('%profile%', 'amv-downcode-status');
    const probePy = amvJoinPath(dir, 'amv-py-probe.py');
    const findCmd = amvJoinPath(dir, 'amv-py-find.cmd');
    const probeOut = amvJoinPath(dir, 'amv-py-probe.out');
    const resolveDirCmd = amvJoinPath(dir, 'amv-resolve-dir.cmd');
    const dirOut = amvJoinPath(dir, 'amv-dir.out');
    try { await call('file.mkdir', { path: dir }); } catch (e) {}
    try { await call('file.write', { path: probePy, content: AMV_WIN_PROBE_PY }); } catch (e) {}
    try { await call('file.write', { path: findCmd, content: amvWinProbeFindCmdText() }); } catch (e) {}
    try { await call('file.write', { path: probeOut, content: '' }); } catch (e) {}
    try { await call('file.write', { path: resolveDirCmd, content: amvWinResolveDirCmdText() }); } catch (e) {}
    try { await call('file.write', { path: dirOut, content: '' }); } catch (e) {}
    return { dir, probePy, findCmd, probeOut, resolveDirCmd, dirOut };
  }
  function amvWinStatusRootDiagText(root) {
    const detail = _amvWinDirDiag || _amvPy3Diag || '';
    return 'root=' + String(root || '?') + (detail ? ' [' + detail + ']' : '');
  }
  async function amvWinResolveTempStatusRoot(pyDiag) {
    if (!amvIsWindowsPlatform()) return amvDcStatusRoot();
    const diag = Array.isArray(pyDiag) ? pyDiag : null;
    if (_amvWinStatusRoot) {
      if (diag && _amvWinDirDiag) diag.push(_amvWinDirDiag);
      return _amvWinStatusRoot;
    }
    const localDiag = [];
    const pushDiag = (s) => {
      if (!s) return;
      if (diag) diag.push(s);
      localDiag.push(s);
    };
    _amvWinBootstrapPyExe = null;
    _amvWinPubState = 'fail';
    _amvWinLocState = 'none';
    _amvWinPsState = 'none';
    // Priority 1: C:\Users\Public\amv-downcode-status (absolute, no spaces, writable by every Windows user).
    try {
      const pubRoot = 'C:\\Users\\Public\\amv-downcode-status';
      const marker = amvJoinPath(pubRoot, 'amv-rw-test.txt');
      await call('file.mkdir', { path: pubRoot });
      await call('file.write', { path: marker, content: 'ok' });
      const check = await amvReadFileText(marker);
      if (check === 'ok') {
        _amvWinStatusRoot = pubRoot;
        _amvWinPubState = 'ok';
        pushDiag('pub=ok loc=none');
        _amvWinDirDiag = localDiag.join(' ');
        return _amvWinStatusRoot;
      }
    } catch (e) {}
    _amvWinPubState = 'fail';
    // Priority 2: derive install base from file:///.../webview-ui/... location.
    let href = '';
    try {
      if (typeof window !== 'undefined' && window && window.location) href = String(window.location.href || '');
      else if (typeof location !== 'undefined' && location) href = String(location.href || '');
    } catch (e) {}
    if (/^file:\/\/\//i.test(href)) {
      _amvWinLocState = 'fail';
      let locPath = href;
      try { locPath = decodeURI(href); } catch (e) {}
      locPath = locPath.replace(/^file:\/\/\//i, '').replace(/\//g, '\\');
      const lm = locPath.match(/^([A-Za-z]:\\.+?)\\webview-ui\\/i);
      if (lm) {
        const locRoot = amvJoinPath(lm[1], 'amv-downcode-status');
        const marker = amvJoinPath(locRoot, 'amv-rw-test.txt');
        try {
          await call('file.mkdir', { path: locRoot });
          await call('file.write', { path: marker, content: 'ok' });
          const check = await amvReadFileText(marker);
          if (check === 'ok') {
            _amvWinStatusRoot = locRoot;
            _amvWinLocState = 'ok';
            pushDiag('pub=fail loc=ok');
            _amvWinDirDiag = localDiag.join(' ');
            return _amvWinStatusRoot;
          }
        } catch (e) {}
      }
    }
    // Priority 3: PowerShell -EncodedCommand bootstrap (UTF-16LE Base64, no quotes/spaces, profile-only file.*).
    _amvWinPsState = 'fail';
    let psCode = '-';
    try {
      const psDir = amvJoinPath('%profile%', 'amv-downcode-status');
      const token = 'amv-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
      const marker = amvJoinPath(psDir, 'amv-findme.tmp');
      const dirOut = amvJoinPath(psDir, 'amv-dir.out');
      const probePy = amvJoinPath(psDir, 'amv-py-probe.py');
      const probeOut = amvJoinPath(psDir, 'amv-py-probe.out');
      try { await call('file.mkdir', { path: psDir }); } catch (e) {}
      try { await call('file.write', { path: marker, content: token }); } catch (e) {}
      try { await call('file.write', { path: dirOut, content: '' }); } catch (e) {}
      try { await call('file.write', { path: probePy, content: AMV_WIN_PROBE_PY }); } catch (e) {}
      try { await call('file.write', { path: probeOut, content: '' }); } catch (e) {}
      const psScript = amvWinEncodedFindScript(token);
      const psB64 = amvUtf16LeBase64(psScript);
      const psr = await callResult('shell.spawn', {
        executable: 'powershell.exe',
        args: ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', psB64],
        waitForExitMs: 15000,
      });
      psCode = amvSpawnErrLabel(psr);
      const dirText = String(await amvReadFileText(dirOut) || '').trim().replace(/[/\\]+$/, '');
      let psRootSet = false;
      if (dirText && !/%[A-Za-z_]+%/.test(dirText)) {
        amvWinSetStatusRootFromPath(dirText);
        psRootSet = !!_amvWinStatusRoot;
      }
      if (psRootSet) {
        _amvWinPsState = 'ok';
        // Read via %profile% (same folder) in case file.read rejects absolute paths outside the sandbox.
        let outText = await amvReadFileText(probeOut);
        if (!outText) outText = await amvReadFileText(amvJoinPath(_amvWinStatusRoot, 'amv-py-probe.out'));
        const lines = String(outText || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
        const exe = amvPickPythonExeLine(lines[0] || '');
        if (exe && /\.exe$/i.test(exe) && !amvIsWindowsAppsPath(exe)) _amvWinBootstrapPyExe = exe;
      }
    } catch (e) {
      psCode = amvDiagTrunc(e && e.message, 20);
    }
    pushDiag('pub=fail loc=' + _amvWinLocState + ' ps=' + _amvWinPsState + ' code=' + psCode);
    if (_amvWinPsState === 'ok' && _amvWinStatusRoot) {
      _amvWinDirDiag = localDiag.join(' ');
      return _amvWinStatusRoot;
    }
    // Priority 4: %profile% + cmd.exe bootstrap (final fallback).
    try {
      const boot = await amvWinPrepareProbeBootstrap();
      const sr = await callResult('shell.spawn', {
        executable: 'cmd.exe',
        args: ['/c', amvWinProbeBootstrapCommand()],
        waitForExitMs: 20000,
      });
      const spawnOk = amvSpawnOk(sr);
      const d = sr && (sr.data || sr);
      const exitCode = d && d.exitCode != null ? d.exitCode : '-';
      const dirText = String(await amvReadFileText(boot.dirOut) || '').trim().replace(/[/\\]+$/, '');
      let dirRootSet = false;
      if (dirText && !/%[A-Za-z_]+%/.test(dirText)) {
        amvWinSetStatusRootFromPath(dirText);
        dirRootSet = !!_amvWinStatusRoot;
      }
      const outText = await amvReadFileText(boot.probeOut);
      const lines = String(outText || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
      const exe = amvPickPythonExeLine(lines[0] || '');
      const realDir = lines[1] || '';
      if (!_amvWinStatusRoot && realDir) amvWinSetStatusRootFromPath(realDir);
      const rootSet = !!_amvWinStatusRoot;
      if (rootSet && exe && /\.exe$/i.test(exe)) _amvWinBootstrapPyExe = exe;
      pushDiag(
        'boot=' + (spawnOk ? 'ok1' : 'ok0')
          + ' code=' + amvSpawnErrLabel(sr)
          + ' exit=' + exitCode
          + ' file=' + (outText ? 1 : 0)
          + ' bytes=' + String(outText || '').length
          + ' dir=' + (dirRootSet ? 1 : 0)
          + ' root=' + (rootSet ? 1 : 0),
      );
      if (rootSet) {
        _amvWinDirDiag = localDiag.join(' ');
        return _amvWinStatusRoot;
      }
    } catch (e) {
      pushDiag('boot=err code=' + amvDiagTrunc(e && e.message, 20) + ' file=0 dir=0 root=0');
    }
    try {
      const fi = await call('file.getInfo', { path: '%profile%' });
      pushDiag(amvProfileDiagFromGetInfo(fi));
    } catch (e) {}
    _amvWinDirDiag = localDiag.join(' ');
    return amvDcStatusRoot();
  }
  function amvArtCacheRoot() { return amvIsWindowsPlatform() ? '%profile%\\cache\\amv-art-cache' : '%profile%/cache/amv-art-cache'; }
  function amvHashStr(s) {
    const t = String(s || '');
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193 ^ t.length;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0; h2 ^= h2 >>> 13;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }
  function amvDcScriptPath() { return amvJoinPath(amvDcStatusRoot(), 'amv-downcode.py'); }
  function amvFnvHash32(s) {
    let h = 0x811c9dc5;
    const t = String(s || '');
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  let _amvPy3 = null;
  let _amvPy3Promise = null;
  function amvPythonDirSortKey(name) {
    const m = /^Python(\d+)/i.exec(String(name || ''));
    return m ? parseInt(m[1], 10) : 0;
  }
  function amvDeriveLocalProgramsPythonFromPath(anyPath) {
    const p = String(anyPath || '');
    const m = p.match(/^(.+)[\\/]AppData[\\/]Local[\\/]/i);
    if (!m) return null;
    return amvJoinPath(m[1], 'AppData', 'Local', 'Programs', 'Python');
  }
  function amvDeriveDriveRoot(anyPath) {
    const m = String(anyPath || '').match(/^([A-Za-z]:)[\\/]/);
    return m ? m[1] + '\\' : 'C:\\';
  }
  function amvIsWindowsAppsPath(p) {
    return /WindowsApps/i.test(String(p || ''));
  }
  function amvPickPythonExeLine(out) {
    const lines = String(out || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    for (const l of lines) {
      if (amvIsWindowsAppsPath(l)) continue;
      if (/\.exe$/i.test(l) || /python/i.test(l)) return l;
    }
    return '';
  }
  function amvProbeOutPath() { return amvJoinPath(amvDcStatusRoot(), 'amv-py-probe.out'); }
  function amvApplyProbeOutFile(text) {
    const lines = String(text || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2) amvWinSetStatusRootFromPath(lines[1]);
    return lines[0] || '';
  }
  async function amvReadSpawnOut(sr) {
    const d = sr && (sr.data || sr);
    if (!d) return '';
    const chunks = [d.stdout, d.output, d.message, d.text, d.body];
    for (const c of chunks) if (typeof c === 'string' && c.trim()) return c.trim();
    return '';
  }
  async function amvReadFileText(filePath) {
    try {
      const fr = await call('file.read', { path: filePath });
      const c = fr && (fr.content != null ? fr.content : (fr.data != null ? fr.data : fr.text));
      if (typeof c === 'string') return c.trim();
    } catch (e) {}
    return '';
  }
  async function amvWinExpandEnvInPath(pathWithPct) {
    const p = String(pathWithPct || '');
    if (!/%[A-Za-z_]+%/.test(p)) return p;
    try {
      const sr = await callResult('shell.spawn', {
        executable: 'cmd.exe',
        args: ['/c', 'echo ' + p],
        waitForExitMs: 8000,
      });
      const expanded = await amvReadSpawnOut(sr.data);
      const line = String(expanded).split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean)[0] || '';
      if (line && !/%[A-Za-z_]+%/.test(line)) {
        amvWinSetStatusRootFromPath(line);
        return line;
      }
    } catch (e) {}
    return p;
  }
  async function amvCollectCmdPythonCandidates() {
    await amvWinResolveTempStatusRoot();
    const outPath = amvJoinPath(amvDcStatusRoot(), 'amv-py-candidates.out');
    try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
    try { await call('file.write', { path: outPath, content: '' }); } catch (e) {}
    const q = String(outPath).replace(/"/g, '""');
    const script = '(where python 2>nul & where py 2>nul) > "' + q + '"'
      + ' & for /d %G in ("%LOCALAPPDATA%\\Programs\\Python\\Python3*") do @if exist "%G\\python.exe" echo %G\\python.exe>>"' + q + '"'
      + ' & for /d %G in ("%ProgramFiles%\\Python3*") do @if exist "%G\\python.exe" echo %G\\python.exe>>"' + q + '"'
      + ' & for /d %G in ("C:\\Python3*") do @if exist "%G\\python.exe" echo %G\\python.exe>>"' + q + '"';
    await callResult('shell.spawn', { executable: 'cmd.exe', args: ['/c', script], waitForExitMs: 20000 });
    const text = await amvReadFileText(outPath);
    const paths = [];
    const seen = new Set();
    for (const line of text.split(/[\r\n]+/)) {
      const t = line.trim();
      if (!t || amvIsWindowsAppsPath(t) || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      paths.push(t);
    }
    paths.sort((a, b) => amvPythonDirSortKey(b) - amvPythonDirSortKey(a));
    return paths;
  }
  function amvProbeExeDiagLabel(exe) {
    const s = String(exe || '');
    if (!s) return '?';
    const leaf = s.split(/[/\\]/).pop() || s;
    if (leaf.length <= 16) return leaf;
    return amvDiagTrunc(leaf, 16);
  }
  async function amvProbePython(exe, prefix, recordDiag) {
    if (amvIsWindowsPlatform()) {
      let root = _amvWinStatusRoot;
      if (!root) {
        await amvWinResolveTempStatusRoot();
        root = _amvWinStatusRoot;
      }
      if (!root || !/^[A-Za-z]:[\\/]/.test(root) || /%[A-Za-z_]+%/.test(root)) {
        if (recordDiag) recordDiag.push(amvProbeExeDiagLabel(exe) + ':ok=0 code=noroot exit=- out=0 file=0');
        return null;
      }
      const probePy = amvJoinPath(root, 'amv-py-probe.py');
      const probeOut = amvJoinPath(root, 'amv-py-probe.out');
      try { await call('file.mkdir', { path: root }); } catch (e) {}
      try { await call('file.write', { path: probePy, content: AMV_WIN_PROBE_PY }); } catch (e) {}
      try { await call('file.write', { path: probeOut, content: '' }); } catch (e) {}
      const args = (prefix || []).concat(['-S', probePy]);
      const sr = await callResult('shell.spawn', { executable: exe, args, waitForExitMs: 10000 });
      const spawnOk = amvSpawnOk(sr);
      const d = sr && (sr.data || sr);
      const exitCode = d && d.exitCode != null ? d.exitCode : '-';
      let out = spawnOk ? await amvReadSpawnOut(sr.data) : '';
      let fileText = '';
      if (!out || !/\.exe/i.test(out)) {
        fileText = await amvReadFileText(probeOut);
        if (fileText) {
          const fromFile = amvApplyProbeOutFile(fileText);
          if (fromFile) out = fromFile;
        }
      }
      if (recordDiag) {
        recordDiag.push(
          amvProbeExeDiagLabel(exe) + ':ok=' + (spawnOk ? 1 : 0)
            + ' code=' + amvSpawnErrLabel(sr)
            + ' exit=' + exitCode
            + ' out=' + String(out || '').length
            + ' file=' + String(fileText || '').length,
        );
      }
      if (!spawnOk) return null;
      const line = amvPickPythonExeLine(out);
      if (!line) return null;
      const resolvedExe = /\.exe$/i.test(line) ? line : '';
      if (resolvedExe) return { exe: resolvedExe, args: [] };
      return { exe, args: prefix || [] };
    }
    await amvWinResolveTempStatusRoot();
    const probeOut = amvProbeOutPath();
    const probeCode = [
      'import os,sys,tempfile',
      'if sys.version_info[0]!=3: raise SystemExit(8)',
      'e=sys.executable or ""',
      'if "WindowsApps" in e.replace("/","\\\\"): raise SystemExit(9)',
      'd=os.path.join(tempfile.gettempdir(),"amv-downcode-status")',
      'os.makedirs(d,exist_ok=True)',
      'open(os.path.join(d,"amv-py-probe.out"),"w",encoding="utf-8").write(e+"\\n"+d)',
      'print(e)',
    ].join(';');
    try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
    const args = (prefix || []).concat(['-S', '-c', probeCode]);
    const sr = await callResult('shell.spawn', { executable: exe, args, waitForExitMs: 10000 });
    const spawnOk = amvSpawnOk(sr);
    const d = sr && (sr.data || sr);
    const exitCode = d && d.exitCode != null ? d.exitCode : '-';
    let out = spawnOk ? await amvReadSpawnOut(sr.data) : '';
    let fileText = '';
    if (!out || !/\.exe/i.test(out)) {
      if (probeOut && !/%[A-Za-z_]+%/.test(probeOut)) fileText = await amvReadFileText(probeOut);
      if (!fileText) {
        const resolved = _amvWinStatusRoot || await amvWinResolveTempStatusRoot();
        if (resolved && !/%/.test(resolved)) {
          fileText = await amvReadFileText(amvJoinPath(resolved, 'amv-py-probe.out'));
        }
      }
      if (fileText) {
        const fromFile = amvApplyProbeOutFile(fileText);
        if (fromFile) out = fromFile;
      }
    }
    if (recordDiag) {
      recordDiag.push(
        amvProbeExeDiagLabel(exe) + ':ok=' + (spawnOk ? 1 : 0)
          + ' code=' + amvSpawnErrLabel(sr)
          + ' exit=' + exitCode
          + ' out=' + String(out || '').length
          + ' file=' + String(fileText || '').length,
      );
    }
    if (!spawnOk) return null;
    const line = amvPickPythonExeLine(out);
    if (!line) return null;
    const resolvedExe = /\.exe$/i.test(line) ? line : '';
    if (resolvedExe) return { exe: resolvedExe, args: [] };
    return { exe, args: prefix || [] };
  }
  async function amvListPythonInRoot(rootPath) {
    const found = [];
    try {
      const direct = amvJoinPath(rootPath, 'python.exe');
      try {
        const fi = await call('file.getInfo', { path: direct });
        if (fi && fi.exists) found.push(direct);
      } catch (e) {}
      const ls = await call('file.list', { path: rootPath });
      const items = (ls && (ls.items || ls.files || ls.entries)) || [];
      const dirs = [];
      for (const it of items) {
        const name = String((it && it.name) || it || '');
        if (!/^Python3/i.test(name)) continue;
        dirs.push({ name, path: amvJoinPath(rootPath, name, 'python.exe') });
      }
      dirs.sort((a, b) => amvPythonDirSortKey(b.name) - amvPythonDirSortKey(a.name));
      for (const d of dirs) found.push(d.path);
    } catch (e) {}
    return found;
  }
  async function amvResolvePython3ScanRoots() {
    const roots = [];
    const seen = new Set();
    const add = (r) => {
      const k = String(r || '').toLowerCase();
      if (!r || seen.has(k)) return;
      seen.add(k);
      roots.push(r);
    };
    let status = amvDcStatusRoot();
    try { status = await amvWinExpandEnvInPath(status); } catch (e) {}
    const local = amvDeriveLocalProgramsPythonFromPath(status);
    if (local) add(local);
    const pf = amvJoinPath(amvDeriveDriveRoot(status), 'Program Files');
    add(pf);
    add(amvDeriveDriveRoot(status));
    return roots;
  }
  async function amvResolvePython3() {
    if (_amvPy3) return _amvPy3;
    if (!amvIsWindowsPlatform()) { _amvPy3 = { exe: '/usr/bin/python3', args: [] }; return _amvPy3; }
    if (_amvPy3Promise) return _amvPy3Promise;
    _amvPy3Promise = (async () => {
      _amvPy3Diag = null;
      const diagParts = [];
      const statusRoot = await amvWinResolveTempStatusRoot(diagParts);
      diagParts.unshift('root=' + amvDiagSafePath(statusRoot));
      const rootKnown = !!_amvWinStatusRoot;
      if (rootKnown) {
        const bundled = await amvResolveBundledPythonExe();
        if (bundled) {
          const bundledHit = await amvProbePython(bundled, [], null);
          if (bundledHit) {
            _amvWinBootstrapPyExe = bundled;
            _amvPy3Diag = null;
            _amvPy3 = { exe: bundled, args: [] };
            return _amvPy3;
          }
        }
        diagParts.push('embed=0');
      }
      if (_amvWinBootstrapPyExe && !amvIsWindowsAppsPath(_amvWinBootstrapPyExe)) {
        const hit = { exe: _amvWinBootstrapPyExe, args: [] };
        _amvPy3Diag = null;
        _amvPy3 = hit;
        return hit;
      }
      const tries = [['py', ['-3']], ['python', []], ['python3', []]];
      if (rootKnown) {
        const probeRoot = _amvWinStatusRoot;
        const probePy = amvJoinPath(probeRoot, 'amv-py-probe.py');
        const findCmd = amvJoinPath(probeRoot, 'amv-py-find.cmd');
        const probeOut = amvJoinPath(probeRoot, 'amv-py-probe.out');
        try { await call('file.mkdir', { path: probeRoot }); } catch (e) {}
        try { await call('file.write', { path: probePy, content: AMV_WIN_PROBE_PY }); } catch (e) {}
        try { await call('file.write', { path: findCmd, content: amvWinProbeFindCmdText() }); } catch (e) {}
        try { await call('file.write', { path: probeOut, content: '' }); } catch (e) {}
        const fsr = await callResult('shell.spawn', {
          executable: 'cmd.exe',
          args: ['/c', 'call "' + findCmd + '"'],
          waitForExitMs: 20000,
        });
        const outText = await amvReadFileText(probeOut);
        const outLines = String(outText || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
        const foundExe = amvPickPythonExeLine(outLines[0] || '');
        if (foundExe && /\.exe$/i.test(foundExe) && !amvIsWindowsAppsPath(foundExe)) {
          _amvWinBootstrapPyExe = foundExe;
          const hit = { exe: foundExe, args: [] };
          _amvPy3Diag = null;
          _amvPy3 = hit;
          return hit;
        }
        diagParts.push('find=' + (amvSpawnOk(fsr) ? 'ok1' : 'ok0') + ' code=' + amvSpawnErrLabel(fsr) + ' out=' + String(outText || '').length);
      }
      if (rootKnown) {
        try {
          const cmdPaths = await amvCollectCmdPythonCandidates();
          for (const p of cmdPaths) tries.push([p, []]);
        } catch (e) {}
        const scanRoots = await amvResolvePython3ScanRoots();
        for (const r of scanRoots) {
          try {
            tries.push(...(await amvListPythonInRoot(r)).map((p) => [p, []]));
          } catch (e) {}
        }
      }
      const probeDiag = [];
      let probeDiagN = 0;
      if (rootKnown) {
        for (const [exe, pre] of tries) {
          const slot = probeDiagN < 4 ? probeDiag : null;
          const hit = await amvProbePython(exe, pre, slot);
          if (slot) probeDiagN++;
          if (hit) {
            _amvPy3Diag = null;
            _amvPy3 = hit;
            return hit;
          }
        }
      }
      diagParts.push.apply(diagParts, probeDiag);
      diagParts.push('n=' + (rootKnown ? tries.length : 0));
      amvBuildPy3Diag(diagParts);
      _amvPy3 = null;
      _amvPy3Promise = null;
      return null;
    })();
    return _amvPy3Promise;
  }
  function amvPythonMissingText() {
    const base = T('dc.pythonMissing');
    return _amvPy3Diag ? base + '\n[' + _amvPy3Diag + ']' : base;
  }
  async function dcEnsurePythonScript() {
    try { if (typeof amvMusicCacheReady !== 'undefined') await amvMusicCacheReady; } catch (e) {}
    await amvWinResolveTempStatusRoot();
    const scriptPath = amvDcScriptPath();
    const hash = amvFnvHash32(DC_SCRIPT);
    const prev = localStorage.getItem(DC_SCRIPT_HASH_KEY);
    let ready = false;
    if (prev === hash) {
      const fi = await call('file.getInfo', { path: scriptPath });
      if (fi && fi.exists && fi.size > 50000) ready = true;
    }
    if (!ready) {
      try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
      await call('file.write', { path: scriptPath, content: DC_SCRIPT });
      localStorage.setItem(DC_SCRIPT_HASH_KEY, hash);
    }
    try {
      const root = (typeof dcCacheRoot === 'function') ? dcCacheRoot() : amvDcCacheRoot();
      await call('file.write', { path: amvJoinPath(amvDcStatusRoot(), 'amv-dc-cache-root.txt'), content: root });
    } catch (e) {}
    return scriptPath;
  }
  async function dcBuildPyArgs(cmd, rest, outPath) {
    const py = await amvResolvePython3();
    if (!py) throw Object.assign(new Error('NO_PYTHON'), { code: 'NO_PYTHON' });
    const script = await dcEnsurePythonScript();
    const args = (py.args || []).concat(['-S', script, cmd]).concat(rest || []);
    if (outPath !== undefined) args.push(outPath);
    return { py, args };
  }
  async function dcSpawnPython(scriptArgs, waitForExitMs) {
    try { if (typeof amvMusicCacheReady !== 'undefined') await amvMusicCacheReady; } catch (e) {}
    const py = await amvResolvePython3();
    if (!py) return { ok: false, code: 'NO_PYTHON', error: amvPythonMissingText() };
    return callResult('shell.spawn', { executable: py.exe, args: (py.args || []).concat(scriptArgs), waitForExitMs: Number(waitForExitMs) > 0 ? Number(waitForExitMs) : 0 });
  }
  async function dcTouchAbort(abortPath) {
    try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
    try { await call('file.write', { path: abortPath, content: '' }); } catch (e) {}
  }
  async function dcSaveCopyPy(albumDir, pairs) {
    await amvWinResolveTempStatusRoot();
    const savePy = amvJoinPath(amvDcStatusRoot(), 'amv-dc-save.py');
    const body = [
      'import os, sys, shutil',
      'album = sys.argv[1]',
      "base = os.path.join(os.path.expanduser('~'), 'Music', 'Downcode', album)",
      'os.makedirs(base, exist_ok=True)',
      'args = sys.argv[2:]',
      'for i in range(0, len(args)-1, 2):',
      '    src, name = args[i], args[i+1]',
      '    dst = os.path.join(base, name)',
      "    tmp = dst + '.part'",
      '    shutil.copy2(src, tmp)',
      '    os.replace(tmp, dst)',
      '',
    ].join('\n');
    await call('file.write', { path: savePy, content: body });
    const py = await amvResolvePython3();
    if (!py) throw Object.assign(new Error('NO_PYTHON'), { code: 'NO_PYTHON' });
    const args = (py.args || []).concat(['-S', savePy, albumDir]).concat(pairs);
    const p = call('shell.spawn', { executable: py.exe, args, waitForExitMs: 0 });
    // Detached copy helper: poll for the saved files instead of blocking the WebView bridge.
    const names = [];
    for (let i = 1; i < pairs.length; i += 2) names.push(String(pairs[i] || ''));
    const destBase = '~/Music/Downcode/' + String(albumDir || '');
    const deadline = Date.now() + 120000;
    let done = false;
    while (Date.now() < deadline) {
      if (names.length) {
        let allOk = true;
        for (const name of names) {
          try {
            const inf = await call('file.getInfo', { path: destBase + '/' + name });
            if (!inf || inf.exists === false || !(Number(inf.size) > 0)) { allOk = false; break; }
          } catch (e) { allOk = false; break; }
        }
        if (allOk) { done = true; break; }
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    try { await p; } catch (e) {}
    return done ? { ok: true } : { ok: false, code: 'COPY_TIMEOUT' };
  }