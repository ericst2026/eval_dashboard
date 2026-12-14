/**
 * Training report (Analyze -> Model progress -> "Training report"): one model across its training
 * stages (evaluations in training order, see progress.js), written up as a document.
 *
 *   1. A factual part computed from the stored scores - always available, no LLM needed:
 *      overview, training timeline, scores per stage with 95% intervals, significant changes between
 *      consecutive stages, automatic findings, comparison with published models.
 *   2. A narrative drafted by the analysis LLM (services/llm.js; by default an open model served by
 *      vLLM, configurable on the Settings page) from that factual part: executive summary, training
 *      process, performance evaluation, strengths, weaknesses, recommendations.
 *
 * If the LLM is disabled or unreachable the report is still produced (factual part only) and says
 * why. Every report is stored as an Insight (scope 'training-report') so it can be re-opened.
 */
import { Insight } from '../models/index.js';
import { complete, getLlmConfig } from './llm.js';
import { compareScores, modelProgress } from './progress.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const f1 = (v) => (isNum(v) ? (Math.round(v * 10) / 10).toFixed(1) : '–');
const sign = (v) => (isNum(v) ? `${v >= 0 ? '+' : ''}${f1(v)}` : '–');
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '–');
const LANG = { en: 'English', ja: 'Japanese (日本語)' };
const T = {
  en: {
    title: 'Training report', overview: 'Overview', timeline: 'Training process: stages evaluated', scores: 'Performance per stage',
    changes: 'Significant changes between consecutive stages', findings: 'Automatic findings', published: 'Comparison with published models',
    narrative: 'Analysis', data: 'Appendix: measured data', none: 'none', llmOff: 'Narrative not generated',
  },
  ja: {
    title: '学習レポート', overview: '概要', timeline: '学習プロセス: 評価した段階', scores: '段階ごとの性能',
    changes: '連続する段階間の有意な変化', findings: '自動検出された所見', published: '公開モデルとの比較',
    narrative: '分析', data: '付録: 測定データ', none: 'なし', llmOff: '文章は生成されていません',
  },
};

const label = (e) => e.checkpoint?.label || (isNum(e.checkpoint?.step) ? `step ${e.checkpoint.step}` : e.name);

/** The factual part (Markdown). */
export function factualReport(p, lang = 'en') {
  const t = T[lang] || T.en;
  const evs = p.evaluations;
  const core = (p.commonBenchmarks || []).length;
  const full = evs.filter((e) => !core || e.coverage >= 0.5);
  const first = full[0]; const last = full[full.length - 1];
  const best = full.reduce((b, e) => (isNum(e.meanCommon) && (!b || e.meanCommon > b.meanCommon) ? e : b), null);
  const L = [];
  L.push(`## ${t.overview}`, '');
  L.push(`| | |`, `|---|---|`);
  L.push(`| Model | ${p.model} |`, `| Suite | ${p.suite || 'all suites'} |`, `| Stages evaluated | ${evs.length} (${full.length} with the core benchmarks) |`);
  L.push(`| Period | ${day(evs[0]?.date)} → ${day(evs[evs.length - 1]?.date)} |`, `| Benchmarks | ${p.benchmarks.length} (${core} core) |`);
  if (first && last) L.push(`| Core mean, first → latest | ${f1(first.meanCommon)} (${label(first)}) → ${f1(last.meanCommon)} (${label(last)}), ${sign(last.meanCommon - first.meanCommon)} |`);
  if (best) L.push(`| Best stage (core mean) | ${label(best)}: ${f1(best.meanCommon)} |`);
  L.push('');

  L.push(`## ${t.timeline}`, '');
  L.push('| # | Stage | Step | Date | Evaluation | Benchmarks | Core mean | Δ vs previous |', '|---|---|---|---|---|---|---|---|');
  let prev = null;
  evs.forEach((e, i) => {
    const partial = core && e.coverage < 0.5;
    L.push(`| ${i + 1} | ${label(e)}${partial ? ' (partial)' : ''} | ${isNum(e.checkpoint?.step) ? e.checkpoint.step : '–'} | ${day(e.date)} | ${e.name} | ${e.nBenchmarks} | ${f1(e.meanCommon)} | ${prev && !partial ? sign(e.meanCommon - prev.meanCommon) : '–'} |`);
    if (!partial) prev = e;
  });
  L.push('');

  L.push(`## ${t.scores}`, '', '_value ±95% interval (points)_', '');
  const head = evs.map((e, i) => `#${i + 1}`);
  L.push(`| Benchmark | Metric | ${head.join(' | ')} |`, `|---|---|${head.map(() => '---').join('|')}|`);
  for (const b of p.benchmarks.slice(0, 80)) {
    const cells = evs.map((e) => {
      const v = b.values[String(e._id)];
      return isNum(v?.value) ? `${f1(v.value)}${isNum(v.stderr) ? ` ±${f1(1.96 * v.stderr)}` : ''}` : '';
    });
    L.push(`| ${b.entry} | ${b.metric}${b.higherIsBetter ? '' : ' ↓'} | ${cells.join(' | ')} |`);
  }
  L.push('');

  L.push(`## ${t.changes}`, '');
  let any = false;
  for (let i = 1; i < full.length; i += 1) {
    const a = full[i - 1]; const c = full[i];
    const up = []; const down = [];
    for (const b of p.benchmarks) {
      const x = b.values[String(a._id)]; const y = b.values[String(c._id)];
      if (!isNum(x?.value) || !isNum(y?.value)) continue;
      const r = compareScores(x, y);
      if (!r.sig) continue;
      const better = b.higherIsBetter ? r.diff > 0 : r.diff < 0;
      (better ? up : down).push(`${b.entry} ${f1(x.value)}→${f1(y.value)}`);
    }
    if (up.length || down.length) {
      any = true;
      L.push(`- **${label(a)} → ${label(c)}**: ${up.length ? `better: ${up.join(', ')}` : ''}${up.length && down.length ? '; ' : ''}${down.length ? `worse: ${down.join(', ')}` : ''}`);
    }
  }
  if (!any) L.push(`- ${t.none}`);
  L.push('');

  if (p.insights?.length) {
    L.push(`## ${t.findings}`, '');
    for (const i of p.insights) L.push(`- (${i.severity}) ${i.text}`);
    L.push('');
  }
  if (p.references?.gaps?.length) {
    L.push(`## ${t.published}`, '', `_latest stage vs published models of similar size: ${p.references.models.join(', ')}_`, '');
    L.push('| Benchmark | Source | Ours | Published median | Gap |', '|---|---|---|---|---|');
    for (const g of p.references.gaps) L.push(`| ${g.benchmark} | ${g.source} | ${g.ours} | ${g.median} | ${sign(g.gap)} |`);
    L.push('');
  }
  return L.join('\n');
}

