#!/usr/bin/env node
/**
 * Assemble src/ → webview-ui/AppleMusicVinyl/index.html (and CD copy).
 * Zero dependencies. --check verifies both outputs match the assembly from src/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_A = path.join(ROOT, 'webview-ui/AppleMusicVinyl/index.html');
const OUT_B = path.join(ROOT, 'AppleMusicCD/webview-ui/AppleMusicVinyl/index.html');
const MANIFEST_PATH = path.join(ROOT, 'src/build.manifest.json');
const STREAM_PROXY_PY = path.join(ROOT, 'scripts/amv_stream_proxy.py');
const LOCAL_WALK_PY = path.join(ROOT, 'scripts/amv_local_walk.py');
const YOUTUBE_PY = path.join(ROOT, 'scripts/amv_youtube.py');
const MARKER = 'AMV_VERSION (synced by scripts/update-ota-manifest.sh)';

const checkMode = process.argv.includes('--check');

export function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
}

export function listConsumedSourcePaths(manifest = loadManifest()) {
  const paths = new Set();
  for (const key of ['headScript', 'css', 'i18nScript', 'mainScript', 'otaScript']) {
    for (const rel of manifest[key] || []) paths.add(rel.replace(/\\/g, '/'));
  }
  return paths;
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readParts(rels) {
  return rels.map((rel) => read(rel)).join('');
}

function streamProxyB64Line() {
  const py = fs.readFileSync(STREAM_PROXY_PY);
  return `  const STREAM_PROXY_B64 = ${JSON.stringify(py.toString('base64'))};`;
}

function injectStreamProxy(js) {
  const line = streamProxyB64Line();
  const re = /^  const STREAM_PROXY_B64 = .*;$/m;
  if (re.test(js)) return js.replace(re, line);
  return js;
}

function injectLocalWalkPy(js) {
  const py = fs.readFileSync(LOCAL_WALK_PY, 'utf8');
  const line = `  const AMV_LOCAL_WALK_PY = ${JSON.stringify(py)};`;
  const re = /^  const AMV_LOCAL_WALK_PY = .*;.*$/m;
  if (!re.test(js)) throw new Error('AMV_LOCAL_WALK_PY placeholder not found');
  return js.replace(re, () => line);
}

function injectYoutubePy(js) {
  const py = fs.readFileSync(YOUTUBE_PY, 'utf8');
  const line = `  const AMV_YOUTUBE_PY = ${JSON.stringify(py)};`;
  const re = /^  const AMV_YOUTUBE_PY = .*;.*$/m;
  if (!re.test(js)) throw new Error('AMV_YOUTUBE_PY placeholder not found');
  return js.replace(re, () => line);
}

function wrapScript(inner) {
  return `<script>\n${injectStreamProxy(inner)}</script>\n`;
}

export function assemble(manifest = loadManifest()) {
  let out = '';
  out += read('src/template-prefix.html');
  out += readParts(manifest.headScript);
  out += read('src/template-after-head-script.html');
  out += readParts(manifest.css);
  out += read('src/template-after-style.html');
  out += read('src/shell/body.html');
  out += wrapScript(readParts(manifest.i18nScript));
  out += read('src/shell/body-after-i18n.html');
  out += wrapScript(injectYoutubePy(injectLocalWalkPy(readParts(manifest.mainScript))));
  out += wrapScript(readParts(manifest.otaScript));
  out += read('src/template-suffix.html');
  return out;
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

const built = assemble();
const builtBuf = Buffer.from(built, 'utf8');

if (checkMode) {
  let ok = true;
  for (const target of [OUT_A, OUT_B]) {
    if (!fs.existsSync(target)) {
      console.error('check: missing', target);
      ok = false;
      continue;
    }
    const cur = fs.readFileSync(target);
    if (cur.length !== builtBuf.length || !cur.equals(builtBuf)) {
      console.error('check: mismatch', target, 'disk', cur.length, 'built', builtBuf.length);
      ok = false;
      let i = 0;
      const max = Math.min(cur.length, builtBuf.length);
      for (; i < max; i++) if (cur[i] !== builtBuf[i]) break;
      console.error(
        '  first diff at byte',
        i,
        'disk',
        JSON.stringify(cur.subarray(i, i + 48).toString('utf8')),
        'built',
        JSON.stringify(builtBuf.subarray(i, i + 48).toString('utf8'))
      );
    }
  }
  if (!read('src/core/store.version.js').includes(MARKER)) {
    console.error('check: AMV_VERSION marker missing in store.version.js');
    ok = false;
  }
  process.exit(ok ? 0 : 1);
}

fs.mkdirSync(path.dirname(OUT_A), { recursive: true });
fs.mkdirSync(path.dirname(OUT_B), { recursive: true });
fs.writeFileSync(OUT_A, built);
fs.writeFileSync(OUT_B, built);
console.log('build-skin: wrote', OUT_A, 'and', OUT_B, 'sha256=', sha256(builtBuf));