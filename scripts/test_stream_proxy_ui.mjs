#!/usr/bin/env node
/** Headless: stream-proxy integration symbols and metadata hooks in index.html */
import fs from 'fs';
import path from 'path';

const htmlPath = path.resolve(import.meta.dirname, '../webview-ui/AppleMusicVinyl/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const needed = [
  'STR_PROXY_PORT',
  'strEnsureProxy',
  'strOpenStream',
  'strOrigFromPath',
  'isStrPath',
  'aqPlayStreamUrl',
  'STREAM_PROXY_B64',
  'Đang đệm',
];

for (const n of needed) {
  if (!html.includes(n)) {
    console.error('missing symbol', n);
    process.exit(1);
  }
}

if (!html.includes('typeof strOrigFromPath === \'function\'')) {
  console.error('getOriginalUrl stream mapping missing');
  process.exit(1);
}
if (!html.includes('streamHit = await strOpenStream')) {
  console.error('aqPlayIndex streaming path missing');
  process.exit(1);
}
if (!html.includes('dcStream = await strOpenStream')) {
  console.error('dcPlayAlbumIndex streaming path missing');
  process.exit(1);
}

console.log('OK: index.html stream-proxy UI integration present');
// CD swap animation must run for progressive streams exactly like the local-file path.
function fail(msg) { console.error(msg); process.exit(1); }

const aqStart = html.indexOf('async function aqPlayIndex(');
if (aqStart < 0) fail('aqPlayIndex not found');
const aqEnd = html.indexOf('async function aqFallbackRemote(', aqStart);
const aq = html.slice(aqStart, aqEnd > 0 ? aqEnd : undefined);
const sStart = aq.indexOf("streamHit.mode === 'stream') {");
const sEnd = aq.indexOf('if (!(await aqSpawnAvailable()))', sStart);
if (sStart < 0 || sEnd < 0) fail('aqPlayIndex stream branch not found');
const sb = aq.slice(sStart, sEnd);
const playAt = sb.indexOf('await aqPlayStreamUrl(streamHit.url)');
if (playAt < 0) fail('aqPlayStreamUrl call missing in stream branch');
const before = sb.slice(0, playAt);
for (const need of [
  'const sameAlbum = isSameAlbumTarget(targetAlbumKey);',
  'if (sameAlbum) holdSameAlbum(targetAlbumKey);',
  'miniHide(reqId);',
  'dockP = miniDock(reqId);',
  'await dockP;',
  'swapCtl.expectPath = bufNormPath(streamHit.url);',
  'swapCtl.awaitSince = performance.now();',
]) {
  if (!before.includes(need)) fail('stream branch missing CD-swap step before playback: ' + need);
}
// the local-file path must keep the same sequence (regression guard)
const localAt = aq.indexOf('const ok = await aqPlayLocalFile(cp, item);');
if (localAt < 0) fail('aqPlayLocalFile call missing');
const localBefore = aq.slice(sEnd, localAt);
for (const need of [
  'const sameAlbum = isSameAlbumTarget(targetAlbumKey);',
  'dockP = miniDock(reqId);',
  'swapCtl.expectPath = bufNormPath(cp);',
]) {
  if (!localBefore.includes(need)) fail('local-file path lost CD-swap step: ' + need);
}
// swapReleaseCheck releases the tonearm when the playing path equals expectPath;
// bufNormPath leaves http://127.0.0.1 stream URLs unchanged, so the stream URL matches verbatim.
if (!html.includes('const onNew = !!swapCtl.expectPath && !!p && p === swapCtl.expectPath;')) fail('swapReleaseCheck comparison changed');
const bn = html.indexOf('function bufNormPath(p) {');
const bnBody = html.slice(bn, html.indexOf('\n  }', bn));
if (bn < 0 || bnBody.includes('http')) fail('bufNormPath changed; re-check stream URL matching in swapReleaseCheck');
if (!html.includes('function bufCachePathFor(u) {')) fail('bufCachePathFor definition missing');

console.log('OK: aqPlayIndex progressive stream runs the CD swap (miniDock/holdSameAlbum) before playback');
