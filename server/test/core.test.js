import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lineSplitter, parseErrorLine, parseProgressLine, parseTqdm } from '../src/services/progressParser.js';
import {
  choosePrimary, combine, mcnemarExact, pairedDifference, summarizeEntry, unpairedDifference,
} from '../src/services/stats.js';
import { cleanSuite, validateModelConfig, validateSuite } from '../src/services/evalkitSchema.js';
import { sameData, suiteYamlData } from '../src/services/yamlFiles.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DASHBOARD_ROOT } from '../src/config.js';
import { runtimeLayout, warmupRuntime } from '../src/services/runtime.js';

test('parses evalkit progress events', () => {
  const line = 'INFO evalkit.progress: EVALKIT_PROGRESS {"event": "task_done", "job_id": "j1", "task": "gsm8k", "n_tasks": 3, "n_done": 1, "remaining": ["a", "b"]}';
  const e = parseProgressLine(line);
  assert.equal(e.event, 'task_done');
  assert.equal(e.n_done, 1);
  assert.deepEqual(e.remaining, ['a', 'b']);
  assert.equal(parseProgressLine('INFO lm_eval: something else'), null);
  assert.equal(parseProgressLine('EVALKIT_PROGRESS {broken'), null);
});

test('parses tqdm bars and evalkit errors', () => {
  const bar = parseTqdm('Running loglikelihood requests:  40%|####      | 8/20 [00:02<00:03,  3.9it/s]');
  assert.deepEqual([bar.label, bar.done, bar.total, bar.eta], ['Running loglikelihood requests', 8, 20, '00:03']);
  assert.equal(parseTqdm('plain line'), null);
  assert.equal(parseErrorLine('error: no model config x'), 'no model config x');
});

test('splits \\n, \\r\\n and tqdm \\r redraws', () => {
  const got = [];
  const s = lineSplitter((l, cr) => got.push([l, cr]));
  s.push('a\r\nb\n 10%|x| 1/10\r 20%|x| 2/10\rc');
  s.end();
  assert.deepEqual(got, [['a', false], ['b', false], [' 10%|x| 1/10', true], [' 20%|x| 2/10', true], ['c', false]]);
});

test('headline metric follows evalkit preference', () => {
  const rows = [{ metric: 'acc', filter: 'none' }, { metric: 'acc_norm', filter: 'none' }];
  assert.equal(choosePrimary(rows).metric, 'acc_norm');
  const gen = [{ metric: 'exact_match', filter: 'flexible-extract' }, { metric: 'exact_match', filter: 'strict-match' }];
  assert.equal(choosePrimary(gen).filter, 'strict-match');
});

test('entry score is size-weighted with combined stderr', () => {
  const c = combine([{ value: 1, stderr: 0.1, n_evaluated: 100, n_total: 100 }, { value: 0, stderr: 0.2, n_evaluated: 300, n_total: 300 }]);
  assert.equal(c.value, 0.25);
  assert.ok(Math.abs(c.stderr - Math.sqrt(0.25 ** 2 * 0.01 + 0.75 ** 2 * 0.04)) < 1e-12);
  const s = summarizeEntry([
    { rows: [{ metric: 'acc', filter: 'none', value: 0.5, stderr: 0.1, n_evaluated: 10 }, { metric: 'x', filter: 'none', value: 1, n_evaluated: 10 }] },
    { rows: [{ metric: 'acc', filter: 'none', value: 0.7, stderr: 0.1, n_evaluated: 10 }] },
  ], 3);
  assert.equal(s.metrics.length, 1); // only metrics every finished subtask has
  assert.equal(s.complete, false);
  assert.ok(Math.abs(s.headline.value - 0.6) < 1e-12);
});

test('paired McNemar and unpaired tests', () => {
  assert.equal(mcnemarExact(0, 0), 1);
  assert.ok(mcnemarExact(0, 10) < 0.01);
  const a = [1, 1, 1, 1, 0, 0, 0, 0, 1, 1];
  const b = [1, 1, 1, 1, 0, 0, 0, 0, 1, 1];
  const same = pairedDifference(a, b);
  assert.equal(same.diff, 0);
  assert.equal(same.method, 'paired (exact McNemar)');
  assert.equal(same.p_value, 1);
  const u = unpairedDifference(0.5, 0.01, 0.6, 0.01);
  assert.ok(u.significant);
  assert.equal(unpairedDifference(0.5, null, 0.6, 0.01).significant, null);
});

