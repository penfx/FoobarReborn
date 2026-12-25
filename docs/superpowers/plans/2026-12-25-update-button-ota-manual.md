# Update Button OTA / Manual Installer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nút **Cập nhật** ở góc dưới: bản `auto` cập nhật trong app; bản `manual` mở Terminal hoặc PowerShell với profile đã điền sẵn.

**Architecture:** Helper thuần trong `scripts/amv-ota-core.mjs` quyết định `mode`, suy ra profile, và dựng lệnh installer. `src/features/ota/ota.view.js` gắn nút, chạy OTA HTML khi `auto`, và spawn shell hiện cửa sổ khi `manual`. Manifest `version.json` thêm `mode`.

**Tech Stack:** JavaScript thuần trong skin foobar2000, Node test, `install.sh` / `install.ps1`.

Spec: `docs/superpowers/specs/2026-12-25-update-button-ota-manual-design.md`.

## Global Constraints

- Chỉ sửa `src/` cùng `version.json` / `scripts/update-ota-manifest.sh` khi cần. Không sửa tay `webview-ui/AppleMusicVinyl/index.html` hay `AppleMusicCD/webview-ui/AppleMusicVinyl/index.html`.
- Mọi file `.js` / `.css` trong `src/` phải có trong `src/build.manifest.json`.
- Hai bản build phải giống hệt nhau. Chạy `node scripts/build-skin.mjs`, `node scripts/build-skin.mjs --check`, `node scripts/test-build-skin.mjs`.
- Làm trên `origin/main` mới nhất trong worktree riêng. Cây local đang lệch remote và còn thay đổi design-system chưa commit.
- `mode` thiếu hoặc không hợp lệ: `"auto"`.
- Không bundle Python embed. Không phát hành OTA. Không push.
- Không commit trừ khi user yêu cầu.

## File Structure

| File | Việc |
|---|---|
| `scripts/amv-ota-core.mjs` | Thêm `normalizeUpdateMode`, `profileDirFromIndexPath`, `shellQuote`, `buildManualUpdateLaunch` |
| `scripts/test-ota.mjs` | Test mode, profile, lệnh macOS/Windows, manifest không có `mode` |
| `scripts/update-ota-manifest.sh` | Ghi `"mode": "auto"` mặc định; nhận `OTA_MODE=manual` |
| `version.json` | Thêm `"mode": "auto"` khi chạy script phát hành; không bump version trong task này |
| `src/features/ota/ota.view.js` | Đọc `mode`, nút Cập nhật, auto apply+reload, manual mở shell, OTA nền bỏ qua apply HTML khi manual |
| `src/shell/body.html` | Thêm `#amvUpdateBtn` trong `.libBarChrome` |
| `src/core/i18n.view.js` | Chuỗi VI/EN cho nút và toast |
| `src/features/history/history-panel.css` | Style nút cạnh version |
| `src/features/library-shell/library-shell.css` | Nút nằm trong chrome library/stage, không che player |

`src/features/ota/ota.view.js` hiện tự chứa helper path. Giữ bản copy trong file đó khớp với `scripts/amv-ota-core.mjs`, giống comment đầu `amv-ota-core.mjs`.

---

### Task 0: Worktree từ `origin/main`

**Files:** không sửa source trong checkout local bẩn.

- [ ] **Step 1: Fetch remote**

```bash
git fetch origin
git rev-parse origin/main
git status -sb
```

Expected: `origin/main` resolve được. Checkout hiện tại vẫn giữ thay đổi design-system.

- [ ] **Step 2: Tạo worktree**

```bash
git worktree add ../FoobarReborn-update-btn -b feat/update-button-ota origin/main
```

Expected: thư mục `../FoobarReborn-update-btn` ở `feat/update-button-ota`, sạch, dựa trên `origin/main`.

- [ ] **Step 3: Làm việc trong worktree**

Mọi bước sau chạy với `working_directory` = worktree đó. Copy spec/plan vào worktree nếu chưa có trên `origin/main`:

```bash
mkdir -p docs/superpowers/specs docs/superpowers/plans
cp /Users/utninh/Working/FoobarReborn/docs/superpowers/specs/2026-12-25-update-button-ota-manual-design.md docs/superpowers/specs/
cp /Users/utninh/Working/FoobarReborn/docs/superpowers/plans/2026-12-25-update-button-ota-manual.md docs/superpowers/plans/
```

---

### Task 1: Helper thuần + test đỏ

**Files:**
- Modify: `scripts/amv-ota-core.mjs`
- Modify: `scripts/test-ota.mjs`

