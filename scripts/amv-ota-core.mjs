/**
 * Pure helpers for AppleMusicVinyl OTA (kept in sync with index.html OTA block).
 */

export const THROTTLE_RAPID_MS = 3 * 60 * 1000;
export const PERIODIC_CHECK_MS = 45 * 60 * 1000;

export function compareVersion(a, b) {
  const pa = String(a ?? '')
    .trim()
    .replace(/^v+/i, '')
    .split(/[.\-_]/)
    .map((x) => {
      const n = parseInt(x, 10);
      return Number.isNaN(n) ? x.toLowerCase() : n;
    });
  const pb = String(b ?? '')
    .trim()
    .replace(/^v+/i, '')
    .split(/[.\-_]/)
    .map((x) => {
      const n = parseInt(x, 10);
      return Number.isNaN(n) ? x.toLowerCase() : n;
    });
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
    const sx = String(x);
    const sy = String(y);
    return sx < sy ? -1 : sx > sy ? 1 : 0;
  }
  return 0;
}

export function shouldSkipAutoStageForVersion(manifestVersion, localVersion) {
  const rv = String(manifestVersion ?? '').trim();
  if (!rv) return false;
  return compareVersion(rv, localVersion) <= 0;
}

export function cacheBustUrl(url) {
  const u = String(url || '');
  if (!u) return u;
  const sep = u.indexOf('?') >= 0 ? '&' : '?';
  return `${u}${sep}t=`;
}

export function appendCacheBust(url, ts) {
  return cacheBustUrl(url) + String(ts ?? Date.now());
}

export function isWindowsPlatform(platform, userAgent, docClass) {
  const pf = `${platform || ''} ${userAgent || ''}`;
  if (/Win/i.test(pf)) return true;
  return /(^|\s)platform-windows(\s|$)/.test(docClass || '');
}

