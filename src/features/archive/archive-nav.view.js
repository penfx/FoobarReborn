  // ======================= Click artist/album -> open the Archive.org album =======================
  function archiveIdFromUrl(u) {
    const s = String(u || '');
    const m = /^https?:\/\/(?:[a-z0-9-]+\.)*archive\.org\/(?:download|details|metadata|embed|stream)\/([^/?#]+)/i.exec(s);
    if (!m) return '';
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }
  function currentArchiveRef() {
    const restored = (!track || state === 'stopped') && typeof lsRestoredShowing === 'function' && lsRestoredShowing();
    if ((!track || state === 'stopped') && !restored) return null;
    const p = restored ? String(restoredLastTrack.originalUrl || '') : String(track.path || track.absolutePath || track.handle || '');
    if (!isRemotePath(p)) return null;
    const am = archiveMetaFor(p);
    let id = (am && am.identifier) || archiveIdFromUrl(p);
    if (!id && typeof favorites !== 'undefined') {
      const k = typeof currentKey === 'function' ? currentKey() : '';
      const f = favorites.find((x) => x && x.key === k);
      if (f && f.archiveIdentifier) id = f.archiveIdentifier;
    }
    if (!id) return null;
    let file = '';
    const m = /^https?:\/\/(?:[a-z0-9-]+\.)*archive\.org\/download\/[^/?#]+\/([^?#]+)/i.exec(getOriginalUrl(p));
    if (m) { try { file = decodeURIComponent(m[1]); } catch (e) { file = m[1]; } }
    return { id, file };
  }
  function iaArchiveLinkTitle() { return T('ia.openAlbumTitle'); }
  function updateArchiveLinkUI() {
    const ref = currentArchiveRef();
    subEl.classList.toggle('iaLink', !!ref);
    if (ref) subEl.title = iaArchiveLinkTitle(); else subEl.removeAttribute('title');
    for (const b of badgesEl.children) {
      if (b.textContent === 'ARCHIVE.ORG') {
        b.classList.toggle('iaLink', !!ref);
        if (ref) b.title = iaArchiveLinkTitle();
      }
    }
  }
  async function openCurrentArchiveAlbum() {
    const ref = currentArchiveRef();
    if (!ref) return;
    if (window.__amvShell && typeof window.__amvShell.closeNowPlaying === 'function') window.__amvShell.closeNowPlaying();
    setSideTab('ia');
    await openIaItem(ref.id, ref.file || '');
  }
  subEl.addEventListener('click', () => { if (subEl.classList.contains('iaLink')) openCurrentArchiveAlbum(); });
  badgesEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('.badge');
    if (b && b.classList.contains('iaLink')) openCurrentArchiveAlbum();
  });


