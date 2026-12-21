/**
 * Published benchmark scores of other models ("references") and the comparison of your
 * evaluations with them.
 *
 * Storage (services/referenceStore.js) uses the existing models:
 *   source            Suite {category: 'reference'}: one table of published numbers (a technical report,
 *                     a leaderboard, an upload) with a definition per benchmark: setting and how to compute
 *                     the same number from an evalkit evaluation (`evalkit` parts, see below).
 *   reference model   ModelProfile {category: 'reference'}: family, version, size, base / instruct.
 *   published scores  Evaluation {origin: 'reference'} per (source, model) + one EntryResult per benchmark.
 *
 * Importers (admin)
 *   project         eval_project configs/references/*.yaml (hand-verified technical-report tables)
 *   leaderboard_v2  Hugging Face Open LLM Leaderboard v2 ("official providers"; 2024 - Mar 2025)
 *   leaderboard_v1  Open LLM Leaderboard v1 archive, official model makers only (2023 - mid 2024)
 *   upload          JSON / YAML (eval_project reference format) or CSV
 *
 * A benchmark's `evalkit` parts say how to get "our" number; the parts are averaged:
 *   {entry, metric, filter}                    headline metric row of a suite entry (EntryResult)
 *   {entry, metric, filter, aggregate: 'mean'} plain mean over the entry's leaf tasks (TaskResult)
 *   {tasks: 'glob', metric, filter, aggregate: 'mean'|'weighted'}
 *                                              leaf tasks matching the glob, whatever the suite entry
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import yaml from 'js-yaml';
import { config } from '../config.js';
import { EntryResult, Evaluation, Suite, TaskResult } from '../models/index.js';
import { WITH_DELETED } from '../models/softDelete.js';
import {
  hasReferenceSource, listReferenceModels, listReferenceSources, referenceScores, writeReferenceSource,
} from './referenceStore.js';
import { broadcast } from '../socket.js';
import { isProportion as isProportionMetric } from './stats.js';
import { dossierFor } from './dossiers.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const cacheDir = () => path.join(config.runtimeDir, 'references', 'cache');

/* ------------------------------------------------------- model metadata */
const FAMILIES = [
  [/^code-?llama/i, 'Code Llama'], [/^(meta-)?llama|^llama/i, 'Llama'], [/^tinyllama/i, 'TinyLlama'],
  [/^(qwen|qwq)/i, 'Qwen'], [/^(code|recurrent)?gemma/i, 'Gemma'],
  [/^(mistral|mixtral|ministral|codestral|mathstral|magistral|devstral)/i, 'Mistral'], [/^phi/i, 'Phi'],
  [/^deepseek/i, 'DeepSeek'], [/^falcon/i, 'Falcon'], [/^yi([-.]|$)/i, 'Yi'], [/^olmo/i, 'OLMo'], [/^gpt-oss/i, 'gpt-oss'],
  [/^smollm/i, 'SmolLM'], [/^pythia/i, 'Pythia'], [/^opt-/i, 'OPT'], [/^bloom/i, 'BLOOM'], [/^gpt-(neox|j|neo)/i, 'GPT-NeoX / GPT-J'],
  [/^mpt/i, 'MPT'], [/^internlm/i, 'InternLM'], [/^baichuan/i, 'Baichuan'], [/^(chat)?glm/i, 'GLM'], [/nemotron/i, 'Nemotron'],
  [/^(c4ai-)?command/i, 'Command R'], [/^aya/i, 'Aya'], [/^granite/i, 'Granite'], [/^zephyr/i, 'Zephyr'], [/^vicuna/i, 'Vicuna'],
  [/^stablelm/i, 'StableLM'], [/^kimi/i, 'Kimi'], [/^solar/i, 'SOLAR'], [/^dbrx/i, 'DBRX'], [/^dolly/i, 'Dolly'],
  [/^cerebras/i, 'Cerebras-GPT'], [/^flan/i, 'Flan-T5'], [/^minicpm/i, 'MiniCPM'], [/^exaone/i, 'EXAONE'], [/^jamba/i, 'Jamba'],
];
// Names without (correct) sizes: [pattern, total B, active B]
const KNOWN_SIZES = [
  [/mixtral-8x7b/i, 46.7, 12.9], [/mixtral-8x22b/i, 141, 39], [/^phi-1_5/i, 1.4], [/^phi-1([-_]|$)/i, 1.4], [/^phi-2/i, 2.8],
  [/phi-3(\.5)?-mini/i, 3.8], [/phi-3-small/i, 7.4], [/phi-3-medium/i, 14], [/phi-3\.5-moe/i, 41.9, 6.6], [/phi-4-mini/i, 3.8], [/^phi-4([-_]|$)/i, 14.7],
  [/gpt-oss-20b/i, 21, 3.6], [/gpt-oss-120b/i, 117, 5.1],
];
const INSTRUCT_RE = /(instruct|chat|(^|[-_])it([-_]|$)|rlhf|sft|dpo|zephyr|vicuna|hermes|reasoning|thinking|(^|[-_])r1([-_]|$))/i;

/** family, version, size (B parameters), active size (MoE) and base / instruct from a model name. */
export function parseModelName(name, hint = {}) {
  const repo = String(name).split('/').pop();
  const family = (FAMILIES.find(([re]) => re.test(repo)) || [null, hint.org || 'Other'])[1];
  const tokens = repo.split(/[-_]/);
  let sizeB = null;
  let activeB = null;
  let sizeIndex = -1;
  tokens.forEach((t, i) => {
    let m = /^(\d+)x(\d+(?:\.\d+)?)b$/i.exec(t);
    if (m && sizeB === null) { sizeB = Number(m[1]) * Number(m[2]); sizeIndex = i; return; }
    m = /^a(\d+(?:\.\d+)?)b$/i.exec(t);
    if (m && sizeB !== null) { activeB = Number(m[1]); return; }
    m = /^(\d+(?:\.\d+)?)([bm])$/i.exec(t);
    if (m && sizeB === null) { sizeB = Number(m[1]) / (m[2].toLowerCase() === 'm' ? 1000 : 1); sizeIndex = i; }
  });
  const known = KNOWN_SIZES.find(([re]) => re.test(repo));
  if (known) { sizeB = known[1]; if (known[2]) activeB = known[2]; }
  if (isNum(hint.sizeB) && hint.sizeB > 0) sizeB = Math.round(hint.sizeB * 1000) / 1000;
  const version = sizeIndex > 0 ? tokens.slice(0, sizeIndex).join('-') : (family !== 'Other' ? tokens[0] : repo);
  const vSuffix = tokens.slice(sizeIndex + 1).find((t) => /^v\d+(\.\d+)*$/i.test(t));
  const kind = hint.kind || (/(^|[-_])base([-_]|$)/i.test(repo) ? 'base' : INSTRUCT_RE.test(repo) ? 'instruct' : 'base');
  return { family, version: vSuffix ? `${version} ${vSuffix}` : version, sizeB, activeB, kind };
}

