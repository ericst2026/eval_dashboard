/**
 * Analysis report of one evaluation (Evaluation → "Analysis report"): where the model is weak, why, and
 * what to train next.
 *
 *   1. Internal analysis (always; no LLM): every benchmark's score against reference levels
 *      (references/standards/llm-thresholds.json: random baseline and the levels "minimum" (barely usable),
 *      "usable" (a good 7-14B instruct model), "strong" (70B+ / frontier 2024-25), derived from published
 *      results; no standard defines fixed numeric thresholds, see references/standards/README.md),
 *      the score above chance (normalized: random = 0, perfect = 100), a summary per domain (knowledge,
 *      reasoning, math, code, ...), the weakest subjects inside a benchmark (its subtasks, or a subject
 *      field of the documents such as mmlu_pro's category), signs that the setup and not the model is at
 *      fault (answers cut off, no answer extracted, request errors) and, per weak domain, the kinds of
 *      training data and methods that usually improve it.
 *   2. Teacher LLM (optional; the analysis LLM of the Settings page): reads failed samples of the weakest
 *      benchmarks and labels each with an error category and the decisive part of the model output, then
 *      writes a narrative (summary, causes, training recommendations) from the facts above. The benchmark
 *      scores stay authoritative; the teacher only explains failures.
 *
 * Stored as an Insight (scope 'evaluation-report', key = evaluation id) with the structured data.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DASHBOARD_ROOT } from '../config.js';
import { EntryResult, Evaluation, Insight, Sample, TaskResult } from '../models/index.js';
import { complete, getLlmConfig } from './llm.js';
import { isProportion } from './stats.js';

const STANDARDS = path.join(DASHBOARD_ROOT, 'references', 'standards', 'llm-thresholds.json');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const f1 = (v) => (isNum(v) ? (Math.round(v * 10) / 10).toFixed(1) : '–');
const LEVELS = ['below_minimum', 'minimum', 'usable', 'strong'];
const LEVEL_TEXT = {
  en: { below_minimum: 'below minimum', minimum: 'minimum', usable: 'usable', strong: 'strong' },
  ja: { below_minimum: '最低水準未満', minimum: '最低水準', usable: '実用水準', strong: '高水準' },
};
const LANG = { en: 'English', ja: 'Japanese (日本語)' };
const T = {
  en: {
    title: 'Analysis report', overview: 'Overview', how: 'How to read this report', domains: 'Performance by domain', benchmarks: 'Performance by benchmark',
    subjects: 'Weakest subjects inside the benchmarks', signals: 'Problems of the setup (fix before drawing conclusions)', recommend: 'What to train next',
    teacher: 'Failure analysis by the teacher LLM', narrative: 'Teacher LLM: summary and recommendations', sources: 'Sources of the reference levels',
    none: 'none', noLevels: 'no reference levels for this benchmark', teacherOff: 'Teacher LLM not used',
  },
  ja: {
    title: '分析レポート', overview: '概要', how: 'このレポートの読み方', domains: '領域ごとの性能', benchmarks: 'ベンチマークごとの性能',
    subjects: 'ベンチマーク内で最も弱い科目', signals: '設定の問題（結論の前に修正）', recommend: '次に学習すべきこと',
    teacher: '教師 LLM による失敗分析', narrative: '教師 LLM: まとめと推奨', sources: '参照水準の出典',
    none: 'なし', noLevels: 'このベンチマークの参照水準はありません', teacherOff: '教師 LLM は使用していません',
  },
};
/** Error categories the teacher assigns (one per failed sample). */
export const ERROR_CATEGORIES = ['knowledge_gap', 'reasoning_error', 'calculation_error', 'misread_question', 'format_or_extraction',
  'incomplete_or_truncated', 'instruction_not_followed', 'hallucination', 'refusal', 'gold_label_issue', 'other'];
const SUBJECT_FIELDS = ['subject', 'category', 'discipline', 'field', 'subfield', 'topic', 'domain', 'type', 'level', 'difficulty', 'src', 'source'];

