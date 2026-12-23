  (function () {
    var mode = 'vinyl';
    try { if (localStorage.getItem('amv.artMode') === 'cover') mode = 'cover'; } catch (e) {}
    document.documentElement.setAttribute('data-art-mode', mode);
  })();