/** Replace all scores of a source (suite + reference models + reference evaluations). */
const writeSource = (source, models, scores) => writeReferenceSource(source, models, scores);

/** A table whose source is in the Trash is not imported again (restore it there first). */
async function skipTrashed(fn, file) {
  try { return await fn(); } catch (err) { if (err.status === 409) return { file, skipped: err.message }; throw err; }
}

/* ---------------------------------------------------- import: eval_project */
export async function importProjectReferences() {
  const dir = path.join(config.evalProject, 'configs', 'references');
  let files = [];
  try { files = (await fs.readdir(dir)).filter((f) => /\.ya?ml$/.test(f)).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    const data = yaml.load(await fs.readFile(path.join(dir, f), 'utf8')) || {};
    out.push(await skipTrashed(() => importReferenceDocument(data, { key: `project:${data.id || f.replace(/\.ya?ml$/, '')}`, origin: 'project',
      kind: 'report', file: `configs/references/${f}` }), f));
  }
  return out;
}

/** eval_dashboard/references/*.yaml: tables built from official model cards (scripts/build-reference-tables.py). */
export async function importDashboardReferences() {
  let files = [];
  try { files = (await fs.readdir(config.referencesDir)).filter((f) => /\.ya?ml$/.test(f)).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    const data = yaml.load(await fs.readFile(path.join(config.referencesDir, f), 'utf8')) || {};
    out.push(await skipTrashed(() => importReferenceDocument(data, { key: `card:${data.id || f.replace(/\.ya?ml$/, '')}`, origin: 'card', kind: 'report',
      file: `references/${f}` }), f));
  }
  return out;
}

/**
 * One reference table in eval_project's format:
 * {id, title, source, url, notes, model_kind, suite, benchmarks: {B: {setting, evalkit, note, why}},
 *  models: {Name: {B: value}}, model_info?: {Name: {size_b, active_b, kind, hf_id, released}}}
 */
export async function importReferenceDocument(data, { key, origin, kind = 'report', file } = {}) {
  if (!data || typeof data !== 'object' || !data.models) throw Object.assign(new Error('expected a "models" mapping'), { status: 400 });
  const sourceKey = key || `upload:${String(data.id || data.title || 'reference').toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`;
  const info = data.model_info || {};
  const models = Object.keys(data.models).map((name) => {
    const i = info[name] || {};
    const meta = parseModelName(name, { sizeB: i.size_b, kind: i.kind || (data.model_kind === 'instruct' ? 'instruct' : data.model_kind === 'base' ? 'base' : undefined) });
    return { name, hfId: i.hf_id, released: i.released, ...meta, ...(isNum(i.active_b) ? { activeB: i.active_b } : {}), ...(i.family ? { family: i.family } : {}) };
  });
  const benchmarks = {};
  Object.entries(data.benchmarks || {}).forEach(([b, spec], i) => { benchmarks[b] = { label: b, order: i, ...(spec || {}) }; });
  const scores = [];
  for (const [name, row] of Object.entries(data.models)) {
    for (const [b, v] of Object.entries(row || {})) {
      if (!isNum(v)) continue;
      if (!benchmarks[b]) benchmarks[b] = { label: b, order: Object.keys(benchmarks).length };
      scores.push({ source: sourceKey, model: name, benchmark: b, value: v });
    }
  }
  return writeSource({ key: sourceKey, title: data.title || sourceKey, kind, origin, url: data.url || null,
    description: data.source || '', notes: [].concat(data.notes || []), verified: data.verified || null, modelKind: data.model_kind || null,
    suite: data.suite || null, file: file || null, benchmarks, retrievedAt: new Date() }, models, scores);
}

/* ------------------------------------------- import: Open LLM Leaderboard v2 */
const V2_BENCHMARKS = {
  'IFEval': { label: 'IFEval', setting: '0-shot, strict (prompt + instruction level, averaged)', order: 0,
    evalkit: [{ tasks: 'leaderboard_ifeval', metric: 'prompt_level_strict_acc', filter: 'none' },
      { tasks: 'leaderboard_ifeval', metric: 'inst_level_strict_acc', filter: 'none' }] },
  'BBH': { label: 'BBH', setting: '3-shot, acc_norm, plain mean of 24 subtasks', order: 1,
    evalkit: [{ tasks: 'leaderboard_bbh_*', metric: 'acc_norm', filter: 'none', aggregate: 'mean' }] },
  'MATH Lvl 5': { label: 'MATH Lvl 5', setting: '4-shot, exact match, weighted by documents', order: 2,
    evalkit: [{ tasks: 'leaderboard_math_*_hard', metric: 'exact_match', filter: 'none', aggregate: 'weighted' }] },
  'GPQA': { label: 'GPQA', setting: '0-shot, acc_norm, weighted by documents', order: 3,
    evalkit: [{ tasks: 'leaderboard_gpqa_*', metric: 'acc_norm', filter: 'none', aggregate: 'weighted' }],
    note: 'GPQA data is gated; not downloaded in eval_project' },
  'MUSR': { label: 'MuSR', setting: '0-shot, acc_norm, plain mean of 3 subtasks', order: 4,
    evalkit: [{ tasks: 'leaderboard_musr_*', metric: 'acc_norm', filter: 'none', aggregate: 'mean' }] },
  'MMLU-PRO': { label: 'MMLU-Pro', setting: '5-shot, acc', order: 5,
    evalkit: [{ tasks: 'leaderboard_mmlu_pro', metric: 'acc', filter: 'none' }] },
};

