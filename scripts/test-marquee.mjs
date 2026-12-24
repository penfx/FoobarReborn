#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../src/components/marquee/marquee.view.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(code, { window, document: { getElementById: () => null } });

// JSON round-trip: objects from the vm realm fail deepStrictEqual on prototype.
const actual = JSON.parse(JSON.stringify(window.__amvMarquee.timing(200)));

assert.equal(actual.duration, 9000, '2s pause + 200px at 40px/s + 2s pause');
assert.deepEqual(actual.keyframes.map((k) => k.offset), [0, 2000 / 9000, 7000 / 9000, 1]);
assert.deepEqual(
  actual.keyframes.map((k) => k.transform),
  ['translateX(0px)', 'translateX(0px)', 'translateX(-200px)', 'translateX(-200px)'],
);

console.log('test-marquee: ok');
