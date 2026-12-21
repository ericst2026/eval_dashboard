import { Router } from 'express';
import {
  breakdown, breakdownFields, compare, distribution, history, leaderboard, overview, referenceComparison,
} from '../services/analysis.js';
import { evaluationFilter, modelFilter, visibleEvaluation } from '../services/access.js';
import {
  benchmarkHistory, checkpointAlert, modelProgress, progressBenchmarks, progressModels, progressOverview,
} from '../services/progress.js';
import { benchmarkReport, modelReport, runAnalysis } from '../services/aiAnalysis.js';
import { buildTrainingReport } from '../services/trainingReport.js';
import { requireAdmin, requirePermission } from '../services/auth.js';
import { complete, llmStatus, saveLlmConfig } from '../services/llm.js';
import { Insight } from '../models/index.js';
import { loadReferences } from '../services/projectConfigs.js';
import { ah, httpError, listParam } from './util.js';
import { localizeMessages, requestLang } from '../services/messages.js';

const router = Router();
// The Analyze pages (leaderboard, compare, model progress, benchmark view, trends, AI analysis) need the `analysis`
// permission; the Overview page and an evaluation's own tabs (breakdown, distribution, references) do not.
const analysis = requirePermission('analysis');

/* ------------------------------------------------- training progress */
router.get('/progress/models', analysis, ah(async (req, res) => res.json(await progressModels(evaluationFilter(req.user)))));
router.get('/progress/overview', analysis, ah(async (req, res) => res.json(await progressOverview(evaluationFilter(req.user)))));
router.get('/progress/alert/:id', analysis, ah(async (req, res) => {
  await visibleEvaluation(req.params.id, req.user);
  res.json(await checkpointAlert(req.params.id));
}));
router.get('/progress', analysis, ah(async (req, res) => {
  if (!req.query.model) throw httpError(400, 'model is required');
  const p = await modelProgress(req.query.model, { scope: evaluationFilter(req.user), suite: req.query.suite || undefined,
    withReferences: req.query.references !== 'false' });
  const lang = requestLang(req);
  p.insights = localizeMessages(p.insights, lang);
  if (p.references?.insights) p.references.insights = localizeMessages(p.references.insights, lang);
  res.json(p);
}));
router.get('/benchmarks', analysis, ah(async (req, res) => res.json(await progressBenchmarks(evaluationFilter(req.user)))));
router.get('/benchmark', analysis, ah(async (req, res) => {
  if (!req.query.entry) throw httpError(400, 'entry is required');
  const h = await benchmarkHistory(req.query.entry, { scope: evaluationFilter(req.user) });
  h.insights = localizeMessages(h.insights, requestLang(req));
  res.json(h);
}));

/* ------------------------------------------------------- AI analysis */
router.get('/llm', ah(async (req, res) => {
  const s = await llmStatus();
  res.json(req.user.role === 'admin' ? s : { enabled: s.enabled, ready: s.ready, provider: s.provider, model: s.model });
}));
router.put('/llm', requireAdmin, ah(async (req, res) => res.json(await saveLlmConfig(req.body || {}, req.user))));
router.post('/llm/test', requireAdmin, ah(async (req, res) => {
  const started = Date.now();
  const { cleanLlmConfig } = await import('../services/llm.js');
  const cfg = cleanLlmConfig({ ...(req.body || {}), enabled: true });
  const out = await complete({ system: 'You are a connection test.', prompt: 'Reply with exactly: OK' }, { ...cfg, maxTokens: Math.max(1024, Math.min(cfg.maxTokens, 2048)) });
  res.json({ ok: true, reply: out.text.slice(0, 200), model: out.model, ms: Date.now() - started });
}));

/** The factual report the LLM receives (also useful on its own: copy / download). */
router.get('/report', analysis, ah(async (req, res) => {
  const scope = req.query.scope === 'benchmark' ? 'benchmark' : 'model';
  if (!req.query.key) throw httpError(400, 'key is required');
  const data = scope === 'model'
    ? await modelProgress(req.query.key, { scope: evaluationFilter(req.user), suite: req.query.suite || undefined })
    : await benchmarkHistory(req.query.key, { scope: evaluationFilter(req.user) });
  res.type('text/markdown').send(scope === 'model' ? modelReport(data) : benchmarkReport(data));
}));

