#!/usr/bin/env node
/** NB-63 / NB-79: Windows Downcode/G-Drive Python detection (stdout-less spawn, cmd + scan fallbacks) */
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
if (!winBlock.includes("%TEMP%\\\\amv-downcode-cache")) fail('Windows TEMP cache path missing');
if (!/if \(!amvIsWindowsPlatform\(\)\)[\s\S]{0,120}\/usr\/bin\/python3/.test(winBlock)) {
  fail('expected mac-only /usr/bin/python3 branch in resolver');
}
if (!/amvDcCacheRoot\(\).*%TEMP%/.test(winBlock)) fail('missing %TEMP% cache root');
if (!winBlock.includes('dcEnsurePythonScript')) fail('missing script file writer');
if (!winBlock.includes('dcSpawnPython')) fail('missing dcSpawnPython');
if (!winBlock.includes('amvResolvePython3')) fail('missing python resolver');
if (!winBlock.includes('WindowsApps')) fail('missing Store stub skip');
if (!winBlock.includes('amv-py-probe.out')) fail('missing probe output file fallback');
if (!winBlock.includes('amv-py-candidates.out')) fail('missing cmd.exe candidate discovery');
if (!winBlock.includes('_amvPy3Promise = null')) fail('must reset _amvPy3Promise on failed resolve');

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

/** In-memory foobar file + spawn mocks for platform.logic.js */
function createWindowsPlatformHarness(opts = {}) {
  const files = new Map(Object.entries(opts.files || {}));
  const spawnLog = [];
  const PYTHON315 = 'C:\\Users\\penfx\\AppData\\Local\\Programs\\Python\\Python315\\python.exe';
  const WINDOWS_APPS_STUB = 'C:\\Users\\penfx\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe';

  const call = async (method, args) => {
    const p = args && args.path;
    if (method === 'file.mkdir') return {};
    if (method === 'file.write') {
      files.set(p, String(args.content ?? ''));
      return {};
    }
    if (method === 'file.read') {
      return { content: files.has(p) ? files.get(p) : '' };
    }
    if (method === 'file.getInfo') {
      const exists = files.has(p) || (opts.existingPaths || []).includes(p);
      return exists ? { exists: true, size: (files.get(p) || '').length || 1 } : { exists: false };
    }
    if (method === 'file.list') {
      const prefix = String(p).replace(/[/\\]+$/, '') + '\\';
      const items = [];
      const names = new Set();
      for (const key of files.keys()) {
        if (!key.toLowerCase().startsWith(prefix.toLowerCase())) continue;
        const rest = key.slice(prefix.length);
        const seg = rest.split(/[/\\]/)[0];
        if (seg && !names.has(seg)) {
          names.add(seg);
          items.push({ name: seg });
        }
      }
      for (const ent of opts.listItems || []) {
        if (String(ent.root).toLowerCase() === String(p).toLowerCase()) {
          for (const name of ent.names) items.push({ name });
        }
      }
      return { items };
    }
    throw new Error('unexpected call ' + method);
  };

  const callResult = async (method, args) => {
    if (method !== 'shell.spawn') throw new Error('unexpected callResult ' + method);
    spawnLog.push(args);
    if (opts.spawnHandler) return opts.spawnHandler(args, { files, PYTHON315, WINDOWS_APPS_STUB });
    return { ok: true, data: { stdout: PYTHON315 } };
  };

  const src = fs.readFileSync(platPath, 'utf8');
  const sandbox = {
    call,
    callResult,
    document: { documentElement: { className: 'platform-windows' } },
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    localStorage: { getItem: () => null, setItem: () => {} },
    DC_SCRIPT: 'x'.repeat(60000),
    DC_SCRIPT_HASH_KEY: 'amv-dc-hash',
    T: (k) => k,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    src + '\n;globalThis.__plat = { amvProbePython, amvResolvePython3, amvDcStatusRoot, amvWinResolveTempStatusRoot, dcBuildPyArgs, amvPythonMissingText, getPyPromise: () => _amvPy3Promise, getWinStatusRoot: () => _amvWinStatusRoot, getPy3Diag: () => _amvPy3Diag };',
    sandbox,
  );
  return { sandbox, spawnLog, PYTHON315, WINDOWS_APPS_STUB, files };
}

