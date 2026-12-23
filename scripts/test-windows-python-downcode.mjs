#!/usr/bin/env node
/** NB-63: Windows Downcode/G-Drive Python path and spawn guards in index.html */
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const root = path.resolve(import.meta.dirname, '..');
const htmlPath = path.join(root, 'webview-ui/AppleMusicVinyl/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const platFrag = fs.readFileSync(path.join(import.meta.dirname, 'amv-downcode-platform.fragment.js'), 'utf8');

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

// macOS path keeps /usr/bin/python3
if (!html.includes("exe: '/usr/bin/python3'")) fail('macOS python path missing');

// DC spawn sites use file not -c
if (html.includes("'-c', DC_SCRIPT")) fail('DC_SCRIPT still passed via -c somewhere');
if (!html.includes("dcBuildPyArgs('gdprepare'")) fail('gdprepare not using dcBuildPyArgs');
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

console.log('OK: test-windows-python-downcode.mjs');