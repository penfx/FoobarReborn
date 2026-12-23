#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { assemble, listConsumedSourcePaths, loadManifest } from './build-skin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const OUT_A = path.join(ROOT, 'webview-ui/AppleMusicVinyl/index.html');
const OUT_B = path.join(ROOT, 'AppleMusicCD/webview-ui/AppleMusicVinyl/index.html');
const MARKER = 'AMV_VERSION (synced by scripts/update-ota-manifest.sh)';

function walkJsCss(dir, base = 'src') {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    const rel = path.join(base, ent.name).replace(/\\/g, '/');
    if (ent.isDirectory()) out.push(...walkJsCss(p, rel));
    else if (ent.name.endsWith('.js') || ent.name.endsWith('.css')) out.push(rel);
  }
  return out;
}

function assertNoGoldenDuplicates() {
  for (const rel of walkJsCss(SRC)) {
    assert.ok(!/\.golden\./i.test(path.basename(rel)), `duplicate golden file must not exist: ${rel}`);
  }
}

function assertAllSourcesConsumed() {
  const manifest = loadManifest();
  const consumed = listConsumedSourcePaths(manifest);
  const onDisk = new Set(walkJsCss(SRC));
  const unused = [...onDisk].filter((p) => !consumed.has(p)).sort();
  const missing = [...consumed].filter((p) => !onDisk.has(p)).sort();
  assert.equal(unused.length, 0, `unreferenced src files (add to build.manifest.json or remove):\n${unused.join('\n')}`);
  assert.equal(missing.length, 0, `manifest paths missing on disk:\n${missing.join('\n')}`);
}

function runCheck() {
  const r = spawnSync(process.execPath, ['scripts/build-skin.mjs', '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, `build-skin --check failed:\n${r.stderr}\n${r.stdout}`);
}

function cmpOutputs() {
  const a = fs.readFileSync(OUT_A);
  const b = fs.readFileSync(OUT_B);
  assert.ok(a.equals(b), 'both index.html copies must match');
  const built = Buffer.from(assemble(), 'utf8');
  assert.ok(a.equals(built), 'on-disk index.html must match assemble()');
}

function checkInlineScripts() {
  const html = fs.readFileSync(OUT_A, 'utf8');
  const re = /<script>([\s\S]*?)<\/script>/g;
  let n = 0;
  let m;
  while ((m = re.exec(html)) !== null) {
    n++;
    try {
      new vm.Script(m[1], { filename: `inline-script-${n}.js` });
    } catch (e) {
      assert.fail(`inline script #${n} syntax error: ${e.message}`);
    }
  }
  assert.ok(n >= 3, 'expected at least 3 inline script blocks');
}

function assertLogicViewSeparation() {
  const features = path.join(SRC, 'features');
  let logic = 0;
  let view = 0;
  for (const dir of fs.readdirSync(features)) {
    const d = path.join(features, dir);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d)) {
      if (f.endsWith('.logic.js')) logic++;
      if (f.endsWith('.view.js')) view++;
    }
  }
  assert.ok(logic >= 5, 'expected multiple *.logic.js under src/features/');
  assert.ok(view >= 2, 'expected multiple *.view.js under src/features/');
  assert.ok(fs.existsSync(path.join(ROOT, '.cursor/rules/foobar-architecture.mdc')));
  assert.ok(fs.existsSync(path.join(ROOT, 'AGENTS.md')));
  assert.ok(fs.readFileSync(path.join(SRC, 'core/store.version.js'), 'utf8').includes(MARKER));
}

function sha256File(p) {
  return createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

runCheck();
cmpOutputs();
checkInlineScripts();
assertNoGoldenDuplicates();
assertAllSourcesConsumed();
assertLogicViewSeparation();

console.log('test-build-skin: ok', {
  sha256: sha256File(OUT_A),
  bytes: fs.statSync(OUT_A).size,
});