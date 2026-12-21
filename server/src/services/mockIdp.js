/**
 * Virtual account service: a small OpenID Connect provider for testing external sign-in without a real one.
 * Served at /mock-idp when OIDC_MOCK=true (app.js). Replace it with the real service by setting OIDC_ISSUER,
 * OIDC_CLIENT_ID and OIDC_CLIENT_SECRET (and OIDC_MOCK=false); the dashboard side does not change.
 *
 *   GET  /.well-known/openid-configuration, /jwks
 *   GET  /authorize      sign-in page (or the registration page with prompt=create; no page if already signed in)
 *   POST /login, /register
 *   POST /token          authorization_code + PKCE (S256), client_secret_basic or client_secret_post
 *   GET  /userinfo       Bearer access token
 *   GET  /logout         end the service's session, back to post_logout_redirect_uri (same host only)
 *
 * Accounts live in their own collection (mock_idp_accounts), apart from the dashboard's users, as with a real service.
 * Signing key, codes, tokens and service sessions are kept in memory: a restart signs everyone out of the service.
 * Testing only: it accepts any redirect_uri ending in /api/auth/oidc/callback.
 */
import crypto from 'node:crypto';
import express, { Router } from 'express';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { hashPassword, parseCookies, PASSWORD_MIN, recordSignIn, signInBlocked, USERNAME_RE, verifyPassword } from './auth.js';
import { MOCK_CLIENT_ID, MOCK_CLIENT_SECRET } from './oidc.js';

const accountSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  displayName: { type: String, default: '' },
  email: { type: String, default: '' },
  passwordHash: { type: String, required: true },
}, { timestamps: true, collection: 'mock_idp_accounts' });
export const MockIdpAccount = mongoose.models.MockIdpAccount || mongoose.model('MockIdpAccount', accountSchema);

