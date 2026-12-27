  // ======================= Lịch sử (search & album history) =======================
  const HIST_KEY = 'amv.searchHistory.v1';
  const HIST_MIGRATED_KEY = 'amv.searchHistoryMigrated';
  const HIST_MAX = 200;
  const HIST_NO_MATCH_KEY = 'history.noMatch';
  const HIST_DC_EMPTY_KEY = 'history.dcEmpty';
  const HIST_IA_EMPTY_KEY = 'history.iaEmpty';
  const iaSubTabs = $('iaSubTabs'), iaSubMain = $('iaSubMain'), iaSubHist = $('iaSubHist');
  const dcSubTabs = $('dcSubTabs'), dcSubMain = $('dcSubMain'), dcSubHist = $('dcSubHist');
  const dcHistSearch = $('dcHistSearch'), dcHistSearchClear = $('dcHistSearchClear');
  const dcHistList = $('dcHistList'), dcHistEmpty = $('dcHistEmpty'), dcHistCount = $('dcHistCount');
  const dcHistClearBtn = $('dcHistClearAll'), dcHistBadge = $('dcHistBadge');
  const iaHistSearch = $('iaHistSearch'), iaHistSearchClear = $('iaHistSearchClear');
  const iaHistPills = $('iaHistPills'), iaHistList = $('iaHistList'), iaHistEmpty = $('iaHistEmpty');
  const iaHistCount = $('iaHistCount'), iaHistClearBtn = $('iaHistClearAll'), iaHistBadge = $('iaHistBadge');
  let hist = [];
  let dcHistQuery = '';
  let iaHistQuery = '';
  let iaHistFilter = 'all';
  let iaSubView = 'main';
  let dcSubView = 'main';
  let dcHistClearCtl = null;
  let iaHistClearCtl = null;

  function histClean(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }
  function histNorm(s) {
    return String(s == null ? '' : s).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }
  function histKeyFor(e) {
    if (!e) return '';
    if (e.kind === 'dc') return 'dc:' + histClean(e.input || e.url).toLowerCase();
    if (e.kind === 'ia-album') return 'ia-album:' + histClean(e.identifier || e.url).toLowerCase();
    if (e.kind === 'ia-search') return 'ia-search:' + histClean(e.query || e.title).toLowerCase();
    return '';
  }
  function histCleanEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = raw.kind === 'dc' || raw.kind === 'ia-album' || raw.kind === 'ia-search' ? raw.kind : '';
    if (!kind) return null;
    const e = {
      kind,
      title: histClean(raw.title),
      input: histClean(raw.input),
      url: histClean(raw.url),
      source: histClean(raw.source),
      trackCount: Math.max(0, parseInt(raw.trackCount, 10) || 0),
      cover: histClean(raw.cover),
      ts: Number(raw.ts) || 0,
      artist: histClean(raw.artist),
      identifier: histClean(raw.identifier),
      query: histClean(raw.query),
      resultCount: Math.max(0, parseInt(raw.resultCount, 10) || 0),
      gdriveType: histClean(raw.gdriveType),
      gdriveId: histClean(raw.gdriveId),
      cacheKey: histClean(raw.cacheKey),
    };
    e.key = histKeyFor(e);
    return e.key ? e : null;
  }
  function histSave() {
    try { localStorage.setItem(HIST_KEY, JSON.stringify(hist)); } catch (e) {}
  }
  function histSourceForInput(raw) {
    const s = String(raw || '').trim();
    if (/drive\.google\.com|docs\.google\.com/i.test(s)) return 'G-Drive';
    if (/transfer\.it/i.test(s)) return 'Transfer.it';
    if (/archive\.org/i.test(s)) return 'Archive.org';
    return 'Downcode';
  }
  function histSourceLabel(res, isLink, input) {
    if (!isLink) return 'Downcode';
    const host = String((res && res.host) || '').toLowerCase();
    const kind = res && res.kind;
    if (kind === 'gdrive' || /drive\.google\.com|docs\.google\.com/.test(host)) return 'G-Drive';
    if (kind === 'transfer' || /transfer\.it/.test(host)) return 'Transfer.it';
    if (kind === 'archive' || /archive\.org/.test(host)) return 'Archive.org';
    return host || histSourceForInput(input);
  }
  function histDcCover(album) {
    const c = album && album.cover;
    if (!c) return '';
    if (c.gdrive && c.gdrive.id) return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(c.gdrive.id) + '&sz=w200';
    if (c.id && album.source === 'gdrive') return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(c.id) + '&sz=w200';
    if (c.localPath) return dcFileUrl(c.localPath);
    return '';
  }
  function histUpsert(entry) {
    const clean = histCleanEntry(entry);
    if (!clean) return;
    const idx = hist.findIndex((x) => x && x.key === clean.key);
    const old = idx >= 0 ? hist[idx] : null;
    const merged = old ? Object.assign({}, old) : {};
    if (clean.title) merged.title = clean.title;
    if (clean.input) merged.input = clean.input;
    if (clean.url) merged.url = clean.url;
    if (clean.source) merged.source = clean.source;
    if (clean.cover) merged.cover = clean.cover;
    if (clean.artist) merged.artist = clean.artist;
    if (clean.identifier) merged.identifier = clean.identifier;
    if (clean.query) merged.query = clean.query;
    if (clean.trackCount > 0 || !old) merged.trackCount = clean.trackCount;
    if (clean.kind === 'ia-search' || !old) merged.resultCount = clean.resultCount;
    if (clean.gdriveType) merged.gdriveType = clean.gdriveType;
    if (clean.gdriveId) merged.gdriveId = clean.gdriveId;
    if (clean.cacheKey) merged.cacheKey = clean.cacheKey;
    merged.kind = clean.kind;
    merged.key = clean.key;
    merged.ts = Date.now();
    if (idx >= 0) hist.splice(idx, 1);
    hist.unshift(merged);
    if (hist.length > HIST_MAX) hist.length = HIST_MAX;
    histSave();
    histRenderAll();
  }
  function histRecordDc(input, info) {
    const norm = String(input || '').trim();
    if (!norm) return;
    info = info || {};
    const isLink = dcLooksLikeUrlInput(norm);
    histUpsert({
      kind: 'dc',
      input: norm,
      title: info.title || '',
      url: info.url || (isLink ? norm : ''),
      source: info.source || (isLink ? histSourceForInput(norm) : 'Downcode'),
      trackCount: info.trackCount || 0,
      cover: info.cover || '',
      gdriveType: info.gdriveType || '',
      gdriveId: info.gdriveId || '',
      cacheKey: info.cacheKey || '',
    });
  }
  function histGdriveFolderUrlFor(text, fid) {
    const s = String(text || '');
    if (!fid || s.indexOf(fid) < 0) return false;
    return new RegExp('/folders/' + fid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[/?#]|$)', 'i').test(s);
  }
  function histSetGdriveFile(fid, fileUrl) {
    const id = String(fid || '').trim();
    if (!id) return;
    let changed = false;
    const key = 'gdrive-' + id;
    for (const e of hist) {
      if (!e || e.kind !== 'dc') continue;
      const blob = [e.gdriveId, e.url, e.input, e.cacheKey, e.cover].join(' ');
      if (blob.indexOf(id) < 0) continue;
      if (e.gdriveType !== 'file') { e.gdriveType = 'file'; changed = true; }
      if (e.gdriveId !== id) { e.gdriveId = id; changed = true; }
      if (e.cacheKey !== key) { e.cacheKey = key; changed = true; }
      if (fileUrl && histGdriveFolderUrlFor(e.url, id)) { e.url = fileUrl; changed = true; }
    }
    if (changed) {
      histSave();
      histRenderAll();
    }
  }
  function histRecordIaAlbum(info) {
    info = info || {};
    const id = histClean(info.identifier);
    if (!id) return;
    histUpsert({
      kind: 'ia-album',
      identifier: id,
      title: info.title || '',
      artist: info.artist || '',
      query: info.query || '',
      url: info.url || ('https://archive.org/details/' + encodeURIComponent(id)),
      source: 'Archive.org',
      trackCount: info.trackCount || 0,
      cover: info.cover || '',
    });
  }
  function histRecordIaSearch(query, resultCount) {
    const q = histClean(query);
    if (!q) return;
    if (/^https?:\/\//i.test(q) || /(?:^|\/\/|\.)archive\.org(?:\/|$)/i.test(q)) return;
    histUpsert({
      kind: 'ia-search',
      query: q,
      resultCount: Math.max(0, parseInt(resultCount, 10) || 0),
      source: 'Archive.org',
    });
  }
  function histShortUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    let m = /^(drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders|file\/d)\/)([A-Za-z0-9_-]{8,})/i.exec(s);
    if (m) return m[1] + m[2].slice(0, 4) + '...';
    m = /^(docs\.google\.com\/[^/]+\/d\/)([A-Za-z0-9_-]{8,})/i.exec(s);
    if (m) return m[1] + m[2].slice(0, 4) + '...';
    m = /^(transfer\.it\/t\/)([A-Za-z0-9_-]{8,})/i.exec(s);
    if (m) return m[1] + m[2].slice(0, 6) + '...';
    m = /^(archive\.org\/details\/)([^/?#]{14,})/i.exec(s);
    if (m) return m[1] + m[2].slice(0, 12) + '...';
    if (s.length > 46) s = s.slice(0, 43).trimEnd() + '...';
    return s;
  }
  function histTitleFor(e) {
    if (!e) return '';
    if (e.kind === 'ia-search') return decodeDisplayText(e.query || T('history.search'));
    if (e.title) return decodeDisplayText(e.title);
    if (e.kind === 'ia-album') return decodeDisplayText(e.identifier || e.url || 'Album');
    return decodeDisplayText(e.input || e.url || 'Downcode');
  }
  function histSubFor(e) {
    const parts = [];
    if (e.kind === 'ia-search') {
      if (e.resultCount > 0) parts.push(T('history.resultCount', { n: e.resultCount }));
      return parts.join(' · ') || T('history.keywordTitle');
    }
    if (e.kind === 'ia-album') {
      if (e.query) parts.push(T('history.keywordPrefix', { q: decodeDisplayText(e.query) }));
      else if (e.identifier) parts.push(decodeDisplayText(e.identifier));
      if (e.trackCount > 0) parts.push(T('common.tracks', { n: e.trackCount }));
      return parts.join(' · ');
    }
    if (e.source) parts.push(e.source);
    if (e.trackCount > 0) parts.push(T('common.tracks', { n: e.trackCount }));
    const inp = String(e.input || '').trim();
    const isUrl = inp && dcLooksLikeUrlInput(inp);
    if (inp && !isUrl) {
      parts.push(T('history.codePrefix', { code: decodeDisplayText(inp) }));
      if (e.url) parts.push(histShortUrl(decodeDisplayText(e.url)));
    } else {
      const u = e.url || inp;
      if (u) parts.push(histShortUrl(decodeDisplayText(u)));
    }
    return parts.join(' · ');
  }
  function histMatchesScoped(e, scope, qToks, filter) {
    if (scope === 'dc' && e.kind !== 'dc') return false;
    if (scope === 'ia' && e.kind !== 'ia-album' && e.kind !== 'ia-search') return false;
    if (scope === 'ia' && filter === 'album' && e.kind !== 'ia-album') return false;
    if (scope === 'ia' && filter === 'search' && e.kind !== 'ia-search') return false;
    if (!qToks.length) return true;
    const hay = histNorm([
      e.title, decodeDisplayText(e.title),
      e.input, decodeDisplayText(e.input),
      e.url, decodeDisplayText(e.url),
      e.identifier, decodeDisplayText(e.identifier),
      e.query, decodeDisplayText(e.query),
      e.artist, decodeDisplayText(e.artist),
      histTitleFor(e), histSubFor(e),
      e.source,
    ].join(' '));
    return qToks.every((t) => hay.indexOf(t) >= 0);
  }
  function histEntriesDc() { return hist.filter((e) => e && e.kind === 'dc'); }
  function histEntriesIa() { return hist.filter((e) => e && (e.kind === 'ia-album' || e.kind === 'ia-search')); }
  function histDeleteKey(key) {
    const i = hist.findIndex((x) => x && x.key === key);
    if (i < 0) return;
    hist.splice(i, 1);
    histSave();
    histRenderAll();
  }
  function histClearScope(scope) {
    const keep = hist.filter((e) => {
      if (!e) return false;
      if (scope === 'dc') return e.kind !== 'dc';
      if (scope === 'ia') return e.kind !== 'ia-album' && e.kind !== 'ia-search';
      return true;
    });
    if (keep.length === hist.length) return;
    hist = keep;
    histSave();
    histRenderAll();
  }
  function setIaSubTab(view) {
    iaSubView = view === 'hist' ? 'hist' : 'main';
    if (iaSubMain) iaSubMain.classList.toggle('show', iaSubView === 'main');
    if (iaSubHist) iaSubHist.classList.toggle('show', iaSubView === 'hist');
    if (iaSubTabs) {
      for (const b of iaSubTabs.querySelectorAll('.subSeg')) {
        const on = b.dataset.iaSub === iaSubView;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }
    if (iaSubView === 'hist') histRenderIa();
  }
  function setDcSubTab(view) {
    dcSubView = view === 'hist' ? 'hist' : 'main';
    if (dcSubMain) dcSubMain.classList.toggle('show', dcSubView === 'main');
    if (dcSubHist) dcSubHist.classList.toggle('show', dcSubView === 'hist');
    if (dcSubTabs) {
      for (const b of dcSubTabs.querySelectorAll('.subSeg')) {
        const on = b.dataset.dcSub === dcSubView;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }
    if (dcSubView === 'hist') histRenderDc();
  }
  function iaSubOnPanelShow() {
    if (iaSubView === 'hist') histRenderIa();
  }
  function dcSubOnPanelShow() {
    if (dcSubView === 'hist') histRenderDc();
  }
  function histOpenEntry(e) {
    if (!e) return;
    if (e.kind === 'dc') {
      const val = e.input || e.url;
      if (!val) return;
      if (ia.tab !== 'dc') setSideTab('dc');
      setDcSubTab('main');
      dcCode.value = val;
      dcClear.classList.toggle('show', true);
      dcSubmitCode();
      return;
    }
    if (e.kind === 'ia-album') {
      if (!e.identifier) return;
      if (ia.tab !== 'ia') setSideTab('ia');
      setIaSubTab('main');
      openIaItem(e.identifier, '', { query: e.query || '' });
      return;
    }
    if (e.kind === 'ia-search') {
      if (!e.query) return;
      if (ia.tab !== 'ia') setSideTab('ia');
      setIaSubTab('main');
      iaSearch.value = e.query;
      iaClear.classList.add('show');
      submitIaSearch();
    }
  }
  function histMakeRow(e) {
    const row = document.createElement('div');
    row.className = 'histRow';
    row.dataset.kind = e.kind;
    row.dataset.key = e.key;
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    const cov = document.createElement('div'); cov.className = 'histCov';
    const ph = document.createElement('span'); ph.className = 'ph';
    ph.innerHTML = e.kind === 'ia-search'
      ? '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m10.6 10.6 3.2 3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 12V4.2l7-1.7v7.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.5" cy="12" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="11.5" cy="10.3" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
    cov.appendChild(ph);
    if (e.cover) {
      const img = document.createElement('img');
      img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', () => { img.remove(); });
      img.src = e.cover;
      cov.appendChild(img);
    }
    const meta = document.createElement('div'); meta.className = 'histMeta';
    const title = document.createElement('div'); title.className = 'histTitle';
    const titleText = histTitleFor(e);
    title.textContent = titleText; title.title = titleText;
    const sub = document.createElement('div'); sub.className = 'histSub';
    const subText = histSubFor(e);
    sub.textContent = subText; sub.title = subText;
    meta.appendChild(title); meta.appendChild(sub);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'histDel'; del.textContent = '\u00d7';
    del.title = T('history.delTitle'); del.setAttribute('aria-label', T('history.delAria'));
    del.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); histDeleteKey(e.key); });
    row.appendChild(cov); row.appendChild(meta); row.appendChild(del);
    row.addEventListener('click', () => histOpenEntry(e));
    row.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); histOpenEntry(e); }
    });
    return row;
  }
  function histRenderPanel(scope) {
    const isDc = scope === 'dc';
    const listEl = isDc ? dcHistList : iaHistList;
    const emptyEl = isDc ? dcHistEmpty : iaHistEmpty;
    const countEl = isDc ? dcHistCount : iaHistCount;
    const clearCtl = isDc ? dcHistClearCtl : iaHistClearCtl;
  const badgeEl = isDc ? dcHistBadge : iaHistBadge;
    if (!listEl) return;
    for (const r of listEl.querySelectorAll('.histRow')) r.remove();
    const qRaw = isDc ? dcHistQuery : iaHistQuery;
    const q = histNorm(qRaw);
    const qToks = q ? q.split(' ').filter(Boolean) : [];
    const pool = isDc ? histEntriesDc() : histEntriesIa();
    const filter = isDc ? 'all' : iaHistFilter;
    const shown = pool.filter((e) => histMatchesScoped(e, scope, qToks, filter));
    if (emptyEl) {
      emptyEl.textContent = pool.length ? T(HIST_NO_MATCH_KEY) : (isDc ? T(HIST_DC_EMPTY_KEY) : T(HIST_IA_EMPTY_KEY));
      emptyEl.classList.toggle('show', shown.length === 0);
    }
    for (const e of shown) listEl.appendChild(histMakeRow(e));
    if (countEl) countEl.textContent = T('common.items', { n: shown.length });
    if (clearCtl) clearCtl.setEnabled(pool.length > 0);
    if (badgeEl) badgeEl.textContent = pool.length > 0 ? String(pool.length) : '';
  }
  function histRenderDc() { histRenderPanel('dc'); }
  function histRenderIa() { histRenderPanel('ia'); }
  function histRenderAll() {
    histRenderDc();
    histRenderIa();
  }
  function histWireSearch(searchEl, clearEl, scope) {
    if (!searchEl || !clearEl) return;
    const onInput = () => {
      const v = searchEl.value || '';
      if (scope === 'dc') dcHistQuery = v;
      else iaHistQuery = v;
      clearEl.classList.toggle('show', !!v.trim());
      if (scope === 'dc') histRenderDc();
      else histRenderIa();
    };
    searchEl.addEventListener('input', onInput);
    searchEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        searchEl.value = '';
        if (scope === 'dc') dcHistQuery = '';
        else iaHistQuery = '';
        clearEl.classList.remove('show');
        if (scope === 'dc') histRenderDc();
        else histRenderIa();
        searchEl.blur();
      }
      ev.stopPropagation();
    });
    clearEl.addEventListener('click', () => {
      searchEl.value = '';
      if (scope === 'dc') dcHistQuery = '';
      else iaHistQuery = '';
      clearEl.classList.remove('show');
      searchEl.focus();
      if (scope === 'dc') histRenderDc();
      else histRenderIa();
    });
  }
  function histMigrateLegacy() {
    let done = false;
    try { done = localStorage.getItem(HIST_MIGRATED_KEY) === '1'; } catch (e) {}
    if (done) return;
    let recent = [];
    try {
      const v = JSON.parse(localStorage.getItem('amv.dcRecent') || '[]');
      if (Array.isArray(v)) {
        recent = v.map((x) => (typeof x === 'string' ? x.trim() : (x && typeof x.v === 'string' ? x.v.trim() : '')))
          .filter(Boolean);
      }
    } catch (e) { recent = []; }
    let labels = {};
    try {
      const m = JSON.parse(localStorage.getItem('amv.dcRecentLabels') || '{}');
      if (m && typeof m === 'object' && !Array.isArray(m)) labels = m;
    } catch (e) { labels = {}; }
    const seen = new Set(hist.map((e) => e.key));
    const base = Date.now();
    let added = 0;
    recent.forEach((c, i) => {
      const isLink = dcLooksLikeUrlInput(c);
      const key = 'dc:' + c.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      let title = histClean(labels[c]);
      if (!title || title === c) title = '';
      hist.push({
        kind: 'dc', key,
        title,
        input: c,
        url: isLink ? c : '',
        source: isLink ? histSourceForInput(c) : 'Downcode',
        trackCount: 0, cover: '', ts: base - i,
        artist: '', identifier: '', query: '', resultCount: 0,
      });
      added++;
    });
    if (added) {
      hist.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
      if (hist.length > HIST_MAX) hist.length = HIST_MAX;
      histSave();
    }
    try { localStorage.setItem(HIST_MIGRATED_KEY, '1'); } catch (e) {}
  }

  try {
    const raw = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
    if (Array.isArray(raw)) {
      const seen = new Set();
      hist = raw.map(histCleanEntry).filter((e) => {
        if (!e || seen.has(e.key)) return false;
        seen.add(e.key);
        return true;
      });
    }
  } catch (e) { hist = []; }
  if (iaSubTabs) {
    iaSubTabs.addEventListener('click', (ev) => {
      const b = ev.target.closest('.subSeg');
      if (b && b.dataset.iaSub) setIaSubTab(b.dataset.iaSub);
    });
  }
  if (dcSubTabs) {
    dcSubTabs.addEventListener('click', (ev) => {
      const b = ev.target.closest('.subSeg');
      if (b && b.dataset.dcSub) setDcSubTab(b.dataset.dcSub);
    });
  }
  histWireSearch(dcHistSearch, dcHistSearchClear, 'dc');
  histWireSearch(iaHistSearch, iaHistSearchClear, 'ia');
  if (iaHistPills) {
    iaHistPills.addEventListener('click', (ev) => {
      const b = ev.target.closest('.histPill');
      if (!b) return;
      iaHistFilter = b.dataset.iaHistFilter || 'all';
      for (const x of iaHistPills.querySelectorAll('.histPill')) {
        const on = x.dataset.iaHistFilter === iaHistFilter;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      histRenderIa();
    });
  }
  dcHistClearCtl = makeClearControl(dcHistClearBtn, () => histClearScope('dc'), 'common.clearHistory');
  iaHistClearCtl = makeClearControl(iaHistClearBtn, () => histClearScope('ia'), 'common.clearHistory');
  histMigrateLegacy();
  histRenderAll();

  // Re-apply dynamic UI labels when the language changes (static labels are handled by i18n script).
  function refreshLangUI() {
    try {
      searchInput.placeholder = favMode ? T('search.favPlaceholder') : T('search.placeholder');
      renderTransport();
      renderVolume();
      paintFadeBtnTitle();
      renderSleep();
      updateArchiveLinkUI();
      repaintDlButtons();
      updateCardActs();
      if (state === 'stopped' && !(typeof lsRestoredShowing === 'function' && lsRestoredShowing())) titleEl.textContent = T('player.notPlaying');
      stateEl.textContent = '';
      if (typeof paintUpgBadge === 'function') paintUpgBadge();
      if (typeof updateBufBadge === 'function') updateBufBadge();

      renderPlaylistMenu();
      if (addPlState && addPlPickerEl && addPlPickerEl.classList.contains('open')) {
        renderAddPicker();
        positionAddPicker(addPlState.anchor);
      }
      if (favMode) renderFavList(); else applyFilter();
      updatePickerLabel();
      if (plClearCtl) plClearCtl.reset();
      if (favClearCtl) favClearCtl.reset();

      histRenderAll();
      if (dcHistClearCtl) dcHistClearCtl.reset();
      if (iaHistClearCtl) iaHistClearCtl.reset();

      renderChips();
      paintIaQualitySel();
      if (ia.item && ia.view === 'item') {
        const sc = iaTracks.scrollTop;
        renderIaItem();
        iaTracks.scrollTop = sc;
      } else if (ia.view === 'results') {
        if (!ia.query && !ia.docs.length) renderIaHome();
        else renderIaResults();
      }

      if (dc.album && dc.view === 'item') {
        const dcf = Array.isArray(dc.album.folders) ? dc.album.folders : [];
        const subParts = [];
        if (dcf.length) subParts.push(T('dc.folderCount', { n: dcf.length }));
        if (dc.album.tracks.length || !dcf.length) subParts.push(T('common.tracks', { n: dc.album.tracks.length }));
        if (dc.album.total) subParts.push(fmtSize(dc.album.total));
        const transferTitle = decodeDisplayText(dc.album.transferTitle || '');
        if (transferTitle && transferTitle !== decodeDisplayText(dc.album.title)) subParts.push(transferTitle);
        dcSub.textContent = subParts.filter(Boolean).join(' · ');
        dcSetHint(decodeDisplayText(dc.album.title));
        if (!dc.busy) {
          dcAddAll.textContent = T('ia.addAll');
          dcSaveAll.textContent = T('dc.downloadAll');
        }
      }
      try {
        if (lyricsOverlay && lyricsOverlay.classList.contains('show') && typeof currentLyricsRaw !== 'undefined' && currentLyricsRaw) renderLyrics(currentLyricsRaw);
      } catch (e) {}
      if (typeof refreshOutDevLangUI === 'function') refreshOutDevLangUI();
    } catch (e) { console.error(e); }
  }
  document.addEventListener('amv-lang-change', refreshLangUI);
  // ---------- Output device picker (foobar2000 native output device API) ----------
  let outDevices = [];
  let outDevCurrent = null;
  let outDevLoaded = false;
  let outDevBusy = false;
  let outDevSig = '';
  const OD_CHECK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4 6.5 11.6 12.8 4.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function outDevFingerprint() {
    return JSON.stringify({ c: outDevCurrent ? [outDevCurrent.outputId, outDevCurrent.deviceId] : null, d: outDevices.map((d) => [d.name, d.outputId, d.deviceId]) });
  }
  function renderOutDevButton() {
    if (!outDevBtn || !outDevName) return;
    const hasDev = !!(outDevCurrent && outDevCurrent.name);
    const name = hasDev ? outDevCurrent.name : (outDevLoaded && !outDevices.length ? T('od.unavailable') : T('od.label'));
    outDevName.textContent = name;
    const full = hasDev ? (T('od.activePrefix') + ': ' + name) : name;
    outDevBtn.title = full;
    outDevBtn.setAttribute('aria-label', full);
    outDevBtn.classList.toggle('unavailable', !hasDev);
  }
  function renderOutDevMenu(force) {
    if (!outDevMenu || !outDevList) return;
    const sig = outDevBusy ? 'busy' : (outDevLoaded ? outDevFingerprint() : 'loading');
    if (!force && sig === outDevSig) return;
    outDevSig = sig;
    outDevList.innerHTML = '';
    if (!outDevLoaded) {
      const m = document.createElement('div'); m.className = 'odMsg'; m.textContent = T('od.loading');
      outDevList.appendChild(m);
      return;
    }
    if (!outDevices.length) {
      const m = document.createElement('div'); m.className = 'odMsg'; m.textContent = T('od.empty');
      outDevList.appendChild(m);
      return;
    }
    for (const d of outDevices) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'odItem' + (d.isCurrent ? ' active' : '');
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', d.isCurrent ? 'true' : 'false');
      b.title = d.name;
      b.disabled = outDevBusy;
      const chk = document.createElement('span'); chk.className = 'odCheck'; chk.innerHTML = OD_CHECK_SVG;
      const nm = document.createElement('span'); nm.className = 'odItemName'; nm.textContent = d.name;
      b.appendChild(chk); b.appendChild(nm);
      b.addEventListener('click', () => { chooseOutDevice(d); });
      outDevList.appendChild(b);
    }
    if (outDevMenu.classList.contains('open')) {
      try {
        const focus = outDevList.querySelector('.odItem.active') || outDevList.querySelector('.odItem');
        if (focus && document.activeElement !== outDevRefresh) focus.focus({ preventScroll: true });
      } catch (e) {}
    }
  }
  function outDevDevicesReady() { return outDevLoaded && outDevices.length > 0; }
  function refreshOutDevLangUI() {
    if (outDevMenu) outDevMenu.setAttribute('aria-label', T('od.menuLabel'));
    if (outDevRefresh) {
      outDevRefresh.title = T('od.refresh');
      outDevRefresh.setAttribute('aria-label', T('od.refresh'));
    }
    renderOutDevButton();
    renderOutDevMenu(true);
  }
  async function refreshOutDevices(opts) {
    opts = opts || {};
    if (opts.spin && outDevRefresh) outDevRefresh.classList.add('spin');
    const r = await callResult('config.getOutputDevices', {});
    if (outDevRefresh) outDevRefresh.classList.remove('spin');
    if (!r.ok) {
      outDevLoaded = true;
      if (opts.reportError) showToast(T('od.refreshFailed') + (r.error ? ': ' + r.error : ''), { err: true, ms: 3200 });
      renderOutDevButton();
      renderOutDevMenu();
      return false;
    }
    const raw = Array.isArray(r.data.devices) ? r.data.devices : [];
    outDevices = raw.filter((d) => d && typeof d === 'object' && typeof d.name === 'string').map((d) => ({
      name: d.name,
      id: String(d.id || d.deviceId || ''),
      outputId: String(d.outputId || ''),
      deviceId: String(d.deviceId || d.id || ''),
      isCurrent: !!d.isCurrent,
    }));
    outDevCurrent = outDevices.find((d) => d.isCurrent) || null;
    outDevLoaded = true;
    renderOutDevButton();
    renderOutDevMenu();
    return true;
  }
  function positionOutDevMenu() {
    if (!outDevMenu || !outDevMenu.classList.contains('open')) return;
    const br = outDevBtn.getBoundingClientRect();
    const mr = outDevMenu.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    let left = br.left + br.width / 2 - mr.width / 2;
    left = Math.max(m, Math.min(vw - mr.width - m, left));
    let top = br.top - mr.height - 10;
    if (top < m) top = br.bottom + 10;
    top = Math.max(m, Math.min(vh - mr.height - m, top));
    outDevMenu.style.left = Math.round(left) + 'px';
    outDevMenu.style.top = Math.round(top) + 'px';
  }
  async function openOutDevMenu() {
    if (!outDevMenu || outDevMenu.classList.contains('open')) return;
    outDevMenu.classList.add('open');
    outDevMenu.setAttribute('aria-hidden', 'false');
    outDevBtn.setAttribute('aria-expanded', 'true');
    renderOutDevMenu(true);
    positionOutDevMenu();
    const hadDevices = outDevDevicesReady();
    await refreshOutDevices({ reportError: false });
    positionOutDevMenu();
    if (outDevMenu.classList.contains('open')) {
      if (!hadDevices) {
        try {
          const focus = outDevList.querySelector('.odItem.active') || outDevList.querySelector('.odItem');
          if (focus) focus.focus({ preventScroll: true });
        } catch (e) {}
      }
    }
  }
  function closeOutDevMenu(refocus) {
    if (!outDevMenu || !outDevMenu.classList.contains('open')) return;
    outDevMenu.classList.remove('open');
    outDevMenu.setAttribute('aria-hidden', 'true');
    outDevBtn.setAttribute('aria-expanded', 'false');
    if (refocus) { try { outDevBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
  async function chooseOutDevice(d) {
    if (!d || outDevBusy) return;
    if (d.isCurrent) { closeOutDevMenu(true); return; }
    outDevBusy = true;
    renderOutDevMenu(true);
    const r = await callResult('config.setOutputDevice', { outputId: d.outputId, deviceId: d.deviceId });
    if (!r.ok) {
      outDevBusy = false;
      showToast(T('od.failed') + (r.error ? ': ' + r.error : ''), { err: true, ms: 3600 });
      await refreshOutDevices({ reportError: false });
      positionOutDevMenu();
      return;
    }
    outDevBusy = false;
    await refreshOutDevices({ reportError: false });
    const cur = outDevCurrent;
    const switched = !!(cur && cur.outputId === d.outputId && cur.deviceId === d.deviceId);
    if (switched) {
      showToast(T('od.switched', { name: cur.name }), { ms: 2200 });
      closeOutDevMenu(true);
    } else {
      showToast(T('od.failed'), { err: true, ms: 3600 });
      positionOutDevMenu();
    }
  }
  if (outDevBtn) {
    outDevBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (outDevMenu.classList.contains('open')) closeOutDevMenu(true);
      else openOutDevMenu();
    });
  }
  if (outDevMenu) {
    outDevMenu.addEventListener('click', (ev) => ev.stopPropagation());
    document.addEventListener('click', (ev) => {
      if (!outDevMenu.classList.contains('open')) return;
      if (outDevMenu.contains(ev.target) || outDevBtn.contains(ev.target)) return;
      closeOutDevMenu(false);
    });
    document.addEventListener('keydown', (ev) => {
      if (!outDevMenu.classList.contains('open')) return;
      if (ev.key === 'Escape' || ev.key === 'Esc') { ev.preventDefault(); ev.stopPropagation(); closeOutDevMenu(true); return; }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        const items = [...outDevList.querySelectorAll('.odItem:not(:disabled)')];
        if (!items.length) return;
        const i = items.indexOf(document.activeElement);
        const next = ev.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
        items[next].focus();
        ev.preventDefault();
      }
    }, true);
  }
  if (outDevRefresh) {
    outDevRefresh.title = T('od.refresh');
    outDevRefresh.setAttribute('aria-label', T('od.refresh'));
    outDevRefresh.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      outDevSig = '';
      await refreshOutDevices({ reportError: true, spin: true });
      positionOutDevMenu();
      try { outDevRefresh.focus({ preventScroll: true }); } catch (e) {}
    });
  }
  renderOutDevButton();
  refreshOutDevices({ reportError: false });
  setInterval(() => {
    if (document.hidden || outDevBusy || (outDevMenu && outDevMenu.classList.contains('open'))) return;
    refreshOutDevices({ reportError: false });
  }, 8000);
  window.addEventListener('focus', () => { if (!outDevBusy && !(outDevMenu && outDevMenu.classList.contains('open'))) refreshOutDevices({ reportError: false }); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !outDevBusy && !(outDevMenu && outDevMenu.classList.contains('open'))) refreshOutDevices({ reportError: false });
  });
  on('player.outputChanged', () => { if (!outDevBusy) refreshOutDevices({ reportError: false }); });
  if (outDevMenu) outDevMenu.setAttribute('aria-label', T('od.menuLabel'));
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { try { refreshOutDevLangUI(); } catch (e) {} });
  }

  window.__amvState = { snapshot: lsSnapshot, save: lsSaveNow, restored: () => restoredLastTrack };

  // expose for tests
  window.__amvUpg = { store: () => iaVarStore, plan: iaQualityPlan, pending: () => upg, check: upgCheckReady };
  window.__amvBuf = { order: BUF_ORDER, getMap: () => bufMap, window: () => [...bufWindowKeys], queue: () => bufQueued.map((q) => q.key), running: () => [...bufRunning.keys()], orig: getOriginalUrl, update: bufUpdateWindow };
  window.__amvTrackDisplay = function (path, title, artist, album) {
    const p = String(path || '');
    const d = typeof iaDisplayFor === 'function' ? iaDisplayFor(p, title, artist, album) : null;
    const am = (d && d.meta) || (typeof archiveMetaFor === 'function' ? archiveMetaFor(p) : null) || {};
    let buf = null;
    try {
      const k = typeof iaKey === 'function' ? iaKey(p) : '';
      if (k && bufMap.byUrl[k]) buf = bufMap.byUrl[k];
    } catch (e) {}
    const src = am.title || am.coverUrl || am.identifier ? am : (buf || {});
    return {
      title: (d && d.title) || title || '',
      artist: (d && d.artist) || artist || '',
      album: (d && d.album) || album || '',
      coverUrl: src.coverUrl || (buf && buf.coverUrl) || '',
      identifier: src.identifier || (buf && buf.identifier) || '',
      format: src.format || (buf && buf.format) || '',
    };
  };

  renderChips();
  for (const host of [document.getElementById('iaQRowTop'), document.querySelector('#iaItemView .iaItemTop')]) if (host) host.appendChild(iaMakeQualitySel());
  paintIaQualitySel();
  let savedTab = 'lib';
  try {
    savedTab = localStorage.getItem('amv.sideTab') || 'lib';
    if (savedTab === 'hist' || savedTab === 'history') {
      savedTab = 'lib';
      localStorage.setItem('amv.sideTab', 'lib');
    }
  } catch (e) {}
  // Media Library mode was removed; clear any stale saved flag so old sessions open cleanly on Playlist.
  try { localStorage.removeItem('amv.libMode'); } catch (e) {}
  migrateFavorites();
  setSideTab(savedTab, false);
  if (favMode) setFavMode(true, false);
  else setFavMode(false, false);
  scheduleBufWindow(1500);
  if (favorites.length) scheduleFavPlaylistSync();

  layout();
  syncArtModeUI();
  showFallback();
  syncVolume().catch(() => {});
  syncVolumeUI().catch(() => {});
  syncOrder().catch(() => {});
  ensureStream();
  syncAll().catch(() => {});
  initPlaylist().catch(() => {}).then(() => lsRestore());
  if (typeof ResizeObserver === 'function') { try { const ro = new ResizeObserver(() => layout()); ro.observe(infoEl); ro.observe(stageEl); } catch (e) {} }
  requestAnimationFrame(frame);
})();
