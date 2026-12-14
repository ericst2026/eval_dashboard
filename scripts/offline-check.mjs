#!/usr/bin/env node
/**
 * Offline readiness check: is everything needed to develop and run eval_dashboard present locally?
 * Never touches the network. Run it on the offline machine after copying the two project folders:
 *
 *   node scripts/offline-check.mjs            (Windows: .tools\node\node.exe scripts\offline-check.mjs)
 *   node scripts/offline-check.mjs --docker   also check the Docker images
 *
 * Exit code 1 when a required item is missing; "warn" lines are optional features.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const evalProject = (() => {
  try {
    const m = fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^EVAL_PROJECT=(.+)$/m);
    if (m && m[1].trim()) return path.resolve(root, m[1].trim());
  } catch { /* no .env */ }
  return path.resolve(root, '..', 'eval_project');
})();
const python = (() => {
  try {
    const m = fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^PYTHON=(.+)$/m);
    if (m && m[1].trim()) return m[1].trim();
  } catch { /* no .env */ }
  return win ? 'python' : 'python3';
})();

let failed = 0;
const line = (state, what, detail = '') => {
  if (state === 'FAIL') failed += 1;
  console.log(`${state.padEnd(4)}  ${what}${detail ? `  - ${detail}` : ''}`);
};
const exists = (p) => fs.existsSync(path.join(root, p));
const need = (p, what, hint) => line(exists(p) ? 'ok' : 'FAIL', what, exists(p) ? p : `missing ${p}${hint ? `; ${hint}` : ''}`);
const want = (p, what, hint) => line(exists(p) ? 'ok' : 'warn', what, exists(p) ? p : `missing ${p}${hint ? `; ${hint}` : ''}`);
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000, ...opts });

console.log(`eval_dashboard: ${root}\neval_project:   ${evalProject}\nplatform:       ${process.platform} ${process.arch}, node ${process.version}\n`);

console.log('-- toolchains');
if (win) {
  need('.tools/node/node.exe', 'Node 22 (Windows)');
  need('.tools/mongodb/bin/mongod.exe', 'MongoDB 4.4 (Windows)');
} else {
  const linuxNode = exists('.tools/linux/node/bin/node') || exists('.tools/dist/node-v22.23.5-linux-x64.tar.xz');
  line(linuxNode ? 'ok' : 'FAIL', 'Node 22 (Linux)', linuxNode ? '.tools/linux or .tools/dist' : 'neither .tools/linux/node nor .tools/dist tarball');
  const mongo = exists('.tools/linux/mongodb/bin/mongod') || fs.readdirSync(path.join(root, '.tools/dist')).some((f) => f.startsWith('mongodb-linux'));
  line(mongo ? 'ok' : 'FAIL', 'MongoDB 8.0 (Linux)', mongo ? '.tools/linux or .tools/dist' : 'no MongoDB in .tools/linux or .tools/dist');
}
for (const f of ['node-v22.23.5-linux-x64.tar.xz', 'mongodb-linux-x86_64-ubuntu2004-8.0.17.tgz', 'mongodb-linux-x86_64-ubuntu2204-8.0.17.tgz', 'mongodb-linux-x86_64-ubuntu2404-8.0.17.tgz']) {
  want(`.tools/dist/${f}`, `offline kit: ${f.split('-').slice(0, 4).join('-')}`, 'needed only to set up Linux');
}
{
  const pip = exists('.tools/dist') && fs.readdirSync(path.join(root, '.tools/dist')).find((f) => /^pip-.*\.whl$/.test(f));
  line(pip ? 'ok' : 'warn', 'offline kit: pip wheel (Ubuntu venv without python3-venv)', pip ? `.tools/dist/${pip}` : 'missing .tools/dist/pip-*.whl');
}

console.log('\n-- npm packages');
need('server/node_modules/express', 'server node_modules');
need('client/node_modules/vite', 'client node_modules');
need('client/dist/index.html', 'built web UI (client/dist)', 'npm --prefix client run build');
need('.tools/lecture-node/node_modules/pptxgenjs', 'lecture build: pptxgenjs');
need('docs/lecture/build/vendor/apply_theme.js', 'lecture build: theme helper');
if (exists('.tools/npm-cache/_cacache')) {
  const r = run(process.execPath, [path.join(root, 'scripts/offline-npm-cache.mjs'), '--check']);
  line(r.status === 0 ? 'ok' : 'FAIL', 'offline npm cache (reinstall / Linux / Docker build)', (r.stdout || '').trim().split('\n')[0]);
} else line('FAIL', 'offline npm cache', 'missing .tools/npm-cache; run scripts/offline-npm-cache.mjs while online');

