#!/usr/bin/env node
/** Windows install.ps1 — Python embed installer hardening (Unblock, probe diagnostics, fallback). */
import { readFileSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';

const root = path.resolve(import.meta.dirname, '..');
const ps1Path = path.join(root, 'install.ps1');
const ps1 = readFileSync(ps1Path, 'utf8');

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!ps1.includes('Invoke-AmvPythonProbe')) fail('missing Invoke-AmvPythonProbe');
if (!ps1.includes('Unblock-AmvPath')) fail('missing Unblock-AmvPath');
if (!ps1.includes('Unblock-File')) fail('missing Unblock-File call');
if (!ps1.includes('Repair-AmvPythonPth')) fail('missing Repair-AmvPythonPth');
if (!ps1.includes('Ensure-AmvEmbedVcRuntime')) fail('missing Ensure-AmvEmbedVcRuntime');
if (!ps1.includes('python-3.12.10-embed-amd64.zip')) fail('missing Python 3.12.10 embed fallback');
if (!ps1.includes('Get-AmvPythonFailureHint')) fail('missing VC++ redistributable hint helper');
if (!ps1.includes('Format-AmvPythonProbeFailure')) fail('missing probe failure formatter');
if (!/Mã thoát:/.test(ps1)) fail('probe failure must surface exit code');
if (!ps1.includes('52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964')) {
  fail('missing Python 3.14.11 embed SHA-256');
}
if (!ps1.includes('3a2c811dd1b6eb2b30a56e13be6aac4e4bcd99342b315d9255fcd83bcd2f814f')) {
  fail('missing Python 3.12.10 embed SHA-256');
}

const parsePwsh = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], {
  encoding: 'utf8',
});
if (parsePwsh.status === 0) {
  const escaped = ps1Path.replace(/'/g, "''");
  const parseCmd =
    "$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('" +
    escaped +
    "',[ref]$t,[ref]$e);if($e.Count -gt 0){$e|ForEach-Object{$_.Message};exit 1}";
  const pr = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', parseCmd], {
    encoding: 'utf8',
  });
  if (pr.status !== 0) {
    fail('install.ps1 PowerShell parse error: ' + (pr.stdout || '') + (pr.stderr || ''));
  }
}

console.log('test-install-ps1: ok');