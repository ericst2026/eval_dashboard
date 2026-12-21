/**
 * Storage of published reference scores on the existing models:
 *
 *   reference source  -> Suite        {category: 'reference', name: <source key>, reference: {title, url, notes, benchmarks, ...}}
 *                        (its entries are the published benchmarks)
 *   reference model   -> ModelProfile {category: 'reference', name, reference: {family, version, sizeB, activeB, kind, hfId}}
 *                        (not runnable: config only holds the name)
 *   published scores  -> Evaluation   {origin: 'reference', status: 'completed', modelName, suiteName: <source key>}
 *                        one per (source, model), with one EntryResult per benchmark:
 *                        headline.value = published score / 100 (same 0-1 scale as your own results)
 *
 * Everything here is invisible to the Models / Test suites / Evaluations pages and the analysis pages
 * (access.js filters `category` / `origin`); it is shown only in the Reference section.
 */
import mongoose from 'mongoose';
import { EntryResult, Evaluation, ModelProfile, Suite } from '../models/index.js';
import { dependencies, moveToTrash, syncReferenceModels } from './trash.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const toPercent = (v) => (isNum(v) ? Math.round(v * 100 * 1e6) / 1e6 : null);
const REF = { category: 'reference' };
const META_KEYS = ['hfId', 'family', 'version', 'sizeB', 'activeB', 'kind', 'released'];

/** Flatten a reference ModelProfile to {name, family, sizeB, ...}. */
const modelOut = (p) => ({ _id: p._id, name: p.name, ...(p.reference || {}) });
/** Flatten a reference Suite to the source shape {key, title, benchmarks, ...}. */
const sourceOut = (s) => ({ _id: s._id, ...(s.reference || {}), key: s.name, benchmarks: s.reference?.benchmarks || {} });

/* -------------------------------------------------------------- models */
export async function upsertReferenceModels(entries) {
  const ops = entries.map((e) => {
    const set = { category: 'reference', source: 'reference', visibility: 'public', owner: null, deletedAt: null }; // used again: shown again
    for (const k of META_KEYS) if (e[k] !== undefined && e[k] !== null) set[`reference.${k}`] = e[k];
    if (e.family || e.sizeB) set.description = [e.family, isNum(e.sizeB) ? `${e.sizeB}B` : null, e.kind].filter(Boolean).join(' · ');
    return { updateOne: { filter: { category: 'reference', name: e.name }, upsert: true,
      update: { $set: set, $setOnInsert: { name: e.name, config: { name: e.name } } } } };
  });
  for (let i = 0; i < ops.length; i += 500) await ModelProfile.bulkWrite(ops.slice(i, i + 500), { ordered: false });
}

/** Reference models with filters: q, family[], kind, minB, maxB, source; each with nScores and sources. */
export async function listReferenceModels({ q, family, kind, minB, maxB, source, names } = {}) {
  const query = { ...REF };
  if (names) query.name = { $in: names };
  if (q) {
    const rx = { $regex: String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    query.$or = [{ name: rx }, { 'reference.hfId': rx }];
  }
  if (family?.length) query['reference.family'] = { $in: family };
  if (kind) query['reference.kind'] = kind;
  if (isNum(minB) || isNum(maxB)) query['reference.sizeB'] = { ...(isNum(minB) ? { $gte: minB } : {}), ...(isNum(maxB) ? { $lte: maxB } : {}) };
  const profiles = await ModelProfile.find(query, { name: 1, reference: 1 }).lean();
  const per = await Evaluation.aggregate([
    { $match: { origin: 'reference', modelName: { $in: profiles.map((p) => p.name) } } },
    { $group: { _id: '$modelName', n: { $sum: '$summary.entries' }, sources: { $addToSet: '$suiteName' } } },
  ]);
  const byName = new Map(per.map((p) => [p._id, p]));
  return profiles.map((p) => ({ ...modelOut(p), nScores: byName.get(p.name)?.n || 0, sources: byName.get(p.name)?.sources || [] }))
    .filter((m) => m.nScores && (!source || m.sources.includes(source)))
    .sort((a, b) => String(a.family).localeCompare(String(b.family)) || (a.sizeB || 0) - (b.sizeB || 0) || a.name.localeCompare(b.name));
}

export async function referenceFamilies() {
  const f = await ModelProfile.aggregate([{ $match: REF }, { $group: { _id: '$reference.family', n: { $sum: 1 } } }, { $sort: { _id: 1 } }]);
  return f.filter((x) => x._id).map((x) => ({ value: x._id, count: x.n }));
}

/* ------------------------------------------------------------- sources */
export async function listReferenceSources(keys) {
  const q = { ...REF, ...(keys?.length ? { name: { $in: keys } } : {}) };
  return (await Suite.find(q, { name: 1, reference: 1 }).lean()).map(sourceOut)
    .sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || String(a.title).localeCompare(String(b.title)));
}

export async function getReferenceSource(key) {
  const s = await Suite.findOne({ ...REF, name: key }, { name: 1, reference: 1 }).lean();
  return s ? sourceOut(s) : null;
}