test('model and suite validation mirror evalkit', () => {
  assert.deepEqual(validateModelConfig({ name: 'm', backend: 'dummy' }), []);
  assert.ok(validateModelConfig({ name: 'm', backend: 'hf' }).some((e) => e.includes('model_path')));
  assert.ok(validateModelConfig({ name: 'm', backend: 'dummy', thinking: true }).some((e) => e.includes('apply_chat_template')));
  assert.ok(validateModelConfig({ name: 'm', backend: 'dummy', foo: 1 }).some((e) => e.includes('unknown')));
  const suite = cleanSuite({ name: 's', tasks: ['gsm8k', { name: 'mmlu', num_fewshot: '5', limit: '' }] });
  assert.deepEqual(validateSuite(suite), []);
  assert.deepEqual(suiteYamlData(suite).tasks, ['gsm8k', { name: 'mmlu', num_fewshot: 5 }]);
  assert.ok(validateSuite(cleanSuite({ name: 's', tasks: [] })).length);
  assert.ok(sameData({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 }));
});

test('runtime warmup creates the layout, probes it and cleans leftovers', async () => {
  // A throw-away runtime inside eval_dashboard (nothing is written outside the project folder).
  const rt = path.join(DASHBOARD_ROOT, 'runtime', `.warmup-test-${process.pid}`);
  const cfg = {
    runtimeDir: rt,
    generatedConfigDir: path.join(rt, 'configs'),
    logDir: path.join(rt, 'logs'),
    catalogFile: path.join(rt, 'catalog', 'datasets.json'),
    jobsDir: path.join(rt, 'outputs', 'jobs'),
    datasetJsonDir: path.join(rt, 'datasets'),
    evalkitOutputDir: path.join(rt, 'outputs'),
    evalProject: path.join(rt, 'no-such-project'),
  };
  try {
    const first = await warmupRuntime({ cfg });
    assert.equal(first.ok, true);
    assert.equal(first.created.length, runtimeLayout(cfg).length);
    for (const d of runtimeLayout(cfg)) assert.ok((await fs.stat(d.path)).isDirectory(), d.path);
    assert.ok(first.warnings.some((w) => w.includes('eval_project not found')));

    // leftovers: a crashed probe, an old tmp in logs (removed), an old tmp in mongo data (kept)
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const probe = path.join(cfg.logDir, '.warmup-probe-999');
    const tmp = path.join(cfg.logDir, 'x.tmp');
    const mongoTmp = path.join(rt, 'mongo', 'data', 'y.tmp');
    for (const f of [probe, tmp, mongoTmp]) { await fs.writeFile(f, ''); await fs.utimes(f, old, old); }
    const second = await warmupRuntime({ cfg });
    assert.equal(second.created.length, 0);
    assert.deepEqual(second.cleaned.sort(), [probe, tmp].sort());
    await fs.access(mongoTmp);

    // a folder outside eval_dashboard is never created
    const outside = { ...cfg, jobsDir: path.join(path.parse(rt).root, `no-such-dir-${process.pid}`, 'jobs') };
    const third = await warmupRuntime({ cfg: outside, strict: false });
    assert.equal(third.ok, false);
    await assert.rejects(fs.access(outside.jobsDir));
    await assert.rejects(warmupRuntime({ cfg: outside }), /runtime folder not usable/);
  } finally {
    await fs.rm(rt, { recursive: true, force: true });
  }
});

