#!/usr/bin/env node
/**
 * NB-85: Downcode & G-Drive ZIP support — plain + password-protected (ZipCrypto + AES) archives.
 *
 * Uses the real embedded Python helper and real ZIP fixtures (no network):
 *  - direct Python helper checks (gdlist / gdprepare over a local HTTP fixture server)
 *  - real Chrome UI flow (Playwright bridge backed by Node fs + real Python spawn)
 */
import { createServer } from 'node:http';
import { spawn, spawnSync, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'webview-ui/AppleMusicVinyl/index.html');
const SHOT_PATH = process.env.NB85_SHOT || '/tmp/nb85-gdrive-zip-pass.png';
const PY_BIN = process.env.PYTHON || '/usr/bin/python3';
const PASS_GOOD = 'secret123';
const PASS_WRONG = 'wrongpass';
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
  if (i < 0) throw new Error('DC_SCRIPT marker missing in built html');
  const start = i + mark.length;
  const endMark = "        print(json.dumps({'ok': False, 'code': 'api', 'error': 'Lỗi xử lý'}))`;";
  const j = src.indexOf(endMark, start);
  if (j < 0) throw new Error('DC_SCRIPT end marker missing in built html');
  return src.slice(start, j + endMark.length - 2);
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

function find7z() {
  for (const nm of ['7zz', '7z', '7za']) {
    const r = spawnSync('sh', ['-c', 'command -v ' + nm], { encoding: 'utf8' });
    if (r.status === 0 && String(r.stdout || '').trim()) return String(r.stdout).trim();
  }
  for (const p of ['/opt/homebrew/bin/7zz', '/opt/homebrew/bin/7z', '/usr/local/bin/7z', '/usr/local/bin/7zz']) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function makeFixtures(root) {
  const gen = `
import os, sys, zipfile, struct
root = sys.argv[1]
stage = os.path.join(root, 'stage')
os.makedirs(stage, exist_ok=True)
AUDIO = [
    ('01 - Hello.flac', b'fLaC' + b'A' * 12000),
    ('02 - World.wav', b'RIFF' + b'\\x24\\x00\\x00\\x00' + b'WAVEfmt ' + b'B' * 20000),
    ('03 - Song.mp3', b'ID3' + b'C' * 5000),
]
COVER = ('cover.jpg', b'\\xff\\xd8\\xff\\xe0' + b'J' * 300)
stage_album = os.path.join(stage, 'Album')
os.makedirs(stage_album, exist_ok=True)
for name, data in AUDIO + [COVER]:
    with open(os.path.join(stage_album, name), 'wb') as f:
        f.write(data)
with zipfile.ZipFile(os.path.join(root, 'plain.zip'), 'w', zipfile.ZIP_DEFLATED) as zf:
    for name, data in AUDIO + [COVER]:
        zf.writestr('Album/' + name, data)
    zf.writestr('Album/readme.txt', b'junk')
    zf.writestr('__MACOSX/Album/._01 - Hello.flac', b'junk')
with zipfile.ZipFile(os.path.join(root, 'traversal.zip'), 'w', zipfile.ZIP_DEFLATED) as zf:
    zf.writestr('../evil.flac', b'fLaCevil')
    zf.writestr('/abs.wav', b'RIFFevil')
    zf.writestr('safe/../../escape.mp3', b'ID3evil')
    zf.writestr('Album/ok.flac', b'fLaCgood')
    zf.writestr('Album/cover.jpg', b'jpg')
    zf.writestr('__MACOSX/Album/._ok.flac', b'junk')
# Fake AES fixture: central + local method 99 (WinZip AES) with encrypted flag.
with open(os.path.join(root, 'plain.zip'), 'rb') as f:
    data = bytearray(f.read())
i = 0
while True:
    i = data.find(b'PK\\x03\\x04', i)
    if i < 0:
        break
    data[i + 6] |= 1
    data[i + 8:i + 10] = struct.pack('<H', 99)
    i += 4
i = 0
while True:
    i = data.find(b'PK\\x01\\x02', i)
    if i < 0:
        break
    data[i + 8] |= 1
    data[i + 10:i + 12] = struct.pack('<H', 99)
    i += 4
with open(os.path.join(root, 'aes_fake.zip'), 'wb') as f:
    f.write(data)
`;
  const r = spawnSync('python3', ['-c', gen, root], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('fixture generator failed: ' + (r.stderr || r.stdout));
  // Encrypted ZipCrypto fixture via real `zip -e -P`.
  const zipBin = ['/usr/bin/zip', '/opt/homebrew/bin/zip', '/usr/local/bin/zip'].find((p) => fs.existsSync(p)) || 'zip';
  const outZip = path.join(root, 'encrypted.zip');
  const zr = spawnSync(zipBin, ['-q', '-r', '-e', '-P', PASS_GOOD, outZip, '.'], {
    cwd: path.join(root, 'stage'),
    encoding: 'utf8',
  });
  if (zr.status !== 0 || !fs.existsSync(outZip)) {
    throw new Error('could not create encrypted zip via zip -e -P: ' + (zr.stderr || zr.stdout || zr.error));
  }
}

function folderHtml(title, entries) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<html><head><title>' + esc(title) + '</title></head><body>'
    + entries.map((e) => '<div class="flip-entry" id="entry-' + e.id + '">'
      + '<a href="https://drive.google.com/file/d/' + e.id + '/view">open</a>'
      + '<div class="flip-entry-title">' + esc(e.name) + '</div></div>').join('')
    + '</body></html>';
}

function launchPython(wrapperPath, scriptPath, args, cfg, cacheRoot) {
  return new Promise((resolve) => {
    execFile(PY_BIN, ['-S', wrapperPath, scriptPath, ...args], {
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, AMV_DC_CACHE: cacheRoot, NB85_ZIP_CFG: JSON.stringify(cfg) },
      maxBuffer: 1024 * 1024 * 16,
    }, (err, stdout, stderr) => {
      resolve({
        code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0),
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        error: err ? String(err.message || err) : '',
      });
    });
  });
}

