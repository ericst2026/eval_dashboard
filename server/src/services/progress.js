/**
 * Training-progress analysis: a model evaluated at several checkpoints (each evaluation = several
 * benchmarks), and a benchmark across all models and their evaluations. Also produces rule-based
 * findings ("insights") that the UI shows and the optional LLM analyst (services/llm.js) builds on.
 *
 * Order of evaluations: by checkpoint.step when every evaluation has one, otherwise by date.
 * Scores: EntryResult.headline (proportions are shown x100; other metrics as they are).
 */
import { msg } from './messages.js';
import { EntryResult, Evaluation } from '../models/index.js';
import { isProportion } from './stats.js';
import { compareWithReferences, suggestModels } from './references.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const evalDate = (ev) => ev.finishedAt || ev.startedAt || ev.createdAt;
const pct = (h) => (isNum(h?.value) ? (isProportion(h.metric) ? h.value * 100 : h.value) : null);
const se = (h) => (isNum(h?.stderr) ? (isProportion(h.metric) ? h.stderr * 100 : h.stderr) : null);
const r1 = (v) => (isNum(v) ? Math.round(v * 10) / 10 : null);
const LIGHT = { modelSnapshot: 0, suiteSnapshot: 0, command: 0, progress: 0 };

function orderEvaluations(evs) {
  const allSteps = evs.length && evs.every((e) => isNum(e.checkpoint?.step));
  return [...evs].sort((a, b) => (allSteps ? a.checkpoint.step - b.checkpoint.step : 0) || evalDate(a) - evalDate(b));
}

const evInfo = (e) => ({ _id: e._id, name: e.name, suiteName: e.suiteName, modelName: e.modelName, status: e.status,
  checkpoint: e.checkpoint || null, date: evalDate(e), jobId: e.jobId || null });

/** Own models that have completed evaluations, with counts (for pickers). */
export async function progressModels(scope) {
  const rows = await Evaluation.aggregate([
    { $match: { $and: [scope, { status: 'completed' }] } },
    { $group: { _id: '$modelName', n: { $sum: 1 }, last: { $max: '$finishedAt' }, suites: { $addToSet: '$suiteName' } } },
    { $sort: { last: -1 } },
  ]);
  return rows.map((r) => ({ model: r._id, nEvaluations: r.n, last: r.last, suites: r.suites }));
}

/** Benchmarks (suite entries) with results, with how many models / evaluations have them. */
export async function progressBenchmarks(scope) {
  const evs = await Evaluation.find({ $and: [scope, { status: 'completed' }] }, { _id: 1, modelName: 1 }).lean();
  const model = new Map(evs.map((e) => [String(e._id), e.modelName]));
  const entries = await EntryResult.find({ evaluation: { $in: evs.map((e) => e._id) }, complete: true }, { entry: 1, evaluation: 1, 'headline.metric': 1 }).lean();
  const by = new Map();
  for (const e of entries) {
    const b = by.get(e.entry) || { entry: e.entry, metric: e.headline?.metric, evaluations: 0, models: new Set() };
    b.evaluations += 1;
    b.models.add(model.get(String(e.evaluation)));
    by.set(e.entry, b);
  }
  return [...by.values()].map((b) => ({ ...b, models: b.models.size })).sort((a, b) => b.models - a.models || b.evaluations - a.evaluations);
}

