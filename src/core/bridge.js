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
  // Non-blocking HTTP GET against the Web UI bridge. The host's http.get with
  // async:true returns only a receipt { requestId, async:true }; the real
  // response arrives later as the 'http:response' event. Correlate by requestId
  // and fall back to a direct response shape for older hosts/mocks.
  const __amvHttpPending = new Map();
  const __amvHttpRecent = new Map();
  const __amvHttpRecentOrder = [];
  let __amvHttpListening = false;
  function __amvHttpEnsureListener() {
    if (__amvHttpListening) return;
    if (!FB || typeof FB.on !== 'function') return;
    __amvHttpListening = true;
    try {
      FB.on('http:response', (ev) => {
        if (!ev || typeof ev !== 'object') return;
        const rid = String(ev.requestId || '');
        if (!rid) return;
        const waiter = __amvHttpPending.get(rid);
        if (waiter) { __amvHttpPending.delete(rid); waiter(ev); return; }
        __amvHttpRecent.set(rid, ev);
        __amvHttpRecentOrder.push(rid);
        while (__amvHttpRecentOrder.length > 64) {
          const old = __amvHttpRecentOrder.shift();
          __amvHttpRecent.delete(old);
        }
      });
    } catch (e) { __amvHttpListening = false; }
  }
  function amvHttpGet(url, opts) {
    const o = opts || {};
    const ms = Number(o.timeout) > 0 ? Number(o.timeout) : 4000;
    return new Promise((resolve) => {
      let done = false;
      let timer = 0;
      let requestId = '';
      const finish = (v) => {
        if (done) return;
        done = true;
        if (timer) { try { clearTimeout(timer); } catch (e) {} timer = 0; }
        if (requestId) __amvHttpPending.delete(requestId);
        resolve(v || null);
      };
      try {
        timer = setTimeout(() => {
          if (requestId && !done) {
            try { Promise.resolve(call('http.abort', { requestId })).catch(() => {}); } catch (e) {}
          }
          finish(null);
        }, ms);
      } catch (e) { timer = 0; }
      const params = { url, async: true, timeout: ms, headers: o.headers || {} };
      if (o.responseType) params.responseType = o.responseType;
      __amvHttpEnsureListener();
      Promise.resolve(call('http.get', params)).then((r) => {
        if (done) return;
        if (!r) { finish(null); return; }
        const rid = (r.async === true && r.requestId) ? String(r.requestId) : '';
        if (!rid) { finish(r); return; }
        requestId = rid;
        const early = __amvHttpRecent.get(rid);
        if (early) { __amvHttpRecent.delete(rid); finish(early); return; }
        __amvHttpPending.set(rid, (ev) => { finish(ev); });
      }, () => finish(null));
    });
  }
  async function tf(pattern) {
    const r = await call('titleformat.eval', { pattern: pattern });
    return r && typeof r.result === 'string' ? r.result : '';
  }
