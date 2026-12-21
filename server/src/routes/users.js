// /api/users: user management (administrators only; mounted behind requireAdmin in app.js).
import { Router } from 'express';
import { Evaluation, ModelProfile, Session, Suite, User } from '../models/index.js';
import { publicUser } from '../services/auth.js';
import { disconnectUser, evaluationAccessReset } from '../socket.js';
import { ah, httpError } from './util.js';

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
  if (u.role === 'admin' && (await User.countDocuments({ role: 'admin' })) <= 1) throw httpError(409, 'the last administrator cannot be deleted');
  const to = { $set: { owner: req.user._id } };
  const [evaluations, models, suites] = await Promise.all([
    Evaluation.updateMany({ owner: u._id }, to), ModelProfile.updateMany({ owner: u._id }, to), Suite.updateMany({ owner: u._id }, to),
  ]);
  await Session.deleteMany({ user: u._id });
  await u.deleteOne();
  evaluationAccessReset(); // live updates of the transferred private evaluations now go to the new owner
  disconnectUser(u._id);
  res.json({ ok: true, transferred: { evaluations: evaluations.modifiedCount || 0, models: models.modifiedCount || 0, suites: suites.modifiedCount || 0 } });
}));

export default router;
