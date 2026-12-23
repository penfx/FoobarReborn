# UI/UX đợt 1: smoke test, biến chung, chữ chạy

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Smoke test chạy được trong repo, có biến thiết kế chung, và tên bài không vừa chỗ thì chạy chữ.

**Architecture:** Skin được ghép từ `src/` theo `src/build.manifest.json`. Chữ chạy là một fragment độc lập, tự theo dõi các vùng chứa tên bài bằng `MutationObserver` và `ResizeObserver`, nên không phải sửa code vẽ danh sách.

**Tech Stack:** JavaScript thuần, CSS, Web Animations API, Node 22, `playwright-core` (chỉ cho test).

Spec: `docs/superpowers/specs/2026-12-24-amv-ui-ux-redesign-design.md`.

## Global Constraints

- Chỉ sửa `src/`; không sửa tay `index.html`. Hai bản build phải giống hệt nhau.
- Mọi file `.js` / `.css` trong `src/` phải có trong `src/build.manifest.json`.
- Chữ chạy: một dòng, dừng 2 giây, chạy tới cuối, dừng, quay lại đầu. Chuyển động bằng `transform`.
- Thanh phát và thẻ màn Đang phát luôn chạy khi tràn, rê chuột thì tạm dừng. Danh sách và hàng đợi chỉ chạy ở dòng đang phát, đang rê chuột hoặc đang focus.
- `prefers-reduced-motion`: không chạy; thanh phát và thẻ xuống dòng, dòng danh sách tối đa 2 dòng kèm tooltip.
- Không phát hành OTA, không push.
- Commit: tác giả và committer `Luyen Ninh <luyen.ninh@ubisen.net>`, chỉ một trailer `Co-authored-by: Luyen Ninh <luyen.ninh@ubisen.net>`. Repo đang cấu hình user khác, nên mỗi lệnh commit phải dùng đúng mẫu dưới và không chạy `git config`.

Mẫu commit (thay `<message>`):

```bash
export GIT_AUTHOR_NAME="Luyen Ninh" GIT_AUTHOR_EMAIL="luyen.ninh@ubisen.net"
export GIT_COMMITTER_NAME="Luyen Ninh" GIT_COMMITTER_EMAIL="luyen.ninh@ubisen.net"
git commit -m "<message>" --trailer "Co-authored-by: Luyen Ninh <luyen.ninh@ubisen.net>"
if git log -1 --format=%B | grep -qE 'cursoragent@cursor.com|Made[- ]with:? Cursor'; then
  git log -1 --format=%B | grep -vE 'cursoragent@cursor.com|Made[- ]with:? Cursor' | git commit --amend -F - --no-verify
fi
git log -1 --format='%an <%ae>%n%B'
```

## File Structure

| File | Việc |
|---|---|
| `package.json`, `package-lock.json` | Tạo. Dependency cho smoke test |
| `.gitignore` | Sửa. Bỏ qua `node_modules/` |
| `scripts/test-ui-smoke.mjs` | Sửa. Lỗi `addInitScript`, thêm phần chữ chạy |
| `src/core/base.css` | Sửa. Biến chung |
| `src/components/marquee/marquee.view.js` | Tạo. Logic đo và chạy chữ |
| `src/components/marquee/marquee.css` | Tạo. Kiểu chữ chạy và reduced motion |
| `scripts/test-marquee.mjs` | Tạo. Test thời gian chạy chữ |
| `src/build.manifest.json`, `AGENTS.md` | Sửa |

---

### Task 0: Nhánh làm việc

**Files:** `docs/superpowers/plans/2026-12-24-amv-ui-phase1-foundation-marquee.md`, `docs/superpowers/specs/2026-12-24-amv-ui-ux-redesign-design.md`

- [ ] **Step 1: Tạo nhánh và commit plan**

```bash
git switch -c feat/ui-phase-1
git add docs/superpowers
```

Commit theo mẫu với message `docs: add UI phase 1 plan`.

---

### Task 1: Smoke test chạy được trong repo

**Files:**
- Create: `package.json`, `package-lock.json`
- Modify: `.gitignore`, `scripts/test-ui-smoke.mjs` (dòng gọi `page.addInitScript`)

