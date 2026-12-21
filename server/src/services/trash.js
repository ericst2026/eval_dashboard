/**
 * Soft delete for everything the platform lets you delete: evaluations, models, test suites, datasets,
 * users and reference sources.
 *
 *   dependencies(kind, doc)  -> { blocking: [...], affected: [...] }
 *       blocking: what stops the delete (a running evaluation that uses the model, a suite that uses the
 *                 dataset, ...). The route answers 409 with the list.
 *       affected: what keeps working but should be known before deleting (finished evaluations of a
 *                 model keep their results; "Run again" needs the model back).
 *   moveToTrash(kind, doc, user)  sets deletedAt / deletedBy (models/softDelete.js hides the document
 *       everywhere) and, for an evaluation or a reference source, its results too.
 *   restore(kind, id, user)       clears the marks again (refused if the name is used by now).
 *   purge(kind, id)               removes it for good (administrators; the Trash page).
 *
 * A deleted item keeps its name: a new item with the same name is refused until the deleted one is
 * restored (and renamed) or deleted permanently. evalkit job folders are never removed.
 */
import { EntryResult, Evaluation, Insight, ModelProfile, Sample, Session, Suite, TaskResult, User, Dataset } from '../models/index.js';
import { WITH_DELETED } from '../models/softDelete.js';
import { isAdmin, same } from './access.js';

export const KINDS = ['evaluation', 'model', 'suite', 'dataset', 'user', 'reference'];
const REF = { category: 'reference' };
const ACTIVE = { $in: ['running', 'pending'] };
const LIST_MAX = 20;

const err = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const item = (kind, d, reason) => ({ kind, id: String(d._id), name: d.name || d.username || d.modelName, ...(d.status ? { status: d.status } : {}), ...(reason ? { reason } : {}) });

function modelFor(kind) {
  return { evaluation: Evaluation, model: ModelProfile, suite: Suite, dataset: Dataset, user: User, reference: Suite }[kind];
}

/** Load a document of a kind, deleted or not. Reference sources are addressed by their key. */
export async function load(kind, id, { deleted } = {}) {
  const M = modelFor(kind);
  if (!M) throw err(400, `unknown kind: ${kind}`);
  const filter = kind === 'reference' ? { ...REF, name: id }
    : kind === 'dataset' && !/^[a-f0-9]{24}$/.test(id) ? { name: id } : { _id: id };
  if (deleted === true) filter.deletedAt = { $ne: null };
  if (deleted === false) filter.deletedAt = null;
  let doc = null;
  try { doc = await M.findOne(filter).setOptions(WITH_DELETED); } catch { /* bad id */ }
  if (!doc) throw err(404, `${kind} not found`);
  return doc;
}

