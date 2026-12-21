// Collection `users`.
import mongoose, { Schema } from './_common.js';
import { softDelete } from './softDelete.js';

// Accounts. The first account is admin.
//   local:    username + password, stored as a scrypt hash (services/auth.js).
//   external: signed in through the external account service (OpenID Connect, services/oidc.js); no password here.
//             (provider, externalId) = the service's issuer and its stable user id (`sub`).
const userSchema = new Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  displayName: { type: String, default: '' },
  email: { type: String, default: '' },
  source: { type: String, enum: ['local', 'external'], default: 'local' },
  provider: { type: String, default: null },
  externalId: { type: String, default: null },
  deletedExternalId: { type: String, default: undefined }, // moved here while the account is in the Trash (services/trash.js)
  passwordHash: { type: String, default: '' },
  role: { type: String, enum: ['admin', 'user'], default: 'user' },
  // What a regular user may do (administrators may do everything); see services/access.js. Missing = the default.
  permissions: {
    run: { type: Boolean, default: undefined },
    operate: { type: Boolean, default: undefined },
    analysis: { type: Boolean, default: undefined },
    configure: { type: Boolean, default: undefined },
  },
  lastLoginAt: Date,
  // registration approval (services/registration.js): pending | approved | denied; missing = approved
  approval: { type: String, enum: ['pending', 'approved', 'denied'], default: undefined, index: true },
  approvalBy: { type: Schema.Types.ObjectId, ref: 'User', default: undefined },
  approvalAt: Date,
  approvalNote: { type: String, default: undefined }, // the administrator's reason (shown to a denied user)
}, { timestamps: true });
userSchema.index({ provider: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } });

userSchema.plugin(softDelete); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const User = mongoose.model('User', userSchema);
export default User;
