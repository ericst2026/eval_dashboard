import fs from 'node:fs/promises';
import path from 'node:path';
import yaml from 'js-yaml';
import { Router } from 'express';
import { config } from '../config.js';
import { Dataset, Evaluation, Suite } from '../models/index.js';
import { WITH_DELETED } from '../models/softDelete.js';
import { canEditSuite, evaluationFilter, ownerNames, PERMISSION_DENIED } from '../services/access.js';
import { requireAdmin, requirePermission } from '../services/auth.js';

const configure = requirePermission('configure');
import { refreshInventory } from '../services/inventory.js';
import { cleanSuite, validateSuite } from '../services/evalkitSchema.js';
import { importProjectSuites } from '../services/projectConfigs.js';
import { dumpYaml, sameData, suiteYamlData } from '../services/yamlFiles.js';
import { ah, httpError } from './util.js';
import { assertDeletable, dependencies, moveToTrash } from '../services/trash.js';
import { datasetInfo } from '../services/datasetInfo.js';

const router = Router();

// Every change to suites changes the dataset inventory (datasets used by suites are active).
router.use((req, res, next) => {
  if (req.method !== 'GET' && !req.path.startsWith('/preview')) res.on('finish', () => { if (res.statusCode < 400) refreshInventory().catch(() => {}); });
  next();
});

/** A suite the user may change (404 / 403 otherwise). */
async function editableSuite(id, user) {
  let doc = null;
  try { doc = await Suite.findById(id); } catch { /* bad id */ }
  if (!doc) throw httpError(404, 'suite not found');
  if (!canEditSuite(doc, user)) throw httpError(403, PERMISSION_DENIED.configure);
  return doc;
}

function checked(body) {
  const suite = cleanSuite(body);
  const errors = validateSuite(suite);
  if (errors.length) throw httpError(400, errors.join('; '), { details: errors });
  return suite;
}

/** Datasets behind the suite's entries: status, request types and document counts. */
async function withDatasetInfo(suite) {
  const names = suite.tasks.map((t) => t.name);
  const ds = await Dataset.find({ name: { $in: names } }, { name: 1, kind: 1, status: 1, requestTypes: 1, nDocs: 1, nSubtasks: 1, nAvailable: 1, needsJudge: 1, genKwargs: 1 }).lean();
  const byName = new Map(ds.map((d) => [d.name, d]));
  // the task's own settings, shown next to each entry: what applies when the entry leaves a field empty.
  // num_fewshot / generation: the task YAML as described in datasets/info/benchmarks.json;
  // genKwargs: the dataset's generation settings (Datasets page), merged at run time under the entry's gen_kwargs
  // (runner.withTaskSettings; full order: user guide, "Generation settings: where each belongs").
  const taskDefaults = (name, d) => {
    const cur = datasetInfo(name)?.current || {};
    const out = {
      num_fewshot: typeof cur.num_fewshot === 'number' ? cur.num_fewshot : null,
      generation: cur.generation || cur.mode || null,
      genKwargs: d?.genKwargs && Object.keys(d.genKwargs).length ? d.genKwargs : null,
    };
    return out.num_fewshot === null && !out.generation && !out.genKwargs ? null : out;
  };
  const tasks = suite.tasks.map((t) => ({ ...t, dataset: byName.get(t.name) || null, taskDefaults: taskDefaults(t.name, byName.get(t.name)) }));
  const known = tasks.filter((t) => t.dataset);
  const docs = (t) => {
    const n = t.dataset?.nDocs;
    if (!n) return 0;
    const limit = t.limit ?? suite.defaults?.limit;
    if (!limit) return n;
    const leaves = Math.max(1, t.dataset.nSubtasks || 1);
    return limit < 1 ? Math.ceil(n * limit) : Math.min(n, limit * leaves);
  };
  return {
    ...suite, tasks,
    stats: {
      nEntries: tasks.length,
      nUnknown: tasks.length - known.length,
      nUnavailable: known.filter((t) => t.dataset.status === 'unavailable').length,
      nLeafTasks: known.reduce((s, t) => s + (t.dataset.nSubtasks || 1), 0),
      nDocs: known.reduce((s, t) => s + docs(t), 0),
      requestTypes: [...new Set(known.flatMap((t) => t.dataset.requestTypes || []))].sort(),
      needsJudge: known.some((t) => t.dataset.needsJudge),
    },
  };
}