/** Earlier AI analyses of a model / benchmark (newest first). */
router.get('/ai', analysis, ah(async (req, res) => {
  const q = { scope: req.query.scope === 'benchmark' ? 'benchmark' : 'model', key: String(req.query.key || '') };
  if (req.query.suite) q.suite = req.query.suite;
  const docs = await Insight.find(q).sort({ createdAt: -1 }).limit(10).lean();
  // only analyses whose evaluations are all visible to this user
  const visible = new Set((await (await import('../models/index.js')).Evaluation.find({ $and: [evaluationFilter(req.user),
    { _id: { $in: docs.flatMap((d) => d.evaluationIds) } }] }, { _id: 1 }).lean()).map((e) => String(e._id)));
  res.json(docs.filter((d) => d.evaluationIds.every((id) => visible.has(String(id)))));
}));
router.post('/ai', analysis, ah(async (req, res) => {
  const { scope = 'model', key, suite, language = 'en' } = req.body || {};
  if (!key) throw httpError(400, 'key is required');
  res.json(await runAnalysis({ scope: scope === 'benchmark' ? 'benchmark' : 'model', key, suite: suite || undefined,
    language: ['en', 'ja'].includes(language) ? language : 'en', user: req.user, evaluationScope: evaluationFilter(req.user) }));
}));

/* ---------------------------------------- analysis report of one evaluation */
/**
 * POST {evaluation, language, teacher: bool, perTask}: internal analysis (levels per benchmark and domain,
 * weakest subjects, setup problems, what to train) and, with teacher, failure labels + narrative by the
 * analysis LLM (services/evaluationReport.js). GET ?evaluation=: earlier reports, newest first.
 */
router.post('/evaluation-report', analysis, ah(async (req, res) => {
  const { evaluation, language = 'en', teacher = false, perTask = 6 } = req.body || {};
  if (!evaluation) throw httpError(400, 'evaluation is required');
  const { Evaluation } = await import('../models/index.js');
  const ev = await Evaluation.findOne({ $and: [evaluationFilter(req.user), { _id: evaluation }] }, { _id: 1 }).lean();
  if (!ev) throw httpError(404, 'evaluation not found');
  const { buildEvaluationReport } = await import('../services/evaluationReport.js');
  res.json(await buildEvaluationReport({ evaluationId: ev._id, language: ['en', 'ja'].includes(language) ? language : 'en',
    teacher: teacher === true, perTask: Number(perTask) || 6, user: req.user }));
}));
router.get('/evaluation-report', analysis, ah(async (req, res) => {
  const { Evaluation } = await import('../models/index.js');
  const ev = await Evaluation.findOne({ $and: [evaluationFilter(req.user), { _id: String(req.query.evaluation || '') }] }, { _id: 1 }).lean();
  if (!ev) throw httpError(404, 'evaluation not found');
  res.json(await Insight.find({ scope: 'evaluation-report', key: String(ev._id) }).sort({ createdAt: -1 }).limit(20).lean());
}));
/** Reference levels per benchmark (references/standards/llm-thresholds.json). */
router.get('/standards', ah(async (_req, res) => {
  const { loadStandards } = await import('../services/evaluationReport.js');
  const s = loadStandards();
  res.json(s ? { meta: s.meta, domains: s.domains, benchmarks: s.benchmarks, sources: s.sources } : null);
}));

