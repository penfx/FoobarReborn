  // ======================= Archive.org online music =======================
  const IA_PL_NAME = 'Archive.org';
  const IA_ADD_PL_NAME = 'Danh sách Archive.org';
  const sideTabsEl = $('sideTabs');
  const iaPanel = $('iaPanel'), iaSearch = $('iaSearch'), iaClear = $('iaClear'), iaChips = $('iaChips');
  const iaResultsView = $('iaResultsView'), iaResults = $('iaResults');
  const iaItemView = $('iaItemView'), iaBack = $('iaBack'), iaTracks = $('iaTracks');
  const iaFootMsg = $('iaFootMsg'), iaFootR = $('iaFootR');
  const iaPlayAll = $('iaPlayAll'), iaAddAll = $('iaAddAll');

  // ---- persisted stream metadata, keyed by normalized stream URL ----
  const IA_STORE_KEY = 'amv.archiveMetaByUrl';
  let archiveMetaByUrl = {};
  try { archiveMetaByUrl = JSON.parse(localStorage.getItem(IA_STORE_KEY) || '{}') || {}; } catch (e) { archiveMetaByUrl = {}; }
  try {
    for (const k of Object.keys(archiveMetaByUrl)) {
      const e = archiveMetaByUrl[k];
      if (!e || typeof e !== 'object') continue;
      if (typeof e.title === 'string') e.title = decodeDisplayText(e.title);
      if (typeof e.artist === 'string') e.artist = decodeDisplayText(e.artist);
      if (typeof e.album === 'string') e.album = decodeDisplayText(e.album);
    }
  } catch (e) {}
  function iaDecode(s) {
    s = String(s || '');
    try { return decodeURIComponent(s); } catch (e) {
      return s.replace(/%([0-9a-f]{2})/gi, (m, h) => { try { return decodeURIComponent(m); } catch (e2) { return m; } });
    }
  }
  function iaKey(u) {
    let s = String(u || '').trim();
    if (typeof getOriginalUrl === 'function' && typeof isBufPath === 'function' && isBufPath(s)) s = getOriginalUrl(s);
    if (typeof isStrPath === 'function' && isStrPath(s) && typeof getOriginalUrl === 'function') s = getOriginalUrl(s);
    if (!/^https?:\/\//i.test(s)) return '';
    s = s.replace(/^http:\/\//i, 'https://').split('#')[0];
    return iaDecode(s);
  }
  function archiveMetaFor(path) {
    const k = iaKey(path);
    if (!k) return null;
    if (archiveMetaByUrl[k]) return archiveMetaByUrl[k];
    // tolerate "+" used as space in some pasted links
    const k2 = k.replace(/\+/g, ' ');
    return archiveMetaByUrl[k2] || null;
  }
  // Caps keep this map well inside the ~5 MB WebKit localStorage quota shared by every key.
  const IA_META_MAX = 1800;
  const IA_META_KEEP = 1500;
  function saveArchiveMeta() {
    try {
      const keys = Object.keys(archiveMetaByUrl);
      if (keys.length > IA_META_MAX) {
        keys.sort((a, b) => ((archiveMetaByUrl[a] || {}).at || 0) - ((archiveMetaByUrl[b] || {}).at || 0));
        for (const k of keys.slice(0, keys.length - IA_META_KEEP)) delete archiveMetaByUrl[k];
      }
      localStorage.setItem(IA_STORE_KEY, JSON.stringify(archiveMetaByUrl));
    } catch (e) {}
  }
  if (Object.keys(archiveMetaByUrl).length > IA_META_MAX) saveArchiveMeta();
  function isRemotePath(p) {
    if (typeof isStrPath === 'function' && isStrPath(p)) return true;
    if (typeof isBufPath === 'function' && isBufPath(p)) return /^https?:\/\//i.test(getOriginalUrl(p));
    return /^https?:\/\//i.test(String(p || ''));
  }

  // ---- real embedded tags for Archive.org tracks (cache: appleMusicCD_iaTagCache_v1) ----
  const IA_TAG_KEY = 'appleMusicCD_iaTagCache_v1';
  const IA_TAG_MAX = 5000;
  let iaTagCache = {};
  try {
    const v = JSON.parse(localStorage.getItem(IA_TAG_KEY) || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of Object.keys(v)) {
        const e = v[k];
        if (e && typeof e === 'object' && typeof e.title === 'string' && e.title.trim()) {
          const title = decodeDisplayText(e.title.trim());
          if (title) iaTagCache[k] = { title, artist: decodeDisplayText(String(e.artist || '').trim()), album: decodeDisplayText(String(e.album || '').trim()), at: Number(e.at) || 0 };
        }
      }
    }
  } catch (e) { iaTagCache = {}; }
  function saveIaTagCache() {
    try {
      const keys = Object.keys(iaTagCache);
      if (keys.length > IA_TAG_MAX) {
        keys.sort((a, b) => (iaTagCache[a].at || 0) - (iaTagCache[b].at || 0));
        for (const k of keys.slice(0, keys.length - IA_TAG_MAX)) delete iaTagCache[k];
      }
      localStorage.setItem(IA_TAG_KEY, JSON.stringify(iaTagCache));
    } catch (e) {}
  }
  if (Object.keys(iaTagCache).length > IA_TAG_MAX) saveIaTagCache();
  function iaIsGenericTitle(title, name) {
    const raw = String(title || '').replace(/\s+/g, ' ').trim();
    if (!raw) return true;
    if (/^https?:\/\//i.test(raw)) return true;
    const t = decodeDisplayText(raw).replace(/\s+/g, ' ').trim();
    let base = '';
    try { base = decodeDisplayText(String(name || '').split(/[?#]/)[0].split('/').pop() || ''); } catch (e) { base = ''; }
    const stem = iaStripExt(base);
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const nr = norm(raw), nt = norm(t);
    if (base) {
      const b = norm(base), st = norm(stem), cl = norm(iaCleanTrackTitle(base));
      if (nr === b || nr === st || nr === cl || nt === b || nt === st || nt === cl) return true;
    }
    if (/^track[\s._-]*\d+$/i.test(t)) return true;
    if (/^\d{1,3}$/.test(t)) return true;
    if (/^\d{1,3}\s*[-–—]\s*(?:track[\s._-]*\d+)?$/i.test(t)) return true;
    if (/^[0-9a-f]{16}$/i.test(t) || /^[0-9a-f]{8}-[0-9a-f]{6,8}$/i.test(t)) return true;
    return false;
  }
  function iaTagKeysForTrack(t, id) {
    const keys = [];
    if (!t) return keys;
    const add = (k) => { k = iaKey(k); if (k && !keys.includes(k)) keys.push(k); };
    add(t.url);
    if (id) for (const n of (t.names || [t.name])) add(iaFileUrl(id, n));
    return keys;
  }
  function iaTagLookup(keys) {
    for (const k of keys) {
      const e = k && iaTagCache[k];
      if (e && e.title) return e;
    }
    return null;
  }
  function iaTagLookupForTrack(t, id) { return iaTagLookup(iaTagKeysForTrack(t, id)); }
  function iaTagLookupForUrl(url) {
    const keys = [];
    const add = (k) => { k = iaKey(k); if (k && !keys.includes(k)) keys.push(k); };
    add(url);
    const vars = typeof iaVariantsOf === 'function' ? iaVariantsOf(url) : null;
    if (vars) for (const v of vars) add(v.url);
    return iaTagLookup(keys);
  }
  function iaTagStore(key, tag) {
    key = iaKey(key);
    const title = decodeDisplayText(String(tag && tag.title || '').trim());
    if (!key || !title) return null;
    const rec = { title, artist: decodeDisplayText(String(tag.artist || '').trim()), album: decodeDisplayText(String(tag.album || '').trim()), at: Date.now() };
    const prev = iaTagCache[key];
    if (prev && prev.title === rec.title && prev.artist === rec.artist && prev.album === rec.album) return prev;
    iaTagCache[key] = rec;
    saveIaTagCache();
    return rec;
  }
  function iaApplyTagCacheToTracks(tracks, id) {
    if (!Array.isArray(tracks)) return;
    for (const t of tracks) {
      if (!t || t.iaTitleExplicit) continue;
      const tag = iaTagLookupForTrack(t, id);
      if (!tag) continue;
      if (tag.title) t.title = decodeDisplayText(tag.title);
      if (!t.artist && tag.artist) t.artist = decodeDisplayText(tag.artist);
      if (!t.album && tag.album) t.album = decodeDisplayText(tag.album);
    }
  }
  function iaApplyResolvedTag(origUrl, tag) {
    try {
      const key = iaKey(origUrl);
      const title = decodeDisplayText(String(tag && tag.title || '').trim());
      if (!key || !title) return;
      const artist = decodeDisplayText(String(tag.artist || '').trim()), album = decodeDisplayText(String(tag.album || '').trim());
      const hitKeys = new Set([key]);
      const it = ia.item;
      if (it && Array.isArray(it.tracks)) {
        const changed = [];
        it.tracks.forEach((t, i) => {
          if (!t) return;
          const tKeys = iaTagKeysForTrack(t, it.id);
          if (!tKeys.includes(key)) return;
          for (const k of tKeys) hitKeys.add(k);
          if (t.iaTitleExplicit) return;
          let ch = false;
          if (t.title !== title) { t.title = title; ch = true; }
          if (!t.artist && artist) { t.artist = artist; ch = true; }
          if (!t.album && album) { t.album = album; ch = true; }
          if (ch) changed.push(i);
        });
        if (changed.length) {
          for (const el of iaTracks.querySelectorAll('.iaTrk')) {
            const i = parseInt(el.dataset.i, 10);
            if (!changed.includes(i)) continue;
            const t = it.tracks[i];
            const tt = el.querySelector('.tt'); if (tt) tt.textContent = decodeDisplayText(t.title);
            el.title = decodeDisplayText(t.name) + (t.artist ? ' — ' + decodeDisplayText(t.artist) : '');
          }
          try { updateIaFavMarks(); } catch (e) {}
        }
      }
      const q = activeArchiveQueue;
      if (q && Array.isArray(q.items)) {
        for (const item of q.items) {
          if (!item || !item.url) continue;
          let hit = hitKeys.has(iaKey(item.url));
          if (!hit) {
            const vars = typeof iaVariantsOf === 'function' ? iaVariantsOf(item.url) : null;
            hit = !!(vars && vars.some((v) => hitKeys.has(iaKey(v.url))));
          }
          if (!hit || item.explicitTitle) continue;
          if (title && (!item.title || iaIsGenericTitle(item.title, item.url))) item.title = title;
          if (!item.artist && artist) item.artist = artist;
          if (!item.album && album) item.album = album;
        }
      }
      let metaChanged = false;
      for (const k of hitKeys) {
        const am = archiveMetaByUrl[k];
        if (!am) continue;
        if (!am.title || (!am.explicitTitle && iaIsGenericTitle(am.title, k))) { am.title = title; metaChanged = true; }
        if (!am.artist && artist) { am.artist = artist; metaChanged = true; }
        if (!am.album && album) { am.album = album; metaChanged = true; }
      }
      if (metaChanged) saveArchiveMeta();
      try {
        if (typeof pl !== 'undefined' && pl && Array.isArray(pl.rows)) {
          let plChanged = false;
          for (const r of pl.rows) {
            if (!r) continue;
            const rawP = String(r.absolutePath || r.path || '');
            const rk = rawP ? iaKey(getOriginalUrl(rawP)) : '';
            if (!rk || !hitKeys.has(rk)) continue;
            if ((!r.title || iaLooksRaw(r.title, rawP)) && r.title !== title) { r.title = title; plChanged = true; }
            if (!r.artist && artist) { r.artist = artist; plChanged = true; }
            if (!r.album && album) { r.album = album; plChanged = true; }
            if (plChanged) r.search = foldText(r.title + ' ' + r.artist + ' ' + r.album + ' ' + (r._folder || ''));
          }
          if (plChanged) {
            if (typeof favMode !== 'undefined' && favMode) renderFavList();
            else applyFilter();
          }
        }
      } catch (e) {}
    } catch (e) {}
  }
  function iaCapturePlaybackTag(t) {
    try {
      if (!t || state === 'stopped') return;
      const raw = String(t.absolutePath || t.path || t.handle || '');
      if (!raw) return;
      const orig = getOriginalUrl(raw);
      if (!/^https?:\/\/(?:[a-z0-9-]+\.)*archive\.org\//i.test(orig)) return;
      const key = iaKey(orig);
      if (!key) return;
      const title = decodeDisplayText(String(t.title || '').trim());
      if (!title || iaIsGenericTitle(title, orig) || iaIsGenericTitle(title, raw) || (typeof iaLooksRaw === 'function' && iaLooksRaw(title, raw))) return;
      const tag = { title, artist: decodeDisplayText(String(t.artist || '').trim()), album: decodeDisplayText(String(t.album || '').trim()) };
      iaTagStore(key, tag);
      iaApplyResolvedTag(key, tag);
    } catch (e) {}
  }
  function iaSkipTagEnrich(key, meta) {
    const real = (title, name) => { const s = String(title || '').trim(); return !!(s && !iaIsGenericTitle(s, name || key)); };
    const it = ia.item;
    if (it && Array.isArray(it.tracks)) {
      for (const t of it.tracks) {
        if (!t || !iaTagKeysForTrack(t, it.id).includes(key)) continue;
        if (t.iaTitleExplicit || real(t.title, t.url)) return true;
      }
    }
    const q = activeArchiveQueue;
    if (q && Array.isArray(q.items)) {
      for (const item of q.items) {
        if (!item || !item.url) continue;
        let hit = iaKey(item.url) === key;
        if (!hit) { const vars = typeof iaVariantsOf === 'function' ? iaVariantsOf(item.url) : null; hit = !!(vars && vars.some((v) => iaKey(v.url) === key)); }
        if (hit && (item.explicitTitle || real(item.title, item.url))) return true;
      }
    }
    if (meta && real(meta.title, key)) return true;
    const am = archiveMetaFor(key);
    return !!(am && real(am.title, key));
  }
  const iaTagTried = new Set();
  let iaTagSeq = 0;
  const IA_TAG_SCRIPT = String.raw`import sys, os, json, struct

def _decode_text(enc, b):
    if enc == 0:
        b = b.rstrip(b'\x00')
        if any(c >= 128 for c in b):
            try: return b.decode('utf-8')
            except Exception: pass
        return b.decode('latin1', 'replace')
    if enc == 1:
        if len(b) % 2: b = b[:-1]
        if b.startswith(b'\xfe\xff'): s = b[2:].decode('utf-16-be', 'replace')
        elif b.startswith(b'\xff\xfe'): s = b[2:].decode('utf-16-le', 'replace')
        else: s = b.decode('utf-16', 'replace')
        return s.rstrip('\x00')
    if enc == 2:
        if len(b) % 2: b = b[:-1]
        return b.decode('utf-16-be', 'replace').rstrip('\x00')
    return b.decode('utf-8', 'replace').rstrip('\x00')

def _syncsafe(b):
    return ((b[0] & 0x7f) << 21) | ((b[1] & 0x7f) << 14) | ((b[2] & 0x7f) << 7) | (b[3] & 0x7f)

def _read_flac(f):
    if f.read(4) != b'fLaC': return None
    for _ in range(256):
        h = f.read(4)
        if len(h) < 4: break
        last = h[0] & 0x80
        typ = h[0] & 0x7f
        n = (h[1] << 16) | (h[2] << 8) | h[3]
        if typ == 4:
            if n <= 0 or n > (8 << 20): return None
            d = f.read(n)
            if len(d) < n or len(d) < 8: return None
            p = 0
            vlen = struct.unpack_from('<I', d, p)[0]; p += 4 + vlen
            if p + 4 > len(d): return None
            cnt = struct.unpack_from('<I', d, p)[0]; p += 4
            tags = {}
            for _ in range(cnt):
                if p + 4 > len(d): break
                clen = struct.unpack_from('<I', d, p)[0]; p += 4
                if p + clen > len(d) or clen > (1 << 20): break
                s = d[p:p + clen].decode('utf-8', 'replace'); p += clen
                if '=' in s:
                    k, v = s.split('=', 1)
                    k = k.strip().upper()
                    if k in ('TITLE', 'ARTIST', 'ALBUM') and k not in tags:
                        tags[k] = v.strip()
            return tags
        if last: break
        f.seek(n, 1)
    return None

def _read_id3(f):
    h = f.read(10)
    if len(h) < 10 or h[:3] != b'ID3': return None
    ver, flags, size = h[3], h[5], _syncsafe(h[6:10])
    if size <= 0 or size > (16 << 20): return None
    d = f.read(size)
    if len(d) < size: return None
    if flags & 0x80: d = d.replace(b'\xff\x00', b'\xff')
    p = 0
    if (ver == 3 or ver == 4) and (flags & 0x40) and len(d) >= 4:
        es = struct.unpack_from('>I', d, 0)[0] if ver == 3 else _syncsafe(d[:4])
        p = (4 + es) if ver == 3 else max(es, 4)
    ids = {'TIT2': 'TITLE', 'TPE1': 'ARTIST', 'TALB': 'ALBUM', 'TT2': 'TITLE', 'TP1': 'ARTIST', 'TAL': 'ALBUM'}
    tags = {}
    while p < len(d):
        if ver == 2:
            if p + 6 > len(d): break
            fid = d[p:p + 3].decode('latin1')
            if not fid.strip('\x00'): break
            fs = (d[p + 3] << 16) | (d[p + 4] << 8) | d[p + 5]
            hdr = 6
        else:
            if p + 10 > len(d): break
            fid = d[p:p + 4].decode('latin1')
            if not fid.strip('\x00'): break
            raw = d[p + 4:p + 8]
            fs = _syncsafe(raw) if ver == 4 else struct.unpack('>I', raw)[0]
            hdr = 10
        p += hdr
        if fs <= 0 or p + fs > len(d): break
        if fid in ids:
            val = _decode_text(d[p], d[p + 1:p + fs]).strip('\x00 ').strip()
            if val and ids[fid] not in tags: tags[ids[fid]] = val
        p += fs
    return tags if tags else None

def _mp4_walk(f, start, end, tags, depth=0):
    if depth > 8: return
    pos = start
    while pos + 8 <= end:
        f.seek(pos)
        h = f.read(8)
        if len(h) < 8: break
        size = struct.unpack('>I', h[:4])[0]
        typ = h[4:8]
        hdr = 8
        if size == 1:
            ext = f.read(8)
            if len(ext) < 8: break
            size = struct.unpack('>Q', ext)[0]
            hdr = 16
        elif size == 0:
            size = end - pos
        if size < hdr or pos + size > end: break
        if typ in (b'moov', b'udta'):
            _mp4_walk(f, pos + hdr, pos + size, tags, depth + 1)
        elif typ == b'meta':
            _mp4_walk(f, pos + hdr + 4, pos + size, tags, depth + 1)
        elif typ == b'ilst':
            _mp4_walk(f, pos + hdr, pos + size, tags, depth + 1)
        elif typ in (b'\xa9nam', b'\xa9ART', b'\xa9alb'):
            q = pos + hdr
            while q + 8 <= pos + size:
                f.seek(q)
                ch = f.read(8)
                if len(ch) < 8: break
                csz = struct.unpack('>I', ch[:4])[0]
                ctyp = ch[4:8]
                chdr = 8
                if csz == 1:
                    ext = f.read(8)
                    if len(ext) < 8: break
                    csz = struct.unpack('>Q', ext)[0]
                    chdr = 16
                if csz < chdr or q + csz > pos + size: break
                if ctyp == b'data' and csz > chdr + 8:
                    f.seek(q + chdr + 8)
                    raw = f.read(min(csz - chdr - 8, 65536)).rstrip(b'\x00')
                    val = raw.decode('utf-8', 'replace').strip()
                    key = {b'\xa9nam': 'TITLE', b'\xa9ART': 'ARTIST', b'\xa9alb': 'ALBUM'}[typ]
                    if val and key not in tags: tags[key] = val
                q += csz
        pos += size

def read_tags(path):
    tags = {}
    with open(path, 'rb') as f:
        f.seek(0, 2); fsize = f.tell(); f.seek(0)
        head = f.read(12); f.seek(0)
        if head[:4] == b'fLaC':
            tags = _read_flac(f) or {}
        elif head[:3] == b'ID3':
            tags = _read_id3(f) or {}
        elif head[4:8] == b'ftyp':
            _mp4_walk(f, 0, fsize, tags)
    out = {}
    for k in ('TITLE', 'ARTIST', 'ALBUM'):
        v = str(tags.get(k) or '').strip()
        if v: out[k.lower()] = v
    return out

def main():
    tags = read_tags(sys.argv[1])
    if tags.get('title'):
        with open(sys.argv[2], 'w', encoding='utf-8') as w:
            json.dump(tags, w, ensure_ascii=True)

if __name__ == '__main__':
    try: main()
    except Exception: pass
`;
  async function iaReadAudioTags(path) {
    const out = '/tmp/amv-tag-' + Date.now().toString(36) + '-' + (++iaTagSeq) + '.json';
    try {
      const py = (typeof amvResolvePython3 === 'function') ? await amvResolvePython3() : null;
      const exe = (py && py.exe) || '/usr/bin/python3';
      const pyArgs = (py && Array.isArray(py.args)) ? py.args : [];
      let spawnFailed = false;
      Promise.resolve(call('shell.spawn', { executable: exe, args: pyArgs.concat(['-S', '-c', IA_TAG_SCRIPT, bufNormPath(path), out]), waitForExitMs: 0 }))
        .then((sp) => { if (!sp) spawnFailed = true; }, () => { spawnFailed = true; });
      let txt = '';
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        try {
          const r = await call('file.read', { path: out });
          if (r && typeof r.content === 'string' && r.content.trim()) { txt = r.content.trim(); break; }
        } catch (e) {}
        if (spawnFailed) break;
        await new Promise((res) => setTimeout(res, 60));
      }
      if (!txt) return null;
      const tag = JSON.parse(txt);
      return tag && typeof tag === 'object' ? tag : null;
    } catch (e) { return null; }
    finally { try { await call('file.delete', { path: out, moveToTrash: false }); } catch (e) {} }
  }
  function iaTagEnrichFromBuffer(url, cachePath, meta) {
    try {
      const key = iaKey(url);
      if (!key || !/^https?:\/\/(?:[a-z0-9-]+\.)*archive\.org\//i.test(key)) return;
      if (iaTagLookupForUrl(key) || iaTagTried.has(key)) return;
      if (iaSkipTagEnrich(key, meta || {})) return;
      iaTagTried.add(key);
      iaReadAudioTags(cachePath).then((tag) => {
        try {
          if (!tag || !tag.title) return;
          const title = decodeDisplayText(String(tag.title).trim());
          if (!title || iaIsGenericTitle(title, key)) return;
          const rec = { title, artist: decodeDisplayText(String(tag.artist || '').trim()), album: decodeDisplayText(String(tag.album || '').trim()) };
          iaTagStore(key, rec);
          iaApplyResolvedTag(key, rec);
        } catch (e) {}
      }).catch(() => {});
    } catch (e) {}
  }

  // ---- Archive.org URL helpers ----
  function iaEncodePath(name) { return String(name || '').split('/').map(encodeURIComponent).join('/'); }
  function iaFileUrl(id, name) { return 'https://archive.org/download/' + encodeURIComponent(id) + '/' + iaEncodePath(name); }
  function iaThumbUrl(id) { return 'https://archive.org/services/img/' + encodeURIComponent(id); }
  function iaStr(v) { return Array.isArray(v) ? v.filter(Boolean).join(', ') : (v == null ? '' : String(v)); }

  function parseArchiveInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const m = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*archive\.org\/(?:details|download|metadata|embed|stream)\/([^?#]+)\/?(?:[?#].*)?$/i.exec(s);
    if (m) {
      const parts = m[1].split('/');
      const dec = (x) => iaDecode(String(x).replace(/\+/g, ' '));
      const id = dec(parts[0]);
      const file = parts.slice(1).map(dec).join('/');
      return id ? { type: 'item', id, file } : null;
    }
    if (/archive\.org/i.test(s) && /^https?:\/\//i.test(s)) {
      try {
        const u = new URL(s);
        const q = u.searchParams.get('query') || u.searchParams.get('q');
        if (q) return { type: 'search', q };
      } catch (e) {}
      return { type: 'search', q: s };
    }
    if (!/\s/.test(s) && /^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(s) && /[._]/.test(s) && !/^\d+(\.\d+)?$/.test(s)) {
      return { type: 'maybeItem', id: s };
    }
    return { type: 'search', q: s };
  }

  async function iaGetJson(url) {
    const r = await amvHttpGet(url, { async: true, timeout: 8000, headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)' } });
    if (!r) return { error: T('ia.networkError') };
    if (r.status !== 200 || !r.body) return { error: T('ia.httpError', { status: r.status }) };
    try { return { data: JSON.parse(r.body) }; } catch (e) { return { error: T('ia.badData') }; }
  }

  // ---- track selection: prefer lossless originals, hide generated derivatives ----
  const IA_AUDIO_EXT = ['flac', 'wav', 'wave', 'aif', 'aiff', 'aifc', 'alac', 'ape', 'wv', 'm4a', 'mp4', 'mp3', 'ogg', 'oga', 'opus', 'wma', 'shn', 'dsf', 'dff', 'dsd', 'iso'];
  const IA_EXT_RANK = { dsf: 0, dff: 0, dsd: 0, flac: 1, iso: 1, wav: 2, wave: 2, alac: 3, aif: 4, aiff: 4, aifc: 4, ape: 5, wv: 5, shn: 5, m4a: 6, mp4: 6, mp3: 7, opus: 8, ogg: 9, oga: 9, wma: 10 };
  const IA_SACD_RE = /\b(?:sacd|dsd\d*|dsf|dff|super[\s_-]*audio)\b/i;
  function iaExt(name) { const m = /\.([a-z0-9]{2,5})$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }
  function iaIsSacdIso(files, meta) {
    const list = Array.isArray(files) ? files : [];
    for (const f of list) {
      if (!f || !f.name) continue;
      const e = iaExt(f.name);
      if (e === 'dsf' || e === 'dff' || e === 'dsd') return true;
      if (e === 'iso' && IA_SACD_RE.test(String(f.format || ''))) return true;
    }
    const md = meta && typeof meta === 'object' ? meta : {};
    const parts = [];
    for (const k of ['title', 'description', 'subject', 'format', 'creator']) {
      const v = md[k];
      if (Array.isArray(v)) parts.push(v.filter(Boolean).join(' '));
      else if (v != null && v !== '') parts.push(String(v));
    }
    return IA_SACD_RE.test(parts.join(' '));
  }
  function iaAudioFileAllowed(f, files, meta) {
    if (!f || !f.name) return false;
    const e = iaExt(f.name);
    if (!IA_AUDIO_EXT.includes(e) || /_spectrogram\./i.test(f.name)) return false;
    if (e === 'iso') return iaIsSacdIso(files, meta);
    return true;
  }
  function iaIsLossless(f) {
    const e = iaExt(f.name), fmt = String(f.format || '').toLowerCase();
    if (['flac', 'wav', 'wave', 'aif', 'aiff', 'aifc', 'alac', 'ape', 'wv', 'shn', 'dsf', 'dff', 'dsd', 'iso'].includes(e)) return true;
    if ((e === 'm4a' || e === 'mp4') && /alac|lossless/.test(fmt)) return true;
    return false;
  }
  function iaFmtLabel(f) {
    const e = iaExt(f.name), fmt = String(f.format || '').toLowerCase(), rawFmt = String(f.format || '').trim().toUpperCase();
    if (e === 'dsf') return 'DSF';
    if (e === 'dff') return 'DFF';
    if (e === 'dsd') return 'DSD';
    if (e === 'iso') return 'ISO';
    if (!IA_AUDIO_EXT.includes(e)) {
      if (/\bISO\b/.test(rawFmt)) return 'ISO';
      if (/\b(?:DSDIFF|DFF)\b/.test(rawFmt)) return 'DFF';
      if (/\bDSF\b/.test(rawFmt)) return 'DSF';
      if (/\b(?:DSD\d*|SACD)\b/.test(rawFmt)) return 'DSD';
    }
    if (e === 'flac' || /flac/.test(fmt) && e !== 'wav') return 'FLAC';
    if (e === 'wav' || e === 'wave') return 'WAV';
    if (['aif', 'aiff', 'aifc'].includes(e)) return 'AIFF';
    if (e === 'alac' || ((e === 'm4a' || e === 'mp4') && /alac|lossless/.test(fmt))) return 'ALAC';
    if (e === 'ape') return 'APE';
    if (e === 'wv') return 'WV';
    if (e === 'shn') return 'SHN';
    if (e === 'm4a' || e === 'mp4') return 'AAC';
    if (e === 'mp3') return 'MP3';
    if (e === 'opus' || /opus/.test(fmt)) return 'OPUS';
    if (e === 'ogg' || e === 'oga') return 'OGG';
    return e.toUpperCase();
  }
  function iaStripExt(name) { return String(name || '').replace(/\.[a-z0-9]{2,5}$/i, ''); }
  function iaCleanTrackTitle(name) {
    let t = iaStripExt(decodeDisplayText(String(name || '').split('/').pop() || ''));
    t = t.replace(/^\s*\d{1,3}\s*[.\-_)]+\s*/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return t || iaStripExt(decodeDisplayText(name));
  }
  function iaTrackSortKey(f) {
    const tr = parseInt(String(f.track || '').split('/')[0], 10);
    return Number.isFinite(tr) ? tr : NaN;
  }
  function naturalCmp(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }

  // ---- audio quality selector (Archive.org) ----
  const IA_Q_KEY = 'appleMusicCD_iaQuality_v1';
  const IA_Q_MODES = ['lossless', 'high', 'light'];
  let iaQuality = 'lossless';
  try { const q = localStorage.getItem(IA_Q_KEY); if (IA_Q_MODES.includes(q)) iaQuality = q; } catch (e) {}
  function iaQualityStem(k) {
    let b = String(k || '').split('/').pop();
    b = iaStripExt(b);
    b = b.replace(/[ _.-]*(64|128|160|192|256|320)?\s*kb(ps)?$/i, '').replace(/[ _.-]*vbr$/i, '').replace(/[ _.-]*(\d{2,3})k$/i, '');
    return b.replace(/\s+/g, ' ').trim().toLowerCase();
  }
  const IA_LOSSLESS_PREF = { dsf: 0, dff: 0, dsd: 0, iso: 1, flac: 1, alac: 2, wav: 3, wave: 3, ape: 4, aif: 5, aiff: 5, aifc: 5, wv: 6, shn: 6 };
  function iaLosslessRank(f) {
    const e = iaExt(f.name);
    if ((e === 'm4a' || e === 'mp4') && iaIsLossless(f)) return 1;
    if (e === 'alac') return 1;
    return IA_LOSSLESS_PREF[e] ?? 9;
  }
  const IA_LOSSY_PREF = { mp3: 0, m4a: 1, mp4: 1, aac: 1, ogg: 2, oga: 2, opus: 3, wma: 4 };
  function iaNum(v) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; }
  function iaPickLossless(arr) {
    const ll = arr.filter(iaIsLossless);
    const pool = (ll.length ? ll : arr).slice();
    pool.sort((a, b) => {
      if (ll.length) { const d = iaLosslessRank(a) - iaLosslessRank(b); if (d) return d; }
      else { const d = (IA_EXT_RANK[iaExt(a.name)] ?? 20) - (IA_EXT_RANK[iaExt(b.name)] ?? 20); if (d) return d; }
      const oa = a.source === 'original' ? 0 : 1, ob = b.source === 'original' ? 0 : 1;
      if (oa !== ob) return oa - ob;
      return iaNum(b.size) - iaNum(a.size);
    });
    return pool[0];
  }
  function iaPickVariant(arr, mode) {
    if (!arr || !arr.length) return null;
    if (mode === 'lossless') return iaPickLossless(arr);
    const lossy = arr.filter((f) => !iaIsLossless(f));
    if (mode === 'high') {
      if (!lossy.length) return iaPickLossless(arr);
      const pool = lossy.slice();
      pool.sort((a, b) => {
        const d = iaNum(b.bitrate) - iaNum(a.bitrate);
        if (d) return d;
        const pa = IA_LOSSY_PREF[iaExt(a.name)] ?? 9, pb = IA_LOSSY_PREF[iaExt(b.name)] ?? 9;
        if (pa !== pb) return pa - pb;
        return iaNum(b.size) - iaNum(a.size);
      });
      return pool[0];
    }
    // light: smallest lossy file, prefer mp3/opus/ogg/m4a
    const pref = lossy.filter((f) => ['mp3', 'opus', 'ogg', 'oga', 'm4a', 'mp4'].includes(iaExt(f.name)));
    const pool = (pref.length ? pref : (lossy.length ? lossy : arr)).slice();
    pool.sort((a, b) => {
      const sa = iaNum(a.size) || Infinity, sb = iaNum(b.size) || Infinity;
      if (sa !== sb) return sa - sb;
      return (iaNum(a.bitrate) || 9999) - (iaNum(b.bitrate) || 9999);
    });
    return pool[0];
  }
  function iaQualityLabel(q) { return q === 'high' ? T('ia.q.high') : q === 'light' ? T('ia.q.light') : T('ia.q.lossless'); }
  function iaQualityTitle(q) { return q === 'high' ? T('ia.q.highTitle') : q === 'light' ? T('ia.q.lightTitle') : T('ia.q.losslessTitle'); }
  function iaMakeQualitySel() {
    const w = document.createElement('div');
    w.className = 'iaQSel glass';
    w.setAttribute('role', 'radiogroup');
    w.setAttribute('aria-label', T('ia.qualityAria'));
    for (const q of IA_Q_MODES) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.q = q; b.textContent = iaQualityLabel(q);
      b.title = iaQualityTitle(q);
      b.addEventListener('click', () => setIaQuality(q));
      w.appendChild(b);
    }
    return w;
  }
  function paintIaQualitySel() {
    for (const w of document.querySelectorAll('.iaQSel')) {
      w.setAttribute('aria-label', T('ia.qualityAria'));
      for (const b of w.querySelectorAll('button')) {
        const on = b.dataset.q === iaQuality;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.textContent = iaQualityLabel(b.dataset.q);
        b.title = iaQualityTitle(b.dataset.q);
      }
    }
  }
  function setIaQuality(q) {
    if (!IA_Q_MODES.includes(q)) return;
    iaQuality = q;
    try { localStorage.setItem(IA_Q_KEY, q); } catch (e) {}
    paintIaQualitySel();
    const it = ia.item;
    if (it && Array.isArray(it.files)) {
      const tracks = iaPickTracks(it.files, it.meta);
      for (const t of tracks) t.url = iaFileUrl(it.id, t.name);
      it.tracks = tracks;
      renderIaItem();
      if (typeof rememberIaTracks === 'function') rememberIaTracks(it, tracks);
      if (typeof bufBrowseAlbum === 'function' && ia.view === 'item' && ia.tab === 'ia') bufBrowseAlbum(it);
      if (typeof scheduleBufWindow === 'function') scheduleBufWindow(600);
    }
  }
  function iaPickTracks(files, meta) {
    const audio = (files || []).filter((f) => iaAudioFileAllowed(f, files, meta));
    const groups = new Map();
    for (const f of audio) {
      const k = f.original || f.name;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    }
    // merge groups whose stem matches after stripping derivative suffixes (_64kb, _vbr, ...)
    const merged = new Map();
    for (const [k, arr] of groups) {
      const sk = iaQualityStem(k);
      if (!merged.has(sk)) merged.set(sk, { key: k, arr: [] });
      merged.get(sk).arr.push(...arr);
    }
    const out = [];
    for (const [, g] of merged) {
      const arr = g.arr;
      const best = iaPickVariant(arr, iaQuality);
      out.push({ file: best, names: arr.map((f) => f.name), key: g.key, variants: arr.length });
    }
    out.sort((a, b) => {
      const ta = iaTrackSortKey(a.file), tb = iaTrackSortKey(b.file);
      const da = parseInt(a.file.disc || '0', 10) || 0, db = parseInt(b.file.disc || '0', 10) || 0;
      if (da !== db) return da - db;
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
      return naturalCmp(a.key, b.key);
    });
    return out.map((g, i) => {
      const f = g.file;
      const rawTitle = decodeDisplayText(iaStr(f.title).trim());
      const rawArtist = decodeDisplayText(iaStr(f.creator || f.artist).trim());
      return {
        index: i,
        name: f.name,
        names: g.names,
        title: rawTitle || decodeDisplayText(iaCleanTrackTitle(f.name)),
        iaTitleExplicit: !!rawTitle,
        artist: rawArtist,
        album: decodeDisplayText(iaStr(f.album).trim()),
        duration: parseFloat(f.length) || 0,
        size: parseInt(f.size, 10) || 0,
        fmt: iaFmtLabel(f),
        lossless: iaIsLossless(f),
        bitrate: parseInt(f.bitrate, 10) || 0,
        variants: g.variants || 1,
      };
    });
  }
  function iaPickCover(id, files) {
    const imgs = (files || []).filter((f) => {
      if (!f || !f.name || !/\.(jpe?g|png)$/i.test(f.name)) return false;
      if (/spectrogram/i.test(f.name) || /^__ia_thumb/i.test(f.name) || /_thumb\./i.test(f.name)) return false;
      if (['Spectrogram', 'JPEG Thumb', 'Item Tile'].includes(f.format)) return false;
      if (f.source !== 'original') return false;
      return true;
    });
    if (imgs.length) {
      const front = imgs.find((f) => /front|cover|folder/i.test(f.name))
        || imgs.slice().sort((a, b) => (parseInt(b.size, 10) || 0) - (parseInt(a.size, 10) || 0))[0];
      if (front) return iaFileUrl(id, front.name);
    }
    return iaThumbUrl(id);
  }
  function fmtSize(b) {
    if (!b) return '';
    if (b >= 1048576) return (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB';
    return Math.round(b / 1024) + ' KB';
  }
  function fmtCount(n) {
    n = parseInt(n, 10) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K';
    return n ? String(n) : '';
  }

  // ---- state ----
  const ia = {
    tab: 'lib', view: 'results', seq: 0, query: '', page: 1, total: 0, docs: [],
    item: null, lastResultsScroll: 0, busy: false, addBusy: false,
    filters: { cd: false, album: false }, resultsDirty: false,
  };

  function iaSetFoot(msg, err) {
    iaFootMsg.textContent = msg || '';
    iaFootMsg.classList.toggle('err', !!err);
  }
  function iaMsgEl(html, spin) {
    const d = document.createElement('div');
    d.className = 'iaMsg';
    if (spin) { const s = document.createElement('span'); s.className = 'iaSpin'; d.appendChild(s); }
    const t = document.createElement('span'); t.textContent = html; d.appendChild(t);
    return d;
  }
  function iaCoverInto(el, url, fallbackUrl) {
    el.innerHTML = '';
    const ph = document.createElement('span'); ph.className = 'ph'; ph.innerHTML = '&#9835;';
    el.appendChild(ph);
    if (!url && !fallbackUrl) return;
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async'; img.loading = 'lazy';
    img.onload = () => { if (ph.parentNode) ph.remove(); };
    img.onerror = () => {
      if (fallbackUrl && img.getAttribute('src') !== fallbackUrl) { img.src = fallbackUrl; return; }
      img.remove();
    };
    // Load remote cover via art cache when available; show fallback thumbnail first when provided.
    el.appendChild(img);
    const primary = url || fallbackUrl;
    const fb = fallbackUrl && url && fallbackUrl !== url ? fallbackUrl : '';
    if (window.__amvArtCache && typeof window.__amvArtCache.applyToImg === 'function' && primary && window.__amvArtCache.isCacheable(primary)) {
      window.__amvArtCache.applyToImg(img, primary, { placeholder: fb || undefined, fallback: fb || undefined });
    } else {
      img.src = fb || primary || '';
      if (url && fallbackUrl && url !== fallbackUrl) {
        iaCoverDataUrl(url).then((d) => {
          if (d && img.parentNode === el) img.src = d;
        });
      }
    }
  }

  // Guess artist/album from cover file names like "Co Don - Nguyen Anh 9 - 1.jpg" when the item has no creator
  function iaGuessFromCovers(files) {
    for (const f of files || []) {
      if (!f || f.source !== 'original' || !/\.(jpe?g|png)$/i.test(f.name || '') || /^__ia_thumb/i.test(f.name)) continue;
      const base = iaStripExt(f.name.split('/').pop());
      const parts = base.split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
      if (parts.length === 3 && /^\d{1,2}$/.test(parts[2]) && !/^\d+$/.test(parts[1])) return { album: parts[0], artist: parts[1] };
    }
    return null;
  }

  function setSideTab(tab, persist) {
    try {
      if (window.__amvLibraryBrowse && typeof window.__amvLibraryBrowse.close === 'function') window.__amvLibraryBrowse.close();
    } catch (e) {}
    const raw = String(tab || 'lib');
    const t = raw === 'hist' || raw === 'history' ? 'lib' : (raw === 'ia' ? 'ia' : raw === 'dc' ? 'dc' : raw === 'yt' ? 'yt' : 'lib');
    ia.tab = t;
    // Switching side tabs clears any transient Local Files source filter; sidebar Local Files re-applies it after clickTab('lib').
    if (typeof pl !== 'undefined' && pl && pl.source !== 'all' && typeof setSourceFilter === 'function') setSourceFilter('all');
    sideEl.classList.toggle('iaMode', ia.tab === 'ia');
    sideEl.classList.toggle('dcMode', ia.tab === 'dc');
    sideEl.classList.toggle('ytMode', ia.tab === 'yt');
    if (typeof favMode !== 'undefined') sideEl.classList.toggle('favMode', favMode && ia.tab === 'lib');
    for (const b of sideTabsEl.querySelectorAll('.seg')) b.classList.toggle('on', b.dataset.tab === ia.tab);
    if (persist !== false) {
      try {
        if (raw === 'hist' || raw === 'history') localStorage.setItem('amv.sideTab', 'lib');
        else localStorage.setItem('amv.sideTab', ia.tab);
      } catch (e) {}
    }
    if (ia.tab === 'lib') {
      if (typeof bufBrowseCancel === 'function') bufBrowseCancel();
      if (typeof bufAlbumViewLeave === 'function') bufAlbumViewLeave();
      renderRows(true); updateJump();
    }
    else if (ia.tab === 'dc') {
      if (typeof dcOnShow === 'function') dcOnShow();
      if (typeof dcSubOnPanelShow === 'function') dcSubOnPanelShow();
    }
    else if (ia.tab === 'ia') {
      if (typeof iaSubOnPanelShow === 'function') iaSubOnPanelShow();
    }
    else if (ia.tab === 'yt') {
      if (typeof ytOnShow === 'function') ytOnShow();
    }
    if (ia.tab === 'ia' && !ia.docs.length && !ia.item && !iaResults.childElementCount) renderIaHome();
    else if (ia.tab === 'ia' && ia.view === 'item' && ia.item && typeof bufBrowseAlbum === 'function') bufBrowseAlbum(ia.item);
  }
  sideTabsEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('.seg');
    if (b) setSideTab(b.dataset.tab);
  });

  // ---- Archive.org relevance ranking (all docs kept; closest first) ----
  function iaNormLoose(s) {
    return String(s == null ? '' : s).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }
  function iaNormKeep(s) {
    return String(s == null ? '' : s).normalize('NFC').toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }
  function iaFieldText(doc, keys) {
    if (!doc) return '';
    let out = '';
    for (const k of keys) {
      const v = doc[k];
      if (v != null && v !== '') out += (out ? ' ' : '') + iaStr(v);
    }
    return out;
  }
  function iaTokenCoverage(qToks, hay) {
    if (!qToks.length || !hay) return { matched: 0, cov: 0 };
    const ht = hay.split(' ');
    let matched = 0;
    for (const t of qToks) if (ht.indexOf(t) >= 0) matched++;
    return { matched, cov: matched / qToks.length };
  }
  function iaOrderProx(qToks, hay) {
    const ht = hay.split(' ');
    const pos = [];
    let from = 0;
    for (const t of qToks) {
      const idx = ht.indexOf(t, from);
      if (idx < 0) return { ordered: false, prox: 0 };
      pos.push(idx); from = idx + 1;
    }
    if (pos.length < 2) return { ordered: true, prox: 1 };
    const span = pos[pos.length - 1] - pos[0] + 1;
    return { ordered: true, prox: Math.min(1, qToks.length / span) };
  }
  function iaHasPhrase(hay, phrase) {
    return !!phrase && (' ' + hay + ' ').indexOf(' ' + phrase + ' ') >= 0;
  }
  function iaScoreDoc(doc, query) {
    const qL = iaNormLoose(query);
    if (!qL) return 0;
    const qToks = Array.from(new Set(qL.split(' ')));
    const qK = iaNormKeep(query);
    const n = qToks.length;
    let score = 0;

    // Title: exact > phrase (start bonus) > all tokens (order/proximity) > partial tokens
    const titleRaw = iaFieldText(doc, ['title']);
    const tl = iaNormLoose(titleRaw);
    if (tl) {
      const tk = iaNormKeep(titleRaw);
      if (tl === qL) {
        score += 10000 + (qK && tk === qK ? 50 : 0);
      } else if (iaHasPhrase(tl, qL)) {
        score += 7000 + (tl.indexOf(qL) === 0 ? 800 : 0);
        if (qK && iaHasPhrase(tk, qK)) score += 50;
      } else {
        const { matched, cov } = iaTokenCoverage(qToks, tl);
        if (matched === n) {
          score += 5000;
          const op = iaOrderProx(qToks, tl);
          if (op.ordered) score += 300;
          score += Math.round(200 * op.prox);
          if (qK && tk.indexOf(qK) >= 0) score += 50;
        } else if (matched > 0) {
          score += 1000 + Math.round(3000 * cov);
        }
      }
    }

    // Creator / artist
    const cl = iaNormLoose(iaFieldText(doc, ['creator']));
    if (cl) {
      if (iaHasPhrase(cl, qL)) score += 500;
      else {
        const { matched, cov } = iaTokenCoverage(qToks, cl);
        if (matched === n) score += 450;
        else if (matched > 0) score += 300 + Math.round(150 * cov);
      }
    }

    // Identifier (dashes normalize to spaces)
    const idl = iaNormLoose(iaFieldText(doc, ['identifier']));
    if (idl) {
      if (iaHasPhrase(idl, qL)) score += 150;
      else {
        const { matched, cov } = iaTokenCoverage(qToks, idl);
        if (matched === n) score += 140;
        else if (matched > 0) score += 100 + Math.round(40 * cov);
      }
    }

    // Subject / description (best single field, below identifier tier)
    let meta = 0;
    for (const k of ['subject', 'description']) {
      const fl = iaNormLoose(iaFieldText(doc, [k]));
      if (!fl) continue;
      let s = 0;
      if (iaHasPhrase(fl, qL)) s = 60;
      else {
        const { matched, cov } = iaTokenCoverage(qToks, fl);
        if (matched === n) s = 50;
        else if (matched > 0) s = 20 + Math.round(30 * cov);
      }
      if (s > meta) meta = s;
    }
    score += meta;

    // Small demotion for audiobook / story / speech metadata unless the query itself asks for it
    if (score > 0) {
      const storyHay = iaNormLoose(iaFieldText(doc, ['title', 'creator', 'subject']));
      const m = storyHay.match(IA_STORY_NOISE_RE);
      if (m && !m[0].split(' ').every((t) => qToks.indexOf(t) >= 0)) score = Math.max(0, score - 800);
    }
    return score;
  }
  function iaRankDocs(query, docs) {
    const list = Array.isArray(docs) ? docs : [];
    const scored = list.map((doc, i) => ({
      doc, i,
      score: iaScoreDoc(doc, query),
      dl: Math.max(0, Number(doc && doc.downloads) || 0),
    }));
    scored.sort((a, b) => (b.score - a.score) || (b.dl - a.dl) || (a.i - b.i));
    return scored.map((x) => x.doc);
  }

  // ---- CD / Album filters: server query clauses + client-side safety checks ----
  const IA_CD_RE = /\b(?:compact disc|compact disk|cdr|cdrs|cue|eac|cd|cds|disc|discs|disk|disks|vol|flac|lossless|wav)\b/;
  const IA_CD_FORMAT_RE = /\b(?:flac|24bit flac|apple lossless audio|wav|wave|cue sheet|flac fingerprint|cd)\b/;
  const IA_ALBUM_NOISE_RE = /\b(?:podcast|podcasts|audiobook|audiobooks|audio book|audio books|speech|speeches|spoken word|radio|interview|interviews|lecture|lectures|sermon|sermons|broadcast|broadcasts|newscast|talk show|storytelling|sach noi|sachnoi|truyen)\b/;
  const IA_ALBUM_SINGLE_RE = /\b(?:single|single track|one track|1 track|promo|promotional|preview|teaser)\b/;
  const IA_STORY_NOISE_RE = /\b(?:sach noi|sachnoi|truyen|audiobooks?|audio books?|podcasts?|spoken word|speech|radio show|interview|lecture|sermon)\b/;
  function iaDocIsCd(doc) {
    if (IA_CD_RE.test(iaNormLoose(iaFieldText(doc, ['title', 'identifier', 'subject', 'description'])))) return true;
    return IA_CD_FORMAT_RE.test(iaNormLoose(iaFieldText(doc, ['format'])));
  }
  function iaDocIsAlbum(doc) {
    if (IA_ALBUM_NOISE_RE.test(iaNormLoose(iaFieldText(doc, ['title', 'identifier', 'subject', 'description'])))) return false;
    if (IA_ALBUM_SINGLE_RE.test(iaNormLoose(iaFieldText(doc, ['title', 'identifier'])))) return false;
    return true;
  }
  function iaDocMatchesFilters(doc) {
    if (!doc) return false;
    if (ia.filters.cd && !iaDocIsCd(doc)) return false;
    if (ia.filters.album && !iaDocIsAlbum(doc)) return false;
    return true;
  }
  const IA_CD_META_TERMS = 'cd OR cds OR "compact disc" OR "compact disk" OR eac OR cue OR cdr OR disc OR vol OR flac OR lossless OR wav';
  const IA_CD_FORMAT_TERMS = 'Flac OR "24bit Flac" OR "Apple Lossless Audio" OR WAVE OR "Cue Sheet" OR "Flac FingerPrint"';
  const IA_CD_QUERY = '(title:(' + IA_CD_META_TERMS + ') OR identifier:(' + IA_CD_META_TERMS + ') OR subject:(' + IA_CD_META_TERMS + ') OR description:(' + IA_CD_META_TERMS + ') OR format:(' + IA_CD_FORMAT_TERMS + '))';
  const IA_ALBUM_NOISE_TERMS = 'podcast OR podcasts OR audiobook OR audiobooks OR "audio book" OR "audio books" OR speech OR speeches OR "spoken word" OR radio OR interview OR interviews OR lecture OR lectures OR sermon OR sermons OR broadcast OR broadcasts OR newscast OR "talk show" OR storytelling OR "sach noi" OR "sách nói" OR sachnoi OR truyen OR truyện';
  const IA_ALBUM_SINGLE_TERMS = 'single OR "single track" OR "one track" OR "1 track" OR promo OR promotional OR preview OR teaser';
  const IA_ALBUM_QUERY = 'NOT (text:(' + IA_ALBUM_NOISE_TERMS + ') OR identifier:(' + IA_ALBUM_NOISE_TERMS + ')) AND NOT (title:(' + IA_ALBUM_SINGLE_TERMS + ') OR identifier:(' + IA_ALBUM_SINGLE_TERMS + '))';
  function iaFilterQueryClause() {
    let out = '';
    if (ia.filters.cd) out += ' AND ' + IA_CD_QUERY;
    if (ia.filters.album) out += ' AND ' + IA_ALBUM_QUERY;
    return out;
  }
  function iaFilterLabel() {
    const out = [];
    if (ia.filters.cd) out.push('CD');
    if (ia.filters.album) out.push('Album');
    return out.join(' + ');
  }
  function iaDisplayDocs() {
    return iaRankDocs(ia.query, ia.docs).filter((d) => d && d.identifier && iaDocMatchesFilters(d));
  }
  function iaSetResultsFoot(count) {
    const label = iaFilterLabel();
    iaSetFoot(T('ia.results', { n: count, total: ia.total, extra: (label ? T('ia.resultsFiltered', { label: label }) : '') }));
  }

  const IA_CHIPS = [
    { label: 'Pre-75', q: 'pre 75' },
    { label: 'Nhạc Việt', labelKey: 'ia.chip.viet', q: 'nhac viet' },
    { label: 'Jazz FLAC', q: 'jazz', extra: ' AND (format:(FLAC) OR title:(flac))' },
    { label: 'Classical', q: 'classical' },
    { label: '8.-co-don', id: '8.-co-don', demo: true },
  ];
  const IA_FILTER_CHIPS = [
    { key: 'cd', label: 'CD', titleKey: 'ia.filter.cdTitle' },
    { key: 'album', label: 'Album', titleKey: 'ia.filter.albumTitle' },
  ];
  function iaSyncFilterChips() {
    for (const b of iaChips.querySelectorAll('.iaFilterChip')) {
      const on = !!ia.filters[b.dataset.filter];
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function iaToggleFilter(key) {
    if (!(key in ia.filters)) return;
    ia.filters[key] = !ia.filters[key];
    ia.resultsDirty = true;
    iaSyncFilterChips();
    if (ia.query && !/archive\.org\//i.test(ia.query) && ia.view === 'results') iaSearchResults(ia.query, 1, ia.extra, { record: false });
  }
  function renderChips() {
    iaChips.innerHTML = '';
    for (const c of IA_CHIPS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'iaChip' + (c.demo ? ' demo' : ''); b.textContent = c.labelKey ? T(c.labelKey) : c.label;
      b.addEventListener('click', () => {
        if (c.id) { iaSearch.value = c.id; iaClear.classList.add('show'); openIaItem(c.id, ''); }
        else { iaSearch.value = c.label; iaClear.classList.add('show'); iaSearchResults(c.q, 1, c.extra || ''); }
      });
      iaChips.appendChild(b);
    }
    for (const f of IA_FILTER_CHIPS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'iaChip iaFilterChip'; b.textContent = f.label;
      b.dataset.filter = f.key; b.title = T(f.titleKey);
      b.addEventListener('click', () => iaToggleFilter(f.key));
      iaChips.appendChild(b);
    }
    iaSyncFilterChips();
  }
  function renderIaHome() {
    iaResults.innerHTML = '';
    iaResults.appendChild(iaMsgEl(T('ia.homeMsg')));
    iaFootR.textContent = '';
    iaSetFoot(T('ia.foot'));
  }

  function iaQueryFor(q, extra) {
    const clean = String(q || '').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
    const ph = '"' + clean + '"';
    // Full-text phrase OR title/creator phrase: keeps multi-word names relevant (plain terms match loosely)
    return '(text:(' + ph + ') OR title:(' + ph + ') OR creator:(' + ph + ')) AND mediatype:(audio)' + (extra || '') + iaFilterQueryClause();
  }
  async function iaSearchResults(q, page, extra, opts) {
    const seq = ++ia.seq;
    page = page || 1;
    if (page === 1) { ia.query = q; ia.extra = extra || ''; ia.docs = []; iaResults.scrollTop = 0; }
    showIaView('results');
    if (page === 1) {
      iaResults.innerHTML = '';
      iaResults.appendChild(iaMsgEl(T('ia.searching', { q: q }), true));
    }
    iaSetFoot(T('ia.searchingFoot'));
    const rows = 40;
    const url = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(iaQueryFor(q, ia.extra))
      + '&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=creator&fl%5B%5D=year&fl%5B%5D=downloads'
      + '&fl%5B%5D=subject&fl%5B%5D=description&fl%5B%5D=format'
      + '&sort%5B%5D=' + encodeURIComponent('downloads desc') + '&rows=' + rows + '&page=' + page + '&output=json';
    const res = await iaGetJson(url);
    if (seq !== ia.seq) return false;
    if (res.error || !res.data || !res.data.response) {
      if (page === 1) { iaResults.innerHTML = ''; iaResults.appendChild(iaMsgEl(res.error || T('ia.readFail'))); }
      iaSetFoot(res.error || T('ia.searchError'), true);
      return false;
    }
    const resp = res.data.response;
    ia.total = resp.numFound || 0;
    ia.page = page;
    ia.docs = ia.docs.concat(Array.isArray(resp.docs) ? resp.docs : []);
    if (page === 1 && (!opts || opts.record !== false) && typeof histRecordIaSearch === 'function') {
      histRecordIaSearch(q, ia.total);
    }
    renderIaResults();
    return true;
  }
  function renderIaResults() {
    ia.resultsDirty = false;
    iaResults.innerHTML = '';
    if (!ia.docs.length) {
      iaResults.appendChild(iaMsgEl(T('ia.noResults', { q: ia.query })));
      iaSetFoot(T('ia.zeroResults'));
      iaFootR.textContent = '';
      return;
    }
    const shown = iaDisplayDocs();
    if (!shown.length) {
      iaResults.appendChild(iaMsgEl(T('ia.noFilterMatch', { f: iaFilterLabel() })));
    }
    for (const d of shown) {
      const el = document.createElement('div');
      el.className = 'iaRes';
      const cov = document.createElement('div'); cov.className = 'cov';
      iaCoverInto(cov, iaThumbUrl(d.identifier));
      const meta = document.createElement('div'); meta.className = 'meta';
      const titleText = decodeDisplayText(iaStr(d.title)) || d.identifier;
      const tt = document.createElement('div'); tt.className = 'tt'; tt.textContent = titleText;
      const ar = document.createElement('div'); ar.className = 'ar';
      const creator = decodeDisplayText(iaStr(d.creator)), year = iaStr(d.year);
      ar.textContent = [creator, year].filter(Boolean).join(' · ') || d.identifier;
      meta.appendChild(tt); meta.appendChild(ar);
      const dl = document.createElement('div'); dl.className = 'dl';
      const dc = fmtCount(d.downloads);
      dl.textContent = dc ? ('↓ ' + dc) : '';
      el.appendChild(cov); el.appendChild(meta); el.appendChild(dl);
      el.title = tt.textContent;
      el.addEventListener('click', () => openIaItem(d.identifier, '', { query: ia.query }));
      iaResults.appendChild(el);
    }
    if (ia.docs.length < ia.total) {
      const more = document.createElement('button');
      more.type = 'button'; more.id = 'iaMore'; more.className = 'glass show'; more.textContent = T('ia.loadMore');
      more.addEventListener('click', () => { more.disabled = true; more.textContent = T('ia.loading'); iaSearchResults(ia.query, ia.page + 1); });
      iaResults.appendChild(more);
    }
    iaSetResultsFoot(shown.length);
    iaFootR.textContent = 'Archive.org';
  }

  function showIaView(v) {
    ia.view = v;
    iaResultsView.classList.toggle('show', v === 'results');
    iaItemView.classList.toggle('show', v === 'item');
    if (v !== 'item') {
      if (typeof bufBrowseCancel === 'function') bufBrowseCancel();
      if (typeof bufAlbumViewLeave === 'function') bufAlbumViewLeave();
    }
    if (typeof syncStatusHydrate === 'function') syncStatusHydrate();
  }

  async function openIaItem(id, file, opts) {
    const seq = ++ia.seq;
    // navigating to another album: cancel all previous album downloads (except currently playing track)
    if (typeof bufOpenAlbum === 'function') bufOpenAlbum(id);
    else if (typeof bufBrowseCancel === 'function') bufBrowseCancel();
    if (ia.view === 'results') ia.lastResultsScroll = iaResults.scrollTop;
    showIaView('item');
    ia.item = null;
    if (typeof closeIaGallery === 'function') closeIaGallery();
    if (typeof iaImgsBtn !== 'undefined') iaImgsBtn.classList.remove('show');
    $('iaItemId').textContent = id;
    $('iaItemTitle').textContent = T('ia.loading');
    $('iaItemCreator').textContent = '';
    $('iaItemSub').textContent = '';
    iaCoverInto($('iaItemCover'), iaThumbUrl(id));
    iaTracks.innerHTML = '';
    iaTracks.appendChild(iaMsgEl(T('ia.loadingList'), true));
    iaSetFoot(T('ia.loadingFoot', { id: id }));
    const res = await iaGetJson('https://archive.org/metadata/' + encodeURIComponent(id));
    if (seq !== ia.seq) return false;
    const d = res.data;
    if (res.error || !d || !d.metadata || !d.metadata.identifier) {
      iaTracks.innerHTML = '';
      iaTracks.appendChild(iaMsgEl(res.error ? res.error : T('ia.itemNotFound', { id: id })));
      $('iaItemTitle').textContent = id;
      iaSetFoot(res.error || T('ia.notFoundFoot'), true);
      return false;
    }
    const md = d.metadata;
    const files = Array.isArray(d.files) ? d.files : [];
    const tracks = iaPickTracks(files, md);
    const realId = md.identifier || id;
    for (const t of tracks) t.url = iaFileUrl(realId, t.name);
    const guess = !iaStr(md.creator).trim() ? iaGuessFromCovers(files) : null;
    const item = {
      id: realId,
      title: decodeDisplayText(iaStr(md.title).trim() || realId),
      creator: decodeDisplayText(iaStr(md.creator).trim() || (guess && guess.artist) || ''),
      year: iaStr(md.year || md.date).trim().slice(0, 4),
      coverUrl: iaPickCover(realId, files),
      guessAlbum: guess ? guess.album : '',
      mediatype: iaStr(md.mediatype),
      meta: md,
      files,
      tracks,
    };
    item.images = iaCollectImages(realId, files);
    ia.item = item;
    if (typeof iaRegisterVariants === 'function') iaRegisterVariants(item);
    if (!(opts && opts.restore) && typeof histRecordIaAlbum === 'function') {
      histRecordIaAlbum({
        identifier: realId,
        title: item.title,
        artist: item.creator,
        query: opts && typeof opts.query === 'string' ? opts.query : '',
        url: 'https://archive.org/details/' + encodeURIComponent(realId),
        trackCount: tracks.length,
        cover: item.coverUrl || iaThumbUrl(realId),
      });
    }
    renderIaItem(file);
    // album detail loaded: immediately prefetch low-quality (fast-start) variants into the buffer cache
    if (typeof bufBrowseAlbum === 'function') bufBrowseAlbum(item);
    return true;
  }

  function renderIaItem(highlightFile) {
    const it = ia.item;
    if (!it) return;
    iaApplyTagCacheToTracks(it.tracks, it.id);
    $('iaItemId').textContent = it.id;
    const itemTitle = decodeDisplayText(it.title);
    $('iaItemTitle').textContent = itemTitle;
    $('iaItemTitle').title = itemTitle;
    $('iaItemCreator').textContent = decodeDisplayText(it.creator);
    iaCoverInto($('iaItemCover'), it.coverUrl, iaThumbUrl(it.id));
    let total = 0; for (const t of it.tracks) total += t.duration || 0;
    const ll = it.tracks.filter((t) => t.lossless).length;
    $('iaItemSub').textContent = [it.year, T('common.tracks', { n: it.tracks.length }), total > 0 ? fmtTime(total) : '', ll ? (ll + ' lossless') : ''].filter(Boolean).join(' · ');
    const fmts = new Set(it.tracks.map((t) => t.fmt));
    const single = it.tracks.length > 0 && it.tracks.every((t) => (t.variants || 1) <= 1) && fmts.size <= 1;
    $('iaItemSub').title = single ? T('ia.singleFormatTitle', { fmts: [...fmts].join(', ') }) : T('ia.qualityTitle', { q: iaQualityLabel(iaQuality) });
    if (single && it.tracks.length) $('iaItemSub').textContent += T('ia.singleFormatSuffix');
    iaPlayAll.disabled = !it.tracks.length;
    if (!ia.addBusy) iaResetAddBtn(); else iaAddAll.disabled = true;
    iaRenderImgsBtn(it);
    iaTracks.innerHTML = '';
    if (!it.tracks.length) {
      iaTracks.appendChild(iaMsgEl(it.mediatype && it.mediatype !== 'audio' ? T('ia.notAudio', { type: it.mediatype }) : T('ia.noPlayable')));
    }
    let hlEl = null;
    const want = highlightFile ? String(highlightFile).replace(/\s+/g, ' ').trim().toLowerCase() : '';
    it.tracks.forEach((t, i) => {
      const el = document.createElement('div');
      el.className = 'iaTrk';
      el.dataset.i = String(i);
      const idx = document.createElement('div'); idx.className = 'idx';
      idx.innerHTML = '<span class="num"></span><span class="playMini"><svg viewBox="0 0 12 12"><path d="M3 1.8v8.4c0 .5.6.8 1 .5l6-4.2a.6.6 0 0 0 0-1L4 1.3c-.4-.3-1 0-1 .5z" fill="currentColor"/></svg></span>';
      idx.querySelector('.num').textContent = String(i + 1);
      const tt = document.createElement('div'); tt.className = 'tt'; tt.textContent = decodeDisplayText(t.title);
      const fm = document.createElement('span'); fm.className = 'iaFmt' + (t.lossless ? ' ll' : '');
      const fmFill = document.createElement('i'); fmFill.className = 'bufFill'; fm.appendChild(fmFill);
      const fmLbl = document.createElement('span'); fmLbl.className = 'iaFmtLbl'; fmLbl.textContent = t.fmt; fm.appendChild(fmLbl);
      fm._bufLabel = t.fmt; fm._size = t.size || 0;
      if (window.__amvSongRow) window.__amvSongRow.paintStatus(fm, {
        url: t.url, path: t.url, format: t.fmt, name: t.name,
        lossless: t.lossless, names: t.names, variants: t.variants, identifier: it.id,
      });
      const sz = document.createElement('div'); sz.className = 'sz'; sz.textContent = fmtSize(t.size);
      const ln = document.createElement('div'); ln.className = 'ln'; ln.textContent = fmtLen(t.duration);
      el.appendChild(idx); el.appendChild(tt); el.appendChild(fm); el.appendChild(sz); el.appendChild(ln);
      el._dlBtn = makeDlBtn(); el._favBtn = makeFavBtn(); el._addBtn = makeAddBtn();
      el._addBtn._onAdd = () => {
        const item = addItemFromPath(t.url, t.title || '', t.duration || 0);
        if (!item) { showToast(T('pl.toast.noItems'), { err: true, ms: 2400 }); return null; }
        return openAddToPlaylist([item], el._addBtn);
      };
      el.appendChild(el._dlBtn); el.appendChild(el._favBtn); el.appendChild(el._addBtn);
      el.title = decodeDisplayText(t.name) + (t.artist ? ' — ' + decodeDisplayText(t.artist) : '');
      el.addEventListener('dblclick', (ev) => { ev.preventDefault(); playIaTracks([t], true); });
      idx.querySelector('.playMini').addEventListener('click', (ev) => { ev.stopPropagation(); playIaTracks([t], true); });
      idx.querySelector('.playMini').addEventListener('dblclick', (ev) => ev.stopPropagation());
      iaTracks.appendChild(el);
      if (want && !hlEl) {
        const names = t.names.map((n) => n.replace(/\s+/g, ' ').trim().toLowerCase());
        const base = want.split('/').pop();
        if (names.includes(want) || names.some((n) => n.split('/').pop() === base) || iaStripExt(base) === iaStripExt(t.name.split('/').pop().toLowerCase()).replace(/\s+/g, ' ')) hlEl = el;
      }
    });
    if (hlEl) {
      setTimeout(() => {
        hlEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        hlEl.classList.add('hl');
        setTimeout(() => hlEl.classList.remove('hl'), 2400);
      }, 30);
    } else {
      iaTracks.scrollTop = 0;
      if (want) iaSetFoot(T('ia.missingFile', { file: highlightFile }), true);
    }
    updateIaPlayingMarks();
    updateIaFavMarks();
    if (!(want && !hlEl)) iaSetFoot(T('ia.itemFoot', { n: it.tracks.length }));
    iaFootR.textContent = 'Archive.org';
    if (typeof localMatchHydrateArchiveItem === 'function') {
      try { localMatchHydrateArchiveItem(it).catch(() => {}); } catch (e) {}
    }
  }
  function updateIaPlayingMarks() {
    const p = track && state !== 'stopped' ? iaKey(track.path || track.handle || '') : '';
    for (const el of iaTracks.querySelectorAll('.iaTrk')) {
      const t = ia.item && ia.item.tracks[parseInt(el.dataset.i, 10)];
      const hit = !!(p && t && (iaKey(t.url) === p || t.names.some((n) => iaKey(iaFileUrl(ia.item.id, n)) === p)));
      el.classList.toggle('playing', hit);
    }
  }

  iaBack.addEventListener('click', () => {
    ++ia.seq;
    showIaView('results');
    if (ia.resultsDirty && ia.query && !/archive\.org\//i.test(ia.query)) { iaSearchResults(ia.query, 1, ia.extra, { record: false }); return; }
    if (!ia.docs.length) { if (ia.query) renderIaResults(); else renderIaHome(); }
    else iaSetResultsFoot(iaDisplayDocs().length);
    iaResults.scrollTop = ia.lastResultsScroll;
  });

  async function submitIaSearch() {
    const raw = iaSearch.value || '';
    const p = parseArchiveInput(raw);
    iaClear.classList.toggle('show', !!raw);
    if (!p) { ia.query = ''; ia.docs = []; showIaView('results'); renderIaHome(); return; }
    if (p.type === 'item') { openIaItem(p.id, p.file); return; }
    if (p.type === 'maybeItem') {
      const ok = await openIaItem(p.id, '');
      if (!ok) iaSearchResults(p.id, 1, '', { record: true });
      return;
    }
    iaSearchResults(p.q, 1, '', { record: true });
  }
  iaSearch.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { submitIaSearch(); iaSearch.blur(); }
    if (ev.key === 'Escape') { iaSearch.value = ''; iaClear.classList.remove('show'); iaSearch.blur(); }
    ev.stopPropagation();
  });
  iaSearch.addEventListener('input', () => {
    iaClear.classList.toggle('show', !!iaSearch.value);
    // Pasting a link opens it right away
    const v = (iaSearch.value || '').trim();
    if (/archive\.org\/(details|download|metadata|embed)\//i.test(v)) submitIaSearch();
  });
  iaSearch.addEventListener('paste', () => { setTimeout(() => { if (/archive\.org/i.test(iaSearch.value || '')) submitIaSearch(); }, 0); });
  iaClear.addEventListener('click', () => { iaSearch.value = ''; iaClear.classList.remove('show'); iaSearch.focus(); });

  // ---- foobar2000 playlist "Archive.org" ----
    let iaAddTimer = 0;
  function iaResetAddBtn() {
    if (iaAddTimer) { clearTimeout(iaAddTimer); iaAddTimer = 0; }
    iaAddAll.textContent = T('ia.addAll');
    iaAddAll.disabled = !(ia.item && ia.item.tracks.length) || ia.addBusy;
  }
  async function ensureArchivePlaylist() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === IA_PL_NAME && !x.isAutoplaylist && !x.isLocked);
    if (found) return found.guid;
    const c = await call('playlist.create', { name: IA_PL_NAME });
    return c && c.guid ? c.guid : '';
  }
  // Dedicated persistent playlist for "+ Thêm vào Playlist" (never used for playback or cleared).
  async function ensureIaAddPlaylist() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === IA_ADD_PL_NAME && !x.isAutoplaylist && !x.isLocked);
    if (found) return found.guid;
    const c = await call('playlist.create', { name: IA_ADD_PL_NAME });
    return c && c.guid ? c.guid : '';
  }
  async function readPlaylistPaths(guid) {
    const out = [];
    let start = 0;
    for (let guard = 0; guard < 100; guard++) {
      const r = await call('playlist.getTracks', { playlistGuid: guid, start, count: 500, fields: ['path', 'absolutePath', 'url'] });
      if (!r || !Array.isArray(r.tracks)) break;
      for (const t of r.tracks) out.push(String((t && (t.absolutePath || t.path || t.url)) || ''));
      start += r.tracks.length;
      if (!r.tracks.length || start >= (r.total || 0)) break;
    }
    return out;
  }
  function rememberIaTracks(it, tracks) {
    for (const t of tracks) {
      const meta = {
        title: decodeDisplayText(t.title),
        artist: decodeDisplayText(t.artist || it.creator || ''),
        album: decodeDisplayText(t.album || it.guessAlbum || it.title || ''),
        year: it.year || '',
        coverUrl: it.coverUrl || iaThumbUrl(it.id),
        identifier: it.id,
        format: t.fmt,
        explicitTitle: !!t.iaTitleExplicit,
        at: Date.now(),
      };
      archiveMetaByUrl[iaKey(t.url)] = meta;
      // also remember derivative names (in case the same track was added earlier in another format)
      for (const n of t.names || []) archiveMetaByUrl[iaKey(iaFileUrl(it.id, n))] = meta;
    }
    saveArchiveMeta();
  }
  // ---- add tracks through a local UTF-8 .m3u8 so foobar2000 does not probe every remote URL ("Processing Files") ----
  let m3uSeq = 0;
  function m3uLine(p) { return String(p || '').replace(/[\r\n]+/g, ' ').trim(); }
  async function addTracksSmart(guid, items, sequential) {
    // items: [{ path, duration, title }]
    const list = items.filter((x) => x && x.path);
    if (!list.length) return { addedCount: 0 };
    const hasRemote = list.some((x) => isRemotePath(x.path));
    if (hasRemote) {
      const lines = ['#EXTM3U'];
      for (const x of list) {
        const d = Number(x.duration) > 0 ? Math.round(Number(x.duration)) : -1;
        lines.push('#EXTINF:' + d + ',' + m3uLine(x.title || ''));
        let p = m3uLine(x.path);
        if (!isRemotePath(p)) p = p.replace(/^file:\/\//i, '');
        if (!isRemotePath(p)) { try { p = decodeURIComponent(p); } catch (e) {} }
        lines.push(p);
      }
      const importDir = (typeof amvDcStatusRoot === 'function' ? amvDcStatusRoot() : '/tmp/amv-downcode-status');
      const file = (typeof amvJoinPath === 'function' ? amvJoinPath(importDir, '.amv-import-' + (++m3uSeq) + '.m3u8') : importDir + '/.amv-import-' + (++m3uSeq) + '.m3u8');
      try { await call('file.mkdir', { path: importDir }); } catch (e) {}
      const w = await call('file.write', { path: file, content: lines.join('\n') + '\n' });
      if (w) {
        const before = (await readPlaylistPaths(guid)).length;
        const r = await call('playlist.addPaths', { playlistGuid: guid, paths: [file] });
        const after = await readPlaylistPaths(guid);
        // Expanded? The playlist file itself must not remain as an entry.
        const leftover = after.some((p) => /\.amv-import-\d+\.m3u8$/i.test(String(p)));
        if (!leftover && after.length > before) return { addedCount: after.length - before, viaM3u: true };
        if (leftover) {
          // remove the unexpanded playlist entry
          const idx = []; after.forEach((p, i) => { if (/\.amv-import-\d+\.m3u8$/i.test(String(p))) idx.push(i); });
          if (idx.length) await call('playlist.removeTracks', { playlistGuid: guid, items: idx });
        }
      }
    }
    return call(sequential ? 'playlist.addPathsSequential' : 'playlist.addPaths', { playlistGuid: guid, paths: list.map((x) => x.path) });
  }

  // ---- dedicated "Now Playing" foobar playlist (full album queue for Repeat Playlist) ----
  const NOW_PLAYING_PL_NAME = 'Now Playing';
  const nowPlayingLoaded = { sig: '', pathsKey: '' };
  function nowPlayingPathsKey(paths) {
    return (paths || []).map((p) => bufNormPath(p)).join('\0');
  }
  async function ensureNowPlayingPlaylist() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === NOW_PLAYING_PL_NAME && !x.isAutoplaylist && !x.isLocked)
      || lists.find((x) => x && plNameNorm(x.name) === plNameNorm(NOW_PLAYING_PL_NAME) && !x.isAutoplaylist && !x.isLocked);
    if (found) return found.guid;
    const c = await call('playlist.create', { name: NOW_PLAYING_PL_NAME });
    return c && c.guid ? c.guid : '';
  }
  function nowPlayingInvalidate() {
    nowPlayingLoaded.sig = '';
    nowPlayingLoaded.pathsKey = '';
  }
  async function nowPlayingPathOk(path) {
    const raw = String(path || '');
    const p = (typeof bufNormPath === 'function' ? bufNormPath(raw) : raw).replace(/\|subsong:\d+$/i, '');
    if (!p) return false;
    if (/^https?:\/\//i.test(p) || (typeof isStrPath === 'function' && isStrPath(p))) return true;
    if (typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(p)) {
      return typeof dcFileReady === 'function' ? await dcFileReady(p) : false;
    }
    try {
      const r = await call('file.getInfo', { path: p });
      if (!r) return true;
      return r.exists !== false;
    } catch (e) { return true; }
  }
  function pathDownloadPending(path, url) {
    const keys = [url, path].map((x) => String(x || '')).filter(Boolean);
    if (typeof syncStatusGet === 'function') {
      for (const k of keys) {
        const rec = /^https?:\/\//i.test(k) ? syncStatusGet({ url: k }) : syncStatusGet({ path: k, localPath: k, url: k });
        if (rec && (rec.state === 'downloading' || rec.state === 'queued')) return true;
      }
    }
    const local = keys.find((k) => !/^https?:\/\//i.test(k)) || '';
    return typeof dcCachePathPending === 'function' && !!local && dcCachePathPending(local);
  }
  async function pathCanStillLoad(path, url) {
    const remoteUrl = [url, path].map((x) => String(x || '')).find((x) => /^https?:\/\//i.test(x));
    if (remoteUrl) return true;
    const raw = String(path || url || '');
    const p = (typeof bufNormPath === 'function' ? bufNormPath(raw) : raw).replace(/\|subsong:\d+$/i, '');
    if (!p) return false;
    if (/^https?:\/\//i.test(p) || (typeof isStrPath === 'function' && isStrPath(p))) return true;
    if (pathDownloadPending(p, url)) return true;
    if (typeof isBufPath === 'function' && isBufPath(p)) {
      try {
        const info = await call('file.getInfo', { path: p });
        if (info && info.exists !== false) return true;
      } catch (e) {}
      try {
        const ou = typeof getOriginalUrl === 'function' ? getOriginalUrl(p) : '';
        if (ou && /^https?:\/\//i.test(ou)) return true;
      } catch (e) {}
      return false;
    }
    try {
      const r = await call('file.getInfo', { path: p });
      if (!r) return true;
      return r.exists !== false;
    } catch (e) { return true; }
  }
  async function prunePlaylistUnloadable(guid) {
    if (!guid) return 0;
    const paths = await readPlaylistPaths(guid);
    const drop = [];
    for (let i = 0; i < paths.length; i++) {
      if (!(await pathCanStillLoad(paths[i], ''))) drop.push(i);
    }
    if (!drop.length) return 0;
    await call('playlist.removeTracks', { playlistGuid: guid, items: drop });
    nowPlayingInvalidate();
    return drop.length;
  }
  async function pruneAllUnloadablePlaylists() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    let n = 0;
    for (let i = 0; i < lists.length; i++) {
      const pl = lists[i];
      if (!pl || !pl.guid || pl.isAutoplaylist || pl.isLocked) continue;
      n += await prunePlaylistUnloadable(pl.guid);
    }
    return n;
  }
  async function pruneMissingFavorites() {
    if (typeof favorites === 'undefined' || !Array.isArray(favorites)) return 0;
    const keep = [];
    for (let i = 0; i < favorites.length; i++) {
      const f = favorites[i];
      const p = typeof favPlayablePath === 'function' ? favPlayablePath(f) : String((f && f.path) || '');
      const remote = f && (f.source === 'archive' || /^https?:\/\//i.test(String(f.path || '')));
      if (await pathCanStillLoad(p, remote ? (f.path || p) : '')) keep.push(f);
    }
    if (keep.length === favorites.length) return 0;
    const removed = favorites.length - keep.length;
    favorites = keep;
    if (typeof favKeys !== 'undefined') favKeys = new Set(favorites.map((f) => f.key));
    if (typeof saveFavorites === 'function') saveFavorites();
    if (typeof scheduleFavPlaylistSync === 'function') scheduleFavPlaylistSync();
    return removed;
  }
  async function nowPlayingDropMissing() {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === NOW_PLAYING_PL_NAME && !x.isAutoplaylist && !x.isLocked)
      || lists.find((x) => x && plNameNorm(x.name) === plNameNorm(NOW_PLAYING_PL_NAME) && !x.isAutoplaylist && !x.isLocked);
    const guid = found && found.guid ? found.guid : '';
    if (!guid) return false;
    const rows = await readPlaylistPaths(guid);
    const drop = [];
    for (let i = 0; i < rows.length; i++) {
      const p = typeof bufNormPath === 'function' ? bufNormPath(rows[i]) : String(rows[i] || '');
      if (typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(p) && !(await nowPlayingPathOk(p))) drop.push(i);
    }
    if (!drop.length) return false;
    await call('playlist.removeTracks', { playlistGuid: guid, items: drop });
    nowPlayingInvalidate();
    return true;
  }
  async function nowPlayingActivate(albumSig, paths, playIndex) {
    const raw = paths || [];
    if (playIndex >= 0 && playIndex < raw.length && !raw[playIndex]) return false;
    const list = [];
    let idxWanted = -1;
    for (let i = 0; i < raw.length; i++) {
      if (!raw[i]) continue;
      if (!(await nowPlayingPathOk(raw[i]))) {
        if (i === playIndex) return false;
        continue;
      }
      if (i === playIndex) idxWanted = list.length;
      list.push(raw[i]);
    }
    if (!list.length) return false;
    if (idxWanted < 0) idxWanted = Math.max(0, Math.min(playIndex, list.length - 1));
    const listHasRemote = list.some((p) => isRemotePath(p) || (typeof isStrPath === 'function' && isStrPath(p)));
    const guid = await ensureNowPlayingPlaylist();
    if (!guid) return false;
    const pk = nowPlayingPathsKey(list);
    const live = await readPlaylistPaths(guid);
    let liveOk = live.length === list.length;
    if (liveOk) {
      for (let i = 0; i < live.length; i++) {
        const samePath = (typeof bufNormPath === 'function' ? bufNormPath(live[i]) : String(live[i] || '')) === (typeof bufNormPath === 'function' ? bufNormPath(list[i]) : String(list[i] || ''));
        if (!samePath || !(await nowPlayingPathOk(live[i]))) { liveOk = false; break; }
      }
    }
    const same = nowPlayingLoaded.sig === albumSig && nowPlayingLoaded.pathsKey === pk && liveOk;
    if (!same) {
      await call('playlist.clear', { playlistGuid: guid });
      const hasRemote = listHasRemote;
      let grew = false;
      if (hasRemote) {
        const r = await addTracksSmart(guid, list.map((p) => ({ path: p, duration: 0, title: '' })), true);
        const before = (await readPlaylistPaths(guid)).length;
        if (!(r && r.addedCount)) await call('playlist.addPaths', { playlistGuid: guid, paths: list });
        const after = (await readPlaylistPaths(guid)).length;
        grew = !!(r && r.addedCount) || after > before || after >= list.length;
      } else {
        const r = await call('playlist.addPaths', { playlistGuid: guid, paths: list.map((p) => bufNormPath(p)) });
        const after = (await readPlaylistPaths(guid)).length;
        grew = !!(r && r.addedCount) || after >= list.length;
      }
      if (!grew) {
        const after = await readPlaylistPaths(guid);
        if (!after.length) return false;
      }
      const finalRows = await readPlaylistPaths(guid);
      nowPlayingLoaded.sig = albumSig;
      nowPlayingLoaded.pathsKey = nowPlayingPathsKey(finalRows.length ? finalRows : list);
    }
    let rows = await readPlaylistPaths(guid);
    const want = typeof bufNormPath === 'function' ? bufNormPath(list[idxWanted]) : String(list[idxWanted] || '');
    const findIdx = (rr) => {
      for (let i = 0; i < rr.length; i++) {
        const got = typeof bufNormPath === 'function' ? bufNormPath(rr[i]) : String(rr[i] || '');
        if (got === want) return i;
      }
      return -1;
    };
    let idx = findIdx(rows);
    // If m3u8 expansion produced a different/empty entry for a remote stream URL, retry with direct paths.
    if (idx < 0 && listHasRemote) {
      try {
        await call('playlist.clear', { playlistGuid: guid });
        await call('playlist.addPathsSequential', { playlistGuid: guid, paths: list });
        rows = await readPlaylistPaths(guid);
        idx = findIdx(rows);
      } catch (e) {}
    }
    if (idx < 0) idx = Math.max(0, Math.min(idxWanted, Math.max(0, rows.length - 1)));
    if (!rows.length || !(await nowPlayingPathOk(rows[idx]))) return false;
    await call('playlist.setActive', { playlistGuid: guid });
    await call('playlist.playTrack', { playlistGuid: guid, index: idx });
    return true;
  }

  async function addIaAlbumToPlaylist(it, tracks) {
    if (!it || !tracks || !tracks.length || ia.addBusy) return false;
    ia.addBusy = true;
    if (iaAddTimer) { clearTimeout(iaAddTimer); iaAddTimer = 0; }
    iaAddAll.disabled = true;
    iaAddAll.textContent = T('ia.adding');
    let ok = false;
    try {
      iaSetFoot(T('ia.addingFoot', { n: tracks.length, name: IA_ADD_PL_NAME }));
      rememberIaTracks(it, tracks);
      if (typeof iaRegisterVariants === 'function') iaRegisterVariants(it);
      const guid = await ensureIaAddPlaylist();
      if (!guid) {
        iaSetFoot(T('ia.createPlFail', { name: IA_ADD_PL_NAME }), true);
        if (typeof showToast === 'function') showToast(T('ia.createPlFail', { name: IA_ADD_PL_NAME }), { err: true });
        return false;
      }
      // Download every track first. The playlist only receives verified local files.
      const before = (await readPlaylistPaths(guid)).length;
      const ready = typeof ensureDownloadedPlaylistItems === 'function'
        ? await ensureDownloadedPlaylistItems(tracks.map((t) => ({ path: t.url, duration: t.duration, title: t.title, size: t.size || 0 })))
        : [];
      if (!ready.length) {
        iaSetFoot(T('pl.toast.downloadFail'), true);
        if (typeof showToast === 'function') showToast(T('pl.toast.downloadFail'), { err: true });
        return false;
      }
      const r = await addTracksSmart(guid, ready, true);
      const after = (await readPlaylistPaths(guid)).length;
      // Trust the real playlist growth (the bridge may omit addedCount on fallback paths).
      const added = after > before ? after - before : (r && r.addedCount ? r.addedCount : 0);
      if (!added) {
        iaSetFoot(T('ia.addNonePl', { name: IA_ADD_PL_NAME }), true);
        if (typeof showToast === 'function') showToast(T('ia.addNonePl', { name: IA_ADD_PL_NAME }), { err: true });
        return false;
      }
      ok = true;
      const msg = T('ia.addedPl', { n: added, name: IA_ADD_PL_NAME });
      iaSetFoot(msg);
      if (typeof showToast === 'function') showToast(msg, { ms: 2600 });
      iaAddAll.textContent = T('ia.addedDone');
      // Show the dedicated playlist in the left panel (panel selection only; no setActive, no playback change),
      // unless the favourites view is active.
      try {
        if (typeof refreshPlaylistList === 'function') await refreshPlaylistList();
        const favShowing = typeof favMode !== 'undefined' && favMode;
        if (!favShowing && typeof pl !== 'undefined' && pl) {
          pl.allMode = false;
          pl.guid = guid;
          pl.selected = null;
          if (typeof plList !== 'undefined' && plList) plList.scrollTop = 0;
          if (typeof refreshPlaylistList === 'function') await refreshPlaylistList();
          if (typeof loadPlaylistRows === 'function') await loadPlaylistRows();
        }
      } catch (e) {}
      return true;
    } catch (e) {
      const msg = T('ia.addPlError', { name: IA_ADD_PL_NAME, err: ((e && e.message) || e || '') });
      iaSetFoot(msg, true);
      if (typeof showToast === 'function') showToast(msg, { err: true, ms: 4200 });
      return false;
    } finally {
      ia.addBusy = false;
      if (ok && ia.item === it) {
        iaAddAll.disabled = true;
        iaAddTimer = setTimeout(() => { iaAddTimer = 0; if (!ia.addBusy) iaResetAddBtn(); }, 1500);
      } else {
        iaResetAddBtn();
      }
    }
  }

  async function playIaTracks(tracks, play) {
    const it = ia.item;
    if (!it || !tracks.length) return;
    if (!play) {
      // "Thêm vào Playlist": append the album to the dedicated foobar2000 playlist "Danh sách Archive.org".
      await addIaAlbumToPlaylist(it, tracks);
      return;
    }
    rememberIaTracks(it, it.tracks);
    if (typeof iaRegisterVariants === 'function') iaRegisterVariants(it);
    const all = it.tracks;
    let idx = all.indexOf(tracks[0]);
    if (idx < 0) idx = all.findIndex((t) => iaKey(t.url) === iaKey(tracks[0].url));
    if (idx < 0) idx = 0;
    aqSetQueue(all.map((t) => aqItemFromIa(t, it)), idx, it.title);
    iaSetFoot(T('ia.preparing', { title: all[idx].title }));
    await aqPlayIndex(idx);
    iaSetFoot(T('ia.playingNow', { title: all[idx].title }));
    setTimeout(updateIaPlayingMarks, 400);
  }
  iaPlayAll.addEventListener('click', () => { if (ia.item) playIaTracks(ia.item.tracks, true); });
  iaAddAll.addEventListener('click', (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const it = ia.item;
    if (!it || !it.tracks.length) return;
    try {
      rememberIaTracks(it, it.tracks);
      if (typeof iaRegisterVariants === 'function') iaRegisterVariants(it);
    } catch (e) {}
    const items = it.tracks.map((t) => addItemFromPath(t.url, t.title || '', t.duration || 0)).filter(Boolean);
    if (!items.length) { showToast(T('pl.toast.noItems'), { err: true, ms: 2400 }); return; }
    openAddToPlaylist(items, iaAddAll);
  });


