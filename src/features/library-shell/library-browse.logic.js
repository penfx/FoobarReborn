
  // ======================= Library browse index (Albums / Artists) =======================
  const LIB_BROWSE_FAV_PL = 'Yêu thích';
  const LIB_BROWSE_TRACK_FIELDS = ['path', 'absolutePath', 'subsong', 'title', 'artist', 'albumArtist', 'album', 'bitrate', 'codec', 'format', 'duration', 'trackNumber', 'totalTracks'];

  function libBrowseT(k, v) {
    try { if (typeof T === 'function') return T(k, v); } catch (e) {}
    try {
      if (window.__amvLang && typeof window.__amvLang.t === 'function') return window.__amvLang.t(k, v);
    } catch (e) {}
    return k;
  }

  async function libBrowseCall(method, params) {
    try {
      const fb = window.fb2k;
      if (!fb || typeof fb.invoke !== 'function') return null;
      const r = await fb.invoke(method, params || {});
      if (r && r.success === false) return null;
      return r || null;
    } catch (e) {
      return null;
    }
  }

  function libBrowseFold(s) {
    s = String(s || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return s.replace(/đ/g, 'd');
  }

  function libBrowseParentFolder(p) {
    const s = String(p || '').replace(/^file:\/\//, '');
    const parts = s.split(/[\\/]/);
    return parts.length >= 2 ? parts[parts.length - 2] : '';
  }

  function libBrowseNormPath(p) {
    let s = String(p || '').trim();
    if (/^file:\/\//i.test(s)) {
      try { s = decodeURIComponent(s.replace(/^file:\/\//i, '')); } catch (e) { s = s.replace(/^file:\/\//i, ''); }
    }
    return s.replace(/\\/g, '/');
  }

  function libBrowseTrackKey(t) {
    const ap = libBrowseNormPath(t && (t.absolutePath || t.path || ''));
    const ss = (t && t.subsong) || 0;
    return ap + '|' + ss;
  }

  function libBrowseFormatBadge(t) {
    if (!t) return '';
    if (window.__amvSongRow && typeof window.__amvSongRow.formatOf === 'function') {
      try {
        const f = String(window.__amvSongRow.formatOf(t) || '').trim().toUpperCase();
        if (f) return f.split(/[\s/·-]+/)[0].replace(/[^A-Z0-9]/g, '') || '';
      } catch (e) {}
    }
    const raw = String((t && (t.codec || t.format)) || '').trim().toUpperCase();
    if (raw) {
      const tok = raw.split(/[\s/·-]+/)[0].replace(/[^A-Z0-9]/g, '');
      if (/\bISO\b/.test(raw)) return 'ISO';
      if (tok === 'DSDIFF' || tok === 'DFF') return 'DFF';
      if (tok === 'SACD') return 'DSD';
      return tok || '';
    }
    const path = libBrowseNormPath(t.absolutePath || t.path || '');
    const m = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(path);
    return m ? m[1].toUpperCase() : '';
  }

  function libBrowseCoverUrl(t) {
    if (!t) return '';
    if (window.__amvSongRow && typeof window.__amvSongRow.coverOf === 'function') {
      try {
        const u = String(window.__amvSongRow.coverOf(t) || '').trim();
        if (u) return u;
      } catch (e) {}
    }
    const p = String(t.path || t.absolutePath || '').trim();
    if (!p || /^https?:\/\//i.test(p)) return '';
    return '/~art/track?path=' + encodeURIComponent(p) + '&type=front&maxSize=256';
  }

  function libBrowseMakeRow(t, fallbackIndex, plInfo) {
    const path = t.path || t.absolutePath || '';
    const rawFolder = (t.formats && t.formats.folder && t.formats.folder !== '?') ? t.formats.folder : libBrowseParentFolder(t.absolutePath || path);
    const folder = typeof decodeDisplayText === 'function' ? decodeDisplayText(rawFolder) : rawFolder;
    let title = typeof decodeDisplayText === 'function' ? decodeDisplayText(t.title || '') : (t.title || '');
    if (!title) title = typeof fileTitle === 'function' ? fileTitle(t.absolutePath || path) : String(path).split(/[\\/]/).pop() || '';
    let artist = typeof decodeDisplayText === 'function' ? decodeDisplayText(t.artist || t.albumArtist || '') : (t.artist || t.albumArtist || '');
    const albumArtist = typeof decodeDisplayText === 'function' ? decodeDisplayText(t.albumArtist || '') : (t.albumArtist || '');
    let album = typeof decodeDisplayText === 'function' ? decodeDisplayText(t.album || '') : (t.album || '');
    const shown = typeof iaDisplayFor === 'function' ? iaDisplayFor(path, title, artist, album) : null;
    if (shown) {
      if (shown.title) title = typeof decodeDisplayText === 'function' ? decodeDisplayText(shown.title) : shown.title;
      if (!artist && shown.artist) artist = typeof decodeDisplayText === 'function' ? decodeDisplayText(shown.artist) : shown.artist;
      if (!album && shown.album) album = typeof decodeDisplayText === 'function' ? decodeDisplayText(shown.album) : shown.album;
    }
    if (!artist) artist = folder || '';
    return {
      guid: plInfo.guid,
      playlistName: plInfo.name,
      index: typeof t.index === 'number' ? t.index : fallbackIndex,
      path,
      absolutePath: t.absolutePath || '',
      subsong: t.subsong || 0,
      title,
      artist,
      albumArtist,
      album,
      bitrate: typeof t.bitrate === 'number' ? t.bitrate : parseInt(t.bitrate, 10) || 0,
      codec: t.codec || '',
      format: t.codec || t.format || '',
      duration: typeof t.duration === 'number' ? t.duration : 0,
      trackNumber: typeof t.trackNumber === 'number' ? t.trackNumber : parseInt(t.trackNumber, 10) || 0,
      _folder: folder,
    };
  }

  function libBrowseUnknownAlbum() {
    return libBrowseT('browse.unknownAlbum');
  }

  function libBrowseUnknownArtist() {
    return libBrowseT('browse.unknownArtist');
  }

  function libBrowseAlbumLabel(row) {
    const alb = String(row.album || '').trim();
    if (alb) return alb;
    const folder = row._folder || libBrowseParentFolder(row.absolutePath || row.path);
    if (folder) return folder;
    return libBrowseUnknownAlbum();
  }

  function libBrowseArtistLabel(row) {
    const ar = String(row.artist || '').trim();
    if (ar) return ar;
    return libBrowseUnknownArtist();
  }

  function libBrowsePrimaryArtist(artistLabel) {
    let s = String(artistLabel || '').trim();
    if (!s) return '';
    s = s.replace(/\s*[(\[]\s*(?:feat\.?|ft\.?|featuring|with)\b[^)\]]*[)\]]/gi, ' ');
    s = s.replace(/\s+(?:feat\.?|ft\.?|featuring|with)\s+.*$/i, '');
    s = s.split(/\s*(?:,|;|\/)\s*/)[0] || s;
    s = s.replace(/\s+[xX×]\s+.*$/, '');
    return s.replace(/\s+/g, ' ').trim() || String(artistLabel || '').trim();
  }

  function libBrowseAlbumKey(albumLabel, albumArtist) {
    const base = 'alb\x1f' + libBrowseFold(albumLabel);
    const aa = libBrowseFold(albumArtist || '').trim();
    return aa ? base + '\x1f' + aa : base;
  }

  function libBrowseAlbumDisplayArtist(rows) {
    const aaMap = new Map();
    for (const row of rows) {
      const aa = String((row && row.albumArtist) || '').trim();
      if (!aa) continue;
      const k = libBrowseFold(aa);
      const cur = aaMap.get(k);
      if (cur) cur.count++;
      else aaMap.set(k, { label: aa, count: 1 });
    }
    if (aaMap.size) {
      const best = Array.from(aaMap.values()).sort((a, b) => b.count - a.count || libBrowseFold(a.label).localeCompare(libBrowseFold(b.label)))[0];
      if (best) return best.label;
    }
    const arMap = new Map();
    for (const row of rows) {
      const raw = libBrowseArtistLabel(row);
      const primary = libBrowsePrimaryArtist(raw) || raw;
      const k = libBrowseFold(primary);
      const cur = arMap.get(k);
      if (cur) cur.count++;
      else arMap.set(k, { label: primary, count: 1 });
    }
    if (arMap.size >= 3) return libBrowseT('browse.variousArtists');
    if (!arMap.size) return libBrowseUnknownArtist();
    const best = Array.from(arMap.values()).sort((a, b) => b.count - a.count || libBrowseFold(a.label).localeCompare(libBrowseFold(b.label)))[0];
    return best ? best.label : libBrowseUnknownArtist();
  }

  function libBrowseArtistKey(artistLabel) {
    return libBrowseFold(artistLabel);
  }

  function libBrowseSortTracks(tracks) {
    tracks.sort((a, b) => {
      const an = a.trackNumber || 0;
      const bn = b.trackNumber || 0;
      if (an && bn && an !== bn) return an - bn;
      const at = libBrowseFold(a.title);
      const bt = libBrowseFold(b.title);
      if (at !== bt) return at < bt ? -1 : 1;
      return (a.index || 0) - (b.index || 0);
    });
    return tracks;
  }

  function libBrowseGroupAlbums(trackRows) {
    const baseGroups = new Map();
    for (const row of trackRows) {
      const album = libBrowseAlbumLabel(row);
      const base = libBrowseFold(album);
      let g = baseGroups.get(base);
      if (!g) { g = []; baseGroups.set(base, g); }
      g.push({ row, album, aa: String(row.albumArtist || '').trim() });
    }
    const map = new Map();
    for (const g of baseGroups.values()) {
      const aaSet = new Set();
      for (const x of g) if (x.aa) aaSet.add(libBrowseFold(x.aa));
      const splitByAa = aaSet.size > 1;
      for (const x of g) {
        const album = x.album;
        const key = splitByAa ? libBrowseAlbumKey(album, x.aa) : libBrowseAlbumKey(album, '');
        let ent = map.get(key);
        if (!ent) {
          ent = {
            key,
            album,
            artist: '',
            tracks: [],
            trackCount: 0,
            totalDuration: 0,
            coverUrl: '',
            format: '',
          };
          map.set(key, ent);
        }
        ent.tracks.push(x.row);
        ent.trackCount++;
        ent.totalDuration += x.row.duration || 0;
        if (!ent.coverUrl) ent.coverUrl = libBrowseCoverUrl(x.row);
        if (!ent.format) ent.format = libBrowseFormatBadge(x.row);
      }
    }
    const albums = Array.from(map.values());
    for (const a of albums) {
      a.artist = libBrowseAlbumDisplayArtist(a.tracks);
      libBrowseSortTracks(a.tracks);
    }
    albums.sort((x, y) => {
      const c = libBrowseFold(x.album).localeCompare(libBrowseFold(y.album), undefined, { sensitivity: 'base' });
      if (c) return c;
      return libBrowseFold(x.artist).localeCompare(libBrowseFold(y.artist), undefined, { sensitivity: 'base' });
    });
    return albums;
  }

  function libBrowseGroupArtists(trackRows, albums) {
    const map = new Map();
    const albByArtist = new Map();
    for (const a of albums || []) {
      const ak = libBrowseArtistKey(a.artist);
      if (!albByArtist.has(ak)) albByArtist.set(ak, new Set());
      albByArtist.get(ak).add(a.key);
    }
    for (const row of trackRows) {
      const artist = libBrowseArtistLabel(row);
      const key = libBrowseArtistKey(artist);
      let ent = map.get(key);
      if (!ent) {
        ent = {
          key,
          artist,
          albums: [],
          albumKeys: new Set(),
          tracks: [],
          albumCount: 0,
          trackCount: 0,
          coverUrl: '',
        };
        map.set(key, ent);
      }
      ent.tracks.push(row);
      ent.trackCount++;
      if (!ent.coverUrl) ent.coverUrl = libBrowseCoverUrl(row);
    }
    for (const ent of map.values()) {
      const aks = albByArtist.get(ent.key);
      if (aks) {
        ent.albumKeys = aks;
        ent.albumCount = aks.size;
      } else {
        ent.albumCount = 0;
      }
      libBrowseSortTracks(ent.tracks);
    }
    const artists = Array.from(map.values());
    artists.sort((x, y) => libBrowseFold(x.artist).localeCompare(libBrowseFold(y.artist), undefined, { sensitivity: 'base' }));
    for (const ar of artists) {
      ar.albums = (albums || []).filter((a) => libBrowseArtistKey(a.artist) === ar.key);
      delete ar.albumKeys;
    }
    return artists;
  }

  async function libBrowseLoadAllTracks() {
    const listsR = await libBrowseCall('playlist.getAll');
    const lists = (listsR && Array.isArray(listsR.playlists)) ? listsR.playlists : [];
    const out = [];
    const seen = new Set();
    for (const x of lists) {
      if (!x || !x.guid) continue;
      if (x.name === LIB_BROWSE_FAV_PL) continue;
      const info = { guid: x.guid, name: x.name || ('Playlist ' + ((x.index || 0) + 1)) };
      let start = 0;
      for (let guard = 0; guard < 200; guard++) {
        let r = await libBrowseCall('playlist.getTracks', {
          playlistGuid: info.guid,
          start,
          count: 500,
          fields: LIB_BROWSE_TRACK_FIELDS,
          formats: { folder: '[$directory(%path%,1)]' },
        });
        if (!r || (!Array.isArray(r.tracks) && !Array.isArray(r.items))) {
          r = await libBrowseCall('playlist.getItems', {
            playlistGuid: info.guid,
            start,
            count: 500,
            fields: LIB_BROWSE_TRACK_FIELDS,
            formats: { folder: '[$directory(%path%,1)]' },
          });
        }
        const batch = r && (Array.isArray(r.tracks) ? r.tracks : (Array.isArray(r.items) ? r.items : null));
        if (!batch) break;
        for (let i = 0; i < batch.length; i++) {
          const row = libBrowseMakeRow(batch[i], start + i, info);
          const key = libBrowseTrackKey(row);
          if (key && seen.has(key)) continue;
          if (key) seen.add(key);
          out.push(row);
        }
        start += batch.length;
        if (!batch.length || start >= (r.total || batch.length + start)) break;
      }
    }
    return out;
  }

  async function libBrowseBuildIndex() {
    const tracks = await libBrowseLoadAllTracks();
    const albums = libBrowseGroupAlbums(tracks);
    const artists = libBrowseGroupArtists(tracks, albums);
    return { tracks, albums, artists };
  }

  function libBrowseFilterAlbums(albums, query) {
    const q = libBrowseFold(query).trim();
    if (!q) return albums;
    const terms = q.split(/\s+/).filter(Boolean);
    return albums.filter((a) => {
      const hay = libBrowseFold(a.album + ' ' + a.artist + ' ' + a.tracks.map((t) => t.title).join(' '));
      return terms.every((t) => hay.indexOf(t) >= 0);
    });
  }

  function libBrowseFilterArtists(artists, query) {
    const q = libBrowseFold(query).trim();
    if (!q) return artists;
    const terms = q.split(/\s+/).filter(Boolean);
    return artists.filter((a) => {
      const hay = libBrowseFold(a.artist + ' ' + a.tracks.map((t) => t.title + ' ' + t.album).join(' '));
      return terms.every((t) => hay.indexOf(t) >= 0);
    });
  }

  window.__amvLibraryBrowseLogic = {
    fold: libBrowseFold,
    trackKey: libBrowseTrackKey,
    parentFolder: libBrowseParentFolder,
    makeRow: libBrowseMakeRow,
    albumLabel: libBrowseAlbumLabel,
    artistLabel: libBrowseArtistLabel,
    groupAlbums: libBrowseGroupAlbums,
    groupArtists: libBrowseGroupArtists,
    loadAllTracks: libBrowseLoadAllTracks,
    buildIndex: libBrowseBuildIndex,
    filterAlbums: libBrowseFilterAlbums,
    filterArtists: libBrowseFilterArtists,
    coverUrl: libBrowseCoverUrl,
    formatBadge: libBrowseFormatBadge,
    primaryArtist: libBrowsePrimaryArtist,
    albumDisplayArtist: libBrowseAlbumDisplayArtist,
  };
