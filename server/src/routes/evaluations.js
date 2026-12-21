import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Router } from 'express';
import { EntryResult, Evaluation, ModelProfile, Sample, Suite, TaskResult } from '../models/index.js';
import {
  can, canManageEvaluation, canOperateEvaluation, canSeeEvaluation, canSeeModel, evaluationFilter, managedEvaluation, operatedEvaluation,
  ownerNames, PERMISSION_DENIED, visibleEvaluation,
} from '../services/access.js';
import { describeSubset } from '../services/analysis.js';
import { requireAdmin, requirePermission } from '../services/auth.js';
import { isAdmin } from '../services/access.js';
import { MAX_RUNS_LIMIT, runSettings, saveRunSettings } from '../services/runSettings.js';
import {
  excludeEntries, importJobFolder, importJobResults, listJobFolders, readFullSample, restoreEntries,
} from '../services/importer.js';
import {
  cancelEvaluation, checkEvaluation, forceStopEvaluation, isActive, logRing, maxRuns, moveInQueue, prepareConfigs, pump, resetForRerun, runSlots,
  startEvaluation,
} from '../services/runner.js';
import { broadcast, emitEvaluation, evaluationAccessChanged } from '../socket.js';
import { ah, escapeRegex, httpError, listParam } from './util.js';
import { moveToTrash } from '../services/trash.js';

const router = Router();
const LIGHT = { modelSnapshot: 0, suiteSnapshot: 0, command: 0, 'progress.tasks': 0 };

/** Permission flags and owner name the UI needs to show / hide actions. */
async function withAccess(items, user) {
  const names = await ownerNames(items.map((e) => e.owner));
  return items.map((e) => ({ ...e, visibility: e.visibility || 'public', ownerName: e.owner ? names.get(String(e.owner)) || null : null,
    mine: Boolean(e.owner) && String(e.owner) === String(user._id), canManage: canManageEvaluation(e, user),
    canOperate: canOperateEvaluation(e, user), canRun: canOperateEvaluation(e, user) && can(user, 'run') }));
}

/** The model of a new evaluation: must exist and be usable by the user (public, or private and own). */
async function usableModel(idOrName, user, byName = false) {
  const model = byName ? await ModelProfile.findOne({ name: idOrName, category: { $ne: 'reference' } }).lean()
    : await ModelProfile.findById(idOrName).lean().catch(() => null);
  if (!model || !canSeeModel(model, user)) throw httpError(400, 'select a model');
  return model;
}

/** {label, step} of a training checkpoint (both optional). */
function cleanCheckpoint(c) {
  if (!c) return { label: null, step: null };
  const step = c.step === '' || c.step === null || c.step === undefined ? null : Number(c.step);
  if (step !== null && !Number.isFinite(step)) throw httpError(400, 'checkpoint step must be a number');
  return { label: c.label ? String(c.label).trim().slice(0, 80) : null, step };
}

function cleanOptions(o = {}) {
  const num = (v) => (v === undefined || v === null || v === '' ? undefined : Number(v));
  const out = {
    limit: num(o.limit), sample: o.sample === 'random' ? 'random' : 'first', seed: num(o.seed),
    samplingSeed: num(o.samplingSeed), bootstrapIters: num(o.bootstrapIters),
    tasks: listParam(o.tasks), exclude: listParam(o.exclude), judge: o.judge || undefined,
    rulerLengths: listParam(o.rulerLengths).map(Number).filter((n) => n > 0), startMock: Boolean(o.startMock),
    mockPort: num(o.mockPort),
  };
  if (out.limit !== undefined && !(out.limit > 0)) throw httpError(400, 'limit must be a count (200) or a fraction (0.1)');
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));
}

