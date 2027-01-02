#!/usr/bin/env node
/**
 * NB-115: YouTube / YouTube Music (Python + yt-dlp) test suite.
 *
 * 1) Python helper unit/mock tests (deterministic fake yt-dlp + fake python module)
 * 2) Playwright UI/integration tests with mocked foobar2000 bridge:
 *    tab + nav, VI/EN i18n, missing yt-dlp state, search/loading/empty/error,
 *    all URL forms, playlist resolve, Download Manager integration, global
 *    2-concurrent cap (NB-110), cached reuse / Play / Add to Queue, cancellation +
 *    retry, playlist Play All / Download All, cache usage/eviction hooks, click-to-play.
 * 3) Optional live probe against real yt-dlp when NB115_LIVE=1.
 */
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, chmodSync, readdirSync, copyFileSync } from 'node:fs';
import { dirname as pathDirname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = pathDirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..');
const WEB_ROOT = join(ROOT_DIR, 'webview-ui', 'AppleMusicVinyl');
const SRC = join(ROOT_DIR, 'src');
const html = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');
const i18nSrc = readFileSync(join(SRC, 'core/i18n.view.js'), 'utf8');
const ytLogicSrc = readFileSync(join(SRC, 'features', 'youtube', 'youtube.logic.js'), 'utf8');
const helperPath = join(__dirname, 'amv_youtube.py');

let pass = 0;
let fail = 0;
const check = (c, m, detail) => {
  if (c) { pass++; console.log('PASS', m); }
  else {
    fail++;
    console.log('FAIL', m, detail === undefined ? '' : ('-> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findPython() {
  const cands = [process.env.PYTHON, '/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3', 'python3'].filter(Boolean);
  for (const c of cands) {
    if (c.includes('/') && !existsSync(c)) continue;
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  return 'python3';
}
const PY = findPython();

function findPython311() {
  const cands = [];
  if (process.env.PYTHON311) cands.push(process.env.PYTHON311);
  cands.push('/usr/local/bin/python3', '/opt/homebrew/bin/python3');
  try {
    const fw = '/Library/Frameworks/Python.framework/Versions';
    for (const v of readdirSync(fw).sort().reverse()) cands.push(join(fw, v, 'bin', 'python3'));
  } catch (e) {}
  cands.push('python3');
  for (const c of cands) {
    if (!c) continue;
    if (c.includes('/') && !existsSync(c)) continue;
    const r = spawnSync(c, ['-c', 'import sys; print(1 if sys.version_info >= (3, 11) else 0)'], { encoding: 'utf8' });
    if (r.status === 0 && String(r.stdout || '').trim() === '1') return c;
  }
  return '';
}
const PY311 = findPython311();

function makeZipapp(outPath, mainSource) {
  if (!PY311) throw new Error('No Python >= 3.11 available to build a zipapp');
  const srcDir = outPath + '.src';
  rmSync(srcDir, { recursive: true, force: true });
  rmSync(outPath, { force: true });
  mkdirSync(srcDir, { recursive: true });
  writeFileSync(join(srcDir, '__main__.py'), mainSource);
  const r = spawnSync(PY311, ['-m', 'zipapp', srcDir, '-p', '/usr/bin/env python3', '-o', outPath], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('zipapp build failed: ' + (r.stderr || r.stdout || r.status));
  try { chmodSync(outPath, 0o755); } catch (e) {}
  return outPath;
}

// ---------------- static checks ----------------
for (const s of [
  'id="ytPanel"',
  'id="ytSearch"',
  'id="ytSubmit"',
  'id="ytCancel"',
  'id="ytRecent"',
  'id="ytRes"',
  'id="ytPlView"',
  'id="ytTracks"',
  'id="ytPlayAll"',
  'id="ytDownloadAll"',
  'data-i18n="tabs.youtube"',
  'data-lib-nav="online-yt"',
  'data-lib-dl-ch="youtube"',
  'data-tab="yt"',
  'const AMV_YOUTUBE_PY =',
  'window.__amvYouTube =',
  'function ytParseInput',
  'function ytSearch',
  'function ytResolve',
  'function ytRunBg',
  'function ytCancelSearch',
  'function ytStartDownload',
  'function ytExecuteJob',
  'function ytPlayItems',
  'function ytPrepareStream',
  'function ytTryStreamPlayback',
  'function ytWatchStream',
  'stream-url',
  'function ytQueueItems',
  'function ytDisplayFor',
  'function ytMetaForPath',
  'function amvYtRewriteCachePaths',
  'dlSchedAcquire(taskId, { kind: \'youtube\'',
  'dlmgr.source.youtube',
  'yt.err.noYtdlpTitle',
  'brew install yt-dlp',
  'winget install yt-dlp.yt-dlp',
  'function amvMusicYtDir',
  'ytDir: amvMusicYtDir',
  'openYoutubeTask',
  'id="ytToolBar"',
  'id="ytToolBtn"',
  'id="ytToolStatus"',
  'id="ytUpdateBanner"',
  'id="ytUpdateNow"',
  "act.id = 'ytInstallGet'",
  'function ytInstallRun',
  'function ytEnsureYtdlp',
  'function ytToolsDir',
  'amv-tools',
  'yt.installingPct',
]) {
  check(html.includes(s), 'static: built html contains ' + s);
}
for (const key of [
  'tabs.youtube', 'dlmgr.source.youtube', 'yt.placeholder', 'yt.search', 'yt.hint', 'yt.homeTitle',
  'yt.err.noYtdlpTitle', 'yt.err.noYtdlpDesc', 'yt.installMac', 'yt.installWin', 'yt.installCheck',
  'yt.play', 'yt.queue', 'yt.download', 'yt.cached', 'yt.connecting', 'yt.bufferingPct', 'yt.playAll', 'yt.downloadAll', 'yt.recent',
  'yt.loadingSearch', 'yt.loadingResolve', 'yt.emptyTitle', 'yt.errTitle', 'yt.err.badUrl',
  'yt.err.timeout', 'yt.err.failed', 'yt.toast.needDownload', 'yt.toast.queued', 'yt.toast.queuedAll',
  'yt.tool.ready', 'yt.tool.missing', 'yt.installBtn', 'yt.updateBtn', 'yt.installing', 'yt.verifying',
  'yt.installingPct', 'yt.loadingInstall', 'yt.err.installFailed', 'yt.updateSuggest', 'yt.toast.installed',
  'yt.cancel', 'yt.bgHint', 'yt.toast.bgDone', 'yt.err.cancelled',
  'yt.installCode.DOWNLOAD_FAILED', 'yt.installCode.VERIFY_FAILED', 'yt.installCode.FS_ERROR',
  'yt.installCode.MOVE_FAILED', 'yt.installCode.EMPTY_DOWNLOAD', 'yt.installCode.NO_PYTHON',
  'yt.installCode.SPAWN_FAIL', 'yt.installCode.TIMEOUT', 'yt.installCode.STATUS_MISSING',
  'yt.installCode.EXCEPTION', 'yt.installCode.INSTALL_FAILED',
]) {
  const re = new RegExp("'" + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'", 'g');
  const n = (i18nSrc.match(re) || []).length;
  check(n >= 2, 'i18n VI+EN key: ' + key, n);
}
check(!/waitForExitMs:\s*(?!0\b)\S+/.test(ytLogicSrc), 'static: YouTube helper never uses blocking waitForExitMs (background spawn + poll)');
check(/callResult\('shell\.spawn', \{ executable: py\.exe, args: argv \}\)/.test(ytLogicSrc), 'static: YouTube background helper spawn is fire-and-forget');
check(ytLogicSrc.includes("'--abort-file'") && ytLogicSrc.includes('cancelSearch: ytCancelSearch'), 'static: background search abort file + cancel API present');
check(readFileSync(join(ROOT_DIR, 'AppleMusicCD', 'webview-ui', 'AppleMusicVinyl', 'index.html'), 'utf8') === html, 'AppleMusicCD index.html byte-identical to webview-ui');

// ---------------- Python helper mocked tests ----------------
const TMP = '/tmp/nb115-yt-mock';
rmSync(TMP, { recursive: true, force: true });
mkdirSync(join(TMP, 'bin'), { recursive: true });
mkdirSync(join(TMP, 'empty'), { recursive: true });
mkdirSync(join(TMP, 'pymod', 'yt_dlp'), { recursive: true });

const mockScript = `#!${PY}
import json, os, sys, time, re

args = sys.argv[1:]
argv_file = os.environ.get('MOCK_YT_ARGV_FILE', '')
if argv_file:
    try:
        with open(argv_file, 'w', encoding='utf-8') as f:
            json.dump(args, f)
    except Exception:
        pass
if '--version' in args:
    print('2026.12.12-mock')
    sys.exit(0)
mode = os.environ.get('MOCK_YT_MODE', 'ok')
if mode == 'fail':
    sys.stderr.write('ERROR: mock yt-dlp failure\\n')
    sys.exit(1)
if mode == 'failoutdated':
    sys.stderr.write('ERROR: Unable to extract player response; please report this issue\\n')
    sys.exit(1)
if mode == 'badjson':
    print('not json at all')
    sys.exit(0)
search_arg = next((a for a in args if a.startswith('ytsearch20:')), '')
if search_arg:
    if mode == 'slow':
        time.sleep(20)
        sys.exit(0)
    q = search_arg[len('ytsearch20:'):]
    payload = {
        'entries': [
            {
                'id': 'vidOne12345',
                'title': 'Mock Song: ' + q,
                'uploader': 'Mock Artist',
                'duration': 123,
                'thumbnails': [
                    {'url': 'https://i.ytimg.com/vi/vidOne12345/default.jpg', 'width': 120},
                    {'url': 'https://i.ytimg.com/vi/vidOne12345/hqdefault.jpg', 'width': 480},
                ],
            },
            {
                'id': 'vidTwo67890',
                'title': 'Mock Song Two',
                'channel': 'Mock Channel',
                'duration': 245.4,
                'thumbnail': 'https://i.ytimg.com/vi/vidTwo67890/hqdefault.jpg',
            },
        ],
    }
    print(json.dumps(payload))
    sys.exit(0)
if '-J' in args and '-f' in args:
    smode = os.environ.get('MOCK_YT_STREAM', 'direct')
    if smode == 'slow':
        time.sleep(20)
        sys.exit(0)
    if smode == 'fail':
        sys.stderr.write('ERROR: mock stream-url failure\\n')
        sys.exit(1)
    if smode == 'badjson':
        print('not json at all')
        sys.exit(0)
    headers = {'User-Agent': 'MockStreamUA/1.0', 'Referer': 'https://www.youtube.com/', 'Accept': '*/*'}
    base = {
        'id': 'streamVid001',
        'title': 'Stream Mock Song',
        'artist': 'Stream Artist',
        'uploader': 'Stream Uploader',
        'duration': 201,
        'thumbnail': 'https://i.ytimg.com/vi/streamVid001/hqdefault.jpg',
        'ext': 'm4a',
        'acodec': 'mp4a.40.2',
        'http_headers': headers,
    }
    if smode == 'hls':
        base.update({
            'protocol': 'm3u8_native',
            'url': 'https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1700000000/id/streamVid001/index.m3u8',
            'filesize': 123456,
        })
    elif smode == 'dash':
        base.update({
            'protocol': 'http_dash_segments',
            'url': 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=dash',
            'filesize': 123456,
            'fragments': [{'url': 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&sq=0'}],
        })
    elif smode == 'approx':
        base.update({
            'protocol': 'https',
            'url': 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=approx',
            'filesize_approx': 120000,
        })
    elif smode == 'withdash':
        base.update({
            'protocol': 'https',
            'url': 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=direct',
            'filesize': 123456,
        })
    else:
        base.update({
            'protocol': 'https',
            'url': 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=direct',
            'filesize': 123456,
        })
    print(json.dumps(base))
    sys.exit(0)
if '-o' in args:
    template = args[args.index('-o') + 1]
    dest = os.path.dirname(template)
    os.makedirs(dest, exist_ok=True)
    url = args[-1]
    m = re.search(r'(?:[?&]v=|youtu\\.be/)([A-Za-z0-9_-]{6,})', url)
    vid = m.group(1) if m else 'mockvid'
    if mode == 'nofile':
        print('AMVP 0 NA NA downloading', flush=True)
        sys.exit(0)
    print('AMVP 100 1000 NA downloading', flush=True)
    time.sleep(float(os.environ.get('MOCK_YT_DELAY', '0.05')))
    print('AMVP 500 1000 NA downloading', flush=True)
    time.sleep(float(os.environ.get('MOCK_YT_DELAY', '0.05')))
    if mode == 'slow':
        time.sleep(20)
    out = os.path.join(dest, vid + '.m4a')
    with open(out, 'wb') as f:
        f.write(b'\\x00' * 1000)
    print('AMVP 1000 1000 NA finished', flush=True)
    sys.exit(0)
url = next((a for a in args if a.startswith('http')), '')
if mode == 'slow':
    time.sleep(20)
    sys.exit(0)
if ('list=' in url) or ('/playlist' in url):
    payload = {
        'id': 'PLmock123',
        'title': 'Mock Playlist',
        'uploader': 'Mock Channel',
        'entries': [
            {'id': 'plTrack00001', 'title': 'Playlist Track One', 'uploader': 'Pl Artist', 'duration': 200},
            {'id': 'plTrack00002', 'title': 'Playlist Track Two', 'uploader': 'Pl Artist', 'duration': 210},
        ],
    }
    print(json.dumps(payload))
    sys.exit(0)
print(json.dumps({
    'id': 'dQw4w9WgXcQ',
    'title': 'Mock Single Video',
    'uploader': 'Single Artist',
    'duration': 212,
    'thumbnail': 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
}))
`;
const mockYtdlp = join(TMP, 'bin', 'yt-dlp');
writeFileSync(mockYtdlp, mockScript);
chmodSync(mockYtdlp, 0o755);

// Fake python module yt_dlp for detection test (python -m yt_dlp)
writeFileSync(join(TMP, 'pymod', 'yt_dlp', '__init__.py'), '');
writeFileSync(join(TMP, 'pymod', 'yt_dlp', '__main__.py'), `import json, re, sys, os
args = sys.argv[1:]
if '--version' in args:
    print('2026.12.12-module')
    sys.exit(0)
sarg = next((a for a in args if a.startswith('ytsearch20:')), '')
if sarg:
    print(json.dumps({'entries': [{'id': 'modVid12345', 'title': 'Module Song', 'uploader': 'Mod', 'duration': 100}]}))
    sys.exit(0)
print(json.dumps({'id': 'modVid12345', 'title': 'Module Video', 'uploader': 'Mod', 'duration': 100}))
`);

function runHelper(args, extraEnv = {}, timeout = 20000) {
  const env = Object.assign({}, process.env, { AMV_YTDLP: mockYtdlp, AMV_YT_TOOLS_DIR: join(TMP, 'no-tools'), AMV_YT_INNERTUBE: '0' }, extraEnv);
  if (extraEnv.AMV_YTDLP === null) delete env.AMV_YTDLP;
  if (extraEnv.AMV_YT_TOOLS_DIR === null) delete env.AMV_YT_TOOLS_DIR;
  if (extraEnv.AMV_YT_INNERTUBE === null) delete env.AMV_YT_INNERTUBE;
  return spawnSync(PY, [helperPath, ...args], { env, encoding: 'utf8', timeout });
}
function runHelperAsync(args, extraEnv = {}, timeout = 40000) {
  return new Promise((resolve) => {
    const env = Object.assign({}, process.env, { AMV_YTDLP: mockYtdlp, AMV_YT_TOOLS_DIR: join(TMP, 'no-tools'), AMV_YT_INNERTUBE: '0' }, extraEnv);
    if (extraEnv.AMV_YTDLP === null) delete env.AMV_YTDLP;
    if (extraEnv.AMV_YT_TOOLS_DIR === null) delete env.AMV_YT_TOOLS_DIR;
    if (extraEnv.AMV_YT_INNERTUBE === null) delete env.AMV_YT_INNERTUBE;
    const child = spawn(PY, [helperPath, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', settled = false;
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch (e) {}
      resolve({ status: -1, signal: 'TIMEOUT', stdout, stderr });
    }, timeout);
    child.on('exit', (status, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ status, signal, stdout, stderr });
    });
  });
}
function readJson(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { return null; }
}

async function testPythonHelper() {
  console.log('\n[Python helper: probe / detection]');
  const probeOut = join(TMP, 'probe.json');
  let r = runHelper(['probe', probeOut]);
  let res = readJson(probeOut);
  check(r.status === 0 && res && res.ok === true, 'probe: detects AMV_YTDLP mock executable', res);
  check(res && res.ytdlp && res.ytdlp.version === '2026.12.12-mock' && res.ytdlp.kind === 'override', 'probe: returns version + kind', res && res.ytdlp);

  const missingOut = join(TMP, 'missing.json');
  r = runHelper(['probe', missingOut], { AMV_YTDLP: null, PATH: join(TMP, 'empty'), PYTHONPATH: '' });
  res = readJson(missingOut);
  check(res && res.ok === false && res.code === 'NO_YTDLP', 'probe: missing yt-dlp returns structured NO_YTDLP', res);
  check(res && res.hints && res.hints.macos === 'brew install yt-dlp' && /pip install yt-dlp/.test(res.hints.windows || '') && /winget install yt-dlp\.yt-dlp/.test(res.hints.windows || ''), 'probe: missing result carries macOS + Windows install hints', res && res.hints);

  const modOut = join(TMP, 'module.json');
  r = runHelper(['probe', modOut], { AMV_YTDLP: null, PATH: join(TMP, 'empty'), PYTHONPATH: join(TMP, 'pymod') });
  res = readJson(modOut);
  check(res && res.ok === true && res.ytdlp && res.ytdlp.kind === 'module' && res.ytdlp.version === '2026.12.12-module', 'probe: detects python -m yt_dlp module', res && res.ytdlp);

  const pathOut = join(TMP, 'path.json');
  r = runHelper(['probe', pathOut], { AMV_YTDLP: null, PATH: join(TMP, 'bin') + ':/usr/bin:/bin', PYTHONPATH: '' });
  res = readJson(pathOut);
  check(res && res.ok === true && res.ytdlp && (res.ytdlp.kind === 'path' || res.ytdlp.kind === 'override') && res.ytdlp.version === '2026.12.12-mock', 'probe: detects yt-dlp in PATH', res && res.ytdlp);

  // OS asset URL selection (macOS / Windows / Linux)
  {
    const code = 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import amv_youtube as y; print(json.dumps({k: y.ytdlp_asset_for_os(k) for k in ("darwin", "win32", "linux")}))';
    const ar = spawnSync(PY, ['-c', code], { encoding: 'utf8', env: Object.assign({}, process.env, { AMV_YTDLP_BASE_URL: 'https://example.invalid/release/', AMV_YT_PYTHON: PY311 }) });
    let assets = null;
    try { assets = JSON.parse((ar.stdout || '').trim()); } catch (e) {}
    check(ar.status === 0 && PY311 && assets && assets.darwin && assets.darwin.url === 'https://example.invalid/release/yt-dlp' && assets.darwin.asset === 'yt-dlp' && assets.darwin.target === 'yt-dlp' && assets.darwin.packaging === 'zipapp', 'asset: macOS with suitable Python selects official yt-dlp zipapp -> <tools>/yt-dlp', assets && assets.darwin);
    check(assets && assets.win32 && assets.win32.url === 'https://example.invalid/release/yt-dlp.exe' && assets.win32.target === 'yt-dlp.exe' && assets.win32.asset === 'yt-dlp.exe', 'asset: Windows selects yt-dlp.exe -> <tools>/yt-dlp.exe', assets && assets.win32);
    check(assets && assets.linux && assets.linux.url === 'https://example.invalid/release/yt-dlp' && assets.linux.target === 'yt-dlp' && assets.linux.packaging === 'zipapp', 'asset: Linux with suitable Python selects yt-dlp zipapp', assets && assets.linux);

    const arNoPy = spawnSync(PY, ['-c', code], { encoding: 'utf8', env: Object.assign({}, process.env, { AMV_YTDLP_BASE_URL: 'https://example.invalid/release/', AMV_YT_PYTHON: '' }) });
    let assetsNoPy = null;
    try { assetsNoPy = JSON.parse((arNoPy.stdout || '').trim()); } catch (e) {}
    check(arNoPy.status === 0 && assetsNoPy && assetsNoPy.darwin && assetsNoPy.darwin.url === 'https://example.invalid/release/yt-dlp_macos' && assetsNoPy.darwin.target === 'yt-dlp' && assetsNoPy.darwin.packaging === 'native', 'asset: macOS without suitable Python falls back to yt-dlp_macos native binary', assetsNoPy && assetsNoPy.darwin);
    check(assetsNoPy && assetsNoPy.linux && assetsNoPy.linux.url === 'https://example.invalid/release/yt-dlp_linux' && assetsNoPy.linux.target === 'yt-dlp', 'asset: Linux without suitable Python falls back to yt-dlp_linux', assetsNoPy && assetsNoPy.linux);

    const code2 = 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import amv_youtube as y; print(json.dumps([y.ytdlp_asset_for_os("darwin")["url"], y.ytdlp_asset_for_os("win32")["url"]]))';
    const baseEnv2 = Object.assign({}, process.env, { AMV_YTDLP_BASE_URL: '' });
    delete baseEnv2.AMV_YT_PYTHON;
    baseEnv2.AMV_YT_PYTHON = '';
    const ar2 = spawnSync(PY, ['-c', code2], { encoding: 'utf8', env: baseEnv2 });
    let urls = null;
    try { urls = JSON.parse((ar2.stdout || '').trim()); } catch (e) {}
    check(Array.isArray(urls) && urls[0] === 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos' && urls[1] === 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', 'asset: default GitHub Releases latest/download URLs (native fallback)', urls);
    const baseEnv3 = Object.assign({}, process.env, { AMV_YTDLP_BASE_URL: '', AMV_YT_PYTHON: PY311 });
    const ar3 = spawnSync(PY, ['-c', code2], { encoding: 'utf8', env: baseEnv3 });
    let urls3 = null;
    try { urls3 = JSON.parse((ar3.stdout || '').trim()); } catch (e) {}
    check(Array.isArray(urls3) && urls3[0] === 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp' && urls3[1] === 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', 'asset: default GitHub Releases URLs use official zipapp when Python >= 3.11 exists', urls3);
  }

  // Lookup priority: managed binary in tools dir beats PATH / Homebrew / module
  {
    const managedDir = join(TMP, 'managed-tools');
    mkdirSync(managedDir, { recursive: true });
    const managedBin = join(managedDir, 'yt-dlp');
    writeFileSync(managedBin, `#!${PY}\nprint('2026.12.13-managed')\n`);
    chmodSync(managedBin, 0o755);
    const mOut = join(TMP, 'managed.json');
    r = runHelper(['probe', mOut, managedDir], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: null, PATH: join(TMP, 'bin') + ':/usr/bin:/bin', PYTHONPATH: join(TMP, 'pymod') });
    res = readJson(mOut);
    check(res && res.ok === true && res.ytdlp && res.ytdlp.kind === 'managed' && res.ytdlp.path === managedBin && res.ytdlp.version === '2026.12.13-managed', 'priority: managed <tools>/yt-dlp beats PATH/Homebrew/module', res && res.ytdlp);
    const envOut = join(TMP, 'managed-env.json');
    r = runHelper(['probe', envOut], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: managedDir, PATH: join(TMP, 'bin') + ':/usr/bin:/bin', PYTHONPATH: '' });
    res = readJson(envOut);
    check(res && res.ok === true && res.ytdlp && res.ytdlp.kind === 'managed' && res.ytdlp.path === managedBin, 'priority: AMV_YT_TOOLS_DIR managed binary detected', res && res.ytdlp);
  }

  // Zipapp vs native detection + [python, zipapp] invocation + graceful fallback
  if (PY311) {
    console.log('\n[Python helper: zipapp magic detection / python >= 3.11 runner / fallback]');
    const zdir = join(TMP, 'pack-detect');
    rmSync(zdir, { recursive: true, force: true });
    mkdirSync(zdir, { recursive: true });
    const zipFile = makeZipapp(join(zdir, 'yt-dlp-zipapp'), "print('2026.12.13-zipapp')\n");
    const pyScriptFile = join(zdir, 'yt-dlp-pyscript');
    writeFileSync(pyScriptFile, `#!${PY311}\nprint('py-script')\n`);
    chmodSync(pyScriptFile, 0o755);
    const shScriptFile = join(zdir, 'yt-dlp-sh');
    writeFileSync(shScriptFile, '#!/bin/sh\necho native-sh\n');
    chmodSync(shScriptFile, 0o755);
    const machoFile = join(zdir, 'yt-dlp-macho');
    writeFileSync(machoFile, Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]));
    chmodSync(machoFile, 0o755);
    const detectCode = 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import amv_youtube as y; print(json.dumps([y.ytdlp_packaging(p) for p in sys.argv[1:]]))';
    const dr = spawnSync(PY, ['-c', detectCode, zipFile, pyScriptFile, shScriptFile, machoFile], { encoding: 'utf8' });
    let detected = null;
    try { detected = JSON.parse((dr.stdout || '').trim()); } catch (e) {}
    check(dr.status === 0 && Array.isArray(detected) && detected[0] === 'zipapp' && detected[1] === 'python' && detected[2] === 'native' && detected[3] === 'native', 'packaging: magic bytes classify zipapp, python script, shell script, native binary', detected);

    const pyPickCode = 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import amv_youtube as y; r=y.find_suitable_python(); print(json.dumps(r and r.get("exe") or ""))';
    const pr1 = spawnSync(PY, ['-c', pyPickCode], { encoding: 'utf8', env: Object.assign({}, process.env, { AMV_YT_PYTHON: PY311 }) });
    check((pr1.stdout || '').trim() === JSON.stringify(PY311), 'python: find_suitable_python honors AMV_YT_PYTHON when >= 3.11', (pr1.stdout || '').trim());
    const pr2 = spawnSync(PY, ['-c', pyPickCode], { encoding: 'utf8', env: Object.assign({}, process.env, { AMV_YT_PYTHON: '' }) });
    check((pr2.stdout || '').trim() === '""', 'python: empty AMV_YT_PYTHON disables suitable Python detection', (pr2.stdout || '').trim());

    // Managed zipapp: probe invokes [suitable_python, managed_zipapp, --version] and reports packaging=zipapp
    const zipTools = join(TMP, 'zip-tools');
    rmSync(zipTools, { recursive: true, force: true });
    mkdirSync(zipTools, { recursive: true });
    const zipBin = makeZipapp(join(zipTools, 'yt-dlp'), "print('2026.12.13-zipapp')\n");
    const zipProbeOut = join(TMP, 'zip-probe.json');
    let zr = runHelper(['probe', zipProbeOut, zipTools], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: zipTools, AMV_YT_PYTHON: PY311, PATH: join(TMP, 'empty'), PYTHONPATH: '' });
    let zres = readJson(zipProbeOut);
    check(zr.status === 0 && zres && zres.ok === true && zres.ytdlp && zres.ytdlp.kind === 'managed' && zres.ytdlp.path === zipBin && zres.ytdlp.packaging === 'zipapp' && zres.ytdlp.version === '2026.12.13-zipapp' && zres.ytdlp.exe === PY311 && (zres.ytdlp.args || []).includes(zipBin), 'zipapp probe: managed zipapp runs via [python >= 3.11, zipapp] and reports packaging=zipapp', zres && zres.ytdlp);

    // Managed zipapp with no suitable Python: do not hit /usr/bin/python3 shebang; report NO_PYTHON clearly.
    const zipProbeOut2 = join(TMP, 'zip-probe-nopy.json');
    zr = runHelper(['probe', zipProbeOut2, zipTools], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: zipTools, AMV_YT_PYTHON: '', PATH: join(TMP, 'empty'), PYTHONPATH: '' });
    zres = readJson(zipProbeOut2);
    check(zres && zres.ok === false && zres.code === 'NO_PYTHON' && /Python 3\.11/i.test(zres.error || ''), 'zipapp probe: no suitable Python -> clear NO_PYTHON instead of broken shebang run', zres);

    // Managed zipapp without suitable Python falls back to native yt-dlp on PATH.
    const pathFallbackDir = join(TMP, 'zip-path-fallback');
    rmSync(pathFallbackDir, { recursive: true, force: true });
    mkdirSync(pathFallbackDir, { recursive: true });
    const pathFallbackBin = join(pathFallbackDir, 'yt-dlp');
    writeFileSync(pathFallbackBin, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 2026.12.12-path-native; exit 0; fi\necho "{}"\n');
    chmodSync(pathFallbackBin, 0o755);
    const zipProbeOut3 = join(TMP, 'zip-probe-path.json');
    zr = runHelper(['probe', zipProbeOut3, zipTools], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: zipTools, AMV_YT_PYTHON: '', PATH: pathFallbackDir + ':/usr/bin:/bin', PYTHONPATH: '' });
    zres = readJson(zipProbeOut3);
    check(zres && zres.ok === true && zres.ytdlp && zres.ytdlp.kind === 'path' && zres.ytdlp.path === pathFallbackBin && zres.ytdlp.version === '2026.12.12-path-native', 'zipapp probe: no suitable Python falls back to native yt-dlp on PATH', zres && zres.ytdlp);

    // Managed zipapp is used for probe, search fallback, resolve, stream-url, download.
    const zipAllTools = join(TMP, 'zip-all-tools');
    rmSync(zipAllTools, { recursive: true, force: true });
    mkdirSync(zipAllTools, { recursive: true });
    const zipAllBin = makeZipapp(join(zipAllTools, 'yt-dlp'), mockScript.split('\n').slice(1).join('\n'));
    const zipBaseEnv = { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: zipAllTools, AMV_YT_PYTHON: PY311, AMV_YT_INNERTUBE: '0', PATH: join(TMP, 'empty'), PYTHONPATH: '' };
    const zpOut = join(TMP, 'zip-all-probe.json');
    zr = runHelper(['probe', zpOut, zipAllTools], zipBaseEnv);
    zres = readJson(zpOut);
    check(zres && zres.ok === true && zres.ytdlp && zres.ytdlp.packaging === 'zipapp' && zres.ytdlp.version === '2026.12.12-mock' && zres.ytdlp.exe === PY311 && (zres.ytdlp.args || []).includes(zipAllBin), 'zipapp all: probe runs managed zipapp via suitable Python', zres && zres.ytdlp);
    const zsOut = join(TMP, 'zip-all-search.json');
    zr = runHelper(['search', 'zip fallback q', zsOut], zipBaseEnv);
    zres = readJson(zsOut);
    check(zres && zres.ok === true && zres.count === 2 && zres.items && zres.items[0] && zres.items[0].id === 'vidOne12345', 'zipapp all: search yt-dlp fallback runs via [python, zipapp]', zres);
    const zrOut = join(TMP, 'zip-all-resolve.json');
    zr = runHelper(['resolve', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', zrOut], zipBaseEnv);
    zres = readJson(zrOut);
    check(zres && zres.ok === true && zres.kind === 'track' && zres.items && zres.items[0].title === 'Mock Single Video', 'zipapp all: resolve runs via [python, zipapp]', zres);
    const zstOut = join(TMP, 'zip-all-stream.json');
    zr = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', zstOut], zipBaseEnv);
    zres = readJson(zstOut);
    check(zres && zres.ok === true && zres.streamable === true && zres.id === 'streamVid001', 'zipapp all: stream-url runs via [python, zipapp]', zres);
    const zdlOut = join(TMP, 'zip-all-dl');
    const zdlStatus = join(TMP, 'zip-all-dl.status');
    zr = runHelper(['download', 'https://www.youtube.com/watch?v=dlVid1234567', 'dlVid1234567', zdlOut, zdlStatus, zdlStatus + '.abort'], Object.assign({}, zipBaseEnv, { MOCK_YT_DELAY: '0.01' }));
    zres = readJson(zdlStatus);
    check(zres && zres.state === 'done' && zres.path && existsSync(zres.path), 'zipapp all: download runs via [python, zipapp]', zres);
  } else {
    console.log('\nSKIP zipapp tests: no Python >= 3.11 found');
  }

  {
    // Framework Python (used to run the zipapp) may lack a CA bundle; helper must export the macOS one.
    if (existsSync('/etc/ssl/cert.pem')) {
      const certEnv = Object.assign({}, process.env);
      delete certEnv.SSL_CERT_FILE;
      const certCode = 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import amv_youtube as y; print(json.dumps(y._env_without_fake().get("SSL_CERT_FILE", "")))';
      const cr = spawnSync(PY, ['-c', certCode], { encoding: 'utf8', env: certEnv });
      check((cr.stdout || '').trim() === JSON.stringify('/etc/ssl/cert.pem'), 'zipapp env: child yt-dlp inherits SSL_CERT_FILE=/etc/ssl/cert.pem for framework Python TLS', (cr.stdout || '').trim());
    }
  }

  console.log('\n[Python helper: search / resolve / errors / timeouts / safe args]');
  const searchOut = join(TMP, 'search.json');
  r = runHelper(['search', 'lofi beats & "chill" $HOME', searchOut]);
  res = readJson(searchOut);
  check(r.status === 0 && res && res.ok === true && res.kind === 'search' && res.count === 2, 'search: returns normalized items', res);
  const it0 = res && res.items && res.items[0];
  check(it0 && it0.id === 'vidOne12345' && it0.artist === 'Mock Artist' && it0.duration === 123 && it0.url === 'https://www.youtube.com/watch?v=vidOne12345', 'search: item fields (id/title/artist/duration/url)', it0);
  check(it0 && it0.title === 'Mock Song: lofi beats & "chill" $HOME', 'search: query with quotes/&/$ passed verbatim as one argv', it0 && it0.title);
  check(it0 && /hqdefault\.jpg/.test(it0.thumbnail), 'search: picks largest thumbnail', it0 && it0.thumbnail);
  check(res && res.items[1].artist === 'Mock Channel' && res.items[1].duration === 245 && /^https:\/\/i\.ytimg\.com/.test(res.items[1].thumbnail), 'search: channel fallback + rounded duration', res && res.items[1]);

  r = runHelper(['search', 'q', searchOut], { MOCK_YT_MODE: 'fail' });
  res = readJson(searchOut);
  check(res && res.ok === false && res.code === 'YTDLP_FAILED' && /mock yt-dlp failure/.test(res.error || ''), 'search: yt-dlp failure -> structured YTDLP_FAILED', res);

  r = runHelper(['search', 'q', searchOut], { MOCK_YT_MODE: 'failoutdated' });
  res = readJson(searchOut);
  check(res && res.ok === false && res.code === 'YTDLP_FAILED' && res.updateSuggested === true, 'search: outdated yt-dlp failure sets updateSuggested', res);

  r = runHelper(['search', 'q', searchOut], { MOCK_YT_MODE: 'slow', AMV_YT_SEARCH_TIMEOUT: '0.6' });
  res = readJson(searchOut);
  check(res && res.ok === false && res.code === 'TIMEOUT' && res.errorKey === 'yt.err.timeout', 'search: timeout cannot hang -> TIMEOUT', res);

  r = runHelper(['search', 'q', searchOut], { MOCK_YT_MODE: 'badjson' });
  res = readJson(searchOut);
  check(res && res.ok === false && res.code === 'BAD_JSON', 'search: invalid JSON -> BAD_JSON', res);

  r = runHelper(['search', 'q', searchOut], { AMV_YTDLP: null, PATH: join(TMP, 'empty'), PYTHONPATH: '' });
  res = readJson(searchOut);
  check(res && res.ok === false && res.code === 'NO_YTDLP', 'search: missing yt-dlp -> NO_YTDLP', res);

  // Background status: running -> cancelled via abort file for search (flags) and resolve (positional abort path)
  {
    const abSearchOut = join(TMP, 'search-abort.json');
    const abSearchFlag = join(TMP, 'search-abort.flag');
    const pSearch = runHelperAsync(['search', 'slow query', abSearchOut, '--abort-file', abSearchFlag], { MOCK_YT_MODE: 'slow' });
    let sawSearchRunning = false;
    for (let i = 0; i < 80; i++) {
      const st = readJson(abSearchOut);
      if (st && st.state === 'running') { sawSearchRunning = true; break; }
      await sleep(25);
    }
    writeFileSync(abSearchFlag, '');
    const rSearch = await pSearch;
    const stSearch = readJson(abSearchOut);
    check(sawSearchRunning, 'search: background status JSON starts as running', stSearch);
    check(rSearch.status === 0 && stSearch && stSearch.state === 'cancelled' && stSearch.code === 'CANCELLED', 'search: abort file cancels background helper cleanly', { r: rSearch.status, st: stSearch });
    check(!existsSync(abSearchFlag), 'search: abort flag consumed/removed by helper');

    const abResolveOut = join(TMP, 'resolve-abort.json');
    const abResolveFlag = join(TMP, 'resolve-abort.flag');
    const pResolve = runHelperAsync(['resolve', 'https://www.youtube.com/watch?v=slowVid12345', abResolveOut, abResolveFlag], { MOCK_YT_MODE: 'slow' });
    let sawResolveRunning = false;
    for (let i = 0; i < 80; i++) {
      const st = readJson(abResolveOut);
      if (st && st.state === 'running') { sawResolveRunning = true; break; }
      await sleep(25);
    }
    writeFileSync(abResolveFlag, '');
    const rResolve = await pResolve;
    const stResolve = readJson(abResolveOut);
    check(sawResolveRunning, 'resolve: background status JSON starts as running', stResolve);
    check(rResolve.status === 0 && stResolve && stResolve.state === 'cancelled' && stResolve.code === 'CANCELLED', 'resolve: positional abort path cancels background helper cleanly', { r: rResolve.status, st: stResolve });
    check(!existsSync(abResolveFlag), 'resolve: abort flag consumed/removed by helper');
  }

  const singleOut = join(TMP, 'single.json');
  r = runHelper(['resolve', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', singleOut]);
  res = readJson(singleOut);
  check(res && res.ok === true && res.kind === 'track' && res.items && res.items.length === 1 && res.items[0].title === 'Mock Single Video', 'resolve: single watch URL -> track', res);

  const plOut = join(TMP, 'playlist.json');
  const argvFile = join(TMP, 'argv.json');
  const plUrl = 'https://music.youtube.com/playlist?list=PLmock123&si=x$y';
  r = runHelper(['resolve', plUrl, plOut], { MOCK_YT_ARGV_FILE: argvFile });
  res = readJson(plOut);
  const argv = readJson(argvFile);
  check(res && res.ok === true && res.kind === 'playlist' && res.title === 'Mock Playlist' && res.count === 2, 'resolve: playlist URL -> playlist + items', res);
  check(Array.isArray(argv) && argv.includes(plUrl), 'resolve: URL with & and $ passed safely as one argv', argv);

  r = runHelper(['resolve', 'https://example.com/nope', singleOut]);
  res = readJson(singleOut);
  check(res && res.ok === false && res.code === 'BAD_URL', 'resolve: non-YouTube URL -> BAD_URL', res);

  console.log('\n[Python helper: stream-url direct vs HLS/DASH fallback]');
  const streamOut = join(TMP, 'stream.json');
  const streamArgv = join(TMP, 'stream-argv.json');
  const streamUrl = 'https://music.youtube.com/watch?v=streamVid001&si=abc$def';
  r = runHelper(['stream-url', streamUrl, streamOut], { MOCK_YT_STREAM: 'direct', MOCK_YT_ARGV_FILE: streamArgv });
  res = readJson(streamOut);
  const sargv = readJson(streamArgv);
  check(r.status === 0 && res && res.ok === true && res.streamable === true, 'stream-url: direct https format -> ok + streamable true', res);
  check(res && res.id === 'streamVid001' && res.title === 'Stream Mock Song' && res.artist === 'Stream Artist' && res.duration === 201 && /hqdefault\.jpg/.test(res.thumbnail || ''), 'stream-url: returns id/title/artist/duration/thumbnail', res);
  check(res && res.url === 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=direct' && res.ext === 'm4a' && res.protocol === 'https' && res.filesize === 123456, 'stream-url: returns direct url/ext/protocol/filesize', res);
  check(res && res.http_headers && res.http_headers['User-Agent'] === 'MockStreamUA/1.0' && res.http_headers.Referer === 'https://www.youtube.com/', 'stream-url: returns http_headers required by proxy', res && res.http_headers);
  check(Array.isArray(sargv) && sargv.includes('--no-playlist') && sargv.includes('--no-warnings') && sargv.includes('--no-colors') && sargv.includes('-J') && sargv.includes('-f'), 'stream-url: uses yt-dlp -J -f with safe flags', sargv);
  const fmtSel = Array.isArray(sargv) && sargv.includes('-f') ? sargv[sargv.indexOf('-f') + 1] : '';
  check(/bestaudio\[ext=m4a\]/.test(fmtSel || '') && /protocol\^=http/.test(fmtSel || ''), 'stream-url: format selector prefers direct HTTP m4a audio', fmtSel);
  check(Array.isArray(sargv) && sargv.includes(streamUrl), 'stream-url: URL with & and $ passed verbatim as one argv', sargv);

  r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamOut], { MOCK_YT_STREAM: 'hls' });
  res = readJson(streamOut);
  check(r.status === 0 && res && res.ok === true && res.streamable === false && res.protocol === 'm3u8_native', 'stream-url: HLS m3u8 -> ok + streamable false (JS falls back)', res);

  r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamOut], { MOCK_YT_STREAM: 'dash' });
  res = readJson(streamOut);
  check(r.status === 0 && res && res.ok === true && res.streamable === false && res.protocol === 'http_dash_segments', 'stream-url: DASH segments -> ok + streamable false', res);

  r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamOut], { MOCK_YT_STREAM: 'approx' });
  res = readJson(streamOut);
  check(r.status === 0 && res && res.ok === true && res.streamable === true && res.filesize === 0 && res.filesize_approx === 120000, 'stream-url: filesize missing -> filesize_approx preserved', res);

  r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamOut], { MOCK_YT_STREAM: 'withdash' });
  res = readJson(streamOut);
  check(r.status === 0 && res && res.ok === true && res.streamable === true && res.protocol === 'https', 'stream-url: extra direct format metadata still streamable', res);

  r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamOut], { MOCK_YT_STREAM: 'fail' });
  res = readJson(streamOut);
  check(res && res.ok === false && res.code === 'YTDLP_FAILED' && /mock stream-url failure/.test(res.error || ''), 'stream-url: yt-dlp failure -> structured YTDLP_FAILED', res);

  r = runHelper(['stream-url', 'https://example.com/nope', streamOut], { MOCK_YT_STREAM: 'direct' });
  res = readJson(streamOut);
  check(res && res.ok === false && res.code === 'BAD_URL', 'stream-url: non-YouTube URL -> BAD_URL', res);

  r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamOut], { AMV_YTDLP: null, PATH: join(TMP, 'empty'), PYTHONPATH: '' });
  res = readJson(streamOut);
  check(res && res.ok === false && res.code === 'NO_YTDLP', 'stream-url: missing yt-dlp -> NO_YTDLP', res);
  check(Array.isArray(sargv) && sargv.includes('--skip-download'), 'stream-url: passes --skip-download', sargv);

  // Cancellation: --abort-file kills the running yt-dlp child and reports CANCELLED
  const streamAbortOut = join(TMP, 'stream-abort.json');
  const streamAbortFlag = streamAbortOut + '.abort';
  try { rmSync(streamAbortFlag, { force: true }); } catch (e) {}
  const tAbort = Date.now();
  const pAbort = runHelperAsync(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', streamAbortOut, '--abort-file', streamAbortFlag], { MOCK_YT_STREAM: 'slow' }, 10000);
  await sleep(280);
  writeFileSync(streamAbortFlag, '');
  r = await pAbort;
  res = readJson(streamAbortOut);
  const abortElapsed = Date.now() - tAbort;
  check(abortElapsed < 6000 && res && res.ok === false && res.code === 'CANCELLED' && !existsSync(streamAbortFlag), 'stream-url: --abort-file terminates yt-dlp quickly and returns CANCELLED', { abortElapsed, res, status: r && r.status });

  console.log('\n[Python helper: download progress / done / cancel / timeout / errors]');
  const dlOut = join(TMP, 'dl-out');
  const dlStatus = join(TMP, 'dl.status');
  const dlAbort = dlStatus + '.abort';
  r = runHelper(['download', 'https://www.youtube.com/watch?v=dlVid1234567', 'dlVid1234567', dlOut, dlStatus, dlAbort], { MOCK_YT_MODE: 'ok', MOCK_YT_DELAY: '0.02' });
  res = readJson(dlStatus);
  check(r.status === 0 && res && res.state === 'done' && res.ext === 'm4a' && res.size === 1000 && res.path && existsSync(res.path), 'download: ok -> status done with output path/size/ext', res);
  check(res && res.path && res.path.includes(join(dlOut, 'dlVid1234567')), 'download: saved under dedicated youtube out_dir/<id>/', res && res.path);

  // Live progress + cancellation
  const cancelOut = join(TMP, 'cancel-out');
  const cancelStatus = join(TMP, 'cancel.status');
  const cancelAbort = cancelStatus + '.abort';
  const child = spawn(PY, [helperPath, 'download', 'https://www.youtube.com/watch?v=slowVid12345', 'slowVid12345', cancelOut, cancelStatus, cancelAbort], {
    env: Object.assign({}, process.env, { AMV_YTDLP: mockYtdlp, MOCK_YT_MODE: 'slow', MOCK_YT_DELAY: '0.15' }),
    stdio: 'ignore',
  });
  let sawRunning = false;
  let sawProgress = false;
  for (let i = 0; i < 80; i++) {
    const st = readJson(cancelStatus);
    if (st && st.state === 'running') sawRunning = true;
    if (st && st.state === 'running' && Number(st.got) > 0) { sawProgress = true; break; }
    await sleep(50);
  }
  check(sawRunning, 'download: live status file starts as running');
  check(sawProgress, 'download: live progress bytes are written while downloading');
  writeFileSync(cancelAbort, '');
  const exited = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 6000);
    child.on('exit', () => { clearTimeout(t); resolve(true); });
  });
  res = readJson(cancelStatus);
  check(exited, 'download: abort flag cancels helper process promptly');
  check(res && res.state === 'cancelled', 'download: abort -> status cancelled', res);
  check(!existsSync(join(cancelOut, 'slowVid12345')), 'download: cancelled partial files cleaned');

  const toStatus = join(TMP, 'timeout.status');
  r = runHelper(['download', 'https://www.youtube.com/watch?v=slowVid12345', 'slowVid12345', join(TMP, 'to-out'), toStatus, toStatus + '.abort'], { MOCK_YT_MODE: 'slow', AMV_YT_DOWNLOAD_TIMEOUT: '0.8' }, 10000);
  res = readJson(toStatus);
  check(res && res.state === 'error' && res.code === 'TIMEOUT', 'download: deadline timeout -> error TIMEOUT', res);

  const failStatus = join(TMP, 'fail.status');
  r = runHelper(['download', 'https://www.youtube.com/watch?v=failVid12345', 'failVid12345', join(TMP, 'fail-out'), failStatus, failStatus + '.abort'], { MOCK_YT_MODE: 'fail' });
  res = readJson(failStatus);
  check(res && res.state === 'error' && res.code === 'YTDLP_FAILED', 'download: yt-dlp failure -> error YTDLP_FAILED', res);

  const nfStatus = join(TMP, 'nofile.status');
  r = runHelper(['download', 'https://www.youtube.com/watch?v=nofileVid123', 'nofileVid123', join(TMP, 'nf-out'), nfStatus, nfStatus + '.abort'], { MOCK_YT_MODE: 'nofile' });
  res = readJson(nfStatus);
  check(res && res.state === 'error' && res.code === 'NO_FILE', 'download: missing output file -> error NO_FILE', res);

  const missStatus = join(TMP, 'miss.status');
  r = runHelper(['download', 'https://www.youtube.com/watch?v=missVid12345', 'missVid12345', join(TMP, 'miss-out'), missStatus, missStatus + '.abort'], { AMV_YTDLP: null, PATH: join(TMP, 'empty'), PYTHONPATH: '' });
  res = readJson(missStatus);
  check(res && res.state === 'error' && res.code === 'NO_YTDLP' && res.hints && res.hints.macos, 'download: missing yt-dlp -> structured error with hints', res);
}