**Interfaces:**
- Produces: `node scripts/test-ui-smoke.mjs` in ra `RESULT: 81 passed, 0 failed`. Biến `NB76_SHOT_DIR` ghi ảnh chụp.

- [ ] **Step 1: Chạy test để thấy lỗi**

Run: `node scripts/test-ui-smoke.mjs`
Expected: `ERR_MODULE_NOT_FOUND ... playwright-core`

- [ ] **Step 2: Khai báo dependency**

`package.json`:

```json
{
  "name": "foobar-reborn-dev",
  "private": true,
  "devDependencies": {
    "playwright-core": "1.66.1"
  }
}
```

Thêm vào cuối `.gitignore`:

```
node_modules/
```

Run: `npm install`

- [ ] **Step 3: Chạy lại để thấy lỗi thứ hai**

Run: `node scripts/test-ui-smoke.mjs` (cần chạy ngoài sandbox vì mở Chrome)
Expected: `Error: Too many arguments ... addInitScript`

- [ ] **Step 4: Sửa lời gọi**

Thay

```js
    await page.addInitScript(mockInit, COVER_A, COVER_B);
```

bằng

```js
    await page.addInitScript(`(${mockInit})(${JSON.stringify(COVER_A)}, ${JSON.stringify(COVER_B)})`);
```

- [ ] **Step 5: Chạy test**

Run: `node scripts/test-ui-smoke.mjs`
Expected: `RESULT: 81 passed, 0 failed`

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json .gitignore scripts/test-ui-smoke.mjs
```

Message: `test: make UI smoke test runnable from the repo`

---

### Task 2: Biến thiết kế chung

**Files:**
- Modify: `src/core/base.css` (khối `:root` và `.glass`)
- Generated: hai file `index.html`

**Interfaces:**
- Produces: `--amv-space-1..5`, `--amv-radius-s|m|l`, `--amv-font-xs|s|m|l`, `--amv-glass-border`. Đợt 2 trở đi dùng các tên này.

- [ ] **Step 1: Thêm biến**

Trong `:root`, sau dòng `--accent-rgb: 250, 70, 95;`:

```css
    --amv-space-1: 4px;
    --amv-space-2: 8px;
    --amv-space-3: 12px;
    --amv-space-4: 16px;
    --amv-space-5: 24px;
    --amv-radius-s: 6px;
    --amv-radius-m: 10px;
    --amv-radius-l: 16px;
    --amv-font-xs: 11px;
    --amv-font-s: 12px;
    --amv-font-m: 13px;
    --amv-font-l: 15px;
    --amv-glass-border: rgba(255,255,255,.18);
```

Trong `.glass`, thay `border: 1px solid rgba(255,255,255,.18);` bằng:

```css
    border: 1px solid var(--amv-glass-border);
```

- [ ] **Step 2: Build và kiểm tra**

Run: `node scripts/build-skin.mjs && node scripts/test-build-skin.mjs && node scripts/test-ui-smoke.mjs`
Expected: `test-build-skin: ok` và `RESULT: 81 passed, 0 failed`

- [ ] **Step 3: Commit**

```bash
git add src/core/base.css webview-ui AppleMusicCD/webview-ui
```

Message: `refactor: add shared design tokens`

---

### Task 3: Chữ chạy cho tên bài

**Files:**
- Create: `src/components/marquee/marquee.view.js`, `src/components/marquee/marquee.css`, `scripts/test-marquee.mjs`
- Modify: `src/build.manifest.json`, `scripts/test-ui-smoke.mjs`, `AGENTS.md`
- Generated: hai file `index.html`

**Interfaces:**
- Consumes: các phần tử có sẵn `#libBarTitle`, `#title`, `#plListWrap`, `#favList`, `#iaTracks`, `#dcTracks`, `#npQueueList`; class dòng đang phát là `playing` ở mọi danh sách.
- Produces: `window.__amvMarquee.timing(overflowPx: number) -> { duration: number, keyframes: Keyframe[] }` và `window.__amvMarquee.watch(root: Element | null, titleSelector: string, rowSelector: string | null): void`. Đợt 3 đến 5 gọi `watch` nếu thêm vùng tên bài mới.

