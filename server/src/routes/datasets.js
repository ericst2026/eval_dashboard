import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config.js';
import { Dataset } from '../models/index.js';
import { inspectDataset, loadDatasets, syncCatalog, syncState } from '../services/datasets.js';
import { requireAdmin } from '../services/auth.js';
import { addToInventory, refreshInventory, removeFromInventory } from '../services/inventory.js';
import { ah, escapeRegex, httpError, listParam } from './util.js';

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

/** Inventory: add candidates (any signed-in user) or remove hand-added datasets (admin). */
router.post('/inventory', ah(async (req, res) => {
  const names = listParam(req.body?.names);
  if (!names.length) throw httpError(400, 'names is required');
  if (req.body?.action === 'remove') {
    if (req.user.role !== 'admin') throw httpError(403, 'only an administrator can remove datasets from the inventory');
    return res.json(await removeFromInventory(names));
  }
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

router.get('/:name', ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name }).lean();
  if (!d) throw httpError(404, 'dataset not found');
  res.json(d);
}));

router.post('/:name/inspect', ah(async (req, res) => {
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

router.delete('/:name', requireAdmin, ah(async (req, res) => {
  const d = await Dataset.findOne({ name: req.params.name });
  if (!d) throw httpError(404, 'dataset not found');
  if (d.source === 'catalog') throw httpError(400, 'catalog entries come from eval_project; they disappear when the project no longer has them');
  await d.deleteOne();
  res.json({ ok: true });
}));

export default router;
