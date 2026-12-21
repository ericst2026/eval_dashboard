/**
 * Sign-in through an external account service (OpenID Connect, authorization-code flow with PKCE).
 *
 *   GET /api/auth/oidc/start?next=/path[&signup=1]  -> redirect to the service (signup: prompt=create)
 *   GET /api/auth/oidc/callback?code&state           -> exchange the code, verify the ID token, start a session
 *
 * The service is configured in .env (config.oidc). OIDC_MOCK=true without OIDC_ISSUER uses the virtual service
 * served by this server at /mock-idp (services/mockIdp.js); connecting a real one only changes .env.
 * The ID token's signature is checked with the service's JWKS (RS256/384/512, PS256/384/512, ES256/384),
 * and iss, aud, exp and nonce are checked. Accounts are found or created with auth.externalUser().
 */
import crypto from 'node:crypto';
import { config } from '../config.js';

export const MOCK_CLIENT_ID = 'eval-dashboard';
export const MOCK_CLIENT_SECRET = 'virtual-service-secret';
export const STATE_COOKIE = 'evd_oidc';
const STATE_TTL_MS = 10 * 60 * 1000;
const CACHE_MS = 10 * 60 * 1000;

const origin = (req) => `${req.protocol}://${req.get('host')}`;
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();

/** The service in use for this request, or null when external sign-in is off. */
export function oidcSettings(req) {
  const c = config.oidc;
  if (c.issuer) {
    return { issuer: c.issuer, clientId: c.clientId, clientSecret: c.clientSecret, name: c.name || 'external account',
      scopes: c.scopes, signupUrl: c.signupUrl, mock: false };
  }
  if (c.mock) {
    return { issuer: `${origin(req)}/mock-idp`, clientId: MOCK_CLIENT_ID, clientSecret: c.clientSecret || MOCK_CLIENT_SECRET,
      name: c.name || 'Virtual account service', scopes: c.scopes, signupUrl: c.signupUrl, mock: true };
  }
  return null;
}

/** What the sign-in page needs to know. */
export function publicOidcInfo(req) {
  const s = oidcSettings(req);
  return s ? { enabled: true, name: s.name, mock: s.mock, signupUrl: s.signupUrl || '/api/auth/oidc/start?signup=1' } : { enabled: false };
}

/* --------------------------------------------------------- discovery & keys */
const discoveryCache = new Map(); // issuer -> {at, doc}
const jwksCache = new Map(); // jwks_uri -> {at, keys}

async function getJson(url, init) {
  let r;
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  } catch (err) {
    // fetch() only says "fetch failed"; the cause names the real problem (ENOTFOUND, ECONNREFUSED, a certificate error, ...)
    const why = err.name === 'TimeoutError' ? 'no answer within 10 s' : (err.cause?.code || err.cause?.message || err.message);
    throw Object.assign(new Error(`account service: cannot reach ${url} (${why})`), { status: 502 });
  }
  const text = await r.text();
  let body;
  try { body = JSON.parse(text); } catch { body = null; }
  if (!r.ok) {
    const why = body?.error_description || body?.error || text.slice(0, 200);
    throw Object.assign(new Error(`account service: ${r.status} ${why}`), { status: 502 });
  }
  if (!body) throw Object.assign(new Error(`account service: ${url} did not return JSON`), { status: 502 });
  return body;
}

export async function discover(issuer) {
  const hit = discoveryCache.get(issuer);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.doc;
  const doc = await getJson(`${issuer}/.well-known/openid-configuration`);
  // OIDC_ISSUER is stored without a trailing slash; some services' issuer has one ("https://sso.example/"):
  // accept that one difference, and check the ID token's iss against doc.issuer, the service's exact value
  if (String(doc.issuer || '').replace(/\/+$/, '') !== issuer) throw Object.assign(new Error(`account service: issuer is "${doc.issuer}", expected "${issuer}"`), { status: 502 });
  discoveryCache.set(issuer, { at: Date.now(), doc });
  return doc;
}

async function signingKey(jwksUri, kid, alg) {
  for (const fresh of [false, true]) {
    let hit = jwksCache.get(jwksUri);
    if (fresh || !hit || Date.now() - hit.at > CACHE_MS) {
      hit = { at: Date.now(), keys: (await getJson(jwksUri)).keys || [] };
      jwksCache.set(jwksUri, hit);
    }
    const key = hit.keys.find((k) => (kid ? k.kid === kid : true) && (!k.use || k.use === 'sig') && (!k.alg || k.alg === alg));
    if (key) return crypto.createPublicKey({ key, format: 'jwk' });
    if (fresh) break;
  }
  throw new Error(`no signing key ${kid || ''} in the account service's JWKS`);
}

const ALGS = {
  RS256: ['sha256'], RS384: ['sha384'], RS512: ['sha512'],
  PS256: ['sha256', 'pss'], PS384: ['sha384', 'pss'], PS512: ['sha512', 'pss'],
  ES256: ['sha256', 'ec'], ES384: ['sha384', 'ec'],
};