**Interfaces:**
- Produces:
  - `normalizeUpdateMode(mode) -> 'auto' | 'manual'`
  - `profileDirFromIndexPath(indexPath) -> string`
  - `shellQuote(value, isWin) -> string`
  - `buildManualUpdateLaunch({ isWin, profileDir, statusDir }) -> { executable, args, commandFile? }`

- [ ] **Step 1: Viết test đỏ**

Thêm import vào `scripts/test-ota.mjs`:

```javascript
  normalizeUpdateMode,
  profileDirFromIndexPath,
  shellQuote,
  buildManualUpdateLaunch,
```

Thêm các hàm test:

```javascript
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

function testManualLaunchCommands() {
  const mac = buildManualUpdateLaunch({
    isWin: false,
    profileDir: "/Users/demo/Library/foobar2000-v2",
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
  assert.equal(shellQuote("D:\\fb dir", true), "'D:\\fb dir'");
}
```

Gọi chúng trong `run()` trước `console.log`.

- [ ] **Step 2: Chạy test để xác nhận đỏ**

```bash
node scripts/test-ota.mjs
```

Expected: FAIL vì export chưa tồn tại.

- [ ] **Step 3: Thêm helper vào `scripts/amv-ota-core.mjs`**

```javascript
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

export function buildManualUpdateLaunch({ isWin, profileDir, statusDir }) {
  const profile = String(profileDir || '');
  const status = String(statusDir || '');
  if (!profile) return null;
  if (isWin) {
    const qProfile = shellQuote(profile, true);
    const ps = [
      "$ErrorActionPreference='Stop'",
      '$dir=' + qProfile,
      "$env:FOOBAR_DIR=$dir",
      "$tmp=Join-Path $env:TEMP 'amv-install.ps1'",
      "Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.ps1' -OutFile $tmp",
      "& $tmp -FoobarDir $dir",
    ].join('; ');
    return {
      executable: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-Command',
        "Start-Process powershell.exe -ArgumentList '-NoExit','-NoProfile','-ExecutionPolicy','Bypass','-Command'," + shellQuote(ps, true),
      ],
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
```

- [ ] **Step 4: Chạy test để xác nhận xanh**

```bash
node scripts/test-ota.mjs
```

Expected: `test-ota: all passed`

---

### Task 2: Manifest `mode`

**Files:**
- Modify: `scripts/update-ota-manifest.sh`
- Modify: `scripts/test-ota.mjs`

**Interfaces:**
- Consumes: `normalizeUpdateMode`
- Produces: `version.json` luôn có `"mode": "auto"` trừ khi `OTA_MODE=manual`

- [ ] **Step 1: Test đỏ cho script phát hành**

Thêm vào `scripts/test-ota.mjs`:

```javascript
import { readFileSync as readFs } from 'node:fs';

function testManifestScriptWritesMode() {
  const sh = readFs(new URL('./update-ota-manifest.sh', import.meta.url), 'utf8');
  assert.match(sh, /"mode": "\$ESC_MODE"/);
  assert.match(sh, /OTA_MODE/);
}
```

Gọi trong `run()`.

- [ ] **Step 2: Chạy test đỏ**

```bash
node scripts/test-ota.mjs
```

Expected: FAIL vì `update-ota-manifest.sh` chưa ghi `mode`.

- [ ] **Step 3: Sửa `scripts/update-ota-manifest.sh`**

Sau `NOTES=${2:-OTA auto-update}` thêm:

```bash
MODE=${OTA_MODE:-auto}
case "$MODE" in
  manual|MANUAL) MODE=manual ;;
  *) MODE=auto ;;
esac
ESC_MODE=$(json_escape "$MODE")
```

Đặt `ESC_MODE` sau khi đã có `json_escape`. Trong heredoc JSON thêm dòng:

```json
  "mode": "$ESC_MODE"
```

sau `"notes"`.

Không chạy `scripts/update-ota-manifest.sh` trong task này vì lệnh đó bump version và rebuild.

- [ ] **Step 4: Chạy test xanh**

```bash
node scripts/test-ota.mjs
```

Expected: PASS

---

### Task 3: Nút UI + i18n + CSS

**Files:**
- Modify: `src/shell/body.html`
- Modify: `src/core/i18n.view.js`
- Modify: `src/features/history/history-panel.css`
- Modify: `src/features/library-shell/library-shell.css`

**Interfaces:**
- Produces: `#amvUpdateBtn` trong `.libBarChrome`, cạnh `#langSwitch` và `#amvVersion`

- [ ] **Step 1: Thêm nút vào `src/shell/body.html`**

Trong `.libBarChrome`, trước `#langSwitch`:

```html
    <button id="amvUpdateBtn" type="button" data-i18n="ota.update" data-i18n-title="ota.updateTitle">Cập nhật</button>
```

- [ ] **Step 2: Thêm chuỗi i18n**

