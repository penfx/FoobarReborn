#!/usr/bin/env node
/** NB-103: Windows Downcode/G-Drive Python detection via %profile% bootstrap cmd + script-file probe */
import fs from 'fs';
import path from 'path';
import vm from 'node:vm';
import { spawnSync } from 'child_process';

const root = path.resolve(import.meta.dirname, '..');
const htmlPath = path.join(root, 'webview-ui/AppleMusicVinyl/index.html');
const platPath = path.join(root, 'src/features/platform/platform.logic.js');
const html = fs.readFileSync(htmlPath, 'utf8');
const platFrag = fs.readFileSync(platPath, 'utf8');

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

// Windows codepath: no hardcoded unix-only spawn paths in platform/downcode helpers
const winBlock = platFrag + html.slice(html.indexOf('// ======================= Downcode ======================='), html.indexOf('const DC_SCRIPT = String.raw`'));
for (const bad of ['/bin/sh', "'-c', DC_SCRIPT", "['-S', '-c', DC_SCRIPT"]) {
  if (winBlock.includes(bad)) fail('Windows downcode block still contains ' + bad);
}
if (!winBlock.includes("%profile%\\\\amv-downcode-cache")) fail('Windows profile cache path missing');
if (!winBlock.includes("%profile%\\\\amv-downcode-status")) fail('Windows profile status root missing');
if (!/if \(!amvIsWindowsPlatform\(\)\)[\s\S]{0,120}\/usr\/bin\/python3/.test(winBlock)) {
  fail('expected mac-only /usr/bin/python3 branch in resolver');
}
if (!/function amvDcCacheRoot\(\)[\s\S]{0,500}%profile%/.test(winBlock)) fail('missing %profile% cache root fallback');
if (platFrag.includes('%TEMP%')) fail('platform logic still uses literal %TEMP%');
if (!platFrag.includes('AMV_WIN_PROBE_PY')) fail('missing Windows probe script constant');
if (!platFrag.includes('amvWinProbeFindCmdText')) fail('missing Windows bootstrap .cmd generator');
if (!platFrag.includes('amvWinProbeBootstrapCommand')) fail('missing cmd.exe bootstrap command builder');
if (!platFrag.includes('%~dp0amv-py-probe.py')) fail('missing %~dp0 probe script path in bootstrap cmd');
if (!platFrag.includes('amv-py-find.cmd')) fail('missing amv-py-find.cmd bootstrap');
if (!platFrag.includes('amv-resolve-dir.cmd')) fail('missing amv-resolve-dir.cmd bootstrap');
if (!platFrag.includes('amv-dir.out')) fail('missing amv-dir.out directory resolution');
if (!platFrag.includes('%~dp0amv-py-probe.py')) fail('missing %~dp0 probe script path in bootstrap cmd');
if (!platFrag.includes('amv-py-probe.py')) fail('missing amv-py-probe.py script probe');
if (!platFrag.includes('amv-py-probe.out')) fail('missing probe output file read');
if (!platFrag.includes('amv-py-candidates.out')) fail('missing cmd.exe candidate discovery');
if (!platFrag.includes('dcEnsurePythonScript')) fail('missing script file writer');
if (!platFrag.includes('dcSpawnPython')) fail('missing dcSpawnPython');
if (!platFrag.includes('amvResolvePython3')) fail('missing python resolver');
if (!platFrag.includes('amv-python')) fail('missing bundled amv-python path');
const bundledProbeAt = platFrag.indexOf('amvResolveBundledPythonExe');
const py3ProbeAt = platFrag.indexOf("['py', ['-3']]");
if (bundledProbeAt < 0 || py3ProbeAt < 0 || bundledProbeAt > py3ProbeAt) {
  fail('bundled python must be probed before py -3');
}
if (/Users\\\\Public/.test(platFrag) === false && !platFrag.includes('amvWinIsPublicPath')) {
  fail('bundled python resolver must ignore Public scratch paths');
}
if (!platFrag.includes('WindowsApps')) fail('missing Store stub skip');
if (!platFrag.includes('_amvPy3Promise = null')) fail('must reset _amvPy3Promise on failed resolve');
if (platFrag.includes("echo %TEMP%")) fail('old %TEMP% echo probe still present');
if (!platFrag.includes('boot=')) fail('missing boot= diagnostic tag');
if (!platFrag.includes('dir=')) fail('missing dir= diagnostic info');
if (!platFrag.includes("amvJoinPath('%profile%', 'amv-downcode-status')")) fail('bootstrap must use %profile% status dir');

// macOS path keeps /usr/bin/python3
if (!html.includes("exe: '/usr/bin/python3'")) fail('macOS python path missing');

// DC spawn sites use file not -c
if (html.includes("'-c', DC_SCRIPT")) fail('DC_SCRIPT still passed via -c somewhere');
if (!html.includes('dcBuildPyArgs(prepCmd')) fail('gdprepare/tiprepare not using dcBuildPyArgs');
if (!html.includes('dcBuildPyArgs(jobArgs[0]')) fail('download not using dcBuildPyArgs');

// Python: pure AES + openssl fallback present in embedded script
if (!html.includes('def _aes_cbc_nopad')) fail('embedded AES fallback missing');
if (!html.includes('class _MegaCtrDecryptor')) fail('embedded CTR decryptor missing');
if (!html.includes('def _gd_extract_zip')) fail('zip extract missing');

function extractDowncodePython(src) {
  const mark = 'const DC_SCRIPT = String.raw`';
  const i = src.indexOf(mark);
  if (i < 0) fail('DC_SCRIPT missing');
  const start = i + mark.length;
  const endMark = "        print(json.dumps({'ok': False, 'code': 'api', 'error': 'Lỗi xử lý'}))`;";
  const j = src.indexOf(endMark, start);
  if (j < 0) fail('DC_SCRIPT end marker missing');
  return src.slice(start, j + endMark.length - 2);
}

const dcPy = extractDowncodePython(html);
if (/\b\w+\s*\|\s*None\b/.test(dcPy)) fail('embedded Downcode script has PEP 604 | None');
if (/\)\s*->\s*[^:\n]+\|/.test(dcPy)) fail('embedded Downcode script has PEP 604 return union');
if (/(?:^|\n)\s*def\s+\w+\([^)]*\|/.test(dcPy)) fail('embedded Downcode script has PEP 604 param union');
if (/\bmatch\s+\w+:/.test(dcPy) || /\bcase\s+/.test(dcPy)) fail('embedded Downcode script uses match/case');

const dcPyPath = path.join(root, 'scripts', '.tmp-dc-downcode-extract.py');
fs.writeFileSync(dcPyPath, dcPy);
const pyc = spawnSync('python3', ['-m', 'py_compile', dcPyPath], { encoding: 'utf8' });
fs.unlinkSync(dcPyPath);
if (pyc.status !== 0) fail('embedded Downcode script py_compile failed: ' + (pyc.stderr || pyc.stdout));