- [ ] **Step 1: Viết unit test**

`scripts/test-marquee.mjs`:

```js
#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../src/components/marquee/marquee.view.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(code, { window, document: { getElementById: () => null } });

// JSON round-trip: objects from the vm realm fail deepStrictEqual on prototype.
const actual = JSON.parse(JSON.stringify(window.__amvMarquee.timing(200)));

assert.equal(actual.duration, 9000, '2s pause + 200px at 40px/s + 2s pause');
assert.deepEqual(actual.keyframes.map((k) => k.offset), [0, 2000 / 9000, 7000 / 9000, 1]);
assert.deepEqual(
  actual.keyframes.map((k) => k.transform),
  ['translateX(0px)', 'translateX(0px)', 'translateX(-200px)', 'translateX(-200px)'],
);

console.log('test-marquee: ok');
```

- [ ] **Step 2: Thêm kiểm tra trên trình duyệt**

Trong `scripts/test-ui-smoke.mjs`, chèn ngay trước dòng `await ctx.close();`:

```js
    // SECTION 5: marquee titles
    const LONG = 'Lien Khuc Xuan Nay Con Khong Ve va Ngay Xuan Vui Cuoi Remastered Live 1962 '.repeat(3).trim();
    const barState = () => page.evaluate(() => {
      const el = document.getElementById('libBarTitle');
      const span = el.firstElementChild;
      return { run: el.classList.contains('mqRun'), anims: span ? span.getAnimations().length : 0, title: el.title, ws: getComputedStyle(el).whiteSpace };
    });
    await page.click('[data-lib-nav="lib-all"]');
    await page.evaluate((t) => { document.getElementById('title').textContent = t; }, LONG);
    await sleep(800);
    let mq = await barState();
    ok(mq.run && mq.anims === 1, 'marquee: long bar title scrolls', JSON.stringify(mq));
    ok(mq.title === LONG, 'marquee: long bar title has full tooltip', mq.title);

    const mutations = await page.evaluate(() => new Promise((resolve) => {
      let n = 0;
      const mo = new MutationObserver((list) => { n += list.length; });
      mo.observe(document.getElementById('libBarTitle'), { subtree: true, childList: true, attributes: true, characterData: true });
      setTimeout(() => { mo.disconnect(); resolve(n); }, 1200);
    }));
    ok(mutations === 0, 'marquee: settles without mutation loop', String(mutations));

    await page.evaluate(() => { document.getElementById('title').textContent = 'Short'; });
    await sleep(800);
    mq = await barState();
    ok(!mq.run && mq.anims === 0 && !mq.title, 'marquee: short title stays still', JSON.stringify(mq));

    const ROW = '#plList .plRow:not(.playing)';
    await page.mouse.move(0, 0);
    await page.evaluate(({ sel, text }) => { document.querySelector(sel + ' .tt').textContent = text; }, { sel: ROW, text: LONG });
    await sleep(300);
    const rowRun = () => page.evaluate((sel) => document.querySelector(sel + ' .tt').classList.contains('mqRun'), ROW);
    ok(!(await rowRun()), 'marquee: idle row does not scroll');
    await page.hover(ROW);
    await sleep(300);
    ok(await rowRun(), 'marquee: hovered row scrolls');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate((t) => { document.getElementById('title').textContent = t; }, LONG);
    await sleep(800);
    mq = await barState();
    ok(!mq.run && mq.anims === 0 && mq.ws === 'normal', 'marquee: reduced motion wraps instead of scrolling', JSON.stringify(mq));
    await page.emulateMedia({ reducedMotion: 'no-preference' });

```

- [ ] **Step 3: Chạy cả hai để thấy fail**

Run: `node scripts/test-marquee.mjs`
Expected: `ENOENT ... marquee.view.js`

Run: `node scripts/test-ui-smoke.mjs`
Expected: các dòng `FAIL marquee: ...`

- [ ] **Step 4: Viết component**

`src/components/marquee/marquee.view.js`:

```js
  // ---------- marquee: scroll song titles that do not fit ----------
  (function () {
    'use strict';
    const PAUSE_MS = 2000;
    const SPEED_PX_PER_S = 40;
    const ACTIVE_ROW = '.playing, :hover, :focus-within';
    const MOTION = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    function timing(overflowPx) {
      const scrollMs = Math.round((overflowPx / SPEED_PX_PER_S) * 1000);
      const duration = PAUSE_MS * 2 + scrollMs;
      const end = 'translateX(-' + overflowPx + 'px)';
      return {
        duration: duration,
        keyframes: [
          { transform: 'translateX(0px)', offset: 0 },
          { transform: 'translateX(0px)', offset: PAUSE_MS / duration },
          { transform: end, offset: (PAUSE_MS + scrollMs) / duration },
          { transform: end, offset: 1 },
        ],
      };
    }

    // Other code writes titles with textContent, which drops the span; wrap again.
    function wrap(el) {
      const first = el.firstChild;
      if (el.childNodes.length === 1 && first.nodeType === 1 && first.classList.contains('mqText')) return first;
      const span = document.createElement('span');
      span.className = 'mqText';
      while (el.firstChild) span.appendChild(el.firstChild);
      el.appendChild(span);
      return span;
    }

    // classList.remove records a mutation even when the class is absent, so guard it
    // or the MutationObserver below would loop forever.
    function stop(el) {
      if (el._mqAnim) { el._mqAnim.cancel(); el._mqAnim = null; }
      el._mqKey = '';
      if (el.classList.contains('mqRun')) el.classList.remove('mqRun');
    }

    function setTooltip(el, text) {
      if (text) {
        if (el.title !== text) el.title = text;
        el._mqTitled = true;
      } else if (el._mqTitled) {
        el.removeAttribute('title');
        el._mqTitled = false;
      }
    }

    function sync(el, rowSelector) {
      const span = wrap(el);
      const overflow = Math.ceil(span.offsetWidth - el.clientWidth);
      const text = span.textContent;
      setTooltip(el, overflow > 1 ? text : '');
      const row = rowSelector ? el.closest(rowSelector) : null;
      const isActive = !rowSelector || !!(row && row.matches(ACTIVE_ROW));
      if (overflow <= 1 || !isActive || (MOTION && MOTION.matches)) { stop(el); return; }
      const key = overflow + '|' + text;
      if (el._mqKey === key && el._mqSpan === span) return;
      stop(el);
      el._mqKey = key;
      el._mqSpan = span;
      el.classList.add('mqRun');
      const t = timing(overflow);
      el._mqAnim = span.animate(t.keyframes, { duration: t.duration, iterations: Infinity });
    }

    // rowSelector null: always scroll (pause on hover). Otherwise only the playing,
    // hovered or focused row scrolls.
    function watch(root, titleSelector, rowSelector) {
      if (!root) return;
      let queued = false;
      const run = () => {
        queued = false;
        for (const el of root.querySelectorAll(titleSelector)) sync(el, rowSelector);
      };
      const schedule = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(run);
      };
      new MutationObserver(schedule).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
      if (window.ResizeObserver) new ResizeObserver(schedule).observe(root);
      if (MOTION && MOTION.addEventListener) MOTION.addEventListener('change', schedule);
      if (rowSelector) {
        for (const name of ['pointerover', 'pointerout', 'focusin', 'focusout']) root.addEventListener(name, schedule);
      } else {
        const setPaused = (isPaused) => {
          for (const el of root.querySelectorAll(titleSelector)) {
            if (el._mqAnim) el._mqAnim[isPaused ? 'pause' : 'play']();
          }
        };
        root.addEventListener('pointerenter', () => setPaused(true));
        root.addEventListener('pointerleave', () => setPaused(false));
      }
      schedule();
    }

    window.__amvMarquee = { timing: timing, watch: watch };

    const byId = (id) => document.getElementById(id);
    const barTitle = byId('libBarTitle');
    const stageTitle = byId('title');
    watch(barTitle && barTitle.parentNode, '#libBarTitle', null);
    watch(stageTitle && stageTitle.parentNode, '#title', null);
    watch(byId('plListWrap'), '.tt', '.plRow');
    watch(byId('favList'), '.tt', '.favRow');
    watch(byId('iaTracks'), '.tt', '.iaTrk');
    watch(byId('dcTracks'), '.tt', '.iaTrk');
    watch(byId('npQueueList'), '.npQTt', '.npQRow');
  })();
```

