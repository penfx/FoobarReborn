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

const tests = [
  ['basic fade out/in', testBasicFadeRoundTrip],
  ['rapid skip restore', testRapidSkipDoesNotTrapBaseline],
  ['manual volume cancel', testUserVolumeCancelsFade],
  ['muted skip', testMutedSkipsFade],
  ['toggle off', testToggleOffBypasses],
  ['end-of-track fade in', testEndOfTrackFadeIn],
  ['sleep timer conflict', testSleepTimerConflictSkips],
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