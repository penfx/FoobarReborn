#!/usr/bin/env node
/**
 * NB-97: transfer.it direct links + ZIP download/extract (plain + WinZip AES password).
 */
import { createServer } from 'node:http';
import { spawnSync, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'webview-ui/AppleMusicVinyl/index.html');
const PY_BIN = process.env.PYTHON || '/usr/bin/python3';
const PASS_GOOD = 'secret123';
const XH = 'ragdsOkmFAjS';
const HANDLE = 'hZipFixture01';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg, detail = '') {
  if (cond) { passed++; console.log('  PASS ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg + (detail ? ' -> ' + detail : '')); }
}
function section(name) { console.log('\n[' + name + ']'); }

function extractDowncodePython(src) {
  const mark = 'const DC_SCRIPT = String.raw`';
  const i = src.indexOf(mark);
  if (i < 0) throw new Error('DC_SCRIPT marker missing');
  const start = i + mark.length;
  const endMark = "        print(json.dumps({'ok': False, 'code': 'api', 'error': 'Lỗi xử lý'}))`;";
  const j = src.indexOf(endMark, start);
  if (j < 0) throw new Error('DC_SCRIPT end marker missing');
  return src.slice(start, j + endMark.length - 2);
}

function parseJsonOut(res) {
  const lines = String(res.stdout || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]); } catch (e) {}
  }
  return null;
}

