#!/usr/bin/env node
/**
 * NB-94: DSD / SACD support regression test.
 * Covers .dsf, .dff, .dsd, .iso across Archive.org, Downcode/G-Drive/ZIP, buffer cache,
 * format badges, and the buffer magic validator (real Python + synthetic fixtures).
 */
import { createServer } from 'node:http';
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'webview-ui/AppleMusicVinyl/index.html');
const html = fs.readFileSync(HTML_PATH, 'utf8');
const PY_BIN = process.env.PYTHON || '/usr/bin/python3';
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

async function launchBrowser() {
  const mods = [
    path.join(ROOT, 'node_modules', 'playwright-core', 'index.mjs'),
    '/Users/utninh/yoga/node_modules/playwright-core/index.mjs',
  ];
  let chromium;
  for (const m of mods) {
    if (!fs.existsSync(m)) continue;
    try { chromium = (await import(m)).chromium; if (chromium) break; } catch (e) {}
  }
  if (!chromium) chromium = (await import('playwright-core')).chromium;
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Users/utninh/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/Users/utninh/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const executablePath of candidates) {
    if (!fs.existsSync(executablePath)) continue;
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox', '--disable-dev-shm-usage'] });
    } catch (e) {}
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

function mockInit() {
  window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
  window.__AMV_OTA_APPLY_DELAY_MS = 600000;
  try { localStorage.clear(); } catch (e) {}
  const listeners = {};
  const state = {
    vfs: {},
    calls: [],
    current: {
      path: '/music/dsd-track.dsd', absolutePath: '/music/dsd-track.dsd', local: '/music/dsd-track.dsd',
      subsong: 0, title: 'DSD Track', artist: 'Artist', album: 'DSD Album', duration: 200,
      trackNumber: 1, totalTracks: 1, codec: 'DSDIFF', format: 'DSDIFF', bitrate: 2822, sampleRate: 2822400,
    },
    gdNodes: [
      { t: 0, id: 'd1', h: 'd1', name: '01 - One.dsf', path: 'DSD Album/01 - One.dsf', size: 80000000, gdrive: { mode: 'file', id: 'd1' } },
      { t: 0, id: 'd2', h: 'd2', name: '02 - Two.dff', path: 'DSD Album/02 - Two.dff', size: 90000000, gdrive: { mode: 'file', id: 'd2' } },
      { t: 0, id: 'd3', h: 'd3', name: '03 - Three.dsd', path: 'DSD Album/03 - Three.dsd', size: 70000000, gdrive: { mode: 'file', id: 'd3' } },
      { t: 0, id: 'd4', h: 'd4', name: '04 - SACD.iso', path: 'DSD Album/04 - SACD.iso', size: 2500000000, gdrive: { mode: 'file', id: 'd4' } },
      { t: 0, id: 'd5', h: 'd5', name: '05 - Five.flac', path: 'DSD Album/05 - Five.flac', size: 30000000, gdrive: { mode: 'file', id: 'd5' } },
    ],
    items: {
      'dsd-non-sacd': {
        metadata: { identifier: 'dsd-non-sacd', title: 'Retro Game Disc', creator: 'Studio', mediatype: 'software' },
        files: [
          { name: 'game.iso', source: 'original', format: 'ISO Image', size: '700000000' },
          { name: '01 - Song.flac', source: 'original', format: 'Flac', track: '1', length: '200', size: '30000000', title: 'Song' },
        ],
      },
      'dsd-format': {
        metadata: { identifier: 'dsd-format', title: 'Album', creator: 'Artist', mediatype: 'audio' },
        files: [
          { name: 'disc.iso', source: 'original', format: 'SACD ISO', track: '1', length: '200', size: '2500000000', title: 'Disc' },
        ],
      },
      'dsd-meta': {
        metadata: { identifier: 'dsd-meta', title: 'SACD Collection', description: 'Super Audio CD rip', creator: 'Artist', mediatype: 'audio' },
        files: [
          { name: 'disc.iso', source: 'original', format: 'ISO Image', track: '1', length: '200', size: '2500000000', title: 'Disc' },
        ],
      },
      'dsd-sibling': {
        metadata: { identifier: 'dsd-sibling', title: 'DSD Album', creator: 'Artist', mediatype: 'audio' },
        files: [
          { name: '01 - One.dsf', source: 'original', format: 'DSF', track: '1', length: '200', size: '80000000', title: 'One' },
          { name: '02 - Two.dff', source: 'original', format: 'DSDIFF', track: '2', length: '200', size: '90000000', title: 'Two' },
          { name: '03 - Three.dsd', source: 'original', format: 'DSD', track: '3', length: '200', size: '70000000', title: 'Three' },
          { name: 'album.iso', source: 'original', format: 'ISO Image', track: '4', length: '200', size: '2500000000', title: 'Album' },
        ],
      },
    },
  };
  window.__dsd = state;
  window.__dsdFire = (ev, data) => (listeners[ev] || []).forEach((fn) => { try { fn(data); } catch (e) {} });
  const ok = (o) => Object.assign({ success: true }, o || {});
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      state.calls.push({ method });
      if (method === 'titleformat.eval') {
        const pat = String(params.pattern || '');
        const cur = state.current || {};
        const map = {
          '[%title%]': cur.title || '', '[%artist%]': cur.artist || '', '[%album artist%]': cur.artist || '',
          '[%album%]': cur.album || '', '[%date%]': '2024', '[%codec%]': cur.codec || '',
          '[%bitrate%]': String(cur.bitrate || 0), '[%samplerate%]': String(cur.sampleRate || 0),
          '[%bitspersample%]': '1', '[$directory(%path%,1)]': cur.album || '',
        };
        return ok({ result: map[pat] || '' });
      }
      if (method === 'playback.getState') return ok({ state: 'playing' });
      if (method === 'playback.getCurrentTrack') return ok({ found: true, track: state.current });
      if (method === 'playback.getCurrentTrackIndex') return ok({ found: true, playlistGuid: 'g1', index: 0 });
      if (method === 'playback.getPosition') return ok({ position: 0, duration: state.current.duration || 200 });
      if (method === 'playback.getVolume') return ok({ volume: 60, volumeDb: 0, muted: false });
      if (method === 'playback.getOutputDevices') return ok({ devices: [], active: '' });
      if (method === 'playback.getOrder') return ok({ order: 0, shuffle: false, repeat: 'off' });
      if (method === 'playback.getPlaybackMode') return ok({ mode: 'default' });
      if (method === 'playback.getArtwork') return ok({ found: false });
      if (method === 'playlist.getAll') return ok({ playlists: [{ guid: 'g1', name: 'Main', trackCount: 1, isActive: true, isLocked: false, isAutoplaylist: false }] });
      if (method === 'playlist.getActive') return ok({ guid: 'g1', name: 'Main', playlist: { guid: 'g1', name: 'Main', trackCount: 1 } });
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') return ok({ guid: 'g1', name: 'Main', tracks: [state.current], items: [state.current], total: 1 });
      if (method === 'playlist.create') return ok({ guid: 'g1' });
      if (method === 'playlist.clear') return ok();
      if (method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') return ok({ addedCount: (params.paths || []).length });
      if (method === 'playlist.playTrack') return ok();
      if (method === 'library.getStats') return ok({ count: 1 });
      if (method === 'http.get') {
        const u = String(params.url || '');
        if (u.includes('archive.org/metadata/')) {
          const id = decodeURIComponent(u.split('/archive.org/metadata/')[1].split(/[?#]/)[0]);
          const it = state.items[id];
          if (it) return { success: true, status: 200, body: JSON.stringify(it) };
        }
        return { success: false, error: 'mock' };
      }
      if (method === 'file.mkdir') return ok();
      if (method === 'file.list') return ok({ files: [] });
      if (method === 'file.write') { state.vfs[String(params.path || '')] = String(params.content || ''); return ok(); }
      if (method.startsWith('file.')) {
        const p = String(params.path || '');
        if (p.startsWith('/tmp/nb94-dsd-cache/')) return await window.__hostCall(method, params);
        if (method === 'file.exists') return ok({ exists: p === '/usr/bin/curl' || p === '/usr/bin/python3' || Object.prototype.hasOwnProperty.call(state.vfs, p) });
        if (method === 'file.read') return Object.prototype.hasOwnProperty.call(state.vfs, p) ? ok({ content: state.vfs[p] }) : { success: false, error: 'not found' };
        if (method === 'file.getInfo') {
          const exists = p === '/usr/bin/curl' || p === '/usr/bin/python3' || Object.prototype.hasOwnProperty.call(state.vfs, p);
          return ok({ exists, isFile: true, size: exists ? 1000 : 0, modified: 1 });
        }
        if (method === 'file.delete') { delete state.vfs[p]; return ok(); }
      }
      if (method === 'shell.spawn') {
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        if (args[1] === '-c') return await window.__hostCall(method, params);
        if (args.some((a) => /--version/.test(a))) return ok({ exitCode: 0, stdout: 'Python 3.12.0' });
        const outPath = args[args.length - 1] || '';
        if (args.includes('resolve_input')) {
          state.vfs[outPath] = JSON.stringify({ ok: true, kind: 'gdrive', norm: '8537-4398', link: 'https://drive.google.com/drive/folders/dsdlib', host: 'drive.google.com', gdriveType: 'folder', gdriveId: 'dsdlib', resourceKey: '', note: 'DSD Test Album' });
        } else if (args.includes('gdlist')) {
          state.vfs[outPath] = JSON.stringify({ ok: true, kind: 'gdrive', gdriveType: 'folder', gdriveId: 'dsdlib', title: 'DSD Test Album', total: state.gdNodes.length, cacheKey: 'gdrive-folder-dsdlib', nodes: state.gdNodes });
        }
        return ok({ exitCode: 0, stdout: 'Python 3.12.0' });
      }
      return { success: true };
    },
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    off() {},
    addEventListener(ev, fn) { this.on(ev, fn); },
    removeEventListener() {},
  };
}

async function runPythonChecks(tmpRoot) {
  section('Downcode embedded Python: GD_AUDIO_EXT, ZIP filter, audio magic');
  const embedded = path.join(tmpRoot, 'embedded_dc.py');
  fs.writeFileSync(embedded, extractDowncodePython(html), 'utf8');
  const work = path.join(tmpRoot, 'py-work');
  fs.mkdirSync(work, { recursive: true });
  const checker = path.join(tmpRoot, 'check_dsd.py');
  fs.writeFileSync(checker, `
import importlib.util, json, os, sys, zipfile
script_path, work = sys.argv[1], sys.argv[2]
spec = importlib.util.spec_from_file_location('dc_dsd', script_path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
res = {}
res['gd_ext'] = sorted([e for e in ('dsf', 'dff', 'dsd', 'iso') if e in mod.GD_AUDIO_EXT])
entries = [
    ('d1', '01 - One.dsf'), ('d2', '02 - Two.dff'), ('d3', '03 - Three.dsd'),
    ('d4', '04 - SACD.iso'), ('d5', '05 - Five.flac'), ('d6', 'cover.jpg'), ('d7', 'notes.txt'),
]
html = '<html><head><title>DSD Album</title></head><body>' + ''.join(
    '<div class="flip-entry" id="entry-%s"><a href="https://drive.google.com/file/d/%s/view">open</a>'
    '<div class="flip-entry-title">%s</div></div>' % (i, i, n) for i, n in entries
) + '</body></html>'
mod._gd_embedded_text = lambda fid, rk='': (html, None)
title, nodes, err = mod._gd_list_folder('root')
res['listed'] = sorted([n['name'] for n in (nodes or [])])
res['list_err'] = err
def w(name, data):
    p = os.path.join(work, name)
    with open(p, 'wb') as f:
        f.write(data)
    return p
magic = {
    'dsf': w('a.dsf', b'DSD ' + b'\\x00' * 64),
    'dff': w('a.dff', b'FRM8' + b'\\x00' * 8 + b'DSD ' + b'\\x00' * 48),
    'dff_part': w('b.dff.part', b'FRM8' + b'\\x00' * 8 + b'DSD ' + b'\\x00' * 48),
    'dsd': w('a.dsd', b'\\xaa' * 128),
    'iso': w('a.iso', b'\\x00' * 128),
    'iso_part': w('b.iso.part', b'\\x00' * 128),
    'html_dsf': w('bad.dsf', b'<html><body>error</body></html>'),
    'html_dsd': w('bad.dsd', b'<!DOCTYPE html><html></html>'),
    'bad_dff': w('bad.dff', b'RIFF' + b'\\x00' * 64),
}
res['magic'] = {k: bool(mod._audio_magic_ok(p)) for k, p in magic.items()}
zp = os.path.join(work, 'dsd.zip')
extract = os.path.join(work, 'extracted')
with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as zf:
    zf.writestr('Album/01 - One.dsf', b'DSD ' + b'\\x00' * 200)
    zf.writestr('Album/02 - Two.dff', b'FRM8' + b'\\x00' * 8 + b'DSD ' + b'\\x00' * 200)
    zf.writestr('Album/03 - Three.dsd', b'\\xaa' * 200)
    zf.writestr('Album/04 - SACD.iso', b'\\x00' * 200)
    zf.writestr('Album/cover.jpg', b'jpg')
    zf.writestr('Album/notes.txt', b'junk')
    zf.writestr('__MACOSX/Album/._01 - One.dsf', b'junk')
res['zip_result'] = mod._gd_extract_zip(zp, extract, os.path.join(work, 'abort'))
kept = []
for root, dirs, files in os.walk(extract):
    for fn in files:
        kept.append(os.path.relpath(os.path.join(root, fn), extract).replace(os.sep, '/'))
res['kept'] = sorted(kept)
sp_path = sys.argv[3]
sp_spec = importlib.util.spec_from_file_location('amv_sp', sp_path)
sp = importlib.util.module_from_spec(sp_spec)
sp_spec.loader.exec_module(sp)
res['sp_ct'] = sorted([e for e in ('dsf', 'dff', 'dsd', 'iso') if e in sp.AUDIO_CT])
res['sp_magic'] = {
    'dsf': bool(sp._audio_magic_ok(b'DSD ' + b'\\x00' * 32, 'dsf')),
    'dff': bool(sp._audio_magic_ok(b'FRM8' + b'\\x00' * 8 + b'DSD ' + b'\\x00' * 16, 'dff')),
    'dsd': bool(sp._audio_magic_ok(b'\\xaa' * 32, 'dsd')),
    'iso': bool(sp._audio_magic_ok(b'\\x00' * 32, 'iso')),
    'html': bool(sp._audio_magic_ok(b'<html><body>err</body></html>', 'iso')),
    'bad_dff': bool(sp._audio_magic_ok(b'RIFF' + b'\\x00' * 32, 'dff')),
}
print(json.dumps(res))
`, 'utf8');
  const r = spawnSync(PY_BIN, ['-S', checker, embedded, work, path.join(ROOT, 'scripts', 'amv_stream_proxy.py')], { encoding: 'utf8', timeout: 30000 });
  let data = null;
  try {
    const lines = String(r.stdout || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try { data = JSON.parse(lines[i]); break; } catch (e) {}
    }
  } catch (e) {}
  if (!data) {
    ok(false, 'python helper check ran', (r.stderr || r.stdout || r.error || '').slice(0, 500));
    return;
  }
  ok(data.gd_ext.join(',') === 'dff,dsd,dsf,iso', 'GD_AUDIO_EXT has dsf/dff/dsd/iso', JSON.stringify(data.gd_ext));
  const listed = data.listed || [];
  ok(['01 - One.dsf', '02 - Two.dff', '03 - Three.dsd', '04 - SACD.iso', '05 - Five.flac', 'cover.jpg'].every((n) => listed.includes(n)) && !listed.includes('notes.txt'), 'G-Drive folder listing keeps DSD + ISO, drops junk', JSON.stringify(listed));
  const m = data.magic || {};
  ok(m.dsf && m.dff && m.dff_part && m.dsd && m.iso && m.iso_part, 'downcode magic accepts DSF / DFF / raw DSD / ISO (+ .part paths)', JSON.stringify(m));
  ok(!m.html_dsf && !m.html_dsd && !m.bad_dff, 'downcode magic rejects HTML / wrong DFF magic', JSON.stringify(m));
  ok(data.zip_result && data.zip_result.ok === true, 'ZIP extraction of DSD album succeeds', JSON.stringify(data.zip_result));
  const kept = data.kept || [];
  ok(kept.includes('Album/01 - One.dsf') && kept.includes('Album/02 - Two.dff') && kept.includes('Album/03 - Three.dsd') && kept.includes('Album/04 - SACD.iso') && kept.includes('Album/cover.jpg') && !kept.includes('Album/notes.txt') && !kept.some((x) => x.includes('__MACOSX')), 'ZIP extraction keeps DSD/ISO audio, drops notes/__MACOSX', JSON.stringify(kept));
  const spm = data.sp_magic || {};
  ok((data.sp_ct || []).join(',') === 'dff,dsd,dsf,iso', 'stream proxy AUDIO_CT has dsf/dff/dsd/iso', JSON.stringify(data.sp_ct));
  ok(spm.dsf && spm.dff && spm.dsd && spm.iso && !spm.html && !spm.bad_dff, 'stream proxy magic accepts DSD + rejects HTML / wrong DFF', JSON.stringify(spm));
}

async function runBrowserChecks() {
  section('Chrome UI: Archive.org filtering, labels, badges, Downcode, buffer validator');
  const CACHE = '/tmp/nb94-dsd-cache';
  fs.rmSync(CACHE, { recursive: true, force: true });
  fs.mkdirSync(CACHE, { recursive: true });
  const writeBuf = (name, buf) => fs.writeFileSync(path.join(CACHE, name), buf);
  writeBuf('good.dsf', Buffer.concat([Buffer.from('DSD '), Buffer.alloc(10000, 0)]));
  const dff = Buffer.alloc(10000, 0);
  dff.write('FRM8', 0, 'ascii');
  dff.write('DSD ', 12, 'ascii');
  writeBuf('good.dff', dff);
  writeBuf('good.dsd', Buffer.alloc(10000, 0xaa));
  const iso = Buffer.alloc(0x8000 + 100, 0);
  iso.write('CD001', 0x8001, 'ascii');
  writeBuf('good.iso', iso);
  writeBuf('small.iso', Buffer.alloc(5000, 0x11));
  const htmlErr = Buffer.concat([Buffer.from('<!DOCTYPE html><html><body>error</body></html>'), Buffer.alloc(6000, 0x20)]);
  writeBuf('bad-html.dsf', htmlErr);
  writeBuf('bad-html.dsd', htmlErr);
  writeBuf('bad-html.iso', htmlErr);
  writeBuf('bad-magic.dsf', Buffer.alloc(10000, 0));
  writeBuf('bad-dff.dff', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(10000, 0)]));
  writeBuf('bad-iso.iso', Buffer.alloc(0x8000 + 100, 0));

  const srv = await new Promise((resolve) => {
    const s = createServer((req, res) => {
      const p = req.url === '/' || String(req.url).startsWith('/index.html') ? 'index.html' : String(req.url).slice(1).split('?')[0];
      try {
        const body = fs.readFileSync(path.join(ROOT, 'webview-ui', 'AppleMusicVinyl', p));
        res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch (e) { res.writeHead(404); res.end(); }
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });

  const browser = await launchBrowser();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const okr = (o) => Object.assign({ success: true }, o || {});
    if (method === 'file.getInfo') {
      const p = String(params.path || '');
      if (!fs.existsSync(p)) return okr({ exists: false });
      const st = fs.statSync(p);
      return okr({ exists: true, isFile: st.isFile(), size: st.size, modified: st.mtimeMs });
    }
    if (method === 'file.read') {
      const p = String(params.path || '');
      if (!fs.existsSync(p)) return { success: false };
      return okr({ content: fs.readFileSync(p, 'utf8') });
    }
    if (method === 'file.delete') { try { fs.rmSync(String(params.path || ''), { force: true }); } catch (e) {} return okr(); }
    if (method === 'file.write') { fs.writeFileSync(String(params.path || ''), String(params.content || '')); return okr(); }
    if (method === 'file.exists') return okr({ exists: fs.existsSync(String(params.path || '')) });
    if (method === 'shell.spawn') {
      const args = Array.isArray(params.args) ? params.args.map(String) : [];
      try { execFileSync(params.executable, args, { timeout: 15000, stdio: 'ignore' }); return okr({ exitCode: 0 }); }
      catch (e) { return okr({ exitCode: (e && e.status) || 1 }); }
    }
    return okr();
  });
  await page.addInitScript(mockInit);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__amvShell && window.__amvSongRow && window.__amvNb65 && window.__amvLibraryBrowseLogic, null, { timeout: 15000 });
  await sleep(600);

  // --- preamble badge: codec normalization + lossless class ---
  const waitBadge = (text) => page.waitForFunction((t) => {
    const b = document.getElementById('badges');
    return b && [...b.querySelectorAll('.badge')].some((x) => x.textContent.trim() === t) && b.classList.contains('ll');
  }, text, { timeout: 6000 }).then(() => true).catch(() => false);
  ok(await waitBadge('DFF'), 'preamble normalizes codec DSDIFF -> DFF and marks lossless');
  await page.evaluate(() => {
    window.__dsd.current = Object.assign({}, window.__dsd.current, { codec: 'SACD ISO', format: 'SACD ISO' });
    window.__dsdFire('playback:trackChanged', window.__dsd.current);
  });
  ok(await waitBadge('ISO'), 'preamble shows ISO badge (lossless) for SACD ISO codec');
  await page.evaluate(() => {
    window.__dsd.current = Object.assign({}, window.__dsd.current, { codec: 'DSD', format: 'DSD' });
    window.__dsdFire('playback:trackChanged', window.__dsd.current);
  });
  ok(await waitBadge('DSD'), 'preamble shows DSD badge (lossless)');

  // --- shared badges ---
  const badges = await page.evaluate(() => {
    const SR = window.__amvSongRow;
    const LB = window.__amvLibraryBrowseLogic;
    const cases = [
      ['dsf', SR.formatOf({ path: '/m/a.dsf' })],
      ['dff', SR.formatOf({ path: '/m/a.dff' })],
      ['dsd', SR.formatOf({ path: '/m/a.dsd' })],
      ['iso', SR.formatOf({ path: '/m/a.iso' })],
      ['codec DSDIFF', SR.formatOf({ path: '/m/a.bin', format: 'DSDIFF' })],
      ['codec DSF', SR.formatOf({ path: '/m/a.bin', format: 'DSF' })],
      ['codec SACD ISO', SR.formatOf({ path: '/m/a.bin', format: 'SACD ISO' })],
      ['lib dsf', LB.formatBadge({ absolutePath: '/m/a.dsf', codec: 'DSF' })],
      ['lib dff', LB.formatBadge({ absolutePath: '/m/a.dff', codec: 'DSDIFF' })],
      ['lib dsd', LB.formatBadge({ absolutePath: '/m/a.dsd', codec: 'DSD' })],
      ['lib iso', LB.formatBadge({ absolutePath: '/m/a.iso', codec: 'DSD' })],
      ['lib flac', LB.formatBadge({ absolutePath: '/m/a.flac', codec: 'FLAC' })],
    ];
    return Object.fromEntries(cases);
  });
  ok(badges.dsf === 'DSF' && badges.dff === 'DFF' && badges.dsd === 'DSD' && badges.iso === 'ISO', 'song-row badges DSF / DFF / DSD / ISO', JSON.stringify(badges));
  ok(badges['codec DSDIFF'] === 'DFF' && badges['codec DSF'] === 'DSF' && badges['codec SACD ISO'] === 'ISO', 'song-row codec normalization DSDIFF/DSF/SACD ISO', JSON.stringify(badges));
  ok(badges['lib dsf'] === 'DSF' && badges['lib dff'] === 'DFF' && badges['lib dsd'] === 'DSD' && badges['lib iso'] === 'ISO' && badges['lib flac'] === 'FLAC', 'library browse badges DSF / DFF / DSD / ISO / FLAC', JSON.stringify(badges));

  // --- buffer cache extension + validator ---
  const extPaths = await page.evaluate(() => ({
    dsf: window.__amvNb65.cachePathFor('https://archive.org/download/x/a.dsf'),
    dff: window.__amvNb65.cachePathFor('https://archive.org/download/x/a.dff'),
    dsd: window.__amvNb65.cachePathFor('https://archive.org/download/x/a.dsd'),
    iso: window.__amvNb65.cachePathFor('https://archive.org/download/x/a.iso'),
  }));
  ok(/\.dsf$/.test(extPaths.dsf) && /\.dff$/.test(extPaths.dff) && /\.dsd$/.test(extPaths.dsd) && /\.iso$/.test(extPaths.iso), 'buffer cache keeps .dsf/.dff/.dsd/.iso extensions (never .bin)', JSON.stringify(extPaths));

  const validate = await page.evaluate(async (C) => {
    const names = ['good.dsf', 'good.dff', 'good.dsd', 'good.iso', 'small.iso', 'bad-html.dsf', 'bad-html.dsd', 'bad-html.iso', 'bad-magic.dsf', 'bad-dff.dff', 'bad-iso.iso'];
    const out = {};
    for (const n of names) out[n] = await window.__amvNb65.fileOk(C + '/' + n);
    return out;
  }, CACHE);
  ok(validate['good.dsf'] && validate['good.dff'] && validate['good.dsd'] && validate['good.iso'] && validate['small.iso'], 'buffer validator accepts valid DSF/DFF/DSD/ISO magic', JSON.stringify(validate));
  const deletedBad = ['bad-html.dsf', 'bad-html.dsd', 'bad-html.iso', 'bad-magic.dsf', 'bad-dff.dff', 'bad-iso.iso'];
  ok(deletedBad.every((n) => validate[n] === false && !fs.existsSync(path.join(CACHE, n))), 'buffer validator rejects + deletes HTML / bad magic', JSON.stringify(validate));
  const keptGood = ['good.dsf', 'good.dff', 'good.dsd', 'good.iso', 'small.iso'];
  ok(keptGood.every((n) => fs.existsSync(path.join(CACHE, n))), 'buffer validator never deletes valid cached DSD files', JSON.stringify(keptGood.filter((n) => !fs.existsSync(path.join(CACHE, n)))));

  // --- Archive.org variant registration / lossless ranking ---
  const variants = await page.evaluate(() => {
    const reg = window.__amvNb65.register;
    const plan = window.__amvUpg.plan;
    reg({ id: 'var-nonsacd', files: [{ name: 'game.iso', format: 'ISO Image', size: 700000000 }] });
    reg({ id: 'var-sacd', meta: { title: 'SACD Album' }, files: [{ name: 'disc.iso', format: 'ISO Image', size: 2500000000 }] });
    reg({ id: 'var-rank', files: [
      { name: '01.flac', format: 'Flac', size: 30000000 },
      { name: '01.dsf', format: 'DSF', size: 80000000 },
      { name: '01.mp3', format: 'VBR MP3', size: 5000000 },
      { name: '02.flac', format: 'Flac', size: 30000000 },
      { name: '02.dff', format: 'DSDIFF', size: 90000000 },
      { name: '03.flac', format: 'Flac', size: 30000000 },
      { name: '03.dsd', format: 'DSD', size: 70000000 },
    ] });
    const p = (id, n) => plan('https://archive.org/download/' + id + '/' + n);
    const p1 = p('var-rank', '01.flac');
    const p2 = p('var-rank', '02.flac');
    const p3 = p('var-rank', '03.flac');
    return {
      nonSacdIso: p('var-nonsacd', 'game.iso'),
      sacdIso: p('var-sacd', 'disc.iso'),
      dsfTarget: p1 && p1.target && p1.target.url,
      dsfLow: p1 && p1.low && p1.low.url,
      dffTarget: p2 && p2.target && p2.target.url,
      dsdTarget: p3 && p3.target && p3.target.url,
    };
  });
  ok(variants.nonSacdIso === null, 'Archive variants skip non-SACD .iso', JSON.stringify(variants));
  ok(!!variants.sacdIso && /\/disc\.iso$/.test(variants.sacdIso.target.url), 'Archive variants accept SACD .iso', JSON.stringify(variants));
  ok(/\/01\.dsf$/.test(variants.dsfTarget || '') && /\/01\.mp3$/.test(variants.dsfLow || '') && /\/02\.dff$/.test(variants.dffTarget || '') && /\/03\.dsd$/.test(variants.dsdTarget || ''), 'lossless mode prefers DSF/DFF/DSD over FLAC and keeps MP3 fast-start', JSON.stringify(variants));

  // --- Archive.org item listing ---
  await page.click('[data-lib-nav="online-ia"]');
  await sleep(200);
  async function openItem(id, expected) {
    await page.fill('#iaSearch', 'https://archive.org/details/' + id);
    await page.press('#iaSearch', 'Enter');
    if (expected > 0) {
      await page.waitForFunction((n) => document.querySelectorAll('#iaTracks .iaTrk').length === n, expected, { timeout: 6000 }).catch(() => {});
    } else {
      await page.waitForFunction((want) => {
        const idEl = document.getElementById('iaItemId');
        const msg = document.querySelector('#iaTracks .iaMsg');
        return idEl && idEl.textContent.trim() === want && !!msg;
      }, id, { timeout: 6000 }).catch(() => {});
    }
    return page.evaluate(() => [...document.querySelectorAll('#iaTracks .iaTrk')].map((r) => {
      const fm = r.querySelector('.iaFmt');
      return {
        title: (r.querySelector('.tt')?.textContent || '').trim(),
        fmt: String((fm && (fm._bufLabel || fm.getAttribute('data-buf-label'))) || (r.querySelector('.iaFmtLbl')?.textContent || '')).trim(),
        ll: !!(fm && fm.classList.contains('ll')),
      };
    }));
  }
  let rows = await openItem('dsd-non-sacd', 1);
  ok(rows.length === 1 && rows[0].fmt === 'FLAC' && rows[0].title === 'Song', 'Archive.org skips non-SACD .iso and keeps FLAC', JSON.stringify(rows));
  rows = await openItem('dsd-format', 1);
  ok(rows.length === 1 && rows[0].fmt === 'ISO' && rows[0].ll, 'Archive.org accepts .iso when file format says SACD ISO', JSON.stringify(rows));
  rows = await openItem('dsd-meta', 1);
  ok(rows.length === 1 && rows[0].fmt === 'ISO' && rows[0].ll, 'Archive.org accepts .iso when item metadata mentions SACD', JSON.stringify(rows));
  rows = await openItem('dsd-sibling', 4);
  ok(rows.map((r) => r.fmt).join(',') === 'DSF,DFF,DSD,ISO' && rows.every((r) => r.ll), 'Archive.org lists DSF/DFF/DSD/ISO with correct labels + lossless flag', JSON.stringify(rows));

  // --- Downcode G-Drive listing via mocked helper ---
  await page.click('[data-lib-nav="online-dc"]');
  await sleep(200);
  await page.fill('#dcCode', '8537-4398');
  await page.click('#dcSubmit');
  await page.waitForFunction(() => document.querySelectorAll('#dcTracks .dcTrk').length === 5, null, { timeout: 8000 }).catch(() => {});
  const dc = await page.evaluate(() => [...document.querySelectorAll('#dcTracks .dcTrk')].map((r) => {
    const p = r.querySelector('.iaFmt');
    return {
      title: (r.querySelector('.tt')?.textContent || '').trim(),
      fmt: (r.querySelector('.iaFmtLbl')?.textContent || '').trim(),
      label: p ? String(p.dataset.bufLabel || p._bufLabel || '') : '',
    };
  }));
  ok(dc.length === 5 && dc.map((r) => r.label || r.fmt).join(',') === 'DSF,DFF,DSD,ISO,FLAC' &&
    dc.every((r) => ['Chờ', 'Queued', 'DSF', 'DFF', 'DSD', 'ISO', 'FLAC'].includes(r.fmt)),
    'Downcode G-Drive lists DSD/ISO files with labels DSF/DFF/DSD/ISO/FLAC (queued rows show Chờ)', JSON.stringify(dc));

  await browser.close();
  await new Promise((r) => srv.close(r));
  if (pageErrors.length) console.log('  (page errors: ' + pageErrors.slice(0, 3).join(' | ') + ')');
}