test('passwords are salted scrypt hashes and verify only with the right password', async () => {
  const { hashPassword, verifyPassword, validateCredentials, parseCookies } = await import('../src/services/auth.js');
  const a = await hashPassword('correct horse');
  const b = await hashPassword('correct horse');
  assert.notEqual(a, b); // random salt
  assert.ok(a.startsWith('scrypt$'));
  assert.equal(await verifyPassword('correct horse', a), true);
  assert.equal(await verifyPassword('wrong horse', a), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.deepEqual(validateCredentials('alice', 'longenough'), []);
  assert.equal(validateCredentials('A', 'short').length, 2);
  assert.deepEqual(parseCookies('a=1; evd_session=abc%3D; bad'), { a: '1', evd_session: 'abc=' });
});

test('access rules: public / private models and evaluations', async () => {
  const access = await import('../src/services/access.js');
  const alice = { _id: 'a1', role: 'user' };
  const bob = { _id: 'b2', role: 'user' };
  const admin = { _id: 'z9', role: 'admin' };
  const priv = { owner: 'a1', visibility: 'private' };
  const pub = { owner: 'a1', visibility: 'public' };
  const shared = { owner: null, visibility: 'public' };
  assert.equal(access.canSeeModel(priv, alice), true);
  assert.equal(access.canSeeModel(priv, bob), false);
  assert.equal(access.canSeeModel(priv, admin), false); // private means private, also for admins
  assert.equal(access.canSeeModel(pub, bob), true);
  assert.equal(access.canEditModel(pub, bob), false);
  assert.equal(access.canEditModel(shared, bob), false);
  assert.equal(access.canEditModel(shared, admin), true);
  assert.equal(access.canEditModel(priv, alice), false, 'only administrators manage models, also their own');
  assert.equal(access.canEditModel(pub, admin), true);
  assert.equal(access.canEditSuite({ owner: 'a1' }, alice), false, 'only administrators manage suites');
  assert.equal(access.canEditSuite({ owner: null }, admin), true);
  assert.equal(access.canSeeEvaluation(priv, bob), false);
  assert.equal(access.canSeeEvaluation({ owner: 'b2' }, alice), true); // old records without visibility = public
  assert.equal(access.canManageEvaluation(pub, bob), false);
  assert.equal(access.canManageEvaluation(pub, admin), true);
  assert.equal(access.canManageEvaluation(priv, admin), false);
  assert.deepEqual(access.evaluationFilter(bob), { $and: [{ origin: { $ne: 'reference' } }, { $or: [{ visibility: { $ne: 'private' } }, { owner: 'b2' }] }] });
  assert.deepEqual(access.modelFilter(bob).$and[0], { category: { $ne: 'reference' } });
});

test('permissions: defaults, grants and revokes, administrators have all', async () => {
  const access = await import('../src/services/access.js');
  const { requirePermission } = await import('../src/services/auth.js');
  const plain = { _id: 'u1', role: 'user' };
  const operator = { _id: 'u2', role: 'user', permissions: { operate: true, configure: true } };
  const viewer = { _id: 'u3', role: 'user', permissions: { run: false, analysis: false } };
  const admin = { _id: 'z9', role: 'admin', permissions: { run: false } };
  assert.deepEqual(access.permissionsOf(plain), { run: true, operate: false, analysis: true, configure: false });
  assert.deepEqual(access.permissionsOf(operator), { run: true, operate: true, analysis: true, configure: true });
  assert.deepEqual(access.permissionsOf(viewer), { run: false, operate: false, analysis: false, configure: false });
  assert.equal(access.can(admin, 'run'), true, 'administrators have every permission, whatever is stored');
  assert.equal(access.can(null, 'analysis'), false);
  const othersPublic = { owner: 'u9', visibility: 'public' };
  const othersPrivate = { owner: 'u9', visibility: 'private' };
  const own = { owner: 'u3', visibility: 'public' };
  assert.equal(access.canOperateEvaluation(othersPublic, plain), false);
  assert.equal(access.canOperateEvaluation(othersPublic, operator), true);
  assert.equal(access.canOperateEvaluation(othersPrivate, operator), false, 'private stays the owner\'s');
  assert.equal(access.canManageEvaluation(othersPublic, operator), false, 'operate does not allow rename / delete');
  assert.equal(access.canOperateEvaluation(own, viewer), true, 'an owner can always stop their own run');
  assert.equal(access.canEditModel({ owner: null, visibility: 'public' }, operator), true);
  assert.equal(access.canEditModel({ owner: 'u9', visibility: 'private' }, operator), false);
  assert.equal(access.canEditSuite({ owner: null }, operator), true);
  assert.equal(access.canEditSuite({ owner: null }, plain), false);
  const run = (user, perm) => {
    let status = 200; let body = null; let passed = false;
    const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
    requirePermission(perm)({ user }, res, () => { passed = true; });
    return { status, body, passed };
  };
  assert.equal(run(viewer, 'analysis').status, 403);
  assert.match(run(viewer, 'analysis').body.error, /analysis/);
  assert.equal(run(plain, 'analysis').passed, true);
  assert.equal(run(null, 'run').status, 401);
});

test('analysis LLM: OpenAI-compatible and Anthropic providers (local fake servers)', async () => {
  const http = await import('node:http');
  const { complete } = await import('../src/services/llm.js');
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith('/chat/completions')) {
        res.end(JSON.stringify({ model: 'local-model', choices: [{ message: { content: '<think>x</think>## Summary\nfine' }, finish_reason: 'stop' }] }));
      } else {
        res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn',
          content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '## Summary\nok' }], usage: { input_tokens: 10, output_tokens: 5 } }));
      }
    });
  });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  try {
    const o = await complete({ system: 'S', prompt: 'P' }, { provider: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'm', maxTokens: 100, temperature: 0, timeoutS: 10 });
    assert.equal(o.text, '## Summary\nfine'); // <think> removed
    assert.equal(seen[0].body.messages[0].role, 'system');
    process.env.TEST_FAKE_KEY = 'sk-test-fake';
    const a = await complete({ system: 'S', prompt: 'P' }, { provider: 'anthropic', baseUrl: `http://127.0.0.1:${port}`, apiKeyEnv: 'TEST_FAKE_KEY',
      model: 'claude-opus-5-5', maxTokens: 1000, effort: 'high', timeoutS: 10 });
    assert.equal(a.text, '## Summary\nok');
    const req = seen[1];
    assert.ok(req.url.startsWith('/v1/messages'));
    assert.deepEqual(req.body.thinking, { type: 'adaptive' });
    assert.deepEqual(req.body.output_config, { effort: 'high' });
    assert.equal(req.body.fallbacks, 'default');
    assert.match(String(req.headers['anthropic-beta']), /server-side-fallback-2026-07-01/);
  } finally {
    server.close();
  }
});

