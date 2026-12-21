import path from 'node:path';
import fs from 'node:fs/promises';
import yaml from 'js-yaml';
import { Router } from 'express';
import { config } from '../config.js';
import { Evaluation, ModelProfile } from '../models/index.js';
import { WITH_DELETED } from '../models/softDelete.js';
import {
  canEditModel, editableModel, evaluationFilter, modelFilter, ownerNames, visibleModel,
} from '../services/access.js';
import { requireAdmin, requirePermission } from '../services/auth.js';

const configure = requirePermission('configure');
import { BACKENDS, cleanModelConfig, DASHBOARD_MODEL_KEYS, DEFAULT_TOKENIZER_PATH, ENDPOINTS, MODEL_KEYS, validateModelConfig } from '../services/evalkitSchema.js';
import { importProjectModels } from '../services/projectConfigs.js';
import { dumpYaml, modelYamlFor, sameData } from '../services/yamlFiles.js';
import { evaluationAccessReset } from '../socket.js';
import { ah, httpError } from './util.js';
import { assertDeletable, dependencies, moveToTrash } from '../services/trash.js';

const router = Router();

async function projectConfig(doc) {
  if (!doc.projectFile) return null;
  try {
    return yaml.load(await fs.readFile(path.join(config.evalProject, doc.projectFile), 'utf8'));
  } catch {
    return null;
  }
}

function checked(body, name) {
  const cfg = cleanModelConfig({ ...(body.config || {}), ...(name ? { name } : {}) });
  const errors = validateModelConfig(cfg);
  if (errors.length) throw httpError(400, errors.join('; '), { details: errors });
  return cfg;
}

function visibilityOf(body, owner) {
  const v = body?.visibility === undefined ? 'public' : body.visibility;
  if (!['public', 'private'].includes(v)) throw httpError(400, 'visibility is public or private');
  if (v === 'private' && !owner) throw httpError(400, 'shared project profiles are always public; duplicate it to make a private copy');
  return v;
}

/** The model's evaluations follow its visibility (those created from it, or imported under its name). */
async function syncEvaluationVisibility(doc) {
  const r = await Evaluation.updateMany({ $or: [{ model: doc._id }, { model: null, modelName: doc.name }] },
    { $set: { visibility: doc.visibility } });
  evaluationAccessReset();
  return r.modifiedCount || 0;
}

async function decorate(models, user) {
  const names = await ownerNames(models.map((m) => m.owner));
  return models.map((m) => ({ ...m, visibility: m.visibility || 'public', ownerName: m.owner ? names.get(String(m.owner)) || null : null,
    mine: Boolean(m.owner) && String(m.owner) === String(user._id), canEdit: canEditModel(m, user) }));
}

router.get('/meta', (_req, res) => res.json({ keys: MODEL_KEYS, dashboardKeys: DASHBOARD_MODEL_KEYS, defaultTokenizerPath: DEFAULT_TOKENIZER_PATH,
  backends: BACKENDS, endpoints: ENDPOINTS }));

router.get('/', ah(async (req, res) => {
  const models = await ModelProfile.find(modelFilter(req.user)).sort({ name: 1 }).lean();
  const usage = await Evaluation.aggregate([{ $match: evaluationFilter(req.user) },
    { $group: { _id: '$modelName', n: { $sum: 1 }, last: { $max: '$createdAt' } } }]);
  const byName = new Map(usage.map((u) => [u._id, u]));
  res.json((await decorate(models, req.user)).map((m) => ({ ...m, nEvaluations: byName.get(m.name)?.n || 0,
    lastEvaluation: byName.get(m.name)?.last || null })));
}));

router.post('/preview', ah(async (req, res) => {
  const cfg = cleanModelConfig(req.body.config || {});
  const { data, tokenizer } = modelYamlFor(cfg);
  const errors = validateModelConfig(cfg);
  if (tokenizer.error) errors.push(tokenizer.error);
  res.json({ errors, yaml: dumpYaml(data), tokenizer });
}));

router.post('/import-project', requireAdmin, ah(async (req, res) => {
  res.json(await importProjectModels({ overwrite: Boolean(req.body?.overwrite) }));
}));

router.get('/:id', ah(async (req, res) => {
  const m = (await visibleModel(req.params.id, req.user)).toObject();
  const [decorated] = await decorate([m], req.user);
  const { data, tokenizer } = modelYamlFor(m.config);
  res.json({ ...decorated, yaml: dumpYaml(data), tokenizer });
}));