router.get('/', ah(async (req, res) => {
  const q = { $and: [evaluationFilter(req.user)] };
  if (req.query.mine === 'true') q.owner = req.user._id;
  if (req.query.status) q.status = { $in: listParam(req.query.status) };
  if (req.query.model) q.modelName = { $in: listParam(req.query.model) };
  if (req.query.suite) q.suiteName = { $in: listParam(req.query.suite) };
  if (req.query.origin) q.origin = req.query.origin;
  if (req.query.q) {
    const rx = { $regex: escapeRegex(req.query.q), $options: 'i' };
    q.$and.push({ $or: [{ name: rx }, { jobId: rx }, { modelName: rx }, { suiteName: rx }] });
  }
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(500, Number(req.query.pageSize) || 50);
  const [items, total] = await Promise.all([
    Evaluation.find(q, LIGHT).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Evaluation.countDocuments(q),
  ]);
  res.json({ items: (await withAccess(items, req.user)).map((e) => ({ ...e, subset: describeSubset(e) })), total, page, pageSize });
}));

router.post('/', requirePermission('run'), ah(async (req, res) => {
  const { model: modelId, suite: suiteId, name, notes, start, checkpoint } = req.body || {};
  const model = await usableModel(modelId, req.user);
  const suite = await Suite.findById(suiteId).lean().catch(() => null);
  if (!suite) throw httpError(400, 'select a test suite');
  const options = cleanOptions(req.body.options);
  let ev = await Evaluation.create({
    name: name || `${model.name} · ${suite.name}`, notes: notes || '', model: model._id, suite: suite._id,
    modelName: model.name, suiteName: suite.name, options, status: 'pending',
    owner: req.user._id, visibility: model.visibility || 'public', checkpoint: cleanCheckpoint(checkpoint),
  });
  try {
    await prepareConfigs(ev, { dryRun: true }); // validates model + suite now; YAML is written at start
  } catch (err) {
    await ev.deleteOne();
    throw httpError(400, err.message);
  }
  emitEvaluation(ev._id, 'evaluation:update', ev.toObject());
  if (start) ev = await startEvaluation(ev._id);
  res.status(201).json(ev);
}));

/**
 * The run slots (MAX_CONCURRENT_RUNS): which runs hold them and what waits in the queue. Evaluations
 * the user may not see are listed without name or id (their slot is still taken).
 */
router.get('/slots', ah(async (req, res) => {
  const runs = runSlots();
  const fields = { name: 1, modelName: 1, suiteName: 1, owner: 1, visibility: 1, status: 1, queuedAt: 1, startedAt: 1, cancelRequested: 1 };
  const [running, queued] = await Promise.all([
    Evaluation.find({ _id: { $in: runs.map((r) => r.id) } }, fields).lean(),
    Evaluation.find({ status: 'pending', queued: true }, fields).sort({ queuedAt: 1 }).lean(),
  ]);
  const byId = new Map(running.map((e) => [String(e._id), e]));
  const names = await ownerNames([...running, ...queued].map((e) => e.owner));
  const describe = (e) => (canSeeEvaluation(e, req.user)
    ? { _id: e._id, name: e.name, modelName: e.modelName, suiteName: e.suiteName, ownerName: e.owner ? names.get(String(e.owner)) || null : null,
      mine: Boolean(e.owner) && String(e.owner) === String(req.user._id), canManage: canManageEvaluation(e, req.user),
      canOperate: canOperateEvaluation(e, req.user) }
    : { hidden: true, ownerName: e.owner ? names.get(String(e.owner)) || null : null });
  const settings = runSettings();
  res.json({
    max: maxRuns(),
    paused: settings.paused,
    limit: MAX_RUNS_LIMIT,
    canAdminister: isAdmin(req.user),
    used: runs.length,
    runs: runs.map((r) => {
      const e = byId.get(r.id);
      const { id, pid, ...run } = r;
      return { ...run, ...(e ? describe(e) : { hidden: true, missing: true }), ...(e && canSeeEvaluation(e, req.user) ? { pid } : {}) };
    }),
    queue: queued.map((e, i) => ({ position: i + 1, queuedAt: e.queuedAt, ...describe(e) })),
  });
}));

/** Run queue settings (administrators): {maxConcurrent?, paused?}. More slots or resuming starts queued evaluations at once. */
router.put('/queue/settings', requireAdmin, ah(async (req, res) => {
  const s = await saveRunSettings(req.body || {}, req.user);
  broadcast('runs:changed', { settings: s });
  await pump();
  res.json(s);
}));