console.log('\n-- documentation and data in eval_dashboard');
need('docs/site/index.html', 'docs site');
need('docs/site/assets/search-index.js', 'docs search index');
const papers = exists('docs/papers') ? fs.readdirSync(path.join(root, 'docs/papers')).filter((f) => f.endsWith('.pdf')).length : 0;
line(papers > 0 ? 'ok' : 'warn', 'benchmark papers', `${papers} PDFs in docs/papers`);
need('docs/lecture/llm-evaluation-lecture.pptx', 'lecture deck');
const refs = exists('references') ? fs.readdirSync(path.join(root, 'references')).filter((f) => f.endsWith('.yaml')).length : 0;
line(refs > 0 ? 'ok' : 'FAIL', 'published-score tables', `${refs} YAML in references/`);
need('references/dossiers/architecture.json', 'model dossiers');
want('runtime/references/cache/evalplus_results.json', 'EvalPlus leaderboard cache', 'Import -> EvalPlus needs internet without it');
want('runtime/references/cards', 'model-card download cache (build-reference-tables.py re-runs offline)');

console.log('\n-- eval_project (read-only)');
const ep = (p) => fs.existsSync(path.join(evalProject, p));
line(ep('main.py') ? 'ok' : 'FAIL', 'eval_project found', ep('main.py') ? evalProject : `no main.py in ${evalProject} (EVAL_PROJECT in .env)`);
for (const [p, what] of [['data', 'offline datasets (data/)'], ['data/tokenizers', 'tokenizers'], ['wheels/manylinux_x86_64', 'Linux wheels'], ['wheels/win_amd64', 'Windows wheels'], ['wheels/common', 'common wheels'], ['wheels/torch', 'torch CPU wheels (hf backend)']]) {
  line(ep(p) ? 'ok' : 'warn', what, ep(p) ? p : `missing ${p}`);
}
try {
  const cat = JSON.parse(fs.readFileSync(path.join(root, 'runtime/catalog/datasets.json'), 'utf8'));
  const items = Object.values(cat).find(Array.isArray) || [];
  const used = items.filter((x) => (x.in_suites || []).length);
  const bad = used.filter((x) => x.status !== 'ok');
  line(bad.length ? 'warn' : 'ok', `datasets used by suites load offline: ${used.length - bad.length}/${used.length}`,
    bad.length ? `not available: ${bad.map((x) => `${x.name} (${x.status})`).join(', ')}; catalog verified ${cat.verified_at || '?'}` : `verified ${cat.verified_at || '?'}`);
} catch { line('warn', 'dataset catalog', 'runtime/catalog/datasets.json missing; it is rebuilt on server start'); }

console.log('\n-- Python (evaluations)');
const py = run(python, ['-c', 'import sys,lm_eval,evalkit,psutil,yaml,markdown;print(sys.version.split()[0], lm_eval.__version__)'], { cwd: evalProject });
line(py.status === 0 ? 'ok' : 'FAIL', `${python}: lm_eval + evalkit importable`, py.status === 0 ? py.stdout.trim() : (py.stderr || py.error?.message || '').trim().split('\n').pop());
const torch = run(python, ['-c', 'import torch;print(torch.__version__)'], { cwd: evalProject });
line(torch.status === 0 ? 'ok' : 'warn', 'torch (only for the in-process hf backend)', torch.status === 0 ? torch.stdout.trim() : 'not installed');

if (process.argv.includes('--docker')) {
  console.log('\n-- Docker images');
  let have = '';
  try { have = execFileSync('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}'], { encoding: 'utf8', timeout: 30000 }); } catch (e) { line('FAIL', 'docker', e.message.split('\n')[0]); }
  for (const [img, req] of [['eval-dashboard:latest', 'ok'], ['mongo:8.0', 'ok'], ['node:22-bookworm-slim', 'build'], ['python:3.12-slim-bookworm', 'build'], ['vllm/vllm-openai:v0.34.0', 'gpu']]) {
    const ok = have.split('\n').includes(img);
    line(ok ? 'ok' : req === 'ok' ? 'FAIL' : 'warn', img, ok ? 'present' : req === 'build' ? 'missing: needed to rebuild the image' : req === 'gpu' ? 'missing: only for the optional vLLM service' : 'missing');
  }
}

console.log(`\n${failed ? `${failed} required item(s) missing` : 'offline ready: nothing required is missing'}`);
process.exit(failed ? 1 : 0);
