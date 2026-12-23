#!/usr/bin/env node
/**
 * NB-57: Now Playing playlist + Repeat Playlist regression (mocked foobar bridge).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activateNowPlaying, pathsKey, clampIndex } from './amv-now-playing-core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(__dirname, '..', 'webview-ui', 'AppleMusicVinyl', 'index.html'), 'utf8');

const symbols = [
  'NOW_PLAYING_PL_NAME = \'Now Playing\'',
  'ensureNowPlayingPlaylist',
  'nowPlayingActivate',
  'dcBuildNowPlayingPaths',
  'aqBuildNowPlayingPaths',
  'window.__amvNowPlaying',
];
for (const s of symbols) {
  assert.ok(html.includes(s), 'index.html missing: ' + s);
}
assert.ok(html.includes("'Now Playing'"), 'PL_INTERNAL_NAMES must reserve Now Playing');

function mockBridge() {
  const playlists = new Map();
  let created = null;
  const calls = [];

  const call = async (name, args) => {
    calls.push({ name, args: { ...args } });
    if (name === 'playlist.getAll') {
      const out = [];
      for (const [guid, pl] of playlists) out.push({ guid, name: pl.name, isAutoplaylist: false, isLocked: false });
      return { playlists: out };
    }
    if (name === 'playlist.create') {
      const guid = 'np-' + playlists.size;
      playlists.set(guid, { name: args.name, paths: [] });
      created = guid;
      return { guid };
    }
    if (name === 'playlist.clear') {
      const pl = playlists.get(args.playlistGuid);
      if (pl) pl.paths = [];
      return {};
    }
    if (name === 'playlist.addPaths') {
      const pl = playlists.get(args.playlistGuid);
      const add = args.paths || [];
      pl.paths.push(...add);
      return { addedCount: add.length };
    }
    if (name === 'playlist.getTracks') {
      const pl = playlists.get(args.playlistGuid);
      const start = args.start || 0;
      const count = args.count || 500;
      const slice = (pl.paths || []).slice(start, start + count);
      return {
        tracks: slice.map((p) => ({ path: p })),
        total: pl.paths.length,
      };
    }
    if (name === 'playlist.setActive' || name === 'playlist.playTrack') return {};
    if (name === 'playback.setPlaybackOrder' || name === 'playback.getPlaybackOrder') {
      return name.endsWith('get') ? { orderName: 'default', orderIndex: 0 } : {};
    }
    throw new Error('unexpected call ' + name);
  };

  const readPlaylistPaths = async (guid) => {
    const pl = playlists.get(guid);
    return pl ? pl.paths.slice() : [];
  };

  return { call, playlists, calls, readPlaylistPaths, getCreated: () => created };
}

const norm = (p) => String(p || '').replace(/^file:\/\//i, '');

async function testDcFiveTrackPlayIndex1() {
  const m = mockBridge();
  const state = { sig: '', pathsKey: '' };
  const paths = Array.from({ length: 5 }, (_, i) => `/tmp/amv-downcode-cache/gdrive-album/track${i + 1}.wav`);
  let guid = '';
  const res = await activateNowPlaying(
    {
      call: m.call,
      readPlaylistPaths: m.readPlaylistPaths,
      ensureGuid: async () => {
        if (!guid) {
          guid = (await m.call('playlist.create', { name: 'Now Playing' })).guid;
        }
        return guid;
      },
      addTracksSmart: null,
      isRemotePath: () => false,
      isStrPath: () => false,
      normPath: norm,
    },
    { albumSig: 'dc:gdrive-album', paths, playIndex: 1, state },
  );
  assert.equal(res.ok, true);
  assert.equal(res.index, 1);
  const rows = await m.readPlaylistPaths(res.guid);
  assert.equal(rows.length, 5);
  assert.equal(rows[1], paths[1]);
  const play = m.calls.filter((c) => c.name === 'playlist.playTrack').pop();
  assert.equal(play.args.index, 1);
}

async function testArchiveFourTrack() {
  const m = mockBridge();
  const state = { sig: '', pathsKey: '' };
  const paths = Array.from({ length: 4 }, (_, i) => `https://archive.org/download/item/track${i}.flac`);
  let guid = '';
  await activateNowPlaying(
    {
      call: m.call,
      readPlaylistPaths: m.readPlaylistPaths,
      ensureGuid: async () => {
        guid = (await m.call('playlist.create', { name: 'Now Playing' })).guid;
        return guid;
      },
      addTracksSmart: async (g, items) => m.call('playlist.addPaths', { playlistGuid: g, paths: items.map((x) => x.path) }),
      isRemotePath: (p) => /^https?:/i.test(p),
      isStrPath: () => false,
      normPath: norm,
    },
    { albumSig: 'aq:item-id:4', paths, playIndex: 0, state },
  );
  const rows = await m.readPlaylistPaths(guid);
  assert.equal(rows.length, 4);
  assert.equal(m.calls.filter((c) => c.name === 'playlist.playTrack').pop().args.index, 0);
}

async function testStreamThreeTrack() {
  const m = mockBridge();
  const state = { sig: '', pathsKey: '' };
  const paths = [
    'http://127.0.0.1:43821/stream/aaa/track1.flac',
    'http://127.0.0.1:43821/stream/bbb/track2.flac',
    'http://127.0.0.1:43821/stream/ccc/track3.flac',
  ];
  let guid = '';
  const res = await activateNowPlaying(
    {
      call: m.call,
      readPlaylistPaths: m.readPlaylistPaths,
      ensureGuid: async () => {
        guid = (await m.call('playlist.create', { name: 'Now Playing' })).guid;
        return guid;
      },
      addTracksSmart: async (g, items) => m.call('playlist.addPaths', { playlistGuid: g, paths: items.map((x) => x.path) }),
      isRemotePath: () => true,
      isStrPath: (p) => /^http:\/\/127\.0\.0\.1:/i.test(p),
      normPath: norm,
    },
    { albumSig: 'dc:stream-album', paths, playIndex: 1, state },
  );
  assert.equal(res.index, 1);
  assert.equal((await m.readPlaylistPaths(guid)).length, 3);
}

async function testSameAlbumReuse() {
  const m = mockBridge();
  const state = { sig: '', pathsKey: '' };
  const paths = ['/a/1.flac', '/a/2.flac', '/a/3.flac', '/a/4.flac', '/a/5.flac'];
  let guid = '';
  const deps = {
    call: m.call,
    readPlaylistPaths: m.readPlaylistPaths,
    ensureGuid: async () => {
      if (!guid) guid = (await m.call('playlist.create', { name: 'Now Playing' })).guid;
      return guid;
    },
    addTracksSmart: null,
    isRemotePath: () => false,
    isStrPath: () => false,
    normPath: norm,
  };
  await activateNowPlaying(deps, { albumSig: 'dc:album-x', paths, playIndex: 1, state });
  const clearsBefore = m.calls.filter((c) => c.name === 'playlist.clear').length;
  const res = await activateNowPlaying(deps, { albumSig: 'dc:album-x', paths, playIndex: 3, state });
  assert.equal(res.reused, true);
  assert.equal(m.calls.filter((c) => c.name === 'playlist.clear').length, clearsBefore);
  assert.equal(res.index, 3);
}

async function testDifferentAlbumReplaces() {
  const m = mockBridge();
  const state = { sig: '', pathsKey: '' };
  let guid = '';
  const deps = {
    call: m.call,
    readPlaylistPaths: m.readPlaylistPaths,
    ensureGuid: async () => {
      if (!guid) guid = (await m.call('playlist.create', { name: 'Now Playing' })).guid;
      return guid;
    },
    addTracksSmart: null,
    isRemotePath: () => false,
    isStrPath: () => false,
    normPath: norm,
  };
  await activateNowPlaying(deps, { albumSig: 'dc:a', paths: ['/a/1.flac', '/a/2.flac'], playIndex: 0, state });
  await activateNowPlaying(deps, { albumSig: 'dc:b', paths: ['/b/1.flac', '/b/2.flac', '/b/3.flac'], playIndex: 2, state });
  assert.equal((await m.readPlaylistPaths(guid)).length, 3);
  assert.equal(state.sig, 'dc:b');
}

function testRepeatOrderNames() {
  let order = { name: 'default', index: 0 };
  const cycle = () => {
    let target = 'repeat-playlist';
    if (order.name === 'repeat-playlist') target = 'repeat-track';
    else if (order.name === 'repeat-track') target = 'default';
    order.name = target;
  };
  cycle();
  assert.equal(order.name, 'repeat-playlist');
  cycle();
  assert.equal(order.name, 'repeat-track');
  cycle();
  assert.equal(order.name, 'default');
}

function testHelpers() {
  assert.equal(clampIndex(3, 5), 3);
  assert.equal(clampIndex(9, 5), 4);
  assert.equal(pathsKey(['/a', '/b'], norm), '/a\0/b');
}

async function main() {
  testHelpers();
  testRepeatOrderNames();
  await testDcFiveTrackPlayIndex1();
  await testArchiveFourTrack();
  await testStreamThreeTrack();
  await testSameAlbumReuse();
  await testDifferentAlbumReplaces();
  console.log('OK: test-now-playing-repeat.mjs (' + symbols.length + ' symbol checks + 6 scenarios)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});