let standardsCache = { mtime: 0, data: null };
/** The reference levels (re-read when the file changes); null if the file is missing. */
export function loadStandards() {
  let st;
  try { st = fs.statSync(STANDARDS); } catch { return null; }
  if (st.mtimeMs !== standardsCache.mtime) {
    const data = JSON.parse(fs.readFileSync(STANDARDS, 'utf8'));
    const byAlias = new Map();
    for (const b of data.benchmarks || []) for (const a of [b.name, ...(b.aliases || [])]) byAlias.set(a, b);
    standardsCache = { mtime: st.mtimeMs, data: { ...data, byAlias, domainById: new Map((data.domains || []).map((d) => [d.id, d])) } };
  }
  return standardsCache.data;
}

/** The reference benchmark of a suite entry: exact name, then without evalkit_ / evalkit_q35_ / leaderboard_ prefixes. */
export function benchmarkFor(entry, standards = loadStandards()) {
  if (!standards) return null;
  const tries = [entry, entry.replace(/^evalkit_q35_/, ''), entry.replace(/^evalkit_/, ''), entry.replace(/^leaderboard_/, ''),
    entry.replace(/_(cot|zeroshot|fewshot|instruct|plus|base|generative)(_.*)?$/, '')];
  for (const n of tries) if (standards.byAlias.has(n)) return standards.byAlias.get(n);
  return null;
}

/**
 * Level of a score against a reference benchmark. Scores in percent (0-100) for percent units; raw values otherwise.
 * Lower-is-better benchmarks (perplexity, bias): the levels are maximum values.
 */
export function levelOf(value, bench) {
  if (!isNum(value) || !bench?.levels) return null;
  const { minimum, usable, strong } = bench.levels;
  const higher = bench.higher_is_better !== false;
  const meets = (x) => (isNum(x) ? (higher ? value >= x : value <= x) : false);
  if (meets(strong)) return 'strong';
  if (meets(usable)) return 'usable';
  if (meets(minimum)) return 'minimum';
  return 'below_minimum';
}

/** Score above chance: random baseline = 0, perfect = 100 (percent units, higher is better only). */
export function normalized(value, bench) {
  if (!isNum(value) || !bench || bench.unit !== 'percent' || bench.higher_is_better === false || !isNum(bench.random_baseline)) return null;
  const rb = bench.random_baseline;
  return rb >= 100 ? null : Math.max(-100, ((value - rb) / (100 - rb)) * 100);
}

function subjectField(metas) {
  for (const f of SUBJECT_FIELDS) {
    const vals = metas.map((m) => m?.[f]).filter((v) => typeof v === 'string' && v);
    if (vals.length < metas.length * 0.9) continue;
    const n = new Set(vals).size;
    if (n >= 2 && n <= 80 && n < vals.length / 3) return f;
  }
  return null;
}

/** Per leaf task: failures, cut-off answers, no extracted answer, request errors (from the stored samples). */
async function sampleSignals(evaluationId) {
  const rows = await Sample.aggregate([
    { $match: { evaluation: evaluationId } },
    { $group: {
      _id: '$task', entry: { $first: '$entry' }, requestType: { $first: '$requestType' }, n: { $sum: 1 },
      wrong: { $sum: { $cond: [{ $lt: ['$score', 0.5] }, 1, 0] } },
      truncated: { $sum: { $cond: ['$truncated', 1, 0] } },
      noAnswer: { $sum: { $cond: [{ $and: [{ $eq: ['$requestType', 'GEN'] }, { $or: [
        { $eq: [{ $ifNull: ['$extracted', null] }, null] }, { $eq: ['$extracted', []] }, { $in: [{ $arrayElemAt: [{ $ifNull: [{ $cond: [{ $isArray: '$extracted' }, '$extracted', ['$extracted']] }, []] }, 0] }, ['', '[invalid]', null]] },
      ] }] }, 1, 0] } },
      errors: { $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ['$requestErrors', []] } }, 0] }, 1, 0] } },
    } },
  ]);
  return new Map(rows.map((r) => [r._id, r]));
}

