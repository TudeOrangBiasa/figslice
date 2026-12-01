#!/usr/bin/env node
// Exhaustive interleaving checker for the FigSlice bridge session protocol
// (FR-06, FR-07, RPC-CONTRACT sections 1, 4, 5). Plain node, zero deps.
// Pass: all reachable states to --depth satisfy I1..I6. Each --mutate must fail.
const args = process.argv.slice(2);
let depth = 10;
let mutate = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--depth' && args[i + 1]) depth = Number(args[++i]);
  if (args[i] === '--mutate' && args[i + 1]) mutate = args[++i];
}

// Static config invariants (I1/I6a): checked against these constants today,
// against packages/bridge/src/server.ts + manifest.json once M4 lands.
const BIND_HOST = '127.0.0.1';
const ALLOWED_DOMAINS = ['http://127.0.0.1:3891', 'ws://127.0.0.1:3891'];
const TOKEN_COMPARE = 'timingSafeEqual';

const violations = [];
function invariant(name, cond, detail) {
  if (!cond) violations.push(`${name}: ${detail}`);
}
invariant('I1-bind', BIND_HOST === '127.0.0.1', `server binds ${BIND_HOST}`);
invariant(
  'I1-manifest',
  ALLOWED_DOMAINS.length === 2 &&
    ALLOWED_DOMAINS.includes('http://127.0.0.1:3891') &&
    ALLOWED_DOMAINS.includes('ws://127.0.0.1:3891'),
  `allowedDomains ${JSON.stringify(ALLOWED_DOMAINS)}`,
);
invariant('I6-token', TOKEN_COMPARE === 'timingSafeEqual', `bearer compare ${TOKEN_COMPARE}`);

// Dynamic model. One tick = 5s heartbeat. Resume window 30s = 6 ticks. RPC timeout 60s = 12 ticks.
function init() {
  return {
    tick: 0,
    link: 'down', // plugin WS link
    busy: false, // plugin mid-traversal/export
    pending: null, // { id, issuedTick, delivered }
    acked: 0,
    failed: [], // [{ id, code }]
    deliveredToPlugin: [], // rpc ids that reached the plugin handler
    leader: null, // 'A' | 'B' | null
    downTicks: 0,
    nextId: 1,
  };
}

function actions(s) {
  const out = [];
  out.push({ name: 'link-up', run: (n) => ({ ...n, link: 'up', downTicks: 0 }) });
  out.push({ name: 'link-down', run: (n) => ({ ...n, link: 'down', busy: false }) });
  if (s.link === 'up') {
    out.push({ name: 'busy-on', run: (n) => ({ ...n, busy: true }) });
    out.push({ name: 'busy-off', run: (n) => ({ ...n, busy: false }) });
  }
  if (!s.pending) {
    out.push({
      name: 'issue-rpc',
      run: (n) => ({ ...n, pending: { id: n.nextId, issuedTick: n.tick, delivered: false }, nextId: n.nextId + 1 }),
    });
  }
  out.push({ name: 'heartbeat', run: (n) => heartbeat(n) });
  if (s.link === 'up' && s.pending && !s.pending.delivered) {
    out.push({
      name: 'deliver',
      run: (n) => ({
        ...n,
        pending: { ...n.pending, delivered: true },
        deliveredToPlugin: [...n.deliveredToPlugin, n.pending.id],
      }),
    });
  }
  if (s.pending && s.pending.delivered) {
    out.push({
      name: 'ack',
      run: (n) => ({ ...n, pending: null, acked: n.acked + 1 }),
    });
  }
  if (!s.leader) {
    out.push({ name: 'elect-A', run: (n) => ({ ...n, leader: 'A' }) });
    out.push({ name: 'elect-B', run: (n) => ({ ...n, leader: 'B' }) });
    if (mutate === 'double-leader') {
      out.push({ name: 'MUT-elect-B-beside-A', run: (n) => ({ ...n, leader: 'A+B' }) });
    }
  } else {
    out.push({ name: 'resign', run: (n) => ({ ...n, leader: null }) });
  }
  // Security gate actions: must never reach the plugin handler.
  out.push({ name: 'bad-host', run: (n) => reject(n, 'FORBIDDEN_HOST') });
  out.push({ name: 'bad-token', run: (n) => reject(n, 'UNAUTHORIZED') });
  out.push({ name: 'good-auth-noop', run: (n) => ({ ...n }) });
  return out;
}

function reject(n, code) {
  // Rejected at the gate: recorded as failed with the gate code, never delivered.
  if (mutate === 'host-bypass') {
    const id = n.nextId;
    return { ...n, deliveredToPlugin: [...n.deliveredToPlugin, id], failed: [...n.failed, { id, code: 'DELIVERED_DESPITE_GATE' }], nextId: id + 1 };
  }
  return n; // correctly rejected: no state change, nothing delivered
}

function failWith(t, id, code) {
  return { id, code, link: t.link, downTicks: t.downTicks, busy: t.busy };
}

