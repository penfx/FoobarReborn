// Shared song-row painting: cover cache, format label, download status.
(function () {
  'use strict';

  const thumbs = new Map();

  function clean(v) {
    if (v && typeof v === 'object') v = v.url || v.src || '';
    const s = String(v == null ? '' : v).trim();
    if (!s || s.indexOf('[object ') === 0) return '';
    if (/^(?:javascript|vbscript):/i.test(s)) return '';
    return s;
  }

  function pathOf(t) {
    if (!t) return '';
    return String(t.local || t.absolutePath || t.path || t.url || t.name || '');
  }

  function resolveOriginalUrl(p) {
    let u = String(p || '');
    if (typeof getOriginalUrl === 'function') u = getOriginalUrl(u) || u;
    return u;
  }

  function targetVariant(t) {
    if (!t) return null;
    const paths = [t.url, t.local, t.absolutePath, t.path, t.name].filter(Boolean);
    for (const p of paths) {
      const u = resolveOriginalUrl(p);
      if (!/^https?:\/\//i.test(u)) continue;
      if (typeof iaQualityPlan === 'function') {
        try {
          const plan = iaQualityPlan(u);
          if (plan && plan.target) return plan.target;
        } catch (e) {}
      }
      break;
    }
    return null;
  }

  function formatOf(t) {
    if (!t) return '';
    const target = targetVariant(t);
    const name = pathOf(t);
    const fmt = t.targetFormat || t.format || t.codec || t.fmt || (target && target.format) || '';
    if (typeof iaFmtLabel === 'function' && (name || fmt || (target && target.name))) {
      try {
        const label = String(iaFmtLabel({ name: (target && target.name) || name || 'x', format: fmt }) || '').trim();
        if (label) return label;
      } catch (e) {}
    }
    const raw = String(fmt || '').trim().toUpperCase();
    if (raw) {
      const tok = raw.split(/[\s/·-]+/)[0].replace(/[^A-Z0-9]/g, '');
      if (/\bISO\b/.test(raw)) return 'ISO';
      if (tok === 'DSDIFF' || tok === 'DFF') return 'DFF';
      if (tok === 'SACD') return 'DSD';
      return tok;
    }
    const m = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(name.split('|')[0]);
    return m ? m[1].toUpperCase() : '';
  }

  function coverOf(t) {
    if (!t) return '';
    const explicit = clean(t.cover || t.art || t.artwork || t.thumb || t.coverUrl);
    if (explicit) return explicit;
    const rawForMeta = pathOf(t);
    if (rawForMeta && typeof archiveMetaFor === 'function') {
      try {
        const am = archiveMetaFor(rawForMeta);
        const metaCover = am && clean(am.coverUrl);
        if (metaCover) return metaCover;
        if (am && am.identifier) {
          if (typeof iaThumbUrl === 'function') {
            const u = clean(iaThumbUrl(am.identifier));
            if (u) return u;
          }
          return 'https://archive.org/services/img/' + encodeURIComponent(am.identifier);
        }
      } catch (e) {}
    }
    const id = t.identifier || t.archiveIdentifier || '';
    if (id) {
      if (typeof iaThumbUrl === 'function') {
        try {
          const u = clean(iaThumbUrl(id));
          if (u) return u;
        } catch (e) {}
      }
      return 'https://archive.org/services/img/' + encodeURIComponent(id);
    }
    const raw = pathOf(t);
    if (!raw || /^https?:\/\//i.test(raw)) return '';
    const sm = /\|subsong:(\d+)$/i.exec(raw);
    const p = raw.replace(/\|subsong:\d+$/i, '');
    if (!p) return '';
    let url = '/~art/track?path=' + encodeURIComponent(p) + '&type=front&maxSize=96';
    const sub = t.subsong || (sm ? sm[1] : '');
    if (sub) url += '&subsong=' + encodeURIComponent(sub);
    return url;
  }

  function thumbKey(t) {
    return pathOf(t) + '|' + (t && t.subsong || 0) + '|' + coverOf(t);
  }

  function paintThumb(thumb, t, phClass) {
    if (!thumb) return;
    const key = thumbKey(t || {});
    const url = coverOf(t);
    if (thumb._songKey === key && (thumb.querySelector('img') || thumbs.get(key) === null || !url)) return;
    thumb._songKey = key;
    const keepEq = thumb.querySelector('.eq');
    thumb.textContent = '';
    if (keepEq) thumb.appendChild(keepEq);
    const ph = document.createElement('span');
    ph.className = phClass || 'ph';
    ph.textContent = '♪';
    thumb.appendChild(ph);
    if (!url || thumbs.get(key) === null) return;
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.addEventListener('load', () => {
      thumbs.set(key, img.getAttribute('src') || url);
      if (ph.parentNode) ph.remove();
      thumb.classList.add('hasArt');
      thumb.classList.remove('noArt');
    });
    img.addEventListener('error', () => {
      thumbs.set(key, null);
      img.remove();
      thumb.classList.add('noArt');
      thumb.classList.remove('hasArt');
    });
    const cachedThumb = thumbs.get(key);
    if (cachedThumb) img.src = cachedThumb;
    else if (window.__amvArtCache && typeof window.__amvArtCache.applyToImg === 'function' &&
      window.__amvArtCache.isCacheable(url)) {
      window.__amvArtCache.applyToImg(img, url);
    } else img.src = url;
    thumb.appendChild(img);
  }

  function statusUrl(t) {
    if (!t) return '';
    if (t._statusUrl) return String(t._statusUrl);
    const target = targetVariant(t);
    if (target && target.url) return String(target.url);
    const raw = String(t.url || t.local || t.absolutePath || t.path || '');
    let u = resolveOriginalUrl(raw);
    if (/^https?:\/\//i.test(u)) return u;
    if (t.url && /^https?:\/\//i.test(t.url)) return String(t.url);
    return raw;
  }

  function paintStatus(pill, t) {
    if (!pill) return;
    const fmt = formatOf(t);
    const url = statusUrl(t);
    pill._fmt = fmt;
    pill._bufLabel = fmt;
    pill._bufUrl = url;
    let state = 'idle';
    try {
      if (url && window.__amvSyncStatus && typeof window.__amvSyncStatus.displayForUrl === 'function') {
        const st = window.__amvSyncStatus.displayForUrl(url);
        state = (st && st.state) || 'idle';
      }
    } catch (e) {}
    const active = state && state !== 'idle';
    if (!fmt && !active) {
      pill.style.display = 'none';
      return;
    }
    pill.style.display = '';
    if (!pill.querySelector('.iaFmtLbl')) {
      pill.textContent = '';
      const fill = document.createElement('span');
      fill.className = 'bufFill';
      const lbl = document.createElement('span');
      lbl.className = 'iaFmtLbl';
      pill.appendChild(fill);
      pill.appendChild(lbl);
    }
    const lbl = pill.querySelector('.iaFmtLbl');
    if (active && typeof syncStatusPaintPill === 'function') {
      syncStatusPaintPill(pill, url);
      return;
    }
    pill.classList.remove('buf-ready', 'buf-loading', 'buf-indet');
    if (lbl && lbl.textContent !== fmt) lbl.textContent = fmt;
    if (pill.title !== fmt) pill.title = fmt;
  }

  window.__amvSongRow = { formatOf, coverOf, paintThumb, paintStatus, statusUrl };
})();