/** Reorder the queue (administrators): {id, to: top | up | down | bottom}. */
router.post('/queue/move', requireAdmin, ah(async (req, res) => {
  const { id, to } = req.body || {};
  if (!id) throw httpError(400, 'id is required');
  res.json({ order: await moveInQueue(id, to) });
}));

router.get('/jobs', requireAdmin, ah(async (_req, res) => res.json(await listJobFolders())));

// Imported jobs belong to the admin who imports them; they are private only when their model
// profile is a private profile of that admin.
router.post('/jobs/import', requireAdmin, ah(async (req, res) => {
  const folders = await listJobFolders();
  const wanted = req.body?.all ? folders : folders.filter((f) => (req.body?.jobIds || []).includes(f.jobId));
  const results = [];
  for (const f of wanted) {
    try {
      const r = await importJobFolder(f.dir, { force: Boolean(req.body?.force) });
      if (!r.evaluation.owner) {
        const model = await ModelProfile.findOne({ name: r.evaluation.modelName, category: { $ne: 'reference' } }, { visibility: 1, owner: 1 }).lean();
        const priv = model?.visibility === 'private' && String(model.owner) === String(req.user._id);
        await Evaluation.updateOne({ _id: r.evaluation._id }, { $set: { owner: req.user._id, visibility: priv ? 'private' : 'public' } });
        evaluationAccessChanged(r.evaluation._id);
      }
      results.push({ jobId: f.jobId, imported: r.imported, evaluation: r.evaluation._id });
      emitEvaluation(r.evaluation._id, 'evaluation:update', { _id: r.evaluation._id, status: r.evaluation.status });
    } catch (err) {
      results.push({ jobId: f.jobId, error: err.message });
    }
  }
  res.json({ results });
}));

router.get('/:id', ah(async (req, res) => {
  const ev = (await visibleEvaluation(req.params.id, req.user)).toObject();
  const [withFlags] = await withAccess([ev], req.user);
  res.json({ ...withFlags, subset: describeSubset(ev), active: isActive(ev._id) });
}));

router.patch('/:id', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  if (req.body.name !== undefined) ev.name = String(req.body.name);
  if (req.body.notes !== undefined) ev.notes = String(req.body.notes);
  if (req.body.checkpoint !== undefined) ev.checkpoint = cleanCheckpoint(req.body.checkpoint);
  if (req.body.options !== undefined) {
    if (ev.status !== 'pending') throw httpError(409, 'options can only change before the evaluation starts');
    ev.options = cleanOptions(req.body.options);
  }
  await ev.save();
  res.json(ev);
}));

router.post('/:id/watch', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  if (isActive(ev._id)) throw httpError(409, 'this evaluation is run by the dashboard and followed live already');
  if (ev.status !== 'running') throw httpError(409, 'only running jobs can be followed');
  ev.watch = req.body?.watch !== false;
  await ev.save();
  res.json(ev);
}));

/**
 * Starting needs the `run` permission, the right to operate this evaluation (owner, admin, or `operate`
 * for a public one) and the model to be usable by the user now (it may have become private since).
 */
async function startable(req) {
  const ev = await operatedEvaluation(req.params.id, req.user);
  if (!can(req.user, 'run')) throw httpError(403, PERMISSION_DENIED.run);
  if (ev.model) {
    const model = await ModelProfile.findById(ev.model, { visibility: 1, owner: 1 }).lean();
    if (model && !canSeeModel(model, req.user)) throw httpError(403, 'the model of this evaluation is private');
  }
  return ev;
}
router.post('/:id/start', ah(async (req, res) => { await startable(req); res.json(await startEvaluation(req.params.id)); }));
router.post('/:id/resume', ah(async (req, res) => { await startable(req); res.json(await startEvaluation(req.params.id, { resume: true })); }));
router.post('/:id/cancel', ah(async (req, res) => {
  await operatedEvaluation(req.params.id, req.user);
  res.json(await cancelEvaluation(req.params.id));
}));
/**
 * Is main.py of this evaluation still running? Checks the process now; a "running" evaluation that no
 * server follows is followed again (process alive) or settled from its log and job.json (process gone).
 */
