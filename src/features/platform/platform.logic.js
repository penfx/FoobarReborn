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
  function amvDcCacheRoot() { return amvIsWindowsPlatform() ? '%TEMP%\\amv-downcode-cache' : '/tmp/amv-downcode-cache'; }
  let _amvWinStatusRoot = null;
  function amvDcStatusRoot() {
    if (!amvIsWindowsPlatform()) return '/tmp/amv-downcode-status';
    if (_amvWinStatusRoot) return _amvWinStatusRoot;
    return '%TEMP%\\amv-downcode-status';
  }
  function amvWinSetStatusRootFromPath(absPath) {
    const p = String(absPath || '').trim();
    if (!p || /%[A-Za-z_]+%/.test(p)) return;
    const norm = p.replace(/[/\\]+$/, '');
    if (/[\\/]amv-downcode-status$/i.test(norm) && /^[A-Za-z]:[\\/]/.test(norm)) _amvWinStatusRoot = norm;
  }
  let _amvPy3Diag = null;
  function amvDiagTrunc(s, max) {
    const t = String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    const n = max > 0 ? max : 64;
    if (t.length <= n) return t;
    return t.slice(0, Math.max(0, n - 1)) + '\u2026';
  }
  function amvDiagSafePath(p) {
    const s = amvDiagTrunc(p, 52);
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
    _amvPy3Diag = line.length > 280 ? line.slice(0, 279) + '\u2026' : line;
  }
  function amvProfileDiagFromGetInfo(fi) {
    if (!fi || typeof fi !== 'object') return 'prof=?';
    const keys = Object.keys(fi).slice(0, 8).join(',');
    const profPath = fi.path || fi.absolutePath || fi.fullPath || fi.realPath || fi.nativePath || '';
    return 'prof=' + amvDiagSafePath(profPath) + ' keys=' + amvDiagTrunc(keys, 40);
  }
  async function amvWinResolveTempStatusRoot(pyDiag) {
    if (!amvIsWindowsPlatform()) return amvDcStatusRoot();
    if (_amvWinStatusRoot) return _amvWinStatusRoot;
    const diag = Array.isArray(pyDiag) ? pyDiag : null;
    let cmdTag = 'cmd ok=0 code=? outLen=0 exit=-';
    try {
      const sr = await callResult('shell.spawn', {
        executable: 'cmd.exe',
        args: ['/c', 'echo %TEMP%\\amv-downcode-status'],
        waitForExitMs: 8000,
      });
      const out = await amvReadSpawnOut(sr.data);
      const d = sr && (sr.data || sr);
      const exitCode = d && d.exitCode != null ? d.exitCode : '-';
      cmdTag = 'cmd ok=' + (amvSpawnOk(sr) ? 1 : 0)
        + ' code=' + amvSpawnErrLabel(sr)
        + ' outLen=' + String(out || '').length
        + ' exit=' + exitCode;
      if (diag) diag.push(cmdTag);
      const line = String(out).split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean)[0] || '';
      if (line && !/%[A-Za-z_]+%/.test(line) && /^[A-Za-z]:[\\/]/.test(line)) {
        _amvWinStatusRoot = line.replace(/[/\\]+$/, '');
        return _amvWinStatusRoot;
      }
    } catch (e) {
      if (diag) diag.push('cmd ok=0 code=' + amvDiagTrunc(e && e.message, 20) + ' outLen=0 exit=-');
    }
    const setRootFromProfPath = (profPath) => {
      if (!profPath || typeof profPath !== 'string' || !/^[A-Za-z]:[\\/]/i.test(profPath)) return false;
      const local = amvDeriveLocalProgramsPythonFromPath(profPath);
      if (local) {
        const userRoot = local.replace(/[\\/]Local[\\/]Programs[\\/]Python$/i, '');
        _amvWinStatusRoot = amvJoinPath(userRoot, 'Temp', 'amv-downcode-status');
        return true;
      }
      const m = profPath.match(/^(.+)[\\/]AppData[\\/]Roaming[\\/]/i);
      if (m) {
        _amvWinStatusRoot = amvJoinPath(m[1], 'AppData', 'Local', 'Temp', 'amv-downcode-status');
        return true;
      }
      return false;
    };
    try {
      const fi = await call('file.getInfo', { path: '%profile%' });
      if (diag) diag.push(amvProfileDiagFromGetInfo(fi));
      const profPath = fi && (fi.path || fi.absolutePath || fi.fullPath || fi.realPath);
      if (setRootFromProfPath(profPath)) return _amvWinStatusRoot;
    } catch (e) {}
    try {
      const cacheDir = amvJoinPath('%profile%', 'cache');
      try { await call('file.mkdir', { path: cacheDir }); } catch (e2) {}
      const marker = amvJoinPath(cacheDir, 'amv-temp-test');
      try { await call('file.write', { path: marker, content: '1' }); } catch (e3) {}
      const mfi = await call('file.getInfo', { path: marker });
      const mp = mfi && (mfi.path || mfi.absolutePath || mfi.fullPath || mfi.realPath);
      if (mp && setRootFromProfPath(String(mp).replace(/[\\/]cache[\\/]amv-temp-test$/i, ''))) return _amvWinStatusRoot;
      const mfiProf = await call('file.getInfo', { path: '%profile%' });
      if (diag && !String((diag[diag.length - 1] || '')).startsWith('prof=')) {
        diag.push(amvProfileDiagFromGetInfo(mfiProf));
      }
      const profPath2 = mfiProf && (mfiProf.path || mfiProf.absolutePath || mfiProf.fullPath || mfiProf.realPath);
      if (setRootFromProfPath(profPath2)) return _amvWinStatusRoot;
    } catch (e) {}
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
      if (!fileText) fileText = await amvReadFileText('%TEMP%\\amv-downcode-status\\amv-py-probe.out');
      if (!fileText) {
        const resolved = _amvWinStatusRoot || await amvWinResolveTempStatusRoot();
        if (resolved && !/%/.test(resolved)) {
          fileText = await amvReadFileText(amvJoinPath(resolved, 'amv-py-probe.out'));
        }
      }
      if (!fileText && (!probeOut || /%[A-Za-z_]+%/.test(probeOut) || !/^[A-Za-z]:[\\/]/.test(String(_amvWinStatusRoot || '')))) {
        fileText = await amvReadFileText(amvJoinPath('%profile%', 'cache', 'amv-py-probe.out'));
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
      const tries = [['py', ['-3']], ['python', []], ['python3', []]];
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
      const probeDiag = [];
      let probeDiagN = 0;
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
      diagParts.push.apply(diagParts, probeDiag);
      diagParts.push('n=' + tries.length);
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
    await amvWinResolveTempStatusRoot();
    const scriptPath = amvDcScriptPath();
    const hash = amvFnvHash32(DC_SCRIPT);
    const prev = localStorage.getItem(DC_SCRIPT_HASH_KEY);
    if (prev === hash) {
      const fi = await call('file.getInfo', { path: scriptPath });
      if (fi && fi.exists && fi.size > 50000) return scriptPath;
    }
    try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
    await call('file.write', { path: scriptPath, content: DC_SCRIPT });
    localStorage.setItem(DC_SCRIPT_HASH_KEY, hash);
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
    const py = await amvResolvePython3();
    if (!py) return { ok: false, code: 'NO_PYTHON', error: amvPythonMissingText() };
    return callResult('shell.spawn', { executable: py.exe, args: (py.args || []).concat(scriptArgs), waitForExitMs: waitForExitMs });
  }
  async function dcTouchAbort(abortPath) {
    try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
    try { await call('file.write', { path: abortPath, content: '' }); } catch (e) {}
  }
  async function dcSaveCopyPy(albumDir, pairs) {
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
    return call('shell.spawn', { executable: py.exe, args, waitForExitMs: 120000 });
  }