/* ------------------------------------------------------------ dependencies */
export async function dependencies(kind, doc) {
  const blocking = [];
  const affected = [];
  const evals = async (filter) => Evaluation.find(filter, { name: 1, status: 1, queued: 1, modelName: 1 }).sort({ createdAt: -1 }).lean();
  if (kind === 'model' || kind === 'suite') {
    const list = await evals({ [kind]: doc._id, origin: { $ne: 'reference' } });
    for (const e of list) {
      if (e.status === 'running' || (e.status === 'pending' && e.queued)) blocking.push(item('evaluation', e, e.status === 'running' ? 'running' : 'queued'));
    }
    const rest = list.filter((e) => !blocking.some((b) => b.id === String(e._id)));
    if (rest.length) affected.push({ kind: 'evaluation', count: rest.length, items: rest.slice(0, LIST_MAX).map((e) => item('evaluation', e)),
      note: 'their results stay; Run again, Resume and Copy need this item back' });
  } else if (kind === 'dataset') {
    if (doc.source === 'catalog') blocking.push({ kind: 'dataset', id: String(doc._id), name: doc.name, reason: 'catalog' });
    const suites = await Suite.find({ category: { $ne: 'reference' }, 'tasks.name': doc.name }, { name: 1 }).lean();
    for (const s of suites) blocking.push(item('suite', s, 'uses this dataset'));
  } else if (kind === 'evaluation') {
    // a queued evaluation leaves the queue when deleted; a running one needs force (the route stops it first)
    if (doc.status === 'running') blocking.push(item('evaluation', doc, 'running'));
    else if (doc.queued) affected.push({ kind: 'queue', count: 1, note: 'it leaves the run queue' });
    const reports = await Insight.countDocuments({ scope: 'evaluation-report', key: String(doc._id) });
    const counts = await Promise.all([TaskResult.countDocuments({ evaluation: doc._id }), Sample.countDocuments({ evaluation: doc._id })]);
    affected.push({ kind: 'results', count: counts[0], note: `task results (${counts[1]} samples) are hidden with it` });
    if (reports) affected.push({ kind: 'report', count: reports, note: 'analysis reports of this evaluation stay in the history' });
  } else if (kind === 'user') {
    const [evaluations, models, suites] = await Promise.all([
      Evaluation.countDocuments({ owner: doc._id }), ModelProfile.countDocuments({ owner: doc._id }), Suite.countDocuments({ owner: doc._id })]);
    if (evaluations + models + suites) {
      affected.push({ kind: 'owned', count: evaluations + models + suites,
        note: `${evaluations} evaluation(s), ${models} model(s), ${suites} suite(s) are transferred to the administrator who deletes the account` });
    }
    if (doc.role === 'admin' && (await User.countDocuments({ role: 'admin' })) <= 1) blocking.push(item('user', doc, 'last administrator'));
  } else if (kind === 'reference') {
    const evs = await Evaluation.find({ origin: 'reference', suiteName: doc.name }, { _id: 1 }).lean();
    const n = await EntryResult.countDocuments({ evaluation: { $in: evs.map((e) => e._id) } });
    affected.push({ kind: 'scores', count: n, note: `${evs.length} model(s) with ${n} published score(s) are hidden with it` });
  }
  return { blocking, affected };
}

/** 409 with the blocking list (the client shows it in the delete dialog). */
export function assertDeletable(deps, kind) {
  if (!deps.blocking.length) return;
  const reasons = [...new Set(deps.blocking.map((b) => b.reason))];
  const msg = {
    running: 'stop the running evaluation(s) first', queued: 'remove the queued evaluation(s) from the queue first',
    'uses this dataset': 'remove the dataset from the test suite(s) that use it first',
    catalog: 'catalog entries come from eval_project; they disappear when the project no longer has them',
    'last administrator': 'the last administrator cannot be deleted',
  };
  throw err(409, `${kind} cannot be deleted: ${reasons.map((r) => msg[r] || r).join('; ')}`, { details: deps });
}

/* ----------------------------------------------------------- move to trash */
const mark = (user, note) => ({ deletedAt: new Date(), deletedBy: user?._id || null, ...(note ? { deletedNote: note } : {}) });
const unmark = { $set: { deletedAt: null, deletedBy: null }, $unset: { deletedNote: 1 } };

// `only`: narrows the documents (moving to the Trash: those not hidden yet; restoring: those hidden with the
// evaluation), so benchmarks removed from an evaluation before (importer.excludeEntries) stay removed.
async function hideResults(evaluationIds, set, only = {}) {
  const q = { evaluation: { $in: evaluationIds }, ...only };
  await Promise.all([TaskResult.updateMany(q, set), EntryResult.updateMany(q, set), Sample.updateMany(q, set)]);
}