async function fetchJson(url, { retries = 3 } = {}) {
  for (let i = 0; ; i += 1) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'eval-dashboard' } });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} for ${url}`), { fatal: true });
      return { data: await r.json(), headers: r.headers };
    } catch (err) {
      if (err.fatal || i >= retries) throw err;
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
  }
}

async function cached(file, producer) {
  const p = path.join(cacheDir(), file);
  try { return JSON.parse(await fs.readFile(p, 'utf8')); } catch { /* not cached */ }
  const data = await producer();
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, JSON.stringify(data));
  return data;
}

export async function importLeaderboardV2({ refresh = false, progress = () => {} } = {}) {
  const file = 'leaderboard_v2_contents.json';
  if (refresh) await fs.rm(path.join(cacheDir(), file), { force: true });
  const rows = await cached(file, async () => {
    const all = [];
    for (let offset = 0; ; offset += 100) {
      const { data } = await fetchJson(`https://datasets-server.huggingface.co/rows?dataset=open-llm-leaderboard%2Fcontents&config=default&split=train&offset=${offset}&length=100`);
      all.push(...data.rows.map((r) => r.row));
      progress(`Leaderboard v2: ${all.length} / ${data.num_rows_total} rows downloaded`);
      if (all.length >= data.num_rows_total || !data.rows.length) break;
    }
    return all;
  });
  const official = rows.filter((r) => r['Official Providers'] === true && !r.Flagged);
  // one row per model: prefer bfloat16 / the newest submission
  // one row per model name: the original maker's repo first (e.g. mistralai over mistral-community), then the newest run
  const orgRank = (full) => { const i = V1_ORGS.findIndex((o) => o.toLowerCase() === full.split('/')[0].toLowerCase()); return i < 0 ? 999 : i; };
  const best = new Map();
  for (const r of official) {
    const key = r.fullname.split('/').pop();
    const prev = best.get(key);
    const better = !prev || orgRank(r.fullname) < orgRank(prev.fullname)
      || (orgRank(r.fullname) === orgRank(prev.fullname) && String(r['Submission Date']) > String(prev['Submission Date']));
    if (better) best.set(key, r);
  }
  const models = [];
  const scores = [];
  for (const [name, r] of best) {
    const fullname = r.fullname;
    const type = String(r.Type || '');
    const meta = parseModelName(name, { sizeB: r['#Params (B)'], org: fullname.split('/')[0],
      kind: /pretrained/i.test(type) ? 'base' : /chat|instruct/i.test(type) ? 'instruct' : undefined });
    models.push({ name, hfId: fullname, released: r['Upload To Hub Date'] || undefined, ...meta });
    for (const b of Object.keys(V2_BENCHMARKS)) {
      const v = r[`${b} Raw`];
      if (isNum(v)) scores.push({ source: 'hf:leaderboard_v2', model: name, benchmark: b, value: v * 100 });
    }
  }
  const result = await writeSource({
    key: 'hf:leaderboard_v2', title: 'Open LLM Leaderboard v2 (Hugging Face)', kind: 'leaderboard', origin: 'leaderboard_v2',
    url: 'https://huggingface.co/datasets/open-llm-leaderboard/contents',
    description: 'Official-provider models, raw (not normalized) scores, evaluated by Hugging Face with lm-evaluation-harness.',
    notes: ['Evaluated June 2024 - March 2025 (the leaderboard was retired in March 2025).',
      'Chat models were evaluated with their chat template and few-shot examples as multi-turn conversation.',
      'Scores are the raw values (0-100), not the leaderboard\'s random-baseline-normalized ones.',
      'Same lm-eval tasks as eval_project\'s "leaderboard" group, so results are directly comparable; run the suite "open_llm_leaderboard_v2".'],
    benchmarks: V2_BENCHMARKS, suite: 'open_llm_leaderboard_v2', retrievedAt: new Date(),
  }, models, scores);
  await ensureSuite('open_llm_leaderboard_v2', 'Open LLM Leaderboard v2 benchmarks (same lm-eval tasks and settings)',
    ['leaderboard_ifeval', 'leaderboard_bbh', 'leaderboard_math_hard', 'leaderboard_musr', 'leaderboard_mmlu_pro'].map((name) => ({ name })));
  return result;
}

/* ----------------------------------------------- import: EvalPlus leaderboard */
const EVALPLUS_SETTING = '0-shot, greedy pass@1 (EvalPlus harness: base models complete the code, chat models get an instruction prompt)';
const EVALPLUS_BENCHMARKS = {
  'HumanEval': { label: 'HumanEval', setting: EVALPLUS_SETTING, order: 0,
    evalkit: [{ entry: 'humaneval', metric: 'pass@1', filter: 'create_test' }],
    evalkit_alt: [[{ entry: 'humaneval_instruct', metric: 'pass@1', filter: 'create_test' }]] },
  'HumanEval+': { label: 'HumanEval+', setting: EVALPLUS_SETTING, order: 1,
    evalkit: [{ entry: 'humaneval_plus', metric: 'pass@1', filter: 'create_test' }] },
  'MBPP': { label: 'MBPP', setting: `${EVALPLUS_SETTING}; the 378 MBPP+ problems with the original tests`, order: 2,
    evalkit: [{ entry: 'evalkit_mbpp_plus_base', metric: 'pass@1', filter: 'none' }] },
  'MBPP+': { label: 'MBPP+', setting: EVALPLUS_SETTING, order: 3,
    evalkit: [{ entry: 'evalkit_mbpp_plus', metric: 'pass@1', filter: 'none' }] },
};

