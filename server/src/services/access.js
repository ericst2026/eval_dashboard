/**
 * Who may see and change what.
 *
 * Models
 *   public  (default): every signed-in user can see it, evaluate it and see its evaluations.
 *   private: only its owner can see it, evaluate it and see its evaluations.
 *   Editing / deleting: the owner; shared profiles (no owner, imported from eval_project): admins.
 * Evaluations copy their model's visibility.
 *   Seeing results: public -> everyone; private -> only the evaluation's owner.
 *   Start / stop / resume / rename / delete: the owner; admins also for public evaluations.
 * Suites are shared: everyone can see and use them; the owner (or an admin) edits them.
 */
import { Evaluation, ModelProfile, User } from '../models/index.js';

const same = (a, b) => a != null && b != null && String(a) === String(b);
export const isAdmin = (user) => user?.role === 'admin';

/* ---------------------------------------------------------------- models */
/** Own (runnable) model profiles the user may see; reference models live in the Reference section. */
export function modelFilter(user) {
  return { $and: [{ category: { $ne: 'reference' } }, { $or: [{ visibility: { $ne: 'private' } }, { owner: user._id }] }] };
}
export const canSeeModel = (m, user) => Boolean(m) && (m.visibility !== 'private' || same(m.owner, user?._id));
export const canEditModel = (m, user) => Boolean(m) && (m.owner ? same(m.owner, user?._id) : isAdmin(user));

/* ----------------------------------------------------------- evaluations */
/** Evaluations the user may see, without published reference scores (origin 'reference'). */
export function evaluationFilter(user) {
  return { $and: [{ origin: { $ne: 'reference' } }, { $or: [{ visibility: { $ne: 'private' } }, { owner: user._id }] }] };
}
export const canSeeEvaluation = (ev, user) => Boolean(ev) && (ev.visibility !== 'private' || same(ev.owner, user?._id));
export const canManageEvaluation = (ev, user) => Boolean(ev)
  && (same(ev.owner, user?._id) || (isAdmin(user) && ev.visibility !== 'private'));

/* ---------------------------------------------------------------- suites */
export const canEditSuite = (s, user) => Boolean(s) && (s.owner ? same(s.owner, user?._id) || isAdmin(user) : isAdmin(user));

/* --------------------------------------------------------------- helpers */
const notFound = (what) => Object.assign(new Error(`${what} not found`), { status: 404 });
const forbidden = (msg) => Object.assign(new Error(msg), { status: 403 });

/** Load an evaluation the user may see (404 otherwise: private ones are not revealed). */
export async function visibleEvaluation(id, user, projection) {
  let ev = null;
  try { ev = await Evaluation.findById(id, projection); } catch { /* bad id */ }
  if (!ev || !canSeeEvaluation(ev, user)) throw notFound('evaluation');
  return ev;
}

export async function managedEvaluation(id, user) {
  const ev = await visibleEvaluation(id, user);
  if (!canManageEvaluation(ev, user)) throw forbidden('only the owner of this evaluation can do this');
  return ev;
}

export async function visibleModel(id, user) {
  let m = null;
  try { m = await ModelProfile.findById(id); } catch { /* bad id */ }
  if (!m || !canSeeModel(m, user)) throw notFound('model');
  return m;
}

export async function editableModel(id, user) {
  const m = await visibleModel(id, user);
  if (!canEditModel(m, user)) {
    throw forbidden(m.owner ? 'only the owner of this model can change it' : 'shared project models can only be changed by an administrator');
  }
  return m;
}

/** Ids of the evaluations the user may see, as a Mongo filter fragment for result collections. */
export async function visibleEvaluationIds(user, extra = {}) {
  return (await Evaluation.find({ ...extra, ...evaluationFilter(user) }, { _id: 1 }).lean()).map((e) => e._id);
}

/** Display names for owner ids. */
export async function ownerNames(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const users = await User.find({ _id: { $in: unique } }, { username: 1, displayName: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u.displayName || u.username]));
}