router.post('/:id/check', ah(async (req, res) => {
  await visibleEvaluation(req.params.id, req.user);
  const r = await checkEvaluation(req.params.id);
  broadcast('runs:changed', { check: req.params.id });
  res.json(r);
}));

/** Kill the run and free its slot at once, also when the process does not react to Stop. */
router.post('/:id/force-stop', ah(async (req, res) => {
  await operatedEvaluation(req.params.id, req.user);
  res.json(await forceStopEvaluation(req.params.id, { reason: `force-stopped by ${req.user.username}` }));
}));

/**
 * Run a failed (or stopped) evaluation again from the start, as the same evaluation: its results so far
 * are replaced, the model and suite are used as they are now, and a new evalkit job is created (the old
 * job folder is kept). To continue the old job instead, use Resume; to keep the old results, Copy.
 */
router.post('/:id/rerun', ah(async (req, res) => {
  const ev = await startable(req);
  if (ev.status !== 'error') throw httpError(409, ev.status === 'completed' ? 'a completed evaluation is not run again; copy it instead' : 'only a failed or stopped evaluation can be run again');
  if (isActive(ev._id)) throw httpError(409, 'the evaluation is still running');
  if (!ev.model || !ev.suite) throw httpError(409, 'this evaluation has no model or suite in the dashboard (imported); copy it instead');
  try {
    await prepareConfigs(ev, { dryRun: true }); // before anything is deleted: the model and suite must still be valid
  } catch (err) {
    throw httpError(400, err.message);
  }
  await resetForRerun(ev);
  res.json(await startEvaluation(ev._id));
}));

/**
 * A new evaluation with the same suite and options (model, suite as they are now): owned by the user,
 * with an optional other model, name, notes and checkpoint; started at once unless start=false.
 */
router.post('/:id/duplicate', requirePermission('run'), ah(async (req, res) => {
  const ev = (await visibleEvaluation(req.params.id, req.user)).toObject();
  if (ev.origin === 'reference') throw httpError(400, 'published reference scores cannot be copied');
  const body = req.body || {};
  let model;
  if (body.model) model = await usableModel(body.model, req.user);
  else {
    model = await (ev.model ? usableModel(ev.model, req.user) : usableModel(ev.modelName, req.user, true))
      .catch(() => { throw httpError(409, 'the model of this evaluation is not available (deleted, or private); choose another model'); });
  }
  const suite = ev.suite ? await Suite.findById(ev.suite).lean() : await Suite.findOne({ name: ev.suiteName, category: { $ne: 'reference' } }).lean();
  if (!suite) throw httpError(409, 'the suite of this evaluation does not exist in the dashboard');
  const options = { ...(ev.options || {}) };
  delete options.subset; delete options.settings; delete options.resumeRequested;
  const sameModel = String(model._id) === String(ev.model);
  let copy = await Evaluation.create({
    name: String(body.name || '').trim().slice(0, 200) || `${ev.name} (copy)`, model: model._id, suite: suite._id,
    modelName: model.name, suiteName: suite.name, options: cleanOptions(options), status: 'pending',
    notes: body.notes !== undefined ? String(body.notes) : ev.notes || '',
    checkpoint: body.checkpoint !== undefined ? cleanCheckpoint(body.checkpoint) : (sameModel ? cleanCheckpoint(ev.checkpoint) : cleanCheckpoint(null)),
    owner: req.user._id, visibility: model.visibility || 'public',
  });
  try {
    await prepareConfigs(copy, { dryRun: true });
  } catch (err) {
    await copy.deleteOne();
    throw httpError(400, err.message);
  }
  emitEvaluation(copy._id, 'evaluation:update', copy.toObject());
  if (body.start !== false) copy = await startEvaluation(copy._id);
  res.status(201).json(copy);
}));