// node --check each inline script block
const scripts = [];
const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
let m;
while ((m = re.exec(html))) {
  const body = m[1].trim();
  if (!body || body.includes('type="application/json"')) continue;
  scripts.push(body);
}
for (let i = 0; i < scripts.length; i++) {
  const tmp = path.join(root, 'scripts', `.tmp-script-check-${i}.mjs`);
  fs.writeFileSync(tmp, scripts[i]);
  const r = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
  fs.unlinkSync(tmp);
  if (r.status !== 0) fail(`script block ${i} failed node --check: ${r.stderr || r.stdout}`);
}

// Crypto matches openssl on Linux
const cr = spawnSync('python3', [path.join(import.meta.dirname, 'amv_mega_crypto.py')], {
  cwd: path.join(import.meta.dirname),
  encoding: 'utf8',
});
if (cr.status !== 0) fail('amv_mega_crypto self-test failed: ' + (cr.stdout || cr.stderr));

const PROFILE_DIR = 'C:\\Users\\penfx\\AppData\\Roaming\\foobar2000-v2';
const REAL_STATUS = PROFILE_DIR + '\\amv-downcode-status';
const APPDATA = 'C:\\Users\\penfx\\AppData\\Roaming';
const LOCAL_APPDATA = 'C:\\Users\\penfx\\AppData\\Local';
const PYTHON315_DIR = 'C:\\Users\\penfx\\AppData\\Local\\Programs\\Python\\Python315';
const PYTHON315 = PYTHON315_DIR + '\\python.exe';
const PYTHON312_DIR = 'C:\\Users\\penfx\\AppData\\Local\\Programs\\Python\\Python312';
const WINDOWS_APPS_STUB = 'C:\\Users\\penfx\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe';
const wp = path.win32;

