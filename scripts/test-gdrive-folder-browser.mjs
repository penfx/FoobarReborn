#!/usr/bin/env node
/**
 * NB-113: Google Drive shallow folder listing + subfolder browser.
 *
 * Covers:
 *  - embedded Python: one-request shallow folder listing, natural sort,
 *    resourceKey propagation, direct files alongside subfolders, no file
 *    fallback when subfolders exist, file fallback preserved for empty folder
 *    pages (misclassified single-file links)
 *  - built index.html contracts + VI/EN i18n parity
 *  - Playwright UI: subfolder list render, search filter, click into subfolder,
 *    breadcrumbs + Back navigation, in-memory cache, mixed folders + tracks +
 *    archives, archive-in-subfolder flow, folder error diagnostics, EN switch
 */
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');
const OUT_A = join(ROOT, 'webview-ui/AppleMusicVinyl/index.html');
const OUT_B = join(ROOT, 'AppleMusicCD/webview-ui/AppleMusicVinyl/index.html');
const PY_BIN = process.env.PYTHON || '/usr/bin/python3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
const failures = [];
const check = (c, m, detail) => {
  if (c) { pass++; console.log('PASS', m); }
  else {
    fail++;
    failures.push(m);
    console.log('FAIL', m, detail === undefined ? '' : ('-> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
  }
};

const html = readFileSync(OUT_A, 'utf8');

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

function runFile(bin, args, opts, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(bin, args, Object.assign({ encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 }, opts || {}), (err, stdout, stderr) => {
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

// ---------------- 1. Static checks ----------------
console.log('\n[1. Static build contracts + i18n]');
const builtA = readFileSync(OUT_A);
const builtB = readFileSync(OUT_B);
check(builtA.equals(builtB), 'both built index.html outputs are byte-identical');
for (const s of [
  'id="dcFolderNav"',
  'id="dcFolderBack"',
  'id="dcFolderCrumbs"',
  'id="dcFolderSearch"',
  'id="dcFolderSearchClear"',
  'id="dcFolders"',
  'function dcFoldersFromListing',
  'function dcRenderFolders',
  'function dcRenderFolderRows',
  'function dcFolderOpenChild',
  'function dcFolderBackNav',
  'function dcFolderGoTo',
  'function dcFolderGo',
  'def _gd_list_folder',
  "'folders': folders",
]) {
  check(html.includes(s), 'built html contains: ' + s);
}
const i18nSrc = readFileSync(join(SRC, 'core/i18n.view.js'), 'utf8');
for (const key of [
  'dc.folderCount', 'dc.folderCount.one', 'dc.folderBack', 'dc.folderBreadcrumbAria',
  'dc.folderSearch', 'dc.folderSearchClear', 'dc.folderEmpty', 'dc.folderSearchEmpty', 'dc.folderOpen',
]) {
  const n = (i18nSrc.match(new RegExp("'" + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'", 'g')) || []).length;
  check(n >= 2, 'i18n has vi + en key: ' + key, n);
}
const css = readFileSync(join(SRC, 'features/downcode/downcode.css'), 'utf8');
check(css.includes('.dcFolderRow') && css.includes('.dcFolderNav') && css.includes('.dcFolderCrumb') && css.includes('.dcFolderSearch'), 'css defines folder browser styles');
check(/\.dcFolderRow\s*\{[^}]*width:\s*100%/.test(css), 'folder row is full-width responsive button');

// ---------------- 2. Embedded Python tests (mocked HTTP) ----------------
console.log('\n[2. Embedded Python shallow folder listing]');
const tmpRoot = join(os.tmpdir(), 'nb113-gdrive-folder-' + process.pid + '-' + Date.now());
mkdirSync(tmpRoot, { recursive: true });
const embeddedPy = join(tmpRoot, 'dc_embedded.py');
writeFileSync(embeddedPy, extractDowncodePython(html), 'utf8');

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function folderEntry(meta) {
  if (meta.folder) {
    const rk = meta.rk ? ('?resourcekey=' + encodeURIComponent(meta.rk)) : '';
    return '<div class="flip-entry" id="entry-' + meta.id + '">'
      + '<a href="https://drive.google.com/drive/folders/' + meta.id + rk + '">open</a>'
      + '<div class="flip-entry-title">' + escapeHtml(meta.name) + '</div></div>';
  }
  return '<div class="flip-entry" id="entry-' + meta.id + '">'
    + '<a href="https://drive.google.com/file/d/' + meta.id + '/view">open</a>'
    + '<div class="flip-entry-title">' + escapeHtml(meta.name) + '</div></div>';
}
const folderPage = (title, entries) => '<!DOCTYPE html><html><head><title>' + escapeHtml(title) + '</title></head><body class="flip-embedded">'
  + '<div class="flip-contents flip-list-view">' + entries.map(folderEntry).join('') + '</div></body></html>';
const fileTitlePage = (title) => '<!DOCTYPE html><html><head><title>' + escapeHtml(title) + '</title></head><body class="flip-embedded">'
  + '<div id="flip-contents" class="flip-contents flip-list-view"><div class="flip-entries"></div></div></body></html>';

const gdRequests = [];
let gdBase = '';
const gdSrv = createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const id = u.searchParams.get('id') || '';
  const send = (status, headers, data) => { res.writeHead(status, headers || {}); res.end(data == null ? '' : data); };
  if (u.pathname === '/embeddedfolderview') {
    gdRequests.push({ kind: 'embedded', id });
    const htmlHead = { 'Content-Type': 'text/html; charset=utf-8' };
    if (id === 'folderRoot0000001') {
      const entries = [];
      const order = ['CD010', 'CD002', 'CD001', 'CD009', 'CD003', 'CD004', 'CD008', 'CD005', 'CD007', 'CD006'];
      order.forEach((n, i) => {
        const num = n.slice(2);
        entries.push({ folder: true, id: 'cdChild000000' + num, name: 'TinhPlatinum' + n + '-Album', rk: n === 'CD003' ? 'RK-CD003' : '' });
      });
      entries.push({ id: 'directAudio00001', name: '00 Intro.flac' });
      entries.push({ id: 'directArchive01', name: 'bonus.rar' });
      entries.push({ id: 'directCover0001', name: 'cover.jpg' });
      entries.push({ id: 'ignoredNotes001', name: 'notes.txt' });
      send(200, htmlHead, folderPage('Big Folder', entries));
      return;
    }
    if (id === 'folderOnlySubs0001') {
      send(200, htmlHead, folderPage('Only Subs', [
        { folder: true, id: 'subOnlyB00000001', name: 'Sub B' },
        { folder: true, id: 'subOnlyA00000001', name: 'Sub A' },
      ]));
      return;
    }
    if (id === 'fileAsFolder00001') {
      send(200, htmlHead, fileTitlePage('Linn Records - The Super Audio Collection Volume 5 (2011) [24-96].rar'));
      return;
    }
    if (id === 'cdChild000000001') {
      send(200, htmlHead, folderPage('CD 001', [
        { id: 'trackB000000001', name: '02 B Song.flac' },
        { id: 'cover0000000001', name: 'cover.jpg' },
        { id: 'trackA000000001', name: '01 A Song.flac' },
        { id: 'archive00000001', name: 'album.zip' },
        { id: 'notes0000000001', name: 'notes.txt' },
      ]));
      return;
    }
    send(404, htmlHead, '<html><body>File not found</body></html>');
    return;
  }
  if (u.pathname === '/download') {
    gdRequests.push({ kind: 'download', id, method: req.method });
    if (id === 'fileAsFolder00001') {
      send(200, {
        'Content-Type': 'application/x-rar-compressed',
        'Content-Disposition': 'attachment; filename="Linn Records - The Super Audio Collection Volume 5 (2011) [24-96].rar"',
        'Content-Length': '1260000000',
        'Accept-Ranges': 'bytes',
      }, '');
      return;
    }
    send(404, { 'Content-Type': 'text/plain' }, 'not found');
    return;
  }
  send(404, { 'Content-Type': 'text/plain' }, 'not found');
});
await new Promise((resolve) => gdSrv.listen(0, '127.0.0.1', resolve));
gdBase = `http://127.0.0.1:${gdSrv.address().port}`;

const cacheRoot = join(tmpRoot, 'cache');
mkdirSync(cacheRoot, { recursive: true });
const wrapperPy = join(tmpRoot, 'wrapper.py');
writeFileSync(wrapperPy, [
  'import sys, os, json, importlib.util, urllib.parse',
  'script_path, base, work = sys.argv[1], sys.argv[2], sys.argv[3]',
  "spec = importlib.util.spec_from_file_location('dc_emb', script_path)",
  'mod = importlib.util.module_from_spec(spec)',
  'spec.loader.exec_module(mod)',
  "mod.GD_EMBEDDED_BASE = base + '/embeddedfolderview'",
  "mod._gd_download_url = lambda fid, rk='': base + '/download?' + urllib.parse.urlencode([('id', fid)])",
  'res = {}',
  "res['mixed'] = {'out': mod.cmd_gdlist('folderRoot0000001', 'folder', '')}",
  "res['onlySubs'] = {'out': mod.cmd_gdlist('folderOnlySubs0001', 'folder', '')}",
  "res['fallback'] = {'out': mod.cmd_gdlist('fileAsFolder00001', 'folder', '')}",
  "res['child'] = {'out': mod.cmd_gdlist('cdChild000000001', 'folder', '')}",
  "raw_title, raw_nodes, raw_err = mod._gd_list_folder('folderOnlySubs0001')",
  "res['raw'] = {'title': raw_title, 'nodes': raw_nodes, 'err': raw_err}",
  'print(json.dumps(res))',
].join('\n'), 'utf8');

const pyRes = await runFile(PY_BIN, ['-S', wrapperPy, embeddedPy, gdBase, tmpRoot], {
  env: Object.assign({}, process.env, { AMV_DC_CACHE: cacheRoot }),
}, 60000);
const py = parseJsonOut(pyRes);
gdSrv.close();
check(!!py, 'Python wrapper produced JSON', pyRes.stderr || pyRes.stdout);

if (py) {
  const mixed = py.mixed && py.mixed.out;
  check(!!mixed && mixed.ok === true && mixed.gdriveType === 'folder' && mixed.format === 'folder' && mixed.title === 'Big Folder', 'mixed folder lists as folder with title', mixed && { ok: mixed.ok, type: mixed.gdriveType, title: mixed.title });
  const folders = (mixed && mixed.folders) || [];
  const folderNames = folders.map((f) => f.name);
  const wantNames = ['TinhPlatinumCD001-Album', 'TinhPlatinumCD002-Album', 'TinhPlatinumCD003-Album', 'TinhPlatinumCD004-Album', 'TinhPlatinumCD005-Album', 'TinhPlatinumCD006-Album', 'TinhPlatinumCD007-Album', 'TinhPlatinumCD008-Album', 'TinhPlatinumCD009-Album', 'TinhPlatinumCD010-Album'];
  check(JSON.stringify(folderNames) === JSON.stringify(wantNames), 'subfolders returned in natural order CD001 < CD002 < ... < CD010', folderNames);
  check(folders.length === 10 && folders.every((f) => f.id && f.name && f.kind === 'folder' && f.type === 'folder' && f.gdrive && f.gdrive.mode === 'folder'), 'subfolder entries carry id/name/kind/type markers', folders.slice(0, 2));
  const cd003 = folders.find((f) => /CD003/.test(f.name || ''));
  check(!!cd003 && cd003.id === 'cdChild000000003' && cd003.resourceKey === 'RK-CD003', 'subfolder resourceKey propagated when present', cd003);
  const mixedNodes = (mixed && mixed.nodes) || [];
  check(!mixedNodes.some((n) => /TinhPlatinumCD/.test(n.name || '')), 'subfolders are not mixed into direct file nodes');
  check(mixedNodes.some((n) => n.name === '00 Intro.flac' && n.t === 0 && n.gdrive.mode === 'file') && mixedNodes.some((n) => n.name === 'bonus.rar' && n.t === 2 && n.gdrive.mode === 'archive') && mixedNodes.some((n) => n.name === 'cover.jpg'), 'direct audio/image/archive files returned alongside subfolders', mixedNodes.map((n) => n.name));
  check(!mixedNodes.some((n) => /notes\.txt$/.test(n.name || '')), 'unsupported direct files are skipped');

  const rootEmbedded = gdRequests.filter((r) => r.kind === 'embedded' && r.id === 'folderRoot0000001');
  const childEmbedded = gdRequests.filter((r) => r.kind === 'embedded' && r.id !== 'folderRoot0000001' && r.id !== 'folderOnlySubs0001' && r.id !== 'fileAsFolder00001' && r.id !== 'cdChild000000001');
  check(rootEmbedded.length === 1, 'shallow listing makes exactly one embeddedfolderview HTTP request for the root', gdRequests);
  check(childEmbedded.length === 0, 'shallow listing does not recursively crawl subfolders', childEmbedded);
  check(gdRequests.filter((r) => r.kind === 'download' && r.id === 'folderRoot0000001').length === 0, 'no file fallback probe when folder has subfolders + files', gdRequests);

  const onlySubs = py.onlySubs && py.onlySubs.out;
  check(!!onlySubs && onlySubs.ok === true && onlySubs.gdriveType === 'folder' && onlySubs.format === 'folder' && (onlySubs.folders || []).length === 2 && (onlySubs.nodes || []).length === 0, 'folder with only subfolders returns folder result with 0 direct nodes', onlySubs && { ok: onlySubs.ok, type: onlySubs.gdriveType, folders: (onlySubs.folders || []).length, nodes: (onlySubs.nodes || []).length });
  check((onlySubs.folders || []).map((f) => f.name).join(',') === 'Sub A,Sub B', 'subfolder-only folder is natural sorted', (onlySubs.folders || []).map((f) => f.name));
  check(gdRequests.filter((r) => r.kind === 'download' && r.id === 'folderOnlySubs0001').length === 0, 'no file fallback when folder has subfolders but 0 direct files', gdRequests.filter((r) => r.id === 'folderOnlySubs0001'));
  check(gdRequests.filter((r) => r.kind === 'embedded' && r.id === 'folderOnlySubs0001').length === 2, 'subfolder-only listing makes one embedded request per cmd_gdlist/_gd_list_folder call');

  const raw = py.raw || {};
  const rawFolders = (raw.nodes || []).filter((n) => n.kind === 'folder' || n.type === 'folder');
  check(raw.title === 'Only Subs' && raw.err === null && rawFolders.length === 2 && raw.nodes.length === 2, '_gd_list_folder returns subfolder entries alongside direct files', { title: raw.title, kinds: (raw.nodes || []).map((n) => n.kind || n.type) });

  const fb = py.fallback && py.fallback.out;
  check(!!fb && fb.ok === true && fb.pending === true && fb.gdriveType === 'file' && fb.archiveExt === 'rar' && /Linn Records - The Super Audio Collection Volume 5/.test(String(fb.title || '')) && String(fb.archivePath || '').endsWith('/archive.rar') && fb.cacheKey === 'gdrive-fileAsFolder00001', 'empty folder page with no subfolders/files falls back to file (misclassified .rar link)', fb && { ok: fb.ok, pending: fb.pending, type: fb.gdriveType, ex: fb.archiveExt, title: fb.title, path: fb.archivePath });
  check(gdRequests.some((r) => r.kind === 'download' && r.id === 'fileAsFolder00001'), 'fallback path probes download URL for file metadata', gdRequests.filter((r) => r.id === 'fileAsFolder00001'));

  const child = py.child && py.child.out;
  const childNodes = (child && child.nodes) || [];
  check(!!child && child.ok === true && child.gdriveType === 'folder' && child.title === 'CD 001' && (child.folders || []).length === 0, 'child subfolder gdlist returns folder listing + title', child && { ok: child.ok, title: child.title });
  check(childNodes.some((n) => n.name === '01 A Song.flac' && n.t === 0 && n.gdrive.mode === 'file') && childNodes.some((n) => n.name === '02 B Song.flac') && childNodes.some((n) => n.name === 'cover.jpg') && childNodes.some((n) => n.name === 'album.zip' && n.t === 2 && n.gdrive.mode === 'archive'), 'child subfolder lists audio, cover and archive cleanly', childNodes.map((n) => n.name));
  check(!childNodes.some((n) => /notes\.txt$/.test(n.name || '')), 'child subfolder skips unsupported files');
  check(childNodes.filter((n) => n.t === 0 && /\.flac$/i.test(n.name || '')).map((n) => n.name).join(',') === '01 A Song.flac,02 B Song.flac', 'child audio nodes natural sorted');
}

// ---------------- 3. Playwright UI tests ----------------
console.log('\n[3. Playwright UI: subfolder browser, breadcrumbs, cache, mixed views]');
async function launchBrowser() {
  let chromium;
  try { chromium = (await import(join(ROOT, 'node_modules', 'playwright-core', 'index.mjs'))).chromium; }
  catch { chromium = (await import('playwright-core')).chromium; }
  const exes = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const executablePath of exes) {
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] }); } catch (e) {}
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-gpu'] });
}

const uiSrv = await new Promise((resolve) => {
  const s = createServer((req, res) => {
    const p = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
    if (p === 'favicon.ico') { res.writeHead(204); res.end(); return; }
    try {
      const body = readFileSync(join(ROOT, 'webview-ui/AppleMusicVinyl', p));
      res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
      res.end(body);
    } catch (e) { res.writeHead(404); res.end(); }
  });
  s.listen(0, '127.0.0.1', () => resolve(s));
});

const ROOT_A = 'rootA00000000001';
const ROOT_B = 'rootB00000000001';
const ROOT_ERR = 'rootErr000000001';
const CHILD1 = 'childCd0010000001';
const CHILD2 = 'childCd0020000001';
const CHILD_B = 'childMixedSub0001';
const BAD_CHILD = 'badChild000000001';
const ZIP_ARCHIVE = 'zipArchive0000001';

const folderNode = (id, name, rk) => ({
  t: 3, kind: 'folder', type: 'folder', isFolder: true, id, h: 'f-' + id, name, path: name,
  size: 0, ext: '', resourceKey: rk || '', gdrive: { mode: 'folder', id, resourceKey: rk || '' },
});
const audioNode = (id, name, size) => ({
  t: 0, h: id, id, name, path: name, size: size || 1000, ext: 'flac', resourceKey: '',
  gdrive: { mode: 'file', id, resourceKey: '' },
});
const archiveNode = (id, name) => ({
  t: 2, h: 'z-' + id, id, name, path: name, size: 5000, ext: 'zip', resourceKey: '',
  gdrive: { mode: 'archive', id, resourceKey: '' },
});
const folderListing = (id, title, folders, nodes) => ({
  ok: true, kind: 'gdrive', gdriveType: 'folder', gdriveId: id, resourceKey: '',
  format: 'folder', title, total: 0, cacheKey: 'gdrive-folder-' + id,
  nodes: nodes || [], folders: folders || [],
});

const UI_LISTINGS = {};
UI_LISTINGS[ROOT_A] = folderListing(ROOT_A, 'Trung Tâm TÌNH - Platinum',
  [
    'TinhPlatinumCD010-Muoi', 'TinhPlatinumCD002-Hai', 'TinhPlatinumCD001-Mot', 'TinhPlatinumCD009-Chin',
    'TinhPlatinumCD003-Ba', 'TinhPlatinumCD004-Bon', 'TinhPlatinumCD008-Tam', 'TinhPlatinumCD005-Nam',
    'TinhPlatinumCD007-Bay', 'TinhPlatinumCD006-Sau',
  ].map((name, i) => {
    const id = 'subGen' + String(i + 1).padStart(3, '0') + '00000001';
    return { id, name };
  }),
  []);
// Fix two real child ids referenced by UI tests.
UI_LISTINGS[ROOT_A].folders = UI_LISTINGS[ROOT_A].folders.map((f) => {
  if (/CD001-/.test(f.name)) return { id: CHILD1, name: f.name, resourceKey: 'RK-CHILD1' };
  if (/CD002-/.test(f.name)) return { id: CHILD2, name: f.name, resourceKey: '' };
  return { id: f.id, name: f.name, resourceKey: '' };
}).map((f) => Object.assign({}, f, {
  t: 3, kind: 'folder', type: 'folder', isFolder: true, h: 'f-' + f.id, path: f.name, size: 0, ext: '',
  gdrive: { mode: 'folder', id: f.id, resourceKey: f.resourceKey || '' },
}));
UI_LISTINGS[CHILD1] = folderListing(CHILD1, 'TinhPlatinumCD001-Mot', [], [
  audioNode('trackCd001A000001', '01 Xua Di Huyen Thoai.flac', 1200),
  audioNode('trackCd001B000001', '02 Dat Phuong Nam.flac', 1300),
]);
UI_LISTINGS[CHILD2] = folderListing(CHILD2, 'TinhPlatinumCD002-Hai', [], [
  archiveNode(ZIP_ARCHIVE, 'bonus.zip'),
  audioNode('trackCd002A000001', '01 Mua Phi Truong.flac', 1400),
]);
UI_LISTINGS[ZIP_ARCHIVE] = {
  ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: ZIP_ARCHIVE, resourceKey: '',
  format: 'archive', title: 'bonus', total: 2, cacheKey: 'gdrive-' + ZIP_ARCHIVE,
  nodes: [audioNode('zipTrack00000001', '01 Zip Track.flac', 900), audioNode('zipTrack00000002', '02 Zip Track.flac', 950)],
};
UI_LISTINGS[ROOT_B] = folderListing(ROOT_B, 'Mixed Folder', [
  { id: CHILD_B, name: 'Sub Album', resourceKey: '', t: 3, kind: 'folder', type: 'folder', h: 'f-' + CHILD_B, path: 'Sub Album', size: 0, ext: '', gdrive: { mode: 'folder', id: CHILD_B, resourceKey: '' } },
], [
  audioNode('mixedTrack000001', '00 Mixed Track.flac', 1500),
  archiveNode('mixedArchive0001', 'mixed.zip'),
]);
UI_LISTINGS[CHILD_B] = folderListing(CHILD_B, 'Sub Album', [], [
  audioNode('subTrack00000001', '01 Sub Track.flac', 1100),
]);
UI_LISTINGS[ROOT_ERR] = folderListing(ROOT_ERR, 'Error Root', [
  { id: BAD_CHILD, name: 'Private Child', resourceKey: '', t: 3, kind: 'folder', type: 'folder', h: 'f-' + BAD_CHILD, path: 'Private Child', size: 0, ext: '', gdrive: { mode: 'folder', id: BAD_CHILD, resourceKey: '' } },
], []);
const childDiag = {
  source: 'gdrive', operation: 'gdlist', stage: 'list', code: 'quota', category: 'QUOTA_EXCEEDED', reasonKey: 'quota',
  reasonVi: 'Google Drive đã vượt quá hạn mức lượt tải cho tệp này.',
  reasonEn: 'Google Drive download quota exceeded for this file.',
  httpStatus: 200, method: 'GET',
  url: 'https://drive.google.com/embeddedfolderview?id=' + BAD_CHILD,
  finalUrl: 'https://drive.google.com/embeddedfolderview?id=' + BAD_CHILD,
  contentType: 'text/html; charset=utf-8', headers: { 'Content-Type': 'text/html; charset=utf-8' },
  body: '<html><body>Quota exceeded</body></html>', bodyBytes: 37, bodyTruncated: false,
  link: 'https://drive.google.com/drive/folders/' + BAD_CHILD,
};

function uiMockInit() {
  try { localStorage.clear(); } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 600000;
  window.__AMV_OTA_APPLY_DELAY_MS = 600000;
  window.__AMV_DC_ARCH_STALL_MS = 60000;
  window.fb2k = {
    invoke: (m, p) => window.__hostCall(m, p || {}),
    on: () => () => {},
    off: () => {},
  };
}

const vfs = new Map();
const gdlistCalls = [];
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(uiMockInit);
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

const delayMs = 0;
const gdlistGate = { delay: 80 };
await page.exposeFunction('__hostCall', async (method, params) => {
  params = params || {};
  const ok = (o) => Object.assign({ success: true }, o || {});
  if (method === 'playback.getState') return ok({ state: 'stopped' });
  if (method === 'playback.getCurrentTrack' || method === 'playback.getCurrentTrackIndex') return ok({ found: false });
  if (method === 'playback.getPosition') return ok({ position: 0, duration: 200 });
  if (method === 'playback.getVolume') return ok({ volume: 70 });
  if (method === 'playback.getOutputDevices') return ok({ devices: [], active: '' });
  if (method === 'titleformat.eval') return ok({ result: '' });
  if (method === 'lyrics.get') return ok({ available: false });
  if (method === 'queue.get') return ok({ items: [] });
  if (method === 'playlist.getAll') return ok({ playlists: [] });
  if (method === 'playlist.getTracks' || method === 'playlist.getItems') return ok({ tracks: [], total: 0 });
  if (method === 'playlist.getActive') return ok({ playlist: { guid: 'g1', name: 'Chill', trackCount: 0 }, guid: 'g1', name: 'Chill' });
  if (method === 'shell.openExternal') return ok({});
  if (method === 'file.getInfo') {
    const p = String(params.path || '');
    if (vfs.has(p)) {
      const c = String(vfs.get(p) || '');
      return ok({ exists: true, isFile: true, size: Buffer.byteLength(c), modified: Date.now() });
    }
    return ok({ exists: false, isFile: false, size: 0 });
  }
  if (method === 'file.exists') {
    const p = String(params.path || '');
    if (/python|curl/i.test(p)) return ok({ exists: true });
    return ok({ exists: vfs.has(p) });
  }
  if (method === 'file.read') {
    const p = String(params.path || '');
    if (vfs.has(p)) return ok({ content: String(vfs.get(p) || '') });
    return { success: false };
  }
  if (method === 'file.write') {
    vfs.set(String(params.path || ''), String(params.content || ''));
    return ok({});
  }
  if (method === 'file.delete') {
    vfs.delete(String(params.path || ''));
    try { vfs.delete(String(params.path || '') + '.tmp'); } catch (e) {}
    return ok({});
  }
  if (method === 'file.mkdir' || method === 'file.list') return ok({ files: [], directories: [] });
  if (method === 'shell.spawn') {
    const args = Array.isArray(params.args) ? params.args.map(String) : [];
    if (args.some((a) => /--version/.test(a))) return ok({ exitCode: 0, stdout: 'Python 3.12.0' });
    const cmdIdx = args.findIndex((a) => ['resolve_input', 'gdlist', 'gdprepare', 'gdget', 'list', 'tilist', 'get'].includes(a));
    const cmd = cmdIdx >= 0 ? args[cmdIdx] : '';
    if (cmd === 'resolve_input') {
      const input = args[cmdIdx + 1] || '';
      const outPath = args[cmdIdx + 2] || '';
      const fm = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(input) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(input);
      const fid = fm ? fm[1] : '';
      const res = {
        ok: true, kind: 'gdrive', norm: input, link: input, host: 'drive.google.com',
        gdriveType: 'folder', gdriveId: fid, resourceKey: '',
        note: (UI_LISTINGS[fid] && UI_LISTINGS[fid].title) || 'Google Drive',
      };
      if (outPath) vfs.set(outPath, JSON.stringify(res));
    } else if (cmd === 'gdlist') {
      const fid = args[cmdIdx + 1] || '';
      const typ = args[cmdIdx + 2] || '';
      const rk = args[cmdIdx + 3] || '';
      const outPath = args[cmdIdx + 4] || '';
      gdlistCalls.push({ fid, typ, rk });
      if (fid === BAD_CHILD) {
        if (outPath) vfs.set(outPath, JSON.stringify({ ok: false, code: 'quota', error: 'Google Drive tạm giới hạn lượt tải, thử lại sau', diag: childDiag }));
      } else {
        const listing = UI_LISTINGS[fid] || folderListing(fid, fid, [], []);
        if (listing.kind === 'gdrive' && listing.gdriveType === 'folder') listing.gdriveId = fid;
        if (outPath) vfs.set(outPath, JSON.stringify(listing));
      }
    } else if (cmd === 'gdget') {
      const outPath = args[cmdIdx + 4] || '';
      const statusPath = args[cmdIdx + 5] || '';
      if (statusPath) vfs.set(statusPath, JSON.stringify({ state: 'error', code: 'network', error: 'mock download stopped' }));
      if (outPath) vfs.set(outPath + '.part', 'x');
    } else if (cmd === 'gdprepare') {
      const statusPath = args[cmdIdx + 7] || '';
      if (statusPath) vfs.set(statusPath, JSON.stringify({ state: 'error', code: 'network', error: 'mock prepare stopped' }));
    }
    return ok({ exitCode: 0, stdout: 'Python 3.12.0' });
  }
  return ok({});
});

await page.goto(`http://127.0.0.1:${uiSrv.address().port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => !!(window.__amvLang && window.__amvDriveDetails && window.__amvDownloadManager), null, { timeout: 20000 });
await sleep(300);
await page.evaluate(() => { const seg = document.querySelector('#sideTabs .seg[data-tab="dc"]'); if (seg) seg.click(); });
await sleep(150);

async function waitForFn(fn, arg, timeout = 8000) {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch (e) { return false; }
}
async function submitDc(url) {
  await page.fill('#dcCode', url);
  await page.click('#dcSubmit');
}
async function folderRows() {
  return page.evaluate(() => [...document.querySelectorAll('#dcFolders .dcFolderRow')].map((r) => ({
    id: r.dataset.folderId || '',
    rk: r.dataset.folderRk || '',
    name: (r.querySelector('.tt') || {}).textContent || '',
    badge: (r.querySelector('.dcFolderBadge') || {}).textContent || '',
    hasIcon: !!(r.querySelector('.idx svg')),
  })));
}
async function crumbs() {
  return page.evaluate(() => [...document.querySelectorAll('#dcFolderCrumbs .dcFolderCrumb')].map((b) => ({
    text: b.textContent || '',
    cur: b.classList.contains('cur'),
    idx: b.dataset.folderIndex || '',
  })));
}
async function visibleSel(sel) {
  return page.evaluate((q) => {
    const el = document.querySelector(q);
    if (!el || el.hidden) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0;
  }, sel);
}
async function trackTitles() {
  return page.evaluate(() => [...document.querySelectorAll('#dcTracks .dcTrk .tt')].map((e) => e.textContent || ''));
}

// 3.1 Root folder-only listing (0 direct files)
console.log('\n[3.1 Folder-only root listing]');
await submitDc('https://drive.google.com/drive/folders/' + ROOT_A);
const rootLoaded = await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 10, null, 8000);
check(rootLoaded, 'root folder with 10 subfolders renders 10 folder rows');
let rows = await folderRows();
const namesWant = ['TinhPlatinumCD001-Mot', 'TinhPlatinumCD002-Hai', 'TinhPlatinumCD003-Ba', 'TinhPlatinumCD004-Bon', 'TinhPlatinumCD005-Nam', 'TinhPlatinumCD006-Sau', 'TinhPlatinumCD007-Bay', 'TinhPlatinumCD008-Tam', 'TinhPlatinumCD009-Chin', 'TinhPlatinumCD010-Muoi'];
check(JSON.stringify(rows.map((r) => r.name)) === JSON.stringify(namesWant), 'UI folder rows are natural sorted CD001..CD010', rows.map((r) => r.name));
check(rows.every((r) => r.hasIcon), 'every folder row renders a folder icon');
check(rows.find((r) => r.id === CHILD1) && rows.find((r) => r.id === CHILD1).rk === 'RK-CHILD1', 'folder row carries folder id + resourceKey for navigation', rows.find((r) => r.id === CHILD1));
check(await visibleSel('#dcFolderNav'), 'breadcrumb nav visible in folder browser');
check(JSON.stringify((await crumbs()).map((c) => c.text)) === JSON.stringify(['Trung Tâm TÌNH - Platinum']), 'root breadcrumb shows root folder title', await crumbs());
check(await page.evaluate(() => document.getElementById('dcFolderBack').disabled === true), 'Back button disabled at root');
check(await visibleSel('#dcFolderTools') && await visibleSel('#dcFolders'), 'folder search + folder list visible');
check((await page.evaluate(() => document.getElementById('dcFolderSearch').getAttribute('placeholder') || '')) === 'Tìm thư mục...', 'folder search placeholder is VI');
check(gdlistCalls.length === 1 && gdlistCalls[0].fid === ROOT_A && gdlistCalls[0].typ === 'folder', 'opening root folder invokes gdlist(root, folder) once', gdlistCalls);
check(!(await visibleSel('#dcTracks')), 'empty tracks section hidden for folder-only listing');

// 3.2 Search/filter
console.log('\n[3.2 Folder search filter]');
await page.fill('#dcFolderSearch', 'CD003');
await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 1, null, 3000);
rows = await folderRows();
check(rows.length === 1 && rows[0].name === 'TinhPlatinumCD003-Ba', 'folder search filters rows by name', rows);
check(await page.evaluate(() => document.getElementById('dcFolderSearchClear').classList.contains('show')), 'search clear button appears when filtering');
await page.fill('#dcFolderSearch', 'zzz-no-match');
await waitForFn(() => !!document.querySelector('#dcFolders .dcFolderEmpty'), null, 3000);
check((await page.evaluate(() => (document.querySelector('#dcFolders .dcFolderEmpty') || {}).textContent || '')) === 'Không tìm thấy thư mục phù hợp', 'folder search empty state localized');
await page.click('#dcFolderSearchClear');
await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 10, null, 3000);
check((await page.evaluate(() => document.getElementById('dcFolderSearch').value)) === '', 'clear search restores all folders');

// 3.3 Click into subfolder (on-demand load) + breadcrumb + Back + cache
console.log('\n[3.3 Subfolder navigation, breadcrumbs, cache]');
await page.click('#dcFolders .dcFolderRow[data-folder-id="' + CHILD1 + '"]');
const childLoaded = await waitForFn((n) => document.querySelectorAll('#dcTracks .dcTrk').length === 2 && n === 2, 2, 8000);
check(childLoaded, 'clicking subfolder loads its track list on demand');
check((await trackTitles()).join('|') === '01 Xua Di Huyen Thoai|02 Dat Phuong Nam', 'subfolder tracks rendered with names', await trackTitles());
check(!(await visibleSel('#dcFolders')), 'folder list hidden when subfolder has no subfolders');
const cr2 = await crumbs();
check(cr2.length === 2 && cr2[0].text === 'Trung Tâm TÌNH - Platinum' && cr2[1].text === 'TinhPlatinumCD001-Mot' && cr2[1].cur === true, 'breadcrumb shows root > subfolder', cr2);
check(await page.evaluate(() => document.getElementById('dcFolderBack').disabled === false), 'Back button enabled inside subfolder');
check(gdlistCalls.length === 2 && gdlistCalls[1].fid === CHILD1 && gdlistCalls[1].typ === 'folder' && gdlistCalls[1].rk === 'RK-CHILD1', 'child listing invoked gdlist(childId, folder, resourceKey)', gdlistCalls);
const childTitle = await page.evaluate(() => (document.getElementById('dcTitle') || {}).textContent || '');
check(childTitle === 'TinhPlatinumCD001-Mot', 'subfolder title shown in header', childTitle);

// Back -> root from memory (no extra gdlist call)
await page.click('#dcFolderBack');
await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 10, null, 4000);
check(gdlistCalls.length === 2, 'Back to root uses in-memory cache (no new gdlist call)', gdlistCalls);
rows = await folderRows();
const child1Row = rows.find((r) => r.id === CHILD1);
check(!!child1Row && /2/.test(child1Row.badge) && /mục/.test(child1Row.badge), 'visited child folder shows count badge from cache', child1Row);
check(JSON.stringify((await crumbs()).map((c) => c.text)) === JSON.stringify(['Trung Tâm TÌNH - Platinum']), 'Back restores single root breadcrumb', await crumbs());

// Re-enter cached child (instant, no gdlist)
await page.click('#dcFolders .dcFolderRow[data-folder-id="' + CHILD1 + '"]');
await waitForFn(() => document.querySelectorAll('#dcTracks .dcTrk').length === 2, null, 4000);
check(gdlistCalls.length === 2, 're-entering visited subfolder uses in-memory cache', gdlistCalls);
// Click root breadcrumb -> cached root
await page.click('#dcFolderCrumbs .dcFolderCrumb[data-folder-index="0"]');
await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 10, null, 4000);
check(gdlistCalls.length === 2, 'clicking root breadcrumb returns from cache', gdlistCalls);

// 3.4 Subfolder with archive + direct track; archive row opens existing archive flow
console.log('\n[3.4 Archive inside subfolder]');
await page.click('#dcFolders .dcFolderRow[data-folder-id="' + CHILD2 + '"]');
const child2Loaded = await waitForFn(() => document.querySelectorAll('#dcArchives .dcZipRow').length === 1 && document.querySelectorAll('#dcTracks .dcTrk').length === 1, null, 8000);
check(child2Loaded, 'subfolder with archive + direct track renders both sections');
check(gdlistCalls.length === 3 && gdlistCalls[2].fid === CHILD2, 'subfolder listing fetched once', gdlistCalls);
check(JSON.stringify((await crumbs()).map((c) => c.text)) === JSON.stringify(['Trung Tâm TÌNH - Platinum', 'TinhPlatinumCD002-Hai']), 'archive subfolder breadcrumb shows root > child', await crumbs());
await page.click('#dcArchives .dcZipRow[data-zip-id="' + ZIP_ARCHIVE + '"]');
const zipOpened = await waitForFn(() => document.querySelectorAll('#dcTracks .dcTrk').length === 2 && !document.querySelector('#dcArchives .dcZipRow'), null, 8000);
check(zipOpened, 'clicking archive row inside subfolder opens archive tracklist flow');
check((await trackTitles()).join('|') === '01 Zip Track|02 Zip Track', 'archive tracklist rendered in subfolder flow', await trackTitles());
check(gdlistCalls.length === 4 && gdlistCalls[3].fid === ZIP_ARCHIVE && gdlistCalls[3].typ === 'file', 'archive open lists archive file via gdlist(file)', gdlistCalls);
check(JSON.stringify((await crumbs()).map((c) => c.text)) === JSON.stringify(['Trung Tâm TÌNH - Platinum', 'TinhPlatinumCD002-Hai']), 'breadcrumb remains while browsing archive opened from subfolder', await crumbs());
// Click child breadcrumb -> cached subfolder listing
await page.click('#dcFolderCrumbs .dcFolderCrumb[data-folder-index="1"]');
const child2Again = await waitForFn(() => document.querySelectorAll('#dcArchives .dcZipRow').length === 1 && document.querySelectorAll('#dcTracks .dcTrk').length === 1, null, 4000);
check(child2Again && gdlistCalls.length === 4, 'breadcrumb back to subfolder uses cache after archive view', gdlistCalls);
// Back to root cached
await page.click('#dcFolderBack');
await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 10, null, 4000);
check(gdlistCalls.length === 4, 'Back from archive subfolder to root uses memory cache', gdlistCalls);

// 3.5 Mixed folder: subfolders + direct tracks + archives
console.log('\n[3.5 Mixed folder + tracks + archives]');
await submitDc('https://drive.google.com/drive/folders/' + ROOT_B);
const mixedLoaded = await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 1 && document.querySelectorAll('#dcTracks .dcTrk').length === 1 && document.querySelectorAll('#dcArchives .dcZipRow').length === 1, null, 8000);
check(mixedLoaded, 'mixed folder renders subfolder section + tracks + archives');
check(await visibleSel('#dcFolders') && await visibleSel('#dcArchives') && await visibleSel('#dcTracks'), 'mixed folder keeps all three sections visible');
const mixedText = await page.evaluate(() => ({
  title: (document.getElementById('dcTitle') || {}).textContent || '',
  sub: (document.getElementById('dcSub') || {}).textContent || '',
  foldersTop: document.getElementById('dcFolders').getBoundingClientRect().top,
  foldersBottom: document.getElementById('dcFolders').getBoundingClientRect().bottom,
  archTop: document.getElementById('dcArchives').getBoundingClientRect().top,
  archBottom: document.getElementById('dcArchives').getBoundingClientRect().bottom,
  tracksTop: document.getElementById('dcTracks').getBoundingClientRect().top,
  vw: innerWidth,
}));
check(mixedText.title === 'Mixed Folder', 'mixed folder title shown', mixedText.title);
check(/1 thư mục/.test(mixedText.sub) && /1 bài/.test(mixedText.sub), 'mixed folder subtitle includes folder + track counts', mixedText.sub);
check(mixedText.foldersBottom <= mixedText.archTop + 1 && mixedText.archBottom <= mixedText.tracksTop + 1, 'mixed folder sections are stacked cleanly without overlap', mixedText);
const mixedCallBase = gdlistCalls.length;
await page.click('#dcFolders .dcFolderRow[data-folder-id="' + CHILD_B + '"]');
const subOpened = await waitForFn(() => document.querySelectorAll('#dcTracks .dcTrk').length === 1 && (document.querySelector('#dcTracks .dcTrk .tt') || {}).textContent === '01 Sub Track', null, 8000);
check(subOpened, 'subfolder of mixed folder loads its album');
check((await crumbs()).map((c) => c.text).join(' > ') === 'Mixed Folder > Sub Album', 'mixed folder breadcrumb shows root > subfolder', await crumbs());
check(gdlistCalls.length === mixedCallBase + 1 && gdlistCalls[gdlistCalls.length - 1].fid === CHILD_B, 'mixed child listing fetched once', gdlistCalls);
await page.click('#dcFolderBack');
await waitForFn(() => document.querySelectorAll('#dcTracks .dcTrk').length === 1 && document.querySelectorAll('#dcFolders .dcFolderRow').length === 1, null, 4000);
check(gdlistCalls.length === mixedCallBase + 1, 'Back from mixed child to mixed root uses cache', gdlistCalls);

// 3.6 Folder error diagnostics + back from error
console.log('\n[3.6 Subfolder error diagnostics]');
const errCallBase = gdlistCalls.length;
await submitDc('https://drive.google.com/drive/folders/' + ROOT_ERR);
const errRoot = await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 1, null, 6000);
check(errRoot, 'error-root folder renders its subfolder row');
await page.click('#dcFolders .dcFolderRow[data-folder-id="' + BAD_CHILD + '"]');
const errShown = await waitForFn(() => {
  const b = document.querySelector('#dcMsg .dcDetailsBtn');
  return !!(b && b.getClientRects().length);
}, null, 8000);
check(errShown, 'subfolder listing failure shows Xem chi tiết diagnostics button (NB-111)');
const errMsg = await page.evaluate(() => (document.getElementById('dcMsg') || {}).textContent || '');
check(/tạm giới hạn/.test(errMsg), 'subfolder error message shown', errMsg);
const errBack = await visibleSel('#dcMsg .dcFolderMsgBack');
check(errBack, 'error view offers Back to parent folder');
await page.click('#dcMsg .dcFolderMsgBack');
const backFromErr = await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 1, null, 4000);
check(backFromErr, 'Back from subfolder error returns to cached parent folder');
const errCalls = gdlistCalls.slice(errCallBase);
check(errCalls.length === 2 && errCalls[0].fid === ROOT_ERR && errCalls[1].fid === BAD_CHILD, 'error root + bad child each called gdlist once, Back did not re-fetch parent', errCalls);

// 3.7 EN i18n live update in folder browser
console.log('\n[3.7 EN i18n in folder browser]');
await submitDc('https://drive.google.com/drive/folders/' + ROOT_A);
await waitForFn(() => document.querySelectorAll('#dcFolders .dcFolderRow').length === 10, null, 8000);
await page.click('#langSwitch [data-lang-opt="en"]');
await sleep(300);
check((await page.evaluate(() => document.getElementById('dcFolderSearch').getAttribute('placeholder') || '')) === 'Search folders...', 'folder search placeholder localizes to EN');
check((await page.evaluate(() => document.getElementById('dcFolderBack').getAttribute('title') || '')) === 'Back to parent folder', 'folder Back tooltip localizes to EN');
check((await page.evaluate(() => document.getElementById('dcFolderCrumbs').getAttribute('aria-label') || '')) === 'Folder path', 'folder breadcrumb aria label localizes to EN');
const enSub = await page.evaluate(() => (document.getElementById('dcSub') || {}).textContent || '');
check(/10 folders/.test(enSub), 'folder count subtitle localizes to EN', enSub);
await page.click('#langSwitch [data-lang-opt="vi"]');
await sleep(150);

check(pageErrors.length === 0, 'zero page errors', pageErrors);
check(consoleErrors.filter((e) => !/mock download stopped|Failed to load resource/.test(e)).length === 0, 'zero unexpected console errors', consoleErrors);

await browser.close();
uiSrv.close();
try { rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
if (fail) {
  console.log('Failures:\n - ' + failures.join('\n - '));
  process.exit(1);
}
