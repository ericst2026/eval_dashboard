// Analysis queries behind the dashboard's charts: leaderboard, comparison with
// significance tests, history / regressions, per-category breakdowns, published references.
import mongoose from 'mongoose';
import { EntryResult, Evaluation, Sample, Suite, TaskResult } from '../models/index.js';
import { loadReferences } from './projectConfigs.js';
import {
  direction, holmAdjust, isNum, isProportion, pairedDifference, unpairedDifference, wilson,
} from './stats.js';

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const globToRegex = (glob) => new RegExp(`^${String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
const evalDate = (ev) => ev.finishedAt || ev.startedAt || ev.createdAt;

function evalInfo(ev) {
  return {
    _id: ev._id, name: ev.name, jobId: ev.jobId, modelName: ev.modelName, suiteName: ev.suiteName, status: ev.status,
    createdAt: ev.createdAt, finishedAt: ev.finishedAt, subset: describeSubset(ev), origin: ev.origin,
  };
}

export function describeSubset(ev) {
  const o = ev.options || {};
  const s = o.subset;
  if (s) { // imported job: evalkit's subset record
    if (s.mode === 'full') return s.entry_limits ? 'full (suite limits)' : 'full';
    return `${s.mode} ${s.size < 1 ? `${Math.round(s.size * 100)}%` : s.size}`;
  }
  if (o.limit === undefined || o.limit === null || o.limit === '') return 'full';
  const size = Number(o.limit) < 1 ? `${Math.round(Number(o.limit) * 100)}%` : o.limit;
  return `${o.sample || 'first'} ${size}`;
}

/* -------------------------------------------------------------- overview */
const scoped = (scope, q = {}) => (scope ? { $and: [scope, q] } : q);

export async function overview({ scope, modelScope } = {}) {
  const visibleIds = scope ? (await Evaluation.find(scope, { _id: 1 }).lean()).map((e) => e._id) : null;
  const inVisible = visibleIds ? { evaluation: { $in: visibleIds } } : {};
  const [byStatus, recent, running, counts] = await Promise.all([
    Evaluation.aggregate([{ $match: scoped(scope) }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Evaluation.find(scoped(scope), { progress: 0, modelSnapshot: 0, suiteSnapshot: 0, command: 0 }).sort({ createdAt: -1 }).limit(8).lean(),
    Evaluation.find(scoped(scope, { status: { $in: ['running', 'pending'] } }), { modelSnapshot: 0, suiteSnapshot: 0, command: 0 }).sort({ createdAt: -1 }).lean(),
    Promise.all([
      mongoose.model('ModelProfile').countDocuments(modelScope || {}),
      mongoose.model('Dataset').countDocuments({ inventory: 'active' }),
      mongoose.model('Dataset').countDocuments({ inventory: { $ne: 'active' }, status: { $ne: 'unavailable' } }),
      Suite.countDocuments({ category: { $ne: 'reference' } }),
      TaskResult.countDocuments(inVisible),
      visibleIds ? Sample.countDocuments(inVisible) : Sample.estimatedDocumentCount(),
    ]),
  ]);
  const perDay = await Evaluation.aggregate([
    { $match: scoped(scope, { createdAt: { $gte: new Date(Date.now() - 30 * 86400000) } }) },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
      error: { $sum: { $cond: [{ $eq: ['$status', 'error'] }, 1, 0] } } } },
    { $sort: { _id: 1 } },
  ]);
  const [models, datasets, benchmarks, suites, taskResults, samples] = counts;
  return {
    counts: { models, datasets, benchmarks, suites, taskResults, samples },
    byStatus: Object.fromEntries(byStatus.map((s) => [s._id, s.n])),
    recent, running, perDay,
  };
}

/* ----------------------------------------------------------- leaderboard */
/**
 * Models x benchmarks. One cell = the latest evaluation of the model that has the entry.
 * level 'task' with `entry` shows the leaf tasks (e.g. MMLU subjects) instead.
 */
export async function leaderboard({ suite, entries, models, includeIncomplete = false, level = 'entry', entry, pick = 'latest', scope } = {}) {
  const statusFilter = includeIncomplete ? { $in: ['completed', 'running', 'error'] } : 'completed';
  const evs = await Evaluation.find(scoped(scope, { status: statusFilter }), { modelSnapshot: 0, suiteSnapshot: 0, command: 0, progress: 0 }).lean();
  const evById = new Map(evs.map((e) => [String(e._id), e]));
  let entryFilter = null;
  if (entries?.length) entryFilter = entries;
  else if (suite && level === 'entry') {
    const s = await Suite.findOne({ name: suite, category: { $ne: 'reference' } }).lean();
    entryFilter = s ? s.tasks.map((t) => t.name) : null;
  }
  const query = { evaluation: { $in: evs.map((e) => e._id) } };
  if (models?.length) query.modelName = { $in: models };
  let cellsRaw;
  if (level === 'task') {
    if (!entry) throw Object.assign(new Error('level=task needs an entry'), { status: 400 });
    cellsRaw = (await TaskResult.find({ ...query, entry }, { rows: 0, generation: 0, subset: 0 }).lean())
      .map((t) => ({ key: t.task, evaluation: t.evaluation, modelName: t.modelName, h: t.primary, complete: true }));
  } else {
    if (entryFilter) query.entry = { $in: entryFilter };
    cellsRaw = (await EntryResult.find(query, { metrics: 0 }).lean())
      .map((r) => ({ key: r.entry, evaluation: r.evaluation, modelName: r.modelName, h: r.headline, complete: r.complete, nDone: r.nDone, nSubtasks: r.nSubtasks }));
  }
  const best = new Map(); // model|key -> cell
  for (const c of cellsRaw) {
    if (!c.h || !isNum(c.h.value)) continue;
    if (!includeIncomplete && c.complete === false) continue;
    const ev = evById.get(String(c.evaluation));
    const k = `${c.modelName}\u0000${c.key}`;
    const prev = best.get(k);
    const better = !prev || (pick === 'best' ? c.h.value > prev.h.value : evalDate(ev) > evalDate(evById.get(String(prev.evaluation))));
    if (better) best.set(k, c);
  }
  const keys = new Set();
  const byModel = new Map();
  for (const c of best.values()) {
    keys.add(c.key);
    if (!byModel.has(c.modelName)) byModel.set(c.modelName, {});
    const ev = evById.get(String(c.evaluation));
    byModel.get(c.modelName)[c.key] = {
      value: c.h.value, stderr: c.h.stderr, ci95_low: c.h.ci95_low, ci95_high: c.h.ci95_high, metric: c.h.metric,
      filter: c.h.filter, n: c.h.n_evaluated, nTotal: c.h.n_total, higherIsBetter: c.h.higher_is_better,
      evaluationId: c.evaluation, jobId: ev?.jobId, date: evalDate(ev), complete: c.complete, subset: ev ? describeSubset(ev) : null,
    };
  }
  let columns = [...keys];
  if (entryFilter && level === 'entry') columns = entryFilter.filter((e) => keys.has(e));
  else columns.sort();
  // ranks per column (1 = best)
  const ranks = new Map();
  for (const col of columns) {
    const cells = [...byModel.entries()].filter(([, c]) => c[col]).map(([m, c]) => [m, c[col]]);
    const lowerBetter = cells.some(([, c]) => c.higherIsBetter === false);
    cells.sort((a, b) => (lowerBetter ? a[1].value - b[1].value : b[1].value - a[1].value));
    cells.forEach(([m], i) => ranks.set(`${m}\u0000${col}`, i + 1));
  }
  const metricOf = Object.fromEntries(columns.map((col) => {
    const any = [...byModel.values()].find((c) => c[col])?.[col];
    return [col, any ? { metric: any.metric, filter: any.filter, proportion: isProportion(any.metric), higherIsBetter: any.higherIsBetter } : null];
  }));
  const rows = [...byModel.entries()].map(([model, cells]) => {
    const present = columns.filter((c) => cells[c]);
    const props = present.filter((c) => metricOf[c]?.proportion && metricOf[c]?.higherIsBetter !== false);
    for (const c of present) cells[c].rank = ranks.get(`${model}\u0000${c}`);
    return {
      model, cells, nCells: present.length,
      mean: props.length ? props.reduce((s, c) => s + cells[c].value, 0) / props.length : null,
      meanRank: present.length ? present.reduce((s, c) => s + cells[c].rank, 0) / present.length : null,
    };
  }).sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));
  return { columns, metricOf, rows, level, entry: entry || null };
}

/* --------------------------------------------------------------- compare */
async function pairedFor(evA, evB, tasks) {
  // documents scored in both evaluations, keyed task|doc
  const load = async (ev) => {
    const docs = await Sample.find({ evaluation: ev, task: { $in: tasks }, score: { $ne: null } }, { task: 1, docId: 1, score: 1 }).lean();
    return new Map(docs.map((d) => [`${d.task}|${d.docId}`, d.score]));
  };
  const [a, b] = await Promise.all([load(evA), load(evB)]);
  if (!a.size || a.size !== b.size) return null;
  const keys = [...a.keys()];
  if (!keys.every((k) => b.has(k))) return null;
  return { a: keys.map((k) => a.get(k)), b: keys.map((k) => b.get(k)) };
}

function sameMetricRow(metrics, metric, filter) {
  return (metrics || []).find((m) => m.metric === metric && m.filter === filter);
}

/**
 * Compare evaluations against the first one (baseline).
 * level 'entry': benchmarks; level 'task': the leaf tasks of `entry`.
 * Differences use the paired test (exact McNemar for right/wrong) when both evaluations scored
 * exactly the same documents and samples are stored, otherwise the unpaired normal test.
 * Holm-Bonferroni correction across the compared rows of each evaluation.
 */
export async function compare(ids, { level = 'entry', entry, paired = true, scope } = {}) {
  if (!ids?.length || ids.length < 2) throw Object.assign(new Error('pick at least two evaluations'), { status: 400 });
  const evs = await Evaluation.find(scoped(scope, { _id: { $in: ids } }), { modelSnapshot: 0, suiteSnapshot: 0, command: 0, progress: 0 }).lean();
  const ordered = ids.map((id) => evs.find((e) => String(e._id) === String(id))).filter(Boolean);
  if (ordered.length < 2) throw Object.assign(new Error('evaluations not found'), { status: 404 });
  const [base, ...others] = ordered;

  // rows: {key, metric, filter, results per evaluation, tasks (for pairing)}
  const perEval = new Map();
  for (const ev of ordered) {
    if (level === 'task') {
      const trs = await TaskResult.find({ evaluation: ev._id, ...(entry ? { entry } : {}) }, { generation: 0, subset: 0 }).lean();
      perEval.set(String(ev._id), new Map(trs.map((t) => [t.task, { headline: t.primary, metrics: t.rows, tasks: [t.task],
        primaries: [t.primary] }])));
    } else {
      const ers = await EntryResult.find({ evaluation: ev._id }).lean();
      const trs = await TaskResult.find({ evaluation: ev._id }, { task: 1, entry: 1, primary: 1 }).lean();
      perEval.set(String(ev._id), new Map(ers.map((r) => [r.entry, {
        headline: r.headline, metrics: r.metrics, complete: r.complete,
        tasks: trs.filter((t) => t.entry === r.entry).map((t) => t.task),
        primaries: trs.filter((t) => t.entry === r.entry).map((t) => t.primary),
      }])));
    }
  }
  const baseMap = perEval.get(String(base._id));
  const keys = new Set(baseMap.keys());
  for (const ev of others) for (const k of perEval.get(String(ev._id)).keys()) keys.add(k);

  const rows = [];
  for (const key of [...keys].sort()) {
    const b = baseMap.get(key);
    const h = b?.headline || others.map((o) => perEval.get(String(o._id)).get(key)?.headline).find(Boolean);
    if (!h) continue;
    const values = ordered.map((ev) => {
      const r = perEval.get(String(ev._id)).get(key);
      const m = r ? (level === 'task' ? sameMetricRow(r.metrics, h.metric, h.filter) : sameMetricRow(r.metrics, h.metric, h.filter) || null) : null;
      return m ? { evaluationId: ev._id, value: m.value, stderr: m.stderr, ci95_low: m.ci95_low, ci95_high: m.ci95_high,
        n: m.n_evaluated, complete: r.complete ?? true } : { evaluationId: ev._id, value: null };
    });
    rows.push({ key, metric: h.metric, filter: h.filter, higherIsBetter: h.higher_is_better, proportion: isProportion(h.metric), values, diffs: [] });
  }

  for (const [i, ev] of others.entries()) {
    const results = [];
    for (const row of rows) {
      const a = row.values[0];
      const o = row.values[i + 1];
      if (!isNum(a.value) || !isNum(o.value)) { row.diffs.push(null); continue; }
      let res = null;
      const bInfo = baseMap.get(row.key);
      const oInfo = perEval.get(String(ev._id)).get(row.key);
      const headlineMatchesSamples = [...(bInfo?.primaries || []), ...(oInfo?.primaries || [])]
        .every((p) => p && p.metric === row.metric && p.filter === row.filter);
      if (paired && headlineMatchesSamples && bInfo?.tasks?.length) {
        const pair = await pairedFor(base._id, ev._id, bInfo.tasks);
        if (pair) res = pairedDifference(pair.a, pair.b);
      }
      if (!res) res = unpairedDifference(a.value, a.stderr, o.value, o.stderr);
      res.direction = direction(res, row.higherIsBetter);
      row.diffs.push(res);
      results.push(res);
    }
    holmAdjust(results);
  }
  const summary = others.map((ev, i) => {
    const ds = rows.map((r) => r.diffs[i]).filter(Boolean);
    return {
      evaluationId: ev._id,
      better: ds.filter((d) => d.direction === 'better').length,
      worse: ds.filter((d) => d.direction === 'worse').length,
      same: ds.filter((d) => d.direction === 'same').length,
      untestable: ds.filter((d) => d.direction === 'untestable').length,
      betterHolm: ds.filter((d) => d.direction === 'better' && d.significant_holm).length,
      worseHolm: ds.filter((d) => d.direction === 'worse' && d.significant_holm).length,
      meanDiff: (() => {
        const p = rows.map((r, j) => [r, r.diffs[i]]).filter(([r, d]) => d && r.proportion);
        return p.length ? p.reduce((s, [, d]) => s + d.diff, 0) / p.length : null;
      })(),
    };
  });
  return { evaluations: ordered.map(evalInfo), level, entry: entry || null, rows, summary };
}

/* --------------------------------------------------------------- history */
export async function history({ model, suite, entries, minDrop = 1, scope } = {}) {
  if (!model) throw Object.assign(new Error('model (name or glob) is required'), { status: 400 });
  const evQuery = { status: 'completed', modelName: { $regex: globToRegex(model) } };
  if (suite) evQuery.suiteName = suite;
  const evs = await Evaluation.find(scoped(scope, evQuery), { modelSnapshot: 0, suiteSnapshot: 0, command: 0, progress: 0 }).lean();
  evs.sort((a, b) => evalDate(a) - evalDate(b));
  const q = { evaluation: { $in: evs.map((e) => e._id) }, complete: true };
  if (entries?.length) q.entry = { $in: entries };
  const results = await EntryResult.find(q, { metrics: 0 }).lean();
  const evById = new Map(evs.map((e) => [String(e._id), e]));
  const series = new Map();
  for (const r of results) {
    if (!r.headline || !isNum(r.headline.value)) continue;
    const ev = evById.get(String(r.evaluation));
    const key = `${r.modelName}\u0000${r.entry}`;
    if (!series.has(key)) series.set(key, { model: r.modelName, entry: r.entry, metric: r.headline.metric, filter: r.headline.filter, points: [] });
    series.get(key).points.push({ evaluationId: r.evaluation, jobId: ev.jobId, date: evalDate(ev), value: r.headline.value,
      stderr: r.headline.stderr, ci95_low: r.headline.ci95_low, ci95_high: r.headline.ci95_high, subset: describeSubset(ev),
      suite: ev.suiteName, higherIsBetter: r.headline.higher_is_better });
  }
  const alerts = [];
  for (const s of series.values()) {
    s.points.sort((a, b) => new Date(a.date) - new Date(b.date));
    for (let i = 1; i < s.points.length; i += 1) {
      const prev = s.points[i - 1];
      const cur = s.points[i];
      const scale = isProportion(s.metric) ? 100 : 1;
      const drop = (cur.higherIsBetter === false ? cur.value - prev.value : prev.value - cur.value) * scale;
      if (drop < minDrop) continue;
      const test = unpairedDifference(prev.value, prev.stderr, cur.value, cur.stderr);
      alerts.push({ model: s.model, entry: s.entry, metric: s.metric, from: prev, to: cur, drop, significant: test.significant, p_value: test.p_value });
    }
  }
  alerts.sort((a, b) => b.drop - a.drop);
  return { evaluations: evs.map(evalInfo), series: [...series.values()], alerts };
}

/* ------------------------------------------------------ breakdown (meta) */
// A doc_meta field is a CATEGORY (worth a "score by" chart) only when it labels most documents with a short,
// repeated value. evalkit keeps every short string field of a document as doc_meta, so a task whose shortest
// questions fit under its length limit also has "prompt" / "question" / "solution" on a few documents:
// one bar per question, all n = 1, plus "(none)" for the rest. Those are text, not categories.
const CATEGORY_MAX_CHARS = 60;
const CATEGORY_MIN_COVERAGE = 0.8; // share of documents that have the field
const CATEGORY_MIN_PER_VALUE = 2; // documents per value on average

export async function breakdownFields(evaluationId, task) {
  const docs = await Sample.find({ evaluation: oid(evaluationId), task }, { docMeta: 1 }).limit(400).lean();
  const stats = new Map();
  for (const d of docs) {
    for (const [k, v] of Object.entries(d.docMeta || {})) {
      if (v === null || typeof v === 'object') continue;
      if (!stats.has(k)) stats.set(k, { vals: new Set(), n: 0, text: false });
      const s = stats.get(k);
      const str = String(v);
      s.vals.add(str);
      s.n += 1;
      if (str.length > CATEGORY_MAX_CHARS || /[\r\n]/.test(str)) s.text = true;
    }
  }
  return [...stats.entries()]
    .filter(([, s]) => s.vals.size >= 2 && s.vals.size <= 80 && !s.text
      && s.n >= CATEGORY_MIN_COVERAGE * docs.length && s.vals.size * CATEGORY_MIN_PER_VALUE <= s.n)
    .map(([field, s]) => ({ field, distinct: s.vals.size }))
    .sort((a, b) => a.distinct - b.distinct);
}

/** Mean score per value of a doc_meta field (e.g. MMLU-Pro category, MT-Bench category). */
export async function breakdown(evaluationId, task, field) {
  const groups = await Sample.aggregate([
    { $match: { evaluation: oid(evaluationId), task, score: { $ne: null } } },
    { $group: { _id: `$docMeta.${field}`, n: { $sum: 1 }, sum: { $sum: '$score' }, latency: { $avg: '$latencyS' },
      outputTokens: { $avg: '$outputTokens' } } },
    { $sort: { n: -1 } },
    { $limit: 200 },
  ]);
  return groups.map((g) => {
    const mean = g.n ? g.sum / g.n : null;
    const binary = g.sum === Math.round(g.sum);
    const [lo, hi] = binary ? wilson(g.sum, g.n) : [null, null];
    return { value: g._id === null || g._id === undefined ? '(none)' : String(g._id), n: g.n, mean, ci95_low: lo, ci95_high: hi,
      latency: g.latency, outputTokens: g.outputTokens };
  }).sort((a, b) => (a.mean ?? 0) - (b.mean ?? 0));
}

/** Histogram of a numeric per-sample field (latency, tokens) split by correct / wrong. */
export async function distribution(evaluationId, task, field = 'latencyS', bins = 24) {
  const allowed = { latencyS: 'latencyS', outputTokens: 'outputTokens', promptTokens: 'promptTokens' };
  const f = allowed[field];
  if (!f) throw Object.assign(new Error('field must be latencyS, outputTokens or promptTokens'), { status: 400 });
  const match = { evaluation: oid(evaluationId), [f]: { $ne: null } };
  if (task) match.task = task;
  const docs = await Sample.find(match, { [f]: 1, score: 1 }).limit(200000).lean();
  if (!docs.length) return { field, bins: [] };
  const values = docs.map((d) => d[f]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = (max - min) / bins || 1;
  const out = Array.from({ length: bins }, (_, i) => ({ from: min + i * width, to: min + (i + 1) * width, correct: 0, wrong: 0, unscored: 0 }));
  for (const d of docs) {
    const i = Math.min(bins - 1, Math.floor((d[f] - min) / width));
    if (d.score === null || d.score === undefined) out[i].unscored += 1;
    else if (d.score >= 1) out[i].correct += 1;
    else out[i].wrong += 1;
  }
  return { field, bins: out, n: docs.length };
}

/* -------------------------------------------------------------- reference */
function matchReferenceModel(names, ev) {
  const candidates = [ev.modelSnapshot?.served_model_name, ev.modelName].filter(Boolean).map((s) => String(s).toLowerCase().split('/').pop());
  for (const c of candidates) {
    const exact = names.find((n) => n.toLowerCase() === c);
    if (exact) return exact;
  }
  for (const c of candidates) {
    const norm = c.replace(/[^a-z0-9.]/g, '');
    const hit = names.find((n) => n.toLowerCase().replace(/[^a-z0-9.]/g, '') === norm)
      || names.find((n) => n.toLowerCase().replace(/[^a-z0-9.]/g, '').startsWith(norm));
    if (hit) return hit;
  }
  return null;
}

/** One evaluation against published scores (eval_project configs/references/<id>.yaml). */
export async function referenceComparison(evaluationId, referenceId, asModel) {
  const refs = await loadReferences();
  const ref = refs.find((r) => r.id === referenceId);
  if (!ref) throw Object.assign(new Error(`reference '${referenceId}' not found`), { status: 404 });
  const ev = await Evaluation.findById(evaluationId).lean();
  if (!ev) throw Object.assign(new Error('evaluation not found'), { status: 404 });
  const names = Object.keys(ref.models || {});
  const model = asModel || matchReferenceModel(names, ev);
  const entries = await EntryResult.find({ evaluation: ev._id }).lean();
  const byEntry = new Map(entries.map((e) => [e.entry, e]));
  const rows = [];
  for (const [bench, spec] of Object.entries(ref.benchmarks || {})) {
    const published = model ? ref.models[model]?.[bench] : null;
    if (!spec.evalkit) {
      rows.push({ benchmark: bench, setting: spec.setting, published, ours: null, status: 'not_reproduced', why: spec.why });
      continue;
    }
    const parts = spec.evalkit.map((p) => {
      const er = byEntry.get(p.entry);
      const m = er ? (er.metrics || []).find((x) => x.metric === p.metric && (x.filter === p.filter || !p.filter)) : null;
      return { ...p, value: m?.value ?? null, stderr: m?.stderr ?? null, complete: er?.complete ?? false, found: Boolean(m) };
    });
    const found = parts.filter((p) => isNum(p.value));
    let ours = null;
    let stderr = null;
    if (found.length === parts.length) {
      ours = (found.reduce((s, p) => s + p.value, 0) / found.length) * 100;
      if (found.every((p) => isNum(p.stderr))) stderr = (Math.sqrt(found.reduce((s, p) => s + p.stderr ** 2, 0)) / found.length) * 100;
    }
    const diff = isNum(ours) && isNum(published) ? ours - published : null;
    const within = isNum(diff) && isNum(stderr) ? Math.abs(diff) <= 1.96 * stderr : null;
    rows.push({ benchmark: bench, setting: spec.setting, note: spec.note, published, ours, stderr,
      ci95_low: isNum(stderr) ? ours - 1.96 * stderr : null, ci95_high: isNum(stderr) ? ours + 1.96 * stderr : null,
      diff, withinCi: within, parts, status: ours === null ? (found.length ? 'partial' : 'missing') : 'ok' });
  }
  return { reference: { id: ref.id, title: ref.title, source: ref.source, url: ref.url, notes: ref.notes, suite: ref.suite,
    models: names }, model, evaluation: evalInfo(ev), rows };
}