function normWin(p) {
  let s = String(p ?? '').replace(/\//g, '\\');
  s = s.replace(/\\{2,}/g, '\\');
  if (s.length > 3) s = s.replace(/\\+$/, '');
  return s;
}

/** In-memory foobar file + spawn mocks matching the proven Windows WebView bridge behavior */
function createWindowsPlatformHarness(opts = {}) {
  const profileDir = normWin(opts.profileDir || PROFILE_DIR);
  const files = new Map();
  const dirs = new Set([profileDir]);
  const fileOps = [];
  const spawnLog = [];
  const fileAllowRoots = (opts.fileAllowRoots || []).map(normWin);
  const failWriteRoots = (opts.failWriteRoots || []).map(normWin);
  const existingPaths = new Set((opts.existingPaths || []).map(normWin));
  if (opts.files) {
    for (const [k, v] of Object.entries(opts.files)) files.set(normWin(k), String(v));
  }

  const expandFileEnv = (p) => {
    let s = String(p ?? '');
    if (/%TEMP%/i.test(s)) throw new Error('file API cannot expand %TEMP%: ' + s);
    s = s.replace(/%profile%/gi, profileDir);
    if (/%[A-Za-z_]+%/.test(s)) throw new Error('file API only expands %profile%: ' + s);
    return normWin(s);
  };
  const isUnderRoots = (p, roots) => {
    const lower = normWin(p).toLowerCase();
    return roots.some((r) => {
      const rl = normWin(r).toLowerCase();
      return lower === rl || lower.startsWith(rl + '\\');
    });
  };
  const isFileAllowed = (p) => isUnderRoots(p, [profileDir].concat(fileAllowRoots));
  const recordFileOp = (method, args, p) => {
    let allowed = isFileAllowed(p);
    if (allowed && method === 'file.write' && isUnderRoots(p, failWriteRoots)) allowed = false;
    fileOps.push({ method, path: args.path, resolved: p, allowed });
    return allowed;
  };
  const ensureParents = (p) => {
    let d = wp.dirname(p);
    while (d && d !== wp.dirname(d)) {
      dirs.add(normWin(d));
      d = wp.dirname(d);
    }
  };
  const isDirPath = (p) => {
    const n = normWin(p);
    if (dirs.has(n) || n.toLowerCase() === profileDir.toLowerCase()) return true;
    const prefix = n.toLowerCase() + '\\';
    for (const k of files.keys()) if (k.toLowerCase().startsWith(prefix)) return true;
    for (const d of dirs) if (d.toLowerCase().startsWith(prefix)) return true;
    return false;
  };
  const existsPath = (p) => {
    const n = normWin(p);
    return files.has(n) || dirs.has(n) || existingPaths.has(n) || isDirPath(n);
  };

  const call = async (method, args) => {
    if (method === 'file.mkdir') {
      const p = expandFileEnv(args.path);
      if (!recordFileOp(method, args, p)) throw new Error('file API sandboxed to profile: ' + p);
      dirs.add(p);
      ensureParents(p);
      return {};
    }
    if (method === 'file.write') {
      const p = expandFileEnv(args.path);
      if (!recordFileOp(method, args, p)) throw new Error('file API sandboxed to profile: ' + p);
      ensureParents(p);
      files.set(p, String(args.content ?? ''));
      return {};
    }
    if (method === 'file.read') {
      const p = expandFileEnv(args.path);
      if (!recordFileOp(method, args, p)) return { content: '' };
      return { content: files.has(p) ? files.get(p) : '' };
    }
    if (method === 'file.delete') {
      const p = expandFileEnv(args.path);
      if (!recordFileOp(method, args, p)) throw new Error('file API sandboxed to profile: ' + p);
      files.delete(p);
      return {};
    }
    if (method === 'file.getInfo') {
      const p = expandFileEnv(args.path);
      if (!recordFileOp(method, args, p)) {
        return { exists: false, size: 0, extension: '', isDirectory: false, isFile: false, modified: 0 };
      }
      const isFile = files.has(p);
      const isDirectory = !isFile && isDirPath(p);
      const exists = isFile || isDirectory;
      const extension = isFile ? wp.extname(p) : '';
      return exists
        ? { exists: true, size: isFile ? files.get(p).length : 0, extension, isDirectory, isFile, modified: 0 }
        : { exists: false, size: 0, extension: '', isDirectory: false, isFile: false, modified: 0 };
    }
    if (method === 'file.list') {
      const p = expandFileEnv(args.path);
      if (!recordFileOp(method, args, p)) return { items: [] };
      const prefix = normWin(p).replace(/\\+$/, '') + '\\';
      const names = new Set();
      for (const k of files.keys()) {
        if (!k.toLowerCase().startsWith(prefix.toLowerCase())) continue;
        const seg = k.slice(prefix.length).split('\\')[0];
        if (seg) names.add(seg);
      }
      for (const d of dirs) {
        if (!d.toLowerCase().startsWith(prefix.toLowerCase())) continue;
        const seg = d.slice(prefix.length).split('\\')[0];
        if (seg) names.add(seg);
      }
      return { items: [...names].map((name) => ({ name })) };
    }
    throw new Error('unexpected call ' + method + ' ' + JSON.stringify(args));
  };

  // ---- realistic Windows shell.spawn mock ----
  const installed = Object.assign({ py: true, python: true, python3: false }, opts.installed || {});
  const pythonDirs = (opts.pythonDirs || [PYTHON315_DIR]).map(normWin);
  const fakePythonExe = opts.fakePythonExe || PYTHON315;
  const cmdEnv = {
    APPDATA: opts.appData || APPDATA,
    LOCALAPPDATA: opts.localAppData || LOCAL_APPDATA,
    ProgramFiles: opts.programFiles || 'C:\\Program Files',
    CD: opts.cd || 'C:\\foobar2000',
    TEMP: 'C:\\Users\\penfx\\AppData\\Local\\Temp',
    USERPROFILE: 'C:\\Users\\penfx',
  };
  const expandCmdEnv = (s) => String(s).replace(/%([A-Za-z_]+)%/g, (whole, key) => {
    const hit = Object.keys(cmdEnv).find((n) => n.toLowerCase() === key.toLowerCase());
    return hit ? cmdEnv[hit] : whole;
  });
  const baseName = (p) => String(p || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
  const spawnSuccess = (exitCode = 0) => ({
    ok: true,
    success: true,
    exitCode,
    stdout: '',
    stderr: '',
    data: { success: true, exitCode, stdout: '', stderr: '' },
  });
  const spawnError = (error, exitCode) => ({
    ok: false,
    success: false,
    error,
    exitCode,
    stdout: '',
    data: { success: false, error, exitCode, stdout: '' },
  });

  function installedPythonExe(exe) {
    const s = String(exe || '');
    const base = baseName(s);
    if (/[\\/]/.test(s)) {
      if (!base.endsWith('python.exe')) return '';
      const dir = normWin(wp.dirname(s)).toLowerCase();
      if (pythonDirs.some((d) => normWin(d).toLowerCase() === dir)) return normWin(s);
      return '';
    }
    if (base === 'py' || base === 'py.exe') return installed.py === false ? '' : fakePythonExe;
    if (base === 'python3' || base === 'python3.exe') return installed.python3 === false ? '' : fakePythonExe;
    if (base === 'python' || base === 'python.exe') return installed.python === false ? '' : fakePythonExe;
    return '';
  }

  function fakeRunProbeScript(scriptPath, exePath) {
    const sp = normWin(scriptPath);
    const content = files.get(sp);
    if (!content) return { ok: false, exitCode: 2 };
    if (!content.includes('amv-py-probe.out') || !content.includes('sys.version_info[0] != 3')) {
      return { ok: false, exitCode: 1 };
    }
    if (/WindowsApps/i.test(exePath)) return { ok: false, exitCode: 9 };
    const statusDir = normWin(wp.dirname(sp));
    files.set(statusDir + '\\amv-py-probe.out', exePath + '\n' + statusDir);
    return { ok: true, exitCode: 0 };
  }

  function simulateResolveDirCmd(cmdPath, content) {
    if (!/^>\s*"%~dp0amv-dir\.out"\s+echo\s+%~dp0\s*$/mi.test(content)) return false;
    const dir = normWin(wp.dirname(cmdPath));
    files.set(dir + '\\amv-dir.out', dir + '\\');
    return true;
  }

  function simulateFindCmd(cmdPath, content) {
    const dir = normWin(wp.dirname(cmdPath));
    const probePath = dir + '\\amv-py-probe.py';
    const outPath = dir + '\\amv-py-probe.out';
    const hasP = content.includes('set "P=%~dp0amv-py-probe.py"');
    const tryPy = /^\s*py\s+-3\s+-S\s+"%P%"/m.test(content);
    const tryPython = /^\s*python\s+-S\s+"%P%"/m.test(content);
    const tryPython3 = /^\s*python3\s+-S\s+"%P%"/m.test(content);
    const runExe = (exePath) => {
      const r = fakeRunProbeScript(probePath, exePath);
      return r.ok && String(files.get(outPath) || '').length > 0;
    };
    if (!hasP) return false;
    if (tryPy && installed.py !== false && runExe(fakePythonExe)) return true;
    if (tryPython && installed.python !== false && runExe(fakePythonExe)) return true;
    if (tryPython3 && installed.python3 !== false && runExe(fakePythonExe)) return true;
    if (!/:scan/i.test(content) || !/-S\s+"%P%"/.test(content)) return false;
    const scanRoots = [];
    const scanRe = /call\s+:scan\s+"([^"]+)"/gi;
    let sm;
    while ((sm = scanRe.exec(content))) scanRoots.push(normWin(expandCmdEnv(sm[1])));
    for (const scanRoot of scanRoots) {
      const prefix = normWin(scanRoot).replace(/\\+$/, '') + '\\';
      const candidates = pythonDirs
        .filter((d) => {
          const name = wp.basename(d);
          return /^Python3/i.test(name) && normWin(d).toLowerCase().startsWith(prefix.toLowerCase());
        })
        .sort((a, b) => {
          const na = wp.basename(a);
          const nb = wp.basename(b);
          if (na < nb) return 1;
          if (na > nb) return -1;
          return 0;
        });
      for (const d of candidates) {
        if (runExe(normWin(d) + '\\python.exe')) return true;
      }
    }
    return false;
  }

  function simulateCmdCommand(script) {
    const parts = String(script || '').split(/\s+&\s+/);
    for (const raw of parts) {
      let part = raw.trim();
      let condOk = true;
      let im;
      while ((im = /^if\s+(not\s+)?exist\s+"([^"]+)"\s+/i.exec(part))) {
        const neg = !!im[1];
        const p = normWin(expandCmdEnv(im[2]));
        const ex = existsPath(p);
        if (neg ? ex : !ex) condOk = false;
        part = part.slice(im[0].length);
      }
      if (!condOk) continue;
      const cm = /^call\s+"([^"]+)"$/i.exec(part);
      if (!cm) continue;
      const cp = normWin(expandCmdEnv(cm[1]));
      const content = files.get(cp);
      if (content != null) {
        if (/^amv-resolve-dir\.cmd$/i.test(baseName(cp))) simulateResolveDirCmd(cp, content);
        else simulateFindCmd(cp, content);
      }
    }
  }

  function handlePythonSpawn(exe, args) {
    const s = String(exe || '');
    const base = baseName(s);
    const isPython = /^(py|py\.exe|python|python\.exe|python3|python3\.exe)$/i.test(base) || /python\.exe$/i.test(s);
    if (!isPython) return null;
    const a = (args || []).map(String);
    if (a.includes('-c') && a.some((x) => /["']/.test(x))) return spawnError('exited with 1', 1);
    if (a.some((x) => /%[A-Za-z_]+%/.test(x))) return spawnError('exited with 1', 1);
    const resolvedExe = installedPythonExe(s);
    if (!resolvedExe) return spawnError('exited with 9009', 9009);
    const si = a.indexOf('-S');
    if (si < 0 || si + 1 >= a.length) return spawnError('exited with 1', 1);
    const r = fakeRunProbeScript(a[si + 1], resolvedExe);
    return spawnSuccess(r.exitCode);
  }

  const defaultSpawnHandler = (args) => {
    const exe = String(args.executable || '');
    const callArgs = Array.isArray(args.args) ? args.args.map(String) : [];
    if (baseName(exe) === 'cmd.exe') {
      if (String(callArgs[0] || '').toLowerCase() === '/c') simulateCmdCommand(callArgs[1]);
      return spawnSuccess(0);
    }
    const pyRes = handlePythonSpawn(exe, callArgs);
    if (pyRes) return pyRes;
    return spawnSuccess(0);
  };

  const callResult = async (method, args) => {
    if (method !== 'shell.spawn') throw new Error('unexpected callResult ' + method);
    spawnLog.push(args);
    if (opts.spawnHandler) return opts.spawnHandler(args, { files, dirs, PYTHON315, WINDOWS_APPS_STUB, fileOps, spawnSuccess, spawnError });
    return defaultSpawnHandler(args);
  };

  const src = fs.readFileSync(platPath, 'utf8');
  const sandbox = {
    call,
    callResult,
    document: { documentElement: { className: 'platform-windows' } },
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    window: { location: { href: opts.locationHref || '' } },
    localStorage: { getItem: () => null, setItem: () => {} },
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    DC_SCRIPT: 'x'.repeat(60000),
    DC_SCRIPT_HASH_KEY: 'amv-dc-hash',
    T: (k) => k,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    src + '\n;globalThis.__plat = { amvProbePython, amvResolvePython3, amvDcStatusRoot, amvDcCacheRoot, amvWinResolveTempStatusRoot, amvUtf16LeBase64, dcBuildPyArgs, dcEnsurePythonScript, amvPythonMissingText, getPyPromise: () => _amvPy3Promise, getWinStatusRoot: () => _amvWinStatusRoot, getPy3Diag: () => _amvPy3Diag, getDirDiag: () => _amvWinDirDiag, getPubState: () => _amvWinPubState, getLocState: () => _amvWinLocState, getPsState: () => _amvWinPsState };',
    sandbox,
  );
  return { sandbox, spawnLog, fileOps, files, dirs, PYTHON315, PYTHON315_DIR, WINDOWS_APPS_STUB, PROFILE_DIR };
}

function assertNoBadPythonSpawn(spawnLog) {
  for (const s of spawnLog) {
    const exe = String(s.executable || '');
    const base = wp.basename(exe.replace(/\//g, '\\')).toLowerCase();
    const isPy = /^(py|py\.exe|python|python\.exe|python3|python3\.exe)$/i.test(base) || /python\.exe$/i.test(exe);
    if (!isPy) continue;
    const args = (s.args || []).map(String);
    if (args.includes('-c')) fail('python spawn still uses -c: ' + JSON.stringify(s));
    if (args.some((a) => /%[A-Za-z_]+%/.test(a))) fail('python spawn contains literal env placeholder: ' + JSON.stringify(s));
  }
}

const localImportSrc = fs.readFileSync(path.join(root, 'src/features/playlist/local-import.view.js'), 'utf8');
function extractFunctionSource(src, header) {
  const start = src.indexOf(header);
  if (start < 0) fail('missing function source: ' + header);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  fail('unclosed function source: ' + header);
  return '';
}
const plLocalIsWinFn = extractFunctionSource(localImportSrc, 'function plLocalIsWin()');
const plLocalStatusRootFn = extractFunctionSource(localImportSrc, 'async function plLocalStatusRoot()');

async function testResolveDirWithoutPython() {
  const h = createWindowsPlatformHarness({
    installed: { py: false, python: false, python3: false },
    pythonDirs: [],
  });
  const root = await h.sandbox.__plat.amvWinResolveTempStatusRoot();
  if (root !== REAL_STATUS) fail('dir bootstrap without Python did not resolve real root: ' + root);
  if (h.sandbox.__plat.amvDcStatusRoot() !== REAL_STATUS) fail('amvDcStatusRoot not real after dir-only resolve');
  const dirOut = h.files.get(REAL_STATUS + '\\amv-dir.out');
  if (dirOut !== REAL_STATUS + '\\') fail('mock amv-dir.out unexpected: ' + JSON.stringify(dirOut));

  vm.runInContext(
    plLocalIsWinFn + '\n' + plLocalStatusRootFn + '\n;globalThis.__plLocal = { plLocalStatusRoot };',
    h.sandbox,
  );
  const importRoot = await h.sandbox.__plLocal.plLocalStatusRoot();
  if (importRoot !== REAL_STATUS) fail('local-import plLocalStatusRoot not real: ' + importRoot);
  const ps1 = importRoot + '\\amv-local-pick.ps1';
  if (/%TEMP%|%profile%|%[A-Za-z_]+%/i.test(ps1)) fail('powershell -File path contains literal placeholder: ' + ps1);

  const py = await h.sandbox.__plat.amvResolvePython3();
  if (py !== null) fail('expected null python when all runtimes are missing: ' + JSON.stringify(py));
  const msg = h.sandbox.__plat.amvPythonMissingText();
  if (!msg.includes('dir=1')) fail('diag missing dir=1: ' + msg);
  if (!/root=.*amv-downcode-status/.test(msg)) fail('diag missing real root: ' + msg);
  assertNoBadPythonSpawn(h.spawnLog);
}

async function testResolveDirBeforePython() {
  const h = createWindowsPlatformHarness();
  const root = await h.sandbox.__plat.amvWinResolveTempStatusRoot();
  if (root !== REAL_STATUS) fail('pre-Python dir resolve failed: ' + root);
  const dirCmd = h.files.get(REAL_STATUS + '\\amv-resolve-dir.cmd');
  if (!dirCmd) fail('amv-resolve-dir.cmd missing in real profile dir');
  if (!dirCmd.includes('> "%~dp0amv-dir.out" echo %~dp0')) fail('amv-resolve-dir.cmd body wrong: ' + JSON.stringify(dirCmd));

  const cmdSpawns = h.spawnLog.filter((s) => String(s.executable).toLowerCase() === 'cmd.exe');
  if (!cmdSpawns.length) fail('bootstrap cmd not spawned for dir resolve');
  const bootCmd = String((cmdSpawns[0].args || [])[1] || '');
  if (!bootCmd.includes('call "%APPDATA%\\foobar2000-v2\\amv-downcode-status\\amv-resolve-dir.cmd"')) {
    fail('bootstrap command missing resolve-dir call: ' + bootCmd);
  }
  const dirCallPos = bootCmd.indexOf('amv-resolve-dir.cmd"');
  const pyCallPos = bootCmd.indexOf('amv-py-find.cmd"');
  if (dirCallPos < 0 || pyCallPos < 0 || dirCallPos > pyCallPos) {
    fail('resolve-dir call must precede py-find call in bootstrap command');
  }

  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== PYTHON315) fail('resolver after pre-dir resolve failed: ' + JSON.stringify(py));
  if (h.sandbox.__plat.amvDcStatusRoot() !== REAL_STATUS) fail('status root changed unexpectedly');
}

async function testBootstrapResolvesPythonAndRealRoot() {
  const h = createWindowsPlatformHarness();
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== PYTHON315) fail('bootstrap did not resolve Python315: ' + JSON.stringify(py));

  const statusRoot = h.sandbox.__plat.amvDcStatusRoot();
  if (statusRoot !== REAL_STATUS) fail('unexpected status root: ' + statusRoot);

  const cmdSpawns = h.spawnLog.filter((s) => String(s.executable).toLowerCase() === 'cmd.exe');
  if (!cmdSpawns.length) fail('cmd.exe bootstrap was not spawned');
  const bootCmd = String((cmdSpawns[0].args || [])[1] || '');
  if (!bootCmd.includes('if exist "%APPDATA%\\foobar2000-v2\\amv-downcode-status\\amv-py-find.cmd"')) {
    fail('bootstrap command missing APPDATA profile check: ' + bootCmd);
  }
  if (!bootCmd.includes('call "%APPDATA%\\foobar2000-v2\\amv-downcode-status\\amv-py-find.cmd"')) {
    fail('bootstrap command missing APPDATA profile call: ' + bootCmd);
  }
  if (!bootCmd.includes('if not exist')) fail('bootstrap command missing later-candidate guard: ' + bootCmd);
  if (!bootCmd.includes('%LOCALAPPDATA%\\foobar2000-v2')) fail('bootstrap command missing LOCALAPPDATA candidate');
  if (!bootCmd.includes('%CD%\\profile')) fail('bootstrap command missing portable profile candidate');
  if (!bootCmd.includes('call "%APPDATA%\\foobar2000-v2\\amv-downcode-status\\amv-resolve-dir.cmd"')) {
    fail('bootstrap command missing resolve-dir call: ' + bootCmd);
  }
  if (bootCmd.indexOf('amv-resolve-dir.cmd"') > bootCmd.indexOf('amv-py-find.cmd"')) {
    fail('bootstrap command resolve-dir must come before py-find');
  }

  const resolveDirCmd = h.files.get(REAL_STATUS + '\\amv-resolve-dir.cmd');
  if (!resolveDirCmd) fail('amv-resolve-dir.cmd missing in real profile dir');
  if (!resolveDirCmd.includes('> "%~dp0amv-dir.out" echo %~dp0')) fail('amv-resolve-dir.cmd body wrong');
  const dirOut = h.files.get(REAL_STATUS + '\\amv-dir.out');
  if (dirOut !== REAL_STATUS + '\\') fail('unexpected amv-dir.out content: ' + JSON.stringify(dirOut));

  const probePy = h.files.get(REAL_STATUS + '\\amv-py-probe.py');
  if (!probePy) fail('probe script missing in real profile dir');
  if (!probePy.includes('if sys.version_info[0] != 3:')) fail('probe script missing python3 check');
  if (!probePy.includes("if 'WindowsApps' in e.replace('/', '\\\\'):")) fail('probe script missing WindowsApps check');
  if (!probePy.includes('d = os.path.dirname(os.path.abspath(__file__))')) fail('probe script missing __file__ dir');
  if (!probePy.includes("write(e + '\\n' + d)")) fail('probe script missing exe + dir output');

  const findCmd = h.files.get(REAL_STATUS + '\\amv-py-find.cmd');
  if (!findCmd) fail('bootstrap .cmd missing in real profile dir');
  for (const needle of [
    'set "P=%~dp0amv-py-probe.py"',
    'py -3 -S "%P%"',
    'python -S "%P%"',
    'python3 -S "%P%"',
    '%LOCALAPPDATA%\\Programs\\Python',
    '%ProgramFiles%',
    'C:',
    'dir /b /ad /o-n',
    'if exist "%O%" for %%F in ("%O%") do if %%~zF gtr 0 exit /b 0',
  ]) {
    if (!findCmd.includes(needle)) fail('bootstrap .cmd missing: ' + needle);
  }
  if (/\s-c\s/.test(findCmd)) fail('bootstrap .cmd must never use -c');

  const probeOut = h.files.get(REAL_STATUS + '\\amv-py-probe.out');
  if (probeOut !== PYTHON315 + '\n' + REAL_STATUS) {
    fail('unexpected probe out content: ' + JSON.stringify(probeOut));
  }

  // probe script must be valid Python 3
  const tmpProbe = path.join(root, 'scripts', '.tmp-amv-py-probe.py');
  const tmpCache = path.join(root, 'scripts', '.tmp-amv-pycache');
  fs.writeFileSync(tmpProbe, probePy);
  const pc = spawnSync('python3', ['-m', 'py_compile', tmpProbe], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONPYCACHEPREFIX: tmpCache },
  });
  fs.rmSync(tmpProbe, { force: true });
  fs.rmSync(tmpCache, { recursive: true, force: true });
  if (pc.status !== 0) fail('probe script py_compile failed: ' + (pc.stderr || pc.stdout));

  assertNoBadPythonSpawn(h.spawnLog);

  const cacheRoot = h.sandbox.__plat.amvDcCacheRoot();
  if (/%TEMP%|%profile%/i.test(cacheRoot)) fail('cache root still contains literal env: ' + cacheRoot);
  if (cacheRoot !== PROFILE_DIR + '\\amv-downcode-cache') fail('unexpected cache root: ' + cacheRoot);

  const beforeOps = h.fileOps.length;
  const built = await h.sandbox.__plat.dcBuildPyArgs('status', [], REAL_STATUS + '\\out.json');
  if (!built.py || built.py.exe !== PYTHON315) fail('dcBuildPyArgs py mismatch: ' + JSON.stringify(built));
  const argsJson = JSON.stringify(built.args);
  if (/%TEMP%/i.test(argsJson)) fail('dcBuildPyArgs args contain %TEMP%: ' + argsJson);
  if (/%profile%/i.test(argsJson)) fail('dcBuildPyArgs args contain %profile%: ' + argsJson);
  if (!built.args.includes(REAL_STATUS + '\\amv-downcode.py')) {
    fail('dcBuildPyArgs missing real amv-downcode.py: ' + argsJson);
  }
  const newOps = h.fileOps.slice(beforeOps);
  const scriptWrite = newOps.find((op) => op.method === 'file.write' && op.resolved === REAL_STATUS + '\\amv-downcode.py');
  if (!scriptWrite) fail('amv-downcode.py not written into real root: ' + JSON.stringify(newOps));
  for (const op of newOps) {
    if (op.method === 'file.write' || op.method === 'file.read' || op.method === 'file.mkdir') {
      if (/%TEMP%/i.test(op.path) || /%profile%/i.test(op.path)) {
        fail('post-resolve file op still has literal env: ' + JSON.stringify(op));
      }
    }
  }
}