test('progress insights: improvements, regressions and plateaus', async () => {
  const { modelInsights } = await import('../src/services/progress.js');
  const ev = (id, mean) => ({ _id: id, name: id, checkpoint: { label: id }, coverage: 1, meanCommon: mean });
  const evaluations = [ev('a', 50), ev('b', 55), ev('c', 55.3), ev('d', 55.5)];
  const b = (entry, vals) => ({ entry, metric: 'acc', proportion: true, higherIsBetter: true,
    values: Object.fromEntries(vals.map((v, i) => [['a', 'b', 'c', 'd'][i], { value: v, stderr: 0.5 }])) });
  const benchmarks = [b('math', [40, 50, 60, 70]), b('code', [60, 62, 64, 58]), b('mmlu', [50, 53, 41.5, 41])];
  const ins = modelInsights(evaluations, benchmarks, benchmarks);
  const kinds = ins.map((i) => i.kind);
  assert.ok(kinds.includes('improved') && ins.find((i) => i.kind === 'improved').benchmarks.includes('math'));
  assert.ok(kinds.includes('regressed') && ins.find((i) => i.kind === 'regressed').benchmarks.includes('code'));
  assert.ok(kinds.includes('past-best')); // code / mmlu were better earlier
  assert.ok(kinds.includes('plateau')); // 55 -> 55.3 -> 55.5
});

test('server messages: Japanese templates keep placeholders and localize findings', async () => {
  const { dictionaryProblems, localizeMessages, msg } = await import('../src/services/messages.js');
  const { benchmarkInsights } = await import('../src/services/progress.js');
  assert.deepEqual(dictionaryProblems(), []);
  const m = msg('No completed evaluation has {entry}.', { entry: 'gsm8k' });
  assert.equal(m.text, 'No completed evaluation has gsm8k.');
  assert.equal(localizeMessages([m], 'ja')[0].text, 'gsm8k を含む完了済みの評価はありません。');
  assert.equal(localizeMessages([m], 'en')[0].text, m.text);
  // every finding the rules can produce has a key, and every key has a translation
  const list = [{ model: 'a', n: 2, change: 5, latest: { value: 95 }, points: [{ stderr: 1 }] }, { model: 'b', n: 1, change: -3, latest: { value: 50 }, points: [] }];
  const ja = localizeMessages(benchmarkInsights('gsm8k', list), 'ja');
  assert.ok(ja.length >= 4);
  for (const i of ja) assert.ok(/[぀-ヿ]/.test(i.text), `untranslated: ${i.text}`);
});

