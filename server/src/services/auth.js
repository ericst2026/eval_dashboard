/**
 * Accounts and sessions.
 *
 * - Passwords: scrypt (node:crypto) with a random salt, stored as `scrypt$N$r$p$salt$hash`.
 * - Sessions: a random 32-byte token in an httpOnly, SameSite=Lax cookie; MongoDB stores only its
 *   SHA-256 (a leaked database does not leak usable tokens). Sessions expire after SESSION_DAYS.
 * - The first account ever created becomes admin and takes over everything created before
 *   accounts existed (evaluations, dashboard-made models and suites).
 * - Failed sign-ins are throttled per username and per client address.
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { Evaluation, ModelProfile, Session, Suite, User } from '../models/index.js';
import { WITH_DELETED } from '../models/softDelete.js';
import { approvalBlock, approvalOf, notifyAdmins, registrationSettings } from './registration.js';
import { can, PERMISSION_DENIED, permissionsOf } from './access.js';

const scrypt = promisify(crypto.scrypt);
export const SESSION_COOKIE = 'evd_session';
const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,31}$/;
export const PASSWORD_MIN = 8;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [algo, N, r, p, salt, hash] = String(stored || '').split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(key, expected);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function publicUser(u) {
  return u && { _id: u._id, username: u.username, displayName: u.displayName || u.username, role: u.role,
    permissions: permissionsOf(u), approval: approvalOf(u),
    source: u.source || 'local', email: u.email || '', createdAt: u.createdAt, lastLoginAt: u.lastLoginAt };
}

export function validateCredentials(username, password) {
  const errors = [];
  if (!USERNAME_RE.test(username)) errors.push('username: 3-32 characters, lowercase letters, digits, "_", "." or "-", starting with a letter or digit');
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) errors.push(`password: at least ${PASSWORD_MIN} characters`);
  else if (password.length > 200) errors.push('password: at most 200 characters');
  return errors;
}

/** Create an account. The very first account is admin and adopts pre-account data. */
export async function createUser({ username, password, displayName }) {
  const name = String(username || '').trim().toLowerCase();
  const errors = validateCredentials(name, password);
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400 });
  if (await User.exists({ username: name }).setOptions(WITH_DELETED)) throw Object.assign(new Error('this username is taken (deleted accounts keep their name until they are removed from the Trash)'), { status: 409 });
  return createAccount({ username: name, displayName, passwordHash: await hashPassword(password), source: 'local' });
}

/** Store a new account; the very first one is admin and adopts pre-account data. */
async function createAccount(fields) {
  const first = (await User.estimatedDocumentCount()) === 0;
  const approval = first || !(await registrationSettings()).requireApproval ? 'approved' : 'pending';
  const user = await User.create({ ...fields, displayName: String(fields.displayName || '').trim().slice(0, 64),
    role: first ? 'admin' : 'user', approval, ...(approval === 'approved' ? { approvalAt: new Date() } : {}) });
  if (first) await adoptLegacyData(user);
  if (approval === 'pending') notifyAdmins().catch(() => {});
  return user;
}

/** A free username from the external service's claims: never an existing account's (no take-over by name). */
async function freeUsername(...candidates) {
  const clean = (s) => String(s || '').toLowerCase().replace(/@.*$/, '').replace(/[^a-z0-9_.-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '').slice(0, 28);
  let base = candidates.map(clean).find((s) => s.length >= 3) || 'user';
  if (!USERNAME_RE.test(base)) base = `user-${base}`.slice(0, 28);
  const free = async (u) => !(await User.exists({ username: u }).setOptions(WITH_DELETED));
  if (await free(base)) return base;
  for (let i = 2; ; i += 1) if (await free(`${base}-${i}`)) return `${base}-${i}`;
}

/**
 * The account of someone signed in through the external account service: found by (issuer, sub),
 * created on the first sign-in (role user; admin if it is the very first account). Name and email follow the service.
 */
export async function externalUser({ provider, externalId, username, displayName, email }) {
  if (!provider || !externalId) throw Object.assign(new Error('the account service sent no user id'), { status: 502 });
  const existing = await User.findOne({ provider, externalId });
  if (existing) {
    const patch = {};
    if (displayName && displayName !== existing.displayName) patch.displayName = String(displayName).slice(0, 64);
    if (email !== undefined && email !== existing.email) patch.email = String(email || '');
    if (Object.keys(patch).length) { existing.set(patch); await existing.save(); }
    return existing;
  }
  return createAccount({ username: await freeUsername(username, email, displayName), displayName, email: String(email || ''),
    source: 'external', provider, externalId: String(externalId) });
}

/** Data created before accounts existed belongs to the first admin (project profiles stay shared). */
async function adoptLegacyData(user) {
  await Promise.all([
    Evaluation.updateMany({ owner: null }, { $set: { owner: user._id } }),
    ModelProfile.updateMany({ owner: null, source: 'dashboard' }, { $set: { owner: user._id } }),
    Suite.updateMany({ owner: null, source: 'dashboard' }, { $set: { owner: user._id } }),
  ]);
}

export async function createSession(user, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await Session.create({ tokenHash: sha256(token), user: user._id, expiresAt, userAgent: String(req.headers['user-agent'] || '').slice(0, 200) });
  return { token, expiresAt };
}

export async function destroySession(token) {
  if (token) await Session.deleteOne({ tokenHash: sha256(token) });
}

export async function userFromToken(token) {
  if (!token) return null;
  const session = await Session.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).lean();
  if (!session) return null;
  const user = await User.findById(session.user).lean();
  return user && !approvalBlock(user) ? user : null; // pending / denied accounts have no session (defensive)
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* malformed */ }
    }
  }
  return out;
}

export function sessionCookie(token, expiresAt, req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (expiresAt) parts.push(`Expires=${expiresAt.toUTCString()}`); else parts.push('Max-Age=0');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/* ---------------------------------------------------- sign-in throttling */
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;
const fails = new Map(); // key -> {n, first}

function failKeyState(key, now) {
  const s = fails.get(key);
  if (!s || now - s.first > FAIL_WINDOW_MS) return null;
  return s;
}

export function signInBlocked(keys) {
  const now = Date.now();
  for (const k of keys) {
    const s = failKeyState(k, now);
    if (s && s.n >= MAX_FAILS) return Math.ceil((s.first + FAIL_WINDOW_MS - now) / 60000);
  }
  return 0;
}

export function recordSignIn(keys, ok) {
  const now = Date.now();
  for (const k of keys) {
    if (ok) { fails.delete(k); continue; }
    const s = failKeyState(k, now) || { n: 0, first: now };
    s.n += 1;
    fails.set(k, s);
  }
  if (fails.size > 10000) fails.clear();
}

/* ------------------------------------------------------------ middleware */
/** Attach req.user from the session cookie (no error when missing). */
export async function attachUser(req, _res, next) {
  try {
    req.sessionToken = parseCookies(req.headers.cookie)[SESSION_COOKIE] || null;
    req.user = await userFromToken(req.sessionToken);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'sign in required' });
  return next();
}

/** Route guard for one permission of services/access.js (administrators have all). */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'sign in required' });
    if (!can(req.user, permission)) return res.status(403).json({ error: PERMISSION_DENIED[permission], permission });
    return next();
  };
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'sign in required' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'only an administrator can do this' });
  return next();
}