/** One model across its evaluations. */
export async function modelProgress(model, { scope, suite, withReferences = true } = {}) {
  const suiteCounts = await Evaluation.aggregate([{ $match: { $and: [scope, { modelName: model, status: 'completed' }] } },
    { $group: { _id: '$suiteName', n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }]);
  const suites = suiteCounts.map((x) => ({ suite: x._id, n: x.n }));
  const q = { $and: [scope, { modelName: model, status: 'completed' }, ...(suite ? [{ suiteName: suite }] : [])] };
  const evs = orderEvaluations(await Evaluation.find(q, LIGHT).lean());
  if (!evs.length) return { model, suites, evaluations: [], benchmarks: [], insights: [] };
  const entries = await EntryResult.find({ evaluation: { $in: evs.map((e) => e._id) } }, { evaluation: 1, entry: 1, headline: 1, complete: 1 }).lean();
  const byBench = new Map();
  for (const e of entries) {
    if (!e.headline || !isNum(e.headline.value)) continue;
    const b = byBench.get(e.entry) || { entry: e.entry, metric: e.headline.metric, filter: e.headline.filter,
      higherIsBetter: e.headline.higher_is_better !== false, proportion: isProportion(e.headline.metric), values: {} };
    b.values[String(e.evaluation)] = { value: pct(e.headline), stderr: se(e.headline), complete: e.complete !== false, n: e.headline.n_evaluated ?? null };
    byBench.set(e.entry, b);
  }
  const ids = evs.map((e) => String(e._id));
  const benchmarks = [...byBench.values()].sort((a, b) => Object.keys(b.values).length - Object.keys(a.values).length || a.entry.localeCompare(b.entry));
  // "core" benchmarks: proportion metrics present in at least half of the evaluations; the mean line
  // uses them so that partial runs (a few benchmarks only) do not make the mean jump
  const need = Math.max(1, Math.ceil(ids.length / 2));
  const common = benchmarks.filter((b) => b.proportion && ids.filter((id) => isNum(b.values[id]?.value)).length >= need);
  const evaluations = evs.map((e) => {
    const id = String(e._id);
    const own = benchmarks.filter((b) => b.proportion && isNum(b.values[id]?.value));
    const core = common.filter((b) => isNum(b.values[id]?.value));
    return { ...evInfo(e), nBenchmarks: benchmarks.filter((b) => isNum(b.values[id]?.value)).length,
      meanCommon: core.length ? r1(core.reduce((s, b) => s + b.values[id].value, 0) / core.length) : null,
      coverage: common.length ? core.length / common.length : 0,
      meanAll: own.length ? r1(own.reduce((s, b) => s + b.values[id].value, 0) / own.length) : null };
  });
  const insights = modelInsights(evaluations, benchmarks, common);
  let references = null;
  if (withReferences) {
    const full = evaluations.filter((e) => !common.length || e.coverage >= 0.5);
    const latestFull = full.length ? evs.find((e) => String(e._id) === String(full[full.length - 1]._id)) : evs[evs.length - 1];
    try { references = await referenceGaps(latestFull); } catch { references = null; }
    if (references?.gaps?.length) insights.push(...references.insights);
  }
  return { model, suite: suite || null, suites, evaluations, benchmarks, commonBenchmarks: common.map((b) => b.entry), insights, references };
}

/** Significant difference of two scores (with standard errors, same scale). */
export function compareScores(a, b) {
  const d = b.value - a.value;
  const s = isNum(a.stderr) && isNum(b.stderr) ? Math.sqrt(a.stderr ** 2 + b.stderr ** 2) : null;
  return { diff: d, sig: isNum(s) && s > 0 ? Math.abs(d) > 1.96 * s : Math.abs(d) >= 2, se: s };
}

/** Rule-based findings for a model's progress. Each: {kind, severity: good|warning|info, text, benchmarks?}. */
export function modelInsights(allEvaluations, benchmarks, common) {
  const out = [];
  // compare substantial evaluations only; partial runs (a few benchmarks) are reported separately
  const evaluations = common.length ? allEvaluations.filter((e) => e.coverage >= 0.5) : allEvaluations;
  const n = evaluations.length;
  const label = (e) => e.checkpoint?.label || (isNum(e.checkpoint?.step) ? `step ${e.checkpoint.step}` : e.name);
  if (n === 1) {
    out.push({ kind: 'single', severity: 'info', ...msg('Only one completed evaluation of this model so far. Evaluate more checkpoints (same suite) to see progress.') });
  }
  if (n >= 2) {
    const first = evaluations[0]; const last = evaluations[n - 1]; const prev = evaluations[n - 2];
    const shared = benchmarks.filter((b) => b.proportion && isNum(b.values[String(first._id)]?.value) && isNum(b.values[String(last._id)]?.value));
    if (shared.length) {
      const m = (e) => shared.reduce((s, b) => s + b.values[String(e._id)].value, 0) / shared.length;
      const d = m(last) - m(first);
      out.push({ kind: 'overall', severity: d > 0.5 ? 'good' : d < -0.5 ? 'warning' : 'info',
        ...msg('Over the {n} benchmark(s) the first and the latest evaluation share: {from} ({fromLabel}) → {to} ({toLabel}), {diff} points over {evals} evaluations.',
          { n: shared.length, from: r1(m(first)), fromLabel: label(first), to: r1(m(last)), toLabel: label(last), diff: `${d >= 0 ? '+' : ''}${r1(d)}`, evals: n }) });
    }
    const partial = allEvaluations.filter((e) => common.length && e.coverage < 0.5);
    if (partial.length) out.push({ kind: 'partial', severity: 'info', ...msg('{n} evaluation(s) cover less than half of the usual benchmarks ({names}): partial runs; the mean line uses only the benchmarks they have.',
      { n: partial.length, names: partial.map(label).slice(0, 4).join(', ') }) });
    const improved = []; const regressed = [];
    for (const b of benchmarks) {
      const a = b.values[String(prev._id)]; const c = b.values[String(last._id)];
      if (!isNum(a?.value) || !isNum(c?.value)) continue;
      const r = compareScores(a, c);
      const better = b.higherIsBetter ? r.diff > 0 : r.diff < 0;
      if (r.sig) (better ? improved : regressed).push({ entry: b.entry, diff: r1(r.diff), from: r1(a.value), to: r1(c.value) });
    }
    if (improved.length) out.push({ kind: 'improved', severity: 'good', benchmarks: improved.map((x) => x.entry),
      ...msg('Improved significantly since {label}: {list}.', { label: label(prev), list: improved.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)).map((x) => `${x.entry} ${x.from}→${x.to}`).join(', ') }) });
    if (regressed.length) out.push({ kind: 'regressed', severity: 'warning', benchmarks: regressed.map((x) => x.entry),
      ...msg('Regressed significantly since {label}: {list}. Check the Samples tab of both evaluations for what changed (answer format, truncated outputs, forgetting).',
        { label: label(prev), list: regressed.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)).map((x) => `${x.entry} ${x.from}→${x.to}`).join(', ') }) });
    // best checkpoint per benchmark is not the latest
    const pastBest = [];
    for (const b of benchmarks) {
      const pts = evaluations.map((e) => ({ e, v: b.values[String(e._id)] })).filter((p) => isNum(p.v?.value));
      if (pts.length < 2) continue;
      const best = pts.reduce((m, p) => ((b.higherIsBetter ? p.v.value > m.v.value : p.v.value < m.v.value) ? p : m));
      const lastP = pts[pts.length - 1];
      if (best.e._id !== lastP.e._id && compareScores(best.v, lastP.v).sig) pastBest.push(`${b.entry}: ${r1(best.v.value)} @ ${label(best.e)} → ${r1(lastP.v.value)}`);
    }
    if (pastBest.length) out.push({ kind: 'past-best', severity: 'warning', ...msg('An earlier checkpoint is significantly better on (benchmark: best @ checkpoint → now): {list}. Consider keeping that checkpoint for these skills or mixing its data back in.', { list: pastBest.join('; ') }) });
    if (n >= 3) {
      const tail = evaluations.slice(-3).map((e) => e.meanCommon);
      if (tail.length === 3 && tail.every(isNum) && Math.max(...tail) - Math.min(...tail) < 1) {
        out.push({ kind: 'plateau', severity: 'info', ...msg('The mean score has stayed within 1 point over the last 3 evaluations ({list}): training may have plateaued. Consider a learning-rate change, new data, or stopping.', { list: tail.join(' → ') }) });
      }
    }
    // coverage: benchmarks of earlier evaluations missing in the latest
    const missing = benchmarks.filter((b) => !b.values[String(last._id)] && Object.keys(b.values).length).map((b) => b.entry);
    if (missing.length) out.push({ kind: 'coverage', severity: 'info', benchmarks: missing, ...msg('{n} benchmark(s) measured earlier are missing in the latest evaluation ({list}). Use the same suite for every checkpoint to compare like with like.',
      { n: missing.length, list: `${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''}` }) });
  }
  if (!n) return out;
  // weakest benchmarks of the latest evaluation (proportions, relative to its own mean)
  const last = evaluations[n - 1];
  const lastVals = benchmarks.filter((b) => b.proportion && b.higherIsBetter && isNum(b.values[String(last._id)]?.value))
    .map((b) => ({ entry: b.entry, v: b.values[String(last._id)].value })).sort((a, b) => a.v - b.v);
  if (lastVals.length >= 4) {
    out.push({ kind: 'weakest', severity: 'info', benchmarks: lastVals.slice(0, 3).map((x) => x.entry),
      ...msg('Lowest scores in the latest evaluation: {low} (strongest: {high}).', {
        low: lastVals.slice(0, 3).map((x) => `${x.entry} ${r1(x.v)}`).join(', '),
        high: lastVals.slice(-2).reverse().map((x) => `${x.entry} ${r1(x.v)}`).join(', ') }) });
  }
  return out;
}