router.post('/:id/reimport', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  if (!ev.jobDir) throw httpError(409, 'no evalkit job folder for this evaluation');
  if (ev.status === 'running' || isActive(ev._id)) throw httpError(409, 'wait until the evaluation has finished (job.json must not be read during a run)');
  res.json(await importJobResults(ev, ev.jobDir, { force: true }).then((r) => ({ imported: r.imported, entries: r.entries })));
}));

/** Remove the results of some benchmarks (e.g. wrong ones) so they stop counting everywhere; reversible. */
router.post('/:id/exclude', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  if (ev.status === 'running' || isActive(ev._id)) throw httpError(409, 'wait until the evaluation has finished');
  const entries = [...new Set(listParam(req.body?.entries))];
  if (!entries.length) throw httpError(400, 'entries is required');
  const r = await excludeEntries(ev, entries, { reason: req.body?.reason, user: req.user });
  emitEvaluation(ev._id, 'evaluation:update', { _id: ev._id, summary: r.summary });
  res.json(r);
}));

/** Bring removed benchmarks back (read again from the evalkit job folder). */
router.post('/:id/restore', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  if (ev.status === 'running' || isActive(ev._id)) throw httpError(409, 'wait until the evaluation has finished');
  const entries = [...new Set(listParam(req.body?.entries))];
  if (!entries.length) throw httpError(400, 'entries is required');
  res.json(await restoreEntries(ev, entries));
}));

router.delete('/:id', ah(async (req, res) => {
  const ev = await managedEvaluation(req.params.id, req.user);
  if (ev.status === 'running' || isActive(ev._id)) {
    // force=1: stop it (kill main.py, free the run slot) and delete it in one go
    if (req.query.force !== '1') throw httpError(409, 'stop the evaluation first (or delete with force)');
    await forceStopEvaluation(ev._id, { reason: `deleted while running by ${req.user.username}` });
  }
  // soft delete: hidden with its results, restorable from the Trash (services/trash.js)
  await moveToTrash('evaluation', ev, req.user);
  emitEvaluation(ev._id, 'evaluation:deleted', { _id: ev._id });
  evaluationAccessChanged(ev._id);
  broadcast('runs:changed', {});
  res.json({ ok: true, trash: true, note: 'moved to the Trash; the evalkit job folder is kept' });
}));

router.get('/:id/log', ah(async (req, res) => {
  const tail = Math.min(20000, Number(req.query.tail) || 1500);
  const ev = await visibleEvaluation(req.params.id, req.user, { logFile: 1, visibility: 1, owner: 1 });
  const ring = logRing(req.params.id);
  if (ev.logFile && fs.existsSync(ev.logFile)) {
    const text = await fsp.readFile(ev.logFile, 'utf8');
    // the file is the process's raw output: a tqdm bar redraws itself with \r, keep only its last state per line
    const lines = text.split(/\r?\n/).map((l) => (l.includes('\r') ? l.slice(l.lastIndexOf('\r', l.length - 1) + 1) || l.split('\r').filter(Boolean).pop() || '' : l))
      .filter(Boolean);
    return res.json({ lines: lines.slice(-tail), total: lines.length });
  }
  return res.json({ lines: ring || [], total: ring?.length || 0 });
}));

router.get('/:id/yaml', ah(async (req, res) => {
  const ev = await visibleEvaluation(req.params.id, req.user, { modelYaml: 1, suiteYaml: 1, visibility: 1, owner: 1 });
  const read = async (p) => (p && fs.existsSync(p) ? fsp.readFile(p, 'utf8') : null);
  res.json({ model: { path: ev.modelYaml, content: await read(ev.modelYaml) }, suite: { path: ev.suiteYaml, content: await read(ev.suiteYaml) } });
}));

