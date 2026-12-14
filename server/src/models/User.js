// Collection `users`.
import mongoose, { Schema } from './_common.js';

// Accounts. Passwords are stored as scrypt hashes (services/auth.js). The first account is admin.
const userSchema = new Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  displayName: { type: String, default: '' },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'user'], default: 'user' },
  lastLoginAt: Date,
}, { timestamps: true });

export const User = mongoose.model('User', userSchema);
export default User;
