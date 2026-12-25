# AppleMusicVinyl design system

Token-only map of the current Liquid Glass UI. Computed look stays the same. Do not restyle, merge duplicate pills/rows, or add a CSS framework.

Source of tokens: `src/core/tokens.css` (manifest `css` first, then `src/core/base.css`).

## Runtime

Album art rewrites `--accent`, `--accent2`, `--accent-rgb`. Keep those names.

Also runtime: `--c1` `--c2` `--c3`, `--bgc1` `--bgc2` `--bgc3`, `--buf-pct`, `--amv-sheet-dur`, `--amv-sheet-ease`, `--np-queue-w`, `--ota-pad`, `--accent2-rgb`, `--pl-dl-pct`.

Aliases: `--amv-accent`, `--amv-accent-2`, `--amv-accent-rgb`.

## Token layers

1. Primitive: canvas, type, space, radius, white/black/accent alpha, status hex, leftover rgba.
2. Semantic: `--amv-bg`, `--amv-fg`, `--amv-fg-muted`, `--amv-fill`, `--amv-border`, `--amv-glass-border`, `--amv-glass-bg`, `--amv-danger`, `--amv-ok`.
3. Component: `--amv-pill-radius`, `--amv-search-radius`, `--amv-row-radius`.

Alpha suffix is the original digit string: `.55` → `--amv-white-a55`, `.5` → `--amv-white-a5`, `.50` → `--amv-white-a50`, `0.78` → `--amv-accent-a078`.

### Space

| Token | Value |
|---|---|
| `--amv-space-0` | 0 |
| `--amv-space-05` | 2px |
| `--amv-space-1` | 4px |
| `--amv-space-15` | 6px |
| `--amv-space-2` | 8px |
| `--amv-space-25` | 10px |
| `--amv-space-3` | 12px |
| `--amv-space-35` | 14px |
| `--amv-space-4` | 16px |
| `--amv-space-5` | 24px |
| `--amv-space-px-<n>` | exact leftover px (`1/3/5/7/9/11/.../72`) |

Semantic aliases, use only when the current value matches:

| Token | Points to | Use |
|---|---|---|
| `--amv-inset-shell` | 12px | `#libShell` / `#npShell` inset |
| `--amv-gap-shell` | 10px | shell grid gap |
| `--amv-inset-panel` | 12px | panel/nav padding when already 12px |
| `--amv-gap-row` | 8px | control/title row gap when already 8px |
| `--amv-gap-tight` | 6px | tight gap when already 6px |

`#libShell` bottom padding stays 10px (`--amv-space-25`).

### Type / radius

Keep `--amv-font-xs|s|m|l` = 11/12/13/15. Other CSS sizes stay exact (`8`, `8.5`, `9`, `9.5`, `10`, `10.5`, `11.5`, `12.5`, `14`, `16`, `17`, `18`, `19`, `22`, `26`). `--amv-font-display-fallback` is 120px for the empty disc glyph.

Keep `--amv-radius-s|m|l` = 6/10/16. Pill `999px`, circle `50%`. Other radii use `--amv-radius-px-<n>`.

## Reuse

| Existing | Use |
|---|---|
| `.glass` | Glass surface |
| marquee component | Overflow titles |
| song-row helpers | Cover, format, download state |
| `.plRow` `.favRow` `.iaTrk` `.npQRow` `.histRow` `.iaRes` | Song rows |
| `.ctl` | Transport |
| `.rowAct` | Row actions |
| `.srcPill` `.iaChip` `.histPill` | Filter pills |
| `.iaFmt` | Format / buffer label |
| vinyl-disc / mini-cd | Discs |
| `.libPillBtn` `.iaBtn` `.cardAct` | Pill buttons |
| `#sideTabs .seg` `.panelSubTabs .subSeg` `#artModeSwitch` | Segments |
| existing search ids | Search fields |
| `#rowCtxMenu` `#addPlPicker` `#sleepPop` `#amvToast` `#iaGallery` `#outDevMenu` | Overlays |

Do not add a new component folder when one of these already fits.

## Layout

**Flow:** `#libShell` grid `nav | main` / `nav | player`. Lists, sidebar, player bar, queue use grid/flex. Gap/padding/margin come from space tokens.

**Constraint:** Now Playing stage positions come from `layout()` in `preamble.view.js`. Tokens may change color/radius/inner spacing only.

Invariants:

- `html, body, #app` height 100%, overflow hidden.
- Player bar stays on the bottom grid row.
- `#npShell` is `position: fixed; inset: 0`. Below 960px the queue overlays; it must not push the stage off-screen.
- Flow children that truncate text use `min-width: 0; min-height: 0`.
- Existing `z-index` and breakpoints `960/959/720` stay.

Check 1280×800 and 900×700: no overflow, no overlap, toast/lang/version/OTA must not cover transport.

## Allowlist

Hardcoded paint may remain in vinyl-disc, mini-cd, and disc-drawing selectors in `player-controls.css`. Lyric masks may keep `#000`. Everything else in `src/**/*.css` uses tokens.

Test: `node scripts/test-design-tokens.mjs`.
