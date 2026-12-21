/**
 * Who may see and change what.
 *
 * Models
 *   public  (default): every signed-in user can see it, evaluate it and see its evaluations.
 *   private: only its owner can see it, evaluate it and see its evaluations.
 *   Creating / editing / copying / deleting: administrators and users with the `configure` permission (a private
 *   model only by its owner). Deleting moves it to the Trash (services/trash.js).
 * Evaluations copy their model's visibility.
 *   Seeing results: public -> everyone; private -> only the evaluation's owner.
 *   Start / stop / resume / run again: the owner; admins and users with `operate` also for public evaluations.
 *   Rename / delete / exclude results: the owner; admins also for public evaluations.
 * Suites are shared: everyone can see and use them.
 * Datasets, the System page and the Users page: administrators.
 *
 * Permissions of a regular user (administrators have all of them; set on the Users page, User.permissions):
 *   run       create, copy, start, resume and run again evaluations (own ones; others' with `operate` too)   default on
 *   operate   start, stop, force stop, resume, run again and unqueue other users' public evaluations         default off
 *   analysis  the Analyze pages: leaderboard, compare, model progress, benchmark view, trends, AI analysis  default on
 *   configure create, edit, copy and delete model profiles and test suites                                default off
 */
import { Evaluation, ModelProfile, User } from '../models/index.js';

export const same = (a, b) => a != null && b != null && String(a) === String(b);
export const isAdmin = (user) => user?.role === 'admin';

/* ----------------------------------------------------------- permissions */
export const PERMISSIONS = ['run', 'operate', 'analysis', 'configure'];
export const DEFAULT_PERMISSIONS = Object.freeze({ run: true, operate: false, analysis: true, configure: false });
/** Effective permissions: all for administrators; stored values (or the defaults) for others. */
export function permissionsOf(user) {
  if (!user) return Object.fromEntries(PERMISSIONS.map((p) => [p, false]));
  if (isAdmin(user)) return Object.fromEntries(PERMISSIONS.map((p) => [p, true]));
  const own = user.permissions || {};
  return Object.fromEntries(PERMISSIONS.map((p) => [p, typeof own[p] === 'boolean' ? own[p] : DEFAULT_PERMISSIONS[p]]));
}
export const can = (user, permission) => permissionsOf(user)[permission] === true;
export const PERMISSION_DENIED = {
  run: 'you do not have permission to run evaluations; ask an administrator',
  operate: "you do not have permission to start or stop other users' evaluations; ask an administrator",
  analysis: 'you do not have permission to use the analysis pages; ask an administrator',
  configure: 'you do not have permission to change model profiles and test suites; ask an administrator',
};

/* ---------------------------------------------------------------- models */
/** Own (runnable) model profiles the user may see; reference models live in the Reference section. */
export function modelFilter(user) {
  return { $and: [{ category: { $ne: 'reference' } }, { $or: [{ visibility: { $ne: 'private' } }, { owner: user._id }] }] };
}
export const canSeeModel = (m, user) => Boolean(m) && (m.visibility !== 'private' || same(m.owner, user?._id));
export const canEditModel = (m, user) => can(user, 'configure') && canSeeModel(m, user);

/* ----------------------------------------------------------- evaluations */
/** Evaluations the user may see, without published reference scores (origin 'reference'). */
export function evaluationFilter(user) {
  return { $and: [{ origin: { $ne: 'reference' } }, { $or: [{ visibility: { $ne: 'private' } }, { owner: user._id }] }] };
}
export const canSeeEvaluation = (ev, user) => Boolean(ev) && (ev.visibility !== 'private' || same(ev.owner, user?._id));
export const canManageEvaluation = (ev, user) => Boolean(ev)
  && (same(ev.owner, user?._id) || (isAdmin(user) && ev.visibility !== 'private'));
/** Start / stop / resume / run again / unqueue: managers, plus users with `operate` for public evaluations. */
export const canOperateEvaluation = (ev, user) => canManageEvaluation(ev, user)
  || (Boolean(ev) && ev.visibility !== 'private' && can(user, 'operate'));

/* ---------------------------------------------------------------- suites */
export const canEditSuite = (s, user) => Boolean(s) && can(user, 'configure');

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

/** An evaluation the user may start / stop (see canOperateEvaluation). */
export async function operatedEvaluation(id, user) {
  const ev = await visibleEvaluation(id, user);
  if (!canOperateEvaluation(ev, user)) {
    throw forbidden(can(user, 'operate') ? 'only the owner of this evaluation can do this' : PERMISSION_DENIED.operate);
  }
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
  if (!canEditModel(m, user)) throw forbidden(PERMISSION_DENIED.configure);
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