/** EvalPlus leaderboard (evalplus.github.io): HumanEval(+) and MBPP(+) pass@1 for 100+ open and closed models. */
export async function importEvalPlus({ refresh = false, progress = () => {} } = {}) {
  const file = 'evalplus_results.json';
  if (refresh) await fs.rm(path.join(cacheDir(), file), { force: true });
  progress('EvalPlus: downloading results.json');
  const data = await cached(file, async () => (await fetchJson('https://evalplus.github.io/results.json')).data);
  const models = [];
  const scores = [];
  const key = { humaneval: 'HumanEval', 'humaneval+': 'HumanEval+', mbpp: 'MBPP', 'mbpp+': 'MBPP+' };
  for (const [name, r] of Object.entries(data || {})) {
    const hf = /huggingface\.co\/([^/]+\/[^/?#]+)/.exec(r.link || '');
    const meta = parseModelName(name, { sizeB: isNum(r.size) ? r.size : undefined, ...(hf ? { org: hf[1].split('/')[0] } : {}),
      kind: r.prompted ? 'instruct' : 'base' });
    models.push({ name, ...(hf ? { hfId: hf[1] } : {}), ...meta });
    for (const [k, b] of Object.entries(key)) {
      const v = r['pass@1']?.[k];
      if (isNum(v)) scores.push({ source: 'evalplus', model: name, benchmark: b, value: v });
    }
  }
  progress(`EvalPlus: ${models.length} models`);
  return writeSource({
    key: 'evalplus', title: 'EvalPlus leaderboard (HumanEval+ / MBPP+)', kind: 'leaderboard', origin: 'evalplus',
    url: 'https://evalplus.github.io/leaderboard.html',
    description: 'Greedy pass@1 of open and closed models on HumanEval, HumanEval+, MBPP and MBPP+, run by the EvalPlus team.',
    notes: ['Chat models ("prompted") get an instruction prompt, base models complete the function; your lm-eval prompts differ, so expect a few points of difference.',
      'MBPP here is the 378-problem MBPP+ subset with the original tests (evalkit_mbpp_plus_base), not the 500-problem 3-shot lm-eval mbpp.',
      'HumanEval is matched to your humaneval result, or humaneval_instruct when the evaluation only has that.'],
    benchmarks: EVALPLUS_BENCHMARKS, retrievedAt: new Date(),
  }, models, scores);
}

/* ------------------------------------------- import: Open LLM Leaderboard v1 */
// Model makers only (not community fine-tunes).
export const V1_ORGS = ['meta-llama', 'huggyllama', 'mistralai', 'Qwen', 'google', 'microsoft', 'tiiuae', '01-ai', 'deepseek-ai',
  'EleutherAI', 'facebook', 'bigscience', 'allenai', 'stabilityai', 'mosaicml', 'internlm', 'baichuan-inc', 'THUDM', 'nvidia',
  'CohereForAI', 'upstage', 'openlm-research', 'TinyLlama', 'HuggingFaceH4', 'lmsys', 'databricks', 'cerebras', 'Salesforce', 'ibm',
  'apple', 'openai-community', 'gpt2', 'bigcode', 'codellama', 'Deci', 'xverse', 'openbmb', 'Intel', 'h2oai', 'togethercomputer'];

const V1_BENCHMARKS = {
  'ARC': { label: 'ARC-Challenge', setting: '25-shot, acc_norm', order: 0, evalkit: [{ tasks: 'arc_challenge', metric: 'acc_norm', filter: 'none' }] },
  'HellaSwag': { label: 'HellaSwag', setting: '10-shot, acc_norm', order: 1, evalkit: [{ tasks: 'hellaswag', metric: 'acc_norm', filter: 'none' }] },
  'MMLU': { label: 'MMLU', setting: '5-shot, acc, plain mean of 57 subjects', order: 2,
    evalkit: [{ entry: 'mmlu', metric: 'acc', filter: 'none', aggregate: 'mean' }],
    note: 'v1 used an older harness prompt (hendrycksTest); expect differences of about 1 point' },
  'TruthfulQA': { label: 'TruthfulQA (mc2)', setting: '0-shot, mc2', order: 3, evalkit: [{ tasks: 'truthfulqa_mc2', metric: 'acc', filter: 'none' }] },
  'Winogrande': { label: 'Winogrande', setting: '5-shot, acc', order: 4, evalkit: [{ tasks: 'winogrande', metric: 'acc', filter: 'none' }] },
  'GSM8K': { label: 'GSM8K', setting: '5-shot, exact match', order: 5, evalkit: [{ tasks: 'gsm8k', metric: 'exact_match', filter: 'strict-match' }],
    note: 'v1 used the older harness answer extraction; compare with strict-match' },
};

function v1Scores(results) {
  const out = {};
  const r = results || {};
  const pick = (k, m) => (isNum(r[k]?.[m]) ? r[k][m] : undefined);
  out.ARC = pick('harness|arc:challenge|25', 'acc_norm');
  out.HellaSwag = pick('harness|hellaswag|10', 'acc_norm');
  out.TruthfulQA = pick('harness|truthfulqa:mc|0', 'mc2');
  out.Winogrande = pick('harness|winogrande|5', 'acc');
  out.GSM8K = pick('harness|gsm8k|5', 'acc');
  const mmlu = Object.entries(r).filter(([k]) => k.startsWith('harness|hendrycksTest-')).map(([, v]) => v.acc).filter(isNum);
  if (mmlu.length === 57) out.MMLU = mmlu.reduce((s, x) => s + x, 0) / mmlu.length;
  return out;
}

async function listTree(repoPath) {
  const files = [];
  let url = `https://huggingface.co/api/datasets/open-llm-leaderboard-old/results/tree/main/${repoPath}?recursive=true`;
  while (url) {
    const { data, headers } = await fetchJson(url);
    files.push(...data.filter((t) => t.type === 'file').map((t) => t.path));
    const link = headers.get('link') || '';
    const m = /<([^>]+)>;\s*rel="next"/.exec(link);
    url = m ? m[1] : null;
  }
  return files;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i; i += 1; await fn(items[k], k); } }));
}

