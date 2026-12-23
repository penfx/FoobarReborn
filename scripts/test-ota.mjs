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
} from './amv-ota-core.mjs';

function testVersionCompare() {
  assert.equal(compareVersion('2026.12.23.8', '2026.12.23.16'), -1);
  assert.equal(compareVersion('2026.12.23.16', '2026.12.23.8'), 1);
  assert.equal(compareVersion('2026.12.23.16', '2026.12.23.16'), 0);
  assert.ok(compareVersion('1.10.0', '1.9.0') > 0, 'numeric segments, not strings');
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

async function run() {
  testVersionCompare();
  testThrottlePolicy();
  await testShaWithoutSubtle();
  testPathResolution();
  testCacheBust();
  testAtomicWrite();
  console.log('test-ota: all passed');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});