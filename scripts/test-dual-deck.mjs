#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'src/features/dual-deck/dual-deck.logic.js'), 'utf8');
const ctx = { console, window: {} };
vm.createContext(ctx);
vm.runInContext(src + '\nthis.ddLiveUrl=ddLiveUrl;this.isDualDeckPath=isDualDeckPath;this.ddFadeMs=ddFadeMs;this.ddShouldMix=ddShouldMix;', ctx);

assert.equal(ctx.ddLiveUrl(), 'http://127.0.0.1:47890/dual-deck/live.wav');
assert.equal(ctx.isDualDeckPath('http://127.0.0.1:47890/dual-deck/live.wav'), true);
assert.equal(ctx.isDualDeckPath('/tmp/amv-dual-deck-mix.wav'), true);
assert.equal(ctx.isDualDeckPath('file:///private/tmp/amv-dual-deck-mix.wav'), true);
assert.equal(ctx.isDualDeckPath('/tmp/amv-dual-deck-mix-4.wav'), true);
assert.equal(ctx.isDualDeckPath('file:///tmp/amv-dual-deck-mix-4.wav'), true);
assert.equal(ctx.isDualDeckPath('http://127.0.0.1:47890/stream/live.wav'), false);
assert.equal(ctx.isDualDeckPath('https://archive.org/download/x/a.flac'), false);
assert.equal(ctx.isDualDeckPath('/tmp/amv-live-finite-s16.wav'), false);

assert.equal(ctx.ddFadeMs(12000, 'eof'), 5000);
assert.equal(ctx.ddFadeMs(12000, 'next'), 5000);
assert.equal(ctx.ddFadeMs(1800, 'next'), 1800);
assert.equal(ctx.ddFadeMs(1800, 'eof'), 0);
assert.equal(ctx.ddFadeMs(4800, 'eof'), 4800);
assert.equal(ctx.ddFadeMs(5000, 'eof'), 5000);

const base = {
  playing: true, paused: false, repeatTrack: false, hasNext: true,
  reason: 'eof', durationSec: 191, remainingMs: 5000, healthOk: true,
  outPath: '/tmp/a.flac', inPath: '/tmp/b.flac',
};
assert.equal(ctx.ddShouldMix(base), true);
assert.equal(ctx.ddShouldMix({ ...base, paused: true }), false);
assert.equal(ctx.ddShouldMix({ ...base, repeatTrack: true }), false);
assert.equal(ctx.ddShouldMix({ ...base, hasNext: false }), false);
assert.equal(ctx.ddShouldMix({ ...base, healthOk: false }), false);
assert.equal(ctx.ddShouldMix({ ...base, durationSec: 4.2, reason: 'eof' }), false);
assert.equal(ctx.ddShouldMix({ ...base, durationSec: 4.2, reason: 'next', remainingMs: 1800 }), true);

const fallbackSrc = fs.readFileSync(path.join(ROOT, 'src/features/buffer-cache/buffer-cache.logic.js'), 'utf8');
assert.match(fallbackSrc, /isDualDeckPath/);
const playRowSrc = fs.readFileSync(path.join(ROOT, 'src/features/playlist/custom-playlists.view.js'), 'utf8');
assert.match(playRowSrc, /isDualDeckPath/);
const aqSrc = fs.readFileSync(path.join(ROOT, 'src/features/archive/archive-queue.logic.js'), 'utf8');
assert.match(aqSrc, /isDualDeckPath/);
assert.doesNotMatch(
  fs.readFileSync(path.join(ROOT, 'src/features/stream-proxy/stream-proxy.logic.js'), 'utf8'),
  /dual-deck/,
);

vm.runInContext('this.ddNextPath=ddNextPath;this.ddHolding=ddHolding;', ctx);
assert.equal(ctx.ddNextPath({ localCache: '/tmp/b.flac', local: '/music/b.flac', url: 'https://archive.org/download/x/b.flac' }), '/tmp/b.flac');
assert.equal(ctx.ddNextPath({ localCache: '', local: '/music/b.flac', url: 'https://archive.org/download/x/b.flac' }), '/music/b.flac');
assert.equal(ctx.ddNextPath({ localCache: '', local: '', url: 'https://archive.org/download/x/b.flac' }), 'https://archive.org/download/x/b.flac');
assert.equal(ctx.ddHolding(), false);