export async function importLeaderboardV1({ refresh = false, progress = () => {}, orgs = V1_ORGS } = {}) {
  if (refresh) await fs.rm(path.join(cacheDir(), 'v1'), { recursive: true, force: true });
  const perModel = new Map(); // hfId -> [files]
  for (const org of orgs) {
    let files = [];
    try {
      files = await cached(`v1/tree/${org}.json`, () => listTree(org));
    } catch (err) {
      if (!/HTTP 404/.test(err.message)) progress(`Leaderboard v1: ${org}: ${err.message}`);
      continue;
    }
    for (const f of files.filter((x) => x.endsWith('.json'))) {
      const parts = f.split('/');
      if (parts.length !== 3) continue;
      const id = `${parts[0]}/${parts[1]}`;
      if (!perModel.has(id)) perModel.set(id, []);
      perModel.get(id).push(f);
    }
    progress(`Leaderboard v1: listed ${org} (${perModel.size} models so far)`);
  }
  const allFiles = [...perModel.values()].flat();
  let done = 0;
  const results = new Map();
  await pool(allFiles, 8, async (f) => {
    try {
      const data = await cached(`v1/files/${f}`, async () => {
        const { data: d } = await fetchJson(`https://huggingface.co/datasets/open-llm-leaderboard-old/results/resolve/main/${f.split('/').map(encodeURIComponent).join('/')}`);
        return { results: d.results, config_general: { model_dtype: d.config_general?.model_dtype, model_size: d.config_general?.model_size } };
      });
      results.set(f, data);
    } catch (err) {
      results.set(f, { error: err.message });
    }
    done += 1;
    if (done % 50 === 0 || done === allFiles.length) progress(`Leaderboard v1: ${done} / ${allFiles.length} result files`);
  });
  const models = [];
  const scores = [];
  for (const [hfId, files] of perModel) {
    // later files (reruns, new tasks) override earlier ones per benchmark
    const merged = {};
    // full-precision runs only: the archive also holds 8-bit / 4-bit / GPTQ runs of the same model
    const fullPrecision = (f) => /float16|bfloat16|float32/i.test(String(results.get(f)?.config_general?.model_dtype || ''));
    for (const f of files.sort().filter(fullPrecision)) Object.assign(merged, Object.fromEntries(Object.entries(v1Scores(results.get(f)?.results)).filter(([, v]) => v !== undefined)));
    if (!Object.keys(merged).length) continue;
    const name = hfId.split('/').pop();
    models.push({ name, hfId, ...parseModelName(name, { org: hfId.split('/')[0] }) });
    for (const [b, v] of Object.entries(merged)) scores.push({ source: 'hf:leaderboard_v1', model: name, benchmark: b, value: v * 100 });
  }
  const result = await writeSource({
    key: 'hf:leaderboard_v1', title: 'Open LLM Leaderboard v1 (Hugging Face, archived)', kind: 'leaderboard', origin: 'leaderboard_v1',
    url: 'https://huggingface.co/datasets/open-llm-leaderboard-old/results',
    description: `Models of the original model makers (${orgs.length} organizations), evaluated by Hugging Face in 2023 - mid 2024.`,
    notes: ['Evaluated with an older lm-evaluation-harness version; prompts and answer extraction differ slightly from lm-eval 0.4.',
      'No chat template was used, also for chat models.',
      'Run the suite "open_llm_leaderboard_v1" (same tasks and shot counts) to compare.'],
    benchmarks: V1_BENCHMARKS, suite: 'open_llm_leaderboard_v1', retrievedAt: new Date(),
  }, models, scores);
  await ensureSuite('open_llm_leaderboard_v1', 'Open LLM Leaderboard v1 benchmarks with its shot counts', [
    { name: 'arc_challenge', num_fewshot: 25 }, { name: 'hellaswag', num_fewshot: 10 }, { name: 'mmlu', num_fewshot: 5 },
    { name: 'truthfulqa_mc2', num_fewshot: 0 }, { name: 'winogrande', num_fewshot: 5 }, { name: 'gsm8k', num_fewshot: 5 }]);
  return result;
}

/** A shared suite that reproduces a leaderboard's settings (created once; edits are kept). */
async function ensureSuite(name, description, tasks) {
  if (await Suite.exists({ name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED)) return;
  await Suite.create({ name, description, priority: 5, defaults: {}, tasks, exclude: [], source: 'dashboard', owner: null });
}

/* ------------------------------------------------------------- uploads */
/** CSV columns: model, benchmark, value [, size_b, kind, setting, hf_id]. */
export async function importCsv(text, { key, title, url }) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim());
  const head = lines.shift().split(',').map((h) => h.trim().toLowerCase());
  const col = (n) => head.indexOf(n);
  if (col('model') < 0 || col('benchmark') < 0 || col('value') < 0) throw Object.assign(new Error('CSV needs the columns model, benchmark, value'), { status: 400 });
  const doc = { id: key, title, url, models: {}, model_info: {}, benchmarks: {} };
  for (const line of lines) {
    const c = line.split(',').map((x) => x.trim());
    const model = c[col('model')]; const b = c[col('benchmark')]; const v = Number(c[col('value')]);
    if (!model || !b || !Number.isFinite(v)) continue;
    (doc.models[model] ||= {})[b] = v;
    const info = {};
    if (col('size_b') >= 0 && c[col('size_b')]) info.size_b = Number(c[col('size_b')]);
    if (col('kind') >= 0 && c[col('kind')]) info.kind = c[col('kind')];
    if (col('hf_id') >= 0 && c[col('hf_id')]) info.hf_id = c[col('hf_id')];
    doc.model_info[model] = { ...(doc.model_info[model] || {}), ...info };
    if (col('setting') >= 0 && c[col('setting')]) doc.benchmarks[b] = { setting: c[col('setting')] };
  }
  return importReferenceDocument(doc, { key: `upload:${key}`, origin: 'upload', kind: 'custom' });
}

/* -------------------------------------------------- background imports */
export const importState = { running: false, kind: null, message: null, lastResult: null, lastError: null, finishedAt: null };

export function startImport(kind, opts = {}) {
  if (importState.running) throw Object.assign(new Error(`an import (${importState.kind}) is running`), { status: 409 });
  Object.assign(importState, { running: true, kind, message: 'starting', lastError: null });
  const progress = (message) => { importState.message = message; broadcast('references:import', { ...importState }); };
  broadcast('references:import', { ...importState });
  const job = kind === 'project' ? Promise.all([importProjectReferences(), importDashboardReferences()]).then(([a, b]) => [...a, ...b])
    : kind === 'leaderboard_v2' ? importLeaderboardV2({ ...opts, progress })
      : kind === 'leaderboard_v1' ? importLeaderboardV1({ ...opts, progress })
        : kind === 'evalplus' ? importEvalPlus({ ...opts, progress })
        : Promise.reject(new Error(`unknown import ${kind}`));
  job.then((r) => { importState.lastResult = r; importState.message = 'done'; })
    .catch((err) => { importState.lastError = err.message; importState.message = 'failed'; })
    .finally(() => { importState.running = false; importState.finishedAt = new Date(); broadcast('references:import', { ...importState }); });
  return { ...importState };
}

/** At server start: import eval_project's reference tables once when there are none. */
export async function autoloadReferences(log = console) {
  try {
    if (!(await hasReferenceSource({ origin: 'project' }))) {
      const r = await importProjectReferences();
      log.info?.(`references: ${r.length} table(s) imported from eval_project configs/references`);
    }
    // model-card tables in eval_dashboard/references: re-imported at every start (they are small)
    const cards = await importDashboardReferences();
    if (cards.length) log.info?.(`references: ${cards.length} model-card table(s) loaded from references/`);
    if (!(await hasReferenceSource({ origin: 'evalplus' }))) {
      importEvalPlus().then((r) => log.info?.(`references: EvalPlus leaderboard imported (${r?.models ?? '?'} models)`))
        .catch((err) => log.warn?.(`references: EvalPlus leaderboard not imported (${err.message}); import it on Reference -> Sources`));
    }
  } catch (err) {
    log.error?.(`references: ${err.message}`);
  }
}

