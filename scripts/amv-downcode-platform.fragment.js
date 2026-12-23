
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
  function amvDcStatusRoot() { return amvIsWindowsPlatform() ? '%TEMP%\\amv-downcode-status' : '/tmp/amv-downcode-status'; }
  function amvDcScriptPath() { return amvJoinPath(amvDcStatusRoot(), 'amv-downcode.py'); }
  function amvFnvHash32(s) {
    let h = 0x811c9dc5;
    const t = String(s || '');
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  let _amvPy3 = null;
  let _amvPy3Promise = null;
  async function amvReadSpawnOut(sr) {
    const d = sr && (sr.data || sr);
    if (!d) return '';
    const chunks = [d.stdout, d.output, d.message, d.text, d.body];
    for (const c of chunks) if (typeof c === 'string' && c.trim()) return c.trim();
    return '';
  }
  async function amvProbePython(exe, prefix) {
    const probe = amvJoinPath(amvDcStatusRoot(), 'amv-py-probe.py');
    const body = 'import sys\nif sys.version_info[0]!=3: raise SystemExit(8)\nif "WindowsApps" in (sys.executable or "").replace("/","\\\\\\\\"): raise SystemExit(9)\nprint(sys.executable)\n';
    try { await call('file.mkdir', { path: amvDcStatusRoot() }); } catch (e) {}
    await call('file.write', { path: probe, content: body });
    const args = (prefix || []).concat(['-S', probe]);
    const sr = await callResult('shell.spawn', { executable: exe, args, waitForExitMs: 10000 });
    if (!sr.ok) return null;
    const out = await amvReadSpawnOut(sr.data);
    const line = out.split(/[\r\n]+/).find((l) => l && /\.py/i.test(l) || /python/i.test(l)) || out.split(/[\r\n]+/)[0];
    if (!line || /WindowsApps/i.test(line)) return null;
    return { exe, args: prefix || [] };
  }
  async function amvListPythonInRoot(rootPath) {
    const found = [];
    try {
      const ls = await call('file.list', { path: rootPath });
      const items = (ls && (ls.items || ls.files || ls.entries)) || [];
      for (const it of items) {
        const name = String(it.name || it || '');
        if (!/^Python3/i.test(name)) continue;
        found.push(amvJoinPath(rootPath, name, 'python.exe'));
      }
    } catch (e) {}
    return found;
  }
  async function amvResolvePython3() {
    if (_amvPy3) return _amvPy3;
    if (!amvIsWindowsPlatform()) { _amvPy3 = { exe: '/usr/bin/python3', args: [] }; return _amvPy3; }
    if (_amvPy3Promise) return _amvPy3Promise;
    _amvPy3Promise = (async () => {
      const tries = [['py', ['-3']], ['python', []], ['python3', []]];
      const roots = ['%LOCALAPPDATA%\\Programs\\Python', '%ProgramFiles%\\Python311', '%ProgramFiles%\\Python312', '%ProgramFiles%\\Python313', 'C:\\Python311', 'C:\\Python312', 'C:\\Python313'];
      for (const r of roots) tries.push(...(await amvListPythonInRoot(r)).map((p) => [p, []]));
      for (const [exe, pre] of tries) {
        const hit = await amvProbePython(exe, pre);
        if (hit) { _amvPy3 = hit; return hit; }
      }
      _amvPy3 = null;
      return null;
    })();
    return _amvPy3Promise;
  }
  function amvPythonMissingText() {
    return T('dc.pythonMissing');
  }
  async function dcEnsurePythonScript() {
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
\