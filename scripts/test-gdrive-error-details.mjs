#!/usr/bin/env node
/**
 * NB-111: Google Drive failure diagnostics + "Xem chi tiết" modal.
 *
 * Covers:
 *  - embedded Python: localized quota page detection (HTTP 200/403), virus-scan
 *    confirm form (GET + POST), cookies across confirm, confirm loop failure,
 *    login/permission/not-found/HTML/network/SSL diagnostics, 64KB body cap,
 *    header redaction, gdlist/gdprepare/gdget status diagnostics
 *  - built index.html static contracts
 *  - Playwright UI: Downcode message error, archive progress card error, track
 *    row error, Download Manager error row, sandboxed iframe srcdoc/raw/headers
 *    tabs, external browser action, close behaviours, viewport fit, VI/EN i18n
 */
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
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
const check = (c, m, detail) => {
  if (c) { pass++; console.log('PASS', m); }
  else {
    fail++;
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
console.log('\n[1. Static build contracts]');
const builtA = readFileSync(OUT_A);
const builtB = readFileSync(OUT_B);
check(builtA.equals(builtB), 'both built index.html outputs are byte-identical');
for (const s of [
  'id="dcDetailModal"',
  'id="dcDetailBackdrop"',
  'id="dcDetailFrame"',
  'sandbox=""',
  'id="dcDetailRaw"',
  'id="dcDetailHeaders"',
  'id="dcDetailOpenBrowser"',
  'id="dcDetailNote"',
  'data-dc-detail-tab="frame"',
  'data-dc-detail-tab="raw"',
  'data-dc-detail-tab="headers"',
  'window.__amvDriveDetails =',
  'function dcOpenDetails',
  'function dcNormalizeDiag',
  'function dcDetailFrameHtml',
  'function dcMakeDetailsBtn',
  'function dcSetItemDiag',
  'dlMgrMarkDcError',
  'isDriveFailure',
  "act === 'details'",
  'GD_DIAG_BODY_MAX = 65536',
  'def _gd_confirm_request',
  'def _gd_make_diag',
  'def _gd_network_error',
  'def _gd_detect_kind',
  'dc.reason.quota',
  'dc.detailsBtn',
  'dlmgr.details',
]) {
  check(html.includes(s), 'built html contains: ' + s);
}
const i18nSrc = readFileSync(join(SRC, 'core/i18n.view.js'), 'utf8');
for (const key of ['dc.detailsBtn', 'dc.detailTitle', 'dc.detailOpenBrowser', 'dc.detailTabFrame', 'dc.detailTabRaw', 'dc.detailTabHeaders', 'dc.detailBlankHtml', 'dc.reason.quota', 'dc.reason.login', 'dc.reason.virus_confirm_failed', 'dlmgr.details']) {
  const n = (i18nSrc.match(new RegExp("'" + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'", 'g')) || []).length;
  check(n >= 2, 'i18n has vi + en key: ' + key, n);
}
const css = readFileSync(join(SRC, 'features/downcode/downcode.css'), 'utf8');
check(css.includes('.dcDetailModal') && css.includes('.dcDetailsBtn') && css.includes('.dcRowDetailsBtn'), 'css defines modal/button styles');
check(/\.dcDetailFrame\s*\{[^}]*border:\s*0/.test(css), 'iframe styles remove border');

// ---------------- 2. Python diagnostics tests ----------------
console.log('\n[2. Embedded Python Google Drive diagnostics]');
const tmpRoot = mkdirSync ? join(os.tmpdir(), 'nb111-gdrive-' + process.pid + '-' + Date.now()) : '';
mkdirSync(tmpRoot, { recursive: true });
const embeddedPy = join(tmpRoot, 'dc_embedded.py');
writeFileSync(embeddedPy, extractDowncodePython(html), 'utf8');

const quotaHtml = '<!DOCTYPE html><html><head><title>Google Drive – Đã vượt quá hạn mức cho phép</title></head><body><div class="uc-main"><p class="uc-error-caption">Rất tiếc, hiện tại bạn không thể xem hoặc tải tệp này xuống.</p><p class="uc-error-subcaption">Gần đây, có quá nhiều người dùng đã xem hoặc tải tệp này xuống. Vui lòng truy cập lại tệp này sau.</p></div></body></html>';
const quotaEnHtml = '<!DOCTYPE html><html><head><title>Google Drive - Quota exceeded</title></head><body><p>Too many users have viewed or downloaded this file recently.</p></body></html>';
const virusHtml = (action, method) => '<!DOCTYPE html><html><head><title>Google Drive – Cảnh báo quét vi rút</title></head><body><form id="download-form" action="' + action + '" method="' + method + '">'
  + '<input type="submit" value="Vẫn tải xuống"><input type="hidden" name="id" value="virusFile000001"><input type="hidden" name="export" value="download">'
  + '<input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="uuid-1234"><input type="hidden" name="at" value="at-token"></form></body></html>';

const folderPageHtml = (title, entries) => '<!DOCTYPE html><html><head><title>' + title + '</title></head><body><div class="flip-contents flip-list-view">'
  + entries.map((e) => '<div class="flip-entry" id="entry-' + e.id + '"><a href="https://drive.google.com/file/d/' + e.id + '/view">open</a><div class="flip-entry-title">' + e.name + '</div></div>').join('')
  + '</div></body></html>';
const fileTitlePageHtml = (title) => '<!DOCTYPE html><html><head><title>' + title + '</title></head><body class="flip-embedded"><div id="flip-contents" class="flip-contents flip-list-view">'
  + '<script>var fragmentHandler = function() { var contentsEl = document.getElementById("flip-contents"); };</script><div class="flip-entries"></div></div></body></html>';
const serverEvents = [];
let serverBase = '';
const gdSrv = createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const id = u.searchParams.get('id') || '';
  let body = Buffer.alloc(0);
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    body = Buffer.concat(chunks);
    const bodyText = body.toString('utf8');
    const send = (status, headers, data) => {
      res.writeHead(status, headers || {});
      res.end(data == null ? '' : data);
    };
    if (u.pathname === '/embeddedfolderview') {
      const htmlHead = { 'Content-Type': 'text/html; charset=utf-8' };
      if (id === 'gdFolderListing001') {
        send(200, htmlHead, folderPageHtml('Fixture Folder', [
          { id: 'okAudioFixture001', name: 'Fixture Audio.flac' },
          { id: 'fileRarFixture01', name: 'Linn Records - The Super Audio Collection Volume 5 (2011) [24-96].rar' },
          { id: 'ignoredText000001', name: 'notes.txt' },
        ]));
        return;
      }
      if (id === 'gdEmptyFolder00001') { send(200, htmlHead, folderPageHtml('Empty Folder', [])); return; }
      if (id === 'fileRarFixture01') { send(200, htmlHead, fileTitlePageHtml('Linn Records - The Super Audio Collection Volume 5 (2011) [24-96].rar')); return; }
      if (id === 'okAudioFixture001') { send(200, htmlHead, fileTitlePageHtml('Fixture Audio.flac')); return; }
      if (id === 'folderPerm0000001') { send(403, htmlHead, '<html><body>You need access. Request access</body></html>'); return; }
      if (id === 'folderNotFnd000001') { send(404, htmlHead, '<html><body>File not found</body></html>'); return; }
      if (id === 'folderQuota0000001') { send(200, htmlHead, quotaEnHtml); return; }
      if (id === 'folderLogin0000001') { send(200, htmlHead, '<html><body>Bạn cần đăng nhập để tiếp tục</body></html>'); return; }
      if (id === 'folderVirus000001') { send(200, htmlHead, virusHtml('https://drive.usercontent.google.com/download', 'get')); return; }
      send(404, htmlHead, '<html><body>File not found</body></html>');
      return;
    }
    if (u.pathname === '/download') {
      if (id === 'fileRarFixture01' || id === 'okAudioFixture001') {
        const isRar = id === 'fileRarFixture01';
        const filename = isRar ? 'Linn Records - The Super Audio Collection Volume 5 (2011) [24-96].rar' : 'Fixture Audio.flac';
        const ctype = isRar ? 'application/x-rar-compressed' : 'audio/flac';
        const size = isRar ? 1260000000 : 42000000;
        if (req.method === 'HEAD') {
          send(200, { 'Content-Type': ctype, 'Content-Disposition': 'attachment; filename="' + filename + '"', 'Content-Length': String(size), 'Accept-Ranges': 'bytes' }, '');
        } else {
          const data = isRar ? Buffer.from('RARDATA') : Buffer.from('FLACDATA');
          send(200, { 'Content-Type': ctype, 'Content-Disposition': 'attachment; filename="' + filename + '"', 'Content-Length': String(data.length), 'Accept-Ranges': 'bytes' }, data);
        }
        return;
      }
      if (id === 'confirm' || id === 'confirm-post' || id === 'confirm-loop') {
        const cookie = String(req.headers.cookie || '');
        if (id === 'confirm-loop') {
          send(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'download_warning=secret-loop; Path=/' }, virusHtml(serverBase + '/download?id=confirm-loop', 'get'));
          return;
        }
        const okCookie = cookie.includes('download_warning=secret-cookie');
        const okQuery = u.searchParams.get('confirm') === 't' && u.searchParams.get('uuid') === 'uuid-1234' && u.searchParams.get('at') === 'at-token';
        const okPost = bodyText.includes('confirm=t') && bodyText.includes('uuid=uuid-1234') && bodyText.includes('at=at-token');
        serverEvents.push({
          kind: id, method: req.method, cookie, query: Object.fromEntries(u.searchParams.entries()), body: bodyText,
          ok: id === 'confirm-post' ? (okCookie && req.method === 'POST' && okPost) : (okCookie && req.method === 'GET' && okQuery),
        });
        if (id === 'confirm-post') {
          if (okCookie && req.method === 'POST' && okPost) {
            send(200, { 'Content-Type': 'audio/flac', 'Content-Disposition': 'attachment; filename="Post Song.flac"', 'Content-Length': '8' }, Buffer.from('POSTDATA'));
          } else {
            send(403, { 'Content-Type': 'text/html' }, '<html><body>missing cookie or post data</body></html>');
          }
          return;
        }
        if (okCookie && req.method === 'GET' && okQuery) {
          send(200, { 'Content-Type': 'audio/flac', 'Content-Disposition': 'attachment; filename="Virus Song.flac"', 'Content-Length': '8' }, Buffer.from('FLACDATA'));
        } else {
          send(403, { 'Content-Type': 'text/html' }, '<html><body>missing cookie or query</body></html>');
        }
        return;
      }
      if (id === 'quotaVi' || id === 'quota403') {
        send(id === 'quota403' ? 403 : 200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(Buffer.byteLength(quotaHtml)),
          'Set-Cookie': 'NID=secret-cookie-value; Path=/; HttpOnly',
          'X-Secret-Token': 'should-not-leak',
          'Cache-Control': 'private, max-age=0',
        }, quotaHtml);
        return;
      }
      if (id === 'quotaEn') { send(200, { 'Content-Type': 'text/html; charset=utf-8' }, quotaEnHtml); return; }
      if (id === 'login') { send(200, { 'Content-Type': 'text/html; charset=utf-8' }, '<html><head><title>Đăng nhập</title></head><body>Bạn cần đăng nhập để tiếp tục</body></html>'); return; }
      if (id === 'perm') { send(403, { 'Content-Type': 'text/html; charset=utf-8' }, '<html><body>You need access. Request access</body></html>'); return; }
      if (id === 'notfound') { send(404, { 'Content-Type': 'text/html; charset=utf-8' }, '<html><body>File not found</body></html>'); return; }
      if (id === 'html') { send(200, { 'Content-Type': 'text/html; charset=utf-8' }, '<html><body><h1>Hello arbitrary page</h1></body></html>'); return; }
      if (id === 'big') { send(200, { 'Content-Type': 'text/html; charset=utf-8' }, '<html><body>' + 'A'.repeat(90000) + '</body></html>'); return; }
      if (id === 'virus') {
        send(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'download_warning=secret-cookie; Path=/; HttpOnly' }, virusHtml(serverBase + '/download?id=confirm', 'get'));
        return;
      }
      if (id === 'virusPost') {
        send(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'download_warning=secret-cookie; Path=/' }, virusHtml(serverBase + '/download?id=confirm-post', 'post'));
        return;
      }
      if (id === 'virusLoop') {
        send(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'download_warning=secret-loop; Path=/' }, virusHtml(serverBase + '/download?id=confirm-loop', 'get'));
        return;
      }
      if (id === 'ok') {
        send(200, { 'Content-Type': 'audio/flac', 'Content-Length': '8' }, Buffer.from('FLACDATA'));
        return;
      }
      send(404, { 'Content-Type': 'text/html' }, '<html><body>File not found</body></html>');
      return;
    }
    send(404, { 'Content-Type': 'text/plain' }, 'not found');
  });
});
await new Promise((resolve) => gdSrv.listen(0, '127.0.0.1', resolve));
serverBase = `http://127.0.0.1:${gdSrv.address().port}`;

