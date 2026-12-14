#!/usr/bin/env node
/**
 * End-to-end check of the whole pipeline against a TEST server: sign up (or log in) a test user, create and start
 * evaluations with the built-in mock model, wait for them to finish and report their results.
 *
 *   node scripts/e2e-check.mjs [--base http://localhost:4100] [--suites smoke,code] [--limit 3]
 *
 * Run it only against a test server with a copied database (scripts/copy-test-db.mjs), never against the real one:
 * it creates a user "tester" and evaluations named "e2e check …". It refuses port 4000 unless --force is given.
 * Each run writes a job folder to runtime/outputs/jobs/ and a log to runtime/logs/ — delete them afterwards.
 * The mock model answers randomly, so scores near 0 are expected; what matters is status "completed" and one
 * result per suite entry.
 */
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('--base', 'http://localhost:4100');
const SUITES = opt('--suites', 'smoke,code').split(',');
const LIMIT = Number(opt('--limit', '3'));
if (/:4000\b/.test(BASE) && !args.includes('--force')) {
  console.error('refusing to run against port 4000 (the real dashboard); use a test server or pass --force');
  process.exit(2);
}

let cookie = '';
async function api(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${t.slice(0, 200)}`);
  return j;
}
const list = (x) => (Array.isArray(x) ? x : x.items || x.models || x.suites || x.data || []);

for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); }
try { await api('POST', '/api/auth/signup', { username: 'tester', password: 'tester-pass-1', displayName: 'Tester' }); }
catch { await api('POST', '/api/auth/login', { username: 'tester', password: 'tester-pass-1' }); }
const models = list(await api('GET', '/api/models?pageSize=500'));
const suites = list(await api('GET', '/api/suites?pageSize=500'));
const mock = models.find((m) => m.name === 'mock');
if (!mock) throw new Error('mock model profile not found (Models → Sync from project)');

let ok = true;
for (const sname of SUITES) {
  const suite = suites.find((s) => s.name === sname);
  if (!suite) throw new Error(`suite not found: ${sname}`);
  const t0 = Date.now();
  const ev = await api('POST', '/api/evaluations', { model: mock._id, suite: suite._id, name: `e2e check ${sname}`, start: true, options: { limit: LIMIT, startMock: true } });
  let cur = ev;
  while (!['completed', 'error', 'cancelled'].includes(cur.status) && Date.now() - t0 < 15 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 3000));
    cur = await api('GET', `/api/evaluations/${ev._id}`);
    if (cur.evaluation) cur = cur.evaluation;
  }
  const res = await api('GET', `/api/evaluations/${ev._id}/results`).catch(() => ({}));
  const entries = list(res.entries || res.results || res);
  const pass = cur.status === 'completed' && entries.length > 0;
  ok = ok && pass;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${sname}: ${cur.status} in ${Math.round((Date.now() - t0) / 1000)} s, ${entries.length} entries` +
    ` (${entries.map((e) => e.entry || e.name).join(', ')})\n      job folder: ${cur.jobDir || '-'}`);
}
process.exit(ok ? 0 : 1);
