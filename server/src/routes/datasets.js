import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config.js';
import { Dataset, EntryResult, Evaluation } from '../models/index.js';
import { evaluationFilter } from '../services/access.js';
import { datasetInfo } from '../services/datasetInfo.js';
import { inspectDataset, loadDatasets, syncCatalog, syncState } from '../services/datasets.js';
import { requireAdmin, requirePermission } from '../services/auth.js';
import { addToInventory, refreshInventory, removeFromInventory } from '../services/inventory.js';
import { runPythonJson } from '../services/python.js';
import { ah, escapeRegex, httpError, listParam } from './util.js';
import { assertDeletable, dependencies, moveToTrash } from '../services/trash.js';

const router = Router();

function buildQuery(q) {
  const query = {};
  if (q.kind) query.kind = { $in: listParam(q.kind) };
  if (q.status) query.status = { $in: listParam(q.status) };
  if (q.family) query.family = { $in: listParam(q.family) };
  if (q.requestType) query.requestTypes = { $in: listParam(q.requestType) };
  if (q.suite) query.inSuites = { $in: listParam(q.suite) };
  if (q.topLevel === 'true') query.topLevel = true;
  if (q.inventory === 'active') query.inventory = 'active';
  else if (q.inventory === 'pending') query.inventory = { $ne: 'active' };
  if (q.source) query.source = { $regex: `^${escapeRegex(q.source)}` };
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: 'i' };
    query.$or = [{ name: rx }, { datasetPath: rx }, { family: rx }, { description: rx }, { tags: rx }];
  }
  return query;
}

router.get('/', ah(async (req, res) => {
  const query = buildQuery(req.query);
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(2000, Math.max(1, Number(req.query.pageSize) || 50));
  const sortField = ['name', 'nDocs', 'nSubtasks', 'family', 'kind', 'status'].includes(req.query.sort) ? req.query.sort : 'name';
  const sort = { [sortField]: req.query.order === 'desc' ? -1 : 1, name: 1 };
  const projection = req.query.full === 'true' ? {} : { subtasks: 0, inspected: 0 };
  const [items, total] = await Promise.all([
    Dataset.find(query, projection).sort(sort).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Dataset.countDocuments(query),
  ]);
  res.json({ items, total, page, pageSize });
}));

/** Short list for pickers (suite editor): name, kind, status, types, docs. */
router.get('/options', ah(async (req, res) => {
  const query = buildQuery(req.query);
  if (req.query.all !== 'true') query.status = { $ne: 'unavailable' };
  const items = await Dataset.find(query, { name: 1, kind: 1, status: 1, requestTypes: 1, nDocs: 1, nSubtasks: 1, family: 1, topLevel: 1, needsJudge: 1 })
    .sort({ topLevel: -1, name: 1 }).lean();
  res.json(items);
}));