const cacheRoot = join(tmpRoot, 'cache');
mkdirSync(cacheRoot, { recursive: true });
const workDir = join(tmpRoot, 'work');
mkdirSync(workDir, { recursive: true });
const wrapperPy = join(tmpRoot, 'wrapper.py');
writeFileSync(wrapperPy, `
import sys, os, json, importlib.util, tempfile, urllib.parse
script_path = sys.argv[1]
base = sys.argv[2]
work = sys.argv[3]
spec = importlib.util.spec_from_file_location('dc_emb', script_path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
def dl_url(fid, rk=''):
    key = 'quotaVi' if str(fid).startswith('badQuota') else str(fid)
    q = [('id', key), ('export', 'download'), ('confirm', 't')]
    if rk:
        q.append(('resourcekey', rk))
    return base + '/download?' + urllib.parse.urlencode(q)
mod._gd_download_url = dl_url
mod.GD_EMBEDDED_BASE = base + '/embeddedfolderview'
_orig_gd_title = mod._gd_title
def _gd_title(fid, rk=''):
    if str(fid).startswith('badQuota'):
        return ('Fixture Song.flac', None)
    return _orig_gd_title(fid, rk)
mod._gd_title = _gd_title
res = {}
for name, fid in [('quotaVi','quotaVi'), ('quota403','quota403'), ('quotaEn','quotaEn'), ('login','login'), ('perm','perm'), ('notfound','notfound'), ('html','html'), ('big','big'), ('virusLoop','virusLoop')]:
    reader, err = mod._gd_open(fid, '', timeout=5, operation='gdlist', stage='probe')
    if reader is not None:
        try: reader.close()
        except Exception: pass
    res[name] = {'err': err, 'reader': bool(reader)}
reader, err = mod._gd_open('virus', '', timeout=5, operation='gdprepare', stage='download', link='https://drive.google.com/file/d/virusFile000001/view')
data = None
if reader is not None:
    data = reader.read()
    reader.close()
res['virus'] = {'err': err, 'data': data.decode('utf-8', 'replace') if isinstance(data, bytes) else str(data)}
reader, err = mod._gd_open('virusPost', '', timeout=5, operation='gdprepare', stage='download')
data = None
if reader is not None:
    data = reader.read()
    reader.close()
res['virusPost'] = {'err': err, 'data': data.decode('utf-8', 'replace') if isinstance(data, bytes) else str(data)}
# network + ssl diagnostics
res['network'] = {'err': mod._gd_network_error(OSError('Connection refused'), 'https://drive.usercontent.google.com/download?id=x')}
res['ssl'] = {'err': mod._gd_network_error(Exception('CERTIFICATE_VERIFY_FAILED: unable to get local issuer certificate'), 'https://drive.usercontent.google.com/download?id=x')}
res['accounts'] = {'err': mod._gd_error_from(200, '<html><body>Sign in</body></html>', 'https://accounts.google.com/ServiceLogin?continue=x', True, req_url='https://drive.google.com/uc?id=x', operation='gdlist', stage='probe')}
rel_html = '<html><body><form action="/login"><input type="hidden" name="x" value="1"></form><form id="download-form" action="//drive.usercontent.google.com/download" method="post"><input type="hidden" name="id" value="fid1234567890"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="u-1"></form></body></html>'
rel_req = mod._gd_confirm_request(rel_html, 'https://drive.usercontent.google.com/download?id=x')
if isinstance(rel_req, dict) and isinstance(rel_req.get('data'), bytes):
    rel_req['data'] = rel_req['data'].decode('utf-8', 'replace')
res['confirmRelative'] = {'req': rel_req}
# cmd_gdlist file-path failure via probe/local URL
res['gdlist'] = {'out': mod.cmd_gdlist('badQuotaFile01', 'file', '')}
# embeddedfolderview listing / folder->file fallback / URL classification
et, ee = mod._gd_embedded_text('gdFolderListing001')
res['embeddedFolder'] = {'text': et, 'err': ee}
res['gdlistFolder'] = {'out': mod.cmd_gdlist('gdFolderListing001', 'folder', '')}
res['titleRar'] = {'out': mod._gd_title('fileRarFixture01')}
res['gdlistFileRar'] = {'out': mod.cmd_gdlist('fileRarFixture01', 'file', '')}
res['gdlistFolderFallbackRar'] = {'out': mod.cmd_gdlist('fileRarFixture01', 'folder', '')}
res['gdlistFolderFallbackAudio'] = {'out': mod.cmd_gdlist('okAudioFixture001', 'folder', '')}
res['gdlistFolderEmpty'] = {'out': mod.cmd_gdlist('gdEmptyFolder00001', 'folder', '')}
res['gdlistFolderPerm'] = {'out': mod.cmd_gdlist('folderPerm0000001', 'folder', '')}
res['gdlistFolderNotFound'] = {'out': mod.cmd_gdlist('folderNotFnd000001', 'folder', '')}
res['gdlistFolderQuota'] = {'out': mod.cmd_gdlist('folderQuota0000001', 'folder', '')}
res['gdlistFolderVirus'] = {'out': mod.cmd_gdlist('folderVirus000001', 'folder', '')}
res['resolveOpen'] = {'out': mod.cmd_resolve_input('https://drive.google.com/open?id=1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo')}
res['resolveUc'] = {'out': mod.cmd_resolve_input('https://drive.google.com/uc?id=1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo')}
res['resolveFileD'] = {'out': mod.cmd_resolve_input('https://drive.google.com/file/d/1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo/view')}
res['resolveShortlike'] = {'out': mod._gd_parse_link('https://drive.google.com/file/d/1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo/view')}
# cmd_gdprepare failure with status file
archive = os.path.join(work, 'archive.zip')
extract = os.path.join(work, 'extracted')
st_prep = os.path.join(work, 'prep.status')
out_prep = mod.cmd_gdprepare('badQuotaFile01', '-', archive, extract, 'zip', '1000', st_prep, '')
st_prep_data = {}
if os.path.isfile(st_prep):
    try: st_prep_data = json.loads(open(st_prep, 'r', encoding='utf-8').read())
    except Exception: st_prep_data = {}
res['prepare'] = {'out': out_prep, 'status': st_prep_data}
# gdget file failure + status diag
out_file = os.path.join(work, 'track.flac')
st_file = os.path.join(work, 'file.status')
out_get = mod._gd_get_file('badQuotaFile01', '-', out_file, st_file, '0')
st_file_data = {}
if os.path.isfile(st_file):
    try: st_file_data = json.loads(open(st_file, 'r', encoding='utf-8').read())
    except Exception: st_file_data = {}
res['gdgetFile'] = {'out': out_get, 'status': st_file_data}
# gdget zip failure + status diag
out_zip = os.path.join(work, 'ziptrack.flac')
st_zip = os.path.join(work, 'zip.status')
out_get_zip = mod._gd_get_zip('badQuotaFile01', '-', '0', '0', '0', '0', '0', '0', out_zip, st_zip)
st_zip_data = {}
if os.path.isfile(st_zip):
    try: st_zip_data = json.loads(open(st_zip, 'r', encoding='utf-8').read())
    except Exception: st_zip_data = {}
res['gdgetZip'] = {'out': out_get_zip, 'status': st_zip_data}
print(json.dumps(res))
`, 'utf8');