async function testDirectProbeUsesScriptPathInRealRoot() {
  const h = createWindowsPlatformHarness();
  const hit = await h.sandbox.__plat.amvProbePython('python', []);
  if (!hit || hit.exe !== h.PYTHON315) fail('direct probe fallback did not resolve Python315: ' + JSON.stringify(hit));
  const pySpawns = h.spawnLog.filter((s) => String(s.executable).toLowerCase() === 'python');
  if (!pySpawns.length) fail('direct probe did not spawn python');
  for (const s of pySpawns) {
    const args = (s.args || []).map(String);
    if (args.includes('-c')) fail('direct probe used -c: ' + JSON.stringify(args));
    const si = args.indexOf('-S');
    if (si < 0 || args[si + 1] !== REAL_STATUS + '\\amv-py-probe.py') {
      fail('direct probe not using real script path: ' + JSON.stringify(args));
    }
    if (args.some((a) => /%[A-Za-z_]+%/.test(a))) fail('direct probe contains literal env: ' + JSON.stringify(args));
  }
}

async function testCmdScanNewestPython() {
  const h = createWindowsPlatformHarness({
    installed: { py: false, python: false, python3: false },
    pythonDirs: [PYTHON312_DIR, PYTHON315_DIR],
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== PYTHON315) fail('directory scan did not choose newest Python315: ' + JSON.stringify(py));
}

async function testWindowsAppsRejected() {
  // Bootstrap probe output / direct stdout containing the Store stub must be rejected.
  const h = createWindowsPlatformHarness({
    spawnHandler: (args, { files }) => {
      const exe = String(args.executable || '').toLowerCase();
      if (exe === 'cmd.exe') {
        files.set(REAL_STATUS + '\\amv-py-probe.out', WINDOWS_APPS_STUB + '\n' + REAL_STATUS);
        return { ok: true, success: true, exitCode: 0, stdout: '', data: { success: true, exitCode: 0, stdout: '' } };
      }
      return { ok: true, success: true, exitCode: 0, stdout: WINDOWS_APPS_STUB, data: { success: true, exitCode: 0, stdout: WINDOWS_APPS_STUB } };
    },
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (py) fail('WindowsApps stub should be rejected, got ' + JSON.stringify(py));
}

async function testBootstrapCannotFindProfileDir() {
  const CUSTOM_PROFILE = 'C:\\Users\\penfx\\AppData\\Roaming\\foobar2000-custom';
  const h = createWindowsPlatformHarness({ profileDir: CUSTOM_PROFILE });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (py !== null) fail('expected null when cmd bootstrap cannot find profile dir, got ' + JSON.stringify(py));
  if (!h.files.has(CUSTOM_PROFILE + '\\amv-downcode-status\\amv-py-find.cmd')) {
    fail('bootstrap .cmd should be written under %profile%');
  }
  const msg = h.sandbox.__plat.amvPythonMissingText();
  if (!msg.startsWith('dc.pythonMissing')) fail('missing base python message: ' + msg);
  if (!msg.includes('[') || !msg.includes(']')) fail('missing diag brackets: ' + msg);
  if (!msg.includes('boot=')) fail('diag missing boot=: ' + msg);
  if (!msg.includes('root=')) fail('diag missing root=: ' + msg);
  if (!msg.includes('amv-downcode-status')) fail('diag missing status root name: ' + msg);
  if (!msg.includes('file=0')) fail('diag should show .out file missing: ' + msg);
  if (!msg.includes('dir=0')) fail('diag should show dir resolution failed: ' + msg);
  assertNoBadPythonSpawn(h.spawnLog);
  if (!localImportSrc.includes('amvWinStatusRootDiagText')) {
    fail('local-import must surface unresolved-root diagnostic instead of spawning powershell');
  }
}

async function testPythonMissingDiagOnSpawnFailure() {
  const h = createWindowsPlatformHarness({
    spawnHandler: () => ({ ok: false, success: false, error: 'spawn EACCES' }),
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (py !== null) fail('expected null when all spawns fail with EACCES');
  const msg = h.sandbox.__plat.amvPythonMissingText();
  if (!msg.startsWith('dc.pythonMissing')) fail('missing base python message: ' + msg);
  if (!msg.includes('[') || !msg.includes(']')) fail('missing diag brackets: ' + msg);
  if (!msg.includes('spawn EACCES')) fail('diag missing spawn EACCES: ' + msg);
  if (!/root=/.test(msg)) fail('diag missing root=: ' + msg);
  if (!msg.includes('boot=')) fail('diag missing boot=: ' + msg);
}

async function testFailedResolveDoesNotCacheNullPromise() {
  let spawnCalls = 0;
  const h = createWindowsPlatformHarness({
    spawnHandler: () => {
      spawnCalls++;
      return { ok: false, success: false, error: 'failed' };
    },
  });
  const a = await h.sandbox.__plat.amvResolvePython3();
  if (a !== null) fail('expected null on failed resolve');
  if (h.sandbox.__plat.getPyPromise() !== null) fail('_amvPy3Promise must reset to null after failure');
  const before = spawnCalls;
  const b = await h.sandbox.__plat.amvResolvePython3();
  if (b !== null) fail('expected null on second resolve');
  if (spawnCalls <= before) fail('second resolve should retry after null cache reset');
}

async function testPortablePublicRoot() {
  const PORTABLE_PROFILE = 'D:\\PortableApps\\fb2k\\profile';
  const PUBLIC_ROOT = 'C:\\Users\\Public\\amv-downcode-status';
  const PUBLIC_CACHE = 'C:\\Users\\Public\\amv-downcode-cache';
  const h = createWindowsPlatformHarness({
    profileDir: PORTABLE_PROFILE,
    fileAllowRoots: ['C:\\Users\\Public'],
  });
  const root = await h.sandbox.__plat.amvWinResolveTempStatusRoot();
  if (root !== PUBLIC_ROOT) fail('portable Public root not resolved: ' + root);
  if (/%TEMP%|%profile%/i.test(root)) fail('Public root contains literal env: ' + root);
  if (h.sandbox.__plat.getPubState() !== 'ok') fail('pub state should be ok: ' + h.sandbox.__plat.getPubState());
  if (h.sandbox.__plat.getLocState() !== 'none') fail('loc state should be none: ' + h.sandbox.__plat.getLocState());
  if (h.sandbox.__plat.amvDcCacheRoot() !== PUBLIC_CACHE) {
    fail('Public cache root wrong: ' + h.sandbox.__plat.amvDcCacheRoot());
  }
  if (!h.files.has(PUBLIC_ROOT + '\\amv-rw-test.txt')) fail('Public rw marker missing');
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== PYTHON315) fail('Public root python resolve failed: ' + JSON.stringify(py));
  if (!h.files.has(PUBLIC_ROOT + '\\amv-py-find.cmd')) fail('find cmd not written into Public root');
  if (!h.files.has(PUBLIC_ROOT + '\\amv-py-probe.py')) fail('probe py not written into Public root');
  const findSpawns = h.spawnLog.filter((s) => {
    const exe = String(s.executable || '').toLowerCase();
    const arg = String((s.args || [])[1] || '');
    return exe === 'cmd.exe' && arg.includes(PUBLIC_ROOT + '\\amv-py-find.cmd');
  });
  if (!findSpawns.length) fail('cmd.exe /c call find cmd not spawned for Public root');
  for (const s of h.spawnLog) {
    const argsJson = JSON.stringify(s.args || []);
    if (/%TEMP%|%profile%/i.test(argsJson)) fail('Public spawn arg contains literal env: ' + argsJson);
  }
  assertNoBadPythonSpawn(h.spawnLog);

  vm.runInContext(
    plLocalIsWinFn + '\n' + plLocalStatusRootFn + '\n;globalThis.__plLocal = { plLocalStatusRoot };',
    h.sandbox,
  );
  const importRoot = await h.sandbox.__plLocal.plLocalStatusRoot();
  if (importRoot !== PUBLIC_ROOT) fail('local-import Public root wrong: ' + importRoot);
  const ps1 = importRoot + '\\amv-local-pick.ps1';
  if (ps1 !== PUBLIC_ROOT + '\\amv-local-pick.ps1') fail('local-import ps1 path wrong: ' + ps1);
  if (/%TEMP%|%profile%|%[A-Za-z_]+%/i.test(ps1)) fail('local-import ps1 path contains literal placeholder: ' + ps1);
}

async function testLocationHrefFallback() {
  const PORTABLE_BASE = 'D:\\PortableApps\\fb2k';
  const LOC_ROOT = PORTABLE_BASE + '\\amv-downcode-status';
  const h = createWindowsPlatformHarness({
    profileDir: PORTABLE_BASE + '\\profile',
    fileAllowRoots: [PORTABLE_BASE],
    locationHref: 'file:///D:/PortableApps/fb2k/webview-ui/AppleMusicVinyl/index.html',
  });
  const root = await h.sandbox.__plat.amvWinResolveTempStatusRoot();
  if (root !== LOC_ROOT) fail('location.href root not resolved: ' + root);
  if (/%TEMP%|%profile%/i.test(root)) fail('location root contains literal env: ' + root);
  if (h.sandbox.__plat.getPubState() !== 'fail') fail('pub state should be fail: ' + h.sandbox.__plat.getPubState());
  if (h.sandbox.__plat.getLocState() !== 'ok') fail('loc state should be ok: ' + h.sandbox.__plat.getLocState());
  if (h.sandbox.__plat.amvDcCacheRoot() !== PORTABLE_BASE + '\\amv-downcode-cache') {
    fail('location cache root wrong: ' + h.sandbox.__plat.amvDcCacheRoot());
  }
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== PYTHON315) fail('location root python resolve failed: ' + JSON.stringify(py));
  for (const s of h.spawnLog) {
    const argsJson = JSON.stringify(s.args || []);
    if (/%TEMP%|%profile%/i.test(argsJson)) fail('location spawn arg contains literal env: ' + argsJson);
  }
  assertNoBadPythonSpawn(h.spawnLog);
}

async function testPublicFailLocationNoneFallsBackToProfile() {
  const h = createWindowsPlatformHarness({
    locationHref: 'http://127.0.0.1:8080/index.html',
    fileAllowRoots: ['C:\\Users\\Public'],
    failWriteRoots: ['C:\\Users\\Public'],
  });
  const root = await h.sandbox.__plat.amvWinResolveTempStatusRoot();
  if (root !== REAL_STATUS) fail('profile fallback root wrong: ' + root);
  if (h.sandbox.__plat.getPubState() !== 'fail') fail('pub state should be fail: ' + h.sandbox.__plat.getPubState());
  if (h.sandbox.__plat.getLocState() !== 'none') fail('loc state should be none: ' + h.sandbox.__plat.getLocState());
  const pubWrite = h.fileOps.find((op) => op.method === 'file.write' && op.resolved.toLowerCase().startsWith('c:\\users\\public\\'));
  if (!pubWrite || pubWrite.allowed) fail('expected denied Public file.write attempt: ' + JSON.stringify(pubWrite));
  const diag = h.sandbox.__plat.getDirDiag() || '';
  if (!diag.includes('pub=fail')) fail('dir diag missing pub=fail: ' + diag);
  if (!diag.includes('loc=none')) fail('dir diag missing loc=none: ' + diag);
  if (!diag.includes('ps=fail')) fail('dir diag missing ps=fail: ' + diag);
  if (!diag.includes('boot=')) fail('dir diag missing boot=: ' + diag);
  const cmdSpawns = h.spawnLog.filter((s) => String(s.executable).toLowerCase() === 'cmd.exe');
  if (!cmdSpawns.length) fail('profile bootstrap cmd not spawned');
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== PYTHON315) fail('profile fallback python failed: ' + JSON.stringify(py));
}

async function testUtf16LeBase64() {
  const h = createWindowsPlatformHarness();
  const fn = h.sandbox.__plat.amvUtf16LeBase64;
  if (typeof fn !== 'function') fail('amvUtf16LeBase64 not exported');
  const samples = [
    '',
    'abc',
    'amv-token-123',
    'C:\\Users\\Public\\amv-downcode-status',
    "$t='x' & test",
    'Xin chào 😀',
  ];
  for (const s of samples) {
    const got = fn(s);
    const want = Buffer.from(s, 'utf16le').toString('base64');
    if (got !== want) fail('amvUtf16LeBase64 mismatch for ' + JSON.stringify(s) + ': got=' + got + ' want=' + want);
  }
}

async function testEncodedPowerShellFallback() {
  const PROFILE = 'E:\\CustomAudio\\fb2k\\profile';
  const STATUS = PROFILE + '\\amv-downcode-status';
  const REG_PY = PYTHON315;
  let psInvocations = 0;
  let decodedScript = '';
  let psArgs = null;
  const h = createWindowsPlatformHarness({
    profileDir: PROFILE,
    locationHref: 'http://127.0.0.1:8080/index.html',
    installed: { py: false, python: false, python3: false },
    pythonDirs: [],
    spawnHandler: (args, ctx) => {
      const exe = String(args.executable || '').toLowerCase();
      if (exe === 'powershell.exe' || exe === 'powershell') {
        const a = (args.args || []).map(String);
        const ei = a.indexOf('-EncodedCommand');
        if (ei < 0 || ei + 1 >= a.length) return ctx.spawnError('missing -EncodedCommand', 1);
        psInvocations++;
        psArgs = a;
        for (const arg of a) {
          if (/["'\s]/.test(arg)) fail('powershell arg contains quotes/spaces: ' + JSON.stringify(arg));
        }
        decodedScript = Buffer.from(a[ei + 1], 'base64').toString('utf16le');
        if (/[^\x00-\x7F]/.test(decodedScript)) fail('decoded powershell script is not ASCII');
        const markerPath = STATUS + '\\amv-findme.tmp';
        const token = String(ctx.files.get(markerPath) || '');
        if (!token) fail('marker token file missing at %profile% status dir: ' + markerPath);
        if (!decodedScript.includes(token)) fail('decoded script missing marker token: ' + token);
        for (const needle of ['amv-dir.out', 'amv-py-probe.out', 'PythonCore', 'Wow6432Node', 'foobar2000', 'WindowsApps']) {
          if (!decodedScript.includes(needle)) fail('decoded script missing: ' + needle);
        }
        const probePy = String(ctx.files.get(STATUS + '\\amv-py-probe.py') || '');
        if (!probePy.includes('amv-py-probe.out')) fail('probe script missing in %profile% status dir');
        if (String(ctx.files.get(STATUS + '\\amv-py-probe.out') || '') !== '') fail('probe out was not cleared before PS spawn');
        if (String(ctx.files.get(STATUS + '\\amv-dir.out') || '') !== '') fail('dir out was not cleared before PS spawn');
        // Simulate the script locating the token under E:\...\profile\amv-downcode-status and registry Python.
        ctx.files.set(STATUS + '\\amv-dir.out', STATUS);
        ctx.files.set(STATUS + '\\amv-py-probe.out', REG_PY + '\n' + STATUS);
        return ctx.spawnSuccess(0);
      }
      fail('unexpected spawn in encoded PowerShell test: ' + JSON.stringify(args));
      return ctx.spawnError('unexpected', 1);
    },
  });
  const root = await h.sandbox.__plat.amvWinResolveTempStatusRoot();
  if (root !== STATUS) fail('encoded PowerShell root wrong: ' + root);
  if (/%TEMP%|%profile%/i.test(root)) fail('encoded PowerShell root contains literal env: ' + root);
  if (psInvocations !== 1) fail('expected exactly one powershell spawn, got ' + psInvocations);
  if (!decodedScript || !psArgs) fail('powershell script was not captured');
  const diag = h.sandbox.__plat.getDirDiag() || '';
  if (!diag.includes('pub=fail')) fail('ps diag missing pub=fail: ' + diag);
  if (!diag.includes('loc=none')) fail('ps diag missing loc=none: ' + diag);
  if (!diag.includes('ps=ok')) fail('ps diag missing ps=ok: ' + diag);
  if (h.sandbox.__plat.getPsState() !== 'ok') fail('ps state should be ok: ' + h.sandbox.__plat.getPsState());
  if (h.sandbox.__plat.getPubState() !== 'fail') fail('pub state should be fail');
  if (h.sandbox.__plat.amvDcCacheRoot() !== PROFILE + '\\amv-downcode-cache') {
    fail('ps cache root wrong: ' + h.sandbox.__plat.amvDcCacheRoot());
  }
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== REG_PY) fail('encoded PowerShell registry python resolve failed: ' + JSON.stringify(py));
  if (h.spawnLog.length !== 1) fail('expected only powershell spawn, got ' + h.spawnLog.length + ': ' + JSON.stringify(h.spawnLog));

  // Optional syntax check with pwsh when available.
  const whichPwsh = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8' });
  if (whichPwsh.status === 0) {
    const tmpPs = path.join(path.resolve(import.meta.dirname, '..'), 'scripts', '.tmp-amv-ps-find.ps1');
    fs.writeFileSync(tmpPs, decodedScript, 'utf8');
    const parseCmd = "$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('" + tmpPs.replace(/'/g, "''") + "',[ref]$t,[ref]$e);if($e.Count -gt 0){$e|ForEach-Object{$_.Message};exit 1}";
    const pr = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', parseCmd], { encoding: 'utf8' });
    fs.rmSync(tmpPs, { force: true });
    if (pr.status !== 0) fail('decoded powershell script syntax error: ' + (pr.stdout || '') + (pr.stderr || ''));
  }
}

async function testBundledPythonPreferred() {
  const embedDir = PROFILE_DIR + '\\amv-python';
  const embedExe = embedDir + '\\python.exe';
  const h = createWindowsPlatformHarness({
    pythonDirs: [embedDir, PYTHON315_DIR],
    existingPaths: [embedExe],
    files: { [embedExe]: 'embed' },
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== embedExe) fail('resolver did not prefer bundled python: ' + JSON.stringify(py));
}

async function testBundledPythonPreferredWhenStatusIsPublic() {
  const PORTABLE_PROFILE = 'D:\\PortableApps\\fb2k\\profile';
  const embedDir = PORTABLE_PROFILE + '\\amv-python';
  const embedExe = embedDir + '\\python.exe';
  const h = createWindowsPlatformHarness({
    profileDir: PORTABLE_PROFILE,
    fileAllowRoots: ['C:\\Users\\Public'],
    locationHref: 'file:///D:/PortableApps/fb2k/profile/webview-ui/AppleMusicVinyl/index.html',
    pythonDirs: [embedDir, PYTHON315_DIR],
    existingPaths: [embedExe],
    files: { [embedExe]: 'embed' },
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== embedExe) fail('Public status root hid bundled python: ' + JSON.stringify(py));
  if (h.sandbox.__plat.getWinStatusRoot() !== 'C:\\Users\\Public\\amv-downcode-status') {
    fail('expected Public status root, got ' + h.sandbox.__plat.getWinStatusRoot());
  }
}

async function testMacBehaviorUnchanged() {
  const src = fs.readFileSync(platPath, 'utf8');
  const sandbox = {
    call: async () => ({}),
    callResult: async () => ({}),
    document: { documentElement: { className: '' } },
    navigator: { platform: 'MacIntel', userAgent: 'Macintosh' },
    localStorage: { getItem: () => null, setItem: () => {} },
    DC_SCRIPT: '',
    DC_SCRIPT_HASH_KEY: '',
    T: (k) => k,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(src + '\n;globalThis.__plat = { amvResolvePython3, amvDcCacheRoot, amvDcStatusRoot };', sandbox);
  const py = await sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== '/usr/bin/python3') fail('macOS python path changed: ' + JSON.stringify(py));
  if (sandbox.__plat.amvDcCacheRoot() !== '/tmp/amv-downcode-cache') fail('macOS cache root changed');
  if (sandbox.__plat.amvDcStatusRoot() !== '/tmp/amv-downcode-status') fail('macOS status root changed');
}

await testBootstrapResolvesPythonAndRealRoot();
await testDirectProbeUsesScriptPathInRealRoot();
await testCmdScanNewestPython();
await testWindowsAppsRejected();
await testResolveDirWithoutPython();
await testResolveDirBeforePython();
await testBootstrapCannotFindProfileDir();
await testPythonMissingDiagOnSpawnFailure();
await testFailedResolveDoesNotCacheNullPromise();
await testPortablePublicRoot();
await testLocationHrefFallback();
await testPublicFailLocationNoneFallsBackToProfile();
await testUtf16LeBase64();
await testEncodedPowerShellFallback();
await testBundledPythonPreferred();
await testBundledPythonPreferredWhenStatusIsPublic();
await testMacBehaviorUnchanged();

console.log('OK: test-windows-python-downcode.mjs');
