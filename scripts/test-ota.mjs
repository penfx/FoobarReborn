#!/usr/bin/env node
/**
 * Automated tests for AppleMusicVinyl OTA helpers and check policy.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  THROTTLE_RAPID_MS,
  compareVersion,
  shouldSkipAutoStageForVersion,
  appendCacheBust,
  deriveFileTargetFromHref,
  fallbackCandidates,
  mergeTargets,
  normalizePathKey,
  pendingPathFor,
  shouldThrottleRapidAuto,
  sha256Fallback,
  sha256HexPreferFallback,
  isWindowsPlatform,
  normalizeUpdateMode,
  profileDirFromIndexPath,
  shellQuote,
  buildManualUpdateLaunch,
  bundledPythonPath,
  setupProgressPath,
  needsWindowsPythonRepair,
  formatBannerVersion,
} from './amv-ota-core.mjs';

function testVersionCompare() {
  assert.equal(compareVersion('2026.12.23.8', '2026.12.23.16'), -1);
  assert.equal(compareVersion('2026.12.23.16', '2026.12.23.8'), 1);
  assert.equal(compareVersion('2026.12.23.16', '2026.12.23.16'), 0);
  assert.ok(compareVersion('1.10.0', '1.9.0') > 0, 'numeric segments, not strings');
  assert.equal(compareVersion('v2026.12.27.2', '2026.12.27.3'), -1, 'leading v ignored');
  assert.equal(compareVersion('v2026.12.27.2', 'v2026.12.27.3'), -1, 'both leading v');
  assert.equal(compareVersion('v2026.12.27.3', '2026.12.27.3'), 0, 'v vs plain equal');
}

function testSameOrOlderManifestNeverAutoStages() {
  assert.equal(shouldSkipAutoStageForVersion('2026.12.27.3', '2026.12.27.3'), true, 'same version skipped');
  assert.equal(shouldSkipAutoStageForVersion('v2026.12.27.3', '2026.12.27.3'), true, 'same version with leading v skipped');
  assert.equal(shouldSkipAutoStageForVersion('2026.12.27.2', '2026.12.27.3'), true, 'older manifest skipped');
  assert.equal(shouldSkipAutoStageForVersion('2026.12.27.4', '2026.12.27.3'), false, 'newer manifest allowed');
  assert.equal(shouldSkipAutoStageForVersion('', '2026.12.27.3'), false, 'missing manifest version keeps legacy hash check');
  assert.equal(shouldSkipAutoStageForVersion(null, '2026.12.27.3'), false, 'null manifest version keeps legacy hash check');
  const html = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url), 'utf8');
  assert.match(html, /function shouldSkipAutoStageForVersion\(manifestVersion, localVersion\)/);
  assert.match(html, /shouldSkipAutoStageForVersion\(manifest\.version, currentVersion\(\)\)/);
}

function testThrottlePolicy() {
  const now = 1_000_000;
  const tenMinAgo = now - 10 * 60 * 1000;
  assert.equal(shouldThrottleRapidAuto(0, now, false), false, 'fresh session always checks');
  assert.equal(shouldThrottleRapidAuto(tenMinAgo, now, false), false, 'reopen after 10m is not rapid-throttled');
  const oneMinAgo = now - 60 * 1000;
  assert.equal(shouldThrottleRapidAuto(oneMinAgo, now, false), true, 'rapid reload within 3m');
  assert.equal(shouldThrottleRapidAuto(oneMinAgo, now, true), false, 'manual bypasses rapid throttle');
  assert.ok(THROTTLE_RAPID_MS < 6 * 60 * 60 * 1000, 'no 6h wall');
}

function testShaWithoutSubtle() {
  const body = '<!doctype html><html><body>ota</body></html>';
  const bytes = new TextEncoder().encode(body);
  const expected = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256Fallback(bytes), expected);
  return sha256HexPreferFallback(bytes, false).then((h) => {
    assert.equal(h, expected, 'file:// WKWebView path uses JS SHA-256 fallback');
  });
}

function testPathResolution() {
  const win = isWindowsPlatform('Win32', 'Mozilla/5.0 Windows NT', '');
  assert.equal(win, true);
  const macHref =
    'file:///Users/demo/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html';
  const derived = deriveFileTargetFromHref(macHref, false);
  assert.ok(derived.includes('webview-ui'), derived);
  const winHref = 'file:///C:/Users/demo/AppData/Roaming/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html';
  const derivedWin = deriveFileTargetFromHref(winHref, true);
  assert.match(derivedWin, /^C:\\/);
  const cands = fallbackCandidates(false);
  assert.ok(cands.some((p) => p.includes('foo_ui_panels/webview-ui')));
  assert.ok(cands.some((p) => p.includes('AppleMusicCD/webview-ui')));
  const merged = mergeTargets(derived, cands.slice(0, 2));
  assert.equal(merged.length, 3);
  assert.equal(normalizePathKey('A\\b\\c'), normalizePathKey('a/b/c'));
  const pend = pendingPathFor('/tmp/foo/index.html');
  assert.equal(pend, '/tmp/foo/.amv-ota-pending');
}

function testCacheBust() {
  const u = appendCacheBust('https://example.com/version.json', 42);
  assert.match(u, /version\.json\?t=42/);
  const u2 = appendCacheBust('https://example.com/x?ref=1', 7);
  assert.match(u2, /&t=7/);
}

function testAtomicWrite() {
  const dir = mkdtempSync(join(tmpdir(), 'amv-ota-'));
  const target = join(dir, 'index.html');
  const pending = join(dir, '.amv-ota-pending');
  const content = '<!doctype html><html>' + 'x'.repeat(12_000) + '</html>';
  writeFileSync(pending, content, 'utf8');
  assert.ok(existsSync(pending));
  writeFileSync(target, '<!doctype html><html>old</html>', 'utf8');
  renameSync(pending, target + '.staging');
  renameSync(target + '.staging', target);
  assert.equal(readFileSync(target, 'utf8'), content);
  assert.ok(!existsSync(pending));
}

function testUpdateMode() {
  assert.equal(normalizeUpdateMode('manual'), 'manual');
  assert.equal(normalizeUpdateMode('AUTO'), 'auto');
  assert.equal(normalizeUpdateMode(''), 'auto');
  assert.equal(normalizeUpdateMode(undefined), 'auto');
  assert.equal(normalizeUpdateMode('nope'), 'auto');
}

function testProfileDirFromIndexPath() {
  assert.equal(
    profileDirFromIndexPath('/Users/demo/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html'),
    '/Users/demo/Library/foobar2000-v2',
  );
  assert.equal(
    profileDirFromIndexPath('/Users/demo/Library/foobar2000-v2/foo_ui_panels/webview-ui/AppleMusicVinyl/index.html'),
    '/Users/demo/Library/foobar2000-v2',
  );
  assert.equal(
    profileDirFromIndexPath('C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html'),
    'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2',
  );
  assert.equal(profileDirFromIndexPath('/tmp/index.html'), '');
}

function testBundledPythonHelpers() {
  assert.equal(
    bundledPythonPath('C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2'),
    'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2\\amv-python\\python.exe',
  );
  assert.equal(
    setupProgressPath('/Users/demo/Library/foobar2000-v2'),
    '/Users/demo/Library/foobar2000-v2/amv-python/progress.json',
  );
  assert.equal(needsWindowsPythonRepair({ isWin: true, embedOk: false }), true);
  assert.equal(needsWindowsPythonRepair({ isWin: true, embedOk: true }), false);
  assert.equal(needsWindowsPythonRepair({ isWin: false, embedOk: false }), false);
}

function testInstallPs1EmbedsPython() {
  const ps1 = readFileSync(new URL('../install.ps1', import.meta.url), 'utf8');
  assert.match(ps1, /python-3\.14\.11-embed-amd64\.zip/);
  assert.match(ps1, /52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964/);
  assert.match(ps1, /python-3\.12\.10-embed-amd64\.zip/);
  assert.match(ps1, /Invoke-AmvPythonProbe/);
  assert.match(ps1, /Unblock-AmvPath/);
  assert.match(ps1, /amv-python/);
  assert.match(ps1, /progress\.json/);
}

function testBuiltHtmlHasUpdateFlow() {
  const html = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="amvUpdateBtn"/);
  assert.match(html, /normalizeUpdateMode/);
  assert.match(html, /runUserUpdate/);
  assert.match(html, /__amvRowActions\.showToast/);
  assert.match(html, /mode: "manual"|mode === 'manual'|normalizeUpdateMode/);
  assert.match(html, /amvSetupPill/);
  assert.match(html, /progress\.json/);
  assert.match(html, /needsWindowsPythonRepair/);
  assert.match(html, /function formatBannerVersion\(version\)/);
  assert.doesNotMatch(html, /' \(v' \+ bannerVersion \+ '\)'/);
}

function testFormatBannerVersion() {
  assert.equal(formatBannerVersion('v2026.12.27.2'), ' (v2026.12.27.2)');
  assert.equal(formatBannerVersion('2026.12.27.2'), ' (v2026.12.27.2)');
  assert.equal(formatBannerVersion('V2026.12.27.2'), ' (v2026.12.27.2)');
  assert.equal(formatBannerVersion('vv2026.12.27.2'), ' (v2026.12.27.2)');
  assert.equal(formatBannerVersion('  v2026.12.27.2  '), ' (v2026.12.27.2)');
  assert.equal(formatBannerVersion(''), '');
  assert.equal(formatBannerVersion(null), '');
  assert.equal(formatBannerVersion('v'), '');
}

function testManifestScriptWritesMode() {
  const sh = readFileSync(new URL('./update-ota-manifest.sh', import.meta.url), 'utf8');
  assert.match(sh, /"mode": "\$ESC_MODE"/);
  assert.match(sh, /OTA_MODE/);
}

function testManualLaunchCommands() {
  const mac = buildManualUpdateLaunch({
    isWin: false,
    profileDir: '/Users/demo/Library/foobar2000-v2',
    statusDir: '/Users/demo/Library/foobar2000-v2/amv-downcode-status',
  });
  assert.equal(mac.executable, '/usr/bin/open');
  assert.ok(mac.commandFile.endsWith('.command'));
  assert.match(mac.commandBody, /FOOBAR_DIR='\/Users\/demo\/Library\/foobar2000-v2'/);
  assert.match(mac.commandBody, /install\.sh/);

  const win = buildManualUpdateLaunch({
    isWin: true,
    profileDir: 'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2',
    statusDir: 'C:\\Users\\Public\\amv-downcode-status',
  });
  assert.equal(win.executable, 'powershell.exe');
  const joined = win.args.join(' ');
  assert.match(joined, /Start-Process/);
  assert.match(joined, /FoobarDir/);
  assert.match(joined, /foobar2000-v2/);
  assert.equal(shellQuote('D:\\fb dir', true), "'D:\\fb dir'");
}

async function run() {
  testVersionCompare();
  testSameOrOlderManifestNeverAutoStages();
  testThrottlePolicy();
  await testShaWithoutSubtle();
  testPathResolution();
  testCacheBust();
  testAtomicWrite();
  testUpdateMode();
  testProfileDirFromIndexPath();
  testBundledPythonHelpers();
  testInstallPs1EmbedsPython();
  testManualLaunchCommands();
  testManifestScriptWritesMode();
  testBuiltHtmlHasUpdateFlow();
  testFormatBannerVersion();
  console.log('test-ota: all passed');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});