const SYSTEM = `You are a senior machine-learning engineer writing the training report of an LLM for the team that trains it.
You receive measured benchmark scores of the model at successive training stages (checkpoints), with 95% intervals, the
significant changes between consecutive stages, automatic findings and a comparison with published models of similar size.
Write a clear, specific, quantitative report. Cite benchmark names and numbers from the data; never invent numbers.
Treat differences inside the intervals as noise. Mark inferred causes as hypotheses. Note when published numbers may use
different settings. Use Markdown with exactly these sections (## headings):
Executive summary; Training process; Performance evaluation; Strengths; Weaknesses and regressions; Recommendations
(numbered, most valuable first: data, hyper-parameters/schedule, checkpoint selection, evaluation coverage). About 600-900 words.`;

/** Build (and store) the training report of one model. */
export async function buildTrainingReport({ model, suite, language = 'en', useLlm = true, user, evaluationScope }) {
  const p = await modelProgress(model, { scope: evaluationScope, suite });
  if (!p.evaluations.length) throw Object.assign(new Error('this model has no completed evaluation'), { status: 404 });
  const lang = LANG[language] ? language : 'en';
  const t = T[lang];
  const facts = factualReport(p, lang);
  let narrative = null; let llm = { used: false };
  if (useLlm) {
    const cfg = await getLlmConfig();
    if (!cfg.enabled) llm = { used: false, error: 'the analysis LLM is disabled (Settings → Analysis LLM)' };
    else {
      try {
        const out = await complete({ system: SYSTEM, prompt: `${facts}\n\n---\nWrite the training report of ${model}. Answer in ${LANG[lang]}.` });
        narrative = out.text + (out.truncated ? '\n\n_(truncated: raise "max tokens" in the settings)_' : '');
        llm = { used: true, provider: out.provider, model: out.model || cfg.model, usage: out.usage || null, baseUrl: cfg.provider === 'openai' ? cfg.baseUrl : null };
      } catch (err) {
        llm = { used: false, error: err.message, model: cfg.model, baseUrl: cfg.provider === 'openai' ? cfg.baseUrl : null };
      }
    }
  }
  const head = `# ${t.title}: ${model}${p.suite ? ` (${p.suite})` : ''}\n\n_${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${p.evaluations.length} stages · `
    + `${llm.used ? `narrative by ${llm.model}` : `${t.llmOff}${llm.error ? `: ${llm.error}` : ''}`}_\n`;
  const text = narrative
    ? `${head}\n${narrative.replace(/^#\s.*\n/, '')}\n\n---\n\n# ${t.data}\n\n${facts}`
    : `${head}\n${facts}`;
  const doc = await Insight.create({ scope: 'training-report', key: model, suite: p.suite || suite || null, language: lang, text,
    provider: llm.provider || 'none', model: llm.model || null, usage: llm.usage || null,
    evaluationIds: p.evaluations.map((e) => e._id), user: user?._id || null });
  return { ...doc.toObject(), llm };
}
