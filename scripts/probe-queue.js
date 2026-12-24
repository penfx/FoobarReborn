// Run inside the skin on a real foobar2000 (MCP web_evaluate, or Safari Web Inspector console).
// Precondition: a playlist with 6+ short local tracks is playing, shuffle off.
// It plays a few tracks, edits the playback queue, and clears the queue at the end.
(async () => {
  const fb = window.fb2k;
  const call = (m, p) => fb.invoke(m, p || {});
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const events = [];
  const offs = ['playback:queueChanged', 'playback:trackChanged'].map((ev) =>
    fb.on(ev, (d) => events.push([Math.round(performance.now()), ev, (d && (d.origin || d.title)) || ''])));
  const title = async () => { const r = await call('playback.getCurrentTrack'); return r && r.track ? r.track.title : null; };
  const queued = async () => (await call('queue.get')).items.map((t) => t.title);
  const out = {};
  const loc = await call('playback.getCurrentTrackIndex');
  const rows = (await call('playlist.getTracks', { playlistGuid: loc.playlistGuid, start: loc.index, count: 6, fields: ['path', 'absolutePath', 'title'] })).tracks;
  const ref = (t) => ({ path: t.absolutePath || t.path });
  await call('queue.clear');
  await call('gf/queue.add', { tracks: [ref(rows[3]), ref(rows[4])] });
  out.added = await queued();
  await call('gf/queue.reorder', { order: [1, 0] });
  out.reordered = await queued();
  await call('gf/queue.remove', { indexes: [0] });
  out.removed = await queued();
  out.expectQueued = rows[3].title;
  await call('playback.next'); await wait(1500);
  out.playedQueued = await title();
  out.locationWhileQueued = await call('playback.getCurrentTrackIndex');
  await call('playback.next'); await wait(1500);
  out.expectResume = rows[1].title;
  out.resumed = await title();
  await call('playback.stop'); await wait(500);
  await call('gf/queue.add', { tracks: [ref(rows[5])] });
  await call('playback.next'); await wait(1500);
  out.expectFromStopped = rows[5].title;
  out.fromStopped = await title();
  await call('queue.clear');
  offs.forEach((off) => off && off());
  out.events = events;
  return JSON.stringify(out, null, 2);
})()
