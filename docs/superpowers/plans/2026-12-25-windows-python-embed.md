# Windows Python Embed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Windows installer đặt Python embed vào profile, skin ưu tiên runtime đó, nút Cập nhật mở installer khi thiếu embed, banner hiện tiến trình.

**Architecture:** `install.ps1` tải zip python.org, kiểm SHA-256, giải nén vào `<profile>\amv-python\`, ghi `progress.json`. `platform.logic.js` thử embed trước. `ota.view.js` mở installer khi `manual` hoặc Windows thiếu embed, poll `progress.json`, vẽ `#amvSetupPill`.

**Tech Stack:** PowerShell 5.1, skin JS/HTML, `version.json` `mode=manual`.

## Global Constraints

- Python `3.14.11` embed amd64. URL `https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip`. SHA-256 `52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964`.
- Thư mục `<profile>\amv-python\`. File tiến trình `<profile>\amv-python\progress.json`.
- macOS giữ `/usr/bin/python3`. Không commit zip Python.
- Sửa `src/` rồi `node scripts/build-skin.mjs`. Hai `index.html` phải giống nhau.
- Spec: `docs/superpowers/specs/2026-12-25-windows-python-embed-design.md`.

---

### Task 1: Helper embed path + failing tests

**Files:**
- Modify: `scripts/amv-ota-core.mjs`
- Modify: `scripts/test-ota.mjs`
- Modify: `scripts/test-windows-python-downcode.mjs`

**Interfaces:**
- Produces: `bundledPythonPath(profileDir) -> string`, `setupProgressPath(profileDir) -> string`, `needsWindowsPythonRepair({ isWin, embedOk }) -> boolean`

- [ ] **Step 1: Add failing tests and helpers after they fail**

`bundledPythonPath('C:\\fb')` = `C:\\fb\\amv-python\\python.exe`
`setupProgressPath('/Users/demo/fb')` = `/Users/demo/fb/amv-python/progress.json`
`needsWindowsPythonRepair({ isWin: true, embedOk: false })` = true
`needsWindowsPythonRepair({ isWin: false, embedOk: false })` = false

- [ ] **Step 2: Run `node scripts/test-ota.mjs` then implement helpers until pass**

---

### Task 2: install.ps1 downloads embed and writes progress

**Files:**
- Modify: `install.ps1`
- Modify: `scripts/test-ota.mjs`

- [ ] **Step 1: Test `install.ps1` contains URL, SHA-256, `amv-python`, `progress.json`**
- [ ] **Step 2: Implement `Install-AmvPython` and progress writes around skin copy**

---

### Task 3: Resolver prefers embed

**Files:**
- Modify: `src/features/platform/platform.logic.js`
- Modify: `src/core/i18n.view.js`
- Modify: `scripts/test-windows-python-downcode.mjs`

- [ ] **Step 1: Test platform source contains `amv-python` and prefers it before `py`**
- [ ] **Step 2: Probe `<profile>\amv-python\python.exe` first in `amvResolvePython3`**

---

### Task 4: Update button repair + progress banner

**Files:**
- Modify: `src/features/ota/ota.view.js`
- Modify: `src/core/i18n.view.js`
- Modify: `src/features/history/history-panel.css`
- Modify: `scripts/test-ota.mjs`

- [ ] **Step 1: Built HTML must contain `amvSetupPill`, `progress.json`, `needsWindowsPythonRepair`**
- [ ] **Step 2: Implement banner poll, missing-embed repair, i18n, CSS**
- [ ] **Step 3: `node scripts/build-skin.mjs` and related tests**

---

### Task 5: Manual OTA release

- [ ] Verify tests
- [ ] Commit feature
- [ ] `OTA_MODE=manual scripts/update-ota-manifest.sh`
- [ ] Commit bump and push `origin/main` only after tests pass

Do not bump until Tasks 1-4 pass.
