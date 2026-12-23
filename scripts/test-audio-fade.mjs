#!/usr/bin/env node
/**
 * Automated tests for track-change audio fade (mock playback volume API).
 */
import assert from 'node:assert/strict';
import { createAudioFadeController } from './amv-audio-fade-core.mjs';

function mockEnv() {
  let vol = 72.5;
  let muted = false;
  let state = 'playing';
  let external = { sleepFiring: false, upgSwapping: false, upgHolding: false };
  const log = [];
  const call = async (name, args) => {
    if (name === 'playback.getVolume') return { volume: vol, muted, volumeDb: 0 };
    if (name === 'playback.setVolume') {
      vol = args.volume;
      log.push(vol);
      return {};
    }
    if (name === 'playback.getState') return { state };
    throw new Error('unexpected call ' + name);
  };
  const ctl = createAudioFadeController({
    call,
    fadeOutMs: 80,
    fadeInMs: 80,
    hooks: {
      shouldSkip: () => external.sleepFiring || external.upgSwapping || external.upgHolding,
    },
  });
  return { ctl, get vol() { return vol; }, set vol(v) { vol = v; }, muted, set muted(m) { muted = m; }, state, set state(s) { state = s; }, log, external };
}

async function testBasicFadeRoundTrip() {
  const m = mockEnv();
  await m.ctl.fadeOut();
  assert.ok(m.vol < 1, 'fade out reaches near zero');
  const baseline = 72.5;
  m.ctl.state; // ensure baseline captured internally
  await m.ctl.fadeIn();
  assert.equal(m.vol, baseline, 'fade in restores exact baseline');
}

async function testRapidSkipDoesNotTrapBaseline() {
  const m = mockEnv();
  const p1 = m.ctl.fadeOut();
  await m.ctl.beforeManualChange();
  await p1.catch(() => {});
  assert.equal(m.vol, 0, 'mid skip fade holds at zero until new track');
  await m.ctl.onTrackChanged();
  assert.equal(m.vol, 72.5, 'fade-in after track change restores baseline');
  await m.ctl.beforeManualChange();
  await m.ctl.cancel({ restore: true });
  await m.ctl.beforeManualChange();
  await m.ctl.cancel({ restore: true });
  await m.ctl.beforeManualChange();
  await m.ctl.cancel({ restore: true });
  assert.equal(m.vol, 72.5, 'triple skip never traps volume');
}

async function testUserVolumeCancelsFade() {
  const m = mockEnv();
  const p = m.ctl.fadeOut();
  await new Promise((r) => setTimeout(r, 20));
  m.ctl.noteUserVolume(40);
  await p.catch(() => {});
  assert.equal(m.vol, 40, 'user volume kept after interrupt');
  assert.equal(m.ctl.state.phase, '', 'fade cancelled');
}

async function testMutedSkipsFade() {
  const m = mockEnv();
  m.muted = true;
  const ok = await m.ctl.fadeOut();
  assert.equal(ok, false);
  assert.equal(m.vol, 72.5, 'muted leaves volume unchanged');
}

async function testToggleOffBypasses() {
  const m = mockEnv();
  m.ctl.setEnabled(false);
  await m.ctl.beforeManualChange();
  assert.equal(m.vol, 72.5);
  m.ctl.setEnabled(true);
}

async function testEndOfTrackFadeIn() {
  const m = mockEnv();
  m.ctl.tickEndOfTrack(9.5, 10, 'track-a');
  await new Promise((r) => setTimeout(r, 100));
  m.state = 'playing';
  await m.ctl.onTrackChanged();
  assert.equal(m.vol, 72.5);
}

async function testSleepTimerConflictSkips() {
  const m = mockEnv();
  m.external.sleepFiring = true;
  const ok = await m.ctl.fadeOut();
  assert.equal(ok, false);
  m.external.sleepFiring = false;
}

