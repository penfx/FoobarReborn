  // ======================= Playlist panel (Liquid Glass) =======================
  const plPicker = $('plPicker'), plPickBtn = $('plPickBtn'), plPickName = $('plPickName'), plPickCount = $('plPickCount');
  const plMenu = $('plMenu'), searchInput = $('searchInput'), searchClear = $('searchClear');
  const plListWrap = $('plListWrap'), plList = $('plList'), plSpacer = $('plSpacer'), plEmpty = $('plEmpty');
  const plFloatRow = $('plFloatRow'); plFloatRow._thumbKey = ''; plFloatRow._row = null; plFloatRow._vi = -1;
  const plFootL = $('plFootL'), plFootR = $('plFootR'), jumpNow = $('jumpNow');
  const plClearBtn = $('plClearAll');
  let plClearCtl = null, favClearCtl = null;
  const ROW_H = 54;
  const SRC_FILTER_KEY = 'amv.srcFilter';
  const SRC_FILTERS = ['all', 'fav', 'local', 'archive', 'downcode'];
  // Filter pills were removed; never restore a stale saved source filter on startup.
  try { localStorage.removeItem(SRC_FILTER_KEY); } catch (e) {}

  const pl = {
    guid: '', index: -1, name: '', lists: [], trackCount: 0,
    allMode: true, allCount: 0, source: 'all',
    rows: [], view: [], query: '',
    playingGuid: '', playingIndex: -1,
    selected: null, loadSeq: 0,
    locked: false, reorderBusy: false,
  };

  // ---- music source classification: local (Máy) vs Archive.org vs Downcode ----
  function normSrcPath(p) {
    let s = String(p || '').trim();
    if (/^file:\/\//i.test(s)) {
      try { s = decodeURIComponent(s.replace(/^file:\/\//i, '')); } catch (e) { s = s.replace(/^file:\/\//i, ''); }
    }
    return s.replace(/\\/g, '/');
  }
  function playlistSourceKind(name) {
    const s = String(name || '');
    if (/downcode/i.test(s)) return 'downcode';
    if (/archive\.org/i.test(s)) return 'archive';
    return '';
  }
  function isArchiveUrl(u) {
    return /^https?:\/\/(?:[^\/?#]+\.)?archive\.org(?:[:?#\/]|$)/i.test(String(u || ''));
  }
  function classifyTrackSource(info) {
    info = info || {};
    const raws = [info.path, info.absolutePath].filter(Boolean);
    for (const raw of raws) {
      const s = String(raw || '').trim();
      if (!s) continue;
      const p = normSrcPath(s);
      try { if (typeof dcIsDowncodeCachePath === 'function' && dcIsDowncodeCachePath(p)) return 'downcode'; } catch (e) {}
      try { if (typeof isBufPath === 'function' && isBufPath(p)) return 'archive'; } catch (e) {}
      if (/^\/(?:private\/)?tmp\/amv-downcode-cache(?:\/|$)/i.test(p) ||
          /(?:^|[\\/])amv-downcode-cache(?:[\\/]|$)/i.test(p) ||
          /^~\/Music\/Downcode(?:\/|$)/i.test(p) ||
          /(?:^|[\\/])Music[\\/]Downcode(?:[\\/]|$)/i.test(p)) return 'downcode';
      if (/^\/(?:private\/)?tmp\/amv-ia-cache(?:\/|$)/i.test(p) ||
          /^\/(?:private\/)?tmp\/amv-buffer-cache(?:\/|$)/i.test(p) ||
          /^~\/Music\/Archive\.org(?:\/|$)/i.test(p) ||
          /(?:^|\/)Music\/Archive\.org(?:\/|$)/i.test(p)) return 'archive';
      if (isArchiveUrl(s)) return 'archive';
      try {
        if (typeof getOriginalUrl === 'function') {
          const orig = getOriginalUrl(s);
          if (orig && orig !== s && isArchiveUrl(orig)) return 'archive';
        }
      } catch (e) {}
    }
    const pk = playlistSourceKind(info.playlistName || info.playlist || '');
    if (pk) return pk;
    if (info.favSource === 'archive') return 'archive';
    return 'local';
  }
  function favSourceKind(f) {
    return classifyTrackSource({ path: f && f.path, absolutePath: f && f.absolutePath, playlistName: '', favSource: f && f.source });
  }
  function rowIdentityKey(r) {
    if (typeof favKeyOf === 'function') return favKeyOf(r.path, r.absolutePath, r.subsong);
    return String(r.absolutePath || r.path || '') + '|' + (r.subsong || 0);
  }
  function rowGuid(r) { return (r && r.guid) || pl.guid; }
  function rowSource(r) {
    if (r && r.src) return r.src;
    const s = classifyTrackSource(r || {});
    if (r) r.src = s;
    return s;
  }
  function rowPassesSourceFilter(r) {
    const f = pl.source;
    if (f === 'all') return true;
    if (f === 'fav') return isFavKey(favKeyOf(r.path, r.absolutePath, r.subsong));
    return rowSource(r) === f;
  }
  function favPassesSourceFilter(f) {
    if (pl.source === 'all' || pl.source === 'fav') return true;
    return favSourceKind(f) === pl.source;
  }
  // Internal source filter switch is kept for sidebar navigation (e.g. Local Files)
  // even though the visible filter pill bar has been removed.
  function setSourceFilter(src) {
    if (SRC_FILTERS.indexOf(src) < 0) src = 'all';
    pl.source = src;
    if (typeof closeRowCtxMenu === 'function') closeRowCtxMenu();
    if (favMode) renderFavList();
    else applyFilter();
  }
  async function activateSourceFilter(src) {
    if (SRC_FILTERS.indexOf(src) < 0) src = 'all';
    if (src === 'all') {
      if (favMode) setFavMode(false, false);
      if (!pl.allMode) await selectAllMode();
      else if (pl.source !== 'all') setSourceFilter('all');
      return;
    }
    if (src === 'fav') {
      if (!favMode) setFavMode(true);
      else if (pl.source !== 'all') setSourceFilter('all');
      return;
    }
    setSourceFilter(src);
  }
  window.__amvPlaylist = Object.assign(window.__amvPlaylist || {}, {
    activateSource: activateSourceFilter,
    setSourceFilter: setSourceFilter,
    classifyTrackSource: classifyTrackSource,
  });

  function foldText(s) {
    s = String(s || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return s.replace(/đ/g, 'd');
  }
  function parentFolder(p) {
    const s = String(p || '').replace(/^file:\/\//, '');
    const parts = s.split(/[\\/]/);
    return parts.length >= 2 ? parts[parts.length - 2] : '';
  }
  function fileTitle(p) {
    let s = String(p || '');
    if (/^https?:\/\//i.test(s)) s = s.split(/[?#]/)[0];
    const base = s.split(/[\\/]/).pop() || '';
    return decodeDisplayText(base.replace(/\.[a-z0-9]{2,5}$/i, ''));
  }
  function searchFileName(p) {
    const s = String(p || '').split(/[?#]/)[0];
    const base = s.split(/[\\/]/).pop() || '';
    return decodeDisplayText(base);
  }
  function syncGlobalSearchMirror() {
    try {
      const g = document.getElementById('libGlobalSearch');
      if (g && g.value !== (searchInput.value || '')) g.value = searchInput.value || '';
    } catch (e) {}
  }
  function fmtLen(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '';
    return fmtTime(sec);
  }

