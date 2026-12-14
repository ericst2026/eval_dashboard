// Collection `sessions`.
import mongoose, { Schema } from './_common.js';

// Server-side sessions: the browser holds a random token in an httpOnly cookie, MongoDB its SHA-256.
const sessionSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true },
  userAgent: String,
}, { timestamps: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB removes expired sessions

export const Session = mongoose.model('Session', sessionSchema);
export default Session;
