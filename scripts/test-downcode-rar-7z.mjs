#!/usr/bin/env node
/**
 * NB-98: .rar / .7z archive support for Downcode & G-Drive (transfer.it + Google Drive).
 *
 * Covers:
 *  - transfer.it single .rar/.7z pending + mixed archive rows (t:2) + tilist ext
 *  - Google Drive folder .rar/.7z archive rows + direct file pending
 *  - mocked extractor binaries: exact non-interactive flags, password protocol
 *    (needPassword -> badPassword -> success), archive retention, traversal/symlink filter
 *  - real macOS bsdtar extraction of plain .rar/.7z fixtures
 *  - missing extractor / bsdtar-only encrypted hints
 *  - Playwright UI: Glass Progress Card -> #dcPassBox (generic archive wording) -> tracks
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
const XH = 'ragdsOkmFAjS';
const MIXED_XH = 'xhMixedRarUI';
const HANDLE = 'hRarFixture01';
const PASS_GOOD = '-Rar!Pass 7z@#';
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

function folderHtml(title, entries) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<html><head><title>' + esc(title) + '</title></head><body>'
    + entries.map((e) => '<div class="flip-entry" id="entry-' + e.id + '">'
      + '<a href="https://drive.google.com/file/d/' + e.id + '/view">open</a>'
      + '<div class="flip-entry-title">' + esc(e.name) + '</div></div>').join('')
    + '</body></html>';
}

function launchPython(wrapperPath, scriptPath, args, cfg, cacheRoot, extraEnv) {
  return new Promise((resolve) => {
    execFile(PY_BIN, ['-S', wrapperPath, scriptPath, ...args], {
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, AMV_DC_CACHE: cacheRoot, NB98_CFG: JSON.stringify(cfg), ...(extraEnv || {}) },
      maxBuffer: 16 * 1024 * 1024,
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

function makeMockTool(binDir, name, kind, mode, expectedPass, logPath) {
  fs.mkdirSync(binDir, { recursive: true });
  const p = path.join(binDir, name);
  const script = `#!/usr/bin/python3
import sys, os, json, time, shutil
kind = ${JSON.stringify(kind)}
mode = ${JSON.stringify(mode)}
expected = ${JSON.stringify(expectedPass)}
log_path = ${JSON.stringify(logPath)}
args = sys.argv[1:]
try:
    stdin_data = os.read(0, 1)
    stdin_eof = (stdin_data == b'')
except Exception:
    stdin_eof = False
with open(log_path, 'a', encoding='utf-8') as f:
    f.write(json.dumps({'tool': os.path.basename(sys.argv[0]), 'kind': kind, 'args': args, 'stdin_eof': stdin_eof}) + '\\n')
if mode == 'hang':
    time.sleep(20)
    sys.exit(0)
archive = ''
extract_dir = ''
pwd = None
ok_args = False
if kind == 'unar':
    if len(args) >= 7 and args[0] == '-f' and args[1] == '-q' and args[2] == '-p' and args[4] == '-o':
        pwd = args[3]; extract_dir = args[5]; archive = args[6]; ok_args = True
elif kind == '7z':
    if len(args) == 6 and args[0] == 'x' and args[1] == '-y' and args[2] == '-bd' and args[3].startswith('-p') and args[4].startswith('-o'):
        pwd = args[3][2:]; extract_dir = args[4][2:]; archive = args[5]; ok_args = True
elif kind == 'unrar':
    if len(args) == 6 and args[0] == 'x' and args[1] == '-y' and args[2] == '-o+' and args[3].startswith('-p'):
        pwd = args[3][2:]; archive = args[4]; extract_dir = args[5].rstrip('/'); ok_args = True
elif kind == 'bsdtar':
    if len(args) == 5 and args[0] == '-x' and args[1] == '-f' and args[3] == '-C':
        archive = args[2]; extract_dir = args[4]; ok_args = True
if not ok_args:
    sys.stderr.write('mock ' + kind + ': bad args ' + repr(args) + '\\n')
    sys.exit(90)
if mode == 'bsdtar_enc':
    sys.stderr.write('ERROR: Encrypted file is unsupported\\n')
    sys.exit(1)
if mode == 'enc':
    if pwd is None or pwd in ('', '-'):
        sys.stderr.write('Enter password for encrypted archive\\n')
        sys.exit(1)
    if pwd != expected:
        sys.stderr.write('ERROR: Wrong password\\n')
        sys.exit(1)
sys.stdout.write('Extracting with ' + kind + '\\n')
if not os.path.isdir(extract_dir):
    os.makedirs(extract_dir, exist_ok=True)
files = {
    'Album A/01 - Hello.flac': b'FLAC' * 200,
    'Album A/02 - Song.mp3': b'MP3' * 120,
    'Album A/cover.jpg': b'JPG' * 60,
    'Album B/01 - Two.mp3': b'TWO' * 100,
    '__MACOSX/Album A/._01 - Hello.flac': b'JUNK',
}
for rel, data in files.items():
    dest = os.path.normpath(os.path.join(extract_dir, rel))
    try:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, 'wb') as w:
            w.write(data)
    except Exception:
        pass
try:
    escape = os.path.normpath(os.path.join(extract_dir, '..', '..', 'escaped-outside.mp3'))
    os.makedirs(os.path.dirname(escape), exist_ok=True)
    with open(escape, 'wb') as w:
        w.write(b'ESCAPED')
    outside_link = os.path.normpath(os.path.join(extract_dir, '..', 'outside-link.mp3'))
    with open(outside_link, 'wb') as w:
        w.write(b'OUTSIDE')
    os.symlink(outside_link, os.path.join(extract_dir, 'Album A', 'escape-link.mp3'))
except Exception:
    pass
sys.exit(0)
`;
  fs.writeFileSync(p, script, { mode: 0o755 });
  return p;
}

function readToolsLog(logPath) {
  if (!fs.existsSync(logPath)) return [];
  return fs.readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
}

// Minimal real RAR4 (store method) builder for macOS bsdtar plain .rar fixture.
function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function rarHeaderCrc(partial) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(crc32(partial) & 0xffff, 0);
  return b;
}
function buildRar4Store(entries) {
  const parts = [Buffer.from('526172211a0700', 'hex')];
  {
    const partial = Buffer.alloc(11);
    partial.writeUInt8(0x73, 0);
    partial.writeUInt16LE(0, 1);
    partial.writeUInt16LE(13, 3);
    partial.writeUInt16LE(0, 5);
    partial.writeUInt32LE(0, 7);
    parts.push(rarHeaderCrc(partial), partial);
  }
  for (const ent of entries) {
    const nameBuf = Buffer.from(ent.name, 'utf8');
    const data = Buffer.isBuffer(ent.data) ? ent.data : Buffer.from(String(ent.data), 'utf8');
    const partial = Buffer.alloc(30 + nameBuf.length);
    partial.writeUInt8(0x74, 0);
    partial.writeUInt16LE(0x8000, 1);
    partial.writeUInt16LE(32 + nameBuf.length, 3);
    partial.writeUInt32LE(data.length, 5);
    partial.writeUInt32LE(data.length, 9);
    partial.writeUInt8(3, 13);
    partial.writeUInt32LE(crc32(data), 14);
    partial.writeUInt32LE(0, 18);
    partial.writeUInt8(20, 22);
    partial.writeUInt8(0x30, 23);
    partial.writeUInt16LE(nameBuf.length, 24);
    partial.writeUInt32LE(0, 26);
    nameBuf.copy(partial, 30);
    parts.push(rarHeaderCrc(partial), partial, data);
  }
  {
    const partial = Buffer.alloc(5);
    partial.writeUInt8(0x7b, 0);
    partial.writeUInt16LE(0x4000, 1);
    partial.writeUInt16LE(7, 3);
    parts.push(rarHeaderCrc(partial), partial);
  }
  return Buffer.concat(parts);
}

async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(path.join(ROOT, 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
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

function uiMockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title) => ({
    path: p, absolutePath: p, subsong: 0, title, artist: 'Artist', album: 'Album',
    duration: 200, trackNumber: 1, totalTracks: 1, bitrate: 320, codec: 'FLAC', format: 'FLAC', sampleRate: 44100,
  });
  const t1 = mk('/music/one.flac', 'One');
  const playlists = [{ guid: 'pl-default', name: 'Default Playlist', tracks: [t1] }];
  const state = {
    playlists, activeGuid: 'pl-default', current: t1, playState: 'paused',
    volume: 60, volumeDb: 0, muted: false, listeners: {}, calls: [],
  };
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method });
      if (method.startsWith('file.') || method === 'shell.spawn') {
        return await window.__nb98NodeInvoke(method, params);
      }
      if (method === 'titleformat.eval') return { success: true, result: '' };
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 60, volumeDb: 0, muted: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'playback.getOrder') return { success: true, order: 0, shuffle: false, repeat: 'off' };
      if (method === 'playback.getPlaybackMode') return { success: true, mode: 'default' };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'playlist.getAll') return { success: true, playlists: [{ guid: 'pl-default', name: 'Default Playlist', trackCount: 1, count: 1, isActive: true, isAutoplaylist: false, isLocked: false }] };
      if (method === 'playlist.getActive') return { success: true, guid: 'pl-default', name: 'Default Playlist', playlist: { guid: 'pl-default', name: 'Default Playlist', trackCount: 1 } };
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') return { success: true, guid: 'pl-default', name: 'Default Playlist', tracks: playlists[0].tracks, items: playlists[0].tracks, total: 1 };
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

async function run() {
  section('Build');
  const build = spawnSync('node', ['scripts/build-skin.mjs'], { cwd: ROOT, encoding: 'utf8' });
  ok(build.status === 0, 'build-skin.mjs', build.stderr || build.stdout);
  const html = fs.readFileSync(HTML_PATH, 'utf8');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nb98-rar7z-'));
  const cacheRoot = path.join(tmpRoot, 'cache');
  const embeddedPath = path.join(tmpRoot, 'dc.py');
  fs.writeFileSync(embeddedPath, extractDowncodePython(html), 'utf8');
  const wrapperPath = path.join(tmpRoot, 'wrap.py');
  fs.writeFileSync(wrapperPath, `
import sys, os, json, importlib.util, base64
script_path = sys.argv[1]
cmd_args = sys.argv[2:]
spec = importlib.util.spec_from_file_location('dc98', script_path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
cfg = json.loads(os.environ.get('NB98_CFG') or '{}')
if os.environ.get('NB98_NO_TOOLS'):
    mod._gd_find_tool = lambda ext: ''
if os.environ.get('NB98_FORCE_BSDTAR'):
    mod._gd_find_tool = lambda ext: '/usr/bin/bsdtar'
fixtures = cfg.get('gd') or {}
folders = cfg.get('folders') or {}
def _gd_title(fid, rk=''):
    it = fixtures.get(str(fid)) or {}
    return (it.get('title') or it.get('filename') or str(fid)), None
mod._gd_title = _gd_title
def _gd_probe(fid, rk='', title=''):
    it = fixtures.get(str(fid)) or {}
    return ({'size': int(it.get('size') or 0), 'filename': it.get('filename') or it.get('title') or str(fid)}, None)
mod._gd_probe = _gd_probe
def _gd_embedded_text(fid, rk=''):
    if str(fid) in folders:
        return folders[str(fid)], None
    return '<html><head><title>Fixture</title></head><body></body></html>', None
mod._gd_embedded_text = _gd_embedded_text
def _cs(xh_in, seq, body, with_x=True):
    act = (body[0] if body else {}).get('a', '')
    t = (cfg.get('ti') or {}).get(str(xh_in)) or {}
    if act == 'xi':
        title_b64 = base64.urlsafe_b64encode(str(t.get('title') or 'Transfer').encode()).decode().rstrip('=')
        return {'ok': True, 'data': {'t': title_b64, 'size': [int(t.get('size') or 0), len(t.get('nodes') or []), 0], 'pw': 0}}
    if act == 'f':
        arr = []
        for n in (t.get('nodes') or []):
            a = base64.urlsafe_b64encode(str(n.get('name') or '').encode()).decode().rstrip('=')
            k = n.get('key') or base64.urlsafe_b64encode(b'K' * 32).decode().rstrip('=')
            arr.append({'h': n.get('h'), 'p': n.get('p') or '', 't': int(n.get('t') or 0), 'a': a, 'k': k, 's': int(n.get('size') or 0), 'ts': 1})
        return {'ok': True, 'data': {'f': arr}}
    return {'ok': False, 'code': 'api', 'error': 'unknown act'}
mod._cs = _cs
def _decrypt_attr(a, key16):
    try:
        pad = '=' * (-len(a) % 4)
        return base64.urlsafe_b64decode(str(a) + pad).decode('utf-8', 'replace')
    except Exception:
        return ''
mod._decrypt_attr = _decrypt_attr
sys.argv = [script_path] + cmd_args
mod.main()
`, 'utf8');

  const gdFixtures = {
    gdRarFixture000001: { filename: '(1975-2023) Michael Bolton - 24 Albums.rar', title: '(1975-2023) Michael Bolton - 24 Albums.rar', size: 2540000000 },
    gd7zFixture00000001: { filename: 'Big Collection.7z', title: 'Big Collection.7z', size: 1500000000 },
  };
  const folderId = 'gdFolderMixedArchive1';
  const folders = {
    [folderId]: folderHtml('Mixed Drive Folder', [
      { id: 'gdAudioFile00000001', name: '01 - Track.mp3' },
      { id: 'gdRarFixture000001', name: 'Albums.rar' },
      { id: 'gd7zFixture00000001', name: 'Collection.7z' },
      { id: 'gdZipFile000000001', name: 'Archive.zip' },
      { id: 'gdTxtFile000000001', name: 'notes.txt' },
    ]),
  };
  const tiConfig = {
    [XH]: {
      title: '(1975-2023) Michael Bolton - 24 Albums (MP3~320k)',
      size: 2540000000,
      nodes: [{ h: HANDLE, p: '', t: 0, name: '(1975-2023) Michael Bolton - 24 Albums (MP3~320k).rar', size: 2540000000 }],
    },
    xhSingle7z: {
      title: 'Single 7z Transfer',
      size: 1500000000,
      nodes: [{ h: 'h7zFixture01', p: '', t: 0, name: 'Big Collection.7z', size: 1500000000 }],
    },
    xhMixedArc: {
      title: 'Mixed Transfer',
      size: 300000000,
      nodes: [
        { h: 'hAudio001', p: '', t: 0, name: '01 - Track.mp3', size: 8000000 },
        { h: 'hRarRow01', p: '', t: 0, name: 'Albums.rar', size: 200000000 },
        { h: 'h7zRow0001', p: '', t: 0, name: 'Collection.7z', size: 92000000 },
        { h: 'hZipRow001', p: '', t: 0, name: 'Classics.zip', size: 1000000 },
      ],
    },
  };
  const cfg = { gd: gdFixtures, folders, ti: tiConfig };
  const pyRun = (args, extraEnv) => launchPython(wrapperPath, embeddedPath, args, cfg, cacheRoot, extraEnv);

  // ------------------------------------------------------------------
  section('transfer.it listing (.rar/.7z single + mixed + tilist)');
  let singleRarPending = null;
  {
    const outPath = path.join(tmpRoot, 'list-rar.json');
    await pyRun(['list', XH, outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    singleRarPending = j;
    ok(j.ok === true && j.pending === true && j.archiveExt === 'rar', 'single .rar transfer returns pending with archiveExt rar', JSON.stringify(j));
    ok(String(j.archivePath || '').endsWith('/archive.rar'), 'single .rar cache path uses archive.rar', j.archivePath);
    ok(j.transferHandle === HANDLE && /Michael Bolton/.test(j.title || '') && !/\.rar$/i.test(j.title || ''), 'single .rar title is stripped base title', JSON.stringify({ title: j.title, handle: j.transferHandle }));
  }
  {
    const outPath = path.join(tmpRoot, 'list-7z.json');
    await pyRun(['list', 'xhSingle7z', outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok === true && j.pending === true && j.archiveExt === '7z', 'single .7z transfer returns pending with archiveExt 7z', JSON.stringify(j));
    ok(String(j.archivePath || '').endsWith('/archive.7z'), 'single .7z cache path uses archive.7z', j.archivePath);
  }
  {
    const outPath = path.join(tmpRoot, 'list-mixed.json');
    await pyRun(['list', 'xhMixedArc', outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok === true && !j.pending, 'mixed transfer returns listing (not pending)', JSON.stringify({ ok: j.ok, pending: j.pending }));
    const rows = (j.nodes || []).filter((n) => n.t === 2);
    const rar = rows.find((n) => /\.rar$/i.test(n.name || ''));
    const seven = rows.find((n) => /\.7z$/i.test(n.name || ''));
    const zip = rows.find((n) => /\.zip$/i.test(n.name || ''));
    ok(!!rar && rar.ext === 'rar' && rar.transfer && rar.transfer.mode === 'archive', 'mixed transfer exposes clickable .rar row (t:2, ext rar)', JSON.stringify(rar));
    ok(!!seven && seven.ext === '7z' && seven.transfer && seven.transfer.mode === 'archive', 'mixed transfer exposes clickable .7z row (t:2, ext 7z)', JSON.stringify(seven));
    ok(!!zip && zip.ext === 'zip', 'mixed transfer keeps .zip row ext zip', JSON.stringify(zip));
    ok((j.nodes || []).some((n) => n.t === 0 && /\.mp3$/i.test(n.name || '')), 'mixed transfer keeps audio row');
  }
  {
    for (const [nm, wantExt] of [['Albums.rar', 'rar'], ['Collection.7z', '7z'], ['Classics.zip', 'zip']]) {
      const outPath = path.join(tmpRoot, 'tilist-' + wantExt + '.json');
      await pyRun(['tilist', 'xhMixedArc', 'hRow', 'key', '200000000', nm, 'multi', outPath]);
      const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      ok(j.ok === true && j.pending === true && j.archiveExt === wantExt && String(j.archivePath || '').endsWith('/archive.' + wantExt),
        'cmd_tilist preserves .' + wantExt + ' extension', JSON.stringify({ ext: j.archiveExt, path: j.archivePath }));
    }
  }

  section('Google Drive listing (.rar/.7z folder rows + direct pending)');
  {
    const outPath = path.join(tmpRoot, 'gd-folder.json');
    await pyRun(['gdlist', folderId, 'folder', '-', outPath]);
    const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    ok(j.ok === true && j.format === 'folder', 'Drive folder gdlist ok', JSON.stringify({ ok: j.ok, format: j.format }));
    const nodes = j.nodes || [];
    const rows = nodes.filter((n) => n.t === 2);
    const rar = rows.find((n) => /\.rar$/i.test(n.name || ''));
    const seven = rows.find((n) => /\.7z$/i.test(n.name || ''));
    const zip = rows.find((n) => /\.zip$/i.test(n.name || ''));
    ok(!!rar && rar.ext === 'rar' && rar.gdrive && rar.gdrive.mode === 'archive' && /^z-/.test(rar.h || ''), 'Drive folder lists .rar as clickable archive row', JSON.stringify(rar));
    ok(!!seven && seven.ext === '7z' && seven.gdrive && seven.gdrive.mode === 'archive' && /^z-/.test(seven.h || ''), 'Drive folder lists .7z as clickable archive row', JSON.stringify(seven));
    ok(!!zip && zip.ext === 'zip', 'Drive folder keeps .zip archive row');
    ok(nodes.some((n) => n.t === 0 && /\.mp3$/i.test(n.name || '')), 'Drive folder keeps audio row');
    ok(!nodes.some((n) => /\.txt$/i.test(n.name || '')), 'Drive folder still skips unsupported .txt');
  }
  {
    for (const [fid, wantExt, wantName] of [['gdRarFixture000001', 'rar', 'archive.rar'], ['gd7zFixture00000001', '7z', 'archive.7z']]) {
      const outPath = path.join(tmpRoot, 'gd-direct-' + wantExt + '.json');
      await pyRun(['gdlist', fid, 'file', '-', outPath], { NB98_NO_TOOLS: '1' });
      const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      ok(j.ok === true && j.pending === true && j.archiveExt === wantExt && String(j.archivePath || '').endsWith('/' + wantName),
        'direct Drive .' + wantExt + ' link returns pending (no listing-time unsupported)', JSON.stringify({ ok: j.ok, pending: j.pending, code: j.code, ext: j.archiveExt, path: j.archivePath }));
    }
  }

  // ------------------------------------------------------------------
  section('Mocked unar: encrypted .rar password protocol + filters');
  const mockBinUnar = path.join(tmpRoot, 'bin-unar');
  const logUnar = path.join(tmpRoot, 'unar.log');
  makeMockTool(mockBinUnar, 'unar', 'unar', 'enc', PASS_GOOD, logUnar);
  {
    const archivePath = singleRarPending.archivePath;
    const extractDir = singleRarPending.extractDir;
    const size = singleRarPending.archiveSize;
    fs.mkdirSync(path.dirname(archivePath), { recursive: true });
    fs.writeFileSync(archivePath, Buffer.alloc(4096, 0x52));
    const statusPath = path.join(tmpRoot, 'unar.status');
    const env = { PATH: mockBinUnar + ':' + (process.env.PATH || '') };
    const argsBase = ['tiprepare', XH, HANDLE, singleRarPending.transferKey, archivePath, extractDir, 'rar', String(size), statusPath];

    const r1 = await pyRun(argsBase, env);
    const j1 = parseJsonOut(r1);
    ok(!!j1 && j1.ok === false && j1.needPassword === true && j1.encrypted === true && j1.badPassword !== true && j1.fileName === 'archive.rar',
      'encrypted rar without password returns needPassword + encrypted + fileName', JSON.stringify(j1) + ' ' + r1.stderr);
    const s1 = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(s1.state === 'needs_password' && s1.needPassword === true && !s1.badPassword, 'status needs_password (no badPassword) for missing password', JSON.stringify(s1));
    ok(fs.existsSync(archivePath) && fs.statSync(archivePath).size === 4096, 'downloaded .rar kept after needPassword');
    ok(!fs.existsSync(path.join(extractDir, '.amv-gd-complete')), 'no completion marker after needPassword');

    const wrongPass = path.join(tmpRoot, 'wrong.pass');
    fs.writeFileSync(wrongPass, PASS_WRONG, 'utf8');
    const r2 = await pyRun([...argsBase, wrongPass], env);
    const j2 = parseJsonOut(r2);
    ok(!!j2 && j2.ok === false && j2.needPassword === true && j2.encrypted === true && j2.badPassword === true && j2.fileName === 'archive.rar',
      'encrypted rar wrong password returns badPassword true', JSON.stringify(j2) + ' ' + r2.stderr);
    const s2 = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(s2.state === 'needs_password' && s2.badPassword === true, 'status needs_password + badPassword');
    ok(!fs.existsSync(wrongPass), 'wrong password temp file deleted');
    ok(fs.existsSync(archivePath) && fs.statSync(archivePath).size === 4096, 'archive kept after wrong password');

    const goodPass = path.join(tmpRoot, 'good.pass');
    fs.writeFileSync(goodPass, PASS_GOOD, 'utf8');
    const r3 = await pyRun([...argsBase, goodPass], env);
    const j3 = parseJsonOut(r3);
    ok(!!j3 && j3.ok === true, 'encrypted rar right password extracts', JSON.stringify(j3) + ' ' + r3.stderr);
    ok(!fs.existsSync(goodPass), 'right password temp file deleted');
    const s3 = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(s3.state === 'done' && !JSON.stringify(s3).includes(PASS_GOOD), 'final status done and no password leaked');
    ok(fs.existsSync(path.join(extractDir, '.amv-gd-complete')), 'completion marker written');
    ok(fs.existsSync(path.join(extractDir, 'Album A', '01 - Hello.flac')) && fs.existsSync(path.join(extractDir, 'Album B', '01 - Two.mp3')), 'nested album folders preserved on disk');

    const logs = readToolsLog(logUnar);
    ok(logs.length === 3, 'mock unar invoked 3 times', String(logs.length));
    const goodLog = logs[2];
    ok(goodLog && goodLog.tool === 'unar' && goodLog.stdin_eof === true, 'unar stdin is non-interactive /dev/null', JSON.stringify(goodLog));
    ok(goodLog && JSON.stringify(goodLog.args) === JSON.stringify(['-f', '-q', '-p', PASS_GOOD, '-o', extractDir, archivePath]),
      'unar exact non-interactive flags + leading-dash/special password preserved', JSON.stringify(goodLog && goodLog.args));
    ok(logs[0] && JSON.stringify(logs[0].args) === JSON.stringify(['-f', '-q', '-p', '', '-o', extractDir, archivePath]), 'unar uses -p "" (empty) when no password', JSON.stringify(logs[0] && logs[0].args));

    // Relist transfer.it after extraction: nested paths kept, junk/symlink/outside ignored.
    const outPath = path.join(tmpRoot, 'list-rar-after.json');
    await pyRun(['list', XH, outPath]);
    const lx = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    const names = (lx.nodes || []).map((n) => n.path || n.name);
    const audio = (lx.nodes || []).filter((n) => /\.(flac|mp3)$/i.test(n.name || ''));
    ok(lx.ok === true && lx.format === 'archive' && audio.length === 3, 'transfer list after extract exposes 3 audio tracks', JSON.stringify(names));
    ok(names.includes('Album A/01 - Hello.flac') && names.includes('Album B/01 - Two.mp3'), 'nested album paths preserved in listing', JSON.stringify(names));
    ok(!names.some((x) => /__MACOSX|escape-link|escaped-outside|outside-link|\._/i.test(x)), 'listing filters __MACOSX, symlinks and escaped files', JSON.stringify(names));
    ok((lx.nodes || []).some((n) => /cover\.jpg$/i.test(n.name || '') && n.localPath), 'cover image listed for extracted archive');
  }

  section('Mocked 7zz + unrar flags (plain + encrypted .7z/.rar)');
  const mockBin7z = path.join(tmpRoot, 'bin-7zz');
  const log7z = path.join(tmpRoot, '7zz.log');
  makeMockTool(mockBin7z, '7zz', '7z', 'enc', PASS_GOOD, log7z);
  {
    const dir = path.join(tmpRoot, 'gd7z');
    fs.mkdirSync(dir, { recursive: true });
    const archivePath = path.join(dir, 'archive.7z');
    const extractDir = path.join(dir, 'extracted');
    const statusPath = path.join(dir, 'status.json');
    fs.writeFileSync(archivePath, Buffer.alloc(2048, 0x37));
    const env = { PATH: mockBin7z + ':' + (process.env.PATH || '') };
    const base = ['gdprepare', 'gd7zFixture00000001', '-', archivePath, extractDir, '7z', '2048', statusPath];
    const r1 = await pyRun(base, env);
    const j1 = parseJsonOut(r1);
    ok(!!j1 && j1.ok === false && j1.needPassword === true && j1.badPassword !== true && j1.fileName === 'archive.7z',
      'encrypted 7z without password returns needPassword', JSON.stringify(j1) + ' ' + r1.stderr);
    ok(fs.existsSync(archivePath) && fs.statSync(archivePath).size === 2048, '7z archive kept after needPassword');
    const wrongPass = path.join(dir, 'wrong.pass');
    fs.writeFileSync(wrongPass, PASS_WRONG, 'utf8');
    const r2 = await pyRun([...base, wrongPass], env);
    const j2 = parseJsonOut(r2);
    ok(!!j2 && j2.ok === false && j2.badPassword === true && j2.needPassword === true, 'encrypted 7z wrong password returns badPassword', JSON.stringify(j2) + ' ' + r2.stderr);
    const goodPass = path.join(dir, 'good.pass');
    fs.writeFileSync(goodPass, PASS_GOOD, 'utf8');
    const r3 = await pyRun([...base, goodPass], env);
    const j3 = parseJsonOut(r3);
    ok(!!j3 && j3.ok === true, 'encrypted 7z right password extracts', JSON.stringify(j3) + ' ' + r3.stderr);
    const logs = readToolsLog(log7z);
    ok(logs.length === 3 && logs.every((l) => l.stdin_eof === true), '7zz stdin non-interactive', JSON.stringify(logs.map((l) => l.stdin_eof)));
    const goodLog = logs[2];
    ok(goodLog && JSON.stringify(goodLog.args) === JSON.stringify(['x', '-y', '-bd', '-p' + PASS_GOOD, '-o' + extractDir, archivePath]),
      '7zz exact non-interactive flags -p<pwd> -o<dir>', JSON.stringify(goodLog && goodLog.args));
    ok(logs[0] && logs[0].args[3] === '-p', '7zz uses bare -p (empty password) when no password', JSON.stringify(logs[0] && logs[0].args));
  }
  {
    const mockBinUnrar = path.join(tmpRoot, 'bin-unrar');
    const logUnrar = path.join(tmpRoot, 'unrar.log');
    makeMockTool(mockBinUnrar, 'unrar', 'unrar', 'enc', PASS_GOOD, logUnrar);
    const dir = path.join(tmpRoot, 'unrar');
    fs.mkdirSync(dir, { recursive: true });
    const archivePath = path.join(dir, 'archive.rar');
    const extractDir = path.join(dir, 'extracted');
    const statusPath = path.join(dir, 'status.json');
    fs.writeFileSync(archivePath, Buffer.alloc(1024, 0x51));
    const env = { PATH: mockBinUnrar + ':' + (process.env.PATH || '') };
    const base = ['gdprepare', 'gdRarFixture000001', '-', archivePath, extractDir, 'rar', '1024', statusPath];
    const r1 = await pyRun(base, env);
    const j1 = parseJsonOut(r1);
    ok(!!j1 && j1.ok === false && j1.needPassword === true && j1.badPassword !== true, 'unrar encrypted no password returns needPassword', JSON.stringify(j1) + ' ' + r1.stderr);
    const goodPass = path.join(dir, 'good.pass');
    fs.writeFileSync(goodPass, PASS_GOOD, 'utf8');
    const r2 = await pyRun([...base, goodPass], env);
    const j2 = parseJsonOut(r2);
    ok(!!j2 && j2.ok === true, 'unrar encrypted right password extracts', JSON.stringify(j2) + ' ' + r2.stderr);
    const logs = readToolsLog(logUnrar);
    ok(logs.length === 2, 'mock unrar invoked twice', String(logs.length));
    ok(logs[0] && JSON.stringify(logs[0].args) === JSON.stringify(['x', '-y', '-o+', '-p-', archivePath, extractDir + '/']),
      'unrar uses -p- and trailing slash extract dir when no password', JSON.stringify(logs[0] && logs[0].args));
    ok(logs[1] && JSON.stringify(logs[1].args) === JSON.stringify(['x', '-y', '-o+', '-p' + PASS_GOOD, archivePath, extractDir + '/']),
      'unrar exact non-interactive flags with password', JSON.stringify(logs[1] && logs[1].args));
    ok(logs.every((l) => l.stdin_eof === true), 'unrar stdin non-interactive');
  }

  section('Missing tool / bsdtar-only / timeout');
  {
    const dir = path.join(tmpRoot, 'missing');
    fs.mkdirSync(dir, { recursive: true });
    const archivePath = path.join(dir, 'archive.rar');
    const extractDir = path.join(dir, 'extracted');
    const statusPath = path.join(dir, 'status.json');
    fs.writeFileSync(archivePath, Buffer.alloc(512));
    const r = await pyRun(['gdprepare', 'gdRarFixture000001', '-', archivePath, extractDir, 'rar', '512', statusPath], { NB98_NO_TOOLS: '1' });
    const j = parseJsonOut(r);
    ok(!!j && j.ok === false && j.code === 'missing_tool' && /Cần cài unar hoặc 7-Zip/.test(j.error || '') && /brew install unar/.test(j.error || ''),
      'missing tool returns actionable macOS VI hint', JSON.stringify(j) + ' ' + r.stderr);
    const st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(st.state === 'error' && st.code === 'missing_tool' && /brew install unar/.test(st.error || ''), 'missing tool status carries hint', JSON.stringify(st));
    ok(fs.existsSync(archivePath), 'missing tool/password path does not delete archive');
  }
  {
    const mockBinB = path.join(tmpRoot, 'bin-bsdtar-enc');
    const logB = path.join(tmpRoot, 'bsdtar-enc.log');
    makeMockTool(mockBinB, 'bsdtar', 'bsdtar', 'bsdtar_enc', '', logB);
    const dir = path.join(tmpRoot, 'bsdtarenc');
    fs.mkdirSync(dir, { recursive: true });
    const archivePath = path.join(dir, 'archive.rar');
    const extractDir = path.join(dir, 'extracted');
    const statusPath = path.join(dir, 'status.json');
    fs.writeFileSync(archivePath, Buffer.alloc(512));
    const env = { PATH: mockBinB + ':' + (process.env.PATH || '') };
    const r = await pyRun(['gdprepare', 'gdRarFixture000001', '-', archivePath, extractDir, 'rar', '512', statusPath], env);
    const j = parseJsonOut(r);
    ok(!!j && j.ok === false && j.needPassword !== true && /unar|7-Zip/.test(j.error || '') && /mật khẩu|password/i.test(j.error || ''),
      'bsdtar-only encrypted archive gives password-capable tool hint', JSON.stringify(j) + ' ' + r.stderr);
    const st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(st.state === 'error' && /unar|7-Zip/.test(st.error || ''), 'bsdtar-only status carries actionable hint', JSON.stringify(st));
  }
  {
    const mockBinH = path.join(tmpRoot, 'bin-hang');
    const logH = path.join(tmpRoot, 'hang.log');
    makeMockTool(mockBinH, 'unar', 'unar', 'hang', '', logH);
    const dir = path.join(tmpRoot, 'hang');
    fs.mkdirSync(dir, { recursive: true });
    const archivePath = path.join(dir, 'archive.rar');
    const extractDir = path.join(dir, 'extracted');
    const statusPath = path.join(dir, 'status.json');
    fs.writeFileSync(archivePath, Buffer.alloc(256));
    const t0 = Date.now();
    const r = await pyRun(['gdprepare', 'gdRarFixture000001', '-', archivePath, extractDir, 'rar', '256', statusPath], {
      PATH: mockBinH + ':' + (process.env.PATH || ''),
      AMV_DC_EXTRACT_TIMEOUT: '1',
    });
    const elapsed = Date.now() - t0;
    const j = parseJsonOut(r);
    ok(elapsed < 8000, 'extractor timeout safeguard returns promptly', 'elapsed=' + elapsed);
    ok(!!j && j.ok === false && j.code === 'timeout', 'timeout returns code timeout', JSON.stringify(j) + ' ' + r.stderr);
    const st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    ok(st.state === 'error' && st.code === 'timeout', 'timeout status recorded', JSON.stringify(st));
  }

  section('Real macOS bsdtar plain .rar/.7z extraction');
  {
    const dir = path.join(tmpRoot, 'real-bsdtar');
    fs.mkdirSync(dir, { recursive: true });
    // Real plain RAR4 (stored entries) fixture.
    const rarPath = path.join(dir, 'real.rar');
    fs.writeFileSync(rarPath, buildRar4Store([
      { name: 'Album/01 - Hello.mp3', data: Buffer.from('HELLO-RAR-AUDIO') },
      { name: 'Album/cover.jpg', data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) },
    ]));
    const rarExtract = path.join(dir, 'rar-extracted');
    const rarStatus = path.join(dir, 'rar.status');
    const env = { NB98_FORCE_BSDTAR: '1' };
    const rr = await pyRun(['gdprepare', 'gdRarFixture000001', '-', rarPath, rarExtract, 'rar', String(fs.statSync(rarPath).size), rarStatus], env);
    const rj = parseJsonOut(rr);
    ok(!!rj && rj.ok === true, 'real bsdtar extracts plain .rar fixture', JSON.stringify(rj) + ' ' + rr.stderr);
    ok(fs.existsSync(path.join(rarExtract, 'Album', '01 - Hello.mp3')) && fs.existsSync(path.join(rarExtract, 'Album', 'cover.jpg')),
      'real bsdtar .rar extracted nested files');

    // Real plain .7z fixture created by bsdtar itself.
    const stage = path.join(dir, 'stage7z');
    fs.mkdirSync(path.join(stage, 'Album'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'Album', '01 - Seven.flac'), Buffer.from('FLAC-SEVEN-TEST'));
    fs.writeFileSync(path.join(stage, 'Album', '02 - Two.mp3'), Buffer.from('MP3-SEVEN-TEST'));
    const sevenPath = path.join(dir, 'real.7z');
    const zr = spawnSync('/usr/bin/bsdtar', ['--format', '7zip', '-cf', sevenPath, '-C', stage, 'Album'], { encoding: 'utf8' });
    ok(zr.status === 0 && fs.existsSync(sevenPath), 'created real plain .7z fixture with /usr/bin/bsdtar', zr.stderr || zr.stdout);
    if (zr.status === 0) {
      const sevenExtract = path.join(dir, '7z-extracted');
      const sevenStatus = path.join(dir, '7z.status');
      const r7 = await pyRun(['gdprepare', 'gd7zFixture00000001', '-', sevenPath, sevenExtract, '7z', String(fs.statSync(sevenPath).size), sevenStatus], env);
      const j7 = parseJsonOut(r7);
      ok(!!j7 && j7.ok === true, 'real bsdtar extracts plain .7z fixture (bsdtar --format 7zip)', JSON.stringify(j7) + ' ' + r7.stderr);
      ok(fs.existsSync(path.join(sevenExtract, 'Album', '01 - Seven.flac')) && fs.existsSync(path.join(sevenExtract, 'Album', '02 - Two.mp3')),
        'real bsdtar .7z extracted nested audio files');
    }
  }

  // ------------------------------------------------------------------
  section('Playwright UI: transfer.it encrypted .rar -> Glass Card -> #dcPassBox -> tracks');
  let browser = null;
  const uiSrv = createServer((req, res) => {
    if (req.url === '/' || req.url.startsWith('/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => uiSrv.listen(0, '127.0.0.1', r));
  const uiPort = uiSrv.address().port;
  try {
    const uiRoot = path.join(tmpRoot, 'ui');
    const uiCache = path.join(uiRoot, 'cache');
    const uiBin = path.join(uiRoot, 'bin');
    const uiLog = path.join(uiRoot, 'unar.log');
    const dlCountFile = path.join(uiRoot, 'download-count.log');
    const rarBytes = Buffer.alloc(8192, 0x52);
    makeMockTool(uiBin, 'unar', 'unar', 'enc', PASS_GOOD, uiLog);
    const uiWrapper = path.join(uiRoot, 'ui_wrap.py');
    fs.writeFileSync(uiWrapper, `
import sys, os, json, importlib.util, base64, time
script_path = sys.argv[1]
cmd_args = sys.argv[2:]
spec = importlib.util.spec_from_file_location('dc98ui', script_path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
cfg = json.loads(os.environ.get('NB98_UI_CFG') or '{}')
port = int(cfg.get('port') or 0)
xh = str(cfg.get('xh') or '')
handle = str(cfg.get('handle') or '')
rar_size = int(cfg.get('rarSize') or 0)
dl_count_file = str(cfg.get('dlCountFile') or '')
mixed_xh = ${JSON.stringify(MIXED_XH)}
node_name = '(1975-2023) Michael Bolton - 24 Albums (MP3~320k).rar'
def _attr(name):
    return base64.urlsafe_b64encode(str(name).encode('utf-8')).decode('ascii').rstrip('=')
def _node(h, name, size):
    return {'h': h, 'p': '', 't': 0, 'a': _attr(name), 'k': base64.urlsafe_b64encode(b'K' * 32).decode('ascii').rstrip('='), 's': size, 'ts': 1}
def _cs(xh_in, seq, body, with_x=True):
    act = (body[0] if body else {}).get('a', '')
    if xh_in == xh:
        if act == 'xi':
            title_b64 = base64.urlsafe_b64encode(b'Michael Bolton 24 Albums').decode('ascii').rstrip('=')
            return {'ok': True, 'data': {'t': title_b64, 'size': [rar_size, 1, 0], 'pw': 0}}
        if act == 'f':
            return {'ok': True, 'data': {'f': [_node(handle, node_name, rar_size)]}}
        if act == 'g':
            return {'ok': True, 'data': {'g': 'http://127.0.0.1:%d/download/%s' % (port, handle), 's': rar_size}}
    if xh_in == mixed_xh:
        if act == 'xi':
            title_b64 = base64.urlsafe_b64encode(b'Mixed Transfer').decode('ascii').rstrip('=')
            return {'ok': True, 'data': {'t': title_b64, 'size': [rar_size * 3, 3, 0], 'pw': 0}}
        if act == 'f':
            return {'ok': True, 'data': {'f': [
                _node('hMixedAud01', '01 - Track.mp3', 111),
                _node('hMixedRar01', 'Albums.rar', rar_size),
                _node('hMixed7z001', 'Other.7z', rar_size),
            ]}}
        if act == 'g':
            return {'ok': True, 'data': {'g': 'http://127.0.0.1:%d/download/%s' % (port, handle), 's': rar_size}}
    return {'ok': False, 'code': 'api', 'error': 'bad xh'}
mod._cs = _cs
def _decrypt_attr(a, k):
    try:
        pad = '=' * (-len(a) % 4)
        return base64.urlsafe_b64decode(str(a) + pad).decode('utf-8', 'replace')
    except Exception:
        return ''
mod._decrypt_attr = _decrypt_attr
def cmd_get(xh_in, handle_in, key_in, outpath, status_path, expected_size):
    with open(dl_count_file, 'a') as f:
        f.write('1\\n')
    os.makedirs(os.path.dirname(outpath) or '.', exist_ok=True)
    with open(outpath, 'wb') as w:
        w.write(b'R' * rar_size)
    if status_path:
        mod._status_job(status_path, {'state': 'running', 'phase': 'download', 'stage': 'downloading', 'got': max(1, rar_size // 2), 'total': rar_size, 'speed': 1048576})
    time.sleep(0.9)
    if status_path:
        mod._status_job(status_path, {'state': 'done', 'size': rar_size, 'got': rar_size, 'total': rar_size})
    return {'ok': True, 'out': outpath, 'size': rar_size}
mod.cmd_get = cmd_get
sys.argv = [script_path] + cmd_args
mod.main()
`, 'utf8');
    const uiCfg = { port: uiPort, xh: XH, handle: HANDLE, rarSize: rarBytes.length, dlCountFile };
    let browserPythonCalls = 0;
    async function nodeInvoke(method, params) {
      params = params || {};
      if (method === 'file.mkdir') {
        try { fs.mkdirSync(params.path, { recursive: true }); return { success: true }; } catch (e) { return { success: false, error: String(e.message || e) }; }
      }
      if (method === 'file.write') {
        try { fs.mkdirSync(path.dirname(params.path), { recursive: true }); fs.writeFileSync(params.path, params.content == null ? '' : String(params.content), 'utf8'); return { success: true }; }
        catch (e) { return { success: false, error: String(e.message || e) }; }
      }
      if (method === 'file.read') {
        try { return { success: true, content: fs.readFileSync(params.path, 'utf8') }; } catch (e) { return { success: false, error: 'ENOENT' }; }
      }
      if (method === 'file.delete') {
        try { fs.rmSync(params.path, { recursive: true, force: true }); } catch (e) {}
        return { success: true };
      }
      if (method === 'file.exists') return { success: true, exists: fs.existsSync(params.path) };
      if (method === 'file.getInfo') {
        try { const st = fs.statSync(params.path); return { success: true, exists: true, size: st.isFile() ? st.size : 0 }; }
        catch (e) { return { success: true, exists: false, size: 0 }; }
      }
      if (method === 'shell.spawn') {
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        const scriptIdx = args.findIndex((a) => /amv-downcode\.py$/i.test(a));
        if (scriptIdx >= 0) {
          browserPythonCalls++;
          const cmdArgs = args.slice(scriptIdx + 1);
          const res = await launchPython(uiWrapper, embeddedPath, cmdArgs, uiCfg, uiCache, {
            NB98_UI_CFG: JSON.stringify(uiCfg),
            PATH: uiBin + ':' + (process.env.PATH || ''),
          });
          return { success: true, exitCode: res.code, stdout: res.stdout, stderr: res.stderr };
        }
        return { success: true, exitCode: 0, stdout: '' };
      }
      return { success: true };
    }
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    await context.exposeFunction('__nb98NodeInvoke', nodeInvoke);
    await context.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith('http://127.0.0.1:') || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
      return route.abort();
    });
    await context.addInitScript(uiMockInit);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
    await page.goto('http://127.0.0.1:' + uiPort + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1100);
    await page.evaluate(() => { if (window.__amvShell && window.__amvShell.closeNowPlaying) window.__amvShell.closeNowPlaying(); });
    await sleep(400);
    await page.click('[data-lib-nav="online-dc"]');
    await sleep(250);
    await page.fill('#dcCode', 'https://transfer.it/t/' + XH);
    await page.click('#dcSubmit');

    await page.waitForFunction(() => {
      const c = document.getElementById('dcArchiveCard');
      if (!c) return false;
      const r = c.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }, null, { timeout: 15000 });
    const cardUi = await page.evaluate(() => ({
      visible: true,
      name: (document.querySelector('#dcArchiveCard .dcArchName') || {}).textContent || '',
      stage: (document.querySelector('#dcArchiveCard .dcArchStage') || {}).textContent || '',
    }));
    ok(cardUi.visible && /archive\.rar/i.test(cardUi.name), 'Glass Progress Card visible with archive.rar name', JSON.stringify(cardUi));

    await page.waitForFunction(() => {
      const el = document.getElementById('dcPassBox');
      if (!el || el.hidden) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }, null, { timeout: 30000 });
    await sleep(120);
    const promptUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      title: (document.getElementById('dcPassTitle') || {}).textContent.trim(),
      placeholder: (document.getElementById('dcPassInput') || {}).placeholder,
      msg: (document.getElementById('dcMsg') || {}).textContent.trim(),
      file: (document.getElementById('dcPassFile') || {}).textContent.trim(),
      inputVal: (document.getElementById('dcPassInput') || {}).value,
    }));
    ok(!promptUi.hidden && promptUi.inputVal === '', 'encrypted .rar shows #dcPassBox', JSON.stringify(promptUi));
    ok(promptUi.title === 'Giải nén file nén có mật khẩu' && !/ZIP/i.test(promptUi.title), 'VI prompt title generic for .rar (no ZIP)', promptUi.title);
    ok(promptUi.placeholder === 'Nhập mật khẩu file nén...' && !/ZIP/i.test(promptUi.placeholder), 'VI placeholder generic for .rar (no ZIP)', promptUi.placeholder);
    ok(/bảo vệ bằng mật khẩu|mật khẩu/.test(promptUi.msg) && !/ZIP/i.test(promptUi.msg), 'VI need-password message generic (no ZIP)', promptUi.msg);
    ok(/Michael Bolton.*\.rar$/i.test(promptUi.file), 'prompt shows .rar file name', promptUi.file);
    ok(fs.existsSync(path.join(uiCache, XH, 'archive.rar')) && fs.statSync(path.join(uiCache, XH, 'archive.rar')).size === rarBytes.length, 'downloaded .rar kept on disk while asking password');

    await page.fill('#dcPassInput', PASS_WRONG);
    await page.press('#dcPassInput', 'Enter');
    await page.waitForFunction(() => /Sai mật khẩu/.test((document.getElementById('dcPassErr') || {}).textContent || ''), null, { timeout: 20000 });
    await sleep(150);
    const wrongUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      err: (document.getElementById('dcPassErr') || {}).textContent.trim(),
      focused: document.activeElement === document.getElementById('dcPassInput'),
      value: (document.getElementById('dcPassInput') || {}).value,
    }));
    ok(!wrongUi.hidden && wrongUi.err === 'Sai mật khẩu giải nén, vui lòng thử lại' && wrongUi.value === '', 'wrong .rar password shows clear error, prompt stays open', JSON.stringify(wrongUi));
    ok(fs.existsSync(path.join(uiCache, XH, 'archive.rar')) && !fs.existsSync(path.join(uiCache, XH, 'extracted', '.amv-gd-complete')), 'wrong password keeps .rar cached, not marked complete');
    ok(fs.readFileSync(dlCountFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).length === 1, 'wrong password did not re-download archive');

    await page.click('#langSwitch [data-lang-opt="en"]');
    await sleep(380);
    const enUi = await page.evaluate(() => ({
      title: (document.getElementById('dcPassTitle') || {}).textContent.trim(),
      placeholder: (document.getElementById('dcPassInput') || {}).placeholder,
      err: (document.getElementById('dcPassErr') || {}).textContent.trim(),
      msg: (document.getElementById('dcMsg') || {}).textContent.trim(),
    }));
    ok(enUi.title === 'Unlock password-protected archive' && enUi.placeholder === 'Enter archive password...' && enUi.err === 'Wrong archive password, please try again' && !/ZIP/i.test(enUi.title + ' ' + enUi.placeholder + ' ' + enUi.err + ' ' + enUi.msg),
      'EN generic archive prompt labels/errors (no ZIP)', JSON.stringify(enUi));
    await page.click('#langSwitch [data-lang-opt="vi"]');
    await sleep(380);

    const passPathsBefore = walkFiles(uiRoot).filter((p) => /\.pass$/.test(p));
    await page.fill('#dcPassInput', PASS_GOOD);
    await page.press('#dcPassInput', 'Enter');
    await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show')
      && document.querySelectorAll('#dcTracks .dcTrk').length >= 3, null, { timeout: 30000 });
    await page.waitForFunction(() => document.getElementById('dcPassBox') && document.getElementById('dcPassBox').hidden === true, null, { timeout: 15000 });
    await sleep(180);
    const successUi = await page.evaluate(() => ({
      hidden: document.getElementById('dcPassBox').hidden,
      rows: document.querySelectorAll('#dcTracks .dcTrk').length,
      labels: [...document.querySelectorAll('#dcTracks .dcTrk .iaFmtLbl')].map((e) => e.textContent.trim()),
      titles: [...document.querySelectorAll('#dcTracks .dcTrk .tt')].map((e) => e.textContent.trim()),
      ready: document.querySelectorAll('#dcTracks .dcTrk .iaFmt.buf-ready').length,
      cardGone: !document.getElementById('dcArchiveCard'),
      title: (document.getElementById('dcTitle') || {}).textContent.trim(),
    }));
    ok(successUi.hidden && successUi.rows === 3 && successUi.labels.join('|') === 'FLAC|MP3|MP3', 'right .rar password lists playable tracks with badges', JSON.stringify(successUi));
    ok(successUi.ready === 3, 'extracted .rar tracks are ready/playable', JSON.stringify({ ready: successUi.ready }));
    ok(successUi.titles.some((t) => /Album A/.test(t)) && successUi.titles.some((t) => /Album B/.test(t)), 'multi-album nested folders preserved in track titles', JSON.stringify(successUi.titles));
    ok(successUi.cardGone, 'Glass Progress Card cleared after successful extraction');
    const uiLogs = readToolsLog(uiLog);
    ok(uiLogs.length === 3 && uiLogs.every((l) => l.stdin_eof === true), 'UI mock unar invoked 3 times non-interactively', String(uiLogs.length));
    ok(uiLogs[2] && uiLogs[2].args.includes(PASS_GOOD) && uiLogs[2].stdin_eof === true, 'UI right password passed to unar exactly');
    ok(fs.readFileSync(dlCountFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).length === 1, 'UI success reused cached .rar (no re-download after password)');
    const passLeft = walkFiles(uiRoot).filter((p) => /\.pass$/.test(p));
    ok(passLeft.length === 0, 'UI temp password files removed', JSON.stringify(passLeft));

    // Mixed transfer: .rar and .7z shown as clickable archive rows with their own badges.
    fs.writeFileSync(dlCountFile, '');
    await page.fill('#dcCode', 'https://transfer.it/t/' + MIXED_XH);
    await page.click('#dcSubmit');
    await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show')
      && document.querySelectorAll('#dcArchives .dcZipRow').length === 2, null, { timeout: 20000 });
    const mixedUi = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('#dcArchives .dcZipRow')].map((r) => ({
        id: r.dataset.zipId || '',
        ext: r.dataset.zipExt || '',
        title: (r.querySelector('.tt') || {}).textContent.trim(),
        badge: (r.querySelector('.iaFmtLbl') || {}).textContent.trim(),
        hint: r.title || '',
      })),
      audio: document.querySelectorAll('#dcTracks .dcTrk').length,
    }));
    const rarRowUi = mixedUi.rows.find((r) => r.ext === 'rar');
    const sevenRowUi = mixedUi.rows.find((r) => r.ext === '7z');
    ok(!!rarRowUi && rarRowUi.badge === 'RAR' && /Albums\.rar$/.test(rarRowUi.title) && !/ZIP/i.test(rarRowUi.hint), 'UI mixed transfer: .rar clickable archive row badge/hint', JSON.stringify(mixedUi));
    ok(!!sevenRowUi && sevenRowUi.badge === '7Z' && /Other\.7z$/.test(sevenRowUi.title) && !/ZIP/i.test(sevenRowUi.hint), 'UI mixed transfer: .7z clickable archive row badge/hint', JSON.stringify(mixedUi));
    ok(mixedUi.audio === 1, 'UI mixed transfer: audio row still listed', JSON.stringify(mixedUi));
    await page.click('#dcArchives .dcZipRow[data-zip-ext="rar"]');
    await page.waitForFunction(() => {
      const el = document.getElementById('dcPassBox');
      if (!el || el.hidden) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }, null, { timeout: 20000 });
    await sleep(120);
    const mixedPrompt = await page.evaluate(() => ({
      title: (document.getElementById('dcPassTitle') || {}).textContent.trim(),
      placeholder: (document.getElementById('dcPassInput') || {}).placeholder,
      file: (document.getElementById('dcPassFile') || {}).textContent.trim(),
    }));
    ok(!/ZIP/i.test(mixedPrompt.title + ' ' + mixedPrompt.placeholder) && /Albums\.rar$/i.test(mixedPrompt.file),
      'UI mixed transfer: clicking .rar row opens generic archive password prompt with .rar name', JSON.stringify(mixedPrompt));
    await page.fill('#dcPassInput', PASS_GOOD);
    await page.press('#dcPassInput', 'Enter');
    await page.waitForFunction(() => document.getElementById('dcItemView').classList.contains('show')
      && document.querySelectorAll('#dcTracks .dcTrk').length >= 3, null, { timeout: 30000 });
    await page.waitForFunction(() => document.getElementById('dcPassBox') && document.getElementById('dcPassBox').hidden === true, null, { timeout: 15000 });
    await sleep(160);
    const mixedSuccess = await page.evaluate(() => ({
      rows: document.querySelectorAll('#dcTracks .dcTrk').length,
      labels: [...document.querySelectorAll('#dcTracks .dcTrk .iaFmtLbl')].map((e) => e.textContent.trim()),
      ready: document.querySelectorAll('#dcTracks .dcTrk .iaFmt.buf-ready').length,
    }));
    ok(mixedSuccess.rows === 3 && mixedSuccess.labels.join('|') === 'FLAC|MP3|MP3' && mixedSuccess.ready === 3,
      'UI mixed transfer: .rar row extracts and relists via tilist with .rar ext', JSON.stringify(mixedSuccess));
    const mixedLogs = readToolsLog(uiLog);
    ok(mixedLogs.length === 5 && mixedLogs[3].args.includes('-p') && mixedLogs[4].args.includes(PASS_GOOD) && mixedLogs[4].stdin_eof === true,
      'UI mixed transfer: unar probed then invoked for .rar row with password', JSON.stringify(mixedLogs.map((l) => l.args)));
    ok(fs.existsSync(path.join(uiCache, MIXED_XH, 'zip-hMixedRar01', 'archive.rar')), 'UI mixed transfer: multi cache uses archive.rar path');
    ok(fs.readFileSync(dlCountFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).length === 1, 'UI mixed transfer: .rar downloaded once');
    ok(pageErrors.length === 0, 'UI zero uncaught page errors', pageErrors.join(' | '));
    ok(browserPythonCalls > 0, 'UI executed embedded Python helper', String(browserPythonCalls));
    await context.close();
  } catch (e) {
    console.error(e);
    failed++;
    failures.push('Playwright UI exception');
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  uiSrv.close();

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}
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