function parseJsonOut(res) {
  const lines = String(res.stdout || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]); } catch (e) {}
  }
  return null;
}

function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title, artist, album, duration) => ({
    path: p, absolutePath: p, subsong: 0, title, artist: artist || 'Artist', album: album || 'Album',
    duration: duration || 200, trackNumber: 1, totalTracks: 1, bitrate: 320,
    codec: 'FLAC', format: 'FLAC', sampleRate: 44100,
  });
  const t1 = mk('/music/one.flac', 'One', 'Artist', 'Album', 200);
  const playlists = [{ guid: 'pl-default', name: 'Default Playlist', tracks: [t1] }];
  const state = {
    playlists, activeGuid: 'pl-default', current: t1, playState: 'paused',
    volume: 60, volumeDb: 0, muted: false, listeners: {}, calls: [],
    emit(ev, data) { for (const fn of (this.listeners[ev] || [])) { try { fn(data); } catch (e) {} } },
  };
  window.__mock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method });
      if (method.startsWith('file.') || method === 'shell.spawn') {
        return await window.__nb85NodeInvoke(method, params);
      }
      if (method === 'titleformat.eval') {
        const pat = String(params.pattern || '');
        const cur = state.current || {};
        const map = {
          '[%title%]': cur.title || '', '[%artist%]': cur.artist || '', '[%album artist%]': cur.artist || '',
          '[%album%]': cur.album || '', '[%date%]': '2024', '[%codec%]': cur.codec || 'FLAC',
          '[%bitrate%]': String(cur.bitrate || 320), '[%samplerate%]': String(cur.sampleRate || 44100),
          '[%bitspersample%]': '16', '[$directory(%path%,1)]': cur.album || '',
        };
        return { success: true, result: map[pat] || '' };
      }
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: state.current.duration || 200 };
      if (method === 'playback.getVolume') return { success: true, volume: state.volume, volumeDb: state.volumeDb, muted: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'playback.getOrder') return { success: true, order: 0, shuffle: false, repeat: 'off' };
      if (method === 'playback.getPlaybackMode') return { success: true, mode: 'default' };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'playlist.getAll') return { success: true, playlists: playlists.map((p) => ({
        guid: p.guid, name: p.name, trackCount: p.tracks.length, count: p.tracks.length,
        isActive: p.guid === state.activeGuid, isAutoplaylist: false, isLocked: false,
      })) };
      if (method === 'playlist.getActive') return { success: true, guid: state.activeGuid, name: 'Default Playlist', playlist: { guid: state.activeGuid, name: 'Default Playlist', trackCount: 1 } };
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') return { success: true, guid: state.activeGuid, name: 'Default Playlist', tracks: state.playlists[0].tracks, items: state.playlists[0].tracks, total: 1 };
      if (method === 'playlist.create') return { success: true, guid: 'pl-new' };
      if (method === 'playlist.addPaths') return { success: true, addedCount: (params.paths || []).length };
      if (method === 'library.getStats') return { success: true, count: 1 };
      if (method === 'http.get') return { success: false, error: 'mock' };
      return { success: true };
    },
    on(ev, cb) { if (!state.listeners[ev]) state.listeners[ev] = []; state.listeners[ev].push(cb); },
    off() {},
    addEventListener(ev, cb) { this.on(ev, cb); },
    removeEventListener() {},
  };
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(path.join(ROOT, 'node_modules/playwright-core/index.mjs'))).chromium;
  } catch {
    chromium = (await import('playwright-core')).chromium;
  }
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Users/utninh/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of candidates) {
    if (!fs.existsSync(executablePath)) continue;
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] }); } catch (e) {}
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