`src/components/marquee/marquee.css`:

```css
  /* ---- marquee titles ---- */
  .mqRun { text-overflow: clip !important; }
  .mqRun > .mqText { display: inline-block; will-change: transform; }
  @media (prefers-reduced-motion: reduce) {
    #libBarTitle, #title { white-space: normal !important; overflow-wrap: anywhere; }
    .plRow .tt, .favRow .tt, .iaTrk .tt, .npQRow .npQTt {
      white-space: normal !important; display: -webkit-box; -webkit-box-orient: vertical;
      -webkit-line-clamp: 2; line-height: 1.25;
    }
  }
```

- [ ] **Step 5: Khai báo trong manifest**

Trong `src/build.manifest.json`:

- `css`: thêm `"src/components/marquee/marquee.css"` vào cuối mảng.
- `mainScript`: thêm `"src/components/marquee/marquee.view.js"` ngay sau `"src/features/library-shell/library-shell.view.js"`.

- [ ] **Step 6: Build và chạy test**

Run: `node scripts/build-skin.mjs && node scripts/build-skin.mjs --check && node scripts/test-build-skin.mjs && node scripts/test-marquee.mjs && node scripts/test-ui-smoke.mjs`
Expected: `test-build-skin: ok`, `test-marquee: ok`, `RESULT: 88 passed, 0 failed`

- [ ] **Step 7: Chạy các test hiện có**

Run (ngoài sandbox, vì có test mở Chrome):

```bash
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for f in scripts/test-ota.mjs scripts/test-audio-fade.mjs scripts/test-now-playing-repeat.mjs \
  scripts/test_stream_proxy_ui.mjs scripts/test-windows-python-downcode.mjs \
  scripts/test-playlist-after-archive.mjs scripts/test-i18n.mjs scripts/test-library-now-playing.mjs \
  scripts/test-sync-status.mjs; do
  env -u PLAYWRIGHT_BROWSERS_PATH node "$f" >/tmp/amv-test.log 2>&1 && echo "ok $f" || { tail -20 /tmp/amv-test.log; echo "FAILED $f"; }
done
python3 scripts/test_stream_proxy_e2e.py
```

Expected: không có dòng `FAILED`; `test-i18n.mjs` báo `159 passed, 0 failed`.

Hai test còn lại cần `puppeteer-core` và trỏ cứng tới `/usr/local/bin/google-chrome`, nên không chạy được trên máy này nếu không chỉnh môi trường. Khi chạy thử trên bản copy đã chỉnh: `test-playlist-dropdown-filter-sync.mjs` pass cả trước và sau thay đổi; `test-history-subtabs.mjs` fail cả trước và sau với `Node is covered by <button#plPickBtn>`. Không sửa trong đợt này, đợt 2 bỏ `#plPickBtn`.

- [ ] **Step 8: Ghi vào `AGENTS.md`**

Trong mục Workflow, thêm vào cuối dòng feature tests: `` `test-marquee.mjs`, `test-ui-smoke.mjs` (chạy `npm install` trước; cần Chrome) ``. Trong cây thư mục, thêm dòng `│ marquee/marquee.css, marquee.view.js` dưới `components/`.

- [ ] **Step 9: Commit**

```bash
git add src scripts/test-marquee.mjs scripts/test-ui-smoke.mjs AGENTS.md webview-ui AppleMusicCD/webview-ui
```

Message: `feat: scroll song titles that do not fit`

- [ ] **Step 10: Người dùng kiểm tra trên foobar2000 thật**

Chưa phát hành OTA. Cần xem: tên dài ở thanh phát, thẻ Đang phát, dòng đang phát trong danh sách; thử bật "giảm chuyển động"; thử trên Windows.
