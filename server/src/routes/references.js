import { Router } from 'express';
import yaml from 'js-yaml';
import { evaluationFilter, visibleEvaluation } from '../services/access.js';
import { requireAdmin } from '../services/auth.js';
import {
  benchmarkField, compareWithReferences, evaluationStandings, importCsv, similarReferenceModels, importReferenceDocument, importState, parseModelName, startImport, suggestModels,
} from '../services/references.js';
import {
  deleteReferenceSource, listReferenceModels, listReferenceSources, referenceFamilies, referenceScores, referenceTable,
  setReferenceBenchmark, upsertReferenceScore,
} from '../services/referenceStore.js';
import { ah, httpError, listParam } from './util.js';
import { dossierCoverage, dossierFor } from '../services/dossiers.js';
import { freshness, referenceUpdateSettings, runReferenceUpdate, saveReferenceUpdateSettings, UPDATE_SOURCES, updateLog, updateState } from '../services/referenceUpdates.js';

const router = Router();

router.get('/sources', ah(async (_req, res) => res.json(await listReferenceSources())));

/** Model catalogue with filters; each model lists the sources it has scores in. */
router.get('/models', ah(async (req, res) => {
  const n = (v) => (v === undefined || v === '' ? undefined : Number(v));
  res.json(await listReferenceModels({ q: req.query.q, family: listParam(req.query.family), kind: req.query.kind || undefined,
    minB: n(req.query.minB), maxB: n(req.query.maxB), source: req.query.source || undefined }));
}));

/** One reference model with all its published scores (every source). */
router.get('/models/:name/similar', ah(async (req, res) => {
  const r = await similarReferenceModels(req.params.name, { limit: Math.min(30, Number(req.query.limit) || 12) });
  if (!r) throw httpError(404, 'reference model not found');
  res.json(r);
}));
/** One published benchmark of one source: ranking + your evaluations scored on it (visibility-filtered). */
router.get('/field', ah(async (req, res) => {
  if (!req.query.source || !req.query.benchmark) throw httpError(400, 'source and benchmark are required');
  const r = await benchmarkField({ source: req.query.source, benchmark: req.query.benchmark, scope: evaluationFilter(req.user) });
  if (!r) throw httpError(404, 'source not found');
  res.json(r);
}));

router.get('/models/:name', ah(async (req, res) => {
  const [model] = await listReferenceModels({ names: [req.params.name] });
  if (!model) throw httpError(404, 'reference model not found');
  const scores = await referenceScores({ models: [model.name] });
  const sources = await listReferenceSources([...new Set(scores.map((s) => s.source))]);
  // current ranking of this model on every published benchmark: rank among all models of the same source
  const all = await referenceScores({ sources: sources.map((x) => x.key) });
  const field = new Map();
  for (const s of all) {
    const k = `${s.source}|${s.benchmark}`;
    if (!field.has(k)) field.set(k, []);
    field.get(k).push(s.value);
  }
  const lowerBetter = (src, b) => /lower is better/i.test(sources.find((x) => x.key === src)?.benchmarks?.[b]?.setting || '');
  for (const s of scores) {
    const vals = field.get(`${s.source}|${s.benchmark}`) || [];
    s.rank = vals.filter((v) => (lowerBetter(s.source, s.benchmark) ? v < s.value : v > s.value)).length + 1;
    s.of = vals.length;
  }
  res.json({ model, sources, scores, dossier: dossierFor(model.name, { family: model.family }) });
}));

router.get('/dossiers', ah(async (_req, res) => res.json(dossierCoverage())));
router.get('/families', ah(async (_req, res) => res.json(await referenceFamilies())));

/** Scores of one source as a models x benchmarks table. */
router.get('/table', ah(async (req, res) => {
  const t = await referenceTable(req.query.source);
  if (!t) throw httpError(404, 'source not found');
  res.json(t);
}));

/** All scores of some models (every source). */
router.get('/scores', ah(async (req, res) => {
  const models = listParam(req.query.models);
  if (!models.length) throw httpError(400, 'models is required');
  res.json(await referenceScores({ models }));
}));

router.get('/compare', ah(async (req, res) => {
  const ids = listParam(req.query.evaluations);
  if (!ids.length) throw httpError(400, 'pick an evaluation');
  const evaluations = [];
  for (const id of ids.slice(0, 6)) evaluations.push((await visibleEvaluation(id, req.user)).toObject());
  const result = await compareWithReferences({ evaluations, models: listParam(req.query.models).slice(0, 60), sources: listParam(req.query.sources) });
  res.json({ ...result, evaluations: evaluations.map((e) => ({ _id: e._id, name: e.name, modelName: e.modelName, suiteName: e.suiteName,
    status: e.status, createdAt: e.createdAt, visibility: e.visibility || 'public' })) });
}));