export async function hasReferenceSource(filter = {}) {
  const q = { ...REF };
  for (const [k, v] of Object.entries(filter)) q[`reference.${k}`] = v;
  return Boolean(await Suite.exists(q));
}

async function saveSourceSuite(source, extra = {}) {
  if (await Suite.exists({ ...REF, name: source.key, deletedAt: { $ne: null } })) {
    throw Object.assign(new Error(`the source "${source.key}" is in the Trash: restore it, or delete it permanently before importing it again`), { status: 409 });
  }
  const benchmarks = source.benchmarks || {};
  const ordered = Object.entries(benchmarks).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0)).map(([name]) => ({ name }));
  const { key, ...rest } = source;
  return Suite.findOneAndUpdate({ ...REF, name: key },
    { $set: { category: 'reference', source: 'reference', owner: null, priority: 9, exclude: [], defaults: {},
      description: source.title || key, tasks: ordered, reference: { ...rest, key, ...extra } } },
    { upsert: true, new: true, setDefaultsOnInsert: true, lean: true });
}

async function sourceEvaluations(key) {
  return Evaluation.find({ origin: 'reference', suiteName: key }, { _id: 1, modelName: 1 }).lean();
}

/**
 * Replace a whole source: its suite, its reference models and all its scores.
 * scores: [{model, benchmark, value (0-100), note?}]
 */
export async function writeReferenceSource(source, models, scores) {
  const now = new Date();
  const suite = await saveSourceSuite(source, { nModels: new Set(scores.map((s) => s.model)).size, nScores: scores.length, importedAt: now });
  await upsertReferenceModels(models);
  const old = await sourceEvaluations(source.key);
  await EntryResult.deleteMany({ evaluation: { $in: old.map((o) => o._id) } });
  await Evaluation.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  const byModel = new Map();
  for (const s of scores) (byModel.get(s.model) || byModel.set(s.model, []).get(s.model)).push(s);
  const profiles = new Map((await ModelProfile.find({ ...REF, name: { $in: [...byModel.keys()] } }, { _id: 1, name: 1 }).lean())
    .map((p) => [p.name, p._id]));
  const evDocs = [];
  const entryDocs = [];
  for (const [model, list] of byModel) {
    const _id = new mongoose.Types.ObjectId();
    const mean = list.reduce((s, x) => s + x.value, 0) / list.length / 100;
    evDocs.push({ _id, name: `${model} · ${source.title || source.key}`, model: profiles.get(model) || null, suite: suite._id,
      modelName: model, suiteName: source.key, status: 'completed', origin: 'reference', visibility: 'public', owner: null,
      options: {}, createdAt: now, finishedAt: now, summary: { entries: list.length, meanScore: mean }, progress: { nTasks: 0, nDone: 0 } });
    for (const s of list) {
      entryDocs.push({ evaluation: _id, modelName: model, suiteName: source.key, entry: s.benchmark, requestTypes: [], nSubtasks: 0, nDone: 0,
        complete: true, finishedAt: now, metrics: [],
        headline: { metric: 'published', filter: null, value: s.value / 100, higher_is_better: true, ...(s.note ? { note: s.note } : {}) } });
    }
  }
  for (let i = 0; i < evDocs.length; i += 500) await Evaluation.insertMany(evDocs.slice(i, i + 500), { ordered: false });
  for (let i = 0; i < entryDocs.length; i += 1000) await EntryResult.insertMany(entryDocs.slice(i, i + 1000), { ordered: false });
  await removeOrphanReferenceModels();
  return { source: source.key, models: byModel.size, scores: scores.length };
}

/** Published scores as [{source, model, benchmark, value (0-100)}]. */
export async function referenceScores({ sources, models } = {}) {
  const q = { origin: 'reference' };
  if (sources?.length) q.suiteName = { $in: sources };
  if (models?.length) q.modelName = { $in: models };
  const evs = await Evaluation.find(q, { _id: 1, modelName: 1, suiteName: 1 }).lean();
  const byId = new Map(evs.map((e) => [String(e._id), e]));
  const entries = await EntryResult.find({ evaluation: { $in: evs.map((e) => e._id) } }, { evaluation: 1, entry: 1, 'headline.value': 1, 'headline.note': 1 }).lean();
  return entries.map((e) => {
    const ev = byId.get(String(e.evaluation));
    return { source: ev.suiteName, model: ev.modelName, benchmark: e.entry, value: toPercent(e.headline?.value), ...(e.headline?.note ? { note: e.headline.note } : {}) };
  }).filter((s) => isNum(s.value));
}

/** One source as a models x benchmarks table. */
export async function referenceTable(key) {
  const source = await getReferenceSource(key);
  if (!source) return null;
  const scores = await referenceScores({ sources: [key] });
  const names = [...new Set(scores.map((s) => s.model))];
  const models = await ModelProfile.find({ ...REF, name: { $in: names } }, { name: 1, reference: 1 }).lean();
  const byModel = new Map(models.map((m) => [m.name, { ...modelOut(m), scores: {} }]));
  for (const s of scores) (byModel.get(s.model) || byModel.set(s.model, { name: s.model, scores: {} }).get(s.model)).scores[s.benchmark] = s.value;
  return { source, rows: [...byModel.values()] };
}