VI, cạnh các key `ota.*`:

```javascript
      'ota.update': 'Cập nhật',
      'ota.updateTitle': 'Cập nhật AppleMusicCD',
      'ota.checking': 'Đang kiểm tra cập nhật...',
      'ota.latest': 'Đang ở bản mới nhất',
      'ota.checkFail': 'Không kiểm tra được cập nhật',
      'ota.applying': 'Đang cập nhật...',
      'ota.manualOpen': 'Mở Terminal/PowerShell để cập nhật',
      'ota.manualFail': 'Không mở được trình cập nhật',
      'ota.noProfile': 'Không xác định được thư mục foobar2000',
```

EN:

```javascript
      'ota.update': 'Update',
      'ota.updateTitle': 'Update AppleMusicCD',
      'ota.checking': 'Checking for updates...',
      'ota.latest': 'You are on the latest version',
      'ota.checkFail': 'Could not check for updates',
      'ota.applying': 'Updating...',
      'ota.manualOpen': 'Opening Terminal/PowerShell to update',
      'ota.manualFail': 'Could not open the updater',
      'ota.noProfile': 'Could not determine the foobar2000 profile folder',
```

- [ ] **Step 3: CSS nút**

Trong `src/features/history/history-panel.css`, trước `#amvVersion`:

```css
  #amvUpdateBtn {
    position: fixed; right: 92px; bottom: 4px; z-index: 36;
    height: 22px; padding: 0 9px; border-radius: 999px; cursor: pointer;
    font: inherit; font-size: 10px; font-weight: 700; letter-spacing: .02em;
    color: rgba(255,255,255,.82);
    background: rgba(255,255,255,.10);
    border: 1px solid rgba(255,255,255,.22);
  }
  #amvUpdateBtn:hover { background: rgba(255,255,255,.18); color: #fff; }
  #amvUpdateBtn:disabled { opacity: .55; cursor: default; }
  #amvUpdateBtn[data-busy="1"] { pointer-events: none; }
```

Chỉnh `#langSwitch` từ `right: 90px` sang `right: 158px` để không đè nút mới. Giữ `#amvVersion` ở `right: 10px`.

Trong `src/features/library-shell/library-shell.css`:

```css
  #app.amv-lib-mode .libBarChrome #amvUpdateBtn,
  #app.amv-lib-mode .libBarChrome #langSwitch,
  #app.amv-lib-mode .libBarChrome #amvVersion {
    position: static;
    right: auto;
    bottom: auto;
    left: auto;
    top: auto;
    transform: none;
    pointer-events: auto;
  }
```

Stage mode:

```css
  #app.amv-stage-mode .libBarChrome #amvUpdateBtn {
    position: fixed; right: 158px; bottom: 8px; z-index: 60;
  }
```

- [ ] **Step 4: Build để HTML nhận markup/CSS/i18n**

```bash
node scripts/build-skin.mjs
node scripts/build-skin.mjs --check
```

Expected: check pass. `webview-ui/AppleMusicVinyl/index.html` chứa `amvUpdateBtn`.

---

### Task 4: Luồng bấm nút trong `ota.view.js`

**Files:**
- Modify: `src/features/ota/ota.view.js`
- Modify: `scripts/test-ota.mjs`

**Interfaces:**
- Consumes: `normalizeUpdateMode`, `profileDirFromIndexPath`, `buildManualUpdateLaunch`
- Produces: `window.__amvOta.runUserUpdate()`, nút `#amvUpdateBtn` và `#amvVersion` cùng gọi hàm đó

- [ ] **Step 1: Test đỏ rằng HTML OTA chứa nhánh manual/auto**

```javascript
function testBuiltHtmlHasUpdateFlow() {
  const html = readFileSync(new URL('../webview-ui/AppleMusicVinyl/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="amvUpdateBtn"/);
  assert.match(html, /normalizeUpdateMode/);
  assert.match(html, /runUserUpdate/);
  assert.match(html, /mode: "manual"|mode === 'manual'|normalizeUpdateMode/);
}
```

Chạy `node scripts/test-ota.mjs`. Expected: FAIL vì HTML chưa có `runUserUpdate`.

- [ ] **Step 2: Copy helper vào `ota.view.js`**

Thêm các hàm cùng logic với Task 1: `normalizeUpdateMode`, `profileDirFromIndexPath`, `shellQuote`, `buildManualUpdateLaunch`. `readManifest()` trả thêm:

```javascript
        mode: normalizeUpdateMode(m.mode),
```

- [ ] **Step 3: Nền OTA bỏ qua HTML apply khi manual**

Trong `runCheck`, sau khi có `manifest`:

