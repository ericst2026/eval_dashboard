import { Router } from 'express';
import { User } from '../models/index.js';
import {
  createSession, createUser, destroySession, externalUser, hashPassword, parseCookies, PASSWORD_MIN, publicUser, recordSignIn,
  requireUser, sessionCookie, signInBlocked, validateCredentials, verifyPassword,
} from '../services/auth.js';
import { endSessionUrl, finish, publicOidcInfo, startUrl, STATE_COOKIE } from '../services/oidc.js';
import { ah, httpError } from './util.js';
import { approvalBlock, pendingCount, registrationSettings } from '../services/registration.js';

const router = Router();

async function startSession(req, res, user) {
  const { token, expiresAt } = await createSession(user, req);
  res.setHeader('Set-Cookie', sessionCookie(token, expiresAt, req));
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
}

router.get('/me', ah(async (req, res) => res.json({ user: publicUser(req.user), signupOpen: true, passwordMin: PASSWORD_MIN,
  external: publicOidcInfo(req), requireApproval: (await registrationSettings()).requireApproval,
  // administrators: registration requests waiting for a decision (menu badge)
  ...(req.user?.role === 'admin' ? { pendingApprovals: await pendingCount() } : {}) })));

/* ------------------------------------------- external account service (OpenID Connect) */
function stateCookie(req, value) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return [`${STATE_COOKIE}=${value || ''}`, 'Path=/api/auth/oidc', 'HttpOnly', 'SameSite=Lax', `Max-Age=${value ? 600 : 0}`,
    ...(secure ? ['Secure'] : [])].join('; ');
}
const toLogin = (res, message) => res.redirect(`/login?error=${encodeURIComponent(message)}`);

router.get('/oidc/start', async (req, res) => {
  try {
    const { url, state } = await startUrl(req, { next: req.query.next, signup: req.query.signup === '1' });
    res.setHeader('Set-Cookie', stateCookie(req, state));
    res.redirect(url);
  } catch (err) {
    toLogin(res, `external sign-in failed: ${err.message}`);
  }
});

router.get('/oidc/callback', async (req, res) => {
  const cookieState = parseCookies(req.headers.cookie)[STATE_COOKIE];
  res.setHeader('Set-Cookie', stateCookie(req, ''));
  if (req.query.error) return toLogin(res, `external sign-in: ${req.query.error_description || req.query.error}`);
  try {
    const { identity, next } = await finish(req, { code: String(req.query.code || ''), state: String(req.query.state || ''), cookieState });
    const user = await externalUser(identity);
    const blocked = approvalBlock(user);
    if (blocked) return res.redirect(`/login?${blocked.code === 'approval_pending' ? 'notice' : 'error'}=${encodeURIComponent(blocked.message)}`);
    const { token, expiresAt } = await createSession(user, req);
    res.append('Set-Cookie', sessionCookie(token, expiresAt, req));
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    return res.redirect(next);
  } catch (err) {
    return toLogin(res, `external sign-in failed: ${err.message}`);
  }
});

router.post('/signup', ah(async (req, res) => {
  const { username, password, displayName } = req.body || {};
  const user = await createUser({ username, password, displayName });
  const blocked = approvalBlock(user);
  if (blocked) return res.status(202).json({ pending: true, message: 'account created: an administrator has to approve it before you can sign in' });
  await startSession(req, res, user);
  return res.status(201).json({ user: publicUser(user) });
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
  const blocked = approvalBlock(user);
  if (blocked) throw httpError(blocked.status, blocked.message, { code: blocked.code });
  await startSession(req, res, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', ah(async (req, res) => {
  await destroySession(req.sessionToken);
  res.setHeader('Set-Cookie', sessionCookie('', null, req));
  // external accounts: also end the session at the account service, or the next "Sign in with" skips its sign-in page
  res.json({ ok: true, logoutUrl: req.user?.source === 'external' ? await endSessionUrl(req) : null });
}));

router.post('/password', requireUser, ah(async (req, res) => {
  const { current, password } = req.body || {};
  const user = await User.findById(req.user._id);
  if (user.source === 'external') throw httpError(400, 'this account signs in through the external account service; change the password there');
  if (!(await verifyPassword(String(current || ''), user.passwordHash))) throw httpError(400, 'the current password is wrong');
  const errors = validateCredentials(user.username, password);
  if (errors.length) throw httpError(400, errors.join('; '));
  user.passwordHash = await hashPassword(password);
  await user.save();
  res.json({ ok: true });
}));

export default router;
