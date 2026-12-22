// AppleMusicCD — Stage panel (JS Panel hosted by Panels UI).
// Draws: CD disc with the album art as its round label, rotating gloss while playing,
// title / artist / album, format + bitrate + sample rate + bit depth badges, two analog VU meters.

const RGB = (r, g, b) => (0xff000000 | (r << 16) | (g << 8) | b) >>> 0;
const RGBA = (a, r, g, b) => (((a & 0xff) << 24) | (r << 16) | (g << 8) | b) >>> 0;
const DT_LEFT = 0x0, DT_CENTER = 0x1, DT_RIGHT = 0x2, DT_VCENTER = 0x4, DT_SINGLELINE = 0x20,
      DT_END_ELLIPSIS = 0x8000;
const C = DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS;
const L = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS;

const col = {
    bg: RGB(22, 22, 24),
    text: RGB(245, 245, 247),
    secondary: RGB(170, 170, 178),
    dim: RGB(120, 120, 128),
    accent: RGB(250, 45, 72),
    accentSoft: RGB(250, 70, 95),
    badge: RGB(38, 38, 42),
    badgeLine: RGB(62, 62, 68),
    vuFace: RGB(236, 226, 200),
    vuFaceEdge: RGB(60, 56, 50),
    vuInk: RGB(40, 36, 30),
    vuRed: RGB(200, 40, 40),
    needle: RGB(25, 22, 20),
};

const fonts = {
    title: gdi.Font('Segoe UI', 22, 1),
    artist: gdi.Font('Segoe UI', 15, 0),
    album: gdi.Font('Segoe UI', 13, 0),
    badge: gdi.Font('Segoe UI', 12, 1),
    badgeBig: gdi.Font('Segoe UI', 16, 1),
    small: gdi.Font('Segoe UI', 10, 0),
    vu: gdi.Font('Segoe UI', 9, 0),
    vuTitle: gdi.Font('Segoe UI', 10, 1),
    state: gdi.Font('Segoe UI', 11, 1),
};

const tf = {
    title: fb.TitleFormat('%title%'),
    artist: fb.TitleFormat('[%artist%]'),
    album: fb.TitleFormat('[%album%][ (%date%)]'),
    codec: fb.TitleFormat('[%codec%]'),
    bitrate: fb.TitleFormat('[%bitrate%]'),
    samplerate: fb.TitleFormat('[%samplerate%]'),
    bits: fb.TitleFormat('[%bitspersample%]'),
    path: fb.TitleFormat('[%path%]'),
};

function load(p) { try { return gdi.Image(p); } catch (e) { return null; } }
const imgBase = load('../images/cd_base.png');
const imgOverlay = load('../images/cd_overlay.png');
const imgShadow = load('../images/cd_shadow.png');
const imgMask = load('../images/mask_circle.png');
const imgFallback = load('../images/fallback_label.png');

// Disc geometry as fractions of the cd_base.png image (see make_assets.py).
const LABEL_D = 0.355 * 0.996;

let cover = null;          // raw album art bitmap
let coverFor = '';
const labelCache = {};     // size -> circular label bitmap
let fallbackCache = {};

function request_cover() {
    const h = fb.IsPlaying ? fb.GetNowPlaying() : null;
    cover = null;
    labelCacheClear();
    coverFor = h ? tf.path.Eval() : '';
    if (h) utils.GetAlbumArtAsync(window.ID, h, 0);
    window.Repaint();
}
function labelCacheClear() { for (const k in labelCache) delete labelCache[k]; }

function on_get_album_art_done(handle, artId, image) {
    cover = image && image.Width > 0 ? image : null;
    labelCacheClear();
    window.Repaint();
}

function round_label(src, size) {
    const side = Math.min(src.Width, src.Height);
    const sx = Math.floor((src.Width - side) / 2), sy = Math.floor((src.Height - side) / 2);
    const sq = src.Clone(sx, sy, side, side).Resize(size, size);
    if (imgMask) sq.ApplyMask(imgMask.Resize(size, size));
    return sq;
}

