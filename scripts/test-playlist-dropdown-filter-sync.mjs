#!/usr/bin/env node
/**
 * NB-82: Source filter pill bar removed; playlist dropdown + scoped search +
 * sidebar navigation (including Local Files and Favorites) work in VI + EN.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nb82MockInit } from './nb82-playlist-search.helper.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
for (const sym of ['__amvPlaylist', 'sourceFilterScopeSuffix', 'pickerVisibleTrackCount']) {
  assert.ok(html.includes(sym), `index.html missing ${sym}`);
}

async function launchBrowser() {
  const { chromium } = await import('playwright-core');
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter((p) => p && existsSync(p));
  for (const executablePath of exePaths) {
    try {
      return await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    } catch { /* try next */ }
  }
  return chromium.launch({ headless: true, args: ['--no-sandbox'] });
}

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1);
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/index.html` }));
  });
}

async function readState(page) {
  return page.evaluate(() => {
    const visible = (e) => {
      const st = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return st.display !== 'none' && r.width > 0 && r.height > 0;
    };
    const title = (e) => ((e.querySelector('.tt') || {}).textContent || '').trim();
    const rows = [...document.querySelectorAll('#plList .plRow')].filter(visible).map(title);
    const favRows = [...document.querySelectorAll('#favList .favRow')].filter(visible).map(title);
    const search = document.getElementById('searchInput');
    const sr = search ? search.getBoundingClientRect() : null;
    const side = document.getElementById('side');
    return {
      srcFilterExists: !!document.getElementById('srcFilter'),
      srcPills: document.querySelectorAll('.srcPill').length,
      searchVisible: !!(search && visible(search) && sr.width > 80 && sr.height >= 28),
      pickName: ((document.getElementById('plPickName') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      pickCount: ((document.getElementById('plPickCount') || {}).textContent || '').trim(),
      rows,
      favRows,
      favMode: !!(side && side.classList.contains('favMode')),
      activeNavs: [...document.querySelectorAll('#libNav .libNavBtn.on')].map((b) => b.dataset.libNav || ''),
      searchVal: search ? search.value : '',
      globalVal: (document.getElementById('libGlobalSearch') || {}).value || '',
      localNavLabel: ((document.querySelector('#libNav [data-lib-nav="lib-local"] .libNavLblTxt') || {}).textContent || '').trim(),
      searchPlaceholder: search ? search.placeholder : '',
    };
  });
}

async function clickSidebarPlaylist(page, name) {
  await page.evaluate((name) => {
    const b = [...document.querySelectorAll('#libNavPlaylists .libNavBtn')].find((x) => x.textContent.trim() === name);
    if (!b) throw new Error('missing sidebar playlist ' + name);
    b.click();
  }, name);
  await sleep(750);
}

async function setSearch(page, value, useGlobal) {
  await page.evaluate(({ value, useGlobal }) => {
    const el = document.getElementById(useGlobal ? 'libGlobalSearch' : 'searchInput');
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, { value, useGlobal: !!useGlobal });
  await sleep(180);
}

async function run() {
  const { srv, url } = await startServer();
  const browser = await launchBrowser();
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

  // Removed filter pill bar + visible scoped search + stale legacy filter ignored.
  let st = await readState(page);
  assert.equal(st.srcFilterExists, false, '#srcFilter must not be rendered');
  assert.equal(st.srcPills, 0, '.srcPill buttons must not be rendered');
  assert.ok(st.searchVisible, '#searchInput must be visible in Playlist view');
  assert.equal(st.rows.length, 7, `stale amv.srcFilter ignored; All Tracks shows 7 rows (got ${st.rows.length})`);
  assert.ok(st.pickName === 'Tất cả' && st.pickCount.includes('7'), `VI initial picker All 7 tracks (got "${st.pickName}" / "${st.pickCount}")`);

  // VI: sidebar playlist opens + scoped search (title/artist/album/filename/fold).
  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  assert.ok(st.pickName.startsWith('Quán') && st.pickCount.includes('5'), `VI picker opens Quán with 5 tracks (got "${st.pickName}" / "${st.pickCount}")`);
  assert.equal(st.rows.length, 5, 'Quán playlist renders 5 rows');
  assert.ok(st.activeNavs.includes('pl-g-quan'), 'sidebar Quán active');

  await setSearch(page, 'Chill', false);
  st = await readState(page);
  assert.equal(st.rows.length, 0, `search in Quán never returns Chill tracks (${st.rows.join(',')})`);
  assert.ok(st.pickName.startsWith('Quán') && st.activeNavs.includes('pl-g-quan'), 'search does not jump playlist/source');

  await setSearch(page, 'local', false);
  st = await readState(page);
  assert.deepEqual(st.rows.slice().sort(), ['Local A', 'Local B'], `search matches within Quán only (${st.rows.join(',')})`);
  assert.ok(st.pickName.startsWith('Quán'), `picker stays Quán while searching (got "${st.pickName}")`);

  await setSearch(page, 'quan-file-only', false);
  st = await readState(page);
  assert.deepEqual(st.rows, ['Hidden Title'], `search matches filename within open playlist (${st.rows.join(',')})`);

  await setSearch(page, 'Gamma Singer', false);
  st = await readState(page);
  assert.deepEqual(st.rows, ['Local B'], `search matches artist (${st.rows.join(',')})`);

  await setSearch(page, 'Album Two', false);
  st = await readState(page);
  assert.deepEqual(st.rows, ['Archive A'], 'search matches album');

  await setSearch(page, 'dem buon', false);
  st = await readState(page);
  assert.deepEqual(st.rows, ['Đêm Buồn'], 'search is diacritic-insensitive');

  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  assert.equal(st.rows.length, 5, 'clearing search restores all 5 tracks of open playlist');
  assert.equal(st.searchVal, '', 'search input cleared');

  // Header search mirrors into side search and stays scoped to open playlist.
  await setSearch(page, 'quan-file-only', true);
  st = await readState(page);
  assert.equal(st.searchVal, 'quan-file-only', '#libGlobalSearch mirrors into #searchInput');
  assert.deepEqual(st.rows, ['Hidden Title'], 'header search filters only open playlist');
  assert.ok(st.pickName.startsWith('Quán'), 'header search does not jump playlist');
  await setSearch(page, 'Chill', true);
  st = await readState(page);
  assert.equal(st.rows.length, 0, 'header search never shows another playlist');
  assert.ok(st.pickName.startsWith('Quán'), 'header search stays on open playlist');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  assert.equal(st.rows.length, 5, 'clearing header search restores open playlist rows');
  assert.equal(st.globalVal, '', 'header search cleared in mirror');
  assert.equal(st.searchVal, '', 'side search cleared');

  // Sidebar Local Files filters current playlist; All Tracks resets hidden source filter.
  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  st = await readState(page);
  assert.ok(st.activeNavs.includes('lib-local'), 'sidebar Local Files active');
  assert.equal(st.rows.length, 4, 'Local Files filters Quán to 4 local rows');
  assert.ok(!st.rows.includes('Archive A'), 'Local Files hides Archive A');
  assert.ok(st.pickName.startsWith('Quán') && st.pickName.includes('Máy'), `VI picker shows Quán · Máy (got "${st.pickName}")`);

  await setSearch(page, 'Hidden', false);
  st = await readState(page);
  assert.deepEqual(st.rows, ['Hidden Title'], 'search stays inside Local Files view');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  assert.equal(st.rows.length, 4, 'clearing search restores Local Files filtered rows');

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(450);
  st = await readState(page);
  assert.ok(st.activeNavs.includes('lib-all'), 'sidebar All Tracks active');
  assert.equal(st.rows.length, 7, 'All Tracks resets Local Files source filter');
  assert.ok(st.pickName === 'Tất cả' && st.pickCount.includes('7'), `VI picker back to Tất cả 7 (got "${st.pickName}" / "${st.pickCount}")`);

  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  assert.equal(st.rows.length, 5, 'opening Quán after Local Files resets source and shows Archive A');
  assert.ok(st.rows.includes('Archive A'), 'Quán includes Archive A after reset');

  // Favorites sidebar + Local Files sub-filter + reset + scoped search.
  await page.click('[data-lib-nav="smart-fav"]');
  await sleep(400);
  st = await readState(page);
  assert.ok(st.favMode && st.activeNavs.includes('smart-fav'), 'sidebar Favorites opens favorites view');
  assert.ok(st.pickName.includes('Yêu thích') && st.pickCount.includes('3'), `VI picker Favorites 3 (got "${st.pickName}" / "${st.pickCount}")`);
  assert.equal(st.favRows.length, 3, 'favorites renders 3 rows');

  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  st = await readState(page);
  assert.ok(st.favMode && st.activeNavs.includes('lib-local'), 'Local Files filters favorites view too');
  assert.equal(st.favRows.length, 2, 'favorites Local Files shows 2 local rows');
  assert.ok(!st.favRows.includes('Archive A'), 'favorites Local Files hides Archive A');

  await page.click('[data-lib-nav="smart-fav"]');
  await sleep(350);
  st = await readState(page);
  assert.equal(st.favRows.length, 3, 'Favorites nav resets Local Files filter');

  await setSearch(page, 'fav-unique-name', false);
  st = await readState(page);
  assert.deepEqual(st.favRows, ['Favorite Track'], 'favorites search matches filename within favorites');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  assert.equal(st.favRows.length, 3, 'clearing favorites search restores all favorites');

  // Dropdown menu All / Favorites / playlist still sync picker + views.
  await page.click('#plPickBtn');
  await sleep(150);
  await page.click('#plMenu .allEntry');
  await sleep(650);
  st = await readState(page);
  assert.equal(st.rows.length, 7, 'dropdown All restores all 7 tracks');
  assert.ok(st.pickName === 'Tất cả', `dropdown All syncs picker Tất cả (got "${st.pickName}")`);
  assert.ok(await page.$eval('#plMenu .allEntry', (e) => e.classList.contains('active')), 'dropdown All entry active');

  await page.click('#plPickBtn');
  await sleep(150);
  await page.click('#plMenu .favEntry');
  await sleep(400);
  st = await readState(page);
  assert.ok(st.favMode && st.pickName.includes('Yêu thích') && st.favRows.length === 3, 'dropdown Favorites syncs favorites view + picker');
  assert.ok(await page.$eval('#plMenu .favEntry', (e) => e.classList.contains('active')), 'dropdown Favorites entry active');

  await page.click('#plPickBtn');
  await sleep(150);
  await page.click('#plMenu .plItem[data-guid="g-quan"]');
  await sleep(650);
  st = await readState(page);
  assert.ok(st.pickName.startsWith('Quán') && st.rows.length === 5, `dropdown playlist selects Quán (got "${st.pickName}" / ${st.rows.length})`);

  // EN: labels, search, sidebar Local Files / Favorites / All still work.
  await page.evaluate(() => window.__amvLang.set('en'));
  await sleep(400);
  st = await readState(page);
  assert.equal(st.srcFilterExists, false, 'EN: #srcFilter still absent');
  assert.equal(st.srcPills, 0, 'EN: no .srcPill');
  assert.equal(st.localNavLabel, 'Local Files', `EN: sidebar Local Files label (got "${st.localNavLabel}")`);
  assert.equal(st.searchPlaceholder, 'Search songs, artists...', `EN: search placeholder (got "${st.searchPlaceholder}")`);
  assert.ok(st.pickName.startsWith('Quán') && st.rows.length === 5, 'EN: open Quán stays intact');

  await setSearch(page, 'local', false);
  st = await readState(page);
  assert.deepEqual(st.rows.slice().sort(), ['Local A', 'Local B'], 'EN: scoped search still works');
  await page.click('#searchClear');
  await sleep(180);
  st = await readState(page);
  assert.equal(st.rows.length, 5, 'EN: clearing search restores Quán rows');

  await page.click('[data-lib-nav="smart-fav"]');
  await sleep(400);
  st = await readState(page);
  assert.ok(st.favMode && st.pickName.includes('Favorites') && st.favRows.length === 3, `EN: Favorites picker/view (got "${st.pickName}" / ${st.favRows.length})`);
  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  st = await readState(page);
  assert.equal(st.favRows.length, 2, 'EN: Local Files filters favorites');
  assert.ok(st.pickName.includes('Favorites') && st.pickName.includes('Local'), `EN: picker suffix Local (got "${st.pickName}")`);

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(450);
  st = await readState(page);
  assert.ok(st.pickName === 'All' && st.rows.length === 7, `EN: All Tracks shows All 7 (got "${st.pickName}" / ${st.rows.length})`);

  await clickSidebarPlaylist(page, 'Quán');
  st = await readState(page);
  assert.ok(st.pickName.startsWith('Quán') && st.rows.length === 5, `EN: sidebar playlist opens Quán (got "${st.pickName}" / ${st.rows.length})`);

  await page.click('[data-lib-nav="lib-local"]');
  await sleep(350);
  st = await readState(page);
  assert.equal(st.rows.length, 4, 'EN: Local Files filters Quán to 4 rows');
  assert.ok(st.pickName.includes('Quán') && st.pickName.includes('Local'), `EN: picker shows Quán · Local (got "${st.pickName}")`);

  await page.click('[data-lib-nav="lib-all"]');
  await sleep(450);
  st = await readState(page);
  assert.equal(st.rows.length, 7, 'EN: All Tracks resets Local Files filter again');

  if (process.env.NB82_SHOT) {
    await clickSidebarPlaylist(page, 'Quán');
    await page.evaluate(() => {
      const s = document.getElementById('searchInput');
      if (s) s.value = '';
    });
    await sleep(150);
    await page.screenshot({ path: process.env.NB82_SHOT });
    console.log('SHOT ' + process.env.NB82_SHOT);
  }

  assert.equal(errs.length, 0, 'zero pageerror: ' + errs.join(' | '));
  assert.equal(conErrs.length, 0, 'zero console.error: ' + conErrs.join(' | '));

  await context.close();
  await browser.close();
  srv.close();
  console.log('OK: no filter pills, scoped search, sidebar nav + dropdown sync (VI + EN)');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