function launchPython(wrapperPath, scriptPath, args, cfg, cacheRoot) {
  return new Promise((resolve) => {
    execFile(PY_BIN, ['-S', wrapperPath, scriptPath, ...args], {
      encoding: 'utf8',
      timeout: 120000,
      env: { ...process.env, AMV_DC_CACHE: cacheRoot, NB97_TI_CFG: JSON.stringify(cfg) },
      maxBuffer: 16 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      resolve({
        code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0),
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

function makePlainZip(root) {
  const stage = path.join(root, 'stage');
  fs.mkdirSync(stage, { recursive: true });
  fs.writeFileSync(path.join(stage, '01 - Hello.flac'), Buffer.alloc(12004, 0x41));
  fs.writeFileSync(path.join(stage, '02 - Song.mp3'), Buffer.alloc(8008, 0x42));
  const zipBin = ['/usr/bin/zip', '/opt/homebrew/bin/zip'].find((p) => fs.existsSync(p)) || 'zip';
  const zr = spawnSync(zipBin, ['-q', '-r', 'plain.zip', '.'], { cwd: stage, encoding: 'utf8' });
  if (zr.status !== 0) throw new Error('zip failed: ' + (zr.stderr || zr.stdout));
  return path.join(stage, 'plain.zip');
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(path.join(ROOT, 'node_modules', 'playwright-core/index.mjs'))).chromium;
  } catch {
    chromium = (await import('playwright-core')).chromium;
  }
  for (const executablePath of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)) {
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] }); } catch (e) {}
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

async function run() {
  section('Build');
  const build = spawnSync('node', ['scripts/build-skin.mjs'], { cwd: ROOT, encoding: 'utf8' });
  ok(build.status === 0, 'build-skin.mjs', build.stderr || build.stdout);
  const html = fs.readFileSync(HTML_PATH, 'utf8');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nb97-ti-'));
  const cacheRoot = path.join(tmpRoot, 'cache');
  const fxRoot = path.join(tmpRoot, 'fx');
  fs.mkdirSync(fxRoot, { recursive: true });
  const plainZip = makePlainZip(fxRoot);
  const plainSize = fs.statSync(plainZip).size;

  const encStage = path.join(fxRoot, 'enc-stage');
  fs.mkdirSync(encStage, { recursive: true });
  fs.writeFileSync(path.join(encStage, 'track.flac'), Buffer.alloc(9000, 0x43));
  const zipBin = ['/usr/bin/zip', '/opt/homebrew/bin/zip'].find((p) => fs.existsSync(p)) || 'zip';
  const encZip = path.join(fxRoot, 'enc.zip');
  const ez = spawnSync(zipBin, ['-q', '-r', '-e', '-P', PASS_GOOD, encZip, '.'], { cwd: encStage, encoding: 'utf8' });
  if (ez.status !== 0) throw new Error('encrypted zip failed');

  const embeddedPath = path.join(tmpRoot, 'dc.py');
  fs.writeFileSync(embeddedPath, extractDowncodePython(html), 'utf8');

  const server = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/zip/plain') {
      const buf = fs.readFileSync(plainZip);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length });
      res.end(buf);
      return;
    }
    if (u.pathname === '/zip/enc') {
      const buf = fs.readFileSync(encZip);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length });
      res.end(buf);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const TI_KEY = Buffer.alloc(32, 0x55).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const cfg = { port, xh: XH, handle: HANDLE, plainSize, encSize: fs.statSync(encZip).size, key: TI_KEY };

  const wrapperPath = path.join(tmpRoot, 'wrap.py');
  fs.writeFileSync(wrapperPath, `
import sys, os, json, importlib.util, base64
script_path = sys.argv[1]
cmd_args = sys.argv[2:]
spec = importlib.util.spec_from_file_location('dc', script_path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
cfg = json.loads(os.environ.get('NB97_TI_CFG') or '{}')
port = int(cfg.get('port') or 0)
xh = str(cfg.get('xh') or '')
handle = str(cfg.get('handle') or '')
key_b64 = str(cfg.get('key') or '')
plain_size = int(cfg.get('plainSize') or 0)
enc_size = int(cfg.get('encSize') or 0)
mode = {'plain': True, 'enc': False}
def _fake_key():
    raw = base64.urlsafe_b64decode(key_b64 + '==')
    return raw

def _cs(xh_in, seq, body, with_x=True):
    if xh_in != xh:
        return {'ok': False, 'code': 'api', 'error': 'bad xh'}
    act = (body[0] if body else {}).get('a', '')
    if act == 'xi':
        title_b64 = base64.urlsafe_b64encode(b'My ZIP Transfer').decode('ascii').rstrip('=')
        sz = plain_size if mode.get('plain') else enc_size
        return {'ok': True, 'data': {'t': title_b64, 'size': [sz, 1, 0], 'pw': 0}}
    if act == 'f':
        name = 'Album.zip' if mode.get('plain') else 'Locked.zip'
        fname_b64 = base64.urlsafe_b64encode(name.encode('utf-8')).decode('ascii').rstrip('=')
        if mode.get('plain'):
            attr = base64.urlsafe_b64encode(b'\\x00' * 4 + b'MEGA' + json.dumps({'n': name}).encode()).decode('ascii')
            node = {'h': handle, 'p': '', 't': 0, 'a': attr, 'k': key_b64, 's': plain_size, 'ts': 1}
        else:
            attr = base64.urlsafe_b64encode(b'\\x00' * 4 + b'MEGA' + json.dumps({'n': name}).encode()).decode('ascii')
            node = {'h': handle, 'p': '', 't': 0, 'a': attr, 'k': key_b64, 's': enc_size, 'ts': 1}
        return {'ok': True, 'data': {'f': [node]}}
    if act == 'g':
        url = 'http://127.0.0.1:%d/zip/%s' % (port, 'plain' if mode.get('plain') else 'enc')
        sz = plain_size if mode.get('plain') else enc_size
        return {'ok': True, 'data': {'g': url, 's': sz}}
    return {'ok': False, 'code': 'api', 'error': 'unknown act'}
mod._cs = _cs

def _decrypt_attr(a, key16):
    return 'Album.zip' if mode.get('plain') else 'Locked.zip'

mod._decrypt_attr = _decrypt_attr
_real_get = mod.cmd_get
def cmd_get(xh_in, handle_in, key_in, outpath, status_path, expected_size):
    g = _cs(xh_in, 3, [{'a': 'g', 'n': handle_in, 'g': 1, 'ssl': 1}], True)
    if not g.get('ok'):
        return g
    url = str((g.get('data') or {}).get('g') or '')
    if url.startswith('http://127.0.0.1'):
        import urllib.request
        data = urllib.request.urlopen(url, timeout=60).read()
        os.makedirs(os.path.dirname(outpath) or '.', exist_ok=True)
        with open(outpath, 'wb') as w:
            w.write(data)
        if status_path:
            mod._status_job(status_path, {'state': 'done', 'size': len(data), 'got': len(data), 'total': len(data)})
        return {'ok': True, 'out': outpath, 'size': len(data)}
    return _real_get(xh_in, handle_in, key_in, outpath, status_path, expected_size)
mod.cmd_get = cmd_get
sys.argv = [script_path] + cmd_args
mod.main()
`, 'utf8');

  const pyRun = (args, envExtra) => launchPython(wrapperPath, embeddedPath, args, cfg, cacheRoot);

  section('resolve_input');
  {
    const outPath = path.join(tmpRoot, 'resolve.json');
    await pyRun(['resolve_input', 'https://transfer.it/t/' + XH + '/', outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok && j.kind === 'transfer' && j.xh === XH, 'accepts direct transfer.it URL with trailing slash', JSON.stringify(j));
    ok(j.link === 'https://transfer.it/t/' + XH, 'canonical link', j.link);
  }
  {
    const outPath = path.join(tmpRoot, 'resolve-www.json');
    await pyRun(['resolve_input', 'www.transfer.it/t/' + XH + '?utm=1', outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok && j.kind === 'transfer', 'accepts www.transfer.it with query', JSON.stringify(j));
  }

  section('list + tiprepare plain zip');
  {
    const outPath = path.join(tmpRoot, 'list-plain.json');
    await pyRun(['list', XH, outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok && j.pending === true && j.transferHandle === HANDLE, 'single zip transfer returns pending', JSON.stringify({ pending: j.pending, h: j.transferHandle }));
    const dir = path.join(tmpRoot, 'prep-plain');
    const archivePath = j.archivePath;
    const extractDir = j.extractDir;
    const statusPath = path.join(dir, 'st.json');
    fs.mkdirSync(dir, { recursive: true });
    const r = await pyRun(['tiprepare', XH, HANDLE, TI_KEY, archivePath, extractDir, 'zip', String(plainSize), statusPath]);
    const prep = parseJsonOut(r);
    ok(prep && prep.ok, 'tiprepare plain zip', r.stderr || r.stdout);
    ok(fs.existsSync(path.join(extractDir, '01 - Hello.flac')), 'extracted flac track');
    const out2 = path.join(tmpRoot, 'list-after.json');
    await pyRun(['list', XH, out2]);
    const lx = JSON.parse(fs.readFileSync(out2, 'utf8'));
    ok(lx.ok && !lx.pending && (lx.nodes || []).length >= 2, 'list after extract exposes audio nodes', JSON.stringify({ pending: lx.pending, nodes: (lx.nodes || []).map((t) => t.name || t.path) }));
  }

  section('encrypted zip password flow');
  {
    fs.writeFileSync(wrapperPath, fs.readFileSync(wrapperPath, 'utf8').replace("mode = {'plain': True, 'enc': False}", "mode = {'plain': False, 'enc': True}"));
    fs.rmSync(cacheRoot, { recursive: true, force: true });
    const outPath = path.join(tmpRoot, 'list-enc.json');
    await pyRun(['list', XH, outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok && j.pending, 'encrypted zip list pending', JSON.stringify(j));
    const statusPath = path.join(tmpRoot, 'st-enc.json');
    const passPath = path.join(tmpRoot, 'bad.pass');
    fs.writeFileSync(passPath, 'wrong');
    const r1 = await pyRun(['tiprepare', XH, HANDLE, TI_KEY, j.archivePath, j.extractDir, 'zip', String(j.archiveSize || 0), statusPath, passPath]);
    const bad = parseJsonOut(r1);
    ok(bad && bad.ok === false, 'wrong password rejected', JSON.stringify(bad));
    const st1 = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(st1.needPassword && st1.badPassword, 'status needs_password + badPassword', JSON.stringify(st1));
    const passGood = path.join(tmpRoot, 'good.pass');
    fs.writeFileSync(passGood, PASS_GOOD);
    const r2 = await pyRun(['tiprepare', XH, HANDLE, TI_KEY, j.archivePath, j.extractDir, 'zip', String(j.archiveSize || 0), statusPath, passGood]);
    const good = parseJsonOut(r2);
    ok(good && good.ok, 'correct password unlocks', r2.stderr || r2.stdout);
    ok(fs.existsSync(path.join(j.extractDir, 'track.flac')), 'encrypted zip extracted track');
  }

  section('Built bundle');
  ok(html.includes("cmd == 'tiprepare'") && html.includes('cmd_tilist'), 'index.html embeds transfer.it zip commands');

  section('Playwright smoke');
  let browser = null;
  const errors = [];
  try {
    const uiSrv = createServer((req, res) => {
      if (req.url === '/' || req.url.startsWith('/index')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => uiSrv.listen(0, '127.0.0.1', r));
    const uiPort = uiSrv.address().port;
    browser = await launchBrowser();
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push('pageerror:' + e.message));
    page.on('console', (msg) => {
      const t = msg.text() || '';
      if (msg.type() === 'error' && !/Failed to load resource.*404/i.test(t)) errors.push('console:' + t);
    });
    await page.addInitScript(() => {
      window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
      window.__AMV_OTA_APPLY_DELAY_MS = 60000;
    });
    await page.goto('http://127.0.0.1:' + uiPort + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
    const ph = await page.getAttribute('#dcCode', 'placeholder');
    ok(ph && (ph.includes('transfer.it') || ph.includes('Transfer')), 'placeholder mentions transfer.it');
    uiSrv.close();
  } finally {
    if (browser) await browser.close();
  }
  ok(errors.length === 0, 'zero pageerror and zero console.error', errors.join(' | '));

  server.close();
  section('Summary');
  console.log('Passed:', passed, 'Failed:', failed);
  if (failures.length) {
    console.log('Failures:', failures.join('; '));
    process.exit(1);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});