function label_for(size) {
    if (size < 4) return null;
    if (cover) {
        if (!labelCache[size]) labelCache[size] = round_label(cover, size);
        return labelCache[size];
    }
    if (imgFallback) {
        if (!fallbackCache[size]) fallbackCache[size] = round_label(imgFallback, size);
        return fallbackCache[size];
    }
    return null;
}

// ---- rotation (gloss) ------------------------------------------------------------------------
// Neither Panels UI nor JS Panel can rotate an image by an arbitrary angle (only 90° steps via
// RotateFlip). So the album-art label stays upright, and the light reflections on the disc's data
// area are drawn as vector wedges at the current angle: they sweep smoothly around the disc while
// playing (easing in on play, slowing to a stop on pause), which reads as the disc spinning.
let angle = 0;          // degrees
let lastTick = Date.now();
let spinSpeed = 0;      // deg/s
function tick() {
    const now = Date.now();
    const dt = Math.min(0.2, (now - lastTick) / 1000);
    lastTick = now;
    const want = fb.IsPlaying && !fb.IsPaused ? 72 : 0;   // 72 deg/s
    spinSpeed += (want - spinSpeed) * Math.min(1, dt * 2.2);
    if (spinSpeed < 0.2 && want === 0) spinSpeed = 0;
    angle = (angle + spinSpeed * dt) % 360;
    update_vu(dt);
    window.Repaint();
}

function draw_gloss(gr, cx, cy, D) {
    const rIn = D * 0.20, rOut = D * 0.478;
    const width = Math.max(2, D * 0.011);
    const bands = [
        [0, RGBA(70, 255, 255, 255)],
        [150, RGBA(50, 190, 215, 255)],
        [182, RGBA(60, 255, 255, 255)],
        [332, RGBA(50, 190, 215, 255)],
    ];
    for (const [off, colour] of bands) {
        const a = (angle + off) * Math.PI / 180;
        for (let k = -5; k <= 5; ++k) {
            const aa = a + k * 0.018;
            const fade = 1 - Math.abs(k) / 6;
            const c = (((Math.round(((colour >>> 24) & 0xff) * fade)) << 24) | (colour & 0xffffff)) >>> 0;
            gr.DrawLine(cx + Math.cos(aa) * rIn, cy + Math.sin(aa) * rIn,
                        cx + Math.cos(aa) * rOut, cy + Math.sin(aa) * rOut, width, c);
        }
    }
}

// ---- VU ----------------------------------------------------------------------------------------
const VU_REF = -10;   // dBFS that reads 0 VU (calibrated for modern CD/FLAC mastering)
let vuL = -60, vuR = -60, vuPeakL = false, vuPeakR = false, vuMoving = false;
let audioWizard = null;
try {
    audioWizard = new ActiveXObject('AudioWizard');
    audioWizard.StartPeakmeterMonitoring(33, 50);
} catch (e) {
    audioWizard = null;
}
function read_levels() {
    if (!audioWizard) return [-100, -100, -100, -100];
    try {
        const l = Number(audioWizard.LeftRMS);
        const r = Number(audioWizard.RightRMS);
        const pl = Number(audioWizard.LeftSamplePeak);
        const pr = Number(audioWizard.RightSamplePeak);
        return [
            Number.isFinite(l) ? l : -100,
            Number.isFinite(r) ? r : -100,
            Number.isFinite(pl) ? pl : -100,
            Number.isFinite(pr) ? pr : -100,
        ];
    } catch (e) {
        return [-100, -100, -100, -100];
    }
}
function update_vu(dt) {
    let tl = -60, tr = -60;
    if (fb.IsPlaying && !fb.IsPaused) {
        const [l, r, pl, pr] = read_levels();
        tl = Math.max(-60, l - VU_REF);
        tr = Math.max(-60, r - VU_REF);
        vuPeakL = pl > -1; vuPeakR = pr > -1;
    } else { vuPeakL = vuPeakR = false; }
    // VU ballistics: ~300 ms to settle
    const k = Math.min(1, dt / 0.12);
    const nl = vuL + (tl - vuL) * k, nr = vuR + (tr - vuR) * k;
    vuMoving = Math.abs(nl - vuL) > 0.02 || Math.abs(nr - vuR) > 0.02;
    vuL = nl; vuR = nr;
}

