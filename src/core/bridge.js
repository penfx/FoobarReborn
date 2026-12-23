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
  async function callResult(method, params) {
    try {
      if (!FB || typeof FB.invoke !== 'function') return { ok: false, code: 'NO_BRIDGE', error: T('common.bridgeMissing') };
      const r = await FB.invoke(method, params || {});
      if (!r || typeof r !== 'object') return { ok: false, code: 'EMPTY', error: T('common.bridgeEmpty') };
      if (r.success === false) return { ok: false, code: r.code || 'ERROR', error: r.error || T('common.bridgeError') };
      return { ok: true, data: r };
    } catch (e) {
      return { ok: false, code: 'EXCEPTION', error: String((e && e.message) || e || T('dc.unknownErr')) };
    }
  }
  function on(event, fn) {
    try { if (FB && typeof FB.on === 'function') FB.on(event, (d) => { try { fn(d); } catch (e) { console.error(e); } }); } catch (e) {}
  }
  async function tf(pattern) {
    const r = await call('titleformat.eval', { pattern: pattern });
    return r && typeof r.result === 'string' ? r.result : '';
  }