async function run() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nb85-zip-test-'));
  const fxRoot = path.join(tmpRoot, 'fixtures');
  const cacheRoot = path.join(tmpRoot, 'cache');
  fs.mkdirSync(fxRoot, { recursive: true });
  makeFixtures(fxRoot);

  const embeddedPath = path.join(tmpRoot, 'embedded_dc.py');
  fs.writeFileSync(embeddedPath, extractDowncodePython(html), 'utf8');
  const wrapperPath = path.join(tmpRoot, 'py_wrapper.py');
  fs.writeFileSync(wrapperPath, `
import sys, os, json, importlib.util
script_path = sys.argv[1]
cmd_args = sys.argv[2:]
spec = importlib.util.spec_from_file_location('dc_embedded', script_path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
cfg = json.loads(os.environ.get('NB85_ZIP_CFG') or '{}')
port = cfg.get('port')
fixtures = cfg.get('fixtures') or {}
folders = cfg.get('folders') or {}
def _download_url(fid, rk=''):
    return 'http://127.0.0.1:%d/download/%s' % (int(port), str(fid))
mod._gd_download_url = _download_url
def _title(fid, rk=''):
    it = fixtures.get(str(fid)) or {}
    return (it.get('title') or it.get('filename') or str(fid)), None
mod._gd_title = _title
def _probe(fid, rk='', title=''):
    it = fixtures.get(str(fid)) or {}
    return ({'size': int(it.get('size') or 0), 'filename': it.get('filename') or it.get('title') or str(fid)}, None)
mod._gd_probe = _probe
def _embedded_text(fid, rk=''):
    if str(fid) in folders:
        return folders[str(fid)], None
    return '<html><head><title>Fixture</title></head><body></body></html>', None
mod._gd_embedded_text = _embedded_text
sys.argv = [script_path] + cmd_args
mod.main()
`, 'utf8');

  const plainZip = path.join(fxRoot, 'plain.zip');
  const encZip = path.join(fxRoot, 'encrypted.zip');
  const travZip = path.join(fxRoot, 'traversal.zip');
  const aesZip = path.join(fxRoot, 'aes_fake.zip');
  const plainSize = fs.statSync(plainZip).size;
  const encSize = fs.statSync(encZip).size;
  const travSize = fs.statSync(travZip).size;
  const aesSize = fs.statSync(aesZip).size;
  const has7z = !!find7z();

  const plainId = 'nb85PlainZipFixture01';
  const encId = 'nb85EncZipFixture0001';
  const folderEncId = 'nb85FolderEncZip0001';
  const travId = 'nb85TravZipFixture001';
  const aesId = 'nb85AesZipFixture0001';
  const folderMultiId = 'nb85FolderMultiZip01';
  const folderSingleId = 'nb85FolderSingleZip1';
  const fixtures = {
    [plainId]: { path: plainZip, size: plainSize, filename: 'Plain Album.zip', title: 'Plain Album.zip' },
    [encId]: { path: encZip, size: encSize, filename: 'Secret Album.zip', title: 'Secret Album.zip' },
    [folderEncId]: { path: encZip, size: encSize, filename: 'Secret Album.zip', title: 'Secret Album.zip' },
    [travId]: { path: travZip, size: travSize, filename: 'Traversal.zip', title: 'Traversal.zip' },
    [aesId]: { path: aesZip, size: aesSize, filename: 'AES Album.zip', title: 'AES Album.zip' },
  };
  const folders = {
    [folderMultiId]: folderHtml('Multi ZIP Folder', [
      { id: folderEncId, name: 'Secret Album.zip' },
      { id: plainId, name: 'Plain Album.zip' },
    ]),
    [folderSingleId]: folderHtml('Single ZIP Folder', [
      { id: plainId, name: 'Plain Album.zip' },
    ]),
  };

  const fullGets = {};
  const server = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/' || u.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (!u.pathname.startsWith('/download/')) { res.writeHead(404); res.end(); return; }
    const fid = decodeURIComponent(u.pathname.slice('/download/'.length));
    const fx = fixtures[fid];
    if (!fx) { res.writeHead(404); res.end(); return; }
    const buf = fs.readFileSync(fx.path);
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
      let start = 0, end = buf.length - 1;
      if (m) {
        if (m[1] === '' && m[2] !== '') { start = Math.max(0, buf.length - parseInt(m[2], 10)); end = buf.length - 1; }
        else { start = parseInt(m[1], 10); end = m[2] ? Math.min(buf.length - 1, parseInt(m[2], 10)) : buf.length - 1; }
      }
      const part = buf.subarray(start, end + 1);
      res.writeHead(206, {
        'Content-Type': 'application/zip', 'Content-Length': part.length,
        'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.length,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': 'attachment; filename="' + fx.filename.replace(/"/g, '') + '"',
      });
      res.end(part);
      return;
    }
    fullGets[fid] = (fullGets[fid] || 0) + 1;
    res.writeHead(200, {
      'Content-Type': 'application/zip', 'Content-Length': buf.length,
      'Accept-Ranges': 'bytes',
      'Content-Disposition': 'attachment; filename="' + fx.filename.replace(/"/g, '') + '"',
    });
    res.end(buf);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const cfg = {
    port,
    fixtures: Object.fromEntries(Object.entries(fixtures).map(([id, f]) => [id, { size: f.size, filename: f.filename, title: f.title }])),
    folders,
  };

  const pyRun = (args) => launchPython(wrapperPath, embeddedPath, args, cfg, cacheRoot);

  let browser = null;
  try {
    // ------------------------------------------------------------------
    section('Direct Python helper (real fixtures over local HTTP)');
    // Plain zip gdlist keeps the fast Range listing path.
    {
      const outPath = path.join(tmpRoot, 'gdlist-plain.json');
      await pyRun(['gdlist', plainId, 'file', '-', outPath]);
      const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      const audio = (j.nodes || []).filter((n) => /\.(flac|wav|mp3)$/i.test(n.name || ''));
      ok(j.ok === true && j.format === 'zip' && !j.pending, 'direct: plain Drive zip gdlist uses fast Range listing', JSON.stringify({ ok: j.ok, format: j.format, pending: j.pending }));
      ok(audio.length === 3 && audio.map((n) => n.name).join('|') === '01 - Hello.flac|02 - World.wav|03 - Song.mp3', 'direct: plain zip lists 3 audio entries with sizes', JSON.stringify(audio.map((n) => [n.name, n.size])));
      ok(audio.every((n) => n.size > 0) && (j.nodes || []).some((n) => /cover\.jpg$/i.test(n.name || '')), 'direct: plain zip sizes + cover entry present');
    }
    // Encrypted zip: gdlist detects flag/method/AES and returns pending archive flow.
    {
      const outPath = path.join(tmpRoot, 'gdlist-enc.json');
      await pyRun(['gdlist', encId, 'file', '-', outPath]);
      const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      ok(j.ok === true && j.pending === true && j.archiveExt === 'zip' && /archive\.zip$/.test(j.archivePath || ''), 'direct: encrypted Drive zip gdlist routes to pending download+extract', JSON.stringify({ ok: j.ok, pending: j.pending, ext: j.archiveExt, archivePath: j.archivePath }));
      ok((fullGets[encId] || 0) === 0, 'direct: encrypted zip listing did not download the whole archive');
    }
    // Plain zip extraction via gdprepare.
    {
      const dir = path.join(tmpRoot, 'direct-plain');
      const archivePath = path.join(dir, 'archive.zip');
      const extractDir = path.join(dir, 'extracted');
      const statusPath = path.join(dir, 'status.json');
      const r = await pyRun(['gdprepare', plainId, '-', archivePath, extractDir, 'zip', String(plainSize), statusPath]);
      const j = parseJsonOut(r);
      ok(!!j && j.ok === true, 'direct: plain zip gdprepare extraction succeeds', r.stderr || r.stdout);
      ok(fs.existsSync(path.join(extractDir, '.amv-gd-complete')), 'direct: plain extraction writes completion marker');
      ok(fs.existsSync(path.join(extractDir, 'Album', '01 - Hello.flac'))
        && fs.existsSync(path.join(extractDir, 'Album', '02 - World.wav'))
        && fs.existsSync(path.join(extractDir, 'Album', '03 - Song.mp3'))
        && fs.existsSync(path.join(extractDir, 'Album', 'cover.jpg')), 'direct: plain extraction keeps audio + cover image');
      ok(fs.statSync(path.join(extractDir, 'Album', '01 - Hello.flac')).size === 12004, 'direct: extracted audio keeps accurate size');
      ok(!fs.existsSync(path.join(extractDir, 'Album', 'readme.txt')) && !fs.existsSync(path.join(extractDir, '__MACOSX')), 'direct: plain extraction filters non-audio junk + __MACOSX');
      const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      ok(status.state === 'done', 'direct: plain status state done');
      ok((fullGets[plainId] || 0) === 1, 'direct: plain archive downloaded exactly once', String(fullGets[plainId]));
    }
    // Path-traversal zip safely skipped.
    {
      const dir = path.join(tmpRoot, 'direct-trav');
      const archivePath = path.join(dir, 'archive.zip');
      const extractDir = path.join(dir, 'extracted');
      const statusPath = path.join(dir, 'status.json');
      const r = await pyRun(['gdprepare', travId, '-', archivePath, extractDir, 'zip', String(travSize), statusPath]);
      const j = parseJsonOut(r);
      ok(!!j && j.ok === true, 'direct: traversal zip extraction completes', r.stderr || r.stdout);
      ok(fs.existsSync(path.join(extractDir, 'Album', 'ok.flac')), 'direct: traversal zip keeps safe audio entry');
      ok(!fs.existsSync(path.join(dir, 'evil.flac')) && !fs.existsSync(path.join(tmpRoot, 'evil.flac')), 'direct: traversal ../evil.flac skipped safely');
      ok(!fs.existsSync(path.join(extractDir, 'evil.flac')) && !fs.existsSync(path.join(extractDir, 'abs.wav')) && !fs.existsSync(path.join(extractDir, 'escape.mp3')), 'direct: absolute/traversal entries not written under extractDir');
    }
    // Password-protected (ZipCrypto) protocol + archive retention + no re-download.
    {
      const dir = path.join(tmpRoot, 'direct-enc');
      const archivePath = path.join(dir, 'archive.zip');
      const extractDir = path.join(dir, 'extracted');
      const statusPath = path.join(dir, 'status.json');
      const marker = path.join(extractDir, '.amv-gd-complete');
      const r1 = await pyRun(['gdprepare', encId, '-', archivePath, extractDir, 'zip', String(encSize), statusPath]);
      const j1 = parseJsonOut(r1);
      ok(!!j1 && j1.ok === false && j1.needPassword === true && j1.encrypted === true && !!j1.fileName, 'direct: encrypted zip without password returns needPassword + encrypted + fileName', r1.stderr || r1.stdout);
      ok(fs.existsSync(archivePath) && fs.statSync(archivePath).size === encSize, 'direct: downloaded encrypted zip is kept after needPassword');
      ok(!fs.existsSync(marker), 'direct: no completion marker after needPassword');
      ok((fullGets[encId] || 0) === 1, 'direct: encrypted archive downloaded exactly once before password', String(fullGets[encId]));
      let statusTxt = fs.readFileSync(statusPath, 'utf8');
      ok(JSON.parse(statusTxt).state === 'needs_password' && !statusTxt.includes(PASS_GOOD) && !statusTxt.includes(PASS_WRONG), 'direct: status says needs_password and has no password text');

      const wrongPassPath = path.join(tmpRoot, 'direct-wrong.pass');
      fs.writeFileSync(wrongPassPath, PASS_WRONG, 'utf8');
      const r2 = await pyRun(['gdprepare', encId, '-', archivePath, extractDir, 'zip', String(encSize), statusPath, wrongPassPath]);
      const j2 = parseJsonOut(r2);
      ok(!!j2 && j2.ok === false && j2.needPassword === true && j2.badPassword === true, 'direct: wrong ZipCrypto password returns badPassword', r2.stderr || r2.stdout);
      ok(!fs.existsSync(wrongPassPath), 'direct: password temp file deleted after wrong attempt');
      ok(fs.existsSync(archivePath) && fs.statSync(archivePath).size === encSize && !fs.existsSync(marker), 'direct: wrong password keeps archive and no marker');
      ok((fullGets[encId] || 0) === 1, 'direct: wrong password did not re-download archive', String(fullGets[encId]));
      statusTxt = fs.readFileSync(statusPath, 'utf8');
      ok(JSON.parse(statusTxt).badPassword === true && !statusTxt.includes(PASS_WRONG) && !statusTxt.includes(PASS_GOOD), 'direct: wrong-password status has no password text');

      const goodPassPath = path.join(tmpRoot, 'direct-good.pass');
      fs.writeFileSync(goodPassPath, PASS_GOOD, 'utf8');
      const r3 = await pyRun(['gdprepare', encId, '-', archivePath, extractDir, 'zip', String(encSize), statusPath, goodPassPath]);
      const j3 = parseJsonOut(r3);
      ok(!!j3 && j3.ok === true, 'direct: correct ZipCrypto password extracts archive', r3.stderr || r3.stdout);
      ok(!fs.existsSync(goodPassPath), 'direct: password temp file deleted after successful extraction');
      ok(fs.existsSync(marker) && fs.existsSync(path.join(extractDir, 'Album', '01 - Hello.flac')) && fs.existsSync(path.join(extractDir, 'Album', 'cover.jpg')), 'direct: extracted encrypted audio + cover written');
      ok(!fs.existsSync(path.join(extractDir, 'Album', 'readme.txt')) && !fs.existsSync(path.join(extractDir, '__MACOSX')), 'direct: encrypted extraction still filters junk');
      ok((fullGets[encId] || 0) === 1, 'direct: correct password reused cached archive without re-download', String(fullGets[encId]));
      statusTxt = fs.readFileSync(statusPath, 'utf8');
      ok(JSON.parse(statusTxt).state === 'done' && !statusTxt.includes(PASS_GOOD), 'direct: final status done with no password text');
      const leaked = walkFiles(tmpRoot).filter((p) => !p.endsWith('.zip') && !p.endsWith('.py')).filter((p) => {
        try { const t = fs.readFileSync(p, 'utf8'); return t.includes(PASS_GOOD) || t.includes(PASS_WRONG); } catch (e) { return false; }
      });
      ok(leaked.length === 0, 'direct: no plaintext password persisted in status/temp files', JSON.stringify(leaked));
    }
    // AES fixture detection / unsupported tool message.
    {
      const dir = path.join(tmpRoot, 'direct-aes');
      const archivePath = path.join(dir, 'archive.zip');
      const extractDir = path.join(dir, 'extracted');
      const statusPath = path.join(dir, 'status.json');
      const r1 = await pyRun(['gdprepare', aesId, '-', archivePath, extractDir, 'zip', String(aesSize), statusPath]);
      const j1 = parseJsonOut(r1);
      ok(!!j1 && j1.needPassword === true, 'direct: AES zip requests password via needPassword', r1.stderr || r1.stdout);
      ok(fs.existsSync(archivePath) && !fs.existsSync(path.join(extractDir, '.amv-gd-complete')), 'direct: AES zip archive kept before password');
      if (!has7z) {
        const passPath = path.join(tmpRoot, 'direct-aes.pass');
        fs.writeFileSync(passPath, PASS_GOOD, 'utf8');
        const r2 = await pyRun(['gdprepare', aesId, '-', archivePath, extractDir, 'zip', String(aesSize), statusPath, passPath]);
        const j2 = parseJsonOut(r2);
        ok(!!j2 && j2.ok === false && j2.code === 'zip_aes' && /AES-256/.test(j2.error || '') && /7-Zip/.test(j2.error || ''), 'direct: AES zip without 7z returns clear AES-256/7-Zip message', JSON.stringify(j2) + ' ' + r2.stderr);
        ok(!fs.existsSync(passPath), 'direct: AES fallback deletes password temp file');
        ok(fs.existsSync(archivePath) && !fs.existsSync(path.join(extractDir, '.amv-gd-complete')), 'direct: AES failure keeps archive, no marker');
        const st = fs.readFileSync(statusPath, 'utf8');
        ok(JSON.parse(st).code === 'zip_aes' && !st.includes(PASS_GOOD), 'direct: AES error status code present without password');
      } else {
        console.log('  SKIP direct: 7z is installed (' + find7z() + '), AES unsupported-message branch not asserted');
      }
    }

    // ------------------------------------------------------------------
    section('Chrome UI flow (real embedded Python + local fixture server)');
    for (const k of Object.keys(fullGets)) delete fullGets[k];
    const spawnArgLog = [];
    const passPaths = [];
    let browserPythonCalls = 0;
    async function nodeInvoke(method, params) {
      params = params || {};
      if (method === 'file.mkdir') {
        try { fs.mkdirSync(params.path, { recursive: true }); return { success: true }; } catch (e) { return { success: false, error: String(e.message || e) }; }
      }
      if (method === 'file.write') {
        try {
          fs.mkdirSync(path.dirname(params.path), { recursive: true });
          fs.writeFileSync(params.path, params.content == null ? '' : String(params.content), 'utf8');
          if (/\.pass$/i.test(params.path)) passPaths.push(params.path);
          return { success: true };
        } catch (e) { return { success: false, error: String(e.message || e) }; }
      }
      if (method === 'file.read') {
        try { return { success: true, content: fs.readFileSync(params.path, 'utf8') }; }
        catch (e) { return { success: false, error: 'ENOENT' }; }
      }
      if (method === 'file.delete') {
        try { fs.rmSync(params.path, { recursive: true, force: true }); } catch (e) {}
        return { success: true };
      }
      if (method === 'file.exists') {
        return { success: true, exists: fs.existsSync(params.path) };
      }
      if (method === 'file.getInfo') {
        try { const st = fs.statSync(params.path); return { success: true, exists: true, size: st.isFile() ? st.size : 0 }; }
        catch (e) { return { success: true, exists: false, size: 0 }; }
      }
      if (method === 'shell.spawn') {
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        spawnArgLog.push(args.join(' '));
        const scriptIdx = args.findIndex((a) => /amv-downcode\.py$/i.test(a));
        if (scriptIdx >= 0) {
          browserPythonCalls++;
          const cmdArgs = args.slice(scriptIdx + 1);
          const res = await launchPython(wrapperPath, embeddedPath, cmdArgs, cfg, cacheRoot);
          return { success: true, exitCode: res.code, stdout: res.stdout, stderr: res.stderr };
        }
        return { success: true, exitCode: 0, stdout: '' };
      }
      return { success: true };
    }

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    await context.exposeFunction('__nb85NodeInvoke', nodeInvoke);
    await context.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith('http://127.0.0.1:') || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
      return route.abort();
    });
    await context.addInitScript(mockInit);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
    await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1100);
    await page.evaluate(() => { if (window.__amvShell && window.__amvShell.closeNowPlaying) window.__amvShell.closeNowPlaying(); });
    await sleep(450);
    await page.click('[data-lib-nav="online-dc"]');
    await sleep(300);

    const openLink = async (url) => {
      await page.fill('#dcCode', url);
      await page.click('#dcSubmit');
    };
    const waitVisible = async (sel, timeout = 40000) => {
      await page.waitForFunction((s) => {
        const el = document.querySelector(s);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return !el.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      }, sel, { timeout });
    };
    const waitTracks = async (n, timeout = 45000) => {
      await page.waitForFunction((want) => document.getElementById('dcItemView').classList.contains('show')
        && document.querySelectorAll('#dcTracks .dcTrk').length >= want, n, { timeout });
    };
    const localStorageDump = () => page.evaluate(() => {
      const o = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        o[k] = localStorage.getItem(k);
      }
      return JSON.stringify(o);
    });

    // Flow 1 — plain direct Drive ZIP keeps fast Range listing, rows + format badges.
    await openLink('https://drive.google.com/file/d/' + plainId + '/view');
    await waitTracks(3);
    const plainUi = await page.evaluate(() => ({
      rows: document.querySelectorAll('#dcTracks .dcTrk').length,
      labels: [...document.querySelectorAll('#dcTracks .dcTrk .iaFmtLbl')].map((e) => e.textContent.trim()),
      sizes: [...document.querySelectorAll('#dcTracks .dcTrk .sz')].map((e) => e.textContent.trim()),
      title: (document.getElementById('dcTitle')?.textContent || '').trim(),
      passHidden: !!document.getElementById('dcPassBox') && document.getElementById('dcPassBox').hidden,
    }));
    ok(plainUi.rows === 3 && plainUi.labels.join('|') === 'FLAC|WAV|MP3', 'UI plain zip: 3 audio rows with FLAC/WAV/MP3 badges', JSON.stringify(plainUi));
    ok(plainUi.sizes.length === 3 && plainUi.sizes.every((s) => s && !/^0/.test(s)), 'UI plain zip: sizes shown accurately', JSON.stringify(plainUi.sizes));
    ok(plainUi.passHidden && /Plain Album/.test(plainUi.title), 'UI plain zip: no password prompt and album title set', JSON.stringify({ title: plainUi.title, passHidden: plainUi.passHidden }));

    // Flow 2 — encrypted direct Drive ZIP: prompt, wrong password, i18n, correct password.
    await openLink('https://drive.google.com/file/d/' + encId + '/view');
    await waitVisible('#dcPassBox');
    await sleep(180);
    const encArchive = path.join(cacheRoot, 'gdrive-' + encId, 'archive.zip');
    const encExtract = path.join(cacheRoot, 'gdrive-' + encId, 'extracted');
    const promptUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      type: document.getElementById('dcPassInput').type,
      value: document.getElementById('dcPassInput').value,
      title: document.getElementById('dcPassTitle')?.textContent.trim() || '',
      file: document.getElementById('dcPassFile')?.textContent.trim() || '',
      unlock: document.getElementById('dcPassSubmit')?.textContent.trim() || '',
      cancel: document.getElementById('dcPassCancel')?.textContent.trim() || '',
      eye: document.getElementById('dcPassEye')?.title || '',
      ph: document.getElementById('dcPassInput')?.placeholder || '',
      msg: document.getElementById('dcMsg')?.textContent.trim() || '',
    }));
    ok(!promptUi.hidden && promptUi.type === 'password' && promptUi.value === '', 'UI encrypted: inline password prompt visible with password input', JSON.stringify(promptUi));
    ok(promptUi.title === 'Giải nén ZIP có mật khẩu' && promptUi.unlock === 'Giải nén' && promptUi.cancel === 'Hủy', 'UI encrypted: VI prompt labels (title / Unlock / Cancel)', JSON.stringify(promptUi));
    ok(promptUi.eye === 'Hiện mật khẩu' && promptUi.ph === 'Nhập mật khẩu ZIP...' && /Secret Album/.test(promptUi.file), 'UI encrypted: eye toggle title, placeholder and zip file name shown', JSON.stringify(promptUi));
    ok(/mật khẩu/i.test(promptUi.msg), 'UI encrypted: message explains ZIP needs password', promptUi.msg);
    ok(fs.existsSync(encArchive) && fs.statSync(encArchive).size === encSize, 'UI encrypted: downloaded .zip is kept, not deleted, while asking password');
    ok(!fs.existsSync(path.join(encExtract, '.amv-gd-complete')), 'UI encrypted: extraction not marked complete before password');
    ok((fullGets[encId] || 0) === 1, 'UI encrypted: archive downloaded exactly once before prompt', String(fullGets[encId]));
    await page.screenshot({ path: SHOT_PATH });
    console.log('  SHOT ' + SHOT_PATH);

    // Eye toggle
    await page.click('#dcPassEye');
    await sleep(100);
    const eye1 = await page.evaluate(() => ({ type: document.getElementById('dcPassInput').type, title: document.getElementById('dcPassEye').title }));
    await page.click('#dcPassEye');
    await sleep(100);
    const eye2 = await page.evaluate(() => ({ type: document.getElementById('dcPassInput').type, title: document.getElementById('dcPassEye').title }));
    ok(eye1.type === 'text' && eye1.title === 'Ẩn mật khẩu' && eye2.type === 'password' && eye2.title === 'Hiện mật khẩu', 'UI encrypted: eye button toggles password visibility + title', JSON.stringify({ eye1, eye2 }));

    // Wrong password -> clear error, focus kept, prompt open, archive kept, no re-download.
    await page.fill('#dcPassInput', PASS_WRONG);
    await page.press('#dcPassInput', 'Enter');
    await page.waitForFunction(() => /Sai mật khẩu/.test(document.getElementById('dcPassErr')?.textContent || ''), null, { timeout: 40000 });
    await sleep(180);
    const wrongUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      err: document.getElementById('dcPassErr')?.textContent.trim() || '',
      focused: document.activeElement === document.getElementById('dcPassInput'),
      inputVal: document.getElementById('dcPassInput')?.value || '',
      footErr: document.getElementById('dcFootMsg')?.classList.contains('err') || false,
    }));
    ok(!wrongUi.hidden && wrongUi.err === 'Sai mật khẩu giải nén, vui lòng thử lại', 'UI encrypted: wrong password shows exact VI error', JSON.stringify(wrongUi));
    ok(wrongUi.focused, 'UI encrypted: wrong password keeps password input focused for retry');
    ok(wrongUi.inputVal === '', 'UI encrypted: wrong password clears the input value');
    ok(fs.existsSync(encArchive) && fs.statSync(encArchive).size === encSize, 'UI encrypted: wrong password keeps downloaded .zip cached');
    ok(!fs.existsSync(path.join(encExtract, '.amv-gd-complete')), 'UI encrypted: wrong password does not mark extraction complete');
    ok((fullGets[encId] || 0) === 1, 'UI encrypted: wrong password does not re-download archive', String(fullGets[encId]));
    ok(!spawnArgLog.join(' ').includes(PASS_WRONG), 'UI encrypted: wrong password never appears in process arguments');
    ok(!(await localStorageDump()).includes(PASS_WRONG), 'UI encrypted: wrong password not persisted in localStorage/history');

    // Live VI <-> EN switch while the prompt + error are visible.
    await page.click('#langSwitch [data-lang-opt="en"]');
    await sleep(380);
    const enUi = await page.evaluate(() => ({
      title: document.getElementById('dcPassTitle')?.textContent.trim() || '',
      unlock: document.getElementById('dcPassSubmit')?.textContent.trim() || '',
      cancel: document.getElementById('dcPassCancel')?.textContent.trim() || '',
      ph: document.getElementById('dcPassInput')?.placeholder || '',
      eye: document.getElementById('dcPassEye')?.title || '',
      err: document.getElementById('dcPassErr')?.textContent.trim() || '',
    }));
    ok(enUi.title === 'Unlock password-protected ZIP' && enUi.unlock === 'Unlock' && enUi.cancel === 'Cancel', 'UI encrypted: prompt relabels to English live', JSON.stringify(enUi));
    ok(enUi.ph === 'Enter ZIP password...' && enUi.eye === 'Show password' && enUi.err === 'Wrong ZIP password, please try again', 'UI encrypted: EN placeholder/eye/error exact', JSON.stringify(enUi));
    await page.click('#langSwitch [data-lang-opt="vi"]');
    await sleep(380);
    const viAgain = await page.evaluate(() => ({
      unlock: document.getElementById('dcPassSubmit')?.textContent.trim() || '',
      err: document.getElementById('dcPassErr')?.textContent.trim() || '',
    }));
    ok(viAgain.unlock === 'Giải nén' && viAgain.err === 'Sai mật khẩu giải nén, vui lòng thử lại', 'UI encrypted: prompt relabels back to Vietnamese live', JSON.stringify(viAgain));

    // Correct password via Enter -> unlocks, hides prompt, populates playable tracks.
    await page.fill('#dcPassInput', PASS_GOOD);
    await page.press('#dcPassInput', 'Enter');
    await waitTracks(3);
    await page.waitForFunction(() => document.getElementById('dcPassBox')?.hidden === true, null, { timeout: 30000 });
    await sleep(200);
    const successUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      rows: document.querySelectorAll('#dcTracks .dcTrk').length,
      labels: [...document.querySelectorAll('#dcTracks .dcTrk .iaFmtLbl')].map((e) => e.textContent.trim()),
      titles: [...document.querySelectorAll('#dcTracks .dcTrk .tt')].map((e) => e.textContent.trim()),
      ready: document.querySelectorAll('#dcTracks .dcTrk .iaFmt.buf-ready').length,
      inputType: document.getElementById('dcPassInput').type,
      value: document.getElementById('dcPassInput').value,
      archives: document.querySelectorAll('#dcArchives .dcZipRow').length,
    }));
    ok(successUi.hidden && successUi.rows === 3 && successUi.labels.join('|') === 'FLAC|WAV|MP3', 'UI encrypted: correct password unlocks + shows 3 tracks with badges', JSON.stringify(successUi));
    ok(successUi.ready === 3 && successUi.titles.some((t) => /Hello/.test(t)) && successUi.value === '' && successUi.inputType === 'password', 'UI encrypted: tracks are ready/playable and password field cleared/reset', JSON.stringify(successUi));
    const encFiles = walkFiles(encExtract).map((p) => path.relative(encExtract, p).replace(/\\/g, '/'));
    ok(fs.existsSync(path.join(encExtract, '.amv-gd-complete'))
      && encFiles.some((f) => /Album\/01 - Hello\.flac$/.test(f))
      && encFiles.some((f) => /Album\/02 - World\.wav$/.test(f))
      && encFiles.some((f) => /Album\/03 - Song\.mp3$/.test(f))
      && encFiles.some((f) => /Album\/cover\.jpg$/.test(f)), 'UI encrypted: audio + cover extracted on disk', JSON.stringify(encFiles));
    ok(!encFiles.some((f) => /readme\.txt|__MACOSX/i.test(f)), 'UI encrypted: junk/__MACOSX filtered on disk');
    ok((fullGets[encId] || 0) === 1, 'UI encrypted: success still used the one downloaded archive', String(fullGets[encId]));
    ok(!spawnArgLog.join(' ').includes(PASS_GOOD), 'UI encrypted: correct password never appears in process arguments');
    const dumpAfter = await localStorageDump();
    ok(!dumpAfter.includes(PASS_GOOD) && !dumpAfter.includes(PASS_WRONG), 'UI encrypted: neither password persisted in localStorage/recent/history', dumpAfter.slice(0, 260));
    ok(passPaths.length > 0 && passPaths.every((p) => !fs.existsSync(p)), 'UI encrypted: temp password files removed from disk', JSON.stringify(passPaths));

    // Flow 3 — Drive folder with multiple .zip archives shows clear ZIP rows; click opens prompt; Cancel works; retry reuses cached archive.
    await openLink('https://drive.google.com/drive/folders/' + folderMultiId);
    await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show')
      && document.querySelectorAll('#dcArchives .dcZipRow').length >= 2, null, { timeout: 40000 });
    const folderUi = await page.evaluate(() => ({
      rows: document.querySelectorAll('#dcTracks .dcTrk').length,
      zips: [...document.querySelectorAll('#dcArchives .dcZipRow')].map((r) => ({
        id: r.dataset.zipId || '',
        text: r.querySelector('.tt')?.textContent.trim() || '',
        badge: r.querySelector('.iaFmtLbl')?.textContent.trim() || '',
        fmt: r.querySelector('.iaFmt')?.textContent.trim() || '',
      })),
      archivesHidden: document.getElementById('dcArchives').hidden,
    }));
    ok(folderUi.zips.length === 2 && folderUi.zips.every((z) => z.badge === 'ZIP'), 'UI folder: shows 2 clear ZIP badge rows', JSON.stringify(folderUi));
    ok(folderUi.zips.some((z) => z.id === folderEncId && /Secret Album\.zip/.test(z.text)) && folderUi.zips.some((z) => z.id === plainId && /Plain Album\.zip/.test(z.text)), 'UI folder: ZIP rows name + data-zip-id for each archive');
    const encRow = await page.$('#dcArchives .dcZipRow[data-zip-id="' + folderEncId + '"]');
    ok(!!encRow, 'UI folder: encrypted ZIP row is clickable');
    if (encRow) await encRow.click();
    await waitVisible('#dcPassBox');
    await sleep(150);
    await page.click('#dcPassCancel');
    await sleep(250);
    const cancelUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      msg: document.getElementById('dcMsg')?.textContent.trim() || '',
      foot: document.getElementById('dcFootMsg')?.textContent.trim() || '',
    }));
    ok(cancelUi.hidden && /Đã hủy giải nén/.test(cancelUi.msg), 'UI folder: Cancel hides prompt and shows cancelled message', JSON.stringify(cancelUi));
    // Re-open folder, click zip again, correct password (cached archive reused).
    await openLink('https://drive.google.com/drive/folders/' + folderMultiId);
    await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show')
      && document.querySelectorAll('#dcArchives .dcZipRow').length >= 2, null, { timeout: 40000 });
    await page.click('#dcArchives .dcZipRow[data-zip-id="' + folderEncId + '"]');
    await waitVisible('#dcPassBox');
    await page.fill('#dcPassInput', PASS_GOOD);
    await page.press('#dcPassInput', 'Enter');
    await waitTracks(3);
    await page.waitForFunction(() => document.getElementById('dcPassBox')?.hidden === true, null, { timeout: 30000 });
    await sleep(180);
    const folderSuccess = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('#dcTracks .dcTrk .iaFmtLbl')].map((e) => e.textContent.trim()),
      zipRows: document.querySelectorAll('#dcArchives .dcZipRow').length,
      archivesHidden: document.getElementById('dcArchives').hidden,
      passHidden: document.getElementById('dcPassBox').hidden,
    }));
    ok(folderSuccess.labels.join('|') === 'FLAC|WAV|MP3' && folderSuccess.passHidden && folderSuccess.zipRows === 0, 'UI folder: clicking encrypted ZIP opens playable album with badges', JSON.stringify(folderSuccess));
    ok((fullGets[folderEncId] || 0) === 1, 'UI folder: Cancel/retry reused cached encrypted archive (no re-download)', String(fullGets[folderEncId]));

    // Flow 4 — single plain ZIP inside a Drive folder auto-opens into playable album.
    await openLink('https://drive.google.com/drive/folders/' + folderSingleId);
    await waitTracks(3);
    const singleUi = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('#dcTracks .dcTrk .iaFmtLbl')].map((e) => e.textContent.trim()),
      zipRows: document.querySelectorAll('#dcArchives .dcZipRow').length,
      passHidden: document.getElementById('dcPassBox').hidden,
    }));
    ok(singleUi.labels.join('|') === 'FLAC|WAV|MP3' && singleUi.zipRows === 0 && singleUi.passHidden, 'UI folder: single ZIP folder auto-opens seamlessly into track list', JSON.stringify(singleUi));

    // Flow 5 — AES fixture: prompts for password (encrypted), then clear AES-256 / 7-Zip message when 7z absent.
    await openLink('https://drive.google.com/file/d/' + aesId + '/view');
    await waitVisible('#dcPassBox');
    await page.fill('#dcPassInput', PASS_GOOD);
    await page.press('#dcPassInput', 'Enter');
    await sleep(500);
    if (!has7z) {
      await page.waitForFunction(() => /AES-256/.test(document.getElementById('dcMsg')?.textContent || ''), null, { timeout: 40000 });
      await sleep(200);
      const aesUi = await page.evaluate(() => ({
        msg: document.getElementById('dcMsg')?.textContent.trim() || '',
        foot: document.getElementById('dcFootMsg')?.textContent.trim() || '',
        passHidden: document.getElementById('dcPassBox')?.hidden === true,
      }));
      ok(/AES-256/.test(aesUi.msg) && /7-Zip/.test(aesUi.msg) && aesUi.passHidden, 'UI AES: clear VI message says AES-256 requires 7-Zip', JSON.stringify(aesUi));
      const aesArchive = path.join(cacheRoot, 'gdrive-' + aesId, 'archive.zip');
      ok(fs.existsSync(aesArchive) && !fs.existsSync(path.join(cacheRoot, 'gdrive-' + aesId, 'extracted', '.amv-gd-complete')), 'UI AES: archive kept, no completion marker');
      ok((fullGets[aesId] || 0) === 1, 'UI AES: archive downloaded once', String(fullGets[aesId]));
      ok(!(await localStorageDump()).includes(PASS_GOOD), 'UI AES: password not persisted');
      ok(!spawnArgLog.join(' ').includes(PASS_GOOD), 'UI AES: password never on command line');
    } else {
      console.log('  SKIP UI AES: 7z installed (' + find7z() + '), unsupported-message branch not asserted');
    }

    ok(pageErrors.length === 0, 'UI: zero uncaught page errors', pageErrors.join(' | '));
    ok(browserPythonCalls > 0, 'UI: real embedded Python helper was executed by the bridge', String(browserPythonCalls));
    await context.close();
  } catch (e) {
    console.error(e);
    failed++;
  }
  server.close();
  if (browser) await browser.close().catch(() => {});
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}
  console.log('\nRESULT: ' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