// scale marks: [VU, label]
const VU_MARKS = [[-20, '20'], [-10, '10'], [-7, '7'], [-5, '5'], [-3, '3'], [-2, '2'], [-1, '1'], [0, '0'], [1, '1'], [2, '2'], [3, '3']];
function vu_angle(v) {
    // map -20..+3 VU to -50°..+50° from vertical, with the lower part compressed like real VU scales
    const x = Math.max(-24, Math.min(3.3, v));
    const t = (Math.pow(10, x / 20) - Math.pow(10, -24 / 20)) / (Math.pow(10, 3.3 / 20) - Math.pow(10, -24 / 20));
    return (-50 + 100 * Math.max(0, Math.min(1, t))) * Math.PI / 180;
}

function draw_vu(gr, x, y, w, h, value, label, peak) {
    gr.FillRoundRect(x, y, w, h, 8, 8, col.vuFace);
    gr.DrawRoundRect(x, y, w, h, 8, 8, 1, col.vuFaceEdge);
    const px = x + w / 2, py = y + h * 0.92;
    const rad = Math.min(w * 0.46, h * 0.78);
    // arc scale
    const steps = 60;
    for (let i = 0; i < steps; ++i) {
        const v0 = -24 + (27.3) * i / steps;
        const a0 = vu_angle(v0) - Math.PI / 2, a1 = vu_angle(-24 + 27.3 * (i + 1) / steps) - Math.PI / 2;
        const c = v0 >= 0 ? col.vuRed : col.vuInk;
        gr.DrawLine(px + Math.cos(a0) * rad, py + Math.sin(a0) * rad, px + Math.cos(a1) * rad, py + Math.sin(a1) * rad, 2, c);
    }
    for (const [v, t] of VU_MARKS) {
        const a = vu_angle(v) - Math.PI / 2;
        const c = v >= 0 ? col.vuRed : col.vuInk;
        gr.DrawLine(px + Math.cos(a) * rad, py + Math.sin(a) * rad, px + Math.cos(a) * (rad - 7), py + Math.sin(a) * (rad - 7), v === 0 ? 2 : 1, c);
        const tx = px + Math.cos(a) * (rad - 18), ty = py + Math.sin(a) * (rad - 18);
        gr.GdiDrawText(t, fonts.vu, c, tx - 12, ty - 7, 24, 14, C);
    }
    gr.GdiDrawText('VU', fonts.vuTitle, col.vuInk, x, y + h * 0.50, w, 14, C);
    gr.GdiDrawText(label, fonts.vuTitle, col.vuInk, x + 8, y + h - 20, 30, 14, L);
    // peak LED
    gr.FillEllipse(x + w - 16, y + h - 14, 4, 4, peak ? RGB(255, 40, 40) : RGB(120, 90, 80));
    // needle
    const a = vu_angle(value) - Math.PI / 2;
    gr.DrawLine(px + 1, py + 2, px + Math.cos(a) * (rad + 2) + 1, py + Math.sin(a) * (rad + 2) + 2, 2, RGBA(60, 0, 0, 0));
    gr.DrawLine(px, py, px + Math.cos(a) * (rad + 2), py + Math.sin(a) * (rad + 2), 2, col.needle);
    gr.FillEllipse(px, py, 6, 6, RGB(30, 28, 26));
}

// ---- helpers -----------------------------------------------------------------------------------
function fmt_khz(hz) {
    const n = parseInt(hz, 10);
    if (!n) return '';
    const k = n / 1000;
    return (Math.round(k * 10) / 10) + ' kHz';
}
function badge(gr, text, x, y, h, font, fg, big) {
    if (!text) return x;
    gr.SetTextRenderingHint(4);
    const w = Math.ceil(gr.CalcTextWidth(text, font)) + 22;
    gr.FillRoundRect(x, y, w, h, h / 2, h / 2, col.badge);
    gr.DrawRoundRect(x, y, w, h, h / 2, h / 2, 1, col.badgeLine);
    gr.GdiDrawText(text, font, fg, x, y, w, h, C);
    return x + w + 8;
}