/** Verify a JWT's signature with the JWKS and return its claims. */
export async function verifyJwt(token, jwksUri) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('the ID token is not a JWT');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const alg = ALGS[header.alg];
  if (!alg) throw new Error(`unsupported ID token algorithm ${header.alg}`);
  const key = await signingKey(jwksUri, header.kid, header.alg);
  const data = Buffer.from(`${parts[0]}.${parts[1]}`);
  const sig = Buffer.from(parts[2], 'base64url');
  const opts = alg[1] === 'pss' ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }
    : alg[1] === 'ec' ? { key, dsaEncoding: 'ieee-p1363' } : key;
  if (!crypto.verify(alg[0], data, opts, sig)) throw new Error('the ID token signature is not valid');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

export function checkClaims(claims, { issuer, clientId, nonce }, now = Date.now() / 1000) {
  const skew = 120;
  if (claims.iss !== issuer) throw new Error('the ID token comes from another issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw new Error('the ID token is for another client');
  if (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp && claims.azp !== clientId) throw new Error('the ID token is for another client');
  if (typeof claims.exp !== 'number' || claims.exp + skew < now) throw new Error('the ID token has expired');
  if (typeof claims.iat === 'number' && claims.iat - skew > now) throw new Error('the ID token is issued in the future');
  if (claims.nonce !== nonce) throw new Error('the ID token does not belong to this sign-in (nonce)');
  if (!claims.sub) throw new Error('the ID token has no subject (sub)');
}

/* -------------------------------------------------------------- the flow */
const pending = new Map(); // state -> {verifier, nonce, next, issuer, redirectUri, at}

function prune() {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > STATE_TTL_MS) pending.delete(k);
  if (pending.size > 5000) pending.clear();
}

/** Only same-site paths after sign-in (no open redirect). */
export const safeNext = (next) => (typeof next === 'string' && /^\/(?![/\\])/.test(next) && !next.startsWith('/api/') ? next : '/');

export function redirectUriFor(req) {
  return config.oidc.redirectUri || `${origin(req)}/api/auth/oidc/callback`;
}

/** URL of the service's authorization endpoint for a new sign-in; also returns the state to bind to the browser. */
export async function startUrl(req, { next, signup }) {
  const s = oidcSettings(req);
  if (!s) throw Object.assign(new Error('external sign-in is not configured'), { status: 404 });
  const doc = await discover(s.issuer);
  prune();
  const state = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(32));
  const nonce = b64url(crypto.randomBytes(16));
  const redirectUri = redirectUriFor(req);
  pending.set(state, { verifier, nonce, next: safeNext(next), issuer: s.issuer, redirectUri, at: Date.now() });
  const q = new URLSearchParams({ response_type: 'code', client_id: s.clientId, redirect_uri: redirectUri, scope: s.scopes,
    state, nonce, code_challenge: b64url(sha256(verifier)), code_challenge_method: 'S256' });
  if (signup) q.set('prompt', 'create');
  return { url: `${doc.authorization_endpoint}${doc.authorization_endpoint.includes('?') ? '&' : '?'}${q}`, state };
}

/** Finish the sign-in: returns the identity claims and where to go next. */
export async function finish(req, { code, state, cookieState }) {
  if (!state || state !== cookieState) throw new Error('this sign-in was not started in this browser (state); try again');
  const p = pending.get(state);
  pending.delete(state);
  if (!p || Date.now() - p.at > STATE_TTL_MS) throw new Error('the sign-in took too long; try again');
  const s = oidcSettings(req);
  if (!s || s.issuer !== p.issuer) throw new Error('the account service changed during sign-in; try again');
  const doc = await discover(s.issuer);
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: p.redirectUri, code_verifier: p.verifier });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  const methods = doc.token_endpoint_auth_methods_supported || ['client_secret_basic'];
  if (s.clientSecret && methods.includes('client_secret_basic')) {
    headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(s.clientId)}:${encodeURIComponent(s.clientSecret)}`).toString('base64')}`;
  } else {
    body.set('client_id', s.clientId);
    if (s.clientSecret) body.set('client_secret', s.clientSecret);
  }
  const tokens = await getJson(doc.token_endpoint, { method: 'POST', headers, body });
  if (!tokens.id_token) throw new Error('the account service sent no ID token (is "openid" in OIDC_SCOPES?)');
  const claims = await verifyJwt(tokens.id_token, doc.jwks_uri);
  checkClaims(claims, { issuer: doc.issuer, clientId: s.clientId, nonce: p.nonce });
  let info = claims;
  if ((!claims.preferred_username && !claims.email && !claims.name) && doc.userinfo_endpoint && tokens.access_token) {
    const extra = await getJson(doc.userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.access_token}` } }).catch(() => ({}));
    if (extra.sub === claims.sub) info = { ...extra, ...claims };
  }
  return {
    identity: { provider: s.issuer, externalId: String(claims.sub), username: info.preferred_username || info.nickname,
      displayName: info.name || info.preferred_username || '', email: info.email || '' },
    next: p.next,
  };
}

/** Where to send the browser to sign out of the service too (null if it has no end-session endpoint). */
export async function endSessionUrl(req) {
  const s = oidcSettings(req);
  if (!s) return null;
  const doc = await discover(s.issuer).catch(() => null);
  if (!doc?.end_session_endpoint) return null;
  // same host as the redirect URI (OIDC_REDIRECT_URI, when set, names the address the service knows)
  const q = new URLSearchParams({ client_id: s.clientId, post_logout_redirect_uri: `${new URL(redirectUriFor(req)).origin}/login` });
  return `${doc.end_session_endpoint}${doc.end_session_endpoint.includes('?') ? '&' : '?'}${q}`;
}