async function main() {
  section('Static: built HTML constants');
  ok(/const IA_AUDIO_EXT = \[[^\]]*'dsf'[^\]]*'dff'[^\]]*'dsd'[^\]]*'iso'/.test(html), 'IA_AUDIO_EXT includes dsf/dff/dsd/iso');
  ok(/const DC_AUDIO_EXT = \[[^\]]*'dsf'[^\]]*'dff'[^\]]*'dsd'[^\]]*'iso'/.test(html), 'DC_AUDIO_EXT includes dsf/dff/dsd/iso');
  ok(/GD_AUDIO_EXT = \{[^}]*'dsf'[^}]*'dff'[^}]*'dsd'[^}]*'iso'/.test(html), 'GD_AUDIO_EXT includes dsf/dff/dsd/iso');
  ok(/const BUF_AUDIO_EXT = \[[^\]]*'dsf'[^\]]*'dff'[^\]]*'dsd'[^\]]*'iso'/.test(html), 'BUF_AUDIO_EXT includes dsf/dff/dsd/iso');
  ok(html.includes("iso: 'ISO'"), 'dcFmtFromExt maps iso -> ISO');
  ok(html.includes('iso_ok') && html.includes('def dsf(x)') && html.includes('def dff(x)'), 'buffer validator has DSF/DFF/DSD/ISO checks');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nb94-dsd-'));
  try {
    await runPythonChecks(tmpRoot);
    await runBrowserChecks();
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}
  }

  console.log(`\ntest-dsd-support: ${passed} passed, ${failed} failed`);
  if (failed) {
    console.log('FAILURES:\n - ' + failures.join('\n - '));
    process.exitCode = 1;
  }
}

await main();