/** Weakest values of a subject field inside one leaf task (≥ 5 documents each). */
async function subjectsOfTask(evaluationId, task) {
  const probe = await Sample.find({ evaluation: evaluationId, task }, { docMeta: 1 }).limit(300).lean();
  const field = subjectField(probe.map((s) => s.docMeta || {}));
  if (!field) return null;
  const groups = await Sample.aggregate([
    { $match: { evaluation: evaluationId, task } },
    { $group: { _id: `$docMeta.${field}`, n: { $sum: 1 }, mean: { $avg: '$score' } } },
    { $match: { n: { $gte: 5 }, _id: { $ne: null } } },
  ]);
  if (groups.length < 2) return null;
  return { field, groups: groups.map((g) => ({ name: String(g._id), n: g.n, value: g.mean * 100 })).sort((a, b) => a.value - b.value) };
}

/** The internal analysis: structured data (no LLM). */
export async function analyseEvaluation(evaluationId) {
  const ev = await Evaluation.findById(evaluationId).lean();
  if (!ev) throw Object.assign(new Error('evaluation not found'), { status: 404 });
  const standards = loadStandards();
  const [entries, tasks, signals] = await Promise.all([
    EntryResult.find({ evaluation: ev._id }).lean(),
    TaskResult.find({ evaluation: ev._id }, { generation: 0 }).lean(),
    sampleSignals(ev._id),
  ]);
  const excluded = new Set(ev.excludedEntries || []);
  const benches = [];
  for (const e of entries) {
    if (excluded.has(e.entry) || !isNum(e.headline?.value)) continue;
    const metric = e.headline.metric;
    const pct = isProportion(metric) ? e.headline.value * 100 : e.headline.value;
    const scale = (x) => (isNum(x) ? (isProportion(metric) ? x * 100 : x) : null);
    const bench = benchmarkFor(e.entry, standards);
    const usableUnit = bench && (bench.unit === 'percent' ? isProportion(metric) : !isProportion(metric));
    const level = usableUnit ? levelOf(pct, bench) : null;
    // the level the 95% interval allows at best: a "below" that may be noise is flagged as uncertain
    const hi = scale(e.headline.ci95_high);
    const uncertain = level && isNum(hi) && levelOf(bench.higher_is_better === false ? scale(e.headline.ci95_low) : hi, bench) !== level;
    const leaves = tasks.filter((t) => t.entry === e.entry && isNum(t.primary?.value))
      .map((t) => ({ task: t.task, value: isProportion(t.primary.metric) ? t.primary.value * 100 : t.primary.value, n: t.primary.n_evaluated }));
    benches.push({
      entry: e.entry, metric, value: pct, ci95: [scale(e.headline.ci95_low), hi], n: e.headline.n_evaluated, complete: e.complete !== false,
      reference: bench ? bench.name : null, domain: bench?.domain || null, levels: usableUnit ? bench.levels : null,
      higherIsBetter: bench ? bench.higher_is_better !== false : true, random: bench?.random_baseline ?? null,
      level, uncertain: Boolean(uncertain), normalized: usableUnit ? normalized(pct, bench) : null,
      gapToUsable: usableUnit && isNum(bench.levels?.usable) ? (bench.higher_is_better === false ? bench.levels.usable - pct : pct - bench.levels.usable) : null,
      leaves,
    });
  }
  // weakest subjects: subtasks of a group, or a subject field of a single task's documents
  const subjects = [];
  for (const b of benches) {
    if (b.leaves.length > 1) {
      const sorted = [...b.leaves].sort((x, y) => x.value - y.value);
      subjects.push({ entry: b.entry, by: 'subtask', mean: b.value, weakest: sorted.slice(0, 5), strongest: sorted.slice(-3).reverse(), n: b.leaves.length });
    } else if (b.leaves.length === 1 && subjects.length < 40) {
      const s = await subjectsOfTask(ev._id, b.leaves[0].task);
      if (s) subjects.push({ entry: b.entry, by: s.field, mean: b.value, weakest: s.groups.slice(0, 5).map((g) => ({ task: g.name, value: g.value, n: g.n })),
        strongest: s.groups.slice(-3).reverse().map((g) => ({ task: g.name, value: g.value, n: g.n })), n: s.groups.length });
    }
  }
  // problems of the setup: these make a low score say little about the model
  const issues = [];
  for (const [task, s] of signals) {
    const share = (k) => (s.n ? s[k] / s.n : 0);
    if (share('truncated') > 0.03) issues.push({ task, entry: s.entry, kind: 'truncated', share: share('truncated'), n: s.n,
      advice: 'answers were cut off at max_gen_toks: raise the task\'s max_gen_toks (Datasets → Generation settings) or check the thinking mode / think end token' });
    if (share('noAnswer') > 0.05) issues.push({ task, entry: s.entry, kind: 'no_answer', share: share('noAnswer'), n: s.n,
      advice: 'no answer could be extracted: check the output format the task expects (few-shot, chat template, stop sequences)' });
    if (share('errors') > 0.01) issues.push({ task, entry: s.entry, kind: 'request_errors', share: share('errors'), n: s.n,
      advice: 'requests failed: check the model server (timeouts, context length) and run the evaluation again' });
  }
  // domains: mean normalized score and the worst level of their benchmarks
  const domains = [];
  const byDomain = new Map();
  for (const b of benches) (byDomain.get(b.domain || 'unclassified') || byDomain.set(b.domain || 'unclassified', []).get(b.domain || 'unclassified')).push(b);
  for (const [id, bs] of byDomain) {
    const meta = standards?.domainById.get(id);
    const norm = bs.map((b) => b.normalized).filter(isNum);
    const ranks = bs.map((b) => LEVELS.indexOf(b.level)).filter((i) => i >= 0);
    const avgRank = ranks.length ? ranks.reduce((a, c) => a + c, 0) / ranks.length : null;
    domains.push({ id, name: meta?.name || id, description: meta?.description || null, improve: meta?.improve || [],
      benchmarks: bs.map((b) => b.entry), meanNormalized: norm.length ? norm.reduce((a, c) => a + c, 0) / norm.length : null,
      level: isNum(avgRank) ? LEVELS[Math.floor(avgRank)] : null, worst: bs.filter((b) => b.level).sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level))[0]?.entry || null });
  }
  domains.sort((a, b) => (LEVELS.indexOf(a.level ?? 'strong') - LEVELS.indexOf(b.level ?? 'strong')) || ((a.meanNormalized ?? 999) - (b.meanNormalized ?? 999)));
  const weakDomains = domains.filter((d) => d.level && LEVELS.indexOf(d.level) < LEVELS.indexOf('usable'));
  return {
    evaluation: { _id: ev._id, name: ev.name, modelName: ev.modelName, suiteName: ev.suiteName, finishedAt: ev.finishedAt, jobId: ev.jobId },
    standards: standards ? { version: standards.meta?.version, levelMeaning: standards.meta?.level_meaning, sources: standards.sources || [] } : null,
    benchmarks: benches.sort((a, b) => (LEVELS.indexOf(a.level ?? 'strong') - LEVELS.indexOf(b.level ?? 'strong')) || ((a.normalized ?? 999) - (b.normalized ?? 999))),
    domains, weakDomains: weakDomains.map((d) => d.id), subjects, issues,
  };
}