/** One evaluation among all published models, per benchmark and on average (Reference -> Compare with mine). */
router.get('/standings', ah(async (req, res) => {
  if (!req.query.evaluation) throw httpError(400, 'pick an evaluation');
  const ev = (await visibleEvaluation(req.query.evaluation, req.user)).toObject();
  const r = await evaluationStandings(ev, { sources: listParam(req.query.sources) });
  res.json({ ...r, evaluation: { _id: ev._id, name: ev.name, modelName: ev.modelName, suiteName: ev.suiteName, status: ev.status,
    checkpoint: ev.checkpoint || null, createdAt: ev.createdAt } });
}));

router.get('/suggest', ah(async (req, res) => {
  const ev = (await visibleEvaluation(req.query.evaluation, req.user)).toObject();
  res.json(await suggestModels(ev, { limit: Math.min(30, Number(req.query.limit) || 8) }));
}));

/* ------------------------------------------- automatic updates (services/referenceUpdates.js) */
router.get('/updates', ah(async (_req, res) => res.json({ settings: await referenceUpdateSettings(), state: updateState,
  log: await updateLog(), sources: UPDATE_SOURCES, ...(await freshness()) })));
router.put('/updates', requireAdmin, ah(async (req, res) => res.json(await saveReferenceUpdateSettings(req.body || {}, req.user))));
router.post('/updates/run', requireAdmin, ah(async (req, res) => {
  const sources = Array.isArray(req.body?.sources) ? req.body.sources.filter((s) => UPDATE_SOURCES.includes(s)) : undefined;
  res.json(await runReferenceUpdate({ sources, trigger: 'manual', user: req.user }));
}));

/* ------------------------------------------------------------ admin */
router.get('/import', (_req, res) => res.json(importState));

router.post('/import', requireAdmin, ah(async (req, res) => {
  const kind = req.body?.kind;
  if (!['project', 'leaderboard_v2', 'leaderboard_v1', 'evalplus'].includes(kind)) throw httpError(400, 'kind is project, leaderboard_v2, leaderboard_v1 or evalplus');
  res.status(202).json(startImport(kind, { refresh: Boolean(req.body?.refresh) }));
}));

/** Upload a table: YAML / JSON in eval_project's reference format, or CSV (model, benchmark, value[, size_b, kind, setting, hf_id]). */
router.post('/upload', requireAdmin, ah(async (req, res) => {
  const { filename = 'upload', text, title, url } = req.body || {};
  if (!text) throw httpError(400, 'text (the file content) is required');
  const key = String(req.body.key || filename).replace(/\.(ya?ml|json|csv)$/i, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  if (/\.csv$/i.test(filename)) return res.json(await importCsv(text, { key, title: title || key, url }));
  let data;
  try { data = /\.json$/i.test(filename) ? JSON.parse(text) : yaml.load(text); } catch (err) { throw httpError(400, `cannot parse ${filename}: ${err.message}`); }
  return res.json(await importReferenceDocument({ ...data, title: data.title || title || key }, { key: `upload:${key}`, origin: 'upload', kind: data.kind || 'custom' }));
}));

/** Add or change single scores (a "manual" table per admin entry). */
router.post('/scores', requireAdmin, ah(async (req, res) => {
  const { source = 'manual:custom', model, benchmark, value, setting, sizeB, kind, family } = req.body || {};
  if (!model || !benchmark || !Number.isFinite(Number(value))) throw httpError(400, 'model, benchmark and a numeric value are required');
  const meta = parseModelName(model, { sizeB: Number(sizeB) || undefined, kind });
  await upsertReferenceScore({ source, sourceTitle: req.body.sourceTitle, model, meta: { ...meta, ...(family ? { family } : {}) },
    benchmark, value: Number(value), setting });
  res.json({ ok: true });
}));

/** Map a benchmark of a source to evalkit results (so "our" value can be computed). */
router.put('/sources/:key/benchmarks/:benchmark', requireAdmin, ah(async (req, res) => {
  const spec = await setReferenceBenchmark(req.params.key, req.params.benchmark, req.body || {});
  if (!spec) throw httpError(404, 'source not found');
  res.json(spec);
}));

router.delete('/sources/:key', requireAdmin, ah(async (req, res) => {
  res.json({ ok: true, trash: true, ...(await deleteReferenceSource(req.params.key, req.user)) });
}));

export default router;