/** Latest evaluation vs published models of similar size (Reference section). */
async function referenceGaps(ev) {
  const sug = await suggestModels(ev, { limit: 6 });
  const names = sug.models.map((m) => m.name);
  if (!names.length) return null;
  const cmp = await compareWithReferences({ evaluations: [ev], models: names });
  const gaps = [];
  for (const r of cmp.rows) {
    const ours = r.ours[String(ev._id)];
    const refs = Object.entries(r.refs);
    if (!ours || !refs.length) continue;
    const vals = refs.map(([, v]) => v).sort((a, b) => a - b);
    const median = vals[Math.floor(vals.length / 2)];
    gaps.push({ source: r.source, benchmark: r.label, ours: r1(ours.value), median: r1(median), gap: r1(ours.value - median), models: refs.map(([m]) => m) });
  }
  gaps.sort((a, b) => a.gap - b.gap);
  const insights = [];
  const behind = gaps.filter((g) => g.gap <= -3);
  const ahead = gaps.filter((g) => g.gap >= 3);
  if (behind.length) insights.push({ kind: 'reference-behind', severity: 'warning', ...msg('Behind published models of similar size ({models}…) on (ours / median): {list}. Targeted data for these skills may help (note: published settings can differ).',
    { models: names.slice(0, 4).join(', '), list: behind.slice(0, 5).map((g) => `${g.benchmark} ${g.ours} / ${g.median}`).join('; ') }) });
  if (ahead.length) insights.push({ kind: 'reference-ahead', severity: 'good', ...msg('Ahead of similar-size published models on (ours / median): {list}.', { list: ahead.slice(-5).reverse().map((g) => `${g.benchmark} ${g.ours} / ${g.median}`).join('; ') }) });
  return { guess: sug.guess, models: names, gaps, insights };
}

