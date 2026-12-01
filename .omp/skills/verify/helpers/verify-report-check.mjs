#!/usr/bin/env node
// Validates a figslice VerifyReport JSON file. Exit 0 self-consistent, 1 contradictions.
// Prints the CLI exit code the report maps to (0 pass, 1 drift, 2 error).
import { readFileSync, existsSync } from 'node:fs';

const [file, ...rest] = process.argv.slice(2);
let threshold = 96;
let requireArtifacts = false;
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--threshold' && rest[i + 1]) threshold = Number(rest[++i]);
  if (rest[i] === '--require-artifacts') requireArtifacts = true;
}
if (!file) {
  console.log('usage: verify-report-check.mjs <report.json> [--threshold 96] [--require-artifacts]');
  process.exit(1);
}

const fail = [];
const warn = [];
let raw;
try {
  raw = readFileSync(file, 'utf8');
} catch (e) {
  console.log(`error: cannot read ${file}: ${e.message}`);
  console.log('cliExit: 2');
  process.exit(1);
}
let r;
try {
  r = JSON.parse(raw);
} catch (e) {
  console.log(`contradiction: stdout is not pure JSON: ${e.message}`);
  console.log('cliExit: 2');
  process.exit(1);
}

for (const k of ['status', 'dfs', 'metrics', 'strategy', 'artifacts', 'drifts']) {
  if (!(k in r)) fail.push(`missing key ${k}`);
}
if (!['DONE', 'ACTION_REQUIRED'].includes(r.status)) fail.push(`bad status ${JSON.stringify(r.status)}`);
if (!['FULL_REWRITE', 'SURGICAL_PATCH', 'NONE'].includes(r.strategy)) fail.push(`bad strategy ${JSON.stringify(r.strategy)}`);
if (typeof r.dfs !== 'number' || r.dfs < 0 || r.dfs > 100) fail.push(`bad dfs ${JSON.stringify(r.dfs)}`);
const m = r.metrics ?? {};
for (const k of ['ssim', 'pixelDiffRatio', 'colorDeltaEAvg', 'highSeverityDrifts']) {
  if (typeof m[k] !== 'number') fail.push(`bad metrics.${k}`);
}
if (!Array.isArray(r.drifts)) fail.push('drifts is not an array');
else {
  if (r.drifts.length > 25) fail.push(`drifts capped at 25, got ${r.drifts.length}`);
  const sevRank = { high: 0, medium: 1, low: 2 };
  r.drifts.forEach((d, i) => {
    for (const k of ['nodeName', 'selector', 'property', 'expected', 'actual', 'severity', 'verdict']) {
      if (!(k in d)) fail.push(`drifts[${i}] missing ${k}`);
    }
    if (!['high', 'medium', 'low'].includes(d.severity)) fail.push(`drifts[${i}] bad severity`);
    if (!['PASS', 'DRIFT', 'HARDCODED', 'VARIANT', 'MISSING'].includes(d.verdict)) fail.push(`drifts[${i}] bad verdict`);
    if (i > 0) {
      const prev = r.drifts[i - 1];
      if ((sevRank[d.severity] ?? 9) < (sevRank[prev.severity] ?? 9)) fail.push('drifts not sorted by severity desc');
    }
  });
}

// FR-15 consistency: NONE/DONE iff dfs>=threshold AND high===0; FULL_REWRITE iff dfs<70.
const high = m.highSeverityDrifts;
if (typeof r.dfs === 'number' && typeof high === 'number') {
  const expectDone = r.dfs >= threshold && high === 0;
  if (expectDone && (r.status !== 'DONE' || r.strategy !== 'NONE')) {
    fail.push(`dfs ${r.dfs} with high=${high} must be DONE/NONE at threshold ${threshold}`);
  }
  if (!expectDone && r.status !== 'ACTION_REQUIRED') {
    fail.push(`dfs ${r.dfs} with high=${high} must be ACTION_REQUIRED at threshold ${threshold}`);
  }
  if (r.dfs < 70 && r.strategy === 'SURGICAL_PATCH' && r.status === 'ACTION_REQUIRED') {
    warn.push('dfs<70 usually FULL_REWRITE; SURGICAL_PATCH allowed only with justification');
  }
  if (r.dfs < 70 && !['FULL_REWRITE', 'SURGICAL_PATCH'].includes(r.strategy)) {
    fail.push('dfs<70 must be FULL_REWRITE or justified SURGICAL_PATCH');
  }
  if (r.dfs >= 70 && r.dfs < threshold && r.strategy === 'FULL_REWRITE' && r.status === 'ACTION_REQUIRED') {
    warn.push('mid-range dfs with FULL_REWRITE: confirm rewrite is cheaper than patch');
  }
}

// Token budget + base64 purity (NFR-01, AGENTS.md guardrail).
if (/data:(image|application)\/[^;]+;base64/i.test(raw)) fail.push('report embeds base64 image data; write PNGs to disk and return paths');
const tokens = Math.ceil(raw.length / 4);
console.log(`tokens: ~${tokens} (chars ${raw.length} / 4, budget < 2000)`);
if (tokens >= 2000) fail.push(`report exceeds 2000-token budget (~${tokens})`);

const art = r.artifacts ?? {};
for (const k of ['refPng', 'implPng', 'heatmapPng']) {
  if (typeof art[k] !== 'string' || art[k].length === 0) fail.push(`artifacts.${k} missing`);
  else if (requireArtifacts && !existsSync(art[k])) fail.push(`artifact missing on disk: ${art[k]}`);
}
if (!Array.isArray(art.cropPairs)) fail.push('artifacts.cropPairs is not an array');
else if (requireArtifacts) {
  for (const p of art.cropPairs) {
    if (typeof p !== 'string' || !existsSync(p)) fail.push(`crop pair missing on disk: ${p}`);
  }
}

for (const w of warn) console.log(`warn: ${w}`);
for (const f of fail) console.log(`contradiction: ${f}`);
if (fail.length > 0) {
  console.log('cliExit: 2');
  process.exit(1);
}
console.log(`cliExit: ${r.status === 'DONE' ? 0 : 1}`);