const lvl = (lang, l) => (l ? LEVEL_TEXT[lang][l] : '–');

/** The internal analysis as Markdown. */
export function factualMarkdown(a, lang = 'en') {
  const t = T[lang];
  const out = [];
  const ev = a.evaluation;
  out.push(`## ${t.overview}`, '', `- **${ev.modelName}** · suite \`${ev.suiteName}\` · evaluation "${ev.name}"${ev.finishedAt ? ` · ${new Date(ev.finishedAt).toISOString().slice(0, 10)}` : ''}`,
    `- ${a.benchmarks.length} benchmarks; ${a.benchmarks.filter((b) => b.level).length} with reference levels; weak domains: ${a.weakDomains.length ? a.weakDomains.join(', ') : t.none}`, '');
  out.push(`## ${t.how}`, '',
    '- **Levels** (engineering reference levels from published results, not compliance thresholds: no standard defines fixed numeric thresholds for these benchmarks):',
    ...Object.entries(a.standards?.levelMeaning || {}).map(([k, v]) => `  - *${lvl(lang, k)}*: ${v}`),
    '- **Above chance**: the score with the random baseline at 0 and a perfect score at 100, so benchmarks with 2 and with 10 choices compare fairly.',
    '- A level marked **?** may be noise: the 95% interval of the score reaches the next level.', '');
  out.push(`## ${t.domains}`, '', '| Domain | Level | Above chance | Benchmarks |', '|---|---|---:|---|');
  for (const d of a.domains) out.push(`| ${d.name} | ${lvl(lang, d.level)} | ${f1(d.meanNormalized)} | ${d.benchmarks.join(', ')} |`);
  out.push('', `## ${t.benchmarks}`, '', '| Benchmark | Score | 95% CI | Above chance | Level | min / usable / strong | vs usable |', '|---|---:|---|---:|---|---|---:|');
  for (const b of a.benchmarks) {
    out.push(`| ${b.entry}${b.complete ? '' : ' *'} | ${f1(b.value)} | ${isNum(b.ci95[0]) ? `${f1(b.ci95[0])}–${f1(b.ci95[1])}` : '–'} | ${f1(b.normalized)} | ${b.level ? `${lvl(lang, b.level)}${b.uncertain ? ' ?' : ''}` : t.noLevels} | ${b.levels ? `${b.levels.minimum} / ${b.levels.usable} / ${b.levels.strong}${b.higherIsBetter ? '' : ' (max)'}` : '–'} | ${isNum(b.gapToUsable) ? `${b.gapToUsable >= 0 ? '+' : ''}${f1(b.gapToUsable)}` : '–'} |`);
  }
  if (a.subjects.length) {
    out.push('', `## ${t.subjects}`, '');
    for (const s of a.subjects) {
      out.push(`- **${s.entry}** (${s.n} ${s.by === 'subtask' ? 'subtasks' : `values of "${s.by}"`}, mean ${f1(s.mean)}): weakest ${s.weakest.map((w) => `${w.task} ${f1(w.value)}${w.n ? ` (n=${w.n})` : ''}`).join(', ')}; strongest ${s.strongest.map((w) => `${w.task} ${f1(w.value)}`).join(', ')}`);
    }
  }
  out.push('', `## ${t.signals}`, '');
  if (!a.issues.length) out.push(`- ${t.none}`);
  for (const i of a.issues) out.push(`- **${i.task}**: ${i.kind.replace('_', ' ')} in ${f1(i.share * 100)}% of ${i.n} samples — ${i.advice}`);
  out.push('', `## ${t.recommend}`, '');
  const weak = a.domains.filter((d) => a.weakDomains.includes(d.id));
  if (!weak.length) {
    out.push('- No domain is below the "usable" level. The largest gaps are inside benchmarks: subjects well below the benchmark\'s mean are the targets for focused training data:');
    const gaps = a.subjects.flatMap((s) => s.weakest.filter((w) => (w.n ?? 99) >= 10 && s.mean - w.value >= 10).map((w) => ({ ...w, entry: s.entry, gap: s.mean - w.value })))
      .sort((x, y) => y.gap - x.gap).slice(0, 8);
    for (const g of gaps) out.push(`  - ${g.task} in ${g.entry}: ${f1(g.value)} (${f1(g.gap)} below the benchmark's ${f1(g.value + g.gap)}; n=${g.n})`);
    if (!gaps.length) out.push('  - none with enough documents (≥ 10) and a gap of 10 points or more; compare with stronger models (Compare with mine).');
  }
  for (const d of weak) {
    out.push(`- **${d.name}** (${lvl(lang, d.level)}; weakest: ${d.worst || '–'}):`);
    for (const m of d.improve.slice(0, 4)) out.push(`  - ${typeof m === 'string' ? m : m.method || m.text || JSON.stringify(m)}`);
  }
  if (a.issues.length) out.push('- Fix the setup problems above first: a score lowered by cut-off answers or failed extraction is not a weakness of the model.');
  return out.join('\n');
}

