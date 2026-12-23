#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

const root = path.resolve(import.meta.dirname, '..');
const indexPaths = [
  path.join(root, 'webview-ui/AppleMusicVinyl/index.html'),
  path.join(root, 'AppleMusicCD/webview-ui/AppleMusicVinyl/index.html'),
];
const py = fs.readFileSync(path.join(root, 'scripts/amv_stream_proxy.py'));
const b64 = py.toString('base64');
const fragment = fs.readFileSync(path.join(root, 'scripts/stream-proxy-client.fragment.js'), 'utf8');
const b64Line = `  const STREAM_PROXY_B64 = ${JSON.stringify(b64)};\n`;

const marker = `  function bufCachePathFor(u) {
    const k = iaKey(u);
    const rec = k && bufMap.byUrl[k];
    if (rec && rec.cachePath) return rec.cachePath;
    return BUF_DIR + '/' + bufHash(u) + '.' + bufExtOf(u);
  }
  const bufReady = new Set();`;
const integration = b64Line + fragment + '\n  const bufReady = new Set();';

function patch(html) {
  if (html.includes('STR_PROXY_PORT')) {
    const re = /  const STREAM_PROXY_B64[\s\S]*?async function aqPlayStreamUrl[\s\S]*?\n  }\n/;
    html = html.replace(re, (b64Line + fragment).trimEnd() + '\n');
  } else if (html.includes(marker)) {
    html = html.replace(marker, integration);
  } else {
    throw new Error('marker not found');
  }

  html = html.replace(
    `  function getOriginalUrl(p) {
    const s = String(p || '');
    if (!isBufPath(s)) return s;
    const u = bufMap.byCache[bufBase(s)];
    return u || s;
  }`,
    `  function getOriginalUrl(p) {
    const s = String(p || '');
    if (typeof strOrigFromPath === 'function') {
      const so = strOrigFromPath(s);
      if (so) return so;
    }
    if (!isBufPath(s)) return s;
    const u = bufMap.byCache[bufBase(s)];
    return u || s;
  }`,
  );

  html = html.replace(
    `  function iaKey(u) {
    let s = String(u || '').trim();
    if (typeof getOriginalUrl === 'function' && typeof isBufPath === 'function' && isBufPath(s)) s = getOriginalUrl(s);
    if (!/^https?:\\/\\//i.test(s)) return '';
`,
    `  function iaKey(u) {
    let s = String(u || '').trim();
    if (typeof getOriginalUrl === 'function' && typeof isBufPath === 'function' && isBufPath(s)) s = getOriginalUrl(s);
    if (typeof isStrPath === 'function' && isStrPath(s) && typeof getOriginalUrl === 'function') s = getOriginalUrl(s);
    if (!/^https?:\\/\\//i.test(s)) return '';
`,
  );

  html = html.replace(
    `  function isRemotePath(p) {
    if (typeof isBufPath === 'function' && isBufPath(p)) return /^https?:\\/\\//i.test(getOriginalUrl(p));
    return /^https?:\\/\\//i.test(String(p || ''));
  }`,
    `  function isRemotePath(p) {
    if (typeof isStrPath === 'function' && isStrPath(p)) return true;
    if (typeof isBufPath === 'function' && isBufPath(p)) return /^https?:\\/\\//i.test(getOriginalUrl(p));
    return /^https?:\\/\\//i.test(String(p || ''));
  }`,
  );

  const aqNeedle = `        miniBuffered = true;
        miniShow(item, reqId);
        if (!(await aqSpawnAvailable())) { miniHide(reqId); return await aqFallbackRemote(item, reqId); }
        aqMarkRow(url, true);
        aqShowLoading('Đang tải', -1);
        cp = await aqDownload(plan.url, plan.size, (got, total) => {
          if (reqId !== playRequestId) return;
          if (total > 0 && got <= total) aqShowLoading('Đang tải', -1);
          else if (got > 0) aqShowLoading('Đang tải', -1);
          if (total > 0) miniProgressFor(reqId, got >= total ? 0.99 : Math.min(0.99, got / total));
          else miniProgressFor(reqId, null);
        }, reqId);
        aqMarkRow(url, false);
        if (reqId !== playRequestId) return true;
        aqHideLoading();
        if (!cp) { miniHide(reqId); return await aqFallbackRemote(item, reqId); }`;

  const aqRepl = `        miniBuffered = true;
        miniShow(item, reqId);
        let streamHit = null;
        if (typeof strOpenStream === 'function') {
          try {
            streamHit = await strOpenStream(await strBuildDescHttp(plan.url, plan.size), url, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration, size: plan.size }, reqId);
          } catch (e) { streamHit = null; }
        }
        if (reqId !== playRequestId) return true;
        if (streamHit && streamHit.mode === 'cache') {
          cp = streamHit.path;
          aqHideLoading();
          strStopUiPoll();
        } else if (streamHit && streamHit.mode === 'stream') {
          aqMarkRow(url, true);
          aqShowLoading('Đang đệm…', 0);
          const okStream = await aqPlayStreamUrl(streamHit.url);
          aqMarkRow(url, false);
          if (reqId !== playRequestId) return true;
          if (okStream) {
            bufRemember(plan.url, streamHit.cachePath, { title: item.title, artist: item.artist, album: item.album, coverUrl: item.coverUrl, identifier: item.identifier, duration: item.duration });
            miniProgressFor(reqId, 0.15);
            if (typeof scheduleBufWindow === 'function') scheduleBufWindow(300);
            return true;
          }
        }
        if (!(await aqSpawnAvailable())) { miniHide(reqId); return await aqFallbackRemote(item, reqId); }
        aqMarkRow(url, true);
        aqShowLoading('Đang tải', -1);
        cp = await aqDownload(plan.url, plan.size, (got, total) => {
          if (reqId !== playRequestId) return;
          if (total > 0 && got <= total) aqShowLoading('Đang tải', -1);
          else if (got > 0) aqShowLoading('Đang tải', -1);
          if (total > 0) miniProgressFor(reqId, got >= total ? 0.99 : Math.min(0.99, got / total));
          else miniProgressFor(reqId, null);
        }, reqId);
        aqMarkRow(url, false);
        if (reqId !== playRequestId) return true;
        aqHideLoading();
        strStopUiPoll();
        if (!cp) { miniHide(reqId); return await aqFallbackRemote(item, reqId); }`;

  if (!html.includes(aqNeedle)) throw new Error('aqPlayIndex block not found');
  html = html.replace(aqNeedle, aqRepl);

  const dcNeedle = `    const cp = await dcDownloadFile(album, t);
    if (req !== dc.playReq) return false;
    if (!cp) {`;
  const dcRepl = `    let cp = null;
    let dcStream = null;
    if (typeof strOpenStream === 'function' && typeof strBuildDescDc === 'function') {
      try {
        dcStream = await strOpenStream(await strBuildDescDc(album, t), t.key || album.link || '', { title: t.title, artist: t.artist, album: album.title, size: t.size }, req);
      } catch (e) { dcStream = null; }
    }
    if (req !== dc.playReq) return false;
    if (dcStream && dcStream.mode === 'stream') {
      const guid = await ensureDcPlaylist(DC_PLAY_PL_NAME);
      if (!guid) return false;
      await call('playlist.clear', { playlistGuid: guid });
      const ar = await call('playlist.addPaths', { playlistGuid: guid, paths: [dcStream.url] });
      if (!ar || !ar.addedCount) {
        if (album === dc.album) dcSetFoot('Không phát được stream Downcode', true);
        return false;
      }
      await call('playlist.setActive', { playlistGuid: guid });
      await call('playlist.playTrack', { playlistGuid: guid, index: 0 });
      if (album === dc.album) { dcSetFoot('Đang phát: ' + t.title); dcPump(); }
      dcUpdatePlayingMarks();
      return true;
    }
    if (dcStream && dcStream.mode === 'cache') cp = dcStream.path;
    if (!cp) cp = await dcDownloadFile(album, t);
    if (req !== dc.playReq) return false;
    if (!cp) {`;

  if (!html.includes(dcNeedle)) throw new Error('dcPlay block not found');
  html = html.replace(dcNeedle, dcRepl);

  html = html.replace(
    `    else { b.textContent = 'BUFFER ' + ready + '/' + total; b.title = 'Đã buffer trước ' + ready + '/' + total + ' bài liền kề'; }`,
    `    else if (typeof isStrPath === 'function' && isStrPath(curRaw)) { b.textContent = '⚡ STREAM'; b.title = 'Đang phát progressive stream + đệm nền'; }
    else { b.textContent = 'BUFFER ' + ready + '/' + total; b.title = 'Đã buffer trước ' + ready + '/' + total + ' bài liền kề'; }`,
  );

  return html;
}

for (const p of indexPaths) {
  const html = patch(fs.readFileSync(p, 'utf8'));
  fs.writeFileSync(p, html);
  console.log('patched', p);
}