async function testInnerTubeSearch() {
  console.log('\n[Python helper: direct InnerTube search / fallback / abort]');
  const reqs = [];
  let mode = 'ok';
  let delayMs = 0;
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d.toString('utf8'); });
    req.on('end', () => {
      reqs.push({ url: req.url, body });
      const send = (status, text) => {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(status, { 'Content-Type': 'application/json', 'Connection': 'close' });
        res.end(text);
      };
      const respond = () => {
        if (mode === 'fail') { send(500, JSON.stringify({ error: 'mock innertube failure' })); return; }
        if (mode === 'badjson') { send(200, 'not json at all'); return; }
        if (mode === 'empty') { send(200, JSON.stringify({ contents: { sectionListRenderer: { contents: [] } } })); return; }
        if (mode === 'novalid') {
          const bad = { musicResponsiveListItemRenderer: { flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'No id here' }] } } }] } };
          send(200, JSON.stringify({ contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [bad] } }] } } }));
          return;
        }
        const mk = (it) => ({
          musicResponsiveListItemRenderer: {
            thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: it.thumbs } } },
            flexColumns: [
              { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: it.title, navigationEndpoint: { watchEndpoint: { videoId: it.vid } } }] } } },
              { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
                { text: it.artist },
                ...(it.album ? [{ text: ' • ' }, { text: it.album }] : []),
                ...(it.dur ? [{ text: ' • ' }, { text: it.dur }] : []),
              ] } } },
              { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: '1 Tr lượt phát' }] } } },
            ],
            ...(it.fixedDur ? { fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: it.fixedDur }] } } }] } : {}),
          },
        });
        const items = [
          { title: 'IT Song One', artist: 'IT Artist', album: 'IT Album', dur: '3:45', vid: 'itVid000001', thumbs: [
            { url: 'https://lh3.googleusercontent.com/thumb=w60', width: 60 },
            { url: 'https://lh3.googleusercontent.com/thumb=w120', width: 120 },
          ] },
          { title: 'IT Video Two', artist: 'IT Channel', album: '', dur: '1:02:03', vid: 'itVid000002', thumbs: [] },
          { title: 'IT Fixed Column', artist: 'IT Fixed Artist', album: 'IT Fixed Album', vid: 'itVid000003', fixedDur: '4:05', thumbs: [] },
        ];
        send(200, JSON.stringify({ contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: items.map(mk) } }] } } }));
      };
      if (mode === 'slow') {
        setTimeout(() => { try { respond(); } catch (e) {} }, delayMs || 500);
        return;
      }
      respond();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const itUrl = `http://127.0.0.1:${srv.address().port}/youtubei/v1/search?prettyPrint=false`;
  try {
    const out = join(TMP, 'inner-search.json');
    const unusedArgv = join(TMP, 'inner-argv-unused.json');
    try { rmSync(unusedArgv, { force: true }); } catch (e) {}
    let r = await runHelperAsync(['search', 'mỹ tâm', out], { AMV_YT_INNERTUBE: '1', AMV_YT_INNERTUBE_URL: itUrl, MOCK_YT_ARGV_FILE: unusedArgv });
    let res = readJson(out);
    check(r.status === 0 && res && res.ok === true && res.state === 'done' && res.kind === 'search' && res.query === 'mỹ tâm' && res.count === 3 && Array.isArray(res.items) && res.items.length === 3, 'innertube: direct search returns existing top-level JSON shape', res);
    const a0 = res && res.items && res.items[0];
    check(a0 && a0.id === 'itVid000001' && a0.title === 'IT Song One' && a0.artist === 'IT Artist' && a0.duration === 225 && a0.thumbnail === 'https://lh3.googleusercontent.com/thumb=w120' && a0.url === 'https://www.youtube.com/watch?v=itVid000001' && Object.keys(a0).sort().join(',') === 'artist,duration,id,thumbnail,title,url', 'innertube: item exact shape, m:ss duration, best thumbnail, watch URL', a0);
    const a1 = res && res.items && res.items[1];
    check(a1 && a1.id === 'itVid000002' && a1.duration === 3723 && a1.artist === 'IT Channel' && /^https:\/\/i\.ytimg\.com\/vi\/itVid000002\/hqdefault\.jpg$/.test(a1.thumbnail || ''), 'innertube: h:mm:ss duration parsed + thumbnail fallback', a1);
    const a2 = res && res.items && res.items[2];
    check(a2 && a2.id === 'itVid000003' && a2.artist === 'IT Fixed Artist' && a2.duration === 245, 'innertube: duration also parsed from fixedColumns renderer', a2);
    check(reqs.length === 1 && /\/youtubei\/v1\/search/.test(reqs[0].url || '') && /"query":\s*"mỹ tâm"/.test(reqs[0].body || '') && /"clientName":\s*"WEB_REMIX"/.test(reqs[0].body || ''), 'innertube: POSTs WEB_REMIX query directly to music.youtube.com InnerTube path', reqs);
    check(!existsSync(unusedArgv), 'innertube: success returns without spawning yt-dlp', existsSync(unusedArgv));

    // Fallback on HTTP error / empty results / no valid items / timeout
    for (const m of ['fail', 'empty', 'novalid', 'badjson']) {
      mode = m;
      const fbOut = join(TMP, 'inner-fallback-' + m + '.json');
      const fbArgv = join(TMP, 'inner-fallback-argv-' + m + '.json');
      try { rmSync(fbArgv, { force: true }); } catch (e) {}
      r = await runHelperAsync(['search', 'fallback ' + m, fbOut], { AMV_YT_INNERTUBE: '1', AMV_YT_INNERTUBE_URL: itUrl, MOCK_YT_ARGV_FILE: fbArgv });
      res = readJson(fbOut);
      const argv = readJson(fbArgv);
      check(res && res.ok === true && res.state === 'done' && res.kind === 'search' && res.count === 2 && res.items && res.items[0] && res.items[0].id === 'vidOne12345', 'innertube: ' + m + ' falls back automatically to yt-dlp search', res);
      check(Array.isArray(argv) && argv.includes('ytsearch20:fallback ' + m), 'innertube: ' + m + ' fallback invokes yt-dlp ytsearch20:', argv);
    }
    mode = 'slow'; delayMs = 600;
    const toOut = join(TMP, 'inner-fallback-timeout.json');
    r = await runHelperAsync(['search', 'fallback timeout', toOut], { AMV_YT_INNERTUBE: '1', AMV_YT_INNERTUBE_URL: itUrl, AMV_YT_INNERTUBE_TIMEOUT: '0.25' });
    res = readJson(toOut);
    check(res && res.ok === true && res.items && res.items[0] && res.items[0].id === 'vidOne12345', 'innertube: short timeout falls back to yt-dlp search', res);

    // YouTube URL query uses existing yt-dlp/url behavior (skips InnerTube)
    mode = 'ok';
    const urlQ = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const urlOut = join(TMP, 'inner-url-query.json');
    const urlArgv = join(TMP, 'inner-url-argv.json');
    const reqsBefore = reqs.length;
    r = await runHelperAsync(['search', urlQ, urlOut], { AMV_YT_INNERTUBE: '1', AMV_YT_INNERTUBE_URL: itUrl, MOCK_YT_ARGV_FILE: urlArgv });
    res = readJson(urlOut);
    const uargv = readJson(urlArgv);
    check(reqs.length === reqsBefore && Array.isArray(uargv) && uargv.includes('ytsearch20:' + urlQ) && res && res.ok === true, 'innertube: YouTube URL query skips InnerTube and keeps yt-dlp search path', { reqs: reqs.length - reqsBefore, uargv, res });

    // --abort-file before request and mid-flight
    const abBeforeOut = join(TMP, 'inner-abort-before.json');
    const abBeforeFlag = abBeforeOut + '.abort';
    try { rmSync(abBeforeFlag, { force: true }); } catch (e) {}
    writeFileSync(abBeforeFlag, '');
    const reqsBeforeAbort = reqs.length;
    r = await runHelperAsync(['search', 'abort before', abBeforeOut, '--abort-file', abBeforeFlag], { AMV_YT_INNERTUBE: '1', AMV_YT_INNERTUBE_URL: itUrl });
    res = readJson(abBeforeOut);
    check(r.status === 0 && res && res.state === 'cancelled' && res.code === 'CANCELLED' && reqs.length === reqsBeforeAbort && !existsSync(abBeforeFlag), 'innertube: --abort-file present before request cancels with no HTTP call', { res, reqs: reqs.length - reqsBeforeAbort });

    mode = 'slow'; delayMs = 420;
    const abMidOut = join(TMP, 'inner-abort-mid.json');
    const abMidFlag = abMidOut + '.abort';
    const abMidArgv = join(TMP, 'inner-abort-mid-argv.json');
    try { rmSync(abMidFlag, { force: true }); rmSync(abMidArgv, { force: true }); } catch (e) {}
    const reqsBeforeMid = reqs.length;
    const pMid = runHelperAsync(['search', 'abort mid', abMidOut, '--abort-file', abMidFlag], { AMV_YT_INNERTUBE: '1', AMV_YT_INNERTUBE_URL: itUrl, MOCK_YT_ARGV_FILE: abMidArgv }, 10000);
    for (let i = 0; i < 100; i++) {
      if (reqs.length > reqsBeforeMid) break;
      await sleep(10);
    }
    writeFileSync(abMidFlag, '');
    r = await pMid;
    res = readJson(abMidOut);
    check(r.status === 0 && res && res.state === 'cancelled' && res.code === 'CANCELLED' && !existsSync(abMidFlag) && !existsSync(abMidArgv), 'innertube: --abort-file during request cancels after response and skips yt-dlp fallback', { res, flag: existsSync(abMidFlag), fallbackSpawned: existsSync(abMidArgv) });
  } finally {
    mode = 'ok';
    if (typeof srv.closeAllConnections === 'function') { try { srv.closeAllConnections(); } catch (e) {} }
    await new Promise((resolve) => srv.close(resolve));
  }
}

