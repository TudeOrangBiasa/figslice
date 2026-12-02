#!/usr/bin/env node
// Read-only readiness probe. Exit 0 drivable, 2 NOT READY.
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
let port = 3891;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
}

const problems = [];
const notes = [];
const root = process.cwd();

const nodeMajor = Number(process.versions.node.split('.')[0]);
const nodeMinorPatch = process.versions.node.split('.').slice(1).map(Number);
const nodeOk = nodeMajor > 22 || (nodeMajor === 22 && (nodeMinorPatch[0] ?? 0) >= 12);
if (!nodeOk) problems.push(`node ${process.versions.node} < 22.12`);
else notes.push(`node ${process.versions.node} ok`);

const pnpm = spawnSync('pnpm', ['--version'], { encoding: 'utf8' });
if (pnpm.status !== 0) problems.push('pnpm not on PATH');
else notes.push(`pnpm ${String(pnpm.stdout).trim()} ok`);

const need = [
  'packages/protocol',
  'packages/pruner',
  'packages/verify',
  'packages/bridge',
  'packages/plugin',
  'packages/sdk',
  'packages/cli',
  'fixtures/html/pricing-card-exact.html',
  'fixtures/html/pricing-card-drift.html',
  'fixtures/figma/pricing-card.raw.json',
];
for (const p of need) {
  if (!existsSync(path.join(root, p))) problems.push(`missing ${p}`);
}
if (!problems.some((p) => p.startsWith('missing'))) notes.push('packages+fixtures present');

const chromiumHits = [
  path.join(os.homedir(), '.cache/ms-playwright'),
  path.join(root, '.playwright'),
].filter((p) => existsSync(p));
if (chromiumHits.length === 0) notes.push('playwright chromium cache not seen (run figslice init at M5)');
else notes.push(`playwright cache: ${chromiumHits[0]}`);

function probePort(p) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port: p });
    s.once('connect', () => { s.end(); resolve(true); });
    s.once('error', () => resolve(false));
    setTimeout(() => { s.destroy(); resolve(false); }, 1500);
  });
}

function fetchHealth(p) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: p, path: '/health', timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.once('error', (e) => resolve({ error: e.message }));
    req.once('timeout', () => { req.destroy(); resolve({ error: 'timeout' }); });
  });
}

const open = await probePort(port);
notes.push(open ? `port ${port} open` : `port ${port} closed`);
const pidFile = process.env.FIGSLICE_PID_FILE ?? path.join(root, '.figslice/.serve.pid');
if (existsSync(pidFile)) {
  const raw = readFileSync(pidFile, 'utf8').trim();
  const pid = Number(raw);
  let alive = false;
  try {
    // Signal 0 probes liveness without touching the process.
    alive = Number.isInteger(pid) && pid > 0 && process.kill(pid, 0) === undefined;
  } catch {
    alive = false;
  }
  if (alive) notes.push(`serve PID ${pid} alive (owns this checkout's bridge)`);
  else problems.push(`stale serve PID file (pid '${raw}' dead); remove it before serving`);
}
if (open && existsSync(path.join(root, 'packages/bridge'))) {
  const h = await fetchHealth(port);
  if (h.error) problems.push(`bridge /health unreachable: ${h.error}`);
  else {
    try {
      const j = JSON.parse(h.body);
      if (typeof j.ok !== 'boolean') problems.push('bridge /health shape bad (ok missing)');
      else notes.push(`bridge /health ok=${j.ok} pluginConnected=${j.pluginConnected ?? '?'}`);
    } catch {
      problems.push('bridge /health not JSON');
    }
  }
}

for (const n of notes) console.log(`ok: ${n}`);
for (const p of problems) console.log(`missing: ${p}`);
if (problems.length > 0) {
  console.log('doctor: NOT READY');
  process.exit(2);
}
console.log('doctor: READY');