router.post('/', configure, ah(async (req, res) => {
  const cfg = checked(req.body);
  if (await ModelProfile.exists({ name: cfg.name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED)) throw httpError(409, `a model named "${cfg.name}" exists already (perhaps in the Trash); choose another name`);
  const doc = await ModelProfile.create({ name: cfg.name, description: cfg.description || '', config: cfg, source: 'dashboard',
    tags: req.body.tags || [], owner: req.user._id, visibility: visibilityOf(req.body, req.user._id) });
  res.status(201).json(doc);
}));

router.put('/:id', configure, ah(async (req, res) => {
  const doc = await editableModel(req.params.id, req.user);
  const cfg = checked(req.body);
  if (cfg.name !== doc.name && await ModelProfile.exists({ name: cfg.name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED)) throw httpError(409, `a model named "${cfg.name}" exists already (perhaps in the Trash)`);
  if (cfg.name !== doc.name) {
    if (doc.source === 'project') throw httpError(400, 'project profiles keep their name; duplicate the profile to rename it');
    if (await Evaluation.exists({ modelName: doc.name, status: { $in: ['running', 'pending'] } })) throw httpError(409, 'the model is used by a pending or running evaluation');
  }
  let modified = doc.modified;
  if (doc.source === 'project') {
    const original = await projectConfig(doc);
    // dashboard-only keys (tokenizer_path) are not in the project YAML: they do not make a profile "modified"
    const evalkitOnly = Object.fromEntries(Object.entries(cfg).filter(([k]) => !DASHBOARD_MODEL_KEYS.includes(k)));
    modified = !(original && sameData({ ...original, name: doc.name }, evalkitOnly));
  }
  const visibility = req.body.visibility === undefined ? doc.visibility || 'public' : visibilityOf(req.body, doc.owner);
  const visibilityChanged = visibility !== (doc.visibility || 'public');
  doc.set({ name: cfg.name, description: cfg.description || '', config: cfg, modified, tags: req.body.tags ?? doc.tags, visibility });
  doc.markModified('config');
  await doc.save();
  const evaluationsUpdated = visibilityChanged ? await syncEvaluationVisibility(doc) : 0;
  res.json({ ...doc.toObject(), evaluationsUpdated });
}));

/**
 * Copy a profile into a new dashboard profile owned by the caller.
 * Body (all optional): name (default: the first free "<name>-copy", "<name>-copy-2", …), description, visibility.
 */
router.post('/:id/duplicate', configure, ah(async (req, res) => {
  const doc = (await visibleModel(req.params.id, req.user)).toObject();
  const name = String(req.body?.name || '').trim() || await freeName(`${doc.name}-copy`);
  if (await ModelProfile.exists({ name, category: { $ne: 'reference' } }).setOptions(WITH_DELETED)) throw httpError(409, `a model named "${name}" exists already (perhaps in the Trash); choose another name`);
  const description = req.body?.description ?? doc.config?.description ?? doc.description ?? '';
  const cfg = checked({ config: { ...doc.config, description } }, name);
  const copy = await ModelProfile.create({ name, description: cfg.description || '', config: cfg, source: 'dashboard', tags: doc.tags,
    owner: req.user._id, visibility: visibilityOf(req.body, req.user._id) });
  res.status(201).json(copy);
}));

/** `base`, or `base-2`, `base-3`, … whichever no model profile uses yet. */
async function freeName(base) {
  const taken = new Set((await ModelProfile.find({ category: { $ne: 'reference' } }, { name: 1 }).setOptions(WITH_DELETED).lean()).map((m) => m.name));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

router.post('/:id/reset', configure, ah(async (req, res) => {
  const doc = await editableModel(req.params.id, req.user);
  if (doc.source !== 'project') throw httpError(400, 'only project profiles can be reset');
  const original = await projectConfig(doc);
  if (!original) throw httpError(404, `${doc.projectFile} not found in eval_project`);
  doc.set({ config: { ...original, name: doc.name }, description: original.description || '', modified: false });
  doc.markModified('config');
  await doc.save();
  res.json(doc);
}));

router.delete('/:id', configure, ah(async (req, res) => {
  const doc = await editableModel(req.params.id, req.user);
  const deps = await dependencies('model', doc);
  assertDeletable(deps, 'model');
  await moveToTrash('model', doc, req.user);
  res.json({ ok: true, trash: true, ...deps });
}));

/** Quick reachability check: GET <base_url>/models for vLLM; the model path for hf. */
router.post('/:id/check', ah(async (req, res) => {
  const doc = (await visibleModel(req.params.id, req.user)).toObject();
  const cfg = doc.config;
  if (cfg.backend === 'vllm') {
    const results = [];
    for (const url of cfg.base_urls || []) {
      const started = Date.now();
      try {
        const headers = cfg.api_key_env && process.env[cfg.api_key_env] ? { Authorization: `Bearer ${process.env[cfg.api_key_env]}` } : {};
        const r = await fetch(`${url.replace(/\/$/, '')}/models`, { headers, signal: AbortSignal.timeout(5000) });
        const body = await r.json().catch(() => ({}));
        const ids = (body.data || []).map((m) => m.id);
        results.push({ url, ok: r.ok, status: r.status, ms: Date.now() - started, models: ids,
          servesModel: ids.includes(cfg.served_model_name) });
      } catch (err) {
        results.push({ url, ok: false, error: err.name === 'TimeoutError' ? 'timeout (5 s)' : err.message, ms: Date.now() - started });
      }
    }
    return res.json({ backend: 'vllm', results });
  }
  if (cfg.backend === 'hf') {
    const p = String(cfg.model_path || '').replace('${DATA_DIR}', path.join(config.evalProject, 'data')).replace('${PROJECT_ROOT}', config.evalProject);
    const full = path.isAbsolute(p) ? p : path.join(config.evalProject, p);
    try {
      const st = await fs.stat(full);
      return res.json({ backend: 'hf', results: [{ url: full, ok: true, kind: st.isDirectory() ? 'folder' : 'file' }] });
    } catch {
      return res.json({ backend: 'hf', results: [{ url: full, ok: false, error: 'model_path not found' }] });
    }
  }
  return res.json({ backend: cfg.backend, results: [{ ok: true, url: '(no server needed)' }] });
}));

export default router;