const REAL_TEMP_STATUS = 'C:\\Users\\penfx\\AppData\\Local\\Temp\\amv-downcode-status';
const REAL_PROBE_OUT = REAL_TEMP_STATUS + '\\amv-py-probe.out';

function argsContainLiteralTemp(args) {
  const flat = JSON.stringify(args || []);
  return /%TEMP%/i.test(flat);
}

function simulateProbeInlinePython(args, files, PYTHON315) {
  const idx = (args || []).indexOf('-c');
  if (idx < 0 || idx + 1 >= args.length) return false;
  const code = String(args[idx + 1] || '');
  if (!code.includes('tempfile.gettempdir')) return false;
  files.set(REAL_PROBE_OUT, PYTHON315 + '\n' + REAL_TEMP_STATUS);
  return true;
}

async function testProbeEmptyStdoutProbeFile() {
  const h = createWindowsPlatformHarness({
    spawnHandler: (args, { files, PYTHON315 }) => {
      const exe = String(args.executable).toLowerCase();
      if (exe === 'cmd.exe' && String(args.args[1] || '').startsWith('echo %TEMP%')) {
        return { ok: true, data: { stdout: REAL_TEMP_STATUS } };
      }
      if (exe === 'python') {
        if (argsContainLiteralTemp(args.args)) return { ok: false, data: {} };
        if (simulateProbeInlinePython(args.args, files, PYTHON315)) {
          return { ok: true, data: { success: true } };
        }
      }
      return { ok: true, data: {} };
    },
  });
  const hit = await h.sandbox.__plat.amvProbePython('python', []);
  if (!hit || hit.exe !== h.PYTHON315) fail('probe file fallback did not resolve Python 3.15');
}

async function testWindowsAppsRejected() {
  const h = createWindowsPlatformHarness({
    spawnHandler: (args, { WINDOWS_APPS_STUB }) => {
      const exe = String(args.executable).toLowerCase();
      if (exe === 'cmd.exe') return { ok: true, data: { stdout: REAL_TEMP_STATUS } };
      if (exe === 'python') return { ok: true, data: { stdout: WINDOWS_APPS_STUB } };
      return { ok: false };
    },
  });
  const hit = await h.sandbox.__plat.amvProbePython('python', []);
  if (hit) fail('WindowsApps stub should be rejected');
}