/** One benchmark across all models and their evaluations. */
export async function benchmarkHistory(entry, { scope } = {}) {
  const evs = await Evaluation.find({ $and: [scope, { status: 'completed' }] }, LIGHT).lean();
  const rows = await EntryResult.find({ evaluation: { $in: evs.map((e) => e._id) }, entry }, { evaluation: 1, headline: 1, complete: 1 }).lean();
  const evById = new Map(evs.map((e) => [String(e._id), e]));
  const models = new Map();
  let metric = null; let higherIsBetter = true;
  for (const r of rows) {
    if (!isNum(r.headline?.value)) continue;
    metric = metric || r.headline.metric;
    higherIsBetter = r.headline.higher_is_better !== false;
    const e = evById.get(String(r.evaluation));
    const m = models.get(e.modelName) || { model: e.modelName, points: [] };
    m.points.push({ ...evInfo(e), value: r1(pct(r.headline)), stderr: se(r.headline), complete: r.complete !== false });
    models.set(e.modelName, m);
  }
  const better = (a, b) => (higherIsBetter ? a > b : a < b);
  const list = [...models.values()].map((m) => {
    const pts = orderEvaluations(m.points.map((p) => ({ ...p, finishedAt: p.date }))).map(({ finishedAt, ...p }) => p);
    const best = pts.reduce((x, p) => (!x || better(p.value, x.value) ? p : x), null);
    const first = pts[0]; const latest = pts[pts.length - 1];
    return { model: m.model, points: pts, best, first, latest, n: pts.length, change: pts.length > 1 ? r1(latest.value - first.value) : null };
  }).sort((a, b) => (higherIsBetter ? b.latest.value - a.latest.value : a.latest.value - b.latest.value));
  return { entry, metric, proportion: isProportion(metric), higherIsBetter, models: list, insights: benchmarkInsights(entry, list, higherIsBetter) };
}