const pyRes = await runFile(PY_BIN, ['-S', wrapperPy, embeddedPy, serverBase, workDir], {
  env: Object.assign({}, process.env, { AMV_DC_CACHE: cacheRoot }),
}, 90000);
const py = parseJsonOut(pyRes);
check(!!py, 'Python wrapper produced JSON', pyRes.stderr || pyRes.stdout);
gdSrv.close();

if (py) {
  const dQuota = py.quotaVi.err && py.quotaVi.err.diag;
  check(py.quotaVi.err && py.quotaVi.err.code === 'quota', 'quota (localized VI 200 page) maps to code quota', py.quotaVi);
  check(!!dQuota && dQuota.category === 'QUOTA_EXCEEDED' && dQuota.reasonKey === 'quota' && dQuota.httpStatus === 200, 'quota diag category/reason/httpStatus', dQuota && { category: dQuota.category, reasonKey: dQuota.reasonKey, httpStatus: dQuota.httpStatus });
  check(!!dQuota && dQuota.contentType.includes('text/html') && dQuota.url.includes('/download?id=quotaVi') && dQuota.body.includes('vượt quá hạn mức'), 'quota diag has content-type, URL and raw Vietnamese HTML body', dQuota && { contentType: dQuota.contentType, url: dQuota.url, bodyHead: String(dQuota.body || '').slice(0, 80) });
  check(!!dQuota && dQuota.reasonVi.includes('hạn mức') && dQuota.reasonEn.toLowerCase().includes('quota'), 'quota diag has VI + EN reason text', dQuota && { vi: dQuota.reasonVi, en: dQuota.reasonEn });
  check(!!dQuota && !!dQuota.headers && !Object.keys(dQuota.headers).some((k) => /cookie|authorization|secret/i.test(k)), 'safe headers exclude Set-Cookie/X-Secret', dQuota && Object.keys(dQuota.headers || {}));
  check(!!dQuota && !JSON.stringify(dQuota).includes('secret-cookie-value') && !JSON.stringify(dQuota).includes('should-not-leak'), 'diag JSON never leaks cookie/secret header values', dQuota && JSON.stringify(dQuota).slice(0, 200));
  check(!!dQuota && dQuota.headers['Content-Type'] === 'text/html; charset=utf-8' && dQuota.headers['Cache-Control'] === 'private, max-age=0', 'safe response headers captured', dQuota && dQuota.headers);
  const d403 = py.quota403.err && py.quota403.err.diag;
  check(py.quota403.err && py.quota403.err.code === 'quota' && d403 && d403.category === 'QUOTA_EXCEEDED' && d403.httpStatus === 403, 'HTTP 403 localized quota page is quota, not permission', d403 && { code: py.quota403.err.code, cat: d403.category, st: d403.httpStatus });
  const dEn = py.quotaEn.err && py.quotaEn.err.diag;
  check(!!dEn && dEn.category === 'QUOTA_EXCEEDED' && dEn.reasonKey === 'quota', 'English quota page still detected', dEn);
  const dLogin = py.login.err && py.login.err.diag;
  check(!!dLogin && dLogin.category === 'LOGIN_REQUIRED' && dLogin.reasonKey === 'login', 'login page detected as LOGIN_REQUIRED', dLogin && { cat: dLogin.category, key: dLogin.reasonKey });
  const dAcc = py.accounts.err && py.accounts.err.diag;
  check(!!dAcc && dAcc.category === 'LOGIN_REQUIRED' && dAcc.finalUrl.startsWith('https://accounts.google.com/'), 'redirect/final URL accounts.google.com => LOGIN_REQUIRED', dAcc && { cat: dAcc.category, finalUrl: dAcc.finalUrl });
  const relReq = py.confirmRelative && py.confirmRelative.req;
  check(!!relReq && relReq.url === 'https://drive.usercontent.google.com/download' && relReq.method === 'POST' && String(relReq.data || '').includes('confirm=t') && !String(relReq.data || '').includes('x=1'), 'confirm parser picks the download form, resolves // action and preserves POST fields only', relReq);
  const dPerm = py.perm.err && py.perm.err.diag;
  check(!!dPerm && dPerm.category === 'PERMISSION_DENIED' && dPerm.reasonKey === 'permission' && dPerm.httpStatus === 403, 'permission page => PERMISSION_DENIED', dPerm);
  const d404 = py.notfound.err && py.notfound.err.diag;
  check(py.notfound.err && py.notfound.err.code === 'not_found' && d404 && d404.category === 'NOT_FOUND' && d404.httpStatus === 404, '404 => NOT_FOUND with status', d404);
  const dHtml = py.html.err && py.html.err.diag;
  check(py.html.err && py.html.err.code === 'html' && dHtml && dHtml.category === 'HTML_RESPONSE' && dHtml.reasonKey === 'html' && dHtml.body.includes('Hello arbitrary page'), 'HTML-instead-of-binary => HTML_RESPONSE with body', dHtml && { cat: dHtml.category, body: String(dHtml.body).slice(0, 80) });
  const dBig = py.big.err && py.big.err.diag;
  check(!!dBig && dBig.body.length <= 65536 && dBig.bodyTruncated === true && dBig.bodyBytes > 65536, 'response body capped at 65536 with truncated flag', dBig && { len: dBig.body.length, bytes: dBig.bodyBytes, trunc: dBig.bodyTruncated });
  check(py.virus.err === null && py.virus.data === 'FLACDATA', 'virus-scan GET confirm form follows with cookie + hidden inputs', py.virus);
  check(py.virusPost.err === null && py.virusPost.data === 'POSTDATA', 'virus-scan POST confirm form submits method=post fields', py.virusPost);
  const evGet = serverEvents.find((e) => e.kind === 'confirm');
  const evPost = serverEvents.find((e) => e.kind === 'confirm-post');
  check(!!evGet && evGet.ok && evGet.query.confirm === 't' && evGet.query.uuid === 'uuid-1234' && evGet.query.at === 'at-token', 'confirm GET server saw download_warning cookie + hidden params', evGet);
  check(!!evPost && evPost.ok && evPost.method === 'POST' && evPost.body.includes('uuid=uuid-1234'), 'confirm POST server saw cookie + POST body', evPost);
  const dLoop = py.virusLoop.err && py.virusLoop.err.diag;
  check(py.virusLoop.err && py.virusLoop.err.code === 'html' && dLoop && dLoop.category === 'VIRUS_SCAN_CONFIRM_FAILED' && dLoop.reasonKey === 'virus_confirm_failed' && dLoop.body.includes('download-form'), 'virus-scan confirm loop => VIRUS_SCAN_CONFIRM_FAILED with page body', dLoop && { code: py.virusLoop.err.code, cat: dLoop.category, key: dLoop.reasonKey });
  const dNet = py.network.err && py.network.err.diag;
  check(py.network.err && py.network.err.code === 'network' && dNet && dNet.category === 'NETWORK_ERROR' && dNet.httpStatus === 0 && dNet.reasonKey === 'network', 'network failure => NETWORK_ERROR, status 0', dNet);
  const dSsl = py.ssl.err && py.ssl.err.diag;
  check(!!dSsl && dSsl.category === 'SSL_CERT_ERROR' && dSsl.reasonKey === 'ssl_cert', 'SSL certificate failure => SSL_CERT_ERROR', dSsl);
  const gdListErr = py.gdlist.out;
  check(!!gdListErr && gdListErr.ok === false && gdListErr.diag && gdListErr.diag.category === 'QUOTA_EXCEEDED' && gdListErr.diag.link.includes('drive.google.com/file/d/'), 'cmd_gdlist failure includes diag + Drive link', gdListErr);
  const prepErr = py.prepare.out;
  check(!!prepErr && prepErr.ok === false && prepErr.diag && prepErr.diag.category === 'QUOTA_EXCEEDED' && prepErr.diag.operation === 'gdprepare', 'cmd_gdprepare failure returns diag', prepErr);
  check(py.prepare.status && py.prepare.status.state === 'error' && py.prepare.status.diag && py.prepare.status.diag.category === 'QUOTA_EXCEEDED', 'gdprepare status file persists diag before cleanup', py.prepare.status);
  check(!!py.gdgetFile.out && py.gdgetFile.out.ok === false && py.gdgetFile.out.diag && py.gdgetFile.out.diag.category === 'QUOTA_EXCEEDED' && py.gdgetFile.status.diag && py.gdgetFile.status.diag.category === 'QUOTA_EXCEEDED', 'gdget file failure persists diag in result + status file', { out: py.gdgetFile.out, status: py.gdgetFile.status });
  check(!!py.gdgetZip.out && py.gdgetZip.out.ok === false && py.gdgetZip.out.diag && py.gdgetZip.out.diag.category === 'QUOTA_EXCEEDED' && py.gdgetZip.status.diag && py.gdgetZip.status.diag.category === 'QUOTA_EXCEEDED', 'gdget zip failure persists diag in result + status file', { out: py.gdgetZip.out, status: py.gdgetZip.status });

  // embeddedfolderview normal 200 pages + folder->file fallback + URL classification
  const emb = py.embeddedFolder || {};
  check(!!emb.text && emb.err === null && emb.text.includes('flip-entry') && emb.text.includes('Fixture Audio.flac'), '_gd_embedded_text returns normal HTTP 200 folder listing page as text', { err: emb.err, len: String(emb.text || '').length });
  const gdFolder = py.gdlistFolder && py.gdlistFolder.out;
  check(!!gdFolder && gdFolder.ok === true && gdFolder.gdriveType === 'folder' && gdFolder.format === 'folder' && Array.isArray(gdFolder.nodes) && gdFolder.nodes.some((n) => /Fixture Audio\.flac$/.test(n.name || '')) && !gdFolder.nodes.some((n) => /notes\.txt$/.test(n.name || '')), 'gdlist folder on normal embedded page succeeds and lists supported entries', gdFolder);
  const titleRar = py.titleRar && py.titleRar.out;
  check(Array.isArray(titleRar) && titleRar[1] === null && /The Super Audio Collection Volume 5.*\.rar$/.test(String(titleRar[0] || '')), '_gd_title on 200 file title page keeps the .rar title', titleRar);
  const gdRar = py.gdlistFileRar && py.gdlistFileRar.out;
  check(!!gdRar && gdRar.ok === true && gdRar.pending === true && gdRar.gdriveType === 'file' && gdRar.archiveExt === 'rar' && /super audio collection volume 5/i.test(String(gdRar.title || '')) && String(gdRar.archivePath || '').endsWith('/archive.rar') && Number(gdRar.archiveSize) === 1260000000, 'gdlist file mode on 200 .rar embedded page returns pending archive with .rar title', gdRar);
  const gdFallbackRar = py.gdlistFolderFallbackRar && py.gdlistFolderFallbackRar.out;
  check(!!gdFallbackRar && gdFallbackRar.ok === true && gdFallbackRar.pending === true && gdFallbackRar.gdriveType === 'file' && gdFallbackRar.archiveExt === 'rar' && gdFallbackRar.cacheKey === 'gdrive-fileRarFixture01' && /super audio collection volume 5/i.test(String(gdFallbackRar.title || '')), 'cmd_gdlist(folder) falls back to file for 200 non-folder .rar page', gdFallbackRar);
  const gdFallbackAudio = py.gdlistFolderFallbackAudio && py.gdlistFolderFallbackAudio.out;
  check(!!gdFallbackAudio && gdFallbackAudio.ok === true && gdFallbackAudio.gdriveType === 'file' && gdFallbackAudio.format === 'file' && gdFallbackAudio.cacheKey === 'gdrive-okAudioFixture001' && (gdFallbackAudio.nodes || []).some((n) => n.name === 'Fixture Audio.flac'), 'cmd_gdlist(folder) falls back to file for 200 non-folder audio page', gdFallbackAudio);
  const gdEmpty = py.gdlistFolderEmpty && py.gdlistFolderEmpty.out;
  check(!!gdEmpty && gdEmpty.ok === true && gdEmpty.gdriveType === 'folder' && gdEmpty.format === 'folder' && Array.isArray(gdEmpty.nodes) && gdEmpty.nodes.length === 0 && gdEmpty.cacheKey === 'gdrive-folder-gdEmptyFolder00001', 'genuinely empty folder keeps empty folder result when file probe fails', gdEmpty);
  const gdPerm = py.gdlistFolderPerm && py.gdlistFolderPerm.out;
  check(!!gdPerm && gdPerm.ok === false && gdPerm.diag && gdPerm.diag.category === 'PERMISSION_DENIED' && gdPerm.diag.httpStatus === 403 && gdPerm.diag.body && gdPerm.diag.headers, 'permission error on folder is reported with full diag, not file fallback', gdPerm);
  const gdNotFound = py.gdlistFolderNotFound && py.gdlistFolderNotFound.out;
  check(!!gdNotFound && gdNotFound.ok === false && gdNotFound.diag && gdNotFound.diag.category === 'NOT_FOUND' && gdNotFound.diag.httpStatus === 404, 'not-found error on folder is reported, not file fallback', gdNotFound);
  const gdQuota = py.gdlistFolderQuota && py.gdlistFolderQuota.out;
  check(!!gdQuota && gdQuota.ok === false && gdQuota.diag && gdQuota.diag.category === 'QUOTA_EXCEEDED' && gdQuota.diag.httpStatus === 200, 'quota page on folder is reported with diag, not file fallback', gdQuota);
  const gdVirus = py.gdlistFolderVirus && py.gdlistFolderVirus.out;
  check(!!gdVirus && gdVirus.ok === false && gdVirus.diag && gdVirus.diag.category === 'VIRUS_SCAN_CONFIRM' && gdVirus.diag.reasonKey === 'virus_scan' && gdVirus.diag.body.includes('download-form') && gdVirus.diag.httpStatus === 200, 'virus-scan warning page becomes a diag error from embedded text', gdVirus);
  const rOpen = py.resolveOpen && py.resolveOpen.out;
  const rUc = py.resolveUc && py.resolveUc.out;
  const rFileD = py.resolveFileD && py.resolveFileD.out;
  check(!!rOpen && rOpen.ok === true && rOpen.kind === 'gdrive' && rOpen.gdriveType === 'file' && rOpen.gdriveId === '1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo', 'Drive open?id= URL resolves as gdriveType file', rOpen);
  check(!!rUc && rUc.ok === true && rUc.kind === 'gdrive' && rUc.gdriveType === 'file' && rUc.gdriveId === '1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo', 'Drive uc?id= URL resolves as gdriveType file', rUc);
  check(!!rFileD && rFileD.ok === true && rFileD.kind === 'gdrive' && rFileD.gdriveType === 'file' && rFileD.gdriveId === '1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo', 'Drive file/d/ URL resolves as gdriveType file', rFileD);
}