router.get('/facets', ah(async (_req, res) => {
  const [families, kinds, statuses, types, sources, inventory] = await Promise.all([
    Dataset.aggregate([{ $group: { _id: '$family', n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Dataset.aggregate([{ $group: { _id: '$kind', n: { $sum: 1 } } }]),
    Dataset.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Dataset.aggregate([{ $unwind: '$requestTypes' }, { $group: { _id: '$requestTypes', n: { $sum: 1 } } }]),
    Dataset.aggregate([{ $group: { _id: '$source', n: { $sum: 1 } } }]),
    Dataset.aggregate([{ $group: { _id: { $ifNull: ['$inventory', 'pending'] }, n: { $sum: 1 } } }]),
  ]);
  const map = (a) => a.filter((x) => x._id).map((x) => ({ value: x._id, count: x.n }));
  res.json({ families: map(families), kinds: map(kinds), statuses: map(statuses), requestTypes: map(types), sources: map(sources), inventory: Object.fromEntries(inventory.map((x) => [x._id, x.n])), sync: syncState });
}));

router.get('/sync', (_req, res) => res.json(syncState));

/** Inventory: add candidates or remove hand-added datasets (administrators). */
router.post('/inventory', requireAdmin, ah(async (req, res) => {
  const names = listParam(req.body?.names);
  if (!names.length) throw httpError(400, 'names is required');
  if (req.body?.action === 'remove') return res.json(await removeFromInventory(names));
  return res.json(await addToInventory(names, req.user));
}));

router.post('/inventory/refresh', requireAdmin, ah(async (_req, res) => res.json(await refreshInventory())));

router.post('/sync', requireAdmin, ah(async (req, res) => {
  syncCatalog({ verify: Boolean(req.body?.verify) }).catch(() => {}); // result arrives over Socket.IO (datasets:sync)
  res.status(202).json({ ...syncState, running: true });
}));

/** Upload a dataset JSON file; it is also saved into datasets/ so it loads again at every start. */
router.post('/upload', requireAdmin, ah(async (req, res) => {
  const { filename, payload } = req.body || {};
  if (!payload) throw httpError(400, 'payload (the parsed JSON) is required');
  const safe = String(filename || `upload-${Date.now()}.json`).replace(/[^A-Za-z0-9._-]/g, '_').replace(/(\.json)?$/, '.json');
  const result = await loadDatasets(payload, `json:${safe}`);
  await fs.mkdir(config.datasetJsonDir, { recursive: true });
  await fs.writeFile(path.join(config.datasetJsonDir, safe), JSON.stringify(payload, null, 1), 'utf8');
  // the person loading the file wants to use these datasets: list them under "In use"
  const names = (Array.isArray(payload) ? payload : payload.datasets).map((d) => String(typeof d === 'string' ? d : d.name).trim());
  const added = req.body.addToInventory === false ? { added: 0 } : await addToInventory(names, req.user);
  const unverified = await Dataset.countDocuments({ name: { $in: names }, status: { $exists: false } });
  res.json({ ...result, file: safe, names, addedToInventory: added.added, unverified });
}));

/**
 * One dataset, with its background (datasets/info/benchmarks.json) and the models evaluated on it: the latest
 * finished result per model of the evaluations the caller can see (the Benchmark view has the full history).
 */
router.get('/:name', ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name }).lean();
  if (!d) throw httpError(404, 'dataset not found');
  const visible = await Evaluation.find(evaluationFilter(req.user), { _id: 1 }).lean();
  const rows = await EntryResult.find({ entry: d.name, evaluation: { $in: visible.map((e) => e._id) }, 'headline.value': { $ne: null } },
    { modelName: 1, suiteName: 1, headline: 1, finishedAt: 1, complete: 1, evaluation: 1 }).sort({ finishedAt: -1 }).lean();
  const latest = new Map();
  for (const r of rows) if (!latest.has(r.modelName)) latest.set(r.modelName, r);
  const models = [...latest.values()].map((r) => ({ model: r.modelName, suite: r.suiteName, evaluation: r.evaluation, value: r.headline?.value,
    metric: r.headline?.metric, complete: r.complete, finishedAt: r.finishedAt })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  res.json({ ...d, info: datasetInfo(d.name), evaluated: { nEvaluations: new Set(rows.map((r) => String(r.evaluation))).size, models } });
}));

/**
 * Example documents grouped by subject (subtasks of a group, or a subject field such as mmlu_pro's category):
 * python/dataset_samples.py builds the task offline. ?per=3 samples per group, ?subtask= one leaf task.
 * Kept for an hour per (name, per, subtask); ?refresh=1 builds it again.
 */
const sampleCache = new Map();
const SAMPLE_TTL = 60 * 60 * 1000;
router.get('/:name/samples', ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name }, { name: 1 }).lean();
  if (!d) throw httpError(404, 'dataset not found');
  const per = Math.max(1, Math.min(20, Number(req.query.per) || 3));
  const subtask = req.query.subtask ? String(req.query.subtask) : '';
  if (subtask && !/^[\w.\-:]+$/.test(subtask)) throw httpError(400, 'invalid subtask name');
  const key = `${d.name}|${per}|${subtask}`;
  const hit = sampleCache.get(key);
  if (hit && Date.now() - hit.at < SAMPLE_TTL && !req.query.refresh) return res.json({ ...(await hit.result), cachedAt: new Date(hit.at) });
  const result = runPythonJson('dataset_samples.py', [d.name, String(per), ...(subtask ? [subtask] : [])], { timeoutMs: 10 * 60 * 1000 });
  sampleCache.set(key, { at: Date.now(), result });
  try {
    res.json(await result);
  } catch (e) {
    sampleCache.delete(key);
    throw httpError(500, `cannot build ${d.name} offline: ${e.message}`.slice(0, 600));
  }
}));

router.post('/:name/inspect', requireAdmin, ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name });
  if (!d) throw httpError(404, 'dataset not found');
  res.json(await inspectDataset(d.name));
}));

router.put('/:name', requireAdmin, ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name });
  if (!d) throw httpError(404, 'dataset not found');
  if (req.body.description !== undefined) d.description = String(req.body.description);
  await d.save();
  res.json(d);
}));

/**
 * Generation settings that belong to the task (benchmark), not to a model: e.g. a long max_gen_toks for
 * competition maths, or the stop sequences a format needs. New runs put them into every suite entry of this
 * task, between the suite defaults and the entry's own gen_kwargs (services/runner.js withTaskSettings).
 * Body {genKwargs: {...} | null}; null or {} removes them.
 */
export function validateGenKwargs(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw httpError(400, 'genKwargs must be an object of generation settings');
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw httpError(400, `invalid setting name: ${k}`);
    if (v === null || v === undefined || v === '') continue;
    if (['max_gen_toks', 'max_tokens', 'top_k', 'n', 'seed'].includes(k) && !(Number.isInteger(v) && v >= (k === 'top_k' || k === 'seed' ? -1 : 1))) {
      throw httpError(400, `${k} must be a whole number`);
    }
    if (['temperature', 'top_p', 'min_p', 'presence_penalty', 'frequency_penalty', 'repetition_penalty'].includes(k) && typeof v !== 'number') {
      throw httpError(400, `${k} must be a number`);
    }
    if (k === 'until' && !(typeof v === 'string' || (Array.isArray(v) && v.every((s) => typeof s === 'string')))) {
      throw httpError(400, 'until must be a text or a list of texts');
    }
    out[k] = v;
  }
  if (JSON.stringify(out).length > 20000) throw httpError(400, 'genKwargs is too large');
  return Object.keys(out).length ? out : null;
}

router.put('/:name/generation', requirePermission('configure'), ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name });
  if (!d) throw httpError(404, 'dataset not found');
  d.genKwargs = validateGenKwargs(req.body?.genKwargs);
  d.genKwargsBy = d.genKwargs ? req.user?._id || null : null;
  d.markModified('genKwargs');
  await d.save();
  res.json(d);
}));

router.delete('/:name', requireAdmin, ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name });
  if (!d) throw httpError(404, 'dataset not found');
  const deps = await dependencies('dataset', d);
  assertDeletable(deps, 'dataset');
  await moveToTrash('dataset', d, req.user);
  res.json({ ok: true, trash: true, ...deps });
}));

export default router;
