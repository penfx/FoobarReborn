  // ---------- safe bridge ----------
  const FB = window.fb2k;
  async function call(method, params) {
    try {
      if (!FB || typeof FB.invoke !== 'function') return null;
      const r = await FB.invoke(method, params || {});
      if (r && r.success === false) return null;
      return r || null;
    } catch (e) { return null; }
  }
  // Same bridge call, but keeps the error code/message so callers can explain failures.
  // bridge.js runs before the main IIFE, so the IIFE-local T() is not in scope here.
  // Resolve translations safely so error paths never throw ReferenceError.
  function bridgeText(key) {
    try { if (typeof T === 'function') return T(key); } catch (e) {}
    try {
      if (window.__amvLang && typeof window.__amvLang.t === 'function') return window.__amvLang.t(key);
    } catch (e) {}
    return key;
  }
  async function callResult(method, params) {
    try {
      if (!FB || typeof FB.invoke !== 'function') return { ok: false, code: 'NO_BRIDGE', error: bridgeText('common.bridgeMissing') };
      const r = await FB.invoke(method, params || {});
      if (!r || typeof r !== 'object') return { ok: false, code: 'EMPTY', error: bridgeText('common.bridgeEmpty') };
      if (r.success === false) return { ok: false, code: r.code || 'ERROR', error: r.error || bridgeText('common.bridgeError') };
      return { ok: true, data: r };
    } catch (e) {
      return { ok: false, code: 'EXCEPTION', error: String((e && e.message) || e || bridgeText('dc.unknownErr')) };
    }
  }
  function on(event, fn) {
    try { if (FB && typeof FB.on === 'function') FB.on(event, (d) => { try { fn(d); } catch (e) { console.error(e); } }); } catch (e) {}
  }
  async function tf(pattern) {
    const r = await call('titleformat.eval', { pattern: pattern });
    return r && typeof r.result === 'string' ? r.result : '';
  }