export function benchmarkInsights(entry, list, higherIsBetter = true) {
  const out = [];
  if (!list.length) return [{ kind: 'empty', severity: 'info', ...msg('No completed evaluation has {entry}.', { entry }) }];
  const lead = list[0];
  out.push({ kind: 'leader', severity: 'good', ...(lead.n > 1 ? msg('{model} leads with {value} (latest of {n} evaluations).', { model: lead.model, value: lead.latest.value, n: lead.n })
    : msg('{model} leads with {value} (latest evaluation).', { model: lead.model, value: lead.latest.value })) });
  if (list.length > 1) {
    const spread = r1(Math.abs(list[0].latest.value - list[list.length - 1].latest.value));
    out.push({ kind: 'spread', severity: 'info', ...msg('{n} models; latest scores span {spread} points ({low} lowest at {lowValue}).',
      { n: list.length, spread, low: list[list.length - 1].model, lowValue: list[list.length - 1].latest.value }) });
  }
  const trending = list.filter((m) => isNum(m.change) && Math.abs(m.change) >= 1).sort((a, b) => b.change - a.change);
  const up = trending.filter((m) => (higherIsBetter ? m.change > 0 : m.change < 0));
  const down = trending.filter((m) => (higherIsBetter ? m.change < 0 : m.change > 0));
  if (up.length) out.push({ kind: 'improving', severity: 'good', ...msg('Improving over their evaluations: {list}.', { list: up.slice(0, 5).map((m) => `${m.model} ${m.change >= 0 ? '+' : ''}${m.change}`).join(', ') }) });
  if (down.length) out.push({ kind: 'declining', severity: 'warning', ...msg('Declining over their evaluations: {list}.', { list: down.slice(0, 5).map((m) => `${m.model} ${m.change}`).join(', ') }) });
  const ses = list.flatMap((m) => m.points.map((p) => p.stderr)).filter(isNum);
  if (ses.length) {
    const ci = r1(1.96 * ses.reduce((s, x) => s + x, 0) / ses.length);
    out.push({ kind: 'noise', severity: 'info', ...msg('Typical 95% interval: ±{ci} points. Differences smaller than that are likely noise; use more documents for finer comparisons.', { ci }) });
  }
  if (lead.latest.value >= 90 && higherIsBetter) out.push({ kind: 'saturated', severity: 'info', ...msg('Scores above 90: {entry} may be close to saturation for these models; a harder variant may separate them better.', { entry }) });
  return out;
}

/* ------------------------------------------------------------------ overview & alerts */

/**
 * Every model with completed evaluations, summarised over its most-used suite: first / best /
 * latest mean of the core benchmarks, the trend line and a one-word state. Feeds the "Training
 * overview" table (Model progress page, Overview page).
 */
