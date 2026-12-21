// Registration approval. A new account (signed up here, or signed in for the first time through the external
// account service) waits for an administrator unless approval is switched off:
//   approval 'pending'   no session: sign-in answers "waiting for approval"
//            'approved'  normal account (a missing value means approved: accounts from before approval existed)
//            'denied'    no session: sign-in answers "registration denied" (with the administrator's reason)
// The very first account is the administrator and is approved. Administrators decide on the Users page
// (PUT /api/users/:id/approval); the setting is kept in the `settings` collection (key registration).
import { Setting, User } from '../models/index.js';
import { toRoom } from '../socket.js';

const KEY = 'registration';
let cache = null;
const defaults = () => ({ requireApproval: process.env.REGISTRATION_APPROVAL !== 'false' });

export async function registrationSettings() {
  if (!cache) cache = { ...defaults(), ...((await Setting.findOne({ key: KEY }).lean())?.value || {}) };
  return cache;
}

export async function saveRegistrationSettings(patch = {}, user = null) {
  const next = { ...(await registrationSettings()) };
  if (patch.requireApproval !== undefined) {
    if (typeof patch.requireApproval !== 'boolean') throw Object.assign(new Error('requireApproval is true or false'), { status: 400 });
    next.requireApproval = patch.requireApproval;
  }
  await Setting.updateOne({ key: KEY }, { $set: { value: next, updatedBy: user?._id || null } }, { upsert: true });
  cache = next;
  return next;
}

export const approvalOf = (u) => u?.approval || 'approved';

/** Why this account may not sign in, or null. */
export function approvalBlock(u) {
  const a = approvalOf(u);
  if (a === 'pending') return { status: 403, code: 'approval_pending', message: 'your registration is waiting for an administrator\'s approval; you can sign in once it is approved' };
  if (a === 'denied') {
    return { status: 403, code: 'approval_denied',
      message: `an administrator denied this registration${u.approvalNote ? `: ${u.approvalNote}` : ''}; you cannot sign in with this account` };
  }
  return null;
}

export const pendingCount = () => User.countDocuments({ approval: 'pending' });

/** Tell the administrators' open pages (menu badge, Users page). */
export async function notifyAdmins() {
  toRoom('admins', 'users:pending', { pending: await pendingCount() });
}