/* ---------------------------------------------------------- comparison */
const globRe = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

function rowValue(rows, metric, filter) {
  const r = (rows || []).find((x) => x.metric === metric && (!filter || x.filter === filter));
  return r && isNum(r.value) ? r : null;
}

/** Our value of one evalkit part for one evaluation (0-1 scale), with stderr when known. */
function partValue(part, entries, tasks) {
  if (part.entry && !part.aggregate) {
    const er = entries.get(part.entry);
    const m = er ? (er.metrics || []).find((x) => x.metric === part.metric && (!part.filter || x.filter === part.filter)) : null;
    return m && isNum(m.value) ? { value: m.value, stderr: m.stderr ?? null, n: m.n_evaluated ?? null, complete: er.complete } : null;
  }
  const leaves = part.entry ? tasks.filter((t) => t.entry === part.entry) : tasks.filter((t) => globRe(part.tasks).test(t.task));
  const vals = leaves.map((t) => ({ t, r: rowValue(t.rows, part.metric, part.filter) })).filter((x) => x.r);
  if (!vals.length) return null;
  if (!part.aggregate || vals.length === 1) {
    const r = vals[0].r;
    return { value: r.value, stderr: r.stderr ?? null, n: r.n_evaluated ?? null, complete: true, nTasks: vals.length };
  }
  if (part.aggregate === 'weighted') {
    const w = vals.map((x) => x.r.n_evaluated || x.r.n_total || 1);
    const W = w.reduce((s, x) => s + x, 0);
    const value = vals.reduce((s, x, i) => s + x.r.value * w[i], 0) / W;
    const se = vals.every((x) => isNum(x.r.stderr)) ? Math.sqrt(vals.reduce((s, x, i) => s + ((w[i] / W) ** 2) * x.r.stderr ** 2, 0)) : null;
    return { value, stderr: se, n: W, complete: true, nTasks: vals.length };
  }
  const value = vals.reduce((s, x) => s + x.r.value, 0) / vals.length;
  const se = vals.every((x) => isNum(x.r.stderr)) ? Math.sqrt(vals.reduce((s, x) => s + x.r.stderr ** 2, 0)) / vals.length : null;
  return { value, stderr: se, complete: true, nTasks: vals.length };
}

function ourBenchmark(spec, entries, tasks) {
  if (!spec?.evalkit?.length) return null;
  // `evalkit` first, then each list of `evalkit_alt` (e.g. the instruct-prompt variant of the same benchmark)
  let parts = null;
  let used = null;
  for (const set of [spec.evalkit, ...(spec.evalkit_alt || [])]) {
    const vals = (set || []).map((p) => partValue(p, entries, tasks));
    if (vals.length && vals.every(Boolean)) { parts = vals; used = set; break; }
  }
  if (!parts) return null;
  // which of the evaluation's benchmarks (suite entries) this number is made of
  const uses = [...new Set(used.flatMap((p) => (p.entry ? [p.entry]
    : tasks.filter((t) => globRe(p.tasks).test(t.task)).map((t) => t.entry))))].filter(Boolean).sort();
  const value = (parts.reduce((s, p) => s + p.value, 0) / parts.length) * 100;
  const se = parts.every((p) => isNum(p.stderr)) ? (Math.sqrt(parts.reduce((s, p) => s + p.stderr ** 2, 0)) / parts.length) * 100 : null;
  return { value, stderr: se, ci95_low: isNum(se) ? value - 1.96 * se : null, ci95_high: isNum(se) ? value + 1.96 * se : null,
    complete: parts.every((p) => p.complete !== false), uses };
}

/** Size in B parameters guessed from an evaluation's model name / served name / path. */
export function guessSize(ev) {
  const cands = [ev.modelName, ev.modelSnapshot?.served_model_name, ev.modelSnapshot?.model_path].filter(Boolean)
    .map((s) => String(s).split(/[\\/]/).pop());
  for (const c of cands) {
    const p = parseModelName(c);
    if (isNum(p.sizeB)) return { sizeB: p.sizeB, family: p.family, kind: p.kind };
  }
  return { sizeB: null, family: null, kind: null };
}

/**
 * Compare evaluations with reference models.
 * @returns {{evaluations, sources, rows: [{source, benchmark, label, setting, note, ours: {evalId: {...}}, refs: {model: value}, rank}], models}}
 */
export async function compareWithReferences({ evaluations, models = [], sources = [] }) {
  const evs = evaluations;
  const srcs = await listReferenceSources(sources);
  const evData = [];
  for (const ev of evs) {
    const [entries, tasks] = await Promise.all([
      EntryResult.find({ evaluation: ev._id }, { entry: 1, metrics: 1, complete: 1 }).lean(),
      TaskResult.find({ evaluation: ev._id }, { task: 1, entry: 1, rows: 1 }).lean(),
    ]);
    evData.push({ ev, entries: new Map(entries.map((e) => [e.entry, e])), tasks });
  }
  const scoreRows = models.length ? await referenceScores({ sources: srcs.map((s) => s.key), models }) : [];
  const byKey = new Map();
  for (const s of scoreRows) byKey.set(`${s.source}|${s.benchmark}|${s.model}`, s.value);
  const rows = [];
  for (const src of srcs) {
    const benches = Object.entries(src.benchmarks || {}).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0));
    for (const [b, spec] of benches) {
      const ours = {};
      for (const d of evData) {
        const v = ourBenchmark(spec, d.entries, d.tasks);
        if (v) ours[String(d.ev._id)] = v;
      }
      const refs = {};
      for (const m of models) {
        const v = byKey.get(`${src.key}|${b}|${m}`);
        if (isNum(v)) refs[m] = v;
      }
      if (!Object.keys(ours).length && !Object.keys(refs).length) continue;
      rows.push({ source: src.key, benchmark: b, label: spec.label || b, setting: spec.setting || null, note: spec.note || spec.why || null,
        reproducible: Boolean(spec.evalkit?.length), ours, refs });
    }
  }
  return {
    sources: srcs.map((s) => ({ key: s.key, title: s.title, url: s.url, notes: s.notes, suite: s.suite, kind: s.kind })),
    rows,
  };
}