export async function progressOverview(scope, { limit = 60 } = {}) {
  const models = (await progressModels(scope)).slice(0, limit);
  const out = [];
  for (const m of models) {
    const p = await modelProgress(m.model, { scope, withReferences: false });
    const suite = p.suites?.[0]?.suite || null;
    const q = suite && p.suites.length > 1 ? await modelProgress(m.model, { scope, suite, withReferences: false }) : p;
    const evs = (q.evaluations || []).filter((e) => isNum(e.meanCommon) && (!q.commonBenchmarks?.length || e.coverage >= 0.5));
    if (!evs.length) continue;
    const first = evs[0]; const latest = evs[evs.length - 1];
    const best = evs.reduce((x, e) => (e.meanCommon > x.meanCommon ? e : x), evs[0]);
    const kinds = new Set((q.insights || []).map((i) => i.kind));
    const delta = evs.length > 1 ? r1(latest.meanCommon - first.meanCommon) : null;
    const state = evs.length < 2 ? 'single'
      : kinds.has('regressed') ? 'regressed'
        : kinds.has('plateau') ? 'plateau'
          : delta > 0.5 ? 'improving' : delta < -0.5 ? 'declining' : 'flat';
    const short = (e) => ({ _id: e._id, label: e.checkpoint?.label || (isNum(e.checkpoint?.step) ? `step ${e.checkpoint.step}` : e.name), mean: e.meanCommon, date: e.date });
    out.push({ model: m.model, suite, suites: p.suites.length, nEvaluations: m.nEvaluations, nBenchmarks: q.commonBenchmarks?.length || 0,
      first: short(first), best: short(best), latest: short(latest), delta, bestIsLatest: String(best._id) === String(latest._id),
      trend: evs.map((e) => e.meanCommon), state, last: m.last });
  }
  return out;
}

/**
 * After an evaluation completes: compare it with the previous checkpoint of the same model on the
 * same suite. Returns null when there is nothing to compare, else the significant changes
 * (structured, the browser words them in its language).
 */
export async function checkpointAlert(evaluationId) {
  const ev = await Evaluation.findById(evaluationId, LIGHT).lean();
  if (!ev || ev.status !== 'completed' || ev.origin === 'reference') return null;
  // evaluations whose results the people who can see this one can also see
  const scope = { origin: { $ne: 'reference' }, ...(ev.visibility === 'private' ? { owner: ev.owner } : { visibility: { $ne: 'private' } }) };
  const p = await modelProgress(ev.modelName, { scope, suite: ev.suiteName, withReferences: false });
  // like the findings: partial runs (under half of the core benchmarks) are not compared
  const full = p.evaluations.filter((e) => !p.commonBenchmarks?.length || e.coverage >= 0.5);
  const i = full.findIndex((e) => String(e._id) === String(ev._id));
  if (i < 1) return null;
  const prev = full[i - 1];
  const changes = [];
  for (const b of p.benchmarks) {
    const a = b.values[String(prev._id)]; const c = b.values[String(ev._id)];
    if (!isNum(a?.value) || !isNum(c?.value)) continue;
    const r = compareScores(a, c);
    if (!r.sig) continue;
    changes.push({ entry: b.entry, from: r1(a.value), to: r1(c.value), better: b.higherIsBetter ? r.diff > 0 : r.diff < 0 });
  }
  if (!changes.length) return null;
  const label = (e) => e.checkpoint?.label || (isNum(e.checkpoint?.step) ? `step ${e.checkpoint.step}` : e.name);
  const cur = full[i];
  return {
    _id: ev._id, name: ev.name, model: ev.modelName, suite: ev.suiteName, label: label(cur), previous: { _id: prev._id, label: label(prev) },
    meanFrom: prev.meanCommon, meanTo: cur.meanCommon,
    regressed: changes.filter((c) => !c.better), improved: changes.filter((c) => c.better),
  };
}