async function testWindowsYtdlpDetection() {
  console.log('\n[Python helper: Windows yt-dlp detection (winget/pip/scoop/choco/registry/default managed)]');
  const makeWinEnv = (label) => {
    const base = join(TMP, 'win-detect-' + label);
    rmSync(base, { recursive: true, force: true });
    const dirs = {
      LOCALAPPDATA: join(base, 'Local'),
      APPDATA: join(base, 'Roaming'),
      ProgramFiles: join(base, 'PF'),
      'ProgramFiles(x86)': join(base, 'PF86'),
      ProgramData: join(base, 'PD'),
      USERPROFILE: join(base, 'User'),
      OTHER_TOOLS: join(base, 'other-tools'),
    };
    for (const v of Object.values(dirs)) mkdirSync(v, { recursive: true });
    const env = {
      AMV_YTDLP: null, AMV_YT_TOOLS_DIR: null, AMV_YT_OS: 'win32', AMV_YT_PYTHON: '',
      AMV_YT_INNERTUBE: '0', PATH: join(TMP, 'empty'), PYTHONPATH: '',
      LOCALAPPDATA: dirs.LOCALAPPDATA, APPDATA: dirs.APPDATA,
      ProgramFiles: dirs.ProgramFiles, 'ProgramFiles(x86)': dirs['ProgramFiles(x86)'],
      ProgramData: dirs.ProgramData, USERPROFILE: dirs.USERPROFILE,
    };
    return { base, dirs, env };
  };
  const placeExe = (file, script = mockScript) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, script);
    chmodSync(file, 0o755);
    return file;
  };
  const cases = [
    { name: 'winget-links', kind: 'winget', file: (d) => join(d.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe') },
    { name: 'winget-packages', kind: 'winget', file: (d) => join(d.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages', 'yt-dlp.yt-dlp_2026.1.1', 'yt-dlp.exe') },
    { name: 'winget-machine-links', kind: 'winget', file: (d) => join(d.ProgramFiles, 'WinGet', 'Links', 'yt-dlp.exe') },
    { name: 'winget-machine-packages', kind: 'winget', file: (d) => join(d.ProgramFiles, 'WinGet', 'Packages', 'yt-dlp.yt-dlp_1', 'yt-dlp.exe') },
    { name: 'pip-roaming', kind: 'pip', file: (d) => join(d.APPDATA, 'Python', 'Python313', 'Scripts', 'yt-dlp.exe') },
    { name: 'pip-local', kind: 'pip', file: (d) => join(d.LOCALAPPDATA, 'Programs', 'Python', 'Python312', 'Scripts', 'yt-dlp.exe') },
    { name: 'scoop', kind: 'scoop', file: (d) => join(d.USERPROFILE, 'scoop', 'shims', 'yt-dlp.exe') },
    { name: 'choco', kind: 'choco', file: (d) => join(d.ProgramData, 'chocolatey', 'bin', 'yt-dlp.exe') },
    { name: 'default-managed', kind: 'managed', file: (d) => join(d.APPDATA, 'foobar2000-v2', 'amv-tools', 'yt-dlp.exe'), defaultManaged: true },
  ];
  for (const c of cases) {
    const setup = makeWinEnv(c.name);
    const exe = placeExe(c.file(setup.dirs));
    const out = join(TMP, 'win-probe-' + c.name + '.json');
    rmSync(out, { force: true });
    const r = runHelper(['probe', out, setup.dirs.OTHER_TOOLS], setup.env);
    const res = readJson(out);
    check(r.status === 0 && res && res.ok === true && res.ytdlp && res.ytdlp.path === exe && res.ytdlp.kind === c.kind,
      `Windows detection (${c.name}): finds absolute ${c.kind} yt-dlp path`, { status: r.status, stderr: (r.stderr || '').slice(0, 200), res });
    if (c.defaultManaged) {
      const out2 = join(TMP, 'win-probe-sentinel.json');
      rmSync(out2, { force: true });
      const r2 = runHelper(['probe', out2, '@default-tools'], setup.env);
      const res2 = readJson(out2);
      check(r2.status === 0 && res2 && res2.ok === true && res2.ytdlp && res2.ytdlp.path === exe,
        'Windows detection: @default-tools sentinel resolves to %APPDATA%\\foobar2000-v2\\amv-tools', res2);
    }
  }

  // Found Windows path (winget) must also be used by search / resolve / stream-url (fast) / download.
  {
    const setup = makeWinEnv('winget-run');
    const exe = placeExe(join(setup.dirs.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe'));
    const run = {};
    const pOut = join(TMP, 'win-run-probe.json');
    let r = runHelper(['probe', pOut, setup.dirs.OTHER_TOOLS], setup.env);
    run.probe = readJson(pOut);
    check(r.status === 0 && run.probe && run.probe.ok === true && run.probe.ytdlp && run.probe.ytdlp.path === exe,
      'Windows winget path: probe uses detected absolute path', run.probe);
    const sOut = join(TMP, 'win-run-search.json');
    r = runHelper(['search', 'win query', sOut, '--tools-dir', '@default-tools'], setup.env);
    run.search = readJson(sOut);
    check(r.status === 0 && run.search && run.search.ok === true && run.search.count === 2,
      'Windows winget path: search uses detected absolute path', { status: r.status, stderr: (r.stderr || '').slice(0, 200), res: run.search });
    const rOut = join(TMP, 'win-run-resolve.json');
    r = runHelper(['resolve', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', rOut, '--tools-dir', '@default-tools'], setup.env);
    run.resolve = readJson(rOut);
    check(r.status === 0 && run.resolve && run.resolve.ok === true && run.resolve.kind === 'track',
      'Windows winget path: resolve uses detected absolute path', run.resolve);
    const stOut = join(TMP, 'win-run-stream.json');
    r = runHelper(['stream-url', 'https://www.youtube.com/watch?v=streamVid001', stOut, '@default-tools'], setup.env);
    run.stream = readJson(stOut);
    check(r.status === 0 && run.stream && run.stream.ok === true && run.stream.streamable === true,
      'Windows winget path: stream-url (find_ytdlp_fast) uses detected absolute path', run.stream);
    const dlDir = join(TMP, 'win-run-dl');
    rmSync(dlDir, { recursive: true, force: true });
    const dlStatus = join(TMP, 'win-run-dl.status');
    r = runHelper(['download', 'https://www.youtube.com/watch?v=dlWin000001', 'dlWin000001', dlDir, dlStatus, dlStatus + '.abort', '@default-tools'], setup.env);
    run.download = readJson(dlStatus);
    check(r.status === 0 && run.download && run.download.state === 'done' && existsSync(run.download.path),
      'Windows winget path: download uses detected absolute path', run.download);
  }

  // Registry PATH fallback (HKCU + HKLM) via fake winreg on non-Windows test host.
  {
    const regBase = join(TMP, 'win-reg');
    rmSync(regBase, { recursive: true, force: true });
    const regBin = join(regBase, 'custom bin');
    mkdirSync(regBin, { recursive: true });
    const exe = placeExe(join(regBin, 'yt-dlp.exe'));
    const emptyDirs = {};
    for (const k of ['LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'USERPROFILE']) {
      const d = join(regBase, k);
      mkdirSync(d, { recursive: true });
      emptyDirs[k] = d;
    }
    const regCode = [
      'import sys, os, types, json',
      'sys.path.insert(0, ' + JSON.stringify(__dirname) + ')',
      'import amv_youtube as y',
      'class Key:',
      '    def __init__(self, root, sub): self.root = root; self.sub = sub',
      '    def __enter__(self): return self',
      '    def __exit__(self, *a): return False',
      'wr = types.ModuleType("winreg")',
      'wr.HKEY_CURRENT_USER = 1',
      'wr.HKEY_LOCAL_MACHINE = 2',
      'def OpenKey(root, sub): return Key(root, sub)',
      'def QueryValueEx(key, name):',
      '    val = os.environ.get("FAKE_HKCU_PATH" if key.root == 1 else "FAKE_HKLM_PATH", "")',
      '    if not val: raise FileNotFoundError(name)',
      '    return val, 1',
      'wr.OpenKey = OpenKey',
      'wr.QueryValueEx = QueryValueEx',
      'sys.modules["winreg"] = wr',
      'tools = os.environ.get("TEST_TOOLS_DIR")',
      'print(json.dumps({"probe": y.find_ytdlp(tools), "fast": y.find_ytdlp_fast(tools)}))',
    ].join('\n');
    for (const which of ['hkcu', 'hklm']) {
      const env = Object.assign({}, process.env, emptyDirs, {
        AMV_YT_OS: 'win32', AMV_YT_PYTHON: '', PATH: join(TMP, 'empty'), PYTHONPATH: '',
        TEST_TOOLS_DIR: join(regBase, 'other-tools'), REG_BIN: regBin,
        FAKE_HKCU_PATH: '', FAKE_HKLM_PATH: '',
      });
      delete env.AMV_YTDLP;
      delete env.AMV_YT_TOOLS_DIR;
      if (which === 'hkcu') env.FAKE_HKCU_PATH = 'C:\\\\definitely-missing;"%REG_BIN%"';
      else env.FAKE_HKLM_PATH = regBin;
      const rr = spawnSync(PY, ['-c', regCode], { env, encoding: 'utf8', timeout: 15000 });
      let parsed = null;
      try { parsed = JSON.parse((rr.stdout || '').trim().split(/\r?\n/).pop()); } catch (e) {}
      check(rr.status === 0 && parsed && parsed.probe && parsed.probe.path === exe && parsed.probe.kind === 'path' && parsed.fast && parsed.fast.path === exe,
        `Windows detection: registry ${which.toUpperCase()} PATH fallback (+ %VAR% expansion)`, { status: rr.status, stderr: (rr.stderr || '').slice(0, 300), parsed });
    }
  }
}

async function testManagedInstallPython() {
  console.log('\n[Python helper: managed atomic download / update / verify]');
  const reqs = [];
  const pad = '# padding\n'.repeat(12000);
  const script = (ver, ok = true) => `#!/bin/sh\n${ok ? `echo ${ver}\nexit 0\n` : 'echo broken >&2\nexit 9\n'}${pad}`;
  let zipappBuf = null;
  if (PY311) {
    const zipSrc = join(TMP, 'install-good-zipapp');
    rmSync(zipSrc, { recursive: true, force: true });
    mkdirSync(zipSrc, { recursive: true });
    const zipFile = makeZipapp(join(zipSrc, 'yt-dlp'), "print('2026.12.13-dl-zipapp')\n");
    zipappBuf = readFileSync(zipFile);
  }
  const srv = createServer((req, res) => {
    reqs.push({ url: req.url, ua: req.headers['user-agent'] || '' });
    const u = req.url || '';
    let body = null;
    if (u === '/good/yt-dlp') body = zipappBuf || script('2026.12.13-dl-zipapp');
    else if (u === '/good/yt-dlp_macos') body = script('2026.12.13-dl-macos');
    else if (u === '/good/yt-dlp.exe') body = script('2026.12.13-dl-windows');
    else if (u === '/good/yt-dlp_linux') body = script('2026.12.13-dl-linux');
    else if (u === '/bad-verify/yt-dlp_macos') body = script('broken', false);
    else if (u === '/bad-verify/yt-dlp') body = zipappBuf || script('broken', false);
    else { res.writeHead(404); res.end('not found'); return; }
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.length) });
    const split = Math.min(64 * 1024, Math.max(1, Math.floor(buf.length / 2)));
    res.write(buf.subarray(0, split));
    setTimeout(() => { try { res.end(buf.subarray(split)); } catch (e) {} }, 180);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    // macOS + suitable Python >= 3.11: download official zipapp asset yt-dlp -> <tools>/yt-dlp
    const toolsMac = join(TMP, 'install-tools-mac');
    rmSync(toolsMac, { recursive: true, force: true });
    const statusMac = join(TMP, 'install-mac.status');
    rmSync(statusMac, { force: true });
    const pMac = runHelperAsync(['install', toolsMac, statusMac], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsMac, AMV_YT_OS: 'darwin', AMV_YT_PYTHON: PY311, AMV_YTDLP_BASE_URL: base + '/good' }, 20000);
    let settled = false;
    pMac.then(() => { settled = true; });
    let sawRunning = false, sawProgress = false;
    for (let i = 0; i < 150 && !settled; i++) {
      const st = readJson(statusMac);
      if (st && st.state === 'running') {
        sawRunning = true;
        if (Number(st.got) > 0 && Number(st.total) > 0) sawProgress = true;
      }
      await sleep(20);
    }
    let r = await pMac;
    let res = readJson(statusMac);
    const targetMac = join(toolsMac, 'yt-dlp');
    check(r.status === 0 && res && res.state === 'done' && res.path === targetMac && res.version === '2026.12.13-dl-zipapp' && res.asset === 'yt-dlp' && res.packaging === 'zipapp', 'install macOS: suitable Python downloads official yt-dlp zipapp -> yt-dlp and verifies via python', res);
    check(sawRunning && sawProgress, 'install: streams running/progress JSON while downloading', { sawRunning, sawProgress });
    check(existsSync(targetMac) && (statSync(targetMac).mode & 0o111) !== 0, 'install macOS zipapp: target exists and is chmod +x', existsSync(targetMac) ? statSync(targetMac).mode.toString(8) : 'missing');
    check(existsSync(targetMac) && readFileSync(targetMac).subarray(0, 40).includes(Buffer.from('PK\x03\x04', 'binary')), 'install macOS zipapp: downloaded file keeps zipapp magic + shebang', existsSync(targetMac) ? readFileSync(targetMac).subarray(0, 40).toString('utf8') : 'missing');
    check(!existsSync(join(toolsMac, 'yt-dlp.tmp')) && !existsSync(join(toolsMac, 'yt-dlp.tmp.exe')), 'install: .tmp file removed after atomic move', readdirSync(toolsMac));
    const macReq = reqs.find((x) => x.url === '/good/yt-dlp');
    check(!!macReq && /FoobarReborn-ytdlp-installer/.test(macReq.ua), 'install zipapp: requests asset yt-dlp with installer User-Agent', macReq);

    const probeOut = join(TMP, 'install-probe.json');
    r = runHelper(['probe', probeOut, toolsMac], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsMac, AMV_YT_PYTHON: PY311, PATH: join(TMP, 'empty'), PYTHONPATH: '' });
    res = readJson(probeOut);
    check(res && res.ok === true && res.ytdlp && res.ytdlp.kind === 'managed' && res.ytdlp.path === targetMac && res.ytdlp.version === '2026.12.13-dl-zipapp' && res.ytdlp.packaging === 'zipapp' && res.ytdlp.exe === PY311 && (res.ytdlp.args || []).includes(targetMac), 'install zipapp: probe finds managed zipapp and runs it through suitable Python', res && res.ytdlp);

    // macOS fallback: no suitable Python -> download native yt-dlp_macos as before
    const toolsMacFb = join(TMP, 'install-tools-mac-fallback');
    rmSync(toolsMacFb, { recursive: true, force: true });
    const statusMacFb = join(TMP, 'install-mac-fallback.status');
    rmSync(statusMacFb, { force: true });
    r = await runHelperAsync(['install', toolsMacFb, statusMacFb], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsMacFb, AMV_YT_OS: 'darwin', AMV_YT_PYTHON: '', AMV_YTDLP_BASE_URL: base + '/good' }, 20000);
    res = readJson(statusMacFb);
    const targetMacFb = join(toolsMacFb, 'yt-dlp');
    check(r.status === 0 && res && res.state === 'done' && res.path === targetMacFb && res.version === '2026.12.13-dl-macos' && res.asset === 'yt-dlp_macos' && res.packaging === 'native' && existsSync(targetMacFb) && readFileSync(targetMacFb, 'utf8').startsWith('#!/bin/sh'), 'install macOS fallback: no suitable Python downloads native yt-dlp_macos', res);
    const probeOutFb = join(TMP, 'install-probe-fallback.json');
    r = runHelper(['probe', probeOutFb, toolsMacFb], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsMacFb, AMV_YT_PYTHON: '', PATH: join(TMP, 'empty'), PYTHONPATH: '' });
    res = readJson(probeOutFb);
    check(res && res.ok === true && res.ytdlp && res.ytdlp.kind === 'managed' && res.ytdlp.path === targetMacFb && res.ytdlp.version === '2026.12.13-dl-macos' && res.ytdlp.packaging === 'native' && res.ytdlp.exe === targetMacFb, 'install macOS fallback: probe uses native managed binary directly', res && res.ytdlp);

    // Windows asset selection through full mocked install
    const toolsWin = join(TMP, 'install-tools-win');
    rmSync(toolsWin, { recursive: true, force: true });
    const statusWin = join(TMP, 'install-win.status');
    r = await runHelperAsync(['install', toolsWin, statusWin], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsWin, AMV_YT_OS: 'win32', AMV_YT_PYTHON: PY311, AMV_YTDLP_BASE_URL: base + '/good' }, 20000);
    res = readJson(statusWin);
    const targetWin = join(toolsWin, 'yt-dlp.exe');
    check(r.status === 0 && res && res.state === 'done' && res.path === targetWin && res.version === '2026.12.13-dl-windows' && existsSync(targetWin) && reqs.some((x) => x.url === '/good/yt-dlp.exe'), 'install Windows: downloads yt-dlp.exe -> <tools>/yt-dlp.exe', { status: r.status, res });
    const probeWinOut = join(TMP, 'install-win-probe.json');
    r = runHelper(['probe', probeWinOut, toolsWin], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsWin, AMV_YT_OS: 'win32', PATH: join(TMP, 'empty'), PYTHONPATH: '' });
    res = readJson(probeWinOut);
    check(res && res.ok === true && res.ytdlp && res.ytdlp.kind === 'managed' && res.ytdlp.path === targetWin && res.ytdlp.packaging === 'native', 'install Windows: probe uses managed yt-dlp.exe directly', res && res.ytdlp);

    // Failed --version verification keeps the old binary and cleans the tmp file
    const toolsBad = join(TMP, 'install-tools-bad');
    rmSync(toolsBad, { recursive: true, force: true });
    mkdirSync(toolsBad, { recursive: true });
    const oldBin = join(toolsBad, 'yt-dlp');
    writeFileSync(oldBin, 'OLD-BINARY-SENTINEL');
    chmodSync(oldBin, 0o755);
    const statusBad = join(TMP, 'install-bad.status');
    r = await runHelperAsync(['install', toolsBad, statusBad], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsBad, AMV_YT_OS: 'darwin', AMV_YT_PYTHON: '', AMV_YTDLP_BASE_URL: base + '/bad-verify' }, 20000);
    res = readJson(statusBad);
    check(r.status !== 0 && res && res.state === 'error' && res.code === 'VERIFY_FAILED' && /failed --version/i.test(res.error || ''), 'install update: failed --version -> structured VERIFY_FAILED error', res);
    check(readFileSync(oldBin, 'utf8') === 'OLD-BINARY-SENTINEL' && !existsSync(join(toolsBad, 'yt-dlp.tmp')), 'install update: old binary kept + tmp cleaned when verification fails', { content: readFileSync(oldBin, 'utf8'), files: readdirSync(toolsBad) });

    // Download failure (HTTP 404) also keeps old binary
    rmSync(statusBad, { force: true });
    r = await runHelperAsync(['install', toolsBad, statusBad], { AMV_YTDLP: null, AMV_YT_TOOLS_DIR: toolsBad, AMV_YT_OS: 'darwin', AMV_YT_PYTHON: '', AMV_YTDLP_BASE_URL: base + '/legacy' }, 20000);
    res = readJson(statusBad);
    check(r.status !== 0 && res && res.state === 'error' && res.code === 'DOWNLOAD_FAILED' && readFileSync(oldBin, 'utf8') === 'OLD-BINARY-SENTINEL', 'install update: HTTP error -> structured DOWNLOAD_FAILED, old binary kept', res);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
}

function findRealYtdlpForLive() {
  const cands = [];
  if (process.env.AMV_YTDLP) cands.push({ path: process.env.AMV_YTDLP, label: 'AMV_YTDLP env' });
  for (const p of ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp']) cands.push({ path: p, label: p });
  const which = spawnSync('/usr/bin/which', ['yt-dlp'], { encoding: 'utf8' });
  if ((which.stdout || '').trim()) cands.push({ path: which.stdout.trim(), label: 'PATH' });
  const home = process.env.HOME || '';
  if (home) cands.push({ path: join(home, 'Library', 'foobar2000-v2', 'amv-tools', 'yt-dlp'), label: 'managed yt-dlp (copied to temp dir)' });
  for (const c of cands) {
    try { if (c.path && existsSync(c.path) && statSync(c.path).isFile()) return c; } catch (e) {}
  }
  return null;
}

async function testLiveDetachedSearch() {
  console.log('\n[Live: detached background amv_youtube.py search + abort with real yt-dlp]');
  const real = findRealYtdlpForLive();
  if (!real) {
    console.log('SKIP live detached: no real yt-dlp binary found');
    return;
  }
  console.log('INFO live yt-dlp source:', real.label, real.path);
  const liveTools = join(TMP, 'live-bg-tools');
  const liveDir = join(TMP, 'live-bg');
  rmSync(liveTools, { recursive: true, force: true });
  rmSync(liveDir, { recursive: true, force: true });
  mkdirSync(liveTools, { recursive: true });
  mkdirSync(liveDir, { recursive: true });
  const bin = join(liveTools, 'yt-dlp');
  copyFileSync(real.path, bin);
  chmodSync(bin, 0o755);
  const env = Object.assign({}, process.env, { AMV_YT_TOOLS_DIR: liveTools, PATH: join(TMP, 'empty') + ':/usr/bin:/bin', PYTHONPATH: '' });
  delete env.AMV_YTDLP;
  const probeOut = join(liveDir, 'probe.json');
  const pr = spawnSync(PY, [helperPath, 'probe', probeOut, '--tools-dir', liveTools], { env, encoding: 'utf8', timeout: 30000 });
  const probeRes = readJson(probeOut);
  check(pr.status === 0 && probeRes && probeRes.ok === true && probeRes.ytdlp && probeRes.ytdlp.kind === 'managed' && probeRes.ytdlp.path === bin, 'live detached: temp tools dir managed yt-dlp detected (real profile untouched)', probeRes && probeRes.ytdlp);
  if (!probeRes || !probeRes.ok) return;

  // 1) Detached background search: spawn returns immediately, status JSON polled to completion.
  const outPath = join(liveDir, 'search.json');
  const abortPath = outPath + '.abort';
  const t0 = Date.now();
  const child = spawn(PY, [helperPath, 'search', 'Mỹ Tâm', outPath, '--abort-file', abortPath, '--tools-dir', liveTools], { env, stdio: 'ignore', detached: true });
  child.unref();
  const spawnMs = Date.now() - t0;
  check(spawnMs < 1000 && child.pid > 0, 'live detached: spawn returns immediately while search runs in background', { spawnMs, pid: child.pid });
  let sawRunning = false;
  let final = null;
  const deadline = Date.now() + 65000;
  while (Date.now() < deadline) {
    const st = readJson(outPath);
    if (st && st.state === 'running') sawRunning = true;
    if (st && (st.state === 'done' || st.state === 'error' || st.state === 'cancelled')) { final = st; break; }
    await sleep(120);
  }
  check(sawRunning, 'live detached: status JSON running observed while yt-dlp searches');
  check(final && final.ok === true && final.state === 'done' && final.kind === 'search' && final.count > 0 && final.items && final.items[0] && final.items[0].title, 'live detached: real "Mỹ Tâm" search completes with results via polled status JSON', final && { state: final.state, count: final.count, first: final.items && final.items[0], code: final.code, error: final.error });
  if (final && final.ok) console.log('INFO live detached search top:', JSON.stringify({ count: final.count, first: final.items[0].title, id: final.items[0].id }));

  // 2) Abort a real background search mid-flight: helper terminates yt-dlp child, removes abort flag.
  let cancelOk = false;
  let cancelDetail = null;
  for (let attempt = 1; attempt <= 2 && !cancelOk; attempt++) {
    const marker = 'NB120liveAbort' + attempt + Date.now().toString(36);
    const aOut = join(liveDir, 'abort-search-' + attempt + '.json');
    const aFlag = aOut + '.abort';
    let exited = false;
    const aChild = spawn(PY, [helperPath, 'search', marker, aOut, '--abort-file', aFlag, '--tools-dir', liveTools], { env, stdio: 'ignore', detached: true });
    aChild.on('exit', () => { exited = true; });
    aChild.unref();
    let running = false;
    for (let i = 0; i < 120; i++) {
      const st = readJson(aOut);
      if (st && st.state === 'running') { running = true; break; }
      await sleep(20);
    }
    await sleep(180);
    const beforeAbort = readJson(aOut);
    if (!running || !beforeAbort || beforeAbort.state !== 'running') {
      writeFileSync(aFlag, '');
      await sleep(400);
      continue;
    }
    writeFileSync(aFlag, '');
    let aFinal = null;
    const aDeadline = Date.now() + 6000;
    while (Date.now() < aDeadline) {
      const st = readJson(aOut);
      if (st && (st.state === 'cancelled' || st.state === 'done' || st.state === 'error')) { aFinal = st; break; }
      await sleep(40);
    }
    const exitDeadline = Date.now() + 3000;
    while (!exited && Date.now() < exitDeadline) await sleep(30);
    await sleep(250);
    const psOut = (spawnSync('/bin/ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' }).stdout || '');
    const orphan = psOut.split('\n').some((line) => line.includes(marker));
    cancelDetail = { attempt, running, beforeAbort: beforeAbort && beforeAbort.state, aFinal, exited, orphan, flagExists: existsSync(aFlag) };
    if (aFinal && aFinal.state === 'cancelled' && aFinal.code === 'CANCELLED' && exited && !orphan && !existsSync(aFlag)) cancelOk = true;
  }
  check(cancelOk, 'live abort: abort file cancels real background search, kills yt-dlp child, no orphan process', cancelDetail);
}

// ---------------- Playwright harness ----------------
async function launchBrowser() {
  let chromium;
  try {
    chromium = (await import(join(ROOT_DIR, 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    try { chromium = (await import('playwright-core')).chromium; } catch { return null; }
  }
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const executablePath of exePaths) {
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] }); } catch (e) {}
  }
  try { return await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch (e) { return null; }
}