let signing = null; // created when the service is first mounted
function keys() {
  if (!signing) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const kid = crypto.randomBytes(8).toString('hex');
    signing = { privateKey, kid, jwk: { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' } };
  }
  return signing;
}
const SESSION_COOKIE = 'mockidp_sid';
const codes = new Map(); // code -> {clientId, redirectUri, accountId, nonce, challenge, at}
const tokens = new Map(); // access token -> {accountId, exp}
const sessions = new Map(); // service session id -> accountId
const CODE_TTL_MS = 60 * 1000;

const issuerOf = (req) => `${req.protocol}://${req.get('host')}${req.baseUrl}`;
const clientSecret = () => config.oidc.clientSecret || MOCK_CLIENT_SECRET;
const b64url = (x) => Buffer.from(x).toString('base64url');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const redirectAllowed = (uri) => { try { const u = new URL(uri); return /^https?:$/.test(u.protocol) && u.pathname.endsWith('/api/auth/oidc/callback'); } catch { return false; } };

function signJwt(claims) {
  const { privateKey, kid } = keys();
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = b64url(JSON.stringify(claims));
  return `${head}.${body}.${crypto.sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url')}`;
}

const claimsOf = (a) => ({ sub: String(a._id), preferred_username: a.username, name: a.displayName || a.username,
  ...(a.email ? { email: a.email, email_verified: false } : {}) });

/* ------------------------------------------------------------------ pages */
function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Virtual account service</title><style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f3f4f8;color:#1f2330;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#fff;border:1px solid #dde0ea;border-radius:10px;padding:28px 32px;width:360px;box-shadow:0 4px 18px rgba(0,0,0,.06)}
.tag{display:inline-block;font-size:12px;color:#8a5a00;background:#fff6e0;border:1px solid #f0d08a;border-radius:4px;padding:2px 8px;margin-bottom:14px}
h1{font-size:20px;margin:0 0 4px}p{font-size:14px;color:#555b6e;line-height:1.5}
label{display:block;font-size:13px;margin:12px 0 4px}input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #c9cdd9;border-radius:6px;font-size:14px}
button{margin-top:18px;width:100%;padding:9px;border:0;border-radius:6px;background:#3b5bdb;color:#fff;font-size:14px;cursor:pointer}
.err{color:#c92a2a;background:#fff0f0;border:1px solid #f5c2c2;border-radius:6px;padding:8px 10px;font-size:13px}
.alt{font-size:13px;margin-top:16px;text-align:center}a{color:#3b5bdb}</style></head>
<body><div class="box"><div class="tag">Virtual account service · for testing</div>${body}</div></body></html>`;
}

const hidden = (request) => (request ? `<input type="hidden" name="request" value="${esc(request)}">` : '');

function loginPage(res, { request, error, username } = {}) {
  res.type('html').send(page('Sign in', `<h1>Sign in</h1><p>Sign in to continue to eval_dashboard.</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
<form method="post" action="login">${hidden(request)}
<label>Username</label><input name="username" autocomplete="username" value="${esc(username)}" autofocus required>
<label>Password</label><input name="password" type="password" autocomplete="current-password" required>
<button type="submit">Sign in</button></form>
<div class="alt">No account yet? <a href="register${request ? `?request=${encodeURIComponent(request)}` : ''}">Create an account</a></div>`));
}

function registerPage(res, { request, error, values = {} } = {}) {
  res.type('html').send(page('Create an account', `<h1>Create an account</h1><p>The account is kept by this account service;
eval_dashboard creates its own account for you at the first sign-in.</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
<form method="post" action="register">${hidden(request)}
<label>Username</label><input name="username" autocomplete="username" value="${esc(values.username)}" autofocus required>
<label>Display name</label><input name="displayName" value="${esc(values.displayName)}">
<label>Email</label><input name="email" type="email" value="${esc(values.email)}">
<label>Password (at least ${PASSWORD_MIN} characters)</label><input name="password" type="password" autocomplete="new-password" required>
<button type="submit">Create account</button></form>
<div class="alt">Have an account? <a href="${request ? `authorize?${esc(new URLSearchParams(Object.entries(decodeRequest(request)).filter(([k]) => k !== 'prompt')))}` : '.'}">Sign in</a></div>`));
}

/* ------------------------------------------------- authorization requests */
/** Validate an authorization request; returns its parameters or an error for the page / the client. */
function parseRequest(params) {
  const p = Object.fromEntries(['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'nonce', 'code_challenge',
    'code_challenge_method', 'prompt'].map((k) => [k, params[k] === undefined ? undefined : String(params[k])]));
  if (p.client_id !== MOCK_CLIENT_ID) return { fatal: `unknown client_id "${p.client_id || ''}"` };
  if (!p.redirect_uri || !redirectAllowed(p.redirect_uri)) return { fatal: 'redirect_uri is not allowed' };
  if (p.response_type !== 'code') return { p, error: 'unsupported_response_type' };
  if (!String(p.scope || '').split(' ').includes('openid')) return { p, error: 'invalid_scope' };
  if (!p.code_challenge || p.code_challenge_method !== 'S256') return { p, error: 'invalid_request', description: 'PKCE (S256) is required' };
  return { p };
}
const encodeRequest = (p) => b64url(new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined)).toString());
const decodeRequest = (s) => { try { return Object.fromEntries(new URLSearchParams(Buffer.from(String(s || ''), 'base64url').toString('utf8'))); } catch { return {}; } };

function backToClient(res, p, params) {
  const u = new URL(p.redirect_uri);
  for (const [k, v] of Object.entries({ ...params, state: p.state })) if (v !== undefined) u.searchParams.set(k, v);
  res.redirect(u.toString());
}

function issueCode(res, p, account) {
  const code = crypto.randomBytes(24).toString('base64url');
  codes.set(code, { clientId: p.client_id, redirectUri: p.redirect_uri, accountId: String(account._id), nonce: p.nonce,
    challenge: p.code_challenge, at: Date.now() });
  backToClient(res, p, { code });
}

function startSession(req, res, account) {
  const sid = crypto.randomBytes(24).toString('base64url');
  sessions.set(sid, String(account._id));
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${sid}; Path=${req.baseUrl}; HttpOnly; SameSite=Lax`);
}

async function sessionAccount(req) {
  const id = sessions.get(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
  return id ? MockIdpAccount.findById(id).lean() : null;
}

/* ------------------------------------------------------------------ router */
export function mockIdpRouter() {
  keys();
  const router = Router();
  router.use(express.urlencoded({ extended: false, limit: '20kb' }));
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  router.get('/', async (_req, res) => {
    const n = await MockIdpAccount.estimatedDocumentCount();
    res.type('html').send(page('Home', `<h1>Virtual account service</h1><p>A stand-in for your organization's account service,
used by eval_dashboard's "Sign in with …" (OpenID Connect). ${n} account(s).</p>
<p>To use a real service, set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET in eval_dashboard's .env.</p>
<div class="alt"><a href="register">Create an account</a> · <a href="/login">Go to eval_dashboard</a></div>`));
  });

  router.get('/.well-known/openid-configuration', (req, res) => {
    const iss = issuerOf(req);
    res.json({
      issuer: iss, authorization_endpoint: `${iss}/authorize`, token_endpoint: `${iss}/token`, userinfo_endpoint: `${iss}/userinfo`,
      jwks_uri: `${iss}/jwks`, end_session_endpoint: `${iss}/logout`, response_types_supported: ['code'],
      subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'], scopes_supported: ['openid', 'profile', 'email'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'], code_challenge_methods_supported: ['S256'],
      grant_types_supported: ['authorization_code'], prompt_values_supported: ['none', 'login', 'create'],
      claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'nonce', 'name', 'preferred_username', 'email', 'email_verified'],
    });
  });

  router.get('/jwks', (_req, res) => res.json({ keys: [keys().jwk] }));

  router.get('/authorize', async (req, res) => {
    const { p, fatal, error, description } = parseRequest(req.query);
    if (fatal) return res.status(400).type('html').send(page('Error', `<h1>Cannot sign in</h1><div class="err">${esc(fatal)}</div>`));
    if (error) return backToClient(res, p, { error, error_description: description });
    const request = encodeRequest(p);
    if (p.prompt === 'create') return registerPage(res, { request });
    const account = p.prompt === 'login' ? null : await sessionAccount(req);
    if (account) return issueCode(res, p, account);
    if (p.prompt === 'none') return backToClient(res, p, { error: 'login_required' });
    return loginPage(res, { request });
  });

  router.post('/login', async (req, res) => {
    const request = String(req.body.request || '');
    const { p, fatal } = parseRequest(decodeRequest(request));
    const username = String(req.body.username || '').trim().toLowerCase();
    const keys = [`idp:u:${username}`, `idp:ip:${req.ip}`];
    const wait = signInBlocked(keys);
    if (wait) return loginPage(res, { request, username, error: `Too many failed sign-ins; try again in ${wait} min.` });
    const account = username ? await MockIdpAccount.findOne({ username }).lean() : null;
    const ok = account ? await verifyPassword(String(req.body.password || ''), account.passwordHash) : false;
    recordSignIn(keys, ok);
    if (!ok) return loginPage(res, { request, username, error: 'Wrong username or password.' });
    startSession(req, res, account);
    if (fatal) return res.type('html').send(page('Signed in', `<h1>Signed in</h1><p>You are signed in to the account service.</p><div class="alt"><a href="/login">Go to eval_dashboard</a></div>`));
    return issueCode(res, p, account);
  });

  router.get('/register', (req, res) => registerPage(res, { request: req.query.request ? String(req.query.request) : '' }));

  router.post('/register', async (req, res) => {
    const request = String(req.body.request || '');
    const values = { username: String(req.body.username || '').trim().toLowerCase(), displayName: String(req.body.displayName || '').trim().slice(0, 64),
      email: String(req.body.email || '').trim().slice(0, 200) };
    const password = String(req.body.password || '');
    let error = null;
    if (!USERNAME_RE.test(values.username)) error = 'Username: 3-32 characters, lowercase letters, digits, "_", "." or "-".';
    else if (password.length < PASSWORD_MIN || password.length > 200) error = `Password: at least ${PASSWORD_MIN} characters.`;
    else if (values.email && !/^[^\s@]+@[^\s@]+$/.test(values.email)) error = 'Email address is not valid.';
    else if (await MockIdpAccount.exists({ username: values.username })) error = 'This username is taken.';
    if (error) return registerPage(res, { request, error, values });
    const account = await MockIdpAccount.create({ ...values, passwordHash: await hashPassword(password) });
    startSession(req, res, account);
    const { p, fatal } = parseRequest(decodeRequest(request));
    if (!request || fatal) return res.type('html').send(page('Account created', `<h1>Account created</h1><p>Your account <b>${esc(account.username)}</b> is ready.</p><div class="alt"><a href="/login">Go to eval_dashboard</a> and choose "Sign in with …".</div>`));
    return issueCode(res, p, account);
  });

  router.post('/token', async (req, res) => {
    const fail = (status, error, description) => res.status(status).json({ error, ...(description ? { error_description: description } : {}) });
    let id = req.body.client_id;
    let secret = req.body.client_secret;
    const basic = /^Basic (.+)$/.exec(req.headers.authorization || '');
    if (basic) {
      const [u, s] = Buffer.from(basic[1], 'base64').toString('utf8').split(':');
      id = decodeURIComponent(u || ''); secret = decodeURIComponent(s || '');
    }
    if (id !== MOCK_CLIENT_ID || secret !== clientSecret()) return fail(401, 'invalid_client');
    if (req.body.grant_type !== 'authorization_code') return fail(400, 'unsupported_grant_type');
    const c = codes.get(String(req.body.code || ''));
    codes.delete(String(req.body.code || ''));
    if (!c || Date.now() - c.at > CODE_TTL_MS || c.clientId !== id) return fail(400, 'invalid_grant', 'unknown or expired code');
    if (c.redirectUri !== req.body.redirect_uri) return fail(400, 'invalid_grant', 'redirect_uri does not match');
    const verifier = String(req.body.code_verifier || '');
    if (b64url(crypto.createHash('sha256').update(verifier).digest()) !== c.challenge) return fail(400, 'invalid_grant', 'PKCE check failed');
    const account = await MockIdpAccount.findById(c.accountId).lean();
    if (!account) return fail(400, 'invalid_grant', 'the account no longer exists');
    const now = Math.floor(Date.now() / 1000);
    const access = crypto.randomBytes(24).toString('base64url');
    tokens.set(access, { accountId: c.accountId, exp: now + 600 });
    if (tokens.size > 10000) tokens.clear();
    return res.json({ token_type: 'Bearer', access_token: access, expires_in: 600,
      id_token: signJwt({ iss: issuerOf(req), aud: id, iat: now, exp: now + 300, nonce: c.nonce, ...claimsOf(account) }) });
  });

  router.get('/userinfo', async (req, res) => {
    const t = tokens.get((/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1]);
    if (!t || t.exp < Date.now() / 1000) return res.status(401).json({ error: 'invalid_token' });
    const account = await MockIdpAccount.findById(t.accountId).lean();
    return account ? res.json(claimsOf(account)) : res.status(401).json({ error: 'invalid_token' });
  });

  router.get('/logout', (req, res) => {
    sessions.delete(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=${req.baseUrl}; HttpOnly; SameSite=Lax; Max-Age=0`);
    const back = String(req.query.post_logout_redirect_uri || '');
    let sameHost = false;
    try { sameHost = new URL(back).host === req.get('host'); } catch { /* not a URL */ }
    if (sameHost) return res.redirect(back);
    return res.type('html').send(page('Signed out', '<h1>Signed out</h1><p>You are signed out of the account service.</p><div class="alt"><a href="/login">Go to eval_dashboard</a></div>'));
  });

  return router;
}
