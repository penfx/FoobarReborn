# AppleMusicVinyl design system Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Token hoá UI hiện tại, cập nhật agent rule, migrate CSS mà không đổi look hay layout.

**Architecture:** `src/core/tokens.css` đứng đầu manifest. CSS còn lại chỉ dùng `var(--amv-*)` và biến runtime. Flow grid/flex giữ nguyên; `layout()` không đụng. Test chặn hex/rgba và px trần trong padding/margin/gap.

**Tech Stack:** CSS custom properties, Node test script, skin build hiện có.

**Spec:** `docs/superpowers/specs/2026-12-25-amv-design-system-design.md`

## Global Constraints

- Chỉ sửa `src/` cộng docs, rule, test. Không sửa tay `index.html`.
- Token map 1:1, không làm tròn px hay alpha.
- Tái sử dụng component sẵn có; không tạo component mới.
- Không đổi grid/flex/`z-index`/`layout()`/breakpoint.
- Không OTA, không commit trừ khi được yêu cầu.

---

### Task 1: Test đỏ

**Files:** Create `scripts/test-design-tokens.mjs`

- [ ] Viết test: manifest có `src/core/tokens.css` trước `base.css`; CSS ngoài tokens/allowlist không còn hex/rgb/rgba literal; padding/margin/gap không còn px trần (trừ allowlist căn giữa).
- [ ] Chạy `node scripts/test-design-tokens.mjs` — phải FAIL.

### Task 2: tokens.css + base.css + manifest

**Files:** Create `src/core/tokens.css`; Modify `src/core/base.css`, `src/build.manifest.json`

- [ ] Đưa token primitive/semantic/component vào `tokens.css`, gồm runtime `--accent*`.
- [ ] `base.css` bỏ khối token, `.glass` và nền dùng `var(--amv-*)`.
- [ ] Manifest: `src/core/tokens.css` trước `src/core/base.css`.

### Task 3: Migrate CSS

**Files:** mọi `src/**/*.css` trừ allowlist màu đĩa

- [ ] Map màu, font-size, radius, padding/margin/gap sang token, giữ computed value.
- [ ] Không đổi selector layout, z-index, breakpoint.

### Task 4: Rule + docs

**Files:** Create `.cursor/rules/foobar-design-system.mdc`, `docs/design-system/MASTER.md`; Modify `AGENTS.md`, `.cursor/rules/foobar-architecture.mdc`

- [ ] Rule alwaysApply: token, reuse component, space token, flow/constraint, không đè UI.
- [ ] MASTER tra cứu token + component + layout.

### Task 5: Verify

- [ ] `node scripts/test-design-tokens.mjs` PASS
- [ ] `node scripts/build-skin.mjs && node scripts/build-skin.mjs --check && node scripts/test-build-skin.mjs`
- [ ] Smoke nếu Chrome sẵn; không thì kiểm tra layout built HTML.
