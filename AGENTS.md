# Agent guide — FoobarReborn / AppleMusicVinyl

## Source of truth: `src/build.manifest.json`

The WebView skin is assembled into:

- `webview-ui/AppleMusicVinyl/index.html`
- `AppleMusicCD/webview-ui/AppleMusicVinyl/index.html`

Both outputs must be **byte-identical** to each other. Edit **`src/`** only, then build.

### Directory map (all `.js` / `.css` files are listed in the manifest)

```
src/
├── build.manifest.json
├── template-prefix.html, template-after-head-script.html,
│   template-after-style.html, template-suffix.html
├── shell/body.html, body-after-i18n.html
├── core/
│   store.version.js, head-art-mode.js, store.js, event-bus.js, bridge.js,
│   devtools-guard.js, i18n.view.js, tokens.css, base.css
├── components/
│   vinyl-disc/vinyl-disc.css
│   player-controls/player-controls.css, player-controls-layout.css, player-controls.view.js
│   mini-cd/mini-cd.css, mini-cd.view.js
│   marquee/marquee.css, marquee.view.js
└── features/
    app/preamble.view.js
    playlist/playlist.css, playlist.view.js, custom-playlists.view.js
    queue/user-queue.logic.js
    archive/archive.css, archive-gallery.css, archive.logic.js, archive-nav.view.js, archive-queue.logic.js
    downcode/downcode.css, downcode.logic.js
    buffer-cache/*.logic.js
    stream-proxy/stream-proxy.logic.js
    quality-upgrade/quality-upgrade.logic.js
    platform/platform.logic.js
    favorites/favorites.view.js
    sleep-timer/sleep-timer.view.js
    session/session.logic.js
    history/history-panel.css, history.view.js
    ota/ota.view.js
```

Pattern: **feature-sliced modules**, **logic vs view** filenames, **`src/core/event-bus.js`** (`window.__amvBus`).

## Workflow

1. Change `src/` (and `scripts/amv_stream_proxy.py` when proxy bytes change).
2. `node scripts/build-skin.mjs`
3. `node scripts/build-skin.mjs --check`
4. `node scripts/test-build-skin.mjs` (no `*.golden.*`, every `.js`/`.css` referenced, cmp, script syntax)
5. `node scripts/test-design-tokens.mjs` (tokens.css first; no hardcoded CSS colors or raw padding/margin/gap px outside the allowlist)
6. Feature tests: `test-ota.mjs`, `test-audio-fade.mjs`, `test-now-playing-repeat.mjs`, `test_stream_proxy_ui.mjs`, `test-windows-python-downcode.mjs`, `test-playlist-after-archive.mjs`, `test_stream_proxy_e2e.py`, `test-marquee.mjs`, `test-ui-smoke.mjs` (chạy `npm install` trước; cần Chrome)

## Design system

Tokens: `src/core/tokens.css`. Lookup: `docs/design-system/MASTER.md`. Rule: `.cursor/rules/foobar-design-system.mdc`.

- Reuse existing classes/components. Do not create a new one when one already fits.
- padding / margin / gap use space tokens. Do not round existing px.
- Library UI is flow grid/flex. Now Playing stage stays on `layout()`. Do not overlap blocks. Check 1280×800 and 900×700 after UI changes.

## OTA

Use `scripts/update-ota-manifest.sh` — updates `src/core/store.version.js`, rebuilds, then `version.json`. Do not hand-bump unless releasing.