// foobar2000 semantics: is_muted() == (get_volume() == -100 dB), and 0 % maps to -100 dB,
// so after our own fade-out playback.getVolume() reports { volume: 0, muted: true }.
function mockFb2kEnv(opts = {}) {
  let vol = opts.vol ?? 72.5;
  let userMuted = false;
  let state = 'playing';
  const log = [];
  const call = async (name, args) => {
    if (name === 'playback.getVolume') {
      const muted = userMuted || vol <= 0;
      return { volume: muted ? 0 : vol, volumeDb: vol <= 0 ? -100 : 20 * Math.log10(vol / 100), muted, isMuted: muted };
    }
    if (name === 'playback.setVolume') {
      vol = args.volume;
      log.push(vol);
      return {};
    }
    if (name === 'playback.getState') return { state };
    throw new Error('unexpected call ' + name);
  };
  const ctl = createAudioFadeController({ call, fadeOutMs: 80, fadeInMs: 80, fallbackMs: 300 });
  return { ctl, get vol() { return vol; }, set vol(v) { vol = v; }, get state() { return state; }, set state(s) { state = s; }, log,
    observe() { ctl.observeVolume({ volume: vol, muted: vol <= 0 }); } };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function testFb2kMutedAtZeroStillFadesIn() {
  const m = mockFb2kEnv();
  m.observe();
  await m.ctl.beforeManualChange();
  assert.equal(m.vol, 0, 'faded out to 0');
  await m.ctl.onTrackChanged();
  assert.equal(m.vol, 72.5, 'REGRESSION: fade-in must restore baseline even though volume 0 is reported as muted');
  assert.equal(m.ctl.state.owned, false);
}

async function testFb2kRapidSkips() {
  const m = mockFb2kEnv();
  m.observe();
  for (let i = 0; i < 3; i++) {
    await m.ctl.beforeManualChange();
    await wait(30);
    await m.ctl.onTrackChanged();
    await wait(20);
  }
  await wait(1200);
  assert.equal(m.vol, 72.5, 'rapid skips end at the user volume');
}

async function testFb2kNoTrackChangedFallback() {
  const m = mockFb2kEnv();
  m.observe();
  await m.ctl.beforeManualChange();
  assert.equal(m.vol, 0);
  await wait(1600); // no trackChanged ever arrives
  assert.equal(m.vol, 72.5, 'fallback restores the volume when trackChanged never comes');
}

async function testFb2kTrackChangedWhileNotPlaying() {
  const m = mockFb2kEnv();
  m.observe();
  await m.ctl.beforeManualChange();
  m.state = 'stopped';
  await m.ctl.onTrackChanged();
  m.state = 'playing';
  await m.ctl.onStateChanged();
  await wait(200);
  assert.equal(m.vol, 72.5, 'fade-in happens once playback is playing again');
}

async function testFb2kStuckSilentRecoveredOnNextSwitch() {
  const m = mockFb2kEnv();
  m.observe();
  m.vol = 0; // left silent by the old bug
  m.ctl.observeVolume({ volume: 72.5 });
  await m.ctl.beforeManualChange();
  await m.ctl.onTrackChanged();
  assert.equal(m.vol, 72.5, 'a volume stuck at 0 is recovered on the next track change');
}

async function testFb2kRealUserMuteRespected() {
  const m = mockFb2kEnv();
  m.vol = 0; // user muted / volume 0, no fade involved
  await m.ctl.beforeManualChange();
  await m.ctl.onTrackChanged();
  await wait(1300);
  assert.equal(m.vol, 0, 'user silence is left alone');
}

const tests = [
  ['basic fade out/in', testBasicFadeRoundTrip],
  ['rapid skip restore', testRapidSkipDoesNotTrapBaseline],
  ['manual volume cancel', testUserVolumeCancelsFade],
  ['muted skip', testMutedSkipsFade],
  ['toggle off', testToggleOffBypasses],
  ['end-of-track fade in', testEndOfTrackFadeIn],
  ['sleep timer conflict', testSleepTimerConflictSkips],
  ['fb2k muted-at-0% fade-in (regression)', testFb2kMutedAtZeroStillFadesIn],
  ['fb2k rapid skips', testFb2kRapidSkips],
  ['fb2k fallback without trackChanged', testFb2kNoTrackChangedFallback],
  ['fb2k trackChanged while not playing', testFb2kTrackChangedWhileNotPlaying],
  ['fb2k stuck-silent recovery', testFb2kStuckSilentRecoveredOnNextSwitch],
  ['fb2k user mute respected', testFb2kRealUserMuteRespected],
];

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log('ok:', name);
  } catch (e) {
    failed += 1;
    console.error('FAIL:', name, e);
  }
}
if (failed) process.exit(1);
console.log('All', tests.length, 'audio-fade tests passed.');