/* ------------------------------------------------- training report (Model progress) */
router.post('/training-report', analysis, ah(async (req, res) => {
  const { model, suite, language = 'en', useLlm = true } = req.body || {};
  if (!model) throw httpError(400, 'model is required');
  res.json(await buildTrainingReport({ model, suite: suite || undefined, language: ['en', 'ja'].includes(language) ? language : 'en',
    useLlm: useLlm !== false, user: req.user, evaluationScope: evaluationFilter(req.user) }));
}));
/** Earlier training reports of a model (newest first), only those whose evaluations are all visible. */
router.get('/training-report', analysis, ah(async (req, res) => {
  const q = { scope: 'training-report', key: String(req.query.model || '') };
  if (req.query.suite) q.suite = req.query.suite;
  const docs = await Insight.find(q).sort({ createdAt: -1 }).limit(20).lean();
  const visible = new Set((await (await import('../models/index.js')).Evaluation.find({ $and: [evaluationFilter(req.user),
    { _id: { $in: docs.flatMap((d) => d.evaluationIds) } }] }, { _id: 1 }).lean()).map((e) => String(e._id)));
  res.json(docs.filter((d) => d.evaluationIds.every((id) => visible.has(String(id)))));
}));
/** Models a vLLM / OpenAI-compatible server serves (Settings → Analysis LLM → Detect). */
router.get('/llm/models', requireAdmin, ah(async (req, res) => {
  const { listServedModels } = await import('../services/llm.js');
  res.json(await listServedModels(req.query.baseUrl, req.query.apiKeyEnv || undefined));
}));

router.get('/overview', ah(async (req, res) => res.json(await overview({ scope: evaluationFilter(req.user), modelScope: modelFilter(req.user) }))));

router.get('/leaderboard', analysis, ah(async (req, res) => {
  res.json(await leaderboard({
    suite: req.query.suite || undefined, entries: listParam(req.query.entries), models: listParam(req.query.models),
    includeIncomplete: req.query.includeIncomplete === 'true', level: req.query.level === 'task' ? 'task' : 'entry',
    entry: req.query.entry || undefined, pick: req.query.pick === 'best' ? 'best' : 'latest', scope: evaluationFilter(req.user),
  }));
}));

router.get('/compare', analysis, ah(async (req, res) => {
  res.json(await compare(listParam(req.query.ids), {
    level: req.query.level === 'task' ? 'task' : 'entry', entry: req.query.entry || undefined, paired: req.query.paired !== 'false',
    scope: evaluationFilter(req.user),
  }));
}));

router.get('/history', analysis, ah(async (req, res) => {
  res.json(await history({ model: req.query.model, suite: req.query.suite || undefined, entries: listParam(req.query.entries),
    minDrop: req.query.minDrop !== undefined ? Number(req.query.minDrop) : 1, scope: evaluationFilter(req.user) }));
}));

router.get('/breakdown/fields', ah(async (req, res) => {
  if (!req.query.evaluation || !req.query.task) throw httpError(400, 'evaluation and task are required');
  await visibleEvaluation(req.query.evaluation, req.user, { visibility: 1, owner: 1 });
  res.json(await breakdownFields(req.query.evaluation, req.query.task));
}));

router.get('/breakdown', ah(async (req, res) => {
  const { evaluation, task, field } = req.query;
  if (!evaluation || !task || !field) throw httpError(400, 'evaluation, task and field are required');
  await visibleEvaluation(evaluation, req.user, { visibility: 1, owner: 1 });
  res.json(await breakdown(evaluation, task, field));
}));

router.get('/distribution', ah(async (req, res) => {
  if (!req.query.evaluation) throw httpError(400, 'evaluation is required');
  await visibleEvaluation(req.query.evaluation, req.user, { visibility: 1, owner: 1 });
  res.json(await distribution(req.query.evaluation, req.query.task || undefined, req.query.field || 'latencyS'));
}));

router.get('/references', ah(async (_req, res) => {
  res.json((await loadReferences()).map((r) => ({ id: r.id, title: r.title, source: r.source, url: r.url, suite: r.suite,
    model_kind: r.model_kind, models: Object.keys(r.models || {}), benchmarks: Object.keys(r.benchmarks || {}) })));
}));

router.get('/reference', ah(async (req, res) => {
  if (!req.query.evaluation || !req.query.reference) throw httpError(400, 'evaluation and reference are required');
  await visibleEvaluation(req.query.evaluation, req.user, { visibility: 1, owner: 1 });
  res.json(await referenceComparison(req.query.evaluation, req.query.reference, req.query.as || undefined));
}));

export default router;
