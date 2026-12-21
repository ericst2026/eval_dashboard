// /api/trash: deleted items (soft delete, services/trash.js).
//   GET    /                          items in the Trash: all for administrators, otherwise those you own or deleted
//   GET    /dependencies/:kind/:id     what a delete would block on / affect (the delete dialogs ask first)
//   POST   /:kind/:id/restore         owner, the person who deleted it, or an administrator
//   DELETE /:kind/:id                 remove for good (administrators)
// kind: evaluation | model | suite | dataset | user | reference (datasets and reference sources by name).
import { Router } from 'express';
import { canEditSuite, editableModel, isAdmin, managedEvaluation, PERMISSION_DENIED } from '../services/access.js';
import { requireAdmin } from '../services/auth.js';
import { dependencies, KINDS, listTrash, load, purge, restore } from '../services/trash.js';
import { evaluationAccessReset } from '../socket.js';
import { ah, httpError } from './util.js';

const router = Router();
const kindOf = (k) => { if (!KINDS.includes(k)) throw httpError(400, `kind must be one of ${KINDS.join(', ')}`); return k; };

/** The item, if the user may delete it (the same rules as the delete routes). */
async function deletable(kind, id, user) {
  if (kind === 'evaluation') return managedEvaluation(id, user);
  if (kind === 'model') return editableModel(id, user);
  if (kind === 'suite') {
    const s = await load('suite', id, { deleted: false });
    if (!canEditSuite(s, user)) throw httpError(403, PERMISSION_DENIED.configure);
    return s;
  }
  if (!isAdmin(user)) throw httpError(403, 'administrators only');
  return load(kind, id, { deleted: false });
}

router.get('/', ah(async (req, res) => res.json(await listTrash(req.user))));

router.get('/dependencies/:kind/:id', ah(async (req, res) => {
  const kind = kindOf(req.params.kind);
  res.json(await dependencies(kind, await deletable(kind, req.params.id, req.user)));
}));

router.post('/:kind/:id/restore', ah(async (req, res) => {
  const out = await restore(kindOf(req.params.kind), req.params.id, req.user);
  evaluationAccessReset();
  res.json(out);
}));

router.delete('/:kind/:id', requireAdmin, ah(async (req, res) => {
  res.json(await purge(kindOf(req.params.kind), req.params.id));
}));

export default router;