function startServer() {
  return new Promise((resolve) => {
    const s = createServer((req, res) => {
      const p = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
      if (p === 'favicon.ico') { res.writeHead(204); res.end(); return; }
      try {
        const body = readFileSync(join(WEB_ROOT, p));
        res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch { res.writeHead(404); res.end(); }
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

function mockSearchItems(q) {
  return [
    { id: 'srch0000001', title: 'Search Result ' + q, artist: 'Artist A', duration: 201, thumbnail: 'https://i.ytimg.com/vi/srch0000001/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=srch0000001' },
    { id: 'srch0000002', title: 'Search Result Two', artist: 'Artist B', duration: 150, thumbnail: 'https://i.ytimg.com/vi/srch0000002/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=srch0000002' },
  ];
}
const amvJoinTest = (base, name) => String(base).replace(/[/\\]+$/, '') + '/' + String(name).replace(/^[/\\]+/, '');
function mockPlaylist(key, count = 4) {
  const items = [];
  for (let i = 1; i <= count; i++) {
    const id = 'pl' + key + '000' + i;
    items.push({ id, title: 'Playlist ' + key + ' Track ' + i, artist: 'Pl Artist', duration: 180 + i, thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=' + id });
  }
  return { ok: true, kind: 'playlist', id: 'PL' + key, title: 'Mock Playlist ' + key, artist: 'Mock Channel', thumbnail: items[0].thumbnail, url: 'https://music.youtube.com/playlist?list=PL' + key, count: items.length, items };
}

async function runPlaywright() {
  const browser = await launchBrowser();
  if (!browser) { console.log('SKIP playwright (browser unavailable)'); return; }
  const srv = await startServer();
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;

  async function openScenario(name, cfg = {}) {
    const FS = '/tmp/nb115-yt-mockfs-' + name;
    rmSync(FS, { recursive: true, force: true });
    mkdirSync(FS, { recursive: true });
    const profile = '/tmp/nb115-yt-profile-' + name;
    const disk = (p) => FS + String(p || '');
    const host = {
      FS, profile, disk, cfg,
      probeRes: cfg.probeRes || { ok: true, code: 'OK', ytdlp: { kind: 'path', path: '/usr/local/bin/yt-dlp', version: 'mock' } },
      searchRes: cfg.searchRes || null,
      resolveRes: cfg.resolveRes || null,
      streamRes: cfg.streamRes || null,
      proxyMode: cfg.proxyMode || 'ok',
      proxyJobs: new Map(),
      manual: !!cfg.manual,
      autoFinishMs: cfg.autoFinishMs || 160,
      downloadSize: cfg.downloadSize || 4096,
      downloads: [],
      allDownloads: new Map(),
      active: 0, peak: 0, spawns: [], pendingSearch: [], pendingResolve: [], pendingProbe: [], pendingInstall: [],
      pendingStreams: [], bgJobs: new Map(), abortWrites: [], onWrite: null, httpSeq: 0, httpReceipts: 0,
    };
    const writeDisk = (p, content) => {
      const full = disk(p);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    };
    const writeStatus = (statusPath, obj) => writeDisk(statusPath, JSON.stringify(obj));
    host.writeDisk = writeDisk;
    host.writeStatus = writeStatus;
    host.finishDownload = (id, mode) => {
      const job = host.allDownloads.get(id);
      if (!job || !job.active) return false;
      job.active = false;
      if (job.timer) clearTimeout(job.timer);
      host.active = Math.max(0, host.active - 1);
      if (mode === 'fail') {
        writeStatus(job.statusPath, { state: 'error', code: 'YTDLP_FAILED', errorKey: 'yt.err.failed', error: 'Mock download failure' });
        return true;
      }
      if (mode === 'outdated') {
        writeStatus(job.statusPath, { state: 'error', code: 'YTDLP_FAILED', errorKey: 'yt.err.failed', error: 'Unable to extract player response', updateSuggested: true });
        return true;
      }
      const destDir = job.outDir + '/' + job.id;
      const relPath = destDir + '/' + job.id + '.m4a';
      const full = disk(relPath);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, Buffer.alloc(host.downloadSize, 7));
      writeStatus(job.statusPath, { state: 'done', path: relPath, ext: 'm4a', size: host.downloadSize, got: host.downloadSize, total: host.downloadSize, pct: 100 });
      return true;
    };
    host.progressDownload = (id, got, total) => {
      const job = host.allDownloads.get(id);
      if (!job || !job.active) return false;
      writeStatus(job.statusPath, { state: 'running', got, total, pct: Math.floor((got / total) * 100) });
      return true;
    };
    host.startInstall = ({ toolsDir, statusPath }) => {
      const isWin = cfg.installOs === 'win32';
      const target = amvJoinTest(toolsDir || (profile + '/amv-tools'), isWin ? 'yt-dlp.exe' : 'yt-dlp');
      const rec = { toolsDir, statusPath, target, active: true };
      host.pendingInstall.push(rec);
      writeStatus(statusPath, { state: 'running', phase: 'downloading', got: 0, total: 1000, pct: 0, os: isWin ? 'win32' : 'darwin', path: target });
      rec.progress = (got, total, phase = 'downloading') => {
        if (!rec.active) return false;
        writeStatus(statusPath, { state: 'running', phase, got, total, pct: total > 0 ? Math.floor((got / total) * 100) : 0 });
        return true;
      };
      rec.finish = () => {
        if (!rec.active) return false;
        rec.active = false;
        const ver = String(cfg.installVersion || '2026.12.13-mock');
        writeDisk(target, '#!/bin/sh\necho ' + ver + '\n');
        writeStatus(statusPath, { state: 'done', path: target, version: ver, kind: 'managed', os: isWin ? 'win32' : 'darwin', got: 1000, total: 1000, pct: 100 });
        host.probeRes = { ok: true, code: 'OK', ytdlp: { kind: 'managed', path: target, exe: target, args: [], version: ver } };
        return true;
      };
      rec.fail = (code, error) => {
        if (!rec.active) return false;
        rec.active = false;
        writeStatus(statusPath, { state: 'error', code: code || cfg.installFailCode || 'DOWNLOAD_FAILED', errorKey: 'yt.err.installFailed', error: error || cfg.installFailError || 'mock offline' });
        return true;
      };
      if (cfg.installHold) return rec;
      const shouldFail = cfg.installMode === 'fail';
      setTimeout(() => { if (rec.active) (shouldFail ? rec.fail() : rec.finish()); }, shouldFail ? 30 : 70);
      return rec;
    };
    host.startDownload = ({ url: dlUrl, id, outDir, statusPath, abortPath }) => {
      const job = { id, url: dlUrl, outDir, statusPath, abortPath, active: true, timer: null };
      host.downloads.push(job);
      host.allDownloads.set(id, job);
      host.active++;
      host.peak = Math.max(host.peak, host.active);
      writeStatus(statusPath, { state: 'running', got: 0, total: 0, pct: 0, phase: 'probing' });
      if (host.manual) return;
      setTimeout(() => { if (job.active) writeStatus(statusPath, { state: 'running', got: Math.floor(host.downloadSize * 0.4), total: host.downloadSize, pct: 40 }); }, 30);
      job.timer = setTimeout(() => { if (job.active) host.finishDownload(id); }, host.autoFinishMs);
    };
    host.finishBg = (job, res, forceState) => {
      if (!job || job.done || job.cancelled) return false;
      job.done = true;
      if (job.timer) clearTimeout(job.timer);
      let obj;
      if (forceState === 'cancelled') {
        obj = { ok: false, state: 'cancelled', code: 'CANCELLED', errorKey: 'yt.err.cancelled', error: 'Cancelled' };
      } else {
        obj = Object.assign({}, res || {});
        if (obj.state === undefined) obj.state = obj.ok === false ? 'error' : (job.defaultState || 'done');
        if (obj.ok === undefined) obj.ok = obj.state === 'done';
      }
      writeStatus(job.outPath, obj);
      host.bgJobs.delete(job.outPath);
      if (job.resolveSpawn) { try { job.resolveSpawn(); } catch (e) {} }
      return true;
    };
    host.startBgJob = ({ cmd, outPath, abortPath, query, res, hold, delayMs, defaultState }) => {
      writeStatus(outPath, { state: 'running', phase: cmd, query: query || '' });
      const job = {
        cmd, outPath, abortPath, query: query || '', done: false, cancelled: false,
        defaultState: defaultState || 'done', timer: null, resolveSpawn: null,
      };
      host.bgJobs.set(outPath, job);
      if (hold) {
        return new Promise((resolve) => {
          job.resolveSpawn = () => resolve({ success: true, exitCode: 0 });
          const entry = {
            query: query || '', out: outPath, abortPath, job,
            done: (r2) => host.finishBg(job, r2),
          };
          if (cmd === 'search') host.pendingSearch.push(entry);
          else host.pendingResolve.push(entry);
        });
      }
      const delay = delayMs == null ? 15 : delayMs;
      job.timer = setTimeout(() => { host.finishBg(job, res); }, delay);
      return Promise.resolve({ success: true, exitCode: 0 });
    };
    host.onWrite = (p) => {
      const ps = String(p || '');
      if (/\.abort$/i.test(ps)) {
        host.abortWrites.push(ps);
        for (const job of [...host.bgJobs.values()]) {
          if (job.abortPath && ps === job.abortPath && !job.cancelled) {
            job.cancelled = true;
            if (job.timer) clearTimeout(job.timer);
            if (job.resolveSpawn) { try { job.resolveSpawn(); } catch (e) {} }
            writeStatus(job.outPath, { ok: false, state: 'cancelled', code: 'CANCELLED', errorKey: 'yt.err.cancelled', error: 'Cancelled' });
            host.bgJobs.delete(job.outPath);
          }
        }
      }
      for (const job of host.allDownloads.values()) {
        if (!job || !job.active) continue;
        if (job.abortPath && ps === job.abortPath) {
          job.active = false;
          if (job.timer) clearTimeout(job.timer);
          host.active = Math.max(0, host.active - 1);
          writeStatus(job.statusPath, { state: 'cancelled' });
          rmSync(disk(job.outDir + '/' + job.id), { recursive: true, force: true });
        }
      }
    };
    host.writeMockFile = (virtualPath, content) => writeDisk(virtualPath, content);

    const context = await browser.newContext({ viewport: { width: 1320, height: 860 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    await page.exposeFunction('__ytHostCall', async (method, params) => {
      params = params || {};
      const ok = (o) => Object.assign({ success: true }, o || {});
      if (method === 'file.getInfo') {
        const pRaw = String(params.path || '');
        if (pRaw === '%profile%' || pRaw === '%profile%/') {
          if (cfg.profileNoPath) {
            return ok({
              exists: true, isFile: false, isDirectory: true,
              parent: pathDirname(profile), name: profile.split('/').filter(Boolean).pop(),
            });
          }
          return ok({ exists: true, isFile: false, isDirectory: true, path: profile });
        }
        const p = disk(pRaw);
        if (!existsSync(p)) return ok({ exists: false });
        const st = statSync(p);
        return ok({ exists: true, isFile: st.isFile(), isDirectory: st.isDirectory(), size: st.size, modified: st.mtimeMs });
      }
      if (method === 'file.exists') {
        const pRaw = String(params.path || '');
        if (/^\/usr\/bin\/(?:python3|curl)$/.test(pRaw) || pRaw === 'python' || pRaw === 'python3') return ok({ exists: true });
        return ok({ exists: existsSync(disk(pRaw)) });
      }
      if (method === 'file.read') {
        const p = disk(params.path);
        if (!existsSync(p)) return { success: false };
        return ok({ content: readFileSync(p, 'utf8') });
      }
      if (method === 'file.write') {
        writeDisk(params.path, params.content || '');
        try { host.onWrite(String(params.path || '')); } catch (e) {}
        return ok();
      }
      if (method === 'file.delete') {
        try { rmSync(disk(params.path), { recursive: true, force: true }); } catch (e) {}
        return ok();
      }
      if (method === 'file.mkdir') {
        try { mkdirSync(disk(params.path), { recursive: true }); } catch (e) {}
        return ok();
      }
      if (method === 'file.list') {
        const p = disk(params.path);
        if (!existsSync(p)) return ok({ files: [], directories: [] });
        let ents = [];
        try { ents = readdirSync(p, { withFileTypes: true }); } catch (e) {}
        return ok({ files: ents.filter((e) => e.isFile()).map((e) => e.name), directories: ents.filter((e) => e.isDirectory()).map((e) => e.name) });
      }
      if (method === 'shell.spawn') {
        const args = (params.args || []).map(String);
        const exe = String(params.executable || '');
        const scriptIdx = args.findIndex((a) => /amv-youtube\.py$/.test(a));
        if (scriptIdx >= 0) {
          const cmd = args[scriptIdx + 1];
          const rest = args.slice(scriptIdx + 2);
          const parseBgArgs = (arr) => {
            const pos = []; const flags = {};
            for (let i = 0; i < arr.length; i++) {
              const a = String(arr[i]);
              if (a === '--abort-file' && i + 1 < arr.length) { flags.abortFile = String(arr[++i]); continue; }
              if (a === '--tools-dir' && i + 1 < arr.length) { flags.toolsDir = String(arr[++i]); continue; }
              if (a.startsWith('--abort-file=')) { flags.abortFile = a.slice('--abort-file='.length); continue; }
              if (a.startsWith('--tools-dir=')) { flags.toolsDir = a.slice('--tools-dir='.length); continue; }
              pos.push(a);
            }
            return { pos, flags };
          };
          const parsed = parseBgArgs(rest);
          const pos = parsed.pos;
          const flags = parsed.flags;
          host.spawns.push({
            cmd, args: rest, wait: params.waitForExitMs, at: Date.now(),
            abortPath: flags.abortFile || '',
            toolsDir: flags.toolsDir || '',
            hasWaitForExitMs: Object.prototype.hasOwnProperty.call(params || {}, 'waitForExitMs'),
          });
          if (cmd === 'probe') {
            const out = pos[0];
            const holdProbe = !!host.cfg.probeHold;
            const res = holdProbe ? await new Promise((resolve) => {
              const job = {
                cmd: 'probe', outPath: out, abortPath: '', query: '', done: false, cancelled: false,
                defaultState: host.probeRes && host.probeRes.ok === false ? 'error' : 'done', timer: null, resolveSpawn: null,
              };
              writeStatus(out, { state: 'running', phase: 'probe' });
              host.bgJobs.set(out, job);
              job.resolveSpawn = () => resolve({ success: true, exitCode: 0 });
              host.pendingProbe.push({ out, job, done: (r2) => host.finishBg(job, r2 || host.probeRes) });
            }) : null;
            if (holdProbe) return res;
            return await host.startBgJob({
              cmd: 'probe', outPath: out, abortPath: '', res: host.probeRes,
              delayMs: host.cfg.probeDelayMs == null ? 10 : host.cfg.probeDelayMs,
              defaultState: host.probeRes && host.probeRes.ok === false ? 'error' : 'done',
            });
          }
          if (cmd === 'search') {
            const query = pos[0];
            const out = pos[1];
            const abortPath = flags.abortFile || '';
            let res = host.searchRes;
            if (typeof res === 'function') res = res(query);
            if (!res) res = { ok: true, kind: 'search', query, count: 2, items: mockSearchItems(query) };
            const hold = !!(host.cfg.searchHold && host.cfg.searchHold[query]);
            return await host.startBgJob({
              cmd: 'search', outPath: out, abortPath, query, res, hold,
              delayMs: host.cfg.searchDelayMs,
              defaultState: res && res.ok === false ? 'error' : 'done',
            });
          }
          if (cmd === 'resolve') {
            const rUrl = pos[0], out = pos[1];
            const abortPath = flags.abortFile || '';
            let res = host.resolveRes;
            if (typeof res === 'function') res = res(rUrl);
            if (!res) {
              if (/[?&]list=/.test(rUrl) || /\/playlist/.test(rUrl)) res = mockPlaylist('UI', 3);
              else res = { ok: true, kind: 'track', id: 'dQw4w9WgXcQ', title: 'Mock Single Video', count: 1, items: [{ id: 'dQw4w9WgXcQ', title: 'Mock Single Video', artist: 'Single Artist', duration: 212, thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', url: rUrl }] };
            }
            const hold = !!(host.cfg.resolveHold && host.cfg.resolveHold[rUrl]);
            return await host.startBgJob({
              cmd: 'resolve', outPath: out, abortPath, query: rUrl, res, hold,
              delayMs: host.cfg.resolveDelayMs,
              defaultState: res && res.ok === false ? 'error' : 'done',
            });
          }
          if (cmd === 'stream-url') {
            const sUrl = rest[0], out = rest[1];
            let abortPath = '';
            const ai = rest.indexOf('--abort-file');
            if (ai >= 0) abortPath = String(rest[ai + 1] || '');
            let res = host.streamRes;
            if (typeof res === 'function') res = res(sUrl);
            if (!res) res = { ok: false, code: 'STREAM_UNAVAILABLE', error: 'mock stream-url unavailable' };
            const pend = { url: sUrl, out, abortPath, res, done: false };
            const doFinish = (override) => {
              if (pend.done) return false;
              pend.done = true;
              const r = override || res;
              const final = Object.assign({}, r);
              if (/streamVid001|bufVid|paVid/.test(sUrl) && !final.id) final.id = sUrl;
              writeDisk(out, JSON.stringify(r));
              return true;
            };
            pend.finish = doFinish;
            if (host.cfg.streamHold) {
              const hold = typeof host.cfg.streamHold === 'function' ? host.cfg.streamHold(sUrl) : !!host.cfg.streamHold;
              if (hold) { host.pendingStreams.push(pend); return ok({ exitCode: 0 }); }
            }
            doFinish(res);
            return ok({ exitCode: 0 });
          }
          if (cmd === 'download') {
            const [dlUrl, id, outDir, statusPath, abortPath] = rest;
            host.startDownload({ url: dlUrl, id, outDir, statusPath, abortPath });
            return ok({ exitCode: 0 });
          }
          if (cmd === 'install') {
            const [toolsDir, statusPath] = rest;
            host.startInstall({ toolsDir, statusPath });
            return ok({ exitCode: 0 });
          }
        }
        if (exe === '/bin/sh' && args[0] === '-c' && /df -kP/.test(String(args[1] || ''))) {
          const out = args[args.length - 1];
          writeDisk(out, 'Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/disk 100000000 1 50000000 1% /\n');
          return ok({ exitCode: 0 });
        }
        return ok({ exitCode: 0 });
      }
      if (method === 'http.get') {
        const u = String(params.url || '');
        const pm = /^http:\/\/127\.0\.0\.1:43821(\/[^?]*)(?:\?(.*))?$/.exec(u);
        const json = (status, obj) => ({ success: true, status, body: JSON.stringify(obj), headers: { 'content-type': 'application/json' } });
        let resp = pm ? json(404, { ok: false, error: 'not found' }) : { success: false, status: 404, body: '' };
        if (pm) {
          const pth = pm[1];
          const qs = new URLSearchParams(pm[2] || '');
          if (pth === '/health') resp = json(200, { ok: true, jobs: host.proxyJobs.size, version: 4 });
          else if (pth === '/ping') resp = json(200, { ok: true, amv: 'stream-proxy', version: 4 });
          else if (pth === '/register') {
            if (host.proxyMode === 'register-fail') resp = json(200, { ok: false, error: 'mock proxy register failed' });
            else {
              const fp = qs.get('path') || '';
              let desc = null;
              if (fp && existsSync(disk(fp))) { try { desc = JSON.parse(readFileSync(disk(fp), 'utf8')); } catch (e) {} }
              if (!fp || !existsSync(disk(fp))) resp = json(400, { ok: false, error: 'missing path' });
              else if (!desc || typeof desc !== 'object') resp = json(400, { ok: false, error: 'bad json' });
              else {
                const id = String(desc.id || '');
                const existing = host.proxyJobs.get(id);
                if (existing && existing.cachePath === String(desc.cachePath || '')) {
                  resp = json(200, { ok: true, id, streamUrl: existing.streamUrl, cached: false });
                } else {
                  const total = Number(desc.contentLength || 0) || 1048576;
                  const filename = String(desc.filename || (id + '.m4a'));
                  const job = {
                    id, desc, cachePath: String(desc.cachePath || ''), filename, total,
                    buffered: Math.min(total, Math.floor(total / 4)), complete: false, error: '',
                    streamUrl: 'http://127.0.0.1:43821/stream/' + encodeURIComponent(id) + '/' + encodeURIComponent(filename),
                  };
                  host.proxyJobs.set(id, job);
                  resp = json(200, { ok: true, id, streamUrl: job.streamUrl, cached: false });
                }
              }
            }
          } else if (pth === '/status') {
            const id = qs.get('id') || '';
            const job = host.proxyJobs.get(id);
            if (!job) resp = json(404, { ok: false, error: 'not found' });
            else {
              if (host.proxyMode === 'status-fail' && !job.error) job.error = 'mock upstream 403';
              const pct = job.complete ? 100 : (job.total > 0 ? Math.floor((job.buffered * 100) / job.total) : 0);
              resp = json(200, { ok: true, id: job.id, buffered: job.buffered, total: job.total, percent: pct, complete: job.complete, error: job.error || '' });
            }
          } else if (pth === '/cancel') {
            const id = qs.get('id') || '';
            const job = host.proxyJobs.get(id);
            if (!job) resp = json(404, { ok: false, error: 'not found' });
            else { job.error = 'cancelled'; job.complete = false; resp = json(200, { ok: true, id }); }
          }
        }
        if (params.async === true) {
          // Real bridge contract: async http.get returns an immediate receipt and
          // delivers the response later as the 'http:response' event.
          host.httpReceipts++;
          const requestId = 'http-' + (++host.httpSeq);
          const payload = Object.assign({ requestId }, resp);
          setTimeout(() => {
            try { page.evaluate((d) => { if (window.__ytEmit) window.__ytEmit('http:response', d); }, payload).catch(() => {}); } catch (e) {}
          }, 6);
          return { success: true, requestId, async: true };
        }
        return resp;
      }
      return ok();
    });

    await page.exposeFunction('__ytHost', async (op, arg) => {
      if (op === 'setManual') { host.manual = !!arg; return true; }
      if (op === 'finish') return host.finishDownload(String(arg));
      if (op === 'fail') return host.finishDownload(String(arg), 'fail');
      if (op === 'failOutdated') return host.finishDownload(String(arg), 'outdated');
      if (op === 'progress') return host.progressDownload(arg.id, arg.got, arg.total);
      if (op === 'spawns') return host.spawns.slice();
      if (op === 'stats') return { active: host.active, peak: host.peak, downloads: host.downloads.map((d) => ({ id: d.id, active: d.active })) };
      if (op === 'writeFile') { host.writeMockFile(arg.path, arg.content || 'x'); return true; }
      if (op === 'clearSpawns') { host.spawns.length = 0; return true; }
      if (op === 'finishStream') {
        const a = arg && typeof arg === 'object' ? arg : { url: String(arg || '') };
        const idx = host.pendingStreams.findIndex((p) => !p.done && (!a.url || p.url === a.url || p.url.includes('v=' + a.url)));
        if (idx < 0) return false;
        const p = host.pendingStreams[idx];
        if (a.cancelled) { p.done = true; return true; }
        return !!p.finish(a.res || null);
      }
      if (op === 'pendingStreams') {
        return host.pendingStreams.map((p) => ({ url: p.url, out: p.out, abortPath: p.abortPath, done: p.done }));
      }
      if (op === 'abortWrites') return host.abortWrites.slice();
      if (op === 'clearAborts') { host.abortWrites.length = 0; return true; }
      if (op === 'setProxyMode') { host.proxyMode = String(arg || 'ok'); return true; }
      if (op === 'httpReceipts') return host.httpReceipts;
      if (op === 'proxyJobs') {
        return [...host.proxyJobs.values()].map((j) => ({
          id: j.id, cachePath: j.cachePath, filename: j.filename,
          url: j.desc && j.desc.url, headers: j.desc && j.desc.headers,
          contentLength: j.desc && j.desc.contentLength, ext: j.desc && j.desc.ext,
          buffered: j.buffered, total: j.total, complete: j.complete, error: j.error,
        }));
      }
      if (op === 'proxyProgress') {
        const job = host.proxyJobs.get(String(arg && arg.id || ''));
        if (!job) return false;
        if (arg.total != null) job.total = Number(arg.total) || job.total;
        job.buffered = Number(arg.buffered) || 0;
        return true;
      }
      if (op === 'proxyFinish') {
        const job = host.proxyJobs.get(String(arg && arg.id || ''));
        if (!job) return false;
        const full = disk(job.cachePath);
        mkdirSync(dirname(full), { recursive: true });
        const size = Math.min(Number(job.total) || 65536, 1048576);
        writeFileSync(full, Buffer.alloc(size, 7));
        job.buffered = job.total;
        job.complete = true;
        job.error = '';
        return true;
      }
      if (op === 'proxyError') {
        const job = host.proxyJobs.get(String(arg && arg.id || ''));
        if (!job) return false;
        job.error = String(arg && arg.error || 'mock proxy error');
        return true;
      }
      if (op === 'fileExists') return existsSync(disk(String(arg || '')));
      if (op === 'abortWrites') return host.abortWrites.slice();
      if (op === 'bgJobs') return [...host.bgJobs.values()].map((j) => ({ cmd: j.cmd, outPath: j.outPath, abortPath: j.abortPath, cancelled: j.cancelled }));
      if (op === 'readFile') { try { return readFileSync(disk(arg), 'utf8'); } catch (e) { return ''; } }
      return false;
    });

    await page.addInitScript(({ profilePath, expandM3u }) => {
      try { localStorage.clear(); } catch (e) {}
      window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
      window.__AMV_OTA_APPLY_DELAY_MS = 600000;
      const ok = (o) => Object.assign({ success: true }, o || {});
      const state = {
        playlists: [{ guid: 'g1', name: 'Chill', tracks: [], active: true }],
        playlistSeq: 1,
        played: [],
        userQueue: [],
        calls: [],
        activeGuid: 'g1',
        expandM3u: !!expandM3u,
      };
      window.__mock = state;
      window.__ytEvents = new Map();
      window.__ytEmit = (ev, data) => {
        for (const fn of [...(window.__ytEvents.get(ev) || [])]) { try { fn(data); } catch (e) {} }
      };
      const mkTrack = (p, title) => ({ path: p, absolutePath: p, subsong: 0, title: title || String(p).split('/').pop(), artist: 'Mock', album: 'Album', duration: 200, bitrate: 320, format: 'M4A', codec: 'M4A', formats: {} });
      const findPl = (guid) => state.playlists.find((p) => p.guid === guid) || null;
      window.fb2k = {
        async invoke(method, params) {
          params = params || {};
          const methodParams = method === 'shell.spawn'
            ? { args: (params.args || []).map(String), hasWaitForExitMs: Object.prototype.hasOwnProperty.call(params || {}, 'waitForExitMs') }
            : params;
          state.calls.push({ method, params: methodParams });
          if (method === 'playback.getState') return ok({ state: state.simPlay && state.live ? 'playing' : 'stopped' });
          if (method === 'playback.getCurrentTrack') return state.simPlay && state.live ? ok({ found: true, track: state.live }) : ok({ found: false });
          if (method === 'playback.getCurrentTrackIndex') return ok({ found: false });
          if (method === 'playback.getPosition') return ok({ position: 0, duration: 200 });
          if (method === 'playback.getVolume') return ok({ volume: 70, volumeDb: 0, muted: false });
          if (method === 'playback.getPlaybackOrder' || method === 'playback.getOrder') return ok({ order: 'default', name: 'default', index: 0 });
          if (method === 'playback.getOutputDevices') return ok({ devices: [], active: '' });
          if (method === 'titleformat.eval') {
            if (!(state.simPlay && state.live)) return ok({ result: '' });
            if (params.pattern === '[%title%]') return ok({ result: state.live.title });
            if (params.pattern === '[%codec%]') return ok({ result: 'AAC' });
            return ok({ result: '' });
          }
          if (method === 'lyrics.get') return ok({ available: false });
          if (method === 'queue.get') return ok({ items: state.userQueue.slice() });
          if (method === 'gf/queue.add') {
            for (const t of params.tracks || []) state.userQueue.push({ path: String(t.path || ''), absolutePath: String(t.path || ''), subsong: t.subsong || 0 });
            return ok({ count: state.userQueue.length });
          }
          if (method === 'gf/queue.reorder') return ok();
          if (method === 'queue.clear') { state.userQueue = []; return ok(); }
          if (method === 'playlist.getAll') {
            return ok({ playlists: state.playlists.map((p, i) => ({ index: i, guid: p.guid, name: p.name, trackCount: p.tracks.length, isActive: p.guid === state.activeGuid, isLocked: false, isAutoplaylist: false })) });
          }
          if (method === 'playlist.create') {
            const name = String(params.name || '').trim();
            const ex = state.playlists.find((p) => p.name === name);
            if (ex) return ok({ guid: ex.guid, index: state.playlists.indexOf(ex) });
            state.playlistSeq++;
            const p = { guid: 'pl-new-' + state.playlistSeq, name, tracks: [] };
            state.playlists.push(p);
            return ok({ guid: p.guid, index: state.playlists.length - 1 });
          }
          if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
            const p = findPl(params.playlistGuid || params.guid) || findPl(state.activeGuid) || state.playlists[0];
            const tracks = p ? p.tracks : [];
            const start = typeof params.start === 'number' ? params.start : 0;
            const count = typeof params.count === 'number' ? params.count : 500;
            return ok({ tracks: tracks.slice(start, start + count).map((t, i) => Object.assign({}, t, { index: start + i, formats: {} })), total: tracks.length });
          }
          if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') {
            const p = findPl(params.playlistGuid);
            if (!p) return { success: false, code: 'NO_PLAYLIST' };
            let added = 0;
            for (const raw of params.paths || []) {
              const path = String(raw || '');
              if (!path) continue;
              if (state.expandM3u && /\.m3u8$/i.test(path)) {
                const rr = await window.__ytHostCall('file.read', { path });
                const txt = rr && rr.success && typeof rr.content === 'string' ? rr.content : '';
                for (const line of txt.split(/\r?\n/)) {
                  const s = line.trim();
                  if (!s || s.charAt(0) === '#') continue;
                  p.tracks.push(mkTrack(s)); added++;
                }
                continue;
              }
              p.tracks.push(mkTrack(path)); added++;
            }
            return ok({ addedCount: added });
          }
          if (method === 'playlist.clear') { const p = findPl(params.playlistGuid); if (p) p.tracks = []; return ok(); }
          if (method === 'playlist.removeTracks') {
            const p = findPl(params.playlistGuid);
            if (p) { const drop = new Set((params.items || []).map(Number)); p.tracks = p.tracks.filter((t, i) => !drop.has(i)); }
            return ok();
          }
          if (method === 'playlist.setActive') { const p = findPl(params.playlistGuid); if (p) state.activeGuid = p.guid; return ok(); }
          if (method === 'playlist.playTrack') {
            const p = findPl(params.playlistGuid);
            const t = p && p.tracks[params.index];
            state.played.push({ guid: params.playlistGuid, index: params.index, path: t ? t.path : '' });
            if (state.simPlay && t) {
              // foobar2000 shows the bare file name for an untagged HTTP stream
              state.live = Object.assign({}, t, { title: String(t.path).split('/').pop().replace(/\.[^.]+$/, ''), artist: '' });
              setTimeout(() => {
                window.__ytEmit('playback:starting', { command: 'unknown', paused: false });
                window.__ytEmit('playback:trackChanged', state.live);
                window.__ytEmit('playback:stateChanged', { state: 'playing', position: 0, duration: 0, canSeek: true });
              }, 0);
            }
            return ok();
          }
          if (method === 'playlist.getActive') {
            const p = findPl(state.activeGuid) || state.playlists[0];
            return ok({ playlist: { guid: p.guid, name: p.name, trackCount: p.tracks.length }, guid: p.guid, name: p.name });
          }
          if (method === 'file.getInfo' || method === 'file.exists' || method === 'file.read' || method === 'file.write' || method === 'file.delete' || method === 'file.mkdir' || method === 'file.list' || method === 'shell.spawn' || method === 'http.get') {
            return window.__ytHostCall(method, params);
          }
          return ok();
        },
        on(ev, fn) {
          if (typeof fn !== 'function') return () => {};
          let set = window.__ytEvents.get(ev);
          if (!set) { set = new Set(); window.__ytEvents.set(ev, set); }
          set.add(fn);
          return () => set.delete(fn);
        },
        off(ev, fn) {
          const set = window.__ytEvents.get(ev);
          if (!set) return;
          if (fn) set.delete(fn); else set.clear();
        },
      };
    }, { profilePath: profile, expandM3u: !!cfg.expandM3u });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    try {
      await page.waitForFunction(() => !!(window.__amvYouTube && window.__amvYouTube.isReady && window.__amvYouTube.isReady() && window.__amvDownloadManager && window.__amvLang), null, { timeout: 20000 });
    } catch (e) {
      console.log('DEBUG page errors:', JSON.stringify(errors.slice(0, 5)), 'console:', JSON.stringify(consoleErrors.slice(0, 10)));
      throw e;
    }
    await sleep(350);
    return { browser, context, page, host, errors, consoleErrors, srv, FS, profile };
  }

  // ============ Scenario A: UI, i18n, search/resolve, actions, cache reuse ============
  console.log('\n[Playwright: tab, nav, VI/EN i18n, home state]');
  {
    const sc = await openScenario('ui', { manual: false });
    const { page, host, errors, context } = sc;
    const init = await page.evaluate(() => {
      const tab = document.querySelector('#sideTabs .seg[data-tab="yt"]');
      const nav = document.querySelector('[data-lib-nav="online-yt"]');
      const lbl = tab ? tab.querySelector('.segLbl') : null;
      return {
        tabExists: !!tab, tabText: lbl ? lbl.textContent.trim() : '', navExists: !!nav,
        navText: nav ? nav.textContent.trim() : '',
        navDlCh: nav ? nav.getAttribute('data-lib-dl-ch') : '',
        panelExists: !!document.getElementById('ytPanel'),
      };
    });
    check(init.tabExists && init.tabText === 'YouTube Music', 'tab: YouTube Music segment exists', init);
    check(init.navExists && init.navText.includes('YouTube Music') && init.navDlCh === 'youtube', 'nav: sidebar Online entry exists with youtube download channel', init);
    await page.click('[data-lib-nav="online-yt"]');
    await sleep(250);
    const shown = await page.evaluate(() => {
      const side = document.getElementById('side');
      const panel = document.getElementById('ytPanel');
      const r = panel.getBoundingClientRect();
      const active = [...document.querySelectorAll('#libNav .libNavBtn.on')].map((b) => b.dataset.libNav || '');
      return {
        ytMode: side.classList.contains('ytMode'), visible: r.width > 0 && r.height > 0,
        active, inputVis: (() => { const i = document.getElementById('ytSearch'); const b = i.getBoundingClientRect(); return b.width > 80 && b.height > 20; })(),
        placeholder: document.getElementById('ytSearch').placeholder,
        submit: document.getElementById('ytSubmit').textContent.trim(),
        hint: document.getElementById('ytHint').textContent.trim(),
        foot: document.getElementById('ytFootMsg').textContent.trim(),
      };
    });
    check(shown.ytMode && shown.visible && shown.inputVis, 'tab: sidebar click switches to YouTube panel', shown);
    check(shown.active.length === 1 && shown.active[0] === 'online-yt', 'nav: online-yt uniquely highlighted', shown.active);
    check(shown.placeholder.startsWith('Tìm bài hát') && shown.submit === 'Tìm' && shown.foot === 'Nguồn: YouTube Music', 'i18n vi: YouTube tab labels', shown);
    await page.waitForFunction(() => document.querySelector('#ytRes .ytMsg') && document.querySelector('#ytRes .ytMsg').textContent.includes('Tìm nhạc trên YouTube Music'), null, { timeout: 5000 }).catch(() => {});
    const homeVi = await page.evaluate(() => document.getElementById('ytRes').textContent);
    check(homeVi.includes('Tìm nhạc trên YouTube Music'), 'home: VI empty prompt shown', homeVi);
    await page.evaluate(() => window.__amvLang.set('en'));
    await sleep(150);
    const en = await page.evaluate(() => ({
      placeholder: document.getElementById('ytSearch').placeholder,
      submit: document.getElementById('ytSubmit').textContent.trim(),
      hint: document.getElementById('ytHint').textContent.trim(),
      foot: document.getElementById('ytFootMsg').textContent.trim(),
      home: document.getElementById('ytRes').textContent,
      tab: document.querySelector('#sideTabs .seg[data-tab="yt"] .segLbl').textContent.trim(),
      nav: document.querySelector('[data-lib-nav="online-yt"] .libNavLblTxt').textContent.trim(),
    }));
    check(en.placeholder.startsWith('Search songs') && en.submit === 'Search' && en.foot === 'Source: YouTube Music', 'i18n en: YouTube tab labels switch live', en);
    check(en.home.includes('Search YouTube Music') && en.tab === 'YouTube Music' && en.nav === 'YouTube Music', 'i18n en: home prompt and tab/nav labels', en);
    await page.evaluate(() => window.__amvLang.set('vi'));
    await sleep(120);

    console.log('\n[Playwright: search loading / results / recent / empty / error]');
    // loading state with held search
    host.cfg.searchHold = { holdquery: true };
    await page.fill('#ytSearch', 'holdquery');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => !!document.querySelector('#ytRes .ytSpin'), null, { timeout: 4000 }).catch(() => {});
    const loading = await page.evaluate(() => ({ spin: !!document.querySelector('#ytRes .ytSpin'), text: document.getElementById('ytRes').textContent }));
    check(loading.spin && loading.text.includes('Đang tìm trên YouTube'), 'search: loading spinner + message while background helper runs', loading);
    check(await page.evaluate(() => !!document.querySelector('#ytSearch') && window.__amvYouTube.snapshot().busy === true), 'search: page responsive while loading');
    const held = host.pendingSearch.shift();
    check(!!held, 'search: helper spawn held in mock host', host.pendingSearch.length);
    if (held) held.done({ ok: true, kind: 'search', query: held.query, count: 1, items: [{ id: 'held0000001', title: 'Held Result', artist: 'Held Artist', duration: 99, thumbnail: '', url: 'https://www.youtube.com/watch?v=held0000001' }] });
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 1, null, { timeout: 5000 }).catch(() => {});
    const heldRows = await page.evaluate(() => document.querySelectorAll('#ytRes .ytTrk').length);
    check(heldRows === 1, 'search: result renders after helper finishes', heldRows);
    host.cfg.searchHold = null;

    await page.fill('#ytSearch', 'lofi beats');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 6000 }).catch(() => {});
    const resUI = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#ytRes .ytTrk')];
      return {
        count: rows.length,
        first: rows[0] ? {
          title: rows[0].querySelector('.ytTitle').textContent,
          sub: rows[0].querySelector('.ytSub').textContent,
          img: (rows[0].querySelector('.ytCov img') || {}).getAttribute ? rows[0].querySelector('.ytCov img').getAttribute('src') : '',
          acts: [...rows[0].querySelectorAll('.ytAct')].map((b) => ({ act: b.dataset.ytAct, text: b.textContent })),
        } : null,
        recent: [...document.querySelectorAll('#ytRecent .ytRecentChip')].map((b) => b.textContent),
        footR: document.getElementById('ytFootR') ? document.getElementById('ytFootR').textContent : '',
        storedRecent: JSON.parse(localStorage.getItem('amv.ytRecent.v1') || '[]'),
      };
    });
    check(resUI.count === 2 && resUI.first.title === 'Search Result lofi beats', 'search: results rows render title/artist/duration', resUI);
    check(resUI.first.sub.includes('Artist A') && resUI.first.sub.includes('3:21'), 'search: row shows artist + formatted duration', resUI.first);
    check(/i\.ytimg\.com/.test(resUI.first.img), 'search: row shows thumbnail artwork', resUI.first && resUI.first.img);
    check(resUI.first.acts.map((a) => a.act).join(',') === 'play,queue,download' && resUI.first.acts[0].text === 'Phát' && resUI.first.acts[2].text === 'Tải về', 'actions: Play / Add to Queue / Download present (VI)', resUI.first.acts);
    check(resUI.recent.includes('lofi beats') && resUI.recent.includes('holdquery') && resUI.storedRecent.includes('lofi beats'), 'recent: history pills + localStorage stored', resUI.recent);
    // recent pill click reruns search
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('#ytRecent .ytRecentChip')].find((x) => x.textContent === 'holdquery');
      if (b) b.click();
    });
    await page.waitForFunction(() => document.getElementById('ytSearch').value === 'holdquery' && document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 5000 }).catch(() => {});
    const pillClick = await page.evaluate(() => ({ val: document.getElementById('ytSearch').value, rows: document.querySelectorAll('#ytRes .ytTrk').length }));
    check(pillClick.val === 'holdquery' && pillClick.rows === 2, 'recent: clicking pill re-fills search and runs again', pillClick);
    // clear recent
    await page.click('#ytRecent .ytRecentClear');
    await sleep(120);
    const recentCleared = await page.evaluate(() => ({ pills: document.querySelectorAll('#ytRecent .ytRecentChip').length, stored: JSON.parse(localStorage.getItem('amv.ytRecent.v1') || '[]') }));
    check(recentCleared.pills === 0 && recentCleared.stored.length === 0, 'recent: clear history removes pills + storage', recentCleared);

    // layout checks at 1280x800 and 900x700 (tabs, panel, rows inside side pane)
    for (const vp of [{ width: 1280, height: 800 }, { width: 900, height: 700 }]) {
      await page.setViewportSize(vp);
      await sleep(180);
      const lay = await page.evaluate(() => {
        const side = document.getElementById('side');
        const panel = document.getElementById('ytPanel');
        const sr = side.getBoundingClientRect();
        const pr = panel.getBoundingClientRect();
        const tabs = document.getElementById('sideTabs');
        const rows = [...document.querySelectorAll('#ytRes .ytTrk')];
        return {
          side: { w: sr.width, h: sr.height }, panel: { x: pr.left, y: pr.top, r: pr.right, b: pr.bottom, w: pr.width, h: pr.height },
          inSide: pr.left >= sr.left - 1 && pr.right <= sr.right + 1 && pr.bottom <= sr.bottom + 1 && pr.width > 100 && pr.height > 100,
          segCount: document.querySelectorAll('#sideTabs .seg').length,
          navRect: (() => { const b = document.querySelector('[data-lib-nav="online-yt"]'); const n = b ? b.getBoundingClientRect() : null; return n ? { w: n.width, h: n.height } : null; })(),
          rowsFit: rows.every((r) => r.scrollWidth <= r.clientWidth + 2 && r.getBoundingClientRect().right <= pr.right + 2),
          inputW: document.getElementById('ytSearch').getBoundingClientRect().width,
        };
      });
      check(lay.inSide && lay.inputW > 80, 'layout ' + vp.width + 'x' + vp.height + ': YouTube panel fits side pane', lay);
      check(lay.segCount === 4 && (vp.width < 1000 || (lay.navRect && lay.navRect.w >= 80 && lay.navRect.h >= 20)), 'layout ' + vp.width + 'x' + vp.height + ': YouTube nav entry + 4 tabs present', lay);
      check(lay.rowsFit, 'layout ' + vp.width + 'x' + vp.height + ': result rows + actions fit without overflow', lay);
    }
    await page.setViewportSize({ width: 1320, height: 860 });
    await sleep(120);

    // empty state
    host.searchRes = { ok: true, kind: 'search', query: 'nothing', count: 0, items: [] };
    await page.fill('#ytSearch', 'nothing');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('ytRes').textContent.includes('Không tìm thấy kết quả'), null, { timeout: 5000 }).catch(() => {});
    const emptyTxt = await page.evaluate(() => document.getElementById('ytRes').textContent);
    check(emptyTxt.includes('Không tìm thấy kết quả'), 'empty: clear empty state', emptyTxt);
    // error state
    host.searchRes = { ok: false, code: 'YTDLP_FAILED', errorKey: 'yt.err.failed', error: 'mock boom' };
    await page.fill('#ytSearch', 'badq');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('ytRes').textContent.includes('Không tải được YouTube'), null, { timeout: 5000 }).catch(() => {});
    const errTxt = await page.evaluate(() => document.getElementById('ytRes').textContent);
    check(errTxt.includes('Không tải được YouTube') && errTxt.includes('mock boom'), 'error: clear error state with detail', errTxt);
    // bad URL
    await page.fill('#ytSearch', 'https://example.com/notyoutube');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('ytRes').textContent.includes('Link không hợp lệ'), null, { timeout: 4000 }).catch(() => {});
    const badUrlTxt = await page.evaluate(() => document.getElementById('ytRes').textContent);
    check(badUrlTxt.includes('Link không hợp lệ'), 'error: unsupported URL shows badUrl message', badUrlTxt);
    host.searchRes = null;

    console.log('\n[Playwright: URL parsing all forms + playlist resolve]');
    const parse = await page.evaluate(() => {
      const a = window.__amvYouTube;
      const cases = [
        ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'video', 'dQw4w9WgXcQ'],
        ['https://youtu.be/dQw4w9WgXcQ', 'video', 'dQw4w9WgXcQ'],
        ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'video', 'dQw4w9WgXcQ'],
        ['https://www.youtube.com/playlist?list=PL12345', 'playlist', 'PL12345'],
        ['https://music.youtube.com/playlist?list=PL12345', 'playlist', 'PL12345'],
        ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL999', 'playlist', 'PL999'],
        ['https://youtu.be/dQw4w9WgXcQ?list=PL888', 'playlist', 'PL888'],
        ['youtube.com/watch?v=dQw4w9WgXcQ', 'video', 'dQw4w9WgXcQ'],
        ['https://www.youtube.com/shorts/abc123XYZ_-', 'video', 'abc123XYZ_-'],
      ];
      return {
        cases: cases.map(([input, kind, id]) => {
          const p = a.parseInput(input);
          return { input, kind: p.kind, id: p.id, ok: p.type === 'url' && p.kind === kind && p.id === id };
        }),
        query: a.parseInput('daft punk instant crush'),
        bad: a.parseInput('https://example.com/x'),
        empty: a.parseInput('   '),
      };
    });
    check(parse.cases.every((c) => c.ok), 'parseInput: all YouTube URL forms (watch/youtu.be/music/playlist/watch+list/shorts)', parse.cases.filter((c) => !c.ok));
    check(parse.query.type === 'query' && parse.query.query === 'daft punk instant crush' && parse.bad.type === 'badurl' && parse.empty.type === 'empty', 'parseInput: text query, bad URL and empty handling', parse);

    host.resolveRes = (u) => {
      if (/[?&]list=|playlist/.test(u)) return mockPlaylist('RES', 3);
      return { ok: true, kind: 'track', id: 'singleVid123', count: 1, items: [{ id: 'singleVid123', title: 'Single Resolved', artist: 'Single Artist', duration: 180, thumbnail: 'https://i.ytimg.com/vi/singleVid123/hqdefault.jpg', url: u }] };
    };
    host.spawns.length = 0;
    await page.fill('#ytSearch', 'https://music.youtube.com/playlist?list=PLRES');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('ytPlView').classList.contains('show') && document.querySelectorAll('#ytTracks .ytTrk').length === 3, null, { timeout: 6000 }).catch(() => {});
    const plUI = await page.evaluate(() => ({
      shown: document.getElementById('ytPlView').classList.contains('show'),
      title: document.getElementById('ytPlTitle').textContent,
      sub: document.getElementById('ytPlSub').textContent,
      meta: document.getElementById('ytPlMeta').textContent,
      rows: [...document.querySelectorAll('#ytTracks .ytTrk')].map((r) => ({ title: r.querySelector('.ytTitle').textContent, acts: [...r.querySelectorAll('.ytAct')].map((b) => b.dataset.ytAct).join(',') })),
      playAll: document.getElementById('ytPlayAll').textContent.trim(),
      dlAll: document.getElementById('ytDownloadAll').textContent.trim(),
      playAllVisible: document.getElementById('ytPlayAll').getBoundingClientRect().width > 0,
      resolveArgs: null,
    }));
    const resolveSpawns = host.spawns.filter((s) => s.cmd === 'resolve');
    check(plUI.shown && plUI.title === 'Mock Playlist RES' && plUI.rows.length === 3, 'playlist: resolves playlist title + track rows', plUI);
    check(plUI.sub.includes('Mock Channel') && plUI.sub.includes('3 bài'), 'playlist: header shows channel + track count', plUI.sub);
    check(plUI.playAll === 'Phát tất cả' && plUI.dlAll === 'Tải tất cả' && plUI.playAllVisible, 'playlist: Play All / Download All buttons', plUI);
    check(plUI.rows.every((r) => r.acts === 'play,queue,download'), 'playlist: each track has Play/Queue/Download actions', plUI.rows);
    check(resolveSpawns.length && resolveSpawns[resolveSpawns.length - 1].args[0] === 'https://music.youtube.com/playlist?list=PLRES', 'playlist: resolve spawn receives exact URL', resolveSpawns);

    // single video resolve
    await page.fill('#ytSearch', 'https://youtu.be/singleVid123');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('ytResView').classList.contains('show') && document.querySelectorAll('#ytRes .ytTrk').length === 1 && document.querySelector('#ytRes .ytTitle').textContent === 'Single Resolved', null, { timeout: 6000 }).catch(() => {});
    const singleUI = await page.evaluate(() => ({ rows: document.querySelectorAll('#ytRes .ytTrk').length, title: document.querySelector('#ytRes .ytTitle') ? document.querySelector('#ytRes .ytTitle').textContent : '' }));
    check(singleUI.rows === 1 && singleUI.title === 'Single Resolved', 'resolve: single video URL renders one track row', singleUI);

    // watch?v=...&list=... resolves as playlist
    host.spawns.length = 0;
    await page.fill('#ytSearch', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLWATCH');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('ytPlView').classList.contains('show') && document.querySelectorAll('#ytTracks .ytTrk').length === 3, null, { timeout: 6000 }).catch(() => {});
    const watchList = await page.evaluate(() => ({ plShown: document.getElementById('ytPlView').classList.contains('show'), title: document.getElementById('ytPlTitle').textContent }));
    const wlSpawns = host.spawns.filter((s) => s.cmd === 'resolve');
    check(watchList.plShown && watchList.title === 'Mock Playlist RES' && wlSpawns.length && wlSpawns[0].args[0].includes('&list=PLWATCH'), 'resolve: watch URL with &list= opens playlist', { watchList, wlSpawns });

    console.log('\n[Playwright: download -> DM integration -> cached badge -> click-to-play -> reuse -> queue]');
    host.resolveRes = null;
    host.searchRes = { ok: true, kind: 'search', query: 'dltest', count: 3, items: [
      { id: 'dltest00001', title: 'DL Track One', artist: 'DL Artist', duration: 111, thumbnail: 'https://i.ytimg.com/vi/dltest00001/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=dltest00001' },
      { id: 'dltest00002', title: 'DL Track Two', artist: 'DL Artist', duration: 122, thumbnail: 'https://i.ytimg.com/vi/dltest00002/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=dltest00002' },
      { id: 'dltest00003', title: 'DL Track Three', artist: 'DL Artist', duration: 133, thumbnail: 'https://i.ytimg.com/vi/dltest00003/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=dltest00003' },
    ] };
    await page.fill('#ytSearch', 'dltest');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 3, null, { timeout: 5000 });
    // manual progress first
    await page.evaluate(() => window.__ytHost('setManual', true));
    await page.evaluate(() => {
      const row = document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"]');
      row.querySelector('[data-yt-act="download"]').click();
    });
    await page.waitForFunction(() => {
      const t = window.__amvDownloadManager.get('yt:dltest00001');
      return t && (t.state === 'queued' || t.state === 'downloading');
    }, null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => {
      const t = window.__amvDownloadManager.get('yt:dltest00001');
      return t && t.state === 'downloading';
    }, null, { timeout: 5000 }).catch(() => {});
    let dmTask = await page.evaluate(() => window.__amvDownloadManager.get('yt:dltest00001'));
    check(dmTask && dmTask.state === 'downloading' && dmTask.source === 'youtube' && dmTask.title === 'DL Track One' && dmTask.artist === 'DL Artist', 'DM: YouTube download registered with source=youtube + metadata', dmTask);
    check(dmTask && dmTask.canPause === false && dmTask.canCancel === true, 'DM: YouTube task exposes Cancel (no pause)', dmTask);
    await page.evaluate(() => window.__ytHost('progress', { id: 'dltest00001', got: 1024, total: 4096 }));
    await page.waitForFunction(() => {
      const t = window.__amvDownloadManager.get('yt:dltest00001');
      return t && Number(t.loaded) === 1024 && Number(t.total) === 4096;
    }, null, { timeout: 4000 }).catch(() => {});
    dmTask = await page.evaluate(() => window.__amvDownloadManager.get('yt:dltest00001'));
    check(dmTask && dmTask.loaded === 1024 && dmTask.total === 4096 && dmTask.pct === 25 && dmTask.state === 'downloading', 'DM: live progress bytes/pct reflected', dmTask);
    await page.evaluate(() => window.__ytHost('finish', 'dltest00001'));
    await page.waitForFunction(() => {
      const t = window.__amvDownloadManager.get('yt:dltest00001');
      return t && t.state === 'cached';
    }, null, { timeout: 6000 }).catch(() => {});
    dmTask = await page.evaluate(() => window.__amvDownloadManager.get('yt:dltest00001'));
    const cacheInfo = await page.evaluate(() => ({
      entry: window.__amvYouTube.cacheEntry('dltest00001'),
      stored: JSON.parse(localStorage.getItem('amv.ytCache.v1') || '{}'),
      rowState: document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"]').dataset.state,
      badge: document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"] .ytBadge').textContent,
      dlBtn: document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"] [data-yt-act="download"]').textContent,
    }));
    check(dmTask && dmTask.state === 'cached' && /\/youtube\/dltest00001\/dltest00001\.m4a$/.test(dmTask.localPath || ''), 'DM: done -> cached with cache/youtube/<id>/ local path', dmTask && dmTask.localPath);
    check(cacheInfo.entry && cacheInfo.entry.title === 'DL Track One' && cacheInfo.entry.path === dmTask.localPath && cacheInfo.stored.dltest00001, 'cache: entry + localStorage persisted for instant replay', cacheInfo);
    check(cacheInfo.rowState === 'ready' && cacheInfo.badge === 'Sẵn sàng' && cacheInfo.dlBtn === 'Sẵn sàng', 'row: cached/ready badge + Download disabled', cacheInfo);
    const display = await page.evaluate((p) => {
      const d = window.__amvTrackDisplay ? window.__amvTrackDisplay(p, 'dltest00001', '', '') : null;
      return d ? { title: d.title, artist: d.artist, album: d.album } : null;
    }, dmTask.localPath);
    check(display && display.title === 'DL Track One' && display.artist === 'DL Artist' && display.album === 'YouTube Music', 'Now Playing metadata: iaDisplayFor resolves YouTube cache path', display);

    // Download Manager row label + click-to-play
    await page.click('#libNavDownloadsBtn');
    await sleep(200);
    const dmRow = await page.evaluate(() => {
      const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="yt:dltest00001"]');
      return row ? { meta: row.querySelector('.dlMgrRowMeta').textContent, state: row.querySelector('.dlMgrState').textContent, acts: [...row.querySelectorAll('.dlMgrAct')].map((b) => b.dataset.act) } : null;
    });
    check(dmRow && dmRow.meta.includes('YouTube Music') && dmRow.state === 'Đã xong', 'DM UI: row shows YouTube Music source label + completed state (VI)', dmRow);
    check(dmRow && dmRow.acts.join(',') === 'open', 'DM UI: cached YouTube row has Open action', dmRow && dmRow.acts);
    await page.evaluate(() => { window.__mock.played = []; });
    await page.click('#dlMgrList .dlMgrRow[data-id="yt:dltest00001"]');
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 5000 }).catch(() => {});
    await sleep(200);
    const playedDm = await page.evaluate(() => ({ played: window.__mock.played.slice(), modalOpen: document.getElementById('dlMgrModal').classList.contains('open') }));
    check(playedDm.played.length > 0 && playedDm.played[0].path === dmTask.localPath, 'DM UI: click Ready row plays cached local file in foobar2000 Now Playing playlist', playedDm);
    check(playedDm.modalOpen === false, 'DM UI: closes after click-to-play');

    // cached reuse: clicking Play row does not spawn a download
    await page.evaluate(() => window.__ytHost('clearSpawns'));
    await page.evaluate(() => {
      const row = document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"]');
      row.querySelector('[data-yt-act="play"]').click();
    });
    await sleep(350);
    const reuse = await page.evaluate(() => ({
      spawns: window.__mock.calls.filter((c) => c.method === 'shell.spawn').length,
      played: window.__mock.played.slice(),
      queue: window.__amvNowPlaying.getQueue(),
    }));
    const spawnList = await page.evaluate(() => window.__ytHost('spawns'));
    check(spawnList.filter((s) => s.cmd === 'download').length === 0, 'reuse: Play on cached row does not spawn another download', spawnList);
    check(reuse.played.length > 0 && reuse.played[0].path === dmTask.localPath && reuse.queue.tracks.length === 1, 'reuse: Play activates cached local file + Now Playing queue', reuse);

    // Add to Queue on cached row
    await page.evaluate(() => {
      const row = document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"]');
      row.querySelector('[data-yt-act="queue"]').click();
    });
    await page.waitForFunction(() => window.__mock.userQueue.length === 1, null, { timeout: 5000 }).catch(() => {});
    const qState = await page.evaluate(() => window.__mock.userQueue.slice());
    check(qState.length === 1 && qState[0].path === dmTask.localPath, 'queue: Add to Queue on cached row adds local path to foobar2000 queue', qState);

    // cached file removed -> refreshCache clears stale entry
    await page.evaluate(async () => { await window.fb2k.invoke('file.delete', { path: window.__amvYouTube.cacheEntry('dltest00001').path, moveToTrash: false }); await window.__amvYouTube.refreshCache(); });
    await sleep(120);
    const stale = await page.evaluate(() => ({ entry: window.__amvYouTube.cacheEntry('dltest00001'), rowState: document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00001"]').dataset.state }));
    check(stale.entry === null && stale.rowState !== 'ready', 'cache: missing file is invalidated and row returns to idle', stale);

    // existing file on disk without cache-map entry is reused (instant replay)
    const ytDirPath = await page.evaluate(() => window.__amvMusicCache.ytDir());
    const prePath = ytDirPath + '/precache0001/precache0001.m4a';
    await page.evaluate((x) => window.__ytHost('writeFile', x), { path: prePath, content: 'x'.repeat(2048) });
    await page.evaluate(() => window.__mock.played = []);
    await page.evaluate(() => window.__amvYouTube.playItem({ id: 'precache0001', title: 'Precache Track', artist: 'Pre Artist', duration: 30, url: 'https://www.youtube.com/watch?v=precache0001' }));
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 6000 }).catch(() => {});
    const preReuse = await page.evaluate(() => ({ played: window.__mock.played.slice(), entry: window.__amvYouTube.cacheEntry('precache0001') }));
    check(preReuse.entry && preReuse.entry.path === prePath && preReuse.played[0] && preReuse.played[0].path === prePath, 'reuse: existing youtube/<id>/<id>.<ext> file is found and played without re-download', preReuse);

    console.log('\n[Playwright: cancel + retry, failure + retry]');
    // re-download item 1 for cancel test (manual)
    await page.evaluate(() => {
      const row = document.querySelector('#ytRes .ytTrk[data-yt-id="dltest00002"]');
      row.querySelector('[data-yt-act="download"]').click();
    });
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && t.state === 'downloading'; }, null, { timeout: 5000 }).catch(() => {});
    await page.click('#libNavDownloadsBtn');
    await sleep(150);
    await page.evaluate(() => document.querySelector('#dlMgrList .dlMgrRow[data-id="yt:dltest00002"] .dlMgrAct[data-act="cancel"]').click());
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && t.state === 'cancelled'; }, null, { timeout: 5000 }).catch(() => {});
    await sleep(250);
    const cancelState = await page.evaluate(() => ({
      task: window.__amvDownloadManager.get('yt:dltest00002'),
      job: window.__amvYouTube.getJob('dltest00002'),
      sched: window.__amvDlSched.snapshot(),
      rowActs: [...document.querySelectorAll('#dlMgrList .dlMgrRow[data-id="yt:dltest00002"] .dlMgrAct')].map((b) => b.dataset.act),
    }));
    check(cancelState.task && cancelState.task.state === 'cancelled' && cancelState.task.canRetry === true, 'cancel: DM task becomes cancelled with retry available', cancelState.task);
    check(cancelState.sched.activeCount === 0, 'cancel: scheduler slot released after cancel', cancelState.sched);
    check(cancelState.rowActs.join(',') === 'retry', 'cancel: DM row shows Retry', cancelState.rowActs);
    // retry -> new download starts
    const spawnsBeforeRetry = await page.evaluate(() => window.__ytHost('spawns'));
    await page.evaluate(() => document.querySelector('#dlMgrList .dlMgrRow[data-id="yt:dltest00002"] .dlMgrAct[data-act="retry"]').click());
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && (t.state === 'downloading' || t.state === 'queued'); }, null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && t.state === 'downloading'; }, null, { timeout: 5000 }).catch(() => {});
    let retryTask = await page.evaluate(() => window.__amvDownloadManager.get('yt:dltest00002'));
    check(retryTask && retryTask.state === 'downloading', 'retry: cancelled task re-enters downloading', retryTask);
    await page.evaluate(() => window.__ytHost('fail', 'dltest00002'));
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && t.state === 'error'; }, null, { timeout: 6000 }).catch(() => {});
    const errTask = await page.evaluate(() => window.__amvDownloadManager.get('yt:dltest00002'));
    check(errTask && errTask.state === 'error' && /mock download failure/i.test(errTask.error || ''), 'error: failed download shows error + detail in DM', errTask);
    await sleep(150);
    await page.evaluate(() => document.querySelector('#dlMgrList .dlMgrRow[data-id="yt:dltest00002"] .dlMgrAct[data-act="retry"]').click());
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && t.state === 'downloading'; }, null, { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => window.__ytHost('finish', 'dltest00002'));
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dltest00002'); return t && t.state === 'cached'; }, null, { timeout: 6000 }).catch(() => {});
    const retryDone = await page.evaluate(() => window.__amvDownloadManager.get('yt:dltest00002'));
    check(retryDone && retryDone.state === 'cached', 'retry: error task can be retried to cached', retryDone);

    // VI/EN Download Manager labels
    await page.evaluate(() => window.__amvLang.set('en'));
    await sleep(150);
    const dmEn = await page.evaluate(() => {
      const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="yt:dltest00002"]');
      return row ? { meta: row.querySelector('.dlMgrRowMeta').textContent, state: row.querySelector('.dlMgrState').textContent } : null;
    });
    check(dmEn && dmEn.meta.includes('YouTube Music') && dmEn.state === 'Completed', 'DM UI: source label + state translate/spell in EN', dmEn);
    await page.evaluate(() => window.__amvLang.set('vi'));
    await sleep(100);

    // cache usage includes youtube dir/file
    const usage = await page.evaluate(async () => {
      await window.__amvMusicCache.ready();
      const u = await window.__amvMusicCache.usage();
      return { ytDir: window.__amvMusicCache.ytDir(), kinds: [...new Set(u.files.map((f) => f.kind))], ytFiles: u.files.filter((f) => f.kind === 'youtube').map((f) => f.path) };
    });
    check(/\/youtube$/.test(usage.ytDir) && usage.kinds.includes('youtube') && usage.ytFiles.some((p) => /dltest00002/.test(p)), 'cache: usage scans youtube/ folder and counts files', usage);

    check(errors.length === 0, 'UI scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario NB-120: background search/resolve, cancel, supersede, tab switch ============
  console.log('\n[Playwright: NB-120 background search/resolve, probe, cancel, supersede, tab switch]');
  {
    const sc = await openScenario('bg', { manual: false, probeHold: true });
    const { page, host, errors, context } = sc;
    await page.click('[data-lib-nav="online-yt"]');
    for (let i = 0; i < 60 && !host.pendingProbe.length; i++) await sleep(25);
    const probeSpawn = host.spawns.find((s) => s.cmd === 'probe');
    check(!!probeSpawn && !probeSpawn.hasWaitForExitMs && !!probeSpawn.toolsDir, 'bg probe: tab open spawns probe detached without waitForExitMs', probeSpawn);
    // While probe is still pending, the UI must remain responsive (switch tabs + return).
    await page.evaluate(() => { const b = document.querySelector('#sideTabs .seg[data-tab="lib"]'); if (b) b.click(); });
    await sleep(100);
    const awayDuringProbe = await page.evaluate(() => ({
      tab: document.querySelector('#sideTabs .seg.on') ? document.querySelector('#sideTabs .seg.on').dataset.tab : '',
      ytMode: document.getElementById('side').classList.contains('ytMode'),
    }));
    check(awayDuringProbe.tab === 'lib' && !awayDuringProbe.ytMode, 'bg probe: UI stays responsive while probe is running (tab switch)', awayDuringProbe);
    await page.evaluate(() => { const b = document.querySelector('#sideTabs .seg[data-tab="yt"]'); if (b) b.click(); });
    await sleep(120);
    host.cfg.probeHold = false;
    const probePending = host.pendingProbe.shift();
    if (probePending) probePending.done(host.probeRes);
    await page.waitForFunction(() => { const p = window.__amvYouTube.snapshot().probe; return !!(p && p.ok); }, null, { timeout: 5000 }).catch(() => {});
    const probeDone = await page.evaluate(() => window.__amvYouTube.snapshot().probe && window.__amvYouTube.snapshot().probe.ok);
    check(probeDone === true, 'bg probe: completes via polled status JSON after release', probeDone);

    console.log('\n[Playwright NB-120: detached search, editable input, Cancel button, tab switch]');
    host.cfg.searchHold = { 'bgsong one': true };
    host.spawns.length = 0;
    await page.fill('#ytSearch', 'bgsong one');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => {
      const s = window.__amvYouTube.snapshot();
      return s.mode === 'loading' && !!s.searchJob && !!document.querySelector('#ytRes .ytSpin');
    }, null, { timeout: 5000 }).catch(() => {});
    const bgSpawn = host.spawns.find((s) => s.cmd === 'search');
    const bgState = await page.evaluate(() => {
      const s = window.__amvYouTube.snapshot();
      const cancel = document.getElementById('ytCancel');
      const inp = document.getElementById('ytSearch');
      const cst = cancel ? getComputedStyle(cancel) : null;
      return {
        spin: !!document.querySelector('#ytRes .ytSpin'),
        busy: s.busy, mode: s.mode, loadingKind: s.loadingKind,
        inputDisabled: inp ? inp.disabled : null, inputReadOnly: inp ? inp.readOnly : null,
        cancelHidden: cancel ? cancel.hidden : null,
        cancelVisible: !!(cancel && cst && cst.display !== 'none' && cancel.getBoundingClientRect().width > 0),
        cancelText: cancel ? cancel.textContent.trim() : '',
        searchJob: s.searchJob,
        hint: document.getElementById('ytRes').textContent,
      };
    });
    check(bgState.spin && bgState.busy && bgState.mode === 'loading' && bgState.loadingKind === 'search', 'bg search: loading state while helper runs detached', bgState);
    check(bgState.inputDisabled === false && bgState.inputReadOnly === false, 'bg search: search input remains editable while loading', bgState);
    check(bgState.cancelHidden === false && bgState.cancelVisible && bgState.cancelText === 'Hủy', 'bg search: Cancel button visible while searching (VI)', bgState);
    check(bgState.hint.includes('Chạy nền'), 'bg search: loading hint says it runs in the background', bgState.hint);
    check(!!bgSpawn && !bgSpawn.hasWaitForExitMs && !!bgSpawn.abortPath && !!bgSpawn.toolsDir, 'bg search: spawn detached without waitForExitMs + --abort-file/--tools-dir flags', bgSpawn);
    const outPath = bgSpawn ? bgSpawn.args[1] : '';
    const runningStatus = outPath ? readJson(host.disk(outPath)) : null;
    check(runningStatus && runningStatus.state === 'running', 'bg search: status JSON is running while helper works', runningStatus);
    check(host.pendingSearch.length === 1 && host.pendingSearch[0].query === 'bgsong one', 'bg search: helper held in background mock', host.pendingSearch.map((x) => x.query));

    // User switches to another tab mid-search; search must not abort.
    await page.evaluate(() => { const b = document.querySelector('#sideTabs .seg[data-tab="lib"]'); if (b) b.click(); });
    await sleep(220);
    const away = await page.evaluate(() => ({
      ytMode: document.getElementById('side').classList.contains('ytMode'),
      busy: window.__amvYouTube.snapshot().busy,
      mode: window.__amvYouTube.snapshot().mode,
      aborts: null,
    }));
    const abortsAfterSwitch = await page.evaluate(() => window.__ytHost('abortWrites'));
    check(!away.ytMode && away.busy && away.mode === 'loading', 'bg search: switching tabs mid-search keeps search running', away);
    check(!!bgSpawn && !abortsAfterSwitch.includes(bgSpawn.abortPath), 'bg search: switching tabs does not write abort file', abortsAfterSwitch);
    // Finish search while user is on another tab -> results ready, no focus steal.
    const held1 = host.pendingSearch.shift();
    if (held1) held1.done({ ok: true, kind: 'search', query: 'bgsong one', count: 1, items: [{ id: 'bgres000001', title: 'Background Result One', artist: 'BG Artist', duration: 123, thumbnail: '', url: 'https://www.youtube.com/watch?v=bgres000001' }] });
    await page.waitForFunction(() => {
      const s = window.__amvYouTube.snapshot();
      return s.mode === 'results' && !s.busy && s.items && s.items.length === 1;
    }, null, { timeout: 5000 }).catch(() => {});
    await sleep(120);
    const awayDone = await page.evaluate(() => ({
      ytMode: document.getElementById('side').classList.contains('ytMode'),
      mode: window.__amvYouTube.snapshot().mode,
      items: window.__amvYouTube.snapshot().items.map((x) => x.id),
      activeTab: document.querySelector('#sideTabs .seg.on') ? document.querySelector('#sideTabs .seg.on').dataset.tab : '',
    }));
    check(!awayDone.ytMode && awayDone.activeTab === 'lib', 'bg search: completion on another tab does not steal focus', awayDone);
    check(awayDone.mode === 'results' && awayDone.items.join(',') === 'bgres000001', 'bg search: results are ready in state while user is on another tab', awayDone);
    await page.evaluate(() => { const b = document.querySelector('#sideTabs .seg[data-tab="yt"]'); if (b) b.click(); });
    await sleep(220);
    const back = await page.evaluate(() => ({
      ytMode: document.getElementById('side').classList.contains('ytMode'),
      rows: [...document.querySelectorAll('#ytRes .ytTrk .ytTitle')].map((x) => x.textContent),
    }));
    check(back.ytMode && back.rows.join(',') === 'Background Result One', 'bg search: returning to YouTube tab renders completed results', back);

    console.log('\n[Playwright NB-120: cancel active background search]');
    host.cfg.searchHold = { 'bgsong cancel': true };
    host.spawns.length = 0;
    await page.fill('#ytSearch', 'bgsong cancel');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => {
      const s = window.__amvYouTube.snapshot();
      return s.mode === 'loading' && !!s.searchJob;
    }, null, { timeout: 5000 }).catch(() => {});
    const cancelJob = await page.evaluate(() => window.__amvYouTube.snapshot().searchJob);
    const cancelOut = cancelJob ? cancelJob.outPath : '';
    const readsBefore = await page.evaluate((p) => window.__mock.calls.filter((c) => c.method === 'file.read' && c.params && c.params.path === p).length, cancelOut);
    await page.click('#ytCancel');
    await sleep(200);
    const readsAfterCancel = await page.evaluate((p) => window.__mock.calls.filter((c) => c.method === 'file.read' && c.params && c.params.path === p).length, cancelOut);
    const afterCancel = await page.evaluate(() => ({
      mode: window.__amvYouTube.snapshot().mode,
      busy: window.__amvYouTube.snapshot().busy,
      items: window.__amvYouTube.snapshot().items.length,
      rows: document.querySelectorAll('#ytRes .ytTrk').length,
      cancelHidden: document.getElementById('ytCancel').hidden,
    }));
    const abortWrites = await page.evaluate(() => window.__ytHost('abortWrites'));
    check(!!cancelJob && abortWrites.includes(cancelJob.abortPath), 'bg cancel: Cancel button writes abort file for active search', { cancelJob, abortWrites });
    check(afterCancel.mode === 'home' && afterCancel.busy === false && afterCancel.rows === 0 && afterCancel.items === 0 && afterCancel.cancelHidden === true, 'bg cancel: returns to idle home, hides Cancel button', afterCancel);
    await sleep(420);
    const readsLater = await page.evaluate((p) => window.__mock.calls.filter((c) => c.method === 'file.read' && c.params && c.params.path === p).length, cancelOut);
    check(readsLater === readsAfterCancel, 'bg cancel: polling stops after cancel', { readsBefore, readsAfterCancel, readsLater });
    const cancelledPending = host.pendingSearch.shift();
    if (cancelledPending) cancelledPending.done({ ok: true, kind: 'search', query: 'bgsong cancel', count: 1, items: [{ id: 'late0000001', title: 'Late Result Should Not Appear', artist: 'Late', duration: 10, thumbnail: '', url: '' }] });
    if (cancelOut) host.writeDisk(cancelOut, JSON.stringify({ ok: true, state: 'done', kind: 'search', query: 'bgsong cancel', count: 1, items: [{ id: 'late0000001', title: 'Late Result Should Not Appear', artist: 'Late', duration: 10, thumbnail: '', url: '' }] }));
    await sleep(250);
    const afterLate = await page.evaluate(() => ({
      mode: window.__amvYouTube.snapshot().mode,
      items: window.__amvYouTube.snapshot().items.map((x) => x.id),
      rows: document.querySelectorAll('#ytRes .ytTrk').length,
    }));
    check(afterLate.mode === 'home' && afterLate.items.length === 0 && afterLate.rows === 0, 'bg cancel: late results from cancelled search are ignored', afterLate);

    console.log('\n[Playwright NB-120: supersede running search with a new query]');
    host.cfg.searchHold = { 'bgsong first': true, 'bgsong second': true };
    host.spawns.length = 0;
    await page.fill('#ytSearch', 'bgsong first');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => {
      const s = window.__amvYouTube.snapshot();
      return s.mode === 'loading' && !!s.searchJob;
    }, null, { timeout: 5000 }).catch(() => {});
    const firstJob = await page.evaluate(() => window.__amvYouTube.snapshot().searchJob);
    // Input stays editable: type second query and press Enter while first is in flight.
    await page.fill('#ytSearch', 'bgsong second');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction((firstOut) => {
      const s = window.__amvYouTube.snapshot();
      return s.query === 'bgsong second' && s.searchJob && s.searchJob.outPath !== firstOut;
    }, firstJob && firstJob.outPath, { timeout: 5000 }).catch(() => {});
    for (let i = 0; i < 80 && !host.pendingSearch.some((e) => e.query === 'bgsong second'); i++) await sleep(25);
    const abortsSupersede = await page.evaluate(() => window.__ytHost('abortWrites'));
    const midSnap = await page.evaluate(() => window.__amvYouTube.snapshot());
    check(!!firstJob && abortsSupersede.includes(firstJob.abortPath), 'bg supersede: new submit writes abort file for old search', { firstJob, abortsSupersede });
    check(midSnap.query === 'bgsong second' && midSnap.mode === 'loading' && midSnap.loadingKind === 'search', 'bg supersede: new query immediately replaces loading state', midSnap);
    const entries = host.pendingSearch.splice(0);
    const secondEntry = entries.find((e) => e.query === 'bgsong second');
    const firstEntry = entries.find((e) => e.query === 'bgsong first');
    if (secondEntry) secondEntry.done({ ok: true, kind: 'search', query: 'bgsong second', count: 1, items: [{ id: 'second00001', title: 'Second Query Result', artist: 'Second Artist', duration: 100, thumbnail: '', url: 'https://www.youtube.com/watch?v=second00001' }] });
    await page.waitForFunction(() => {
      const s = window.__amvYouTube.snapshot();
      return s.mode === 'results' && !s.busy && s.items && s.items.length === 1;
    }, null, { timeout: 5000 }).catch(() => {});
    if (firstJob && firstJob.outPath) host.writeDisk(firstJob.outPath, JSON.stringify({ ok: true, state: 'done', kind: 'search', query: 'bgsong first', count: 1, items: [{ id: 'stale000001', title: 'Stale First Result', artist: 'Stale', duration: 99, thumbnail: '', url: '' }] }));
    if (firstEntry) firstEntry.done({ ok: true, kind: 'search', query: 'bgsong first', count: 1, items: [{ id: 'stale000001', title: 'Stale First Result', artist: 'Stale', duration: 99, thumbnail: '', url: '' }] });
    await sleep(380);
    const afterSecond = await page.evaluate(() => ({
      snap: window.__amvYouTube.snapshot(),
      rows: [...document.querySelectorAll('#ytRes .ytTrk .ytTitle')].map((x) => x.textContent),
    }));
    check(afterSecond.rows.join(',') === 'Second Query Result' && afterSecond.snap.items.map((x) => x.id).join(',') === 'second00001' && afterSecond.snap.query === 'bgsong second', 'bg supersede: only second search results are displayed (stale first ignored)', { rows: afterSecond.rows, items: afterSecond.snap.items, query: afterSecond.snap.query });

    console.log('\n[Playwright NB-120: detached resolve + cancel resolve]');
    host.cfg.searchHold = null;
    host.spawns.length = 0;
    host.resolveRes = (u) => ({ ok: true, kind: 'track', id: 'bgresolve001', title: 'Background Resolve Track', count: 1, items: [{ id: 'bgresolve001', title: 'Background Resolve Track', artist: 'Res Artist', duration: 55, thumbnail: '', url: u }] });
    await page.fill('#ytSearch', 'https://youtu.be/bgresolve001');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => {
      const s = window.__amvYouTube.snapshot();
      return s.mode === 'results' && s.items && s.items.length === 1 && s.items[0].id === 'bgresolve001' && document.querySelectorAll('#ytRes .ytTrk').length === 1;
    }, null, { timeout: 5000 }).catch(() => {});
    const resSpawn = host.spawns.find((s) => s.cmd === 'resolve');
    const resUI = await page.evaluate(() => ({
      rows: document.querySelectorAll('#ytRes .ytTrk').length,
      title: document.querySelector('#ytRes .ytTitle') ? document.querySelector('#ytRes .ytTitle').textContent : '',
    }));
    check(!!resSpawn && !resSpawn.hasWaitForExitMs && !!resSpawn.abortPath && !!resSpawn.toolsDir, 'bg resolve: spawn detached without waitForExitMs + --abort-file/--tools-dir', resSpawn);
    check(resUI.rows === 1 && resUI.title === 'Background Resolve Track', 'bg resolve: polled result renders resolved track', resUI);
    check(!!resSpawn && !existsSync(host.disk(resSpawn.args[1])) && !existsSync(host.disk(resSpawn.abortPath)), 'bg resolve: status + abort files cleaned after completion', resSpawn && { out: resSpawn.args[1], abort: resSpawn.abortPath });

    host.cfg.resolveHold = { 'https://youtu.be/bgresolve002': true };
    host.spawns.length = 0;
    await page.fill('#ytSearch', 'https://youtu.be/bgresolve002');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => { const j = window.__amvYouTube.snapshot().searchJob; return !!(j && j.cmd === 'resolve'); }, null, { timeout: 5000 }).catch(() => {});
    const resJob = await page.evaluate(() => window.__amvYouTube.snapshot().searchJob);
    await page.click('#ytCancel');
    await sleep(180);
    const abortsResolve = await page.evaluate(() => window.__ytHost('abortWrites'));
    check(!!resJob && abortsResolve.includes(resJob.abortPath), 'bg resolve: Cancel writes abort file for resolve job', { resJob, abortsResolve });
    const resPending = host.pendingResolve.shift();
    if (resPending) resPending.done({ ok: true, kind: 'track', id: 'lateRes', title: 'Late Resolve', count: 1, items: [] });
    host.cfg.resolveHold = null;

    check(errors.length === 0, 'bg scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario B: missing yt-dlp state + auto-install failure + install card ============
  console.log('\n[Playwright: missing yt-dlp + auto-install failure + 1-click install VI/EN]');
  {
    const missing = { ok: false, code: 'NO_YTDLP', errorKey: 'yt.err.noYtdlpTitle', hintKey: 'yt.err.noYtdlpDesc', error: 'yt-dlp is not installed', hints: { macos: 'brew install yt-dlp', windows: 'pip install yt-dlp  (or: winget install yt-dlp.yt-dlp)' } };
    const sc = await openScenario('missing', { probeRes: missing, searchRes: missing, installMode: 'fail' });
    const { page, host, profile, errors, context } = sc;
    await page.click('[data-lib-nav="online-yt"]');
    await page.waitForFunction(() => !!document.getElementById('ytInstallCard'), null, { timeout: 5000 }).catch(() => {});
    const installVi = await page.evaluate(() => {
      const c = document.getElementById('ytInstallCard');
      return c ? {
        text: c.textContent,
        hints: [...c.querySelectorAll('.ytInstallHint')].map((h) => h.textContent),
        installBtn: c.querySelector('#ytInstallGet') ? c.querySelector('#ytInstallGet').textContent : '',
        checkBtn: c.querySelector('#ytInstallCheck') ? c.querySelector('#ytInstallCheck').textContent : '',
        toolStatus: document.getElementById('ytToolStatus').textContent,
        toolBtn: document.getElementById('ytToolBtn').textContent,
        toolState: document.getElementById('ytToolBtn').dataset.state,
      } : null;
    });
    check(installVi && installVi.text.includes('Chưa cài yt-dlp') && installVi.installBtn === 'Cài yt-dlp' && installVi.checkBtn === 'Kiểm tra lại', 'missing: VI install card + 1-click Cài yt-dlp + check button', installVi);
    check(installVi && installVi.hints.some((h) => h.includes('brew install yt-dlp')) && installVi.hints.some((h) => h.includes('pip install yt-dlp') && h.includes('winget install yt-dlp.yt-dlp')), 'missing: shows macOS + Windows manual hints', installVi && installVi.hints);
    check(installVi && installVi.toolStatus.includes('Chưa có yt-dlp') && installVi.toolBtn === 'Cài yt-dlp' && installVi.toolState === 'install', 'toolbar missing: status + Cài yt-dlp button', installVi);
    await page.fill('#ytSearch', 'abc');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => {
      const c = document.getElementById('ytInstallCard');
      return c && /Không tải được yt-dlp/.test(c.textContent);
    }, null, { timeout: 7000 }).catch(() => {});
    const afterSearch = await page.evaluate(() => {
      const c = document.getElementById('ytInstallCard');
      return {
        card: !!c, spin: !!document.querySelector('#ytRes .ytSpin'),
        text: c ? c.textContent : document.getElementById('ytRes').textContent,
        installBtn: c && c.querySelector('#ytInstallGet') ? c.querySelector('#ytInstallGet').textContent : '',
        toolStatus: document.getElementById('ytToolStatus').textContent,
        toolBtn: document.getElementById('ytToolBtn').textContent,
        snap: window.__amvYouTube.snapshot(),
      };
    });
    const spawns = await page.evaluate(() => window.__ytHost('spawns'));
    const installSpawn = spawns.find((s) => s.cmd === 'install');
    check(installSpawn && installSpawn.args[0] === amvJoinTest(profile, 'amv-tools'), 'auto-install: spawned install into <profile>/amv-tools', installSpawn);
    check(afterSearch.card && !afterSearch.spin && afterSearch.text.includes('Chưa cài được yt-dlp') && afterSearch.text.includes('Không tải được yt-dlp') && afterSearch.text.includes('mock offline'), 'auto-install failure: structured VI error + detail (never hangs)', afterSearch.text);
    check(afterSearch.text.includes('DOWNLOAD_FAILED') && afterSearch.text.includes('Không tải được tệp yt-dlp'), 'auto-install failure card VI: shows actual code + localized reason', afterSearch.text);
    check(/Không tải được yt-dlp/.test(afterSearch.toolStatus) && afterSearch.toolStatus.includes('DOWNLOAD_FAILED') && afterSearch.toolStatus.includes('mock offline'), 'auto-install failure toolbar VI: shows actual code + message', afterSearch.toolStatus);
    check(afterSearch.installBtn === 'Cài yt-dlp' && afterSearch.snap.mode === 'error' && afterSearch.snap.error.code === 'INSTALL_FAILED' && afterSearch.snap.error.installCode === 'DOWNLOAD_FAILED', 'auto-install failure: error code INSTALL_FAILED + installCode + 1-click button', afterSearch);
    await page.evaluate(() => window.__amvLang.set('en'));
    await sleep(180);
    const installEn = await page.evaluate(() => {
      const c = document.getElementById('ytInstallCard');
      return c ? {
        text: c.textContent,
        installBtn: c.querySelector('#ytInstallGet') ? c.querySelector('#ytInstallGet').textContent : '',
        checkBtn: c.querySelector('#ytInstallCheck') ? c.querySelector('#ytInstallCheck').textContent : '',
        toolStatus: document.getElementById('ytToolStatus').textContent,
        toolBtn: document.getElementById('ytToolBtn').textContent,
      } : null;
    });
    check(installEn && installEn.text.includes('yt-dlp could not be installed') && installEn.text.includes('Could not download yt-dlp') && installEn.installBtn === 'Install yt-dlp' && installEn.checkBtn === 'Check again', 'missing EN: structured error + Install yt-dlp / Check again', installEn);
    check(installEn && installEn.text.includes('DOWNLOAD_FAILED') && installEn.text.includes('Could not download the yt-dlp file') && installEn.text.includes('mock offline'), 'missing EN card: actual failure code + localized reason + message', installEn && installEn.text);
    check(installEn && /Could not download yt-dlp/.test(installEn.toolStatus) && installEn.toolBtn === 'Install yt-dlp' && installEn.toolStatus.includes('DOWNLOAD_FAILED') && installEn.toolStatus.includes('mock offline'), 'toolbar EN: missing status + actual failure reason + Install yt-dlp button', installEn);
    // 1-click install recovers from failure and re-submits current query
    host.cfg.installMode = 'success';
    host.cfg.installVersion = '2026.12.13-retry';
    host.searchRes = null;
    await page.click('#ytInstallGet');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 8000 }).catch(() => {});
    const retried = await page.evaluate(() => ({
      rows: document.querySelectorAll('#ytRes .ytTrk').length,
      toolStatus: document.getElementById('ytToolStatus').textContent,
      toolBtn: document.getElementById('ytToolBtn').textContent,
      probe: window.__amvYouTube.snapshot().probe,
    }));
    check(retried.rows === 2 && /2026\.12\.13-retry/.test(retried.toolStatus) && retried.toolBtn === 'Update yt-dlp', '1-click install: recovers, updates status/version, retries query', retried);
    const beforeProbe = (await page.evaluate(() => window.__amvYouTube.probe({ force: true }))).ok;
    check(beforeProbe === true, 'missing recovery: forced probe returns managed ok', beforeProbe);
    check(errors.length === 0, 'missing scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario W: Windows getInfo shape (parent/name, no path) -> resolved tools dir ============
  console.log('\n[Playwright: Windows getInfo without path -> stable <profile>/amv-tools for probe/install/search]');
  {
    const missing = { ok: false, code: 'NO_YTDLP', errorKey: 'yt.err.noYtdlpTitle', hintKey: 'yt.err.noYtdlpDesc', error: 'yt-dlp is not installed', hints: { macos: 'brew install yt-dlp', windows: 'pip install yt-dlp  (or: winget install yt-dlp.yt-dlp)' } };
    const sc = await openScenario('wininfo', { probeRes: missing, installHold: true, profileNoPath: true, installOs: 'win32', installVersion: '2026.12.30-win' });
    const { page, host, profile, errors, context } = sc;
    const expected = amvJoinTest(profile, 'amv-tools');
    await page.click('[data-lib-nav="online-yt"]');
    await page.waitForFunction(() => !!document.getElementById('ytInstallCard'), null, { timeout: 5000 }).catch(() => {});
    const td = await page.evaluate(() => window.__amvYouTube.toolsDir());
    const probeSpawn = host.spawns.find((s) => s.cmd === 'probe');
    check(td === expected, 'Windows getInfo parent/name fallback: toolsDir resolves to <profile>/amv-tools', { td, expected });
    check(probeSpawn && probeSpawn.toolsDir === expected && !probeSpawn.args.includes(''), 'Windows getInfo fallback: probe spawn passes resolved tools dir (no empty arg)', probeSpawn);
    await page.fill('#ytSearch', 'winprobe');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => window.__amvYouTube.snapshot().install.state === 'downloading', null, { timeout: 5000 }).catch(() => {});
    const instSpawn = host.spawns.filter((s) => s.cmd === 'install').pop();
    check(instSpawn && instSpawn.args[0] === expected && !instSpawn.args.includes(''), 'Windows getInfo fallback: install spawn uses resolved <profile>/amv-tools (no empty arg)', instSpawn);
    host.pendingInstall[host.pendingInstall.length - 1].finish();
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 8000 }).catch(() => {});
    const searchSpawn = host.spawns.filter((s) => s.cmd === 'search').pop();
    const probesAfter = host.spawns.filter((s) => s.cmd === 'probe');
    const rows = await page.evaluate(() => document.querySelectorAll('#ytRes .ytTrk').length);
    check(rows === 2 && searchSpawn && searchSpawn.toolsDir === expected, 'Windows getInfo fallback: search after install uses same resolved tools dir', { rows, searchSpawn });
    check(probesAfter.length >= 2 && probesAfter.every((s) => s.toolsDir === expected), 'Windows getInfo fallback: post-install probe uses same resolved tools dir', probesAfter.map((s) => s.toolsDir));
    check(host.spawns.every((s) => !(s.args || []).includes('')), 'Windows getInfo fallback: no empty-string args passed to shell.spawn');
    check(errors.length === 0, 'wininfo scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario E: auto-install on first search + progress + manual update + outdated failure ============
  console.log('\n[Playwright: auto-install on first search, progress, manual update, outdated yt-dlp banner]');
  {
    const missing = { ok: false, code: 'NO_YTDLP', errorKey: 'yt.err.noYtdlpTitle', hintKey: 'yt.err.noYtdlpDesc', error: 'yt-dlp is not installed', hints: { macos: 'brew install yt-dlp', windows: 'pip install yt-dlp  (or: winget install yt-dlp.yt-dlp)' } };
    const sc = await openScenario('autoinstall', { probeRes: missing, installHold: true });
    const { page, host, profile, errors, context } = sc;
    await page.click('[data-lib-nav="online-yt"]');
    await page.waitForFunction(() => !!document.getElementById('ytInstallCard'), null, { timeout: 5000 }).catch(() => {});
    await page.fill('#ytSearch', 'autosearch');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => window.__amvYouTube.snapshot().install.state === 'downloading', null, { timeout: 5000 }).catch(() => {});
    const during = await page.evaluate(() => ({
      loadingText: document.getElementById('ytRes').textContent,
      spin: !!document.querySelector('#ytRes .ytSpin'),
      toolStatus: document.getElementById('ytToolStatus').textContent,
      toolBtn: document.getElementById('ytToolBtn').textContent,
      toolDisabled: document.getElementById('ytToolBtn').disabled,
      loadingKind: window.__amvYouTube.snapshot().loadingKind,
    }));
    check(during.spin && during.loadingText.includes('Đang tải công cụ yt-dlp') && during.loadingKind === 'install', 'auto-install: search shows Đang tải công cụ yt-dlp… status', during);
    check(during.toolStatus.includes('Đang tải công cụ yt-dlp') && during.toolDisabled === true, 'auto-install: toolbar shows downloading + button disabled', during);
    const installSpawn = host.spawns.filter((s) => s.cmd === 'install').pop();
    const expectedTools = amvJoinTest(profile, 'amv-tools');
    check(installSpawn && installSpawn.args[0] === expectedTools, 'auto-install: passes resolved profile amv-tools to install', installSpawn);
    host.pendingInstall[host.pendingInstall.length - 1].progress(600, 1000);
    await page.waitForFunction(() => document.getElementById('ytToolStatus').textContent.includes('60%'), null, { timeout: 4000 }).catch(() => {});
    const progressTxt = await page.evaluate(() => document.getElementById('ytToolStatus').textContent);
    check(progressTxt.includes('60%'), 'auto-install: UI shows live download percentage', progressTxt);
    host.cfg.installVersion = '2026.12.13-mock';
    host.pendingInstall[host.pendingInstall.length - 1].finish();
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 8000 }).catch(() => {});
    const installed = await page.evaluate(() => ({
      rows: document.querySelectorAll('#ytRes .ytTrk').length,
      toolStatus: document.getElementById('ytToolStatus').textContent,
      toolBtn: document.getElementById('ytToolBtn').textContent,
      toolState: document.getElementById('ytToolBtn').dataset.state,
      probe: window.__amvYouTube.snapshot().probe,
    }));
    const searchSpawn = host.spawns.filter((s) => s.cmd === 'search').pop();
    check(installed.rows === 2 && searchSpawn && searchSpawn.toolsDir === expectedTools && !searchSpawn.hasWaitForExitMs, 'auto-install: after install, background search runs with managed tools dir and renders results', { installed, searchSpawn });
    check(/2026\.12\.13-mock/.test(installed.toolStatus) && installed.toolBtn === 'Cập nhật yt-dlp' && installed.toolState === 'update' && installed.probe.ytdlp.kind === 'managed', 'toolbar: shows managed version + Cập nhật yt-dlp button', installed);

    // Manual 1-click update from toolbar (VI -> EN labels)
    await page.evaluate(() => window.__amvLang.set('en'));
    await sleep(160);
    const enBar = await page.evaluate(() => ({
      toolStatus: document.getElementById('ytToolStatus').textContent,
      toolBtn: document.getElementById('ytToolBtn').textContent,
    }));
    check(enBar.toolStatus.startsWith('yt-dlp 2026.12.13-mock') && enBar.toolBtn === 'Update yt-dlp', 'toolbar EN: version status + Update yt-dlp', enBar);
    host.cfg.installVersion = '2026.12.14-mock';
    await page.click('#ytToolBtn');
    await page.waitForFunction(() => window.__amvYouTube.snapshot().install.state === 'downloading', null, { timeout: 5000 }).catch(() => {});
    host.pendingInstall[host.pendingInstall.length - 1].finish();
    await page.waitForFunction(() => document.getElementById('ytToolStatus').textContent.includes('2026.12.14-mock'), null, { timeout: 7000 }).catch(() => {});
    const updated = await page.evaluate(() => ({
      toolStatus: document.getElementById('ytToolStatus').textContent,
      toolBtn: document.getElementById('ytToolBtn').textContent,
      version: window.__amvYouTube.snapshot().probe.ytdlp.version,
    }));
    check(/2026\.12\.14-mock/.test(updated.toolStatus) && updated.toolBtn === 'Update yt-dlp' && updated.version === '2026.12.14-mock', 'update: toolbar button installs newer managed binary and refreshes version', updated);

    // Outdated search failure surfaces update banner/button
    host.searchRes = { ok: false, code: 'YTDLP_FAILED', errorKey: 'yt.err.failed', error: 'Unable to extract player response', updateSuggested: true };
    await page.fill('#ytSearch', 'outdatedquery');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => {
      const b = document.getElementById('ytUpdateBanner');
      return b && !b.hidden && window.__amvYouTube.snapshot().updateSuggested === true;
    }, null, { timeout: 6000 }).catch(() => {});
    const outdatedEn = await page.evaluate(() => ({
      hidden: document.getElementById('ytUpdateBanner').hidden,
      msg: document.getElementById('ytUpdateMsg').textContent,
      btn: document.getElementById('ytUpdateNow').textContent,
      res: document.getElementById('ytRes').textContent,
    }));
    check(!outdatedEn.hidden && outdatedEn.btn === 'Update yt-dlp' && /outdated/.test(outdatedEn.msg), 'outdated search failure EN: update banner + Update yt-dlp button', outdatedEn);
    await page.evaluate(() => window.__amvLang.set('vi'));
    await sleep(160);
    const outdatedVi = await page.evaluate(() => ({
      hidden: document.getElementById('ytUpdateBanner').hidden,
      msg: document.getElementById('ytUpdateMsg').textContent,
      btn: document.getElementById('ytUpdateNow').textContent,
      res: document.getElementById('ytRes').textContent,
    }));
    check(!outdatedVi.hidden && outdatedVi.btn === 'Cập nhật yt-dlp' && outdatedVi.msg.includes('yt-dlp có thể đã cũ') && outdatedVi.res.includes('yt-dlp có thể đã cũ'), 'outdated search failure VI: banner + Cập nhật yt-dlp + error hint', outdatedVi);

    // Outdated download failure also surfaces update banner + DM hint
    host.searchRes = { ok: true, kind: 'search', query: 'dloutdated', count: 1, items: [{ id: 'dloutdated01', title: 'Outdated DL', artist: 'Artist', duration: 100, thumbnail: '', url: 'https://www.youtube.com/watch?v=dloutdated01' }] };
    await page.fill('#ytSearch', 'dloutdated');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 1, null, { timeout: 6000 }).catch(() => {});
    host.manual = true;
    await page.evaluate(() => window.__amvLang.set('vi'));
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="dloutdated01"] [data-yt-act="download"]').click());
    await page.waitForFunction(() => { const t = window.__amvDownloadManager.get('yt:dloutdated01'); return t && t.state === 'downloading'; }, null, { timeout: 6000 }).catch(() => {});
    await page.evaluate(() => window.__ytHost('failOutdated', 'dloutdated01'));
    await page.waitForFunction(() => {
      const t = window.__amvDownloadManager.get('yt:dloutdated01');
      return t && t.state === 'error' && window.__amvYouTube.snapshot().updateSuggested === true;
    }, null, { timeout: 6000 }).catch(() => {});
    const dlOutdated = await page.evaluate(() => ({
      task: window.__amvDownloadManager.get('yt:dloutdated01'),
      bannerHidden: document.getElementById('ytUpdateBanner').hidden,
      btn: document.getElementById('ytUpdateNow').textContent,
    }));
    check(dlOutdated.task && dlOutdated.task.state === 'error' && /yt-dlp có thể đã cũ/.test(dlOutdated.task.error || '') && !dlOutdated.bannerHidden && dlOutdated.btn === 'Cập nhật yt-dlp', 'outdated download failure: DM error hint + update button surfaced', dlOutdated);
    check(errors.length === 0, 'autoinstall scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario C: 2-concurrent global cap + playlist Play All / Download All ============
  console.log('\n[Playwright: global 2-concurrent cap + playlist Download All / Play All]');
  {
    const sc = await openScenario('cap', { manual: true, resolveRes: null });
    const { page, host, errors, context } = sc;
    host.resolveRes = () => mockPlaylist('CAP', 4);
    await page.click('[data-lib-nav="online-yt"]');
    await sleep(200);
    await page.fill('#ytSearch', 'https://www.youtube.com/playlist?list=PLCAP');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => window.__amvYouTube.snapshot().mode === 'playlist' && document.querySelectorAll('#ytTracks .ytTrk').length === 4, null, { timeout: 6000 });
    // occupy one global slot from "another" subsystem to prove shared cap
    await page.evaluate(() => { window.__otherRel = window.__amvDlSched.tryAcquire('other:archive', { kind: 'archive' }); });
    await page.click('#ytDownloadAll');
    await sleep(400);
    let dm = await page.evaluate(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube').map((t) => ({ id: t.id, state: t.state, source: t.source })));
    let stats = await page.evaluate(() => window.__ytHost('stats'));
    check(dm.length === 4 && dm.filter((t) => t.state === 'downloading').length === 1 && dm.filter((t) => t.state === 'queued').length === 3, 'cap: 1 other slot held -> only 1 YouTube download starts, 3 queued', { dm, stats });
    check(stats.active === 1 && stats.downloads.filter((d) => d.active).length === 1, 'cap: host sees only 1 active YouTube download', stats);
    // release other slot -> second starts
    await page.evaluate(() => { window.__otherRel(); });
    await page.waitForFunction(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube' && t.state === 'downloading').length === 2, null, { timeout: 5000 }).catch(() => {});
    dm = await page.evaluate(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube').map((t) => ({ id: t.id, state: t.state })));
    stats = await page.evaluate(() => window.__ytHost('stats'));
    check(dm.filter((t) => t.state === 'downloading').length === 2 && dm.filter((t) => t.state === 'queued').length === 2, 'cap: 2 downloading + 2 queued without other slot', dm);
    check(stats.active === 2 && stats.peak === 2, 'cap: host peak concurrent YouTube processes === 2', stats);
    const runningIds = dm.filter((t) => t.state === 'downloading').map((t) => t.id.replace(/^yt:/, ''));
    await page.evaluate((id) => window.__ytHost('finish', id), runningIds[0]);
    await page.waitForFunction(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube' && t.state === 'downloading').length === 2, null, { timeout: 6000 }).catch(() => {});
    await sleep(250);
    dm = await page.evaluate(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube').map((t) => ({ id: t.id, state: t.state })));
    stats = await page.evaluate(() => window.__ytHost('stats'));
    check(dm.filter((t) => t.state === 'cached').length === 1 && dm.filter((t) => t.state === 'downloading').length === 2 && dm.filter((t) => t.state === 'queued').length === 1, 'cap: finishing one starts next queued while staying at 2', dm);
    check(stats.peak === 2, 'cap: peak never exceeded 2', stats);
    // finish all remaining
    for (let round = 0; round < 8; round++) {
      const active = await page.evaluate(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube' && t.state === 'downloading').map((t) => t.id.replace(/^yt:/, '')));
      if (!active.length) break;
      for (const id of active) await page.evaluate((x) => window.__ytHost('finish', x), id);
      await sleep(300);
    }
    await page.waitForFunction(() => window.__amvDownloadManager.list().filter((t) => t.source === 'youtube' && t.state === 'cached').length === 4, null, { timeout: 8000 }).catch(() => {});
    const afterAll = await page.evaluate(() => ({ cached: window.__amvDownloadManager.list().filter((t) => t.source === 'youtube' && t.state === 'cached').length, peak: window.__ytHost('stats') }));
    check(afterAll.cached === 4, 'cap: playlist Download All finishes all 4 tracks', afterAll);
    // Play All uses cached files
    await page.evaluate(() => { window.__mock.played = []; });
    await page.click('#ytPlayAll');
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 6000 }).catch(() => {});
    await sleep(250);
    const playAll = await page.evaluate(() => {
      const q = window.__amvNowPlaying.getQueue();
      const pl = window.__mock.playlists.find((p) => p.name === 'Now Playing');
      return { played: window.__mock.played.slice(), qLen: q.tracks.length, qTitle: q.sourceMeta ? q.sourceMeta.title : '', plPaths: pl ? pl.tracks.map((t) => t.path) : [] };
    });
    check(playAll.played.length > 0 && playAll.plPaths.length === 4 && playAll.plPaths.every((p) => /\/youtube\/plCAP000\d\/plCAP000\d\.m4a$/.test(p)), 'playlist: Play All plays 4 cached local files via foobar2000 Now Playing playlist', playAll);
    check(playAll.qLen === 4 && playAll.qTitle === 'Mock Playlist CAP', 'playlist: Play All adopts Now Playing queue with playlist title', playAll);
    check(errors.length === 0, 'cap scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario D: Play/Queue on non-cached downloads automatically ============
  console.log('\n[Playwright: Play on uncached triggers download then playback; Queue on uncached]');
  {
    const sc = await openScenario('auto', { manual: false, autoFinishMs: 120 });
    const { page, host, errors, context } = sc;
    host.searchRes = { ok: true, kind: 'search', query: 'auto', count: 2, items: [
      { id: 'autoVid00001', title: 'Auto Play Track', artist: 'Auto Artist', duration: 140, thumbnail: 'https://i.ytimg.com/vi/autoVid00001/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=autoVid00001' },
      { id: 'autoVid00002', title: 'Auto Queue Track', artist: 'Auto Artist', duration: 150, thumbnail: 'https://i.ytimg.com/vi/autoVid00002/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=autoVid00002' },
    ] };
    await page.click('[data-lib-nav="online-yt"]');
    await sleep(200);
    await page.fill('#ytSearch', 'auto');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 5000 });
    await page.evaluate(() => window.__mock.played = []);
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="autoVid00001"] [data-yt-act="play"]').click());
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 8000 }).catch(() => {});
    const autoPlay = await page.evaluate(() => ({ played: window.__mock.played.slice(), cache: window.__amvYouTube.cacheEntry('autoVid00001'), dm: window.__amvDownloadManager.get('yt:autoVid00001') }));
    check(autoPlay.cache && autoPlay.played.length > 0 && autoPlay.played[0].path === autoPlay.cache.path && autoPlay.dm && autoPlay.dm.state === 'cached', 'play uncached: downloads via DM then plays cached file automatically', autoPlay);
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="autoVid00002"] [data-yt-act="queue"]').click());
    await page.waitForFunction(() => window.__mock.userQueue.length > 0, null, { timeout: 8000 }).catch(() => {});
    const autoQueue = await page.evaluate(() => ({ queue: window.__mock.userQueue.slice(), cache: window.__amvYouTube.cacheEntry('autoVid00002') }));
    check(autoQueue.cache && autoQueue.queue.length === 1 && autoQueue.queue[0].path === autoQueue.cache.path, 'queue uncached: downloads then adds local file to foobar2000 queue', autoQueue);
    check(errors.length === 0, 'auto scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario E: Buffer-stream Play -> live progress -> cache write-through -> fallback ============
  console.log('\n[Playwright: buffer-stream Play path, progress, cache commit, cached replay, fallback]');
  {
    const sc = await openScenario('stream', { manual: false, autoFinishMs: 120 });
    const { page, host, errors, context } = sc;
    const streamItems = [
      { id: 'bufVid00001', title: 'Buffer Stream Track', artist: 'Buf Artist', duration: 181, thumbnail: 'https://i.ytimg.com/vi/bufVid00001/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=bufVid00001' },
      { id: 'bufVid00002', title: 'HLS Fallback Track', artist: 'Buf Artist', duration: 182, thumbnail: 'https://i.ytimg.com/vi/bufVid00002/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=bufVid00002' },
      { id: 'bufVid00003', title: 'Proxy Error Track', artist: 'Buf Artist', duration: 183, thumbnail: 'https://i.ytimg.com/vi/bufVid00003/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=bufVid00003' },
      { id: 'bufVid00004', title: 'Proxy Register Fail Track', artist: 'Buf Artist', duration: 184, thumbnail: 'https://i.ytimg.com/vi/bufVid00004/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=bufVid00004' },
    ];
    host.searchRes = { ok: true, kind: 'search', query: 'buf', count: streamItems.length, items: streamItems };
    host.streamRes = (u) => {
      const m = /[?&]v=([^&]+)/.exec(String(u || ''));
      const id = m ? m[1] : 'unknown';
      if (id === 'bufVid00002') {
        return {
          ok: true, id, title: 'HLS Fallback Track', artist: 'Buf Artist', duration: 182, thumbnail: '',
          url: 'https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1700000000/id/' + id + '/index.m3u8',
          http_headers: {}, ext: 'm4a', filesize: 0, filesize_approx: 0, protocol: 'm3u8_native', streamable: false,
        };
      }
      return {
        ok: true, id, title: 'Buffer Stream Track', artist: 'Buf Artist', duration: 181,
        thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
        url: 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=' + id,
        http_headers: { 'User-Agent': 'MockStreamUA/1.0', Referer: 'https://www.youtube.com/' },
        ext: 'm4a', filesize: 524288, filesize_approx: 524288, protocol: 'https', streamable: true,
      };
    };
    await page.click('[data-lib-nav="online-yt"]');
    await sleep(200);
    await page.fill('#ytSearch', 'buf');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 4, null, { timeout: 5000 });
    await page.evaluate(() => { window.__mock.played = []; window.__mock.simPlay = true; });
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] [data-yt-act="play"]').click());
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 8000 }).catch(() => {});
    const streamPlay = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      queue: window.__amvNowPlaying.getQueue(),
      streams: window.__amvYouTube.snapshot().streams || {},
      cache: window.__amvYouTube.cacheEntry('bufVid00001'),
      badge: (document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] .ytBadge') || {}).textContent || '',
    }));
    const spawnsStream = await page.evaluate(() => window.__ytHost('spawns'));
    const streamSpawns = spawnsStream.filter((s) => s.cmd === 'stream-url');
    check(streamPlay.played.length > 0 && /^http:\/\/127\.0\.0\.1:43821\/stream\/yt/.test(streamPlay.played[0].path || ''), 'buffer-stream: Play uncached starts foobar playback immediately via local proxy stream URL', streamPlay.played);
    check(streamPlay.queue && streamPlay.queue.tracks && streamPlay.queue.tracks.length === 1 && /^http:\/\/127\.0\.0\.1:43821\/stream\/yt/.test(streamPlay.queue.tracks[0].path || ''), 'buffer-stream: Now Playing adopts proxy stream URL immediately', streamPlay.queue);
    check(streamSpawns.length === 1 && streamSpawns[0].args[0] === 'https://www.youtube.com/watch?v=bufVid00001', 'buffer-stream: Play resolves direct URL via amv_youtube.py stream-url', streamSpawns);
    check(!spawnsStream.some((s) => s.cmd === 'download' && /bufVid00001/.test((s.args || []).join(' '))), 'buffer-stream: does not spawn full yt-dlp download while streaming', spawnsStream);
    await page.waitForFunction(() => (document.getElementById('title') || {}).textContent === 'Buffer Stream Track', null, { timeout: 3000 }).catch(() => {});
    const streamShown = await page.evaluate(() => ({
      title: (document.getElementById('title') || {}).textContent || '',
      badges: (document.getElementById('badges') || {}).textContent || '',
    }));
    check(streamShown.title === 'Buffer Stream Track' && /YOUTUBE MUSIC/.test(streamShown.badges), 'buffer-stream: player bar shows the song title (not the video id) while streaming', streamShown);
    await page.evaluate(() => { window.__mock.simPlay = false; window.__mock.live = null; });
    const firstClickReceipts = await page.evaluate(() => window.__ytHost('httpReceipts'));
    check(firstClickReceipts > 0 && /^http:\/\/127\.0\.0\.1:43821\/stream\/yt/.test((streamPlay.played[0] && streamPlay.played[0].path) || '') && !spawnsStream.some((s) => s.cmd === 'download' && /bufVid00001/.test((s.args || []).join(' '))), 'first click: async http.get receipt -> http:response delivers proxy stream (no download fallback error)', { firstClickReceipts, played: streamPlay.played });
    const pjobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    const pjob = pjobs[0] || null;
    check(pjobs.length === 1 && pjob && pjob.url === 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=bufVid00001', 'buffer-stream: proxy registered with direct signed URL (never googlevideo in cache map)', pjob);
    check(pjob && pjob.headers && pjob.headers['User-Agent'] === 'MockStreamUA/1.0' && pjob.headers.Referer === 'https://www.youtube.com/', 'buffer-stream: proxy receives yt-dlp http_headers', pjob && pjob.headers);
    check(pjob && /\/youtube\/bufVid00001\/bufVid00001\.m4a$/.test(pjob.cachePath || '') && pjob.filename === 'bufVid00001.m4a' && pjob.contentLength === 524288 && pjob.ext === 'm4a', 'buffer-stream: proxy target is youtube/<id>/<id>.<ext> with exact contentLength', pjob);
    const regGone = await page.evaluate(async (sid) => {
      const p = window.__amvMusicCache.bufDir() + '/stream-reg-' + sid + '.json';
      const r = await window.fb2k.invoke('file.getInfo', { path: p });
      return !r.exists;
    }, pjob && pjob.id);
    check(regGone, 'buffer-stream: temporary register JSON with signed URL removed after registration');
    await page.waitForFunction(() => /25%/.test((document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] .ytBadge') || {}).textContent || ''), null, { timeout: 3000 }).catch(() => {});
    const badge25 = await page.evaluate(() => (document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] .ytBadge') || {}).textContent || '');
    check(/Đang đệm 25%/.test(badge25) && streamPlay.streams.bufVid00001, 'buffer-stream: row badge shows live buffering percentage', { badge25, streams: streamPlay.streams });
    await page.evaluate((id) => window.__ytHost('proxyProgress', { id, buffered: 393216 }), pjob && pjob.id);
    await page.waitForFunction(() => /75%/.test((document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] .ytBadge') || {}).textContent || ''), null, { timeout: 3000 }).catch(() => {});
    const badge75 = await page.evaluate(() => (document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] .ytBadge') || {}).textContent || '');
    check(/Đang đệm 75%/.test(badge75), 'buffer-stream: badge updates as proxy buffers more bytes', badge75);
    await page.evaluate((id) => window.__ytHost('proxyFinish', { id }), pjob && pjob.id);
    await page.waitForFunction(() => {
      const e = window.__amvYouTube.cacheEntry('bufVid00001');
      const row = document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"]');
      return !!(e && row && row.dataset.state === 'ready');
    }, null, { timeout: 5000 }).catch(() => {});
    const committed = await page.evaluate(() => ({
      entry: window.__amvYouTube.cacheEntry('bufVid00001'),
      stored: localStorage.getItem('amv.ytCache.v1') || '',
      badge: (document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] .ytBadge') || {}).textContent || '',
      streams: window.__amvYouTube.snapshot().streams || {},
    }));
    check(committed.entry && /\/youtube\/bufVid00001\/bufVid00001\.m4a$/.test(committed.entry.path || '') && committed.entry.ext === 'm4a' && Number(committed.entry.size) > 0, 'buffer-stream: 100% completion commits local cache file in ytState.cache', committed.entry);
    check(committed.badge === 'Sẵn sàng' && !committed.streams.bufVid00001, 'buffer-stream: completed stream clears buffering state and shows ready badge', { badge: committed.badge, streams: committed.streams });
    check(!/googlevideo\.com/i.test(committed.stored), 'buffer-stream: expiring googlevideo URL is never persisted in localStorage cache map', committed.stored.slice(0, 200));

    // cached replay must be local and must not hit stream-url/proxy again
    await page.evaluate(() => window.__ytHost('clearSpawns'));
    await page.evaluate(() => { window.__mock.played = []; });
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00001"] [data-yt-act="play"]').click());
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 5000 }).catch(() => {});
    await sleep(180);
    const replay = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      spawns: window.__ytHost('spawns'),
      proxyJobs: window.__ytHost('proxyJobs'),
    }));
    check(replay.played.length > 0 && replay.played[0].path === committed.entry.path, 'buffer-stream: subsequent Play uses committed local cache file directly', replay.played);
    const replaySpawns = await page.evaluate(() => window.__ytHost('spawns'));
    check(!replaySpawns.some((s) => s.cmd === 'stream-url' || s.cmd === 'download'), 'buffer-stream: cached Play spawns neither stream-url nor yt-dlp download', replaySpawns);
    const replayJobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    check(replayJobs.length === 1, 'buffer-stream: cached Play does not register another proxy job', replayJobs.length);

    // HLS-only format is unstreamable -> seamless fallback to full yt-dlp download then local play
    await page.evaluate(() => window.__ytHost('clearSpawns'));
    await page.evaluate(() => { window.__mock.played = []; });
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00002"] [data-yt-act="play"]').click());
    await page.waitForFunction(() => window.__mock.played.some((p) => /\/youtube\/bufVid00002\/bufVid00002\.m4a$/.test(p.path || '')), null, { timeout: 8000 }).catch(() => {});
    const fbHls = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      cache: window.__amvYouTube.cacheEntry('bufVid00002'),
      dm: window.__amvDownloadManager.get('yt:bufVid00002'),
      streams: window.__amvYouTube.snapshot().streams || {},
    }));
    const fbHlsSpawns = await page.evaluate(() => window.__ytHost('spawns'));
    const fbHlsJobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    check(fbHls.cache && fbHls.played.length > 0 && fbHls.played[fbHls.played.length - 1].path === fbHls.cache.path, 'fallback: streamable:false HLS -> full yt-dlp download then plays local cache file', fbHls.played);
    check(fbHlsSpawns.some((s) => s.cmd === 'stream-url' && s.args[0].includes('bufVid00002')) && fbHlsSpawns.some((s) => s.cmd === 'download' && s.args[1] === 'bufVid00002'), 'fallback: HLS path tries stream-url then falls back to download', fbHlsSpawns);
    check(fbHlsJobs.length === 1 && fbHls.dm && fbHls.dm.state === 'cached' && !fbHls.streams.bufVid00002, 'fallback: unstreamable format never registers proxy job and clears stream state', { jobs: fbHlsJobs.length, dm: fbHls.dm && fbHls.dm.state, streams: fbHls.streams });

    // proxy status error before playback -> seamless fallback to full download
    await page.evaluate(() => window.__ytHost('setProxyMode', 'status-fail'));
    await page.evaluate(() => window.__ytHost('clearSpawns'));
    await page.evaluate(() => { window.__mock.played = []; });
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00003"] [data-yt-act="play"]').click());
    await page.waitForFunction(() => window.__mock.played.some((p) => /\/youtube\/bufVid00003\/bufVid00003\.m4a$/.test(p.path || '')), null, { timeout: 8000 }).catch(() => {});
    const fbStatus = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      cache: window.__amvYouTube.cacheEntry('bufVid00003'),
      streams: window.__amvYouTube.snapshot().streams || {},
    }));
    const fbStatusSpawns = await page.evaluate(() => window.__ytHost('spawns'));
    const fbStatusJobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    const fbCacheExists = fbStatus.cache ? await page.evaluate((p) => window.__ytHost('fileExists', p), fbStatus.cache.path) : false;
    const fbPartialExists = fbStatus.cache ? await page.evaluate((p) => window.__ytHost('fileExists', p), fbStatus.cache.path + '.part') : true;
    check(fbStatus.cache && fbStatus.played.length > 0 && fbStatus.played[fbStatus.played.length - 1].path === fbStatus.cache.path, 'fallback: proxy error -> full yt-dlp download then plays local cache file', fbStatus.played);
    check(fbStatusSpawns.some((s) => s.cmd === 'stream-url' && s.args[0].includes('bufVid00003')) && fbStatusSpawns.some((s) => s.cmd === 'download' && s.args[1] === 'bufVid00003'), 'fallback: proxy error path tries stream-url + proxy then full download', fbStatusSpawns);
    check(fbStatusJobs.some((j) => j.error) && !fbStatus.streams.bufVid00003, 'fallback: proxy error cancels stream state cleanly', fbStatus.streams);
    check(fbCacheExists && !fbPartialExists, 'fallback: final cache file exists and stale proxy .part is cleaned', { cache: fbStatus.cache && fbStatus.cache.path, fbCacheExists, fbPartialExists });

    // proxy register failure -> seamless fallback to full download
    await page.evaluate(() => window.__ytHost('setProxyMode', 'register-fail'));
    await page.evaluate(() => window.__ytHost('clearSpawns'));
    await page.evaluate(() => { window.__mock.played = []; });
    await page.evaluate(() => document.querySelector('#ytRes .ytTrk[data-yt-id="bufVid00004"] [data-yt-act="play"]').click());
    await page.waitForFunction(() => window.__mock.played.some((p) => /\/youtube\/bufVid00004\/bufVid00004\.m4a$/.test(p.path || '')), null, { timeout: 8000 }).catch(() => {});
    const fbReg = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      cache: window.__amvYouTube.cacheEntry('bufVid00004'),
      streams: window.__amvYouTube.snapshot().streams || {},
    }));
    check(fbReg.cache && fbReg.played.length > 0 && fbReg.played[fbReg.played.length - 1].path === fbReg.cache.path && !fbReg.streams.bufVid00004, 'fallback: proxy register failure -> full yt-dlp download then local play', fbReg.played);
    check(errors.length === 0, 'stream scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario F: Play All streams first uncached track immediately, prefetches later ============
  console.log('\n[Playwright: Play All streams first track immediately + background prefetch later]');
  {
    const sc = await openScenario('playall', { manual: true });
    const { page, host, errors, context } = sc;
    const pl = mockPlaylist('PA', 3);
    pl.items[0].id = 'paVid00001';
    pl.items[0].url = 'https://www.youtube.com/watch?v=paVid00001';
    pl.items[1].id = 'paVid00002';
    pl.items[1].url = 'https://www.youtube.com/watch?v=paVid00002';
    pl.items[2].id = 'paVid00003';
    pl.items[2].url = 'https://www.youtube.com/watch?v=paVid00003';
    host.resolveRes = () => pl;
    host.streamRes = (u) => {
      const m = /[?&]v=([^&]+)/.exec(String(u || ''));
      const id = m ? m[1] : 'paVid00001';
      return {
        ok: true, id: 'paVid00001', title: 'Playlist PA Track 1', artist: 'Pl Artist', duration: 181,
        thumbnail: 'https://i.ytimg.com/vi/paVid00001/hqdefault.jpg',
        url: 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=' + id,
        http_headers: { 'User-Agent': 'MockStreamUA/1.0' }, ext: 'm4a', filesize: 524288,
        filesize_approx: 524288, protocol: 'https', streamable: true,
      };
    };
    await page.click('[data-lib-nav="online-yt"]');
    await sleep(200);
    await page.fill('#ytSearch', 'https://www.youtube.com/playlist?list=PLPA');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => window.__amvYouTube.snapshot().mode === 'playlist' && document.querySelectorAll('#ytTracks .ytTrk').length === 3, null, { timeout: 6000 });
    await page.evaluate(() => { window.__mock.played = []; });
    await page.evaluate(() => window.__ytHost('clearSpawns'));
    await page.click('#ytPlayAll');
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 8000 }).catch(() => {});
    await sleep(250);
    const pa = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      queue: window.__amvNowPlaying.getQueue(),
      spawns: window.__ytHost('spawns'),
      downloads: window.__ytHost('stats'),
    }));
    const paSpawns = await page.evaluate(() => window.__ytHost('spawns'));
    const paJobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    check(pa.played.length > 0 && /^http:\/\/127\.0\.0\.1:43821\/stream\/yt/.test(pa.played[0].path || ''), 'Play All: first uncached track starts playing via proxy stream immediately', pa.played);
    check(paSpawns.some((s) => s.cmd === 'stream-url' && s.args[0].includes('paVid00001')) && !paSpawns.some((s) => s.cmd === 'download' && s.args[1] === 'paVid00001'), 'Play All: first track uses stream-url, not full yt-dlp download', paSpawns);
    const dlLater = paSpawns.filter((s) => s.cmd === 'download').map((s) => s.args[1]).sort();
    check(dlLater.join(',') === 'paVid00002,paVid00003', 'Play All: later uncached tracks prefetch in background via existing download scheduler', dlLater);
    check(pa.queue && pa.queue.tracks && pa.queue.tracks.length === 1 && pa.queue.tracks[0].title === 'Playlist PA Track 1', 'Play All: Now Playing queue adopts streaming first track', pa.queue);
    await page.evaluate((id) => window.__ytHost('proxyFinish', { id }), paJobs[0] && paJobs[0].id);
    await page.waitForFunction(() => !!window.__amvYouTube.cacheEntry('paVid00001'), null, { timeout: 5000 }).catch(() => {});
    const paDone = await page.evaluate(() => window.__amvYouTube.cacheEntry('paVid00001'));
    check(paDone && /\/youtube\/paVid00001\/paVid00001\.m4a$/.test(paDone.path || ''), 'Play All: first streamed track commits local cache file on completion', paDone);
    check(errors.length === 0, 'playall stream scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Scenario G: NB-121 detached stream-url, immediate connecting UI, dedup, cancel/stale ============
  console.log('\n[Playwright: non-blocking stream-url, immediate connecting UI, dedup, track-switch cancellation]');
  {
    const sc = await openScenario('bgplay', { manual: true, expandM3u: true });
    const { page, host, errors, context } = sc;
    const items = [
      { id: 'bgVid00001', title: 'BG Track A', artist: 'BG Artist', duration: 181, thumbnail: 'https://i.ytimg.com/vi/bgVid00001/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=bgVid00001' },
      { id: 'bgVid00002', title: 'BG Track B', artist: 'BG Artist', duration: 182, thumbnail: 'https://i.ytimg.com/vi/bgVid00002/hqdefault.jpg', url: 'https://www.youtube.com/watch?v=bgVid00002' },
    ];
    host.searchRes = { ok: true, kind: 'search', query: 'bg', count: items.length, items };
    host.streamRes = (u) => {
      const m = /[?&]v=([^&]+)/.exec(String(u || ''));
      const id = m ? m[1] : 'unknown';
      return {
        ok: true, id, title: id === 'bgVid00002' ? 'BG Track B' : 'BG Track A', artist: 'BG Artist', duration: 181,
        thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
        url: 'https://rr1---sn-mock.googlevideo.com/videoplayback?expire=1700000000&id=' + id,
        http_headers: { 'User-Agent': 'MockStreamUA/1.0', Referer: 'https://www.youtube.com/' },
        ext: 'm4a', filesize: 524288, filesize_approx: 524288, protocol: 'https', streamable: true,
      };
    };
    host.cfg.streamHold = () => true;
    await page.click('[data-lib-nav="online-yt"]');
    await sleep(200);
    await page.fill('#ytSearch', 'bg');
    await page.press('#ytSearch', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#ytRes .ytTrk').length === 2, null, { timeout: 5000 });
    await page.evaluate(() => { window.__mock.played = []; window.__ytHost('clearSpawns'); window.__ytHost('clearAborts'); });
    const rowA = '#ytRes .ytTrk[data-yt-id="bgVid00001"]';
    const rowB = '#ytRes .ytTrk[data-yt-id="bgVid00002"]';
    const tClick = Date.now();
    await page.evaluate((sel) => { document.querySelector(sel + ' [data-yt-act="play"]').click(); }, rowA);
    // Immediate connecting state BEFORE any stream-url result exists.
    await page.waitForFunction((sel) => {
      const row = document.querySelector(sel);
      const badge = row && row.querySelector('.ytBadge');
      return !!(row && row.dataset.state === 'connecting' && badge && /Đang kết nối/.test(badge.textContent));
    }, rowA, { timeout: 1200 }).catch(() => {});
    const clickLatency = Date.now() - tClick;
    const conn = await page.evaluate((sel) => {
      const row = document.querySelector(sel);
      const badge = row.querySelector('.ytBadge');
      const play = row.querySelector('[data-yt-act="play"]');
      const input = document.getElementById('ytSearch');
      input.value = 'still-responsive'; input.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        state: row.dataset.state, badge: badge.textContent, badgeClass: badge.className,
        playDisabled: play.disabled, playBusy: play.classList.contains('busy'), playText: play.textContent,
        stream: window.__amvYouTube.streamState('bgVid00001'),
        inputVal: input.value,
        pendingCount: row.querySelectorAll('.ytSpin').length,
        connectingTextCount: (row.textContent.match(/Đang kết nối/g) || []).length,
      };
    }, rowA);
    check(conn.state === 'connecting' && /Đang kết nối/.test(conn.badge) && /connecting/.test(conn.badgeClass), 'NB-121: Play click shows immediate connecting badge before stream-url finishes', { latency: clickLatency, conn });
    check(conn.playDisabled && !conn.playBusy && /^Phát$/.test(String(conn.playText || '').trim()) && conn.stream && conn.stream.state === 'connecting', 'NB-121: play button stays compact disabled Phát (status/spinner owned by badge only)', conn);
    check(conn.connectingTextCount === 1, 'NB-121: connecting text + spinner appears in exactly one place per row (no duplicate pill)', { connectingTextCount: conn.connectingTextCount, badge: conn.badge, playText: conn.playText });
    check(conn.inputVal === 'still-responsive', 'NB-121: UI stays responsive while stream-url job is pending', conn.inputVal);
    // Wait until the detached stream-url job is actually launched (probe may run first) while UI remains connecting.
    let pend0 = [];
    for (let i = 0; i < 40; i++) {
      pend0 = await page.evaluate(() => window.__ytHost('pendingStreams'));
      if (pend0.length >= 1) break;
      await sleep(60);
    }
    const spawns0 = await page.evaluate(() => window.__ytHost('spawns'));
    const streamSpawns0 = spawns0.filter((s) => s.cmd === 'stream-url');
    const stillConn = await page.evaluate((sel) => document.querySelector(sel).dataset.state, rowA);
    check(pend0.length === 1 && streamSpawns0.length === 1 && streamSpawns0[0].wait === 0 && stillConn === 'connecting', 'NB-121: stream-url spawned detached with waitForExitMs: 0 while row stays connecting', { pend0, streamSpawns0, stillConn });

    // Dedup: repeated Play clicks on the same pending track do not spawn another job.
    await page.evaluate(() => {
      const it = window.__amvYouTube.snapshot().items.find((x) => x.id === 'bgVid00001');
      window.__amvYouTube.playItem(it);
      window.__amvYouTube.playItem(it);
    });
    await sleep(140);
    const dedupSpawns = await page.evaluate(() => window.__ytHost('spawns'));
    const dedupPending = await page.evaluate(() => window.__ytHost('pendingStreams'));
    check(dedupSpawns.filter((s) => s.cmd === 'stream-url').length === 1 && dedupPending.filter((p) => p.url.includes('bgVid00001')).length === 1, 'NB-121: repeated Play clicks dedupe to one stream-url job', { spawns: dedupSpawns, pending: dedupPending });

    // Track switch B while A is resolving: A abort file written + A stale result ignored.
    await page.click(rowB + ' [data-yt-act="play"]');
    await page.waitForFunction((sel) => {
      const row = document.querySelector(sel);
      return !!(row && row.dataset.state === 'connecting');
    }, rowB, { timeout: 2000 }).catch(() => {});
    await sleep(180);
    const swSpawns = await page.evaluate(() => window.__ytHost('spawns'));
    const swPending = await page.evaluate(() => window.__ytHost('pendingStreams'));
    const swAborts = await page.evaluate(() => window.__ytHost('abortWrites'));
    const switchState = await page.evaluate(() => ({
      rowA: document.querySelector('#ytRes .ytTrk[data-yt-id="bgVid00001"]').dataset.state,
      rowB: document.querySelector('#ytRes .ytTrk[data-yt-id="bgVid00002"]').dataset.state,
      streams: window.__amvYouTube.snapshot().streams || {},
    }));
    switchState.spawns = swSpawns;
    switchState.pending = swPending;
    switchState.aborts = swAborts;
    const pendingA = pend0[0];
    const pendingB = switchState.pending.find((p) => p.url.includes('bgVid00002')) || null;
    check(switchState.spawns.filter((s) => s.cmd === 'stream-url').length === 2 && !!pendingB, 'NB-121: switching track spawns stream-url for B', switchState.spawns);
    check(!!pendingA && switchState.aborts.includes(pendingA.abortPath), 'NB-121: clicking B writes abort file for A in-flight stream-url', { aborts: switchState.aborts, abortPath: pendingA && pendingA.abortPath });
    check(switchState.rowA !== 'connecting' && switchState.rowB === 'connecting' && !switchState.streams.bgVid00001, 'NB-121: A connecting state cleared while B shows connecting', switchState);

    // Late result for cancelled A arrives: must not hijack playback or start proxy/download.
    await page.evaluate(() => window.__ytHost('finishStream', { url: 'bgVid00001' }));
    await sleep(380);
    const stale = await page.evaluate(() => ({
      played: window.__mock.played.slice(),
      streams: window.__amvYouTube.snapshot().streams || {},
      rowA: document.querySelector('#ytRes .ytTrk[data-yt-id="bgVid00001"]').dataset.state,
    }));
    stale.jobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    stale.spawns = await page.evaluate(() => window.__ytHost('spawns'));
    check(stale.played.length === 0 && stale.jobs.length === 0 && !stale.streams.bgVid00001 && stale.rowA !== 'connecting' && !stale.spawns.some((s) => s.cmd === 'download'), 'NB-121: stale result for cancelled A is ignored (no playback/proxy/fallback download)', stale);

    // Finish B: buffers via proxy, registers job, plays local HTTP stream URL (m3u expanded).
    await page.evaluate(() => window.__ytHost('finishStream', { url: 'bgVid00002' }));
    await page.waitForFunction(() => window.__mock.played.length > 0, null, { timeout: 6000 }).catch(() => {});
    await page.waitForFunction(() => /Đang đệm/.test((document.querySelector('#ytRes .ytTrk[data-yt-id="bgVid00002"] .ytBadge') || {}).textContent || ''), null, { timeout: 3000 }).catch(() => {});
    const playedB = await page.evaluate(() => {
      const row = document.querySelector('#ytRes .ytTrk[data-yt-id="bgVid00002"]');
      const badge = row.querySelector('.ytBadge');
      const play = row.querySelector('[data-yt-act="play"]');
      return {
        played: window.__mock.played.slice(),
        queue: window.__amvNowPlaying.getQueue(),
        badge: (badge || {}).textContent || '',
        badgeClass: (badge || {}).className || '',
        stateB: row.dataset.state,
        streams: window.__amvYouTube.snapshot().streams || {},
        playText: (play || {}).textContent || '',
        playBusy: play ? play.classList.contains('busy') : false,
        playDisabled: play ? play.disabled : false,
        bufferingTextCount: (row.textContent.match(/Đang đệm/g) || []).length,
      };
    });
    playedB.jobs = await page.evaluate(() => window.__ytHost('proxyJobs'));
    playedB.spawns = await page.evaluate(() => window.__ytHost('spawns'));
    check(playedB.played.length === 1 && /^http:\/\/127\.0\.0\.1:43821\/stream\/yt/.test(playedB.played[0].path || ''), 'NB-121: B plays via local proxy HTTP stream URL (m3u8 expanded in Now Playing playlist)', playedB.played);
    check(playedB.queue && playedB.queue.tracks && playedB.queue.tracks.length === 1 && playedB.queue.tracks[0].path === playedB.played[0].path && playedB.queue.tracks[0].url === playedB.played[0].path, 'NB-121: Now Playing queue adopts HTTP stream URL as remote (not local)', playedB.queue);
    check(playedB.jobs.length === 1 && playedB.jobs[0].cachePath.endsWith('bgVid00002.m4a') && /Đang đệm/.test(playedB.badge) && /buffering/.test(playedB.badgeClass), 'NB-121: proxy registered and row transitions connecting -> buffering %', { jobs: playedB.jobs, badge: playedB.badge });
    check(playedB.playDisabled && !playedB.playBusy && /^Phát$/.test(String(playedB.playText || '').trim()) && playedB.bufferingTextCount === 1, 'NB-121: buffering status + spinner lives only in row badge (play button compact disabled Phát)', { playText: playedB.playText, playBusy: playedB.playBusy, playDisabled: playedB.playDisabled, bufferingTextCount: playedB.bufferingTextCount, badge: playedB.badge });
    await page.evaluate((id) => window.__ytHost('proxyFinish', { id }), playedB.jobs[0].id);
    await page.waitForFunction(() => !!window.__amvYouTube.cacheEntry('bgVid00002'), null, { timeout: 5000 }).catch(() => {});
    const doneB = await page.evaluate(() => ({
      entry: window.__amvYouTube.cacheEntry('bgVid00002'),
      streams: window.__amvYouTube.snapshot().streams || {},
      badge: (document.querySelector('#ytRes .ytTrk[data-yt-id="bgVid00002"] .ytBadge') || {}).textContent || '',
    }));
    const allSpawnsB = await page.evaluate(() => window.__ytHost('spawns'));
    doneB.waitSpawns = allSpawnsB.filter((s) => s.cmd === 'stream-url' || s.cmd === 'download').map((s) => s.wait);
    check(!!doneB.entry && !doneB.streams.bgVid00002 && doneB.badge === 'Sẵn sàng', 'NB-121: buffering completes -> cache committed and row ready', doneB);
    check(doneB.waitSpawns.every((w) => w === 0), 'NB-121: no blocking shell.spawn waitForExitMs>0 in play path', doneB.waitSpawns);
    check(errors.length === 0, 'bgplay scenario: zero uncaught page errors ' + JSON.stringify(errors.slice(0, 3)));
    await context.close();
  }

  // ============ Layout: top-right yt-dlp button + search stay inside #ytPanel ============
  console.log('\n[Playwright: YouTube toolbar/search layout bounds]');
  for (const [w, h] of [[1918, 979], [1366, 768], [1280, 800], [1024, 700], [900, 700], [760, 600], [640, 600], [520, 600]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage();
    await p.addInitScript(() => { window.fb2k = window.fb2k || {}; });
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForFunction(() => !!document.querySelector('[data-lib-nav="online-yt"]'), null, { timeout: 20000 }).catch(() => {});
    await p.evaluate(() => { const b = document.querySelector('[data-lib-nav="online-yt"]'); if (b) b.click(); });
    await p.waitForTimeout(350);
    const m = await p.evaluate(() => {
      const r = (s) => {
        const e = document.querySelector(s);
        if (!e) return null;
        const b = e.getBoundingClientRect();
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      };
      return {
        vw: window.innerWidth,
        docScrollW: document.documentElement.scrollWidth,
        panel: r('#ytPanel'), btn: r('#ytToolBtn'), search: r('#ytSearch'),
        wrap: r('#ytSearchWrap'), bar: r('#ytToolBar'),
      };
    });
    const inside = (el, panel) => !!el && !!panel && el.left >= panel.left - 1 && el.right <= panel.right + 1;
    check(inside(m.btn, m.panel) && inside(m.search, m.panel) && inside(m.wrap, m.panel) && inside(m.bar, m.panel) && m.docScrollW <= m.vw + 1,
      `layout ${w}x${h}: #ytToolBtn and #ytSearch fully inside #ytPanel`, m);
    await ctx.close();
  }

  await browser.close();
  srv.close();
}

// ---------------- optional live probe (real yt-dlp + real YouTube) ----------------
function findRealYtdlp() {
  const which = (name) => {
    const r = spawnSync('/usr/bin/which', [name], { encoding: 'utf8' });
    const p = (r.stdout || '').trim();
    return p && existsSync(p) ? p : '';
  };
  const cands = [
    { label: 'PATH', kind: 'path', path: which('yt-dlp') },
    { label: 'homebrew', kind: 'path', path: ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp'].find((p) => existsSync(p)) || '' },
    { label: '/tmp/nb115-ytdlp', kind: 'path', path: '/tmp/nb115-ytdlp/yt-dlp' },
  ];
  for (const c of cands) if (c.path) return c;
  // python3 -m yt_dlp
  const r = spawnSync(PY, ['-m', 'yt_dlp', '--version'], { encoding: 'utf8', timeout: 15000 });
  if (r.status === 0 && (r.stdout || '').trim()) return { label: 'python -m yt_dlp', kind: 'module', path: '' };
  return null;
}

async function runLiveProbe() {
  console.log('\n[Live probe: real yt-dlp + YouTube]');
  const real = findRealYtdlp();
  if (!real) {
    console.log('SKIP live probe: no real yt-dlp found in PATH, homebrew paths, python3 -m yt_dlp, or /tmp/nb115-ytdlp');
    return;
  }
  console.log('INFO live yt-dlp source:', real.label, real.path || '(module)');
  const env = Object.assign({}, process.env);
  if (real.kind === 'module') delete env.AMV_YTDLP;
  else env.AMV_YTDLP = real.path;
  const liveDir = join(TMP, 'live');
  mkdirSync(liveDir, { recursive: true });
  const probeOut = join(liveDir, 'probe.json');
  let r = spawnSync(PY, [helperPath, 'probe', probeOut], { env, encoding: 'utf8', timeout: 60000 });
  let res = readJson(probeOut);
  check(res && res.ok === true, 'live probe: yt-dlp detected', res);
  if (!res || !res.ok) return;
  console.log('INFO live probe version:', res.ytdlp && res.ytdlp.version, 'kind:', res.ytdlp && res.ytdlp.kind);
  const searchOut = join(liveDir, 'search.json');
  r = spawnSync(PY, [helperPath, 'search', 'daft punk instant crush', searchOut], { env, encoding: 'utf8', timeout: 70000 });
  res = readJson(searchOut);
  check(res && res.ok === true && res.count > 0 && res.items && res.items[0] && res.items[0].id && res.items[0].title, 'live search: returns real YouTube results with metadata', res && { count: res.count, first: res.items && res.items[0], error: res.error });
  if (res && res.ok) console.log('INFO live search sample:', JSON.stringify(res.items.slice(0, 2)));
  const resolveOut = join(liveDir, 'resolve.json');
  r = spawnSync(PY, [helperPath, 'resolve', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', resolveOut], { env, encoding: 'utf8', timeout: 70000 });
  res = readJson(resolveOut);
  check(res && res.ok === true && res.kind === 'track' && res.items && res.items[0] && res.items[0].title, 'live resolve: real watch URL returns track metadata', res && { kind: res.kind, title: res.title, item: res.items && res.items[0], error: res.error });
  if (res && res.ok) console.log('INFO live resolve sample:', JSON.stringify(res.items[0]));
  const dlOut = join(liveDir, 'audio');
  const dlStatus = join(liveDir, 'download.status');
  r = spawnSync(PY, [helperPath, 'download', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', dlOut, dlStatus, dlStatus + '.abort'], { env, encoding: 'utf8', timeout: 180000 });
  res = readJson(dlStatus);
  if (res && res.state === 'done') {
    check(existsSync(res.path) && res.size > 0, 'live download: small audio file downloaded into temp dir', { path: res.path, size: res.size, ext: res.ext });
    console.log('INFO live download:', JSON.stringify({ state: res.state, path: res.path, ext: res.ext, size: res.size }));
  } else {
    console.log('SKIP live download (network/codec unavailable):', JSON.stringify(res));
  }
}

async function main() {
  await testPythonHelper();
  await testWindowsYtdlpDetection();
  await testInnerTubeSearch();
  await testManagedInstallPython();
  await testLiveDetachedSearch();
  await runPlaywright();
  if (process.env.NB115_LIVE === '1') await runLiveProbe();
  console.log('\nRESULT test-youtube-music: ' + pass + ' passed, ' + fail + ' failed');
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
