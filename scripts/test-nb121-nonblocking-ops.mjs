#!/usr/bin/env node
/**
 * NB-121: Static regression guard for non-blocking background operations.
 *
 * Ensures heavy operations stay detached (shell.spawn waitForExitMs: 0 with async
 * file/status polling), proxy HTTP calls are non-blocking (async: true), and the
 * YouTube Play path has immediate connecting loading UI.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');
let pass = 0, fail = 0;
const check = (c, m, detail) => {
  if (c) { pass++; console.log('PASS', m); }
  else { fail++; console.log('FAIL', m, detail === undefined ? '' : ('-> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); }
};
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const streamProxy = read('src/features/stream-proxy/stream-proxy.logic.js');
const archive = read('src/features/archive/archive.logic.js');
const downcode = read('src/features/downcode/downcode.logic.js');
const platform = read('src/features/platform/platform.logic.js');
const youtube = read('src/features/youtube/youtube.logic.js');
const youtubeView = read('src/features/youtube/youtube.view.js');
const youtubeCss = read('src/features/youtube/youtube.css');
const dmFiles = ['download-manager.logic.js', 'download-manager.view.js', 'download-scheduler.logic.js']
  .map((f) => read('src/features/download-manager/' + f)).join('\n');
const i18n = read('src/core/i18n.view.js');
const html = read('webview-ui/AppleMusicVinyl/index.html');

const positiveWait = /waitForExitMs\s*:\s*[1-9]/;
const asyncFalse = /async\s*:\s*false/;

// ---- stream proxy ----
check(!asyncFalse.test(streamProxy), 'stream-proxy: no blocking http.get async:false');
check(/async:\s*true/.test(streamProxy), 'stream-proxy: proxy HTTP uses async:true');
check(/function strHttpGet\(/.test(streamProxy), 'stream-proxy: strHttpGet timeout-guarded helper present');
check(!positiveWait.test(streamProxy), 'stream-proxy: no blocking shell.spawn waitForExitMs > 0');
check(/waitForExitMs:\s*0/.test(streamProxy), 'stream-proxy: proxy spawn/validate/kill are detached (waitForExitMs: 0)');
check(/strHttpGet\(url,\s*\{[^}]*X-AMV-Token/.test(streamProxy), 'stream-proxy: /register uses async strHttpGet');

// ---- archive ----
check(!asyncFalse.test(archive), 'archive: no blocking http.get async:false');
check(/async:\s*true/.test(archive), 'archive: Archive.org metadata HTTP uses async:true');
check(!positiveWait.test(archive), 'archive: no blocking shell.spawn waitForExitMs > 0');
check(/IA_TAG_SCRIPT[\s\S]{0,160}waitForExitMs:\s*0/.test(archive) || /waitForExitMs:\s*0[\s\S]{0,120}IA_TAG_SCRIPT/.test(archive), 'archive: audio tag reader spawn is detached');
check(/absolutePath\s*\|\|\s*t\.path\s*\|\|\s*t\.url/.test(archive), 'archive: readPlaylistPaths accepts absolutePath/url for remote stream rows');
check(/\.amv-import-/.test(archive) && /amvDcStatusRoot/.test(archive), 'archive: m3u import temp file uses cross-platform status root');

// ---- downcode ----
check(!asyncFalse.test(downcode), 'downcode: no blocking http.get async:false');
check(!positiveWait.test(downcode), 'downcode: no blocking shell.spawn waitForExitMs > 0');
check(!/dcSpawnPython\([^)]*,\s*30000\)/.test(downcode), 'downcode: dcRunJson no longer blocks 30s on shell.spawn');
check(/async function dcRunJson[\s\S]{0,1600}waitForExitMs:\s*0/.test(downcode), 'downcode: dcRunJson spawns detached with waitForExitMs: 0');
check(/async function dcRunJson[\s\S]{0,2600}file\.read/.test(downcode), 'downcode: dcRunJson polls atomic result file asynchronously');
check(/async function dcRunJson[\s\S]{0,2600}setTimeout/.test(downcode), 'downcode: dcRunJson yields between file.read polls');
check(/dcSaveCopyPy[\s\S]{0,1800}waitForExitMs:\s*0/.test(platform), 'downcode: Windows save copy helper is detached');
check(/amvdcsave[\s\S]{0,240}waitForExitMs:\s*0/.test(downcode), 'downcode: macOS save copy helper is detached');

// ---- download manager ----
check(!/shell\.spawn|http\.get/.test(dmFiles), 'download-manager: no direct shell.spawn/http.get blocking calls');

// ---- youtube ----
check(/async function ytDetachedRunJson/.test(youtube), 'youtube: detached JSON runner present');
check(/ytDetachedRunJson\('stream-url'/.test(youtube), 'youtube: Play stream-url uses detached runner');
check(/yt(?:DetachedRunJson|RunBg)\('probe'/.test(youtube), 'youtube: probe uses detached runner (no blocking on Play click)');
check(/yt(?:DetachedRunJson|RunBg)\('resolve'/.test(youtube), 'youtube: resolve uses detached runner');
check(!/ytPrepareStream\([\s\S]{0,600}ytRunJson\('stream-url'/.test(youtube), 'youtube: ytPrepareStream no longer calls blocking ytRunJson');
const detachedSpawns = (youtube.match(/waitForExitMs:\s*0/g) || []).length;
check(detachedSpawns >= 4, 'youtube: probe/stream/resolve/install/download spawns are detached', detachedSpawns);
check(/yt\.connecting/.test(i18n) && (i18n.match(/['"]yt\.connecting['"]/g) || []).length >= 2, 'i18n: yt.connecting exists in VI + EN');
check(/state:\s*'connecting'/.test(youtube), 'youtube: immediate connecting stream state set before stream-url');
check(/playPending:\s*new Map\(\)/.test(youtube), 'youtube: in-flight play dedup map present');
check(/playGen:\s*0/.test(youtube), 'youtube: play generation token present');
check(/function ytCancelOtherPlayAttempts/.test(youtube), 'youtube: track-switch cancellation cancels other pending attempts');
check(/ytCancelOtherPlayAttempts/.test(youtube), 'youtube: play intent cancels stale attempt');
check(/function ytPlayAttemptPath[\s\S]{0,300}\.abort/.test(youtube), 'youtube: per-attempt abort file path created');
check(/path:\s*so\.path,\s*local:\s*'',\s*localPath:\s*'',\s*url:\s*so\.path/.test(youtube), 'youtube: stream override queue item marked remote (not local)');
check(/row\.dataset\.state|kind:\s*'connecting'/.test(youtubeView) && /kind:\s*'connecting'/.test(youtubeView), 'view: row renders connecting state');
check(/ytBadge\.connecting::before/.test(youtubeCss) && /ytBadge\.buffering::before/.test(youtubeCss), 'view CSS: spinner on row status badge (connecting + buffering), no duplicate button spinner');
check(!/playBtn\.classList\.add\('busy'\)/.test(youtubeView) && !/playBtn\.textContent\s*=\s*st\./.test(youtubeView), 'view JS: play button does not duplicate connecting/buffering text or spinner');
check(/waitForExitMs:\s*0/.test(html) && /function ytDetachedRunJson/.test(html), 'built index.html contains detached YouTube runner');
check(existsSync(join(ROOT, 'AppleMusicCD/webview-ui/AppleMusicVinyl/index.html')) && read('AppleMusicCD/webview-ui/AppleMusicVinyl/index.html') === html, 'built index.html byte-identical in both outputs');

// ---- Python helper ----
const py = read('scripts/amv_youtube.py');
check(/def _run_capture_cancellable/.test(py), 'amv_youtube.py: cancellable capture helper present');
check(/--abort-file/.test(py), 'amv_youtube.py: stream-url supports --abort-file');
check(/cancelled/.test(py) && /terminate\(\)/.test(py), 'amv_youtube.py: abort terminates child process cleanly');
check(/--skip-download/.test(py), 'amv_youtube.py: stream-url uses --skip-download');

console.log(`\nRESULT test-nb121-nonblocking-ops: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
