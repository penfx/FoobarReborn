#!/usr/bin/env node
/**
 * Local-disk album art cache: RAM dedupe, disk persistence, validation, LRU.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = join(__dirname, '..');
const ROOT = join(REPO, 'webview-ui', 'AppleMusicVinyl');

let pass = 0;
let fail = 0;
const ok = (c, m) => {
  if (c) { pass++; console.log('PASS', m); }
  else { fail++; console.log('FAIL', m); }
};

const build = spawnSync(process.execPath, [join(__dirname, 'build-skin.mjs')], { cwd: REPO, encoding: 'utf8' });
if (build.status !== 0) {
  console.error(build.stdout || build.stderr);
  process.exit(1);
}

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

for (const s of [
  'window.__amvArtCache',
  'function amvArtCacheRoot',
  'function amvHashStr',
  'applyToImg',
  'artCacheUrl',
  'amv-art-cache',
]) {
  ok(html.includes(s), 'static: ' + s);
}

// minimal valid JPEG (1x1)
const JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCfAA//2Q==';
const JPEG_BYTES = Buffer.from(JPEG_B64, 'base64');
const ART_URL = 'https://archive.org/services/img/test-album-id-nb88';

async function tryPlaywright() {
  let chromium;
  try {
    chromium = (await import(join(REPO, 'node_modules', 'playwright-core', 'index.mjs'))).chromium;
  } catch {
    try {
      chromium = (await import('playwright-core')).chromium;
    } catch {
      console.log('SKIP playwright (playwright-core not installed); static checks only');
      return;
    }
  }
  const exePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  let browser;
  for (const executablePath of exePaths) {
    try {
      browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
      break;
    } catch { /* */ }
  }
  if (!browser) {
    try {
      browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    } catch (e) {
      console.log('SKIP playwright launch:', String(e.message || e));
      return;
    }
  }

  const FS = '/tmp/amv-art-cache-testfs';
  rmSync(FS, { recursive: true, force: true });
  mkdirSync(FS, { recursive: true });
  const CACHE_ROOT = '%profile%/cache/amv-art-cache';
  const disk = (p) => FS + String(p).replace(/^%profile%/, '/mock-profile');

  let httpGets = 0;
  const pageErrors = [];
  const consoleErrors = [];

  const srv = await new Promise((resolve) => {
    const s = createServer((req, res) => {
      const path = req.url === '/' || req.url.startsWith('/index.html') ? 'index.html' : req.url.slice(1).split('?')[0];
      try {
        const body = readFileSync(join(ROOT, path));
        res.writeHead(200, { 'Content-Type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = srv.address().port;

  const page = await browser.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const t = msg.text();
    if (/Failed to load resource|favicon|404|ERR_NAME_NOT_RESOLVED/i.test(t)) return;
    consoleErrors.push(t);
  });

  await page.exposeFunction('__hostCall', async (method, params) => {
    params = params || {};
    const okR = (o) => Object.assign({ success: true }, o || {});
    if (method === 'file.mkdir') {
      mkdirSync(disk(params.path), { recursive: true });
      return okR();
    }
    if (method === 'file.exists') {
      return okR({ exists: existsSync(disk(params.path)) });
    }
    if (method === 'file.read') {
      const p = disk(params.path);
      if (!existsSync(p)) return { success: false };
      const buf = readFileSync(p);
      if (params.encoding === 'binary') {
        return okR({ content: 'base64:' + buf.toString('base64') });
      }
      return okR({ content: buf.toString('utf8') });
    }
    if (method === 'file.write') {
      let content = params.content || '';
      const p = disk(params.path);
      mkdirSync(dirname(p), { recursive: true });
      if (typeof content === 'string' && content.startsWith('base64:')) {
        writeFileSync(p, Buffer.from(content.slice(7), 'base64'));
      } else writeFileSync(p, content);
      return okR();
    }
    if (method === 'file.delete') {
      rmSync(disk(params.path), { force: true });
      return okR();
    }
    if (method === 'http.get') {
      const u = String(params.url || '');
      if (u.includes('archive.org/services/img')) {
        httpGets++;
        if (u.includes('bad-img')) {
          return okR({ status: 200, body: Buffer.from('not-an-image').toString('base64'), responseType: 'base64', headers: { 'content-type': 'text/plain' } });
        }
        return okR({
          status: 200,
          body: JPEG_B64,
          responseType: 'base64',
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return { success: false, status: 404 };
    }
    return okR();
  });

  await page.addInitScript(() => {
    window.__AMV_OTA_STARTUP_DELAY_MS = 60000;
    window.__AMV_OTA_APPLY_DELAY_MS = 60000;
    window.__AMV_ART_CACHE_TEST = { maxFiles: 4, maxTotalBytes: 4096 };
    window.fb2k = {
      async invoke(method, params) {
        return window.__hostCall(method, params);
      },
      on() {},
    };
  });

  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__amvArtCache && typeof window.__amvArtCache.resolve === 'function');

  const evalResolve = async (url) => page.evaluate(async (u) => {
    return window.__amvArtCache.resolve(u);
  }, url);

  const first = await evalResolve(ART_URL);
  ok(!!first && first.startsWith('blob:'), 'first resolve returns blob object URL');
  ok(httpGets === 1, 'first resolve triggers exactly 1 http.get');

  const cacheDir = disk(CACHE_ROOT);
  ok(existsSync(cacheDir), 'cache directory created on disk');
  const files = existsSync(cacheDir) ? readdirSync(cacheDir).filter((f) => f.endsWith('.img')) : [];
  ok(files.length === 1, 'one .img file written under amv-art-cache');

  httpGets = 0;
  const imgs = await page.evaluate(async (u) => {
    const urls = await Promise.all(Array.from({ length: 10 }, () => window.__amvArtCache.resolve(u)));
    const uniq = new Set(urls);
    return { n: urls.length, uniq: uniq.size, allBlob: urls.every((x) => x && x.startsWith('blob:')) };
  }, ART_URL);
  ok(imgs.n === 10 && imgs.uniq === 1 && imgs.allBlob, '10 concurrent resolves share one blob URL');
  ok(httpGets === 0, 'concurrent resolves reuse in-flight cache (0 new http.get)');

  await page.evaluate(() => window.__amvArtCache.clear({ disk: false }));
  httpGets = 0;
  const second = await evalResolve(ART_URL);
  ok(!!second && second.startsWith('blob:'), 'after RAM clear, disk read still resolves blob');
  ok(httpGets === 0, 'disk hit uses 0 http.get after RAM cleared');

  httpGets = 0;
  const bad = await evalResolve('https://archive.org/services/img/bad-img');
  ok(bad.includes('bad-img'), 'invalid image falls back to original URL');
  const badFiles = existsSync(cacheDir) ? readdirSync(cacheDir).filter((f) => f.includes('bad')) : [];
  ok(badFiles.length === 0, 'invalid responses are not cached on disk');

  await page.evaluate(async () => {
    const u = (i) => 'https://archive.org/services/img/lru-test-' + i;
    for (let i = 0; i < 6; i++) await window.__amvArtCache.prefetch(u(i));
    if (window.__amvArtCache._evictNow) await window.__amvArtCache._evictNow();
  });
  const afterLru = existsSync(cacheDir) ? readdirSync(cacheDir).filter((f) => f.endsWith('.img')) : [];
  ok(afterLru.length <= 4, 'LRU keeps file count at or under maxFiles cap');

  const loaded = await page.evaluate(() => {
    const img = document.createElement('img');
    document.body.appendChild(img);
    return new Promise((resolve) => {
      img.onload = () => resolve({ w: img.naturalWidth, src: img.src });
      img.onerror = () => resolve({ err: true });
      window.__amvArtCache.applyToImg(img, 'https://archive.org/services/img/test-album-id-nb88');
    });
  });
  ok(!loaded.err && loaded.w >= 1, 'applyToImg renders visible image');

  await browser.close();
  srv.close();

  ok(pageErrors.length === 0, 'zero pageerror (' + pageErrors.length + ')');
  ok(consoleErrors.length === 0, 'zero console.error (' + consoleErrors.length + ')');
}

await tryPlaywright();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);