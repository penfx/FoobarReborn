#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
function loadManifest() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'src/build.manifest.json'), 'utf8'));
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const TOKENS = 'src/core/tokens.css';

const COLOR_ALLOW_FILES = new Set([
  'src/components/vinyl-disc/vinyl-disc.css',
  'src/components/mini-cd/mini-cd.css',
]);

const DISC_SELECTORS = ['#disc', '#fallback', '.grooves', '.rim', '.labelRing', '.sheen', '.hole'];

const SPACE_PROPS = /^(padding|margin|gap|row-gap|column-gap)(-(top|right|bottom|left))?$/;

function walkCss(dir, base = 'src') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    const rel = path.join(base, ent.name).replace(/\\/g, '/');
    if (ent.isDirectory()) out.push(...walkCss(p, rel));
    else if (ent.name.endsWith('.css')) out.push(rel);
  }
  return out;
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitRules(css) {
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    rules.push({ selector: m[1].trim(), body: m[2] });
  }
  return rules;
}

function decls(body) {
  return body.split(';').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf(':');
    if (i < 0) return null;
    return { prop: s.slice(0, i).trim().toLowerCase(), value: s.slice(i + 1).trim() };
  }).filter(Boolean);
}

function isDiscRule(selector) {
  return DISC_SELECTORS.some((s) => selector.includes(s));
}

function findLiterals(value) {
  const hits = [];
  const hex = value.match(/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g) || [];
  hits.push(...hex);
  const re = /rgba?\(/g;
  let m;
  while ((m = re.exec(value))) {
    let i = m.index + m[0].length;
    let depth = 1;
    while (i < value.length && depth) {
      if (value[i] === '(') depth++;
      else if (value[i] === ')') depth--;
      i++;
    }
    const fn = value.slice(m.index, i);
    if (!/^rgba?\(\s*var\(/.test(fn)) hits.push(fn);
  }
  return hits;
}

function spaceHasRawPx(value) {
  if (/var\(--amv-/.test(value) && !/(^|[\s,(])-?[0-9.]+px/.test(value.replace(/var\(--amv-[^)]+\)/g, ''))) {
    return false;
  }
  return /(^|[\s,(])-?[0-9.]+px/.test(value);
}

function isAllowedCenterMargin(prop, value) {
  if (!prop.startsWith('margin')) return false;
  const v = value.replace(/\s+/g, '');
  return v === '-5px' || v === '-22px' || v === '-4px' || v === '-8px' || v === '-2px'
    || v.includes('-15.5%') || v.includes('-1.6%') || v.includes('-3.5%');
}

const manifest = loadManifest();
assert.ok(manifest.css.includes(TOKENS), 'manifest.css must include src/core/tokens.css');
assert.equal(manifest.css[0], TOKENS, 'tokens.css must be first in manifest.css');
assert.equal(manifest.css[1], 'src/core/base.css', 'base.css must follow tokens.css');
assert.ok(fs.existsSync(path.join(ROOT, TOKENS)), 'src/core/tokens.css must exist');

const tokensCss = fs.readFileSync(path.join(ROOT, TOKENS), 'utf8');
for (const name of ['--amv-space-1', '--amv-space-2', '--amv-radius-m', '--amv-font-m', '--amv-bg', '--amv-fg', '--accent', '--accent-rgb']) {
  assert.ok(tokensCss.includes(name), `tokens.css missing ${name}`);
}

const colorFails = [];
const spaceFails = [];

for (const rel of walkCss(SRC)) {
  if (rel === TOKENS) continue;
  const css = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  const colorAllowedFile = COLOR_ALLOW_FILES.has(rel);
  for (const rule of splitRules(css)) {
    const colorAllowed = colorAllowedFile
      || (rel === 'src/components/player-controls/player-controls.css' && isDiscRule(rule.selector));
    for (const d of decls(rule.body)) {
      if (!colorAllowed) {
        const mask = d.prop === 'mask-image' || d.prop === '-webkit-mask-image';
        const hits = findLiterals(d.value).filter((h) => !(mask && /^#0{3,8}$/i.test(h)));
        if (hits.length) colorFails.push(`${rel} ${rule.selector} { ${d.prop}: ${d.value} } -> ${hits.join(', ')}`);
      }
      if (SPACE_PROPS.test(d.prop) && spaceHasRawPx(d.value) && !isAllowedCenterMargin(d.prop, d.value)) {
        spaceFails.push(`${rel} ${rule.selector} { ${d.prop}: ${d.value} }`);
      }
    }
  }
}

assert.equal(colorFails.length, 0, `hardcoded colors remain:\n${colorFails.slice(0, 40).join('\n')}${colorFails.length > 40 ? `\n... ${colorFails.length - 40} more` : ''}`);
assert.equal(spaceFails.length, 0, `raw px in padding/margin/gap:\n${spaceFails.slice(0, 40).join('\n')}${spaceFails.length > 40 ? `\n... ${spaceFails.length - 40} more` : ''}`);

console.log('test-design-tokens: ok');
