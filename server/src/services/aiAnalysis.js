/**
 * "AI analysis": turns a model's evaluation history (or a benchmark's history across models) into a
 * compact factual report and asks the analysis LLM (services/llm.js) for a progress review with
 * concrete suggestions. Results are stored (Insight) so they can be re-read without paying again.
 */
import { Insight } from '../models/index.js';
import { complete, getLlmConfig } from './llm.js';
import { benchmarkHistory, modelProgress } from './progress.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const f1 = (v) => (isNum(v) ? (Math.round(v * 10) / 10).toFixed(1) : '–');
const LANG = { en: 'English', ja: 'Japanese (日本語)' };

const SYSTEM = `You are a senior machine-learning engineer who analyses LLM evaluation results during model training.
You receive measured benchmark scores of one model across training checkpoints (or of several models on one benchmark),
with 95% intervals, automatic findings and comparisons with published models.
Write for the people training the model. Be specific and quantitative; cite benchmark names and numbers.
Distinguish real changes from noise using the given intervals. Mark causes you infer as hypotheses.
Suggestions must be actionable: training data (what kind, which skills), hyper-parameters / schedule, checkpoint selection,
evaluation coverage and settings. Note when published numbers may not be comparable (different settings).
Format: Markdown with these sections: Summary, Progress, Strengths, Weaknesses & regressions, Likely causes (hypotheses),
Recommended next steps (numbered, most valuable first), Caveats. Keep it under about 700 words.`;

function label(e) {
  return e.checkpoint?.label || (isNum(e.checkpoint?.step) ? `step ${e.checkpoint.step}` : e.name);
}

export function modelReport(p) {
  const lines = [`# Model: ${p.model}${p.suite ? ` (suite ${p.suite})` : ''}`, ''];
  lines.push('## Evaluations (in training order)');
  p.evaluations.forEach((e, i) => lines.push(`${i + 1}. ${label(e)} | evaluation "${e.name}" | suite ${e.suiteName} | ${new Date(e.date).toISOString().slice(0, 10)}`
    + `${isNum(e.checkpoint?.step) ? ` | step ${e.checkpoint.step}` : ''} | ${e.nBenchmarks} benchmarks | mean of core benchmarks ${f1(e.meanCommon)}`));
  lines.push('', '## Scores (benchmark × evaluation; value ±95% interval; metric)');
  const head = p.evaluations.map((e, i) => `#${i + 1}`);
  lines.push(`| benchmark | metric | ${head.join(' | ')} |`, `|---|---|${head.map(() => '---').join('|')}|`);
  for (const b of p.benchmarks.slice(0, 60)) {
    const cells = p.evaluations.map((e) => {
      const v = b.values[String(e._id)];
      return isNum(v?.value) ? `${f1(v.value)}${isNum(v.stderr) ? ` ±${f1(1.96 * v.stderr)}` : ''}` : '';
    });
    lines.push(`| ${b.entry} | ${b.metric}${b.higherIsBetter ? '' : ' (lower is better)'} | ${cells.join(' | ')} |`);
  }
  if (p.insights?.length) {
    lines.push('', '## Automatic findings');
    for (const i of p.insights) lines.push(`- [${i.severity}] ${i.text}`);
  }
  if (p.references?.gaps?.length) {
    lines.push('', `## Latest evaluation vs published models of similar size (${p.references.models.join(', ')})`);
    for (const g of p.references.gaps) lines.push(`- ${g.benchmark} (${g.source}): ours ${g.ours}, published median ${g.median} (${g.gap >= 0 ? '+' : ''}${g.gap})`);
  }
  return lines.join('\n');
}

export function benchmarkReport(h) {
  const lines = [`# Benchmark: ${h.entry} (metric ${h.metric}${h.higherIsBetter ? '' : ', lower is better'})`, ''];
  for (const m of h.models) {
    lines.push(`## ${m.model}: ${m.n} evaluation(s), latest ${f1(m.latest.value)}, best ${f1(m.best.value)}${isNum(m.change) ? `, change first→latest ${m.change >= 0 ? '+' : ''}${f1(m.change)}` : ''}`);
    for (const p of m.points) lines.push(`- ${label(p)} | ${new Date(p.date).toISOString().slice(0, 10)} | ${f1(p.value)}${isNum(p.stderr) ? ` ±${f1(1.96 * p.stderr)}` : ''} | suite ${p.suiteName}`);
  }
  if (h.insights?.length) {
    lines.push('', '## Automatic findings');
    for (const i of h.insights) lines.push(`- [${i.severity}] ${i.text}`);
  }
  return lines.join('\n');
}

export async function runAnalysis({ scope, key, suite, language = 'en', user, evaluationScope }) {
  const data = scope === 'model'
    ? await modelProgress(key, { scope: evaluationScope, suite })
    : await benchmarkHistory(key, { scope: evaluationScope });
  if (scope === 'model' && !data.evaluations.length) throw Object.assign(new Error('this model has no completed evaluation'), { status: 404 });
  if (scope === 'benchmark' && !data.models.length) throw Object.assign(new Error('no completed evaluation has this benchmark'), { status: 404 });
  const report = scope === 'model' ? modelReport(data) : benchmarkReport(data);
  const ask = scope === 'model'
    ? 'Analyse this model\'s progress over its training checkpoints and suggest what to do next.'
    : 'Analyse how the models compare and develop on this benchmark, and suggest what to do next.';
  const prompt = `${report}\n\n---\n${ask}\nAnswer in ${LANG[language] || 'English'}.`;
  const out = await complete({ system: SYSTEM, prompt });
  const cfg = await getLlmConfig();
  const evaluationIds = scope === 'model' ? data.evaluations.map((e) => e._id) : data.models.flatMap((m) => m.points.map((p) => p._id));
  const doc = await Insight.create({ scope, key, suite: suite || null, language, text: out.text + (out.truncated ? '\n\n_(truncated: raise "max tokens" in the settings)_' : ''),
    provider: out.provider, model: out.model || cfg.model, usage: out.usage, evaluationIds, user: user?._id || null });
  return { ...doc.toObject(), prompt };
}