/**
 * Where one of your evaluations stands among ALL published models, benchmark by benchmark.
 *
 * A "session" is one published benchmark of one source (e.g. GSM8K in the Qwen3 report) that the
 * evaluation can be scored on (its `evalkit` mapping). For each session: your score and every
 * reference model that has it, ranked. The aggregate covers the reference models that have ALL
 * sessions in scope (`partial` counts the others): their averages and yours span the same sessions,
 * so the rank is your place in the list sorted by average.
 *
 * @param ev        the evaluation (lean document)
 * @param sources   limit to these source keys; empty = all sources the evaluation matches
 */
export async function evaluationStandings(ev, { sources = [] } = {}) {
  const [allSources, entryDocs, tasks] = await Promise.all([
    listReferenceSources(),
    EntryResult.find({ evaluation: ev._id }, { entry: 1, metrics: 1, complete: 1, headline: 1 }).lean(),
    TaskResult.find({ evaluation: ev._id }, { task: 1, entry: 1, rows: 1 }).lean(),
  ]);
  const entries = new Map(entryDocs.map((e) => [e.entry, e]));
  // every (source, benchmark) the evaluation has a score for
  const all = [];
  for (const src of allSources) {
    const benches = Object.entries(src.benchmarks || {}).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0));
    for (const [b, spec] of benches) {
      const ours = ourBenchmark(spec, entries, tasks);
      if (ours) all.push({ key: `${src.key}|${b}`, source: src.key, benchmark: b, label: spec.label || b, setting: spec.setting || null, note: spec.note || spec.why || null, ours });
    }
  }
  const modelCounts = new Map((await Evaluation.aggregate([{ $match: { origin: 'reference' } }, { $group: { _id: '$suiteName', n: { $sum: 1 } } }]))
    .map((x) => [x._id, x.n]));
  // every source, matching or not (the page lets you pick any); matching ones first
  const sourceList = allSources.map((s) => ({ key: s.key, title: s.title, url: s.url || null, kind: s.kind,
    nSessions: all.filter((x) => x.source === s.key).length, nModels: modelCounts.get(s.key) || 0,
    nBenchmarks: Object.keys(s.benchmarks || {}).length }))
    .filter((s) => s.nModels).sort((a, b) => b.nSessions - a.nSessions || b.nModels - a.nModels || String(a.title).localeCompare(String(b.title)));
  const scope = sources.length ? all.filter((x) => sources.includes(x.source)) : all;
  // for the chosen sources: their benchmarks and what an evaluation needs to be scored on them
  const describe = (part) => [part.entry || part.tasks, part.metric, part.filter && part.filter !== 'none' ? part.filter : null].filter(Boolean).join(' · ');
  const sourceInfo = allSources.filter((s) => sources.includes(s.key)).map((s) => ({
    key: s.key, title: s.title, suite: s.suite || null,
    benchmarks: Object.entries(s.benchmarks || {}).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0)).map(([b, spec]) => ({
      benchmark: b, label: spec.label || b, setting: spec.setting || null,
      needs: [spec.evalkit, ...(spec.evalkit_alt || [])].filter((set) => set?.length).map((set) => set.map(describe).join(' + ')),
      matched: all.some((x) => x.key === `${s.key}|${b}`),
    })),
  }));
  const ownEntries = entryDocs.map((e) => ({ entry: e.entry, metric: e.headline?.metric || null,
    value: isNum(e.headline?.value) ? (isProportionMetric(e.headline.metric) ? e.headline.value * 100 : e.headline.value) : null }));
  const out = { guess: guessSize(ev), sources: sourceList, sourceInfo, entries: ownEntries, sessions: [], aggregate: null, models: {} };
  if (!scope.length) return out;

  const scores = await referenceScores({ sources: [...new Set(scope.map((x) => x.source))] });
  const bySession = new Map();
  for (const s of scores) {
    const k = `${s.source}|${s.benchmark}`;
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k).push({ model: s.model, value: s.value });
  }
  const sessions = scope.map((x) => {
    const refs = (bySession.get(x.key) || []).sort((a, b) => b.value - a.value);
    const mine = x.ours.value;
    const above = refs.filter((r) => r.value > mine).length;
    return { ...x, refs, rank: above + 1, of: refs.length + 1, beat: refs.length ? (refs.length - above) / refs.length : null };
  }).filter((x) => x.refs.length);
  out.sessions = sessions;

  // aggregate: the reference models that have EVERY session, so each average covers the same sessions
  // as yours and the rank is your place in the list sorted by average (no score/rank contradiction)
  const per = new Map();
  for (const s of sessions) {
    for (const r of s.refs) {
      if (!per.has(r.model)) per.set(r.model, []);
      per.get(r.model).push(r.value);
    }
  }
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const ours = sessions.length ? avg(sessions.map((s) => s.ours.value)) : null;
  const rows = [...per.entries()].filter(([, xs]) => sessions.length && xs.length === sessions.length)
    .map(([model, xs]) => { const value = avg(xs); return { model, value, delta: ours - value }; })
    .sort((a, b) => b.value - a.value);
  out.aggregate = {
    nSessions: sessions.length, ours, rows, rank: rows.filter((r) => r.value > ours).length + 1, of: rows.length + 1,
    partial: per.size - rows.length,
  };
  const names = [...new Set([...per.keys()])];
  const meta = await listReferenceModels({ names });
  for (const m of meta) out.models[m.name] = { family: m.family, sizeB: m.sizeB, activeB: m.activeB, kind: m.kind, version: m.version, ...dossierFacets(m) };
  return out;
}

/** Reference models closest in size (and same family first) to an evaluation's model. */
export async function suggestModels(ev, { limit = 8 } = {}) {
  const g = guessSize(ev);
  const all = (await listReferenceModels()).filter((m) => m.sizeB > 0);
  const counts = new Map(all.map((m) => [m.name, m.nScores]));
  const scored = all.map((m) => {
    const sizeGap = isNum(g.sizeB) ? Math.abs(Math.log((m.sizeB || 1) / g.sizeB)) : 0;
    return { ...m, nScores: counts.get(m.name), score: sizeGap - (g.family && m.family === g.family ? 0.4 : 0) - (g.kind && m.kind === g.kind ? 0.2 : 0) - Math.min(0.3, (counts.get(m.name) || 0) / 60) };
  });
  scored.sort((a, b) => a.score - b.score);
  return { guess: g, models: scored.slice(0, limit) };
}


