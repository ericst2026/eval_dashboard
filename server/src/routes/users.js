// /api/users: user management (administrators only; mounted behind requireAdmin in app.js).
import { Router } from 'express';
import { Evaluation, ModelProfile, Session, Suite, User } from '../models/index.js';
import { PERMISSIONS } from '../services/access.js';
import { publicUser } from '../services/auth.js';
import { disconnectUser, evaluationAccessReset, toRoom } from '../socket.js';
import { ah, httpError } from './util.js';
import { assertDeletable, dependencies, moveToTrash } from '../services/trash.js';

const router = Router();

async function loadUser(id) {
  let u = null;
  try { u = await User.findById(id); } catch { /* bad id */ }
  if (!u) throw httpError(404, 'user not found');
  return u;
}

const countBy = async (Model, field, match = {}) => new Map((await Model.aggregate([{ $match: { [field]: { $ne: null }, ...match } },
  { $group: { _id: `$${field}`, n: { $sum: 1 } } }])).map((r) => [String(r._id), r.n]));

router.get('/', ah(async (req, res) => {
  const users = await User.find({}).sort({ createdAt: 1 }).lean();
  const [evals, models, suites, sessions] = await Promise.all([
    countBy(Evaluation, 'owner', { origin: { $ne: 'reference' } }),
    countBy(ModelProfile, 'owner', { category: { $ne: 'reference' } }),
    countBy(Suite, 'owner', { category: { $ne: 'reference' } }),
    countBy(Session, 'user', { expiresAt: { $gt: new Date() } }),
  ]);
  res.json(users.map((u) => {
    const id = String(u._id);
    return { ...publicUser(u), provider: u.provider || null, self: id === String(req.user._id),
      nEvaluations: evals.get(id) || 0, nModels: models.get(id) || 0, nSuites: suites.get(id) || 0, nSessions: sessions.get(id) || 0 };
  }));
}));

/** Grant or revoke administrator rights. Not for your own account; at least one administrator always remains. */
router.put('/:id/role', ah(async (req, res) => {
  const role = req.body?.role;
  if (!['admin', 'user'].includes(role)) throw httpError(400, 'role is admin or user');
  const u = await loadUser(req.params.id);
  if (String(u._id) === String(req.user._id)) throw httpError(400, 'you cannot change your own role');
  if (u.role === 'admin' && role === 'user' && (await User.countDocuments({ role: 'admin' })) <= 1) {
    throw httpError(409, 'the last administrator cannot lose administrator rights');
  }
  u.role = role;
  await u.save();
  toRoom(`user:${u._id}`, 'auth:changed', publicUser(u)); // the user's open pages update their menus and buttons
  res.json(publicUser(u));
}));

/**
 * Grant or revoke permissions of a regular user (services/access.js): body {run?, operate?, analysis?, configure?},
 * booleans; keys left out keep their value. Administrators have every permission; theirs cannot be changed.
 * Takes effect with the user's next request; their open pages are told at once.
 */
router.put('/:id/permissions', ah(async (req, res) => {
  const body = req.body || {};
  const keys = Object.keys(body);
  const unknown = keys.filter((k) => !PERMISSIONS.includes(k));
  if (unknown.length) throw httpError(400, `unknown permission: ${unknown.join(', ')} (known: ${PERMISSIONS.join(', ')})`);
  if (keys.some((k) => typeof body[k] !== 'boolean')) throw httpError(400, 'permissions are true or false');
  const u = await loadUser(req.params.id);
  if (u.role === 'admin') throw httpError(409, 'administrators have every permission; make the account a regular user first');
  for (const k of keys) u.set(`permissions.${k}`, body[k]);
  await u.save();
  toRoom(`user:${u._id}`, 'auth:changed', publicUser(u));
  res.json(publicUser(u));
}));

/**
 * Delete an account. Its sessions end at once. Its evaluations, models and suites are transferred to the
 * administrator who deletes it (private evaluations would otherwise be visible to nobody).
 * An external account can sign in again through the account service; that creates a new, regular account.
 */
router.delete('/:id', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  if (String(u._id) === String(req.user._id)) throw httpError(400, 'you cannot delete your own account');
  assertDeletable(await dependencies('user', u), 'user');
  const to = { $set: { owner: req.user._id } };
  const [evaluations, models, suites] = await Promise.all([
    Evaluation.updateMany({ owner: u._id }, to), ModelProfile.updateMany({ owner: u._id }, to), Suite.updateMany({ owner: u._id }, to),
  ]);
  await moveToTrash('user', u, req.user, { note: `owned items transferred to ${req.user.username}` });
  evaluationAccessReset(); // live updates of the transferred private evaluations now go to the new owner
  disconnectUser(u._id);
  res.json({ ok: true, transferred: { evaluations: evaluations.modifiedCount || 0, models: models.modifiedCount || 0, suites: suites.modifiedCount || 0 } });
}));

export default router;