router.get('/', ah(async (req, res) => {
  const suites = await Suite.find({ category: { $ne: 'reference' } }).sort({ priority: 1, name: 1 }).lean();
  const usage = await Evaluation.aggregate([{ $match: evaluationFilter(req.user) }, { $group: { _id: '$suiteName', n: { $sum: 1 } } }]);
  const byName = new Map(usage.map((u) => [u._id, u.n]));
  const names = await ownerNames(suites.map((x) => x.owner));
  res.json(suites.map((x) => ({ ...x, nEvaluations: byName.get(x.name) || 0, canEdit: canEditSuite(x, req.user),
    ownerName: x.owner ? names.get(String(x.owner)) || null : null })));
}));

router.post('/preview', ah(async (req, res) => {
  const suite = cleanSuite(req.body || {});
  res.json({ errors: validateSuite(suite), yaml: dumpYaml(suiteYamlData(suite)), ...(await withDatasetInfo(suite)) });
}));

router.post('/import-project', requireAdmin, ah(async (req, res) => {
  res.json(await importProjectSuites({ overwrite: Boolean(req.body?.overwrite) }));
}));

router.get('/:id', ah(async (req, res) => {
  const s = await Suite.findById(req.params.id).lean().catch(() => null);
  if (!s) throw httpError(404, 'suite not found');
  res.json({ ...(await withDatasetInfo(s)), yaml: dumpYaml(suiteYamlData(s)), canEdit: canEditSuite(s, req.user) });
}));

router.post('/', configure, ah(async (req, res) => {
  const suite = checked(req.body);
  if (await Suite.exists({ name: suite.name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED)) throw httpError(409, `a suite named "${suite.name}" exists already (perhaps in the Trash)`);
  res.status(201).json(await Suite.create({ ...suite, source: 'dashboard', owner: req.user._id }));
}));

router.put('/:id', configure, ah(async (req, res) => {
  const doc = await editableSuite(req.params.id, req.user);
  const suite = checked(req.body);
  if (suite.name !== doc.name && doc.source === 'project') throw httpError(400, 'project suites keep their name; duplicate the suite to rename it');
  let modified = doc.modified;
  if (doc.source === 'project') {
    try {
      const original = cleanSuite({ ...yaml.load(await fs.readFile(path.join(config.evalProject, doc.projectFile), 'utf8')), name: doc.name });
      modified = !sameData(suiteYamlData(original), suiteYamlData(suite));
    } catch {
      modified = true;
    }
  }
  doc.set({ ...suite, modified });
  await doc.save();
  res.json(doc);
}));

/**
 * Copy a suite into a new dashboard suite owned by the user (anyone who can see a suite may copy it).
 * Body (all optional): name (default: the first free "<name>-copy", "<name>-copy-2", …), description,
 * content: the suite as edited but not saved ({priority, defaults, tasks, exclude}); without it the saved suite is copied.
 */
router.post('/:id/duplicate', configure, ah(async (req, res) => {
  const doc = await Suite.findById(req.params.id).lean().catch(() => null);
  if (!doc || doc.category === 'reference') throw httpError(404, 'suite not found');
  const body = req.body || {};
  const content = body.content && typeof body.content === 'object' ? body.content : doc;
  const name = String(body.name || '').trim() || await freeName(`${doc.name}-copy`);
  const suite = checked({ ...content, name, description: body.description ?? content.description ?? doc.description });
  if (await Suite.exists({ name: suite.name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED)) throw httpError(409, `a suite named "${suite.name}" exists already (perhaps in the Trash)`);
  res.status(201).json(await Suite.create({ ...suite, source: 'dashboard', owner: req.user._id }));
}));

/** `base`, or `base-2`, `base-3`, … whichever is not taken by a suite yet. */
async function freeName(base) {
  const taken = new Set((await Suite.find({ category: { $ne: 'reference' } }, { name: 1 }).setOptions(WITH_DELETED).lean()).map((s) => s.name));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

router.post('/:id/reset', configure, ah(async (req, res) => {
  const doc = await editableSuite(req.params.id, req.user);
  if (doc.source !== 'project') throw httpError(400, 'only project suites can be reset');
  const original = cleanSuite({ ...yaml.load(await fs.readFile(path.join(config.evalProject, doc.projectFile), 'utf8')), name: doc.name });
  doc.set({ ...original, modified: false });
  await doc.save();
  res.json(doc);
}));

router.delete('/:id', configure, ah(async (req, res) => {
  const doc = await editableSuite(req.params.id, req.user);
  const deps = await dependencies('suite', doc);
  assertDeletable(deps, 'suite');
  await moveToTrash('suite', doc, req.user);
  res.json({ ok: true, trash: true, ...deps });
}));

export default router;
