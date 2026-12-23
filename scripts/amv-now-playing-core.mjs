/**
 * Now Playing playlist orchestration (unit-testable; mirrored in index.html).
 */
export function pathsKey(paths, normPath) {
  const norm = normPath || ((p) => String(p || ''));
  return (paths || []).map((p) => norm(p)).join('\0');
}

export function clampIndex(index, len) {
  if (!len) return 0;
  return Math.max(0, Math.min(index, len - 1));
}

/**
 * @param {object} deps
 * @param {{ albumSig: string, paths: string[], playIndex: number, state: { sig: string, pathsKey: string } }} opts
 */
export async function activateNowPlaying(deps, opts) {
  const { call, readPlaylistPaths, addTracksSmart, isRemotePath, isStrPath, normPath } = deps;
  const state = opts.state;
  const list = (opts.paths || []).filter(Boolean);
  if (!list.length) return { ok: false, reason: 'empty' };

  const guid = await deps.ensureGuid();
  if (!guid) return { ok: false, reason: 'no-guid' };

  const pk = pathsKey(list, normPath);
  const same = state.sig === opts.albumSig && state.pathsKey === pk;

  if (!same) {
    await call('playlist.clear', { playlistGuid: guid });
    const hasRemote = list.some((p) => isRemotePath(p) || isStrPath(p));
    let grew = false;
    if (hasRemote && addTracksSmart) {
      const r = await addTracksSmart(
        guid,
        list.map((p) => ({ path: p, duration: 0, title: '' })),
        true,
      );
      const before = (await readPlaylistPaths(guid)).length;
      if (!(r && r.addedCount)) {
        await call('playlist.addPaths', { playlistGuid: guid, paths: list });
      }
      const after = (await readPlaylistPaths(guid)).length;
      grew = after >= list.length || (r && r.addedCount > 0) || after > before;
    } else {
      const r = await call('playlist.addPaths', {
        playlistGuid: guid,
        paths: list.map((p) => (isRemotePath(p) || isStrPath(p) ? p : normPath(p))),
      });
      const after = (await readPlaylistPaths(guid)).length;
      grew = !!(r && r.addedCount) || after >= list.length;
    }
    if (!grew) {
      const after = await readPlaylistPaths(guid);
      if (!after.length) return { ok: false, reason: 'add-failed', guid };
    }
    const finalPaths = await readPlaylistPaths(guid);
    state.sig = opts.albumSig;
    state.pathsKey = pathsKey(finalPaths.length ? finalPaths : list, normPath);
  }

  const rows = await readPlaylistPaths(guid);
  const idx = clampIndex(opts.playIndex, rows.length);
  await call('playlist.setActive', { playlistGuid: guid });
  await call('playlist.playTrack', { playlistGuid: guid, index: idx });
  return { ok: true, guid, index: idx, reused: same };
}