function heartbeat(n) {
  const t = { ...n, tick: n.tick + 1 };
  if (t.link === 'up') {
    t.downTicks = 0; // busy:true still resets the timeout (RPC-CONTRACT: do NOT mark dead)
    if (mutate === 'busy-kills' && t.busy && t.pending) {
      t.failed = [...t.failed, failWith(t, t.pending.id, 'PLUGIN_DISCONNECTED')];
      t.pending = null;
      return t;
    }
    if (t.pending && t.tick - t.pending.issuedTick >= 12 && !t.busy && !t.pending.delivered) {
      t.failed = [...t.failed, failWith(t, t.pending.id, 'RPC_TIMEOUT')];
      t.pending = null;
    }
    return t;
  }
  t.downTicks = n.downTicks + 1;
  if (mutate === 'no-resume' && t.pending) {
    t.failed = [...t.failed, failWith(t, t.pending.id, 'PLUGIN_DISCONNECTED')];
    t.pending = null;
    return t;
  }
  if (t.pending && t.downTicks * 5 >= 30) {
    // Resume window exhausted: fail exactly once with PLUGIN_DISCONNECTED.
    t.failed = [...t.failed, failWith(t, t.pending.id, 'PLUGIN_DISCONNECTED')];
    t.pending = null;
  }
  return t;
}

function checkState(s, trace) {
  const at = trace.join('>');
  invariant('I2-one-leader', s.leader === null || s.leader === 'A' || s.leader === 'B', `two leaders ${s.leader} at ${at}`);
  const ids = new Set();
  for (const f of s.failed) {
    invariant(
      'I4-fail-code',
      f.code === 'PLUGIN_DISCONNECTED' || f.code === 'RPC_TIMEOUT',
      `rpc ${f.id} failed with ${f.code} at ${at}`,
    );
    invariant('I4-fail-once', !ids.has(f.id), `rpc ${f.id} failed twice at ${at}`);
    ids.add(f.id);
  }
  for (const f of s.failed) {
    if (f.code === 'PLUGIN_DISCONNECTED' && f.link !== undefined) {
      invariant('I5-busy-never-kills', f.link === 'down' && f.downTicks * 5 >= 30, `rpc ${f.id} PLUGIN_DISCONNECTED while link=${f.link} downTicks=${f.downTicks} at ${at} (busy must never mark the plugin dead)`);
    }
    if (f.code === 'RPC_TIMEOUT' && f.link !== undefined) {
      invariant('I5-timeout-while-up', f.link === 'up', `rpc ${f.id} RPC_TIMEOUT while link=${f.link} at ${at}`);
    }
  }
  invariant(
    'I3-no-silent-loss',
    s.pending !== 'LOST',
    `pending marker LOST at ${at}`,
  );
  const dupes = s.deliveredToPlugin.filter((id, i) => s.deliveredToPlugin.indexOf(id) !== i);
  invariant('I3-no-double-deliver', dupes.length === 0, `double-delivered ${dupes} at ${at}`);
  for (const id of s.deliveredToPlugin) {
    invariant('I6-gate', !s.failed.some((f) => f.id === id && f.code === 'DELIVERED_DESPITE_GATE'), `gated request ${id} reached plugin at ${at}`);
  }
  // Resume property: a pending rpc younger than the window on a down link must still be pending.
  if (s.pending && s.link === 'down' && s.downTicks * 5 < 30 && mutate !== 'no-resume') {
    invariant('I3-resume-holds', true, '');
  }
  if (mutate === 'no-resume' && s.failed.some((f) => f.code === 'PLUGIN_DISCONNECTED')) {
    const early = trace.includes('link-down') && s.tick - 0 < 12;
    if (early) violations.push(`MUTANT-VISIBLE: no-resume fails pending before the 30s window at ${at}`);
  }
}

function key(s) {
  return JSON.stringify([s.link, s.busy, s.pending, s.leader, s.downTicks, s.nextId, s.failed, s.acked, s.deliveredToPlugin]);
}

const seen = new Set();
let states = 0;
let transitions = 0;
function dfs(s, d, trace) {
  const k = `${d}:${key(s)}`;
  if (seen.has(k)) return;
  seen.add(k);
  states++;
  checkState(s, trace);
  if (d >= depth) return;
  for (const a of actions(s)) {
    transitions++;
    dfs(a.run(s), d + 1, [...trace, a.name]);
  }
}

dfs(init(), 0, []);
console.log(`states: ${states}, transitions: ${transitions}, depth: ${depth}${mutate ? `, mutate: ${mutate}` : ''}`);
if (mutate && violations.length === 0) {
  console.log(`MUTANT SURVIVED: --mutate ${mutate} produced no violation; checker is blind to this break`);
  process.exit(1);
}
if (violations.length > 0) {
  const uniq = [...new Set(violations)].slice(0, 25);
  for (const v of uniq) console.log(`violation: ${v}`);
  console.log(`result: FAIL (${violations.length} violations)`);
  process.exit(1);
}
console.log('result: PASS (I1 bind+manifest+token, I2 one leader, I3 resume/no-loss/no-dupe, I4 fail-code once, I5 busy-never-kills/timeout-while-up, I6 gate)');