async function testCmdDiscoverPython315() {
  const candOut = REAL_TEMP_STATUS + '\\amv-py-candidates.out';
  let probeStage = 0;
  const h = createWindowsPlatformHarness({
    spawnHandler: (args, { files, PYTHON315 }) => {
      const exe = String(args.executable).toLowerCase();
      if (exe === 'cmd.exe') {
        const script = String(args.args[1] || '');
        if (script.startsWith('echo %TEMP%\\amv-downcode-status') && !script.includes('where')) {
          return { ok: true, data: { stdout: REAL_TEMP_STATUS } };
        }
        if (script.includes('where python')) {
          files.set(candOut, PYTHON315 + '\r\n');
        }
        return { ok: true, data: {} };
      }
      if (argsContainLiteralTemp(args.args)) return { ok: false, data: {} };
      if (['py', 'python', 'python3'].includes(exe)) return { ok: false };
      if (args.executable === PYTHON315 || probeStage++ > 0) {
        simulateProbeInlinePython(args.args, files, PYTHON315);
        return { ok: true, data: { success: true } };
      }
      return { ok: false };
    },
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== h.PYTHON315) fail('cmd.exe / directory fallback did not find Python315');
}

async function testNoLiteralTempInPythonSpawnOrPyArgs() {
  const candOut = REAL_TEMP_STATUS + '\\amv-py-candidates.out';
  const h = createWindowsPlatformHarness({
    files: { [REAL_TEMP_STATUS + '\\amv-downcode.py']: 'x'.repeat(60000) },
    existingPaths: [REAL_TEMP_STATUS + '\\amv-downcode.py'],
    spawnHandler: (args, { files, PYTHON315 }) => {
      const exe = String(args.executable).toLowerCase();
      if (exe === 'python' || exe === 'py' || exe.endsWith('python.exe')) {
        if (argsContainLiteralTemp(args.args)) {
          return { ok: false, data: { stdout: '' } };
        }
      }
      if (exe === 'cmd.exe') {
        const script = String(args.args[1] || '');
        if (script.startsWith('echo %TEMP%\\amv-downcode-status') && !script.includes('where')) {
          return { ok: true, data: { stdout: REAL_TEMP_STATUS } };
        }
        if (script.includes('where python')) {
          files.set(candOut, PYTHON315 + '\r\n');
        }
        return { ok: true, data: {} };
      }
      if (exe === 'py' || exe === 'python' || exe === 'python3') return { ok: false };
      if (args.executable === PYTHON315) {
        simulateProbeInlinePython(args.args, files, PYTHON315);
        return { ok: true, data: { success: true } };
      }
      return { ok: false };
    },
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (!py || py.exe !== h.PYTHON315) fail('strict %TEMP% mock: amvResolvePython3 failed');
  const statusRoot = h.sandbox.__plat.amvDcStatusRoot();
  if (/%TEMP%/i.test(statusRoot)) fail('amvDcStatusRoot still contains literal %TEMP%: ' + statusRoot);
  if (statusRoot !== REAL_TEMP_STATUS) fail('unexpected status root: ' + statusRoot);
  const built = await h.sandbox.__plat.dcBuildPyArgs('status', [], REAL_TEMP_STATUS + '\\out.json');
  const argsJson = JSON.stringify(built.args);
  if (/%TEMP%/i.test(argsJson)) fail('dcBuildPyArgs still contains literal %TEMP%');
}

async function testPythonMissingDiagOnSpawnFailure() {
  const h = createWindowsPlatformHarness({
    spawnHandler: (args) => {
      const exe = String(args.executable).toLowerCase();
      if (exe === 'cmd.exe') {
        return { ok: true, data: { stdout: REAL_TEMP_STATUS } };
      }
      return { ok: false, error: 'spawn EACCES' };
    },
  });
  const py = await h.sandbox.__plat.amvResolvePython3();
  if (py !== null) fail('expected null when all spawns fail with EACCES');
  const msg = h.sandbox.__plat.amvPythonMissingText();
  if (!msg.startsWith('dc.pythonMissing')) fail('missing base python message: ' + msg);
  if (!msg.includes('[') || !msg.includes(']')) fail('missing diag brackets: ' + msg);
  if (!msg.includes('spawn EACCES')) fail('diag missing spawn EACCES: ' + msg);
  if (!/root=/.test(msg)) fail('diag missing root=: ' + msg);
}

async function testFailedResolveDoesNotCacheNullPromise() {
  let spawnCalls = 0;
  const h = createWindowsPlatformHarness({
    spawnHandler: (args) => {
      spawnCalls++;
      if (String(args.executable).toLowerCase() === 'cmd.exe') {
        return { ok: true, data: { stdout: REAL_TEMP_STATUS } };
      }
      return { ok: false };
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

if (!platFrag.includes('tempfile.gettempdir')) fail('platform probe must use tempfile.gettempdir() inline -c probe');
if (!platFrag.includes('_amvWinStatusRoot')) fail('missing _amvWinStatusRoot cache');
if (!platFrag.includes('_amvPy3Diag')) fail('missing _amvPy3Diag');
if (!platFrag.includes('%profile%\\cache\\amv-py-probe.out') && !platFrag.includes("%profile%', 'cache', 'amv-py-probe.out")) {
  fail('missing %profile% probe out fallback');
}

await testProbeEmptyStdoutProbeFile();
await testWindowsAppsRejected();
await testCmdDiscoverPython315();
await testNoLiteralTempInPythonSpawnOrPyArgs();
await testPythonMissingDiagOnSpawnFailure();
await testFailedResolveDoesNotCacheNullPromise();

console.log('OK: test-windows-python-downcode.mjs');