test('live job folders are never read from job.json', async () => {
  const { registerLiveJobs, liveJob } = await import('../src/services/liveJobs.js');
  const { default: os } = await import('node:os');
  const dir = path.join(os.tmpdir(), 'evd-live-job');
  registerLiveJobs(() => [{ jobDir: dir, manifest: () => ({ job_id: 'j', tasks: {} }), status: 'running' }]);
  assert.ok(liveJob(dir.toUpperCase()), 'matches case-insensitively (Windows paths)');
  assert.equal(liveJob(path.join(os.tmpdir(), 'other')), null);
  const { importJobResults } = await import('../src/services/importer.js');
  await assert.rejects(importJobResults({ _id: 'x' }, dir), /running/);
  registerLiveJobs(() => []);
});

test('a code task counts as finished only after the sandbox scored it, or once the run moved on', async () => {
  const { default: Evaluation } = await import('../src/models/Evaluation.js');
  const original = Evaluation.updateOne;
  Evaluation.updateOne = async () => ({});
  try {
    const { _internal: { handleEvent } } = await import('../src/services/runner.js');
    const state = { id: 'x', progress: { tasks: [], current: null, nDone: 0, nTasks: 0 }, importChain: Promise.resolve() };
    const ev = (event, extra = {}) => handleEvent(state, { event, n_tasks: 2, ...extra });
    ev('plan', { tasks: [{ name: 'humaneval', n_docs: 5 }, { name: 'mbpp', n_docs: 5 }] });
    ev('task_start', { task: 'humaneval', n_done: 0 });
    ev('task_done', { task: 'humaneval', status: 'awaiting_sandbox', n_done: 1 });
    assert.equal(state.progress.nDone, 0, 'being scored in the sandbox: not finished yet');
    assert.equal(state.progress.current.stage, 'sandbox');
    ev('task_done', { task: 'humaneval', status: 'done', n_done: 1 });
    assert.equal(state.progress.nDone, 1);
    // code execution disabled: the task stays awaiting_sandbox and the next one starts
    ev('task_start', { task: 'mbpp', n_done: 1 });
    ev('task_done', { task: 'mbpp', status: 'awaiting_sandbox', n_done: 2 });
    assert.equal(state.progress.nDone, 1);
    ev('job_done', { status: 'done', n_done: 2 });
    assert.equal(state.progress.nDone, 2, 'the run moved on: counted as finished (unscored)');
    await state.importChain;
  } finally {
    Evaluation.updateOne = original;
  }
});

