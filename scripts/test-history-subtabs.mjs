#!/usr/bin/env node
import puppeteer from 'puppeteer-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = [
  process.env.CHROME_EXECUTABLE_PATH,
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/local/bin/google-chrome',
].find((p) => p && existsSync(p)) || '/usr/local/bin/google-chrome';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl');

function startServer() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const path = req.url === '/' || req.url === '/index.html' ? 'index.html' : req.url.slice(1);
      try {
        const body = readFileSync(join(root, path));
        const ct = path.endsWith('.html') ? 'text/html' : 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': ct });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      resolve({ srv, url: `http://127.0.0.1:${port}/index.html` });
    });
  });
}

async function count(page, sel) {
  return page.$$eval(sel, (els) => els.length);
}

async function run() {
  const { srv, url } = await startServer();
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 300, height: 800 });

  const seed = {
    hist: [
      {
        kind: 'dc',
        key: 'dc:4078-8734',
        title: 'Demo Album DC',
        input: '4078-8734',
        url: 'https://drive.google.com/file/d/abc123/view',
        source: 'Downcode',
        trackCount: 12,
        ts: Date.now(),
      },
      {
        kind: 'ia-album',
        key: 'ia-album:demo_ident',
        identifier: 'demo_ident',
        title: 'IA Demo Album',
        query: 'jazz vinyl',
        trackCount: 8,
        ts: Date.now() - 1,
      },
      {
        kind: 'ia-search',
        key: 'ia-search:bebop',
        query: 'bebop',
        resultCount: 42,
        ts: Date.now() - 2,
      },
    ],
    legacyRecent: ['9999-1111'],
    legacyLabels: { '9999-1111': 'Legacy Chip Album' },
  };

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(1500);

  await page.evaluate((data) => {
    localStorage.setItem('amv.searchHistory.v1', JSON.stringify(data.hist));
    localStorage.removeItem('amv.searchHistoryMigrated');
    localStorage.setItem('amv.dcRecent', JSON.stringify(data.legacyRecent));
    localStorage.setItem('amv.dcRecentLabels', JSON.stringify(data.legacyLabels));
    localStorage.setItem('amv.sideTab', 'history');
    location.reload();
  }, seed);

  await sleep(2500);

  if (await count(page, '#sideTabs .seg') !== 3) throw new Error('Expected 3 top-level tabs');
  const sideTab = await page.evaluate(() => localStorage.getItem('amv.sideTab'));
  if (sideTab !== 'lib') throw new Error('Stale history sideTab should fall back to lib');

  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="dc"]').click());
  await sleep(400);
  await page.click('#dcSubTabs .subSeg[data-dc-sub="hist"]');
  await sleep(400);

  const dcRows = await count(page, '#dcHistList .histRow');
  if (dcRows < 2) throw new Error('DC history should include seeded + migrated rows, got ' + dcRows);

  const dcTitles = await page.$$eval('#dcHistList .histRow .histTitle', (els) => els.map((el) => el.textContent || ''));
  if (!dcTitles.some((t) => t.includes('Demo Album'))) throw new Error('DC title-first layout failed: ' + dcTitles.join('|'));

  await page.type('#dcHistSearch', '9999');
  await sleep(200);
  if (await count(page, '#dcHistList .histRow') !== 1) throw new Error('DC filter expected 1 row');

  await page.click('#dcHistList .histDel');
  await sleep(200);
  if (await count(page, '#dcHistList .histRow') !== 0) throw new Error('DC per-item delete failed');

  await page.click('#dcSubTabs .subSeg[data-dc-sub="main"]');
  await sleep(200);
  const dcMainVis = await page.$eval('#dcSubMain', (el) => getComputedStyle(el).display !== 'none');
  if (!dcMainVis) throw new Error('DC main sub-view not visible');

  await page.evaluate(() => document.querySelector('#sideTabs .seg[data-tab="ia"]').click());
  await sleep(400);
  await page.click('#iaSubTabs .subSeg[data-ia-sub="hist"]');
  await sleep(400);

  if (await count(page, '#iaHistList .histRow') !== 2) throw new Error('IA history expected 2 rows');

  await page.click('#iaHistPills .histPill[data-ia-hist-filter="search"]');
  await sleep(200);
  if (await count(page, '#iaHistList .histRow') !== 1) throw new Error('IA keyword filter failed');

  await page.click('#iaHistList .histRow');
  await sleep(400);
  const iaMainVis = await page.$eval('#iaSubMain', (el) => getComputedStyle(el).display !== 'none');
  if (!iaMainVis) throw new Error('IA click should return to main sub-view');

  await page.click('#iaSubTabs .subSeg[data-ia-sub="hist"]');
  await sleep(200);
  await page.click('#iaHistClearAll');
  await sleep(200);
  await page.click('#iaHistClearAll');
  await sleep(300);

  const iaLeft = await page.evaluate(() => {
    const h = JSON.parse(localStorage.getItem('amv.searchHistory.v1') || '[]');
    return h.filter((e) => e.kind === 'ia-album' || e.kind === 'ia-search').length;
  });
  if (iaLeft !== 0) throw new Error('IA scoped clear should remove IA entries only');

  const dcLeft = await page.evaluate(() => {
    const h = JSON.parse(localStorage.getItem('amv.searchHistory.v1') || '[]');
    return h.filter((e) => e.kind === 'dc').length;
  });
  if (dcLeft < 1) throw new Error('IA clear should not wipe DC history');

  console.log('history-subtabs: all checks passed');
  await browser.close();
  srv.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});