/* --------------------------------------------- reference model drawer: similar models, fields */

/**
 * Reference models similar to one reference model: close in size (log scale), same family / kind
 * first, and sharing published benchmarks. Each comes with a head-to-head on the (source, benchmark)
 * pairs both have: mean difference (them - this model) and how often they score higher.
 */
export async function similarReferenceModels(name, { limit = 12 } = {}) {
  const all = await listReferenceModels();
  const me = all.find((m) => m.name === name);
  if (!me) return null;
  const mine = await referenceScores({ models: [name] });
  const key = (s) => `${s.source}|${s.benchmark}`;
  const myVals = new Map(mine.map((s) => [key(s), s.value]));
  const gap = (m) => (isNum(me.sizeB) && isNum(m.sizeB) && m.sizeB > 0 ? Math.abs(Math.log(m.sizeB / me.sizeB)) : 1.5);
  const prelim = all.filter((m) => m.name !== name)
    .map((m) => ({ ...m, score: gap(m) - (me.family && m.family === me.family ? 0.5 : 0) - (me.kind && m.kind === me.kind ? 0.25 : 0) }))
    .sort((a, b) => a.score - b.score).slice(0, 60);
  const theirs = await referenceScores({ models: prelim.map((m) => m.name) });
  const by = new Map();
  for (const s of theirs) {
    const mv = myVals.get(key(s));
    if (!isNum(mv)) continue;
    const x = by.get(s.model) || { n: 0, diff: 0, higher: 0, sources: new Set() };
    x.n += 1; x.diff += s.value - mv; if (s.value > mv) x.higher += 1; x.sources.add(s.source);
    by.set(s.model, x);
  }
  return {
    model: me,
    models: prelim.map((m) => {
      const x = by.get(m.name);
      return { name: m.name, family: m.family, sizeB: m.sizeB, activeB: m.activeB, kind: m.kind, nScores: m.nScores,
        shared: x?.n || 0, meanDiff: x ? x.diff / x.n : null, higher: x?.higher || 0, sources: x ? [...x.sources] : [],
        // shared benchmarks make a comparison possible: prefer them among equally close models
        score: m.score - Math.min(0.6, (x?.n || 0) / 20) };
    }).sort((a, b) => a.score - b.score).slice(0, limit),
  };
}

/**
 * One published benchmark of one source: the full ranking of reference models, and your evaluations
 * scored on it (through the source's evalkit mapping), each with the rank it would take.
 */
export async function benchmarkField({ source, benchmark, scope }) {
  const [src] = await listReferenceSources([source]);
  if (!src) return null;
  const spec = src.benchmarks?.[benchmark] || {};
  const rows = (await referenceScores({ sources: [source] })).filter((s) => s.benchmark === benchmark).sort((a, b) => b.value - a.value);
  const meta = new Map((await listReferenceModels({ names: rows.map((r) => r.model) })).map((m) => [m.name, m]));
  const ranking = rows.map((r, i) => ({ rank: rows.filter((x) => x.value > r.value).length + 1, model: r.model, value: r.value,
    family: meta.get(r.model)?.family || null, sizeB: meta.get(r.model)?.sizeB ?? null, kind: meta.get(r.model)?.kind || null, i }));
  const evaluations = [];
  if (spec.evalkit?.length && scope) {
    const evs = await Evaluation.find({ $and: [scope, { status: 'completed' }] }, { name: 1, modelName: 1, suiteName: 1, checkpoint: 1, finishedAt: 1 }).lean();
    const ids = evs.map((e) => e._id);
    const [ers, trs] = await Promise.all([
      EntryResult.find({ evaluation: { $in: ids } }, { evaluation: 1, entry: 1, metrics: 1, complete: 1 }).lean(),
      TaskResult.find({ evaluation: { $in: ids } }, { evaluation: 1, task: 1, entry: 1, rows: 1 }).lean(),
    ]);
    const entriesOf = new Map(); const tasksOf = new Map();
    for (const e of ers) { const k = String(e.evaluation); if (!entriesOf.has(k)) entriesOf.set(k, new Map()); entriesOf.get(k).set(e.entry, e); }
    for (const t of trs) { const k = String(t.evaluation); if (!tasksOf.has(k)) tasksOf.set(k, []); tasksOf.get(k).push(t); }
    for (const ev of evs) {
      const k = String(ev._id);
      if (!entriesOf.has(k)) continue;
      const ours = ourBenchmark(spec, entriesOf.get(k), tasksOf.get(k) || []);
      if (!ours) continue;
      evaluations.push({ _id: ev._id, name: ev.name, modelName: ev.modelName, suiteName: ev.suiteName, checkpoint: ev.checkpoint || null,
        finishedAt: ev.finishedAt, value: ours.value, ci95_low: ours.ci95_low, ci95_high: ours.ci95_high,
        rank: rows.filter((x) => x.value > ours.value).length + 1, of: rows.length + 1 });
    }
    evaluations.sort((a, b) => b.value - a.value);
  }
  const describe = (p) => [p.entry || p.tasks, p.metric, p.filter && p.filter !== 'none' ? p.filter : null].filter(Boolean).join(' · ');
  return { source: { key: src.key, title: src.title, url: src.url || null }, benchmark, label: spec.label || benchmark, setting: spec.setting || null,
    note: spec.note || spec.why || null, mapped: Boolean(spec.evalkit?.length),
    needs: [spec.evalkit, ...(spec.evalkit_alt || [])].filter((x) => x?.length).map((set) => set.map(describe).join(' + ')),
    ranking, evaluations };
}

/**
 * Filter facets of a reference model from its dossier (Compare with mine): organization, release month,
 * dense or mixture-of-experts, context length (max_position_embeddings), license. null where unknown.
 */
function dossierFacets(m) {
  const { architecture: a, family: f } = dossierFor(m.name, { family: m.family });
  const released = f?.release_date?.value ? String(f.release_date.value).slice(0, 7) : null;
  const moe = a ? Boolean(a.moe || a.num_experts || a.n_routed_experts) : (isNum(m.activeB) ? true : null);
  return { organization: f?.organization || null, released, moe, context: a?.max_position_embeddings || null,
    license: a?.license || f?.license?.value || null };
}
