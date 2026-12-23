  // Block the WebView context menu (incl. "Inspect Element") and DevTools shortcuts.
  document.addEventListener('contextmenu', (e) => { e.preventDefault(); }, true);
  document.addEventListener('keydown', (e) => {
    // e.code is layout/Option independent (Option+I types a dead key on macOS)
    const m = /^Key([A-Z])$/.exec(e.code || '');
    const k = m ? m[1].toLowerCase() : String(e.key || '').toLowerCase();
    const dev = k === 'f12'
      || ((e.metaKey && e.altKey) && ['i', 'j', 'c', 'u'].includes(k))
      || ((e.ctrlKey && e.shiftKey) && ['i', 'j', 'c'].includes(k))
      || (e.ctrlKey && !e.shiftKey && !e.altKey && k === 'u');
    if (dev) { e.preventDefault(); e.stopPropagation(); }
  }, true);