const nextSrc = fs.readFileSync(path.join(ROOT, 'src/components/player-controls/player-controls.view.js'), 'utf8');
assert.match(nextSrc, /ddStartMix\('next'\)/);
assert.doesNotMatch(nextSrc.split('btnPrev.addEventListener')[1].split('btnNext.addEventListener')[0], /ddStartMix/);
const preSrc = fs.readFileSync(path.join(ROOT, 'src/features/app/preamble.view.js'), 'utf8');
assert.match(preSrc, /ddHolding/);
assert.match(preSrc, /ddStartMix\('eof'\)/);
const syncAllSrc = preSrc.split('async function syncAll')[1].split('on(\'playback:trackChanged\'')[0];
assert.match(syncAllSrc, /ddHolding/);
assert.match(syncAllSrc, /ddLogicalTrack/);
const seekedSrc = preSrc.split("on('playback:seeked'")[1].split("function seekRatioFromEvent")[0];
assert.match(seekedSrc, /ddHolding/);
const npSrc = fs.readFileSync(path.join(ROOT, 'src/features/now-playing/now-playing.logic.js'), 'utf8');
assert.match(npSrc, /__amvDualDeck/);
assert.match(npSrc, /dual-deck live/);
assert.match(npSrc, /amv-dual-deck-mix/);
const plSrc = fs.readFileSync(path.join(ROOT, 'src/features/playlist/custom-playlists.view.js'), 'utf8');
const followSrc = plSrc.split('async function syncPlayingLocation')[1].split('searchInput.addEventListener')[0];
assert.match(followSrc, /ddHolding/);
const activatedSrc = plSrc.split("on('playlist:activated'")[1].split("on('playlist.changed'")[0];
assert.match(activatedSrc, /dual-deck live/);
assert.match(plSrc, /plNameNorm\(x\.name\) === 'dual-deck live'/);
assert.match(plSrc.split('async function refreshPlaylistList')[1].split('async function selectAllMode')[0], /dual-deck live/);
const playPathSrc = fs.readFileSync(path.join(ROOT, 'src/features/dual-deck/dual-deck.logic.js'), 'utf8').split('async function ddPlayPath')[1].split('async function ddPrefetchNext')[0];
assert.match(playPathSrc, /playlist\.getActive/);
assert.match(playPathSrc, /playlist\.setActive/);
assert.match(playPathSrc, /callResult\('playlist\.clear'/);
assert.match(playPathSrc, /ddCurrentPlaybackPath/);
assert.doesNotMatch(playPathSrc, /played === null/);
const ddSrc = fs.readFileSync(path.join(ROOT, 'src/features/dual-deck/dual-deck.logic.js'), 'utf8');
assert.match(ddSrc, /ddWsChain/);
assert.match(ddSrc.split('async function ddResolveNextItem')[1].split('function ddTrackFromLoc')[0], /Dual-Deck Live|isDualDeckPath/);
assert.match(ddSrc.split('async function ddPollTick')[1].split('if \(typeof on')[0], /ddReleaseHoldIfLeftMix/);
const finishSrc = fs.readFileSync(path.join(ROOT, 'src/features/dual-deck/dual-deck.logic.js'), 'utf8');
const finishFn = finishSrc.split('async function ddFinishMix')[1].split('async function ddPlayAfterIncoming')[0];
assert.match(finishSrc, /tail:\s*true/);
assert.match(finishFn, /ddPromoted = true/);
assert.doesNotMatch(finishFn, /playlist\.playTrack/);
assert.doesNotMatch(finishFn, /playback\.setPosition/);
const fadeSrc = fs.readFileSync(path.join(ROOT, 'src/components/player-controls/player-controls.view.js'), 'utf8');
assert.match(fadeSrc.split('function amvFadeExternalSkip')[1].split('function amvFadeSkip')[0], /ddHolding/);
const pollSrc = finishSrc.split('async function ddPollTick')[1].split('if (typeof on')[0];
assert.doesNotMatch(pollSrc, /if \(ddHold\) return/);
console.log('test-dual-deck helpers ok');
