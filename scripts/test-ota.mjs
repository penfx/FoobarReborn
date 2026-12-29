#!/usr/bin/env node
/**
 * Automated tests for AppleMusicVinyl OTA helpers and check policy.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, renameSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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
  fileInfoAbsPath,
  resolveProfilePath,
  pickProfileDirFromTargets,
  utf16LeBase64,
  buildWindowsEncodedOpenerCommand,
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
  assert.match(html, /fileInfoAbsPath/);
  assert.match(html, /resolveProfilePath/);
  assert.match(html, /pickProfileDirFromTargets/);
  assert.match(html, /amv-install-open\.ps1/);
  assert.match(html, /amv-install-launch\.ps1/);
  assert.match(html, /spawnFailureDetail/);
  assert.match(html, /AMV_INSTALL_PS1_SKIP_DOWNLOAD/);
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
    profileDir: 'C:\\Users\\demo user\\AppData\\Roaming\\foobar2000-v2',
    statusDir: 'C:\\Users\\demo user\\AppData\\Roaming\\foobar2000-v2\\amv-downcode-status',
  });
  assert.equal(win.executable, 'powershell.exe');
  assert.deepEqual(win.args.slice(0, 4), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.match(win.args[4], /^[A-Za-z0-9+\/=]+$/, 'EncodedCommand payload must be plain base64 (no quotes/spaces)');
  const decodedWin = Buffer.from(win.args[4], 'base64').toString('utf16le');
  assert.ok(
    decodedWin.includes("& 'C:\\Users\\demo user\\AppData\\Roaming\\foobar2000-v2\\amv-downcode-status\\amv-install-open.ps1'"),
    'decoded EncodedCommand must invoke the opener script (path with spaces quoted): ' + decodedWin,
  );
  assert.equal(win.args[4], utf16LeBase64(buildWindowsEncodedOpenerCommand(win.openerPath)));
  assert.ok(!win.args.join(' ').includes('-Command'), 'launch must not use fragile nested -Command');
  const opener = win.files.find((f) => f.path === win.openerPath);
  const launcher = win.files.find((f) => f.path === win.launcherPath);
  assert.ok(opener && launcher, 'launcher scripts written as files');
  assert.ok(opener.path.endsWith('amv-install-open.ps1'));
  assert.ok(launcher.path.endsWith('amv-install-launch.ps1'));
  assert.match(opener.content, /Start-Process/);
  assert.match(opener.content, /amv-install-launch\.ps1/);
  assert.match(opener.content, /progress\.json/);
  assert.match(launcher.content, /amv-install\.ps1/);
  assert.match(launcher.content, /-FoobarDir \$dir/);
  assert.match(launcher.content, /progress\.json/);
  assert.match(launcher.content, /AMV_INSTALL_PS1_SKIP_DOWNLOAD/);
  assert.equal(shellQuote('D:\\fb dir', true), "'D:\\fb dir'");
}

function testWindowsVirtualHostProfileResolution() {
  const virtualHostHref = 'https://foo-ui-webview2.local/webview-ui/AppleMusicVinyl/index.html';
  assert.equal(deriveFileTargetFromHref(virtualHostHref, true), '');
  const cands = fallbackCandidates(true);
  assert.ok(cands.length > 0);
  assert.ok(cands.every((p) => p.startsWith('%profile%')));
  assert.equal(
    pickProfileDirFromTargets(cands, 'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2'),
    'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2',
  );
  assert.equal(resolveProfilePath(cands[0], ''), '');
  assert.equal(profileDirFromIndexPath(cands[0]), '%profile%');
  assert.equal(
    resolveProfilePath(
      '/Users/demo/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html',
      '',
    ),
    '/Users/demo/Library/foobar2000-v2',
  );
  assert.equal(
    fileInfoAbsPath({ path: 'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2\\' }),
    'C:\\Users\\demo\\AppData\\Roaming\\foobar2000-v2',
  );
  assert.equal(fileInfoAbsPath({ path: '%profile%' }), '');
}

function makeFakeInstallPs1(markerPath, exitCode, writeProgress) {
  const lines = [
    "param([string]$FoobarDir = '')",
    "Set-Content -LiteralPath '" + markerPath.replace(/'/g, "''") + "' -Value ('DIR=' + $FoobarDir)",
  ];
  if (writeProgress) {
    lines.push(
      "New-Item -ItemType Directory -Path (Join-Path $FoobarDir 'amv-python') -Force | Out-Null",
      "$py = Join-Path $FoobarDir 'amv-python'",
      "$prog = Join-Path $py 'progress.json'",
      "[System.IO.File]::WriteAllText($prog, '{\"step\":\"done\",\"done\":true,\"error\":\"\"}')",
    );
  }
  lines.push('exit ' + exitCode, '');
  return lines.join('\r\n');
}

function pwshAvailable() {
  const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8' });
  return r.status === 0;
}

async function testWindowsLauncherWithPwsh() {
  if (!pwshAvailable()) {
    console.log('test-ota: pwsh unavailable, skipping live Windows launcher check');
    return;
  }
  const root = mkdtempSync(join(tmpdir(), 'amv-ota-launch-'));
  const profileDir = join(root, 'profile dir');
  const statusDir = join(profileDir, 'amv-downcode-status');
  const env = { ...process.env, AMV_INSTALL_PS1_SKIP_DOWNLOAD: '1' };
  try {
    // Success path: generated opener starts generated launcher; launcher runs install.ps1 as a file.
    mkdirSync(statusDir, { recursive: true });
    const launch = buildManualUpdateLaunch({ isWin: true, profileDir, statusDir });
    for (const f of launch.files) writeFileSync(f.path, f.content, 'utf8');
    const marker = join(root, 'marker.txt');
    writeFileSync(join(statusDir, 'amv-install.ps1'), makeFakeInstallPs1(marker, 0, true), 'utf8');
    // Launch exactly as the skin does on Windows: powershell -EncodedCommand <base64>.
    assert.equal(launch.args[3], '-EncodedCommand');
    const openRun = spawnSync(
      'pwsh',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass'].concat(launch.args.slice(3)),
      { encoding: 'utf8', timeout: 20000, env },
    );
    assert.equal(openRun.status, 0, 'opener failed: ' + openRun.stderr + openRun.stdout);
    const progPath = join(profileDir, 'amv-python', 'progress.json');
    const deadline = Date.now() + 15000;
    let progressText = '';
    while (Date.now() < deadline) {
      if (existsSync(progPath)) {
        try {
          progressText = readFileSync(progPath, 'utf8');
        } catch {}
        if (progressText) break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(progressText, 'launcher never reached install.ps1');
    assert.equal(JSON.parse(progressText).step, 'done');
    assert.ok(existsSync(marker), 'fake install.ps1 was not executed');
    assert.equal(readFileSync(marker, 'utf8').trim(), 'DIR=' + profileDir);

    // Failure path: fake installer exits non-zero without writing progress -> launcher writes error.
    const root2 = mkdtempSync(join(tmpdir(), 'amv-ota-launch-fail-'));
    const profileDir2 = join(root2, 'profile two');
    const statusDir2 = join(profileDir2, 'amv-downcode-status');
    mkdirSync(statusDir2, { recursive: true });
    const launch2 = buildManualUpdateLaunch({ isWin: true, profileDir: profileDir2, statusDir: statusDir2 });
    for (const f of launch2.files) writeFileSync(f.path, f.content, 'utf8');
    const marker2 = join(root2, 'marker.txt');
    writeFileSync(join(statusDir2, 'amv-install.ps1'), makeFakeInstallPs1(marker2, 3, false), 'utf8');
    const failRun = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        launch2.launcherPath,
      ],
      { encoding: 'utf8', timeout: 20000, env },
    );
    assert.equal(failRun.status, 3, 'launcher must propagate install.ps1 exit code');
    const failProgress = JSON.parse(readFileSync(join(profileDir2, 'amv-python', 'progress.json'), 'utf8'));
    assert.equal(failProgress.step, 'error');
    assert.match(String(failProgress.error), /exit=3/);
    rmSync(root2, { recursive: true, force: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
  testWindowsVirtualHostProfileResolution();
  await testWindowsLauncherWithPwsh();
  testManifestScriptWritesMode();
  testBuiltHtmlHasUpdateFlow();
  testFormatBannerVersion();
  console.log('test-ota: all passed');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});