// ---------------- 3. Playwright UI tests ----------------
console.log('\n[3. Playwright UI: buttons, modal, diagnostics, i18n]');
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
    if (!existsSync(executablePath)) continue;
    try { return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] }); } catch (e) {}
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-gpu'] });
}

const quotaUiHtml = '<!DOCTYPE html><html><head><title>Google Drive – Đã vượt quá hạn mức cho phép</title></head><body><div class="uc-main"><p>Rất tiếc, hiện tại bạn không thể xem hoặc tải tệp này xuống.</p><p>Gần đây, có quá nhiều người dùng đã xem hoặc tải tệp này xuống.</p></div></body></html>';
const virusUiHtml = '<!DOCTYPE html><html><head><title>Google Drive – Cảnh báo quét vi rút</title></head><body><form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="demoVirus"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="ui-uuid"></form><p>Vẫn tải xuống</p></body></html>';
const loginUiHtml = '<!DOCTYPE html><html><head><title>Đăng nhập</title></head><body><p>Bạn cần đăng nhập để tiếp tục.</p></body></html>';
const mkDiag = (over) => Object.assign({
  source: 'gdrive', operation: 'gdlist', stage: 'list', code: 'quota', category: 'QUOTA_EXCEEDED', reasonKey: 'quota',
  reasonVi: 'Google Drive đã vượt quá hạn mức lượt tải cho tệp này.',
  reasonEn: 'Google Drive download quota exceeded for this file.',
  httpStatus: 200, method: 'GET',
  url: 'https://drive.usercontent.google.com/download?id=demoQuotaFile0001&export=download&confirm=t',
  finalUrl: 'https://drive.usercontent.google.com/download?id=demoQuotaFile0001&export=download&confirm=t',
  contentType: 'text/html; charset=utf-8',
  headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Content-Length': String(quotaUiHtml.length),
    'Cache-Control': 'private, max-age=0',
    'Set-Cookie': 'secret-cookie=SHOULD_NOT_APPEAR; Path=/', 'Authorization': 'Bearer SHOULD_NOT_APPEAR',
  },
  body: quotaUiHtml, bodyBytes: quotaUiHtml.length, bodyTruncated: false,
  link: 'https://drive.google.com/file/d/demoQuotaFile0001/view',
}, over || {});
const quotaDiag = mkDiag({});
const virusDiag = mkDiag({
  operation: 'gdprepare', stage: 'download', code: 'html', category: 'VIRUS_SCAN_CONFIRM_FAILED',
  reasonKey: 'virus_confirm_failed', reasonVi: 'Không vượt qua được bước xác nhận quét vi rút của Google Drive.',
  reasonEn: 'Could not pass the Google Drive virus-scan confirmation step.',
  url: 'https://drive.usercontent.google.com/download?id=demoArchiveFile01&export=download',
  body: virusUiHtml, bodyBytes: virusUiHtml.length,
  link: 'https://drive.google.com/file/d/demoArchiveFile01/view',
});
const loginDiag = mkDiag({
  operation: 'gdget', stage: 'download', code: 'private', category: 'LOGIN_REQUIRED', reasonKey: 'login',
  reasonVi: 'Google Drive yêu cầu đăng nhập Google để tải tệp này (link giới hạn người dùng đã đăng nhập).',
  reasonEn: 'Google Drive requires a signed-in Google account to download this file.',
  url: 'https://drive.usercontent.google.com/download?id=demoTrack00000001&export=download&confirm=t',
  body: loginUiHtml, bodyBytes: loginUiHtml.length, contentType: 'text/html; charset=utf-8',
  link: 'https://drive.google.com/file/d/demoTrack00000001/view',
});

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