const TEACHER_SYSTEM = `You are a teacher model that analyses the failures of a language model on benchmark questions.
For each item you get the question (as the model saw it), the reference answer, the model's output and the answer extracted from it.
Classify why the model failed. Be concrete and short. Never invent facts about the benchmark score; only explain the failure.
Return ONLY a JSON array, one object per item: {"id": <id>, "category": <one of ${ERROR_CATEGORIES.join(', ')}>,
"decisive_span": <an exact substring of the model output (max 200 characters) where it goes wrong, or "" if none>,
"explanation": <one or two sentences>}. Use gold_label_issue only when the reference answer itself looks wrong.`;

const cut = (s, n) => { const x = typeof s === 'string' ? s : JSON.stringify(s ?? ''); return x.length > n ? `${x.slice(0, n / 2)} … ${x.slice(-n / 2)}` : x; };
const firstOutput = (o) => (Array.isArray(o) ? (Array.isArray(o[0]) ? o[0][0] : o[0]) : o);

/** Teacher: label failed samples of the weakest benchmarks. */
async function teacherFailures(a, { perTask = 6, maxTasks = 4 }) {
  const weak = a.benchmarks.filter((b) => b.level && LEVELS.indexOf(b.level) < LEVELS.indexOf('usable')).slice(0, maxTasks);
  const pick = weak.length ? weak : a.benchmarks.slice(0, Math.min(2, a.benchmarks.length));
  const results = [];
  for (const b of pick) {
    const samples = await Sample.find({ evaluation: a.evaluation._id, entry: b.entry, score: { $lt: 0.5 } },
      { task: 1, docId: 1, prompt: 1, gold: 1, outputs: 1, extracted: 1, options: 1, requestType: 1 }).sort({ docId: 1 }).limit(perTask).lean();
    if (!samples.length) continue;
    const items = samples.map((s, i) => ({ id: i + 1, task: s.task, question: cut(s.prompt, 1600), reference: cut(s.gold, 500),
      ...(s.options ? { choices: cut(s.options, 600) } : {}), model_output: cut(firstOutput(s.outputs), 1600), extracted: cut(s.extracted, 200) }));
    try {
      const out = await complete({ system: TEACHER_SYSTEM, prompt: `Benchmark: ${b.entry}\nItems:\n${JSON.stringify(items, null, 1)}` });
      const json = (out.text.match(/\[[\s\S]*\]/) || [null])[0];
      const parsed = json ? JSON.parse(json) : [];
      const labels = parsed.map((p) => {
        const s = samples[Number(p.id) - 1];
        return s ? { task: s.task, docId: s.docId, category: ERROR_CATEGORIES.includes(p.category) ? p.category : 'other',
          decisiveSpan: typeof p.decisive_span === 'string' ? p.decisive_span.slice(0, 300) : '', explanation: String(p.explanation || '').slice(0, 600) } : null;
      }).filter(Boolean);
      results.push({ entry: b.entry, n: samples.length, labels, model: out.model, usage: out.usage || null });
    } catch (err) {
      results.push({ entry: b.entry, n: samples.length, labels: [], error: err.message });
    }
  }
  return results;
}

