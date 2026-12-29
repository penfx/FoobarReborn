(function () {
  'use strict';
  var T = function (k, v) { try { return window.__amvLang && typeof window.__amvLang.t === 'function' ? window.__amvLang.t(k, v) : k; } catch (e) { return k; } };
  var bannerVersion = null;
  try {
    var MANIFEST_URL_DEFAULT = 'https://raw.githubusercontent.com/penfx/FoobarReborn/main/version.json';
    var REPO_PREFIX = 'https://raw.githubusercontent.com/penfx/FoobarReborn/';
    var THROTTLE_RAPID_MS = 3 * 60 * 1000;
    var PERIODIC_CHECK_MS = 45 * 60 * 1000;
    var lastAutoCheckAt = 0;
    var MIN_BYTES = 10 * 1024;
    var PENDING_NAME = '.amv-ota-pending';
    var running = null;
    var applyBusy = null;
    var stagedTargets = [];
    var stagedSha = '';
    var stagedVersion = '';
    var st = {
      state: 'idle', running: false, checkedAt: 0, version: '', updated: false,
      targets: [], error: '', manifestUrl: '', target: '',
      staged: false, stagedSha: '', stagedVersion: '', stagedTargets: [],
      appliedStaged: false, appliedSha: '', appliedTargets: []
    };
    var pillEl = null, pillMsg = null;
    function formatBannerVersion(version) {
      var clean = version == null ? '' : String(version).trim().replace(/^v+/i, '');
      return clean ? ' (v' + clean + ')' : '';
    }
    function paintPillText() {
      var reload = document.getElementById('otaReload');
      var closeBtn = document.getElementById('otaDismiss');
      if (reload) reload.textContent = T('ota.reload');
      if (closeBtn) {
        closeBtn.setAttribute('aria-label', T('ota.close'));
        closeBtn.setAttribute('title', T('ota.close'));
      }
      if (pillMsg && bannerVersion !== null) {
        pillMsg.textContent = T('ota.updated', { ver: formatBannerVersion(bannerVersion) });
      }
      var updateBtn = document.getElementById('amvUpdateBtn');
      if (updateBtn && updateBtn.getAttribute('data-busy') !== '1') {
        updateBtn.textContent = T('ota.update');
        updateBtn.setAttribute('title', T('ota.updateTitle'));
      }
    }
    document.addEventListener('amv-lang-change', function () { try { paintPillText(); } catch (e) {} });

    function currentVersion() {
      try { return (typeof AMV_VERSION === 'string') ? AMV_VERSION : ''; } catch (e) { return ''; }
    }

    function snapshot() {
      return {
        currentVersion: currentVersion(),
        state: st.state, running: st.running, checkedAt: st.checkedAt, version: st.version,
        updated: st.updated, error: st.error, manifestUrl: st.manifestUrl, target: st.target,
        staged: st.staged, stagedSha: st.stagedSha, stagedVersion: st.stagedVersion,
        stagedTargets: st.stagedTargets.slice(),
        appliedStaged: st.appliedStaged, appliedSha: st.appliedSha, appliedTargets: st.appliedTargets.slice(),
        targets: st.targets.map(function (t) {
          return { path: t.path, action: t.action, sha256: t.sha256 || '', error: t.error || '' };
        })
      };
    }
    function logQuiet() {
      try {
        if (window.console && typeof console.debug === 'function') {
          console.debug.apply(console, ['[amv-ota]'].concat([].slice.call(arguments)));
        }
      } catch (e) {}
    }
    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function otaEnabled() { return lsGet('amv.otaEnabled') !== '0'; }

    function compareVersion(a, b) {
      var pa = String(a == null ? '' : a).trim().replace(/^v+/i, '').split(/[.\-_]/).map(function (x) {
        var n = parseInt(x, 10); return isNaN(n) ? String(x).toLowerCase() : n;
      });
      var pb = String(b == null ? '' : b).trim().replace(/^v+/i, '').split(/[.\-_]/).map(function (x) {
        var n = parseInt(x, 10); return isNaN(n) ? String(x).toLowerCase() : n;
      });
      var len = Math.max(pa.length, pb.length);
      for (var vi = 0; vi < len; vi++) {
        var x = pa[vi], y = pb[vi];
        if (x === undefined) return -1;
        if (y === undefined) return 1;
        if (x === y) continue;
        if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
        var sx = String(x), sy = String(y);
        return sx < sy ? -1 : (sx > sy ? 1 : 0);
      }
      return 0;
    }
    function shouldSkipAutoStageForVersion(manifestVersion, localVersion) {
      var rv = String(manifestVersion == null ? '' : manifestVersion).trim();
      if (!rv) return false;
      return compareVersion(rv, localVersion) <= 0;
    }
    function cacheBustUrl(url) {
      var u = String(url || '');
      if (!u) return u;
      var sep = u.indexOf('?') >= 0 ? '&' : '?';
      return u + sep + 't=' + Date.now();
    }
    function markCheckSucceeded() {
      var t = Date.now();
      lastAutoCheckAt = t;
      lsSet('amv.otaLastCheck', String(t));
    }
    function otaUserToast(msg, err) {
      try {
        var fn = null;
        if (typeof showToast === 'function') fn = showToast;
        else if (window.__amvRowActions && typeof window.__amvRowActions.showToast === 'function') fn = window.__amvRowActions.showToast;
        if (fn) fn(msg, { ms: 2800, err: !!err });
      } catch (e) {}
    }

    async function callResult(method, params) {
      try {
        var fb = window.fb2k;
        if (!fb || typeof fb.invoke !== 'function') return { ok: false, code: 'NO_BRIDGE', error: 'no bridge' };
        var r = await fb.invoke(method, params || {});
        if (!r || typeof r !== 'object') return { ok: false, code: 'EMPTY', error: 'empty reply' };
        if (r.success === false) {
          return { ok: false, code: r.code || 'ERROR', error: r.error || 'bridge error', data: r };
        }
        return { ok: true, data: r };
      } catch (e) {
        return { ok: false, code: 'EXCEPTION', error: String((e && e.message) || e || 'exception') };
      }
    }

    function b64ToBytes(b64) {
      var bin = atob(b64);
      var len = bin.length;
      var out = new Uint8Array(len);
      for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
      return out;
    }

    var SHA_K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    function sha256Fallback(bytes) {
      var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
      var l = bytes.length;
      var paddedLen = ((l + 9 + 63) >> 6) << 6;
      var data = new Uint8Array(paddedLen);
      data.set(bytes);
      data[l] = 0x80;
      var hi = Math.floor(l / 0x20000000) >>> 0;
      var lo = (l << 3) >>> 0;
      data[paddedLen - 8] = (hi >>> 24) & 255;
      data[paddedLen - 7] = (hi >>> 16) & 255;
      data[paddedLen - 6] = (hi >>> 8) & 255;
      data[paddedLen - 5] = hi & 255;
      data[paddedLen - 4] = (lo >>> 24) & 255;
      data[paddedLen - 3] = (lo >>> 16) & 255;
      data[paddedLen - 2] = (lo >>> 8) & 255;
      data[paddedLen - 1] = lo & 255;
      var w = new Uint32Array(64);
      for (var off = 0; off < paddedLen; off += 64) {
        var i;
        for (i = 0; i < 16; i++) {
          w[i] = ((data[off + i * 4] << 24) | (data[off + i * 4 + 1] << 16) | (data[off + i * 4 + 2] << 8) | data[off + i * 4 + 3]) >>> 0;
        }
        for (i = 16; i < 64; i++) {
          var x = w[i - 15], y = w[i - 2];
          var s0 = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) >>> 0;
          var s1 = (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) >>> 0;
          w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
        for (i = 0; i < 64; i++) {
          var S1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
          var ch = (e & f) ^ (~e & g);
          var t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
          var S0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
          var maj = (a & b) ^ (a & c) ^ (b & c);
          var t2 = (S0 + maj) >>> 0;
          h = g; g = f; f = e; e = (d + t1) >>> 0;
          d = c; c = b; b = a; a = (t1 + t2) >>> 0;
        }
        H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
        H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
      }
      var out = '';
      for (var j = 0; j < 8; j++) out += ('00000000' + H[j].toString(16)).slice(-8);
      return out;
    }
    async function sha256Hex(bytes) {
      try {
        if (window.crypto && crypto.subtle && typeof crypto.subtle.digest === 'function') {
          var buf = await crypto.subtle.digest('SHA-256', bytes);
          var u = new Uint8Array(buf);
          var out = '';
          for (var i = 0; i < u.length; i++) out += (u[i] < 16 ? '0' : '') + u[i].toString(16);
          return out;
        }
      } catch (e) {}
      return sha256Fallback(bytes);
    }

    function bytesToText(bytes) {
      try { if (window.TextDecoder) return new TextDecoder('utf-8').decode(bytes); } catch (e) {}
      var s = '';
      for (var i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return s;
    }
    function isValidHtmlBytes(bytes) {
      if (!bytes || bytes.length <= MIN_BYTES) return false;
      var text = bytesToText(bytes);
      return /<!\s*doctype\s+html>/i.test(text) && /<\/html>/i.test(text);
    }

    function withTimeout(promise, ms) {
      return new Promise(function (resolve) {
        var done = false;
        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          resolve(null);
        }, ms);
        Promise.resolve(promise).then(function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        }, function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(null);
        });
      });
    }

    async function httpGet(url, binary) {
      var params = {
        url: url,
        async: false,
        headers: { 'User-Agent': 'AppleMusicVinyl/1.0 (foobar2000)', 'Cache-Control': 'no-cache' }
      };
      if (binary) params.responseType = 'base64';
      var res = await withTimeout(callResult('http.get', params), binary ? 60000 : 15000);
      if (!res || !res.ok) return null;
      var d = res.data;
      if (!d || d.status !== 200) return null;
      return d;
    }

    function manifestUrl() {
      var o = window.__AMV_OTA_MANIFEST_URL;
      return (typeof o === 'string' && o) ? o : MANIFEST_URL_DEFAULT;
    }
    function validSha(v) { return typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v); }
    function allowedDownloadUrl(u) {
      if (typeof u !== 'string' || !u) return false;
      if (window.__AMV_OTA_ALLOW_LOCAL) return /^https?:\/\//i.test(u);
      return u.indexOf(REPO_PREFIX) === 0;
    }
    async function readManifest() {
      var r = await httpGet(cacheBustUrl(manifestUrl()), false);
      if (!r || typeof r.body !== 'string' || !r.body) return null;
      var m;
      try { m = JSON.parse(r.body); } catch (e) { return null; }
      if (!m || typeof m !== 'object') return null;
      if (!validSha(m.sha256)) return null;
      if (!allowedDownloadUrl(m.url)) return null;
      return {
        version: m.version == null ? '' : String(m.version),
        sha256: String(m.sha256).toLowerCase(),
        url: m.url,
        notes: typeof m.notes === 'string' ? m.notes : '',
        mode: normalizeUpdateMode(m.mode)
      };
    }

    function normalizeUpdateMode(mode) {
      return String(mode || '').trim().toLowerCase() === 'manual' ? 'manual' : 'auto';
    }
    function profileDirFromIndexPath(indexPath) {
      var raw = String(indexPath || '');
      if (!raw) return '';
      var win = /^[A-Za-z]:[\\/]/.test(raw) || raw.indexOf('\\') >= 0;
      var norm = raw.replace(/\\/g, '/');
      var marker = '/webview-ui/AppleMusicVinyl/index.html';
      var idx = norm.toLowerCase().lastIndexOf(marker.toLowerCase());
      if (idx < 0) return '';
      var base = norm.slice(0, idx).replace(/\/(foo_ui_panels-skins|foo_ui_panels|AppleMusicCD)$/i, '');
      if (!base) return '';
      return win ? base.replace(/\//g, '\\') : base;
    }
    function shellQuote(value, isWin) {
      var s = String(value || '');
      if (isWin) return "'" + s.replace(/'/g, "''") + "'";
      return "'" + s.replace(/'/g, "'\\''") + "'";
    }
    function fileInfoAbsPath(fi) {
      if (!fi || typeof fi !== 'object') return '';
      var p = fi.path || fi.absolutePath || fi.fullPath || fi.realPath || fi.nativePath || '';
      if (!p && fi.parent && fi.name) {
        var base = String(fi.parent || '');
        var sep = /^[A-Za-z]:/.test(base) || base.indexOf('\\') >= 0 ? '\\' : '/';
        p = base.replace(/[\\/]+$/, '') + sep + String(fi.name);
      }
      p = String(p || '').trim();
      if (!p || /%[A-Za-z_]+%/.test(p)) return '';
      return p.replace(/[\\/]+$/, '');
    }
    function resolveProfilePath(raw, profileAbs) {
      var dir = profileDirFromIndexPath(raw);
      if (!dir) return '';
      if (/%profile%/i.test(dir)) {
        var abs = String(profileAbs || '').trim().replace(/[\\/]+$/, '');
        if (!abs) return '';
        dir = dir.replace(/%profile%/ig, abs);
      }
      if (/%[A-Za-z_]+%/.test(dir)) return '';
      return dir.replace(/[\\/]+$/, '');
    }
    function pickProfileDirFromTargets(targets, profileAbs) {
      for (var i = 0; i < (targets || []).length; i++) {
        var dir = resolveProfilePath(targets[i], profileAbs);
        if (dir) return dir;
      }
      return '';
    }
    function profilePathJoin(base) {
      var p = String(base || '');
      if (!p) return '';
      var sep = /^[A-Za-z]:[\\/]/.test(p) || p.indexOf('\\') >= 0 ? '\\' : '/';
      for (var i = 1; i < arguments.length; i++) {
        var s = String(arguments[i] || '').replace(/[/\\]+/g, sep).replace(new RegExp('^\\' + sep + '+'), '');
        p = p.replace(/[/\\]+$/, '') + (s ? sep + s : '');
      }
      return p;
    }
    var INSTALL_PS1_URL = 'https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.ps1';
    function buildWindowsManualUpdateFiles(opts) {
      var profile = String((opts && opts.profileDir) || '').replace(/[\\/]+$/, '');
      var status = String((opts && opts.statusDir) || '').replace(/[\\/]+$/, '');
      if (!status) status = profilePathJoin(profile, 'amv-downcode-status');
      var installPs1Path = profilePathJoin(status, 'amv-install.ps1');
      var launcherPath = profilePathJoin(status, 'amv-install-launch.ps1');
      var openerPath = profilePathJoin(status, 'amv-install-open.ps1');
      var progressPath = profilePathJoin(profile, 'amv-python', 'progress.json');
      var qProfile = shellQuote(profile, true);
      var qProgress = shellQuote(progressPath, true);

      var opener = [
        "$ErrorActionPreference = 'Stop'",
        '$progress = ' + qProgress,
        'function Write-AmvOpenError([string]$Message) {',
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
        '    $cmd = Get-Command powershell.exe -ErrorAction SilentlyContinue',
        '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
        '  }',
        '  if (-not $psExe) {',
        '    $cmd = Get-Command pwsh -ErrorAction SilentlyContinue',
        '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
        '  }',
        "  if (-not $psExe) { throw 'Không tìm thấy powershell.exe' }",
        "  $argLine = '-NoProfile -ExecutionPolicy Bypass -File \"' + $launcher + '\"'",
        '  Start-Process -FilePath $psExe -ArgumentList $argLine | Out-Null',
        '} catch {',
        '  Write-AmvOpenError $_.Exception.Message',
        '  exit 1',
        '}',
        ''
      ].join('\r\n');

      var launcher = [
        "$ErrorActionPreference = 'Stop'",
        '$dir = ' + qProfile,
        '$progress = ' + qProgress,
        "$log = Join-Path $PSScriptRoot 'amv-install.log'",
        'function Write-AmvLog([string]$Message) {',
        "  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + ' ' + $Message) -Encoding UTF8 -ErrorAction SilentlyContinue } catch { }",
        '}',
        'function Write-AmvError([string]$Message) {',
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
        '    $cmd = Get-Command powershell.exe -ErrorAction SilentlyContinue',
        '    if ($cmd) { $psExe = $cmd.Source; if (-not $psExe) { $psExe = $cmd.Path } }',
        '  }',
        '  if (-not $psExe) {',
        '    $cmd = Get-Command pwsh -ErrorAction SilentlyContinue',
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
        ''
      ].join('\r\n');

      return {
        files: [
          { path: openerPath, content: '\uFEFF' + opener },
          { path: launcherPath, content: '\uFEFF' + launcher }
        ],
        installScriptPath: installPs1Path,
        launcherPath: launcherPath,
        openerPath: openerPath,
        progressPath: progressPath,
        installUrl: INSTALL_PS1_URL
      };
    }
    function bundledPythonPath(profileDir) {
      var raw = String(profileDir || '');
      if (!raw) return '';
      var win = /^[A-Za-z]:[\\/]/.test(raw) || raw.indexOf('\\') >= 0;
      var sep = win ? '\\' : '/';
      return raw.replace(/[\\/]+$/, '') + sep + 'amv-python' + sep + 'python.exe';
    }
    function setupProgressPath(profileDir) {
      var raw = String(profileDir || '');
      if (!raw) return '';
      var win = /^[A-Za-z]:[\\/]/.test(raw) || raw.indexOf('\\') >= 0;
      var sep = win ? '\\' : '/';
      return raw.replace(/[\\/]+$/, '') + sep + 'amv-python' + sep + 'progress.json';
    }
    function needsWindowsPythonRepair(opts) {
      return !!(opts && opts.isWin) && !(opts && opts.embedOk);
    }
    function utf16LeBase64(str) {
      var s = String(str == null ? '' : str);
      var bin = '';
      for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        bin += String.fromCharCode(c & 0xff, (c >> 8) & 0xff);
      }
      if (typeof btoa === 'function') return btoa(bin);
      return '';
    }
    function buildWindowsEncodedOpenerCommand(openerPath) {
      var q = shellQuote(String(openerPath || ''), true);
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
        ''
      ].join('\r\n');
    }
    function buildManualUpdateLaunch(opts) {
      var isWin = !!(opts && opts.isWin);
      var profile = String((opts && opts.profileDir) || '');
      var status = String((opts && opts.statusDir) || '');
      if (!profile) return null;
      if (isWin) {
        var built = buildWindowsManualUpdateFiles({ profileDir: profile, statusDir: status });
        return {
          executable: 'powershell.exe',
          args: [
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-EncodedCommand',
            utf16LeBase64(buildWindowsEncodedOpenerCommand(built.openerPath))
          ],
          files: built.files,
          installScriptPath: built.installScriptPath,
          launcherPath: built.launcherPath,
          openerPath: built.openerPath,
          progressPath: built.progressPath,
          installUrl: built.installUrl
        };
      }
      var commandFile = (status || profile).replace(/\/+$/, '') + '/amv-update.command';
      var commandBody = [
        '#!/bin/bash',
        'export FOOBAR_DIR=' + shellQuote(profile, false),
        'curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash',
        'echo',
        'read -n 1 -s -r -p "Xong. Nhan phim bat ky de dong..."',
        ''
      ].join('\n');
      return {
        executable: '/usr/bin/open',
        args: ['-a', 'Terminal', commandFile],
        commandFile: commandFile,
        commandBody: commandBody
      };
    }

    function isWindows() {
      try {
        var pf = String(navigator.platform || '') + ' ' + String(navigator.userAgent || '');
        if (/Win/i.test(pf)) return true;
        var cls = (document.documentElement && document.documentElement.className) || '';
        return /(^|\s)platform-windows(\s|$)/.test(cls);
      } catch (e) { return false; }
    }
    function deriveFileTarget() {
      try {
        if (location.protocol !== 'file:') return '';
        var p = decodeURIComponent(location.pathname || '');
        if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
        if (isWindows()) p = p.replace(/\//g, '\\');
        return p;
      } catch (e) { return ''; }
    }
    function fallbackCandidates() {
      if (isWindows()) {
        return [
          '%profile%\\webview-ui\\AppleMusicVinyl\\index.html',
          '%profile%\\foo_ui_panels\\webview-ui\\AppleMusicVinyl\\index.html',
          '%profile%\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html',
          '%profile%\\foo_ui_panels\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html',
          '%profile%\\foo_ui_panels-skins\\AppleMusicCD\\webview-ui\\AppleMusicVinyl\\index.html'
        ];
      }
      return [
        '~/Library/foobar2000-v2/webview-ui/AppleMusicVinyl/index.html',
        '~/Library/foobar2000-v2/foo_ui_panels/webview-ui/AppleMusicVinyl/index.html',
        '~/Library/foobar2000-v2/AppleMusicCD/webview-ui/AppleMusicVinyl/index.html',
        '~/Library/foobar2000-v2/foo_ui_panels/AppleMusicCD/webview-ui/AppleMusicVinyl/index.html',
        '~/Library/foobar2000-v2/foo_ui_panels-skins/AppleMusicCD/webview-ui/AppleMusicVinyl/index.html'
      ];
    }
    function normalizePathKey(p) {
      return String(p || '').replace(/\\/g, '/').toLowerCase();
    }
    async function resolveTargets() {
      var ov = window.__AMV_OTA_TARGET_PATH;
      if (typeof ov === 'string' && ov) return [ov];
      var seen = {};
      var found = [];
      function addPath(p) {
        if (!p) return;
        var k = normalizePathKey(p);
        if (seen[k]) return;
        seen[k] = 1;
        found.push(p);
      }
      addPath(deriveFileTarget());
      var cands = fallbackCandidates();
      for (var i = 0; i < cands.length; i++) {
        var er = await callResult('file.exists', { path: cands[i] });
        if (er.ok && er.data && er.data.exists && er.data.isFile !== false) addPath(cands[i]);
      }
      return found;
    }
    function pendingPathFor(target) {
      var s = String(target || '');
      var i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
      if (i < 0) return PENDING_NAME;
      if (i === 0) return s.slice(0, 1) + PENDING_NAME;
      return s.slice(0, i) + '/' + PENDING_NAME;
    }

    async function readBinary(path) {
      var r = await callResult('file.read', { path: path, encoding: 'binary' });
      if (!r.ok || !r.data || typeof r.data.content !== 'string') return null;
      try {
        var b64 = String(r.data.content).replace(/\s+/g, '');
        return { b64: b64, bytes: b64ToBytes(b64) };
      } catch (e) { return null; }
    }
    async function removePending(path) {
      try { await callResult('file.delete', { path: path, moveToTrash: false }); } catch (e) {}
    }

    async function applyStagedToTarget(target, expectedSha) {
      var pending = pendingPathFor(target);
      var exp = String(expectedSha || '').toLowerCase();
      try {
        var sf = await readBinary(pending);
        if (!sf) return { ok: false, error: 'pending-missing' };
        if (!isValidHtmlBytes(sf.bytes)) { await removePending(pending); return { ok: false, error: 'pending-invalid' }; }
        var sHash = await sha256Hex(sf.bytes);
        if (exp && sHash !== exp) { await removePending(pending); return { ok: false, error: 'pending-sha' }; }
        var cur = await readBinary(target);
        if (cur) {
          var curHash = await sha256Hex(cur.bytes);
          if (curHash === sHash) { await removePending(pending); return { ok: true, applied: false, same: true, sha: sHash }; }
        }
        var bak = target + '.bak';
        var cp = await callResult('file.copy', { source: target, destination: bak, overwrite: true });
        if (!cp.ok) return { ok: false, error: 'backup' };
        var wr = await callResult('file.write', {
          path: target, content: 'base64:' + sf.b64, encoding: 'binary', atomic: true
        });
        if (!wr.ok) {
          await callResult('file.copy', { source: bak, destination: target, overwrite: true });
          await removePending(pending);
          return { ok: false, error: 'replace' };
        }
        var chk = await readBinary(target);
        var chkHash = chk ? await sha256Hex(chk.bytes) : '';
        if (!chk || chkHash !== sHash) {
          await callResult('file.copy', { source: bak, destination: target, overwrite: true });
          await removePending(pending);
          return { ok: false, error: 'verify-target' };
        }
        await removePending(pending);
        return { ok: true, applied: true, sha: sHash };
      } catch (e) {
        try { await removePending(pending); } catch (e2) {}
        return { ok: false, error: 'exception' };
      }
    }

    function ensurePill() {
      if (pillEl && pillEl.parentNode) return;
      pillEl = document.getElementById('amvOtaPill');
      if (!pillEl) {
        pillEl = document.createElement('div');
        pillEl.id = 'amvOtaPill';
        pillEl.setAttribute('role', 'status');
        pillEl.setAttribute('aria-live', 'polite');
        var dot = document.createElement('span');
        dot.className = 'otaDot';
        dot.setAttribute('aria-hidden', 'true');
        pillMsg = document.createElement('span');
        pillMsg.className = 'otaMsg';
        pillMsg.id = 'otaMsg';
        var reloadBtn = document.createElement('button');
        reloadBtn.type = 'button';
        reloadBtn.className = 'otaReload';
        reloadBtn.id = 'otaReload';
        reloadBtn.textContent = T('ota.reload');
        reloadBtn.addEventListener('click', function () {
          try {
            Promise.resolve(applyStagedForBanner()).catch(function () {}).then(function () {
              try { location.reload(); } catch (e) {}
            });
          } catch (e) {
            try { location.reload(); } catch (e2) {}
          }
        });
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'otaClose';
        closeBtn.id = 'otaDismiss';
        closeBtn.textContent = '\u00d7';
        closeBtn.setAttribute('aria-label', T('ota.close'));
        closeBtn.setAttribute('title', T('ota.close'));
        closeBtn.addEventListener('click', hideBanner);
        pillEl.appendChild(dot);
        pillEl.appendChild(pillMsg);
        pillEl.appendChild(reloadBtn);
        pillEl.appendChild(closeBtn);
        document.body.appendChild(pillEl);
      } else {
        pillMsg = pillEl.querySelector('.otaMsg');
      }
    }
    function showBanner(version) {
      try {
        ensurePill();
        bannerVersion = version ? String(version) : '';
        paintPillText();
        pillEl.classList.add('show');
        var h = pillEl.offsetHeight || 40;
        document.documentElement.style.setProperty('--ota-pad', Math.ceil(h + 10) + 'px');
        var app = document.getElementById('app');
        if (app) app.classList.add('ota-open');
        try { window.dispatchEvent(new Event('resize')); } catch (e) {}
        logQuiet('update staged', version);
      } catch (e) {}
    }
    function hideBanner() {
      try {
        if (pillEl) pillEl.classList.remove('show');
        var app = document.getElementById('app');
        if (app) app.classList.remove('ota-open');
        document.documentElement.style.removeProperty('--ota-pad');
        try { window.dispatchEvent(new Event('resize')); } catch (e) {}
      } catch (e) {}
    }

    function applyStagedForBanner() {
      if (applyBusy) return applyBusy;
      applyBusy = (async function () {
        try {
          var targets = (stagedTargets && stagedTargets.length) ? stagedTargets.slice() : await resolveTargets();
          var exp = stagedSha || st.stagedSha || '';
          var appliedPaths = [];
          for (var i = 0; i < targets.length; i++) {
            var r = await applyStagedToTarget(targets[i], exp);
            if (r.ok && r.applied) appliedPaths.push(targets[i]);
          }
          if (appliedPaths.length) {
            st.appliedStaged = true;
            st.appliedSha = exp;
            st.appliedTargets = appliedPaths;
            st.staged = false;
            st.stagedSha = '';
            st.stagedVersion = '';
            st.stagedTargets = [];
            st.state = 'applied';
            stagedTargets = [];
            stagedSha = '';
            stagedVersion = '';
            logQuiet('staged update applied', exp);
          }
          return appliedPaths.length > 0;
        } catch (e) {
          return false;
        } finally {
          applyBusy = null;
        }
      })();
      return applyBusy;
    }

    async function applyPendingAtStartup() {
      if (!otaEnabled()) return snapshot();
      var targets = await resolveTargets();
      if (!targets.length) return snapshot();
      var appliedPaths = [];
      var appliedSha = '';
      for (var i = 0; i < targets.length; i++) {
        var target = targets[i];
        var pending = pendingPathFor(target);
        var ex = await callResult('file.exists', { path: pending });
        if (!ex.ok || !ex.data || !ex.data.exists || ex.data.isFile === false) continue;
        var sf = await readBinary(pending);
        if (!sf || !isValidHtmlBytes(sf.bytes)) {
          await removePending(pending);
          continue;
        }
        var sh = await sha256Hex(sf.bytes);
        var cur = await readBinary(target);
        if (cur) {
          var ch = await sha256Hex(cur.bytes);
          if (ch === sh) {
            await removePending(pending);
            continue;
          }
        }
        st.state = 'applying';
        var r = await applyStagedToTarget(target, sh);
        if (r.ok && r.applied) {
          appliedPaths.push(target);
          appliedSha = sh;
        }
      }
      if (appliedPaths.length) {
        st.appliedStaged = true;
        st.appliedSha = appliedSha;
        st.appliedTargets = appliedPaths;
        st.staged = false;
        st.stagedSha = '';
        st.stagedVersion = '';
        st.stagedTargets = [];
        st.state = 'applied';
        logQuiet('applied staged update at startup', appliedSha);
      } else if (st.state === 'applying') {
        st.state = 'idle';
      }
      return snapshot();
    }

    async function runCheck(manual) {
      if (running) return running;
      if (!otaEnabled()) {
        st.state = 'disabled';
        st.running = false;
        return snapshot();
      }
      var now = Date.now();
      if (!manual && lastAutoCheckAt > 0 && (now - lastAutoCheckAt) < THROTTLE_RAPID_MS && (now - lastAutoCheckAt) >= 0) {
        st.state = 'throttled';
        st.running = false;
        return snapshot();
      }
      running = (async function () {
        try {
          st.state = 'checking';
          st.running = true;
          st.checkedAt = now;
          st.version = '';
          st.updated = false;
          st.error = '';
          st.targets = [];
          st.manifestUrl = manifestUrl();
          st.target = '';
          st.staged = false;
          st.stagedSha = '';
          st.stagedVersion = '';
          st.stagedTargets = [];

          var targets = await resolveTargets();
          st.targets = targets.map(function (p) { return { path: p, action: 'pending', sha256: '', error: '' }; });
          if (!targets.length) {
            st.state = 'no-target';
            logQuiet('no target');
            return snapshot();
          }
          st.target = targets[0];

          var manifest = await readManifest();
          if (!manifest) {
            st.state = 'error';
            st.error = 'manifest';
            logQuiet('manifest unavailable');
            return snapshot();
          }
          st.version = manifest.version;
          st.mode = manifest.mode;
          if (manifest.version && compareVersion(manifest.version, currentVersion()) > 0) {
            logQuiet('remote newer', manifest.version, 'local', currentVersion());
          }
          if (manifest.mode === 'manual' && manifest.version && compareVersion(manifest.version, currentVersion()) > 0) {
            st.state = 'manual';
            markCheckSucceeded();
            return snapshot();
          }

          var pending = [];
          for (var i = 0; i < st.targets.length; i++) {
            var tr = st.targets[i];
            var rf = await readBinary(tr.path);
            if (!rf) {
              tr.action = 'error';
              tr.error = 'read';
              continue;
            }
            var localHash = await sha256Hex(rf.bytes);
            tr.sha256 = localHash;
            if (localHash === manifest.sha256) {
              tr.action = 'up-to-date';
              await removePending(pendingPathFor(tr.path));
              continue;
            }
            // Same/older manifest version must never overwrite a locally built index.html
            // just because its hash differs from the published build.
            if (shouldSkipAutoStageForVersion(manifest.version, currentVersion())) {
              tr.action = 'up-to-date';
              await removePending(pendingPathFor(tr.path));
              logQuiet('skip same/older manifest', manifest.version, 'local', currentVersion());
              continue;
            }
            tr.action = 'outdated';
            pending.push(tr);
          }
          if (!pending.length) {
            st.state = 'up-to-date';
            markCheckSucceeded();
            return snapshot();
          }

          st.state = 'downloading';
          var dl = await httpGet(cacheBustUrl(manifest.url), true);
          if (!dl || typeof dl.body !== 'string' || !dl.body) {
            st.state = 'error';
            st.error = 'download';
            for (var pi = 0; pi < pending.length; pi++) { pending[pi].action = 'error'; pending[pi].error = 'download'; }
            logQuiet('download failed');
            return snapshot();
          }
          var dlB64 = String(dl.body).replace(/\s+/g, '');
          if (!dlB64) {
            st.state = 'error';
            st.error = 'download';
            for (var pj = 0; pj < pending.length; pj++) { pending[pj].action = 'error'; pending[pj].error = 'download'; }
            return snapshot();
          }

          var stagedAny = false;
          var failedAny = false;
          var newStagedTargets = [];
          for (var k = 0; k < pending.length; k++) {
            var t = pending[k];
            var pendingPath = pendingPathFor(t.path);
            try {
              await removePending(pendingPath);
              var wr = await callResult('file.write', {
                path: pendingPath, content: 'base64:' + dlB64, encoding: 'binary', atomic: true
              });
              if (!wr.ok) {
                t.action = 'error'; t.error = 'stage-write'; failedAny = true;
                await removePending(pendingPath);
                continue;
              }
              var stagedRead = await readBinary(pendingPath);
              if (!stagedRead || !isValidHtmlBytes(stagedRead.bytes)) {
                t.action = 'error'; t.error = 'stage-invalid'; failedAny = true;
                await removePending(pendingPath);
                continue;
              }
              var stagedHash = await sha256Hex(stagedRead.bytes);
              if (stagedHash !== manifest.sha256) {
                t.action = 'error'; t.error = 'stage-sha'; failedAny = true;
                await removePending(pendingPath);
                continue;
              }
              t.action = 'staged';
              t.sha256 = stagedHash;
              stagedAny = true;
              newStagedTargets.push(t.path);
            } catch (e) {
              t.action = 'error';
              t.error = 'exception';
              failedAny = true;
              await removePending(pendingPath);
            }
          }

          if (stagedAny) {
            stagedTargets = newStagedTargets;
            stagedSha = manifest.sha256;
            stagedVersion = manifest.version;
            st.staged = true;
            st.stagedSha = manifest.sha256;
            st.stagedVersion = manifest.version;
            st.stagedTargets = newStagedTargets.slice();
            st.updated = false;
            st.state = 'staged';
            markCheckSucceeded();
            showBanner(manifest.version);
          } else if (failedAny) {
            st.state = 'error';
            st.error = 'stage';
          } else {
            st.state = 'up-to-date';
            markCheckSucceeded();
          }
          return snapshot();
        } catch (e) {
          st.state = 'error';
          st.error = String((e && e.message) || e || 'error');
          logQuiet('check failed', st.error);
          return snapshot();
        } finally {
          st.running = false;
          running = null;
        }
      })();
      return running;
    }

    function checkNow() {
      try { return runCheck(true).catch(function () { return snapshot(); }); }
      catch (e) { return Promise.resolve(snapshot()); }
    }
    function statusFn() { return snapshot(); }
    ['currentVersion', 'state', 'running', 'checkedAt', 'version', 'updated', 'targets', 'error', 'manifestUrl', 'target',
      'staged', 'stagedSha', 'stagedVersion', 'stagedTargets', 'appliedStaged', 'appliedSha', 'appliedTargets'].forEach(function (k) {
      try { Object.defineProperty(statusFn, k, { enumerable: true, get: function () { return snapshot()[k]; } }); } catch (e) {}
    });
    var updateBusy = false;
    function setUpdateBusy(on) {
      var btn = document.getElementById('amvUpdateBtn');
      if (!btn) return;
      btn.disabled = !!on;
      btn.setAttribute('data-busy', on ? '1' : '0');
      btn.textContent = on ? T('ota.checking') : T('ota.update');
    }
    var lastManualFailure = '';
    async function getProfileAbsDir() {
      var r = await callResult('file.getInfo', { path: '%profile%' });
      return r.ok ? fileInfoAbsPath(r.data) : '';
    }
    async function resolveProfileDir() {
      var targets = await resolveTargets();
      var needAbs = false;
      for (var ti = 0; ti < targets.length; ti++) {
        if (/%profile%/i.test(targets[ti])) { needAbs = true; break; }
      }
      var profileAbs = '';
      if (needAbs || (isWindows() && !targets.length)) profileAbs = await getProfileAbsDir();
      var dir = pickProfileDirFromTargets(targets, profileAbs);
      if (!dir && isWindows()) {
        if (!profileAbs) profileAbs = await getProfileAbsDir();
        dir = profileAbs || '';
      }
      if (!dir) {
        lastManualFailure = 'profile=unresolved targets=' + targets.length + (targets[0] ? ' target=' + targets[0] : '');
      }
      return dir;
    }
    function diagTrunc(s, max) {
      var t = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim();
      var n = max > 0 ? max : 120;
      return t.length > n ? t.slice(0, n - 1) + '\u2026' : t;
    }
    function spawnFailureDetail(sr, launch) {
      var d = (sr && sr.data) || {};
      var parts = [];
      parts.push('spawn=' + (sr && sr.ok ? 'ok' : 'fail'));
      if (sr && sr.code) parts.push('code=' + diagTrunc(sr.code, 40));
      if (sr && sr.error) parts.push('err=' + diagTrunc(sr.error, 120));
      var exit = d.exitCode != null ? d.exitCode : (sr && sr.exitCode != null ? sr.exitCode : '-');
      parts.push('exit=' + exit);
      var out = d.stdout || d.output || d.message || d.text || (sr && (sr.stdout || sr.output)) || '';
      var errOut = d.stderr || (sr && sr.stderr) || '';
      parts.push('out=' + diagTrunc(out, 120));
      parts.push('stderr=' + diagTrunc(errOut, 120));
      if (launch && launch.launcherPath) parts.push('launcher=' + launch.launcherPath);
      return parts.join(' ');
    }
    var setupPollTimer = 0;
    function setupStepText(step, err) {
      if (step === 'download-python') return T('setup.download');
      if (step === 'extract-python') return T('setup.extract');
      if (step === 'python-ready') return T('setup.ready');
      if (step === 'copy-skin') return T('setup.skin');
      if (step === 'done') return T('setup.done');
      if (step === 'error') return (err ? (T('setup.error') + ': ' + err) : T('setup.error'));
      if (step === 'timeout') return T('setup.timeout');
      if (step === 'need-python') return T('setup.needPython');
      return T('setup.start');
    }
    function ensureSetupPill() {
      var el = document.getElementById('amvSetupPill');
      if (el) return el;
      el = document.createElement('div');
      el.id = 'amvSetupPill';
      var msg = document.createElement('span');
      msg.className = 'setupMsg';
      msg.id = 'amvSetupMsg';
      var reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'setupReload';
      reloadBtn.id = 'amvSetupReload';
      reloadBtn.textContent = T('ota.reload');
      reloadBtn.style.display = 'none';
      reloadBtn.addEventListener('click', function () { try { location.reload(); } catch (e) {} });
      el.appendChild(msg);
      el.appendChild(reloadBtn);
      document.body.appendChild(el);
      return el;
    }
    function showSetupBanner(step, err) {
      var el = ensureSetupPill();
      var msg = document.getElementById('amvSetupMsg');
      var reloadBtn = document.getElementById('amvSetupReload');
      if (msg) msg.textContent = setupStepText(step, err);
      el.classList.toggle('err', step === 'error' || step === 'timeout');
      el.classList.add('show');
      try {
        var app = document.getElementById('app');
        if (app) app.classList.add('ota-open');
      } catch (e) {}
      if (reloadBtn) {
        reloadBtn.textContent = T('ota.reload');
        reloadBtn.style.display = step === 'done' ? '' : 'none';
      }
    }
    function hideSetupBanner() {
      var el = document.getElementById('amvSetupPill');
      if (el) el.classList.remove('show');
    }
    async function readSetupProgress(profileDir) {
      var path = setupProgressPath(profileDir);
      if (!path) return null;
      var r = await callResult('file.read', { path: path });
      if (!r.ok || !r.data || typeof r.data.content !== 'string' || !r.data.content) return null;
      try { return JSON.parse(r.data.content); } catch (e) { return null; }
    }
    async function windowsEmbedOk(profileDir) {
      if (!isWindows() || !profileDir) return false;
      var exe = bundledPythonPath(profileDir);
      var fi = await callResult('file.getInfo', { path: exe });
      return !!(fi.ok && fi.data && fi.data.exists);
    }
    function stopSetupPoll() {
      if (setupPollTimer) {
        clearTimeout(setupPollTimer);
        setupPollTimer = 0;
      }
    }
    function pollSetupProgress(profileDir, startedAt) {
      stopSetupPoll();
      setupPollTimer = setTimeout(function () {
        readSetupProgress(profileDir).then(function (p) {
          if (p && p.step) showSetupBanner(String(p.step), p.error || '');
          if (p && (p.done || p.step === 'done' || p.step === 'error')) {
            stopSetupPoll();
            setUpdateBusy(false);
            updateBusy = false;
            return;
          }
          if (Date.now() - startedAt > 10 * 60 * 1000) {
            showSetupBanner('timeout');
            stopSetupPoll();
            setUpdateBusy(false);
            updateBusy = false;
            return;
          }
          pollSetupProgress(profileDir, startedAt);
        }).catch(function () {
          pollSetupProgress(profileDir, startedAt);
        });
      }, 500);
    }
    async function startManualRepair() {
      lastManualFailure = '';
      showSetupBanner('start');
      var ok = await openManualUpdater();
      if (!ok) {
        var detail = lastManualFailure ? (T('ota.manualFail') + ' [' + lastManualFailure + ']') : T('ota.manualFail');
        showSetupBanner('error', detail);
        return false;
      }
      var profileDir = await resolveProfileDir();
      if (isWindows()) pollSetupProgress(profileDir, Date.now());
      else {
        updateBusy = false;
        setUpdateBusy(false);
      }
      return true;
    }
    async function remindWindowsPythonIfMissing() {
      if (!isWindows()) return;
      var profileDir = await resolveProfileDir();
      if (!profileDir) return;
      var embedOk = await windowsEmbedOk(profileDir);
      if (needsWindowsPythonRepair({ isWin: true, embedOk: embedOk })) showSetupBanner('need-python');
    }
    async function openManualUpdater() {
      lastManualFailure = '';
      var profileDir = await resolveProfileDir();
      if (!profileDir) {
        if (!lastManualFailure) lastManualFailure = 'profile=unresolved';
        otaUserToast(T('ota.noProfile'), true);
        return false;
      }
      var isWin = isWindows();
      var statusDir = isWin ? profilePathJoin(profileDir, 'amv-downcode-status') : (profileDir + '/amv-downcode-status');
      try { await callResult('file.mkdir', { path: statusDir }); } catch (e) {}
      var launch = buildManualUpdateLaunch({ isWin: isWin, profileDir: profileDir, statusDir: statusDir });
      if (!launch) {
        lastManualFailure = 'launch=null';
        otaUserToast(T('ota.manualFail'), true);
        return false;
      }
      if (launch.files) {
        for (var fi = 0; fi < launch.files.length; fi++) {
          var f = launch.files[fi];
          var fw = await callResult('file.write', { path: f.path, content: f.content });
          if (!fw.ok) {
            lastManualFailure = 'write=' + f.path + ' code=' + diagTrunc(fw.code || '', 40) + ' err=' + diagTrunc(fw.error || '', 120);
            otaUserToast(T('ota.manualFail'), true);
            return false;
          }
        }
      }
      if (launch.commandFile) {
        var wr = await callResult('file.write', { path: launch.commandFile, content: launch.commandBody });
        if (!wr.ok) {
          lastManualFailure = 'write=' + launch.commandFile + ' code=' + diagTrunc(wr.code || '', 40) + ' err=' + diagTrunc(wr.error || '', 120);
          otaUserToast(T('ota.manualFail'), true);
          return false;
        }
        try {
          await callResult('shell.spawn', { executable: '/bin/chmod', args: ['+x', launch.commandFile], waitForExitMs: 3000 });
        } catch (e) {}
      }
      if (isWin && launch.progressPath) {
        try {
          await callResult('file.mkdir', { path: profilePathJoin(profileDir, 'amv-python') });
          await callResult('file.write', {
            path: launch.progressPath,
            content: '{"step":"start","done":false,"error":""}'
          });
        } catch (e) {}
      }
      var sr = await callResult('shell.spawn', {
        executable: launch.executable,
        args: launch.args,
        waitForExitMs: 8000
      });
      var launchExit = sr.ok && sr.data && sr.data.exitCode != null ? Number(sr.data.exitCode) : null;
      if (!sr.ok || (launchExit != null && launchExit !== 0)) {
        lastManualFailure = spawnFailureDetail(sr, launch);
        otaUserToast(T('ota.manualFail'), true);
        return false;
      }
      otaUserToast(T('ota.manualOpen'));
      return true;
    }
    async function runUserUpdate() {
      if (updateBusy) return snapshot();
      updateBusy = true;
      setUpdateBusy(true);
      try {
        otaUserToast(T('ota.checking'));
        var manifest = await readManifest();
        if (!manifest) {
          otaUserToast(T('ota.checkFail'), true);
          return snapshot();
        }
        var profileDir = await resolveProfileDir();
        var embedOk = await windowsEmbedOk(profileDir);
        var repair = needsWindowsPythonRepair({ isWin: isWindows(), embedOk: embedOk });
        var newer = !!(manifest.version && compareVersion(manifest.version, currentVersion()) > 0);
        if (!newer && !repair) {
          otaUserToast(T('ota.latest'));
          return snapshot();
        }
        if (manifest.mode === 'manual' || repair) {
          await startManualRepair();
          return snapshot();
        }
        otaUserToast(T('ota.applying'));
        var snap = await runCheck(true);
        if (snap.state === 'staged' || snap.staged) {
          await applyStagedForBanner();
          try { location.reload(); } catch (e) {}
        } else if (snap.state === 'up-to-date') {
          otaUserToast(T('ota.latest'));
        } else {
          otaUserToast(T('ota.checkFail'), true);
        }
        return snap;
      } catch (e) {
        otaUserToast(T('ota.checkFail'), true);
        return snapshot();
      } finally {
        if (!setupPollTimer) {
          updateBusy = false;
          setUpdateBusy(false);
        }
      }
    }
    window.__amvOta = { checkNow: checkNow, status: statusFn, runUserUpdate: runUserUpdate };

    try {
      var d = window.__AMV_OTA_STARTUP_DELAY_MS;
      var delay = (typeof d === 'number' && isFinite(d) && d >= 0) ? d : 4000;
      var ad = window.__AMV_OTA_APPLY_DELAY_MS;
      var applyDelay = (typeof ad === 'number' && isFinite(ad) && ad >= 0) ? ad : Math.min(1200, Math.max(0, Math.floor(delay / 2)));
      setTimeout(function () {
        try { applyPendingAtStartup().catch(function () {}); } catch (e) {}
      }, applyDelay);
      setTimeout(function () {
        try { runCheck(false).catch(function () {}); } catch (e) {}
        try { remindWindowsPythonIfMissing().catch(function () {}); } catch (e2) {}
      }, delay);
      try {
        setInterval(function () {
          if (document.hidden) return;
          try { runCheck(false).catch(function () {}); } catch (e2) {}
        }, PERIODIC_CHECK_MS);
      } catch (e3) {}
      try {
        setTimeout(function wireManualVersionCheck() {
          var updateBtn = document.getElementById('amvUpdateBtn');
          if (updateBtn) updateBtn.addEventListener('click', function () { runUserUpdate(); });
          var el = document.getElementById('amvVersion');
          if (!el) return;
          el.setAttribute('title', T('ota.updateTitle'));
          el.setAttribute('aria-hidden', 'false');
          el.addEventListener('click', function () { runUserUpdate(); });
        }, 0);
      } catch (e4) {}
    } catch (e) {}
  } catch (e) {}
})();