function on_paint(gr) {
    const W = window.Width, H = window.Height;
    gr.FillSolidRect(0, 0, W, H, col.bg);
    const playing = fb.IsPlaying;

    // layout: CD on top, text + badges, VU meters at the bottom
    const vuH = Math.max(90, Math.min(150, Math.round(H * 0.21)));
    const textH = 118;
    const cdArea = H - vuH - textH - 24;
    const D = Math.max(80, Math.min(Math.round(W * 0.78), cdArea));
    const cx = Math.round(W / 2), cy = 16 + Math.round(cdArea / 2);
    const dx = Math.round(cx - D / 2), dy = Math.round(cy - D / 2);

    if (imgShadow) gr.DrawImage(imgShadow, dx - D * 0.04, dy + D * 0.02, D * 1.08, D * 1.08, 0, 0, imgShadow.Width, imgShadow.Height);
    if (imgBase) gr.DrawImage(imgBase, dx, dy, D, D, 0, 0, imgBase.Width, imgBase.Height);
    const lab = Math.round(D * LABEL_D);
    const lb = label_for(lab);
    if (lb) gr.DrawImage(lb, Math.round(cx - lab / 2), Math.round(cy - lab / 2), lab, lab, 0, 0, lb.Width, lb.Height);

    if (playing || spinSpeed > 0) draw_gloss(gr, cx, cy, D);
    if (imgOverlay) gr.DrawImage(imgOverlay, dx, dy, D, D, 0, 0, imgOverlay.Width, imgOverlay.Height);

    // text
    let y = 16 + cdArea + 8;
    const tw = W - 40;
    if (!playing) {
        gr.GdiDrawText('Không phát nhạc', fonts.title, col.secondary, 20, y, tw, 32, C);
    } else {
        gr.GdiDrawText(tf.title.Eval(), fonts.title, col.text, 20, y, tw, 32, C);
        const artist = tf.artist.Eval(), album = tf.album.Eval();
        gr.GdiDrawText(artist + (artist && album ? '  —  ' : '') + album, fonts.artist, col.accentSoft, 20, y + 32, tw, 22, C);
        if (fb.IsPaused) gr.GdiDrawText('TẠM DỪNG', fonts.state, col.dim, 20, y - 2, 90, 16, L);

        // badges: codec, bitrate (big), sample rate, bit depth
        const codec = tf.codec.Eval().toUpperCase();
        const br = tf.bitrate.Eval();
        const sr = fmt_khz(tf.samplerate.Eval());
        const bits = tf.bits.Eval();
        const bh = 30;
        const items = [];
        if (codec) items.push([codec, fonts.badge, col.text]);
        if (br) items.push([br + ' kbps', fonts.badgeBig, col.accentSoft]);
        if (sr) items.push([sr, fonts.badge, col.text]);
        if (bits) items.push([bits + '-bit', fonts.badge, col.text]);
        let total = 0;
        for (const it of items) total += Math.ceil(gr.CalcTextWidth(it[0], it[1])) + 22 + 8;
        let bx = Math.round((W - total) / 2);
        for (const it of items) bx = badge(gr, it[0], bx, y + 62, bh, it[1], it[2]);
    }

    // VU meters
    const vy = H - vuH - 10;
    const vw = Math.min(Math.round((W - 60) / 2), Math.round(vuH * 1.7));
    const gap = 16;
    const vx = Math.round((W - vw * 2 - gap) / 2);
    draw_vu(gr, vx, vy, vw, vuH, vuL, 'L', vuPeakL);
    draw_vu(gr, vx + vw + gap, vy, vw, vuH, vuR, 'R', vuPeakR);
}

function on_playback_new_track() { request_cover(); }
function on_playback_stop(reason) { if (reason !== 2) { cover = null; labelCacheClear(); } window.Repaint(); }
function on_playback_pause() { window.Repaint(); }
function on_playback_starting() { window.Repaint(); }
function on_size() { labelCacheClear(); fallbackCache = {}; }

window.SetInterval(tick, 33);
if (fb.IsPlaying) request_cover();