function teacherMarkdown(failures, lang) {
  const t = T[lang];
  const out = [`## ${t.teacher}`, ''];
  for (const f of failures) {
    if (f.error) { out.push(`- **${f.entry}**: ${f.error}`); continue; }
    const counts = {};
    for (const l of f.labels) counts[l.category] = (counts[l.category] || 0) + 1;
    out.push(`### ${f.entry} (${f.labels.length} of ${f.n} failed samples labelled)`, '',
      Object.entries(counts).sort((x, y) => y[1] - x[1]).map(([k, n]) => `**${k.replaceAll('_', ' ')}** ${n}`).join(' · '), '');
    for (const l of f.labels) out.push(`- \`${l.task}\` #${l.docId} — *${l.category.replaceAll('_', ' ')}*: ${l.explanation}${l.decisiveSpan ? ` — “${l.decisiveSpan.replace(/\s+/g, ' ').slice(0, 160)}”` : ''}`);
    out.push('');
  }
  return out.join('\n');
}

const NARRATIVE_SYSTEM = `You are a senior evaluation scientist (the "teacher model") writing the analysis of one language model's benchmark results for the team that trains it.
Use only the facts given (scores, levels, subjects, setup problems, failure labels). Structure: 1. Summary (3-5 sentences), 2. Strengths, 3. Weaknesses by domain with the evidence,
4. Likely causes (separate setup problems from model weaknesses), 5. Training recommendations: which domains and subjects need more training, what data and which method, in priority order,
6. What to measure next. Be specific and brief; do not repeat the tables.`;