export function deriveFileTargetFromHref(href, isWin) {
  try {
    const u = new URL(href);
    if (u.protocol !== 'file:') return '';
    let p = decodeURIComponent(u.pathname || '');
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    if (isWin) p = p.replace(/\//g, '\\');
    return p;
  } catch {
    return '';
  }
}

export function fallbackCandidates(isWin) {
  if (isWin) {
    return [
      '%profile%\\webview-ui\\AppleMusicVinyl\\index.html',
      '%profile%\\foo_ui_panels\\webview-ui\\AppleMusicVinyl\\index.html',
      '%profile%\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html',
      '%profile%\\foo_ui_panels\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html',
      '%profile%\\foo_ui_panels-skins\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html',
    ];
  }
  return [
    '~/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html',
    '~/Library/foobar2000-v2/foo_ui_panels/webview-ui/AppleMusicVinyl/index.html',
    '~/Library/foobar2000-v2/AppleMusicCD/webview-ui/AppleMusicVinyl/index.html',
    '~/Library/foobar2000-v2/foo_ui_panels/AppleMusicCD/webview-ui/AppleMusicVinyl/index.html',
    '~/Library/foobar2000-v2/foo_ui_panels-skins/AppleMusicCD/webview-ui/AppleMusicVinyl/index.html',
  ];
}

export function normalizePathKey(p) {
  return String(p || '').replace(/\\/g, '/').toLowerCase();
}

export function mergeTargets(derived, existingPaths) {
  const seen = {};
  const out = [];
  function add(p) {
    if (!p) return;
    const k = normalizePathKey(p);
    if (seen[k]) return;
    seen[k] = 1;
    out.push(p);
  }
  add(derived);
  for (const p of existingPaths) add(p);
  return out;
}

export function pendingPathFor(target, pendingName = '.amv-ota-pending') {
  const s = String(target || '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  if (i < 0) return pendingName;
  if (i === 0) return s.slice(0, 1) + pendingName;
  return `${s.slice(0, i)}/${pendingName}`;
}

export function shouldThrottleRapidAuto(lastAutoCheckAt, now, manual) {
  if (manual) return false;
  const t = Number(lastAutoCheckAt) || 0;
  const n = Number(now) || 0;
  if (t <= 0 || n <= 0) return false;
  return n - t < THROTTLE_RAPID_MS && n - t >= 0;
}

export function normalizeUpdateMode(mode) {
  return String(mode || '').trim().toLowerCase() === 'manual' ? 'manual' : 'auto';
}

export function profileDirFromIndexPath(indexPath) {
  const raw = String(indexPath || '');
  if (!raw) return '';
  const win = /^[A-Za-z]:[\\/]/.test(raw) || raw.includes('\\');
  const norm = raw.replace(/\\/g, '/');
  const marker = '/webview-ui/AppleMusicVinyl/index.html';
  const idx = norm.toLowerCase().lastIndexOf(marker.toLowerCase());
  if (idx < 0) return '';
  let base = norm.slice(0, idx);
  base = base.replace(/\/(foo_ui_panels-skins|foo_ui_panels|AppleMusicCD)$/i, '');
  if (!base) return '';
  return win ? base.replace(/\//g, '\\') : base;
}

export function shellQuote(value, isWin) {
  const s = String(value || '');
  if (isWin) return "'" + s.replace(/'/g, "''") + "'";
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

export function fileInfoAbsPath(fi) {
  if (!fi || typeof fi !== 'object') return '';
  let p = fi.path || fi.absolutePath || fi.fullPath || fi.realPath || fi.nativePath || '';
  if (!p && fi.parent && fi.name) {
    const base = String(fi.parent || '');
    const sep = /^[A-Za-z]:/.test(base) || base.includes('\\') ? '\\' : '/';
    p = base.replace(/[\\/]+$/, '') + sep + String(fi.name);
  }
  p = String(p || '').trim();
  if (!p || /%[A-Za-z_]+%/.test(p)) return '';
  return p.replace(/[\\/]+$/, '');
}

export function resolveProfilePath(raw, profileAbs) {
  let dir = profileDirFromIndexPath(raw);
  if (!dir) return '';
  if (/%profile%/i.test(dir)) {
    const abs = String(profileAbs || '').trim().replace(/[\\/]+$/, '');
    if (!abs) return '';
    dir = dir.replace(/%profile%/ig, abs);
  }
  if (/%[A-Za-z_]+%/.test(dir)) return '';
  return dir.replace(/[\\/]+$/, '');
}

export function pickProfileDirFromTargets(targets, profileAbs) {
  for (const target of targets || []) {
    const dir = resolveProfilePath(target, profileAbs);
    if (dir) return dir;
  }
  return '';
}

export function profilePathJoin(base, ...parts) {
  let p = String(base || '');
  if (!p) return '';
  const sep = /^[A-Za-z]:[\\/]/.test(p) || p.includes('\\') ? '\\' : '/';
  for (const part of parts) {
    const s = String(part || '').replace(/[/\\]+/g, sep).replace(new RegExp('^\\' + sep + '+'), '');
    p = p.replace(/[/\\]+$/, '') + (s ? sep + s : '');
  }
  return p;
}

const INSTALL_PS1_URL = 'https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.ps1';

function buildWindowsManualUpdateFiles({ profileDir, statusDir }) {
  const profile = String(profileDir || '').replace(/[\\/]+$/, '');
  const status = String(statusDir || '').replace(/[\\/]+$/, '') || profilePathJoin(profile, 'amv-downcode-status');
  const installPs1Path = profilePathJoin(status, 'amv-install.ps1');
  const launcherPath = profilePathJoin(status, 'amv-install-launch.ps1');
  const openerPath = profilePathJoin(status, 'amv-install-open.ps1');
  const progressPath = profilePathJoin(profile, 'amv-python', 'progress.json');
  const qProfile = shellQuote(profile, true);
  const qProgress = shellQuote(progressPath, true);

  const opener = [
    "$ErrorActionPreference = 'Stop'",
    '$progress = ' + qProgress,
    "function Write-AmvOpenError([string]$Message) {",
    '  try {',
    '    $pyDir = Split-Path -Parent $progress',
    '    if ($pyDir -and -not (Test-Path -LiteralPath $pyDir)) { New-Item -ItemType Directory -Path $pyDir -Force | Out-Null }',
    "    $payload = @{ step = 'error'; done = $false; error = [string]$Message } | ConvertTo-Json -Compress",
    '    [System.IO.File]::WriteAllText($progress, $payload, (New-Object System.Text.UTF8Encoding($false)))',
    '  } catch { }',
    "  try { Write-Host ('✗ ' + $Message) -ForegroundColor Red } catch { }",
    '}',
    'try {',
    "  $launcher = Join-Path $PSScriptRoot 'amv-install-launch.ps1'",
    "  if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) { throw ('Thiếu launcher: ' + $launcher) }",
    '  $psExe = $null',
    '  if ($env:SystemRoot) {',
    "    $cand = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
    '    if (Test-Path -LiteralPath $cand) { $psExe = $cand }',
    '  }',
    '  if (-not $psExe) {',
    "    $cmd = Get-Command powershell.exe -ErrorAction SilentlyContinue",
    '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
    '  }',
    '  if (-not $psExe) {',
    "    $cmd = Get-Command pwsh -ErrorAction SilentlyContinue",
    '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
    '  }',
    "  if (-not $psExe) { throw 'Không tìm thấy powershell.exe' }",
    "  $argLine = '-NoProfile -ExecutionPolicy Bypass -File \"' + $launcher + '\"'",
    '  Start-Process -FilePath $psExe -ArgumentList $argLine | Out-Null',
    '} catch {',
    '  Write-AmvOpenError $_.Exception.Message',
    '  exit 1',
    '}',
    '',
  ].join('\r\n');

  const launcher = [
    "$ErrorActionPreference = 'Stop'",
    '$dir = ' + qProfile,
    '$progress = ' + qProgress,
    "$log = Join-Path $PSScriptRoot 'amv-install.log'",
    "function Write-AmvLog([string]$Message) {",
    '  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + \' \' + $Message) -Encoding UTF8 -ErrorAction SilentlyContinue } catch { }',
    '}',
    "function Write-AmvError([string]$Message) {",
    "  Write-AmvLog ('ERROR: ' + $Message)",
    '  try {',
    '    $pyDir = Split-Path -Parent $progress',
    '    if ($pyDir -and -not (Test-Path -LiteralPath $pyDir)) { New-Item -ItemType Directory -Path $pyDir -Force | Out-Null }',
    "    $payload = @{ step = 'error'; done = $false; error = [string]$Message } | ConvertTo-Json -Compress",
    '    [System.IO.File]::WriteAllText($progress, $payload, (New-Object System.Text.UTF8Encoding($false)))',
    '  } catch { }',
    "  try { Write-Host ('✗ ' + $Message) -ForegroundColor Red } catch { }",
    '}',
    'try {',
    '  $env:FOOBAR_DIR = $dir',
    '  try { [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor [System.Net.SecurityProtocolType]::Tls12 } catch { }',
    "  $script = Join-Path $PSScriptRoot 'amv-install.ps1'",
    "  $url = '" + INSTALL_PS1_URL + "'",
    '  if ($env:AMV_INSTALL_PS1_URL) { $url = $env:AMV_INSTALL_PS1_URL }',
    "  $skip = ($env:AMV_INSTALL_PS1_SKIP_DOWNLOAD -eq '1')",
    '  if (-not $skip) {',
    "    Write-AmvLog ('download ' + $url)",
    '    $ok = $false',
    '    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {',
    '      & curl.exe -fsSL --retry 2 --connect-timeout 20 -o $script $url 2>$null',
    '      if ($LASTEXITCODE -eq 0) { $ok = $true }',
    '    }',
    '    if (-not $ok) {',
    '      try {',
    '        $wc = New-Object System.Net.WebClient',
    '        try { $wc.DownloadFile($url, $script) } finally { $wc.Dispose() }',
    '        $ok = $true',
    '      } catch {',
    '        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $script',
    '        $ok = $true',
    '      }',
    '    }',
    "    if (-not $ok -or -not (Test-Path -LiteralPath $script -PathType Leaf)) { throw ('Không tải được install.ps1: ' + $url) }",
    '    try {',
    '      $txt = [System.IO.File]::ReadAllText($script, [System.Text.Encoding]::UTF8)',
    '      [System.IO.File]::WriteAllText($script, $txt, (New-Object System.Text.UTF8Encoding($true)))',
    '    } catch { }',
    '  }',
    "  if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw ('Thiếu install.ps1: ' + $script) }",
    '  try { Unblock-File -LiteralPath $script -ErrorAction SilentlyContinue } catch { }',
    '  $psExe = $null',
    '  if ($env:SystemRoot) {',
    "    $cand = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
    '    if (Test-Path -LiteralPath $cand) { $psExe = $cand }',
    '  }',
    '  if (-not $psExe) {',
    "    $cmd = Get-Command powershell.exe -ErrorAction SilentlyContinue",
    '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
    '  }',
    '  if (-not $psExe) {',
    "    $cmd = Get-Command pwsh -ErrorAction SilentlyContinue",
    '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
    '  }',
    "  if (-not $psExe) { throw 'Không tìm thấy powershell.exe' }",
    "  Write-AmvLog ('run install.ps1 dir=' + $dir)",
    "  $ErrorActionPreference = 'Continue'",
    '  $code = 0',
    '  try {',
    '    & $psExe -NoProfile -ExecutionPolicy Bypass -File $script -FoobarDir $dir 2>&1 | ForEach-Object {',
    '      $line = [string]$_',
    '      Write-AmvLog $line',
    '      Write-Host $line',
    '    }',
    '    if ($null -ne $LASTEXITCODE) { $code = [int]$LASTEXITCODE }',
    '  } finally {',
    "    $ErrorActionPreference = 'Stop'",
    '  }',
    "  Write-AmvLog ('install.ps1 exit=' + $code)",
    '  if ($code -ne 0) {',
    '    $hasError = $false',
    '    try {',
    "      if (Test-Path -LiteralPath $progress) { $txt = [System.IO.File]::ReadAllText($progress); if ($txt -match '\"step\"\\s*:\\s*\"error\"') { $hasError = $true } }",
    '    } catch { }',
    "    if (-not $hasError) { Write-AmvError ('install.ps1 exit=' + $code) }",
    '  }',
    '  exit $code',
    '} catch {',
    '  Write-AmvError $_.Exception.Message',
    '  exit 1',
    '}',
    '',
  ].join('\r\n');

  return {
    files: [
      { path: openerPath, content: '\uFEFF' + opener },
      { path: launcherPath, content: '\uFEFF' + launcher },
    ],
    installScriptPath: installPs1Path,
    launcherPath,
    openerPath,
    progressPath,
    installUrl: INSTALL_PS1_URL,
  };
}

export function bundledPythonPath(profileDir) {
  const raw = String(profileDir || '');
  if (!raw) return '';
  const win = /^[A-Za-z]:[\\/]/.test(raw) || raw.includes('\\');
  const sep = win ? '\\' : '/';
  return raw.replace(/[\\/]+$/, '') + sep + 'amv-python' + sep + 'python.exe';
}

export function setupProgressPath(profileDir) {
  const raw = String(profileDir || '');
  if (!raw) return '';
  const win = /^[A-Za-z]:[\\/]/.test(raw) || raw.includes('\\');
  const sep = win ? '\\' : '/';
  return raw.replace(/[\\/]+$/, '') + sep + 'amv-python' + sep + 'progress.json';
}

export function needsWindowsPythonRepair({ isWin, embedOk }) {
  return !!isWin && !embedOk;
}

export function utf16LeBase64(str) {
  const s = String(str == null ? '' : str);
  let bin = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    bin += String.fromCharCode(c & 0xff, (c >> 8) & 0xff);
  }
  if (typeof btoa === 'function') return btoa(bin);
  if (typeof Buffer !== 'undefined') return Buffer.from(bin, 'binary').toString('base64');
  return '';
}

export function buildWindowsEncodedOpenerCommand(openerPath) {
  const q = shellQuote(String(openerPath || ''), true);
  return [
    "$ErrorActionPreference = 'Stop'",
    'try {',
    '  & ' + q,
    '  if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }',
    '  exit 0',
    '} catch {',
    '  try { [Console]::Error.WriteLine([string]$_.Exception.Message) } catch { }',
    '  exit 1',
    '}',
    '',
  ].join('\r\n');
}

export function buildManualUpdateLaunch({ isWin, profileDir, statusDir }) {
  const profile = String(profileDir || '');
  const status = String(statusDir || '');
  if (!profile) return null;
  if (isWin) {
    const built = buildWindowsManualUpdateFiles({ profileDir: profile, statusDir: status });
    return {
      executable: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-EncodedCommand',
        utf16LeBase64(buildWindowsEncodedOpenerCommand(built.openerPath)),
      ],
      ...built,
    };
  }
  const commandFile = (status || profile).replace(/\/+$/, '') + '/amv-update.command';
  const commandBody = [
    '#!/bin/bash',
    'export FOOBAR_DIR=' + shellQuote(profile, false),
    'curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash',
    'echo',
    'read -n 1 -s -r -p "Xong. Nhan phim bat ky de dong..."',
    '',
  ].join('\n');
  return {
    executable: '/usr/bin/open',
    args: ['-a', 'Terminal', commandFile],
    commandFile,
    commandBody,
  };
}

/** JS SHA-256 (same algorithm as index.html sha256Fallback). */
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

export function sha256Fallback(bytes) {
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const l = bytes.length;
  const paddedLen = ((l + 9 + 63) >> 6) << 6;
  const data = new Uint8Array(paddedLen);
  data.set(bytes);
  data[l] = 0x80;
  const hi = Math.floor(l / 0x20000000) >>> 0;
  const lo = (l << 3) >>> 0;
  data[paddedLen - 8] = (hi >>> 24) & 255;
  data[paddedLen - 7] = (hi >>> 16) & 255;
  data[paddedLen - 6] = (hi >>> 8) & 255;
  data[paddedLen - 5] = hi & 255;
  data[paddedLen - 4] = (lo >>> 24) & 255;
  data[paddedLen - 3] = (lo >>> 16) & 255;
  data[paddedLen - 2] = (lo >>> 8) & 255;
  data[paddedLen - 1] = lo & 255;
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    let i;
    for (i = 0; i < 16; i++) {
      w[i] =
        ((data[off + i * 4] << 24) |
          (data[off + i * 4 + 1] << 16) |
          (data[off + i * 4 + 2] << 8) |
          data[off + i * 4 + 3]) >>>
        0;
    }
    for (i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) >>> 0;
      const s1 = (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = H[0],
      b = H[1],
      c = H[2],
      d = H[3],
      e = H[4],
      f = H[5],
      g = H[6],
      h = H[7];
    for (i = 0; i < 64; i++) {
      const S1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  let out = '';
  for (let j = 0; j < 8; j++) out += `00000000${H[j].toString(16)}`.slice(-8);
  return out;
}

export async function sha256HexPreferFallback(bytes, subtleAvailable) {
  if (subtleAvailable) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', bytes);
      const u = new Uint8Array(buf);
      let out = '';
      for (let i = 0; i < u.length; i++) out += (u[i] < 16 ? '0' : '') + u[i].toString(16);
      return out;
    } catch {
      /* fall through */
    }
  }
  return sha256Fallback(bytes);
}

export function formatBannerVersion(version) {
  const clean = version == null ? '' : String(version).trim().replace(/^v+/i, '');
  return clean ? ' (v' + clean + ')' : '';
}