export async function moveToTrash(kind, doc, user, { note } = {}) {
  const m = mark(user, note);
  if (kind === 'evaluation') {
    await Evaluation.updateOne({ _id: doc._id }, { $set: { ...m, queued: false } });
    await hideResults([doc._id], { $set: { deletedAt: m.deletedAt } }, { deletedAt: null });
  } else if (kind === 'reference') {
    const evs = await Evaluation.find({ origin: 'reference', suiteName: doc.name }, { _id: 1 }).lean();
    const ids = evs.map((e) => e._id);
    await Evaluation.updateMany({ _id: { $in: ids } }, { $set: { deletedAt: m.deletedAt, deletedBy: m.deletedBy } });
    await EntryResult.updateMany({ evaluation: { $in: ids } }, { $set: { deletedAt: m.deletedAt } });
    await Suite.updateOne({ _id: doc._id }, { $set: m });
    await syncReferenceModels();
  } else if (kind === 'user') {
    // the account can no longer sign in; an external account signing in again gets a new account
    const set = { ...m };
    const unset = {};
    if (doc.externalId) { set.deletedExternalId = doc.externalId; unset.externalId = 1; }
    await User.updateOne({ _id: doc._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
    await Session.deleteMany({ user: doc._id });
  } else {
    await modelFor(kind).updateOne({ _id: doc._id }, { $set: m });
  }
}

/* ----------------------------------------------------------------- restore */
async function nameTaken(kind, doc) {
  if (kind === 'model') return ModelProfile.exists({ category: doc.category || 'own', name: doc.name, _id: { $ne: doc._id } }).setOptions(WITH_DELETED);
  if (kind === 'suite' || kind === 'reference') return Suite.exists({ category: doc.category || 'own', name: doc.name, _id: { $ne: doc._id } }).setOptions(WITH_DELETED);
  return null;
}

export async function restore(kind, id, user) {
  const doc = await load(kind, id, { deleted: true });
  if (!canRestore(kind, doc, user)) throw err(403, 'only the owner, the person who deleted it or an administrator can restore this');
  if (await nameTaken(kind, doc)) throw err(409, `another ${kind} is called "${doc.name}" by now: rename or delete that one first`);
  if (kind === 'evaluation') {
    await Evaluation.updateOne({ _id: doc._id }, unmark);
    await hideResults([doc._id], { $set: { deletedAt: null } }, { deletedAt: doc.deletedAt });
  } else if (kind === 'reference') {
    const evs = await Evaluation.find({ origin: 'reference', suiteName: doc.name }, { _id: 1 }).setOptions(WITH_DELETED).lean();
    const ids = evs.map((e) => e._id);
    await Evaluation.updateMany({ _id: { $in: ids } }, { $set: { deletedAt: null, deletedBy: null } });
    await EntryResult.updateMany({ evaluation: { $in: ids } }, { $set: { deletedAt: null } });
    await Suite.updateOne({ _id: doc._id }, unmark);
    await syncReferenceModels();
  } else if (kind === 'user') {
    const ext = doc.deletedExternalId;
    const set = { deletedAt: null, deletedBy: null };
    let note = null;
    if (ext) {
      if (await User.exists({ provider: doc.provider, externalId: ext })) note = 'the account service user has signed in again since and has a new account; this one can no longer sign in through it';
      else set.externalId = ext;
    }
    await User.updateOne({ _id: doc._id }, { $set: set, $unset: { deletedExternalId: 1, deletedNote: 1 } });
    return { ok: true, ...(note ? { note } : {}) };
  } else {
    await modelFor(kind).updateOne({ _id: doc._id }, unmark);
  }
  return { ok: true };
}

export function canRestore(kind, doc, user) {
  if (isAdmin(user)) return true;
  if (kind === 'user' || kind === 'dataset' || kind === 'reference') return false;
  return same(doc.owner, user?._id) || same(doc.deletedBy, user?._id);
}

/* ------------------------------------------------------------------- purge */
export async function purge(kind, id) {
  const doc = await load(kind, id, { deleted: true });
  if (kind === 'evaluation') {
    await Promise.all([TaskResult.deleteMany({ evaluation: doc._id }), EntryResult.deleteMany({ evaluation: doc._id }), Sample.deleteMany({ evaluation: doc._id })]);
    await Evaluation.deleteOne({ _id: doc._id });
  } else if (kind === 'reference') {
    const evs = await Evaluation.find({ origin: 'reference', suiteName: doc.name }, { _id: 1 }).setOptions(WITH_DELETED).lean();
    await EntryResult.deleteMany({ evaluation: { $in: evs.map((e) => e._id) } });
    await Evaluation.deleteMany({ _id: { $in: evs.map((e) => e._id) } });
    await Suite.deleteOne({ _id: doc._id });
    await syncReferenceModels();
  } else if (kind === 'user') {
    await Session.deleteMany({ user: doc._id });
    await User.deleteOne({ _id: doc._id });
  } else {
    // evaluations of a purged model / suite keep their modelName / suiteName and their snapshots
    await modelFor(kind).deleteOne({ _id: doc._id });
  }
  return { ok: true };
}

/* -------------------------------------------------------------------- list */
export async function listTrash(user) {
  const mine = isAdmin(user) ? {} : { $or: [{ owner: user._id }, { deletedBy: user._id }] };
  const gone = { deletedAt: { $ne: null } };
  const q = (M, filter, projection) => M.find({ ...gone, ...filter }, projection).setOptions(WITH_DELETED).sort({ deletedAt: -1 }).limit(500).lean();
  const [evaluations, models, suites, datasets, users, references] = await Promise.all([
    q(Evaluation, { origin: { $ne: 'reference' }, ...mine }, { name: 1, modelName: 1, suiteName: 1, status: 1, owner: 1, deletedAt: 1, deletedBy: 1, deletedNote: 1, jobId: 1 }),
    q(ModelProfile, { category: { $ne: 'reference' }, ...mine }, { name: 1, owner: 1, source: 1, deletedAt: 1, deletedBy: 1, deletedNote: 1 }),
    q(Suite, { category: { $ne: 'reference' }, ...mine }, { name: 1, owner: 1, source: 1, deletedAt: 1, deletedBy: 1, deletedNote: 1 }),
    isAdmin(user) ? q(Dataset, {}, { name: 1, source: 1, deletedAt: 1, deletedBy: 1, deletedNote: 1 }) : [],
    isAdmin(user) ? q(User, {}, { username: 1, displayName: 1, role: 1, source: 1, deletedAt: 1, deletedBy: 1, deletedNote: 1 }) : [],
    isAdmin(user) ? q(Suite, REF, { name: 1, 'reference.title': 1, 'reference.nScores': 1, deletedAt: 1, deletedBy: 1, deletedNote: 1 }) : [],
  ]);
  const rows = [
    ...evaluations.map((d) => ({ kind: 'evaluation', id: String(d._id), name: d.name, detail: [d.modelName, d.suiteName].filter(Boolean).join(' · '), ...d })),
    ...models.map((d) => ({ kind: 'model', id: String(d._id), name: d.name, ...d })),
    ...suites.map((d) => ({ kind: 'suite', id: String(d._id), name: d.name, ...d })),
    ...datasets.map((d) => ({ kind: 'dataset', id: d.name, name: d.name, ...d })),
    ...users.map((d) => ({ kind: 'user', id: String(d._id), name: d.username, detail: d.displayName, ...d })),
    ...references.map((d) => ({ kind: 'reference', id: d.name, name: d.name, detail: d.reference?.title, ...d })),
  ].map(({ _id, ...r }) => r).sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt));
  const who = new Map((await User.find({ _id: { $in: [...new Set(rows.map((r) => String(r.deletedBy)).filter((x) => x !== 'null' && x !== 'undefined'))] } }, { username: 1 })
    .setOptions(WITH_DELETED).lean()).map((u) => [String(u._id), u.username]));
  return rows.map((r) => ({ ...r, deletedByName: who.get(String(r.deletedBy)) || null, canRestore: canRestore(r.kind, r, user), canPurge: isAdmin(user) }));
}

/* ------------------------------------------------- reference model profiles */
/**
 * Reference model profiles follow their scores: a model no evaluation (deleted or not) uses is removed;
 * one used only by deleted sources is hidden; one used again is shown again.
 */
export async function syncReferenceModels() {
  const [active, any] = await Promise.all([
    Evaluation.distinct('modelName', { origin: 'reference' }),
    Evaluation.distinct('modelName', { origin: 'reference' }).setOptions(WITH_DELETED),
  ]);
  await ModelProfile.deleteMany({ ...REF, name: { $nin: any } });
  await ModelProfile.updateMany({ ...REF, name: { $nin: active }, deletedAt: null }, { $set: { deletedAt: new Date() } });
  await ModelProfile.updateMany({ ...REF, name: { $in: active }, deletedAt: { $ne: null } }, { $set: { deletedAt: null } });
}