/** Build, store and return the report. */
export async function buildEvaluationReport({ evaluationId, language = 'en', teacher = false, perTask = 6, user }) {
  const lang = LANG[language] ? language : 'en';
  const t = T[lang];
  const a = await analyseEvaluation(evaluationId);
  if (!a.benchmarks.length) throw Object.assign(new Error('this evaluation has no finished benchmark yet'), { status: 409 });
  const facts = factualMarkdown(a, lang);
  let failures = []; let narrative = null; let llm = { used: false };
  if (teacher) {
    const cfg = await getLlmConfig();
    if (!cfg.enabled) llm = { used: false, error: 'the analysis LLM is disabled (Settings → Analysis LLM)' };
    else {
      failures = await teacherFailures(a, { perTask: Math.max(1, Math.min(20, perTask)) });
      try {
        const out = await complete({ system: NARRATIVE_SYSTEM, prompt: `${facts}\n\n${teacherMarkdown(failures, 'en')}\n\n---\nWrite the analysis of ${a.evaluation.modelName}. Answer in ${LANG[lang]}.` });
        narrative = out.text + (out.truncated ? '\n\n_(truncated: raise "max tokens" in the settings)_' : '');
        llm = { used: true, provider: out.provider, model: out.model || cfg.model, usage: out.usage || null };
      } catch (err) {
        llm = { used: false, error: err.message, model: cfg.model };
      }
    }
  }
  const head = `# ${t.title}: ${a.evaluation.modelName} — ${a.evaluation.name}\n\n_${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · `
    + `${llm.used ? `teacher LLM ${llm.model}` : `${t.teacherOff}${llm.error ? `: ${llm.error}` : ''}`}_\n`;
  const parts = [head];
  if (narrative) parts.push(`## ${t.narrative}\n\n${narrative.replace(/^#\s.*\n/, '')}`);
  parts.push(facts);
  if (failures.length) parts.push(teacherMarkdown(failures, lang));
  if (a.standards?.sources?.length) {
    const used = new Set(a.benchmarks.filter((b) => b.reference).flatMap((b) => (loadStandards()?.byAlias.get(b.reference)?.sources || [])));
    const srcs = a.standards.sources.filter((s) => used.has(s.id)).slice(0, 25);
    if (srcs.length) parts.push(`## ${t.sources}\n\n${srcs.map((s) => `- ${s.title}${s.url ? ` — ${s.url}` : ''}`).join('\n')}`);
  }
  const text = parts.join('\n\n');
  const doc = await Insight.create({ scope: 'evaluation-report', key: String(a.evaluation._id), suite: a.evaluation.suiteName, language: lang, text,
    data: { ...a, failures }, provider: llm.provider || 'none', model: llm.model || null, usage: llm.usage || null,
    evaluationIds: [a.evaluation._id], user: user?._id || null });
  return { ...doc.toObject(), llm };
}