test('external sign-in: ID token signature, claims and redirect checks', async () => {
  const crypto = await import('node:crypto');
  const http = await import('node:http');
  const { checkClaims, discover, safeNext, verifyJwt } = await import('../src/services/oidc.js');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const keys = [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'r1', alg: 'RS256' }, { ...ec.publicKey.export({ format: 'jwk' }), kid: 'e1', alg: 'ES256' }];
  // /jwks, and discovery documents whose issuer has a trailing slash (/slash) or is another one (/other)
  const server = http.createServer((q, r) => {
    r.setHeader('Content-Type', 'application/json');
    const base = `http://127.0.0.1:${server.address().port}`;
    if (q.url === '/slash/.well-known/openid-configuration') return r.end(JSON.stringify({ issuer: `${base}/slash/` }));
    if (q.url === '/other/.well-known/openid-configuration') return r.end(JSON.stringify({ issuer: `${base}/elsewhere` }));
    return r.end(JSON.stringify({ keys }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jwks = `${base}/jwks`;
  const sign = (alg, kid, key, claims, opts) => {
    const h = Buffer.from(JSON.stringify({ alg, kid })).toString('base64url');
    const b = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${h}.${b}.${crypto.sign('sha256', Buffer.from(`${h}.${b}`), opts ? { key, ...opts } : key).toString('base64url')}`;
  };
  try {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: 'https://idp', aud: 'dash', sub: 'u1', exp: now + 300, iat: now, nonce: 'n1' };
    assert.deepEqual(await verifyJwt(sign('RS256', 'r1', rsa.privateKey, claims), jwks), claims);
    assert.deepEqual(await verifyJwt(sign('ES256', 'e1', ec.privateKey, claims, { dsaEncoding: 'ieee-p1363' }), jwks), claims);
    const forged = sign('RS256', 'r1', rsa.privateKey, claims).split('.');
    forged[1] = Buffer.from(JSON.stringify({ ...claims, sub: 'admin' })).toString('base64url');
    await assert.rejects(verifyJwt(forged.join('.'), jwks), /signature/);
    await assert.rejects(verifyJwt(sign('HS256', 'r1', rsa.privateKey, claims), jwks), /unsupported/);
    const expect = { issuer: 'https://idp', clientId: 'dash', nonce: 'n1' };
    checkClaims(claims, expect);
    assert.throws(() => checkClaims({ ...claims, iss: 'https://evil' }, expect), /issuer/);
    assert.throws(() => checkClaims({ ...claims, aud: 'other' }, expect), /client/);
    assert.throws(() => checkClaims({ ...claims, exp: now - 600 }, expect), /expired/);
    assert.throws(() => checkClaims({ ...claims, nonce: 'x' }, expect), /nonce/);
    // discovery: a trailing slash in the service's issuer is accepted, another issuer is not
    assert.equal((await discover(`${base}/slash`)).issuer, `${base}/slash/`);
    await assert.rejects(discover(`${base}/other`), /issuer is/);
  } finally {
    await new Promise((r) => server.close(r));
  }
  // an unreachable service (the port just closed) names the cause instead of "fetch failed"
  await assert.rejects(discover(`${base}/slash-2`), /cannot reach .*\(ECONN(REFUSED|RESET)\)/);
  assert.equal(safeNext('/evaluations?x=1'), '/evaluations?x=1');
  for (const bad of ['//evil.example', '/\\evil', 'https://evil.example', '/api/auth/logout', undefined]) assert.equal(safeNext(bad), '/');
});

test('force stop kills the run, frees its slot at once, and the late process end changes nothing', async () => {
  const { spawn } = await import('node:child_process');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { default: Evaluation } = await import('../src/models/Evaluation.js');
  const runner = await import('../src/services/runner.js');
  const { _internal: { active, finish } } = runner;
  const saved = [];
  const doc = { _id: 'f1', status: 'running', progress: { tasks: [{ name: 't1', status: 'running' }, { name: 't0', status: 'done' }] },
    set(o) { Object.assign(this, o); }, markModified() {}, async save() { saved.push({ status: this.status, error: this.error }); } };
  const originals = { findById: Evaluation.findById, findOne: Evaluation.findOne };
  Evaluation.findById = async () => doc;
  Evaluation.findOne = () => ({ sort: async () => null }); // the queue (pump) is empty
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((r) => child.on('exit', r));
  const logFile = path.join(DASHBOARD_ROOT, 'runtime', `.force-test-${process.pid}.log`);
  fs.writeFileSync(logFile, '');
  const state = { id: 'f1', child, pid: child.pid, logFile, tail: null, ring: [], pendingLines: [], progress: doc.progress,
    importChain: Promise.resolve(), saveTimer: null, logTimer: null, released: false, jobId: 'j1', jobDir: null };
  active.set('f1', state);
  try {
    assert.equal(runner.activeCount(), 1);
    assert.equal(runner.runSlots()[0].processAlive, true);
    await runner.forceStopEvaluation('f1', { reason: 'force-stopped by tester' });
    assert.equal(runner.activeCount(), 0, 'the slot is free right away');
    assert.deepEqual(saved.at(-1), { status: 'error', error: 'force-stopped by tester' });
    assert.equal(doc.progress.tasks[0].status, 'failed');
    assert.equal(doc.progress.tasks[1].status, 'done');
    await Promise.race([exited, new Promise((_, no) => setTimeout(() => no(new Error('the process was not killed')), 15000))]);
    const nSaves = saved.length;
    await finish(state, 1, null); // the process's own end arrives later: must not overwrite or re-free anything
    assert.equal(saved.length, nSaves);
    assert.equal(runner.activeCount(), 0);
    await assert.rejects(runner.forceStopEvaluation('f1'), /not running/); // status is error now
  } finally {
    Object.assign(Evaluation, originals);
    active.delete('f1');
    try { child.kill(); } catch { /* gone */ }
    fs.rmSync(logFile, { force: true });
  }
});

test('log tail: complete lines only, tqdm redraws, offsets to continue from, last line at the end', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { createTail, lastLineEnd } = await import('../src/services/logTail.js');
  assert.equal(lastLineEnd(Buffer.from('ab\ncd')), 2);
  assert.equal(lastLineEnd(Buffer.from('abc')), -1);
  const file = path.join(DASHBOARD_ROOT, 'runtime', `.tail-test-${process.pid}.log`);
  fs.writeFileSync(file, 'old line\n');
  const start = fs.statSync(file).size;
  const got = [];
  const tail = createTail(file, start, (line, cr) => got.push([line, cr]), { interval: 50 });
  try {
    fs.appendFileSync(file, 'first\r\nbar 1/3\rbar 2/3\rpartial');
    await tail.drain();
    assert.deepEqual(got, [['first', false], ['bar 1/3', true], ['bar 2/3', true]], 'nothing before the offset; a line without end waits');
    assert.equal(tail.offset(), fs.statSync(file).size - 'partial'.length);
    fs.appendFileSync(file, ' done\nnäive ünïcode\n');
    await tail.drain();
    assert.deepEqual(got.slice(3), [['partial done', false], ['näive ünïcode', false]]);
    const resumeAt = tail.offset();
    tail.stop();
    // a restarted server continues from the saved offset
    fs.appendFileSync(file, 'later\nunterminated');
    const again = [];
    const tail2 = createTail(file, resumeAt, (line) => again.push(line), { interval: 50 });
    await tail2.drain({ final: true });
    assert.deepEqual(again, ['later', 'unterminated']);
    assert.equal(tail2.offset(), fs.statSync(file).size);
    tail2.stop();
  } finally {
    tail.stop();
    fs.rmSync(file, { force: true });
  }
});

test('resume: settings that change answers must stay; dataset generation settings sit between suite defaults and entry', async () => {
  const runner = await import('../src/services/runner.js');
  const before = { name: 'm', backend: 'vllm', base_urls: ['http://a/v1'], timeout_s: 300, max_gen_toks: 1024, gen_kwargs: { temperature: 0 } };
  let d = runner.modelSettingChanges(before, { ...before, timeout_s: 900, base_urls: ['http://b/v1'], description: 'x' });
  assert.deepEqual(d.generation, []);
  assert.deepEqual(d.other.sort(), ['base_urls ["http://a/v1"] → ["http://b/v1"]', 'timeout_s 300 → 900']);
  d = runner.modelSettingChanges(before, { ...before, max_gen_toks: 2048, gen_kwargs: { temperature: 0.6 } });
  assert.deepEqual(d.generation.sort(), ['gen_kwargs', 'max_gen_toks']);
  // evalkit's defaults: an unset value equals its default
  assert.deepEqual(runner.modelSettingChanges({ name: 'm' }, { name: 'm', max_length: 4096, endpoint: 'completions' }).generation, []);
  const { default: Dataset } = await import('../src/models/Dataset.js');
  const original = Dataset.find;
  Dataset.find = () => ({ lean: async () => [{ name: 'aime24', genKwargs: { max_gen_toks: 32768, temperature: 0.6 } }, { name: 'empty', genKwargs: {} }] });
  try {
    const suite = { name: 's', defaults: { gen_kwargs: { max_gen_toks: 2048, top_p: 0.9 } },
      tasks: [{ name: 'aime24', gen_kwargs: { temperature: 0 } }, { name: 'gsm8k' }, { name: 'empty' }] };
    const r = await runner.withTaskSettings(suite);
    assert.deepEqual(r.applied, ['aime24']);
    assert.deepEqual(r.suiteData.tasks[0].gen_kwargs, { max_gen_toks: 32768, top_p: 0.9, temperature: 0 }, 'defaults < dataset < entry');
    assert.deepEqual(r.suiteData.tasks[1], { name: 'gsm8k' }, 'others untouched (they keep the suite defaults)');
  } finally {
    Dataset.find = original;
  }
});