function gdUiMockInit() {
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

let mode = 'msgError';
const vfs = new Map();
const hostCalls = [];
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(gdUiMockInit);
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

await page.exposeFunction('__gdSetMode', (m) => { mode = String(m || 'msgError'); });
await page.exposeFunction('__hostCall', async (method, params) => {
  params = params || {};
  hostCalls.push({ method, params });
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
    const outPath = args.find((a) => /\.json$/i.test(a)) || '';
    const statusPath = args.find((a) => /\.status$/i.test(a)) || '';
    const cmd = ['resolve_input', 'gdlist', 'gdprepare', 'gdget', 'list', 'tilist', 'get'].find((c) => args.includes(c)) || '';
    if (cmd === 'resolve_input') {
      const input = args.find((a) => /^https?:\/\//.test(a)) || '';
      const isFolder = mode === 'trackError' || mode === 'folderToListFile' || /\/folders\//.test(input);
      const fm = /(?:file\/d\/|folders\/|id=)([A-Za-z0-9_-]{8,})/.exec(input);
      const fid = fm ? fm[1] : (isFolder ? 'demoFolder000001' : 'demoFile000001');
      const res = {
        ok: true, kind: 'gdrive', norm: input, link: input, host: 'drive.google.com',
        gdriveType: isFolder ? 'folder' : 'file', gdriveId: fid, resourceKey: '',
        note: isFolder ? 'Demo Folder' : 'Broken.zip',
      };
      if (outPath) vfs.set(outPath, JSON.stringify(res));
    } else if (cmd === 'gdlist') {
      if (mode === 'msgError') {
        const err = { ok: false, code: 'quota', error: 'Google Drive tạm giới hạn lượt tải, thử lại sau', diag: quotaDiag };
        if (outPath) vfs.set(outPath, JSON.stringify(err));
      } else if (mode === 'archiveError') {
        const pending = {
          ok: true, pending: true, kind: 'gdrive', gdriveType: 'file',
          gdriveId: 'demoArchiveFile01', title: 'Broken.zip',
          archivePath: '/tmp/amv-downcode-cache/gdrive-demoArchiveFile01/archive.zip',
          extractDir: '/tmp/amv-downcode-cache/gdrive-demoArchiveFile01/extracted',
          archiveExt: 'zip', archiveSize: 1000,
        };
        if (outPath) vfs.set(outPath, JSON.stringify(pending));
      } else if (mode === 'trackError') {
        const listing = {
          ok: true, kind: 'gdrive', gdriveType: 'folder', gdriveId: 'demoFolder000001',
          title: 'Demo Folder', total: 1, cacheKey: 'gdrive-folder-demoFolder000001',
          nodes: [{
            t: 0, h: 'demoTrack00000001', id: 'demoTrack00000001', name: '01 - Demo.flac', path: '01 - Demo.flac',
            size: 12345, resourceKey: '', gdrive: { mode: 'file', id: 'demoTrack00000001', resourceKey: '' },
          }],
        };
        if (outPath) vfs.set(outPath, JSON.stringify(listing));
      } else if (mode === 'folderToListFile') {
        const listing = {
          ok: true, kind: 'gdrive', gdriveType: 'file', gdriveId: 'demoFolderFile01',
          title: 'Folder File Track', total: 12345, cacheKey: 'gdrive-demoFolderFile01', resourceKey: '',
          format: 'file', archiveSize: 12345,
          nodes: [{
            t: 0, h: 'demoFoldTrack00001', id: 'demoFoldTrack00001', name: '01 - Real File.flac', path: '01 - Real File.flac',
            size: 12345, resourceKey: '', gdrive: { mode: 'file', id: 'demoFoldTrack00001', resourceKey: '' },
          }],
        };
        if (outPath) vfs.set(outPath, JSON.stringify(listing));
      }
    } else if (cmd === 'gdprepare') {
      const st = {
        state: 'error', stage: 'error', code: 'html', error: 'Không vượt qua được bước xác nhận quét vi rút', diag: virusDiag,
      };
      if (statusPath) vfs.set(statusPath, JSON.stringify(st));
    } else if (cmd === 'gdget') {
      const st = { state: 'error', code: 'private', error: 'Google Drive yêu cầu đăng nhập để tải tệp này', diag: loginDiag };
      if (statusPath) vfs.set(statusPath, JSON.stringify(st));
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

async function waitFor(sel, timeout = 8000) {
  return page.waitForFunction((q) => {
    const el = document.querySelector(q);
    if (!el) return false;
    if (el.hidden) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0;
  }, sel, { timeout }).then(() => true).catch(() => false);
}
async function modalState() {
  return page.evaluate(() => {
    const modal = document.getElementById('dcDetailModal');
    const frame = document.getElementById('dcDetailFrame');
    const meta = [...document.querySelectorAll('#dcDetailMeta .dcDetailMetaRow')].map((r) => ({
      k: (r.querySelector('.dcDetailMetaKey') || {}).textContent || '',
      v: (r.querySelector('.dcDetailMetaVal') || {}).textContent || '',
    }));
    const raw = document.getElementById('dcDetailRaw');
    const headers = document.getElementById('dcDetailHeaders');
    const note = document.getElementById('dcDetailNote');
    const rect = modal && modal.querySelector('.dcDetailCard') ? modal.querySelector('.dcDetailCard').getBoundingClientRect() : null;
    const frect = frame ? frame.getBoundingClientRect() : null;
    return {
      open: !!(modal && modal.classList.contains('open')),
      ariaHidden: modal ? modal.getAttribute('aria-hidden') : '',
      title: (document.getElementById('dcDetailTitle') || {}).textContent || '',
      reason: (document.getElementById('dcDetailReason') || {}).textContent || '',
      meta,
      reasonBorder: modal ? modal.querySelector('.dcDetailCard') : null,
      sandboxAttr: frame ? frame.getAttribute('sandbox') : null,
      sandboxProp: frame ? Array.from(frame.sandbox) : null,
      srcdoc: frame ? frame.srcdoc : '',
      frameHidden: frame ? frame.hidden : null,
      rawHidden: raw ? raw.hidden : null,
      headersHidden: headers ? headers.hidden : null,
      rawText: raw ? raw.textContent : '',
      headersText: headers ? headers.textContent : '',
      noteHidden: note ? note.hidden : null,
      noteText: note ? note.textContent : '',
      noteVisible: !!(note && !note.hidden && note.getClientRects().length > 0),
      tabOn: [...document.querySelectorAll('#dcDetailModal [data-dc-detail-tab]')].filter((b) => b.classList.contains('on')).map((b) => b.dataset.dcDetailTab),
      openBrowserLabel: (document.getElementById('dcDetailOpenBrowser') || {}).textContent || '',
      tabsLabels: [...document.querySelectorAll('#dcDetailModal [data-dc-detail-tab]')].map((b) => b.textContent.trim()),
      cardRect: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } : null,
      frameRect: frect ? { left: frect.left, top: frect.top, right: frect.right, bottom: frect.bottom, width: frect.width, height: frect.height } : null,
      vw: innerWidth, vh: innerHeight,
    };
  });
}
async function openModalTrigger(sel) {
  await page.click(sel);
  await page.waitForFunction(() => document.getElementById('dcDetailModal').classList.contains('open'), null, { timeout: 3000 });
  await sleep(320);
}

// 3.1 Downcode message error state + modal
await page.evaluate(() => window.__gdSetMode('msgError'));
await page.fill('#dcCode', 'https://drive.google.com/file/d/demoQuotaFile0001/view');
await page.click('#dcSubmit');
const msgBtnVisible = await waitFor('#dcMsg .dcDetailsBtn');
check(msgBtnVisible, 'Downcode error state shows Xem chi tiết button');
const msgBtnText = await page.evaluate(() => { const b = document.querySelector('#dcMsg .dcDetailsBtn'); return b ? b.textContent.trim() : ''; });
check(msgBtnText === 'Xem chi tiết', 'Downcode error button text is Xem chi tiết', msgBtnText);
const dcMsgAlign = () => page.evaluate(() => {
  const box = document.querySelector('#dcMsg .iaMsg.hasDetails');
  if (!box) return null;
  const textEl = Array.from(box.children).find((el) => el.tagName === 'SPAN' && !el.classList.contains('iaSpin'));
  const btn = box.querySelector('.dcDetailsBtn');
  if (!textEl || !btn) return null;
  const tr = textEl.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  const tc = tr.top + tr.height / 2;
  const bc = br.top + br.height / 2;
  return {
    tc, bc, diff: Math.abs(tc - bc),
    textRight: tr.right, btnLeft: br.left, textBottom: tr.bottom, btnTop: br.top,
    boxRight: box.getBoundingClientRect().right, btnRight: br.right,
  };
});
const viAlign = await dcMsgAlign();
check(!!viAlign && viAlign.diff <= 1, 'VI Downcode error label and Xem chi tiết button vertical centers align (<=1px)', viAlign);
const longWrap = await page.evaluate(() => {
  const box = document.querySelector('#dcMsg .iaMsg.hasDetails');
  const textEl = box && Array.from(box.children).find((el) => el.tagName === 'SPAN' && !el.classList.contains('iaSpin'));
  const btn = box && box.querySelector('.dcDetailsBtn');
  if (!textEl || !btn) return null;
  const old = textEl.textContent;
  textEl.textContent = Array(8).fill('Google Drive đã vượt quá hạn mức lượt tải cho tệp này.').join(' ');
  const bx = box.getBoundingClientRect();
  const tr = textEl.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  const out = {
    fits: tr.left >= bx.left - 1 && tr.right <= bx.right + 1 && br.left >= bx.left - 1 && br.right <= bx.right + 1 && box.scrollWidth <= box.clientWidth + 1,
    below: br.top >= tr.bottom - 0.5,
    centered: Math.abs((br.left + br.right) / 2 - (bx.left + bx.right) / 2) <= 1,
    textHeight: tr.height, btnTop: br.top, textBottom: tr.bottom,
  };
  textEl.textContent = old;
  return out;
});
check(!!longWrap && longWrap.fits && longWrap.below && longWrap.centered, 'long Downcode error label wraps inside column with centered details button below', longWrap);
await openModalTrigger('#dcMsg .dcDetailsBtn');
let st = await modalState();
check(st.open && st.ariaHidden === 'false', 'clicking Xem chi tiết opens detail modal');
check(st.title === 'Chi tiết lỗi Google Drive', 'modal VI title localized', st.title);
check(st.reason.includes('hạn mức'), 'modal shows localized short cause (quota)', st.reason);
const metaMap = Object.fromEntries(st.meta.map((r) => [r.k, r.v]));
check(metaMap['Mã lỗi'] === 'quota' && metaMap['Phân loại'] === 'QUOTA_EXCEEDED', 'modal shows error code + category', metaMap);
check(metaMap['Mã HTTP'] === '200' && metaMap['Content-Type'].includes('text/html'), 'modal shows HTTP status + content type', metaMap);
check((metaMap['URL yêu cầu'] || '').includes('drive.usercontent.google.com') && (metaMap['URL cuối cùng'] || '').includes('drive.usercontent.google.com'), 'modal shows request + final URL', metaMap);
check(st.sandboxAttr === '' && st.sandboxProp && st.sandboxProp.length === 0, 'iframe uses strict sandbox="" (no tokens)', { attr: st.sandboxAttr, prop: st.sandboxProp });
check(st.srcdoc.includes('vượt quá hạn mức') && st.srcdoc.includes('Rất tiếc'), 'iframe srcdoc contains actual Google HTML page', st.srcdoc.slice(0, 160));
check(!st.frameHidden && st.rawHidden && st.headersHidden, 'frame tab visible by default; raw/headers hidden');
const fit1280 = st.cardRect && st.cardRect.left >= 0 && st.cardRect.top >= 0 && st.cardRect.right <= st.vw + 1 && st.cardRect.bottom <= st.vh + 1 && st.frameRect && st.frameRect.width > 200 && st.frameRect.height > 100;
check(!!fit1280, 'modal fits 1280x800 without overlap/clipping', st.cardRect);
await page.setViewportSize({ width: 900, height: 700 });
await sleep(320);
st = await modalState();
const fit900 = st.cardRect && st.cardRect.left >= 0 && st.cardRect.top >= 0 && st.cardRect.right <= st.vw + 1 && st.cardRect.bottom <= st.vh + 1 && st.frameRect && st.frameRect.width > 200 && st.frameRect.height > 100;
check(!!fit900, 'modal fits 900x700 without overlap/clipping', st.cardRect);
await page.setViewportSize({ width: 1280, height: 800 });
await sleep(120);
// raw tab
await page.click('#dcDetailModal [data-dc-detail-tab="raw"]');
await sleep(80);
st = await modalState();
check(st.tabOn.join(',') === 'raw' && st.rawHidden === false && st.frameHidden === true && st.rawText.includes('vượt quá hạn mức'), 'raw HTML/text tab shows full response body', { tab: st.tabOn, raw: st.rawText.slice(0, 80) });
// headers tab
await page.click('#dcDetailModal [data-dc-detail-tab="headers"]');
await sleep(80);
st = await modalState();
const hdrs = (() => { try { return JSON.parse(st.headersText); } catch (e) { return {}; } })();
check(st.tabOn.join(',') === 'headers' && st.headersHidden === false && hdrs['Content-Type'] && hdrs['Cache-Control'], 'headers tab shows sanitized response headers', hdrs);
check(!st.headersText.includes('SHOULD_NOT_APPEAR') && !/Set-Cookie|Authorization/i.test(st.headersText), 'headers tab never shows cookies/authorization values', st.headersText);
// open in browser
await page.click('#dcDetailOpenBrowser');
await sleep(120);
const extCall = hostCalls.find((c) => c.method === 'shell.openExternal');
check(!!extCall && extCall.params && extCall.params.url === 'https://drive.google.com/file/d/demoQuotaFile0001/view', 'Mở trên trình duyệt opens Drive link via shell.openExternal', extCall && extCall.params);
// Esc closes
await page.keyboard.press('Escape');
await sleep(150);
check(await page.evaluate(() => !document.getElementById('dcDetailModal').classList.contains('open')), 'Escape closes detail modal');
// reopen, close button
await openModalTrigger('#dcMsg .dcDetailsBtn');
await page.click('#dcDetailClose');
await sleep(120);
check(await page.evaluate(() => !document.getElementById('dcDetailModal').classList.contains('open')), 'close button closes detail modal');
// reopen, backdrop click
await openModalTrigger('#dcMsg .dcDetailsBtn');
await page.click('#dcDetailBackdrop', { position: { x: 4, y: 4 } });
await sleep(120);
check(await page.evaluate(() => !document.getElementById('dcDetailModal').classList.contains('open')), 'backdrop click closes detail modal');

// VI -> EN live i18n while modal open
await openModalTrigger('#dcMsg .dcDetailsBtn');
await page.evaluate(() => window.__amvLang.set('en'));
await sleep(220);
st = await modalState();
check(st.title === 'Google Drive error details', 'EN modal title updates live', st.title);
check(st.reason.toLowerCase().includes('quota'), 'EN modal reason uses English localized cause', st.reason);
check(st.openBrowserLabel === 'Open in browser' && st.tabsLabels.includes('Google response page') && st.tabsLabels.includes('Raw HTML / text') && st.tabsLabels.includes('Headers'), 'EN modal action + tabs labels', { open: st.openBrowserLabel, tabs: st.tabsLabels });
const enBtnTxt = await page.evaluate(() => (document.querySelector('#dcMsg .dcDetailsBtn') || {}).textContent || '');
check(enBtnTxt.trim() === 'View details', 'EN Downcode details button live text', enBtnTxt);
const enAlign = await dcMsgAlign();
check(!!enAlign && enAlign.diff <= 1, 'EN Downcode error label and View details button vertical centers align (<=1px)', enAlign);
await page.evaluate(() => window.__amvLang.set('vi'));
await sleep(180);
await page.keyboard.press('Escape');
await sleep(100);

// 3.1b Blank/script-only HTML body notice (and normal HTML page has no notice)
const blankHtml = '<!DOCTYPE html><html><head><title>Linn Records - The Super Audio Collection Volume 5 (2011) [24-96].rar</title></head><body><div class="flip-entries"></div><script>var fragmentHandler = function() { return "not visible"; };</script></body></html>';
await page.evaluate((body) => {
  window.__amvDriveDetails.open({
    source: 'gdrive', operation: 'gdlist', stage: 'folder', code: 'html', category: 'HTML_RESPONSE', reasonKey: 'html',
    reasonVi: 'Google Drive trả về trang HTML thay vì nội dung tệp.', reasonEn: 'Google Drive returned an HTML page instead of file data.',
    httpStatus: 200, method: 'GET', url: 'https://drive.google.com/embeddedfolderview?id=1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo',
    finalUrl: 'https://drive.google.com/embeddedfolderview?id=1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo',
    contentType: 'text/html; charset=utf-8', headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': String(body.length) },
    body, bodyBytes: body.length, bodyTruncated: false, link: 'https://drive.google.com/file/d/1ECKvEHfIPcm_okarmGgGbYtMCky0_DCo/view',
  });
}, blankHtml);
await sleep(320);
st = await modalState();
check(st.open && st.noteVisible && st.noteHidden === false && /không có văn bản/i.test(st.noteText) && /HTML \/ văn bản gốc/.test(st.noteText), 'blank/script-only HTML shows visible notice pointing to raw tab', { noteHidden: st.noteHidden, noteText: st.noteText });
check(st.sandboxAttr === '' && st.rawHidden === false && st.frameHidden === true && st.rawText.includes('flip-entries'), 'blank HTML auto-selects raw tab and keeps sandbox=""', { tab: st.tabOn, sandbox: st.sandboxAttr });
await page.evaluate(() => window.__amvLang.set('en'));
await sleep(220);
st = await modalState();
check(st.noteVisible && /no visible text/i.test(st.noteText) && /Raw HTML \/ text/.test(st.noteText), 'blank HTML notice localizes to EN', st.noteText);
await page.evaluate(() => window.__amvLang.set('vi'));
await sleep(180);
await page.keyboard.press('Escape');
await sleep(120);
await page.evaluate((diag) => window.__amvDriveDetails.open(diag), quotaDiag);
await sleep(320);
st = await modalState();
check(st.open && st.noteHidden === true && st.noteText === '' && st.frameHidden === false && st.tabOn.join(',') === 'frame', 'normal HTML page with text has no blank notice and keeps frame tab', { noteHidden: st.noteHidden, noteText: st.noteText, tab: st.tabOn });
await page.keyboard.press('Escape');
await sleep(120);

// 3.1c Listing requested as folder but returned as gdriveType file adopts file metadata
await page.evaluate(() => {
  try {
    localStorage.removeItem('amv.dcRecent');
    localStorage.removeItem('amv.dcRecentLabels');
    localStorage.removeItem('amv.searchHistory.v1');
    localStorage.removeItem('amv.searchHistoryMigrated');
  } catch (e) {}
});
await page.evaluate(() => window.__gdSetMode('folderToListFile'));
await page.fill('#dcCode', 'https://drive.google.com/drive/folders/demoFolderFile01');
await page.click('#dcSubmit');
const adoptRowOk = await waitFor('#dcTracks .dcTrk');
await sleep(200);
const adoptState = await page.evaluate(() => {
  const row = document.querySelector('#dcTracks .dcTrk');
  const recent = JSON.parse(localStorage.getItem('amv.dcRecent') || '[]');
  const labels = JSON.parse(localStorage.getItem('amv.dcRecentLabels') || '{}');
  const hist = JSON.parse(localStorage.getItem('amv.searchHistory.v1') || '[]');
  const entry = hist.find((h) => h && h.kind === 'dc' && /demoFolderFile01/.test([h.gdriveId, h.url, h.input, h.cacheKey].join(' ')));
  return {
    rowText: row ? row.textContent : '',
    recent,
    labels,
    entry,
    itemVisible: !!document.querySelector('#dcItemView.show'),
    view: document.getElementById('dcItemView') ? document.getElementById('dcItemView').className : '',
  };
});
check(adoptRowOk && /Real File/.test(adoptState.rowText) && /FLAC/.test(adoptState.rowText) && adoptState.itemVisible, 'folder->file listing renders album/track as file', adoptState);
check(!!adoptState.entry && adoptState.entry.gdriveType === 'file' && adoptState.entry.cacheKey === 'gdrive-demoFolderFile01' && /drive\.google\.com\/file\/d\/demoFolderFile01\/view/.test(adoptState.entry.url || ''), 'history entry metadata updates folder->file (gdriveType/cacheKey/url)', adoptState.entry);
check(adoptState.recent.includes('https://drive.google.com/file/d/demoFolderFile01/view') && !adoptState.recent.some((x) => /folders\/demoFolderFile01/.test(String(x))), 'recent pill value updates folder->file URL', adoptState.recent);
check(!!adoptState.labels['https://drive.google.com/file/d/demoFolderFile01/view'], 'recent pill label keyed by updated file URL', adoptState.labels);
await page.keyboard.press('Escape');
await sleep(100);

// 3.2 Archive progress card error stage
await page.evaluate(() => window.__gdSetMode('archiveError'));
await page.fill('#dcCode', 'https://drive.google.com/file/d/demoArchiveFile01/view');
await page.click('#dcSubmit');
const archBtnVisible = await waitFor('#dcArchiveCard .dcArchDetails');
check(archBtnVisible, 'archive progress card error stage shows Xem chi tiết button');
const archCardErr = await page.evaluate(() => {
  const c = document.getElementById('dcArchiveCard');
  return { err: !!(c && c.classList.contains('error')), warn: (c && c.querySelector('.dcArchWarn') ? c.querySelector('.dcArchWarn').textContent : ''), btn: (c && c.querySelector('.dcArchDetails') ? c.querySelector('.dcArchDetails').textContent.trim() : '') };
});
check(archCardErr.err && archCardErr.warn.length > 0 && archCardErr.btn === 'Xem chi tiết', 'archive card shows error state + detail button', archCardErr);
await openModalTrigger('#dcArchiveCard .dcArchDetails');
st = await modalState();
check(st.reason.includes('quét vi rút') && st.srcdoc.includes('download-form') && st.srcdoc.includes('Cảnh báo quét vi rút'), 'archive card details opens virus-scan diagnostic + sandboxed HTML body', { reason: st.reason, head: st.srcdoc.slice(0, 120) });
const archMeta = Object.fromEntries(st.meta.map((r) => [r.k, r.v]));
check(archMeta['Phân loại'] === 'VIRUS_SCAN_CONFIRM_FAILED' && archMeta['Bước'].includes('gdprepare'), 'archive card diag shows category + stage', archMeta);
await page.keyboard.press('Escape');
await sleep(100);

// 3.3 Track row error state
await page.evaluate(() => window.__gdSetMode('trackError'));
await page.fill('#dcCode', 'https://drive.google.com/drive/folders/demoFolder000001');
await page.click('#dcSubmit');
const rowBtnVisible = await waitFor('#dcTracks .dcTrk .dcRowDetailsBtn');
check(rowBtnVisible, 'Downcode track row error state shows Xem chi tiết button');
const rowState = await page.evaluate(() => {
  const row = document.querySelector('#dcTracks .dcTrk');
  const btn = row ? row.querySelector('.dcRowDetailsBtn') : null;
  const ln = row ? row.querySelector('.ln') : null;
  return {
    ln: ln ? ln.textContent.trim() : '',
    btn: btn ? btn.textContent.trim() : '',
    btnVisible: !!(btn && !btn.hidden && btn.getClientRects().length > 0),
  };
});
check(rowState.ln === '!' && rowState.btn === 'Xem chi tiết' && rowState.btnVisible, 'track row keeps ! in .ln and shows sibling detail button', rowState);
await openModalTrigger('#dcTracks .dcTrk .dcRowDetailsBtn');
st = await modalState();
check(st.reason.includes('đăng nhập') && st.srcdoc.includes('Bạn cần đăng nhập'), 'track row details shows login-required diagnostic + page', { reason: st.reason, src: st.srcdoc.slice(0, 140) });
const trackMeta = Object.fromEntries(st.meta.map((r) => [r.k, r.v]));
check(trackMeta['Phân loại'] === 'LOGIN_REQUIRED' && trackMeta['Bước'].includes('gdget'), 'track row diag shows LOGIN_REQUIRED + gdget stage', trackMeta);
await page.keyboard.press('Escape');
await sleep(100);

// task diag survives to Download Manager
const dcTasks = await page.evaluate(() => window.__amvDownloadManager.list().map((t) => ({ id: t.id, source: t.source, state: t.state, hasDiag: !!t.diag, cat: t.diag && t.diag.category })));
const trackTask = dcTasks.find((t) => t.source === 'gdrive' && t.state === 'error');
check(!!trackTask && trackTask.hasDiag && trackTask.cat === 'LOGIN_REQUIRED', 'Downcode track failure keeps diag in Download Manager task snapshot', dcTasks);

// 3.4 Download Manager error row
await page.evaluate((diag) => {
  const mgr = window.__amvDownloadManager;
  mgr.register({
    id: 'gd-fail-row', key: 'gd-fail-row', title: 'Failed GDrive Track', artist: 'Tester', album: 'Drive Album',
    source: 'gdrive', format: 'FLAC', state: 'error', loaded: 1, total: 10, pct: 10,
    url: 'https://drive.google.com/file/d/demoQuotaFile0001/view',
    error: 'Google Drive tạm giới hạn lượt tải, thử lại sau', diag,
  });
  mgr.register({
    id: 'archive-fail-row', key: 'archive-fail-row', title: 'Failed Archive Track',
    source: 'archive', format: 'MP3', state: 'error', loaded: 0, total: 10, pct: 0, error: 'Archive failed',
  });
}, quotaDiag);
await sleep(160);
await page.click('#libNavDownloadsBtn');
await page.waitForFunction(() => document.getElementById('dlMgrModal').classList.contains('open') && !!document.querySelector('#dlMgrList .dlMgrRow[data-id="gd-fail-row"]'), null, { timeout: 4000 });
await sleep(120);
const dmRow = await page.evaluate(() => {
  const row = document.querySelector('#dlMgrList .dlMgrRow[data-id="gd-fail-row"]');
  const arc = document.querySelector('#dlMgrList .dlMgrRow[data-id="archive-fail-row"]');
  const det = row ? row.querySelector('[data-act="details"]') : null;
  return {
    details: det ? det.textContent.trim() : '',
    detailsVisible: !!(det && det.getClientRects().length > 0),
    retry: !!(row && row.querySelector('[data-act="retry"]')),
    cancel: !!(row && row.querySelector('[data-act="cancel"]')),
    arcHasDetails: !!(arc && arc.querySelector('[data-act="details"]')),
  };
});
check(dmRow.details === 'Xem chi tiết' && dmRow.detailsVisible && dmRow.retry && dmRow.cancel, 'Download Manager Drive error row shows Xem chi tiết + Retry + Cancel', dmRow);
check(dmRow.arcHasDetails === false, 'non-Drive/non-Downcode error row has no Drive detail button', dmRow);
await page.click('#dlMgrList .dlMgrRow[data-id="gd-fail-row"] [data-act="details"]');
await page.waitForFunction(() => document.getElementById('dcDetailModal').classList.contains('open'), null, { timeout: 3000 });
await sleep(320);
st = await modalState();
check(st.open && st.reason.includes('hạn mức') && st.sandboxAttr === '' && st.srcdoc.includes('Rất tiếc'), 'Download Manager row opens detail modal with sandboxed Drive response', { reason: st.reason, sandbox: st.sandboxAttr });
await page.keyboard.press('Escape');
await sleep(130);
const afterEsc = await page.evaluate(() => ({
  detail: document.getElementById('dcDetailModal').classList.contains('open'),
  dlMgr: document.getElementById('dlMgrModal').classList.contains('open'),
}));
check(!afterEsc.detail && afterEsc.dlMgr, 'Escape closes only the details modal and leaves Download Manager open', afterEsc);
// EN label in Download Manager row
await page.evaluate(() => window.__amvLang.set('en'));
await sleep(220);
const enDm = await page.evaluate(() => {
  const det = document.querySelector('#dlMgrList .dlMgrRow[data-id="gd-fail-row"] [data-act="details"]');
  return { txt: det ? det.textContent.trim() : '', lang: window.__amvLang.get() };
});
check(enDm.txt === 'View details' && enDm.lang === 'en', 'Download Manager details button localizes to EN', enDm);
await page.evaluate(() => window.__amvLang.set('vi'));
await sleep(120);
await page.keyboard.press('Escape');
await sleep(100);
// modal close via backdrop when opened from DL Manager maybe not needed

// 3.5 JS normalize body cap + header sanitization via public API
const normRes = await page.evaluate(() => {
  const d = window.__amvDriveDetails.normalize({
    code: 'quota', category: 'QUOTA_EXCEEDED', httpStatus: 200,
    headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'secret=1', 'X-Auth-Token': 'abc', 'Content-Length': '999' },
    body: 'x'.repeat(70000), bodyBytes: 70000, lower: 'ok',
  });
  return { len: d.body.length, truncated: d.bodyTruncated, keys: Object.keys(d.headers), reason: d.reasonKey, cat: d.category };
});
check(normRes.len === 65536 && normRes.truncated === true, 'JS normalize caps body at 64KB and flags truncation', normRes);
check(normRes.keys.join(',') === 'Content-Type,Content-Length' && !JSON.stringify(normRes).includes('secret=1'), 'JS normalize strips cookie/auth headers', normRes);
check(normRes.reason === 'quota' && normRes.cat === 'QUOTA_EXCEEDED', 'JS normalize preserves quota category/reason', normRes);

check(pageErrors.length === 0, 'zero page errors', pageErrors.slice(0, 5));
check(consoleErrors.length === 0, 'zero console errors', consoleErrors.slice(0, 5));

await context.close();
await browser.close();
uiSrv.close();
try { rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