/** Add or change one published score (manual entry). */
export async function upsertReferenceScore({ source, sourceTitle, model, meta = {}, benchmark, value, setting }) {
  let src = await getReferenceSource(source);
  const benchmarks = { ...(src?.benchmarks || {}) };
  benchmarks[benchmark] = { ...(benchmarks[benchmark] || { label: benchmark, order: Object.keys(benchmarks).length }), ...(setting ? { setting } : {}) };
  src = { ...(src || { key: source, title: sourceTitle || 'Manually entered scores', kind: 'custom', origin: 'manual' }), benchmarks };
  delete src._id;
  const suite = await saveSourceSuite(src);
  await upsertReferenceModels([{ name: model, ...meta }]);
  const profile = await ModelProfile.findOne({ ...REF, name: model }, { _id: 1 }).lean();
  let ev = await Evaluation.findOne({ origin: 'reference', suiteName: source, modelName: model });
  if (!ev) {
    ev = await Evaluation.create({ name: `${model} · ${src.title}`, model: profile?._id, suite: suite._id, modelName: model, suiteName: source,
      status: 'completed', origin: 'reference', visibility: 'public', owner: null, finishedAt: new Date(), summary: { entries: 0 } });
  }
  await EntryResult.updateOne({ evaluation: ev._id, entry: benchmark },
    { $set: { modelName: model, suiteName: source, complete: true, finishedAt: new Date(), metrics: [],
      headline: { metric: 'published', filter: null, value: Number(value) / 100, higher_is_better: true } } }, { upsert: true });
  const n = await EntryResult.countDocuments({ evaluation: ev._id });
  await Evaluation.updateOne({ _id: ev._id }, { $set: { 'summary.entries': n } });
  await refreshSourceCounts(source);
}

async function refreshSourceCounts(key) {
  const evs = await sourceEvaluations(key);
  const nScores = await EntryResult.countDocuments({ evaluation: { $in: evs.map((e) => e._id) } });
  await Suite.updateOne({ ...REF, name: key }, { $set: { 'reference.nModels': evs.length, 'reference.nScores': nScores } });
}

/** Change how a benchmark of a source is labelled or computed from evalkit results. */
export async function setReferenceBenchmark(key, benchmark, patch) {
  const src = await getReferenceSource(key);
  if (!src) return null;
  const spec = { ...(src.benchmarks[benchmark] || { label: benchmark, order: Object.keys(src.benchmarks).length }) };
  for (const k of ['label', 'setting', 'note', 'evalkit']) if (patch[k] !== undefined) spec[k] = patch[k];
  const { _id, ...rest } = src;
  await saveSourceSuite({ ...rest, benchmarks: { ...src.benchmarks, [benchmark]: spec } });
  return spec;
}

/** Move a source with its scores to the Trash (services/trash.js); restore or purge it there. */
export async function deleteReferenceSource(key, user) {
  const suite = await Suite.findOne({ ...REF, name: key });
  if (!suite) throw Object.assign(new Error('source not found'), { status: 404 });
  const deps = await dependencies('reference', suite);
  await moveToTrash('reference', suite, user);
  return deps;
}

const removeOrphanReferenceModels = syncReferenceModels;

/* ----------------------------------------------------------- migration */
/**
 * One-time move of the former referencesources / referencemodels / referencescores collections into
 * the structures above; the old collections are dropped afterwards.
 */
export async function migrateLegacyReferences(log = console) {
  const db = mongoose.connection.db;
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  if (!names.has('referencesources') && !names.has('referencescores') && !names.has('referencemodels')) return null;
  const sources = names.has('referencesources') ? await db.collection('referencesources').find({}).toArray() : [];
  const models = new Map((names.has('referencemodels') ? await db.collection('referencemodels').find({}).toArray() : []).map((m) => [m.name, m]));
  const scores = names.has('referencescores') ? await db.collection('referencescores').find({}).toArray() : [];
  const report = [];
  for (const s of sources) {
    const list = scores.filter((x) => x.source === s.key).map((x) => ({ model: x.model, benchmark: x.benchmark, value: x.value, note: x.note }));
    const used = [...new Set(list.map((x) => x.model))].map((n) => {
      const m = models.get(n) || { name: n };
      return Object.fromEntries([['name', n], ...META_KEYS.map((k) => [k, m[k]])].filter(([, v]) => v !== undefined && v !== null));
    });
    const { _id, __v, createdAt, updatedAt, nModels, nScores, ...source } = s;
    report.push(await writeReferenceSource(source, used, list));
  }
  const moved = report.reduce((n, r) => n + r.scores, 0);
  if (moved !== scores.filter((x) => sources.some((s) => s.key === x.source)).length) {
    throw new Error(`reference migration: moved ${moved} of ${scores.length} scores; old collections kept`);
  }
  for (const c of ['referencesources', 'referencemodels', 'referencescores']) if (names.has(c)) await db.collection(c).drop();
  log.info?.(`references: moved ${sources.length} sources, ${models.size} models, ${moved} scores into suites / model profiles / evaluations; old collections dropped`);
  return report;
}
