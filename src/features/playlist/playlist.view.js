  // ======================= Playlist panel (Liquid Glass) =======================
  const plPicker = $('plPicker'), plPickBtn = $('plPickBtn'), plPickName = $('plPickName'), plPickCount = $('plPickCount');
  const plMenu = $('plMenu'), searchInput = $('searchInput'), searchClear = $('searchClear');
  const srcFilterEl = $('srcFilter');
  const plListWrap = $('plListWrap'), plList = $('plList'), plSpacer = $('plSpacer'), plEmpty = $('plEmpty');
  const plFloatRow = $('plFloatRow'); plFloatRow._thumbKey = ''; plFloatRow._row = null; plFloatRow._vi = -1;
  const plFootL = $('plFootL'), plFootR = $('plFootR'), jumpNow = $('jumpNow');
  const plClearBtn = $('plClearAll');
  let plClearCtl = null, favClearCtl = null;
  const ROW_H = 54;
  const SRC_FILTER_KEY = 'amv.srcFilter';
  const SRC_FILTERS = ['all', 'fav', 'local', 'archive', 'downcode'];
  let initialSource = 'all';
  try {
    const sv = localStorage.getItem(SRC_FILTER_KEY);
    if (SRC_FILTERS.indexOf(sv) >= 0) initialSource = sv;
  } catch (e) {}

  const pl = {
    guid: '', index: -1, name: '', lists: [], trackCount: 0,
    allMode: true, allCount: 0, source: initialSource, pinnedPill: false,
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
  function updateSourcePills() {
    if (!srcFilterEl) return;
    const counts = { all: 0, fav: 0, local: 0, archive: 0, downcode: 0 };
    if (favMode) {
      counts.all = favorites.length;
      counts.fav = favorites.length;
      for (const f of favorites) {
        const s = favSourceKind(f);
        if (counts[s] !== undefined) counts[s]++;
      }
    } else {
      counts.all = pl.rows.length;
      for (const r of pl.rows) {
        const s = rowSource(r);
        if (counts[s] !== undefined) counts[s]++;
        if (isFavKey(favKeyOf(r.path, r.absolutePath, r.subsong))) counts.fav++;
      }
    }
    const activePinnedGuid = (!favMode && !pl.allMode && pl.source === 'all' && pl.pinnedPill && isPlaylistPinned(pl.guid)) ? pl.guid : '';
    for (const b of srcFilterEl.querySelectorAll('.srcPill')) {
      if (b.dataset.pinnedGuid) {
        const on = !!activePinnedGuid && b.dataset.pinnedGuid === activePinnedGuid;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        continue;
      }
      const src = b.dataset.src;
      let on;
      if (favMode) {
        if (src === 'fav') on = pl.source === 'all' || pl.source === 'fav';
        else if (src === 'all') on = false;
        else on = src === pl.source;
      } else {
        on = src === pl.source && !(activePinnedGuid && src === 'all');
        if (src === 'fav') on = false;
      }
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      const c = b.querySelector('.srcCnt');
      if (c) c.textContent = String(counts[src] || 0);
    }
  }
  function setSourceFilter(src, persist) {
    if (SRC_FILTERS.indexOf(src) < 0) src = 'all';
    pl.source = src;
    pl.pinnedPill = false;
    if (persist !== false) { try { localStorage.setItem(SRC_FILTER_KEY, src); } catch (e) {} }
    if (typeof closeRowCtxMenu === 'function') closeRowCtxMenu();
    if (favMode) renderFavList();
    else applyFilter();
  }
  async function activateSourceFilterPill(src) {
    if (SRC_FILTERS.indexOf(src) < 0) src = 'all';
    if (src === 'all') {
      if (favMode) setFavMode(false, false);
      if (!pl.allMode || pl.pinnedPill) await selectAllMode();
      else if (pl.source !== 'all') setSourceFilter('all');
      else { pl.pinnedPill = false; updateSourcePills(); updatePickerLabel(); }
      return;
    }
    if (src === 'fav') {
      if (!favMode) setFavMode(true);
      else if (pl.source !== 'all') setSourceFilter('all');
      return;
    }
    setSourceFilter(src);
  }
  if (srcFilterEl) {
    srcFilterEl.addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest('.srcPill') : null;
      if (!b) return;
      ev.preventDefault(); ev.stopPropagation();
      if (b.dataset.pinnedGuid) {
        const guid = b.dataset.pinnedGuid;
        const active = !favMode && !pl.allMode && pl.guid === guid && pl.pinnedPill && pl.source === 'all';
        if (!active) openPinnedPlaylist(guid).catch((e) => console.error(e));
        return;
      }
      const src = b.dataset.src;
      const needsAllScope = src === 'all' && (favMode || !pl.allMode || pl.pinnedPill);
      const needsFavScope = src === 'fav' && !favMode;
      if (src === pl.source && !needsAllScope && !needsFavScope) {
        if (pl.pinnedPill) { pl.pinnedPill = false; updateSourcePills(); updatePickerLabel(); }
        return;
      }
      activateSourceFilterPill(src).catch((e) => console.error(e));
    });
  }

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
  function fmtLen(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '';
    return fmtTime(sec);
  }

