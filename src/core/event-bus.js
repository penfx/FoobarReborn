  // Lightweight pub/sub bus (also emits document CustomEvent for legacy listeners e.g. amv-lang-change)
  const AMVBus = (() => {
    const table = new Map();
    return {
      on(type, fn) {
        if (!table.has(type)) table.set(type, new Set());
        table.get(type).add(fn);
        return () => { table.get(type)?.delete(fn); };
      },
      emit(type, detail) {
        const set = table.get(type);
        if (set) for (const fn of set) { try { fn(detail); } catch (e) { console.error(e); } }
        try { document.dispatchEvent(new CustomEvent(type, { detail })); } catch (e) {}
      },
    };
  })();
  window.__amvBus = AMVBus;
  try { window.AMVBus = AMVBus; } catch (e) {}