/* ---------------------------------------------------------------- results */
router.get('/:id/results', ah(async (req, res) => {
  const ev = await visibleEvaluation(req.params.id, req.user, { _id: 1, progress: 1, visibility: 1, owner: 1, excludedEntries: 1 });
  const [entries, tasks] = await Promise.all([
    EntryResult.find({ evaluation: ev._id }).lean(),
    TaskResult.find({ evaluation: ev._id }, { generation: 0 }).lean(),
  ]);
  const order = new Map((ev.progress?.tasks || []).map((t, i) => [t.entry, i]));
  entries.sort((a, b) => (order.get(a.entry) ?? 1e9) - (order.get(b.entry) ?? 1e9));
  res.json({ entries, tasks, excluded: ev.excludedEntries || [] });
}));

router.get('/:id/tasks/:task', ah(async (req, res) => {
  await visibleEvaluation(req.params.id, req.user, { visibility: 1, owner: 1 });
  const tr = await TaskResult.findOne({ evaluation: req.params.id, task: req.params.task }).lean();
  if (!tr) throw httpError(404, 'no result for this task yet');
  res.json(tr);
}));

router.get('/:id/samples', ah(async (req, res) => {
  const ev = await visibleEvaluation(req.params.id, req.user, { visibility: 1, owner: 1 });
  const q = { evaluation: ev._id };
  if (req.query.task) q.task = req.query.task;
  if (req.query.outcome === 'correct') q.score = { $gte: 1 };
  else if (req.query.outcome === 'wrong') q.score = { $lt: 1 };
  else if (req.query.outcome === 'partial') q.score = { $gt: 0, $lt: 1 };
  else if (req.query.outcome === 'unscored') q.score = null;
  if (req.query.errors === 'true') q['requestErrors.0'] = { $exists: true };
  if (req.query.meta && req.query.metaValue !== undefined) {
    const v = req.query.metaValue;
    const alts = v === '(none)' ? [null] : [v, ...(v !== '' && !Number.isNaN(Number(v)) ? [Number(v)] : []), ...(v === 'true' ? [true] : v === 'false' ? [false] : [])];
    q[`docMeta.${req.query.meta}`] = { $in: alts };
  }
  if (req.query.q) {
    const rx = { $regex: escapeRegex(req.query.q), $options: 'i' };
    q.$or = [{ prompt: rx }, { outputs: rx }, { gold: rx }];
  }
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Number(req.query.pageSize) || 20);
  const sortKey = { latency: 'latencyS', tokens: 'outputTokens', doc: 'docId', score: 'score' }[req.query.sort] || 'docId';
  const [items, total] = await Promise.all([
    Sample.find(q).sort({ [sortKey]: req.query.order === 'desc' ? -1 : 1, docId: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Sample.countDocuments(q),
  ]);
  res.json({ items, total, page, pageSize });
}));

router.get('/:id/samples/:task/:docId/full', ah(async (req, res) => {
  const ev = (await visibleEvaluation(req.params.id, req.user)).toObject();
  const rec = await readFullSample(ev, req.params.task, Number(req.params.docId));
  if (!rec) throw httpError(404, 'record not found in the job folder');
  res.json(rec);
}));

router.get('/:id/export', ah(async (req, res) => {
  const ev = (await visibleEvaluation(req.params.id, req.user)).toObject();
  const tasks = await TaskResult.find({ evaluation: ev._id }).lean();
  const rows = tasks.flatMap((t) => t.rows.map((r) => ({ job_id: ev.jobId, model: ev.modelName, suite: ev.suiteName, entry: t.entry,
    task: t.task, request_type: t.requestType, metric: r.metric, filter: r.filter, value: r.value, stderr: r.stderr,
    ci95_low: r.ci95_low, ci95_high: r.ci95_high, n_evaluated: r.n_evaluated, n_total: r.n_total, num_fewshot: r.num_fewshot,
    headline: t.primary && t.primary.metric === r.metric && t.primary.filter === r.filter })));
  const base = String(ev.jobId || ev._id).replace(/[^A-Za-z0-9._-]/g, '_');
  if (req.query.format === 'json') {
    res.setHeader('Content-Disposition', `attachment; filename="${base}.json"`);
    return res.json(rows);
  }
  const cols = Object.keys(rows[0] || { job_id: 1 });
  const esc = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
  return res.send([cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n'));
}));

export default router;
