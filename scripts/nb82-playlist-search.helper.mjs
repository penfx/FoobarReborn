/**
 * NB-82 shared browser test: source filter pill bar removed, scoped playlist/favorites
 * search (side + library header), and sidebar navigation including Local Files.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function nb82MockInit() {
  try {
    if (!sessionStorage.getItem('__amvNb82MockInit')) {
      localStorage.clear();
      sessionStorage.setItem('__amvNb82MockInit', '1');
    }
    // Legacy persisted pill filter + pinned playlist keys must not hide tracks or render pills.
    localStorage.setItem('amv.srcFilter', 'archive');
    localStorage.setItem('amv.pinnedPlaylists.v1', JSON.stringify(['g-quan']));
    localStorage.setItem('appleMusicCD_favorites_v1', JSON.stringify([
      { key: 'k1', path: '/music/local-a.mp3', title: 'Local A', artist: 'Alpha Singer', album: 'Album One', source: 'local', duration: 180 },
      { key: 'k2', path: '/tmp/amv-ia-cache/ia-a.flac', title: 'Archive A', artist: 'Beta Singer', album: 'Album Two', source: 'archive', duration: 190 },
      { key: 'k3', path: '/music/fav-unique-name.mp3', title: 'Favorite Track', artist: 'Foxtrot Singer', album: 'Album F', source: 'local', duration: 175 },
    ]));
  } catch (e) {}
  window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
  window.__AMV_OTA_APPLY_DELAY_MS = 60000;
  const mk = (p, title, artist, album, duration) => ({
    path: p, absolutePath: p, subsong: 0, title, artist, album, duration,
    trackNumber: 1, totalTracks: 1, bitrate: 320,
  });
  const playlists = [
    {
      guid: 'g-quan',
      name: 'Quán',
      isActive: true,
      tracks: [
        mk('/music/local-a.mp3', 'Local A', 'Alpha Singer', 'Album One', 180),
        mk('/tmp/amv-ia-cache/ia-a.flac', 'Archive A', 'Beta Singer', 'Album Two', 190),
        mk('/music/local-b.mp3', 'Local B', 'Gamma Singer', 'Album One', 170),
        mk('/music/quan-file-only.mp3', 'Hidden Title', 'Delta Singer', 'Album Three', 160),
        mk('/music/dem-buon.mp3', 'Đêm Buồn', 'Ca Sĩ', 'Album Việt', 150),
      ],
    },
    {
      guid: 'g-chill',
      name: 'Chill',
      isActive: false,
      tracks: [
        mk('/music/chill.mp3', 'Chill One', 'Chill Singer', 'Chill Album', 210),
        mk('/music/chill-two.mp3', 'Chill Two', 'Chill Singer', 'Chill Album', 200),
      ],
    },
  ];
  const state = { playlists, current: playlists[0].tracks[0], playState: 'paused' };
  window.__nb82Mock = state;
  window.fb2k = {
    async invoke(method, params) {
      params = params || {};
      if (method === 'playback.getState') return { success: true, state: state.playState };
      if (method === 'playback.getCurrentTrack') return { success: true, found: true, track: state.current };
      if (method === 'playback.getCurrentTrackIndex') return { success: true, found: true, playlistGuid: 'g-quan', index: 0 };
      if (method === 'playback.getPosition') return { success: true, position: 0, duration: 200 };
      if (method === 'playback.getVolume') return { success: true, volume: 50, volumeDb: 0, muted: false };
      if (method === 'playback.getPlaybackOrder') return { success: true, order: 'default', name: 'default', index: 0 };
      if (method === 'playback.getArtwork') return { success: true, found: false };
      if (method === 'playback.getOutputDevices') return { success: true, devices: [], active: '' };
      if (method === 'titleformat.eval') return { success: true, result: '' };
      if (method === 'lyrics.get') return { success: true, available: false };
      if (method === 'playlist.getAll') {
        return {
          success: true,
          playlists: state.playlists.map((p, i) => ({
            index: i, guid: p.guid, name: p.name, trackCount: p.tracks.length, count: p.tracks.length,
            isActive: p.guid === 'g-quan', isLocked: false, isAutoplaylist: false,
          })),
        };
      }
      if (method === 'playlist.getTracks' || method === 'playlist.getItems') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid) || state.playlists[0];
        const start = params.start || 0;
        const count = params.count || 500;
        return {
          success: true,
          guid: p.guid,
          name: p.name,
          tracks: p.tracks.slice(start, start + count).map((t, i) => ({ ...t, index: start + i, formats: {} })),
          items: p.tracks.slice(start, start + count).map((t, i) => ({ ...t, index: start + i, formats: {} })),
          total: p.tracks.length,
        };
      }
      if (method === 'playlist.setActive') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid);
        if (p) state.playlists.forEach((x) => { x.isActive = x === p; });
        return { success: true, guid: p ? p.guid : '' };
      }
      if (method === 'playlist.playTrack') {
        const p = state.playlists.find((x) => x.guid === params.playlistGuid) || state.playlists[0];
        const tr = p && p.tracks[params.index];
        if (tr) state.current = { ...tr };
        return { success: true };
      }
      if (method === 'playlist.create') return { success: true, guid: 'g-new', index: 99 };
      if (method === 'playlist.clear' || method === 'playlist.removeTracks' || method === 'playlist.addPaths' || method === 'playlist.addPathsSequential') return { success: true, addedCount: 0 };
      if (method === 'file.exists' || method === 'file.getInfo') return { success: true, exists: true, size: 4096 };
      if (method === 'file.read') return { success: false, error: 'not found' };
      if (method === 'file.write' || method === 'file.mkdir' || method === 'file.delete') return { success: true };
      if (method === 'shell.spawn') return { success: false, exitCode: 1 };
      if (method === 'http.get') return { success: false, error: 'mock' };
      return { success: true };
    },
    on() { return () => {}; },
  };
}

async function readState(page) {
  return page.evaluate(() => {
    const visible = (e) => {
      const st = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return st.display !== 'none' && r.width > 0 && r.height > 0;
    };
    const rowTitle = (e) => ((e.querySelector('.tt') || {}).textContent || '').trim();
    const rows = [...document.querySelectorAll('#plList .plRow')].filter(visible).map(rowTitle);
    const favRows = [...document.querySelectorAll('#favList .favRow')].filter(visible).map(rowTitle);
    const search = document.getElementById('searchInput');
    const searchWrap = document.getElementById('searchWrap');
    const cols = document.getElementById('plCols');
    const sr = search ? search.getBoundingClientRect() : null;
    const srw = searchWrap ? searchWrap.getBoundingClientRect() : null;
    const cr = cols ? cols.getBoundingClientRect() : null;
    const side = document.getElementById('side');
    const globalSearch = document.getElementById('libGlobalSearch');
    return {
      srcFilterExists: !!document.getElementById('srcFilter'),
      srcPills: document.querySelectorAll('.srcPill').length,
      searchVisible: !!(search && visible(search)),
      searchRect: sr ? { w: sr.width, h: sr.height } : null,
      searchGap: srw && cr ? (cr.top - srw.bottom) : null,
      pickName: ((document.getElementById('plPickName') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      pickCount: ((document.getElementById('plPickCount') || {}).textContent || '').trim(),
      rows,
      favRows,
      favMode: !!(side && side.classList.contains('favMode')),
      iaMode: !!(side && side.classList.contains('iaMode')),
      dcMode: !!(side && side.classList.contains('dcMode')),
      activeNavs: [...document.querySelectorAll('#libNav .libNavBtn.on')].map((b) => b.dataset.libNav || ''),
      searchVal: search ? search.value : '',
      globalVal: globalSearch ? globalSearch.value : '',
      staleSrcKey: (() => { try { return localStorage.getItem('amv.srcFilter'); } catch (e) { return 'err'; } })(),
    };
  });
}

const setSearch = async (page, value, useGlobal) => {
  await page.evaluate(({ value, useGlobal }) => {
    const el = document.getElementById(useGlobal ? 'libGlobalSearch' : 'searchInput');
    if (!el) throw new Error('missing search input');
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, { value, useGlobal: !!useGlobal });
  await sleep(180);
};

async function clickSidebarPlaylist(page, name) {
  await page.evaluate((name) => {
    const b = [...document.querySelectorAll('#libNavPlaylists .libNavBtn')].find((x) => x.textContent.trim() === name);
    if (!b) throw new Error('missing sidebar playlist ' + name);
    b.click();
  }, name);
  await sleep(750);
}

export async function runNb82Checks(browser, url, ok, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(nb82MockInit);
  const page = await context.newPage();
  const errs = [], conErrs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const t = msg.text();
    if (!/ERR_NAME_NOT_RESOLVED|archive\.org|fonts\.g|gstatic|404|Failed to load resource/i.test(t)) conErrs.push(t);
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.__amvShell && window.__amvNowPlaying && window.__amvQueue), null, { timeout: 30000 });
  await sleep(2200);
  await page.waitForFunction(() => document.querySelectorAll('#libNavPlaylists .libNavBtn').length >= 2, null, { timeout: 8000 });
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('#plList .plRow')].filter((e) => e.style.display !== 'none' && (e.querySelector('.tt') || {}).textContent === 'Chill Two');
    return rows.length > 0;
  }, null, { timeout: 5000 }).catch(() => {});

  // 1. Removed pill strip + visible scoped search + no stale filter on startup.
  let st = await readState(page);
  ok(!st.srcFilterExists, 'NB-82: #srcFilter filter pill bar is not rendered');
  ok(st.srcPills === 0, 'NB-82: zero .srcPill buttons rendered');
  ok(st.searchVisible && st.searchRect && st.searchRect.w > 80 && st.searchRect.h >= 28, 'NB-82: #searchInput visible (' + JSON.stringify(st.searchRect) + ')');
  ok(st.searchGap != null && st.searchGap >= 0 && st.searchGap <= 32, 'NB-82: no empty pill-strip gap between search and columns (' + (st.searchGap == null ? 'n/a' : st.searchGap.toFixed(1)) + 'px)');
  ok(st.rows.length === 7, 'NB-82: stale saved source filter ignored on startup; All Tracks shows all 7 rows (' + st.rows.length + ')');
  ok(st.staleSrcKey === null, 'NB-82: legacy amv.srcFilter cleared on startup (' + st.staleSrcKey + ')');
  ok(st.pickName.startsWith('Tất cả'), 'NB-82: initial picker label is All (' + st.pickName + ')');

  // 2. Sidebar playlist opens and search is strictly scoped to it.
  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  ok(st.pickName.startsWith('Quán') && st.rows.length === 5, 'NB-82: sidebar Quán opens playlist with 5 rows (' + st.pickName + ' / ' + st.rows.length + ')');
  ok(st.activeNavs.includes('pl-g-quan'), 'NB-82: sidebar playlist nav highlighted (' + st.activeNavs.join(',') + ')');

  await setSearch(page, 'Chill', false);
  st = await readState(page);
  ok(st.rows.length === 0, 'NB-82: searching playlist A never shows playlist B tracks (' + st.rows.join(',') + ')');
  ok(st.pickName.startsWith('Quán') && st.activeNavs.includes('pl-g-quan'), 'NB-82: search never jumps playlist/source (' + st.pickName + ')');

  await setSearch(page, 'local', false);
  st = await readState(page);
  ok(st.rows.length === 2 && st.rows.includes('Local A') && st.rows.includes('Local B') && !st.rows.includes('Archive A'), 'NB-82: search matches title/artist/album within open playlist (' + st.rows.join(',') + ')');
  ok(st.pickName.startsWith('Quán'), 'NB-82: picker stays on Quán while searching title');

  await setSearch(page, 'quan-file-only', false);
  st = await readState(page);
  ok(st.rows.length === 1 && st.rows[0] === 'Hidden Title', 'NB-82: search matches filename within open playlist (' + st.rows.join(',') + ')');

  await setSearch(page, 'Gamma Singer', false);
  st = await readState(page);
  ok(st.rows.length === 1 && st.rows[0] === 'Local B', 'NB-82: search matches artist (' + st.rows.join(',') + ')');

  await setSearch(page, 'Album Two', false);
  st = await readState(page);
  ok(st.rows.length === 1 && st.rows[0] === 'Archive A', 'NB-82: search matches album (' + st.rows.join(',') + ')');

  await setSearch(page, 'dem buon', false);
  st = await readState(page);
  ok(st.rows.length === 1 && st.rows[0] === 'Đêm Buồn', 'NB-82: search is diacritic-insensitive foldText (' + st.rows.join(',') + ')');

  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  ok(st.rows.length === 5 && st.searchVal === '' && st.pickName.startsWith('Quán'), 'NB-82: clearing #searchInput restores all 5 tracks of open playlist (' + st.rows.length + ')');

  // 3. Library header search mirrors into side search and stays scoped to the open view.
  await setSearch(page, 'quan-file-only', true);
  st = await readState(page);
  ok(st.searchVal === 'quan-file-only', 'NB-82: #libGlobalSearch mirrors into #searchInput (' + st.searchVal + ')');
  ok(st.rows.length === 1 && st.rows[0] === 'Hidden Title' && st.pickName.startsWith('Quán'), 'NB-82: header search scoped to open playlist (' + st.rows.join(',') + ' / ' + st.pickName + ')');

  await setSearch(page, 'Chill', true);
  st = await readState(page);
  ok(st.rows.length === 0 && st.pickName.startsWith('Quán'), 'NB-82: header search never shows another playlist (' + st.rows.join(',') + ')');

  await setSearch(page, 'local-b', true);
  st = await readState(page);
  ok(st.rows.length === 1 && st.rows[0] === 'Local B', 'NB-82: header search matches within open playlist (' + st.rows.join(',') + ')');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  ok(st.rows.length === 5 && st.searchVal === '' && st.globalVal === '', 'NB-82: clearing search restores all rows and syncs header search');

  // 4. Sidebar Local Files filters the current open view; All Tracks resets the hidden source filter.
  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  st = await readState(page);
  ok(st.activeNavs.includes('lib-local') && st.rows.length === 4 && !st.rows.includes('Archive A') && st.pickName.includes('Máy'), 'NB-82: sidebar Local Files filters open playlist to local rows (4) (' + st.rows.join(',') + ' / ' + st.pickName + ')');

  await setSearch(page, 'Hidden', false);
  st = await readState(page);
  ok(st.rows.length === 1 && st.rows[0] === 'Hidden Title', 'NB-82: search inside Local Files view stays in that view (' + st.rows.join(',') + ')');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  ok(st.rows.length === 4, 'NB-82: clearing search restores Local Files view rows (' + st.rows.length + ')');

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(450);
  st = await readState(page);
  ok(st.activeNavs.includes('lib-all') && st.rows.length === 7 && st.pickName.startsWith('Tất cả'), 'NB-82: All Tracks resets Local Files filter and shows all 7 rows (' + st.rows.length + ' / ' + st.pickName + ')');

  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  ok(st.rows.length === 5 && st.rows.includes('Archive A') && st.pickName.startsWith('Quán'), 'NB-82: opening playlist after Local Files resets source filter (' + st.rows.length + ')');

  // 5. Favorites view + Local Files sub-filter + Favorites nav reset + scoped search.
  await page.click('[data-lib-nav="smart-fav"]');
  await sleep(400);
  st = await readState(page);
  ok(st.favMode && st.activeNavs.includes('smart-fav') && st.favRows.length === 3 && st.pickName.includes('Yêu thích'), 'NB-82: sidebar Favorites opens favorites view (3) (' + st.favRows.join(',') + ' / ' + st.pickName + ')');

  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  st = await readState(page);
  ok(st.favMode && st.activeNavs.includes('lib-local') && st.favRows.length === 2 && !st.favRows.includes('Archive A'), 'NB-82: Local Files filters favorites view to local rows (2) (' + st.favRows.join(',') + ')');

  await page.click('[data-lib-nav="smart-fav"]');
  await sleep(350);
  st = await readState(page);
  ok(st.favMode && st.activeNavs.includes('smart-fav') && st.favRows.length === 3, 'NB-82: Favorites nav resets Local Files filter (3) (' + st.favRows.join(',') + ')');

  await setSearch(page, 'fav-unique-name', false);
  st = await readState(page);
  ok(st.favRows.length === 1 && st.favRows[0] === 'Favorite Track', 'NB-82: favorites search matches filename within favorites (' + st.favRows.join(',') + ')');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  ok(st.favRows.length === 3 && st.searchVal === '', 'NB-82: clearing favorites search restores all favorites (' + st.favRows.length + ')');

  // 6. Online sidebar views + back to playlist.
  await page.click('[data-lib-nav="online-ia"]');
  await sleep(350);
  st = await readState(page);
  ok(st.iaMode && st.activeNavs.includes('online-ia'), 'NB-82: sidebar Archive.org opens online panel (' + st.activeNavs.join(',') + ')');

  await page.click('[data-lib-nav="online-dc"]');
  await sleep(350);
  st = await readState(page);
  ok(st.dcMode && st.activeNavs.includes('online-dc'), 'NB-82: sidebar Downcode opens online panel (' + st.activeNavs.join(',') + ')');

  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  ok(!st.iaMode && !st.dcMode && !st.favMode && st.rows.length === 5 && st.pickName.startsWith('Quán'), 'NB-82: sidebar playlist returns from online panels to Quán (5) (' + st.rows.length + ' / ' + st.pickName + ')');

  // Extra: open Chill to verify sidebar playlist switch still resets and scopes.
  await clickSidebarPlaylist(page, 'Chill');
  st = await readState(page);
  ok(st.rows.length === 2 && st.pickName.startsWith('Chill'), 'NB-82: sidebar Chill playlist opens with 2 rows (' + st.rows.length + ' / ' + st.pickName + ')');

  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  if (opts.shotPath) {
    await page.screenshot({ path: opts.shotPath });
  }
  ok(st.rows.length === 5 && st.rows.includes('Archive A'), 'NB-82: reopened Quán shows all tracks (screenshot ready)');

  ok(errs.length === 0, 'NB-82: zero uncaught pageerrors (' + errs.join(' | ') + ')');
  ok(conErrs.length === 0, 'NB-82: zero console.errors (' + conErrs.join(' | ') + ')');
  await context.close();
}
