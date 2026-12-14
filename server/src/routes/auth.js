import { Router } from 'express';
import { User } from '../models/index.js';
import {
  createSession, createUser, destroySession, hashPassword, PASSWORD_MIN, publicUser, recordSignIn, requireUser,
  sessionCookie, signInBlocked, validateCredentials, verifyPassword,
} from '../services/auth.js';
import { ah, httpError } from './util.js';

const router = Router();

async function startSession(req, res, user) {
  const { token, expiresAt } = await createSession(user, req);
  res.setHeader('Set-Cookie', sessionCookie(token, expiresAt, req));
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
}

router.get('/me', (req, res) => res.json({ user: publicUser(req.user), signupOpen: true, passwordMin: PASSWORD_MIN }));

router.post('/signup', ah(async (req, res) => {
  const { username, password, displayName } = req.body || {};
  const user = await createUser({ username, password, displayName });
  await startSession(req, res, user);
  res.status(201).json({ user: publicUser(user) });
}));

router.post('/login', ah(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const keys = [`u:${username}`, `ip:${req.ip}`];
  const wait = signInBlocked(keys);
  if (wait) throw httpError(429, `too many failed sign-ins; try again in ${wait} min`);
  const user = username ? await User.findOne({ username }) : null;
  const ok = user ? await verifyPassword(password, user.passwordHash) : (await hashPassword(password), false); // same timing either way
  recordSignIn(keys, ok);
  if (!ok) throw httpError(401, 'wrong username or password');
  await startSession(req, res, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', ah(async (req, res) => {
  await destroySession(req.sessionToken);
  res.setHeader('Set-Cookie', sessionCookie('', null, req));
  res.json({ ok: true });
}));

router.post('/password', requireUser, ah(async (req, res) => {
  const { current, password } = req.body || {};
  const user = await User.findById(req.user._id);
  if (!(await verifyPassword(String(current || ''), user.passwordHash))) throw httpError(400, 'the current password is wrong');
  const errors = validateCredentials(user.username, password);
  if (errors.length) throw httpError(400, errors.join('; '));
  user.passwordHash = await hashPassword(password);
  await user.save();
  res.json({ ok: true });
}));

export default router;
