// SBDMA Phase 8 - G-17 light load generator (reproducible copy)
//
// Prerequisites:
//   1. Backend built and running locally against the synthetic test DB only,
//      e.g. port 3101:  node dist/main.js
//   2. An existing synthetic test user whose password is known. The Phase 8
//      drill used the existing `phase4_active` user with a temporary password
//      that was never written to disk or committed.
//
// Environment:
//   LOAD_BASE         default http://127.0.0.1:3101/api/v1
//   LOAD_USER         default phase4_active
//   LOAD_PW_TMP       required, temporary test password (never commit)
//   LOAD_DURATION     seconds, default 20
//   LOAD_CONCURRENCY  workers, default 5
//   LOAD_OUT          output directory, default current directory
//
// Scenario: 40% GET /me, 40% GET /inventory/accounts, 20% GET /health/live.
// Output: JSON summary (p50/p95/p99, RPS, error rate) + per-request CSV.
import { writeFileSync } from 'node:fs';

const BASE = process.env.LOAD_BASE ?? 'http://127.0.0.1:3101/api/v1';
const USER = process.env.LOAD_USER ?? 'phase4_active';
const PW = process.env.LOAD_PW_TMP;
const DURATION_S = Number(process.env.LOAD_DURATION ?? 20);
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY ?? 5);
const OUT = process.env.LOAD_OUT ?? '.';

if (!PW) {
  console.error('LOAD_PW_TMP missing');
  process.exit(1);
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function timed(url, init) {
  const t0 = performance.now();
  let status = 0;
  let ok = false;
  try {
    const res = await fetch(url, init);
    status = res.status;
    ok = res.ok;
    await res.arrayBuffer();
  } catch (e) {
    status = 0;
  }
  return { ms: performance.now() - t0, status, ok };
}

const startedAt = new Date().toISOString();

// 1) Login (not part of the measured steady-state population).
const loginT0 = performance.now();
const loginRes = await fetch(`${BASE}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: USER, password: PW }),
});
const loginMs = performance.now() - loginT0;
const loginJson = await loginRes.json().catch(() => ({}));
if (!loginRes.ok || !loginJson.accessToken) {
  console.error(`login failed http=${loginRes.status}`);
  process.exit(2);
}
const token = loginJson.accessToken;

const mix = [
  { name: 'me', weight: 0.4, url: `${BASE}/me`, auth: true },
  { name: 'inventory_accounts', weight: 0.4, url: `${BASE}/inventory/accounts`, auth: true },
  { name: 'health_live', weight: 0.2, url: `${BASE}/health/live`, auth: false },
];

function pick() {
  const r = Math.random();
  let acc = 0;
  for (const m of mix) {
    acc += m.weight;
    if (r <= acc) return m;
  }
  return mix[mix.length - 1];
}

const records = [];
const byName = new Map(mix.map((m) => [m.name, []]));
const statusCounts = new Map();
let issued = 0;
let errors = 0;
const deadline = performance.now() + DURATION_S * 1000;

async function worker() {
  while (performance.now() < deadline) {
    const target = pick();
    issued++;
    const headers = target.auth ? { Authorization: `Bearer ${token}` } : {};
    const r = await timed(target.url, { headers });
    if (!r.ok) errors++;
    const key = `${target.name}:${r.status}`;
    statusCounts.set(key, (statusCounts.get(key) ?? 0) + 1);
    records.push({ target: target.name, ms: r.ms, status: r.status });
    byName.get(target.name).push(r.ms);
  }
}

const t0 = performance.now();
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
const elapsedMs = performance.now() - t0;

const all = records.map((r) => r.ms).sort((a, b) => a - b);
const summary = {
  startedAt,
  base: BASE,
  durationSeconds: Number((elapsedMs / 1000).toFixed(2)),
  concurrency: CONCURRENCY,
  issued,
  errors,
  errorRatePct: Number(((errors / Math.max(1, issued)) * 100).toFixed(3)),
  rps: Number((issued / (elapsedMs / 1000)).toFixed(1)),
  login: { http: loginRes.status, ms: Number(loginMs.toFixed(1)) },
  latencyMs: {
    p50: Number(percentile(all, 50).toFixed(1)),
    p95: Number(percentile(all, 95).toFixed(1)),
    p99: Number(percentile(all, 99).toFixed(1)),
    mean: Number((all.reduce((a, b) => a + b, 0) / Math.max(1, all.length)).toFixed(1)),
    max: Number(all[all.length - 1].toFixed(1)),
  },
  perEndpoint: {},
  statusCounts: Object.fromEntries([...statusCounts.entries()].sort()),
};

for (const [name, arr] of byName) {
  const s = arr.sort((a, b) => a - b);
  summary.perEndpoint[name] = {
    count: s.length,
    p50: s.length ? Number(percentile(s, 50).toFixed(1)) : null,
    p95: s.length ? Number(percentile(s, 95).toFixed(1)) : null,
    max: s.length ? Number(s[s.length - 1].toFixed(1)) : null,
  };
}

const stamp = startedAt.replace(/[:.]/g, '-');
writeFileSync(`${OUT}/g17_load_summary_${stamp}.json`, JSON.stringify(summary, null, 2));
writeFileSync(
  `${OUT}/g17_load_requests_${stamp}.csv`,
  'target,status,ms\n' + records.map((r) => `${r.target},${r.status},${r.ms.toFixed(2)}`).join('\n') + '\n',
);
writeFileSync(`${OUT}/g17_load_summary_latest.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