```javascript
          st.mode = manifest.mode;
          if (manifest.mode === 'manual' && manifest.version && compareVersion(manifest.version, currentVersion()) > 0) {
            st.state = 'manual';
            markCheckSucceeded();
            return snapshot();
          }
```

Không download HTML cho bản manual.

- [ ] **Step 4: `runUserUpdate`**

```javascript
    var updateBusy = false;
    function setUpdateBusy(on) {
      var btn = document.getElementById('amvUpdateBtn');
      if (!btn) return;
      btn.disabled = !!on;
      btn.setAttribute('data-busy', on ? '1' : '0');
      btn.textContent = on ? T('ota.checking') : T('ota.update');
    }
    async function resolveProfileDir() {
      var targets = await resolveTargets();
      for (var i = 0; i < targets.length; i++) {
        var dir = profileDirFromIndexPath(targets[i]);
        if (dir && dir.indexOf('%') < 0) return dir;
      }
      return '';
    }
    async function openManualUpdater() {
      var profileDir = await resolveProfileDir();
      if (!profileDir) {
        otaUserToast(T('ota.noProfile'), true);
        return false;
      }
      var isWin = isWindows();
      var statusDir = isWin ? (profileDir + '\\amv-downcode-status') : (profileDir + '/amv-downcode-status');
      try { await callResult('file.mkdir', { path: statusDir }); } catch (e) {}
      var launch = buildManualUpdateLaunch({ isWin: isWin, profileDir: profileDir, statusDir: statusDir });
      if (!launch) {
        otaUserToast(T('ota.manualFail'), true);
        return false;
      }
      if (launch.commandFile) {
        var wr = await callResult('file.write', { path: launch.commandFile, content: launch.commandBody });
        if (!wr.ok) {
          otaUserToast(T('ota.manualFail'), true);
          return false;
        }
      }
      var sr = await callResult('shell.spawn', {
        executable: launch.executable,
        args: launch.args,
        waitForExitMs: 8000,
      });
      if (!sr.ok) {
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
        if (!(manifest.version && compareVersion(manifest.version, currentVersion()) > 0)) {
          otaUserToast(T('ota.latest'));
          return snapshot();
        }
        if (manifest.mode === 'manual') {
          await openManualUpdater();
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
        updateBusy = false;
        setUpdateBusy(false);
      }
    }
```

Gắn click:

```javascript
          var updateBtn = document.getElementById('amvUpdateBtn');
          if (updateBtn) updateBtn.addEventListener('click', function () { runUserUpdate(); });
          var el = document.getElementById('amvVersion');
          if (el) {
            el.setAttribute('title', T('ota.updateTitle'));
            el.setAttribute('aria-hidden', 'false');
            el.addEventListener('click', function () { runUserUpdate(); });
          }
```

Xóa handler click version cũ chỉ toast "bấm Tải lại". Giữ banner OTA nền cho bản `auto` đã stage, vì spec cho phép OTA nền tải sẵn.

Export:

```javascript
    window.__amvOta = { checkNow: checkNow, status: statusFn, runUserUpdate: runUserUpdate };
```

`paintPillText` / `amv-lang-change` cập nhật lại chữ nút khi không busy.

- [ ] **Step 5: Build và test**

```bash
node scripts/build-skin.mjs
node scripts/test-ota.mjs
node scripts/build-skin.mjs --check
node scripts/test-build-skin.mjs
```

Expected: tất cả pass. HTML chứa `runUserUpdate` và `amvUpdateBtn`.

---

### Task 5: Xác minh cuối

**Files:** không thêm file mới.

- [ ] **Step 1: Chạy bộ test liên quan**

```bash
node scripts/test-ota.mjs
node scripts/build-skin.mjs --check
node scripts/test-build-skin.mjs
```

Expected: pass.

- [ ] **Step 2: Đối chiếu spec**

Xác nhận:

- Nút hiện ở góc dưới.
- Manifest không `mode` = auto.
- Auto không spawn Terminal/PowerShell.
- Manual không ghi đè `index.html` bằng OTA.
- Profile có khoảng trắng được quote.
- Không bump `AMV_VERSION`, không chạy `update-ota-manifest.sh`.

- [ ] **Step 3: Báo lại phần chưa kiểm trên máy thật**

Chưa mở Terminal/PowerShell trong foobar2000 thật. Cần user bấm nút trên macOS và Windows sau khi có bản HTML mới.

---

## Self-review

1. Spec coverage: nút, auto in-app, manual shell, `mode`, profile, i18n, test, không Python embed — đều có task.
2. Placeholder scan: không TBD/TODO.
3. Tên hàm thống nhất: `normalizeUpdateMode`, `profileDirFromIndexPath`, `buildManualUpdateLaunch`, `runUserUpdate`.
